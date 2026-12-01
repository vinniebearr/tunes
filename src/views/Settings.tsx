import { For, Show, createResource, createSignal } from "solid-js";
import { isOffline, lib, playlists, setPlaylistOffline, updateSettings } from "../lib/library";
import { allInstances, discoverInstances, healthOf, normalizeOrigin, resetHealth, DEFAULT_INSTANCES } from "../lib/instances";
import { qualityInfo, testInstance } from "../lib/yt";
import { requestPersistence, storageBackend, storageEstimate, totalSaved } from "../lib/storage";
import { cloud, isSignedIn, setCloudConfig, signIn, signOut, signUp, syncNow } from "../lib/cloud";
import { exportBackup, importBackup } from "../lib/backup";
import { toast } from "../lib/toast";
import { clearLog, logEntries } from "../lib/log";
import { formatBytes } from "../lib/util";
import { LIKED_ID, type Quality } from "../lib/types";
import { openSheet } from "../ui/nav";
import { Header } from "./common";

function Segmented<T extends string>(props: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div class="segmented">
      <For each={props.options}>
        {(o) => <button classList={{ on: props.value === o.value }} onClick={() => props.onChange(o.value)}>{o.label}</button>}
      </For>
    </div>
  );
}

const SONG_MIN = 3.5; // typical song length, for size hints
const perSong = (q: Quality) => formatBytes(((qualityInfo(q).kbps * 1000) / 8) * 60 * SONG_MIN);

export function Settings() {
  return (
    <div class="page">
      <Header title="Settings" large />
      <Playback />
      <Downloads />
      <Storage />
      <Account />
      <Backup />
      <Instances />
      <Diagnostics />
      <About />
    </div>
  );
}

function Playback() {
  return (
    <section class="group">
      <h3>Playback</h3>
      <div class="cell column">
        <span>Streaming quality</span>
        <Segmented
          value={lib.settings.streamQuality === "high" ? "normal" : lib.settings.streamQuality}
          options={[{ value: "low", label: "Data saver" }, { value: "normal", label: "Normal" }]}
          onChange={(v) => updateSettings({ streamQuality: v as Quality })}
        />
        <small>
          {lib.settings.streamQuality === "low"
            ? `≈ ${perSong("low")} per song streamed (${qualityInfo("low").codec}). Saved songs use no data.`
            : `≈ ${perSong("normal")} per song streamed (${qualityInfo("normal").codec}).`}
        </small>
      </div>
      <label class="cell">
        <span>Autoplay similar songs<small>Keeps playing radio when your queue ends</small></span>
        <input type="checkbox" class="switch" checked={lib.settings.autoplayRadio} onChange={(e) => updateSettings({ autoplayRadio: e.currentTarget.checked })} />
      </label>
    </section>
  );
}

function Downloads() {
  return (
    <section class="group">
      <h3>Downloads</h3>
      <div class="cell column">
        <span>Download quality</span>
        <Segmented
          value={lib.settings.downloadQuality}
          options={(["low", "normal", "high"] as Quality[]).map((q) => ({ value: q, label: qualityInfo(q).label }))}
          onChange={(v) => updateSettings({ downloadQuality: v })}
        />
        <div class="quality-table">
          <For each={["low", "normal", "high"] as Quality[]}>
            {(q) => (
              <div classList={{ on: lib.settings.downloadQuality === q }}>
                <b>{qualityInfo(q).label}</b>
                <span>{qualityInfo(q).codec}</span>
                <span>≈ {perSong(q)} / song</span>
              </div>
            )}
          </For>
        </div>
        <small>Applies to new downloads. Songs are saved as M4A (AAC), which iPhone plays natively.</small>
      </div>
    </section>
  );
}

function Storage() {
  const [est, { refetch }] = createResource(async () => ({ ...(await storageEstimate()), backend: await storageBackend() }));
  const removeAll = () =>
    openSheet({
      type: "confirm",
      title: "Remove all downloads?",
      message: "All songs stay in your playlists and can be streamed. You can download them again anytime.",
      action: "Remove all",
      destructive: true,
      onConfirm: () => {
        setPlaylistOffline(LIKED_ID, false);
        playlists().forEach((p) => setPlaylistOffline(p.id, false));
        toast("Downloads removed");
        setTimeout(refetch, 500);
      },
    });
  return (
    <section class="group">
      <h3>Storage</h3>
      <div class="cell">
        <span>Saved music<small>{totalSaved().count} songs{est() ? ` · stored in ${est()!.backend === "opfs" ? "private file system" : "IndexedDB"}` : ""}</small></span>
        <b>{formatBytes(totalSaved().bytes)}</b>
      </div>
      <Show when={est()}>
        <div class="cell">
          <span>
            Protected from cleanup
            <small>{est()!.persisted ? "iOS won't delete your downloads to free space." : "Add Tunes to your Home Screen, then tap Enable."}</small>
          </span>
          <Show when={!est()!.persisted} fallback={<b class="ok">On</b>}>
            <button class="btn small secondary" onClick={async () => { toast((await requestPersistence()) ? "Storage protected" : "Not granted — install to Home Screen first"); refetch(); }}>Enable</button>
          </Show>
        </div>
        <div class="cell"><span>Total app storage<small>Of {formatBytes(est()!.quota)} available to Tunes</small></span><b>{formatBytes(est()!.usage)}</b></div>
      </Show>
      <For each={[lib.playlists[LIKED_ID], ...playlists()]}>
        {(p) => (
          <div class="cell">
            <span>{p.name}<small>{isOffline(p.id) ? `${totalSaved(p.trackIds).count}/${p.trackIds.length} saved` : "Not downloaded"}</small></span>
            <Show when={isOffline(p.id)} fallback={<button class="btn small secondary" onClick={() => setPlaylistOffline(p.id, true)}>Download</button>}>
              <b>{formatBytes(totalSaved(p.trackIds).bytes)}</b>
              <button class="link danger" onClick={() => setPlaylistOffline(p.id, false)}>Remove</button>
            </Show>
          </div>
        )}
      </For>
      <button class="cell danger" onClick={removeAll}>Remove all downloads</button>
    </section>
  );
}

function Account() {
  const [email, setEmail] = createSignal(cloud.email);
  const [password, setPassword] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [showServer, setShowServer] = createSignal(!cloud.config);
  const [url, setUrl] = createSignal(cloud.fromEnv ? "" : cloud.config?.url || "");
  const [key, setKey] = createSignal(cloud.fromEnv ? "" : cloud.config?.anonKey || "");
  const [signedIn, setSignedIn] = createSignal(isSignedIn());

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 4000);
    } finally {
      setBusy(false);
      setSignedIn(isSignedIn());
    }
  };

  return (
    <section class="group">
      <h3>Account &amp; sync</h3>
      <p class="group-note">Optional. Syncs playlists, liked songs and settings between devices — never audio. On a new device, sign in and your music downloads again.</p>
      <Show
        when={signedIn()}
        fallback={
          <Show when={cloud.config} fallback={<p class="group-note">Set up your free Supabase project first (see README), then enter its details below.</p>}>
            <form class="cell column" onSubmit={(e) => { e.preventDefault(); act(() => signIn(email(), password())); }}>
              <input class="text-input" type="email" autocomplete="username" placeholder="Email" value={email()} onInput={(e) => setEmail(e.currentTarget.value)} />
              <input class="text-input" type="password" autocomplete="current-password" placeholder="Password" value={password()} onInput={(e) => setPassword(e.currentTarget.value)} />
              <div class="sheet-buttons">
                <button type="button" class="btn secondary" disabled={busy() || !email() || password().length < 6} onClick={() => act(async () => {
                  const r = await signUp(email(), password());
                  toast(r === "signed-in" ? "Account created" : "Check your email to confirm, then sign in", 4000);
                })}>Create account</button>
                <button type="submit" class="btn primary" disabled={busy() || !email() || !password()}>{busy() ? "…" : "Sign in"}</button>
              </div>
            </form>
          </Show>
        }
      >
        <div class="cell">
          <span>{cloud.email}<small>{cloud.status === "syncing" ? "Syncing…" : cloud.status === "error" ? cloud.error : cloud.lastSync ? `Synced ${new Date(cloud.lastSync).toLocaleString()}` : "Not synced yet"}</small></span>
          <button class="btn small secondary" disabled={cloud.status === "syncing"} onClick={() => act(syncNow)}>Sync now</button>
        </div>
        <button class="cell danger" onClick={() => act(signOut)}>Sign out</button>
      </Show>
      <button class="cell link-cell" onClick={() => setShowServer(!showServer())}>
        {showServer() ? "Hide server settings" : "Server settings"}{cloud.fromEnv ? " (built-in)" : ""}
      </button>
      <Show when={showServer()}>
        <form class="cell column" onSubmit={(e) => { e.preventDefault(); setCloudConfig(url(), key()); toast(url() ? "Saved" : "Using built-in settings"); }}>
          <input class="text-input" placeholder="Supabase project URL (https://xxxx.supabase.co)" value={url()} onInput={(e) => setUrl(e.currentTarget.value)} />
          <input class="text-input" placeholder="Supabase anon (public) key" value={key()} onInput={(e) => setKey(e.currentTarget.value)} />
          <button class="btn secondary" type="submit">Save server settings</button>
        </form>
      </Show>
    </section>
  );
}

function Backup() {
  let file!: HTMLInputElement;
  return (
    <section class="group">
      <h3>Backup</h3>
      <p class="group-note">A small file with your playlists and likes (no audio). Save it to iCloud Drive with “Save to Files”.</p>
      <button class="cell link-cell" onClick={async () => { const r = await exportBackup(); if (r !== "cancelled") toast("Backup exported"); }}>Export backup…</button>
      <button class="cell link-cell" onClick={() => file.click()}>Import backup…</button>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => {
        const f = e.currentTarget.files?.[0];
        e.currentTarget.value = "";
        if (!f) return;
        try {
          const r = await importBackup(f);
          toast(`Imported: ${r.playlists} playlists, ${r.songs} songs`, 3500);
        } catch (err) {
          toast(err instanceof Error ? err.message : "Import failed", 4000);
        }
      }} />
    </section>
  );
}

function Instances() {
  const [testing, setTesting] = createSignal<Record<string, string>>({});
  const [adding, setAdding] = createSignal("");
  const all = () => [...new Set([...lib.settings.customInstances, ...DEFAULT_INSTANCES, ...allInstances(), ...lib.settings.disabledInstances])];

  const status = (o: string) => {
    if (lib.settings.disabledInstances.includes(o)) return "off";
    const t = testing()[o];
    if (t) return t;
    const a = healthOf(o, "audio");
    const api = healthOf(o, "api");
    const h = a || api;
    if (!h) return "unknown";
    return h.lastOk > h.lastFail ? "ok" : "bad";
  };
  const testAll = async () => {
    const list = all().filter((o) => !lib.settings.disabledInstances.includes(o));
    setTesting(Object.fromEntries(list.map((o) => [o, "testing"])));
    await Promise.all(
      list.map(async (o) => {
        const r = await testInstance(o);
        setTesting((t) => ({ ...t, [o]: r.audio ? "ok" : r.api ? "partial" : "bad" }));
      }),
    );
    const ok = Object.values(testing()).filter((s) => s === "ok").length;
    toast(`${ok} instance${ok === 1 ? "" : "s"} working`);
  };
  const toggle = (o: string, enabled: boolean) => {
    const d = lib.settings.disabledInstances.filter((x) => x !== o);
    updateSettings({ disabledInstances: enabled ? d : [...d, o] });
  };
  const add = (e: Event) => {
    e.preventDefault();
    const o = normalizeOrigin(adding());
    if (!o) return toast("Enter an https:// address");
    updateSettings({ customInstances: [o, ...lib.settings.customInstances.filter((x) => x !== o)] });
    setAdding("");
    testInstance(o).then((r) => toast(r.audio ? "Instance works" : `Added, but it failed: ${r.error}`, 3500));
  };

  return (
    <section class="group">
      <h3>Music servers</h3>
      <p class="group-note">Public Invidious instances used for search and streaming. Tunes switches automatically when one is down. Green = working, amber = search only (audio blocked), red = failing.</p>
      <For each={all()}>
        {(o) => (
          <div class="cell instance">
            <span class={`dot ${status(o)}`} />
            <span class="grow truncate">{new URL(o).host}<small>{healthOf(o, "audio")?.lastError || healthOf(o, "api")?.lastError || ""}</small></span>
            <Show when={lib.settings.customInstances.includes(o)}>
              <button class="link danger" onClick={() => updateSettings({ customInstances: lib.settings.customInstances.filter((x) => x !== o) })}>Delete</button>
            </Show>
            <input type="checkbox" class="switch" checked={!lib.settings.disabledInstances.includes(o)} onChange={(e) => toggle(o, e.currentTarget.checked)} />
          </div>
        )}
      </For>
      <form class="cell" onSubmit={add}>
        <input class="text-input grow" placeholder="Add instance (https://…)" value={adding()} onInput={(e) => setAdding(e.currentTarget.value)} />
        <button class="btn small secondary" type="submit">Add</button>
      </form>
      <button class="cell link-cell" onClick={testAll}>Test all servers</button>
      <button class="cell link-cell" onClick={async () => toast((await discoverInstances(true)) ? "Found new instances" : "No new instances found")}>Find more instances</button>
      <button class="cell link-cell" onClick={() => { resetHealth(); setTesting({}); toast("Server status reset"); }}>Reset server status</button>
    </section>
  );
}

function Diagnostics() {
  const [open, setOpen] = createSignal(false);
  return (
    <section class="group">
      <h3>Diagnostics</h3>
      <p class="group-note">A log of recent playback events ([bg] = app was in the background or locked). Copy it if something goes wrong.</p>
      <button class="cell link-cell" onClick={() => setOpen(!open())}>{open() ? "Hide playback log" : `Show playback log (${logEntries().length})`}</button>
      <Show when={open()}>
        <pre class="log">{[...logEntries()].reverse().join("\n") || "Nothing logged yet."}</pre>
        <button class="cell link-cell" onClick={async () => {
          try {
            await navigator.clipboard.writeText(logEntries().join("\n"));
            toast("Log copied");
          } catch {
            toast("Couldn't copy — select the text instead");
          }
        }}>Copy log</button>
        <button class="cell danger" onClick={clearLog}>Clear log</button>
      </Show>
    </section>
  );
}

function About() {
  return (
    <section class="group">
      <h3>About</h3>
      <p class="group-note">
        Tunes {__APP_VERSION__} — a personal, ad-free music player. Built on the approach of{" "}
        <a href="https://github.com/n-ce/ytify" target="_blank" rel="noreferrer">ytify</a> by n-ce. Free software under the GPL-3.0 license.
        Audio comes from YouTube through public Invidious instances; this app isn't affiliated with YouTube.
      </p>
    </section>
  );
}
