import { For, Show, createSignal, onMount } from "solid-js";
import { downloads, ensureRecs, fresh, recs, recsFailed, recsLoading, refreshRecs, type RecSection } from "../lib/recs";
import { playTrack } from "../lib/player";
import { online } from "../lib/online";
import { TrackRow } from "../ui/TrackRow";
import { setTab } from "../ui/nav";
import { ISync } from "../ui/icons";
import { Header } from "./common";

const FIRST = 4; // songs shown per section until "Show all"

function Section(props: { section: RecSection }) {
  const [all, setAll] = createSignal(false);
  const tracks = () => fresh(props.section);
  return (
    <Show when={tracks().length}>
      <section class="rec">
        <h3 class="rec-title">
          <span>{props.section.title}<Show when={props.section.note}><small>{props.section.note}</small></Show></span>
          <Show when={tracks().length > FIRST}>
            <button class="link" onClick={() => setAll(!all())}>{all() ? "Show less" : `Show all ${tracks().length}`}</button>
          </Show>
        </h3>
        <For each={all() ? tracks() : tracks().slice(0, FIRST)}>{(t) => <TrackRow track={t} onPlay={() => playTrack(t)} />}</For>
      </section>
    </Show>
  );
}

export function ForYou() {
  onMount(ensureRecs);
  const any = () => recs.genres.length + recs.artists.length > 0;
  return (
    <div class="page">
      <Header
        title="For you"
        large
        right={
          <Show when={downloads().length}>
            <button class="icon-btn" aria-label="Refresh suggestions" disabled={recsLoading()} onClick={refreshRecs}>
              <Show when={recsLoading()} fallback={<ISync size={20} />}><span class="spinner" /></Show>
            </button>
          </Show>
        }
      />
      <Show
        when={downloads().length}
        fallback={
          <div class="empty">
            <p>Download a few songs and you'll get suggestions here, grouped by genre and by artist.</p>
            <button class="btn primary" onClick={() => setTab("search")}>Search music</button>
          </div>
        }
      >
        <Show when={recsFailed() && online()}>
          <p class="empty small">Couldn't get new suggestions. Tap the arrows at the top to try again.</p>
        </Show>
        <Show when={!any()}>
          <p class="empty">{!online() ? "You're offline. Suggestions need internet." : recsLoading() ? "Finding songs based on your downloads…" : "No suggestions yet."}</p>
        </Show>
        <Show when={recs.genres.length}>
          <h2 class="section">By genre</h2>
          <For each={recs.genres}>{(s) => <Section section={s} />}</For>
        </Show>
        <Show when={recs.artists.length}>
          <h2 class="section">By artist</h2>
          <For each={recs.artists}>{(s) => <Section section={s} />}</For>
        </Show>
      </Show>
    </div>
  );
}
