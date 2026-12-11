/**
 * Playback engine. One <audio> element for the app's lifetime (iOS keeps the
 * background audio session alive only while the same element keeps playing).
 *
 * Every track is looked up in local storage first; only songs that aren't
 * saved are streamed, at the (low by default) streaming quality.
 *
 * Songs next to the current one (next + previous) are prepared ahead of time:
 * saved songs get an object URL, others a resolved stream URL. Switching to a
 * prepared song is fully synchronous — set src, call play() — with no storage
 * or network wait. That matters on iPhone: with the screen locked, iOS may
 * suspend storage reads, so any async gap between one song ending and the next
 * starting leaves the lock screen showing the next song while nothing plays.
 */
import { createStore, produce } from "solid-js/store";
import { batch as solidBatch } from "solid-js";
import { addRecent, lib } from "./library";
import { getAudio, saved } from "./storage";
import { forgetVideoInfo, radio, resolveStream, resolveVerified, whenChecked } from "./yt";
import type { Track } from "./types";
import { cleanAuthor, cleanTitle, lsGet, lsSet, moveItem, shuffleArray, thumb } from "./util";
import { toast } from "./toast";
import { log } from "./log";

export type Repeat = "off" | "all" | "one";

interface PlayerState {
  queue: Track[];
  index: number;
  original: Track[] | null;
  shuffle: boolean;
  repeat: Repeat;
  playing: boolean;
  loading: boolean;
  time: number;
  duration: number;
  source: "local" | "stream" | null;
  radioLoading: boolean;
}

const QUEUE_KEY = "tunes.queue.v1";
const restored = lsGet<{ queue: Track[]; index: number; time: number; shuffle: boolean; repeat: Repeat } | null>(QUEUE_KEY, null);

const [player, setPlayer] = createStore<PlayerState>({
  queue: restored?.queue || [],
  index: restored?.index ?? 0,
  original: null,
  shuffle: restored?.shuffle || false,
  repeat: restored?.repeat || "off",
  playing: false,
  loading: false,
  time: restored?.time || 0,
  duration: 0,
  source: null,
  radioLoading: false,
});
export { player };

export const current = () => player.queue[player.index] as Track | undefined;

export const audio = new Audio();
audio.preload = "auto";
audio.setAttribute("playsinline", "");
audio.setAttribute("webkit-playsinline", "");

// 0.1s of silence; played synchronously inside the first tap to unlock audio on iOS.
const SILENCE =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQQAAACAgICA";
let unlocked = false;
function unlock() {
  if (unlocked) return;
  unlocked = true;
  audio.src = SILENCE;
  audio.play().catch(() => {});
}

let loadedId: string | null = null;
let loadToken = 0;
let streamRetried = false;
let startedAt = 0; // when the current song was requested, to log time-to-sound
const lastOrigin: Record<string, string> = {};

/*
 * Interruptions (a call, another app's video, Bluetooth disconnecting) pause
 * the audio element from outside the app. On iOS, a plain play() afterwards
 * can be "accepted" yet stay silent until the element seeks, which is why
 * dragging the scrubber used to be the only way back. So pauses we didn't ask
 * for are remembered, and resuming re-seeks and then verifies time is moving.
 */
let interrupted = false;
let ourPauseUntil = 0; // pause events before this time were caused by us (user pause, src switch)
function expectPause(ms = 600) {
  ourPauseUntil = performance.now() + ms;
}

interface Prepared {
  src: string;
  source: "local" | "stream";
  at: number;
  origin?: string;
}
const prepared = new Map<string, Prepared>();
const blobUrls = new Map<string, string>();
const STREAM_TTL = 2 * 3600 * 1000;

function persist() {
  lsSet(QUEUE_KEY, {
    queue: player.queue.slice(0, 500),
    index: player.index,
    time: audio.currentTime || player.time,
    shuffle: player.shuffle,
    repeat: player.repeat,
  });
  schedulePrepare();
}

function blobUrl(id: string, blob: Blob): string {
  let url = blobUrls.get(id);
  if (!url) {
    url = URL.createObjectURL(blob);
    blobUrls.set(id, url);
  }
  return url;
}

/* ---------- loading (async path: first song, or anything not prepared) ---------- */

async function load(index: number, opts: { autoplay?: boolean; startAt?: number } = {}): Promise<void> {
  const track = player.queue[index];
  if (!track) return;
  const token = ++loadToken;
  const started = performance.now();
  startedAt = started;
  setPlayer({ index, loading: true, time: opts.startAt || 0, duration: track.duration || 0 });
  setMediaSession(track);
  persist();

  let src: string;
  let source: "local" | "stream" = "local";
  try {
    let blob: Blob | null;
    try {
      blob = await getAudio(track.id);
    } catch (e) {
      // Saved, but the file couldn't be read right now. Never fall back to streaming a saved song.
      if (token !== loadToken) return;
      log(`read failed ${track.id}: ${e instanceof Error ? e.message : e}`);
      setPlayer("loading", false);
      toast("Couldn't read this saved song, skipping");
      if (opts.autoplay !== false) next(true);
      return;
    }
    if (token !== loadToken) return;
    if (blob) {
      src = blobUrl(track.id, blob);
    } else if (!navigator.onLine) {
      toast(`“${cleanTitle(track.title)}” needs internet to play`);
      setPlayer("loading", false);
      return skipToPlayable(index, opts.autoplay);
    } else {
      await whenChecked(track.id);
      if (token !== loadToken) return;
      const { format, info } = await resolveStream(track.id, lib.settings.streamQuality);
      if (token !== loadToken) return;
      lastOrigin[track.id] = info.origin;
      src = format.url;
      source = "stream";
    }
  } catch (e) {
    if (token !== loadToken) return;
    log(`load failed ${track.id}: ${e instanceof Error ? e.message : e}`);
    setPlayer("loading", false);
    toast(e instanceof Error ? e.message : "Couldn't play this song");
    return;
  }

  loadedId = track.id;
  streamRetried = false;
  setPlayer("source", source);
  log(`load ${source} ${track.id} (${Math.round(performance.now() - started)}ms)`);
  expectPause();
  interrupted = false;
  audio.src = src;
  if (opts.startAt) {
    const seekTo = () => {
      audio.currentTime = opts.startAt!;
      audio.removeEventListener("loadedmetadata", seekTo);
    };
    audio.addEventListener("loadedmetadata", seekTo);
  }
  if (opts.autoplay !== false) {
    try {
      await audio.play();
    } catch (e) {
      if (token === loadToken && (e as DOMException).name !== "AbortError") {
        log(`play() rejected: ${(e as Error).name}`);
        setPlayer({ loading: false, playing: false });
      }
    }
  } else {
    setPlayer("loading", false);
  }
}

/** When offline, jump to the next song in the queue that is saved on the device. */
function skipToPlayable(from: number, autoplay?: boolean): Promise<void> | void {
  for (let i = from + 1; i < player.queue.length; i++) {
    if (saved[player.queue[i].id]) return load(i, { autoplay });
  }
  setPlayer("playing", false);
}

/* ---------- preparing neighbours (sync path) ---------- */

/** Where "next" goes, following repeat-all and (when offline) only saved songs. Radio not included. */
function nextTarget(): number | null {
  const { index, queue, repeat } = player;
  const ok = (i: number) => navigator.onLine || !!saved[queue[i].id];
  for (let i = index + 1; i < queue.length; i++) if (ok(i)) return i;
  if (repeat === "all") for (let i = 0; i < queue.length; i++) if (ok(i)) return i;
  return null;
}

function isFresh(p: Prepared | undefined): p is Prepared {
  return !!p && (p.source === "local" || (navigator.onLine && Date.now() - p.at < STREAM_TTL));
}

async function prepare(t: Track) {
  if (isFresh(prepared.get(t.id))) return;
  try {
    const blob = saved[t.id] ? await getAudio(t.id) : null;
    if (blob) {
      prepared.set(t.id, { src: blobUrl(t.id, blob), source: "local", at: Date.now() });
    } else if (navigator.onLine) {
      const { format, info } = await resolveVerified(t.id, lib.settings.streamQuality);
      prepared.set(t.id, { src: format.url, source: "stream", at: Date.now(), origin: info.origin });
    }
  } catch {
    /* it will be loaded the normal way */
  }
}

let prepTimer: ReturnType<typeof setTimeout> | undefined;
function schedulePrepare() {
  clearTimeout(prepTimer);
  prepTimer = setTimeout(prepareNeighbours, 250);
}

const AHEAD_LOCAL = 25; // saved songs: object URLs are cheap, and while locked we may not get another chance
const AHEAD_STREAM = 2; // stream URLs expire, so only the next couple

/** Upcoming queue positions in play order (wrapping for repeat-all), skipping unsaved songs when offline. */
function upcoming(): number[] {
  const { index, queue, repeat } = player;
  const out: number[] = [];
  const order = [...Array(queue.length).keys()].slice(index + 1);
  if (repeat === "all") order.push(...[...Array(index).keys()]);
  let streams = 0;
  for (const i of order) {
    const local = !!saved[queue[i].id];
    if (!local && (!navigator.onLine || streams >= AHEAD_STREAM)) continue;
    if (!local) streams++;
    out.push(i);
    if (out.length >= AHEAD_LOCAL + AHEAD_STREAM) break;
  }
  return out;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | void> {
  return Promise.race([p, new Promise<void>((r) => setTimeout(r, ms))]);
}

async function prepareNeighbours() {
  const { queue, index } = player;
  const keep = new Set<string>();
  const cur = queue[index];
  if (cur) keep.add(cur.id);
  const targets = [...upcoming(), index > 0 ? index - 1 : -1]
    .filter((i) => i >= 0 && i !== index && !!queue[i])
    .map((i) => queue[i]);
  targets.forEach((t) => keep.add(t.id));
  // Release URLs that are no longer next to the current song.
  for (const id of [...prepared.keys()]) if (!keep.has(id)) prepared.delete(id);
  for (const [id, url] of blobUrls) {
    if (!keep.has(id)) {
      URL.revokeObjectURL(url);
      blobUrls.delete(id);
    }
  }
  // In parallel, each with a timeout, so one stuck read can't hold up the rest.
  await Promise.all(targets.map((t) => withTimeout(prepare(t), 8000)));
}

/** Starts a prepared song synchronously (no awaits before play()). Returns false if not prepared. */
function startPrepared(i: number): boolean {
  const t = player.queue[i];
  const p = t ? prepared.get(t.id) : undefined;
  if (!t || !isFresh(p)) return false;
  ++loadToken;
  startedAt = performance.now();
  loadedId = t.id;
  streamRetried = false;
  if (p.origin) lastOrigin[t.id] = p.origin;
  expectPause();
  interrupted = false;
  audio.src = p.src;
  const playing = audio.play();
  setPlayer({ index: i, loading: true, time: 0, duration: t.duration || 0, source: p.source });
  setMediaSession(t);
  persist();
  log(`start prepared ${p.source} ${t.id}`);
  playing.catch((e: DOMException) => {
    if (e.name === "AbortError") return;
    log(`play() rejected: ${e.name}`);
    setPlayer({ loading: false, playing: false });
  });
  return true;
}

/** Instant if prepared, otherwise the normal async load. */
function go(i: number) {
  if (!startPrepared(i)) return load(i);
}

/* ---------- audio element events ---------- */

audio.addEventListener("playing", () => {
  setPlayer({ playing: true, loading: false });
  if (audio.src === SILENCE) return;
  const t = current();
  if (t) addRecent(t);
  if (startedAt) {
    log(`sound after ${Math.round(performance.now() - startedAt)}ms (${player.source})`);
    startedAt = 0;
  }
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
  // iOS can ignore handlers registered before playback started (and then shows ±10s buttons).
  registerMediaHandlers();
  updatePosition();
  schedulePrepare();
  // On the last song, fetch radio now (while awake) so the next song is ready in time.
  const { index, queue, repeat } = player;
  if (t && index === queue.length - 1 && repeat === "off" && lib.settings.autoplayRadio && navigator.onLine && !player.radioLoading) {
    appendRadio(t);
  }
});
audio.addEventListener("pause", () => {
  if (audio.src !== SILENCE && !audio.ended && performance.now() > ourPauseUntil) {
    interrupted = true;
    log(`interrupted at ${audio.currentTime.toFixed(1)}s (paused by the system)`);
  }
  setPlayer("playing", false);
  if ("mediaSession" in navigator && audio.src !== SILENCE) navigator.mediaSession.playbackState = "paused";
  persist();
});
audio.addEventListener("waiting", () => setPlayer("loading", true));
audio.addEventListener("canplay", () => setPlayer("loading", false));
audio.addEventListener("durationchange", () => {
  if (isFinite(audio.duration) && audio.duration > 0) setPlayer("duration", audio.duration);
  updatePosition();
});
let lastPersist = 0;
audio.addEventListener("timeupdate", () => {
  if (audio.src === SILENCE) return;
  setPlayer("time", audio.currentTime);
  if (Date.now() - lastPersist > 5000) {
    lastPersist = Date.now();
    persist();
    updatePosition();
  }
});
audio.addEventListener("ended", () => {
  if (audio.src === SILENCE) return;
  log("ended");
  // Starts the next song synchronously when it's prepared (see top of file).
  next(true);
});
audio.addEventListener("error", async () => {
  if (!loadedId || audio.src === SILENCE || !audio.src) return;
  const id = loadedId;
  log(`audio error ${id} (${player.source}): ${audio.error?.code ?? "?"} ${audio.error?.message ?? ""}`);
  prepared.delete(id);
  if (player.source === "stream" && !streamRetried && navigator.onLine) {
    // Expired or blocked stream URL: resolve again on another instance.
    streamRetried = true;
    forgetVideoInfo(id);
    const failed = lastOrigin[id];
    try {
      const { format, info } = await resolveStream(id, lib.settings.streamQuality, { fresh: true, exclude: failed ? [failed] : [] });
      if (loadedId !== id) return;
      lastOrigin[id] = info.origin;
      const at = audio.currentTime;
      audio.src = format.url;
      audio.currentTime = at;
      await audio.play();
      return;
    } catch {
      /* fall through */
    }
  }
  toast("Playback failed, skipping");
  setPlayer({ loading: false });
  next(true);
});

/* ---------- controls ---------- */

export function playList(tracks: Track[], start = 0, opts: { shuffle?: boolean } = {}) {
  if (!tracks.length) return;
  unlock();
  let queue = tracks.slice();
  let index = start;
  let original: Track[] | null = null;
  const shuffle = opts.shuffle ?? player.shuffle;
  if (shuffle) {
    original = queue;
    const first = opts.shuffle && start === 0 ? queue[Math.floor(Math.random() * queue.length)] : queue[start];
    queue = [first, ...shuffleArray(queue.filter((t) => t !== first))];
    index = 0;
  }
  setPlayer({ queue, index, original, shuffle });
  go(index);
}

/** Plays one song (e.g. from search) and fills the queue with its radio. */
export function playTrack(track: Track) {
  unlock();
  setPlayer({ queue: [track], index: 0, original: null });
  go(0);
  if (lib.settings.autoplayRadio && navigator.onLine) appendRadio(track, true);
}

export async function startRadio(track: Track) {
  unlock();
  setPlayer({ queue: [track], index: 0, original: null, shuffle: false });
  go(0);
  await appendRadio(track, true);
}

async function appendRadio(seed: Track, replaceUpcoming = false): Promise<boolean> {
  setPlayer("radioLoading", true);
  try {
    const tracks = await radio(seed);
    const known = new Set(player.queue.map((t) => t.id));
    const fresh = tracks.filter((t) => !known.has(t.id));
    if (!fresh.length) return false;
    setPlayer(
      produce((s) => {
        if (replaceUpcoming) s.queue.splice(s.index + 1);
        s.queue.push(...fresh);
      }),
    );
    persist();
    return true;
  } catch {
    toast("Couldn't load radio");
    return false;
  } finally {
    setPlayer("radioLoading", false);
  }
}

export function toggle() {
  if (audio.paused || !player.playing) return play();
  pause();
}

export function pause() {
  expectPause();
  audio.pause();
}

/** Play/resume. Always plays (never toggles), so lock-screen Play can't turn into Pause. */
export function play() {
  unlock();
  const t = current();
  if (!t) return;
  if (loadedId !== t.id || !audio.src || audio.src === SILENCE) return load(player.index, { startAt: player.time });
  return resume();
}

async function resume() {
  const at = audio.currentTime;
  const wasInterrupted = interrupted;
  interrupted = false;
  log(`resume at ${at.toFixed(1)}s${wasInterrupted ? " after interruption" : ""}`);
  // The same thing dragging the scrubber does: a seek wakes WebKit's media pipeline.
  if (wasInterrupted && isFinite(at)) audio.currentTime = at;
  try {
    await audio.play();
  } catch (e) {
    log(`resume play() rejected: ${(e as Error).name}, reloading`);
    return reloadAt(at);
  }
  watchResume(at, loadToken);
}

/** After resuming, make sure time actually moves; if not, nudge, then reload at the same spot. */
function watchResume(from: number, token: number) {
  const stuck = () =>
    token === loadToken && !audio.paused && audio.readyState >= 3 /* has data */ && Math.abs(audio.currentTime - from) < 0.25;
  setTimeout(() => {
    if (!stuck()) return;
    log("silent after resume, re-seeking");
    audio.currentTime = audio.currentTime;
    setTimeout(() => {
      if (!stuck()) return;
      log("still silent, reloading the song at the same spot");
      reloadAt(from);
    }, 1500);
  }, 1500);
}

/** Rebuilds the source from scratch (fresh object URL / stream URL) and continues at `at`. */
function reloadAt(at: number) {
  const t = current();
  if (!t) return;
  prepared.delete(t.id);
  const url = blobUrls.get(t.id);
  if (url) {
    URL.revokeObjectURL(url);
    blobUrls.delete(t.id);
  }
  if (player.source === "stream") forgetVideoInfo(t.id);
  loadedId = null;
  return load(player.index, { startAt: at });
}

export async function next(auto = false) {
  if (auto && player.repeat === "one") {
    audio.currentTime = 0;
    audio.play().catch(() => {});
    return;
  }
  const target = nextTarget();
  if (target !== null) return go(target);
  const t = current();
  const index = player.index;
  if (lib.settings.autoplayRadio && navigator.onLine && t) {
    if (await appendRadio(t)) return go(index + 1);
  }
  pause();
  setPlayer({ playing: false });
}

export function prev() {
  if (audio.currentTime > 3 || player.index === 0) {
    audio.currentTime = 0;
    updatePosition();
    return;
  }
  go(player.index - 1);
}

export function playAt(i: number) {
  unlock();
  go(i);
}

export function seek(t: number) {
  if (!isFinite(t)) return;
  audio.currentTime = t;
  setPlayer("time", t);
  updatePosition();
}

export function playNext(track: Track) {
  setPlayer(
    produce((s) => {
      const existing = s.queue.findIndex((t, i) => t.id === track.id && i > s.index);
      if (existing >= 0) s.queue.splice(existing, 1);
      s.queue.splice(s.index + 1, 0, track);
    }),
  );
  if (player.queue.length === 1) load(0);
  persist();
  toast("Playing next");
}

export function addToQueue(track: Track) {
  setPlayer(produce((s) => void s.queue.push(track)));
  if (player.queue.length === 1) load(0);
  persist();
  toast("Added to queue");
}

export function removeFromQueue(i: number) {
  if (i === player.index) return;
  setPlayer(
    produce((s) => {
      s.queue.splice(i, 1);
      if (i < s.index) s.index--;
    }),
  );
  persist();
}

export function moveInQueue(from: number, to: number) {
  setPlayer(
    produce((s) => {
      const cur = s.queue[s.index];
      s.queue = moveItem(s.queue, from, to);
      s.index = s.queue.indexOf(cur);
    }),
  );
  persist();
}

export function clearUpcoming() {
  setPlayer(produce((s) => void s.queue.splice(s.index + 1)));
  persist();
}

export function toggleShuffle() {
  solidBatch(() => {
    const cur = current();
    if (!player.shuffle) {
      const upcoming = player.queue.slice(player.index + 1);
      setPlayer({
        original: player.queue.slice(),
        queue: [...player.queue.slice(0, player.index + 1), ...shuffleArray(upcoming)],
        shuffle: true,
      });
    } else {
      const orig = player.original;
      if (orig && cur) {
        const known = new Set(orig.map((t) => t.id));
        const extra = player.queue.filter((t) => !known.has(t.id));
        const queue = [...orig, ...extra];
        setPlayer({ queue, index: Math.max(0, queue.findIndex((t) => t.id === cur.id)), original: null, shuffle: false });
      } else setPlayer({ shuffle: false, original: null });
    }
  });
  persist();
}

export function cycleRepeat() {
  setPlayer("repeat", player.repeat === "off" ? "all" : player.repeat === "all" ? "one" : "off");
  persist();
}

/* ---------- lock screen / Control Center ---------- */

function setMediaSession(t: Track) {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: cleanTitle(t.title),
    artist: cleanAuthor(t.author),
    album: "Tunes",
    artwork: [
      { src: thumb(t.id, "mq"), sizes: "320x180", type: "image/jpeg" },
      { src: thumb(t.id, "hq"), sizes: "480x360", type: "image/jpeg" },
    ],
  });
}

function updatePosition() {
  if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState) return;
  const d = audio.duration;
  if (!isFinite(d) || d <= 0) return;
  try {
    navigator.mediaSession.setPositionState({ duration: d, position: Math.min(audio.currentTime, d), playbackRate: audio.playbackRate || 1 });
  } catch {
    /* ignore */
  }
}

function registerMediaHandlers() {
  if (!("mediaSession" in navigator)) return;
  const ms = navigator.mediaSession;
  const set = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => {
    try {
      ms.setActionHandler(a, h);
    } catch {
      /* unsupported action */
    }
  };
  set("play", () => play());
  set("pause", () => pause());
  set("previoustrack", () => prev());
  set("nexttrack", () => next());
  set("seekto", (d) => d.seekTime != null && seek(d.seekTime));
  // With seekforward/seekbackward cleared, iOS shows previous/next track buttons instead of ±10s.
  set("seekforward", null);
  set("seekbackward", null);
}

/**
 * A stream whose connection dies doesn't raise an error: the music just goes
 * quiet. If a streamed song makes no progress for 12s, fetch it again and
 * continue from the same spot (a few times at most).
 */
function watchStalls() {
  let lastTime = -1;
  let since = Date.now();
  let retriesFor = "";
  let retries = 0;
  setInterval(() => {
    const moving = audio.currentTime !== lastTime;
    if (moving || audio.paused || player.source !== "stream" || !navigator.onLine || loadedId !== current()?.id) {
      lastTime = audio.currentTime;
      since = Date.now();
      return;
    }
    if (Date.now() - since < 12000) return;
    since = Date.now();
    const id = loadedId!;
    if (retriesFor !== id) {
      retriesFor = id;
      retries = 0;
    }
    if (++retries > 3) return;
    log(`stream stalled at ${lastTime.toFixed(1)}s, fetching it again`);
    reloadAt(lastTime);
  }, 3000);
}

export function initPlayer() {
  watchStalls();
  registerMediaHandlers();
  document.addEventListener("visibilitychange", () => log(`app ${document.visibilityState}`));
  const t = current();
  if (t) setMediaSession(t);
  window.addEventListener("pagehide", persist);
}
