import { For, Show, createSignal, onMount } from "solid-js";
import {
  audio,
  current,
  cycleRepeat,
  moveInQueue,
  next,
  playAt,
  player,
  prev,
  seek,
  toggle,
  toggleShuffle,
  clearUpcoming,
} from "../lib/player";
import { isLiked, toggleLike } from "../lib/library";
import { cleanAuthor, cleanTitle, formatTime } from "../lib/util";
import { toast } from "../lib/toast";
import { Artwork, SongState, TrackRow } from "./TrackRow";
import { nowPlayingOpen, openSheet, queueOpen, setNowPlayingOpen, setQueueOpen } from "./nav";
import { makeSortable } from "./sortable";
import { IDown, IHeart, IHeartFill, IMore, INext, IPause, IPlay, IPlusCircle, IPrev, IQueue, IRepeat, IRepeatOne, IShuffle } from "./icons";

export function MiniPlayer() {
  const progress = () => (player.duration ? (player.time / player.duration) * 100 : 0);
  return (
    <Show when={current()}>
      {(t) => (
        <div class="mini" onClick={() => setNowPlayingOpen(true)}>
          <Artwork id={t().id} size={40} />
          <div class="row-text">
            <div class="row-title">{cleanTitle(t().title)}</div>
            <div class="row-sub"><SongState id={t().id} /><span class="truncate">{cleanAuthor(t().author)}</span></div>
          </div>
          <button class="icon-btn" aria-label={player.playing ? "Pause" : "Play"} onClick={(e) => { e.stopPropagation(); toggle(); }}>
            <Show when={player.loading && !player.playing} fallback={player.playing ? <IPause size={26} /> : <IPlay size={26} />}>
              <span class="spinner" />
            </Show>
          </button>
          <button class="icon-btn" aria-label="Next" onClick={(e) => { e.stopPropagation(); next(); }}>
            <INext size={24} />
          </button>
          <div class="mini-progress" style={{ width: `${progress()}%` }} />
        </div>
      )}
    </Show>
  );
}

export function NowPlaying() {
  const [scrub, setScrub] = createSignal<number | null>(null);
  const duration = () => player.duration || current()?.duration || 0;
  const pos = () => scrub() ?? player.time;
  return (
    <div class="now-playing" classList={{ open: nowPlayingOpen() }} aria-hidden={!nowPlayingOpen()}>
      <Show when={current()}>
        {(t) => (
          <>
            <div class="np-bg" style={{ "background-image": `url(https://i.ytimg.com/vi/${t().id}/mqdefault.jpg)` }} />
            <div class="np-top">
              <button class="icon-btn" aria-label="Close" onClick={() => setNowPlayingOpen(false)}><IDown size={28} /></button>
              <div class="np-source">
                <SongState id={t().id} />
                {player.source === "local" ? "Playing from iPhone" : player.source === "stream" ? "Streaming" : ""}
              </div>
              <button class="icon-btn" aria-label="More" onClick={() => openSheet({ type: "track", track: t() })}><IMore size={22} /></button>
            </div>
            <div class="np-art-wrap">
              <Artwork id={t().id} hq class="np-art" />
            </div>
            <div class="np-meta">
              <div class="row-text">
                <div class="np-title">{cleanTitle(t().title)}</div>
                <div class="np-artist">{cleanAuthor(t().author)}</div>
              </div>
              <button class="icon-btn" aria-label="Add to playlist" onClick={() => openSheet({ type: "add", tracks: [t()] })}><IPlusCircle size={26} /></button>
              <button class="icon-btn like" classList={{ on: isLiked(t().id) }} aria-label="Like" onClick={() => toast(toggleLike(t()) ? "Added to Liked Songs" : "Removed from Liked Songs")}>
                {isLiked(t().id) ? <IHeartFill size={26} /> : <IHeart size={26} />}
              </button>
            </div>
            <div class="np-scrub">
              <input
                type="range"
                min="0"
                max={duration() || 1}
                step="0.1"
                value={pos()}
                style={{ "--p": `${duration() ? (pos() / duration()) * 100 : 0}%` }}
                onInput={(e) => setScrub(+e.currentTarget.value)}
                onChange={(e) => { seek(+e.currentTarget.value); setScrub(null); }}
                aria-label="Seek"
              />
              <div class="np-times"><span>{formatTime(pos())}</span><span>-{formatTime(Math.max(0, duration() - pos()))}</span></div>
            </div>
            <div class="np-controls">
              <button class="icon-btn small" classList={{ on: player.shuffle }} aria-label="Shuffle" onClick={toggleShuffle}><IShuffle size={22} /></button>
              <button class="icon-btn big" aria-label="Previous" onClick={prev}><IPrev size={38} /></button>
              <button class="play-btn" aria-label={player.playing ? "Pause" : "Play"} onClick={toggle}>
                <Show when={player.loading && !player.playing} fallback={player.playing ? <IPause size={40} /> : <IPlay size={40} />}>
                  <span class="spinner big" />
                </Show>
              </button>
              <button class="icon-btn big" aria-label="Next" onClick={() => next()}><INext size={38} /></button>
              <button class="icon-btn small" classList={{ on: player.repeat !== "off" }} aria-label={`Repeat ${player.repeat}`} onClick={cycleRepeat}>
                {player.repeat === "one" ? <IRepeatOne size={22} /> : <IRepeat size={22} />}
              </button>
            </div>
            <div class="np-bottom">
              <button class="icon-btn" aria-label="Queue" onClick={() => setQueueOpen(true)}><IQueue size={22} /></button>
            </div>
          </>
        )}
      </Show>
      <Queue />
    </div>
  );
}

function Queue() {
  let list!: HTMLDivElement;
  const upcoming = () => player.queue.slice(player.index + 1);
  onMount(() => makeSortable(list, (from, to) => moveInQueue(player.index + 1 + from, player.index + 1 + to)));
  return (
    <div class="queue" classList={{ open: queueOpen() }}>
      <div class="np-top">
        <button class="icon-btn" aria-label="Close queue" onClick={() => setQueueOpen(false)}><IDown size={28} /></button>
        <div class="np-source">Queue</div>
        <button class="link" onClick={clearUpcoming}>Clear</button>
      </div>
      <div class="queue-scroll">
        <Show when={current()}>
          {(t) => (
            <>
              <h3 class="section">Now playing</h3>
              <TrackRow track={t()} onPlay={() => {}} showState />
            </>
          )}
        </Show>
        <h3 class="section">
          Up next
          <Show when={player.radioLoading}><span class="spinner tiny" /></Show>
        </h3>
        <div ref={list}>
          <For each={upcoming()}>
            {(t, i) => (
              <div data-row class="queue-row">
                <TrackRow track={t} queueIndex={player.index + 1 + i()} onPlay={() => playAt(player.index + 1 + i())} />
                <span class="drag" data-drag aria-label="Reorder"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9h16M4 15h16" /></svg></span>
              </div>
            )}
          </For>
        </div>
        <Show when={!upcoming().length && !player.radioLoading}>
          <p class="empty small">Nothing up next. Radio keeps playing similar songs when the queue ends (Settings → Autoplay).</p>
        </Show>
      </div>
    </div>
  );
}

export { audio };
