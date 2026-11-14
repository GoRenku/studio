/** A single byte range of a stored object, both ends included. */
export interface ByteRange {
  start: number;
  end: number;
}

/**
 * The single byte range a `Range` header asks for: null when there is none
 * or it is a kind this server ignores (other units, several ranges), as RFC
 * 9110 allows; 'unsatisfiable' when it lies outside the object.
 */
export function parseByteRange(header: string | null, size: number): ByteRange | 'unsatisfiable' | null {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return null;
  const length = BigInt(size);
  const suffix = !match[1];
  const requestedEnd = match[2] ? BigInt(match[2]) : length - 1n;
  const suffixStart = requestedEnd > length ? 0n : length - requestedEnd;
  const start = suffix ? suffixStart : BigInt(match[1]!);
  const end = suffix || requestedEnd >= length ? length - 1n : requestedEnd;
  if (start >= length || start > end || length === 0n) return 'unsatisfiable';
  return { start: Number(start), end: Number(end) };
}
