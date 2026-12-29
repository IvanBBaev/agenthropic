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
    // Nor are a Hangul filler and a variation selector.
    expect(storedLabel('\u3164')).toBeNull();
    expect(storedLabel(' \ufe0f \u3164')).toBeNull();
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

  it.each([
    ['a zero-width space', '\u200b'],
    ['a soft hyphen', '\u00ad'],
    ['a variation selector', '\ufe0f'],
    ['a Hangul filler', '\u3164'],
  ])('masks a token split by %s (DP-3)', (_name, invisible) => {
    const body = 'A1b2'.repeat(9);
    expect(storedLabel(`use gh${invisible}p_${body} now`)).toBe(`use ${REDACTED} now`);
    expect(storedLabel(`use ghp_A1b2${invisible}${body} now`)).toBe(`use ${REDACTED} now`);
  });

  it('masks a token that removing an invisible character glues to a letter (DP-3)', () => {
    // Joined, `xsk-...` reads as an ordinary word, so the start is kept.
    const key = ['sk', 'abcd'.repeat(3)].join('-');
    expect(storedLabel(`x\u200b${key}`)).toBe(`x${REDACTED}`);
    expect(storedLabel(`x\ufe0f${key.replace('k', 'k\u200b')}`)).toBe(`x${REDACTED}`);
  });

  // Synthetic bodies with no short period, so that a readable run is a real leak.
  const body = (length: number): string => 'Zq7Xw2Lp9Rt4Kd8Vn3Hs6'.repeat(4).slice(0, length);
  const digits = '739164825073';
  const SHAPES: Readonly<Record<string, string>> = {
    anthropic: ['sk', 'ant', 'api03', body(40)].join('-'),
    openaiProject: ['sk', 'proj', body(40)].join('-'),
    openaiLegacy: ['sk', body(48)].join('-'),
    openRouter: ['sk', 'or', 'v1', '9f3a7c1e5b8d2046'.repeat(4)].join('-'),
    githubClassic: ['ghp', body(36)].join('_'),
    githubFineGrained: ['github', 'pat', body(22), body(59)].join('_'),
    gitlab: ['glpat', body(20)].join('-'),
    gitlabRoutable: ['glpat', `${body(27)}.01.${body(9)}`].join('-'),
    npm: ['npm', body(36)].join('_'),
    google: ['AI', 'za', body(35)].join(''),
    slack: ['xoxb', digits, body(24)].join('-'),
    aws: ['AK', 'IA', 'Q7XW2LP9RT4KD8VN'].join(''),
    awsTemporary: ['AS', 'IA', 'Q7XW2LP9RT4KD8VN'].join(''),
    jwt: ['eyJhbGci', `eyJ${body(20)}`, body(30)].join('.'),
    bearer: `Bearer ${body(30)}`,
    url: `https://u:${body(20)}@h.example`,
    assignment: `API_KEY=${body(30)}`,
  };

  /** The longest part of `secret` that can be read in `label`. */
  function longestRun(secret: string, label: string): number {
    let longest = 0;
    for (let start = 0; start < secret.length; start += 1) {
      while (label.includes(secret.slice(start, start + longest + 1))) {
        if (start + longest >= secret.length) break;
        longest += 1;
      }
    }
    return longest;
  }

  describe.each(Object.entries(SHAPES))(
    '%s, broken by an invisible character (DP-3)',
    (_n, token) => {
      // The part that is secret: what follows the last fixed piece of the shape.
      const secret = token
        .replace(
          /^(?:sk-(?:ant-api03-|proj-|or-v1-)?|ghp_|github_pat_|glpat-|npm_|AIza|xoxb-|A[KS]IA|eyJ|Bearer |https:\/\/u:|API_KEY=)/,
          '',
        )
        .replace(/@h\.example$/, '');

      it.each([
        ['U+200B', '\u200b'],
        ['U+FE0F', '\ufe0f'],
        ['U+2060', '\u2060'],
        ['U+3164', '\u3164'],
        ['a run of three', '\u200b\ufe0f\u2060'],
      ])('leaves no readable part of it, wherever %s stands', (_name, invisible) => {
        for (const before of ['key ', '', 'x', `x${invisible}`, `9${invisible}`, `_${invisible}`]) {
          // Documented limits (threat model): `Bearer` glued to a letter is an
          // ordinary word, and a name that opens with a digit is no assignment.
          if (before === 'x' && token.startsWith('Bearer')) continue;
          if (before.startsWith('9') && token.startsWith('API_KEY')) continue;
          for (let at = 0; at <= token.length; at += 1) {
            const label = storedLabel(
              `${before}${token.slice(0, at)}${invisible}${token.slice(at)} end`,
            ) as string;
            expect(longestRun(secret, label), `${JSON.stringify(before)} at ${at}`).toBeLessThan(4);
            expect(label).toContain(REDACTED);
            expect(storedLabel(label)).toBe(label);
          }
        }
      });
    },
  );

  it('keeps the combining marks and selectors of an ordinary label (DP-3)', () => {
    for (const raw of [
      'cafe\u0301 menu',
      'И\u0306од и ж',
      'ship it \u2764\ufe0f',
      '\u1112\u1161\u11ab',
    ]) {
      expect(storedLabel(raw)).toBe(raw);
    }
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
