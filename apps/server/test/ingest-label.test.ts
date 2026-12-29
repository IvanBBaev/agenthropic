/**
 * The label storage rule (`ingest/label.ts`): what a title or description read
 * from a transcript looks like by the time it may be written to SQLite. A
 * label is the only free transcript text this database holds, so each of the
 * three rules - masked first, one line, bounded - is pinned here on its own.
 */
import { describe, expect, it } from 'vitest';
import { REDACTED } from '../src/hooks/redact';
import { MAX_LABEL_LENGTH, storedLabel } from '../src/ingest/label';

describe('storedLabel', () => {
  it('is null for an absent value and for one with nothing a reader could see', () => {
    expect(storedLabel(null)).toBeNull();
    expect(storedLabel(undefined)).toBeNull();
    expect(storedLabel('')).toBeNull();
    expect(storedLabel('  \t\n ')).toBeNull();
    // Invisible format characters alone are nothing on screen either.
    expect(storedLabel('​‮﻿')).toBeNull();
  });

  it('passes an ordinary title through unchanged', () => {
    expect(storedLabel('Fix the flaky retention test')).toBe('Fix the flaky retention test');
    expect(storedLabel('Анализ на функционалността')).toBe('Анализ на функционалността');
  });

  it('masks a credential shape exactly as the hook redactor does', () => {
    expect(storedLabel('Rotate sk-ant-api03-abcdefghijklmnop today')).toBe(
      `Rotate ${REDACTED} today`,
    );
    expect(storedLabel('set API_KEY=hunter2 in the env')).toBe(
      `set API_KEY=${REDACTED} in the env`,
    );
  });

  it('masks a token typed after an underscore and the password of a URL (DP-3)', () => {
    const token = ['ghp', 'A1b2'.repeat(9)].join('_');
    expect(storedLabel(`x_${token}`)).toBe(`x_${REDACTED}`);
    expect(storedLabel('https://u:hunter2@h/a')).toBe(`https://u:${REDACTED}@h/a`);
  });

  it('masks BEFORE cutting, so a credential straddling the cap is never stored in part', () => {
    // The key starts inside the cap and ends beyond it. Cutting first would
    // leave `sk-ant-` plus a few characters - a prefix the mask needs eight
    // characters after `sk-` to recognise - in the stored label.
    const key = `sk-ant-${'a'.repeat(60)}`;
    const raw = `${'x'.repeat(MAX_LABEL_LENGTH - 10)} ${key}`;
    const label = storedLabel(raw) as string;
    expect(label).not.toContain('sk-ant');
    expect(label).toContain('[REDAC');
    expect([...label].length).toBeLessThanOrEqual(MAX_LABEL_LENGTH);
  });

  it('puts the label on one line: control and separator characters become one space', () => {
    expect(storedLabel('first\nsecond\r\n\tthird')).toBe('first second third');
    expect(storedLabel('a\u0000b\u001bc\u007fd\u0085e')).toBe('a b c d e');
    expect(storedLabel('line para end')).toBe('line para end');
    expect(storedLabel('  padded   inside  ')).toBe('padded inside');
    expect(storedLabel('no break')).toBe('no break');
  });

  it('removes invisible format characters instead of spacing them', () => {
    // A right-to-left override would reverse how the rest of the row reads.
    expect(storedLabel('safe‮txt.exe')).toBe('safetxt.exe');
    expect(storedLabel('zero​width‍join﻿')).toBe('zerowidthjoin');
  });

  it('caps the label at MAX_LABEL_LENGTH code points with a plain prefix', () => {
    const exact = 'a'.repeat(MAX_LABEL_LENGTH);
    expect(storedLabel(exact)).toBe(exact);
    expect(storedLabel(`${exact}b`)).toBe(exact);
  });

  it('counts code points, not UTF-16 units, and never splits a surrogate pair', () => {
    const astral = '𝒜'.repeat(MAX_LABEL_LENGTH + 5);
    const label = storedLabel(astral) as string;
    expect([...label]).toHaveLength(MAX_LABEL_LENGTH);
    expect(label).toBe('𝒜'.repeat(MAX_LABEL_LENGTH));
  });

  it('leaves no trailing space when the cut lands after one', () => {
    const raw = `${'a'.repeat(MAX_LABEL_LENGTH - 1)} tail`;
    expect(storedLabel(raw)).toBe('a'.repeat(MAX_LABEL_LENGTH - 1));
  });

  it('is idempotent, so a stored label re-read and re-stored does not drift', () => {
    for (const raw of [
      'Fix the flaky retention test',
      'Rotate sk-ant-api03-abcdefghijklmnop today',
      `${'x'.repeat(200)}\nsecond line`,
      'safe‮txt.exe',
    ]) {
      const once = storedLabel(raw);
      expect(storedLabel(once), raw).toBe(once);
    }
  });
});
