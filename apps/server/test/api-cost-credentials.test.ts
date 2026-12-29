/**
 * What the dollars of `/api/cost/summary` mean: the credential of the session
 * behind every figure (2026-12-29).
 *
 * The kinds are a label, never an input to a sum. The seed below has one session
 * of each kind and one that used tokens without having a `sessions` row:
 *
 *   session  project  day         tokens  dollars  kind
 *   sub      proj-a   2026-07-10  1,000   priced   subscription_login
 *   key      proj-a   2026-07-10    300   priced   api_key
 *   quiet    proj-b   2026-07-11     50   priced   not_recorded
 *   key      proj-a   (none)          7   unpriced api_key
 *   orphan   (none)   2026-07-11      4   priced   (no sessions row)
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CostSummaryDto } from '@agenthropic/shared';
import { getCostSummary, type CostSummaryFilter } from '../src/api/queries';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

function seed(db: SqliteDatabase): void {
  // The orphan is the point of the last row, so the foreign key is off for it.
  db.pragma('foreign_keys = OFF');
  db.exec(`
    INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status, credential_kind) VALUES
      ('sub', 'proj-a', '2026-07-10T00:00:00Z', '2026-07-10T02:00:00Z', 'active', 'subscription_login'),
      ('key', 'proj-a', '2026-07-10T00:00:00Z', '2026-07-10T03:00:00Z', 'active', 'api_key'),
      ('quiet', 'proj-b', '2026-07-11T00:00:00Z', '2026-07-11T03:00:00Z', 'active', 'not_recorded');
    INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, is_compaction_baseline, occurred_at, git_branch) VALUES
      ('sub', NULL, 'm1', 'claude-fable-5', 'input', 1000, 0, '2026-07-10T01:00:00Z', 'main'),
      ('key', NULL, 'm2', 'claude-fable-5', 'input', 300, 0, '2026-07-10T02:00:00Z', 'main'),
      ('quiet', NULL, 'm3', 'claude-sonnet-5', 'output', 50, 0, '2026-07-11T01:00:00Z', NULL),
      ('key', NULL, 'm4', 'claude-fable-5', 'input', 7, 0, NULL, 'feat/x'),
      ('orphan', NULL, 'm5', 'claude-sonnet-5', 'output', 4, 0, '2026-07-11T01:00:00Z', NULL);
  `);
  db.pragma('foreign_keys = ON');
}

const split = (subscriptionLogin: number, apiKey: number, notRecorded: number) => ({
  subscriptionLogin,
  apiKey,
  notRecorded,
});

/** The payload as it was before the kinds were served. */
function withoutKinds(summary: CostSummaryDto): unknown {
  return JSON.parse(
    JSON.stringify(summary, (key, value: unknown) =>
      ['perCredential', 'credentialTokens', 'credentialKind'].includes(key) ? undefined : value,
    ),
  );
}

describe('cost summary by credential', () => {
  let temp: TempDb;
  const read = (filter: CostSummaryFilter = {}): CostSummaryDto =>
    getCostSummary(temp.db, 10, undefined, filter);

  beforeEach(() => {
    temp = createMigratedTempDb();
    seed(temp.db);
  });

  afterEach(() => {
    temp.cleanup();
  });

  it('files every token of every group under the kind of its session', () => {
    const summary = read();
    const kinds = <Row extends { credentialTokens: unknown }>(
      rows: readonly Row[],
      name: (row: Row) => string | null,
    ) => rows.map((row) => [name(row), row.credentialTokens]);
    expect(new Map(kinds(summary.perModel, (row) => row.model) as [string, unknown][])).toEqual(
      new Map([
        ['claude-fable-5', split(1000, 307, 0)],
        ['claude-sonnet-5', split(0, 0, 54)],
      ]),
    );
    expect(kinds(summary.perDay, (row) => row.day)).toEqual([
      ['2026-07-11', split(0, 0, 54)],
      ['2026-07-10', split(1000, 300, 0)],
      ['unknown', split(0, 7, 0)],
    ]);
    expect(new Map(kinds(summary.perProject, (row) => row.projectSlug) as never)).toEqual(
      new Map<string | null, unknown>([
        ['proj-a', split(1000, 307, 0)],
        ['proj-b', split(0, 0, 50)],
        [null, split(0, 0, 4)],
      ]),
    );
    expect(
      new Map(
        summary.branches?.top.map((row) => [
          `${row.projectSlug}/${row.gitBranch}`,
          row.credentialTokens,
        ]),
      ),
    ).toEqual(
      new Map([
        ['proj-a/main', split(1000, 300, 0)],
        ['proj-a/feat/x', split(0, 7, 0)],
        ['proj-b/null', split(0, 0, 50)],
        ['null/null', split(0, 0, 4)],
      ]),
    );
  });

  it('names the kind of every top session, and "not recorded" without a sessions row', () => {
    expect(
      Object.fromEntries(read().topSessions.map((row) => [row.sessionId, row.credentialKind])),
    ).toEqual({
      sub: 'subscription_login',
      key: 'api_key',
      quiet: 'not_recorded',
      orphan: 'not_recorded',
    });
  });

  it('splits the totals of the scope, with the dollars each kind holds', () => {
    const { totals, perCredential } = read();
    expect(perCredential.subscriptionLogin.tokens).toBe(1000);
    expect(perCredential.apiKey).toMatchObject({ tokens: 307, unpricedTokens: 7 });
    expect(perCredential.notRecorded.tokens).toBe(54);
    const parts = Object.values(perCredential);
    expect(parts.reduce((sum, part) => sum + part.tokens, 0)).toBe(totals.tokens);
    expect(parts.reduce((sum, part) => sum + part.unpricedTokens, 0)).toBe(totals.unpricedTokens);
    expect(parts.reduce((sum, part) => sum + part.costUsd, 0)).toBeCloseTo(totals.costUsd, 12);
    expect(parts.every((part) => part.costUsd > 0)).toBe(true);
  });

  it('follows the scope: the window and the project narrow the kinds as they narrow the totals', () => {
    const day = read({ from: '2026-07-10', to: '2026-07-10' });
    expect(day.perCredential.apiKey).toMatchObject({ tokens: 300, unpricedTokens: 0 });
    expect(day.perCredential.notRecorded).toEqual({ tokens: 0, costUsd: 0, unpricedTokens: 0 });
    const project = read({ project: 'proj-b' });
    expect(project.perCredential.notRecorded).toEqual(project.totals);
    expect(project.perCredential.subscriptionLogin.tokens).toBe(0);
  });

  it('changes no other figure, whatever the kinds are', () => {
    const before = withoutKinds(read());
    for (const kind of ['subscription_login', 'api_key', 'not_recorded']) {
      temp.db.prepare('UPDATE sessions SET credential_kind = ?').run(kind);
      const after = read();
      expect(after.topSessions.find((row) => row.sessionId === 'sub')?.credentialKind).toBe(kind);
      expect(withoutKinds(after)).toEqual(before);
    }
  });

  it('serves a kind another connection has just stored, not the cached one', () => {
    expect(read().perCredential.apiKey.tokens).toBe(307);
    const other = openDatabase(temp.path);
    try {
      other.exec(`UPDATE sessions SET credential_kind = 'subscription_login' WHERE id = 'key'`);
    } finally {
      other.close();
    }
    expect(read().perCredential.apiKey.tokens).toBe(0);
    expect(read().perCredential.subscriptionLogin.tokens).toBe(1307);
  });

  it('is served over HTTP', async () => {
    const app = await buildServer({ token: TEST_TOKEN, schemaVersion: 7, db: temp.db });
    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/cost/summary',
        headers: { authorization: `Bearer ${TEST_TOKEN}` },
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(JSON.parse(JSON.stringify(read())));
    } finally {
      await app.close();
    }
  });
});
