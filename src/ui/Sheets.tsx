import { For, Show, createSignal, onMount } from "solid-js";
import { closeSheet, openSheet, pop, sheet, type Sheet } from "./nav";
import {
  addToPlaylist,
  createPlaylist,
  deletePlaylist,
  isLiked,
  isOffline,
  lib,
  playlists,
  playlistTracks,
  removeFromPlaylist,
  renamePlaylist,
  setPlaylistOffline,
  toggleLike,
} from "../lib/library";
import { LIKED_ID, type Track } from "../lib/types";
import { addToQueue, playNext, removeFromQueue, startRadio } from "../lib/player";
import { dl, syncAll } from "../lib/downloader";
import { exportTracks } from "../lib/exporter";
import { totalSaved } from "../lib/storage";
import { toast } from "../lib/toast";
import { cleanAuthor, cleanTitle, formatBytes } from "../lib/util";
import { Artwork } from "./TrackRow";
import { IDownload, IEdit, IHeart, IHeartFill, INextUp, IPlus, IQueue, IRadio, ISync, ITrash, IX } from "./icons";

export function Sheets() {
  return (
    // Keyed: each sheet is a fresh, self-contained render, so switching from one
    // sheet to another (e.g. Add → New playlist prompt) never reads stale props.
    <Show when={sheet()} keyed>
      {(s) => (
        <div class="sheet-backdrop" onClick={closeSheet}>
          <div class="sheet" onClick={(e) => e.stopPropagation()} role="dialog">
            <div class="sheet-grabber" />
            {renderSheet(s)}
          </div>
        </div>
      )}
    </Show>
  );
}

function renderSheet(s: Sheet) {
  switch (s.type) {
    case "track":
      return <TrackSheet track={s.track} playlistId={s.playlistId} queueIndex={s.queueIndex} />;
    case "add":
      return <AddSheet tracks={s.tracks} />;
    case "prompt":
      return <PromptSheet {...s} />;
    case "confirm":
      return <ConfirmSheet {...s} />;
    case "playlist":
      return <PlaylistSheet id={s.id} />;
  }
}

function Action(props: { icon: any; label: string; onClick: () => void; destructive?: boolean }) {
  return (
    <button class="sheet-action" classList={{ destructive: props.destructive }} onClick={props.onClick}>
      <span class="sheet-action-icon">{props.icon}</span>
      <span>{props.label}</span>
    </button>
  );
}

function TrackSheet(props: { track: Track; playlistId?: string; queueIndex?: number }) {
  const t = props.track;
  const run = (fn: () => void) => () => {
    closeSheet();
    fn();
  };
  return (
    <>
      <div class="sheet-head">
        <Artwork id={t.id} size={52} />
        <div class="row-text">
          <div class="row-title">{cleanTitle(t.title)}</div>
          <div class="row-sub">{cleanAuthor(t.author)}</div>
        </div>
      </div>
      <div class="sheet-actions">
        <Action icon={isLiked(t.id) ? <IHeartFill /> : <IHeart />} label={isLiked(t.id) ? "Remove from Liked Songs" : "Add to Liked Songs"} onClick={run(() => toast(toggleLike(t) ? "Added to Liked Songs" : "Removed from Liked Songs"))} />
        <Action icon={<IDownload />} label="Save as music file" onClick={run(() => exportTracks([t]))} />
        <Action icon={<IPlus />} label="Add to playlist…" onClick={() => openSheet({ type: "add", tracks: [t] })} />
        <Action icon={<INextUp />} label="Play next" onClick={run(() => playNext(t))} />
        <Action icon={<IQueue />} label="Add to queue" onClick={run(() => addToQueue(t))} />
        <Action icon={<IRadio />} label="Start radio" onClick={run(() => startRadio(t))} />
        <Show when={dl[t.id]?.status === "error"}>
          <Action icon={<ISync />} label="Retry download" onClick={run(() => syncAll())} />
        </Show>
        <Show when={props.queueIndex !== undefined}>
          <Action icon={<IX />} label="Remove from queue" onClick={run(() => removeFromQueue(props.queueIndex!))} />
        </Show>
        <Show when={props.playlistId}>
          <Action icon={<ITrash />} destructive label={props.playlistId === LIKED_ID ? "Remove from Liked Songs" : "Remove from this playlist"} onClick={run(() => removeFromPlaylist(props.playlistId!, t.id))} />
        </Show>
      </div>
    </>
  );
}

/** Add one or more songs to any number of playlists. Each tap applies immediately. */
function AddSheet(props: { tracks: Track[] }) {
  const contains = (pid: string) => props.tracks.every((t) => lib.playlists[pid]?.trackIds.includes(t.id));
  const toggle = (pid: string) => {
    if (contains(pid)) props.tracks.forEach((t) => removeFromPlaylist(pid, t.id));
    else props.tracks.forEach((t) => addToPlaylist(pid, t));
  };
  const newPlaylist = () =>
    openSheet({
      type: "prompt",
      title: "New Playlist",
      value: "",
      placeholder: "Playlist name",
      action: "Create",
      onSubmit: (name) => {
        const id = createPlaylist(name);
        props.tracks.forEach((t) => addToPlaylist(id, t));
        toast(`Added to ${lib.playlists[id].name}`);
      },
    });
  return (
    <>
      <div class="sheet-title">
        Add to playlist
        <button class="link" onClick={closeSheet}>Done</button>
      </div>
      <div class="sheet-list">
        <button class="sheet-action" onClick={newPlaylist}>
          <span class="sheet-action-icon accent"><IPlus /></span>
          <span>New playlist…</span>
        </button>
        <For each={[lib.playlists[LIKED_ID], ...playlists()]}>
          {(p) => (
            <button class="sheet-action check-row" onClick={() => toggle(p.id)}>
              <span class="sheet-action-icon">{p.id === LIKED_ID ? <IHeartFill /> : <Artwork id={p.trackIds[0]} size={28} />}</span>
              <span class="grow">{p.name}<small>{p.trackIds.length} songs</small></span>
              <span class="check" classList={{ on: contains(p.id) }} />
            </button>
          )}
        </For>
      </div>
      <p class="sheet-hint">Songs added to a playlist are downloaded automatically.</p>
    </>
  );
}

function PromptSheet(props: Extract<Sheet, { type: "prompt" }>) {
  const [value, setValue] = createSignal(props.value);
  let input!: HTMLInputElement;
  onMount(() => setTimeout(() => input.focus(), 50));
  const submit = (e: Event) => {
    e.preventDefault();
    const v = value().trim();
    if (!v) return;
    const fn = props.onSubmit;
    closeSheet();
    fn(v);
  };
  return (
    <form onSubmit={submit}>
      <div class="sheet-title">{props.title}</div>
      <input ref={input} class="text-input" value={value()} placeholder={props.placeholder} onInput={(e) => setValue(e.currentTarget.value)} />
      <div class="sheet-buttons">
        <button type="button" class="btn secondary" onClick={closeSheet}>Cancel</button>
        <button type="submit" class="btn primary" disabled={!value().trim()}>{props.action}</button>
      </div>
    </form>
  );
}

function ConfirmSheet(props: Extract<Sheet, { type: "confirm" }>) {
  return (
    <>
      <div class="sheet-title">{props.title}</div>
      <p class="sheet-message">{props.message}</p>
      <div class="sheet-buttons">
        <button class="btn secondary" onClick={closeSheet}>Cancel</button>
        <button class="btn" classList={{ danger: props.destructive, primary: !props.destructive }} onClick={() => { const fn = props.onConfirm; closeSheet(); fn(); }}>
          {props.action}
        </button>
      </div>
    </>
  );
}

function PlaylistSheet(props: { id: string }) {
  const p = () => lib.playlists[props.id];
  const size = () => totalSaved(p()?.trackIds || []);
  return (
    <Show when={p()}>
      <div class="sheet-title">{p().name}</div>
      <div class="sheet-actions">
        <Show when={p().trackIds.length}>
          <Action
            icon={<IDownload />}
            label={`Save ${p().trackIds.length} song${p().trackIds.length === 1 ? "" : "s"} as music files`}
            onClick={() => { const list = playlistTracks(props.id); closeSheet(); exportTracks(list); }}
          />
        </Show>
        <Show when={props.id !== LIKED_ID}>
          <Action
            icon={<IEdit />}
            label="Rename"
            onClick={() =>
              openSheet({ type: "prompt", title: "Rename Playlist", value: p().name, action: "Save", onSubmit: (v) => renamePlaylist(props.id, v) })
            }
          />
        </Show>
        <Show
          when={isOffline(props.id)}
          fallback={<Action icon={<IDownload />} label="Download to this iPhone" onClick={() => { closeSheet(); setPlaylistOffline(props.id, true); toast("Downloading…"); }} />}
        >
          <Action
            icon={<ITrash />}
            label={`Remove downloads (${formatBytes(size().bytes)})`}
            onClick={() =>
              openSheet({
                type: "confirm",
                title: "Remove downloads?",
                message: "Songs stay in the playlist and can still be streamed. Songs that are also in another downloaded playlist stay saved.",
                action: "Remove",
                destructive: true,
                onConfirm: () => {
                  setPlaylistOffline(props.id, false);
                  toast("Downloads removed");
                },
              })
            }
          />
        </Show>
        <Show when={props.id !== LIKED_ID}>
          <Action
            icon={<ITrash />}
            destructive
            label="Delete playlist"
            onClick={() =>
              openSheet({
                type: "confirm",
                title: `Delete “${p().name}”?`,
                message: "This deletes the playlist on all your devices. Its downloads are removed unless the songs are in another downloaded playlist.",
                action: "Delete",
                destructive: true,
                onConfirm: () => {
                  deletePlaylist(props.id);
                  pop();
                },
              })
            }
          />
        </Show>
      </div>
      <p class="sheet-hint">{size().count} of {p().trackIds.length} songs saved · {formatBytes(size().bytes)}</p>
    </Show>
  );
}

