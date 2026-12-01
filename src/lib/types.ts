export interface Track {
  id: string; // YouTube video id
  title: string;
  author: string;
  authorId?: string;
  duration: number; // seconds
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
  /** Tombstone so deletions propagate through cloud sync. */
  deleted?: boolean;
}

export type Quality = "low" | "normal" | "high";

export interface Settings {
  streamQuality: Quality;
  downloadQuality: Quality;
  autoplayRadio: boolean;
  customInstances: string[];
  disabledInstances: string[];
}

/** Everything that is synced (metadata only, never audio). */
export interface LibraryData {
  version: 1;
  tracks: Record<string, Track>;
  playlists: Record<string, Playlist>;
  /** Display order of user playlists (Liked Songs is always pinned first). */
  order: string[];
  orderUpdatedAt: number;
  settings: Settings;
  settingsUpdatedAt: number;
}

export const LIKED_ID = "liked";
