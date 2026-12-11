/**
 * "For you": songs picked from what you've downloaded, grouped by genre and by
 * artist.
 *
 * - Similar songs come from YouTube's related list of a few downloaded songs.
 * - YouTube has no genres, so each artist is looked up in Apple's public music
 *   catalogue (artist name only, remembered afterwards). A suggestion goes in
 *   the section of its own genre, not the genre of the song that led to it.
 * - "More from" sections are searches for the artists you download most.
 *
 * Nothing runs until the tab is opened, and results are kept for a day.
 */
import { createSignal } from "solid-js";
import { createStore } from "solid-js/store";
import { exported, songNames, wasExported } from "./exporter";
import { oldTracks } from "./library";
import type { Track } from "./types";
import { lsGet, lsSet, shuffleArray } from "./util";
import { getVideoInfo, looksLikeSong, search } from "./yt";

export interface RecSection {
  title: string;
  note?: string;
  tracks: Track[];
}
interface Recs {
  at: number;
  /** How many downloads this was based on. */
  basis: number;
  genres: RecSection[];
  artists: RecSection[];
}

const CACHE_KEY = "tunes.recs.v1";
const GENRE_KEY = "tunes.genres.v1";
const DAY = 24 * 3600 * 1000;
const MAX_GENRES = 8;
const SEEDS_PER_GENRE = 3;
const THIN = 6; // a genre with fewer suggestions than this gets a second round
const PER_ARTIST = 2; // per genre section, so one artist can't fill it
const MAX_ARTISTS = 6;
const PER_SECTION = 15;

const [recs, setRecs] = createStore<Recs>(lsGet<Recs>(CACHE_KEY, { at: 0, basis: 0, genres: [], artists: [] }));
const [loading, setLoading] = createSignal(false);
const [failed, setFailed] = createSignal(false);
export { recs, loading as recsLoading, failed as recsFailed };

/** Everything the user has downloaded, newest first, including the old library. */
export function downloads(): Track[] {
  const seen = new Set<string>();
  return [...exported(), ...oldTracks()].filter((t) => !seen.has(t.id) && !!seen.add(t.id));
}

/* ---------- names ---------- */

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/^the /, "")
    .trim();

/** Main artist: "Gotye ft. Kimbra" and "Queen & David Bowie" count as Gotye and Queen. */
function mainArtist(t: Track): string {
  // "@AmrDiab" is a channel handle in the title: Amr Diab.
  const full = songNames(t).artist.replace(/^@(\S+)/, (_, h: string) => h.replace(/([a-z])([A-Z])/g, "$1 $2"));
  const name = full.split(/\s+(?:feat\.?|ft\.?|featuring|with|x|vs\.?)\s+|\s*,\s*/i)[0];
  // "Official" and "VEVO"-style channel names, e.g. "Queen Official".
  return name.replace(/\s+(official|music|tv|channel)$/i, "").trim();
}

/** Same song under different uploads: "Yellow (Official Video)" and "Yellow [Lyrics]" match. */
function songKey(t: Track): string {
  const title = songNames(t)
    .title.replace(/[([].*?[)\]]/g, " ")
    .replace(/\s(feat\.?|ft\.?|featuring)\s.*$/i, " ");
  return `${plain(mainArtist(t))}|${plain(title) || plain(songNames(t).title)}`;
}

/* ---------- genres ---------- */

const genreOf = lsGet<Record<string, string>>(GENRE_KEY, {});
let genreLookupsOff = false; // Apple limits lookups per minute; stop asking once it says so

/** Apple's catalogue has hundreds of narrow genres; these are the ones worth a section. */
function family(g: string): string {
  const rules: [RegExp, string][] = [
    [/arab|egypt|khaleej|levant|maghreb/i, "Arabic"],
    [/k-pop|korean/i, "K-Pop"],
    [/j-pop|japan|anime/i, "Japanese"],
    [/latin|reggaeton|urbano|salsa|bachata/i, "Latin"],
    [/afro/i, "Afrobeats"],
    [/hip.?hop|rap/i, "Hip-Hop"],
    [/r&b|soul|funk|disco/i, "R&B & Soul"],
    [/dance|electro|house|techno|trance|dubstep|drum/i, "Dance & Electronic"],
    [/metal|hard rock/i, "Metal & Hard Rock"],
    [/alternative|indie|punk|grunge/i, "Alternative & Indie"],
    [/rock/i, "Rock"],
    [/country|folk|americana|singer/i, "Country & Folk"],
    [/jazz|blues/i, "Jazz & Blues"],
    [/classical|orchestr|opera/i, "Classical"],
    [/soundtrack|score/i, "Soundtracks"],
    [/reggae|dancehall/i, "Reggae"],
    [/pop/i, "Pop"],
  ];
  return rules.find(([r]) => r.test(g))?.[1] ?? g;
}

async function getJSON(url: string): Promise<{ results?: { artistName?: string; primaryGenreName?: string }[] }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (res.status === 403 || res.status === 429) genreLookupsOff = true;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** An artist's genre, or "" if unknown. Found genres are remembered for good. */
async function genre(artist: string): Promise<string> {
  const key = plain(artist);
  if (!key) return "";
  if (key in genreOf) return genreOf[key];
  if (genreLookupsOff) return "";
  try {
    const d = await getJSON(`https://itunes.apple.com/search?media=music&entity=song&attribute=artistTerm&limit=10&term=${encodeURIComponent(artist)}`);
    const votes = new Map<string, number>();
    for (const r of d.results || []) {
      const name = plain(r.artistName || "");
      if (!r.primaryGenreName || !(name === key || name.startsWith(`${key} `))) continue;
      const g = family(r.primaryGenreName);
      votes.set(g, (votes.get(g) || 0) + 1);
    }
    genreOf[key] = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
    lsSet(GENRE_KEY, genreOf);
    return genreOf[key];
  } catch {
    return ""; // try again next time
  }
}

/* ---------- building ---------- */

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  const queue = items.slice();
  await Promise.all(
    Array.from({ length: size }, async () => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) await fn(next).catch(() => {});
    }),
  );
}

/** Most frequent first; ties keep the order of first appearance (newest downloads). */
function ranked(values: string[]): string[] {
  const count = new Map<string, number>();
  values.filter(Boolean).forEach((v) => count.set(v, (count.get(v) || 0) + 1));
  return [...count].sort((a, b) => b[1] - a[1]).map(([v]) => v);
}

async function buildArtists(have: Track[], owned: Set<string>, names: Map<string, string>): Promise<RecSection[]> {
  const top = ranked(have.map((t) => plain(mainArtist(t)))).slice(0, MAX_ARTISTS);
  const found = new Map<string, Track[]>();
  await pool(top, 2, async (key) => {
    const name = names.get(key)!;
    const seen = new Set<string>();
    const list = (await search(name)).filter((t) => {
      if (!looksLikeSong(t) || plain(mainArtist(t)) !== key) return false;
      const song = songKey(t);
      return !owned.has(song) && !seen.has(song) && !!seen.add(song);
    });
    if (list.length) found.set(key, list.slice(0, PER_SECTION));
  });
  return top.filter((k) => found.has(k)).map((k) => ({ title: names.get(k)!, tracks: found.get(k)! }));
}

async function buildGenres(have: Track[], owned: Set<string>, names: Map<string, string>): Promise<RecSection[]> {
  // Genres of what was downloaded, then a few songs of each genre to start from.
  const artists = ranked(have.map((t) => plain(mainArtist(t)))).slice(0, 15);
  await pool(artists, 3, async (a) => void (await genre(names.get(a)!)));
  const known = (t: Track) => genreOf[plain(mainArtist(t))] || "";
  const top = ranked(have.map(known)).slice(0, MAX_GENRES);
  const seeds = top.flatMap((g) => shuffleArray(have.filter((t) => known(t) === g)).slice(0, SEEDS_PER_GENRE));
  if (seeds.length < 4) seeds.push(...shuffleArray(have.filter((t) => !seeds.includes(t))).slice(0, 4 - seeds.length));

  // Related songs, counting how many of the starting songs lead to each one.
  const candidates = new Map<string, { track: Track; hits: number }>();
  let answered = 0;
  const collect = async (from: Track[]) => {
    await pool(from, 3, async (seed) => {
      const { related } = await getVideoInfo(seed.id);
      answered++;
      for (const t of related) {
        const key = songKey(t);
        if (!looksLikeSong(t) || owned.has(key)) continue;
        const c = candidates.get(key);
        if (c) c.hits++;
        else candidates.set(key, { track: t, hits: 1 });
      }
    });
    await pool([...new Set([...candidates.values()].map((c) => mainArtist(c.track)))], 3, async (a) => void (await genre(a)));
  };
  /** Artists you don't have yet first, then by how many of your songs lead there; a couple per artist. */
  const pick = (ok: (t: Track) => boolean): Track[] => {
    const perArtist = new Map<string, number>();
    const isNew = (t: Track) => (names.has(plain(mainArtist(t))) ? 0 : 1);
    return [...candidates.values()]
      .filter((c) => ok(c.track))
      .sort((a, b) => isNew(b.track) - isNew(a.track) || b.hits - a.hits)
      .map((c) => c.track)
      .filter((t) => {
        const a = plain(mainArtist(t));
        perArtist.set(a, (perArtist.get(a) || 0) + 1);
        return perArtist.get(a)! <= PER_ARTIST;
      })
      .slice(0, PER_SECTION);
  };
  await collect(seeds);
  if (!answered) throw new Error("No related songs");
  // Genres that came out thin: follow their best suggestions one step further.
  await collect(top.map((g) => pick((t) => known(t) === g)).filter((l) => l.length < THIN).flatMap((l) => l.slice(0, 2)));

  const sections = top
    .map((g) => {
      const likes = ranked(have.filter((t) => known(t) === g).map((t) => plain(mainArtist(t)))).slice(0, 2);
      return { title: g, note: `Because you like ${likes.map((a) => names.get(a)).join(" and ")}`, tracks: pick((t) => known(t) === g) };
    })
    .filter((s) => s.tracks.length > 1);
  const placed = new Set(sections.map((s) => s.title));
  // Only artists found in the catalogue, which keeps random uploads out (unless lookups aren't working at all).
  const rest = pick((t) => !placed.has(known(t)) && (!!known(t) || !top.length));
  if (rest.length) sections.push({ title: sections.length ? "Something different" : "Similar songs", note: "Related to your downloads", tracks: rest });
  return sections;
}

export async function refreshRecs() {
  const have = downloads();
  if (loading() || !have.length || !navigator.onLine) return;
  setLoading(true);
  setFailed(false);
  genreLookupsOff = false;
  const owned = new Set(have.map(songKey));
  const names = new Map<string, string>();
  have.forEach((t) => {
    const a = mainArtist(t);
    if (!names.has(plain(a))) names.set(plain(a), a);
  });
  // Each half appears as soon as it's ready, and keeps its old list if it fails.
  const [a, g] = await Promise.allSettled([
    buildArtists(have, owned, names).then((s) => s.length && setRecs("artists", s)),
    buildGenres(have, owned, names).then((s) => s.length && setRecs("genres", s)),
  ]);
  if (a.status === "rejected" || g.status === "rejected" || !(recs.genres.length || recs.artists.length)) setFailed(true);
  else {
    setRecs({ at: Date.now(), basis: have.length });
    lsSet(CACHE_KEY, recs);
  }
  setLoading(false);
}

/** Called when the tab opens: refresh if it's a day old or there are enough new downloads. */
export function ensureRecs() {
  const n = downloads().length;
  if (Date.now() - recs.at > DAY || Math.abs(n - recs.basis) >= Math.max(1, Math.min(5, Math.round(recs.basis / 4)))) refreshRecs();
}

/** Suggestions that haven't been downloaded since. */
export const fresh = (s: RecSection) => s.tracks.filter((t) => !wasExported(t.id));
