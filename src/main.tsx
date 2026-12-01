import { render } from "solid-js/web";
import { registerSW } from "virtual:pwa-register";
import { App } from "./ui/App";
import { initPlayer } from "./lib/player";
import { initDownloader } from "./lib/downloader";
import { initCloud } from "./lib/cloud";
import { requestPersistence } from "./lib/storage";
import "./styles.css";

render(() => <App />, document.getElementById("root")!);

initPlayer();
initDownloader();
initCloud();
// Ask the browser not to evict downloads under storage pressure (granted for Home Screen apps).
requestPersistence();

if ("serviceWorker" in navigator && !import.meta.env.DEV) {
  registerSW({ immediate: true });
}
