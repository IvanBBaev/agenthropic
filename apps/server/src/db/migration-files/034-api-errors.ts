import type { Migration } from '../migrations';

export const migration: Migration = {
  id: 34,
  name: 'api-errors',
  up(db) {
    // WHY. 2026-12-22. "Was it me, or was it the API?" had no answer here.
    // Claude Code writes every failed API attempt into the transcript before
    // it retries (`type: 'system'`, `subtype: 'api_error'`), and the database
    // kept none of them: a session that spent an hour retrying an overloaded
    // API looked like an hour of work.
    //
    // ONE ROW PER FAILED ATTEMPT, keyed by the record's own `uuid` - its
    // identity in the transcript, so a re-read of the same line is the same
    // row and the write is an idempotent upsert. A request that failed three
    // times and then succeeded is three rows: the table counts attempts, not
    // requests, and the API says so.
    //
    // ENUMERATED FIELDS ONLY. The record also carries the error's message
    // text; it is never stored. What is stored:
    //   status          the HTTP status, when the API answered with one;
    //   connection_code the connection error word when it did not (a socket
    //                   code such as ECONNRESET), after the label storage
    //                   rule (ingest/label.ts): credential shapes masked, one
    //                   line, at most 120 code points;
    //   network_down    Claude Code's own `isNetworkDown` flag, 0/1;
    //   source          the retry source word, under the same label rule;
    //   retry_attempt, max_retries, retry_in_ms   the retry counters.
    // Each is NULL when the record did not carry it in the expected shape:
    // absent, never guessed.
    //
    // ATTRIBUTION is the usage ledger's (db/token-usage.ts): the transcript
    // the line sits in owns it, and a main-transcript record belongs to the
    // main agent, whose id is the session id - so `agent_id` is never NULL.
    // No foreign keys, as on `token_usage`: a row names a session and an
    // agent the same ingest transaction writes first.
    //
    // occurred_at is canonical (`YYYY-MM-DDTHH:mm:ss.sssZ`, the parser
    // canonicalizes it), so text order is time order and a time window is an
    // index range. The CHECK holds the spelling at the storage layer.
    //
    // Not listed in migration 22's ingest_seq trigger, for the reason
    // `sessions.title` is not: the first boot after this migration re-reads
    // the whole corpus (checkpoint revision 8) to fill the table, and stamping
    // every session then would report all of them as changed. Retention has no
    // rule for this table, so nothing in it expires.
    db.exec(`
      CREATE TABLE api_errors (
        uuid            TEXT    PRIMARY KEY,
        session_id      TEXT    NOT NULL,
        agent_id        TEXT    NOT NULL,
        occurred_at     TEXT    NOT NULL CHECK (occurred_at GLOB
          '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
        status          INTEGER CHECK (status IS NULL OR status BETWEEN 100 AND 599),
        connection_code TEXT    CHECK (connection_code IS NULL OR length(connection_code) BETWEEN 1 AND 120),
        network_down    INTEGER CHECK (network_down IS NULL OR network_down IN (0, 1)),
        source          TEXT    CHECK (source IS NULL OR length(source) BETWEEN 1 AND 120),
        retry_attempt   INTEGER CHECK (retry_attempt IS NULL OR retry_attempt >= 0),
        max_retries     INTEGER CHECK (max_retries IS NULL OR max_retries >= 0),
        retry_in_ms     INTEGER CHECK (retry_in_ms IS NULL OR retry_in_ms >= 0)
      ) WITHOUT ROWID;
      CREATE INDEX idx_api_errors_occurred_at ON api_errors (occurred_at);
      CREATE INDEX idx_api_errors_session ON api_errors (session_id, occurred_at);
    `);
  },
};
