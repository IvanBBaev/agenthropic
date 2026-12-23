import type { Migration } from '../migrations';

export const migration: Migration = {
  id: 35,
  name: 'tool-calls',
  up(db) {
    // WHY. 2026-12-23. "Which tools did this agent use, and how often did a
    // call fail?" had no answer here. Every call is a `tool_use` block in the
    // calling agent's transcript and its outcome a `tool_result` block, and
    // the database kept neither: a subagent that retried a failing command
    // forty times looked like any other subagent.
    //
    // ONE ROW PER CALL, keyed by the block's own `id` - the call's identity in
    // the transcript - rather than one counter row per (session, agent,
    // tool). Three reasons, all about staying correct under re-ingest:
    //  1. IDEMPOTENT. A re-read of the same line is the same row, so a replay
    //     is an upsert that changes nothing. A counter row would have to be
    //     recomputed whole on every pass, and a pass that read less (a
    //     partial session) would quietly lower it.
    //  2. CROSS-FILE MATCHING. A call is written before its result, often in
    //     a different ingest pass of a live session. The row is inserted with
    //     no result and updated in place when the result arrives; a counter
    //     cannot tell "this call now has its result" from "a new call".
    //  3. CROSS-SESSION COPIES. A resume or fork replays history, call ids
    //     included, into a new session file. Keyed by id, a copy meets the
    //     row it copies and the usage ledger's ownership rule keeps it once;
    //     counters would count it twice.
    // SIZE, measured 2026-12-23 (see docs/site/architecture/data-model.md):
    // the rows are narrow - ids, a name, an instant and four small integers.
    //
    // WHAT IS STORED, and nothing else: the call id (primary key, printable
    // ASCII, at most 128 characters - the parser refuses any other), the
    // session and agent it belongs to, the tool's name, the call's instant and
    // the outcome flags. No input, output, error text, file path or command.
    //   tool_name           the block's `name` under the tool-name storage
    //                       rule (ingest/tool-name.ts): the API's tool-name
    //                       alphabet, at most 128 characters, never shaped
    //                       like a credential. NULL when the name failed it:
    //                       the call is still counted, in an unnamed group.
    //   called_at           the assistant record's timestamp, canonical; NULL
    //                       when it was not a readable instant.
    //   result_recorded     1 when some transcript of the session answers the
    //                       call. 0 is "no result recorded" (still running,
    //                       or the session ended mid-call), never a failure,
    //                       and then every outcome column below is NULL or 0.
    //   is_error            the result's `is_error`; NULL when it carried none.
    //   detail_recorded     1 when the result's record carried an object
    //                       `toolUseResult` that is this call's for sure; the
    //                       two columns after it are read only from there.
    //   interrupted         its `interrupted` flag; NULL when not recorded.
    //   timed_out_after_ms  its `timedOutAfterMs`; NULL when not recorded.
    //
    // ATTRIBUTION is the usage ledger's (db/token-usage.ts): the transcript
    // the block sits in owns the call, and a main-transcript call belongs to
    // the main agent, whose id is the session id - so `agent_id` is never
    // NULL. No foreign keys, as on `token_usage`.
    //
    // Not listed in migration 22's ingest_seq trigger, for the reason
    // `api_errors` is not: the first boot after this migration re-reads the
    // whole corpus (checkpoint revision 9) to fill the table. Retention has no
    // rule for this table, so nothing in it expires.
    db.exec(`
      CREATE TABLE tool_calls (
        tool_use_id        TEXT    PRIMARY KEY CHECK (length(tool_use_id) BETWEEN 1 AND 128),
        session_id         TEXT    NOT NULL,
        agent_id           TEXT    NOT NULL,
        tool_name          TEXT    CHECK (tool_name IS NULL OR (length(tool_name) BETWEEN 1 AND 128
                                     AND tool_name NOT GLOB '*[^A-Za-z0-9_.:-]*')),
        called_at          TEXT    CHECK (called_at IS NULL OR called_at GLOB
          '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
        result_recorded    INTEGER NOT NULL CHECK (result_recorded IN (0, 1)),
        is_error           INTEGER CHECK (is_error IS NULL OR is_error IN (0, 1)),
        detail_recorded    INTEGER NOT NULL CHECK (detail_recorded IN (0, 1)),
        interrupted        INTEGER CHECK (interrupted IS NULL OR interrupted IN (0, 1)),
        timed_out_after_ms INTEGER CHECK (timed_out_after_ms IS NULL OR timed_out_after_ms >= 0),
        CHECK (result_recorded = 1 OR (is_error IS NULL AND detail_recorded = 0)),
        CHECK (detail_recorded = 1 OR (interrupted IS NULL AND timed_out_after_ms IS NULL))
      ) WITHOUT ROWID;
      CREATE INDEX idx_tool_calls_session ON tool_calls (session_id, agent_id);
    `);
  },
};
