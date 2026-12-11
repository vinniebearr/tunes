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

export const LIKED_ID = "liked";
