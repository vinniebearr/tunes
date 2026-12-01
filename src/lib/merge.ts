import { LIKED_ID, type LibraryData } from "./types";

const TOMBSTONE_TTL = 120 * 24 * 3600 * 1000;

/**
 * Merges two libraries. Each playlist is last-write-wins by its `updatedAt`
 * (deletions are tombstones, so they win when newer). Playlist order and
 * settings are last-write-wins as a whole. Only metadata, never audio.
 */
export function mergeLibraries(local: LibraryData, remote: LibraryData): LibraryData {
  const now = Date.now();
  const playlists: LibraryData["playlists"] = {};
  const ids = new Set([...Object.keys(local.playlists || {}), ...Object.keys(remote.playlists || {})]);
  for (const id of ids) {
    const a = local.playlists?.[id];
    const b = remote.playlists?.[id];
    const winner = !a ? b! : !b ? a : (b.updatedAt || 0) > (a.updatedAt || 0) ? b : a;
    if (winner.deleted && now - winner.updatedAt > TOMBSTONE_TTL && id !== LIKED_ID) continue;
    playlists[id] = { ...winner, trackIds: [...winner.trackIds] };
  }

  const localOrderWins = (local.orderUpdatedAt || 0) >= (remote.orderUpdatedAt || 0);
  const baseOrder = localOrderWins ? local.order : remote.order;
  const alive = (id: string) => id !== LIKED_ID && playlists[id] && !playlists[id].deleted;
  const order = [...new Set(baseOrder || [])].filter(alive);
  const missing = Object.values(playlists)
    .filter((p) => alive(p.id) && !order.includes(p.id))
    .sort((x, y) => y.createdAt - x.createdAt)
    .map((p) => p.id);
  order.unshift(...missing);

  const localSettingsWin = (local.settingsUpdatedAt || 0) >= (remote.settingsUpdatedAt || 0);

  const tracks = { ...(remote.tracks || {}), ...(local.tracks || {}) };
  const used = new Set<string>();
  for (const p of Object.values(playlists)) if (!p.deleted) p.trackIds.forEach((t) => used.add(t));
  for (const id of Object.keys(tracks)) if (!used.has(id)) delete tracks[id];

  return {
    version: 1,
    tracks,
    playlists,
    order,
    orderUpdatedAt: Math.max(local.orderUpdatedAt || 0, remote.orderUpdatedAt || 0),
    settings: { ...(localSettingsWin ? local.settings : remote.settings) },
    settingsUpdatedAt: Math.max(local.settingsUpdatedAt || 0, remote.settingsUpdatedAt || 0),
  };
}

/** JSON with sorted keys, for cheap "did anything change" comparisons. */
export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

export function looksLikeLibrary(d: unknown): d is LibraryData {
  const x = d as LibraryData;
  return !!x && typeof x === "object" && typeof x.playlists === "object" && typeof x.tracks === "object";
}
