import { Match, Show, Switch } from "solid-js";
import { nav, nowPlayingOpen, setTab, type Tab } from "./nav";
import { MiniPlayer, NowPlaying } from "./Player";
import { Sheets } from "./Sheets";
import { ExportTray } from "./ExportTray";
import { toastMessage } from "../lib/toast";
import { Search } from "../views/Search";
import { ForYou } from "../views/ForYou";
import { Downloads, OldLibrary } from "../views/Downloads";
import { Settings } from "../views/Settings";
import { IDownload, ISearch, ISettings, ISparkle } from "./icons";

const TABS: { id: Tab; label: string; icon: typeof ISearch }[] = [
  { id: "search", label: "Search", icon: ISearch },
  { id: "foryou", label: "For you", icon: ISparkle },
  { id: "downloads", label: "Downloads", icon: IDownload },
  { id: "settings", label: "Settings", icon: ISettings },
];

export function App() {
  return (
    <>
      <main classList={{ hidden: nowPlayingOpen() }}>
        <Switch>
          <Match when={nav.tab === "search"}><Search /></Match>
          <Match when={nav.tab === "foryou"}><ForYou /></Match>
          <Match when={nav.tab === "downloads" && nav.old}><OldLibrary /></Match>
          <Match when={nav.tab === "downloads"}><Downloads /></Match>
          <Match when={nav.tab === "settings"}><Settings /></Match>
        </Switch>
      </main>
      <div class="bottom">
        <ExportTray />
        <MiniPlayer />
        <nav class="tabbar">
          {TABS.map((t) => (
            <button classList={{ on: nav.tab === t.id }} onClick={() => setTab(t.id)} aria-label={t.label} aria-current={nav.tab === t.id ? "page" : undefined}>
              <t.icon size={22} />
            </button>
          ))}
        </nav>
      </div>
      <NowPlaying />
      <Sheets />
      <Show when={toastMessage()} keyed>
        {(m) => <div class="toast">{m.text}</div>}
      </Show>
    </>
  );
}
