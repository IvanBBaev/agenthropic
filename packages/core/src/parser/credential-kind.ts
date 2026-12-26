/**
 * The kind of credential a session's requests were made with, read from Claude
 * Code's own `api-request-route` records.
 *
 * Claude Code appends `{ type: 'api-request-route', provider, credential,
 * sessionId }` to the MAIN transcript. `credential` is a WORD that names the
 * kind, never the credential itself. In the 2026-12-26 corpus scan 75 main
 * transcripts held 32,640 such records and no subagent transcript held one:
 * 22,406 said `login` (provider `anthropic`) and 10,234 said `unrecorded`. 50
 * sessions held only `login`, 16 held both words and 9 only `unrecorded`. No
 * other field of any record names the kind.
 *
 * A CLOSED SET leaves this module and nothing else does. The word is matched,
 * never handed on, so a future Claude Code that wrote a key, or a part of one,
 * into the field could not carry it past this reader:
 *  - `login` is a subscription login;
 *  - the words "api key", in any case and with any of space, `_` and `-`
 *    between them, are an API key. The corpus holds NO session that used one,
 *    so this spelling is an expectation and not an observation;
 *  - anything else, `unrecorded` included, is no evidence.
 *
 * A session can log in half-way. The transcript is append-only, so the LAST
 * record that names a kind decides, and a later `unrecorded` takes nothing
 * back: it says that the CLI did not know, not that the kind changed.
 *
 * Pure: no I/O, never throws.
 */

/** The record `type` Claude Code writes the route of its requests under. */
export const REQUEST_ROUTE_RECORD_TYPE = 'api-request-route';

/** The kinds a session can be shown to have used. */
export type CredentialKind = 'subscription_login' | 'api_key';

/** The kind one record names, or null when it names none this reader knows. */
function kindOf(word: unknown): CredentialKind | null {
  if (typeof word !== 'string') return null;
  if (word === 'login') return 'subscription_login';
  return /^api[ _-]?key$/i.test(word) ? 'api_key' : null;
}

/**
 * The last credential kind the main transcript names, or null when it names
 * none.
 */
export function extractCredentialKind(mainRecords: readonly unknown[]): CredentialKind | null {
  let kind: CredentialKind | null = null;
  for (const value of mainRecords) {
    if (typeof value !== 'object' || value === null) continue;
    const record = value as Record<string, unknown>;
    if (record['type'] !== REQUEST_ROUTE_RECORD_TYPE) continue;
    kind = kindOf(record['credential']) ?? kind;
  }
  return kind;
}
