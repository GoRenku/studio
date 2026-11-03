/**
 * Recognizes common image, video, and audio containers from their leading
 * bytes. Router results carry inline media without a dependable type field, and
 * a data URI sent to Router needs one.
 */
export function sniffMediaType(bytes: Uint8Array): string | undefined {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) {
    return 'image/png';
  }
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg';
  }
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) {
    return 'image/gif';
  }
  if (ascii(bytes, 0, 4) === 'RIFF') {
    const form = ascii(bytes, 8, 4);
    if (form === 'WEBP') {
      return 'image/webp';
    }
    if (form === 'WAVE') {
      return 'audio/wav';
    }
  }
  if (ascii(bytes, 4, 4) === 'ftyp') {
    return ascii(bytes, 8, 2) === 'qt' ? 'video/quicktime' : 'video/mp4';
  }
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) {
    return 'video/webm';
  }
  if (ascii(bytes, 0, 4) === 'OggS') {
    return 'audio/ogg';
  }
  if (ascii(bytes, 0, 4) === 'fLaC') {
    return 'audio/flac';
  }
  if (ascii(bytes, 0, 3) === 'ID3' || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0)) {
    return 'audio/mpeg';
  }
  return undefined;
}

export function isMediaType(mimeType: string): boolean {
  return /^(image|video|audio)\//.test(mimeType);
}

export function toDataUri(bytes: Uint8Array, mimeType: string): string {
  return `data:${mimeType};base64,${Buffer.from(bytes).toString('base64')}`;
}

export function parseBase64DataUri(value: string): { mimeType: string; bytes: Uint8Array } | undefined {
  const match = /^data:([a-z]+\/[a-z0-9.+-]+)(?:;[^,;]*)*;base64,(.+)$/is.exec(value);
  if (!match) {
    return undefined;
  }
  const bytes = decodeBase64(match[2]!);
  return bytes ? { mimeType: match[1]!.toLowerCase(), bytes } : undefined;
}

/** Strict standard base64, so ordinary words and ids never decode by accident. */
export function decodeBase64(value: string): Uint8Array | undefined {
  if (value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    return undefined;
  }
  const bytes = Buffer.from(value, 'base64');
  return bytes.byteLength > 0 ? new Uint8Array(bytes) : undefined;
}

function startsWith(bytes: Uint8Array, prefix: number[]): boolean {
  return prefix.every((byte, index) => bytes[index] === byte);
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  return bytes.byteLength < offset + length
    ? ''
    : String.fromCharCode(...bytes.subarray(offset, offset + length));
}
