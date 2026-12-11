import { For, Show, createSignal } from "solid-js";
import { lib, updateSettings } from "../lib/library";
import { allInstances, discoverInstances, healthOf, normalizeOrigin, resetHealth, DEFAULT_INSTANCES } from "../lib/instances";
import { qualityInfo, testInstance } from "../lib/yt";
import { toast } from "../lib/toast";
import { clearLog, logEntries } from "../lib/log";
import { formatBytes } from "../lib/util";
import type { Quality } from "../lib/types";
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
      <Instances />
      <Diagnostics />
      <About />
    </div>
  );
}

function Playback() {
  return (
    <section class="group">
      <h3>Listening</h3>
      <div class="cell column">
        <span>Streaming quality</span>
        <Segmented
          value={lib.settings.streamQuality === "high" ? "normal" : lib.settings.streamQuality}
          options={[{ value: "low", label: "Data saver" }, { value: "normal", label: "Normal" }]}
          onChange={(v) => updateSettings({ streamQuality: v as Quality })}
        />
        <small>
          {lib.settings.streamQuality === "low"
            ? `≈ ${perSong("low")} per song streamed (${qualityInfo("low").codec}).`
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
  // The old "High" setting was the same file as Normal: YouTube has nothing better in M4A.
  const quality = () => (lib.settings.downloadQuality === "low" ? "low" : "normal");
  return (
    <section class="group">
      <h3>Downloads</h3>
      <div class="cell column">
        <span>Download quality</span>
        <Segmented
          value={quality()}
          options={[{ value: "low", label: "Small" }, { value: "normal", label: "Best" }]}
          onChange={(v) => updateSettings({ downloadQuality: v as Quality })}
        />
        <small>≈ {perSong(quality())} per song ({qualityInfo(quality()).codec}). Saved as M4A with title, artist and cover.</small>
      </div>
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
        Tunes {__APP_VERSION__} — search, listen, and save songs as music files. Built on the approach of{" "}
        <a href="https://github.com/n-ce/ytify" target="_blank" rel="noreferrer">ytify</a> by n-ce. Free software under the GPL-3.0 license.
        Audio comes from YouTube through public Invidious instances; this app isn't affiliated with YouTube.
      </p>
    </section>
  );
}
