/**
 * On-device audio storage.
 *
 * Saved songs live in the Origin Private File System (fast, file-backed, not
 * counted against localStorage). If OPFS isn't usable we fall back to Blobs in
 * IndexedDB. In-progress downloads are kept as chunks in IndexedDB so they can
 * resume after iOS suspends the app.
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

export function isSaved(id: string) {
  return !!saved[id];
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

let opfsOk: Promise<boolean> | null = null;
let worker: Worker | null = null;
let msgId = 0;
const pending = new Map<number, { resolve: () => void; reject: (e: Error) => void }>();

async function audioDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(DIR, { create: true });
}

function workerWrite(name: string, buffer: ArrayBuffer): Promise<void> {
  if (!worker) {
    worker = new Worker(new URL("./opfs-worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; error?: string }>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.ok) p.resolve();
      else p.reject(new Error(e.data.error));
    };
  }
  const id = ++msgId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker!.postMessage({ id, dir: DIR, name, buffer }, [buffer]);
  });
}

async function opfsWrite(name: string, blob: Blob) {
  const dir = await audioDir();
  const fh = await dir.getFileHandle(name, { create: true });
  if ("createWritable" in fh) {
    const w = await (fh as FileSystemFileHandle & { createWritable(): Promise<FileSystemWritableFileStream> }).createWritable();
    await w.write(blob);
    await w.close();
  } else {
    await workerWrite(name, await blob.arrayBuffer());
  }
  const written = await fh.getFile();
  if (written.size !== blob.size) throw new Error(`OPFS size mismatch (${written.size} != ${blob.size})`);
}

function opfsAvailable(): Promise<boolean> {
  if (!opfsOk) {
    opfsOk = (async () => {
      try {
        if (!navigator.storage?.getDirectory) return false;
        const probe = new Blob([new Uint8Array([1, 2, 3, 4])]);
        await opfsWrite(".probe", probe);
        const dir = await audioDir();
        await dir.removeEntry(".probe");
        return true;
      } catch (e) {
        console.warn("OPFS unavailable, using IndexedDB", e);
        return false;
      }
    })();
  }
  return opfsOk;
}

export async function storageBackend(): Promise<"opfs" | "idb"> {
  return (await opfsAvailable()) ? "opfs" : "idb";
}

/* ---------- public API ---------- */

export async function putAudio(id: string, blob: Blob, meta: { mime: string; itag: number }) {
  let store: "opfs" | "idb" = "idb";
  if (await opfsAvailable()) {
    try {
      await opfsWrite(id, blob);
      store = "opfs";
    } catch (e) {
      console.warn("OPFS write failed, falling back to IndexedDB", e);
    }
  }
  if (store === "idb") await tx("audio", "readwrite", (s) => s.put(blob, id));
  setSaved(id, { size: blob.size, mime: meta.mime, itag: meta.itag, at: Date.now(), store });
  persistIndex();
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

/* ---------- download chunks ---------- */

export function putPart(id: string, n: number, blob: Blob) {
  return tx("parts", "readwrite", (s) => s.put(blob, `${id}#${String(n).padStart(5, "0")}`));
}

export async function getParts(id: string): Promise<Blob[]> {
  const range = IDBKeyRange.bound(`${id}#`, `${id}#￿`);
  return tx<Blob[]>("parts", "readonly", (s) => s.getAll(range));
}

export async function countParts(id: string): Promise<number> {
  const range = IDBKeyRange.bound(`${id}#`, `${id}#￿`);
  return tx<number>("parts", "readonly", (s) => s.count(range));
}

export function clearParts(id: string) {
  const range = IDBKeyRange.bound(`${id}#`, `${id}#￿`);
  return tx("parts", "readwrite", (s) => s.delete(range));
}

async function partOwners(): Promise<Set<string>> {
  const keys = await tx<IDBValidKey[]>("parts", "readonly", (s) => s.getAllKeys());
  return new Set(keys.map((k) => String(k).split("#")[0]));
}

/* ---------- maintenance ---------- */

/**
 * Makes the index and the bytes agree: drops index entries whose file is gone,
 * deletes files nothing points to, and removes chunks of abandoned downloads.
 */
export async function reconcileStorage(keepPartsFor: Set<string>) {
  try {
    const opfsFiles = new Set<string>();
    if (await opfsAvailable()) {
      const dir = await audioDir();
      // @ts-expect-error values() exists on FileSystemDirectoryHandle in all supporting browsers
      for await (const entry of dir.values()) if (entry.kind === "file") opfsFiles.add(entry.name);
    }
    const idbKeys = new Set((await tx<IDBValidKey[]>("audio", "readonly", (s) => s.getAllKeys())).map(String));
    for (const [id, info] of Object.entries(saved)) {
      const present = info.store === "opfs" ? opfsFiles.has(id) : idbKeys.has(id);
      if (!present) setSaved(id, undefined!);
    }
    persistIndex();
    const dir = opfsFiles.size ? await audioDir() : null;
    for (const name of opfsFiles) if (!saved[name] && dir) await dir.removeEntry(name).catch(() => {});
    for (const id of idbKeys) if (!saved[id]) await tx("audio", "readwrite", (s) => s.delete(id));
    for (const id of await partOwners()) if (!keepPartsFor.has(id)) await clearParts(id);
  } catch (e) {
    console.warn("reconcile failed", e);
  }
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

export async function storageEstimate(): Promise<{ usage: number; quota: number; persisted: boolean }> {
  const est = (await navigator.storage?.estimate?.()) || {};
  const persisted = (await navigator.storage?.persisted?.()) || false;
  return { usage: est.usage || 0, quota: est.quota || 0, persisted };
}
