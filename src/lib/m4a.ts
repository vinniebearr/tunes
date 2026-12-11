/**
 * Turns YouTube's fragmented AAC stream into a normal, tagged .m4a file.
 *
 * YouTube serves audio as "DASH" MP4 (many small moof/mdat fragments, no song
 * info). Plenty of music players show those with a wrong length, can't seek, or
 * refuse them. This rewrites the container as a regular M4A with title, artist
 * and cover. The audio itself is copied bit for bit, so no quality is lost.
 */

export interface Tags {
  title: string;
  artist: string;
  cover?: Uint8Array; // JPEG
}

type Bytes = Uint8Array<ArrayBuffer>;
interface Box {
  type: string;
  start: number; // of the header
  body: number; // of the content
  end: number;
}

const enc = new TextEncoder();

function boxes(v: DataView, from: number, to: number): Box[] {
  const out: Box[] = [];
  let p = from;
  while (p + 8 <= to) {
    let size = v.getUint32(p);
    let head = 8;
    if (size === 1) {
      size = Number(v.getBigUint64(p + 8));
      head = 16;
    } else if (size === 0) size = to - p;
    if (size < head || p + size > to) throw new Error("Damaged audio file");
    const type = String.fromCharCode(v.getUint8(p + 4), v.getUint8(p + 5), v.getUint8(p + 6), v.getUint8(p + 7));
    out.push({ type, start: p, body: p + head, end: p + size });
    p += size;
  }
  return out;
}

function concat(parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Big-endian 32-bit numbers. Takes a list, because an hour-long track has too many to pass as arguments. */
const u32s = (n: number[]): Bytes => {
  const b = new Uint8Array(n.length * 4);
  const v = new DataView(b.buffer);
  n.forEach((x, i) => v.setUint32(i * 4, x));
  return b;
};

const u32 = (...n: number[]) => u32s(n);

function box(type: string, ...parts: Uint8Array[]): Bytes {
  const name = Uint8Array.from(type, (c) => c.charCodeAt(0)); // Latin-1, for names like "©nam"
  const size = 8 + parts.reduce((n, p) => n + p.length, 0);
  return concat([u32(size), name, ...parts]);
}

/** Copies a header box (mvhd/tkhd/mdhd) with its duration filled in; fragmented files leave it at 0. */
function withDuration(src: Uint8Array, type: "mvhd" | "tkhd" | "mdhd", duration: number): Bytes {
  const b = new Uint8Array(src);
  const v = new DataView(b.buffer);
  const v1 = b[8] === 1;
  const times = v1 ? 16 : 8;
  // after size+type (8) and version+flags (4): created, modified, then timescale (or track id + reserved)
  const at = 12 + times + (type === "tkhd" ? 8 : 4);
  if (v1) v.setBigUint64(at, BigInt(duration));
  else v.setUint32(at, duration);
  return b;
}

function tagBox(name: string, kind: number, data: Uint8Array): Bytes {
  return box(name, box("data", u32(kind, 0), data));
}

function tagsBox(t: Tags): Bytes {
  const items = [tagBox("©nam", 1, enc.encode(t.title)), tagBox("©ART", 1, enc.encode(t.artist)), tagBox("aART", 1, enc.encode(t.artist))];
  if (t.cover?.length) items.push(tagBox("covr", 13, t.cover));
  const hdlr = box("hdlr", u32(0, 0), enc.encode("mdirappl"), new Uint8Array(9));
  return box("udta", box("meta", u32(0), hdlr, box("ilst", ...items)));
}

export function toM4A(input: ArrayBuffer, tags: Tags): Blob {
  const v = new DataView(input);
  const slice = (b: { start: number; end: number }) => new Uint8Array(input, b.start, b.end - b.start);
  const inside = (b: Box, skip = 0) => boxes(v, b.body + skip, b.end);
  const need = (list: Box[], type: string) => {
    const b = list.find((x) => x.type === type);
    if (!b) throw new Error(`Unexpected audio file (no ${type})`);
    return b;
  };

  const top = boxes(v, 0, input.byteLength);
  const moov = inside(need(top, "moov"));
  const trak = inside(need(moov, "trak"));
  const mdia = inside(need(trak, "mdia"));
  const minf = inside(need(mdia, "minf"));
  const stsd = need(inside(need(minf, "stbl")), "stsd");
  const trex = need(inside(need(moov, "mvex")), "trex");
  const defaults = { duration: v.getUint32(trex.body + 12), size: v.getUint32(trex.body + 16) };

  // Collect every sample's size and duration, and each fragment's run of audio bytes.
  const sizes: number[] = [];
  const stts: [count: number, duration: number][] = [];
  const chunks: { data: Uint8Array; samples: number }[] = [];
  let duration = 0;
  for (const moof of top.filter((b) => b.type === "moof")) {
    const traf = inside(need(inside(moof), "traf"));
    const tfhd = need(traf, "tfhd");
    const hf = v.getUint32(tfhd.body) & 0xffffff;
    let p = tfhd.body + 8;
    let base = moof.start;
    if (hf & 0x1) {
      base = Number(v.getBigUint64(p));
      p += 8;
    }
    if (hf & 0x2) p += 4;
    let dur = defaults.duration;
    let size = defaults.size;
    if (hf & 0x8) {
      dur = v.getUint32(p);
      p += 4;
    }
    if (hf & 0x10) size = v.getUint32(p);

    let data = moof.end + 8; // used when a run doesn't say where it starts
    for (const trun of traf.filter((b) => b.type === "trun")) {
      const f = v.getUint32(trun.body) & 0xffffff;
      const count = v.getUint32(trun.body + 4);
      let q = trun.body + 8;
      if (f & 0x1) {
        data = base + v.getInt32(q);
        q += 4;
      }
      if (f & 0x4) q += 4;
      const from = data;
      for (let i = 0; i < count; i++) {
        let d = dur;
        let s = size;
        if (f & 0x100) {
          d = v.getUint32(q);
          q += 4;
        }
        if (f & 0x200) {
          s = v.getUint32(q);
          q += 4;
        }
        if (f & 0x400) q += 4;
        if (f & 0x800) q += 4;
        sizes.push(s);
        const last = stts[stts.length - 1];
        if (last && last[1] === d) last[0]++;
        else stts.push([1, d]);
        duration += d;
        data += s;
      }
      if (data > input.byteLength) throw new Error("Incomplete audio file");
      if (count) chunks.push({ data: new Uint8Array(input, from, data - from), samples: count });
    }
  }
  if (!sizes.length) throw new Error("No audio in this file");

  const mdhd = need(mdia, "mdhd");
  const mvhd = need(moov, "mvhd");
  const scaleOf = (b: Box) => v.getUint32(b.body + 4 + (v.getUint8(b.body) === 1 ? 16 : 8));
  const movieDuration = Math.round((duration / scaleOf(mdhd)) * scaleOf(mvhd));

  const stsc: number[] = [];
  let runs = 0;
  chunks.forEach((c, i) => {
    if (i && chunks[i - 1].samples === c.samples) return;
    stsc.push(i + 1, c.samples, 1);
    runs++;
  });

  // Keep the encoder-delay trim if the source has one (its length is unset in fragmented files).
  let edts: Bytes[] = [];
  const srcEdts = trak.find((b) => b.type === "edts");
  const elst = srcEdts && inside(srcEdts).find((b) => b.type === "elst");
  if (elst && v.getUint32(elst.body + 4) === 1) {
    const mediaTime = v.getUint8(elst.body) === 1 ? Number(v.getBigInt64(elst.body + 16)) : v.getInt32(elst.body + 12);
    if (mediaTime >= 0) {
      const trim = Math.round((mediaTime / scaleOf(mdhd)) * scaleOf(mvhd));
      edts = [box("edts", box("elst", u32(0, 1, movieDuration - trim, mediaTime, 0x10000)))];
    }
  }

  const ftyp = box("ftyp", enc.encode("M4A "), u32(0x200), enc.encode("M4A mp42isom"));
  const buildMoov = (firstByte: number) => {
    let at = firstByte;
    const offsets = chunks.map((c) => {
      const o = at;
      at += c.data.length;
      return o;
    });
    const stbl = box(
      "stbl",
      slice(stsd),
      box("stts", u32(0, stts.length), u32s(stts.flat())),
      box("stsc", u32(0, runs), u32s(stsc)),
      box("stsz", u32(0, 0, sizes.length), u32s(sizes)),
      box("stco", u32(0, offsets.length), u32s(offsets)),
    );
    return box(
      "moov",
      withDuration(slice(mvhd), "mvhd", movieDuration),
      box(
        "trak",
        withDuration(slice(need(trak, "tkhd")), "tkhd", movieDuration),
        ...edts,
        box(
          "mdia",
          withDuration(slice(mdhd), "mdhd", duration),
          slice(need(mdia, "hdlr")),
          box("minf", ...minf.filter((b) => b.type !== "stbl").map(slice), stbl),
        ),
      ),
      tagsBox(tags),
    );
  };
  // The song table stores byte positions that depend on its own size, so build once to measure.
  const moovSize = buildMoov(0).length;
  const audioBytes = chunks.reduce((n, c) => n + c.data.length, 0);
  const finalMoov = buildMoov(ftyp.length + moovSize + 8);
  const parts = [ftyp, finalMoov, u32(8 + audioBytes), enc.encode("mdat"), ...chunks.map((c) => c.data)];
  return new Blob(parts as BlobPart[], { type: "audio/mp4" });
}
