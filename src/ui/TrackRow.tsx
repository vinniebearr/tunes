import { Match, Show, Switch } from "solid-js";
import type { Track } from "../lib/types";
import { cleanAuthor, cleanTitle, formatTime, thumb } from "../lib/util";
import { exportItems, exportTracks, wasExported } from "../lib/exporter";
import { current, player } from "../lib/player";
import { saved } from "../lib/storage";
import { warm } from "../lib/yt";
import { openSheet } from "./nav";
import { IAlert, IDownload, IMore, ISaved } from "./icons";

export function Artwork(props: { id?: string; size?: number; class?: string; hq?: boolean }) {
  return (
    <div class={`art ${props.class || ""}`} style={props.size ? { width: `${props.size}px`, height: `${props.size}px` } : undefined}>
      <Show when={props.id}>
        <img src={thumb(props.id!, props.hq ? "hq" : "mq")} alt="" loading="lazy" decoding="async" onError={(e) => (e.currentTarget.style.opacity = "0")} />
      </Show>
    </div>
  );
}

/** Downloads the song as a music file, and shows how far along that is. */
export function DownloadButton(props: { track: Track; size?: number }) {
  const state = () => exportItems().find((i) => i.track.id === props.track.id)?.status ?? (wasExported(props.track.id) ? "saved" : "none");
  const label = () =>
    ({ none: "Download", saved: "Download again (already saved)", waiting: "Waiting to download", working: "Downloading", ready: "Ready to save", error: "Download failed, try again" })[state()];
  return (
    <button class={`icon-btn add dl-btn ${state()}`} aria-label={label()} onClick={(e) => { e.stopPropagation(); exportTracks([props.track]); }}>
      <Switch fallback={<IDownload size={props.size ?? 22} />}>
        <Match when={state() === "waiting" || state() === "working"}><span class="spinner" /></Match>
        <Match when={state() === "saved"}><ISaved size={props.size ?? 22} /></Match>
        <Match when={state() === "error"}><IAlert size={props.size ?? 22} /></Match>
      </Switch>
    </button>
  );
}

export function TrackRow(props: { track: Track; onPlay: () => void; queueIndex?: number }) {
  const isCurrent = () => current()?.id === props.track.id;
  return (
    <div
      class="row track"
      data-row
      classList={{ current: isCurrent() }}
      // Start looking the song up as soon as a finger touches it (saves ~0.5–1s on tap).
      onPointerDown={() => !saved[props.track.id] && warm(props.track.id, { check: false })}
      onClick={() => props.onPlay()}
    >
      <div class="row-art">
        <Artwork id={props.track.id} size={48} />
        <Show when={isCurrent() && player.playing}>
          <div class="eq"><i /><i /><i /></div>
        </Show>
      </div>
      <div class="row-text">
        <div class="row-title">{cleanTitle(props.track.title)}</div>
        <div class="row-sub">
          <span class="truncate">{cleanAuthor(props.track.author)}</span>
          <Show when={props.track.duration}><span class="dot">·</span><span>{formatTime(props.track.duration)}</span></Show>
        </div>
      </div>
      <DownloadButton track={props.track} />
      <button class="icon-btn" aria-label="More" onClick={(e) => { e.stopPropagation(); openSheet({ type: "track", track: props.track, queueIndex: props.queueIndex }); }}>
        <IMore size={20} />
      </button>
    </div>
  );
}
