/**
 * The storage rule for a tool name read from a transcript (2026-12-23).
 *
 * A tool name is a label, but a stricter one than `label.ts` stores: it is
 * the GROUPING KEY of the tool report, so it is stored exactly as written or
 * not at all. A name cut short, or with a character replaced, would merge two
 * tools into one row or split one into two, and the counts would say so with
 * full confidence. So, instead of the label rule's mask-collapse-cut:
 *
 *  1. THE NAME ALPHABET. ASCII letters, digits, `_`, `-`, `.` and `:` -
 *     the Claude API's tool-name alphabet (`_` and `-` with letters and
 *     digits) plus two separators some clients use. MCP names read
 *     `mcp__<server>__<tool>` and pass as written. Measured 2026-12-23: every
 *     name on the author's corpus is inside it, the longest 46 characters.
 *  2. BOUNDED. At most {@link MAX_TOOL_NAME_LENGTH} characters.
 *  3. NEVER A CREDENTIAL. A name the hook redactor's credential masks would
 *     change is refused whole, not masked: a masked name is not the name.
 *
 * A name that fails any rule is stored as NULL, and the call is still counted
 * - in an unnamed group the report labels as such. Nothing is guessed.
 *
 * Pure and deterministic: an identical replay stores identical bytes.
 */
import { maskCredentialShapes } from '../hooks/redact';

/** The longest tool name stored. The migration-35 CHECK holds the same bound. */
export const MAX_TOOL_NAME_LENGTH = 128;

const TOOL_NAME = /^[A-Za-z0-9_.:-]{1,128}$/;

/** `raw` as it may be stored, or null when it may not be stored as written. */
export function storedToolName(raw: string | null): string | null {
  if (raw === null || !TOOL_NAME.test(raw)) return null;
  return maskCredentialShapes(raw) === raw ? raw : null;
}
