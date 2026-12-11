/**
 * Audio that older versions of Tunes kept inside the app (Origin Private File
 * System, or IndexedDB as a fallback). New downloads go out as files instead,
 * so this only reads those songs, and deletes them when the user asks.
 */
import { createStore } from "solid-js/store";
import { lsGet, lsSet } from "./util";

export interface SavedInfo {
  size: number;
  mime: string;
  itag: number;
  at: number;
  store: "opfs" | "idb";
}

const INDEX_KEY = "tunes.downloads.v1";
const DIR = "audio";

const [saved, setSaved] = createStore<Record<string, SavedInfo>>(lsGet(INDEX_KEY, {}));
export { saved };

function persistIndex() {
  lsSet(INDEX_KEY, saved);
}

/* ---------- IndexedDB ---------- */

let dbPromise: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open("tunes", 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains("audio")) d.createObjectStore("audio");
        if (!d.objectStoreNames.contains("parts")) d.createObjectStore("parts");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(store, mode);
        const req = fn(t.objectStore(store));
        t.oncomplete = () => resolve(req ? req.result : (undefined as T));
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      }),
  );
}

/* ---------- OPFS ---------- */

async function audioDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(DIR, { create: true });
}

/**
 * Reads a saved song. Returns null only if it isn't saved or its file is truly
 * gone (then the index entry is dropped and the downloader fetches it again).
 * A transient read error is retried and then thrown, never turned into "not
 * saved", so a downloaded song is never silently streamed instead.
 */
export async function getAudio(id: string): Promise<Blob | null> {
  const info = saved[id];
  if (!info) return null;
  const gone = () => {
    console.warn("Saved audio missing, dropping index entry", id);
    setSaved(id, undefined!);
    persistIndex();
    return null;
  };
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      if (info.store === "opfs") {
        const dir = await audioDir();
        const file = await (await dir.getFileHandle(id)).getFile();
        return file.size ? new Blob([file], { type: info.mime }) : gone();
      }
      const blob = await tx<Blob | undefined>("audio", "readonly", (s) => s.get(id));
      return blob ? new Blob([blob], { type: info.mime }) : gone();
    } catch (e) {
      if ((e as DOMException)?.name === "NotFoundError") return gone();
      lastError = e;
      await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Couldn't read the saved song");
}

export async function deleteAudio(id: string) {
  const info = saved[id];
  setSaved(id, undefined!);
  persistIndex();
  try {
    if (!info || info.store === "opfs") await (await audioDir()).removeEntry(id).catch(() => {});
    if (!info || info.store === "idb") await tx("audio", "readwrite", (s) => s.delete(id));
  } catch (e) {
    console.warn("delete failed", id, e);
  }
}

/** Permanently removes every song kept inside the app, and leftovers of unfinished downloads. */
export async function clearSavedAudio() {
  for (const id of Object.keys(saved)) await deleteAudio(id);
  await tx("audio", "readwrite", (s) => s.clear()).catch(() => {});
  await tx("parts", "readwrite", (s) => s.clear()).catch(() => {});
  try {
    await (await navigator.storage.getDirectory()).removeEntry(DIR, { recursive: true });
  } catch {
    /* nothing there */
  }
  localStorage.removeItem("tunes.jobs.v1");
  localStorage.removeItem("tunes.offline.v1");
}

export function totalSaved(ids?: Iterable<string>): { bytes: number; count: number } {
  let bytes = 0,
    count = 0;
  const list = ids ? [...ids] : Object.keys(saved);
  for (const id of list) {
    const s = saved[id];
    if (s) {
      bytes += s.size;
      count++;
    }
  }
  return { bytes, count };
}

export async function requestPersistence(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
