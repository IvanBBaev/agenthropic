/**
 * Usage limits, read from `quotaLimits` refusals and `/usage` snapshots
 * (2026-12-26): the enumerated fields only, attributed like usage, deduplicated
 * by record `uuid`, never thrown. Every record below is synthetic.
 */
import { describe, expect, it } from 'vitest';
import { extractUsageLimits, type UsageLimitTranscript } from '../src/parser/usage-limits';

const SESSION = 'e0e0e0e0-1111-4222-8333-444444444444';
const PARENT = 'a1a1a1a1';
const REFUSAL_1 = '0b0b0b02-0000-4000-8000-000000000001';
const REFUSAL_2 = '0b0b0b02-0000-4000-8000-000000000002';
const USAGE_1 = '0b0b0b02-0000-4000-8000-000000000003';
const USAGE_2 = '0b0b0b02-0000-4000-8000-000000000004';
const USAGE_3 = '0b0b0b02-0000-4000-8000-000000000005';
const FORK = 'b2b2b2b2';
const AT = '2026-12-20T10:00:00.000Z';
const RESET = '2026-12-20T15:00:00.000Z';

const QUOTA = {
  status: 'rejected',
  rateLimitType: 'five_hour',
  resetsAt: Date.parse(RESET) / 1000,
  overageStatus: 'rejected',
  overageDisabledReason: 'org_level_disabled',
  isUsingOverage: false,
  unifiedRateLimitFallbackAvailable: false,
};

/** A synthetic refusal; `record` overrides the envelope. */
function refusal(
  quota: Record<string, unknown> = {},
  record: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    type: 'assistant',
    uuid: REFUSAL_1,
    timestamp: AT,
    message: { content: [{ type: 'text', text: 'private refusal text' }] },
    quotaLimits: { ...QUOTA, ...quota },
    ...record,
  };
}

const WEEKLY = {
  group: 'weekly',
  kind: 'weekly_all',
  percent: 82,
  resets_at: '2026-12-24T09:00:00+02:00',
  severity: 'warning',
  is_active: true,
  scope: null,
};

/** A synthetic `/usage` record listing `limits`. */
function snapshot(limits: unknown, record: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: 'system',
    subtype: 'local_command',
    uuid: USAGE_1,
    timestamp: AT,
    content: 'private command output',
    usageReport: { rate_limits: { limits }, session: { total_cost_usd: 1 } },
    ...record,
  };
}

const transcript = (owner: string, records: unknown[]): UsageLimitTranscript => ({
  owner,
  isMain: owner === SESSION,
  records,
});
const read = (...records: unknown[]) => extractUsageLimits([transcript(SESSION, records)]);
const EMPTY = { refusals: [], snapshots: [], unreadable: 0, notRefused: 0, unreadableLimits: 0 };

describe('extractUsageLimits: refusals', () => {
  it('reads the window, the reset time and the overage state, and nothing else', () => {
    expect(read(refusal())).toEqual({
      ...EMPTY,
      refusals: [
        {
          uuid: REFUSAL_1,
          agentId: null,
          occurredAt: AT,
          window: 'five_hour',
          resetsAt: RESET,
          overageStatus: 'rejected',
          overageDisabledReason: 'org_level_disabled',
          usingOverage: false,
        },
      ],
    });
  });

  it('gives null for a field that is missing or not of the expected shape', () => {
    const bad = {
      rateLimitType: ' ',
      resetsAt: RESET,
      overageStatus: 3,
      overageDisabledReason: undefined,
      isUsingOverage: 'no',
    };
    expect(read(refusal(bad)).refusals).toEqual([
      {
        uuid: REFUSAL_1,
        agentId: null,
        occurredAt: AT,
        window: null,
        resetsAt: null,
        overageStatus: null,
        overageDisabledReason: null,
        usingOverage: null,
      },
    ]);
  });

  it.each([
    ['the first second', 1, '1970-01-01T00:00:01.000Z'],
    ['the last four-digit year', 253_402_300_799, '9999-12-31T23:59:59.000Z'],
    ['past the last four-digit year', 253_402_300_800, null],
    ['milliseconds', Date.parse(RESET), null],
    ['zero', 0, null],
    ['a fraction', 1.5, null],
  ])('reads a reset time as epoch seconds: %s', (_name, resetsAt, expected) => {
    expect(read(refusal({ resetsAt })).refusals[0]?.resetsAt).toBe(expected);
  });

  it('counts a quota record that is not a refusal instead of reporting one', () => {
    expect(read(refusal({ status: 'allowed' }))).toEqual({ ...EMPTY, notRefused: 1 });
  });
});

describe('extractUsageLimits: /usage snapshots', () => {
  it('reads each limit with its group, kind, percent, reset time and scoped model', () => {
    const scoped = {
      ...WEEKLY,
      kind: 'weekly_scoped',
      percent: 0,
      scope: { model: { display_name: 'Model A' }, surface: null },
    };
    expect(read(snapshot([WEEKLY, scoped]))).toEqual({
      ...EMPTY,
      snapshots: [
        {
          uuid: USAGE_1,
          agentId: null,
          recordedAt: AT,
          limits: [
            {
              group: 'weekly',
              kind: 'weekly_all',
              percent: 82,
              resetsAt: '2026-12-24T07:00:00.000Z',
              scopeModel: null,
            },
            {
              group: 'weekly',
              kind: 'weekly_scoped',
              percent: 0,
              resetsAt: '2026-12-24T07:00:00.000Z',
              scopeModel: 'Model A',
            },
          ],
        },
      ],
    });
  });

  it('keeps a limit past 100 percent, and one without a group or a readable reset time', () => {
    const result = read(snapshot([{ kind: 'session', percent: 104.5, resets_at: 'soon' }]));
    expect(result.snapshots[0]?.limits).toEqual([
      { group: null, kind: 'session', percent: 104.5, resetsAt: null, scopeModel: null },
    ]);
    expect(result.unreadableLimits).toBe(0);
  });

  it('leaves out and counts an entry with no kind or no percent', () => {
    const entries = [
      null,
      { ...WEEKLY, kind: '' },
      { ...WEEKLY, percent: '82' },
      { ...WEEKLY, percent: -1 },
      { ...WEEKLY, percent: Infinity },
      { ...WEEKLY, percent: NaN },
      WEEKLY,
    ];
    const result = read(snapshot(entries));
    expect(result.snapshots[0]?.limits.map((limit) => limit.percent)).toEqual([82]);
    expect(result.unreadableLimits).toBe(6);
  });

  it('keeps a snapshot that listed no limits', () => {
    const none = [
      snapshot([]),
      snapshot(null, { uuid: USAGE_2 }),
      snapshot([], { uuid: USAGE_3, usageReport: { rate_limits: null } }),
    ];
    expect(read(...none).snapshots.map(({ uuid, limits }) => [uuid, limits])).toEqual([
      [USAGE_1, []],
      [USAGE_2, []],
      [USAGE_3, []],
    ]);
  });
});

describe('extractUsageLimits: records', () => {
  it('ignores every other record', () => {
    const others = [
      null,
      'text',
      [refusal()],
      { type: 'assistant', uuid: 'x', timestamp: AT },
      { type: 'system', subtype: 'local_command', uuid: 'x', timestamp: AT },
      refusal({}, { type: 'user' }),
      refusal({}, { quotaLimits: null }),
      snapshot([WEEKLY], { type: 'user' }),
      snapshot([WEEKLY], { usageReport: [] }),
    ];
    expect(read(...others)).toEqual(EMPTY);
    expect(extractUsageLimits([])).toEqual(EMPTY);
  });

  it('leaves out and counts a record with no usable uuid or timestamp', () => {
    const records = [
      refusal({}, { uuid: undefined }),
      refusal({}, { timestamp: 'yesterday' }),
      refusal({}, { uuid: `${REFUSAL_1} and more` }),
      snapshot([WEEKLY], { uuid: 'free text' }),
      snapshot([WEEKLY], { timestamp: 5 }),
    ];
    expect(read(...records)).toEqual({ ...EMPTY, unreadable: 5 });
  });

  it('attributes a record to the transcript it sits in, not to its own agentId', () => {
    const result = extractUsageLimits([
      transcript(SESSION, [refusal({}, { agentId: PARENT })]),
      transcript(PARENT, [refusal({}, { uuid: REFUSAL_2 }), snapshot([WEEKLY])]),
    ]);
    expect(result.refusals.map(({ uuid, agentId }) => [uuid, agentId])).toEqual([
      [REFUSAL_1, null],
      [REFUSAL_2, PARENT],
    ]);
    expect(result.snapshots.map(({ agentId }) => agentId)).toEqual([PARENT]);
  });

  it('counts a repeated record once, on the first transcript that holds it', () => {
    const records = [refusal(), snapshot([WEEKLY, {}])];
    const result = extractUsageLimits([
      transcript(SESSION, [...records, ...records]),
      transcript(PARENT, records),
    ]);
    expect(result.refusals.map(({ agentId }) => agentId)).toEqual([null]);
    expect(result.snapshots.map(({ agentId }) => agentId)).toEqual([null]);
    expect(result.unreadableLimits).toBe(1);
  });

  it("leaves a fork's copy to its resolved parent even when the fork is read first", () => {
    const result = extractUsageLimits(
      [
        transcript(FORK, [refusal(), refusal({}, { uuid: REFUSAL_2 })]),
        transcript(PARENT, [refusal()]),
      ],
      new Map([[FORK, PARENT]]),
    );
    expect(result.refusals.map(({ uuid, agentId }) => [uuid, agentId])).toEqual([
      [REFUSAL_2, FORK],
      [REFUSAL_1, PARENT],
    ]);
  });

  it('keeps the records of a fork whose parent transcript is absent', () => {
    const result = extractUsageLimits([transcript(FORK, [refusal()])], new Map([[FORK, PARENT]]));
    expect(result.refusals.map(({ agentId }) => agentId)).toEqual([FORK]);
  });
});
