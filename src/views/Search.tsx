import { For, Show, createMemo, createSignal, onCleanup } from "solid-js";
import { lib } from "../lib/library";
import { playTrack } from "../lib/player";
import { search, suggestions, warm } from "../lib/yt";
import { saved } from "../lib/storage";
import { online } from "../lib/online";
import type { Track } from "../lib/types";
import { debounce, lsGet, lsSet } from "../lib/util";
import { TrackRow } from "../ui/TrackRow";
import { ISearch, IX } from "../ui/icons";
import { Header } from "./common";

const RECENT_KEY = "tunes.searches.v1";
const [query, setQuery] = createSignal("");
const [results, setResults] = createSignal<Track[]>([]);
const [submitted, setSubmitted] = createSignal("");
const [page, setPage] = createSignal(1);
const [loading, setLoading] = createSignal(false);
const [error, setError] = createSignal("");
const [recentSearches, setRecentSearches] = createSignal<string[]>(lsGet(RECENT_KEY, []));

export function Search() {
  const [sugg, setSugg] = createSignal<string[]>([]);
  let ctrl: AbortController | undefined;
  let input!: HTMLInputElement;

  const fetchSugg = debounce(async (q: string) => {
    if (q.length < 2 || !online() || q === submitted()) return setSugg([]);
    try {
      setSugg(await suggestions(q));
    } catch {
      setSugg([]);
    }
  }, 350);

  const run = async (q: string, more = false) => {
    q = q.trim();
    if (!q) return;
    setSugg([]);
    input?.blur();
    if (!more) {
      setSubmitted(q);
      setPage(1);
      setResults([]);
      const r = [q, ...recentSearches().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 12);
      setRecentSearches(r);
      lsSet(RECENT_KEY, r);
    }
    if (!online()) return setError("You're offline. Search only works with internet — your library below still works.");
    ctrl?.abort();
    ctrl = new AbortController();
    setLoading(true);
    setError("");
    try {
      const p = more ? page() + 1 : 1;
      const r = await search(q, p, ctrl.signal);
      const known = new Set(results().map((t) => t.id));
      setResults(more ? [...results(), ...r.filter((t) => !known.has(t.id))] : r);
      // Look up the top results right away (a few KB each) so tapping one starts almost instantly.
      if (!more) r.filter((t) => !saved[t.id]).slice(0, 3).forEach((t) => warm(t.id));
      setPage(p);
    } catch (e) {
      if ((e as DOMException).name !== "AbortError") setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };
  onCleanup(() => ctrl?.abort());

  // Matches from your own library work offline too.
  const libraryMatches = createMemo(() => {
    const q = query().trim().toLowerCase();
    if (q.length < 2) return [];
    return Object.values(lib.tracks)
      .filter((t) => t.title.toLowerCase().includes(q) || t.author.toLowerCase().includes(q))
      .slice(0, 5);
  });

  return (
    <div class="page">
      <Header title="Search" large />
      <form class="search-box" onSubmit={(e) => { e.preventDefault(); run(query()); }}>
        <ISearch size={18} />
        <input
          ref={input}
          type="search"
          enterkeyhint="search"
          placeholder="Songs, artists"
          autocomplete="off"
          autocorrect="off"
          value={query()}
          onInput={(e) => { setQuery(e.currentTarget.value); fetchSugg(e.currentTarget.value); }}
        />
        <Show when={query()}>
          <button type="button" class="icon-btn clear" aria-label="Clear" onClick={() => { setQuery(""); setSugg([]); input.focus(); }}><IX size={16} /></button>
        </Show>
      </form>

      <Show when={sugg().length}>
        <div class="suggestions">
          <For each={sugg()}>{(s) => <button onClick={() => { setQuery(s); run(s); }}><ISearch size={14} /> {s}</button>}</For>
        </div>
      </Show>

      <Show when={libraryMatches().length && query() !== submitted()}>
        <h3 class="section">In your library</h3>
        <For each={libraryMatches()}>{(t) => <TrackRow track={t} onPlay={() => playTrack(t)} />}</For>
      </Show>

      <Show when={!submitted() && !query() && recentSearches().length}>
        <h3 class="section">
          Recent searches
          <button class="link" onClick={() => { setRecentSearches([]); lsSet(RECENT_KEY, []); }}>Clear</button>
        </h3>
        <div class="recent-searches">
          <For each={recentSearches()}>{(s) => <button onClick={() => { setQuery(s); run(s); }}>{s}</button>}</For>
        </div>
      </Show>

      <Show when={error()}><p class="empty error-text">{error()}</p></Show>

      <Show when={results().length}>
        <h3 class="section">Results</h3>
        <For each={results()}>{(t) => <TrackRow track={t} onPlay={() => playTrack(t)} />}</For>
        <button class="btn secondary block" disabled={loading()} onClick={() => run(submitted(), true)}>
          {loading() ? "Loading…" : "More results"}
        </button>
      </Show>

      <Show when={loading() && !results().length}>
        <div class="loading"><span class="spinner" /></div>
      </Show>
      <Show when={submitted() && !loading() && !results().length && !error()}>
        <p class="empty">No results for “{submitted()}”.</p>
      </Show>
    </div>
  );
}
