/**
 * `GET /api/limits/windows` (LIM-4) over hand-written reset times and usage:
 * which window is open at one instant, how sure that is, and what was used in it.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { LimitWindowsSchema, type LimitWindowsDto } from '@agenthropic/shared';
import { getLimitWindows } from '../src/api/queries';
import { FIRST_USE_SQL, WINDOW_USAGE_SQL } from '../src/api/read-models/limit-windows';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { buildServer, type BuildServerOptions } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
/** `day` of December 2026, `time` as HH:MM. */
const on = (day: number, time: string): string =>
  `2026-12-${String(day).padStart(2, '0')}T${time}:00.000Z`;
const at = (time: string): string => on(8, time);

let temp: TempDb;
let db: SqliteDatabase;
let serial = 0;

function refuse(seenAt: string, resetsAt: string | null, window: string | null = 'five_hour') {
  serial += 1;
  db.prepare(
    `INSERT INTO limit_refusals (uuid, session_id, agent_id, occurred_at, limit_window, resets_at)
     VALUES (?, 'S', 'S', ?, ?, ?)`,
  ).run(`u${serial}`, seenAt, window, resetsAt);
}

interface SnapshotLine {
  readonly kind: string;
  readonly group?: string | null;
  readonly model?: string | null;
  readonly percent?: number;
  readonly resetsAt?: string | null;
}

function snapshot(seenAt: string, lines: readonly SnapshotLine[]): void {
  serial += 1;
  const insert = db.prepare(
    `INSERT INTO usage_limit_snapshots (uuid, ordinal, session_id, agent_id, recorded_at,
       limit_group, limit_kind, percent, resets_at, scope_model)
     VALUES (?, ?, 'S', 'S', ?, ?, ?, ?, ?, ?)`,
  );
  lines.forEach(({ kind, group = null, model = null, percent = 10, resetsAt = null }, ordinal) => {
    insert.run(`u${serial}`, ordinal, seenAt, group, kind, percent, resetsAt, model);
  });
}

/** One request, a row per bucket. */
function use(occurredAt: string | null, buckets: Readonly<Record<string, number>>): void {
  serial += 1;
  const insert = db.prepare(
    `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens,
       is_compaction_baseline, occurred_at)
     VALUES ('S', 'S', ?, 'synthetic-model-a', ?, ?, 0, ?)`,
  );
  for (const [bucket, tokens] of Object.entries(buckets)) {
    insert.run(`m${serial}`, bucket, tokens, occurredAt);
  }
}

const read = (instant: string) => getLimitWindows(db, Date.parse(instant));
const fiveHour = (instant: string) => read(instant).windows[0];
const sevenDay = (instant: string) => read(instant).windows[1];

beforeEach(() => {
  temp = createMigratedTempDb();
  db = openDatabase(temp.path);
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
     VALUES ('S', 'proj', '2026-12-01T10:00:00.000Z', '2026-12-01T10:02:00.000Z', 'active')`,
  ).run();
  db.prepare(
    `INSERT INTO agents (id, session_id, type, status) VALUES ('S', 'S', 'main', 'working')`,
  ).run();
});

afterEach(() => {
  db.close();
  temp.cleanup();
});

describe('getLimitWindows', () => {
  it('knows nothing on an empty ledger', () => {
    expect(read(at('12:00'))).toEqual({
      at: at('12:00'),
      windows: [
        {
          window: 'five_hour',
          state: 'idle',
          startsAt: null,
          resetsAt: null,
          anchor: null,
          usage: null,
        },
        {
          window: 'seven_day',
          state: 'unknown',
          startsAt: null,
          resetsAt: null,
          anchor: null,
          usage: null,
        },
      ],
      snapshot: null,
      untimedUsage: false,
    });
  });

  describe('the five-hour window', () => {
    it('is observed while a recorded reset time is ahead', () => {
      use(at('07:59'), { output: 9999 });
      use(at('08:00'), {
        input: 1,
        cache_write_5m: 2,
        cache_write_1h: 3,
        output: 4,
        cache_read: 5,
      });
      use(at('10:00'), { input: 10, output: 0 });
      // A record with no tokens is not a request that used something.
      use(at('10:01'), { input: 0, output: 0 });
      use(at('10:31'), { output: 7777 });
      refuse(at('10:00'), at('13:00'));

      expect(fiveHour(at('10:30'))).toEqual({
        window: 'five_hour',
        state: 'observed',
        startsAt: at('08:00'),
        resetsAt: at('13:00'),
        anchor: { resetsAt: at('13:00'), seenAt: at('10:00'), source: 'refusal' },
        usage: { tokens: { input: 11, cacheWrite: 5, output: 4, cacheRead: 5 }, requests: 2 },
      });
    });

    it('is observed with nothing used in it on this machine', () => {
      refuse(at('10:00'), at('13:00'));
      expect(fiveHour(at('10:30'))?.usage).toEqual({
        tokens: { input: 0, cacheWrite: 0, output: 0, cacheRead: 0 },
        requests: 0,
      });
    });

    it('opens again with the first request after the reset, rounded down to ten minutes', () => {
      refuse(at('10:00'), at('13:00'));
      use(at('14:27'), { output: 5 });
      expect(fiveHour(at('15:00'))).toMatchObject({
        state: 'estimated',
        startsAt: at('14:20'),
        resetsAt: at('19:20'),
        anchor: { resetsAt: at('13:00') },
        usage: { requests: 1 },
      });
    });

    it('never starts before the last window ended', () => {
      refuse(at('10:00'), at('13:05'));
      use(at('13:07'), { output: 5 });
      expect(fiveHour(at('14:00'))).toMatchObject({
        startsAt: at('13:05'),
        resetsAt: at('18:05'),
      });
    });

    it('walks over several windows and the pauses between them', () => {
      refuse(at('01:00'), at('03:00'));
      use(at('03:00'), { output: 1 }); // 03:00 - 08:00
      use(at('07:59'), { output: 1 });
      use(at('09:15'), { output: 1 }); // 09:10 - 14:10
      use(at('14:10'), { output: 2 }); // 14:10 - 19:10
      expect(fiveHour(at('14:10'))).toMatchObject({
        state: 'estimated',
        startsAt: at('14:10'),
        usage: { tokens: { output: 2 }, requests: 1 },
      });
    });

    it('is idle when nothing was used since the last window ended', () => {
      refuse(at('10:00'), at('13:00'));
      use(at('12:59'), { output: 5 });
      use(at('13:30'), { output: 0 });
      expect(fiveHour(at('13:00'))).toMatchObject({ state: 'idle' });
      expect(fiveHour(at('14:00'))).toMatchObject({
        state: 'idle',
        startsAt: null,
        resetsAt: null,
        anchor: { resetsAt: at('13:00') },
        usage: null,
      });
    });

    it('is worked out from the usage alone when no reset time is recorded', () => {
      use(at('08:03'), { output: 1 });
      expect(fiveHour(at('09:00'))).toMatchObject({
        state: 'estimated',
        startsAt: at('08:00'),
        anchor: null,
      });
    });

    it('takes the latest reset time that can be true, of those recorded by then', () => {
      refuse(at('10:00'), at('13:00'));
      refuse(at('10:05'), at('13:00'));
      refuse(at('10:06'), at('15:07')); // more than five hours ahead
      refuse(at('10:07'), at('10:07')); // already past
      refuse(at('10:08'), null);
      refuse(at('10:09'), at('14:00'), 'seven_day');
      refuse(at('12:00'), at('14:30')); // not recorded yet at 11:00
      expect(fiveHour(at('11:00'))?.anchor).toEqual({
        resetsAt: at('13:00'),
        seenAt: at('10:05'),
        source: 'refusal',
      });
    });
  });

  describe('the seven-day window', () => {
    it('observes a reset one millisecond ahead until the instant it rolls over', () => {
      const seenAt = '2026-12-08T10:00:00.001Z';
      const resetsAt = '2026-12-08T10:00:00.002Z';
      snapshot(seenAt, [{ kind: 'weekly_all', resetsAt }]);
      use(seenAt, { input: 3 });
      use(resetsAt, { output: 7 });

      expect(sevenDay(seenAt)).toMatchObject({
        state: 'observed',
        anchor: { resetsAt, seenAt, source: 'usage_command' },
        usage: { tokens: { input: 3, output: 0 }, requests: 1 },
      });
      expect(sevenDay(resetsAt)).toMatchObject({
        state: 'estimated',
        startsAt: resetsAt,
        usage: { tokens: { input: 0, output: 7 }, requests: 1 },
      });
    });

    it('accepts exactly a week but ignores a later reset one millisecond too far away', () => {
      const seenAt = '2026-12-08T10:00:00.001Z';
      const resetsAt = '2026-12-15T10:00:00.001Z';
      snapshot(seenAt, [{ kind: 'weekly_all', resetsAt }]);
      snapshot('2026-12-08T10:00:00.002Z', [
        { kind: 'weekly_all', resetsAt: '2026-12-15T10:00:00.003Z' },
      ]);
      use(seenAt, { input: 3 });

      expect(sevenDay(at('10:01'))).toMatchObject({
        state: 'observed',
        startsAt: seenAt,
        anchor: { resetsAt, seenAt, source: 'usage_command' },
        usage: { requests: 1 },
      });
    });

    it('is observed from a /usage answer, not from a limit scoped to one model', () => {
      snapshot(at('09:00'), [
        { kind: 'weekly_scoped', model: 'Synthetic', resetsAt: on(14, '04:00') },
        { kind: 'weekly_all', resetsAt: on(12, '04:00') },
      ]);
      use(on(5, '03:59'), { output: 100 });
      use(on(5, '04:00'), { output: 1 });
      expect(sevenDay(at('10:00'))).toEqual({
        window: 'seven_day',
        state: 'observed',
        startsAt: on(5, '04:00'),
        resetsAt: on(12, '04:00'),
        anchor: { resetsAt: on(12, '04:00'), seenAt: at('09:00'), source: 'usage_command' },
        usage: { tokens: { input: 0, cacheWrite: 0, output: 1, cacheRead: 0 }, requests: 1 },
      });
    });

    it('moves on by whole weeks after the recorded reset', () => {
      refuse(on(1, '10:00'), on(2, '04:00'), 'seven_day');
      refuse(on(1, '10:00'), on(3, '04:00'), 'seven_day_overage_included');
      expect(sevenDay(on(2, '03:59'))).toMatchObject({ state: 'observed' });
      expect(sevenDay(on(2, '04:00'))).toMatchObject({
        state: 'estimated',
        startsAt: on(2, '04:00'),
        resetsAt: on(9, '04:00'),
        anchor: { source: 'refusal' },
      });
      expect(sevenDay(on(20, '00:00'))).toMatchObject({
        startsAt: on(16, '04:00'),
        resetsAt: on(23, '04:00'),
      });
    });
  });

  it('gives the latest /usage answer as printed, in its order', () => {
    snapshot(at('08:00'), [{ kind: 'weekly_all', percent: 90 }]);
    snapshot(at('09:00'), [
      { kind: 'session', group: 'session', percent: 12.5, resetsAt: at('13:00') },
      { kind: 'weekly_scoped', group: 'weekly', model: 'Synthetic', percent: 0 },
    ]);
    snapshot(at('11:00'), [{ kind: 'weekly_all', percent: 99 }]);
    expect(read(at('10:00')).snapshot).toEqual({
      at: at('09:00'),
      limits: [
        {
          kind: 'session',
          group: 'session',
          scopeModel: null,
          percent: 12.5,
          resetsAt: at('13:00'),
        },
        {
          kind: 'weekly_scoped',
          group: 'weekly',
          scopeModel: 'Synthetic',
          percent: 0,
          resetsAt: null,
        },
      ],
    });
    expect(read(at('07:00')).snapshot).toBeNull();
  });

  it('says when some usage has no time', () => {
    use(null, { output: 5 });
    expect(read(at('10:00'))).toMatchObject({
      untimedUsage: true,
      windows: [{ state: 'idle' }, { state: 'unknown' }],
    });
  });

  it.each([
    ['the first use after an instant', FIRST_USE_SQL],
    ['the usage of a window', WINDOW_USAGE_SQL],
  ])('finds %s by time and never scans the ledger', (_name, sql) => {
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(at('10:00'), at('11:00')) as {
      detail: string;
    }[];
    const steps = plan
      .map((step) => step.detail)
      .filter((detail) => detail.includes('token_usage'));
    expect(steps).toEqual([
      expect.stringMatching(/^SEARCH token_usage USING INDEX idx_token_usage_occurred_at_id/),
    ]);
  });
});

describe('GET /api/limits/windows', () => {
  async function get(
    query: string,
    options: Pick<BuildServerOptions, 'ingestExclusions'> = {},
    headers: Record<string, string> = AUTH,
  ) {
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db, ...options });
    try {
      return await app.inject({ method: 'GET', url: `/api/limits/windows${query}`, headers });
    } finally {
      await app.close();
    }
  }

  it('needs the token', async () => {
    expect((await get('', {}, {})).statusCode).toBe(401);
  });

  it('answers its schema for the instant asked and says what ingest could not read', async () => {
    refuse(at('10:00'), at('13:00'));
    snapshot(at('09:00'), [{ kind: 'weekly_all', resetsAt: on(12, '04:00') }]);
    const response = await get('?until=2026-12-08T13:00:00%2B02:00', {
      ingestExclusions: () => ({ failing: 1, quarantined: 2, stale: 3 }),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json<LimitWindowsDto>();
    expect([...Value.Errors(LimitWindowsSchema, body)]).toEqual([]);
    expect(body).toMatchObject({
      at: at('11:00'),
      windows: [{ state: 'observed' }, { state: 'observed' }],
      coverage: { sessionsExcluded: 1, sessionsQuarantined: 2, sessionsStale: 3 },
    });
  });

  it('answers for now unless asked for another instant', async () => {
    const before = Date.now();
    const body = (await get('')).json<LimitWindowsDto>();
    expect(Date.parse(body.at)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(body.at)).toBeLessThanOrEqual(Date.now());
    expect(body).not.toHaveProperty('coverage');
  });

  it.each(['?until=yesterday', '?until=2026-13-45'])('refuses %s', async (query) => {
    expect((await get(query)).statusCode).toBe(400);
  });
});
