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
 *     and store the surviving half. It runs AGAIN after rule 2, because an
 *     invisible character inside a token hides it from the first pass and
 *     removing that character puts the token back together. The second pass
 *     does not replace the first: the removal can also glue a letter to the
 *     front of a prefix, where the masks no longer count it.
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
 * Invisible characters that are not in `Cf`, such as variation selectors and
 * the Hangul fillers. An ordinary label needs them (an emoji carries one), so
 * they are stored; {@link maskAroundInvisible} looks past them.
 */
const INVISIBLE = /\p{Default_Ignorable_Code_Point}+/gu;

/** Rule 2. */
function onOneLine(text: string): string {
  return text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\p{Cf}+/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** `text` as it is, unless it spells a credential once {@link INVISIBLE} is removed. */
function maskAroundInvisible(text: string): string {
  const bare = onOneLine(text.replace(INVISIBLE, ''));
  const masked = maskCredentialShapes(bare);
  return masked === bare ? text : masked;
}

/** `raw` as it may be stored, or null when it holds nothing a reader could see. */
export function storedLabel(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const oneLine = maskAroundInvisible(maskCredentialShapes(onOneLine(maskCredentialShapes(raw))));
  if (oneLine === '') {
    return null;
  }
  const points = [...oneLine];
  return points.length <= MAX_LABEL_LENGTH
    ? oneLine
    : points.slice(0, MAX_LABEL_LENGTH).join('').trimEnd();
}
