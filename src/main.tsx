import { render } from "solid-js/web";
import { registerSW } from "virtual:pwa-register";
import { App } from "./ui/App";
import { initPlayer } from "./lib/player";
import { initDownloader } from "./lib/downloader";
import { initCloud } from "./lib/cloud";
import { requestPersistence } from "./lib/storage";
import { probeInstances } from "./lib/instances";
import "./styles.css";

render(() => <App />, document.getElementById("root")!);

initPlayer();
initDownloader();
initCloud();
// Ask the browser not to evict downloads under storage pressure (granted for Home Screen apps).
requestPersistence();
// Measure which music server is fastest from here, so streams go to it first.
probeInstances();
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && probeInstances());
window.addEventListener("online", () => probeInstances());

if ("serviceWorker" in navigator && !import.meta.env.DEV) {
  registerSW({ immediate: true });
}
