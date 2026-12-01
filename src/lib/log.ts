/**
 * Small on-device playback log (Settings → Diagnostics), so problems that only
 * happen on the iPhone (e.g. while locked) can be seen and copied afterwards.
 */
import { createSignal } from "solid-js";
import { lsGet, lsSet } from "./util";

const KEY = "tunes.log.v1";
const MAX = 150;

const [entries, setEntries] = createSignal<string[]>(lsGet<string[]>(KEY, []));
export { entries as logEntries };

let saveTimer: ReturnType<typeof setTimeout> | undefined;

export function log(msg: string) {
  const d = new Date();
  const ts = `${d.toLocaleTimeString([], { hour12: false })}.${String(d.getMilliseconds()).padStart(3, "0")}`;
  const vis = typeof document !== "undefined" && document.visibilityState === "hidden" ? " [bg]" : "";
  const line = `${ts}${vis} ${msg}`;
  setEntries((e) => [...e.slice(-(MAX - 1)), line]);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => lsSet(KEY, entries()), 500);
}

export function clearLog() {
  setEntries([]);
  lsSet(KEY, []);
}
