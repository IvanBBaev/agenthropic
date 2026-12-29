/** Control, separator and invisible format characters, and white space. */
const INVISIBLE = /[\p{Cc}\p{Zl}\p{Zp}\p{Cf}\s]+/gu;

/**
 * `value` verbatim when it is a string a reader could see something of; null
 * otherwise. Text made only of invisible characters (U+200B, say) is null: the
 * storage rule for a label would drop it, so it must not replace an earlier value.
 */
export function visibleText(value: unknown): string | null {
  return typeof value === 'string' && value.replace(INVISIBLE, '') !== '' ? value : null;
}
