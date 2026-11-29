import { StructuredError } from '@gorenku/studio-diagnostics';
import {
  headerChecksumMatches,
  headerNumber,
  headerText,
  isZeroBlock,
  readPaxRecords,
  TAR_BLOCK_SIZE,
  tarPadding,
} from './tar-format.js';

/**
 * One member of an uploaded archive, by its path inside the archive. A file's
 * `body` streams its bytes and must be read to its end, or left unread,
 * before the next member is asked for. A member that can never be placed (a
 * link, a device, an absolute path or one that leaves the archive) is
 * `refused` with its reason.
 */
export type TarEntry =
  | { kind: 'file'; path: string; size: number; body: ReadableStream<Uint8Array> }
  | { kind: 'folder'; path: string }
  | { kind: 'refused'; path: string; reason: string };

/** A tar stream read in exact pieces. */
class ByteReader {
  readonly #reader: ReadableStreamDefaultReader<Uint8Array>;
  #buffer: Uint8Array = new Uint8Array(0);

  constructor(source: ReadableStream<Uint8Array>) {
    this.#reader = source.getReader();
  }

  /** Exactly `length` bytes, or fewer only at the end of the stream. */
  async read(length: number): Promise<Uint8Array> {
    while (this.#buffer.length < length) {
      const { done, value } = await this.#reader.read();
      if (done) break;
      const joined = new Uint8Array(this.#buffer.length + value.length);
      joined.set(this.#buffer);
      joined.set(value, this.#buffer.length);
      this.#buffer = joined;
    }
    const piece = this.#buffer.subarray(0, Math.min(length, this.#buffer.length));
    this.#buffer = this.#buffer.subarray(piece.length);
    return piece;
  }

  /** Up to `length` bytes, in the pieces the stream delivers them. */
  async next(length: number): Promise<Uint8Array> {
    if (this.#buffer.length === 0) {
      const { done, value } = await this.#reader.read();
      if (done) return new Uint8Array(0);
      this.#buffer = value;
    }
    const piece = this.#buffer.subarray(0, Math.min(length, this.#buffer.length));
    this.#buffer = this.#buffer.subarray(piece.length);
    return piece;
  }

  async cancel(): Promise<void> {
    await this.#reader.cancel().catch(() => undefined);
  }
}

export function archiveInvalid(fileName: string, reason: string): StructuredError {
  return new StructuredError({
    code: 'CLOUD_UPLOAD_ARCHIVE_INVALID',
    message: `${fileName} is not a tar archive Renku can unpack: ${reason}`,
    suggestion: 'Pack the folder\'s contents with tar -cf <name>.tar -C <folder> . and upload it again.',
  });
}

/**
 * The member path relative to the archive, or why it is refused: no absolute
 * path, no `..`, no backslash; a leading `./` is dropped, and the archive's
 * own root (`.`) is the empty path.
 */
export function archiveMemberPath(raw: string): { path: string } | { refused: string } {
  if (raw.startsWith('/')) return { refused: 'its path is absolute' };
  if (raw.includes('\\') || raw.includes('\0')) return { refused: 'its path has a backslash or a NUL character' };
  const segments = raw.split('/').filter((segment) => segment !== '' && segment !== '.');
  if (segments.includes('..')) return { refused: 'its path leaves the archive' };
  return { path: segments.join('/') };
}

const REFUSED_TYPES: Readonly<Record<string, string>> = {
  '1': 'it is a hard link',
  '2': 'it is a symbolic link',
  '3': 'it is a character device',
  '4': 'it is a block device',
  '6': 'it is a named pipe',
};

/** Overrides a pax or GNU long-name header sets for the member after it. */
interface NextMember {
  path?: string;
  size?: number;
}

/** One header's member, and what reads past it once the member was handed out. */
interface ReadMember {
  entry: TarEntry | null;
  after(): Promise<void>;
}

/**
 * The member of one header block. A pax or GNU long-name header sets the
 * path or size of the member after it, in `pending`, and is no member itself.
 */
async function readMember(bytes: ByteReader, block: Uint8Array, fileName: string, pending: { next: NextMember }): Promise<ReadMember> {
  if (block.length < TAR_BLOCK_SIZE || !headerChecksumMatches(block)) throw archiveInvalid(fileName, 'a header is damaged or the archive ends early.');
  const typeflag = headerText(block, 'typeflag') || '0';
  const size = pending.next.size ?? headerNumber(block, 'size');
  const prefix = headerText(block, 'prefix');
  const rawPath = pending.next.path ?? (prefix ? `${prefix}/${headerText(block, 'name')}` : headerText(block, 'name'));
  const skipMember = async () => await skipExact(bytes, size + tarPadding(size), fileName);
  if (typeflag === 'x' || typeflag === 'L') {
    const data = await readExact(bytes, size, fileName);
    await skipExact(bytes, tarPadding(size), fileName);
    pending.next = typeflag === 'L' ? { ...pending.next, path: new TextDecoder().decode(data).replace(/\0+$/, '') } : withPax(pending.next, readPaxRecords(data));
    return { entry: null, after: async () => {} };
  }
  pending.next = {};
  if (typeflag === 'g' || typeflag === 'K') return { entry: null, after: skipMember };
  const member = archiveMemberPath(rawPath);
  const reason = REFUSED_TYPES[typeflag] ?? ('refused' in member ? member.refused : null);
  if (reason !== null || !['0', '5', '7'].includes(typeflag)) {
    return { entry: { kind: 'refused', path: rawPath, reason: reason ?? `its kind (${typeflag}) is not a file or a folder` }, after: skipMember };
  }
  const path = (member as { path: string }).path;
  if (typeflag === '5') return { entry: path === '' ? null : { kind: 'folder', path }, after: skipMember };
  const body = memberBody(bytes, size, fileName);
  return {
    entry: { kind: 'file', path, size, body: body.stream },
    after: async () => {
      await body.finish();
      await skipExact(bytes, tarPadding(size), fileName);
    },
  };
}

/** The members of a tar stream, in order; `fileName` names the archive in errors. */
export async function* readTarEntries(source: ReadableStream<Uint8Array>, fileName: string): AsyncGenerator<TarEntry> {
  const bytes = new ByteReader(source);
  const pending: { next: NextMember } = { next: {} };
  try {
    for (let block = await bytes.read(TAR_BLOCK_SIZE); block.length > 0 && !isZeroBlock(block); block = await bytes.read(TAR_BLOCK_SIZE)) {
      const member = await readMember(bytes, block, fileName, pending);
      if (member.entry) yield member.entry;
      await member.after();
    }
  } finally {
    await bytes.cancel();
  }
}

function withPax(next: NextMember, records: Map<string, string>): NextMember {
  const size = records.get('size');
  return {
    ...next,
    ...(records.has('path') ? { path: records.get('path')! } : {}),
    ...(size !== undefined && /^\d+$/.test(size) ? { size: Number(size) } : {}),
  };
}

async function readExact(bytes: ByteReader, length: number, fileName: string): Promise<Uint8Array> {
  const piece = await bytes.read(length);
  if (piece.length < length) throw archiveInvalid(fileName, 'it ends in the middle of a member.');
  return piece;
}

async function skipExact(bytes: ByteReader, length: number, fileName: string): Promise<void> {
  let left = length;
  while (left > 0) {
    const piece = await bytes.next(left);
    if (piece.length === 0) throw archiveInvalid(fileName, 'it ends in the middle of a member.');
    left -= piece.length;
  }
}

/** A file member's bytes as a stream; `finish` skips whatever the reader of the stream left unread. */
function memberBody(bytes: ByteReader, size: number, fileName: string): { stream: ReadableStream<Uint8Array>; finish(): Promise<void> } {
  let left = size;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (left === 0) {
        controller.close();
        return;
      }
      const piece = await bytes.next(left);
      if (piece.length === 0) {
        controller.error(archiveInvalid(fileName, 'it ends in the middle of a member.'));
        return;
      }
      left -= piece.length;
      controller.enqueue(piece.slice());
    },
  });
  return { stream, finish: async () => await skipExact(bytes, left, fileName) };
}
