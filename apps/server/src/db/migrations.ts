/**
 * WP-D3 - ordered, idempotent, in-code migration runner - plus the Phase-1
 * schema migrations (WP-D4..D8) and the pricing seed (WP-C1).
 *
 * Applied migration ids are recorded in `schema_version` together with a
 * content checksum; running the runner twice yields an identical schema and
 * applies nothing the second time, and a migration edited after being applied
 * fails the run loudly (see `migrationChecksum`).
 */
import { createHash } from 'node:crypto';
import type { SqliteDatabase } from './connection';
import { fileMigrations } from './migration-files/index';

export interface Migration {
  /** Strictly increasing, never reused, never reordered. */
  readonly id: number;
  readonly name: string;
  readonly up: (db: SqliteDatabase) => void;
}

/** The five priced token buckets (parser-spec section 5.4). */
const TOKEN_BUCKETS = ['input', 'output', 'cache_read', 'cache_write_5m', 'cache_write_1h'];
const BUCKET_CHECK = TOKEN_BUCKETS.map((b) => `'${b}'`).join(',');

/**
 * WP-C1 pricing seed, authored 2026-07-11, from parser-spec section 5.4.
 *
 * These are APPROXIMATE LIST prices - a mechanism proof for the cost engine,
 * NOT a billing source. Derived buckets per model: cache_read = 0.1 x input,
 * cache_write_5m = 1.25 x input, cache_write_1h = 2.0 x input.
 * '<synthetic>' is priced 0 for all buckets. The parser must halt loudly on
 * an unknown model id - never silently price it at 0.
 *
 * effective_from is the FLOOR from which these list prices apply, NOT the seed
 * authoring date. computeCostUsd resolves the latest rate with
 * effectiveFrom <= message timestamp and throws when none is effective; the
 * real corpus contains messages back to 2026-07-03 (~12.2k before the authoring
 * date), so a 2026-07-11 floor would halt every historical ingest. These are a
 * single flat mechanism-proof price applied across the whole observed window,
 * so the floor is set before the corpus. PROVISIONAL (WP-C1) - the price
 * NUMBERS are unchanged and still await ratification; only the coverage floor
 * moved so the engine can price historical data at all.
 *
 * FROZEN: these constants are covered by every migration's content checksum
 * (see `migrationChecksum`) because an in-place edit of exactly these values
 * is how migration 7 diverged from the operator database (review H-1). A
 * pricing change must ship as a NEW migration carrying its own inline data,
 * never by editing these.
 */
const PRICING_SEED_EFFECTIVE_FROM = '2026-01-01';
const PRICING_SEED: ReadonlyArray<{
  model: string;
  inputUsdPerMtok: number;
  outputUsdPerMtok: number;
}> = [
  // Keys are the EXACT `message.model` byte-strings emitted in the corpus
  // (verified 2026-07-13 against ~/.claude/projects: claude-opus-4-8 x4819,
  // claude-sonnet-5 x3286, claude-fable-5 x1849, claude-haiku-4-5-20251001 x2,
  // <synthetic> x17). computeCostUsd does a HARD exact-string lookup and halts
  // loudly on any id absent here - so a bare 'opus-4-8' key (no 'claude-'
  // prefix; haiku also carries a date suffix) would make every real ingest
  // halt. Do not "normalize" the id on the read side; add the exact string.
  { model: 'claude-opus-4-8', inputUsdPerMtok: 5, outputUsdPerMtok: 25 },
  // 3 / 15 is NOT the rate a current database holds: it was a scheduled price
  // that never took effect, and migration 20 rewrites these five floor rows to
  // the official 2 / 10. Left as-is here because this array is frozen (above).
  { model: 'claude-sonnet-5', inputUsdPerMtok: 3, outputUsdPerMtok: 15 },
  { model: 'claude-fable-5', inputUsdPerMtok: 10, outputUsdPerMtok: 50 },
  { model: 'claude-haiku-4-5-20251001', inputUsdPerMtok: 1, outputUsdPerMtok: 5 },
  { model: '<synthetic>', inputUsdPerMtok: 0, outputUsdPerMtok: 0 },
];

const inCodeMigrations: readonly Migration[] = [
  {
    id: 1,
    name: 'events-raw-append-only',
    up(db) {
      // WP-D4: the immutable raw-event substrate. Append-only is enforced in
      // the storage engine itself, not by adapter discipline.
      db.exec(`
        CREATE TABLE events_raw (
          id              INTEGER PRIMARY KEY,
          idempotency_key TEXT NOT NULL UNIQUE,
          source          TEXT NOT NULL CHECK (source IN ('hook','jsonl')),
          event_type      TEXT NOT NULL,
          payload         TEXT NOT NULL,
          received_at     TEXT NOT NULL
        );
        CREATE TRIGGER events_raw_no_update
        BEFORE UPDATE ON events_raw
        BEGIN
          SELECT RAISE(ABORT, 'events_raw is append-only');
        END;
        CREATE TRIGGER events_raw_no_delete
        BEFORE DELETE ON events_raw
        BEGIN
          SELECT RAISE(ABORT, 'events_raw is append-only');
        END;
      `);
    },
  },
  {
    id: 2,
    name: 'sessions',
    up(db) {
      // Keyed on session-uuid, never the project slug (parser-spec 6.2:
      // two same-slug concurrent sessions must stay two roots).
      db.exec(`
        CREATE TABLE sessions (
          id               TEXT PRIMARY KEY,
          project_slug     TEXT,
          started_at       TEXT,
          last_activity_at TEXT,
          status           TEXT
        );
      `);
    },
  },
  {
    id: 3,
    name: 'events',
    up(db) {
      // WP-D5: normalized event projection; every row points back at its
      // immutable raw source (FK enforced by the WP-D2 connection pragmas).
      db.exec(`
        CREATE TABLE events (
          id           INTEGER PRIMARY KEY,
          raw_event_id INTEGER NOT NULL REFERENCES events_raw(id),
          session_id   TEXT,
          agent_id     TEXT,
          event_type   TEXT,
          occurred_at  TEXT
        );
        CREATE INDEX idx_events_session_id ON events(session_id);
      `);
    },
  },
  {
    id: 4,
    name: 'agents-self-referential',
    up(db) {
      // WP-D6: agents are first-class queryable entities; the subagent tree
      // is a data fact via the self-referential parent_agent_id.
      // 'unknown' status is REQUIRED (open-decisions OPEN-2: the missing-Stop
      // watchdog assigns it).
      db.exec(`
        CREATE TABLE agents (
          id              TEXT PRIMARY KEY,
          session_id      TEXT NOT NULL REFERENCES sessions(id),
          type            TEXT CHECK (type IN ('main','subagent')),
          subagent_type   TEXT,
          status          TEXT CHECK (status IN ('working','waiting','completed','error','unknown')),
          parent_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
          first_seen_at   TEXT,
          last_seen_at    TEXT
        );
        CREATE INDEX idx_agents_parent_agent_id ON agents(parent_agent_id);
        CREATE INDEX idx_agents_session_id ON agents(session_id);
      `);
    },
  },
  {
    id: 5,
    name: 'orchestration-edges',
    up(db) {
      // WP-D7: the moat artifact - persisted, per-instance spawn edges
      // (never a render-time reconstruction). source enumerates the four
      // structural join paths of parser-spec section 4. instance/host_id are
      // NOT NULL by design for future fleet aggregation (DESIGN.md 2.4).
      // Insert path is INSERT OR IGNORE against the UNIQUE logical key.
      db.exec(`
        CREATE TABLE orchestration_edges (
          id              INTEGER PRIMARY KEY,
          session_id      TEXT NOT NULL,
          parent_agent_id TEXT NOT NULL,
          child_agent_id  TEXT NOT NULL,
          source          TEXT NOT NULL CHECK (source IN ('tool_use','directory','task_notification','queue_operation')),
          instance        TEXT NOT NULL,
          host_id         TEXT NOT NULL,
          created_at      TEXT,
          UNIQUE (session_id, parent_agent_id, child_agent_id)
        );
        CREATE INDEX idx_orchestration_edges_session_id ON orchestration_edges(session_id);
      `);
    },
  },
  {
    id: 6,
    name: 'token-usage',
    up(db) {
      // WP-D8: ground-truth token usage. UNIQUE(message_id, bucket) is the
      // N3 dedup guarantee at the storage level - one usage row per message
      // per bucket (parser-spec 5.2: naive row summation over-counts ~2.4x).
      // It is also the conflict target of the convergence upsert in
      // db/token-usage.ts, which corrects a mid-stream partial in place.
      // agent_id is nullable by design: the writer resolves a main-transcript
      // turn to the session id (the main agent's node id), so a NULL here means
      // a row whose owner genuinely could not be joined - surfaced as
      // `unattributed`, never hidden (parser-spec 5.1).
      db.exec(`
        CREATE TABLE token_usage (
          id                      INTEGER PRIMARY KEY,
          session_id              TEXT NOT NULL,
          agent_id                TEXT,
          message_id              TEXT NOT NULL,
          model                   TEXT NOT NULL,
          bucket                  TEXT NOT NULL CHECK (bucket IN (${BUCKET_CHECK})),
          tokens                  INTEGER NOT NULL,
          is_compaction_baseline  INTEGER NOT NULL DEFAULT 0,
          occurred_at             TEXT,
          UNIQUE (message_id, bucket)
        );
        CREATE INDEX idx_token_usage_session_id ON token_usage(session_id);
        CREATE INDEX idx_token_usage_agent_id ON token_usage(agent_id);
      `);
    },
  },
  {
    id: 7,
    name: 'model-pricing-with-seed',
    up(db) {
      // WP-C1: versioned bucket-and-model-aware pricing. The composite PK
      // lets multiple effective_from rows per (model, bucket) coexist.
      db.exec(`
        CREATE TABLE model_pricing (
          model          TEXT NOT NULL,
          bucket         TEXT NOT NULL CHECK (bucket IN (${BUCKET_CHECK})),
          usd_per_mtok   REAL NOT NULL,
          effective_from TEXT NOT NULL,
          PRIMARY KEY (model, bucket, effective_from)
        );
      `);
      const insert = db.prepare(
        'INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from) VALUES (?, ?, ?, ?)',
      );
      for (const { model, inputUsdPerMtok, outputUsdPerMtok } of PRICING_SEED) {
        const rates: Record<string, number> = {
          input: inputUsdPerMtok,
          output: outputUsdPerMtok,
          cache_read: inputUsdPerMtok * 0.1,
          cache_write_5m: inputUsdPerMtok * 1.25,
          cache_write_1h: inputUsdPerMtok * 2.0,
        };
        for (const bucket of TOKEN_BUCKETS) {
          insert.run(model, bucket, rates[bucket], PRICING_SEED_EFFECTIVE_FROM);
        }
      }
    },
  },
  {
    id: 8,
    name: 'token-usage-main-agent-attribution',
    up(db) {
      // Repairs databases written before db/token-usage.ts attributed
      // main-transcript turns at insert time: those rows carry agent_id NULL,
      // so the session root reported a permanent $0 while its spend showed up
      // as `unattributed`. This is the hard join the original schema comment
      // promised - session_id onto the main agent node that already exists in
      // `agents` - and it invents nothing: rows with no such node stay NULL and
      // stay visible as unattributed, and no token value is touched.
      //
      // A live corpus also self-heals without this (the next re-ingest of a
      // session rewrites its attribution); the migration covers the sessions
      // whose transcripts are no longer on disk to be re-read.
      db.exec(`
        UPDATE token_usage
           SET agent_id = session_id
         WHERE agent_id IS NULL
           AND EXISTS (
             SELECT 1 FROM agents a
             WHERE a.id = token_usage.session_id AND a.type = 'main'
           );
      `);
    },
  },
  {
    id: 9,
    name: 'ingest-checkpoints',
    up(db) {
      // WP-IN10 replay checkpoint: the persisted memory that lets a restart
      // skip the sessions whose bytes have not moved since the last run. Rows
      // are a CACHE of work already done, never a source of dashboard truth -
      // dropping the whole table costs one full replay and changes no result.
      //
      // `scope` is a sha-256 of the resolved corpus root, not the root itself:
      // an absolute path on this machine encodes the user's home directory, and
      // the same hygiene that makes `sanitizeFailureReason` strip paths out of
      // failure reports applies to anything the database persists. A different
      // corpus root is a different scope and therefore a full replay.
      //
      // `ingest_revision` is the code-side semantics stamp (see
      // REPLAY_CHECKPOINT_REVISION): bumping it invalidates every checkpoint at
      // once, which is how a parser / cost-engine / schema change forces the
      // corpus to be re-read instead of silently keeping stale projections.
      //
      // WITHOUT ROWID: every access is a point lookup or a scan on the primary
      // key, and there is no surrogate id worth storing.
      db.exec(`
        CREATE TABLE ingest_checkpoints (
          scope           TEXT NOT NULL,
          session_id      TEXT NOT NULL,
          fingerprint     TEXT NOT NULL,
          ingest_revision INTEGER NOT NULL,
          recorded_at     TEXT NOT NULL,
          PRIMARY KEY (scope, session_id)
        ) WITHOUT ROWID;
      `);
    },
  },
  {
    id: 10,
    name: 'retention-scan-indexes',
    up(db) {
      // WP-D10 retention: pruning selects by age, in id order, in bounded
      // batches (`MAX_ROWS_PER_RUN`). Without these the delete pass is a full
      // table scan of the two tables that grow without bound - exactly the
      // tables retention exists to bound - so the maintenance job gets slower
      // precisely as the database gets bigger.
      //
      // `(occurred_at, id)` and not `(occurred_at)` alone: the batch cursor is
      // (age, id), so the trailing id makes the scan a covering range read and
      // keeps the batch boundary stable across runs rather than depending on
      // whatever order the engine happens to return for equal timestamps.
      //
      // These are pure read-path accelerators. They change no result, only the
      // time it takes to reach it - a dropped index costs speed, never truth.
      db.exec(`
        CREATE INDEX idx_events_occurred_at_id ON events(occurred_at, id);
        CREATE INDEX idx_token_usage_occurred_at_id ON token_usage(occurred_at, id);
      `);
    },
  },
  {
    id: 11,
    name: 'model-pricing-seed-convergence',
    up(db) {
      // Corrective migration (review H-1). Migration 7's seed was edited IN
      // PLACE after the operator database had applied it: the original seed
      // wrote bare model keys ('opus-4-8', 'sonnet-5', 'fable-5', 'haiku-4-5')
      // with a '2026-07-11' floor, while the current 7 writes the corpus-exact
      // 'claude-'-prefixed keys (haiku date-suffixed) at '2026-01-01'. The
      // runner skips by recorded id, so a database that ran the ORIGINAL 7
      // kept the old rows - and under current code every real-model message
      // failed the PricingError halt gate. This migration converges both
      // histories: delete exactly the original seed's rows, then upsert the
      // canonical ones. On a database that ran the current 7 the delete
      // matches nothing and the upsert rewrites identical values - either
      // start state ends row-identical. Operator-authored rows (any other
      // model key or effective_from) are never touched.
      db.exec(`
        DELETE FROM model_pricing
        WHERE effective_from = '2026-07-11'
          AND model IN ('opus-4-8', 'sonnet-5', 'fable-5', 'haiku-4-5', '<synthetic>');
      `);
      const upsert = db.prepare(
        `INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (model, bucket, effective_from) DO UPDATE SET usd_per_mtok = excluded.usd_per_mtok`,
      );
      // Same derivation as migration 7, duplicated INSIDE this up() body on
      // purpose: the content checksum covers this function's source, and a
      // shared helper would let a rate-multiplier edit escape it.
      for (const { model, inputUsdPerMtok, outputUsdPerMtok } of PRICING_SEED) {
        const rates: Record<string, number> = {
          input: inputUsdPerMtok,
          output: outputUsdPerMtok,
          cache_read: inputUsdPerMtok * 0.1,
          cache_write_5m: inputUsdPerMtok * 1.25,
          cache_write_1h: inputUsdPerMtok * 2.0,
        };
        for (const bucket of TOKEN_BUCKETS) {
          upsert.run(model, bucket, rates[bucket], PRICING_SEED_EFFECTIVE_FROM);
        }
      }
    },
  },
  {
    id: 12,
    name: 'orchestration-edge-endpoint-indexes',
    up(db) {
      // Review M-5 (index half): the global-DAG edge query filters on
      // parent_agent_id AND child_agent_id, but migration 5 indexed only
      // session_id - so every DAG page full-scanned the edge table. Pure
      // read-path accelerators, same contract as migration 10: a dropped
      // index costs speed, never truth.
      db.exec(`
        CREATE INDEX idx_orchestration_edges_parent_agent_id ON orchestration_edges(parent_agent_id);
        CREATE INDEX idx_orchestration_edges_child_agent_id ON orchestration_edges(child_agent_id);
      `);
    },
  },
  {
    id: 13,
    name: 'orchestration-edges-legacy-explore-source',
    up(db) {
      // Parser gate #7: pre-2.1.71 bare-`Explore` sidecars join via a
      // name-based heuristic, and the parser emits that edge with the
      // DISTINCT source 'legacy_explore' (never disguised as 'tool_use' -
      // provenance honesty is the design rule the CHECK exists to defend).
      // Migration 5's CHECK enumerates only the four structural paths, so
      // ingesting such a session would abort on the constraint and the whole
      // legacy DAG would silently stay frozen. SQLite cannot ALTER a CHECK:
      // rebuild the table, copy every row byte-for-byte, and recreate the
      // three indexes (migrations 5 and 12) that DROP TABLE takes with it.
      db.exec(`
        CREATE TABLE orchestration_edges_new (
          id              INTEGER PRIMARY KEY,
          session_id      TEXT NOT NULL,
          parent_agent_id TEXT NOT NULL,
          child_agent_id  TEXT NOT NULL,
          source          TEXT NOT NULL CHECK (source IN ('tool_use','directory','task_notification','queue_operation','legacy_explore')),
          instance        TEXT NOT NULL,
          host_id         TEXT NOT NULL,
          created_at      TEXT,
          UNIQUE (session_id, parent_agent_id, child_agent_id)
        );
        INSERT INTO orchestration_edges_new
          (id, session_id, parent_agent_id, child_agent_id, source, instance, host_id, created_at)
          SELECT id, session_id, parent_agent_id, child_agent_id, source, instance, host_id, created_at
            FROM orchestration_edges;
        DROP TABLE orchestration_edges;
        ALTER TABLE orchestration_edges_new RENAME TO orchestration_edges;
        CREATE INDEX idx_orchestration_edges_session_id ON orchestration_edges(session_id);
        CREATE INDEX idx_orchestration_edges_parent_agent_id ON orchestration_edges(parent_agent_id);
        CREATE INDEX idx_orchestration_edges_child_agent_id ON orchestration_edges(child_agent_id);
      `);
    },
  },
  {
    id: 14,
    name: 'model-pricing-canonical-effective-from',
    up(db) {
      // Review M-21 (production half). Dated-price resolution exists twice:
      // core's `computeCostUsd` compares instants in epoch milliseconds, the
      // API's priced CTE compares `effective_from <= occurred_at` as
      // BINARY-collated TEXT and orders candidates by `effective_from DESC`,
      // also as text. Ingest approves dollars with the first resolver, the
      // dashboard presents dollars with the second - and they agree only while
      // the stored text sorts chronologically.
      //
      // It did not. Migration 7 seeds the bare-date form ('2026-01-01'), an
      // operator seeding rates through the sqlite3 CLI writes whatever they
      // type, and nothing rejected either. With mixed spellings of the same
      // instant in the table, the text comparison picks a DIFFERENT row than
      // core does: at a rate change whose new row reads '2026-06-01T00:00:00Z'
      // and whose usage timestamp reads '2026-06-01T00:00:00.000Z' (the form
      // Claude Code JSONL actually writes), 'Z' sorts above '.', the new rate
      // is rejected as not-yet-effective, and the API silently bills the OLD
      // rate - dollars the halt gate never approved, flagged by nothing.
      //
      // The fix is at the source: one canonical spelling,
      // `YYYY-MM-DDTHH:mm:ss.sssZ` (see db/pricing.ts for why that form and no
      // other), made true of every row already stored AND of every row written
      // from here on. The SQL string comparison then holds because the data
      // cannot spell an instant any other way - not because the seed happened
      // to pick a prefix-safe form.
      //
      // Step 1 - rewrite what is already there. Done in JS, not SQL, so an
      // unparseable value can HALT with the offending row named instead of
      // being coerced by SQLite's much laxer date parser (which would read a
      // zone-less '2026-03-01T00:00:00' as UTC where ECMAScript reads it as
      // local time, and a bare '2026' as a Julian day number). Guessing a
      // pricing date silently is the failure class this project refuses.
      interface StoredRate {
        readonly model: string;
        readonly bucket: string;
        readonly usd_per_mtok: number;
        readonly effective_from: string;
      }
      // Duplicated from db/pricing.ts on purpose: the checksum covers only this
      // function's own source, so a migration that leaned on a shared helper
      // would silently change meaning when the helper changed (the convention
      // migration 11 documents).
      const acceptedInput =
        /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{3})?(Z|[+-]([01]\d|2[0-3]):[0-5]\d))?$/;
      const stored = db
        .prepare('SELECT model, bucket, usd_per_mtok, effective_from FROM model_pricing')
        .all() as StoredRate[];
      const canonical = new Map<string, StoredRate>();
      for (const row of stored) {
        // The second test catches a day the pattern allows but the calendar
        // does not ('2026-02-30'), which both parsers would otherwise roll
        // silently into the next month.
        const datePart = row.effective_from.slice(0, 10);
        const dateRoundTrip = new Date(`${datePart}T00:00:00.000Z`);
        const isRealDate =
          !Number.isNaN(dateRoundTrip.getTime()) &&
          dateRoundTrip.toISOString().slice(0, 10) === datePart;
        const epochMs =
          acceptedInput.test(row.effective_from) && isRealDate
            ? Date.parse(row.effective_from)
            : Number.NaN;
        if (Number.isNaN(epochMs)) {
          throw new Error(
            `Migration 14: model_pricing row (model=${row.model}, bucket=${row.bucket}) ` +
              `carries effective_from ${JSON.stringify(row.effective_from)}, which is not an ` +
              'unambiguous instant. A pricing date is never guessed and never dropped - fix ' +
              'the row by hand (bare UTC date, or a zoned ISO-8601 timestamp) and re-run.',
          );
        }
        const effectiveFrom = new Date(epochMs).toISOString();
        const key = `${row.model}\u0000${row.bucket}\u0000${effectiveFrom}`;
        const existing = canonical.get(key);
        if (existing !== undefined && existing.usd_per_mtok !== row.usd_per_mtok) {
          // Two spellings of ONE instant carrying two different rates: which
          // one was ever in force is unknowable from here, and picking either
          // would invent dollars. Halt and let a human decide.
          throw new Error(
            `Migration 14: model_pricing holds conflicting rates for (model=${row.model}, ` +
              `bucket=${row.bucket}) at ${effectiveFrom} - ${String(existing.usd_per_mtok)} and ` +
              `${String(row.usd_per_mtok)} USD/Mtok written under different spellings of the same ` +
              'instant. Delete the wrong row by hand and re-run; this migration will not choose.',
          );
        }
        // Same instant, same rate, two spellings: collapsing them changes no
        // dollar, and the composite primary key cannot hold both afterwards.
        canonical.set(key, { ...row, effective_from: effectiveFrom });
      }
      db.exec('DELETE FROM model_pricing');
      const reinsert = db.prepare(
        'INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from) VALUES (?, ?, ?, ?)',
      );
      for (const row of canonical.values()) {
        reinsert.run(row.model, row.bucket, row.usd_per_mtok, row.effective_from);
      }
      // Step 2 - make a non-canonical value unstorable from here on.
      //
      // Two guard triggers reject any spelling that does not denote one
      // unambiguous instant (the GLOB whitelist mirrors
      // ACCEPTED_EFFECTIVE_FROM_INPUT in db/pricing.ts). The three conditions
      // after it close the gaps SQLite's lenient date parser leaves in a
      // pure shape check: `strftime(...) IS NULL` rejects digits that are not
      // a date at all ('2026-13-45'); re-deriving the date part from itself
      // rejects a day the calendar does not have ('2026-02-30', which SQLite
      // would roll into March 2 and price from a day nobody wrote); and the
      // hour bound rejects 'T24:00:00', the one accepted-looking spelling on
      // which the two canonicalizers disagree (ECMAScript rolls it into the
      // next midnight, SQLite prints the hour back as '24'). Two canonicalizing
      // triggers then rewrite every accepted spelling into the canonical form,
      // so after any successful write the column holds the canonical form or
      // the write aborted - the same guarantee a CHECK constraint gives,
      // reached the one way SQLite allows it to coexist with write-time
      // normalization (a BEFORE trigger cannot modify NEW, and a CHECK is
      // evaluated before any AFTER trigger could normalize, so a CHECK could
      // only REJECT the operator's hand-typed '2026-09-01' - and this is the
      // one table with a documented cross-connection write path, the operator
      // seeding rates via the sqlite3 CLI while the server runs).
      //
      // The AFTER triggers are recursion-safe both ways: `recursive_triggers`
      // is off by default, and their WHEN clause is false for the canonical
      // value they write, so they cannot re-fire even if it is turned on.
      // A rewrite that collides with an existing row for the same instant
      // fails the primary key loudly - correct: that is a duplicate rate.
      db.exec(`
        CREATE TRIGGER model_pricing_effective_from_guard_insert
        BEFORE INSERT ON model_pricing
        WHEN NOT (
             NEW.effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
          OR NEW.effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]Z'
          OR NEW.effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'
          OR NEW.effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9][+-][0-9][0-9]:[0-9][0-9]'
          OR NEW.effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9][+-][0-9][0-9]:[0-9][0-9]'
        )
          OR strftime('%Y-%m-%dT%H:%M:%fZ', NEW.effective_from) IS NULL
          OR substr(NEW.effective_from, 1, 10)
             IS NOT strftime('%Y-%m-%d', substr(NEW.effective_from, 1, 10))
          OR substr(NEW.effective_from, 12, 2) > '23'
        BEGIN
          SELECT RAISE(ABORT, 'model_pricing.effective_from must be a bare UTC date or a zoned ISO-8601 instant');
        END;

        CREATE TRIGGER model_pricing_effective_from_guard_update
        BEFORE UPDATE OF effective_from ON model_pricing
        WHEN NOT (
             NEW.effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
          OR NEW.effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]Z'
          OR NEW.effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'
          OR NEW.effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9][+-][0-9][0-9]:[0-9][0-9]'
          OR NEW.effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9][+-][0-9][0-9]:[0-9][0-9]'
        )
          OR strftime('%Y-%m-%dT%H:%M:%fZ', NEW.effective_from) IS NULL
          OR substr(NEW.effective_from, 1, 10)
             IS NOT strftime('%Y-%m-%d', substr(NEW.effective_from, 1, 10))
          OR substr(NEW.effective_from, 12, 2) > '23'
        BEGIN
          SELECT RAISE(ABORT, 'model_pricing.effective_from must be a bare UTC date or a zoned ISO-8601 instant');
        END;

        CREATE TRIGGER model_pricing_effective_from_canonical_insert
        AFTER INSERT ON model_pricing
        WHEN NEW.effective_from <> strftime('%Y-%m-%dT%H:%M:%fZ', NEW.effective_from)
        BEGIN
          UPDATE model_pricing
             SET effective_from = strftime('%Y-%m-%dT%H:%M:%fZ', NEW.effective_from)
           WHERE model = NEW.model
             AND bucket = NEW.bucket
             AND effective_from = NEW.effective_from;
        END;

        CREATE TRIGGER model_pricing_effective_from_canonical_update
        AFTER UPDATE OF effective_from ON model_pricing
        WHEN NEW.effective_from <> strftime('%Y-%m-%dT%H:%M:%fZ', NEW.effective_from)
        BEGIN
          UPDATE model_pricing
             SET effective_from = strftime('%Y-%m-%dT%H:%M:%fZ', NEW.effective_from)
           WHERE model = NEW.model
             AND bucket = NEW.bucket
             AND effective_from = NEW.effective_from;
        END;
      `);
    },
  },
  {
    id: 15,
    name: 'token-usage-canonical-occurred-at',
    up(db) {
      // Review M-21 (surviving half). Migration 14 canonicalized ONE operand of
      // the dated-rate comparison. The comparison has two:
      //
      //   mp.effective_from <= tu.occurred_at        -- BINARY-collated TEXT
      //
      // Canonicalizing only the left-hand side fixes only the spellings the
      // OPERATOR types. `token_usage.occurred_at` was still written verbatim
      // from the JSONL, so a timestamp carrying a UTC offset sorted in a place
      // unrelated to its position on the clock: '2026-02-28T20:00:00-05:00' is
      // one hour AFTER '2026-03-01T00:00:00.000Z', but as text it sorts BELOW
      // it, so the CTE's `ORDER BY effective_from DESC LIMIT 1` found no
      // effective rate at all and reported the tokens as UNPRICED - while
      // core's epoch-millisecond resolver priced the very same row at the very
      // same rate the halt gate approved. test/rate-resolver-parity.test.ts
      // pinned that as `offset-form-occurred-at`; this migration is what
      // graduates it.
      //
      // Step 1 - rewrite what is already stored. In JS, not SQL, for the reason
      // migration 14 gives: an unparseable value HALTS naming the offending row
      // instead of being coerced by SQLite's much laxer date parser. A usage
      // timestamp is never guessed, and - unlike a pricing date - it is never
      // dropped to NULL either, because `occurred_at IS NULL` makes a row
      // permanently unpriceable AND invisible to retention's expiry window.
      //
      // Migration 14 also halts on a COLLISION (two spellings of one instant
      // carrying two different rates), because `effective_from` is part of
      // model_pricing's primary key. There is no counterpart here and none is
      // written: `occurred_at` participates in NO uniqueness constraint -
      // token_usage's only one is UNIQUE(message_id, bucket), which this
      // rewrite does not touch - so canonicalizing two rows onto the same
      // instant is simply two rows at the same instant, which the table has
      // always allowed. A collision branch would be unreachable code asserting
      // a constraint that does not exist.
      interface StoredOccurrence {
        readonly id: number;
        readonly occurred_at: string;
      }
      // Duplicated from db/token-usage.ts on purpose: the checksum covers only
      // this function's own source, so a migration that leaned on a shared
      // helper would silently change meaning when the helper changed (the
      // convention migration 11 documents and migration 14 follows).
      const acceptedInput =
        /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{3})?(Z|[+-]([01]\d|2[0-3]):[0-5]\d))?$/;
      const stored = db
        .prepare('SELECT id, occurred_at FROM token_usage WHERE occurred_at IS NOT NULL')
        .all() as StoredOccurrence[];
      const rewrite = db.prepare('UPDATE token_usage SET occurred_at = ? WHERE id = ?');
      for (const row of stored) {
        // The second test catches a day the pattern allows but the calendar
        // does not ('2026-02-30'), which both parsers would otherwise roll
        // silently into the next month - filing the spend under a day nothing
        // happened on and expiring it from retention on the wrong date.
        const datePart = row.occurred_at.slice(0, 10);
        const dateRoundTrip = new Date(`${datePart}T00:00:00.000Z`);
        const isRealDate =
          !Number.isNaN(dateRoundTrip.getTime()) &&
          dateRoundTrip.toISOString().slice(0, 10) === datePart;
        const epochMs =
          acceptedInput.test(row.occurred_at) && isRealDate
            ? Date.parse(row.occurred_at)
            : Number.NaN;
        if (Number.isNaN(epochMs)) {
          throw new Error(
            `Migration 15: token_usage row (id=${String(row.id)}) carries occurred_at ` +
              `${JSON.stringify(row.occurred_at)}, which is not an unambiguous instant. A usage ` +
              'timestamp is never guessed and never dropped - fix the row by hand (bare UTC ' +
              'date, or a zoned ISO-8601 timestamp) and re-run.',
          );
        }
        const canonical = new Date(epochMs).toISOString();
        if (canonical !== row.occurred_at) {
          rewrite.run(canonical, row.id);
        }
      }
      // Step 2 - make a non-canonical value unstorable from here on.
      //
      // WHY TRIGGERS ARE WARRANTED HERE, and not only the JS canonicalizer that
      // db/token-usage.ts now applies before binding:
      //
      //  - The JS path guards ONE writer. `token_usage` is also written by raw
      //    SQL from fixtures and benchmarks, and the operator has the same
      //    sqlite3-CLI access to it that motivated migration 14's triggers.
      //    Migration 14 established the invariant that the DATA cannot spell an
      //    instant two ways; an invariant enforced only in one module is not an
      //    invariant, it is a convention.
      //  - The parity test that pins this defect seeds `token_usage` through
      //    raw SQL precisely so that it tests STORAGE, not one writer. A
      //    JS-only fix would leave it failing and would deserve to.
      //  - The alternative - a reject-only guard with no rewrite - was
      //    considered and rejected: it would abort every existing raw-SQL
      //    writer that spells a timestamp at second precision ('...T10:00:05Z'),
      //    which is a legal, unambiguous instant. Rejecting an unambiguous
      //    value teaches nothing; normalizing it removes the failure mode.
      //
      // The shape is migration 14's, for migration 14's reason: a CHECK
      // constraint cannot express this, because a BEFORE trigger cannot modify
      // NEW and a CHECK is evaluated before any AFTER trigger could normalize -
      // so a CHECK could only REJECT. Hence a BEFORE guard that rejects what no
      // canonicalizer could resolve, plus an AFTER trigger that rewrites
      // everything that survives it. The one difference from migration 14 is
      // NULL: `occurred_at` is nullable by design (a JSONL line without a
      // timestamp is stored honestly rather than given an invented one), so
      // both pairs are explicitly NULL-tolerant.
      //
      // The AFTER triggers are recursion-safe both ways: `recursive_triggers`
      // is off by default, and their WHEN clause is false for the canonical
      // value they themselves write, so they cannot re-fire even if it is
      // turned on. The rewrite targets `id = NEW.id` - token_usage's INTEGER
      // PRIMARY KEY - so it can never touch a second row.
      const shapeGuard = (column: string): string => `
             ${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
          OR ${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]Z'
          OR ${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'
          OR ${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9][+-][0-9][0-9]:[0-9][0-9]'
          OR ${column} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9][+-][0-9][0-9]:[0-9][0-9]'`;
      // `strftime(...) IS NULL` rejects digits that are not a date at all
      // ('2026-13-45'); re-deriving the date part from itself rejects a day the
      // calendar does not have; the hour bound rejects 'T24:00:00', the one
      // accepted-looking spelling on which the two canonicalizers disagree
      // (ECMAScript rolls it into the next midnight, SQLite prints '24' back).
      const rejects = (column: string): string => `
        NEW.occurred_at IS NOT NULL AND (
          NOT (${shapeGuard(column)}
          )
          OR strftime('%Y-%m-%dT%H:%M:%fZ', ${column}) IS NULL
          OR substr(${column}, 1, 10) IS NOT strftime('%Y-%m-%d', substr(${column}, 1, 10))
          OR substr(${column}, 12, 2) > '23'
        )`;
      const abort =
        "SELECT RAISE(ABORT, 'token_usage.occurred_at must be NULL, a bare UTC date, or a zoned ISO-8601 instant');";
      const canonicalize = `
        UPDATE token_usage
           SET occurred_at = strftime('%Y-%m-%dT%H:%M:%fZ', NEW.occurred_at)
         WHERE id = NEW.id;`;
      const notCanonical = `
        NEW.occurred_at IS NOT NULL
        AND NEW.occurred_at <> strftime('%Y-%m-%dT%H:%M:%fZ', NEW.occurred_at)`;
      db.exec(`
        CREATE TRIGGER token_usage_occurred_at_guard_insert
        BEFORE INSERT ON token_usage
        WHEN ${rejects('NEW.occurred_at')}
        BEGIN
          ${abort}
        END;

        CREATE TRIGGER token_usage_occurred_at_guard_update
        BEFORE UPDATE OF occurred_at ON token_usage
        WHEN ${rejects('NEW.occurred_at')}
        BEGIN
          ${abort}
        END;

        CREATE TRIGGER token_usage_occurred_at_canonical_insert
        AFTER INSERT ON token_usage
        WHEN ${notCanonical}
        BEGIN
          ${canonicalize}
        END;

        CREATE TRIGGER token_usage_occurred_at_canonical_update
        AFTER UPDATE OF occurred_at ON token_usage
        WHEN ${notCanonical}
        BEGIN
          ${canonicalize}
        END;
      `);
    },
  },
  {
    id: 16,
    name: 'token-usage-rollup',
    up(db) {
      // Review M-19 (write side). `getCostSummary` prices and groups ALL of
      // `token_usage` on every cold read, and `token_usage` is the one table
      // whose retention is deliberately refused - cost history IS the product -
      // so it grows with corpus age forever. The one-entry memo in
      // api/queries.ts widened the hit window; it did not bound the read, and
      // its own comment says so.
      //
      // This migration installs the persisted rollup that does bound it,
      // maintained incrementally by the write path. It installs a SHADOW
      // table: no reader is switched onto it HERE, and this migration takes no
      // position on whether one should be. The cutover is a separate change,
      // and it must not happen until an equivalence suite exists and is green
      // - one that compares this table against a direct grouped scan of
      // `token_usage` after every mutation shape - because the whole value of
      // this table is that it equals that scan.
      //
      // STATUS, so this paragraph is not read as current truth about the rest
      // of the tree (both statements below were checked against the files
      // named, not inferred):
      //
      //  - The equivalence suite now EXISTS and is green. Three test files
      //    assert this table directly and a fourth covers the read side; all
      //    four are named at the seeding step below.
      //  - A reader HAS since been switched onto it: `getCostSummary` in
      //    api/queries.ts selects FROM `token_usage_rollup` instead of
      //    scanning `token_usage`. That cutover was not made by this migration
      //    and is NOT ratified by it. It remains an open owner decision, and
      //    is recorded here only so a reader of this file is not misled into
      //    believing the table is still unread.
      //
      // THE GRAIN, and why the review's own wording is wrong.
      //
      // The review asks for (session, model, day). That grain is unsound, in
      // two independent ways:
      //
      //  1. The rate is keyed by (model, BUCKET). Input and output tokens of
      //     one model carry different prices, so a (session, model, day) row
      //     cannot be repriced from tokens at all.
      //  2. Even with the bucket carried, a `model_pricing.effective_from` that
      //     falls MID-DAY splits one (session, model, bucket, day) group across
      //     two rates. 1000 tokens at $1/Mtok plus 1000 tokens at $9/Mtok is
      //     not 2000 tokens at either rate, and no arithmetic on the stored
      //     total recovers the split. The rollup would be quietly wrong exactly
      //     on the days a price changed - the days an operator looks at.
      //
      // So the key pins the RESOLVED PRICING ROW, not merely the day:
      //
      //     (session_id, model, bucket, day, rate_effective_from)
      //
      // and what is stored is TOKENS, never dollars. A dollar figure would
      // outlive the rate that produced it: correcting a mistyped `usd_per_mtok`
      // in place would leave every rolled-up dollar stale with nothing able to
      // detect it. With tokens plus the resolved `effective_from`, the same
      // dated rate that prices a raw row prices a rollup row, and an in-place
      // rate correction needs no recompute at all - it changes the multiplier,
      // not the grouping.
      //
      // `row_count` is carried alongside `tokens` because a group of purely
      // ZERO-token rows is a real group: this writer fans every message out to
      // all five buckets, zero-token ones included, and a direct scan therefore
      // produces a row for them. A rollup row is deleted when its `row_count`
      // falls to 0 - NEVER when its `tokens` falls to 0, which would silently
      // drop those groups and make the equivalence proof fail.
      //
      // Both key columns that can be absent are given a total, non-NULL
      // encoding rather than NULL: `day` is 'unknown' when `occurred_at IS
      // NULL' (the same sentinel getCostSummary already uses), and
      // `rate_effective_from` is '' when no rate resolves. This is not
      // cosmetic - SQLite treats NULLs as DISTINCT in a uniqueness constraint,
      // so a NULL key column would make ON CONFLICT never match and the table
      // would accumulate one un-mergeable row per event. '' cannot collide with
      // a real value: migration 14's guard trigger makes '' unstorable in
      // `model_pricing.effective_from`.
      //
      // WITHOUT ROWID: the table IS its primary key, so there is no rowid to
      // record insertion order. That keeps the file byte-identical under the
      // double-replay proof regardless of the order in which groups first
      // appeared.
      db.exec(`
        CREATE TABLE token_usage_rollup (
          session_id          TEXT    NOT NULL,
          model               TEXT    NOT NULL,
          bucket              TEXT    NOT NULL,
          day                 TEXT    NOT NULL,
          rate_effective_from TEXT    NOT NULL,
          tokens              INTEGER NOT NULL,
          row_count           INTEGER NOT NULL,
          PRIMARY KEY (session_id, model, bucket, day, rate_effective_from)
        ) WITHOUT ROWID;

        CREATE INDEX idx_token_usage_rollup_model_bucket
          ON token_usage_rollup(model, bucket);
      `);

      // Every key expression below wraps BOTH timestamps in
      // strftime('%Y-%m-%dT%H:%M:%fZ', ...). Migrations 14 and 15 already
      // guarantee the stored text is canonical, so this looks redundant - it is
      // not, and it is what makes these triggers safe.
      //
      // SQLite does not define the firing order of several triggers on one
      // event, and migration 15's canonicalizing AFTER INSERT trigger sits on
      // the same event as the rollup's. If the rollup fired FIRST it would see
      // `NEW.occurred_at` still in its raw spelling. Deriving the key through
      // the canonicalizing function makes the key identical under either order,
      // so nothing here depends on an order SQLite never promised. (It also
      // survives the nested fire: migration 15's rewrite triggers the rollup's
      // AFTER UPDATE, whose OLD and NEW canonicalize to the SAME key, so the
      // subtract and the add cancel exactly.)
      const canon = (expr: string): string => `strftime('%Y-%m-%dT%H:%M:%fZ', ${expr})`;
      // The COALESCE fallback covers the one value canonicalization cannot
      // produce: a non-NULL timestamp that is not a date at all. Migration 15's
      // guard makes that unstorable through SQL, so it is unreachable in a live
      // database - but a rollup key expression that could evaluate to NULL
      // would violate this table's NOT NULL columns and turn unreachable
      // corruption into an abort, and falling back to the raw text is what
      // makes the rollup agree with a direct scan even there.
      const at = (ref: string): string =>
        `COALESCE(${canon(`${ref}.occurred_at`)}, ${ref}.occurred_at)`;
      const dayOf = (ref: string): string =>
        `CASE WHEN ${ref}.occurred_at IS NULL THEN 'unknown'
              ELSE substr(${at(ref)}, 1, 10) END`;
      // The same dated-rate resolution the priced CTE performs, reduced to the
      // winning row's `effective_from`. '' means "no rate was in force" - the
      // rollup's encoding of the CTE's NULL rate, i.e. unpriced tokens.
      const rateOf = (ref: string): string =>
        `COALESCE((
           SELECT ${canon('mp.effective_from')}
             FROM model_pricing mp
            WHERE mp.model = ${ref}.model
              AND mp.bucket = ${ref}.bucket
              AND ${ref}.occurred_at IS NOT NULL
              AND ${canon('mp.effective_from')} <= ${at(ref)}
            ORDER BY ${canon('mp.effective_from')} DESC
            LIMIT 1
         ), '')`;
      const KEY = 'session_id, model, bucket, day, rate_effective_from';
      // One signed upsert serves both directions. The subtract arm MUST be an
      // upsert too, not a bare `UPDATE ... SET tokens = tokens - OLD.tokens`:
      // the target row is not guaranteed to exist when the subtract runs (see
      // the nested-fire note above), and a plain UPDATE would silently no-op
      // and leave the add uncancelled - a double count that nothing would
      // report.
      const delta = (ref: string, sign: string): string => `
          INSERT INTO token_usage_rollup (${KEY}, tokens, row_count)
          VALUES (
            ${ref}.session_id, ${ref}.model, ${ref}.bucket,
            ${dayOf(ref)}, ${rateOf(ref)}, ${sign}${ref}.tokens, ${sign}1
          )
          ON CONFLICT (${KEY}) DO UPDATE SET
            tokens    = token_usage_rollup.tokens + excluded.tokens,
            row_count = token_usage_rollup.row_count + excluded.row_count;`;
      // Runs LAST in every body that subtracts, so a group that momentarily
      // reaches 0 between a subtract and its matching add is not dropped. Keyed
      // exactly, so it is a primary-key lookup and can never reach another
      // group.
      const prune = (ref: string): string => `
          DELETE FROM token_usage_rollup
           WHERE session_id = ${ref}.session_id
             AND model = ${ref}.model
             AND bucket = ${ref}.bucket
             AND day = ${dayOf(ref)}
             AND rate_effective_from = ${rateOf(ref)}
             AND row_count = 0;`;

      // Step 1 - seed the table from what is already stored. This is the same
      // expression set the triggers use, phrased as one grouped scan; that the
      // two agree is the property an equivalence suite has to assert after
      // every mutation.
      //
      // That suite now EXISTS, so the "asserted by nothing" wording this
      // paragraph used to carry is no longer true. Three test files assert this
      // table: db-token-usage-rollup-equivalence.test.ts (rollup versus a direct
      // grouped scan of `token_usage`, after every mutation shape),
      // db-token-usage-rollup-seed.test.ts (this scan specifically, against a
      // database that already held a ledger - the only path a real upgrade
      // takes) and db-token-usage-rollup-trigger-order.test.ts (both firing
      // orders). api-cost-summary-equivalence.test.ts covers the read side.
      //
      // The shadow-table paragraph at the top of this migration now carries
      // that status, and the reader cutover with it. Neither paragraph
      // ratifies that cutover: switching `getCostSummary` onto this table was
      // done outside this file and remains an open owner decision.
      db.exec(`
        INSERT INTO token_usage_rollup (${KEY}, tokens, row_count)
        SELECT tu.session_id, tu.model, tu.bucket, ${dayOf('tu')}, ${rateOf('tu')},
               SUM(tu.tokens), COUNT(*)
          FROM token_usage tu
         GROUP BY 1, 2, 3, 4, 5;
      `);

      // Step 2 - keep it exact on every ledger mutation.
      //
      // DELETE matters as much as INSERT: retention/prune.ts deletes expired
      // `token_usage` rows, and an unmaintained rollup would keep reporting
      // spend that no longer exists. The AFTER DELETE trigger applies the exact
      // inverse of the delta the INSERT applied, so retention needs no change
      // and cannot forget. SQLite disables its truncate optimization on a table
      // that has DELETE triggers, so even an unqualified `DELETE FROM
      // token_usage` fires per row rather than skipping them.
      db.exec(`
        CREATE TRIGGER token_usage_rollup_usage_insert
        AFTER INSERT ON token_usage
        BEGIN
          ${delta('NEW', '')}
        END;

        CREATE TRIGGER token_usage_rollup_usage_update
        AFTER UPDATE ON token_usage
        BEGIN
          ${delta('OLD', '-')}
          ${delta('NEW', '')}
          ${prune('OLD')}
        END;

        CREATE TRIGGER token_usage_rollup_usage_delete
        AFTER DELETE ON token_usage
        BEGIN
          ${delta('OLD', '-')}
          ${prune('OLD')}
        END;
      `);

      // Step 3 - a pricing change RETROACTIVELY changes the correct answer.
      //
      // Inserting a rate whose `effective_from` falls in the middle of a day
      // that is already rolled up splits an existing group in two; deleting a
      // rate merges two back into one. The rollup key names the resolved
      // pricing row, so the affected rows are exactly the (model, bucket) slice
      // the changed pricing row belongs to.
      //
      // OF THE TWO OPTIONS - detect the change and recompute, or key the rollup
      // so a stale row is DETECTABLE at read time - this takes the first.
      // Detection-only was rejected because it moves the cost of correctness
      // onto every reader forever (each read must revalidate) and leaves a
      // window in which the table is knowingly wrong; the whole point of the
      // table is that a reader may trust it without checking.
      //
      // The recompute is a FULL REBUILD of the slice, not a delta, and that is
      // deliberate: a full rebuild is IDEMPOTENT, so it is immune to the same
      // unspecified trigger-order problem as above. Migration 14's
      // canonicalizing trigger lives on this very table, and these triggers may
      // fire before or after it - but a rebuild that reads current pricing
      // produces the same result whenever it runs, and migration 14's rewrite
      // fires this pair again on its way out.
      //
      // The UPDATE trigger is scoped `OF model, bucket, effective_from`: those
      // are the only columns that can move a rollup key. A `usd_per_mtok`
      // correction changes the multiplier applied at read time, not the
      // grouping, so `upsertPricingRate`'s in-place rate update costs nothing.
      //
      // Cost note: the rebuild scans `token_usage` filtered by (model, bucket),
      // which has no covering index. Adding one was considered and declined -
      // it would tax every ingest write to speed up an operation that happens
      // when a human changes a price. That trade is the right way round.
      const recompute = (ref: string): string => `
          DELETE FROM token_usage_rollup
           WHERE model = ${ref}.model AND bucket = ${ref}.bucket;
          INSERT INTO token_usage_rollup (${KEY}, tokens, row_count)
          SELECT tu.session_id, tu.model, tu.bucket, ${dayOf('tu')}, ${rateOf('tu')},
                 SUM(tu.tokens), COUNT(*)
            FROM token_usage tu
           WHERE tu.model = ${ref}.model AND tu.bucket = ${ref}.bucket
           GROUP BY 1, 2, 3, 4, 5;`;
      db.exec(`
        CREATE TRIGGER token_usage_rollup_pricing_insert
        AFTER INSERT ON model_pricing
        BEGIN
          ${recompute('NEW')}
        END;

        CREATE TRIGGER token_usage_rollup_pricing_update
        AFTER UPDATE OF model, bucket, effective_from ON model_pricing
        BEGIN
          ${recompute('OLD')}
          ${recompute('NEW')}
        END;

        CREATE TRIGGER token_usage_rollup_pricing_delete
        AFTER DELETE ON model_pricing
        BEGIN
          ${recompute('OLD')}
        END;
      `);
    },
  },
  {
    id: 17,
    name: 'agents-outcome-cause',
    up(db) {
      // WHY A COLUMN AND NOT A TABLE. The fact is one closed enum per agent,
      // 1:1 with the row that already exists, with no cardinality, no
      // retention story and no join of its own. A side table would buy a
      // second FK and a second prune rule for a value the agent row is the
      // natural owner of.
      //
      // WHY IT IS NOT FOLDED INTO `status`. `status` answers "where is this
      // agent now"; this answers "why did it end that way". Most causes are
      // NOT failures - a user interrupt is the commonest cause that resolves
      // to a real agent - so collapsing them would either inflate 'error' or
      // throw the reason away. Keeping both lets the dashboard say *why*
      // instead of showing a bare count.
      //
      // Nullable and additive: every existing row reads NULL ("no outcome was
      // observed"), which is the honest value for all of them. The CHECK
      // tolerates NULL and pins the enum; the literals are spelled out inline
      // rather than interpolated from a constant, matching migration 13 - a
      // migration's SQL must stay frozen even if the TypeScript union later
      // grows a member.
      db.exec(`
        ALTER TABLE agents ADD COLUMN outcome_cause TEXT
          CHECK (outcome_cause IS NULL OR outcome_cause IN
            ('concurrency_limit','user_interrupt','permission_failed',
             'dispatch_unavailable','terminated_early','unclassified'));
      `);
    },
  },
  {
    id: 18,
    name: 'model-pricing-opus-5-fable-5-1',
    up(db) {
      // WHY. Booting the real corpus on the owner's machine (2026-09-09,
      // docs/measurement/time-to-understand-log.md section 0.4) showed two
      // model ids the seed never named: `claude-opus-5` on 48 of 60 sessions
      // and `claude-fable-5-1` on 4. The cost engine matches model ids as
      // exact byte-strings and HALTS on an unknown one ("refusing to price at
      // $0"), so 52 of 60 sessions never reached the database. A missing
      // price row is cured by a price row - never by relaxing the gate.
      //
      // SOURCE. https://platform.claude.com/docs/en/about-claude/pricing,
      // fetched 2026-09-10, USD per million tokens:
      //   Claude Opus 5     input 5   5m write 6.25   1h write 10  read 0.50  output 25
      //   Claude Fable 5.1  input 10  5m write 12.50  1h write 20  read 0.25  output 50
      // The rows are EXPLICIT per bucket rather than derived from the input
      // rate the way migrations 7 and 11 derive theirs, because Fable 5.1
      // breaks that derivation: its cache-read rate is 0.025x input, not the
      // 0.1x the seed assumes (Opus 5 does follow 0.1x / 1.25x / 2.0x). Every
      // figure stays PROVISIONAL under WP-C1's ratification, like the seed's.
      //
      // FLOOR. `effective_from` is the seed's coverage floor, 2026-01-01, not
      // a launch date: a message dated before its model's first row halts the
      // ingest, and the floor is what lets historical transcripts price at
      // all (migration 11). It is spelled in the canonical form migration 14
      // enforces so that the ON CONFLICT target can match a row an operator
      // already wrote by hand (the measurement log's scratch-database
      // workaround copies the canonical spelling): a bare '2026-01-01' would
      // miss that row, insert a second one, and be rewritten by the AFTER
      // trigger straight into a primary-key violation.
      //
      // CONVENTION (migration 11). Data inline in this body, no shared helper,
      // no reference to PRICING_SEED, so the content checksum covers every
      // figure. ON CONFLICT DO UPDATE converges an operator-authored row at the
      // same instant to the official figure instead of aborting; a row at any
      // other instant, or for any other model, is never touched. Migration 16's
      // pricing-insert trigger rebuilds the rollup slice for each (model,
      // bucket) written here, and the corpus watcher re-reads this table every
      // pass, so parked sessions are re-admitted on the next tick without a
      // restart. One `db.exec` of one template literal with every number inside
      // the SQL text: the checksum then comes out the same under tsx and vitest
      // (test/migration-checksum-pin.test.ts explains why a JS number literal
      // would not).
      db.exec(`
        INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from) VALUES
          ('claude-opus-5',    'input',          5,    '2026-01-01T00:00:00.000Z'),
          ('claude-opus-5',    'output',         25,   '2026-01-01T00:00:00.000Z'),
          ('claude-opus-5',    'cache_read',     0.5,  '2026-01-01T00:00:00.000Z'),
          ('claude-opus-5',    'cache_write_5m', 6.25, '2026-01-01T00:00:00.000Z'),
          ('claude-opus-5',    'cache_write_1h', 10,   '2026-01-01T00:00:00.000Z'),
          ('claude-fable-5-1', 'input',          10,   '2026-01-01T00:00:00.000Z'),
          ('claude-fable-5-1', 'output',         50,   '2026-01-01T00:00:00.000Z'),
          ('claude-fable-5-1', 'cache_read',     0.25, '2026-01-01T00:00:00.000Z'),
          ('claude-fable-5-1', 'cache_write_5m', 12.5, '2026-01-01T00:00:00.000Z'),
          ('claude-fable-5-1', 'cache_write_1h', 20,   '2026-01-01T00:00:00.000Z')
        ON CONFLICT (model, bucket, effective_from) DO UPDATE SET usd_per_mtok = excluded.usd_per_mtok;
      `);
    },
  },
  {
    id: 19,
    name: 'model-pricing-opus-5-5',
    up(db) {
      // WHY. The real-corpus boot of 2026-09-26
      // (docs/measurement/time-to-understand-log.md section 0.6) refused 27 of
      // 61 sessions on one model id the table never named: `claude-opus-5-5`,
      // the model the owner's Claude Code had moved to since the 2026-09-18
      // boot. Same failure class as migration 18, same cure: a price row, never
      // a relaxed gate. The cost engine still halts on an unknown id
      // ("refusing to price at $0"), which is the behaviour parser-spec 5.4
      // requires - a new model id will keep parking sessions until the row
      // exists, and this migration is the row.
      //
      // SOURCE. https://platform.claude.com/docs/en/about-claude/pricing,
      // fetched 2026-09-26, USD per million tokens:
      //   Claude Opus 5.5   input 4   5m write 5   1h write 8   read 0.20  output 20
      // Opus 5 and Fable 5.1 were re-read from the same page on the same day
      // and still match migration 18 to the cent. The rows are EXPLICIT per
      // bucket, as in migration 18: Opus 5.5's cache-read rate is 0.05x input,
      // neither the seed's 0.1x nor Fable 5.1's 0.025x, so no derivation rule
      // covers it. Every figure stays PROVISIONAL under WP-C1's ratification.
      //
      // FLOOR and CONVENTION are migration 18's, unchanged: `effective_from`
      // is the seed's coverage floor (2026-01-01, canonical spelling, so the ON
      // CONFLICT target matches an operator's hand-written row); the data is
      // inline in one `db.exec` of one template literal with every number
      // inside the SQL text so the checksum agrees under tsx and vitest; ON
      // CONFLICT DO UPDATE converges an operator row at the same instant
      // instead of aborting; migration 16's trigger rebuilds the rollup slice;
      // the corpus watcher re-reads this table every pass and re-admits the
      // parked sessions on the next tick without a restart.
      db.exec(`
        INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from) VALUES
          ('claude-opus-5-5', 'input',          4,   '2026-01-01T00:00:00.000Z'),
          ('claude-opus-5-5', 'output',         20,  '2026-01-01T00:00:00.000Z'),
          ('claude-opus-5-5', 'cache_read',     0.2, '2026-01-01T00:00:00.000Z'),
          ('claude-opus-5-5', 'cache_write_5m', 5,   '2026-01-01T00:00:00.000Z'),
          ('claude-opus-5-5', 'cache_write_1h', 8,   '2026-01-01T00:00:00.000Z')
        ON CONFLICT (model, bucket, effective_from) DO UPDATE SET usd_per_mtok = excluded.usd_per_mtok;
      `);
    },
  },
  {
    id: 20,
    name: 'model-pricing-sonnet-5-official',
    up(db) {
      // WHY. Open decision D10: the seed (migrations 7 and 11) prices
      // `claude-sonnet-5` at 3 / 15 with derived cache rates, and the official
      // price has never been that. Every sonnet-5 dollar the dashboard showed
      // was 1.5x too high - on every bucket, because the seed derives the
      // cache rates from the wrong input rate.
      //
      // SOURCE. https://platform.claude.com/docs/en/about-claude/pricing,
      // fetched 2026-09-26, USD per million tokens:
      //   Claude Sonnet 5   input 2   5m write 2.50   1h write 4   read 0.20  output 10
      // with the page's footnote 3: "The $2/$10 per million input/output token
      // pricing for Claude Sonnet 5, announced at launch as introductory
      // pricing through August 31, 2026, is now the standard price. The
      // previously scheduled increase to $3/$15 per million input/output
      // tokens on September 1, 2026 will not occur." So 3 / 15 was a scheduled
      // price that was cancelled, never a price in force, and there is no
      // window in which the seed's figure was right.
      //
      // WHY THE FLOOR ROWS ARE REWRITTEN, NOT SUPERSEDED BY A DATED ROW. A new
      // row at a later `effective_from` would keep 3 / 15 in force for every
      // message before it - i.e. it would record the cancelled price as
      // history. The correction therefore lands on the seed's own instant
      // (2026-01-01, canonical spelling), where ON CONFLICT DO UPDATE replaces
      // the five seeded rates. A row an operator wrote at any other instant is
      // never touched. Sonnet 5 follows the standard ratios (0.1x / 1.25x /
      // 2.0x), but the rows are spelled out anyway, as in migrations 18 and 19,
      // so every figure is inside the checksummed SQL text.
      //
      // ROLLUP. Only `usd_per_mtok` changes, which migration 16's pricing
      // UPDATE trigger deliberately ignores: the rate is applied at read time,
      // not stored in the rollup key, so the next read re-prices every stored
      // sonnet-5 token with no rebuild and no re-ingest. PROVISIONAL like the
      // rest of the seed until WP-C1 ratifies.
      db.exec(`
        INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from) VALUES
          ('claude-sonnet-5', 'input',          2,   '2026-01-01T00:00:00.000Z'),
          ('claude-sonnet-5', 'output',         10,  '2026-01-01T00:00:00.000Z'),
          ('claude-sonnet-5', 'cache_read',     0.2, '2026-01-01T00:00:00.000Z'),
          ('claude-sonnet-5', 'cache_write_5m', 2.5, '2026-01-01T00:00:00.000Z'),
          ('claude-sonnet-5', 'cache_write_1h', 4,   '2026-01-01T00:00:00.000Z')
        ON CONFLICT (model, bucket, effective_from) DO UPDATE SET usd_per_mtok = excluded.usd_per_mtok;
      `);
    },
  },
  {
    id: 21,
    name: 'sessions-partial-and-dropped-usage',
    up(db) {
      // WHY. Two owner decisions on silent undercounts, both recorded per
      // session because both are facts about ONE ingest pass of ONE session.
      //
      // partial_reason / partial_skipped_bytes (decision 1). The corpus reader
      // keeps its 64 MiB per-file cap, so a main transcript over it is
      // skipped while the session's subagent transcripts still ingest. Before
      // this column that session looked whole, and its totals - missing the
      // main agent's own usage - were presented as the truth. The reason is a
      // closed CHECK list rather than free text: a new cause has to be a
      // migration that the API schema and the dashboard learn in the same
      // change. NULL means the whole session was read. The byte size is the
      // skipped file's size at read time; NULL is "not known", never 0.
      //
      // usage_records_dropped (decision 2, NN1). Assistant records whose usage
      // has no message.id cannot be deduplicated - streamed partials share the
      // id - so they stay EXCLUDED from token_usage, but the count of them is
      // now kept instead of vanishing. NOT NULL DEFAULT 0: every pre-existing
      // row reads as "none known dropped" until its next ingest pass.
      //
      // All three are written by the ingest upsert on every pass - the latest
      // pass is the truth, so a main that shrinks back under the cap clears
      // the flag. Hook-created session rows never write them and keep the
      // defaults.
      db.exec(`
        ALTER TABLE sessions ADD COLUMN partial_reason TEXT
          CHECK (partial_reason IS NULL OR partial_reason IN ('main-transcript-oversize'));
        ALTER TABLE sessions ADD COLUMN partial_skipped_bytes INTEGER
          CHECK (partial_skipped_bytes IS NULL OR partial_skipped_bytes >= 0);
        ALTER TABLE sessions ADD COLUMN usage_records_dropped INTEGER NOT NULL DEFAULT 0
          CHECK (usage_records_dropped >= 0);
      `);
    },
  },
  {
    id: 22,
    name: 'sessions-ingest-seq',
    up(db) {
      // WHY. S-1: /api/changes windows over EVENT time, and this database
      // stored no ingest order, so a session ingested after a client's last
      // call with activity dated before that call's `until` was in no window
      // the client would ever chain to. `ingest_seq` is that missing order: a
      // database-wide monotonic counter stamped on the session every time this
      // database learns something new about it.
      //
      // WHAT BUMPS IT. An INSERT of the session, or of one of its agents,
      // usage rows or spawn edges; and an UPDATE of any of those rows that
      // actually changes a value. The ingest write paths are upserts that
      // rewrite every row on every pass, so the WHEN clauses compare OLD and
      // NEW with IS NOT (NULL-safe): an idempotent replay touches every row
      // and bumps nothing. A DELETE (retention) bumps nothing - it removes
      // nothing a client has not already been told about.
      //
      // HOW. The counter lives in a one-row `ingest_clock` rather than being
      // derived from MAX(ingest_seq): a MAX would hand a re-stamped session
      // the same value a concurrent reader already used as its cursor. The
      // stamping UPDATE writes only `ingest_seq`, which no `UPDATE OF` list
      // below names, so it never re-fires a trigger.
      //
      // BACKFILL. Existing sessions are stamped with their rowid - an
      // arbitrary but stable order - and the clock starts at the largest
      // stamp, so every later change sorts after every existing row.
      db.exec(`
        ALTER TABLE sessions ADD COLUMN ingest_seq INTEGER NOT NULL DEFAULT 0
          CHECK (ingest_seq >= 0);
        UPDATE sessions SET ingest_seq = rowid;
        CREATE INDEX idx_sessions_ingest_seq ON sessions(ingest_seq);

        CREATE TABLE ingest_clock (
          id  INTEGER PRIMARY KEY CHECK (id = 1),
          seq INTEGER NOT NULL CHECK (seq >= 0)
        );
        INSERT INTO ingest_clock (id, seq) SELECT 1, COALESCE(MAX(ingest_seq), 0) FROM sessions;

        CREATE TRIGGER sessions_ingest_seq_insert
        AFTER INSERT ON sessions
        BEGIN
          UPDATE ingest_clock SET seq = seq + 1;
          UPDATE sessions SET ingest_seq = (SELECT seq FROM ingest_clock) WHERE id = NEW.id;
        END;

        CREATE TRIGGER sessions_ingest_seq_update
        AFTER UPDATE OF id, project_slug, started_at, last_activity_at, status,
          partial_reason, partial_skipped_bytes, usage_records_dropped ON sessions
        WHEN OLD.id IS NOT NEW.id
          OR OLD.project_slug IS NOT NEW.project_slug
          OR OLD.started_at IS NOT NEW.started_at
          OR OLD.last_activity_at IS NOT NEW.last_activity_at
          OR OLD.status IS NOT NEW.status
          OR OLD.partial_reason IS NOT NEW.partial_reason
          OR OLD.partial_skipped_bytes IS NOT NEW.partial_skipped_bytes
          OR OLD.usage_records_dropped IS NOT NEW.usage_records_dropped
        BEGIN
          UPDATE ingest_clock SET seq = seq + 1;
          UPDATE sessions SET ingest_seq = (SELECT seq FROM ingest_clock) WHERE id = NEW.id;
        END;

        CREATE TRIGGER agents_ingest_seq_insert
        AFTER INSERT ON agents
        BEGIN
          UPDATE ingest_clock SET seq = seq + 1;
          UPDATE sessions SET ingest_seq = (SELECT seq FROM ingest_clock) WHERE id = NEW.session_id;
        END;

        CREATE TRIGGER agents_ingest_seq_update
        AFTER UPDATE ON agents
        WHEN OLD.id IS NOT NEW.id
          OR OLD.session_id IS NOT NEW.session_id
          OR OLD.type IS NOT NEW.type
          OR OLD.subagent_type IS NOT NEW.subagent_type
          OR OLD.status IS NOT NEW.status
          OR OLD.parent_agent_id IS NOT NEW.parent_agent_id
          OR OLD.first_seen_at IS NOT NEW.first_seen_at
          OR OLD.last_seen_at IS NOT NEW.last_seen_at
          OR OLD.outcome_cause IS NOT NEW.outcome_cause
        BEGIN
          UPDATE ingest_clock SET seq = seq + 1;
          UPDATE sessions SET ingest_seq = (SELECT seq FROM ingest_clock) WHERE id = NEW.session_id;
        END;

        CREATE TRIGGER token_usage_ingest_seq_insert
        AFTER INSERT ON token_usage
        BEGIN
          UPDATE ingest_clock SET seq = seq + 1;
          UPDATE sessions SET ingest_seq = (SELECT seq FROM ingest_clock) WHERE id = NEW.session_id;
        END;

        CREATE TRIGGER token_usage_ingest_seq_update
        AFTER UPDATE ON token_usage
        WHEN OLD.id IS NOT NEW.id
          OR OLD.session_id IS NOT NEW.session_id
          OR OLD.agent_id IS NOT NEW.agent_id
          OR OLD.message_id IS NOT NEW.message_id
          OR OLD.model IS NOT NEW.model
          OR OLD.bucket IS NOT NEW.bucket
          OR OLD.tokens IS NOT NEW.tokens
          OR OLD.is_compaction_baseline IS NOT NEW.is_compaction_baseline
          OR OLD.occurred_at IS NOT NEW.occurred_at
        BEGIN
          UPDATE ingest_clock SET seq = seq + 1;
          UPDATE sessions SET ingest_seq = (SELECT seq FROM ingest_clock) WHERE id = NEW.session_id;
        END;

        CREATE TRIGGER orchestration_edges_ingest_seq_insert
        AFTER INSERT ON orchestration_edges
        BEGIN
          UPDATE ingest_clock SET seq = seq + 1;
          UPDATE sessions SET ingest_seq = (SELECT seq FROM ingest_clock) WHERE id = NEW.session_id;
        END;
      `);
    },
  },
  {
    id: 23,
    name: 'alerts-core',
    up(db) {
      // WHY. v2.0 alerting core (WP-A2, decisions AD-1..AD-7): the config
      // file's targets and rules are mirrored here so a fired alert and its
      // delivery state survive a restart, and dedupe is a UNIQUE key rather
      // than an in-memory set.
      //
      // webhook_targets. Never holds a secret (AD-3): `token_ref` is a
      // reference (`env:NAME` or `file:/abs/path`) and the CHECK rejects
      // anything else, so a raw bot token pasted into the config cannot be
      // persisted. No URL column at all (AD-4): the Telegram host is a code
      // constant. `max_per_minute` is the AD-6 throttle, bounded 1..60.
      //
      // alert_rules. A rule or target dropped from the config file is set
      // enabled = 0, never deleted, because alert_events reference it.
      // `threshold_usd` is present exactly for cost_threshold rules and
      // positive. `armed_at` is the instant the rule was (re)enabled: the
      // engine ignores subjects whose activity predates it, so enabling a
      // rule never floods the operator with history.
      //
      // alert_events. One row per fired alert; `dedupe_key` UNIQUE is the
      // once-per-subject guarantee (AD-5). `session_id` / `agent_id`
      // deliberately carry NO foreign key: retention may prune the session,
      // and the alert history must stay. `payload` is the AlertNotification
      // minus its alertEventId - ids and figures only, never a secret.
      //
      // webhook_deliveries. The outbox: one row per (event, target), retried
      // with backoff while pending. `last_error` holds a status code or short
      // reason only, never a URL or a token. The two indexes serve the due
      // scan (status, next_retry_at) and the throttle-window count
      // (target_id, delivered_at).
      //
      // Retention never touches these four tables (PrunableTable is only
      // events and token_usage).
      db.exec(`
        CREATE TABLE webhook_targets (
          id             TEXT PRIMARY KEY,
          kind           TEXT NOT NULL CHECK (kind IN ('telegram')),
          token_ref      TEXT NOT NULL CHECK (token_ref LIKE 'env:_%' OR token_ref LIKE 'file:/_%'),
          chat_id        TEXT NOT NULL,
          max_per_minute INTEGER NOT NULL CHECK (max_per_minute BETWEEN 1 AND 60),
          enabled        INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1))
        );

        CREATE TABLE alert_rules (
          id            TEXT PRIMARY KEY,
          kind          TEXT NOT NULL CHECK (kind IN ('cost_threshold', 'stuck_agent', 'error')),
          target_id     TEXT NOT NULL REFERENCES webhook_targets(id),
          threshold_usd REAL CHECK (
            (kind = 'cost_threshold') = (threshold_usd IS NOT NULL)
            AND (threshold_usd IS NULL OR threshold_usd > 0)
          ),
          enabled       INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
          armed_at      TEXT NOT NULL
        );

        CREATE TABLE alert_events (
          id         TEXT PRIMARY KEY,
          rule_id    TEXT NOT NULL REFERENCES alert_rules(id),
          session_id TEXT NOT NULL,
          agent_id   TEXT,
          fired_at   TEXT NOT NULL,
          dedupe_key TEXT NOT NULL UNIQUE,
          payload    TEXT NOT NULL CHECK (json_valid(payload))
        );

        CREATE TABLE webhook_deliveries (
          id             TEXT PRIMARY KEY,
          target_id      TEXT NOT NULL REFERENCES webhook_targets(id),
          alert_event_id TEXT NOT NULL REFERENCES alert_events(id),
          status         TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
          attempt_count  INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
          next_retry_at  TEXT,
          delivered_at   TEXT,
          last_error     TEXT,
          UNIQUE (alert_event_id, target_id)
        );
        CREATE INDEX idx_webhook_deliveries_due ON webhook_deliveries(status, next_retry_at);
        CREATE INDEX idx_webhook_deliveries_target_delivered
          ON webhook_deliveries(target_id, delivered_at);
      `);
    },
  },
  {
    id: 24,
    name: 'model-pricing-sonnet-5-5',
    up(db) {
      // WHY. The 2026-10-28 real-corpus scan (the last fourteen days of
      // ~/.claude/projects) carries 1119 assistant records stamped
      // `claude-sonnet-5-5`, and the seed has no row for it. The halt gate
      // refuses every one of those sessions rather than price them at 0, so
      // until this migration they were simply absent from the dashboard - the
      // same failure migration 19 fixed for claude-opus-5-5.
      //
      // SOURCE. https://platform.claude.com/docs/en/about-claude/pricing,
      // fetched 2026-10-28, USD per million tokens:
      //   Claude Sonnet 5.5   input 2   5m write 2.50   1h write 4   read 0.10  output 10
      // Its cache_read is 0.05x input, not the seed's 0.1x, so every rate is
      // copied from the page rather than derived, and spelled inside the SQL
      // text as in migrations 18-20 so every figure is covered by the checksum.
      //
      // NOT HERE. claude-haiku-5-5 is priced in two tiers by prompt length
      // (up to and over 100k tokens); model_pricing has no tier dimension, so
      // seeding it is a cost-model decision, not a data row. It does not occur
      // in the corpus, and an occurrence halts loudly instead of mispricing.
      //
      // FLOOR. The rows land on the seed's canonical instant (2026-01-01), so
      // every message ever stamped with this id is priced. ON CONFLICT DO
      // UPDATE keeps a re-run idempotent; a row an operator wrote at any other
      // instant is never touched. PROVISIONAL like the rest of the seed until
      // WP-C1 ratifies.
      db.exec(`
        INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from) VALUES
          ('claude-sonnet-5-5', 'input',          2,   '2026-01-01T00:00:00.000Z'),
          ('claude-sonnet-5-5', 'output',         10,  '2026-01-01T00:00:00.000Z'),
          ('claude-sonnet-5-5', 'cache_read',     0.1, '2026-01-01T00:00:00.000Z'),
          ('claude-sonnet-5-5', 'cache_write_5m', 2.5, '2026-01-01T00:00:00.000Z'),
          ('claude-sonnet-5-5', 'cache_write_1h', 4,   '2026-01-01T00:00:00.000Z')
        ON CONFLICT (model, bucket, effective_from) DO UPDATE SET usd_per_mtok = excluded.usd_per_mtok;
      `);
    },
  },
  {
    id: 25,
    name: 'model-pricing-haiku-5-5-base-tier',
    up(db) {
      // WHY. Migration 24's note that claude-haiku-5-5 "does not occur in the
      // corpus" was wrong: the 2026-10-29 data/FinOps review (DAT-1) found 16
      // assistant records stamped with it in one transcript, every one with a
      // prompt of at most 100,000 tokens, and the halt gate refused that whole
      // session. Owner decision D1 (2026-10-30) prices it.
      //
      // SOURCE. https://platform.claude.com/docs/en/about-claude/pricing,
      // fetched 2026-10-30, USD per million tokens. The page prices Haiku 5.5
      // in two tiers by prompt length, where the prompt counts every input
      // token, cache reads and cache writes included, and each request is
      // priced on its own:
      //   prompt <= 100k   input 0.10  5m write 0.125  1h write 0.20  read 0.01  output 0.50
      //   prompt  > 100k   input 0.50  5m write 0.625  1h write 1     read 0.05  output 2.50
      //
      // BASE TIER ONLY. model_pricing has no tier dimension, so these five rows
      // are the <= 100k tier and nothing else. A claude-haiku-5-5 request whose
      // prompt exceeds 100,000 tokens must never be priced from them: core's
      // BASE_TIER_PROMPT_LIMITS (enforced by computeCostUsd and priceUsage)
      // halts such a request with a PricingError at the ingest gate, so no over-limit row ever reaches
      // token_usage, where the read path could price it at these rates.
      //
      // FLOOR. Same canonical instant, ON CONFLICT idempotence and PROVISIONAL
      // label as migrations 19, 20 and 24; every rate spelled in the SQL text
      // so the checksum covers it.
      db.exec(`
        INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from) VALUES
          ('claude-haiku-5-5', 'input',          0.1,   '2026-01-01T00:00:00.000Z'),
          ('claude-haiku-5-5', 'output',         0.5,   '2026-01-01T00:00:00.000Z'),
          ('claude-haiku-5-5', 'cache_read',     0.01,  '2026-01-01T00:00:00.000Z'),
          ('claude-haiku-5-5', 'cache_write_5m', 0.125, '2026-01-01T00:00:00.000Z'),
          ('claude-haiku-5-5', 'cache_write_1h', 0.2,   '2026-01-01T00:00:00.000Z')
        ON CONFLICT (model, bucket, effective_from) DO UPDATE SET usd_per_mtok = excluded.usd_per_mtok;
      `);
    },
  },
  {
    id: 26,
    name: 'sessions-format-census',
    up(db) {
      // WHY. R13 (ARC-6, QA-3, DAT-7, DAT-11, 2026-11-08). The parser
      // tolerates what it has no rule for - an unknown record type, an unknown
      // usage key, a renamed bucket read as zero - and now skips a non-JSON
      // line instead of discarding the whole session. Tolerance without a
      // count is silent drift, so each session keeps the census of its latest
      // parse, and /api/health aggregates it.
      //
      // claude_code_versions: the sorted JSON array of the `version` stamps in
      // the session's transcripts (parser gate #10). Before this column the
      // parser computed it and nothing stored it, so a drift report could not
      // be tied to the Claude Code release that introduced it (DAT-11).
      //
      // format_census: the JSON census object (`FormatCensus` in
      // @agenthropic/core) - malformed lines skipped, plus unknown record
      // types, unknown usage keys and all-zero usage records by version.
      //
      // Both are written by the ingest upsert on every pass and describe that
      // pass alone (the latest parse is the truth, as for migration 21's
      // columns). NULL means the row was never re-parsed since this migration
      // or was created by a hook. The JSON is built with sorted keys, so an
      // identical replay rewrites identical bytes. Neither column is listed in
      // migration 22's ingest_seq trigger: a census change is not a change
      // /api/changes reports.
      db.exec(`
        ALTER TABLE sessions ADD COLUMN claude_code_versions TEXT
          CHECK (claude_code_versions IS NULL OR json_valid(claude_code_versions));
        ALTER TABLE sessions ADD COLUMN format_census TEXT
          CHECK (format_census IS NULL OR json_valid(format_census));
      `);
    },
  },
  {
    id: 27,
    name: 'pricing-audit',
    up(db) {
      // WHY. R15 (DAT-4, owner decision D3, 2026-10-30). Until now a rate
      // could only change by shipping a migration - four reactive pricing
      // migrations in two months, each one a release. The operator path is
      // the `pricing` CLI (src/db/pricing-admin.ts); migrations keep the seed.
      // A rate written outside a migration has no commit to explain it, so
      // every CLI write leaves one row here: what was set, what it replaced,
      // when, and the operator's note.
      //
      // previous_usd_per_mtok is NULL when the write created the
      // (model, bucket, effective_from) row, and the replaced rate when it
      // corrected one in place.
      //
      // APPEND-ONLY, like events_raw: the two triggers refuse UPDATE and
      // DELETE, so the trail cannot be rewritten by the path it audits. The
      // bucket list is spelled out rather than interpolated from
      // TOKEN_BUCKETS, so the checksum covers it as written.
      db.exec(`
        CREATE TABLE pricing_audit (
          id                    INTEGER PRIMARY KEY AUTOINCREMENT,
          recorded_at           TEXT NOT NULL,
          source                TEXT NOT NULL CHECK (source IN ('cli')),
          model                 TEXT NOT NULL,
          bucket                TEXT NOT NULL CHECK (bucket IN
                                  ('input', 'output', 'cache_read', 'cache_write_5m', 'cache_write_1h')),
          effective_from        TEXT NOT NULL,
          usd_per_mtok          REAL NOT NULL,
          previous_usd_per_mtok REAL,
          note                  TEXT
        );

        CREATE TRIGGER pricing_audit_no_update
        BEFORE UPDATE ON pricing_audit
        BEGIN
          SELECT RAISE(ABORT, 'pricing_audit is append-only');
        END;

        CREATE TRIGGER pricing_audit_no_delete
        BEFORE DELETE ON pricing_audit
        BEGIN
          SELECT RAISE(ABORT, 'pricing_audit is append-only');
        END;
      `);
    },
  },
  {
    id: 28,
    name: 'orchestration-edges-prompt-id-source',
    up(db) {
      // WHY. A forked skill invoked without an `Agent` block (a slash command,
      // or a fork the user interrupted) leaves no spawn anchor anywhere: no
      // `toolUseId` in its sidecar, no parent-side `toolUseResult`, no queue
      // record. 50 of the live corpus's subagents fell to the orphan path that
      // way. The parser now joins such a child through the user turn its first
      // record names (`promptId`) when exactly one transcript carries that
      // turn, and labels the edge with the DISTINCT source 'prompt_id' - an
      // inference, never disguised as 'tool_use'.
      //
      // Migration 13's CHECK does not admit the new value. SQLite cannot ALTER
      // a CHECK, so this is migration 13's rebuild again: copy every row
      // verbatim, recreate the three read-path indexes (migrations 5 and 12)
      // and the ingest-clock trigger (migration 22) that DROP TABLE takes with
      // it.
      db.exec(`
        CREATE TABLE orchestration_edges_new (
          id              INTEGER PRIMARY KEY,
          session_id      TEXT NOT NULL,
          parent_agent_id TEXT NOT NULL,
          child_agent_id  TEXT NOT NULL,
          source          TEXT NOT NULL CHECK (source IN ('tool_use','directory','task_notification','queue_operation','legacy_explore','prompt_id')),
          instance        TEXT NOT NULL,
          host_id         TEXT NOT NULL,
          created_at      TEXT,
          UNIQUE (session_id, parent_agent_id, child_agent_id)
        );
        INSERT INTO orchestration_edges_new
          (id, session_id, parent_agent_id, child_agent_id, source, instance, host_id, created_at)
          SELECT id, session_id, parent_agent_id, child_agent_id, source, instance, host_id, created_at
            FROM orchestration_edges;
        DROP TABLE orchestration_edges;
        ALTER TABLE orchestration_edges_new RENAME TO orchestration_edges;
        CREATE INDEX idx_orchestration_edges_session_id ON orchestration_edges(session_id);
        CREATE INDEX idx_orchestration_edges_parent_agent_id ON orchestration_edges(parent_agent_id);
        CREATE INDEX idx_orchestration_edges_child_agent_id ON orchestration_edges(child_agent_id);
        CREATE TRIGGER orchestration_edges_ingest_seq_insert
        AFTER INSERT ON orchestration_edges
        BEGIN
          UPDATE ingest_clock SET seq = seq + 1;
          UPDATE sessions SET ingest_seq = (SELECT seq FROM ingest_clock) WHERE id = NEW.session_id;
        END;
      `);
    },
  },
  {
    id: 29,
    name: 'sessions-cost-state',
    up(db) {
      // WHY. DAT-10 (2026-11-19). Claude Code appends a cumulative
      // `cost-state` record to the main transcript: its own per-model token
      // counts and the dollar figure it computed for them. That figure is NOT
      // ground truth (it counts side calls the JSONL never logs) and never
      // feeds a total, but pricing ITS tokens with OUR dated rates and
      // comparing with ITS dollars is a pricing drift alarm: a rate changed
      // upstream and the table did not follow.
      //
      // cost_state: the JSON `ParsedCostState` of the latest pass that read
      // the main transcript (`@agenthropic/core`) - the latest valid record,
      // normalized, plus the valid/malformed record counts. NULL means no
      // cost-state record was seen, the row was never re-parsed since this
      // migration, or the row was created by a hook. The verdict is NOT
      // stored: it is computed per request against the CURRENT price table,
      // so a pricing migration or `pricing set` re-judges every session
      // without a replay. Not listed in migration 22's ingest_seq trigger:
      // a cost-state change is not a change /api/changes reports.
      db.exec(`
        ALTER TABLE sessions ADD COLUMN cost_state TEXT
          CHECK (cost_state IS NULL OR json_valid(cost_state));
      `);
    },
  },
];

/**
 * ARC-4 (2026-11-19): the in-code list above is FROZEN at migration
 * {@link FROZEN_THROUGH_MIGRATION_ID} - it is never edited and no longer
 * extended. Migration 30 onwards lives one module per migration in
 * `db/migration-files/` (its index states the convention); this module only
 * concatenates the two lists, so the runner and every importer are unchanged.
 */
export const FROZEN_THROUGH_MIGRATION_ID = 29;

export const migrations: readonly Migration[] = [...inCodeMigrations, ...fileMigrations];

export interface MigrationRunResult {
  /** Ids applied by THIS run (empty when the schema was already current). */
  readonly appliedIds: readonly number[];
}

/**
 * Content checksum for a migration, recorded in `schema_version` at apply
 * time and re-verified on every run, so an in-place edit of an already
 * applied migration fails loudly instead of silently diverging (review H-1:
 * the live database keeps the OLD effect while a fresh database gets the NEW
 * one, and nothing detects it).
 *
 * The hash covers the migration's own `up` source AND the module-level seed
 * constants, because the historical in-place edit went through PRICING_SEED -
 * a constant OUTSIDE any up() body, invisible to a body-only hash.
 *
 * `Function.prototype.toString()` returns the source the *executor* produced,
 * not the bytes on disk, so the hash input is a property of whatever TypeScript
 * transform is in the run path. `normalise` below cancels the parts of that
 * output a transform is free to vary: comments, whitespace (in code AND inside
 * string/template literals) and separators that are redundant before a closing
 * `)`, `]` or `}`. Everything that carries meaning survives.
 *
 * Measured on 2026-08-29 across the three executors this repo can reach - tsx
 * (what `pnpm start` runs, so the value a real `schema_version` row holds),
 * vitest, and `node --experimental-strip-types`. Before: all three disagreed on
 * all sixteen migrations. After: vitest and node each agree with tsx on eleven
 * of the sixteen, and every tsx value is byte-identical to what it was.
 * Re-measured on 2026-12-25 under vite 8: vitest differs from tsx on three
 * migrations only (14, 15 and 16), and the tsx values have still not moved.
 *
 * Honest limits, measured, not argued:
 * - Normalisation does NOT reach full executor independence, and cannot while
 *   the recorded checksums must stay byte-identical. The three on which vitest
 *   still diverges do so for measured reasons: tsx's esbuild re-spells what
 *   vitest passes through (`new Map()` -> `new Map` and `undefined` -> `void 0`
 *   in 14, concatenated messages folded in 14 and 15), omits empty statements
 *   vitest prints (14 and 15), and adds the `keepNames` `__name` wrapper around
 *   arrow functions (15 and 16). Cancelling those means re-printing code into
 *   some canonical form, which by definition changes the bytes tsx produces
 *   today - i.e. it
 *   invalidates every checksum already sitting in an operator's database. So
 *   the "do not add a build step" note in apps/server/package.json stays
 *   load-bearing; see migrations-checksum-stability.test.ts for the residual
 *   three, pinned as data.
 * - A whitespace-only edit inside a string literal is still not detectable.
 * - A comment-only edit is now, by design, not detectable either; that is the
 *   point - a comment cannot change what a migration does.
 *
 * The failure mode that would actually matter is the opposite one: two
 * SEMANTICALLY DIFFERENT sources hashing EQUAL. Everything the lexer consumes is
 * emitted verbatim except comments, whitespace and a redundant separator, so
 * those three are the only channels through which a difference can be cancelled.
 * All three were probed, and two cancellations are real. Both are pinned as
 * measurements in migrations-checksum-stability.test.ts so they cannot widen
 * unnoticed:
 * - WHITESPACE MERGES ADJACENT WORDS. `new Map()` and `newMap()` hash equal,
 *   because squeezing joins the two identifiers. Pre-existing - the old
 *   `replace(/\s+/g, '')` formula cancelled it too - and NOT fixable here: the
 *   fix is to keep a separator between words, which changes the bytes and so
 *   invalidates every recorded checksum. Inside SQL it is the same gap the
 *   string-literal bullet above already names.
 * - A MIS-READ REGEX CAN FLIP TEMPLATE MODE. `regexAfterWord` contains words
 *   that are also legal property names (`a.in`) and, for `of`/`await`/`yield`,
 *   legal variable names, so a `/` after one is read as a regex. If that regex
 *   swallows the `}` closing a `${}` substitution, the rest of the TEMPLATE TEXT
 *   is lexed as code - and a `//` inside that SQL is then dropped as a comment,
 *   cancelling whatever differed inside it. Deciding keyword-versus-value needs a
 *   parser, not a lexer, so this is NOT fixable inside `normalise`; declining the
 *   regex reading after `.` was measured and rejected because the `of`-as-a-
 *   variable form still cancels. No migration body reaches it: only 14 and 15
 *   contain a regex literal and both sit after `=`, where the reading is right.
 */
export function migrationChecksum(migration: Migration): string {
  const frozenConstants = JSON.stringify({
    TOKEN_BUCKETS,
    PRICING_SEED_EFFECTIVE_FROM,
    PRICING_SEED,
  });

  /**
   * Single-pass lexer over transformed function source. Comments are dropped;
   * string, template and regex literals are copied through verbatim, so a `//`
   * or `/*` inside SQL text is never mistaken for a comment.
   *
   * The `/` ambiguity (regex vs division) is resolved by tracking whether the
   * previous token can end an expression. `)`, `]` and `}` are read as "can end
   * an expression", so a following `/` is division: the safe direction, because
   * a wrong "division" reading consumes nothing while a wrong "regex" reading
   * would swallow a span of real code.
   *
   * Nothing this lexer consumes is thrown away except comments, whitespace and
   * a separator that is redundant before a closer - every other branch emits the
   * exact slice it read. That is what bounds the damage a mis-read token can do:
   * a swallowed span is still in the hash input verbatim, so it can make two
   * sources hash UNEQUAL that a parser would call equal, but it cannot lose a
   * difference. The one exception is measured and pinned in
   * migrations-checksum-stability.test.ts - see `migrationChecksum`'s docstring.
   */
  const normalise = (source: string): string => {
    const identifierChar = /[A-Za-z0-9_$]/;
    const whitespaceChar = /\s/;
    /** Keywords after which a `/` can only start a regular expression. */
    const regexAfterWord = new Set([
      'case',
      'delete',
      'do',
      'else',
      'in',
      'instanceof',
      'new',
      'of',
      'return',
      'throw',
      'typeof',
      'void',
      'yield',
      'await',
    ]);
    /** Punctuators after which a `/` can only start a regular expression. */
    const regexAfterPunctuator = new Set([
      '{',
      '(',
      '[',
      ';',
      ',',
      '<',
      '>',
      '+',
      '-',
      '*',
      '%',
      '&',
      '|',
      '^',
      '!',
      '~',
      '?',
      ':',
      '=',
    ]);
    const lineTerminator = new Set(['\n', '\r', '\u2028', '\u2029']);

    const out: string[] = [];
    /** Brace depth at which each open `${` substitution started. */
    const substitutionDepth: number[] = [];
    let depth = 0;
    let regexAllowed = true;
    let inTemplate = false;
    let heldSeparator = false;
    let i = 0;

    const emit = (text: string): void => {
      out.push(text);
      heldSeparator = false;
    };

    while (i < source.length) {
      const ch = source.charAt(i);

      if (inTemplate) {
        if (ch === '\\') {
          out.push(source.slice(i, i + 2));
          i += 2;
          continue;
        }
        if (ch === '`') {
          out.push(ch);
          i += 1;
          inTemplate = false;
          regexAllowed = false;
          continue;
        }
        if (ch === '$' && source.charAt(i + 1) === '{') {
          out.push('${');
          substitutionDepth.push(depth);
          depth += 1;
          i += 2;
          inTemplate = false;
          regexAllowed = true;
          continue;
        }
        out.push(ch);
        i += 1;
        continue;
      }

      if (whitespaceChar.test(ch)) {
        i += 1;
        continue;
      }

      if (ch === '/' && source.charAt(i + 1) === '/') {
        i += 2;
        while (i < source.length && !lineTerminator.has(source.charAt(i))) {
          i += 1;
        }
        continue;
      }

      if (ch === '/' && source.charAt(i + 1) === '*') {
        i += 2;
        while (i < source.length && !(source.charAt(i) === '*' && source.charAt(i + 1) === '/')) {
          i += 1;
        }
        i += 2;
        continue;
      }

      if (ch === "'" || ch === '"') {
        const start = i;
        i += 1;
        while (i < source.length) {
          const c = source.charAt(i);
          if (c === '\\') {
            i += 2;
            continue;
          }
          i += 1;
          if (c === ch) {
            break;
          }
        }
        emit(source.slice(start, i));
        regexAllowed = false;
        continue;
      }

      if (ch === '`') {
        emit(ch);
        i += 1;
        inTemplate = true;
        continue;
      }

      if (ch === '/' && regexAllowed) {
        const start = i;
        i += 1;
        let inClass = false;
        while (i < source.length) {
          const c = source.charAt(i);
          if (c === '\\') {
            i += 2;
            continue;
          }
          i += 1;
          if (c === '[') {
            inClass = true;
            continue;
          }
          if (c === ']') {
            inClass = false;
            continue;
          }
          if (c === '/' && !inClass) {
            break;
          }
        }
        while (i < source.length && identifierChar.test(source.charAt(i))) {
          i += 1;
        }
        emit(source.slice(start, i));
        regexAllowed = false;
        continue;
      }

      if (identifierChar.test(ch)) {
        const start = i;
        while (i < source.length && identifierChar.test(source.charAt(i))) {
          i += 1;
        }
        const word = source.slice(start, i);
        emit(word);
        regexAllowed = regexAfterWord.has(word);
        continue;
      }

      if (ch === ';' || ch === ',') {
        // Held, not emitted: dropped again if the next token closes the list or
        // block, which is exactly where a transform may add or remove it.
        //
        // Armed only when the separator actually TRAILS something. A comma that
        // directly follows `[` or another comma is an ELISION, not a redundant
        // separator: `[,]` is a one-element array holding a hole and `[]` is
        // empty, so dropping that comma would cancel a real difference between
        // two sources - measured, and it did until this guard existed.
        // `f(a,)`, `[a, b,]` and `{ k: 1, }` still collapse, which is the whole
        // class a printer is free to vary. A `;` has no elision form - `[;]`
        // and `f(;)` do not parse and `{;}` really is `{}` - so it stays
        // unconditionally droppable, which also keeps every recorded checksum
        // byte-identical.
        const previous = out.at(-1);
        heldSeparator = ch === ';' || (previous !== '[' && previous !== ',');
        out.push(ch);
        i += 1;
        regexAllowed = true;
        continue;
      }

      if (heldSeparator && (ch === ')' || ch === ']' || ch === '}')) {
        out.pop();
      }

      if ((ch === '+' || ch === '-') && source.charAt(i + 1) === ch) {
        emit(ch + ch);
        i += 2;
        regexAllowed = false;
        continue;
      }

      if (ch === '{') {
        depth += 1;
        emit(ch);
        i += 1;
        regexAllowed = true;
        continue;
      }

      if (ch === '}') {
        depth -= 1;
        emit(ch);
        i += 1;
        if (substitutionDepth.at(-1) === depth) {
          substitutionDepth.pop();
          inTemplate = true;
          continue;
        }
        regexAllowed = false;
        continue;
      }

      emit(ch);
      i += 1;
      regexAllowed = regexAfterPunctuator.has(ch);
    }

    // Whitespace inside preserved literals is squeezed here, exactly as the
    // pre-normalisation formula did, so recorded checksums stay unchanged.
    return out.join('').replace(/\s+/g, '');
  };

  return createHash('sha256')
    .update(`${String(migration.id)}\n${migration.name}\n`)
    .update(normalise(migration.up.toString()))
    .update('\n')
    .update(frozenConstants)
    .digest('hex');
}

/**
 * Apply all pending migrations in order, each inside a transaction that also
 * records its id and content checksum in `schema_version`. Idempotent: a
 * second run applies nothing and leaves the schema byte-identical. Throws
 * before applying anything when an already-applied migration's current
 * content no longer matches its recorded checksum.
 */
export function runMigrations(
  db: SqliteDatabase,
  list: readonly Migration[] = migrations,
): MigrationRunResult {
  assertOrdered(list);
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_version (
      id         INTEGER PRIMARY KEY,
      name       TEXT NOT NULL,
      applied_at TEXT NOT NULL,
      checksum   TEXT
    );
  `);
  ensureChecksumColumn(db);
  verifyAppliedChecksums(db, list);
  const appliedBefore = new Set(
    (db.prepare('SELECT id FROM schema_version').all() as Array<{ id: number }>).map((r) => r.id),
  );
  const record = db.prepare(
    'INSERT INTO schema_version (id, name, applied_at, checksum) VALUES (?, ?, ?, ?)',
  );
  const appliedIds: number[] = [];
  for (const migration of list) {
    if (appliedBefore.has(migration.id)) {
      continue;
    }
    db.transaction(() => {
      migration.up(db);
      record.run(
        migration.id,
        migration.name,
        new Date().toISOString(),
        migrationChecksum(migration),
      );
    })();
    appliedIds.push(migration.id);
  }
  return { appliedIds };
}

/**
 * Databases migrated before checksum recording carry the three-column
 * `schema_version`; CREATE TABLE IF NOT EXISTS never alters an existing shape,
 * so the column is added here. It stays nullable: NULL means "applied before
 * checksums existed" until the trust-on-first-verify backfill fills it.
 */
function ensureChecksumColumn(db: SqliteDatabase): void {
  const columns = db
    .prepare("SELECT name FROM pragma_table_info('schema_version')")
    .pluck()
    .all() as string[];
  if (!columns.includes('checksum')) {
    db.exec('ALTER TABLE schema_version ADD COLUMN checksum TEXT;');
  }
}

function verifyAppliedChecksums(db: SqliteDatabase, list: readonly Migration[]): void {
  const byId = new Map(list.map((m) => [m.id, m] as const));
  const rows = db.prepare('SELECT id, checksum FROM schema_version').all() as Array<{
    id: number;
    checksum: string | null;
  }>;
  const backfill = db.prepare('UPDATE schema_version SET checksum = ? WHERE id = ?');
  for (const row of rows) {
    const migration = byId.get(row.id);
    if (migration === undefined) {
      // Applied by a build that knew more migrations than this one; content
      // unknown here, so there is nothing to verify it against.
      continue;
    }
    const current = migrationChecksum(migration);
    if (row.checksum === null) {
      // Trust-on-first-verify backfill: rows written before checksum
      // recording cannot prove what content actually ran (the H-1 edit
      // itself is invisible here - migration 11 repairs that data instead).
      // Recording the current content once makes every FUTURE edit loud.
      backfill.run(current, row.id);
      continue;
    }
    if (row.checksum !== current) {
      throw new Error(
        `Migration ${String(row.id)} (${migration.name}) was edited after being applied: ` +
          'its current content no longer matches the checksum recorded at apply time. ' +
          'An applied migration is immutable - restore its original content and ship the ' +
          'change as a NEW migration instead.',
      );
    }
  }
}

/** Highest applied migration id, or 0 for a virgin database. */
export function currentSchemaVersion(db: SqliteDatabase): number {
  const table = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_version'")
    .get();
  if (table === undefined) {
    return 0;
  }
  const row = db.prepare('SELECT MAX(id) AS version FROM schema_version').get() as {
    version: number | null;
  };
  return row.version ?? 0;
}

/**
 * Refuse a database written by a newer build (R9 / OPS-9). `runMigrations`
 * skips schema_version rows it does not know, so without this check a
 * downgraded build would boot against tables and columns it has never seen,
 * and its writes would silently disagree with what the newer build expects.
 */
export function assertSchemaNotNewer(
  db: SqliteDatabase,
  list: readonly Migration[] = migrations,
): void {
  const version = currentSchemaVersion(db);
  const known = list.reduce((max, migration) => Math.max(max, migration.id), 0);
  if (version > known) {
    throw new Error(
      `Database schema version ${String(version)} is newer than this build knows ` +
        `(${String(known)}): it was written by a newer agenthropic. Run that version, ` +
        'or restore a backup taken before the upgrade.',
    );
  }
}

/** Ids of the migrations in `list` that `db` has not applied yet, in order. */
export function pendingMigrationIds(
  db: SqliteDatabase,
  list: readonly Migration[] = migrations,
): number[] {
  if (currentSchemaVersion(db) === 0) {
    return list.map((migration) => migration.id);
  }
  const applied = new Set(
    (db.prepare('SELECT id FROM schema_version').all() as Array<{ id: number }>).map((r) => r.id),
  );
  return list.filter((migration) => !applied.has(migration.id)).map((migration) => migration.id);
}

function assertOrdered(list: readonly Migration[]): void {
  let previousId = 0;
  for (const migration of list) {
    if (migration.id <= previousId) {
      throw new Error(
        `Migration ids must be strictly increasing: ${migration.id} follows ${previousId}.`,
      );
    }
    previousId = migration.id;
  }
}
