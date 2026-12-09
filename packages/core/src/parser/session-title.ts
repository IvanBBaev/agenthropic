/**
 * The session's title, read from Claude Code's own `ai-title` records.
 *
 * Claude Code appends `{ type: 'ai-title', sessionId, aiTitle }` to the MAIN
 * transcript: a short title it generated for the session. In the 2026-12-09
 * corpus scan every one of 38 main transcripts carried one (7-36 characters),
 * no subagent transcript did, and a session's records all repeated one value.
 * The transcript is append-only, so when the values do differ the LAST one is
 * the title the CLI itself shows.
 *
 * This is a field read, not an inference: no prompt text is read and nothing
 * is derived from the conversation. The value is handed on VERBATIM - masking
 * credential shapes, stripping control characters and bounding the length are
 * storage rules and belong to the normalizer, which must see the whole string
 * to mask it correctly.
 *
 * Tolerant like the rest of the parser: a record whose `aiTitle` is not a
 * string, or holds nothing a reader could see, is skipped. It never erases an
 * earlier usable title, and it never throws.
 */

/** The record `type` Claude Code writes its generated session title under. */
export const AI_TITLE_RECORD_TYPE = 'ai-title';

/**
 * The last usable `aiTitle` of the main transcript, verbatim, or null when it
 * carries none.
 */
export function extractSessionTitle(mainRecords: readonly unknown[]): string | null {
  let title: string | null = null;
  for (const value of mainRecords) {
    if (typeof value !== 'object' || value === null) continue;
    const record = value as Record<string, unknown>;
    if (record['type'] !== AI_TITLE_RECORD_TYPE) continue;
    const candidate = record['aiTitle'];
    if (typeof candidate === 'string' && candidate.trim() !== '') {
      title = candidate;
    }
  }
  return title;
}
