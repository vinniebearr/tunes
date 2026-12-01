import { For, Show, createMemo, createSignal, onMount } from "solid-js";
import { createPlaylist, isOffline, lib, movePlaylist, playlists, recent } from "../lib/library";
import { playTrack } from "../lib/player";
import { saved, totalSaved } from "../lib/storage";
import { LIKED_ID } from "../lib/types";
import { formatBytes } from "../lib/util";
import { Artwork, TrackRow } from "../ui/TrackRow";
import { openSheet, push } from "../ui/nav";
import { makeSortable } from "../ui/sortable";
import { IChevronRight, IClock, IDownload, IDrag, IHeartFill, IPlus, ISearch, ISaved } from "../ui/icons";
import { Header, SyncCard } from "./common";

export function Library() {
  const [q, setQ] = createSignal("");
  const [editing, setEditing] = createSignal(false);
  let list!: HTMLDivElement;
  onMount(() => makeSortable(list, movePlaylist));

  const matches = createMemo(() => {
    const s = q().trim().toLowerCase();
    if (!s) return [];
    return Object.values(lib.tracks).filter((t) => t.title.toLowerCase().includes(s) || t.author.toLowerCase().includes(s));
  });

  const newPlaylist = () =>
    openSheet({
      type: "prompt",
      title: "New Playlist",
      value: "",
      placeholder: "Playlist name",
      action: "Create",
      onSubmit: (name) => push({ type: "playlist", id: createPlaylist(name) }),
    });

  const meta = (ids: string[], pid?: string) => {
    const s = totalSaved(ids);
    const base = `${ids.length} song${ids.length === 1 ? "" : "s"}`;
    if (pid && !isOffline(pid)) return `${base} · not downloaded`;
    return s.count ? `${base} · ${formatBytes(s.bytes)}` : base;
  };

  return (
    <div class="page">
      <Header
        title="Library"
        large
        right={<button class="icon-btn accent" aria-label="New playlist" onClick={newPlaylist}><IPlus size={26} /></button>}
      />
      <div class="search-box">
        <ISearch size={18} />
        <input type="search" placeholder="Search your library" value={q()} onInput={(e) => setQ(e.currentTarget.value)} />
      </div>

      <Show
        when={!q().trim()}
        fallback={
          <>
            <For each={matches()} fallback={<p class="empty">No songs in your library match “{q()}”.</p>}>
              {(t) => <TrackRow track={t} onPlay={() => playTrack(t)} />}
            </For>
          </>
        }
      >
        <SyncCard />

        <div class="list">
          <button class="row nav-row" onClick={() => push({ type: "playlist", id: LIKED_ID })}>
            <div class="tile-art liked small"><IHeartFill size={20} /></div>
            <div class="row-text">
              <div class="row-title">Liked Songs</div>
              <div class="row-sub">{meta(lib.playlists[LIKED_ID].trackIds, LIKED_ID)}</div>
            </div>
            <IChevronRight size={18} class="chev" />
          </button>
          <button class="row nav-row" onClick={() => push({ type: "downloads" })}>
            <div class="tile-art small dl"><ISaved size={20} /></div>
            <div class="row-text">
              <div class="row-title">Downloaded</div>
              <div class="row-sub">{Object.keys(saved).length} songs · {formatBytes(totalSaved().bytes)}</div>
            </div>
            <IChevronRight size={18} class="chev" />
          </button>
          <button class="row nav-row" onClick={() => push({ type: "recent" })}>
            <div class="tile-art small recent"><IClock size={20} /></div>
            <div class="row-text">
              <div class="row-title">Recently played</div>
              <div class="row-sub">{recent.items.length} songs</div>
            </div>
            <IChevronRight size={18} class="chev" />
          </button>
        </div>

        <h2 class="section">
          Playlists
          <Show when={playlists().length > 1}>
            <button class="link" onClick={() => setEditing(!editing())}>{editing() ? "Done" : "Edit"}</button>
          </Show>
        </h2>
        <div class="list" ref={list}>
          <For each={playlists()}>
            {(p) => (
              <div class="row nav-row" data-row onClick={() => !editing() && push({ type: "playlist", id: p.id })}>
                <Artwork id={p.trackIds[0]} size={52} />
                <div class="row-text">
                  <div class="row-title">{p.name}</div>
                  <div class="row-sub">
                    <Show when={isOffline(p.id) && p.trackIds.length && totalSaved(p.trackIds).count === p.trackIds.length}>
                      <span class="state saved"><ISaved size={13} /></span>
                    </Show>
                    <Show when={!isOffline(p.id)}><span class="state stream"><IDownload size={13} /></span></Show>
                    {meta(p.trackIds, p.id)}
                  </div>
                </div>
                <Show when={editing()} fallback={<IChevronRight size={18} class="chev" />}>
                  <span class="drag" data-drag><IDrag /></span>
                </Show>
              </div>
            )}
          </For>
        </div>
        <Show when={!playlists().length}>
          <button class="row nav-row" onClick={newPlaylist}>
            <div class="tile-art small add"><IPlus size={22} /></div>
            <div class="row-text"><div class="row-title">New playlist</div><div class="row-sub">Songs you add are saved for offline</div></div>
          </button>
        </Show>
      </Show>
    </div>
  );
}
