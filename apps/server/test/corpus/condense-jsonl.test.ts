/**
 * Reading a transcript too big for one string: same lines, long string values
 * cut, memory bounded. The last block goes through real files and the tail cache.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { condenseJsonl, MAX_CONDENSED_STRING_CHARS } from '../../src/corpus/condense-jsonl';
import { OversizeError } from '../../src/corpus/fs-port';
import { nodeCorpusFs } from '../../src/corpus/node-corpus-fs';
import { createTailCachingFs } from '../../src/corpus/tail-cache';

const LONG = 'x'.repeat(MAX_CONDENSED_STRING_CHARS * 3);
const CUT = 'x'.repeat(MAX_CONDENSED_STRING_CHARS);

function condense(text: string, chunkBytes = 64, maxHeldSize = 1024 * 1024): string | undefined {
  const bytes = Buffer.from(text);
  let position = 0;
  return condenseJsonl(
    (target) => {
      const copied = bytes.copy(target, 0, position);
      position += copied;
      return copied;
    },
    { chunkBytes, maxHeldSize },
  );
}

describe('condenseJsonl', () => {
  it.each([1, 7, 64, 1024 * 1024])('leaves short lines as they are (chunk of %i)', (chunk) => {
    const text = '{"a": 1}\n\n  {"b":"здравей 👋"}\r\nnot json\n{"torn":';
    expect(condense(text, chunk)).toBe(text);
  });

  it('is empty for an empty file', () => {
    expect(condense('')).toBe('');
  });

  it('cuts long strings at any depth and keeps everything else', () => {
    const record = (body: string): object => ({
      uuid: 'u1',
      message: { usage: { input_tokens: 12 }, content: [{ type: 'text', text: body }, null, true] },
    });
    const text = `{"n":1}\n${JSON.stringify(record(LONG))}\n{"n":2}\n`;
    expect(condense(text)).toBe(`{"n":1}\n${JSON.stringify(record(CUT))}\n{"n":2}\n`);
  });

  it('keeps a long line without long strings whole', () => {
    const line = JSON.stringify({ list: Array.from({ length: 3000 }, (_, i) => i) });
    expect(condense(`${line}\n`)).toBe(`${line}\n`);
  });

  it('keeps a long malformed line as one malformed line', () => {
    const [first, second, rest] = condense(`{"a":"${LONG}\n{"n":2}\n`)!.split('\n');
    expect(first).toHaveLength(MAX_CONDENSED_STRING_CHARS);
    expect(() => void JSON.parse(first!)).toThrow(SyntaxError);
    expect([second, rest]).toEqual(['{"n":2}', '']);
  });

  it('gives up on one line over the held size, not on the file', () => {
    const line = JSON.stringify({ a: LONG });
    const out = condense(`${line}\n{"n":2}\n`, 64, line.length - 1)!.split('\n');
    expect(out[0]).toBe(line.slice(0, MAX_CONDENSED_STRING_CHARS));
    expect(out.slice(1)).toEqual(['{"n":2}', '']);
  });

  it('returns undefined when the condensed text is still too long', () => {
    expect(condense('{"n":1}\n'.repeat(10), 64, 79)).toBeUndefined();
    expect(condense('{"n":1}\n'.repeat(10), 64, 80)).toBe('{"n":1}\n'.repeat(10));
    // The excess sits in the unterminated last line.
    expect(condense('{"n":1}\n{"n":1}', 64, 14)).toBeUndefined();
  });
});

describe('reading a file over the whole-file limit', () => {
  const WHOLE = 16 * 1024;
  const CAP = 1024 * 1024;
  const line = (body: string): string => `${JSON.stringify({ body })}\n`;
  const bare = nodeCorpusFs({ wholeFileMaxBytes: WHOLE, chunkBytes: 100 });
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'agenthropic-condense-'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function write(name: string, text: string): string {
    const path = join(root, name);
    writeFileSync(path, text);
    return path;
  }

  it('condenses a .jsonl, with and without the tail cache', () => {
    const path = write('big.jsonl', line(LONG).repeat(2) + line('end'));
    const inner = vi.spyOn(bare, 'readFileConfined');
    const cached = createTailCachingFs(bare, { wholeFileMaxBytes: WHOLE });
    expect(bare.readFileConfined(path, CAP)).toBe(line(CUT).repeat(2) + line('end'));
    expect(cached.readFileConfined(path, CAP)).toBe(line(CUT).repeat(2) + line('end'));
    expect(inner).toHaveBeenCalledTimes(2);
  });

  it('follows a file that grows past the limit while cached', () => {
    const cached = createTailCachingFs(bare, { wholeFileMaxBytes: WHOLE });
    const path = write('live.jsonl', line('start'));
    expect(cached.readFileConfined(path, CAP)).toBe(line('start'));
    write('live.jsonl', line('start') + line(LONG).repeat(2));
    expect(cached.readFileConfined(path, CAP)).toBe(line('start') + line(CUT).repeat(2));
  });

  it('refuses a file over the cap, naming that cap', () => {
    const path = write('huge.jsonl', line(LONG).repeat(2));
    const cap = WHOLE + 1;
    const cached = createTailCachingFs(bare, { wholeFileMaxBytes: WHOLE });
    for (const fs of [bare, cached]) {
      expect(() => fs.readFileConfined(path, cap)).toThrow(`over the ${cap}-byte read cap`);
    }
  });

  it('refuses what condensing cannot shrink, and any other file type', () => {
    const many = write('many.jsonl', line('short').repeat(1000));
    const sidecar = write('agent.meta.json', line(LONG).repeat(2));
    expect(() => bare.readFileConfined(many, CAP)).toThrow(OversizeError);
    expect(() => bare.readFileConfined(sidecar, CAP)).toThrow(OversizeError);
  });
});
