/** What a recording check needs to know about an MP4's video track. */
export interface Mp4VideoFacts {
  width: number;
  height: number;
  frameCount: number;
  /** Track time units per second. */
  timescale: number;
  /** Every distinct frame duration, in track time units. */
  frameDurations: number[];
}

interface Mp4Box {
  type: string;
  /** Payload start and end offsets in the file. */
  start: number;
  end: number;
}

/**
 * Reads the first video track's size, frame count and frame timing from MP4
 * box headers. Returns `null` when the bytes are not an MP4 with a video track.
 */
export function readMp4VideoFacts(bytes: Uint8Array): Mp4VideoFacts | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    const top = readBoxes(view, 0, bytes.byteLength);
    if (top[0]?.type !== 'ftyp') {
      return null;
    }
    const moov = top.find((box) => box.type === 'moov');
    const tracks = moov ? readBoxes(view, moov.start, moov.end).filter((box) => box.type === 'trak') : [];
    for (const trak of tracks) {
      const facts = readVideoTrack(view, trak);
      if (facts) {
        return facts;
      }
    }
    return null;
  } catch {
    return null;
  }
}

function readVideoTrack(view: DataView, trak: Mp4Box): Mp4VideoFacts | null {
  const find = (parent: Mp4Box, type: string) => readBoxes(view, parent.start, parent.end).find((box) => box.type === type);
  const tkhd = find(trak, 'tkhd');
  const mdia = find(trak, 'mdia');
  const hdlr = mdia && find(mdia, 'hdlr');
  if (!tkhd || !mdia || !hdlr || fourCc(view, hdlr.start + 8) !== 'vide') {
    return null;
  }
  const mdhd = find(mdia, 'mdhd');
  const minf = find(mdia, 'minf');
  const stbl = minf && find(minf, 'stbl');
  const stts = stbl && find(stbl, 'stts');
  const stsz = stbl && find(stbl, 'stsz');
  if (!mdhd || !stts || !stsz) {
    return null;
  }
  const timescale = view.getUint32(mdhd.start + (view.getUint8(mdhd.start) === 1 ? 20 : 12));
  const durations = new Set<number>();
  let timedFrames = 0;
  const entries = view.getUint32(stts.start + 4);
  for (let entry = 0; entry < entries; entry += 1) {
    const offset = stts.start + 8 + entry * 8;
    timedFrames += view.getUint32(offset);
    durations.add(view.getUint32(offset + 4));
  }
  const frameCount = view.getUint32(stsz.start + 8);
  if (timedFrames !== frameCount) {
    return null;
  }
  return {
    width: Math.round(view.getUint32(tkhd.end - 8) / 65536),
    height: Math.round(view.getUint32(tkhd.end - 4) / 65536),
    frameCount,
    timescale,
    frameDurations: [...durations],
  };
}

function readBoxes(view: DataView, start: number, end: number): Mp4Box[] {
  const boxes: Mp4Box[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = view.getUint32(offset);
    let header = 8;
    if (size === 1) {
      size = Number(view.getBigUint64(offset + 8));
      header = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < header || offset + size > end) {
      throw new RangeError('Malformed MP4 box.');
    }
    boxes.push({ type: fourCc(view, offset + 4), start: offset + header, end: offset + size });
    offset += size;
  }
  return boxes;
}

function fourCc(view: DataView, offset: number): string {
  return String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
}
