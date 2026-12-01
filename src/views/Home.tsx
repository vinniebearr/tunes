import { For, Show } from "solid-js";
import { lib, playlists, recent, wantedOffline } from "../lib/library";
import { playList, startRadio } from "../lib/player";
import { missingCount } from "../lib/downloader";
import { online } from "../lib/online";
import { LIKED_ID, type Track } from "../lib/types";
import { cleanAuthor, cleanTitle } from "../lib/util";
import { Artwork } from "../ui/TrackRow";
import { push, setTab } from "../ui/nav";
import { IHeartFill, IOffline, IRadio, ISearch } from "../ui/icons";
import { Header, SyncCard } from "./common";

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

export function Home() {
  // Up to 4 mixes seeded from recently played songs by different artists. Network is only used on tap.
  const mixes = () => {
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const t of recent.items) {
      const a = cleanAuthor(t.author).toLowerCase();
      if (seen.has(a)) continue;
      seen.add(a);
      out.push(t);
      if (out.length === 4) break;
    }
    return out;
  };
  const empty = () => !recent.items.length && !playlists().length && !lib.playlists[LIKED_ID].trackIds.length;

  return (
    <div class="page">
      <Header title={greeting()} large right={<Show when={!online()}><span class="pill"><IOffline size={14} /> Offline</span></Show>} />

      <Show when={empty()}>
        <div class="welcome">
          <h2>Welcome to Tunes</h2>
          <p>Search for any song and start listening — no ads, unlimited skips. Add songs to a playlist and they're saved on your iPhone to play anywhere, even without internet.</p>
          <button class="btn primary" onClick={() => setTab("search")}><ISearch size={18} /> Search music</button>
        </div>
      </Show>

      <Show when={missingCount() > 0}>
        <SyncCard ids={() => [...wantedOffline()]} />
      </Show>

      <Show when={recent.items.length}>
        <h2 class="section">Recently played</h2>
        <div class="shelf">
          <For each={recent.items.slice(0, 20)}>
            {(t, i) => (
              <button class="card" onClick={() => playList(recent.items.slice(0, 50), i(), { shuffle: false })}>
                <Artwork id={t.id} class="card-art" />
                <div class="card-title">{cleanTitle(t.title)}</div>
                <div class="card-sub">{cleanAuthor(t.author)}</div>
              </button>
            )}
          </For>
        </div>
      </Show>

      <Show when={playlists().length || lib.playlists[LIKED_ID].trackIds.length}>
        <h2 class="section">Your playlists</h2>
        <div class="grid">
          <button class="tile" onClick={() => push({ type: "playlist", id: LIKED_ID })}>
            <div class="tile-art liked"><IHeartFill size={22} /></div>
            <span>Liked Songs</span>
          </button>
          <For each={playlists().slice(0, 7)}>
            {(p) => (
              <button class="tile" onClick={() => push({ type: "playlist", id: p.id })}>
                <Artwork id={p.trackIds[0]} class="tile-art" />
                <span>{p.name}</span>
              </button>
            )}
          </For>
        </div>
      </Show>

      <Show when={mixes().length && online()}>
        <h2 class="section">Radio for you</h2>
        <div class="shelf">
          <For each={mixes()}>
            {(t) => (
              <button class="card" onClick={() => startRadio(t)}>
                <div class="card-art radio-art">
                  <Artwork id={t.id} />
                  <span class="radio-badge"><IRadio size={16} /></span>
                </div>
                <div class="card-title">{cleanAuthor(t.author)} Radio</div>
                <div class="card-sub">Based on {cleanTitle(t.title)}</div>
              </button>
            )}
          </For>
        </div>
      </Show>

      <Show when={!online() && (playlists().length || lib.playlists[LIKED_ID].trackIds.length)}>
        <p class="empty small">You're offline. Saved songs in your playlists still play.</p>
      </Show>
    </div>
  );
}
