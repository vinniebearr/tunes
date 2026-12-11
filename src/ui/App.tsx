import { Match, Show, Switch } from "solid-js";
import { nav, nowPlayingOpen, setTab, topPage, type Tab } from "./nav";
import { MiniPlayer, NowPlaying } from "./Player";
import { Sheets } from "./Sheets";
import { ExportTray } from "./ExportTray";
import { toastMessage } from "../lib/toast";
import { Home } from "../views/Home";
import { Search } from "../views/Search";
import { Library } from "../views/Library";
import { Settings } from "../views/Settings";
import { PageView } from "../views/PlaylistView";
import { IHome, ILibrary, ISearch, ISettings } from "./icons";

const TABS: { id: Tab; label: string; icon: typeof IHome }[] = [
  { id: "home", label: "Home", icon: IHome },
  { id: "search", label: "Search", icon: ISearch },
  { id: "library", label: "Library", icon: ILibrary },
  { id: "settings", label: "Settings", icon: ISettings },
];

export function App() {
  return (
    <>
      <main classList={{ hidden: nowPlayingOpen() }}>
        <Show
          when={topPage()}
          keyed
          fallback={
            <Switch>
              <Match when={nav.tab === "home"}><Home /></Match>
              <Match when={nav.tab === "search"}><Search /></Match>
              <Match when={nav.tab === "library"}><Library /></Match>
              <Match when={nav.tab === "settings"}><Settings /></Match>
            </Switch>
          }
        >
          {(page) => <PageView page={page} />}
        </Show>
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
