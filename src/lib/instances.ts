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

export type Capability = "api" | "audio" | "radio" | "ping";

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
    // Smoothed response time, so one slow reply doesn't flip the ranking.
    if (info?.latency) h.latency = h.latency ? h.latency * 0.6 + info.latency * 0.4 : info.latency;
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

/**
 * Instances ordered best-first for a capability:
 *   1. working ones (last request succeeded), fastest first by measured response time,
 *   2. never-tried ones,
 *   3. failing ones (recently failed go last, but are still tried).
 */
export function orderedInstances(cap: Capability): string[] {
  const now = Date.now();
  const list = allInstances();
  const rank = (o: string): [number, number] => {
    const h = health[key(o, cap)] || health[key(o, "api")];
    const lat = health[key(o, "ping")]?.latency ?? h?.latency ?? 4000;
    if (!h) return [1, lat];
    if (h.lastOk > h.lastFail) return [0, lat];
    if (now - h.lastFail < COOLDOWN) return [3, lat];
    return [2, lat];
  };
  // Stable sort keeps the user's custom instances ahead on ties.
  return list
    .map((o, i) => ({ o, i, r: rank(o) }))
    .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || a.i - b.i)
    .map((x) => x.o);
}

/**
 * Measures each instance's response time with a tiny request, so the first song
 * after opening the app already goes to the fastest server (e.g. the EU one in Europe).
 * Runs at most every 30 minutes.
 */
let lastProbe = 0;
export async function probeInstances() {
  if (!navigator.onLine || Date.now() - lastProbe < 30 * 60 * 1000) return;
  lastProbe = Date.now();
  await Promise.all(
    allInstances().map(async (o) => {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      const started = performance.now();
      try {
        const res = await fetch(`${o}/api/v1/stats`, { signal: ctrl.signal });
        // Any HTTP answer measures the round trip; only reachability matters here.
        await res.arrayBuffer();
        const k = key(o, "ping");
        const prev = health[k]?.latency;
        const l = performance.now() - started;
        setHealth(k, { ok: 1, fail: 0, lastOk: Date.now(), lastFail: 0, latency: prev ? prev * 0.5 + l * 0.5 : l });
      } catch {
        /* unreachable: ranking falls back to request history */
      } finally {
        clearTimeout(t);
      }
    }),
  );
  lsSet(HEALTH_KEY, health);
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
    const won = await hedged<T>(order, path, cap, opts, errors);
    if (won) return won;
    // Everything failed: look for fresh instances once, then go round again.
    if (round === 0 && navigator.onLine && (await discoverInstances())) continue;
    break;
  }
  throw new AllInstancesFailed(errors);
}

/** How long to wait for an instance before also asking the next one in parallel. */
const HEDGE_MS = 1500;

/**
 * Hedged request: asks the best instance first; if it hasn't answered within
 * HEDGE_MS (or fails), the next one is asked too, and the first valid answer
 * wins (the others are cancelled). One slow server can't stall playback.
 */
function hedged<T>(
  order: string[],
  path: string,
  cap: Capability,
  opts: { validate?: (d: unknown) => T; signal?: AbortSignal; timeout?: number },
  errors: string[],
): Promise<{ data: T; origin: string } | null> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) return reject(opts.signal.reason ?? new DOMException("Aborted", "AbortError"));
    let next = 0;
    let active = 0;
    let done = false;
    let hedgeTimer: ReturnType<typeof setTimeout> | undefined;
    const ctrls = new Set<AbortController>();
    const finish = () => {
      done = true;
      clearTimeout(hedgeTimer);
      ctrls.forEach((c) => c.abort(new DOMException("Superseded", "AbortError")));
      opts.signal?.removeEventListener("abort", onOuterAbort);
    };
    const onOuterAbort = () => {
      if (done) return;
      finish();
      reject(opts.signal!.reason ?? new DOMException("Aborted", "AbortError"));
    };
    opts.signal?.addEventListener("abort", onOuterAbort, { once: true });

    const launch = () => {
      if (done) return;
      clearTimeout(hedgeTimer);
      if (next >= order.length) {
        if (active === 0) {
          finish();
          resolve(null);
        }
        return;
      }
      const origin = order[next++];
      active++;
      hedgeTimer = setTimeout(launch, HEDGE_MS);
      const ctrl = new AbortController();
      ctrls.add(ctrl);
      const timer = setTimeout(() => ctrl.abort(new DOMException("Timed out", "TimeoutError")), opts.timeout ?? 12000);
      const started = performance.now();
      (async () => {
        const res = await fetch(origin + path, { signal: ctrl.signal, headers: { Accept: "application/json" } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (json && typeof json === "object" && "error" in json && !Array.isArray(json)) throw new Error(String((json as { error: unknown }).error).slice(0, 120));
        return opts.validate ? opts.validate(json) : (json as T);
      })()
        .then((data) => {
          record(origin, cap, true, { latency: performance.now() - started });
          if (done) return;
          ctrls.delete(ctrl);
          finish();
          resolve({ data, origin });
        })
        .catch((e) => {
          active--;
          ctrls.delete(ctrl);
          if (done) return; // cancelled because another instance won
          const msg = e instanceof Error ? e.message : String(e);
          record(origin, cap, false, { error: msg });
          errors.push(`${new URL(origin).host}: ${msg}`);
          launch(); // failed: try the next one right away
        })
        .finally(() => clearTimeout(timer));
    };
    launch();
  });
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
