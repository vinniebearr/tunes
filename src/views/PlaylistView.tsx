import { For, Show, createSignal, onMount } from "solid-js";
import { isOffline, lib, moveTrack, playlistTracks, recent, removeFromPlaylist, setPlaylistOffline } from "../lib/library";
import { playList } from "../lib/player";
import { saved, totalSaved } from "../lib/storage";
import { LIKED_ID, type Track } from "../lib/types";
import { formatBytes, formatTime } from "../lib/util";
import { Artwork, TrackRow } from "../ui/TrackRow";
import { openSheet, type Page } from "../ui/nav";
import { makeSortable } from "../ui/sortable";
import { IHeartFill, IMore, IPlay, IShuffle, ISaved, IClock } from "../ui/icons";
import { Header, SyncCard } from "./common";
import { online } from "../lib/online";

export function PageView(props: { page: Page }) {
  return (
    <Show when={props.page.type === "playlist"} fallback={<SpecialList page={props.page} />}>
      <PlaylistView id={(props.page as { id: string }).id} />
    </Show>
  );
}

function PlaylistView(props: { id: string }) {
  const p = () => lib.playlists[props.id];
  const tracks = () => playlistTracks(props.id);
  const [editing, setEditing] = createSignal(false);
  let list!: HTMLDivElement;
  onMount(() => makeSortable(list, (from, to) => moveTrack(props.id, from, to)));

  const totalTime = () => tracks().reduce((s, t) => s + (t.duration || 0), 0);
  // Offline: only saved songs are playable, so queue just those.
  const playable = () => (online() ? tracks() : tracks().filter((t) => saved[t.id]));

  return (
    <div class="page">
      <Header
        title={p()?.name || ""}
        back
        right={
          <>
            <Show when={tracks().length > 1}>
              <button class="link" onClick={() => setEditing(!editing())}>{editing() ? "Done" : "Edit"}</button>
            </Show>
            <button class="icon-btn" aria-label="Playlist options" onClick={() => openSheet({ type: "playlist", id: props.id })}><IMore size={22} /></button>
          </>
        }
      />
      <Show when={p() && !p().deleted} fallback={<p class="empty">This playlist was deleted.</p>}>
        <div class="hero">
          <Show when={props.id === LIKED_ID} fallback={<Artwork id={tracks()[0]?.id} hq class="hero-art" />}>
            <div class="hero-art liked"><IHeartFill size={64} /></div>
          </Show>
          <h1>{p().name}</h1>
          <p class="hero-sub">
            {tracks().length} songs{totalTime() ? ` · ${Math.round(totalTime() / 60)} min` : ""}
          </p>
          <div class="hero-buttons">
            <button class="btn primary play-action" disabled={!playable().length} onClick={() => playList(playable(), 0, { shuffle: false })}><IPlay size={18} /> Play</button>
            <button class="btn secondary" disabled={!playable().length} onClick={() => playList(playable(), 0, { shuffle: true })}><IShuffle size={18} /> Shuffle</button>
          </div>
          <label class="toggle-row">
            <span>
              <ISaved size={18} /> Download to this iPhone
              <small>{totalSaved(p().trackIds).count}/{tracks().length} saved · {formatBytes(totalSaved(p().trackIds).bytes)}</small>
            </span>
            <input type="checkbox" class="switch" checked={isOffline(props.id)} onChange={(e) => {
              const on = e.currentTarget.checked;
              if (on) return setPlaylistOffline(props.id, true);
              e.currentTarget.checked = true;
              openSheet({
                type: "confirm",
                title: "Remove downloads?",
                message: "Songs stay in the playlist and can still be streamed. Songs also in another downloaded playlist stay saved.",
                action: "Remove",
                destructive: true,
                onConfirm: () => setPlaylistOffline(props.id, false),
              });
            }} />
          </label>
          <Show when={isOffline(props.id) && tracks().length}>
            <SyncCard ids={() => p().trackIds} />
          </Show>
        </div>

        <div ref={list}>
          <For each={tracks()}>
            {(t, i) => (
              <TrackRow
                track={t}
                playlistId={props.id}
                editing={editing()}
                onRemove={() => removeFromPlaylist(props.id, t.id)}
                onPlay={() => {
                  const list = playable();
                  const idx = list.findIndex((x) => x.id === t.id);
                  playList(idx >= 0 ? list : tracks(), idx >= 0 ? idx : i(), { shuffle: false });
                }}
              />
            )}
          </For>
        </div>
        <Show when={!tracks().length}>
          <p class="empty">
            {props.id === LIKED_ID ? "Songs you like appear here. Tap ♡ on any song." : "Find songs in Search and tap ⊕ to add them here."}
          </p>
        </Show>
      </Show>
    </div>
  );
}

function SpecialList(props: { page: Page }) {
  const isDownloads = () => props.page.type === "downloads";
  const tracks = (): Track[] => {
    if (isDownloads()) {
      return Object.entries(saved)
        .sort((a, b) => b[1].at - a[1].at)
        .map(([id]) => lib.tracks[id])
        .filter(Boolean);
    }
    return recent.items;
  };
  return (
    <div class="page">
      <Header title={isDownloads() ? "Downloaded" : "Recently played"} back />
      <div class="hero">
        <div class="hero-art" classList={{ dl: isDownloads(), recent: !isDownloads() }}>{isDownloads() ? <ISaved size={56} /> : <IClock size={56} />}</div>
        <h1>{isDownloads() ? "Downloaded" : "Recently played"}</h1>
        <p class="hero-sub">
          {tracks().length} songs
          <Show when={isDownloads()}> · {formatBytes(totalSaved().bytes)} · {formatTime(tracks().reduce((s, t) => s + t.duration, 0))}</Show>
        </p>
        <div class="hero-buttons">
          <button class="btn primary play-action" disabled={!tracks().length} onClick={() => playList(tracks(), 0, { shuffle: false })}><IPlay size={18} /> Play</button>
          <button class="btn secondary" disabled={!tracks().length} onClick={() => playList(tracks(), 0, { shuffle: true })}><IShuffle size={18} /> Shuffle</button>
        </div>
      </div>
      <For each={tracks()}>{(t, i) => <TrackRow track={t} onPlay={() => playList(tracks(), i(), { shuffle: false })} />}</For>
      <Show when={!tracks().length}>
        <p class="empty">{isDownloads() ? "Songs in your playlists are downloaded here automatically." : "Nothing played yet."}</p>
      </Show>
    </div>
  );
}
