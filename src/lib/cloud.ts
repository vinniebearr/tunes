/**
 * Optional account sync through Supabase (free tier). Talks to Supabase's
 * REST endpoints directly (GoTrue auth + PostgREST) so no SDK is bundled.
 *
 * Only metadata is synced: playlists, Liked Songs, song ids/titles and
 * settings — one JSON row per user, protected by row-level security.
 * Audio never leaves the device.
 */
import { createStore } from "solid-js/store";
import { onLibraryChange, replaceLibrary, snapshot } from "./library";
import { looksLikeLibrary, mergeLibraries, stableStringify } from "./merge";
import type { LibraryData } from "./types";
import { debounce, lsGet, lsSet } from "./util";

interface CloudConfig {
  url: string;
  anonKey: string;
}
interface Session {
  access_token: string;
  refresh_token: string;
  expires_at: number; // epoch seconds
  user: { id: string; email: string };
}

const CONFIG_KEY = "tunes.cloud.config.v1";
const SESSION_KEY = "tunes.cloud.session.v1";
const META_KEY = "tunes.cloud.meta.v1";

const envConfig: CloudConfig | null =
  import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY
    ? { url: String(import.meta.env.VITE_SUPABASE_URL), anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY) }
    : null;

let session: Session | null = lsGet<Session | null>(SESSION_KEY, null);

const [cloud, setCloud] = createStore({
  config: lsGet<CloudConfig | null>(CONFIG_KEY, null) || envConfig,
  fromEnv: !lsGet<CloudConfig | null>(CONFIG_KEY, null) && !!envConfig,
  email: session?.user.email || "",
  status: "idle" as "idle" | "syncing" | "error",
  error: "",
  lastSync: lsGet<{ lastSync: number }>(META_KEY, { lastSync: 0 }).lastSync,
});
export { cloud };

export function setCloudConfig(url: string, anonKey: string) {
  const cfg = url.trim() && anonKey.trim() ? { url: url.trim().replace(/\/+$/, ""), anonKey: anonKey.trim() } : null;
  lsSet(CONFIG_KEY, cfg);
  setCloud({ config: cfg || envConfig, fromEnv: !cfg && !!envConfig });
}

function cfg(): CloudConfig {
  if (!cloud.config) throw new Error("Sync isn't set up yet (see Settings → Account).");
  return cloud.config;
}

async function authRequest(path: string, body: unknown): Promise<Record<string, unknown>> {
  const c = cfg();
  const res = await fetch(`${c.url}/auth/v1/${path}`, {
    method: "POST",
    headers: { apikey: c.anonKey, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(String(json.msg || json.error_description || json.message || json.error || `Error ${res.status}`));
  return json;
}

function storeSession(json: Record<string, unknown>) {
  const user = json.user as { id: string; email: string };
  session = {
    access_token: String(json.access_token),
    refresh_token: String(json.refresh_token),
    expires_at: Number(json.expires_at) || Math.floor(Date.now() / 1000) + Number(json.expires_in || 3600),
    user: { id: user.id, email: user.email },
  };
  lsSet(SESSION_KEY, session);
  setCloud({ email: user.email, error: "" });
}

export async function signUp(email: string, password: string): Promise<"signed-in" | "confirm-email"> {
  const json = await authRequest("signup", { email, password });
  if (json.access_token) {
    storeSession(json);
    await syncNow();
    return "signed-in";
  }
  return "confirm-email";
}

export async function signIn(email: string, password: string) {
  storeSession(await authRequest("token?grant_type=password", { email, password }));
  await syncNow();
}

export async function signOut() {
  const s = session;
  session = null;
  lsSet(SESSION_KEY, null);
  setCloud({ email: "", status: "idle", error: "" });
  if (s && cloud.config) {
    fetch(`${cloud.config.url}/auth/v1/logout`, {
      method: "POST",
      headers: { apikey: cloud.config.anonKey, Authorization: `Bearer ${s.access_token}` },
    }).catch(() => {});
  }
}

export function isSignedIn() {
  return !!session;
}

async function token(): Promise<string> {
  if (!session) throw new Error("Not signed in");
  if (session.expires_at - 60 < Date.now() / 1000) {
    try {
      storeSession(await authRequest("token?grant_type=refresh_token", { refresh_token: session.refresh_token }));
    } catch (e) {
      if (navigator.onLine) {
        await signOut();
        throw new Error("Session expired, please sign in again");
      }
      throw e;
    }
  }
  return session!.access_token;
}

async function rest(path: string, init: RequestInit = {}) {
  const c = cfg();
  const res = await fetch(`${c.url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: c.anonKey,
      Authorization: `Bearer ${await token()}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { message?: string };
    throw new Error(j.message || `Sync error ${res.status}`);
  }
  return res;
}

async function pull(): Promise<LibraryData | null> {
  const res = await rest(`user_data?select=data,updated_at&user_id=eq.${session!.user.id}`);
  const rows = (await res.json()) as { data: unknown }[];
  const d = rows[0]?.data;
  return looksLikeLibrary(d) ? d : null;
}

async function push(data: LibraryData) {
  await rest("user_data?on_conflict=user_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ user_id: session!.user.id, data, updated_at: new Date().toISOString() }),
  });
}

let applying = false;
let inflight: Promise<void> | null = null;
let again = false;

/** Pull → merge → apply locally → push. Safe to call often. */
export function syncNow(): Promise<void> {
  if (!session || !cloud.config) return Promise.resolve();
  if (inflight) {
    again = true;
    return inflight;
  }
  inflight = (async () => {
    setCloud({ status: "syncing", error: "" });
    try {
      do {
        again = false;
        const remote = await pull();
        const local = snapshot();
        const merged = remote ? mergeLibraries(local, remote) : local;
        if (stableStringify(merged) !== stableStringify(local)) {
          applying = true;
          try {
            replaceLibrary(merged, "cloud");
          } finally {
            applying = false;
          }
        }
        if (!remote || stableStringify(merged) !== stableStringify(remote)) await push(merged);
      } while (again);
      const now = Date.now();
      lsSet(META_KEY, { lastSync: now });
      setCloud({ status: "idle", lastSync: now });
    } catch (e) {
      setCloud({ status: "error", error: e instanceof Error ? e.message : String(e) });
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

const scheduleSync = debounce(() => syncNow(), 2500);

export function initCloud() {
  onLibraryChange((reason) => {
    // "offline" (download on/off) is device-local and not part of the synced data.
    if (reason === "offline") return;
    if (!applying && session && navigator.onLine) scheduleSync();
  });
  if (session && navigator.onLine) syncNow();
  let lastVisible = Date.now();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && session && navigator.onLine && Date.now() - lastVisible > 60000) syncNow();
    lastVisible = Date.now();
  });
  window.addEventListener("online", () => session && syncNow());
}
