import { createStore } from "solid-js/store";
import { createSignal } from "solid-js";
import type { Track } from "../lib/types";

export type Tab = "search" | "foryou" | "downloads" | "settings";

/** `old`: the Old library page is open on top of the Downloads tab. */
const [nav, setNav] = createStore<{ tab: Tab; old: boolean }>({ tab: "search", old: false });
export { nav };

export function setTab(tab: Tab) {
  // Tapping the active tab again goes back to its root, like iOS.
  if (nav.tab === tab) setNav("old", false);
  else setNav("tab", tab);
  window.scrollTo({ top: 0 });
}

export function openOldLibrary() {
  setNav("old", true);
  window.scrollTo({ top: 0 });
}

export function pop() {
  setNav("old", false);
}

/* ---------- sheets / overlays ---------- */

export type Sheet =
  | { type: "track"; track: Track; queueIndex?: number }
  | { type: "confirm"; title: string; message: string; action: string; destructive?: boolean; onConfirm: () => void };

const [sheet, setSheet] = createSignal<Sheet | null>(null);
export { sheet };
export const openSheet = (s: Sheet) => setSheet(s);
export const closeSheet = () => setSheet(null);

export const [nowPlayingOpen, setNowPlayingOpen] = createSignal(false);
export const [queueOpen, setQueueOpen] = createSignal(false);
