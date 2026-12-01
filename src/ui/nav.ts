import { createStore, produce } from "solid-js/store";
import { createSignal } from "solid-js";
import type { Track } from "../lib/types";

export type Tab = "home" | "search" | "library" | "settings";
export type Page = { type: "playlist"; id: string } | { type: "downloads" } | { type: "recent" };

const [nav, setNav] = createStore<{ tab: Tab; stacks: Record<Tab, Page[]> }>({
  tab: "home",
  stacks: { home: [], search: [], library: [], settings: [] },
});
export { nav };

export function setTab(tab: Tab) {
  // Tapping the active tab again pops to its root, like iOS.
  if (nav.tab === tab) setNav("stacks", tab, []);
  else setNav("tab", tab);
  window.scrollTo({ top: 0 });
}

export function push(page: Page) {
  setNav(produce((n) => void n.stacks[n.tab].push(page)));
  window.scrollTo({ top: 0 });
}

export function pop() {
  setNav(produce((n) => void n.stacks[n.tab].pop()));
}

export const topPage = () => {
  const s = nav.stacks[nav.tab];
  return s[s.length - 1] as Page | undefined;
};

/* ---------- sheets / overlays ---------- */

export type Sheet =
  | { type: "track"; track: Track; playlistId?: string; queueIndex?: number }
  | { type: "add"; tracks: Track[] }
  | { type: "prompt"; title: string; value: string; placeholder?: string; action: string; onSubmit: (v: string) => void }
  | { type: "confirm"; title: string; message: string; action: string; destructive?: boolean; onConfirm: () => void }
  | { type: "playlist"; id: string };

const [sheet, setSheet] = createSignal<Sheet | null>(null);
export { sheet };
export const openSheet = (s: Sheet) => setSheet(s);
export const closeSheet = () => setSheet(null);

export const [nowPlayingOpen, setNowPlayingOpen] = createSignal(false);
export const [queueOpen, setQueueOpen] = createSignal(false);
