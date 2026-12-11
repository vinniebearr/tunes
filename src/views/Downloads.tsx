import { For, Show } from "solid-js";
import { deleteOldLibrary, oldPlaylists, oldTracks, playlistTracks } from "../lib/library";
import { exportTracks, exported, forgetHistory, wasExported } from "../lib/exporter";
import { playTrack } from "../lib/player";
import { totalSaved } from "../lib/storage";
import { toast } from "../lib/toast";
import type { Track } from "../lib/types";
import { formatBytes } from "../lib/util";
import { Artwork, TrackRow } from "../ui/TrackRow";
import { openOldLibrary, openSheet, pop } from "../ui/nav";
import { IChevronRight, ISaved } from "../ui/icons";
import { Header } from "./common";

const songs = (n: number) => `${n} song${n === 1 ? "" : "s"}`;
const hasOldLibrary = () => oldTracks().length > 0 || totalSaved().count > 0;

export function Downloads() {
  return (
    <div class="page">
      <Header title="Downloads" large />
      <Show when={hasOldLibrary()}>
        <button class="row nav-row" onClick={openOldLibrary}>
          <div class="tile-art small dl"><ISaved size={20} /></div>
          <div class="row-text">
            <div class="row-title">Old library</div>
            <div class="row-sub">{songs(oldTracks().length)} from before · {formatBytes(totalSaved().bytes)} inside Tunes</div>
          </div>
          <IChevronRight size={18} class="chev" />
        </button>
      </Show>
      <Show
        when={exported().length}
        fallback={<p class="empty">Songs you download are listed here, so you can see what you already have. The files themselves are in your music folder.</p>}
      >
        <h3 class="section">
          {songs(exported().length)} saved
          <button
            class="link"
            onClick={() =>
              openSheet({ type: "confirm", title: "Clear this list?", message: "Only the list is cleared. The files in your music folder stay.", action: "Clear", onConfirm: forgetHistory })
            }
          >
            Clear
          </button>
        </h3>
        <For each={exported()}>{(t) => <TrackRow track={t} onPlay={() => playTrack(t)} />}</For>
      </Show>
    </div>
  );
}

/** Playlists from before Tunes became a downloader, kept until they are saved out and deleted. */
export function OldLibrary() {
  const left = (list: Track[]) => list.filter((t) => !wasExported(t.id));
  const save = (list: Track[]) => exportTracks(left(list).length ? left(list) : list);
  const remove = () =>
    openSheet({
      type: "confirm",
      title: "Delete the old library?",
      message: left(oldTracks()).length
        ? `${songs(left(oldTracks()).length)} haven't been saved as files yet. This permanently deletes the old playlists and the audio inside Tunes.`
        : "This permanently deletes the old playlists and the audio inside Tunes. Files in your music folder stay.",
      action: "Delete",
      destructive: true,
      onConfirm: async () => {
        await deleteOldLibrary();
        pop();
        toast("Old library deleted");
      },
    });
  return (
    <div class="page">
      <Header title="Old library" back />
      <p class="group-note">Your playlists from before. Save them to your music folder, check that they're there, then delete them here to free up space.</p>
      <For each={oldPlaylists()}>
        {(p) => {
          const list = () => playlistTracks(p);
          return (
            <div class="row">
              <Artwork id={p.trackIds[0]} size={52} />
              <div class="row-text">
                <div class="row-title">{p.name}</div>
                <div class="row-sub">{left(list()).length ? `${list().length - left(list()).length} of ${songs(list().length)} saved` : `All ${songs(list().length)} saved`}</div>
              </div>
              <button class="btn small" classList={{ primary: left(list()).length > 0, secondary: !left(list()).length }} onClick={() => save(list())}>
                {left(list()).length ? "Save" : "Save again"}
              </button>
            </div>
          );
        }}
      </For>
      <Show when={left(oldTracks()).length && oldPlaylists().length > 1}>
        <button class="btn primary block" onClick={() => save(oldTracks())}>Save all {songs(left(oldTracks()).length)}</button>
      </Show>
      <button class="btn secondary block error-text" onClick={remove}>Delete old library ({formatBytes(totalSaved().bytes)})</button>
    </div>
  );
}
