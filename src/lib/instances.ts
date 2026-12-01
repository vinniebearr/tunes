/**
 * Public Invidious instances, with health tracking and automatic rotation.
 *
 * Every request goes through `apiFetch`, which tries instances in order of
 * recent health and moves on when one is down, blocked, or returns garbage.
 * Health is tracked per capability because instances differ: one may serve
 * search but block audio, another may have broken mixes (radio).
 */
import { createStore } from "solid-js/store";
import { lib } from "./library";
import { lsGet, lsSet } from "./util";

export const DEFAULT_INSTANCES = [
  "https://yt.chocolatemoo53.com",
  "https://eu.yt.chocolatemoo53.com",
  // Works for search/audio but currently sends a duplicated CORS header, which browsers reject.
  "https://echostreamz.com",
  "https://invidious.schenkel.eti.br",
  "https://invidious.kemonomimi.nl",
  "https://yt.omada.cafe",
  "https://iv.melmac.space",
  "https://inv.thepixora.com",
  "https://invidious.darkness.services",
  "https://inv.nadeko.net",
  "https://invidious.nerdvpn.de",
];

export type Capability = "api" | "audio" | "radio";

interface Health {
  ok: number;
  fail: number;
  lastOk: number;
  lastFail: number;
  lastError?: string;
  latency?: number;
}

const HEALTH_KEY = "tunes.health.v1";
const DISCOVERED_KEY = "tunes.discovered.v1";
const COOLDOWN = 10 * 60 * 1000;

const [health, setHealth] = createStore<Record<string, Health>>(lsGet(HEALTH_KEY, {}));
export { health };

let discovered: { at: number; list: string[] } = lsGet(DISCOVERED_KEY, { at: 0, list: [] });

function key(origin: string, cap: Capability) {
  return `${origin}|${cap}`;
}

export function normalizeOrigin(input: string): string | null {
  try {
    const u = new URL(input.includes("://") ? input.trim() : `https://${input.trim()}`);
    if (u.protocol !== "https:" && u.hostname !== "localhost") return null;
    return u.origin;
  } catch {
    return null;
  }
}

/** All instances the user hasn't disabled: custom first, then defaults, then auto-discovered. */
export function allInstances(): string[] {
  const s = lib.settings;
  const set = new Set<string>([...s.customInstances, ...DEFAULT_INSTANCES, ...discovered.list]);
  return [...set].filter((o) => !s.disabledInstances.includes(o));
}

export function record(origin: string, cap: Capability, ok: boolean, info?: { error?: string; latency?: number }) {
  const k = key(origin, cap);
  const h: Health = { ...(health[k] || { ok: 0, fail: 0, lastOk: 0, lastFail: 0 }) };
  const now = Date.now();
  if (ok) {
    h.ok++;
    h.lastOk = now;
    h.lastError = undefined;
    if (info?.latency) h.latency = info.latency;
  } else {
    h.fail++;
    h.lastFail = now;
    h.lastError = info?.error;
  }
  setHealth(k, h);
  lsSet(HEALTH_KEY, health);
}

export function healthOf(origin: string, cap: Capability): Health | undefined {
  return health[key(origin, cap)];
}

/** Instances ordered best-first for a capability. Recently failed ones go last (but are still tried). */
export function orderedInstances(cap: Capability): string[] {
  const now = Date.now();
  const list = allInstances();
  const score = (o: string) => {
    const h = health[key(o, cap)] || health[key(o, "api")];
    if (!h) return 0;
    let s = 0;
    if (h.lastOk > h.lastFail) s += 10;
    if (now - h.lastFail < COOLDOWN && h.lastFail > h.lastOk) s -= 20;
    s += Math.min(h.ok, 20) * 0.2 - Math.min(h.fail, 20) * 0.1;
    if (h.latency) s -= Math.min(h.latency / 2000, 2);
    return s;
  };
  // Stable sort keeps the user's custom instances ahead on ties.
  return list.map((o, i) => ({ o, i, s: score(o) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.o);
}

function timeoutSignal(ms: number, outer?: AbortSignal): { signal: AbortSignal; clear: () => void } {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(new DOMException("Timed out", "TimeoutError")), ms);
  const onAbort = () => ctrl.abort(outer?.reason);
  outer?.addEventListener("abort", onAbort, { once: true });
  return {
    signal: ctrl.signal,
    clear: () => {
      clearTimeout(t);
      outer?.removeEventListener("abort", onAbort);
    },
  };
}

export class AllInstancesFailed extends Error {
  constructor(public errors: string[]) {
    super(navigator.onLine ? "All music servers are unavailable right now. Try again or add another instance in Settings." : "You're offline.");
  }
}

/**
 * Fetches JSON from the first healthy instance. `validate` must throw if the
 * payload is unusable, so a broken instance counts as failed and we rotate.
 */
export async function apiFetch<T>(
  path: string,
  cap: Capability,
  opts: { validate?: (d: unknown) => T; signal?: AbortSignal; exclude?: string[]; timeout?: number } = {},
): Promise<{ data: T; origin: string }> {
  const errors: string[] = [];
  for (let round = 0; round < 2; round++) {
    // Excluded instances (ones that just failed for this item) are tried last, not skipped,
    // so a single working instance is never ruled out by a transient error.
    const all = orderedInstances(cap);
    const ex = opts.exclude || [];
    const order = [...all.filter((o) => !ex.includes(o)), ...all.filter((o) => ex.includes(o))];
    for (const origin of order) {
      if (opts.signal?.aborted) throw opts.signal.reason ?? new DOMException("Aborted", "AbortError");
      const started = performance.now();
      const { signal, clear } = timeoutSignal(opts.timeout ?? 12000, opts.signal);
      try {
        const res = await fetch(origin + path, { signal, headers: { Accept: "application/json" } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (json && typeof json === "object" && "error" in json && !Array.isArray(json)) throw new Error(String((json as { error: unknown }).error).slice(0, 120));
        const data = opts.validate ? opts.validate(json) : (json as T);
        record(origin, cap, true, { latency: performance.now() - started });
        return { data, origin };
      } catch (e) {
        if (opts.signal?.aborted) throw e;
        const msg = e instanceof Error ? e.message : String(e);
        record(origin, cap, false, { error: msg });
        errors.push(`${new URL(origin).host}: ${msg}`);
      } finally {
        clear();
      }
    }
    // Everything failed: look for fresh instances once, then go round again.
    if (round === 0 && navigator.onLine && (await discoverInstances())) continue;
    break;
  }
  throw new AllInstancesFailed(errors);
}

/** Pulls the public instance registry for API-enabled instances. Returns true if new ones were found. */
export async function discoverInstances(force = false): Promise<boolean> {
  if (!force && Date.now() - discovered.at < 6 * 3600 * 1000) return false;
  try {
    const res = await fetch("https://api.invidious.io/instances.json?sort_by=health");
    const json = (await res.json()) as [string, { api?: boolean; type?: string; uri?: string }][];
    const list = json
      .filter(([, i]) => i.api && i.type === "https" && i.uri)
      .map(([, i]) => normalizeOrigin(i.uri!))
      .filter((o): o is string => !!o);
    const before = new Set(allInstances());
    discovered = { at: Date.now(), list };
    lsSet(DISCOVERED_KEY, discovered);
    return list.some((o) => !before.has(o));
  } catch {
    discovered = { ...discovered, at: Date.now() };
    lsSet(DISCOVERED_KEY, discovered);
    return false;
  }
}

export function resetHealth() {
  for (const k of Object.keys(health)) setHealth(k, undefined!);
  lsSet(HEALTH_KEY, {});
}
