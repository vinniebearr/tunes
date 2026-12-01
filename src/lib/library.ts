import { createStore, produce, reconcile } from "solid-js/store";
import { createMemo, createRoot } from "solid-js";
import { LIKED_ID, type LibraryData, type Playlist, type Settings, type Track } from "./types";
import { lsGet, lsSet, moveItem, uid } from "./util";

const KEY = "tunes.library.v1";
const RECENT_KEY = "tunes.recent.v1";
const OFFLINE_KEY = "tunes.offline.v1";

export const defaultSettings: Settings = {
  streamQuality: "low",
  downloadQuality: "normal",
  autoplayRadio: true,
  customInstances: [],
  disabledInstances: [],
};

function emptyLibrary(): LibraryData {
  const now = Date.now();
  return {
    version: 1,
    tracks: {},
    playlists: {
      [LIKED_ID]: { id: LIKED_ID, name: "Liked Songs", trackIds: [], createdAt: now, updatedAt: 0 },
    },
    order: [],
    orderUpdatedAt: 0,
    settings: { ...defaultSettings },
    settingsUpdatedAt: 0,
  };
}

function normalize(data: Partial<LibraryData> | null): LibraryData {
  const base = emptyLibrary();
  if (!data || typeof data !== "object") return base;
  const lib: LibraryData = {
    ...base,
    ...data,
    tracks: { ...(data.tracks || {}) },
    playlists: { ...base.playlists, ...(data.playlists || {}) },
    order: Array.isArray(data.order) ? data.order : [],
    settings: { ...defaultSettings, ...(data.settings || {}) },
  };
  // Liked Songs can never be deleted.
  if (lib.playlists[LIKED_ID].deleted) lib.playlists[LIKED_ID] = { ...lib.playlists[LIKED_ID], deleted: false };
  return lib;
}

const [lib, setLib] = createStore<LibraryData>(normalize(lsGet<LibraryData | null>(KEY, null)));
export { lib };

type Listener = (reason: string) => void;
const listeners = new Set<Listener>();
export function onLibraryChange(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function save(reason: string) {
  lsSet(KEY, lib);
  listeners.forEach((fn) => fn(reason));
}

/** Drops metadata for tracks no longer referenced by any playlist. */
function pruneTracks(draft: LibraryData) {
  const used = new Set<string>();
  for (const p of Object.values(draft.playlists)) if (!p.deleted) p.trackIds.forEach((id) => used.add(id));
  for (const id of Object.keys(draft.tracks)) if (!used.has(id)) delete draft.tracks[id];
}

/* ---------- queries ---------- */

export const { playlists, likedIds } = createRoot(() => ({
  playlists: createMemo(() =>
    lib.order.map((id) => lib.playlists[id]).filter((p): p is Playlist => !!p && !p.deleted),
  ),
  likedIds: createMemo(() => new Set(lib.playlists[LIKED_ID]?.trackIds || [])),
}));

export function isLiked(id: string) {
  return likedIds().has(id);
}

export function playlistTracks(pid: string): Track[] {
  const p = lib.playlists[pid];
  if (!p) return [];
  return p.trackIds.map((id) => lib.tracks[id]).filter(Boolean);
}

/**
 * Whether a playlist is kept downloaded on *this device*. Device-local on purpose
 * (not synced): removing downloads on one device must not remove them elsewhere,
 * and a fresh install downloads everything by default.
 */
const [offlineOff, setOfflineOff] = createStore<Record<string, boolean>>(lsGet(OFFLINE_KEY, {}));
export function isOffline(pid: string) {
  return !offlineOff[pid];
}

/** Every track this device should keep downloaded (in an offline-enabled playlist). */
export function wantedOffline(): Set<string> {
  const s = new Set<string>();
  for (const p of Object.values(lib.playlists)) if (!p.deleted && isOffline(p.id)) p.trackIds.forEach((id) => s.add(id));
  return s;
}

export function playlistsContaining(trackId: string): string[] {
  return Object.values(lib.playlists)
    .filter((p) => !p.deleted && p.trackIds.includes(trackId))
    .map((p) => p.id);
}

/* ---------- mutations ---------- */

export function createPlaylist(name: string): string {
  const id = uid();
  const now = Date.now();
  setLib(
    produce((d) => {
      d.playlists[id] = { id, name: name.trim() || "New Playlist", trackIds: [], createdAt: now, updatedAt: now };
      d.order.unshift(id);
      d.orderUpdatedAt = now;
    }),
  );
  save("playlist-create");
  return id;
}

export function renamePlaylist(id: string, name: string) {
  if (id === LIKED_ID || !name.trim()) return;
  setLib("playlists", id, { name: name.trim(), updatedAt: Date.now() });
  save("playlist-rename");
}

export function deletePlaylist(id: string) {
  if (id === LIKED_ID) return;
  const now = Date.now();
  setLib(
    produce((d) => {
      const p = d.playlists[id];
      if (!p) return;
      p.deleted = true;
      p.trackIds = [];
      p.updatedAt = now;
      d.order = d.order.filter((x) => x !== id);
      d.orderUpdatedAt = now;
      pruneTracks(d);
    }),
  );
  save("playlist-delete");
}

export function movePlaylist(from: number, to: number) {
  const visible = playlists().map((p) => p.id);
  const moved = moveItem(visible, from, to);
  setLib(
    produce((d) => {
      d.order = moved;
      d.orderUpdatedAt = Date.now();
    }),
  );
  save("playlist-order");
}

export function setPlaylistOffline(id: string, offline: boolean) {
  setOfflineOff(id, offline ? undefined! : true);
  lsSet(OFFLINE_KEY, offlineOff);
  listeners.forEach((fn) => fn("offline"));
}

export function addToPlaylist(pid: string, track: Track): boolean {
  const p = lib.playlists[pid];
  if (!p || p.deleted || p.trackIds.includes(track.id)) return false;
  setLib(
    produce((d) => {
      d.tracks[track.id] = { ...track };
      const pl = d.playlists[pid];
      // Liked Songs shows newest first, like Spotify / Apple Music.
      if (pid === LIKED_ID) pl.trackIds.unshift(track.id);
      else pl.trackIds.push(track.id);
      pl.updatedAt = Date.now();
    }),
  );
  save("track-add");
  return true;
}

export function removeFromPlaylist(pid: string, trackId: string) {
  setLib(
    produce((d) => {
      const pl = d.playlists[pid];
      if (!pl) return;
      pl.trackIds = pl.trackIds.filter((x) => x !== trackId);
      pl.updatedAt = Date.now();
      pruneTracks(d);
    }),
  );
  save("track-remove");
}

export function moveTrack(pid: string, from: number, to: number) {
  setLib(
    produce((d) => {
      const pl = d.playlists[pid];
      pl.trackIds = moveItem(pl.trackIds, from, to);
      pl.updatedAt = Date.now();
    }),
  );
  save("track-order");
}

export function toggleLike(track: Track): boolean {
  if (isLiked(track.id)) {
    removeFromPlaylist(LIKED_ID, track.id);
    return false;
  }
  addToPlaylist(LIKED_ID, track);
  return true;
}

export function updateSettings(patch: Partial<Settings>) {
  setLib("settings", (s) => ({ ...s, ...patch }));
  setLib("settingsUpdatedAt", Date.now());
  save("settings");
}

/** Replaces the whole library (used by cloud sync merge and backup import). */
export function replaceLibrary(data: LibraryData, reason = "replace") {
  const next = normalize(JSON.parse(JSON.stringify(data)));
  pruneTracks(next);
  setLib(reconcile(next));
  save(reason);
}

export function snapshot(): LibraryData {
  return JSON.parse(JSON.stringify(lib));
}

/* ---------- recently played (device-local, not synced) ---------- */

const [recent, setRecent] = createStore<{ items: Track[] }>({ items: lsGet<Track[]>(RECENT_KEY, []) });
export { recent };

export function addRecent(track: Track) {
  const items = [track, ...recent.items.filter((t) => t.id !== track.id)].slice(0, 60);
  setRecent("items", items);
  lsSet(RECENT_KEY, items);
}

export function knownTrack(id: string): Track | undefined {
  return lib.tracks[id] || recent.items.find((t) => t.id === id);
}
