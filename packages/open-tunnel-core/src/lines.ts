/** VPN Gate row streams arrive as byte chunks; Hermes has no TextDecoder, so
 * line splitting happens at byte level (`\n`, `\r`, `\r\n`) before decoding,
 * which also keeps partial UTF-8 sequences from ever crossing a chunk
 * boundary mid-line. */

import { utf8DecodeTolerant } from './base64.ts';

/** A real row (base64 OpenVPN config included) is a few KB and the whole list
 * about 1.3 MB; anything past these caps is not VPN Gate and is refused, so
 * the source fails and the cached list stays. */
export const MAX_LINE_BYTES = 64 * 1024;
export const MAX_BODY_BYTES = 16 * 1024 * 1024;

/** Thrown when a line or the body passes its cap. */
export class VpnGateBodyTooLargeError extends Error {
  constructor(what: 'line' | 'body', limit: number) {
    super(`VPN Gate sent a ${what} over ${limit} bytes, so the list was not read`);
    this.name = 'VpnGateBodyTooLargeError';
  }
}

export async function* linesFromBytes(
  chunks: AsyncIterable<Uint8Array>,
  limits: { maxLineBytes?: number; maxBodyBytes?: number } = {},
): AsyncIterable<string> {
  const maxLine = limits.maxLineBytes ?? MAX_LINE_BYTES;
  const maxBody = limits.maxBodyBytes ?? MAX_BODY_BYTES;
  let pending: Uint8Array = new Uint8Array(0);
  let total = 0;
  // A \r that ended the previous chunk: a \n starting this one belongs to the same break.
  let afterCr = false;

  for await (const raw of chunks) {
    total += raw.length;
    if (total > maxBody) throw new VpnGateBodyTooLargeError('body', maxBody);
    const chunk = afterCr && raw[0] === 0x0a ? raw.subarray(1) : raw;
    if (raw.length > 0) afterCr = false;
    if (pending.length === 0) {
      pending = chunk;
    } else {
      const merged = new Uint8Array(pending.length + chunk.length);
      merged.set(pending, 0);
      merged.set(chunk, pending.length);
      pending = merged;
    }

    let start = 0;
    for (let i = 0; i < pending.length; i++) {
      const b = pending[i]!;
      if (b !== 0x0a && b !== 0x0d) continue;
      const lineBytes = pending.subarray(start, i);
      if (lineBytes.length > maxLine) throw new VpnGateBodyTooLargeError('line', maxLine);
      start = i + 1;
      // Normalize \r\n into a single break: skip the \n that follows a \r.
      if (b === 0x0d && start < pending.length && pending[start] === 0x0a) {
        i++;
        start++;
      } else if (b === 0x0d && start === pending.length) {
        afterCr = true;
      }
      yield decodeLine(lineBytes);
    }
    pending = pending.subarray(start);
    // An unfinished line is checked too, so a body with no line break is not merged chunk after chunk.
    if (pending.length > maxLine) throw new VpnGateBodyTooLargeError('line', maxLine);
  }

  if (pending.length > 0) {
    yield decodeLine(pending);
  }
}

/** Splits a complete byte payload the same way (used by tests and the smoke tool). */
export function linesFromByteArray(bytes: Uint8Array): string[] {
  const lines: string[] = [];
  let start = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    if (b !== 0x0a && b !== 0x0d) continue;
    lines.push(decodeLine(bytes.subarray(start, i)));
    start = i + 1;
    if (b === 0x0d && start < bytes.length && bytes[start] === 0x0a) {
      i++;
      start++;
    }
  }
  if (start < bytes.length) {
    lines.push(decodeLine(bytes.subarray(start)));
  }
  return lines;
}

function decodeLine(raw: Uint8Array): string {
  return utf8DecodeTolerant(raw);
}
