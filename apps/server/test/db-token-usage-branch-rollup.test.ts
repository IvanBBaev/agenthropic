/**
 * Migration 33 - `token_usage.git_branch` and `token_usage_branch_rollup`.
 *
 * WHAT IS PROVEN. The branch rollup is held to the ledger the way migration
 * 16's rollup is. After every mutation shape this file can drive the schema
 * into, two things are asserted together (`expectHeldToLedger`):
 *
 *   1. the table equals a grouping of the raw ledger rebuilt in JavaScript,
 *      row for row and `row_count` for `row_count`; and
 *   2. folded over its branch, it equals `token_usage_rollup` folded over its
 *      rate key - the same tokens and the same row count for every
 *      (session, model, bucket, day). The cost reader prices a branch row by
 *      looking up the rate key the sibling resolved for that group, so this
 *      second equality is the invariant that lookup stands on.
 *
 * THE ORACLE IS NOT SQL, ON PURPOSE. The triggers and the seed are SQL; an
 * oracle that grouped with the same `strftime` expression would share their
 * date semantics. `groupLedgerInJs` reads the stored rows and groups them in
 * JavaScript, taking the day as the first ten characters of the stored text -
 * which is canonical by migration 15's trigger, a fact two tests below lean on
 * and one of them proves under BOTH trigger firing orders.
 *
 * WHY THE SEED HAS ITS OWN BLOCK. `createMigratedTempDb()` migrates an empty
 * file, so the seed scan of migration 33 always runs over zero rows there. The
 * seed is the one path that runs on a real upgrade, where the ledger is full;
 * its block prefix-migrates to 32, writes a ledger, then applies 33, and
 * asserts `appliedIds === [33]` so that the rows it inspects are seed output.
 * The expected table is written out by hand, so a seed that is wrong in a way
 * the oracle shares has nowhere to hide.
 *
 * WHAT IS NOT PROVEN HERE. That the reader's read-time pricing equals pricing
 * the ledger directly: that is `api-cost-branches.test.ts`, against its own
 * ledger oracle.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { migrations, runMigrations } from '../src/db/migrations';
import { createMigratedTempDb, insertSession, type TempDb } from './helpers';

interface BranchRollupRow {
  session_id: string;
  git_branch: string;
  model: string;
  bucket: string;
  day: string;
  tokens: number;
  long_tokens: number;
  row_count: number;
}

interface LedgerRow {
  readonly id: number;
  readonly session_id: string;
  readonly git_branch: string | null;
  readonly model: string;
  readonly bucket: string;
  readonly tokens: number;
  readonly long_prompt: number;
  readonly occurred_at: string | null;
}

const keyOf = (row: BranchRollupRow): string =>
  JSON.stringify([row.session_id, row.git_branch, row.model, row.bucket, row.day]);

const sorted = (rows: BranchRollupRow[]): BranchRollupRow[] =>
  [...rows].sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : 1));

/**
 * `column`, or the constant 0 on a database stopped before migration 38 added
 * it: no row is a long prompt there. The seed tests below stop at 33.
 */
function since38(db: SqliteDatabase, table: string, column: string): string {
  const columns = db.prepare(`SELECT name FROM pragma_table_info(?)`).pluck().all(table);
  return columns.includes(column) ? column : '0';
}

function ledger(db: SqliteDatabase): LedgerRow[] {
  const longPrompt = since38(db, 'token_usage', 'long_prompt');
  return db
    .prepare(
      `SELECT id, session_id, git_branch, model, bucket, tokens, ${longPrompt} AS long_prompt,
              occurred_at
         FROM token_usage ORDER BY id`,
    )
    .all() as LedgerRow[];
}

/** What the branch rollup MUST contain, rebuilt in JavaScript from the ledger. */
function groupLedgerInJs(db: SqliteDatabase): BranchRollupRow[] {
  const groups = new Map<string, BranchRollupRow>();
  for (const row of ledger(db)) {
    const candidate: BranchRollupRow = {
      session_id: row.session_id,
      git_branch: row.git_branch ?? '',
      model: row.model,
      bucket: row.bucket,
      day: row.occurred_at === null ? 'unknown' : row.occurred_at.slice(0, 10),
      tokens: row.tokens,
      long_tokens: row.tokens * row.long_prompt,
      row_count: 1,
    };
    const group = groups.get(keyOf(candidate));
    if (group === undefined) {
      groups.set(keyOf(candidate), candidate);
    } else {
      group.tokens += row.tokens;
      group.long_tokens += row.tokens * row.long_prompt;
      group.row_count += 1;
    }
  }
  return sorted([...groups.values()]);
}

function branchRollup(db: SqliteDatabase): BranchRollupRow[] {
  const longTokens = since38(db, 'token_usage_branch_rollup', 'long_tokens');
  return sorted(
    db
      .prepare(
        `SELECT session_id, git_branch, model, bucket, day, tokens,
                ${longTokens} AS long_tokens, row_count
           FROM token_usage_branch_rollup`,
      )
      .all() as BranchRollupRow[],
  );
}

/** One of the two rollups with the column the other does not have summed away. */
function folded(
  db: SqliteDatabase,
  table: 'token_usage_rollup' | 'token_usage_branch_rollup',
): unknown[] {
  return db
    .prepare(
      `SELECT session_id, model, bucket, day, SUM(tokens) AS tokens,
              SUM(${since38(db, table, 'long_tokens')}) AS long_tokens, SUM(row_count) AS row_count
         FROM ${table}
        GROUP BY session_id, model, bucket, day
        ORDER BY session_id, model, bucket, day`,
    )
    .all();
}

function expectHeldToLedger(db: SqliteDatabase): BranchRollupRow[] {
  const stored = branchRollup(db);
  expect(stored).toEqual(groupLedgerInJs(db));
  expect(folded(db, 'token_usage_branch_rollup')).toEqual(folded(db, 'token_usage_rollup'));
  return stored;
}

const tuple = (row: BranchRollupRow): unknown[] => [
  row.session_id,
  row.git_branch,
  row.model,
  row.bucket,
  row.day,
  row.tokens,
  row.row_count,
];

const S1 = 'sess-one';
const S2 = 'sess-two';

interface NewUsage {
  readonly session?: string;
  readonly model?: string;
  readonly bucket?: string;
  readonly tokens: number;
  readonly at?: string | null;
  readonly branch?: string | null;
}

let messageSeq = 0;

/** Every third row is a long prompt (migration 38), so `long_tokens` is held to the ledger too. */
function add(db: SqliteDatabase, usage: NewUsage): number {
  messageSeq += 1;
  const info = db
    .prepare(
      `INSERT INTO token_usage
         (session_id, agent_id, message_id, model, bucket, tokens, long_prompt, occurred_at,
          git_branch)
       VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      usage.session ?? S1,
      `branch-msg-${String(messageSeq)}`,
      usage.model ?? 'model-a',
      usage.bucket ?? 'input',
      usage.tokens,
      messageSeq % 3 === 0 ? 1 : 0,
      usage.at === undefined ? '2026-05-05T10:00:00.000Z' : usage.at,
      usage.branch ?? null,
    );
  return Number(info.lastInsertRowid);
}

function set(db: SqliteDatabase, id: number, column: string, value: string | number | null): void {
  db.prepare(`UPDATE token_usage SET ${column} = ? WHERE id = ?`).run(value, id);
}

describe('migration 33 - the seed, over a ledger that already existed', () => {
  let dir: string;
  let db: SqliteDatabase;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'agenthropic-branch-seed-'));
    db = openDatabase(join(dir, 'v32.db'));
    runMigrations(
      db,
      migrations.filter((m) => m.id <= 32),
    );
    insertSession(db, 'sess-a');
    insertSession(db, 'sess-b');
    const insert = db.prepare(
      `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, occurred_at)
       VALUES (?, NULL, ?, ?, ?, ?, ?)`,
    );
    insert.run('sess-a', 'a1', 'model-a', 'input', 100, '2026-05-05T10:00:00.000Z');
    insert.run('sess-a', 'a2', 'model-a', 'input', 50, '2026-05-05T23:59:59.999Z');
    insert.run('sess-a', 'a3', 'model-a', 'input', 7, '2026-05-06T00:00:00.000Z');
    insert.run('sess-a', 'a1', 'model-a', 'output', 0, '2026-05-05T10:00:00.000Z');
    insert.run('sess-a', 'a4', 'model-b', 'input', 9, null);
    insert.run('sess-b', 'b1', 'model-a', 'input', 1000, '2026-05-05T10:00:00.000Z');
  });

  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const applyMigration33 = (): readonly number[] =>
    runMigrations(
      db,
      migrations.filter((m) => m.id <= 33),
    ).appliedIds;

  it('adds the column as NULL and files every stored row under "no branch recorded"', () => {
    expect(applyMigration33()).toEqual([33]);

    expect(ledger(db).map((row) => row.git_branch)).toEqual([null, null, null, null, null, null]);
    // The whole expected table, by hand: two rows of one day fold into one
    // group, the next UTC day is its own, a zero-token row is still a group,
    // and a row with no timestamp is filed under 'unknown'.
    expect(expectHeldToLedger(db).map(tuple)).toEqual([
      ['sess-a', '', 'model-a', 'input', '2026-05-05', 150, 2],
      ['sess-a', '', 'model-a', 'input', '2026-05-06', 7, 1],
      ['sess-a', '', 'model-a', 'output', '2026-05-05', 0, 1],
      ['sess-a', '', 'model-b', 'input', 'unknown', 9, 1],
      ['sess-b', '', 'model-a', 'input', '2026-05-05', 1000, 1],
    ]);
    // Conservation against the raw ledger: nothing scaled, nothing dropped.
    expect(
      db
        .prepare(`SELECT SUM(tokens) AS tokens, SUM(row_count) AS n FROM token_usage_branch_rollup`)
        .get(),
    ).toEqual({ tokens: 1166, n: 6 });
  });

  it('is applied once: a second run finds nothing to do and seeds nothing twice', () => {
    expect(applyMigration33()).toEqual([33]);
    expect(applyMigration33()).toEqual([]);
    expect(expectHeldToLedger(db)).toHaveLength(5);
  });

  it('leaves the seeded table live: the triggers take over from the seed', () => {
    applyMigration33();
    db.prepare(
      `INSERT INTO token_usage
         (session_id, agent_id, message_id, model, bucket, tokens, occurred_at, git_branch)
       VALUES ('sess-a', NULL, 'a5', 'model-a', 'input', 4, '2026-05-05T12:00:00.000Z', 'main')`,
    ).run();
    db.prepare(`UPDATE token_usage SET git_branch = 'main' WHERE message_id = 'a2'`).run();

    expect(expectHeldToLedger(db).map(tuple)).toContainEqual([
      'sess-a',
      'main',
      'model-a',
      'input',
      '2026-05-05',
      54,
      2,
    ]);
  });
});

describe('migration 33 - token_usage_branch_rollup, maintained by its triggers', () => {
  let temp: TempDb;
  let db: SqliteDatabase;

  beforeEach(() => {
    temp = createMigratedTempDb();
    db = temp.db;
    insertSession(db, S1);
    insertSession(db, S2);
  });

  afterEach(() => {
    temp.cleanup();
  });

  it('starts empty and files an inserted row under its branch', () => {
    expect(branchRollup(db)).toEqual([]);
    add(db, { tokens: 10, branch: 'main' });
    add(db, { tokens: 5, branch: 'main' });
    add(db, { tokens: 3, branch: 'feat/cost' });
    add(db, { tokens: 2 });

    expect(expectHeldToLedger(db).map(tuple)).toEqual([
      [S1, '', 'model-a', 'input', '2026-05-05', 2, 1],
      [S1, 'feat/cost', 'model-a', 'input', '2026-05-05', 3, 1],
      [S1, 'main', 'model-a', 'input', '2026-05-05', 15, 2],
    ]);
  });

  it('moves the tokens when a re-read fills the branch in, and drops the emptied group', () => {
    const id = add(db, { tokens: 10 });
    set(db, id, 'git_branch', 'main');

    expect(expectHeldToLedger(db).map(tuple)).toEqual([
      [S1, 'main', 'model-a', 'input', '2026-05-05', 10, 1],
    ]);
  });

  it('keeps a group other rows still hold when one of its rows leaves it', () => {
    const first = add(db, { tokens: 10 });
    add(db, { tokens: 4 });
    set(db, first, 'git_branch', 'main');

    expect(expectHeldToLedger(db).map(tuple)).toEqual([
      [S1, '', 'model-a', 'input', '2026-05-05', 4, 1],
      [S1, 'main', 'model-a', 'input', '2026-05-05', 10, 1],
    ]);
  });

  it('follows a row through every column of its key', () => {
    const id = add(db, { tokens: 10, branch: 'main' });
    add(db, { tokens: 1, branch: 'main' });

    set(db, id, 'tokens', 25);
    expect(expectHeldToLedger(db).map(tuple)).toEqual([
      [S1, 'main', 'model-a', 'input', '2026-05-05', 26, 2],
    ]);
    set(db, id, 'git_branch', 'renamed');
    expectHeldToLedger(db);
    set(db, id, 'model', 'model-b');
    expectHeldToLedger(db);
    set(db, id, 'bucket', 'output');
    expectHeldToLedger(db);
    set(db, id, 'occurred_at', '2026-05-09T00:00:00.000Z');
    expectHeldToLedger(db);
    set(db, id, 'session_id', S2);
    expect(expectHeldToLedger(db).map(tuple)).toEqual([
      [S1, 'main', 'model-a', 'input', '2026-05-05', 1, 1],
      [S2, 'renamed', 'model-b', 'output', '2026-05-09', 25, 1],
    ]);
    set(db, id, 'occurred_at', null);
    set(db, id, 'git_branch', null);
    expect(expectHeldToLedger(db).map(tuple)).toEqual([
      [S1, 'main', 'model-a', 'input', '2026-05-05', 1, 1],
      [S2, '', 'model-b', 'output', 'unknown', 25, 1],
    ]);
  });

  it('keeps a group whose rows all carry zero tokens until its last row leaves', () => {
    const first = add(db, { tokens: 0, branch: 'main' });
    const second = add(db, { tokens: 0, branch: 'main' });
    expect(expectHeldToLedger(db).map(tuple)).toEqual([
      [S1, 'main', 'model-a', 'input', '2026-05-05', 0, 2],
    ]);

    db.prepare('DELETE FROM token_usage WHERE id = ?').run(first);
    expect(expectHeldToLedger(db).map(tuple)).toEqual([
      [S1, 'main', 'model-a', 'input', '2026-05-05', 0, 1],
    ]);
    db.prepare('DELETE FROM token_usage WHERE id = ?').run(second);
    expect(expectHeldToLedger(db)).toEqual([]);
  });

  it('leaves nothing behind when a whole message is deleted, as a takeover does', () => {
    add(db, { tokens: 10, branch: 'main' });
    add(db, { tokens: 6, branch: 'main', bucket: 'output' });
    add(db, { tokens: 2, session: S2, branch: 'other' });

    db.prepare(`DELETE FROM token_usage WHERE session_id = ?`).run(S1);
    expect(expectHeldToLedger(db).map(tuple)).toEqual([
      [S2, 'other', 'model-a', 'input', '2026-05-05', 2, 1],
    ]);
  });

  it('leaves token_usage_rollup and the session stamp alone when only the branch changes', () => {
    const id = add(db, { tokens: 10 });
    const sibling = (): unknown[] =>
      db
        .prepare(
          'SELECT * FROM token_usage_rollup ORDER BY session_id, model, bucket, day, rate_effective_from',
        )
        .all();
    const stamp = (): unknown => db.prepare('SELECT ingest_seq FROM sessions WHERE id = ?').get(S1);
    const before = { sibling: sibling(), stamp: stamp() };

    set(db, id, 'git_branch', 'main');

    expect({ sibling: sibling(), stamp: stamp() }).toEqual(before);
    expect(before.sibling).toHaveLength(1);
  });

  it('holds the 1..120 code-point bound of the column at the storage layer', () => {
    const id = add(db, { tokens: 1 });
    set(db, id, 'git_branch', 'feat/cost-by-branch');
    // 120 astral characters are 240 UTF-16 units and still 120 code points.
    set(db, id, 'git_branch', '𝒜'.repeat(120));
    set(db, id, 'git_branch', null);
    expect(() => set(db, id, 'git_branch', '')).toThrow(/CHECK constraint failed/);
    expect(() => set(db, id, 'git_branch', 'a'.repeat(121))).toThrow(/CHECK constraint failed/);
    expectHeldToLedger(db);
  });

  /**
   * SQLite does not specify which of several triggers on one event fires
   * first. Migration 15's canonicalizer rewrites a non-canonical `occurred_at`
   * with a nested UPDATE, so a branch-rollup trigger can see the raw spelling,
   * the canonical one, or - under the other order - a subtract for a group it
   * has not added yet. `db-token-usage-rollup-trigger-order.test.ts` explains
   * the mechanism at length for migration 16; this block applies it to the
   * triggers of migration 33, which carry the same two obligations: derive the
   * day through the canonicalizing function, and subtract with an upsert.
   *
   * The spelling used is 20:00 at -05:00 on the 5th, which is 01:00 UTC on the
   * 6th: a day derived from the raw text would file it one day early.
   */
  describe('under either firing order of the canonicalizer and the branch triggers', () => {
    const RAW = '2026-05-05T20:00:00-05:00';
    const triggerRank = (name: string): number =>
      (
        db
          .prepare(`SELECT rowid AS rank FROM sqlite_master WHERE type = 'trigger' AND name = ?`)
          .get(name) as { rank: number }
      ).rank;
    const newestTriggerRank = (): number =>
      (
        db
          .prepare(
            `SELECT MAX(rowid) AS rank FROM sqlite_master
              WHERE type = 'trigger' AND tbl_name = 'token_usage'`,
          )
          .get() as { rank: number }
      ).rank;
    /** Drop a trigger and re-create it verbatim, so only its creation order moves. */
    const recreateLast = (name: string): void => {
      const { sql } = db
        .prepare(`SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = ?`)
        .get(name) as { sql: string };
      db.exec(`DROP TRIGGER ${name};`);
      db.exec(`${sql};`);
      expect(triggerRank(name)).toBe(newestTriggerRank());
    };
    const exercise = (): void => {
      const id = add(db, { tokens: 10, at: RAW, branch: 'main' });
      expect(expectHeldToLedger(db).map(tuple)).toEqual([
        [S1, 'main', 'model-a', 'input', '2026-05-06', 10, 1],
      ]);
      set(db, id, 'occurred_at', '2026-05-07T23:30:00-05:00');
      expect(expectHeldToLedger(db).map(tuple)).toEqual([
        [S1, 'main', 'model-a', 'input', '2026-05-08', 10, 1],
      ]);
      db.prepare('DELETE FROM token_usage WHERE id = ?').run(id);
      expect(expectHeldToLedger(db)).toEqual([]);
    };

    it('counts a non-canonical write exactly once as the migrations created them', () => {
      expect(triggerRank('token_usage_branch_rollup_usage_insert')).toBeGreaterThan(
        triggerRank('token_usage_occurred_at_canonical_insert'),
      );
      exercise();
    });

    it('counts it exactly once with the canonicalizer re-created last', () => {
      recreateLast('token_usage_occurred_at_canonical_insert');
      recreateLast('token_usage_occurred_at_canonical_update');
      exercise();
    });

    it('counts it exactly once with the branch triggers re-created last again', () => {
      recreateLast('token_usage_occurred_at_canonical_insert');
      recreateLast('token_usage_occurred_at_canonical_update');
      recreateLast('token_usage_branch_rollup_usage_insert');
      recreateLast('token_usage_branch_rollup_usage_update');
      exercise();
    });

    it('counts it exactly once when the sibling rollup fires between the two', () => {
      recreateLast('token_usage_rollup_usage_insert');
      recreateLast('token_usage_rollup_usage_update');
      recreateLast('token_usage_occurred_at_canonical_insert');
      recreateLast('token_usage_occurred_at_canonical_update');
      exercise();
    });
  });

  /**
   * A seeded walk over every mutation the ledger allows, checked after each
   * step. The generator is a fixed-seed mulberry32, so a failure names a step
   * that replays identically.
   */
  it('stays held to the ledger through a long mixed sequence of writes', () => {
    let state = 0x2026_1219;
    const next = (): number => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = <T>(values: readonly T[]): T => values[Math.floor(next() * values.length)] as T;
    const SESSIONS = [S1, S2];
    const MODELS = ['model-a', 'model-b'];
    const BUCKETS = ['input', 'output'];
    const BRANCHES = [null, 'main', 'feat/cost', 'HEAD'];
    const TIMES = [
      null,
      '2026-05-05T10:00:00.000Z',
      '2026-05-05T20:00:00-05:00',
      '2026-05-06',
      '2026-05-31T23:59:59.999Z',
    ];
    const ids: number[] = [];
    const seen = new Set<string>();

    for (let step = 0; step < 400; step += 1) {
      const roll = next();
      if (ids.length === 0 || roll < 0.45) {
        ids.push(
          add(db, {
            session: pick(SESSIONS),
            model: pick(MODELS),
            bucket: pick(BUCKETS),
            tokens: Math.floor(next() * 40),
            at: pick(TIMES),
            branch: pick(BRANCHES),
          }),
        );
      } else if (roll < 0.85) {
        const id = pick(ids);
        const column = pick([
          'tokens',
          'long_prompt',
          'git_branch',
          'model',
          'occurred_at',
          'session_id',
        ]);
        const value =
          column === 'tokens'
            ? Math.floor(next() * 40)
            : column === 'long_prompt'
              ? pick([0, 1])
              : column === 'git_branch'
                ? pick(BRANCHES)
                : column === 'model'
                  ? pick(MODELS)
                  : column === 'occurred_at'
                    ? pick(TIMES)
                    : pick(SESSIONS);
        set(db, id, column, value);
        seen.add(column);
      } else {
        const index = Math.floor(next() * ids.length);
        db.prepare('DELETE FROM token_usage WHERE id = ?').run(ids[index]);
        ids.splice(index, 1);
        seen.add('delete');
      }
      expectHeldToLedger(db);
    }

    // The walk is only evidence if it really took every road.
    expect([...seen].sort()).toEqual([
      'delete',
      'git_branch',
      'long_prompt',
      'model',
      'occurred_at',
      'session_id',
      'tokens',
    ]);
    expect(branchRollup(db).length).toBeGreaterThan(20);
  });
});
