# Tunes

A personal web app for iPhone: search for a song, listen to it, and save it as a normal music file. Play your files in any music app you like.

- **Search and listen.** Streaming, radio and unlimited skips, with no ads.
- **Download.** The arrow on any song makes an M4A with title, artist and cover. The audio is YouTube's own AAC, copied without re-encoding, so nothing is lost. (Converting to MP3 would only lower the quality.)
- **For you.** Suggestions based on what you've downloaded, by genre and by artist. Genres come from Apple's public music catalogue: the app sends it artist names, nothing else. Suggestions are made on your phone and kept for a day.
- **Save to your music folder** through the iPhone share menu.

It's based on the approach of [ytify](https://github.com/n-ce/ytify) (GPL-3.0): audio-only YouTube streams through public [Invidious](https://invidious.io) instances. Licensed GPL-3.0.

---

## Install on iPhone

1. Open the app's URL in **Safari**, then **Share → Add to Home Screen**.
2. Make the one-time Shortcut that always saves to your folder:
   1. **Shortcuts → +**, name it *Save to Music*.
   2. Add the action **Save File**, turn **Ask Where to Save** off, and choose your music folder.
   3. In its details, turn on **Show in Share Sheet** (it should receive **Files** and **Media**).

After that: tap the arrow on a song, tap **Save**, pick *Save to Music*. Without the Shortcut, pick **Save to Files** instead.

You can tap the arrow on several songs and save them together. Big batches are prepared 20 at a time. Keep Tunes open until they're ready: iOS pauses web apps in the background.

## Why it doesn't have playlists or offline playback any more

Versions before 2.0 did. iOS can't reliably resume a paused Home Screen web app from the lock screen ([WebKit bug 243258](https://bugs.webkit.org/show_bug.cgi?id=243258), open since 2022), and regular music apps don't have that problem.

Songs saved inside older versions are kept. **Downloads → Old library** saves them as files, and deletes them when you choose to.

---

## Deploy

The list of saved songs and the old library are stored per website address, so keep the URL the same: don't rename the repo or your GitHub username.

### GitHub Pages (recommended)

1. Create a GitHub repo (for example `tunes`) and push this folder to it.
2. In the repo, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Push to `main`. The included workflow (`.github/workflows/deploy.yml`) builds and deploys automatically.
4. Your app is at `https://<your-username>.github.io/<repo-name>/`.

### Cloudflare Pages (alternative)

Create a Pages project from the repo with build command `npm run build` and output directory `dist`. The URL `https://<project>.pages.dev` is fixed by the project name.

### Local development

```
npm install
npm run dev        # dev server
npm run build && npm run preview   # production build with the service worker
```

---

## When music servers are down

Search and streaming rely on public Invidious instances run by volunteers. They come and go, and YouTube blocks some of them from time to time. Files you've already saved are never affected.

- The app automatically rotates to another instance when one fails. Downloads retry on a different instance.
- **Settings → Music servers** shows each instance's status (green = working, amber = search works but audio is blocked, red = failing):
  - **Test all servers** checks every instance end to end.
  - **Find more instances** pulls the public list from `api.invidious.io`.
  - **Add instance** lets you add any Invidious instance URL. It needs the API enabled and CORS open.
- If everything is red: wait a few hours (blocks are often temporary), look for working instances at [docs.invidious.io/instances](https://docs.invidious.io/instances/), or check the instance list in ytify's repo (`src/modules/getStreamData.ts`), which its maintainer keeps current. To change the built-in defaults, edit `DEFAULT_INSTANCES` in `src/lib/instances.ts`.

As of Dec 2026, `yt.chocolatemoo53.com` and `eu.yt.chocolatemoo53.com` work from browsers. `echostreamz.com` works but currently sends a duplicate CORS header, which browsers reject.

---

## How it works (short)

| Piece | Where |
| --- | --- |
| Instance ranking & rotation | `src/lib/instances.ts` |
| Search, stream formats, radio | `src/lib/yt.ts` |
| Downloads, batches, share sheet | `src/lib/exporter.ts` |
| Fragmented AAC → tagged M4A | `src/lib/m4a.ts` |
| Suggestions | `src/lib/recs.ts` |
| Streaming player & queue | `src/lib/player.ts` |
| Settings, old library | `src/lib/library.ts`, `src/lib/storage.ts` |

Not affiliated with YouTube. Use of YouTube content is subject to YouTube's Terms of Service.
