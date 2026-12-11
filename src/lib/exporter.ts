/**
 * The downloader: saves songs out of the app as normal music files (tagged M4A), for any
 * music player that reads files.
 *
 * A web app can't write to an iPhone folder by itself. It can hand finished
 * files to the share sheet ("Save to Files", or a Shortcut with a fixed
 * folder). iOS only opens that sheet from a tap, so songs are prepared first
 * and then wait in a tray until Save is tapped.
 */
import { createMemo, createRoot } from "solid-js";
import { createStore } from "solid-js/store";
import { lib } from "./library";
import { record } from "./instances";
import { toM4A } from "./m4a";
import { getAudio, saved } from "./storage";
import { toast } from "./toast";
import type { Track } from "./types";
import { cleanAuthor, cleanTitle, lsGet, lsSet } from "./util";
import { forgetVideoInfo, getVideoInfo } from "./yt";

export interface ExportItem {
  track: Track;
  status: "waiting" | "working" | "ready" | "error";
  error?: string;
}

const [exportsStore, setStore] = createStore<{ items: ExportItem[] }>({ items: [] });
export const exportItems = () => exportsStore.items;

const files = new Map<string, File>();
const WINDOW = 8 * 1024 * 1024; // YouTube slows requests above ~10 MB to a crawl
// Finished files wait in memory, so prepare them in batches: an iPhone kills a web app that holds too much.
const BATCH_FILES = 20;
const BATCH_BYTES = 150 * 1024 * 1024;

/* ---------- what was saved before ---------- */

const HISTORY_KEY = "tunes.exported.v1";
const [history, setHistory] = createStore<{ items: Track[] }>({ items: lsGet<Track[]>(HISTORY_KEY, []) });
export const exported = () => history.items;
const exportedIds = createRoot(() => createMemo(() => new Set(history.items.map((t) => t.id))));
export const wasExported = (id: string) => exportedIds().has(id);

function remember(tracks: Track[]) {
  const ids = new Set(tracks.map((t) => t.id));
  setHistory("items", [...tracks.map((t) => ({ ...t })), ...history.items.filter((t) => !ids.has(t.id))].slice(0, 2000));
  lsSet(HISTORY_KEY, history.items);
}

export function forgetHistory() {
  setHistory("items", []);
  lsSet(HISTORY_KEY, []);
}

/* ---------- preparing files ---------- */

/** "Artist - Song" titles are split so players list the artist and song properly. */
export function songNames(t: Track): { title: string; artist: string } {
  const artist = cleanAuthor(t.author) || "Unknown artist";
  const title = cleanTitle(t.title) || t.title;
  const m = title.match(/^(.{1,80}?)\s+[-–—]\s+(.+)$/);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist, title };
}

function fileName(t: Track): string {
  const { title, artist } = songNames(t);
  const safe = `${artist} - ${title}`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim();
  return `${safe.slice(0, 120).replace(/[. ]+$/, "")}.m4a`;
}

async function fetchRange(url: string, from: number, to: number): Promise<ArrayBuffer> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60000);
  try {
    const res = await fetch(`${url}${url.includes("?") ? "&" : "?"}range=${from}-${to}`, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.arrayBuffer();
    if (data.byteLength !== to - from + 1) throw new Error("The download was cut short");
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/** The song's AAC audio: the copy saved in the app if there is one, otherwise downloaded. */
async function aacAudio(id: string): Promise<ArrayBuffer> {
  if (saved[id]?.mime === "audio/mp4") {
    const blob = await getAudio(id);
    if (blob) return blob.arrayBuffer();
  }
  const itags = lib.settings.downloadQuality === "low" ? [139, 140] : [140, 139];
  const exclude: string[] = [];
  let last: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    const info = await getVideoInfo(id, { fresh: attempt > 0, exclude });
    try {
      const f = itags.map((i) => info.formats.find((x) => x.itag === i)).find(Boolean);
      if (!f?.clen) throw new Error("No M4A version of this song");
      const parts: ArrayBuffer[] = [];
      for (let at = 0; at < f.clen; at += WINDOW) parts.push(await fetchRange(f.url, at, Math.min(f.clen, at + WINDOW) - 1));
      record(info.origin, "audio", true);
      return await new Blob(parts).arrayBuffer();
    } catch (e) {
      last = e;
      record(info.origin, "audio", false, { error: e instanceof Error ? e.message : String(e) });
      exclude.push(info.origin);
      forgetVideoInfo(id);
    }
  }
  throw last instanceof Error ? last : new Error("Download failed");
}

/** Square JPEG cover, cropped from the video thumbnail. Optional: a song without one is still fine. */
async function cover(id: string): Promise<Uint8Array | undefined> {
  for (const name of ["maxresdefault", "hqdefault"]) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      // The query keeps this apart from the artwork cache, whose copies can't be read by code.
      const res = await fetch(`https://i.ytimg.com/vi/${id}/${name}.jpg?tag=1`, { signal: ctrl.signal }).finally(() => clearTimeout(timer));
      if (!res.ok) continue;
      const img = await createImageBitmap(await res.blob());
      // hqdefault is 4:3 with black bars above and below a 16:9 picture.
      const side = Math.min(img.width, name === "hqdefault" ? (img.width * 9) / 16 : img.height);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = Math.min(600, Math.round(side));
      canvas.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
      img.close();
      const jpg = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.88));
      if (jpg) return new Uint8Array(await jpg.arrayBuffer());
    } catch {
      /* try the next size */
    }
  }
  return undefined;
}

function patch(id: string, p: Partial<ExportItem>) {
  setStore("items", (i) => i.track.id === id, p);
}

function batchFull() {
  let bytes = 0;
  files.forEach((f) => (bytes += f.size));
  return files.size >= BATCH_FILES || bytes >= BATCH_BYTES;
}

let running = false;
async function run() {
  if (running) return;
  running = true;
  try {
    while (!batchFull()) {
      const item = exportsStore.items.find((i) => i.status === "waiting");
      if (!item) break;
      const { track } = item;
      patch(track.id, { status: "working", error: undefined });
      try {
        const [audio, art] = await Promise.all([aacAudio(track.id), cover(track.id)]);
        const blob = toM4A(audio, { ...songNames(track), cover: art });
        // Removed from the tray while it was being prepared.
        if (!exportsStore.items.some((i) => i.track.id === track.id)) continue;
        files.set(track.id, new File([blob], fileName(track), { type: "audio/mp4" }));
        patch(track.id, { status: "ready" });
      } catch (e) {
        patch(track.id, { status: "error", error: e instanceof Error ? e.message : String(e) });
      }
    }
  } finally {
    running = false;
  }
}

export function exportTracks(tracks: Track[]) {
  const known = new Set(exportsStore.items.map((i) => i.track.id));
  const fresh = tracks.filter((t) => !known.has(t.id));
  setStore("items", (i) => [...i, ...fresh.map((track) => ({ track: { ...track }, status: "waiting" as const }))]);
  retryExports();
}

export function retryExports() {
  setStore("items", (i) => i.status === "error", { status: "waiting", error: undefined });
  run();
}

function drop(ids: Set<string>) {
  ids.forEach((id) => files.delete(id));
  setStore("items", (i) => i.filter((x) => !ids.has(x.track.id)));
}

export function clearExports() {
  drop(new Set(exportsStore.items.map((i) => i.track.id)));
}

/** Opens the share sheet with the finished files. Must be called straight from a tap. */
export async function saveExports() {
  const ready = exportsStore.items.filter((i) => i.status === "ready");
  const list = ready.map((i) => files.get(i.track.id)!);
  if (!list.length) return;
  const ids = new Set(ready.map((i) => i.track.id));
  const done = () => {
    remember(ready.map((i) => i.track));
    drop(ids);
    run(); // next batch, if any
  };
  if (navigator.canShare?.({ files: list })) {
    try {
      await navigator.share({ files: list });
      done();
    } catch (e) {
      // Closing the share sheet keeps the songs in the tray.
      if ((e as DOMException).name !== "AbortError") toast("Couldn't open the share menu, tap Save again");
    }
    return;
  }
  for (const f of list) {
    const url = URL.createObjectURL(f);
    const a = document.createElement("a");
    a.href = url;
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  done();
}
