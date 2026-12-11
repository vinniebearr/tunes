import { Show } from "solid-js";
import { clearExports, exportItems, retryExports, saveExports } from "../lib/exporter";
import { IX } from "./icons";

/** Songs being turned into music files, waiting for the tap that opens the share sheet. */
export function ExportTray() {
  const count = (s: string) => exportItems().filter((i) => i.status === s).length;
  const ready = () => count("ready");
  const failed = () => count("error");
  const busy = () => count("waiting") + count("working") > 0;
  const files = (n: number) => `${n} file${n === 1 ? "" : "s"}`;
  return (
    <Show when={exportItems().length}>
      <div class="tray" role="status">
        <Show when={busy()}><span class="spinner" /></Show>
        <div class="row-text">
          <div class="row-title">
            {busy() ? `Preparing ${ready() + failed() + 1} of ${exportItems().length}` : ready() ? `${files(ready())} ready` : "Couldn't prepare the file"}
          </div>
          <div class="row-sub">
            <span class="truncate">
              {failed() ? `${failed()} failed: ${exportItems().find((i) => i.status === "error")?.error}` : busy() ? "Keep Tunes open" : "Tap Save, then choose where it goes"}
            </span>
          </div>
        </div>
        <Show when={failed() && !busy()}><button class="btn small secondary" onClick={retryExports}>Retry</button></Show>
        <Show when={ready() && !busy()}><button class="btn small primary" onClick={saveExports}>Save</button></Show>
        <button class="icon-btn" aria-label="Cancel saving" onClick={clearExports}><IX size={18} /></button>
      </div>
    </Show>
  );
}
