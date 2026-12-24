/**
 * Calls Claude Code makes on its own behalf, read from
 * `subagents/model-calls/calls.jsonl.record` (Claude Code 2.1.340+).
 *
 * Every call seen so far is a compaction (`source: "compact"`): the request
 * that summarises the context. It is billed like any other call, and no
 * transcript carries it, so without this file its tokens are missing from the
 * session's totals.
 *
 * FILE SHAPE. One JSON record per line, linked by `uuid` / `parentUuid`:
 *
 *  - `attachment` with `attachment.type: "model_call"` and a `sent` object:
 *    the request, which names the `model`;
 *  - `user`: the prompt that was sent. Its text is never read here;
 *  - `attachment` with `attachment.type: "model_call"` and a `came` object:
 *    the response, with `requestId` and `usage`. It names no model.
 *
 * The response's `parentUuid` leads to the request, directly or through the
 * `user` record, and that link is the only source of the model.
 *
 * The file does not say which agent was compacted (`agentId` is the literal
 * `model-calls`), so the calls belong to the session's main agent.
 */

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined;
}

function asName(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** The `model_call` payload of a record, or `undefined` for any other record. */
function modelCallOf(record: JsonRecord | undefined): JsonRecord | undefined {
  const attachment = asRecord(record?.['attachment']);
  return record?.['type'] === 'attachment' && attachment?.['type'] === 'model_call'
    ? attachment
    : undefined;
}

/** The model of the request a response answers: the nearest `sent` up its parent chain. */
function requestedModel(
  response: JsonRecord,
  byUuid: ReadonlyMap<string, JsonRecord>,
): string | undefined {
  const visited = new Set<JsonRecord>([response]);
  let current = byUuid.get(asName(response['parentUuid']) ?? '');
  // `visited` ends the walk on a file whose parent links form a loop.
  while (current !== undefined && !visited.has(current)) {
    const sent = asRecord(modelCallOf(current)?.['sent']);
    if (sent !== undefined) {
      return asName(sent['model']);
    }
    visited.add(current);
    current = byUuid.get(asName(current['parentUuid']) ?? '');
  }
  return undefined;
}

/**
 * Rewrites each answered call as the `assistant` record a transcript would
 * hold for it, so the usage ledger and the format census read both the same
 * way. The `requestId` stands in for the message id, which the file does not
 * record; the two id spaces do not overlap (`req_` and `msg_`).
 *
 * A response without a `usage` block was never answered and yields nothing.
 * One whose request id or model cannot be read is returned WITHOUT an id: the
 * ledger then counts it as dropped instead of pricing it under a guess.
 */
export function modelCallsAsAssistantRecords(records: readonly unknown[]): JsonRecord[] {
  const byUuid = new Map<string, JsonRecord>();
  for (const value of records) {
    const record = asRecord(value);
    const uuid = asName(record?.['uuid']);
    if (record !== undefined && uuid !== undefined) {
      byUuid.set(uuid, record);
    }
  }

  const calls: JsonRecord[] = [];
  for (const value of records) {
    const record = asRecord(value);
    const came = asRecord(modelCallOf(record)?.['came']);
    const usage = asRecord(came?.['usage']);
    if (record === undefined || came === undefined || usage === undefined) {
      continue;
    }
    const id = asName(came['requestId']);
    const model = requestedModel(record, byUuid);
    calls.push({
      type: 'assistant',
      timestamp: record['timestamp'],
      gitBranch: record['gitBranch'],
      version: record['version'],
      message: id === undefined || model === undefined ? { usage } : { id, model, usage },
    });
  }
  return calls;
}
