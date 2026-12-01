/** Export/import of a JSON backup (metadata only) — the no-account fallback. */
import { replaceLibrary, snapshot } from "./library";
import { looksLikeLibrary, mergeLibraries } from "./merge";

export async function exportBackup(): Promise<"shared" | "downloaded" | "cancelled"> {
  const data = { app: "tunes", kind: "backup", version: 1, exportedAt: new Date().toISOString(), library: snapshot() };
  const name = `tunes-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([JSON.stringify(data, null, 1)], name, { type: "application/json" });
  // On iPhone the share sheet offers "Save to Files" → iCloud Drive.
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return "shared";
    } catch (e) {
      if ((e as DOMException).name === "AbortError") return "cancelled";
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return "downloaded";
}

/** Merges a backup into the current library (nothing is lost). Returns playlist + song counts. */
export async function importBackup(file: File): Promise<{ playlists: number; songs: number }> {
  const json = JSON.parse(await file.text());
  const lib = json?.library ?? json;
  if (!looksLikeLibrary(lib)) throw new Error("This doesn't look like a Tunes backup");
  const merged = mergeLibraries(snapshot(), lib);
  replaceLibrary(merged, "import");
  return {
    playlists: Object.values(merged.playlists).filter((p) => !p.deleted && p.id !== "liked").length,
    songs: Object.keys(merged.tracks).length,
  };
}
