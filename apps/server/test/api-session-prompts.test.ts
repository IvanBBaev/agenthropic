/**
 * `GET /api/sessions/:id/prompts` (LAT-7): the usage of a session per prompt.
 * Pins that the parts add up to the session's own total - with several bucket
 * rows per message, usage without a prompt, unpriced usage and a cut list - and
 * that no prompt id is served. The 409 for a rejected session is pinned in
 * `api-session-rejected.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import {
  SessionPromptsResponseSchema,
  type PromptFiguresDto,
  type SessionPromptsDto,
} from '@agenthropic/shared';
import { getSessionDetail, getSessionPrompts } from '../src/api/queries';
import {
  SESSION_PROMPTS_SQL,
  SESSION_PROMPT_USAGE_SQL,
} from '../src/api/read-models/session-prompts';
import { buildServer } from '../src/server';
import { createMigratedTempDb, TEST_TOKEN, type TempDb } from './helpers';

const AUTH = { authorization: `Bearer ${TEST_TOKEN}` };
const OPUS = 'claude-opus-4-8';
const UNKNOWN = 'synthetic-model-without-price';
/** 10:MM on the test day, in the stored form. */
const at = (minute: number) => `2026-12-20T10:${String(minute).padStart(2, '0')}:00.000Z`;

const NOTHING: PromptFiguresDto = {
  tokens: 0,
  costUsd: 0,
  unpricedTokens: 0,
  messages: 0,
  agents: 0,
  models: [],
};

let temp: TempDb;

function usage(
  message: string,
  agent: string | null,
  model: string,
  buckets: Readonly<Record<string, number>>,
  prompt?: string | null,
  session = 's1',
): void {
  for (const [bucket, tokens] of Object.entries(buckets)) {
    temp.db
      .prepare(
        `INSERT INTO token_usage (session_id, agent_id, message_id, model, bucket, tokens, occurred_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(session, agent, message, model, bucket, tokens, at(30));
  }
  if (prompt !== undefined) {
    temp.db
      .prepare(
        'INSERT INTO usage_message_facts (message_id, prompt_id, thinking_ms) VALUES (?, ?, 5)',
      )
      .run(message, prompt);
  }
}

function read(session = 's1', maxPrompts?: number) {
  const prompts = getSessionPrompts(temp.db, session, maxPrompts);
  if (prompts === undefined) throw new Error('no such session');
  return prompts;
}

beforeEach(() => {
  temp = createMigratedTempDb();
  temp.db.exec(`
    INSERT INTO sessions (id, project_slug, started_at, last_activity_at, status) VALUES
      ('s1', 'proj-a', '${at(0)}', '${at(59)}', 'working'),
      ('s2', 'proj-b', '${at(0)}', '${at(59)}', 'working'),
      ('old', 'proj-b', '${at(0)}', '${at(59)}', 'working');
    UPDATE sessions SET credential_kind = 'subscription_login' WHERE id = 's1';
    UPDATE sessions SET partial_reason = 'main-transcript-oversize', partial_skipped_bytes = 999,
                        usage_records_dropped = 2
     WHERE id = 's2';
    INSERT INTO session_durations (session_id) VALUES ('s1'), ('s2');
    INSERT INTO agents (id, session_id, type, status, parent_agent_id) VALUES
      ('s1', 's1', 'main', 'working', NULL),
      ('ag1', 's1', 'subagent', 'working', 's1'),
      ('s2', 's2', 'main', 'working', NULL);
    INSERT INTO prompts (prompt_id, session_id, submitted_at, origin) VALUES
      ('prompt-c', 's1', '${at(9)}', 'task-notification'),
      ('prompt-a', 's1', '${at(1)}', 'human'),
      ('prompt-b', 's1', '${at(5)}', NULL),
      ('prompt-x', 's2', '${at(2)}', 'human');
  `);
  usage('m1', 's1', OPUS, { input: 1000, output: 200, cache_read: 5000 }, 'prompt-a');
  usage('m2', 'ag1', OPUS, { input: 300, output: 50 }, 'prompt-a');
  usage('m3', 'ag1', UNKNOWN, { input: 7000, output: 10 }, 'prompt-a');
  usage('m4', 's1', OPUS, { output: 400 }, 'prompt-c');
  // No facts, facts without a prompt, a prompt never stored, another session's.
  usage('m5', 's1', OPUS, { input: 11, output: 1 });
  usage('m6', 's1', OPUS, { input: 13 }, null);
  usage('m7', 's1', UNKNOWN, { input: 17 }, 'prompt-lost');
  usage('m8', null, OPUS, { input: 19 }, 'prompt-x');
  usage('m9', 's2', OPUS, { input: 23 }, 'prompt-x', 's2');
});

afterEach(() => {
  temp.cleanup();
});

describe('getSessionPrompts', () => {
  it('is undefined for a session with no row', () => {
    expect(getSessionPrompts(temp.db, 'nope')).toBeUndefined();
  });

  it.each([undefined, 2, 1, 0])(
    "adds up to the session's own total when it lists at most %s prompts",
    (maxPrompts) => {
      const { total, prompts, notListed, notRecorded } = read('s1', maxPrompts);
      const parts = [...prompts, notListed, notRecorded];
      const sum = (pick: (figures: PromptFiguresDto) => number) =>
        parts.reduce((all, figures) => all + pick(figures), 0);
      const detail = getSessionDetail(temp.db, 's1');

      expect(sum((figures) => figures.tokens)).toBe(detail?.totalTokens);
      expect(sum((figures) => figures.unpricedTokens)).toBe(detail?.unpricedTokens);
      expect(sum((figures) => figures.costUsd)).toBeCloseTo(detail?.totalCostUsd ?? NaN, 10);
      expect(sum((figures) => figures.messages)).toBe(8);
      expect(total.tokens).toBe(14021);
      expect(total.tokens).toBe(detail?.totalTokens);
      expect(total.costUsd).toBeCloseTo(detail?.totalCostUsd ?? NaN, 10);
      expect(total.costUsd).toBeGreaterThan(0);
      expect(total.unpricedTokens).toBe(7027);
      expect(total.messages).toBe(8);
      for (const { model, tokens } of total.models) {
        const inParts = sum(
          (figures) => figures.models.find((part) => part.model === model)?.tokens ?? 0,
        );
        expect(inParts).toBe(tokens);
      }
    },
  );

  it('numbers the prompts by time, lists the newest first and counts a message once', () => {
    const { prompts } = read();
    expect(prompts.map(({ number, submittedAt, origin }) => [number, submittedAt, origin])).toEqual(
      [
        [3, at(9), 'task-notification'],
        [2, at(5), null],
        [1, at(1), 'human'],
      ],
    );
    expect(prompts[2]).toMatchObject({
      tokens: 13560,
      unpricedTokens: 7010,
      messages: 3,
      agents: 2,
      models: [
        { model: UNKNOWN, tokens: 7010, unpricedTokens: 7010 },
        { model: OPUS, tokens: 6550, unpricedTokens: 0 },
      ],
    });
    // A prompt with no usage is still a prompt.
    expect(prompts[1]).toEqual({ number: 2, submittedAt: at(5), origin: null, ...NOTHING });
  });

  it('puts all usage without a prompt of this session in one place', () => {
    expect(read().notRecorded).toMatchObject({
      tokens: 11 + 1 + 13 + 17 + 19,
      unpricedTokens: 17,
      messages: 4,
      // The usage of `m8` names no agent.
      agents: 1,
    });
    expect(read().notListed).toEqual(NOTHING);
  });

  it('orders models with equal tokens by name', () => {
    usage('n1', 's2', 'model-b', { input: 23 }, null, 's2');
    usage('n2', 's2', 'model-a', { input: 23 }, null, 's2');
    expect(read('s2').total.models.map(({ model }) => model)).toEqual([OPUS, 'model-a', 'model-b']);
  });

  it('keeps the numbers of a cut list and sums the prompts it leaves out', () => {
    const whole = read();
    const cut = read('s1', 1);
    expect(cut.prompts).toEqual(whole.prompts.slice(0, 1));
    expect(cut.notListed).toMatchObject({ tokens: 13560, messages: 3, agents: 2 });
    expect(cut.coverage).toEqual(whole.coverage);
    expect(cut.coverage.prompts).toBe(3);
  });

  it('says that prompts were not looked for in a session read before they were', () => {
    expect(read('old')).toEqual({
      sessionId: 'old',
      credentialKind: 'not_recorded',
      total: NOTHING,
      notRecorded: NOTHING,
      notListed: NOTHING,
      prompts: [],
      coverage: { partial: null, usageRecordsDropped: 0, recorded: false, prompts: 0 },
    });
    expect(read('s1').coverage.recorded).toBe(true);
  });

  it('serves what the dollars are and what the totals leave out', () => {
    expect(read('s1').credentialKind).toBe('subscription_login');
    expect(read('s2').coverage).toMatchObject({
      partial: { reason: 'main-transcript-oversize', skippedBytes: 999 },
      usageRecordsDropped: 2,
    });
  });

  it('reads one session through its indexes', () => {
    const plan = (sql: string) =>
      temp.db
        .prepare<unknown[], { detail: string }>(`EXPLAIN QUERY PLAN ${sql}`)
        .all('s1')
        .map(({ detail }) => detail);
    const usagePlan = plan(SESSION_PROMPT_USAGE_SQL);
    for (const step of [
      /^SEARCH tu USING INDEX idx_token_usage_session_id \(session_id=\?\)/,
      /^SEARCH f USING PRIMARY KEY \(message_id=\?\)/,
      /^SEARCH p USING INDEX sqlite_autoindex_prompts_1 \(prompt_id=\?\)/,
    ]) {
      expect(usagePlan).toContainEqual(expect.stringMatching(step));
    }
    const promptsPlan = plan(SESSION_PROMPTS_SQL);
    expect(promptsPlan).toContainEqual(
      expect.stringMatching(/^SEARCH prompts USING INDEX idx_prompts_session \(session_id=\?\)/),
    );
    for (const detail of [...usagePlan, ...promptsPlan]) expect(detail).not.toMatch(/^SCAN/);
  });
});

describe('GET /api/sessions/:id/prompts', () => {
  async function get(
    url: string,
    options: { readonly rejected?: boolean; readonly headers?: Record<string, string> } = {},
  ) {
    const app = buildServer({
      token: TEST_TOKEN,
      schemaVersion: 7,
      db: temp.db,
      ...(options.rejected === undefined
        ? {}
        : {
            ingestRejection: () =>
              options.rejected === true
                ? { code: 'ingest-failing' as const, reason: 'synthetic' }
                : undefined,
          }),
    });
    try {
      return await app.inject({ method: 'GET', url, headers: options.headers ?? AUTH });
    } finally {
      await app.close();
    }
  }

  it('is behind the auth gate', async () => {
    const response = await get('/api/sessions/s1/prompts', { headers: {} });
    expect(response.statusCode).toBe(401);
    expect(response.body).not.toContain(OPUS);
  });

  it('serves the read model, with no ingest note when the server has no ingest seam', async () => {
    const response = await get('/api/sessions/s1/prompts');
    expect(response.statusCode).toBe(200);
    const body = response.json<SessionPromptsDto>();
    expect(Value.Check(SessionPromptsResponseSchema, body)).toBe(true);
    expect(body).toEqual(read());
  });

  it('serves no prompt id', async () => {
    expect((await get('/api/sessions/s1/prompts')).body).not.toContain('prompt-');
  });

  it.each([false, true])('reports a failed latest read as %s', async (rejected) => {
    const response = await get('/api/sessions/s1/prompts', { rejected });
    expect(response.statusCode).toBe(200);
    expect(response.json<SessionPromptsDto>().coverage.latestIngestFailed).toBe(rejected);
  });

  it('answers 404 for an unknown session', async () => {
    const response = await get('/api/sessions/nope/prompts');
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'Session not found.' });
  });
});
