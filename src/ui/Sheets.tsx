import { Show, type JSX } from "solid-js";
import { closeSheet, sheet, type Sheet } from "./nav";
import type { Track } from "../lib/types";
import { addToQueue, playNext, removeFromQueue, startRadio } from "../lib/player";
import { exportTracks, wasExported } from "../lib/exporter";
import { cleanAuthor, cleanTitle } from "../lib/util";
import { Artwork } from "./TrackRow";
import { IDownload, INextUp, IQueue, IRadio, IX } from "./icons";

export function Sheets() {
  return (
    <Show when={sheet()} keyed>
      {(s) => (
        <div class="sheet-backdrop" onClick={closeSheet}>
          <div class="sheet" onClick={(e) => e.stopPropagation()} role="dialog">
            <div class="sheet-grabber" />
            {s.type === "track" ? <TrackSheet track={s.track} queueIndex={s.queueIndex} /> : <ConfirmSheet {...s} />}
          </div>
        </div>
      )}
    </Show>
  );
}

function Action(props: { icon: JSX.Element; label: string; onClick: () => void }) {
  return (
    <button class="sheet-action" onClick={props.onClick}>
      <span class="sheet-action-icon">{props.icon}</span>
      <span>{props.label}</span>
    </button>
  );
}

function TrackSheet(props: { track: Track; queueIndex?: number }) {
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
        <Action icon={<IDownload />} label={wasExported(t.id) ? "Download again" : "Download"} onClick={run(() => exportTracks([t]))} />
        <Action icon={<INextUp />} label="Play next" onClick={run(() => playNext(t))} />
        <Action icon={<IQueue />} label="Add to queue" onClick={run(() => addToQueue(t))} />
        <Action icon={<IRadio />} label="Start radio" onClick={run(() => startRadio(t))} />
        <Show when={props.queueIndex !== undefined}>
          <Action icon={<IX />} label="Remove from queue" onClick={run(() => removeFromQueue(props.queueIndex!))} />
        </Show>
      </div>
    </>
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
