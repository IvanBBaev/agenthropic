/**
 * SEC-7 (2026-11-19) - the input bounds the HTTP surface enforces, in one place
 * so they are visible, documented and tested rather than inherited.
 *
 * Every caller is authenticated, so none of these defends a trust boundary on
 * its own; they keep one hostile or buggy local client from turning a request
 * into a stack overflow (a generic 500) or an oversized indexed column.
 */

/**
 * Fastify's `bodyLimit`, set explicitly. 1 MiB is the framework default; a
 * hook body is a few KiB, and the largest real ones (a long `tool_response`)
 * stay well under it. Past the limit Fastify answers 413 before any handler.
 */
export const MAX_REQUEST_BODY_BYTES = 1024 * 1024;

/**
 * The longest id-like string the server takes from a client: route params
 * (`/api/sessions/:id`), the `topTierModel` query, and the session / agent ids
 * lifted out of a hook payload. Real values are UUIDs (36 characters), short
 * agent hex ids and model names well under 64, so 256 never refuses a real one.
 * The `project` filters share it: a slug is a directory name, which the file
 * system itself stops at 255.
 * It is also Fastify's `maxParamLength`: the router answers a longer path
 * parameter with 414 before the route schema runs.
 */
export const MAX_ID_LENGTH = 256;

/**
 * The shape of a UTC calendar day in a query string. The pattern only fixes
 * the spelling; the handler then refuses a day the calendar does not have
 * (`2026-02-30`), which the pattern cannot see.
 */
export const UTC_DAY_PATTERN = '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';

/**
 * The global DAG's default range (DAG-2): this many UTC days, ending on the
 * newest day with activity in what the request asked for. A quarter shows a
 * small or young store whole, as the page did before it had a range, and still
 * keeps the default answer from growing with the age of the store. The node
 * cap applies on top of it and is what bounds a busy quarter.
 */
export const DEFAULT_DAG_RANGE_DAYS = 90;

/**
 * The time window of `/api/throughput`, in hours. That read groups every usage
 * row of the window on each request, so the window is what bounds its cost; a
 * week is the longest period a provider's usage limits run over.
 */
export const DEFAULT_THROUGHPUT_WINDOW_HOURS = 24;
export const MAX_THROUGHPUT_WINDOW_HOURS = 168;

/**
 * `/api/context`: the period it reads when no session is named, bounded for the
 * same reason, and how many requests and how many agents one answer lists.
 */
export const DEFAULT_CONTEXT_WINDOW_HOURS = 24;
export const MAX_CONTEXT_WINDOW_HOURS = 168;
export const DEFAULT_CONTEXT_ROWS = 50;
export const MAX_CONTEXT_ROWS = 200;

/** `/api/limits/hits`: how many limit hits one answer lists. */
export const DEFAULT_LIMIT_HIT_ROWS = 50;
export const MAX_LIMIT_HIT_ROWS = 200;

/** `/api/compactions`: the period it reads, and how many sessions and agents it lists. */
export const DEFAULT_COMPACTION_WINDOW_HOURS = 24;
export const MAX_COMPACTION_WINDOW_HOURS = 168;
export const DEFAULT_COMPACTION_ROWS = 50;
export const MAX_COMPACTION_ROWS = 200;

/** `/api/hooks/health`: the period it reads, and how many groups, sessions and calls it lists. */
export const DEFAULT_HOOK_HEALTH_WINDOW_HOURS = 24;
export const MAX_HOOK_HEALTH_WINDOW_HOURS = 168;
export const DEFAULT_HOOK_HEALTH_ROWS = 50;
export const MAX_HOOK_HEALTH_ROWS = 200;

/** `/api/tools/latency`: the period it reads, and how many tools and slowest calls it lists. */
export const DEFAULT_TOOL_LATENCY_WINDOW_HOURS = 24;
export const MAX_TOOL_LATENCY_WINDOW_HOURS = 168;
export const DEFAULT_TOOL_LATENCY_ROWS = 50;
export const MAX_TOOL_LATENCY_ROWS = 200;

/** `/api/mcp/problems`: the period it reads, and how many servers it lists. */
export const DEFAULT_MCP_PROBLEMS_WINDOW_HOURS = 24;
export const MAX_MCP_PROBLEMS_WINDOW_HOURS = 168;
export const DEFAULT_MCP_PROBLEMS_ROWS = 50;
export const MAX_MCP_PROBLEMS_ROWS = 200;

/** `/api/tools/denials`: the period it reads, and how many tools and latest refusals it lists. */
export const DEFAULT_TOOL_DENIALS_WINDOW_HOURS = 24;
export const MAX_TOOL_DENIALS_WINDOW_HOURS = 168;
export const DEFAULT_TOOL_DENIALS_ROWS = 50;
export const MAX_TOOL_DENIALS_ROWS = 200;

/** `/api/peers`: the period it reads, and how many pairs of sessions it lists. */
export const DEFAULT_PEERS_WINDOW_HOURS = 24;
export const MAX_PEERS_WINDOW_HOURS = 168;
export const DEFAULT_PEERS_ROWS = 50;
export const MAX_PEERS_ROWS = 200;

/** `/api/sessions/:id/timeline`: how many calls make a page, and how many marks it lists. */
export const MAX_TIMELINE_CALLS = 2000;
export const MAX_TIMELINE_MARKS = 500;

/** `/api/sessions/:id/git`: how many operations and linked pull requests it lists. */
export const MAX_SESSION_GIT_OPERATIONS = 500;
export const MAX_SESSION_PULL_REQUESTS = 200;

/** `/api/sessions/:id/prompts`: how many prompts it lists, the newest. */
export const MAX_SESSION_PROMPTS = 500;

/** `/api/sessions/:id/messages`: how many sender and recipient pairs it lists. */
export const MAX_SESSION_MESSAGE_PAIRS = 200;

/** `/api/sessions/:id/lineage`: how many sessions each of its two lists holds, the newest. */
export const MAX_SESSION_LINEAGE_LINKS = 200;

/**
 * The deepest container nesting a hook payload may have: at most this many
 * arrays/objects inside one another. Redaction and canonicalisation recurse
 * once per level, and a 1 MiB body can nest about 500,000 levels - enough to
 * overflow the stack, which surfaced as a generic 500. Real hook payloads nest
 * a handful of levels; 64 leaves ample room for deep tool output.
 */
export const MAX_PAYLOAD_DEPTH = 64;

/**
 * Thrown when a value nests deeper than {@link MAX_PAYLOAD_DEPTH}. It carries
 * `statusCode = 400`, so the root error handler answers with this message in
 * the uniform `{ error }` shape instead of a 500.
 */
export class PayloadTooDeepError extends Error {
  readonly statusCode = 400;

  constructor() {
    super(`Hook payload nests deeper than ${MAX_PAYLOAD_DEPTH} levels.`);
    this.name = 'PayloadTooDeepError';
  }
}

/**
 * Guard for a recursive walk: `depth` is the number of containers that
 * enclose the one about to be entered (0 for a top-level array or object).
 */
export function assertDepthWithinLimit(depth: number): void {
  if (depth >= MAX_PAYLOAD_DEPTH) {
    throw new PayloadTooDeepError();
  }
}
