/**
 * The storage rule for a human-readable label read from a transcript.
 *
 * Until the session title (migration 31) this database held no free text from
 * a transcript at all - ids, instants, counters and model ids only. A label is
 * the first, so it is held to three rules, the first of them the one a hook
 * payload is already held to:
 *
 *  1. MASKED FIRST. `maskCredentialShapes` (the hook redactor's string pass)
 *     runs over the WHOLE raw value before anything is cut. Cutting first
 *     could shorten a credential into a shape the masks no longer recognise
 *     and store the surviving half. An invisible character inside a token does
 *     the same to the masks: they see only the part before it. So they run
 *     first over the value with those characters removed (see
 *     {@link maskHidden}), and over the value as written only when that found
 *     nothing. They run AGAIN after rule 2, whose spaces can complete a shape.
 *  2. ONE LINE. Control characters and line/paragraph separators become a
 *     space; invisible format characters (bidi overrides, zero-width marks)
 *     are removed; whitespace runs collapse to one space. A label is rendered
 *     inline in lists, SVG text and tooltips, where a newline or an override
 *     character changes what the surrounding text appears to say.
 *  3. BOUNDED. At most {@link MAX_LABEL_LENGTH} code points - the unit SQLite's
 *     `length()` counts, which the column CHECKs hold as well. The cut is a
 *     plain prefix: no ellipsis is stored, so the stored value is always text
 *     the transcript actually carried (after rule 1).
 *
 * Pure and deterministic: the same raw value always yields the same label, so
 * an identical replay writes identical bytes.
 */
import { maskCredentialShapes } from '../hooks/redact';

/** The longest label stored, in code points. The corpus maximum is 53. */
export const MAX_LABEL_LENGTH = 120;

/**
 * One run of characters that draw nothing: format characters, variation
 * selectors, the Hangul fillers. An ordinary label can need one (an emoji
 * carries a selector), so {@link maskHidden} looks past them and does not
 * remove them from a label that holds no credential.
 */
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Cf}]+/gu;

/** What {@link maskHidden} writes for a run: `GAP` inside a word, `EDGE` before a token. */
const GAP = '\u200b';
const EDGE = '\u2060';

/**
 * A gap between a letter, digit or `_` and a prefix that the masks count only
 * after something else. Removing it would hide the start of the token
 * (`x<gap>sk-...` would read `xsk-...`), so it becomes an edge. The prefix may
 * hold gaps itself.
 */
const HIDDEN_START = new RegExp(
  `(?<=[A-Za-z0-9_])${GAP}(?=${['sk-', 'gh[opsur]_', 'github_pat_', 'xox[a-z]-', 'eyJ', '[Bb]earer']
    .map((prefix) => (prefix.match(/\[[^\]]+\]|./g) as string[]).join(`${GAP}?`))
    .join('|')})`,
  'g',
);

/** `raw` with its credentials masked, those broken up by invisible characters included. */
function maskHidden(raw: string): string {
  const joined = raw.replace(INVISIBLE, GAP).replace(HIDDEN_START, EDGE).replaceAll(GAP, '');
  const masked = maskCredentialShapes(joined);
  return masked === joined ? maskCredentialShapes(raw) : masked.replaceAll(EDGE, '');
}

/** Rule 2. */
function onOneLine(text: string): string {
  return text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\p{Cf}+/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** `raw` as it may be stored, or null when it holds nothing a reader could see. */
export function storedLabel(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const oneLine = maskCredentialShapes(onOneLine(maskHidden(raw)));
  if (oneLine.replace(INVISIBLE, '').trim() === '') {
    return null;
  }
  const points = [...oneLine];
  return points.length <= MAX_LABEL_LENGTH
    ? oneLine
    : points.slice(0, MAX_LABEL_LENGTH).join('').trimEnd();
}
