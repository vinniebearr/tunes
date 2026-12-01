/**
 * Playback engine. One <audio> element for the app's lifetime (iOS keeps the
 * background audio session alive only while the same element keeps playing).
 *
 * Every track is looked up in local storage first; only songs that aren't
 * saved are streamed, at the (low by default) streaming quality.
 */
import { createStore, produce } from "solid-js/store";
import { batch as solidBatch } from "solid-js";
import { addRecent, lib } from "./library";
import { getAudio, saved } from "./storage";
import { forgetVideoInfo, getVideoInfo, radio, resolveStream } from "./yt";
import type { Track } from "./types";
import { cleanAuthor, cleanTitle, lsGet, lsSet, moveItem, shuffleArray, thumb } from "./util";
import { toast } from "./toast";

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
let objectUrl: string | null = null;
let loadToken = 0;
let streamRetried = false;

function persist() {
  lsSet(QUEUE_KEY, {
    queue: player.queue.slice(0, 500),
    index: player.index,
    time: audio.currentTime || player.time,
    shuffle: player.shuffle,
    repeat: player.repeat,
  });
}

/* ---------- loading ---------- */

async function load(index: number, opts: { autoplay?: boolean; startAt?: number } = {}): Promise<void> {
  const track = player.queue[index];
  if (!track) return;
  const token = ++loadToken;
  setPlayer({ index, loading: true, time: opts.startAt || 0, duration: track.duration || 0 });
  setMediaSession(track);
  persist();

  let src: string | null = null;
  let source: "local" | "stream" = "local";
  try {
    const blob = await getAudio(track.id);
    if (token !== loadToken) return;
    if (blob) {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = URL.createObjectURL(blob);
      src = objectUrl;
    } else if (!navigator.onLine) {
      toast(`“${cleanTitle(track.title)}” isn't downloaded`);
      setPlayer("loading", false);
      return skipToPlayable(index, opts.autoplay);
    } else {
      const { format, info } = await resolveStream(track.id, lib.settings.streamQuality);
      if (token !== loadToken) return;
      lastOrigin[track.id] = info.origin;
      src = format.url;
      source = "stream";
    }
  } catch (e) {
    if (token !== loadToken) return;
    setPlayer("loading", false);
    toast(e instanceof Error ? e.message : "Couldn't play this song");
    return;
  }

  loadedId = track.id;
  streamRetried = false;
  setPlayer("source", source);
  audio.src = src;
  if (opts.startAt) {
    const seek = () => {
      audio.currentTime = opts.startAt!;
      audio.removeEventListener("loadedmetadata", seek);
    };
    audio.addEventListener("loadedmetadata", seek);
  }
  if (opts.autoplay !== false) {
    try {
      await audio.play();
    } catch (e) {
      if (token === loadToken && (e as DOMException).name !== "AbortError") setPlayer({ loading: false, playing: false });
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

function prefetchNext() {
  const next = player.queue[player.index + 1];
  if (next && !saved[next.id] && navigator.onLine) getVideoInfo(next.id).catch(() => {});
}

/* ---------- audio element events ---------- */

audio.addEventListener("playing", () => {
  setPlayer({ playing: true, loading: false });
  const t = current();
  if (t && audio.src !== SILENCE) addRecent(t);
  prefetchNext();
  updatePosition();
});
audio.addEventListener("pause", () => {
  setPlayer("playing", false);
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
  next(true);
});
audio.addEventListener("error", async () => {
  if (!loadedId || audio.src === SILENCE || !audio.src) return;
  const id = loadedId;
  if (player.source === "stream" && !streamRetried && navigator.onLine) {
    // Expired or blocked stream URL: resolve again on another instance.
    streamRetried = true;
    const failed = forgetAndGetOrigin(id);
    try {
      const { format } = await resolveStream(id, lib.settings.streamQuality, { fresh: true, exclude: failed ? [failed] : [] });
      if (loadedId !== id) return;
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

const lastOrigin: Record<string, string> = {};
function forgetAndGetOrigin(id: string) {
  forgetVideoInfo(id);
  return lastOrigin[id];
}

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
  load(index);
}

/** Plays one song (e.g. from search) and fills the queue with its radio. */
export function playTrack(track: Track) {
  unlock();
  setPlayer({ queue: [track], index: 0, original: null });
  load(0);
  if (lib.settings.autoplayRadio && navigator.onLine) appendRadio(track, true);
}

export async function startRadio(track: Track) {
  unlock();
  setPlayer({ queue: [track], index: 0, original: null, shuffle: false });
  load(0);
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
    prefetchNext();
    return true;
  } catch (e) {
    toast("Couldn't load radio");
    return false;
  } finally {
    setPlayer("radioLoading", false);
  }
}

export function toggle() {
  unlock();
  const t = current();
  if (!t) return;
  if (loadedId !== t.id) return load(player.index, { startAt: player.time });
  if (audio.paused) audio.play().catch(() => {});
  else audio.pause();
}

export async function next(auto = false) {
  const { index, queue, repeat } = player;
  if (auto && repeat === "one") {
    audio.currentTime = 0;
    audio.play().catch(() => {});
    return;
  }
  let target = index + 1;
  if (!navigator.onLine) {
    while (target < queue.length && !saved[queue[target].id]) target++;
  }
  if (target < queue.length) return load(target);
  if (repeat === "all" && queue.length) {
    let first = 0;
    if (!navigator.onLine) while (first < queue.length && !saved[queue[first].id]) first++;
    if (first < queue.length) return load(first);
  }
  const t = current();
  if (lib.settings.autoplayRadio && navigator.onLine && t) {
    if (await appendRadio(t)) return load(index + 1);
  }
  audio.pause();
  setPlayer({ playing: false });
}

export function prev() {
  if (audio.currentTime > 3 || player.index === 0) {
    audio.currentTime = 0;
    return;
  }
  load(player.index - 1);
}

export function playAt(i: number) {
  unlock();
  load(i);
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

export function initPlayer() {
  if ("mediaSession" in navigator) {
    const ms = navigator.mediaSession;
    const set = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(a, h);
      } catch {
        /* unsupported action */
      }
    };
    set("play", () => toggle());
    set("pause", () => audio.pause());
    set("previoustrack", () => prev());
    set("nexttrack", () => next());
    set("seekto", (d) => d.seekTime != null && seek(d.seekTime));
    // Leaving seekforward/seekbackward unset makes iOS show skip buttons instead of ±10s.
    set("seekforward", null);
    set("seekbackward", null);
  }
  const t = current();
  if (t) setMediaSession(t);
  window.addEventListener("pagehide", persist);
}
