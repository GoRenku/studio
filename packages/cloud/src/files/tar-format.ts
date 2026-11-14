/**
 * The parts of the tar format (POSIX ustar, with pax and GNU long names) that
 * the cloud reads from uploaded archives and writes into folder downloads.
 */
export const TAR_BLOCK_SIZE = 512;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Bytes that pad `size` bytes to whole blocks. */
export function tarPadding(size: number): number {
  return (TAR_BLOCK_SIZE - (size % TAR_BLOCK_SIZE)) % TAR_BLOCK_SIZE;
}

/** The header fields this code reads, by offset and length. */
const FIELDS = {
  name: [0, 100],
  mode: [100, 8],
  uid: [108, 8],
  gid: [116, 8],
  size: [124, 12],
  mtime: [136, 12],
  checksum: [148, 8],
  typeflag: [156, 1],
  linkname: [157, 100],
  magic: [257, 6],
  version: [263, 2],
  prefix: [345, 155],
} as const satisfies Record<string, readonly [number, number]>;

type Field = keyof typeof FIELDS;

function field(block: Uint8Array, name: Field): Uint8Array {
  const [offset, length] = FIELDS[name];
  return block.subarray(offset, offset + length);
}

/** A NUL-terminated header string. */
export function headerText(block: Uint8Array, name: Field): string {
  const bytes = field(block, name);
  const end = bytes.indexOf(0);
  return decoder.decode(end < 0 ? bytes : bytes.subarray(0, end));
}

/** An octal header number, or a base-256 one when its first byte has the high bit set. */
export function headerNumber(block: Uint8Array, name: Field): number {
  const bytes = field(block, name);
  if ((bytes[0]! & 0x80) !== 0) {
    let value = bytes[0]! & 0x7f;
    for (const byte of bytes.subarray(1)) value = value * 256 + byte;
    return value;
  }
  const text = headerText(block, name).trim();
  return text === '' ? 0 : Number.parseInt(text, 8);
}

/** Whether the block's checksum matches its bytes, with the checksum field counted as spaces. */
export function headerChecksumMatches(block: Uint8Array): boolean {
  const [offset, length] = FIELDS.checksum;
  let sum = 0;
  for (let index = 0; index < TAR_BLOCK_SIZE; index += 1) {
    sum += index >= offset && index < offset + length ? 0x20 : block[index]!;
  }
  return sum === headerNumber(block, 'checksum');
}

export function isZeroBlock(block: Uint8Array): boolean {
  return block.every((byte) => byte === 0);
}

/** The pax extended header records (`<length> <key>=<value>\n`) as a map. */
export function readPaxRecords(bytes: Uint8Array): Map<string, string> {
  const records = new Map<string, string>();
  let offset = 0;
  while (offset < bytes.length) {
    const space = bytes.indexOf(0x20, offset);
    if (space < 0) break;
    const length = Number.parseInt(decoder.decode(bytes.subarray(offset, space)), 10);
    if (!Number.isSafeInteger(length) || length <= 0) break;
    const record = decoder.decode(bytes.subarray(space + 1, offset + length - 1));
    const equals = record.indexOf('=');
    if (equals > 0) records.set(record.slice(0, equals), record.slice(equals + 1));
    offset += length;
  }
  return records;
}

/** One member of an archive this code writes. */
export interface TarHeaderInput {
  path: string;
  kind: 'file' | 'folder';
  size: number;
  modifiedMs: number;
}

function writeField(block: Uint8Array, name: Field, value: string): void {
  const [offset, length] = FIELDS[name];
  block.set(encoder.encode(value).subarray(0, length), offset);
}

function octal(value: number, length: number): string {
  return `${value.toString(8).padStart(length - 1, '0')}\0`;
}

function headerBlock(input: { name: string; prefix: string; typeflag: string; size: number; mode: number; modifiedMs: number }): Uint8Array {
  const block = new Uint8Array(TAR_BLOCK_SIZE);
  writeField(block, 'name', input.name);
  writeField(block, 'mode', octal(input.mode, 8));
  writeField(block, 'uid', octal(0, 8));
  writeField(block, 'gid', octal(0, 8));
  writeField(block, 'size', octal(input.size, 12));
  writeField(block, 'mtime', octal(Math.floor(input.modifiedMs / 1000), 12));
  writeField(block, 'typeflag', input.typeflag);
  writeField(block, 'magic', 'ustar\0');
  writeField(block, 'version', '00');
  writeField(block, 'prefix', input.prefix);
  let sum = 0;
  for (let index = 0; index < TAR_BLOCK_SIZE; index += 1) {
    sum += index >= FIELDS.checksum[0] && index < FIELDS.checksum[0] + FIELDS.checksum[1] ? 0x20 : block[index]!;
  }
  writeField(block, 'checksum', `${sum.toString(8).padStart(6, '0')}\0 `);
  return block;
}

/** The ustar name and prefix of a path, when the path fits them. */
function ustarName(path: string): { name: string; prefix: string } | null {
  if (encoder.encode(path).length <= 100) return { name: path, prefix: '' };
  for (let slash = path.indexOf('/'); slash > 0; slash = path.indexOf('/', slash + 1)) {
    const prefix = path.slice(0, slash);
    const name = path.slice(slash + 1);
    if (encoder.encode(prefix).length <= 155 && encoder.encode(name).length <= 100) return { prefix, name };
  }
  return null;
}

function paxRecord(key: string, value: string): Uint8Array {
  const body = ` ${key}=${value}\n`;
  const bodyLength = encoder.encode(body).length;
  // The length counts its own digits.
  let length = bodyLength + 1;
  while (bodyLength + String(length).length !== length) length = bodyLength + String(length).length;
  return encoder.encode(`${length}${body}`);
}

/**
 * The header blocks of one member: a ustar header, after a pax header with
 * the path when the path does not fit ustar's name fields.
 */
export function tarMemberHeader(member: TarHeaderInput): Uint8Array {
  const path = member.kind === 'folder' ? `${member.path}/` : member.path;
  const typeflag = member.kind === 'folder' ? '5' : '0';
  const mode = member.kind === 'folder' ? 0o755 : 0o644;
  const size = member.kind === 'folder' ? 0 : member.size;
  const fits = ustarName(path);
  if (fits) return headerBlock({ ...fits, typeflag, size, mode, modifiedMs: member.modifiedMs });
  const record = paxRecord('path', path);
  const pax = headerBlock({ name: 'PaxHeader', prefix: '', typeflag: 'x', size: record.length, mode: 0o644, modifiedMs: member.modifiedMs });
  const header = headerBlock({ name: path.slice(-100).replace(/^\/+/, ''), prefix: '', typeflag, size, mode, modifiedMs: member.modifiedMs });
  const blocks = new Uint8Array(TAR_BLOCK_SIZE + record.length + tarPadding(record.length) + TAR_BLOCK_SIZE);
  blocks.set(pax, 0);
  blocks.set(record, TAR_BLOCK_SIZE);
  blocks.set(header, blocks.length - TAR_BLOCK_SIZE);
  return blocks;
}

/** The two zero blocks that end an archive. */
export function tarEndBlocks(): Uint8Array {
  return new Uint8Array(TAR_BLOCK_SIZE * 2);
}
