import { render } from "solid-js/web";
import { registerSW } from "virtual:pwa-register";
import { App } from "./ui/App";
import { initPlayer, player } from "./lib/player";
import { requestPersistence } from "./lib/storage";
import { probeInstances } from "./lib/instances";
// Inter Tight, bundled so it works offline (Helvetica Now is used instead where installed).
import "@fontsource/inter-tight/latin-400.css";
import "@fontsource/inter-tight/latin-500.css";
import "@fontsource/inter-tight/latin-600.css";
import "@fontsource/inter-tight/latin-700.css";
import "./styles.css";
import { exportItems } from "./lib/exporter";

render(() => <App />, document.getElementById("root")!);

initPlayer();
// Account sync is gone: drop its sign-in from the device.
["config", "session", "meta"].forEach((k) => localStorage.removeItem(`tunes.cloud.${k}.v1`));
// Ask iOS not to clean up songs an older version still keeps inside the app.
requestPersistence();
// Measure which music server is fastest from here, so streams go to it first.
probeInstances();
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && probeInstances());
window.addEventListener("online", () => probeInstances());

if ("serviceWorker" in navigator && !import.meta.env.DEV) {
  registerSW({
    immediate: true,
    // A new version reloads the page. Never do that in the middle of a song or while
    // files are waiting to be saved: it would cut the music off. It applies on the next launch.
    onNeedReload: () => {
      if (!player.playing && !player.loading && !exportItems().length) location.reload();
    },
  });
}
