import type { Migration } from '../migrations';

export const migration: Migration = {
  id: 41,
  name: 'session-records',
  up(db) {
    // WHY. 2026-12-26. Five facts were in the transcripts and nowhere here:
    // which hooks ran and how long each took, which requests a usage limit
    // refused, what `/usage` showed, how often a context was compacted and how
    // much of it was dropped, and whether a session was paid by subscription
    // or by API key. And a tool call had a start but no end.
    //
    // FOUR TABLES, one row per transcript record, keyed by the record's own
    // `uuid`. A re-read of the same line is the same row, so a replay changes
    // nothing, and a copy in another session file meets the row it copies: the
    // ownership rule of the usage ledger then keeps it once
    // (db/session-records.ts). `agent_id` is never NULL: a record of the main
    // transcript belongs to the main agent, whose id is the session id. No
    // foreign keys, as on token_usage.
    //
    // hook_runs. One run of one hook, as Claude Code recorded it.
    //   label         the base name of the hook's script. Never its command
    //                 line, output or message. NULL when the record names no
    //                 command, which every asynchronous run does.
    //   tool_use_id   the call a tool event ran for; NULL on other events.
    //   outcome       NULL only for an asynchronous run with no exit code.
    //   duration_ms   NULL when not recorded, which every asynchronous run is.
    //   recorded_at   when the run was recorded, not when it started.
    // limit_refusals. One row per REFUSED REQUEST, not per limit reached:
    // agents that run in parallel are each refused by the same limit. The
    // limit belongs to the account, so one "limit hit" is one distinct pair of
    // limit_window and resets_at, across sessions. A reader counts those; the
    // rows keep who was refused and when, which the pair alone would lose.
    // usage_limit_snapshots. One row per limit that `/usage` listed; `ordinal`
    // is its place in that list. `percent` is REAL and may pass 100.
    // compactions. One row per compaction boundary. Dropped tokens are
    // tokens_before - tokens_after, so they are not stored beside the two.
    //
    // sessions.credential_kind: a closed set of three words. Never the
    // credential, nor any part of it. 'not_recorded' is also what every row
    // says until the re-read below reaches it.
    //
    // tool_calls.result_at: when the call's result was recorded. For a call
    // started in the background that is its acknowledgement, not the end of
    // the work.
    //
    // INDEXES. (session_id, ...) serves the session page and the ingest's own
    // read of what is stored; the instant alone serves a period across all
    // sessions. The tables keep their rowid, so an index entry carries a small
    // integer and not a second copy of the 36-character uuid: hook_runs is the
    // largest table here by row count.
    //
    // Not listed in migration 22's ingest_seq triggers, for the reason
    // tool_calls is not: the first boot after this migration re-reads the
    // whole corpus (checkpoint revision 12) to fill all of this. Retention has
    // no rule for these tables, so nothing in them expires.
    db.exec(`
      CREATE TABLE hook_runs (
        uuid        TEXT    NOT NULL PRIMARY KEY,
        session_id  TEXT    NOT NULL,
        agent_id    TEXT    NOT NULL,
        recorded_at TEXT    NOT NULL CHECK (recorded_at GLOB
          '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
        event       TEXT    CHECK (event IS NULL OR length(event) BETWEEN 1 AND 120),
        label       TEXT    CHECK (label IS NULL OR length(label) BETWEEN 1 AND 120),
        tool_use_id TEXT    CHECK (tool_use_id IS NULL OR length(tool_use_id) BETWEEN 1 AND 128),
        is_async    INTEGER NOT NULL CHECK (is_async IN (0, 1)),
        outcome     TEXT    CHECK (outcome IS NULL OR outcome IN ('success', 'error', 'cancelled')),
        timed_out   INTEGER CHECK (timed_out IS NULL OR timed_out IN (0, 1)),
        exit_code   INTEGER,
        duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0)
      );
      CREATE INDEX idx_hook_runs_session ON hook_runs (session_id, recorded_at);
      CREATE INDEX idx_hook_runs_recorded_at ON hook_runs (recorded_at);

      CREATE TABLE limit_refusals (
        uuid                    TEXT    NOT NULL PRIMARY KEY,
        session_id              TEXT    NOT NULL,
        agent_id                TEXT    NOT NULL,
        occurred_at             TEXT    NOT NULL CHECK (occurred_at GLOB
          '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
        limit_window            TEXT    CHECK (limit_window IS NULL OR length(limit_window) BETWEEN 1 AND 120),
        resets_at               TEXT    CHECK (resets_at IS NULL OR resets_at GLOB
          '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
        overage_status          TEXT    CHECK (overage_status IS NULL OR length(overage_status) BETWEEN 1 AND 120),
        overage_disabled_reason TEXT    CHECK (overage_disabled_reason IS NULL OR length(overage_disabled_reason) BETWEEN 1 AND 120),
        using_overage           INTEGER CHECK (using_overage IS NULL OR using_overage IN (0, 1))
      );
      CREATE INDEX idx_limit_refusals_session ON limit_refusals (session_id, occurred_at);
      CREATE INDEX idx_limit_refusals_occurred_at ON limit_refusals (occurred_at);

      CREATE TABLE usage_limit_snapshots (
        uuid        TEXT    NOT NULL,
        ordinal     INTEGER NOT NULL CHECK (ordinal >= 0),
        session_id  TEXT    NOT NULL,
        agent_id    TEXT    NOT NULL,
        recorded_at TEXT    NOT NULL CHECK (recorded_at GLOB
          '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
        limit_group TEXT    CHECK (limit_group IS NULL OR length(limit_group) BETWEEN 1 AND 120),
        limit_kind  TEXT    NOT NULL CHECK (length(limit_kind) BETWEEN 1 AND 120),
        percent     REAL    NOT NULL CHECK (percent >= 0),
        resets_at   TEXT    CHECK (resets_at IS NULL OR resets_at GLOB
          '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
        scope_model TEXT    CHECK (scope_model IS NULL OR length(scope_model) BETWEEN 1 AND 120),
        PRIMARY KEY (uuid, ordinal)
      );
      CREATE INDEX idx_usage_limit_snapshots_session ON usage_limit_snapshots (session_id, recorded_at);
      CREATE INDEX idx_usage_limit_snapshots_recorded_at ON usage_limit_snapshots (recorded_at);

      CREATE TABLE compactions (
        uuid          TEXT    NOT NULL PRIMARY KEY,
        session_id    TEXT    NOT NULL,
        agent_id      TEXT    NOT NULL,
        recorded_at   TEXT    NOT NULL CHECK (recorded_at GLOB
          '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
        trigger_word  TEXT    CHECK (trigger_word IS NULL OR length(trigger_word) BETWEEN 1 AND 120),
        tokens_before INTEGER CHECK (tokens_before IS NULL OR tokens_before >= 0),
        tokens_after  INTEGER CHECK (tokens_after IS NULL OR tokens_after >= 0),
        duration_ms   INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0)
      );
      CREATE INDEX idx_compactions_session ON compactions (session_id, recorded_at);
      CREATE INDEX idx_compactions_recorded_at ON compactions (recorded_at);

      ALTER TABLE sessions ADD COLUMN credential_kind TEXT NOT NULL DEFAULT 'not_recorded'
        CHECK (credential_kind IN ('subscription_login', 'api_key', 'not_recorded'));
      ALTER TABLE tool_calls ADD COLUMN result_at TEXT
        CHECK (result_at IS NULL OR result_at GLOB
          '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z');
    `);
  },
};
