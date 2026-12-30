import { afterEach, describe, expect, it } from 'vitest';
import {
  currentSchemaVersion,
  migrationChecksum,
  migrations,
  runMigrations,
  type Migration,
} from '../src/db/migrations';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { getCostSummary } from '../src/api/queries';
import { createMigratedTempDb, insertSession, type TempDb } from './helpers';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function dumpSchema(db: SqliteDatabase): unknown[] {
  return db
    .prepare(
      `SELECT type, name, tbl_name, sql FROM sqlite_master
       WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name`,
    )
    .all();
}

function pricingRows(db: SqliteDatabase): unknown[] {
  return db
    .prepare(
      `SELECT model, bucket, usd_per_mtok, effective_from FROM model_pricing
       ORDER BY model, bucket, effective_from`,
    )
    .all();
}

const OLD_SEED_EFFECTIVE_FROM = '2026-07-11';
const OLD_PRICING_SEED = [
  { model: 'opus-4-8', inputUsdPerMtok: 5, outputUsdPerMtok: 25 },
  { model: 'sonnet-5', inputUsdPerMtok: 3, outputUsdPerMtok: 15 },
  { model: 'fable-5', inputUsdPerMtok: 10, outputUsdPerMtok: 50 },
  { model: 'haiku-4-5', inputUsdPerMtok: 1, outputUsdPerMtok: 5 },
  { model: '<synthetic>', inputUsdPerMtok: 0, outputUsdPerMtok: 0 },
];

/**
 * Recreate the operator database as the ORIGINAL migration 7 (commit eded0b3)
 * left it: pre-checksum three-column `schema_version` with ids 1..7 recorded,
 * and `model_pricing` holding the original seed - bare model keys and a
 * '2026-07-11' floor. Migrations 1..6 use the real up() functions; only 7's
 * seed was later edited in place, which is the divergence under test
 * (review H-1).
 */
function openOldSeedDb(path: string): SqliteDatabase {
  const db = openDatabase(path);
  db.exec(`
    CREATE TABLE schema_version (
      id         INTEGER PRIMARY KEY,
      name       TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
  const record = db.prepare('INSERT INTO schema_version (id, name, applied_at) VALUES (?, ?, ?)');
  for (const migration of migrations.filter((m) => m.id <= 7)) {
    if (migration.id === 7) {
      db.exec(`
        CREATE TABLE model_pricing (
          model          TEXT NOT NULL,
          bucket         TEXT NOT NULL CHECK (bucket IN ('input','output','cache_read','cache_write_5m','cache_write_1h')),
          usd_per_mtok   REAL NOT NULL,
          effective_from TEXT NOT NULL,
          PRIMARY KEY (model, bucket, effective_from)
        );
      `);
      const insert = db.prepare(
        'INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from) VALUES (?, ?, ?, ?)',
      );
      for (const { model, inputUsdPerMtok, outputUsdPerMtok } of OLD_PRICING_SEED) {
        insert.run(model, 'input', inputUsdPerMtok, OLD_SEED_EFFECTIVE_FROM);
        insert.run(model, 'output', outputUsdPerMtok, OLD_SEED_EFFECTIVE_FROM);
        insert.run(model, 'cache_read', inputUsdPerMtok * 0.1, OLD_SEED_EFFECTIVE_FROM);
        insert.run(model, 'cache_write_5m', inputUsdPerMtok * 1.25, OLD_SEED_EFFECTIVE_FROM);
        insert.run(model, 'cache_write_1h', inputUsdPerMtok * 2.0, OLD_SEED_EFFECTIVE_FROM);
      }
    } else {
      migration.up(db);
    }
    record.run(migration.id, migration.name, '2026-07-11T00:00:00Z');
  }
  return db;
}

describe('migration runner (WP-D3)', () => {
  let temp: TempDb | undefined;

  afterEach(() => {
    temp?.cleanup();
    temp = undefined;
  });

  it('applies all migrations on a virgin database and records their ids', () => {
    temp = createMigratedTempDb();
    const recorded = temp.db
      .prepare('SELECT id, name FROM schema_version ORDER BY id')
      .all() as Array<{ id: number; name: string }>;
    expect(recorded.map((r) => r.id)).toEqual(migrations.map((m) => m.id));
    expect(recorded.map((r) => r.name)).toEqual(migrations.map((m) => m.name));
  });

  it('indexes the two unbounded tables on the retention scan key', () => {
    // WP-D10. Pruning selects by (occurred_at, id) in bounded batches against
    // `events` and `token_usage` - the only two tables that grow without
    // bound. Missing indexes would not change a single row of any result, so
    // nothing else in the suite would notice; the maintenance job would just
    // degrade to a full scan of the largest tables in the database, and do it
    // more slowly the more there is to prune.
    temp = createMigratedTempDb();
    const indexes = temp.db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ?`)
      .pluck();

    expect(indexes.all('events')).toContain('idx_events_occurred_at_id');
    expect(indexes.all('token_usage')).toContain('idx_token_usage_occurred_at_id');
  });

  it('indexes orchestration_edges on both edge endpoints (migration 12)', () => {
    // Review M-5 (index half): the global-DAG edge query filters on
    // parent_agent_id AND child_agent_id, but migration 5 indexed only
    // session_id - so that read was a full scan of the edge table. Like the
    // retention indexes, dropping these changes no result, only its cost.
    temp = createMigratedTempDb();
    const indexes = temp.db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'orchestration_edges'`,
      )
      .pluck()
      .all();
    expect(indexes).toContain('idx_orchestration_edges_parent_agent_id');
    expect(indexes).toContain('idx_orchestration_edges_child_agent_id');
  });

  it('widens the edge-source CHECK to legacy_explore without losing a row (migration 13)', () => {
    // Parser gate #7 emits `legacy_explore` edges; migration 5's CHECK knows
    // only the four structural sources, so SQLite forces a table rebuild.
    // The failure this test defends against: a rebuild that drops persisted
    // edges, loosens the dedup key, or forgets to recreate the indexes.
    const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig13-'));
    const db = openDatabase(join(dir, 'edges.db'));
    try {
      runMigrations(
        db,
        migrations.filter((m) => m.id < 13),
      );
      const insert = db.prepare(
        `INSERT OR IGNORE INTO orchestration_edges
           (session_id, parent_agent_id, child_agent_id, source, instance, host_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      insert.run('s1', 'parent', 'child-a', 'tool_use', 'default', 'host', '2026-08-01T00:00:00Z');
      // Proof the widening is real: the OLD schema rejects the new source.
      // Plain INSERT here - OR IGNORE would swallow the CHECK violation too.
      expect(() =>
        db
          .prepare(
            `INSERT INTO orchestration_edges
               (session_id, parent_agent_id, child_agent_id, source, instance, host_id, created_at)
             VALUES ('s1', 'parent', 'child-b', 'legacy_explore', 'default', 'host', NULL)`,
          )
          .run(),
      ).toThrow(/CHECK/);

      runMigrations(db);

      // The pre-existing row survived the rebuild verbatim...
      expect(
        db.prepare(`SELECT * FROM orchestration_edges WHERE child_agent_id = 'child-a'`).get(),
      ).toMatchObject({ session_id: 's1', source: 'tool_use', created_at: '2026-08-01T00:00:00Z' });
      // ...the new provenance now persists...
      insert.run('s1', 'parent', 'child-b', 'legacy_explore', 'default', 'host', null);
      expect(
        db
          .prepare(`SELECT source FROM orchestration_edges WHERE child_agent_id = 'child-b'`)
          .pluck()
          .get(),
      ).toBe('legacy_explore');
      // ...the UNIQUE dedup key still holds...
      const replay = insert.run(
        's1',
        'parent',
        'child-b',
        'legacy_explore',
        'default',
        'host',
        null,
      );
      expect(replay.changes).toBe(0);
      // ...and DROP TABLE did not eat the three read-path indexes.
      const indexes = db
        .prepare(
          `SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'orchestration_edges'`,
        )
        .pluck()
        .all();
      expect(indexes).toEqual(
        expect.arrayContaining([
          'idx_orchestration_edges_session_id',
          'idx_orchestration_edges_parent_agent_id',
          'idx_orchestration_edges_child_agent_id',
        ]),
      );
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('widens the edge-source CHECK to prompt_id, keeping rows, indexes and the clock trigger (migration 28)', () => {
    // The parser joins an anchorless forked skill through its user turn and
    // labels the edge 'prompt_id'; migration 13's CHECK rejects that word.
    // The rebuild must keep every row, the dedup key, the three read-path
    // indexes AND migration 22's ingest-clock trigger, which DROP TABLE
    // silently takes with it.
    const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig28-'));
    const db = openDatabase(join(dir, 'edges.db'));
    try {
      runMigrations(
        db,
        migrations.filter((m) => m.id < 28),
      );
      const insert = db.prepare(
        `INSERT OR IGNORE INTO orchestration_edges
           (session_id, parent_agent_id, child_agent_id, source, instance, host_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      insert.run(
        's1',
        'parent',
        'child-a',
        'legacy_explore',
        'default',
        'host',
        '2026-11-01T00:00:00Z',
      );
      expect(() =>
        db
          .prepare(
            `INSERT INTO orchestration_edges
               (session_id, parent_agent_id, child_agent_id, source, instance, host_id, created_at)
             VALUES ('s1', 'parent', 'child-b', 'prompt_id', 'default', 'host', NULL)`,
          )
          .run(),
      ).toThrow(/CHECK/);

      expect(runMigrations(db).appliedIds).toEqual([
        28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44,
      ]);

      expect(
        db.prepare(`SELECT * FROM orchestration_edges WHERE child_agent_id = 'child-a'`).get(),
      ).toMatchObject({
        session_id: 's1',
        source: 'legacy_explore',
        created_at: '2026-11-01T00:00:00Z',
      });
      const clockBefore = db.prepare('SELECT seq FROM ingest_clock').pluck().get() as number;
      insert.run('s1', 'parent', 'child-b', 'prompt_id', 'default', 'host', null);
      expect(
        db
          .prepare(`SELECT source FROM orchestration_edges WHERE child_agent_id = 'child-b'`)
          .pluck()
          .get(),
      ).toBe('prompt_id');
      // The recreated trigger still advances the ingest clock on an edge insert.
      expect(db.prepare('SELECT seq FROM ingest_clock').pluck().get()).toBe(clockBefore + 1);
      expect(
        insert.run('s1', 'parent', 'child-b', 'prompt_id', 'default', 'host', null).changes,
      ).toBe(0);
      // A plain INSERT: OR IGNORE would swallow the CHECK violation as well.
      expect(() =>
        db
          .prepare(
            `INSERT INTO orchestration_edges
               (session_id, parent_agent_id, child_agent_id, source, instance, host_id, created_at)
             VALUES ('s1', 'parent', 'child-c', 'guessed', 'default', 'host', NULL)`,
          )
          .run(),
      ).toThrow(/CHECK/);
      const objects = db
        .prepare(`SELECT name FROM sqlite_master WHERE tbl_name = 'orchestration_edges'`)
        .pluck()
        .all();
      expect(objects).toEqual(
        expect.arrayContaining([
          'idx_orchestration_edges_session_id',
          'idx_orchestration_edges_parent_agent_id',
          'idx_orchestration_edges_child_agent_id',
          'orchestration_edges_ingest_seq_insert',
        ]),
      );
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('is idempotent: a second run applies nothing and the schema is identical', () => {
    temp = createMigratedTempDb();
    const firstDump = dumpSchema(temp.db);

    const secondRun = runMigrations(temp.db);

    expect(secondRun.appliedIds).toEqual([]);
    expect(dumpSchema(temp.db)).toEqual(firstDump);
  });

  it('creates all Phase-1 tables', () => {
    temp = createMigratedTempDb();
    const tables = (
      temp.db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
        .all() as Array<{ name: string }>
    ).map((r) => r.name);
    expect(tables).toEqual(
      expect.arrayContaining([
        'events_raw',
        'events',
        'sessions',
        'agents',
        'orchestration_edges',
        'token_usage',
        'model_pricing',
        'schema_version',
      ]),
    );
  });

  it('applies only pending migrations on an upgraded database', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig-'));
    const db = openDatabase(join(dir, 'partial.db'));
    try {
      const first = runMigrations(db, migrations.slice(0, 2));
      expect(first.appliedIds).toEqual([1, 2]);

      const rest = runMigrations(db);
      expect(rest.appliedIds).toEqual(migrations.slice(2).map((m) => m.id));
      expect(currentSchemaVersion(db)).toBe(migrations[migrations.length - 1]?.id);
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  /**
   * Migration 8 repairs databases written before main-transcript usage was
   * attributed at insert time. It is a pure hard join - session_id onto the
   * main agent node that already exists - and never invents a token count.
   */
  it('backfills main-agent attribution onto legacy NULL usage rows (migration 8)', () => {
    temp = createMigratedTempDb();
    const db = temp.db;
    db.exec(`
      INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
        ('sess-legacy', 'p', '2026-07-10T00:00:00Z', '2026-07-10T00:00:00Z', 'active'),
        ('sess-nomain', 'p', '2026-07-10T00:00:00Z', '2026-07-10T00:00:00Z', 'active');
      INSERT INTO agents (id, session_id, type, subagent_type, status, parent_agent_id, first_seen_at, last_seen_at) VALUES
        ('sess-legacy', 'sess-legacy', 'main', NULL, 'working', NULL, '2026-07-10T00:00:00Z', '2026-07-10T00:00:00Z'),
        ('deadbeef', 'sess-nomain', 'subagent', NULL, 'completed', NULL, '2026-07-10T00:00:00Z', '2026-07-10T00:00:00Z');
      INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at) VALUES
        ('sess-legacy', NULL, 'legacy-1', 'claude-fable-5', 'output', 100, 0, '2026-07-10T01:00:00Z'),
        ('sess-legacy', 'deadbeef', 'legacy-2', 'claude-fable-5', 'output', 50, 0, '2026-07-10T01:00:00Z'),
        ('sess-nomain', NULL, 'orphan-1', 'claude-fable-5', 'output', 25, 0, '2026-07-10T01:00:00Z');
    `);

    const backfill = migrations.find((m) => m.name === 'token-usage-main-agent-attribution');
    if (backfill === undefined) {
      throw new Error('migration token-usage-main-agent-attribution is missing');
    }
    backfill.up(db);

    const attribution = db
      .prepare('SELECT message_id, agent_id FROM token_usage ORDER BY message_id')
      .all() as Array<{ message_id: string; agent_id: string | null }>;
    expect(attribution).toEqual([
      { message_id: 'legacy-1', agent_id: 'sess-legacy' }, // main turn, now attributed
      { message_id: 'legacy-2', agent_id: 'deadbeef' }, // already attributed, untouched
      { message_id: 'orphan-1', agent_id: null }, // no main node to join - stays honest
    ]);

    // Re-running it is a no-op (the runner records it, but data migrations must
    // be safe to replay regardless).
    backfill.up(db);
    expect(
      db.prepare('SELECT message_id, agent_id FROM token_usage ORDER BY message_id').all(),
    ).toEqual(attribution);
  });

  it('rejects a migration list whose ids are not strictly increasing', () => {
    temp = createMigratedTempDb();
    const bad: Migration[] = [
      { id: 2, name: 'b', up: () => undefined },
      { id: 1, name: 'a', up: () => undefined },
    ];
    expect(() => runMigrations(temp!.db, bad)).toThrow(/strictly increasing/);
  });

  it('rolls back a failing migration atomically', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig-fail-'));
    const db = openDatabase(join(dir, 'fail.db'));
    try {
      const failing: Migration[] = [
        {
          id: 1,
          name: 'boom',
          up(target) {
            target.exec('CREATE TABLE half_done (id INTEGER PRIMARY KEY);');
            throw new Error('boom');
          },
        },
      ];
      expect(() => runMigrations(db, failing)).toThrow('boom');
      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'half_done'")
        .all();
      expect(tables).toEqual([]);
      expect(currentSchemaVersion(db)).toBe(0);
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('currentSchemaVersion is 0 before any migration ran', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig-virgin-'));
    const db = openDatabase(join(dir, 'virgin.db'));
    try {
      expect(currentSchemaVersion(db)).toBe(0);
    } finally {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  /**
   * Review H-1: migration 7's seed was edited in place after the operator
   * database applied it. Migration 11 must converge BOTH histories - a
   * database that ran the original 7 and a fresh database that ran the
   * current 7 - onto row-identical pricing.
   */
  describe('model_pricing seed convergence (migration 11)', () => {
    it('converges a database that applied the ORIGINAL migration 7 to match a fresh database', () => {
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig-oldseed-'));
      const db = openOldSeedDb(join(dir, 'operator.db'));
      try {
        // An operator-authored row shares the old floor but not the old keys;
        // convergence must never touch it.
        db.prepare(
          'INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from) VALUES (?, ?, ?, ?)',
        ).run('my-local-model', 'input', 7, OLD_SEED_EFFECTIVE_FROM);

        const result = runMigrations(db);
        expect(result.appliedIds).toEqual(migrations.filter((m) => m.id > 7).map((m) => m.id));

        temp = createMigratedTempDb();
        const rows = pricingRows(db) as Array<{ model: string; effective_from: string }>;
        expect(rows.filter((r) => r.model === 'my-local-model')).toHaveLength(1);
        expect(rows.filter((r) => r.model !== 'my-local-model')).toEqual(pricingRows(temp.db));

        // Not one row of the original seed's shape survives: bare keys are
        // gone entirely, and '<synthetic>' no longer carries the old floor.
        const staleKeys = rows.filter((r) =>
          ['opus-4-8', 'sonnet-5', 'fable-5', 'haiku-4-5'].includes(r.model),
        );
        expect(staleKeys).toEqual([]);
        const staleSynthetic = rows.filter(
          (r) => r.model === '<synthetic>' && r.effective_from === OLD_SEED_EFFECTIVE_FROM,
        );
        expect(staleSynthetic).toEqual([]);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('replaying migration 11 on a fresh database changes nothing', () => {
      // The fixture stops at migration 13 deliberately. Migration 11's upsert
      // targets (model, bucket, effective_from) using the PRE-canonical seed
      // spelling; once migration 14 canonicalizes that column at write time,
      // the conflict target no longer matches the stored row, so the upsert
      // would insert a duplicate and then collide on the primary key when the
      // trigger rewrote it. That is the exact trap db/pricing.ts's write path
      // sidesteps by canonicalizing BEFORE the statement runs, and it cannot
      // arise in production: the runner never replays an applied migration,
      // and any database on which 11 can still run predates the triggers.
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig11-replay-'));
      const db = openDatabase(join(dir, 'replay.db'));
      try {
        runMigrations(
          db,
          migrations.filter((m) => m.id < 14),
        );
        const before = pricingRows(db);
        const convergence = migrations.find((m) => m.name === 'model-pricing-seed-convergence');
        if (convergence === undefined) {
          throw new Error('migration model-pricing-seed-convergence is missing');
        }
        convergence.up(db);
        expect(pricingRows(db)).toEqual(before);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  /**
   * Review M-21: dated-price resolution exists twice - core compares instants
   * in epoch milliseconds, the API's priced CTE compares `effective_from <=
   * occurred_at` as BINARY-collated TEXT. They agree only while the stored
   * text sorts chronologically, which mixed spellings of one instant break.
   * Migration 14 makes the column hold ONE canonical spelling,
   * `YYYY-MM-DDTHH:mm:ss.sssZ`, on both histories: the rows already stored and
   * every row written afterwards, including by the sqlite3 CLI.
   */
  describe('canonical effective_from (migration 14)', () => {
    const TRIGGERS = [
      'model_pricing_effective_from_canonical_insert',
      'model_pricing_effective_from_canonical_update',
      'model_pricing_effective_from_guard_insert',
      'model_pricing_effective_from_guard_update',
    ];

    /** A database migrated to the state right BEFORE migration 14 ran. */
    function openPreCanonicalDb(dir: string): SqliteDatabase {
      const db = openDatabase(join(dir, 'pre-canonical.db'));
      runMigrations(
        db,
        migrations.filter((m) => m.id < 14),
      );
      return db;
    }

    function insertRate(
      db: SqliteDatabase,
      model: string,
      usd: number,
      effectiveFrom: string,
    ): void {
      db.prepare(
        'INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from) VALUES (?, ?, ?, ?)',
      ).run(model, 'input', usd, effectiveFrom);
    }

    function effectiveFromValues(db: SqliteDatabase, model: string): unknown[] {
      return db
        .prepare('SELECT effective_from FROM model_pricing WHERE model = ? ORDER BY effective_from')
        .pluck()
        .all(model);
    }

    it('rewrites the seeded bare dates and installs the write-time triggers on a fresh database', () => {
      temp = createMigratedTempDb();
      const stored = temp.db
        .prepare('SELECT DISTINCT effective_from FROM model_pricing')
        .pluck()
        .all();
      // Migration 7 seeds '2026-01-01'; PRICING_SEED_EFFECTIVE_FROM itself is
      // frozen (it is hashed into every migration's checksum, so editing it
      // would brick an operator database), and migration 14 is what makes the
      // END STATE canonical on both the fresh and the upgraded path.
      expect(stored).toEqual(['2026-01-01T00:00:00.000Z']);

      // Scoped to migration 14's own trigger family by name, not to the whole
      // `model_pricing` table: migration 16 hangs the rollup's pricing-recompute
      // triggers off the same table, and they are asserted exhaustively in their
      // own block below. The list stays an exact `toEqual` so a trigger going
      // missing still fails here.
      const triggers = temp.db
        .prepare(
          `SELECT name FROM sqlite_master
            WHERE type = 'trigger' AND tbl_name = 'model_pricing'
              AND name LIKE 'model_pricing_effective_from_%'
            ORDER BY name`,
        )
        .pluck()
        .all();
      expect(triggers).toEqual(TRIGGERS);
    });

    it('canonicalizes an operator database written under the ORIGINAL seed and its hand-typed rows', () => {
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig14-operator-'));
      const db = openOldSeedDb(join(dir, 'operator.db'));
      try {
        // Exactly what the documented cross-connection write path produces: an
        // operator typing rates into the sqlite3 CLI, in the spellings a human
        // types. Both denote instants the old text comparison ordered wrongly.
        insertRate(db, 'my-local-model', 7, '2026-09-01');
        insertRate(db, 'my-local-model', 9, '2026-10-01T02:00:00+02:00');

        runMigrations(db);

        expect(effectiveFromValues(db, 'my-local-model')).toEqual([
          '2026-09-01T00:00:00.000Z',
          '2026-10-01T00:00:00.000Z', // the offset was converted, not stripped
        ]);
        // The pre-existing seed rows converged onto the same canonical form a
        // fresh database gets - the two histories are row-identical.
        temp = createMigratedTempDb();
        const rows = pricingRows(db) as Array<{ model: string }>;
        expect(rows.filter((r) => r.model !== 'my-local-model')).toEqual(pricingRows(temp.db));
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('collapses two spellings of one instant that carry the SAME rate', () => {
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig14-collapse-'));
      const db = openPreCanonicalDb(dir);
      try {
        insertRate(db, 'dup-model', 12, '2026-05-01');
        insertRate(db, 'dup-model', 12, '2026-05-01T00:00:00Z');

        runMigrations(db);

        // No dollar changes, and the composite primary key could not hold both
        // rows once they spell the instant the same way.
        expect(
          db
            .prepare(
              `SELECT usd_per_mtok, effective_from FROM model_pricing WHERE model = 'dup-model'`,
            )
            .all(),
        ).toEqual([{ usd_per_mtok: 12, effective_from: '2026-05-01T00:00:00.000Z' }]);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('halts, without touching a row, when two spellings of one instant carry DIFFERENT rates', () => {
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig14-conflict-'));
      const db = openPreCanonicalDb(dir);
      try {
        insertRate(db, 'conflict-model', 12, '2026-05-01');
        insertRate(db, 'conflict-model', 20, '2026-05-01T00:00:00Z');

        // Which rate was ever in force is unknowable from here; picking either
        // would invent dollars, so the migration refuses.
        expect(() => runMigrations(db)).toThrow(/conflicting rates/);
        expect(currentSchemaVersion(db)).toBe(13);
        expect(effectiveFromValues(db, 'conflict-model')).toEqual([
          '2026-05-01',
          '2026-05-01T00:00:00Z',
        ]);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('halts on a stored value that is not an unambiguous instant', () => {
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig14-unparseable-'));
      const db = openPreCanonicalDb(dir);
      try {
        // SQLite would read this as a Julian day number and date the rate to
        // 4707 BC. Guessing is the failure this project refuses: name the row
        // and stop.
        insertRate(db, 'bad-model', 4, '2026');

        expect(() => runMigrations(db)).toThrow(
          /model=bad-model, bucket=input.*not an\s+unambiguous instant/s,
        );
        expect(currentSchemaVersion(db)).toBe(13);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('halts on a stored date the calendar does not have', () => {
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig14-nonexistent-day-'));
      const db = openPreCanonicalDb(dir);
      try {
        // Both date parsers roll '2026-02-30' into March 2 rather than
        // failing, so a typo would silently move the day a rate takes effect.
        insertRate(db, 'feb30-model', 4, '2026-02-30');

        expect(() => runMigrations(db)).toThrow(/not an\s+unambiguous instant/s);
        expect(currentSchemaVersion(db)).toBe(13);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('canonicalizes and guards writes made afterwards through raw SQL', () => {
      // The operator's sqlite3 CLI knows nothing about the canonical form -
      // that is precisely why the invariant lives in the database rather than
      // in the server's write path.
      temp = createMigratedTempDb();
      insertRate(temp.db, 'cli-model', 7, '2026-09-01');
      insertRate(temp.db, 'cli-model', 8, '2026-10-01T02:00:00+02:00');
      expect(effectiveFromValues(temp.db, 'cli-model')).toEqual([
        '2026-09-01T00:00:00.000Z',
        '2026-10-01T00:00:00.000Z',
      ]);

      // An UPDATE is guarded and canonicalized the same way as an INSERT...
      temp.db
        .prepare(
          `UPDATE model_pricing SET effective_from = '2026-11-01'
             WHERE model = 'cli-model' AND effective_from = '2026-09-01T00:00:00.000Z'`,
        )
        .run();
      expect(effectiveFromValues(temp.db, 'cli-model')).toEqual([
        '2026-10-01T00:00:00.000Z',
        '2026-11-01T00:00:00.000Z',
      ]);
      // ...and a rate correction that does not touch effective_from still works.
      const corrected = temp.db
        .prepare(`UPDATE model_pricing SET usd_per_mtok = 9 WHERE model = 'cli-model'`)
        .run();
      expect(corrected.changes).toBe(2);

      // A spelling that does not denote one instant is rejected outright.
      expect(() => insertRate(temp!.db, 'cli-model', 7, '2026-09-01T00:00:00')).toThrow(
        /must be a bare UTC date or a zoned ISO-8601 instant/,
      );
      expect(() =>
        temp!.db
          .prepare(`UPDATE model_pricing SET effective_from = 'now' WHERE model = 'cli-model'`)
          .run(),
      ).toThrow(/must be a bare UTC date or a zoned ISO-8601 instant/);
      expect(effectiveFromValues(temp.db, 'cli-model')).toEqual([
        '2026-10-01T00:00:00.000Z',
        '2026-11-01T00:00:00.000Z',
      ]);

      // Two spellings of ONE instant are a duplicate rate, and the primary key
      // says so loudly instead of storing the instant twice.
      expect(() => insertRate(temp!.db, 'cli-model', 7, '2026-11-01T00:00:00Z')).toThrow(
        /UNIQUE|PRIMARY/,
      );
    });
  });

  /**
   * Migration 15 is the OTHER operand of the same comparison migration 14
   * fixed. `mp.effective_from <= tu.occurred_at` has two sides, and
   * canonicalizing one of them fixes only the spellings the operator types;
   * `token_usage.occurred_at` arrived verbatim from the JSONL. The parity
   * suite pinned the consequence as `offset-form-occurred-at` - core priced a
   * row at the rate the halt gate approved while the API reported the same
   * tokens as unpriced - and this migration is what graduated that pin.
   */
  describe('canonical occurred_at (migration 15)', () => {
    /** A database migrated to the state right BEFORE migration 15 ran. */
    function openPreCanonicalUsageDb(dir: string): SqliteDatabase {
      const db = openDatabase(join(dir, 'pre-canonical-usage.db'));
      runMigrations(
        db,
        migrations.filter((m) => m.id < 15),
      );
      db.exec(
        `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
         VALUES ('sess-oa', 'p', '2026-07-10T00:00:00Z', '2026-07-10T00:00:00Z', 'active')`,
      );
      return db;
    }

    /**
     * Raw SQL on purpose, and on a pre-15 database on purpose: the point of
     * the migration is that rows written by a writer that knows nothing about
     * the canonical form get repaired, so seeding through the canonicalizing
     * JS path would test nothing.
     */
    function insertUsage(db: SqliteDatabase, messageId: string, occurredAt: string): void {
      db.prepare(
        `INSERT INTO token_usage
           (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
         VALUES ('sess-oa', NULL, ?, 'claude-fable-5', 'input', 100, 0, ?)`,
      ).run(messageId, occurredAt);
    }

    function occurredAtValues(db: SqliteDatabase): unknown[] {
      return db.prepare('SELECT occurred_at FROM token_usage ORDER BY message_id').pluck().all();
    }

    function withPreCanonicalDb(slug: string, body: (db: SqliteDatabase) => void): void {
      const dir = mkdtempSync(join(tmpdir(), `agenthropic-mig15-${slug}-`));
      const db = openPreCanonicalUsageDb(dir);
      try {
        body(db);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    }

    it('rewrites every stored spelling to the one whose text order is its clock order', () => {
      withPreCanonicalDb('backfill', (db) => {
        // The pinned defect itself: as an instant this is an hour AFTER
        // 2026-03-01T00:00:00Z, but its '2026-02-…' prefix sorts BELOW it, so
        // the priced CTE found no applicable rate at all.
        insertUsage(db, 'a-offset', '2026-02-28T20:00:00-05:00');
        // Second-precision, the form the fixtures write.
        insertUsage(db, 'b-plain', '2026-03-01T09:30:00Z');
        // A bare UTC date - what a hand-written or legacy row can carry.
        insertUsage(db, 'c-bare', '2026-03-02');
        // Already canonical: the loop must leave it exactly alone rather than
        // rewriting it to an equal value, which is what makes a replay a no-op.
        insertUsage(db, 'd-canonical', '2026-03-03T00:00:00.000Z');

        runMigrations(db);

        expect(occurredAtValues(db)).toEqual([
          '2026-03-01T01:00:00.000Z',
          '2026-03-01T09:30:00.000Z',
          '2026-03-02T00:00:00.000Z',
          '2026-03-03T00:00:00.000Z',
        ]);
      });
    });

    it('leaves a NULL occurred_at alone instead of inventing an instant for it', () => {
      withPreCanonicalDb('null', (db) => {
        db.prepare(
          `INSERT INTO token_usage
             (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
           VALUES ('sess-oa', NULL, 'no-time', 'claude-fable-5', 'input', 100, 0, NULL)`,
        ).run();

        runMigrations(db);

        expect(occurredAtValues(db)).toEqual([null]);
      });
    });

    it('halts on a stored value that is not an unambiguous instant', () => {
      withPreCanonicalDb('unparseable', (db) => {
        // SQLite would read a bare '2026' as a Julian day number. A usage
        // timestamp is never guessed: name the row and stop.
        insertUsage(db, 'bad', '2026');

        expect(() => runMigrations(db)).toThrow(/id=\d+.*not an unambiguous instant/s);
        // Nothing was rewritten and the version did not advance - a halted
        // migration must leave a database exactly where it found it.
        expect(currentSchemaVersion(db)).toBe(14);
        expect(occurredAtValues(db)).toEqual(['2026']);
      });
    });

    it('halts on a stored date the calendar does not have', () => {
      withPreCanonicalDb('nonexistent-day', (db) => {
        // Both date parsers roll '2026-02-30' forward into March rather than
        // failing, which would file the spend under a day nothing happened on
        // and expire it from retention on the wrong date.
        insertUsage(db, 'feb30', '2026-02-30T00:00:00Z');

        expect(() => runMigrations(db)).toThrow(/not an unambiguous instant/s);
        expect(currentSchemaVersion(db)).toBe(14);
      });
    });

    it('makes a non-canonical value unstorable from here on, whatever writes it', () => {
      temp = createMigratedTempDb();
      insertSession(temp.db, 'sess-oa');
      const db = temp.db;

      // The AFTER-INSERT trigger rewrites what raw SQL spells non-canonically,
      // so the storage invariant does not depend on one module remembering.
      insertUsage(db, 'raw-offset', '2026-02-28T20:00:00-05:00');
      expect(occurredAtValues(db)).toEqual(['2026-03-01T01:00:00.000Z']);

      // ...and on UPDATE too, which is the path an operator at the sqlite3 CLI
      // actually takes.
      db.prepare(
        `UPDATE token_usage SET occurred_at = '2026-04-01T06:00:00+02:00' WHERE message_id = 'raw-offset'`,
      ).run();
      expect(occurredAtValues(db)).toEqual(['2026-04-01T04:00:00.000Z']);

      // A value that denotes no instant is refused rather than coerced.
      expect(() => insertUsage(db, 'raw-bad', 'now')).toThrow(
        /occurred_at must be NULL, a bare UTC date, or a zoned ISO-8601 instant/,
      );
      expect(() =>
        db
          .prepare(`UPDATE token_usage SET occurred_at = '2026-13-01' WHERE message_id = ?`)
          .run('raw-offset'),
      ).toThrow(/occurred_at must be NULL/);
      expect(occurredAtValues(db)).toEqual(['2026-04-01T04:00:00.000Z']);
    });
  });

  /**
   * Review H-1 (checksum half): `runMigrations` skips by recorded id alone, so
   * nothing used to notice when an already-applied migration's content was
   * edited in place. Every applied migration now records a content checksum
   * that is re-verified on every run.
   */
  describe('migration content integrity (checksums)', () => {
    it('records a content checksum for every migration it applies', () => {
      temp = createMigratedTempDb();
      const rows = temp.db
        .prepare('SELECT id, checksum FROM schema_version ORDER BY id')
        .all() as Array<{ id: number; checksum: string | null }>;
      expect(rows).toHaveLength(migrations.length);
      for (const row of rows) {
        const migration = migrations.find((m) => m.id === row.id);
        if (migration === undefined) {
          throw new Error(`unexpected schema_version row ${String(row.id)}`);
        }
        expect(row.checksum).toBe(migrationChecksum(migration));
      }
    });

    it('backfills trust-on-first-verify checksums onto a pre-checksum database', () => {
      // The operator database predates checksum recording (three-column
      // schema_version, NULL-less to the extent it has no checksum column at
      // all). What content actually ran there is unrecoverable, so the
      // CURRENT content is recorded once - only future edits are detectable.
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig-backfill-'));
      const db = openOldSeedDb(join(dir, 'operator.db'));
      try {
        runMigrations(db);
        const rows = db
          .prepare('SELECT id, checksum FROM schema_version ORDER BY id')
          .all() as Array<{ id: number; checksum: string | null }>;
        expect(rows).toHaveLength(migrations.length);
        for (const row of rows) {
          const migration = migrations.find((m) => m.id === row.id);
          if (migration === undefined) {
            throw new Error(`unexpected schema_version row ${String(row.id)}`);
          }
          expect(row.checksum).toBe(migrationChecksum(migration));
        }
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('throws loudly, before applying anything, when an applied migration was edited in place', () => {
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig-edited-'));
      const db = openDatabase(join(dir, 'edited.db'));
      try {
        runMigrations(db, [
          {
            id: 1,
            name: 'first',
            up(d) {
              d.exec('CREATE TABLE t1 (id INTEGER PRIMARY KEY);');
            },
          },
        ]);
        const edited: Migration[] = [
          {
            id: 1,
            name: 'first',
            up(d) {
              d.exec("CREATE TABLE t1 (id INTEGER PRIMARY KEY, sneaky TEXT DEFAULT 'x');");
            },
          },
          {
            id: 2,
            name: 'second',
            up(d) {
              d.exec('CREATE TABLE t2 (id INTEGER PRIMARY KEY);');
            },
          },
        ];
        expect(() => runMigrations(db, edited)).toThrow(
          /Migration 1 \(first\) was edited after being applied/,
        );
        // Fail-fast: the pending migration 2 was never applied.
        const t2 = db.prepare("SELECT name FROM sqlite_master WHERE name = 't2'").all();
        expect(t2).toEqual([]);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('tolerates formatting-only differences in an applied migration', () => {
      // The checksum normalises whitespace (and, since review H-1, comments)
      // away before hashing, so a reformat never bricks a healthy database.
      // Only the whitespace half is provable here: this file is compiled by
      // vitest, whose transform deletes comments before `up.toString()` can see
      // them, so a comment written below would never reach the hash under ANY
      // revision of `migrationChecksum`. The comment half is proved instead in
      // `migrations-checksum-stability.test.ts`, which feeds the hash source
      // text directly rather than through this file's transform.
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig-reformat-'));
      const db = openDatabase(join(dir, 'reformat.db'));
      try {
        runMigrations(db, [
          {
            id: 1,
            name: 'first',
            up(d) {
              const sql = 'CREATE TABLE t1 (id INTEGER PRIMARY KEY);';
              d.exec(sql);
            },
          },
        ]);
        const reformatted: Migration[] = [
          {
            id: 1,
            name: 'first',
            up(d) {
              const sql = 'CREATE TABLE t1 (id INTEGER PRIMARY KEY);';

              d.exec(sql);
            },
          },
        ];
        expect(runMigrations(db, reformatted).appliedIds).toEqual([]);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('skips verification for applied ids the current list does not know', () => {
      // A database touched by a NEWER build must still open under this one:
      // content this build never shipped cannot be verified against anything.
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig-unknown-'));
      const db = openDatabase(join(dir, 'unknown.db'));
      try {
        const first: Migration = {
          id: 1,
          name: 'a',
          up(d) {
            d.exec('CREATE TABLE ta (id INTEGER PRIMARY KEY);');
          },
        };
        const second: Migration = {
          id: 2,
          name: 'b',
          up(d) {
            d.exec('CREATE TABLE tb (id INTEGER PRIMARY KEY);');
          },
        };
        runMigrations(db, [first, second]);
        expect(runMigrations(db, [first]).appliedIds).toEqual([]);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  /**
   * Migration 18: explicit five-bucket rows for the two model ids the real
   * corpus uses and the seed never named (`claude-opus-5`, `claude-fable-5-1`).
   * The finding is in docs/measurement/time-to-understand-log.md section 0.4:
   * 52 of 60 sessions refused by the halt gate for want of these rows.
   */
  /**
   * Migration 18's cases assert that it "applies only itself"; with 19 appended
   * to the exported list that stays true only when the run is bounded here.
   */
  const throughMigration18 = migrations.filter((m) => m.id <= 18);

  describe('migration 18 (model-pricing-opus-5-fable-5-1)', () => {
    const FLOOR = '2026-01-01T00:00:00.000Z';
    const OFFICIAL_RATES: ReadonlyArray<{ model: string; bucket: string; usd_per_mtok: number }> = [
      // https://platform.claude.com/docs/en/about-claude/pricing, fetched 2026-09-10.
      { model: 'claude-fable-5-1', bucket: 'cache_read', usd_per_mtok: 0.25 },
      { model: 'claude-fable-5-1', bucket: 'cache_write_1h', usd_per_mtok: 20 },
      { model: 'claude-fable-5-1', bucket: 'cache_write_5m', usd_per_mtok: 12.5 },
      { model: 'claude-fable-5-1', bucket: 'input', usd_per_mtok: 10 },
      { model: 'claude-fable-5-1', bucket: 'output', usd_per_mtok: 50 },
      { model: 'claude-opus-5', bucket: 'cache_read', usd_per_mtok: 0.5 },
      { model: 'claude-opus-5', bucket: 'cache_write_1h', usd_per_mtok: 10 },
      { model: 'claude-opus-5', bucket: 'cache_write_5m', usd_per_mtok: 6.25 },
      { model: 'claude-opus-5', bucket: 'input', usd_per_mtok: 5 },
      { model: 'claude-opus-5', bucket: 'output', usd_per_mtok: 25 },
    ];

    function corpusModelRows(db: SqliteDatabase): unknown[] {
      return db
        .prepare(
          `SELECT model, bucket, usd_per_mtok, effective_from FROM model_pricing
            WHERE model IN ('claude-opus-5', 'claude-fable-5-1')
            ORDER BY model, bucket, effective_from`,
        )
        .all();
    }

    function withSchema17Db(slug: string, body: (db: SqliteDatabase) => void): void {
      const dir = mkdtempSync(join(tmpdir(), `agenthropic-mig18-${slug}-`));
      const db = openDatabase(join(dir, 'v17.db'));
      try {
        runMigrations(
          db,
          migrations.filter((m) => m.id <= 17),
        );
        expect(currentSchemaVersion(db)).toBe(17);
        body(db);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    }

    it('seeds both corpus model ids with the official per-bucket rates at the canonical floor', () => {
      temp = createMigratedTempDb();
      expect(corpusModelRows(temp.db)).toEqual(
        OFFICIAL_RATES.map((row) => ({ ...row, effective_from: FLOOR })),
      );
    });

    it('writes cache_read explicitly because Fable 5.1 does not follow the 0.1x derivation', () => {
      // Migrations 7 and 11 derive cache_read as 0.1 x input. Fable 5.1's
      // published cache-read rate is 0.025 x input; a derived row would have
      // priced every one of its cache reads four times too high. Opus 5 does
      // follow the derivation, so the two models together prove the rows are
      // copied from the source, not computed.
      temp = createMigratedTempDb();
      const rate = temp.db
        .prepare('SELECT usd_per_mtok FROM model_pricing WHERE model = ? AND bucket = ?')
        .pluck();
      expect(rate.get('claude-fable-5-1', 'cache_read')).toBe(0.25);
      expect(rate.get('claude-fable-5-1', 'cache_read')).not.toBe(
        (rate.get('claude-fable-5-1', 'input') as number) * 0.1,
      );
      expect(rate.get('claude-opus-5', 'cache_read')).toBe(
        (rate.get('claude-opus-5', 'input') as number) * 0.1,
      );
    });

    it('applies only itself on a schema-17 database and leaves every seed row byte-identical', () => {
      withSchema17Db('append', (db) => {
        const before = pricingRows(db);
        expect(before).toHaveLength(25);

        expect(runMigrations(db, throughMigration18).appliedIds).toEqual([18]);

        const after = pricingRows(db) as Array<{ model: string }>;
        expect(after).toHaveLength(35);
        expect(
          after.filter((r) => r.model !== 'claude-opus-5' && r.model !== 'claude-fable-5-1'),
        ).toEqual(before);
        // Second run: nothing pending, nothing rewritten.
        expect(runMigrations(db, throughMigration18).appliedIds).toEqual([]);
        expect(pricingRows(db)).toEqual(after);
      });
    });

    it('converges an operator placeholder at the floor to the official rate and leaves other instants alone', () => {
      withSchema17Db('operator-rows', (db) => {
        // The measurement log's scratch-database workaround: copy the nearest
        // seeded model's rows under the corpus id. That leaves Fable 5.1's
        // cache_read at 1.0 (10 x 0.1), which migration 18 must overwrite -
        // and must be able to, which is why its floor is spelled canonically.
        db.exec(
          `INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from)
           SELECT 'claude-fable-5-1', bucket, usd_per_mtok, effective_from
             FROM model_pricing WHERE model = 'claude-fable-5'`,
        );
        // A genuinely operator-authored rate change at a later instant.
        db.prepare(
          'INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from) VALUES (?, ?, ?, ?)',
        ).run('claude-opus-5', 'input', 7, '2026-10-01');

        expect(runMigrations(db, throughMigration18).appliedIds).toEqual([18]);

        expect(corpusModelRows(db)).toEqual([
          ...OFFICIAL_RATES.filter((r) => r.model === 'claude-fable-5-1').map((row) => ({
            ...row,
            effective_from: FLOOR,
          })),
          {
            model: 'claude-opus-5',
            bucket: 'cache_read',
            usd_per_mtok: 0.5,
            effective_from: FLOOR,
          },
          {
            model: 'claude-opus-5',
            bucket: 'cache_write_1h',
            usd_per_mtok: 10,
            effective_from: FLOOR,
          },
          {
            model: 'claude-opus-5',
            bucket: 'cache_write_5m',
            usd_per_mtok: 6.25,
            effective_from: FLOOR,
          },
          { model: 'claude-opus-5', bucket: 'input', usd_per_mtok: 5, effective_from: FLOOR },
          {
            model: 'claude-opus-5',
            bucket: 'input',
            usd_per_mtok: 7,
            effective_from: '2026-10-01T00:00:00.000Z',
          },
          { model: 'claude-opus-5', bucket: 'output', usd_per_mtok: 25, effective_from: FLOOR },
        ]);
      });
    });

    it('re-prices usage already stored for the new models through the rollup pricing trigger', () => {
      withSchema17Db('rollup', (db) => {
        // A usage row for an unpriced model can exist at schema 17 only by a
        // hand write (the ingest halt gate refuses the session whole), but the
        // rollup must still follow the table: migration 16's AFTER INSERT ON
        // model_pricing trigger rebuilds the slice, so the row moves from the
        // unpriced key ('' rate) to the floor rate with no re-ingest.
        insertSession(db, 'sess-18');
        db.prepare(
          `INSERT INTO token_usage
             (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
           VALUES ('sess-18', NULL, 'msg-18', 'claude-opus-5', 'input', 1000, 0, '2026-09-01T00:00:00.000Z')`,
        ).run();
        const rollupRates = (): unknown[] =>
          db
            .prepare(
              `SELECT rate_effective_from, tokens FROM token_usage_rollup
                WHERE model = 'claude-opus-5' AND bucket = 'input'`,
            )
            .all();
        expect(rollupRates()).toEqual([{ rate_effective_from: '', tokens: 1000 }]);

        expect(runMigrations(db, throughMigration18).appliedIds).toEqual([18]);

        expect(rollupRates()).toEqual([{ rate_effective_from: FLOOR, tokens: 1000 }]);
      });
    });
  });

  /**
   * Migration 19: explicit five-bucket rows for `claude-opus-5-5`, the one
   * model id the 2026-09-26 real-corpus boot found missing
   * (docs/measurement/time-to-understand-log.md section 0.6: 27 of 61 sessions
   * refused by the halt gate for want of these rows). Same shape and same
   * guarantees as migration 18, proven the same way.
   */
  const throughMigration19 = migrations.filter((m) => m.id <= 19);
  // Migration 20's own tests stop the runner at 20: an unbounded run would
  // also apply every later migration, and "applied [20]" is the claim.
  const throughMigration20 = migrations.filter((m) => m.id <= 20);

  describe('migration 19 (model-pricing-opus-5-5)', () => {
    const FLOOR = '2026-01-01T00:00:00.000Z';
    const OFFICIAL_RATES: ReadonlyArray<{ model: string; bucket: string; usd_per_mtok: number }> = [
      // https://platform.claude.com/docs/en/about-claude/pricing, fetched 2026-09-26.
      { model: 'claude-opus-5-5', bucket: 'cache_read', usd_per_mtok: 0.2 },
      { model: 'claude-opus-5-5', bucket: 'cache_write_1h', usd_per_mtok: 8 },
      { model: 'claude-opus-5-5', bucket: 'cache_write_5m', usd_per_mtok: 5 },
      { model: 'claude-opus-5-5', bucket: 'input', usd_per_mtok: 4 },
      { model: 'claude-opus-5-5', bucket: 'output', usd_per_mtok: 20 },
    ];

    function opus55Rows(db: SqliteDatabase): unknown[] {
      return db
        .prepare(
          `SELECT model, bucket, usd_per_mtok, effective_from FROM model_pricing
            WHERE model = 'claude-opus-5-5'
            ORDER BY model, bucket, effective_from`,
        )
        .all();
    }

    function withSchema18Db(slug: string, body: (db: SqliteDatabase) => void): void {
      const dir = mkdtempSync(join(tmpdir(), `agenthropic-mig19-${slug}-`));
      const db = openDatabase(join(dir, 'v18.db'));
      try {
        runMigrations(db, throughMigration18);
        expect(currentSchemaVersion(db)).toBe(18);
        body(db);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    }

    it('seeds claude-opus-5-5 with the official per-bucket rates at the canonical floor', () => {
      // The fresh database is at the latest schema; migration 20 touches only
      // claude-sonnet-5, so the opus-5-5 rows read exactly as 19 wrote them.
      temp = createMigratedTempDb();
      expect(currentSchemaVersion(temp.db)).toBe(44);
      expect(opus55Rows(temp.db)).toEqual(
        OFFICIAL_RATES.map((row) => ({ ...row, effective_from: FLOOR })),
      );
    });

    it('writes cache_read explicitly because Opus 5.5 follows neither the 0.1x nor the 0.025x rule', () => {
      // The seed derives cache_read as 0.1 x input; Fable 5.1 (migration 18)
      // is 0.025x. Opus 5.5's published rate is 0.05x input - a third ratio,
      // which is why the row is copied from the source, not computed.
      temp = createMigratedTempDb();
      const rate = temp.db
        .prepare('SELECT usd_per_mtok FROM model_pricing WHERE model = ? AND bucket = ?')
        .pluck();
      const input = rate.get('claude-opus-5-5', 'input') as number;
      expect(rate.get('claude-opus-5-5', 'cache_read')).toBe(0.2);
      expect(rate.get('claude-opus-5-5', 'cache_read')).toBeCloseTo(input * 0.05, 12);
      expect(rate.get('claude-opus-5-5', 'cache_read')).not.toBe(input * 0.1);
      expect(rate.get('claude-opus-5-5', 'cache_read')).not.toBe(input * 0.025);
    });

    it('applies only itself on a schema-18 database and leaves every earlier row byte-identical', () => {
      withSchema18Db('append', (db) => {
        const before = pricingRows(db);
        expect(before).toHaveLength(35);

        expect(runMigrations(db, throughMigration19).appliedIds).toEqual([19]);

        const after = pricingRows(db) as Array<{ model: string }>;
        expect(after).toHaveLength(40);
        expect(after.filter((r) => r.model !== 'claude-opus-5-5')).toEqual(before);
        // Second run: nothing pending, nothing rewritten.
        expect(runMigrations(db, throughMigration19).appliedIds).toEqual([]);
        expect(pricingRows(db)).toEqual(after);
      });
    });

    it('converges an operator placeholder at the floor to the official rate and leaves other instants alone', () => {
      withSchema18Db('operator-rows', (db) => {
        // The measurement log's scratch-database workaround, applied to the
        // 2026-09-26 boot: copy the nearest seeded model's rows (Opus 5) under
        // the new id. Every one of the five is wrong for Opus 5.5 - input 5
        // for 4, cache_read 0.5 for 0.2 - and every one must be overwritten,
        // which is what the canonical floor spelling buys.
        db.exec(
          `INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from)
           SELECT 'claude-opus-5-5', bucket, usd_per_mtok, effective_from
             FROM model_pricing WHERE model = 'claude-opus-5'`,
        );
        // A genuinely operator-authored rate change at a later instant.
        db.prepare(
          'INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from) VALUES (?, ?, ?, ?)',
        ).run('claude-opus-5-5', 'output', 30, '2026-11-01');

        expect(runMigrations(db, throughMigration19).appliedIds).toEqual([19]);

        expect(opus55Rows(db)).toEqual([
          ...OFFICIAL_RATES.map((row) => ({ ...row, effective_from: FLOOR })).slice(0, 4),
          { model: 'claude-opus-5-5', bucket: 'output', usd_per_mtok: 20, effective_from: FLOOR },
          {
            model: 'claude-opus-5-5',
            bucket: 'output',
            usd_per_mtok: 30,
            effective_from: '2026-11-01T00:00:00.000Z',
          },
        ]);
      });
    });

    it('re-prices usage already stored for claude-opus-5-5 through the rollup pricing trigger', () => {
      withSchema18Db('rollup', (db) => {
        insertSession(db, 'sess-19');
        db.prepare(
          `INSERT INTO token_usage
             (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
           VALUES ('sess-19', NULL, 'msg-19', 'claude-opus-5-5', 'input', 1000, 0, '2026-09-20T00:00:00.000Z')`,
        ).run();
        const rollupRates = (): unknown[] =>
          db
            .prepare(
              `SELECT rate_effective_from, tokens FROM token_usage_rollup
                WHERE model = 'claude-opus-5-5' AND bucket = 'input'`,
            )
            .all();
        expect(rollupRates()).toEqual([{ rate_effective_from: '', tokens: 1000 }]);

        expect(runMigrations(db, throughMigration19).appliedIds).toEqual([19]);

        expect(rollupRates()).toEqual([{ rate_effective_from: FLOOR, tokens: 1000 }]);
      });
    });
  });

  /**
   * Migration 20: the official Sonnet 5 rate (open decision D10). The seed
   * priced `claude-sonnet-5` at 3 / 15 with derived cache rates; the pricing
   * page (fetched 2026-09-26) lists 2 / 10 and says the scheduled 3 / 15 never
   * took effect. The correction rewrites the seed's floor rows in place rather
   * than adding a dated row, so the cancelled price never enters history.
   */
  describe('migration 20 (model-pricing-sonnet-5-official)', () => {
    const FLOOR = '2026-01-01T00:00:00.000Z';
    const at = (rows: ReadonlyArray<{ bucket: string; usd_per_mtok: number }>): unknown[] =>
      rows.map((row) => ({ model: 'claude-sonnet-5', ...row, effective_from: FLOOR }));
    // https://platform.claude.com/docs/en/about-claude/pricing, fetched 2026-09-26.
    const OFFICIAL_RATES = [
      { bucket: 'cache_read', usd_per_mtok: 0.2 },
      { bucket: 'cache_write_1h', usd_per_mtok: 4 },
      { bucket: 'cache_write_5m', usd_per_mtok: 2.5 },
      { bucket: 'input', usd_per_mtok: 2 },
      { bucket: 'output', usd_per_mtok: 10 },
    ];
    // What migrations 7 + 11 wrote: input 3, output 15, cache derived 0.1x / 2.0x / 1.25x.
    const SEED_RATES = [
      { bucket: 'cache_read', usd_per_mtok: 3 * 0.1 },
      { bucket: 'cache_write_1h', usd_per_mtok: 3 * 2.0 },
      { bucket: 'cache_write_5m', usd_per_mtok: 3 * 1.25 },
      { bucket: 'input', usd_per_mtok: 3 },
      { bucket: 'output', usd_per_mtok: 15 },
    ];

    function sonnet5Rows(db: SqliteDatabase): unknown[] {
      return db
        .prepare(
          `SELECT model, bucket, usd_per_mtok, effective_from FROM model_pricing
            WHERE model = 'claude-sonnet-5'
            ORDER BY model, bucket, effective_from`,
        )
        .all();
    }

    function withSchema19Db(slug: string, body: (db: SqliteDatabase) => void): void {
      const dir = mkdtempSync(join(tmpdir(), `agenthropic-mig20-${slug}-`));
      const db = openDatabase(join(dir, 'v19.db'));
      try {
        runMigrations(db, throughMigration19);
        expect(currentSchemaVersion(db)).toBe(19);
        body(db);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    }

    it('prices claude-sonnet-5 at the official per-bucket rates on a fresh database', () => {
      temp = createMigratedTempDb();
      expect(currentSchemaVersion(temp.db)).toBe(44);
      expect(sonnet5Rows(temp.db)).toEqual(at(OFFICIAL_RATES));
    });

    it('rewrites the five seeded floor rows in place and leaves every other row byte-identical', () => {
      withSchema19Db('rewrite', (db) => {
        expect(sonnet5Rows(db)).toEqual(at(SEED_RATES));
        const before = pricingRows(db) as Array<{ model: string }>;
        expect(before).toHaveLength(40);

        expect(runMigrations(db, throughMigration20).appliedIds).toEqual([20]);

        const after = pricingRows(db) as Array<{ model: string }>;
        // A correction, not an addition: no row is added, so the cancelled
        // 3 / 15 does not survive as an earlier dated rate.
        expect(after).toHaveLength(40);
        expect(sonnet5Rows(db)).toEqual(at(OFFICIAL_RATES));
        expect(after.filter((r) => r.model !== 'claude-sonnet-5')).toEqual(
          before.filter((r) => r.model !== 'claude-sonnet-5'),
        );
        // Second run: nothing pending, nothing rewritten.
        expect(runMigrations(db, throughMigration20).appliedIds).toEqual([]);
        expect(pricingRows(db)).toEqual(after);
      });
    });

    it('leaves an operator-authored claude-sonnet-5 row at another instant alone', () => {
      withSchema19Db('operator-rows', (db) => {
        db.prepare(
          'INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from) VALUES (?, ?, ?, ?)',
        ).run('claude-sonnet-5', 'output', 12, '2026-11-01');

        expect(runMigrations(db, throughMigration20).appliedIds).toEqual([20]);

        expect(sonnet5Rows(db)).toEqual([
          ...at(OFFICIAL_RATES),
          {
            model: 'claude-sonnet-5',
            bucket: 'output',
            usd_per_mtok: 12,
            effective_from: '2026-11-01T00:00:00.000Z',
          },
        ]);
      });
    });

    it('re-prices stored sonnet-5 usage at read time without touching the rollup', () => {
      withSchema19Db('rollup', (db) => {
        insertSession(db, 'sess-20');
        const insertUsage = db.prepare(
          `INSERT INTO token_usage
             (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
           VALUES ('sess-20', NULL, 'msg-20', 'claude-sonnet-5', ?, ?, 0, '2026-09-20T00:00:00.000Z')`,
        );
        insertUsage.run('input', 1_000_000);
        insertUsage.run('output', 100_000);
        const rollup = (): unknown[] =>
          db
            .prepare(
              `SELECT bucket, rate_effective_from, tokens FROM token_usage_rollup
                WHERE model = 'claude-sonnet-5' ORDER BY bucket`,
            )
            .all();
        const rollupBefore = rollup();
        expect(rollupBefore).toEqual([
          { bucket: 'input', rate_effective_from: FLOOR, tokens: 1_000_000 },
          { bucket: 'output', rate_effective_from: FLOOR, tokens: 100_000 },
        ]);
        // The cost reader is today's, so stand in the later schema it reads on
        // this schema-19 database, and the re-pricing below is observed through
        // the real reader: the session columns of 21, 26 and 31, the per-branch
        // table of 33, the long-prompt columns of 38 (which rewrites a trigger
        // of 22 and extends the audit table of 27), the credential kind of 41
        // (which also extends the tool call table of 35) and the custom title of
        // 42. None of them changes a claude-sonnet-5 rate or a rollup key.
        for (const id of [21, 22, 26, 27, 31, 33, 35, 38, 41, 42])
          migrations.find((m) => m.id === id)!.up(db);
        // 1M input @ $3 + 100k output @ $15 = 3 + 1.5.
        expect(getCostSummary(db, 10).totals.costUsd).toBeCloseTo(4.5, 9);

        expect(runMigrations(db, throughMigration20).appliedIds).toEqual([20]);

        // Only `usd_per_mtok` moved, which migration 16's UPDATE trigger does not
        // watch: the rollup keys are unchanged and the read applies the new rate.
        expect(rollup()).toEqual(rollupBefore);
        // 1M input @ $2 + 100k output @ $10 = 2 + 1 - exactly two thirds of before.
        expect(getCostSummary(db, 10).totals.costUsd).toBeCloseTo(3, 9);
      });
    });
  });

  describe('migration 22 (sessions-ingest-seq)', () => {
    const throughMigration21 = migrations.filter((m) => m.id <= 21);
    const stamps = (db: SqliteDatabase): unknown[] =>
      db.prepare('SELECT id, ingest_seq FROM sessions ORDER BY id').all();
    const clock = (db: SqliteDatabase): unknown => db.prepare('SELECT seq FROM ingest_clock').get();

    function withSchema21Db(slug: string, body: (db: SqliteDatabase) => void): void {
      const dir = mkdtempSync(join(tmpdir(), `agenthropic-mig22-${slug}-`));
      const db = openDatabase(join(dir, 'v21.db'));
      try {
        runMigrations(db, throughMigration21);
        expect(currentSchemaVersion(db)).toBe(21);
        body(db);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    }

    it('backfills every existing session with its rowid and seeds the clock at the maximum', () => {
      withSchema21Db('backfill', (db) => {
        insertSession(db, 'sess-a');
        insertSession(db, 'sess-b');
        insertSession(db, 'sess-c');

        expect(runMigrations(db, migrations).appliedIds).toEqual([
          22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43,
          44,
        ]);

        expect(stamps(db)).toEqual([
          { id: 'sess-a', ingest_seq: 1 },
          { id: 'sess-b', ingest_seq: 2 },
          { id: 'sess-c', ingest_seq: 3 },
        ]);
        expect(clock(db)).toEqual({ seq: 3 });
      });
    });

    it('seeds the clock at zero on an empty database', () => {
      temp = createMigratedTempDb();
      expect(clock(temp.db)).toEqual({ seq: 0 });
    });

    it('stamps a session from the clock on every material write to it or its children', () => {
      temp = createMigratedTempDb();
      const { db } = temp;
      insertSession(db, 'sess-a');
      insertSession(db, 'sess-b');
      expect(stamps(db)).toEqual([
        { id: 'sess-a', ingest_seq: 1 },
        { id: 'sess-b', ingest_seq: 2 },
      ]);

      db.exec(`UPDATE sessions SET status = 'completed' WHERE id = 'sess-a'`);
      expect(stamps(db)).toEqual([
        { id: 'sess-a', ingest_seq: 3 },
        { id: 'sess-b', ingest_seq: 2 },
      ]);

      db.exec(`
        INSERT INTO agents (id, session_id, type, subagent_type, status, parent_agent_id, first_seen_at, last_seen_at)
          VALUES ('ag-b', 'sess-b', 'main', NULL, 'working', NULL, '2026-07-11T00:00:00Z', '2026-07-11T00:00:00Z');
      `);
      db.exec(`UPDATE agents SET status = 'completed' WHERE id = 'ag-b'`);
      db.exec(`
        INSERT INTO token_usage
          (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at)
          VALUES ('sess-a', NULL, 'msg-a', 'claude-sonnet-5', 'input', 10, 0, '2026-07-11T00:00:00.000Z');
      `);
      expect(stamps(db)).toEqual([
        { id: 'sess-a', ingest_seq: 6 },
        { id: 'sess-b', ingest_seq: 5 },
      ]);
      db.exec(`UPDATE token_usage SET tokens = 11 WHERE message_id = 'msg-a'`);
      expect(stamps(db)).toEqual([
        { id: 'sess-a', ingest_seq: 7 },
        { id: 'sess-b', ingest_seq: 5 },
      ]);
      expect(clock(db)).toEqual({ seq: 7 });
    });

    it('leaves the clock alone on an identical rewrite and on a delete', () => {
      temp = createMigratedTempDb();
      const { db } = temp;
      insertSession(db, 'sess-a');
      insertSession(db, 'sess-b');

      db.exec(`
        UPDATE sessions SET status = status, last_activity_at = last_activity_at;
        UPDATE sessions SET ingest_seq = ingest_seq;
        DELETE FROM sessions WHERE id = 'sess-b';
      `);

      expect(stamps(db)).toEqual([{ id: 'sess-a', ingest_seq: 1 }]);
      expect(clock(db)).toEqual({ seq: 2 });
    });

    it('rejects a second clock row and a negative stamp', () => {
      temp = createMigratedTempDb();
      expect(() => temp!.db.exec('INSERT INTO ingest_clock (id, seq) VALUES (2, 0)')).toThrow(
        /CHECK constraint failed/,
      );
      insertSession(temp.db, 'sess-a');
      expect(() => temp!.db.exec('UPDATE sessions SET ingest_seq = -1')).toThrow(
        /CHECK constraint failed/,
      );
    });
  });
  /**
   * Migration 24: explicit five-bucket rows for `claude-sonnet-5-5`, the model
   * id the 2026-10-28 real-corpus scan found unpriced (1119 records in the
   * last fourteen days, every session halted by the gate). Same shape as
   * migrations 19 and 20.
   */
  describe('migration 24 (model-pricing-sonnet-5-5)', () => {
    const FLOOR = '2026-01-01T00:00:00.000Z';
    const OFFICIAL_RATES: ReadonlyArray<{ model: string; bucket: string; usd_per_mtok: number }> = [
      // https://platform.claude.com/docs/en/about-claude/pricing, fetched 2026-10-28.
      { model: 'claude-sonnet-5-5', bucket: 'cache_read', usd_per_mtok: 0.1 },
      { model: 'claude-sonnet-5-5', bucket: 'cache_write_1h', usd_per_mtok: 4 },
      { model: 'claude-sonnet-5-5', bucket: 'cache_write_5m', usd_per_mtok: 2.5 },
      { model: 'claude-sonnet-5-5', bucket: 'input', usd_per_mtok: 2 },
      { model: 'claude-sonnet-5-5', bucket: 'output', usd_per_mtok: 10 },
    ];

    function sonnet55Rows(db: SqliteDatabase): unknown[] {
      return db
        .prepare(
          `SELECT model, bucket, usd_per_mtok, effective_from FROM model_pricing
            WHERE model = 'claude-sonnet-5-5'
            ORDER BY model, bucket, effective_from`,
        )
        .all();
    }

    it('seeds claude-sonnet-5-5 with the official per-bucket rates at the canonical floor', () => {
      temp = createMigratedTempDb();
      expect(currentSchemaVersion(temp.db)).toBe(44);
      expect(sonnet55Rows(temp.db)).toEqual(
        OFFICIAL_RATES.map((row) => ({ ...row, effective_from: FLOOR })),
      );
    });

    it('applies forward-only on a schema-23 database and touches no other model', () => {
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig24-'));
      const db = openDatabase(join(dir, 'v23.db'));
      try {
        runMigrations(
          db,
          migrations.filter((m) => m.id <= 23),
        );
        expect(sonnet55Rows(db)).toEqual([]);
        const otherRows = (): unknown[] =>
          db
            .prepare(
              `SELECT model, bucket, usd_per_mtok, effective_from FROM model_pricing
                WHERE model <> 'claude-sonnet-5-5'
                ORDER BY model, bucket, effective_from`,
            )
            .all();
        const before = otherRows();

        // Bounded at 24: an unbounded run would also apply migration 25.
        const throughMigration24 = migrations.filter((m) => m.id <= 24);
        expect(runMigrations(db, throughMigration24).appliedIds).toEqual([24]);
        expect(sonnet55Rows(db)).toHaveLength(OFFICIAL_RATES.length);
        expect(otherRows()).toEqual(before);
        expect(runMigrations(db, throughMigration24).appliedIds).toEqual([]);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });
  /**
   * Migration 25: the <= 100k-token base tier of `claude-haiku-5-5` (owner
   * decision D1, 2026-10-30), the id the 2026-10-29 FinOps review (DAT-1) found
   * in the corpus with every prompt at most 100k tokens. The over-100k tier is
   * not a row: core's computeCostUsd halts such a request instead.
   */
  describe('migration 25 (model-pricing-haiku-5-5-base-tier)', () => {
    const FLOOR = '2026-01-01T00:00:00.000Z';
    const OFFICIAL_RATES: ReadonlyArray<{ model: string; bucket: string; usd_per_mtok: number }> = [
      // https://platform.claude.com/docs/en/about-claude/pricing, fetched 2026-10-30.
      { model: 'claude-haiku-5-5', bucket: 'cache_read', usd_per_mtok: 0.01 },
      { model: 'claude-haiku-5-5', bucket: 'cache_write_1h', usd_per_mtok: 0.2 },
      { model: 'claude-haiku-5-5', bucket: 'cache_write_5m', usd_per_mtok: 0.125 },
      { model: 'claude-haiku-5-5', bucket: 'input', usd_per_mtok: 0.1 },
      { model: 'claude-haiku-5-5', bucket: 'output', usd_per_mtok: 0.5 },
    ];

    function haiku55Rows(db: SqliteDatabase): unknown[] {
      return db
        .prepare(
          `SELECT model, bucket, usd_per_mtok, effective_from FROM model_pricing
            WHERE model = 'claude-haiku-5-5'
            ORDER BY model, bucket, effective_from`,
        )
        .all();
    }

    it('seeds claude-haiku-5-5 with the official base-tier rates at the canonical floor', () => {
      temp = createMigratedTempDb();
      expect(currentSchemaVersion(temp.db)).toBe(44);
      expect(haiku55Rows(temp.db)).toEqual(
        OFFICIAL_RATES.map((row) => ({ ...row, effective_from: FLOOR })),
      );
    });

    it('applies forward-only on a schema-24 database and touches no other model', () => {
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig25-'));
      const db = openDatabase(join(dir, 'v24.db'));
      try {
        runMigrations(
          db,
          migrations.filter((m) => m.id <= 24),
        );
        expect(haiku55Rows(db)).toEqual([]);
        const otherRows = (): unknown[] =>
          db
            .prepare(
              `SELECT model, bucket, usd_per_mtok, effective_from FROM model_pricing
                WHERE model <> 'claude-haiku-5-5'
                ORDER BY model, bucket, effective_from`,
            )
            .all();
        const before = otherRows();

        // Bounded at 25: an unbounded run would also apply migration 36.
        const throughMigration25 = migrations.filter((m) => m.id <= 25);
        expect(runMigrations(db, throughMigration25).appliedIds).toEqual([25]);
        expect(haiku55Rows(db)).toHaveLength(OFFICIAL_RATES.length);
        expect(otherRows()).toEqual(before);
        expect(runMigrations(db, throughMigration25).appliedIds).toEqual([]);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });
  /**
   * Migration 36: `claude-fable-5-2`. The first pricing migration written after
   * the operator CLI, so it must not replace a rate an operator already set.
   */
  describe('migration 36 (model-pricing-fable-5-2)', () => {
    const FLOOR = '2026-01-01T00:00:00.000Z';
    const MODEL = 'claude-fable-5-2';
    // https://platform.claude.com/docs/en/about-claude/pricing, fetched 2026-12-24.
    const OFFICIAL_RATES = [
      { bucket: 'cache_read', usd_per_mtok: 0.2, effective_from: FLOOR },
      { bucket: 'cache_write_1h', usd_per_mtok: 16, effective_from: FLOOR },
      { bucket: 'cache_write_5m', usd_per_mtok: 10, effective_from: FLOOR },
      { bucket: 'input', usd_per_mtok: 8, effective_from: FLOOR },
      { bucket: 'output', usd_per_mtok: 40, effective_from: FLOOR },
    ];
    const throughMigration36 = migrations.filter((m) => m.id <= 36);

    const fable52Rows = (db: SqliteDatabase): unknown[] =>
      db
        .prepare(
          `SELECT bucket, usd_per_mtok, effective_from FROM model_pricing
            WHERE model = ? ORDER BY bucket, effective_from`,
        )
        .all(MODEL);
    const otherRows = (db: SqliteDatabase): unknown[] =>
      db.prepare('SELECT * FROM model_pricing WHERE model <> ? ORDER BY model, bucket').all(MODEL);

    function withSchema35(run: (db: SqliteDatabase) => void): void {
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig36-'));
      const db = openDatabase(join(dir, 'v35.db'));
      try {
        runMigrations(
          db,
          migrations.filter((m) => m.id <= 35),
        );
        run(db);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    }

    it('adds the official rates on a schema-35 database and touches no other model', () => {
      withSchema35((db) => {
        expect(fable52Rows(db)).toEqual([]);
        const before = otherRows(db);
        expect(runMigrations(db, throughMigration36).appliedIds).toEqual([36]);
        expect(fable52Rows(db)).toEqual(OFFICIAL_RATES);
        expect(otherRows(db)).toEqual(before);
        expect(runMigrations(db, throughMigration36).appliedIds).toEqual([]);
      });
    });

    it('prices usage stored before the migration, with no re-ingest', () => {
      withSchema35((db) => {
        insertSession(db, 'sess-a');
        db.prepare(
          `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, occurred_at)
           VALUES ('sess-a', NULL, 'msg-1', ?, 'output', 1000, '2026-12-20T00:00:00.000Z')`,
        ).run(MODEL);
        const ratedFrom = (): unknown[] =>
          db
            .prepare('SELECT tokens, rate_effective_from FROM token_usage_rollup WHERE model = ?')
            .all(MODEL);
        expect(ratedFrom()).toEqual([{ tokens: 1000, rate_effective_from: '' }]);
        runMigrations(db, throughMigration36);
        expect(ratedFrom()).toEqual([{ tokens: 1000, rate_effective_from: FLOOR }]);
      });
    });

    it('keeps a rate an operator already set and fills only the missing buckets', () => {
      withSchema35((db) => {
        db.prepare(
          `INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from)
           VALUES (?, 'input', 7, ?)`,
        ).run(MODEL, FLOOR);
        runMigrations(db, throughMigration36);
        expect(fable52Rows(db)).toEqual(
          OFFICIAL_RATES.map((row) => (row.bucket === 'input' ? { ...row, usd_per_mtok: 7 } : row)),
        );
      });
    });
  });
  /**
   * Migration 37: `claude-opus-5-6` and `claude-sonnet-5-6`, under migration
   * 36's rule that a rate an operator already set stays.
   */
  describe('migration 37 (model-pricing-opus-5-6-sonnet-5-6)', () => {
    const FLOOR = '2026-01-01T00:00:00.000Z';
    // https://platform.claude.com/docs/en/about-claude/pricing, fetched 2026-12-24.
    const OFFICIAL_RATES = [
      { model: 'claude-opus-5-6', bucket: 'cache_read', usd_per_mtok: 0.2 },
      { model: 'claude-opus-5-6', bucket: 'cache_write_1h', usd_per_mtok: 8 },
      { model: 'claude-opus-5-6', bucket: 'cache_write_5m', usd_per_mtok: 5 },
      { model: 'claude-opus-5-6', bucket: 'input', usd_per_mtok: 4 },
      { model: 'claude-opus-5-6', bucket: 'output', usd_per_mtok: 20 },
      { model: 'claude-sonnet-5-6', bucket: 'cache_read', usd_per_mtok: 0.1 },
      { model: 'claude-sonnet-5-6', bucket: 'cache_write_1h', usd_per_mtok: 4 },
      { model: 'claude-sonnet-5-6', bucket: 'cache_write_5m', usd_per_mtok: 2.5 },
      { model: 'claude-sonnet-5-6', bucket: 'input', usd_per_mtok: 2 },
      { model: 'claude-sonnet-5-6', bucket: 'output', usd_per_mtok: 10 },
    ].map((row) => ({ ...row, effective_from: FLOOR }));
    const throughMigration37 = migrations.filter((m) => m.id <= 37);

    const addedRows = (db: SqliteDatabase): unknown[] =>
      db
        .prepare(
          `SELECT model, bucket, usd_per_mtok, effective_from FROM model_pricing
            WHERE model IN ('claude-opus-5-6', 'claude-sonnet-5-6')
            ORDER BY model, bucket, effective_from`,
        )
        .all();
    const otherRows = (db: SqliteDatabase): unknown[] =>
      db
        .prepare(
          `SELECT * FROM model_pricing
            WHERE model NOT IN ('claude-opus-5-6', 'claude-sonnet-5-6')
            ORDER BY model, bucket`,
        )
        .all();

    function withSchema36(run: (db: SqliteDatabase) => void): void {
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig37-'));
      const db = openDatabase(join(dir, 'v36.db'));
      try {
        runMigrations(
          db,
          migrations.filter((m) => m.id <= 36),
        );
        run(db);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    }

    it('adds the official rates on a schema-36 database and touches no other model', () => {
      withSchema36((db) => {
        expect(addedRows(db)).toEqual([]);
        const before = otherRows(db);
        expect(runMigrations(db, throughMigration37).appliedIds).toEqual([37]);
        expect(addedRows(db)).toEqual(OFFICIAL_RATES);
        expect(otherRows(db)).toEqual(before);
        expect(runMigrations(db, throughMigration37).appliedIds).toEqual([]);
      });
    });

    it('prices usage stored before the migration, with no re-ingest', () => {
      withSchema36((db) => {
        insertSession(db, 'sess-a');
        db.prepare(
          `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, occurred_at)
           VALUES ('sess-a', NULL, 'msg-1', 'claude-opus-5-6', 'output', 1000, '2026-12-20T00:00:00.000Z')`,
        ).run();
        const ratedFrom = (): unknown[] =>
          db.prepare('SELECT tokens, rate_effective_from FROM token_usage_rollup').all();
        expect(ratedFrom()).toEqual([{ tokens: 1000, rate_effective_from: '' }]);
        runMigrations(db, throughMigration37);
        expect(ratedFrom()).toEqual([{ tokens: 1000, rate_effective_from: FLOOR }]);
      });
    });

    it('keeps a rate an operator already set and fills only the missing buckets', () => {
      withSchema36((db) => {
        db.prepare(
          `INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from)
           VALUES ('claude-sonnet-5-6', 'input', 7, ?)`,
        ).run(FLOOR);
        runMigrations(db, throughMigration37);
        expect(addedRows(db)).toEqual(
          OFFICIAL_RATES.map((row) =>
            row.model === 'claude-sonnet-5-6' && row.bucket === 'input'
              ? { ...row, usd_per_mtok: 7 }
              : row,
          ),
        );
      });
    });
  });
  /**
   * Migration 26 (R13): the per-session format-drift census and the Claude
   * Code versions of the session, both nullable JSON so a row ingested before
   * the migration reads as "not yet censused" rather than "clean".
   */
  describe('migration 26 (sessions-format-census)', () => {
    const columns = (db: SqliteDatabase): unknown[] =>
      db.prepare('SELECT claude_code_versions, format_census FROM sessions ORDER BY id').all();

    it('adds both columns as NULL to every existing session on a schema-25 database', () => {
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig26-'));
      const db = openDatabase(join(dir, 'v25.db'));
      try {
        runMigrations(
          db,
          migrations.filter((m) => m.id <= 25),
        );
        insertSession(db, 'sess-a');

        expect(runMigrations(db).appliedIds).toEqual([
          26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44,
        ]);
        expect(columns(db)).toEqual([{ claude_code_versions: null, format_census: null }]);
        expect(runMigrations(db).appliedIds).toEqual([]);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('accepts valid JSON and rejects anything else in either column', () => {
      temp = createMigratedTempDb();
      const { db } = temp;
      insertSession(db, 'sess-a');
      const set = (column: string, value: string): void => {
        db.prepare(`UPDATE sessions SET ${column} = ? WHERE id = 'sess-a'`).run(value);
      };
      set('claude_code_versions', '["2.1.80"]');
      set('format_census', '{"malformedLines":0,"byVersion":{}}');
      expect(columns(db)).toEqual([
        {
          claude_code_versions: '["2.1.80"]',
          format_census: '{"malformedLines":0,"byVersion":{}}',
        },
      ]);
      expect(() => set('claude_code_versions', 'not json')).toThrow(/CHECK constraint failed/);
      expect(() => set('format_census', '{torn')).toThrow(/CHECK constraint failed/);
    });
  });
  /**
   * Migration 29 (DAT-10): Claude Code's own cost-state snapshot per session,
   * nullable JSON so a row ingested before the migration reads as "not yet
   * read" - outside the reconciliation report, never "in band".
   */
  describe('migration 29 (sessions-cost-state)', () => {
    const costState = (db: SqliteDatabase): unknown[] =>
      db.prepare('SELECT cost_state FROM sessions ORDER BY id').all();

    it('adds the column as NULL to every existing session on a schema-28 database', () => {
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig29-'));
      const db = openDatabase(join(dir, 'v28.db'));
      try {
        runMigrations(
          db,
          migrations.filter((m) => m.id <= 28),
        );
        insertSession(db, 'sess-a');

        expect(runMigrations(db).appliedIds).toEqual([
          29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44,
        ]);
        expect(costState(db)).toEqual([{ cost_state: null }]);
        expect(runMigrations(db).appliedIds).toEqual([]);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('accepts valid JSON and rejects anything else', () => {
      temp = createMigratedTempDb();
      const { db } = temp;
      insertSession(db, 'sess-a');
      const set = (value: string): void => {
        db.prepare(`UPDATE sessions SET cost_state = ? WHERE id = 'sess-a'`).run(value);
      };
      set('{"records":1,"malformedRecords":0,"latest":null}');
      expect(costState(db)).toEqual([
        { cost_state: '{"records":1,"malformedRecords":0,"latest":null}' },
      ]);
      expect(() => set('{torn')).toThrow(/CHECK constraint failed/);
    });

    it('does not bump ingest_seq when only the cost state changes', () => {
      temp = createMigratedTempDb();
      const { db } = temp;
      insertSession(db, 'sess-a');
      const seq = (): unknown => db.prepare(`SELECT ingest_seq FROM sessions`).get();
      const before = seq();
      db.prepare(`UPDATE sessions SET cost_state = '{}' WHERE id = 'sess-a'`).run();
      expect(seq()).toEqual(before);
    });
  });

  /**
   * Migration 30 (ARC-5, 2026-11-20): the watcher's retry budget, persisted so
   * a restart no longer forgets which sessions ingest refused.
   */
  describe('migration 30 (ingest-failures)', () => {
    it('adds an empty table to a schema-29 database and touches nothing else', () => {
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig30-'));
      const db = openDatabase(join(dir, 'v29.db'));
      try {
        runMigrations(
          db,
          migrations.filter((m) => m.id <= 29),
        );
        insertSession(db, 'sess-a');

        expect(runMigrations(db).appliedIds).toEqual([
          30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44,
        ]);
        expect(db.prepare('SELECT COUNT(*) AS n FROM ingest_failures').get()).toEqual({ n: 0 });
        expect(db.prepare('SELECT id FROM sessions').all()).toEqual([{ id: 'sess-a' }]);
        expect(runMigrations(db).appliedIds).toEqual([]);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('keys rows by scope and session, and refuses a count below one', () => {
      temp = createMigratedTempDb();
      const { db } = temp;
      const insert = db.prepare(
        `INSERT INTO ingest_failures (scope, session_id, attempts, reason, recorded_at)
         VALUES (?, ?, ?, 'r', '2026-11-20T00:00:00Z')`,
      );
      insert.run('scope-a', 'sess-a', 1);
      insert.run('scope-b', 'sess-a', 3);
      expect(() => insert.run('scope-a', 'sess-a', 2)).toThrow(/UNIQUE constraint failed/);
      expect(() => insert.run('scope-a', 'sess-b', 0)).toThrow(/CHECK constraint failed/);
    });
  });

  /**
   * Migration 31 (2026-12-09): the session title, the first free text from a
   * transcript this database stores - so the column carries its own bound.
   */
  describe('migration 31 (sessions-title)', () => {
    const titles = (db: SqliteDatabase): unknown[] =>
      db.prepare('SELECT title FROM sessions ORDER BY id').all();

    it('adds the column as NULL to every existing session on a schema-30 database', () => {
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig31-'));
      const db = openDatabase(join(dir, 'v30.db'));
      try {
        runMigrations(
          db,
          migrations.filter((m) => m.id <= 30),
        );
        insertSession(db, 'sess-a');

        // Bounded at 31: an unbounded run would also apply any later migration.
        const throughMigration31 = migrations.filter((m) => m.id <= 31);
        expect(runMigrations(db, throughMigration31).appliedIds).toEqual([31]);
        expect(titles(db)).toEqual([{ title: null }]);
        expect(runMigrations(db, throughMigration31).appliedIds).toEqual([]);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('holds the 1..120 code-point bound at the storage layer', () => {
      temp = createMigratedTempDb();
      const { db } = temp;
      insertSession(db, 'sess-a');
      const set = (value: string | null): void => {
        db.prepare(`UPDATE sessions SET title = ? WHERE id = 'sess-a'`).run(value);
      };
      set('Add session titles');
      expect(titles(db)).toEqual([{ title: 'Add session titles' }]);
      // 120 astral characters are 240 UTF-16 units and still 120 code points.
      set('𝒜'.repeat(120));
      set(null);
      expect(titles(db)).toEqual([{ title: null }]);
      expect(() => set('')).toThrow(/CHECK constraint failed/);
      expect(() => set('a'.repeat(121))).toThrow(/CHECK constraint failed/);
    });

    it('does not bump ingest_seq when only the title changes', () => {
      temp = createMigratedTempDb();
      const { db } = temp;
      insertSession(db, 'sess-a');
      const seq = (): unknown => db.prepare(`SELECT ingest_seq FROM sessions`).get();
      const before = seq();
      db.prepare(`UPDATE sessions SET title = 'renamed' WHERE id = 'sess-a'`).run();
      expect(seq()).toEqual(before);
    });
  });

  /**
   * Migration 32 (2026-12-09): the agent description, under the same bound as
   * the session title - both are free text from Claude Code's own files.
   */
  describe('migration 32 (agents-description)', () => {
    const descriptions = (db: SqliteDatabase): unknown[] =>
      db.prepare('SELECT description FROM agents ORDER BY id').all();
    const insertAgent = (db: SqliteDatabase, id: string): void => {
      db.prepare(`INSERT INTO agents (id, session_id, type) VALUES (?, 'sess-a', 'subagent')`).run(
        id,
      );
    };

    it('adds the column as NULL to every existing agent on a schema-31 database', () => {
      const dir = mkdtempSync(join(tmpdir(), 'agenthropic-mig32-'));
      const db = openDatabase(join(dir, 'v31.db'));
      try {
        runMigrations(
          db,
          migrations.filter((m) => m.id <= 31),
        );
        insertSession(db, 'sess-a');
        insertAgent(db, 'agent-a');

        // Bounded at 32: an unbounded run would also apply any later migration.
        const throughMigration32 = migrations.filter((m) => m.id <= 32);
        expect(runMigrations(db, throughMigration32).appliedIds).toEqual([32]);
        expect(descriptions(db)).toEqual([{ description: null }]);
        expect(runMigrations(db, throughMigration32).appliedIds).toEqual([]);
      } finally {
        db.close();
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('holds the 1..120 code-point bound at the storage layer', () => {
      temp = createMigratedTempDb();
      const { db } = temp;
      insertSession(db, 'sess-a');
      insertAgent(db, 'agent-a');
      const set = (value: string | null): void => {
        db.prepare(`UPDATE agents SET description = ? WHERE id = 'agent-a'`).run(value);
      };
      set('Map the ingest pipeline');
      expect(descriptions(db)).toEqual([{ description: 'Map the ingest pipeline' }]);
      // 120 astral characters are 240 UTF-16 units and still 120 code points.
      set('𝒜'.repeat(120));
      set(null);
      expect(descriptions(db)).toEqual([{ description: null }]);
      expect(() => set('')).toThrow(/CHECK constraint failed/);
      expect(() => set('a'.repeat(121))).toThrow(/CHECK constraint failed/);
    });

    it('does not bump the session ingest_seq when only the description changes', () => {
      temp = createMigratedTempDb();
      const { db } = temp;
      insertSession(db, 'sess-a');
      insertAgent(db, 'agent-a');
      const seq = (): unknown => db.prepare(`SELECT ingest_seq FROM sessions`).get();
      const before = seq();
      db.prepare(`UPDATE agents SET description = 'renamed' WHERE id = 'agent-a'`).run();
      expect(seq()).toEqual(before);
    });
  });
});
