import { Show, type JSX } from "solid-js";
import { batch, missingCount, paused, syncAll } from "../lib/downloader";
import { totalSaved } from "../lib/storage";
import { wantedOffline } from "../lib/library";
import { formatBytes } from "../lib/util";
import { toast } from "../lib/toast";
import { IBack, ISync } from "../ui/icons";
import { pop } from "../ui/nav";
import { online } from "../lib/online";

export function Header(props: { title: string; back?: boolean; right?: JSX.Element; large?: boolean }) {
  return (
    <header class="header" classList={{ large: props.large }}>
      <div class="header-bar">
        <Show when={props.back} fallback={<span />}>
          <button class="icon-btn back" onClick={pop} aria-label="Back"><IBack size={26} /></button>
        </Show>
        <div class="header-title">{props.large ? "" : props.title}</div>
        <div class="header-right">{props.right}</div>
      </div>
      <Show when={props.large}><h1>{props.title}</h1></Show>
    </header>
  );
}

/** Download/sync status for a set of songs (or everything), with the Sync button. */
export function SyncCard(props: { ids?: () => string[] }) {
  const ids = () => (props.ids ? props.ids() : [...wantedOffline()]);
  const missing = () => missingCount(ids());
  const saved = () => totalSaved(ids());
  const run = () => {
    if (!online()) return toast("You're offline — connect to download");
    const n = syncAll();
    toast(n ? `Downloading ${n} song${n === 1 ? "" : "s"}…` : "Everything is already saved");
  };
  return (
    <div class="sync-card">
      <Show
        when={batch.active}
        fallback={
          <div class="sync-row">
            <div class="grow">
              <Show when={missing()} fallback={<strong>All {saved().count} songs saved</strong>}>
                <strong>{missing()} song{missing() === 1 ? "" : "s"} not downloaded</strong>
              </Show>
              <small>{formatBytes(saved().bytes)} on this iPhone</small>
            </div>
            <button class="btn small" classList={{ primary: missing() > 0, secondary: !missing() }} onClick={run}>
              <ISync size={16} /> Sync
            </button>
          </div>
        }
      >
        <div class="sync-row">
          <div class="grow">
            <strong>
              <Show when={!paused()} fallback="Paused — waiting for connection">
                Downloading {Math.min(batch.done + batch.failed + 1, batch.total)} of {batch.total}
              </Show>
            </strong>
            <small>Keep Tunes open — iOS pauses downloads in the background. They resume where they left off.</small>
          </div>
          <span class="spinner" />
        </div>
        <div class="progress"><div style={{ width: `${batch.total ? ((batch.done + batch.failed) / batch.total) * 100 : 0}%` }} /></div>
        <Show when={batch.failed}><small class="error-text">{batch.failed} failed — tap Sync again to retry</small></Show>
      </Show>
    </div>
  );
}
