/**
 * Downloads audio for saved songs.
 *
 * - Files are fetched in 1 MiB chunks through the instance's proxy and each
 *   chunk is stored in IndexedDB immediately, so if iOS suspends the app (or
 *   the network drops) the download resumes from the last finished chunk.
 * - If an instance fails or its stream URL expires, the song is re-resolved on
 *   another instance. Chunks stay valid as long as the new instance serves the
 *   same file (same itag and byte length), which it does: it's YouTube's file.
 */
import { createStore } from "solid-js/store";
import { createSignal } from "solid-js";
import { lib, onLibraryChange, wantedOffline } from "./library";
import { record } from "./instances";
import { forgetVideoInfo, getVideoInfo, pickFormat, type AudioFormat } from "./yt";
import { clearParts, countParts, deleteAudio, getParts, putAudio, putPart, reconcileStorage, requestPersistence, saved } from "./storage";
import { lsGet, lsSet, sleep, thumb } from "./util";

export type DLStatus = "queued" | "downloading" | "waiting" | "error";
export interface DLState {
  status: DLStatus;
  progress: number;
  error?: string;
}

interface Job {
  itag: number;
  clen: number;
  mime: string;
}

const CHUNK = 1024 * 1024;
const WINDOW = 8 * CHUNK;
const CONCURRENCY = 2;
const JOBS_KEY = "tunes.jobs.v1";

const [dl, setDl] = createStore<Record<string, DLState>>({});
export { dl };

const [batch, setBatch] = createStore({ total: 0, done: 0, failed: 0, active: false });
export { batch };

const [paused, setPaused] = createSignal(false);
export { paused };

let jobs: Record<string, Job> = lsGet(JOBS_KEY, {});
const queue: string[] = [];
const running = new Map<string, AbortController>();

function saveJobs() {
  lsSet(JOBS_KEY, jobs);
}

export function songState(id: string): "saved" | DLStatus | "stream" {
  if (saved[id]) return "saved";
  return dl[id]?.status ?? "stream";
}

class RetryableError extends Error {}

/* ---------- queue ---------- */

export function enqueue(ids: Iterable<string>, front = false) {
  let added = 0;
  for (const id of ids) {
    if (saved[id] || running.has(id) || queue.includes(id)) continue;
    if (front) queue.unshift(id);
    else queue.push(id);
    setDl(id, { status: "queued", progress: dl[id]?.progress || 0, error: undefined });
    added++;
  }
  if (added) {
    if (!batch.active) setBatch({ total: 0, done: 0, failed: 0, active: true });
    setBatch("total", (t) => t + added);
    pump();
  }
}

export function cancel(id: string) {
  const i = queue.indexOf(id);
  if (i >= 0) queue.splice(i, 1);
  running.get(id)?.abort(new DOMException("Cancelled", "AbortError"));
  running.delete(id);
  delete jobs[id];
  saveJobs();
  clearParts(id).catch(() => {});
  setDl(id, undefined!);
}

function pump() {
  if (paused()) return;
  while (running.size < CONCURRENCY && queue.length) {
    const id = queue.shift()!;
    const ctrl = new AbortController();
    running.set(id, ctrl);
    run(id, ctrl.signal).finally(() => {
      running.delete(id);
      if (!queue.length && !running.size) finishBatch();
      pump();
    });
  }
  updateWakeLock();
}

function finishBatch() {
  setBatch("active", false);
  requestPersistence();
}

async function run(id: string, signal: AbortSignal) {
  setDl(id, { status: "downloading", error: undefined });
  try {
    await download(id, signal);
    setDl(id, undefined!);
    setBatch("done", (d) => d + 1);
  } catch (e) {
    if (signal.aborted) return;
    if (!navigator.onLine) {
      // Put it back; we'll continue when the connection returns.
      setDl(id, { status: "waiting", error: "Offline" });
      queue.unshift(id);
      setPaused(true);
      return;
    }
    console.warn("download failed", id, e);
    setDl(id, { status: "error", error: e instanceof Error ? e.message : String(e) });
    setBatch("failed", (f) => f + 1);
  }
}

/* ---------- the download itself ---------- */

async function chooseFormat(id: string, signal: AbortSignal, exclude: string[], fresh: boolean): Promise<{ f: AudioFormat; origin: string }> {
  const info = await getVideoInfo(id, { signal, exclude, fresh });
  const job = jobs[id];
  if (job) {
    const same = info.formats.find((f) => f.itag === job.itag && (!job.clen || f.clen === job.clen));
    if (same) return { f: same, origin: info.origin };
    // The file changed; start over.
    await clearParts(id);
    delete jobs[id];
  }
  const f = pickFormat(info.formats, lib.settings.downloadQuality);
  if (!f) throw new Error("No audio format");
  jobs[id] = { itag: f.itag, clen: f.clen, mime: f.mime };
  saveJobs();
  return { f, origin: info.origin };
}

async function fetchBytes(url: string, start: number, end: number | null, signal: AbortSignal): Promise<Blob> {
  // `range` as a query param is understood by googlevideo and passed through by
  // Invidious proxies; unlike a Range header it doesn't trigger a CORS preflight.
  const u = end === null ? url : `${url}${url.includes("?") ? "&" : "?"}range=${start}-${end}`;
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => ctrl.abort(new DOMException("Timed out", "TimeoutError")), 45000);
  try {
    const res = await fetch(u, { signal: ctrl.signal });
    if (!res.ok) throw new RetryableError(`HTTP ${res.status}`);
    const blob = await res.blob();
    if (end !== null && blob.size !== end - start + 1) throw new RetryableError(`Short read ${blob.size}`);
    if (blob.size === 0) throw new RetryableError("Empty response");
    return blob;
  } catch (e) {
    if (signal.aborted) throw e;
    throw e instanceof RetryableError ? e : new RetryableError(e instanceof Error ? e.message : String(e));
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}

async function download(id: string, signal: AbortSignal) {
  const exclude: string[] = [];
  let fresh = false;

  for (let attempt = 0; attempt < 6; attempt++) {
    if (signal.aborted) throw signal.reason;
    const { f, origin } = await chooseFormat(id, signal, exclude, fresh);
    const job = jobs[id];
    try {
      if (!job.clen) {
        // Unknown size: single request, no resume.
        const blob = await fetchBytes(f.url, 0, null, signal);
        record(origin, "audio", true);
        await finish(id, [blob], job);
        return;
      }
      await streamParts(id, f.url, job.clen, signal);
      record(origin, "audio", true);
      await finish(id, await getParts(id), job);
      return;
    } catch (e) {
      if (signal.aborted || !(e instanceof RetryableError)) throw e;
      if (!navigator.onLine) throw e;
      record(origin, "audio", false, { error: e.message });
      // Stream URL expired or the instance is blocked: try another instance.
      exclude.push(origin);
      forgetVideoInfo(id);
      fresh = true;
      await sleep(400 * (attempt + 1));
    }
  }
  throw new Error("All instances failed for this song");
}

/**
 * Downloads [resume point .. end] in ONE request (each request costs seconds of
 * setup on most instances) while checkpointing every full 1 MiB into IndexedDB.
 * If iOS suspends us or the connection drops, the next attempt resumes from the
 * last checkpoint with a single new request.
 */
async function streamParts(id: string, url: string, clen: number, signal: AbortSignal) {
  let part = await countParts(id);
  let offset = part * CHUNK;
  if (offset >= clen) return;
  const total = Math.ceil(clen / CHUNK);

  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort(signal.reason);
  signal.addEventListener("abort", onAbort, { once: true });
  // Idle timeout: abort if no bytes arrive for 30s (e.g. a frozen connection after iOS resumes us).
  let idle: ReturnType<typeof setTimeout> | undefined;
  const kick = () => {
    clearTimeout(idle);
    idle = setTimeout(() => ctrl.abort(new DOMException("Stalled", "TimeoutError")), 30000);
  };
  kick();
  try {
    // YouTube throttles ranges above ~10 MB to a crawl, so long tracks are fetched
    // in 8 MiB windows (window edges fall on chunk boundaries).
    while (offset < clen) await streamWindow(Math.min(clen, offset + WINDOW) - 1);
  } catch (e) {
    if (signal.aborted) throw e;
    throw e instanceof RetryableError ? e : new RetryableError(e instanceof Error ? e.message : String(e));
  } finally {
    clearTimeout(idle);
    signal.removeEventListener("abort", onAbort);
  }

  async function streamWindow(end: number) {
    const res = await fetch(`${url}${url.includes("?") ? "&" : "?"}range=${offset}-${end}`, { signal: ctrl.signal });
    if (!res.ok || !res.body) throw new RetryableError(`HTTP ${res.status}`);
    const reader = res.body.getReader();
    let buf: Uint8Array[] = [];
    let buffered = 0;
    const flush = async (size: number) => {
      const all = new Uint8Array(buffered);
      let o = 0;
      for (const b of buf) {
        all.set(b, o);
        o += b.length;
      }
      await putPart(id, part++, new Blob([all.subarray(0, size)]));
      offset += size;
      const rest = all.subarray(size);
      buf = rest.length ? [rest] : [];
      buffered = rest.length;
      setDl(id, "progress", part / total);
    };
    for (;;) {
      const { done, value } = await reader.read();
      kick();
      if (done) break;
      buf.push(value);
      buffered += value.length;
      while (buffered >= CHUNK) await flush(CHUNK);
    }
    if (buffered) await flush(buffered);
    if (offset !== end + 1) throw new RetryableError(`Short read ${offset}/${end + 1}`);
  }
}

async function finish(id: string, parts: Blob[], job: Job) {
  const blob = new Blob(parts, { type: job.mime });
  if (job.clen && blob.size !== job.clen) {
    await clearParts(id);
    throw new RetryableError(`Size mismatch ${blob.size}/${job.clen}`);
  }
  await putAudio(id, blob, { mime: job.mime, itag: job.itag });
  await clearParts(id);
  delete jobs[id];
  saveJobs();
  // Warm the artwork cache (service worker keeps it) so covers show offline.
  for (const size of ["mq", "hq"] as const) fetch(thumb(id, size), { mode: "no-cors" }).catch(() => {});
}

/* ---------- reconciliation with the library ---------- */

/** Downloads what offline playlists need; deletes audio nothing needs any more. */
export function reconcileDownloads() {
  const wanted = wantedOffline();
  for (const id of Object.keys(saved)) if (!wanted.has(id)) deleteAudio(id);
  for (const id of [...queue, ...running.keys()]) if (!wanted.has(id)) cancel(id);
  const missing = [...wanted].filter((id) => !saved[id] && dl[id]?.status !== "error");
  enqueue(missing);
}

/** The Sync button: retries failures and downloads everything missing. */
export function syncAll() {
  setPaused(false);
  const wanted = wantedOffline();
  const missing = [...wanted].filter((id) => !saved[id]);
  for (const id of missing) if (dl[id]?.status === "error" || dl[id]?.status === "waiting") setDl(id, undefined!);
  enqueue(missing);
  pump();
  return missing.length;
}

export function missingCount(ids?: Iterable<string>) {
  let n = 0;
  for (const id of ids ?? wantedOffline()) if (!saved[id]) n++;
  return n;
}

/* ---------- keep the screen on during big syncs ---------- */

let wakeLock: { release(): Promise<void> } | null = null;
async function updateWakeLock() {
  const busy = running.size > 0 || queue.length > 0;
  try {
    if (busy && !wakeLock && document.visibilityState === "visible" && "wakeLock" in navigator) {
      wakeLock = await (navigator as Navigator & { wakeLock: { request(t: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock.request("screen");
    } else if (!busy && wakeLock) {
      await wakeLock.release();
      wakeLock = null;
    }
  } catch {
    wakeLock = null;
  }
}

/* ---------- lifecycle ---------- */

export async function initDownloader() {
  await reconcileStorage(new Set(Object.keys(jobs)));
  // Drop jobs for songs no longer wanted.
  const wanted = wantedOffline();
  for (const id of Object.keys(jobs)) if (!wanted.has(id) || saved[id]) delete jobs[id];
  saveJobs();

  onLibraryChange(() => reconcileDownloads());
  reconcileDownloads();

  const resume = () => {
    if (!navigator.onLine) return;
    setPaused(false);
    // Anything that was mid-flight when iOS froze us is retried from its last chunk.
    pump();
  };
  window.addEventListener("online", resume);
  document.addEventListener("visibilitychange", () => {
    wakeLock = null;
    if (document.visibilityState === "visible") resume();
  });
  window.addEventListener("offline", () => setPaused(true));
}
