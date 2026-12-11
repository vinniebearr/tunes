import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import { VitePWA } from "vite-plugin-pwa";

// BASE_PATH is set by the GitHub Pages workflow to "/<repo-name>/".
// Locally (and on Cloudflare Pages) the app is served from "/".
const base = process.env.BASE_PATH || "/";

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version || "1.0.0"),
  },
  plugins: [
    solid(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: false,
      includeAssets: ["icons/*.png", "icons/*.svg"],
      manifest: {
        name: "Tunes",
        short_name: "Tunes",
        description: "Search, listen, and save songs as music files.",
        id: base,
        start_url: base,
        scope: base,
        display: "standalone",
        orientation: "portrait",
        background_color: "#040405",
        theme_color: "#040405",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "icons/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,svg,woff2}"],
        navigateFallback: `${base}index.html`,
        cleanupOutdatedCaches: true,
        // Activate new versions immediately so updates land on the next app launch.
        skipWaiting: true,
        clientsClaim: true,
        runtimeCaching: [
          {
            // Artwork. Cached forever so saved songs show covers offline.
            urlPattern: ({ url }) =>
              url.hostname === "i.ytimg.com" || url.hostname === "i9.ytimg.com",
            handler: "CacheFirst",
            options: {
              cacheName: "artwork",
              expiration: { maxEntries: 6000 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  build: { target: "es2020" },
});
