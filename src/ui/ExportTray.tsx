import { Show } from "solid-js";
import { clearExports, exportItems, retryExports, saveExports } from "../lib/exporter";
import { IX } from "./icons";

/** Songs being turned into music files, waiting for the tap that opens the share sheet. */
export function ExportTray() {
  const count = (s: string) => exportItems().filter((i) => i.status === s).length;
  const ready = () => count("ready");
  const failed = () => count("error");
  const waiting = () => count("waiting");
  const busy = () => count("working") > 0;
  const files = (n: number) => `${n} file${n === 1 ? "" : "s"}`;
  const detail = () => {
    if (busy()) return "Keep Tunes open";
    if (waiting()) return `Save these first, then ${waiting()} more`;
    if (failed()) return `${failed()} failed: ${exportItems().find((i) => i.status === "error")?.error}`;
    return "Tap Save to send to your music folder";
  };
  return (
    <Show when={exportItems().length}>
      <div class="tray" role="status">
        <Show when={busy()}><span class="spinner" /></Show>
        <div class="row-text">
          <div class="row-title">
            {busy() ? `Downloading ${ready() + failed() + 1} of ${exportItems().length}` : ready() ? `${files(ready())} ready` : "Download failed"}
          </div>
          <div class="row-sub"><span class="truncate">{detail()}</span></div>
        </div>
        <Show when={failed() && !busy()}><button class="btn small secondary" onClick={retryExports}>Retry</button></Show>
        <Show when={ready() && !busy()}><button class="btn small primary" onClick={saveExports}>Save</button></Show>
        <button class="icon-btn" aria-label="Cancel downloads" onClick={clearExports}><IX size={18} /></button>
      </div>
    </Show>
  );
}
