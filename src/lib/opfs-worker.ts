/// <reference lib="webworker" />
// Writes files to the Origin Private File System using a sync access handle.
// Used on Safari versions that lack FileSystemFileHandle.createWritable on the main thread.
type Msg = { id: number; dir: string; name: string; buffer: ArrayBuffer };

self.onmessage = async (e: MessageEvent<Msg>) => {
  const { id, dir, name, buffer } = e.data;
  try {
    const root = await navigator.storage.getDirectory();
    const d = await root.getDirectoryHandle(dir, { create: true });
    const fh = await d.getFileHandle(name, { create: true });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const h: any = await (fh as any).createSyncAccessHandle();
    try {
      await h.truncate(0);
      await h.write(new Uint8Array(buffer), { at: 0 });
      await h.flush();
    } finally {
      await h.close();
    }
    (self as unknown as Worker).postMessage({ id, ok: true });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: String(err) });
  }
};
