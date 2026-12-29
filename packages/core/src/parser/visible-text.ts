/** Control, separator and format characters, others that draw nothing (U+3164, U+FE0F), white space. */
const INVISIBLE = /[\p{Cc}\p{Zl}\p{Zp}\p{Cf}\p{Default_Ignorable_Code_Point}\s]+/gu;

/**
 * `value` verbatim when it is a string a reader could see something of; null
 * otherwise. Text made only of invisible characters (U+200B, say) is null: the
 * storage rule for a label would drop it, so it must not replace an earlier value.
 */
export function visibleText(value: unknown): string | null {
  return typeof value === 'string' && value.replace(INVISIBLE, '') !== '' ? value : null;
}
