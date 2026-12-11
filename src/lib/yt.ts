/** YouTube data via the Invidious API (search, stream formats, radio). */
import { apiFetch, record } from "./instances";
import type { Quality, Track } from "./types";
import { lsGet, lsSet } from "./util";
import { lib } from "./library";

interface InvVideo {
  type?: string;
  videoId: string;
  title: string;
  author: string;
  authorId?: string;
  lengthSeconds: number;
  liveNow?: boolean;
  isUpcoming?: boolean;
}

export interface AudioFormat {
  itag: number;
  url: string;
  mime: string; // e.g. audio/mp4
  codecs: string;
  bitrate: number;
  clen: number; // bytes, 0 if unknown
}

interface VideoInfo {
  origin: string;
  fetchedAt: number;
  formats: AudioFormat[];
  related: Track[];
  track: Track;
}

function toTrack(v: InvVideo): Track {
  return { id: v.videoId, title: v.title, author: v.author, authorId: v.authorId, duration: v.lengthSeconds || 0 };
}

function isPlayable(v: InvVideo) {
  return !!v.videoId && !v.liveNow && !v.isUpcoming && (v.lengthSeconds || 0) > 0;
}

/** A single song, not an hour-long compilation, playlist, karaoke track or reaction. */
export function looksLikeSong(t: Track): boolean {
  return (
    t.duration >= 80 &&
    t.duration <= 600 &&
    !/\b(full album|greatest hits|playlist|compilation|best (songs )?of|top \d+|hits (of|songs)|non-?stop|megamix|karaoke|reaction|tutorial|interview|trailer|teaser|behind the scenes)\b/i.test(t.title)
  );
}

export async function search(q: string, page = 1, signal?: AbortSignal): Promise<Track[]> {
  const { data } = await apiFetch<InvVideo[]>(
    `/api/v1/search?q=${encodeURIComponent(q)}&type=video&page=${page}`,
    "api",
    {
      signal,
      validate: (d) => {
        if (!Array.isArray(d)) throw new Error("Bad search response");
        return d as InvVideo[];
      },
    },
  );
  return data.filter((v) => (v.type ?? "video") === "video" && isPlayable(v)).map(toTrack);
}

export async function suggestions(q: string, signal?: AbortSignal): Promise<string[]> {
  const { data } = await apiFetch<{ suggestions: string[] }>(`/api/v1/search/suggestions?q=${encodeURIComponent(q)}`, "api", {
    signal,
    timeout: 4000,
  });
  return (data.suggestions || []).slice(0, 6);
}

/* ---------- streams ---------- */

const INFO_TTL = 3 * 3600 * 1000; // stream URLs expire after ~6h
const CACHE_KEY = "tunes.streams.v1";
const CACHE_MAX = 40;

/** When a resolved song stops being usable: our TTL, or 30 min before YouTube's own `expire`. */
function validUntil(info: VideoInfo): number {
  let until = info.fetchedAt + INFO_TTL;
  try {
    const exp = Number(new URL(info.formats[0]?.url || "", "https://x").searchParams.get("expire"));
    if (exp) until = Math.min(until, exp * 1000 - 30 * 60 * 1000);
  } catch {
    /* no expire param */
  }
  return until;
}

// Resolved songs survive app restarts, so replaying a recent song starts without a lookup.
const infoCache = new Map<string, VideoInfo>(
  Object.entries(lsGet<Record<string, VideoInfo>>(CACHE_KEY, {})).filter(([, v]) => v?.formats?.length && validUntil(v) > Date.now()),
);
let saveTimer: ReturnType<typeof setTimeout> | undefined;
function saveCache() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const entries = [...infoCache.entries()]
      .filter(([, v]) => validUntil(v) > Date.now())
      .sort((a, b) => b[1].fetchedAt - a[1].fetchedAt)
      .slice(0, CACHE_MAX)
      .map(([k, v]) => [k, { ...v, related: v.related.slice(0, 10) }]);
    lsSet(CACHE_KEY, Object.fromEntries(entries));
  }, 1000);
}

// Concurrent lookups of the same song share one request (e.g. touch-start warm-up + the tap itself).
const inflight = new Map<string, Promise<VideoInfo>>();

/** Starts resolving a song's stream ahead of time (e.g. as a finger touches it). Cheap and safe to call often. */
export function warm(id: string, opts: { check?: boolean } = { check: true }) {
  if (!navigator.onLine || verifying.has(id)) return;
  if (!opts.check) {
    // Touch-start: just the lookup, so the tap path never waits on an audio check.
    if (!infoCache.has(id) && !inflight.has(id)) getVideoInfo(id).catch(() => {});
    return;
  }
  const c = infoCache.get(id);
  const f = c && pickFormat(c.formats, lib.settings.streamQuality);
  if (f && verified.has(f.url)) return;
  const p = resolveVerified(id, lib.settings.streamQuality)
    .then(() => undefined, () => undefined)
    .finally(() => verifying.delete(id));
  verifying.set(id, p);
}

/** If a background check for this song is running, waits for it (max `ms`) so a tap uses the checked link. */
export async function whenChecked(id: string, ms = 4000) {
  const p = verifying.get(id);
  if (p) await Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
}

const verified = new Set<string>();
const verifying = new Map<string, Promise<void>>();

/** Fetches the first KB of a stream URL: proves this server can actually serve this song, and opens the connection early. */
async function probeAudio(url: string): Promise<boolean> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(`${url}${url.includes("?") ? "&" : "?"}range=0-1023`, { signal: ctrl.signal });
    if (!res.ok) return false;
    return (await res.arrayBuffer()).byteLength > 0;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

/**
 * Resolves a stream and checks it really plays from this server. Some instances
 * can't serve particular songs (the audio request fails even though the lookup
 * worked); finding that out ahead of time avoids a ~2s error + retry on tap.
 * Used for background preparation only, never on the tap path.
 */
export async function resolveVerified(id: string, q: Quality) {
  let r = await resolveStream(id, q);
  if (verified.has(r.format.url)) return r;
  if (await probeAudio(r.format.url)) {
    verified.add(r.format.url);
    record(r.info.origin, "audio", true);
    return r;
  }
  record(r.info.origin, "audio", false, { error: `Can't serve ${id}` });
  forgetVideoInfo(id);
  r = await resolveStream(id, q, { fresh: true, exclude: [r.info.origin] });
  if (await probeAudio(r.format.url)) verified.add(r.format.url);
  return r;
}

/** Rewrites a format URL so it goes through the instance's proxy (googlevideo blocks browsers). */
function proxied(url: string, origin: string): string {
  if (url.startsWith("/")) return origin + url;
  try {
    const u = new URL(url);
    if (u.origin === origin) return url;
    // Some instances return a companion host; keep it if it's not googlevideo.
    if (!u.hostname.endsWith("googlevideo.com")) return url;
    return origin + u.pathname + u.search;
  } catch {
    return url;
  }
}

export async function getVideoInfo(id: string, opts: { signal?: AbortSignal; fresh?: boolean; exclude?: string[] } = {}): Promise<VideoInfo> {
  const cached = infoCache.get(id);
  if (!opts.fresh && cached && validUntil(cached) > Date.now()) return cached;
  if (opts.fresh) return fetchVideoInfo(id, opts);

  let shared = inflight.get(id);
  if (!shared) {
    shared = fetchVideoInfo(id, { exclude: opts.exclude }).finally(() => inflight.delete(id));
    inflight.set(id, shared);
  }
  if (!opts.signal) return shared;
  // A caller that can cancel stops waiting, without cancelling the shared request for others.
  const signal = opts.signal;
  return Promise.race([
    shared,
    new Promise<never>((_, reject) => {
      if (signal.aborted) reject(signal.reason);
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }),
  ]);
}

async function fetchVideoInfo(id: string, opts: { signal?: AbortSignal; exclude?: string[] }): Promise<VideoInfo> {
  const fields = "title,author,authorId,lengthSeconds,adaptiveFormats,recommendedVideos";
  const { data, origin } = await apiFetch<{
    title: string;
    author: string;
    authorId: string;
    lengthSeconds: number;
    adaptiveFormats: { itag: string | number; url: string; type: string; bitrate: string | number; clen?: string }[];
    recommendedVideos?: InvVideo[];
  }>(`/api/v1/videos/${id}?local=true&fields=${fields}`, "api", {
    signal: opts.signal,
    exclude: opts.exclude,
    validate: (d) => {
      const v = d as { adaptiveFormats?: { type?: string }[] };
      if (!Array.isArray(v?.adaptiveFormats) || !v.adaptiveFormats.some((f) => f.type?.startsWith("audio/")))
        throw new Error("No audio formats");
      return d as never;
    },
  });

  const formats: AudioFormat[] = data.adaptiveFormats
    .filter((f) => f.type.startsWith("audio/") && f.url)
    .map((f) => {
      const [mime, rest = ""] = f.type.split(";");
      return {
        itag: Number(f.itag),
        url: proxied(f.url, origin),
        mime: mime.trim(),
        codecs: (rest.match(/codecs="([^"]+)"/) || [])[1] || "",
        bitrate: Number(f.bitrate) || 0,
        clen: Number(f.clen) || 0,
      };
    });

  const info: VideoInfo = {
    origin,
    fetchedAt: Date.now(),
    formats,
    related: (data.recommendedVideos || []).filter(isPlayable).map(toTrack),
    track: { id, title: data.title, author: data.author, authorId: data.authorId, duration: data.lengthSeconds },
  };
  infoCache.set(id, info);
  saveCache();
  return info;
}

export function forgetVideoInfo(id: string) {
  infoCache.delete(id);
  saveCache();
}

let opusSupport: boolean | null = null;
export function canPlayOpus(): boolean {
  if (opusSupport === null) {
    const a = document.createElement("audio");
    opusSupport = a.canPlayType('audio/webm; codecs="opus"') === "probably";
  }
  return opusSupport;
}

/** Preferred itags, AAC/M4A first because iOS plays it natively everywhere. */
function preference(q: Quality): number[] {
  const opus = canPlayOpus();
  switch (q) {
    case "low":
      return opus ? [139, 249, 250, 140, 251] : [139, 140];
    case "normal":
      return opus ? [140, 251, 250, 139] : [140, 139];
    case "high":
      return opus ? [251, 140, 250] : [140, 139];
  }
}

export function pickFormat(formats: AudioFormat[], q: Quality): AudioFormat | undefined {
  for (const itag of preference(q)) {
    const f = formats.find((x) => x.itag === itag);
    if (f) return f;
  }
  // Unknown itags: lowest-bitrate AAC, else anything.
  const aac = formats.filter((f) => f.mime === "audio/mp4").sort((a, b) => a.bitrate - b.bitrate);
  return aac[0] || formats[0];
}

/** Approximate MB per minute for each quality, used for the size hints in Settings. */
export function qualityInfo(q: Quality): { kbps: number; label: string; codec: string } {
  const opus = canPlayOpus();
  if (q === "low") return { kbps: 48, label: "Low", codec: "AAC 48 kbps" };
  if (q === "normal") return { kbps: 128, label: "Normal", codec: "AAC 128 kbps" };
  return opus ? { kbps: 160, label: "High", codec: "Opus 160 kbps" } : { kbps: 128, label: "High", codec: "AAC 128 kbps (best available on this device)" };
}

export async function resolveStream(id: string, q: Quality, opts: { signal?: AbortSignal; fresh?: boolean; exclude?: string[] } = {}) {
  const info = await getVideoInfo(id, opts);
  const format = pickFormat(info.formats, q);
  if (!format) throw new Error("No playable audio");
  return { info, format };
}

/* ---------- radio ---------- */

export async function radio(seed: Track, signal?: AbortSignal): Promise<Track[]> {
  try {
    const { data } = await apiFetch<{ videos: InvVideo[] }>(`/api/v1/mixes/RD${seed.id}`, "radio", {
      signal,
      validate: (d) => {
        const v = d as { videos?: InvVideo[] };
        if (!Array.isArray(v?.videos) || v.videos.length < 2) throw new Error("Empty mix");
        return v as never;
      },
    });
    return data.videos.filter((v) => v.videoId !== seed.id && (v.lengthSeconds || 0) > 0).map(toTrack);
  } catch (e) {
    if (signal?.aborted) throw e;
    // Fallback: "up next" recommendations from the video page.
    const info = await getVideoInfo(seed.id, { signal });
    const related = info.related.filter((t) => t.id !== seed.id);
    const songs = related.filter(looksLikeSong);
    return songs.length ? songs : related;
  }
}


/** Checks one instance end-to-end: search API + stream info + the first KB of audio through its proxy. */
export async function testInstance(origin: string): Promise<{ api: boolean; audio: boolean; ms: number; error?: string }> {
  const started = performance.now();
  const get = async (path: string) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 12000);
    try {
      const res = await fetch(origin + path, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } finally {
      clearTimeout(t);
    }
  };
  let api = false;
  try {
    const res = await get(`/api/v1/videos/jNQXAC9IVRw?local=true&fields=adaptiveFormats`);
    const d = (await res.json()) as { adaptiveFormats?: { type: string; url: string; itag: string }[] };
    const f = d.adaptiveFormats?.find((x) => x.type.startsWith("audio/mp4")) || d.adaptiveFormats?.find((x) => x.type.startsWith("audio/"));
    if (!f) throw new Error("No audio formats");
    api = true;
    record(origin, "api", true, { latency: performance.now() - started });
    const url = proxied(f.url, origin);
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15000);
    try {
      const a = await fetch(`${url}&range=0-1023`, { signal: ctrl.signal });
      if (!a.ok) throw new Error(`Audio HTTP ${a.status}`);
      const b = await a.arrayBuffer();
      if (b.byteLength !== 1024) throw new Error("Audio short read");
    } finally {
      clearTimeout(t);
    }
    record(origin, "audio", true);
    return { api, audio: true, ms: Math.round(performance.now() - started) };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    record(origin, api ? "audio" : "api", false, { error });
    return { api, audio: false, ms: Math.round(performance.now() - started), error };
  }
}
