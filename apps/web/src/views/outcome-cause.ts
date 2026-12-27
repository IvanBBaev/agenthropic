/**
 * Why a run ended, as text. Moved out of `SessionsView` for SES-4: the session
 * tree and the agent drawer print the same words.
 */
import type { AgentNodeDto } from '../dto';
import { quoteRawValue } from '../format';
import { UNRECOGNISED_STATUS_LABEL } from './status';

/**
 * Every outcome cause the server can persist, mirroring
 * `AgentOutcomeCauseSchema` in @agenthropic/shared. Typed off the DTO field
 * instead of a hand-written union, so a cause renamed in the schema fails the
 * build here rather than quietly reaching a reader as `unrecognised`.
 */
type OutcomeCause = NonNullable<AgentNodeDto['outcomeCause']>;

const AGENT_OUTCOME_CAUSES: readonly OutcomeCause[] = [
  'concurrency_limit',
  'user_interrupt',
  'permission_failed',
  'dispatch_unavailable',
  'terminated_early',
  'unclassified',
];

/** Parenthetical naming a payload that carried no cause field at all. */
export const ABSENT_OUTCOME_CAUSE_REASON = 'no cause word sent';

/**
 * L5 (2026-09-09), WP-U13 / decision D4: "the cause as text on error rows in
 * the Live view and the session tree, no new view, no colour".
 *
 * The text one persisted outcome cause renders as - or `null`, meaning render
 * nothing at all.
 *
 * WHY THIS IS NOT FILTERED TO `status === 'error'`. A literal reading of D4
 * would show exactly ONE of the six causes, because `ERROR_CAUSES` in
 * `apps/server/src/ingest/normalize-session.ts` is the one-element set
 * `{ terminated_early }` on purpose: on the measured corpus 19 of 33 observed
 * outcomes are `concurrency_limit` (a spawn that was REFUSED - the agent never
 * ran) and 7 are `user_interrupt` (a person stopped it), and promoting those
 * would invent 33 failures where there are 2. "Error rows" names where these
 * outcomes come from - a parent-side `is_error` tool_result - not a filter that
 * throws five sixths of them away. So the cause is rendered for ANY agent that
 * carries one, whatever its status.
 *
 * The four answers, kept apart the way `status.ts` keeps its three words apart:
 *  - `null` -> nothing at all. NULL means no outcome was observed, which is
 *    explicitly NOT a claim that the agent succeeded (see the `outcomeCause`
 *    docblock in the shared graph schema), so it must never render as "ok", as
 *    "succeeded", or as a dash a reader could take for a zero.
 *  - a known cause -> the persisted token, VERBATIM. A friendlier paraphrase
 *    would have to decide whether a refused spawn is a failure; it is not, and
 *    the token says only what was recorded.
 *  - a string this build does not know -> `unrecognised (<raw>)`, reusing the
 *    word `status.ts` already owns for this condition. Shown with its raw
 *    value, never folded into a known cause and never dropped.
 *  - anything that is not a string -> the field did not arrive. `dto-guards.ts`
 *    deliberately does not narrow this enum at the boundary, so a server that
 *    stops sending it reaches this function with `undefined`; "no cause word
 *    was sent" is a different fact from "no outcome was observed", and the two
 *    must not be spelled the same way.
 *
 * AMENDED 2026-09-23 (lane-P). The third bullet said "shown with its raw
 * value", and that held for every raw value that has something to show. The
 * guards check containers and load-bearing numbers and deliberately NOT
 * strings, so `''` and `'  '` are causes this function receives - and they
 * rendered as `unrecognised ()` in a list titled "observed agent outcomes":
 * a row that exists solely to name a cause, naming none. The raw value is now
 * quoted through the shared `quoteRawValue`, which is exactly what `status.ts`
 * does with an unrecognised status word - one convention, not two.
 *
 * The fourth bullet's parenthetical stays UNQUOTED on purpose: it states a
 * condition this build wrote itself, and the quotes mean "these are the
 * server's own bytes".
 */
export function outcomeCauseText(cause: unknown): string | null {
  if (cause === null) return null;
  if (typeof cause !== 'string') {
    return `${UNRECOGNISED_STATUS_LABEL} (${ABSENT_OUTCOME_CAUSE_REASON})`;
  }
  return (AGENT_OUTCOME_CAUSES as readonly string[]).includes(cause)
    ? cause
    : `${UNRECOGNISED_STATUS_LABEL} (${quoteRawValue(cause)})`;
}
