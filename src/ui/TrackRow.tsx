import { Match, Show, Switch } from "solid-js";
import type { Track } from "../lib/types";
import { cleanAuthor, cleanTitle, formatTime, thumb } from "../lib/util";
import { dl, songState, syncAll } from "../lib/downloader";
import { current, player } from "../lib/player";
import { saved } from "../lib/storage";
import { warm } from "../lib/yt";
import { openSheet } from "./nav";
import { IAlert, ICloud, IDrag, IMore, IOffline, IPlusCircle, ISaved } from "./icons";

export function Artwork(props: { id?: string; size?: number; class?: string; hq?: boolean }) {
  return (
    <div class={`art ${props.class || ""}`} style={props.size ? { width: `${props.size}px`, height: `${props.size}px` } : undefined}>
      <Show when={props.id}>
        <img src={thumb(props.id!, props.hq ? "hq" : "mq")} alt="" loading="lazy" decoding="async" onError={(e) => (e.currentTarget.style.opacity = "0")} />
      </Show>
    </div>
  );
}

/** Saved / downloading / streaming-only indicator. */
export function SongState(props: { id: string }) {
  const state = () => songState(props.id);
  return (
    <Switch fallback={<span class="state stream" title="Streaming only"><ICloud size={15} /></span>}>
      <Match when={state() === "saved"}>
        <span class="state saved" title="Saved on this iPhone"><ISaved size={15} /></span>
      </Match>
      <Match when={state() === "downloading" || state() === "queued"}>
        <span class="state downloading" title={`Downloading ${Math.round((dl[props.id]?.progress || 0) * 100)}%`}>
          <svg width="16" height="16" viewBox="0 0 20 20" classList={{ spin: state() === "queued" }}>
            <circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-opacity=".25" stroke-width="2.5" />
            <circle
              cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"
              stroke-dasharray={`${state() === "queued" ? 12 : Math.max(2, (dl[props.id]?.progress || 0) * 50.3)} 60`}
              transform="rotate(-90 10 10)"
            />
          </svg>
        </span>
      </Match>
      <Match when={state() === "waiting"}>
        <span class="state waiting" title="Waiting for connection"><IOffline size={15} /></span>
      </Match>
      <Match when={state() === "error"}>
        <button class="state error" title={dl[props.id]?.error || "Download failed — tap to retry"} onClick={(e) => { e.stopPropagation(); syncAll(); }}>
          <IAlert size={15} />
        </button>
      </Match>
    </Switch>
  );
}

export function TrackRow(props: {
  track: Track;
  onPlay: () => void;
  playlistId?: string;
  queueIndex?: number;
  editing?: boolean;
  showState?: boolean;
  onRemove?: () => void;
}) {
  const isCurrent = () => current()?.id === props.track.id;
  return (
    <div
      class="row track"
      data-row
      classList={{ current: isCurrent() }}
      // Start looking the song up as soon as a finger touches it (saves ~0.5–1s on tap).
      onPointerDown={() => !props.editing && !saved[props.track.id] && warm(props.track.id, { check: false })}
      onClick={() => !props.editing && props.onPlay()}
    >
      <Show when={props.editing && props.onRemove}>
        <button class="row-remove" aria-label="Remove" onClick={(e) => { e.stopPropagation(); props.onRemove!(); }}>
          <span />
        </button>
      </Show>
      <div class="row-art">
        <Artwork id={props.track.id} size={48} />
        <Show when={isCurrent() && player.playing}>
          <div class="eq"><i /><i /><i /></div>
        </Show>
      </div>
      <div class="row-text">
        <div class="row-title">{cleanTitle(props.track.title)}</div>
        <div class="row-sub">
          <Show when={props.showState !== false}><SongState id={props.track.id} /></Show>
          <span class="truncate">{cleanAuthor(props.track.author)}</span>
          <Show when={props.track.duration}><span class="dot">·</span><span>{formatTime(props.track.duration)}</span></Show>
        </div>
      </div>
      <Show
        when={!props.editing}
        fallback={<span class="drag" data-drag aria-label="Reorder"><IDrag /></span>}
      >
        <button class="icon-btn add" aria-label="Add to playlist" onClick={(e) => { e.stopPropagation(); openSheet({ type: "add", tracks: [props.track] }); }}>
          <IPlusCircle size={22} />
        </button>
        <button class="icon-btn" aria-label="More" onClick={(e) => { e.stopPropagation(); openSheet({ type: "track", track: props.track, playlistId: props.playlistId, queueIndex: props.queueIndex }); }}>
          <IMore size={20} />
        </button>
      </Show>
    </div>
  );
}
