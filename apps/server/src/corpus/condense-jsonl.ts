/**
 * Reading a transcript that is too big to hold as one string.
 *
 * V8 caps a string at 2^29 - 24 characters, and the parser takes a file as text,
 * so a very large transcript cannot be read the ordinary way. What makes such a
 * file large is a few very long string values (pasted images, whole-file tool
 * results), and no parser rule reads those: usage, ids, timestamps, models and
 * tool names are all short. So the file is read in chunks, split on newlines,
 * and every string value over {@link MAX_CONDENSED_STRING_CHARS} is cut. Every
 * line stays one line, in order, and a short line is passed through unchanged.
 *
 * Pure: the bytes come from a callback, so `node:fs` stays in `node-corpus-fs`.
 */

/** A string value longer than this is cut to it. No parser rule needs a longer one. */
export const MAX_CONDENSED_STRING_CHARS = 4096;

/** Bytes requested per read. */
export const CONDENSE_CHUNK_BYTES = 8 * 1024 * 1024;

const NEWLINE = 0x0a;

export interface CondenseOptions {
  readonly chunkBytes: number;
  /**
   * Bound on what is held at once: the characters of the result, and the bytes
   * of any single line.
   */
  readonly maxHeldSize: number;
}

/** `JSON.stringify` replacer that cuts long string values. */
function cutLongString(_key: string, value: unknown): unknown {
  return typeof value === 'string' && value.length > MAX_CONDENSED_STRING_CHARS
    ? value.slice(0, MAX_CONDENSED_STRING_CHARS)
    : value;
}

function condenseLine(bytes: Buffer, complete: boolean): string {
  if (complete) {
    if (bytes.length <= MAX_CONDENSED_STRING_CHARS) {
      return bytes.toString('utf8');
    }
    try {
      return JSON.stringify(JSON.parse(bytes.toString('utf8')), cutLongString);
    } catch {
      // Not JSON, or nested too deeply to write back: handled below.
    }
  }
  // Only the start of the line, which does not parse either, so the parser
  // still counts it as one malformed line.
  return bytes.toString('utf8', 0, MAX_CONDENSED_STRING_CHARS);
}

/**
 * Condense the JSONL that `readInto` delivers (it fills the buffer from the
 * current position and returns the byte count, 0 at the end). Returns
 * `undefined` when even the condensed text is over `maxHeldSize`.
 */
export function condenseJsonl(
  readInto: (target: Buffer) => number,
  { chunkBytes, maxHeldSize }: CondenseOptions,
): string | undefined {
  const chunk = Buffer.allocUnsafe(chunkBytes);
  const out: string[] = [];
  let outChars = 0;
  // The start of a line that continues in the next chunk.
  let held: Buffer[] = [];
  let heldBytes = 0;
  let complete = true;

  const hold = (part: Buffer): void => {
    if (!complete || heldBytes + part.length > maxHeldSize) {
      complete = false; // the rest of this line is dropped
      return;
    }
    held.push(part);
    heldBytes += part.length;
  };
  const endLine = (terminator: string): void => {
    const line = condenseLine(Buffer.concat(held), complete) + terminator;
    out.push(line);
    outChars += line.length;
    held = [];
    heldBytes = 0;
    complete = true;
  };

  for (let read = readInto(chunk); read > 0; read = readInto(chunk)) {
    const data = chunk.subarray(0, read);
    let start = 0;
    for (let nl = data.indexOf(NEWLINE); nl !== -1; nl = data.indexOf(NEWLINE, start)) {
      hold(data.subarray(start, nl));
      endLine('\n');
      start = nl + 1;
      if (outChars > maxHeldSize) {
        return undefined;
      }
    }
    // Copied, because `chunk` is reused by the next read.
    hold(Buffer.from(data.subarray(start)));
  }
  endLine('');
  return outChars > maxHeldSize ? undefined : out.join('');
}
