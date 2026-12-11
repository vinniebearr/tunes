import type { JSX } from "solid-js";

type P = { size?: number; class?: string };
const S = (props: P & { children: JSX.Element; fill?: boolean }) => (
  <svg
    width={props.size ?? 24}
    height={props.size ?? 24}
    viewBox="0 0 24 24"
    fill={props.fill ? "currentColor" : "none"}
    stroke={props.fill ? "none" : "currentColor"}
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    class={props.class}
    aria-hidden="true"
  >
    {props.children}
  </svg>
);

export const IHome = (p: P) => <S {...p}><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" /></S>;
export const ISearch = (p: P) => <S {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></S>;
export const ILibrary = (p: P) => <S {...p}><path d="M4 4v16M9 4v16M14 5l5 15" /></S>;
export const ISettings = (p: P) => (
  <S {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </S>
);
export const IPlay = (p: P) => <S {...p} fill><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z" /></S>;
export const IPause = (p: P) => <S {...p} fill><rect x="6" y="4" width="4.2" height="16" rx="1.2" /><rect x="13.8" y="4" width="4.2" height="16" rx="1.2" /></S>;
export const INext = (p: P) => <S {...p} fill><path d="M6 5.5v13a1 1 0 0 0 1.55.83L17 13v5h2V6h-2v5L7.55 4.67A1 1 0 0 0 6 5.5z" /></S>;
export const IPrev = (p: P) => <S {...p} fill><path d="M18 5.5v13a1 1 0 0 1-1.55.83L7 13v5H5V6h2v5l9.45-6.33A1 1 0 0 1 18 5.5z" /></S>;
export const IShuffle = (p: P) => <S {...p}><path d="M3 6h3.5c5 0 6 12 11 12H21M3 18h3.5c1.6 0 2.8-1.2 3.8-3M14 9c1-1.8 2.1-3 3.5-3H21M18 3l3 3-3 3M18 15l3 3-3 3" /></S>;
export const IRepeat = (p: P) => <S {...p}><path d="M4 11V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H4M7 21l-3-3 3-3" /></S>;
export const IRepeatOne = (p: P) => <S {...p}><path d="M4 11V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H4M7 21l-3-3 3-3" /><path d="M11.2 10.2 12.5 9.5v5" /></S>;
export const IPlus = (p: P) => <S {...p}><path d="M12 5v14M5 12h14" /></S>;
export const IPlusCircle = (p: P) => <S {...p}><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></S>;
export const IMore = (p: P) => <S {...p} fill><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></S>;
export const IHeart = (p: P) => <S {...p}><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" /></S>;
export const IHeartFill = (p: P) => <S {...p} fill><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" /></S>;
export const IDownload = (p: P) => <S {...p}><path d="M12 4v11m-5-5 5 5 5-5M5 20h14" /></S>;
export const ISaved = (p: P) => <S {...p} fill><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.7 8.2-5.3 5.3a1 1 0 0 1-1.4 0l-2.7-2.7a1 1 0 1 1 1.4-1.4l2 2 4.6-4.6a1 1 0 1 1 1.4 1.4z" /></S>;
export const ICloud = (p: P) => <S {...p}><path d="M17.5 19H7a5 5 0 1 1 1.1-9.9A6 6 0 0 1 19.6 11 4 4 0 0 1 17.5 19z" /></S>;
export const IAlert = (p: P) => <S {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.5h.01" /></S>;
export const IBack = (p: P) => <S {...p}><path d="m15 18-6-6 6-6" /></S>;
export const IDown = (p: P) => <S {...p}><path d="m6 9 6 6 6-6" /></S>;
export const IChevronRight = (p: P) => <S {...p}><path d="m9 18 6-6-6-6" /></S>;
export const IQueue = (p: P) => <S {...p}><path d="M3 6h13M3 12h13M3 18h8M19 15v6M16 18h6" /></S>;
export const ITrash = (p: P) => <S {...p}><path d="M3 6h18M8 6V4h8v2M6 6l1 14a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-14" /></S>;
export const IDrag = (p: P) => <S {...p}><path d="M4 9h16M4 15h16" /></S>;
export const IX = (p: P) => <S {...p}><path d="M18 6 6 18M6 6l12 12" /></S>;
export const ISparkle = (p: P) => <S {...p}><path d="M11 4l1.9 5.1L18 11l-5.1 1.9L11 18l-1.9-5.1L4 11l5.1-1.9z" /><path d="M19 3v4M17 5h4M19 17v3M17.5 18.5h3" /></S>;
export const IRadio = (p: P) => <S {...p}><circle cx="12" cy="12" r="2" /><path d="M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19.1 4.9a10 10 0 0 1 0 14.2M4.9 19.1a10 10 0 0 1 0-14.2" /></S>;
export const IEdit = (p: P) => <S {...p}><path d="M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z" /></S>;
export const ISync = (p: P) => <S {...p}><path d="M21 12a9 9 0 0 1-15.5 6.3L3 16M3 12a9 9 0 0 1 15.5-6.3L21 8" /><path d="M21 3v5h-5M3 21v-5h5" /></S>;
export const IClock = (p: P) => <S {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></S>;
export const IMusic = (p: P) => <S {...p}><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></S>;
export const INextUp = (p: P) => <S {...p}><path d="M3 6h12M3 12h12M3 18h7M17 13l4 3-4 3z" /></S>;
export const IOffline = (p: P) => <S {...p}><path d="M2 2l20 20M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.8M19 13a10 10 0 0 0-2.4-1.7M2 8.8a15 15 0 0 1 4.2-2.6M22 8.8A15 15 0 0 0 11 4.6M12 20h.01" /></S>;
