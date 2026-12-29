/**
 * `GET /api/limits/hits` (LIM-3) over hand-written refusals: a hit is one
 * window with one reset time, however many requests, agents and sessions it
 * refused.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { LimitHitsSchema, type LimitHitsDto } from '@agenthropic/shared';
import { getLimitHits } from '../src/api/queries';
import { LIMIT_REFUSALS_SQL } from '../src/api/read-models/limit-hits';
import { openDatabase, type SqliteDatabase } from '../src/db/connection';
import { buildServer, type BuildServerOptions } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
const RESET = '2026-12-01T13:00:00.000Z';
const at = (minute: string): string => `2026-12-01T${minute}:00.000Z`;

let temp: TempDb;
let db: SqliteDatabase;
let serial = 0;

interface Refusal {
  readonly session?: string;
  readonly agent?: string;
  readonly at: string;
  readonly window?: string | null;
  readonly resetsAt?: string | null;
  readonly overage?: readonly [string | null, string | null, 0 | 1 | null];
}

function refuse({
  session = 'S',
  agent = session,
  at: occurredAt,
  window = 'five_hour',
  resetsAt = RESET,
  overage = ['rejected', 'org_level_disabled', 0],
}: Refusal): void {
  serial += 1;
  db.prepare(
    `INSERT INTO limit_refusals (uuid, session_id, agent_id, occurred_at, limit_window, resets_at,
       overage_status, overage_disabled_reason, using_overage)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(`u${serial}`, session, agent, occurredAt, window, resetsAt, ...overage);
}

function insertSession(id: string): void {
  db.prepare(
    `INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status)
     VALUES (?, 'proj', '2026-12-01T10:00:00.000Z', '2026-12-01T10:02:00.000Z', 'active')`,
  ).run(id);
}

beforeEach(() => {
  temp = createMigratedTempDb();
  db = openDatabase(temp.path);
});

afterEach(() => {
  db.close();
  temp.cleanup();
});

describe('getLimitHits', () => {
  it('is empty before any limit was reached', () => {
    expect(getLimitHits(db, 50)).toEqual({
      hitCount: 0,
      refusalCount: 0,
      withoutReset: { refusals: 0, lastAt: null },
      hits: [],
    });
  });

  it('counts parallel refusals of one limit as one hit, across sessions', () => {
    insertSession('S');
    db.prepare(
      `INSERT INTO agents (id, session_id, type, subagent_type, description, status)
       VALUES ('a1', 'S', 'subagent', 'Explore', 'Look around', 'completed')`,
    ).run();
    // Written out of time order: the first refusal is the earliest one.
    refuse({ session: 'T', at: at('10:02'), overage: ['allowed', null, 1] });
    refuse({ session: 'S', agent: 'a1', at: at('10:00') });
    refuse({ session: 'S', agent: 'a1', at: at('10:01') });
    refuse({ session: 'S', at: at('10:01') });

    expect(getLimitHits(db, 50)).toEqual({
      hitCount: 1,
      refusalCount: 4,
      withoutReset: { refusals: 0, lastAt: null },
      hits: [
        {
          window: 'five_hour',
          resetsAt: RESET,
          firstAt: at('10:00'),
          lastAt: at('10:02'),
          refusals: 4,
          sessions: 2,
          agents: 3,
          first: {
            sessionId: 'S',
            agentId: 'a1',
            type: 'subagent',
            subagentType: 'Explore',
            description: 'Look around',
          },
          overage: { status: 'allowed', disabledReason: null, using: true },
        },
      ],
    });
  });

  it('keeps apart two windows with one reset time and two resets of one window', () => {
    refuse({ at: at('10:00') });
    refuse({ at: at('10:01'), window: 'seven_day' });
    refuse({ at: at('10:02'), window: null });
    refuse({ at: at('15:00'), resetsAt: at('18:00') });
    // The first window again, after another one was reached: still that hit.
    refuse({ at: at('10:03') });

    const { hitCount, hits } = getLimitHits(db, 50);
    expect(hitCount).toBe(4);
    expect(hits.map((hit) => [hit.window, hit.resetsAt, hit.refusals])).toEqual([
      ['five_hour', at('18:00'), 1],
      [null, RESET, 1],
      ['seven_day', RESET, 1],
      ['five_hour', RESET, 2],
    ]);
  });

  it('counts refusals without a reset time apart and joins them to no hit', () => {
    refuse({ at: at('10:00'), resetsAt: null });
    refuse({ at: at('10:01') });
    refuse({ at: at('11:00'), resetsAt: null });

    expect(getLimitHits(db, 50)).toMatchObject({
      hitCount: 1,
      refusalCount: 3,
      withoutReset: { refusals: 2, lastAt: at('11:00') },
      hits: [{ refusals: 1 }],
    });
  });

  it('labels no agent it does not know and turns no missing fact into a no', () => {
    // An agent of that id exists, in another session.
    insertSession('T');
    db.prepare(
      `INSERT INTO agents (id, session_id, type, status) VALUES ('a1', 'T', 'subagent', 'completed')`,
    ).run();
    refuse({ session: 'S', agent: 'a1', at: at('10:00'), overage: [null, null, null] });

    expect(getLimitHits(db, 50).hits[0]).toMatchObject({
      first: {
        sessionId: 'S',
        agentId: 'a1',
        type: null,
        subagentType: null,
        description: null,
      },
      overage: { status: null, disabledReason: null, using: null },
    });
  });

  it('lists the most recently reached hits up to the limit and counts them all', () => {
    refuse({ at: at('10:00'), resetsAt: at('11:00') });
    refuse({ at: at('12:00'), resetsAt: at('13:00') });
    refuse({ at: at('14:00'), resetsAt: at('15:00') });
    const read = getLimitHits(db, 2);
    expect(read.hitCount).toBe(3);
    expect(read.hits.map((hit) => hit.firstAt)).toEqual([at('14:00'), at('12:00')]);
  });

  it('reads the refusals in index order and never the usage ledger', () => {
    const plan = db.prepare(`EXPLAIN QUERY PLAN ${LIMIT_REFUSALS_SQL}`).all() as {
      detail: string;
    }[];
    const details = plan.map((step) => step.detail);
    expect(details).toContain('SCAN r USING INDEX idx_limit_refusals_occurred_at');
    expect(details.filter((detail) => detail.startsWith('SCAN'))).toHaveLength(1);
    expect(details.join()).not.toContain('token_usage');
  });
});

describe('GET /api/limits/hits', () => {
  async function get(
    query: string,
    options: Pick<BuildServerOptions, 'ingestExclusions'> = {},
    headers: Record<string, string> = AUTH,
  ) {
    const app = buildServer({ token: TEST_TOKEN, schemaVersion: 7, db, ...options });
    try {
      return await app.inject({ method: 'GET', url: `/api/limits/hits${query}`, headers });
    } finally {
      await app.close();
    }
  }

  it('needs the token', async () => {
    expect((await get('', {}, {})).statusCode).toBe(401);
  });

  it('answers its schema and says what ingest could not read', async () => {
    refuse({ at: at('10:00') });
    const response = await get('', {
      ingestExclusions: () => ({ failing: 1, quarantined: 2, stale: 3 }),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json<LimitHitsDto>();
    expect([...Value.Errors(LimitHitsSchema, body)]).toEqual([]);
    expect(body.coverage).toEqual({
      sessionsExcluded: 1,
      sessionsQuarantined: 2,
      sessionsStale: 3,
    });
  });

  it('lists 50 hits unless asked for another number', async () => {
    for (let index = 0; index < 60; index += 1) {
      const minute = String(index).padStart(2, '0');
      refuse({ at: at(`10:${minute}`), resetsAt: at(`12:${minute}`) });
    }
    const byDefault = (await get('')).json<LimitHitsDto>();
    expect(byDefault.hits).toHaveLength(50);
    expect(byDefault.hitCount).toBe(60);
    expect(byDefault).not.toHaveProperty('coverage');
    expect((await get('?limit=1')).json<LimitHitsDto>().hits).toHaveLength(1);
    expect((await get('?limit=200')).json<LimitHitsDto>().hits).toHaveLength(60);
  });

  it.each(['?limit=0', '?limit=201', '?limit=x'])('refuses %s', async (query) => {
    expect((await get(query)).statusCode).toBe(400);
  });
});
