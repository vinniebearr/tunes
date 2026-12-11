# Tunes

A personal, ad-free music app for iPhone that runs as a Home Screen web app. No App Store, no sideloading, and no audio server of your own.

- **Discover by streaming.** Search, radio, and unlimited skips. Only this uses data, and it streams at a low "data saver" quality by default.
- **Playlists are offline-first.** Adding a song to any playlist or Liked Songs downloads its audio (M4A/AAC, which iPhone plays natively) into the app's private storage. Saved songs play with no internet and without needing any server.
- **Optional account.** Playlists, likes and settings sync through your own free Supabase project. Audio is never uploaded. On a new device, sign in and your music downloads again.

It's based on the approach of [ytify](https://github.com/n-ce/ytify) (GPL-3.0): audio-only YouTube streams through public [Invidious](https://invidious.io) instances, played in a PWA. It's a focused rebuild rather than a fork, because ytify now depends on its own private backend, which only accepts requests from ytify's domains. Licensed GPL-3.0.

---

## 1. Deploy (free, permanent URL)

### Why the URL must never change

Everything on your iPhone (downloaded songs, playlists, settings, your sign-in) is stored **per website address (origin)**. If the app ever moves to a different URL, the iPhone treats it as a different app with empty storage, and you would re-download everything. So pick the URL once and keep it:

- Don't rename the GitHub repo or your GitHub username later. Either one changes the URL.
- A custom domain is fine, but only if you set it up **before** you start using the app, and never change it afterwards.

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

## 2. Set up account sync (optional, free)

Account sync only stores metadata: playlists, liked songs, song IDs and titles, and settings. It's a single small JSON row per user.

1. Create a free project at [supabase.com](https://supabase.com).
2. **SQL Editor → New query**: paste the contents of [`supabase/schema.sql`](supabase/schema.sql) and click **Run**. This creates the `user_data` table with row-level security, so each account can only read its own row.
3. **Authentication → Sign In / Providers → Email**: keep Email enabled. Turning **Confirm email** off is recommended. (With it on, you tap the link in the email once, then sign in inside the app.)
4. **Project Settings → API**: copy the **Project URL** and the **anon / public key**. The anon key is designed to be public; row-level security is what protects your data.
5. Give them to the app, using either option:
   - **Built in (best):** in the GitHub repo, go to **Settings → Secrets and variables → Actions → Variables** and add `SUPABASE_URL` and `SUPABASE_ANON_KEY`, then re-run the deploy. A new device then only needs your email and password.
   - **Per device:** in the app, open **Settings → Account & sync → Server settings** and paste the values.
6. In the app, open **Settings → Account & sync**, then **Create account** (first time) or **Sign in**.

Sign-in uses an email and password, not magic links. That's deliberate: on iPhone, a Home Screen app and Safari keep separate storage, so a link opened from your email would sign in *Safari*, not the app.

**How sync behaves:** the app syncs automatically a few seconds after each change, when you open the app, and when you come back online. Each playlist is "last change wins", and deleted playlists are deleted on every device. Whether a playlist is *downloaded* is per device, so removing downloads on one device doesn't affect another.

### No account? Use backups

**Settings → Backup → Export backup…** opens the share sheet. Choose **Save to Files → iCloud Drive**. **Import backup…** merges a backup back in without deleting anything. A backup contains metadata only, so songs re-download after an import.

---

## 3. Install on iPhone

1. Open your app URL in **Safari**. It must be Safari to install.
2. Tap **Share → Add to Home Screen → Add**.
3. Open **Tunes from the Home Screen** from now on. The installed app has its own storage, separate from Safari's.
4. In **Settings → Storage**, tap **Enable** under "Protected from cleanup" if it isn't already on.

Tips:

- **Background playback & lock screen:** music keeps playing with the screen locked, and the lock screen and Control Center show play/pause/next/previous and a scrubber.
- **Big syncs:** iOS pauses web apps in the background, which pauses downloads. Keep Tunes open on screen during a big sync. The app keeps the screen awake while downloading. If it gets interrupted, downloads resume from the last saved megabyte the next time you open the app.
- **Data use:** streaming defaults to "Data saver" (~0.35 MB per minute). Saved songs use no data. Download quality (Settings → Downloads) shows the size per song for each level.

---

## Saving songs as music files

**⋯ → Save as music file** on any song (or on a whole playlist) makes a normal M4A with title, artist and cover, for use in any music player. When it's ready, tap **Save** and pick **Save to Files**.

To always save to the same folder, make a Shortcut once:

1. **Shortcuts → +**, name it *Save to Music*, then in its details turn on **Show in Share Sheet** and let it receive **Files** and **Media**.
2. Add the action **Save File**, turn **Ask Where to Save** off, and choose your music folder.
3. In Tunes, tap **Save** and pick *Save to Music* in the share menu.

Known limit: iOS can't resume a paused Home Screen web app from the lock screen ([WebKit bug 243258](https://bugs.webkit.org/show_bug.cgi?id=243258)). Saved files in a regular music app don't have that problem.

---

## 4. When music servers are down

Search and streaming rely on public Invidious instances run by volunteers. They come and go, and YouTube blocks some of them from time to time. **Your saved songs are never affected.**

- The app automatically rotates to another instance when one fails. Downloads retry on a different instance and keep the parts already downloaded.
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
| Instance rotation & health | `src/lib/instances.ts` |
| Search, stream formats (AAC preferred), radio | `src/lib/yt.ts` |
| Resumable downloads (1 MiB checkpoints in IndexedDB, ≤8 MiB requests) | `src/lib/downloader.ts` |
| Audio storage (OPFS, IndexedDB fallback) | `src/lib/storage.ts` |
| Player, queue, Media Session | `src/lib/player.ts` |
| Library & playlists | `src/lib/library.ts` |
| Supabase sync (REST, no SDK) & merge | `src/lib/cloud.ts`, `src/lib/merge.ts` |
| JSON backup | `src/lib/backup.ts` |

To test sync locally without a Supabase project, run `npm run mock-supabase` and use `http://localhost:54321` with key `local-anon-key` in Server settings.

Not affiliated with YouTube. Use of YouTube content is subject to YouTube's Terms of Service.
