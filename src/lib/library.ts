/**
 * Settings, recently played, and the read-only remains of the old library.
 *
 * Tunes used to have playlists and offline playback. Those are gone, but songs
 * saved by older versions stay on the device until the user has saved them as
 * files and deletes them. Nothing here removes them on its own.
 */
import { createStore, reconcile } from "solid-js/store";
import { LIKED_ID, type Playlist, type Settings, type Track } from "./types";
import { clearSavedAudio } from "./storage";
import { lsGet, lsSet } from "./util";

const KEY = "tunes.library.v1";
const RECENT_KEY = "tunes.recent.v1";

interface LibraryData {
  tracks: Record<string, Track>;
  playlists: Record<string, Playlist>;
  order: string[];
  settings: Settings;
}

const defaultSettings: Settings = {
  streamQuality: "low",
  downloadQuality: "normal",
  autoplayRadio: true,
  customInstances: [],
  disabledInstances: [],
};

const stored = lsGet<Partial<LibraryData> | null>(KEY, null) || {};
const [lib, setLib] = createStore<LibraryData>({
  tracks: stored.tracks || {},
  playlists: stored.playlists || {},
  order: stored.order || [],
  settings: { ...defaultSettings, ...(stored.settings || {}) },
});
export { lib };

export function updateSettings(patch: Partial<Settings>) {
  setLib("settings", (s) => ({ ...s, ...patch }));
  lsSet(KEY, lib);
}

/* ---------- old library ---------- */

/** Playlists from older versions that still have songs, Liked Songs first. */
export function oldPlaylists(): Playlist[] {
  const ids = [LIKED_ID, ...lib.order, ...Object.keys(lib.playlists)];
  return [...new Set(ids)].map((id) => lib.playlists[id]).filter((p) => p && !p.deleted && p.trackIds.length > 0);
}

export function playlistTracks(p: Playlist): Track[] {
  return p.trackIds.map((id) => lib.tracks[id]).filter(Boolean);
}

/** Every song of the old library once. */
export function oldTracks(): Track[] {
  return [...new Set(oldPlaylists().flatMap((p) => p.trackIds))].map((id) => lib.tracks[id]).filter(Boolean);
}

/** Permanently deletes the old playlists and the audio kept inside the app. */
export async function deleteOldLibrary() {
  await clearSavedAudio();
  setLib("playlists", reconcile({}));
  setLib("tracks", reconcile({}));
  setLib("order", []);
  lsSet(KEY, lib);
}

/* ---------- recently played ---------- */

const [recent, setRecent] = createStore<{ items: Track[] }>({ items: lsGet<Track[]>(RECENT_KEY, []) });
export { recent };

export function addRecent(track: Track) {
  const items = [track, ...recent.items.filter((t) => t.id !== track.id)].slice(0, 60);
  setRecent("items", items);
  lsSet(RECENT_KEY, items);
}
