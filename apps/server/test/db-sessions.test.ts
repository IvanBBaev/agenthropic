import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ParsedCostState } from '@agenthropic/core';
import { type SessionUpsert, upsertSession } from '../src/db/sessions';
import { createMigratedTempDb, type TempDb } from './helpers';

interface SessionRow {
  readonly id: string;
  readonly project_slug: string | null;
  readonly started_at: string | null;
  readonly last_activity_at: string | null;
  readonly status: string;
  readonly partial_reason: string | null;
  readonly partial_skipped_bytes: number | null;
  readonly usage_records_dropped: number;
  readonly claude_code_versions: string | null;
  readonly format_census: string | null;
  readonly cost_state: string | null;
  readonly credential_kind: string;
  readonly title: string | null;
  readonly ingest_seq: number;
}

/**
 * What an upsert that names no honesty field records: a whole read, nothing
 * dropped, no census known.
 */
const WHOLE = {
  status_source: null,
  status_at: null,
  partial_reason: null,
  partial_skipped_bytes: null,
  usage_records_dropped: 0,
  claude_code_versions: null,
  format_census: null,
  cost_state: null,
  custom_title: null,
  agent_name: null,
  credential_kind: 'not_recorded',
  title: null,
};

describe('upsertSession (WP-D4)', () => {
  let temp: TempDb;

  beforeEach(() => {
    temp = createMigratedTempDb();
  });

  afterEach(() => {
    temp.cleanup();
  });

  function readRow(id: string): SessionRow | undefined {
    return temp.db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRow | undefined;
  }

  function countRows(): number {
    return (temp.db.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n;
  }

  it('inserts a new session row', () => {
    const row: SessionUpsert = {
      id: 'session-1',
      projectSlug: 'agenthropic',
      startedAt: '2026-07-11T00:00:00Z',
      lastActivityAt: '2026-07-11T00:05:00Z',
      status: 'active',
    };
    upsertSession(temp.db, row);

    expect(countRows()).toBe(1);
    expect(readRow('session-1')).toEqual({
      id: 'session-1',
      project_slug: 'agenthropic',
      started_at: '2026-07-11T00:00:00Z',
      last_activity_at: '2026-07-11T00:05:00Z',
      status: 'active',
      ...WHOLE,
      ingest_seq: 1,
    });
  });

  it('updates the same single row on a second upsert with the same id', () => {
    upsertSession(temp.db, {
      id: 'session-1',
      projectSlug: 'agenthropic',
      startedAt: '2026-07-11T00:00:00Z',
      lastActivityAt: '2026-07-11T00:05:00Z',
      status: 'active',
    });
    upsertSession(temp.db, {
      id: 'session-1',
      projectSlug: 'agenthropic',
      startedAt: '2026-07-11T00:00:00Z',
      lastActivityAt: '2026-07-11T00:42:00Z',
      status: 'completed',
    });

    expect(countRows()).toBe(1);
    expect(readRow('session-1')).toEqual({
      id: 'session-1',
      project_slug: 'agenthropic',
      started_at: '2026-07-11T00:00:00Z',
      last_activity_at: '2026-07-11T00:42:00Z',
      status: 'completed',
      ...WHOLE,
      // S-1: the second upsert changed values, so it re-stamped the row.
      ingest_seq: 2,
    });
  });

  it('keeps the ingest stamp when an upsert rewrites identical values (S-1)', () => {
    const row: SessionUpsert = {
      id: 'session-1',
      projectSlug: 'agenthropic',
      startedAt: '2026-07-11T00:00:00Z',
      lastActivityAt: '2026-07-11T00:05:00Z',
      status: 'active',
    };
    upsertSession(temp.db, row);
    upsertSession(temp.db, row);

    expect(readRow('session-1')?.ingest_seq).toBe(1);
    expect(temp.db.prepare('SELECT seq FROM ingest_clock').get()).toEqual({ seq: 1 });
  });

  it('accepts a null projectSlug', () => {
    upsertSession(temp.db, {
      id: 'session-2',
      projectSlug: null,
      startedAt: null,
      lastActivityAt: null,
      status: 'active',
    });

    expect(countRows()).toBe(1);
    expect(readRow('session-2')).toEqual({
      id: 'session-2',
      project_slug: null,
      started_at: null,
      last_activity_at: null,
      status: 'active',
      ...WHOLE,
      ingest_seq: 1,
    });
  });
});

describe('upsertSession - R13 format census columns', () => {
  let temp: TempDb;

  beforeEach(() => {
    temp = createMigratedTempDb();
  });

  afterEach(() => {
    temp.cleanup();
  });

  const BASE: SessionUpsert = {
    id: 'session-c',
    projectSlug: 'agenthropic',
    startedAt: '2026-07-11T00:00:00Z',
    lastActivityAt: '2026-07-11T00:05:00Z',
    status: 'active',
  };

  function census(): { claude_code_versions: string | null; format_census: string | null } {
    return temp.db
      .prepare('SELECT claude_code_versions, format_census FROM sessions WHERE id = ?')
      .get('session-c') as { claude_code_versions: string | null; format_census: string | null };
  }

  it('stores sorted versions and the census as JSON, overwritten by the next pass', () => {
    upsertSession(temp.db, {
      ...BASE,
      claudeCodeVersions: ['2.1.81', '2.1.80'],
      formatCensus: { malformedLines: 2, byVersion: {} },
    });
    expect(census()).toEqual({
      claude_code_versions: '["2.1.80","2.1.81"]',
      format_census: '{"malformedLines":2,"byVersion":{}}',
    });

    upsertSession(temp.db, {
      ...BASE,
      claudeCodeVersions: ['2.1.81'],
      formatCensus: { malformedLines: 0, byVersion: {} },
    });
    expect(census()).toEqual({
      claude_code_versions: '["2.1.81"]',
      format_census: '{"malformedLines":0,"byVersion":{}}',
    });
  });

  it('writes byte-identical JSON on an identical replay and does not bump ingest_seq', () => {
    const row: SessionUpsert = {
      ...BASE,
      claudeCodeVersions: ['2.1.80'],
      formatCensus: {
        malformedLines: 0,
        byVersion: {
          '2.1.80': {
            unknownRecordTypes: { novel: 1 },
            unknownUsageKeys: {},
            zeroUsageRecords: 0,
            unpricedUsage: {},
          },
        },
      },
    };
    upsertSession(temp.db, row);
    const first = temp.db.prepare('SELECT * FROM sessions').get();
    upsertSession(temp.db, row);
    expect(temp.db.prepare('SELECT * FROM sessions').get()).toEqual(first);
  });

  it('rejects a non-JSON value at the column CHECK', () => {
    upsertSession(temp.db, BASE);
    expect(() =>
      temp.db
        .prepare("UPDATE sessions SET format_census = 'not json' WHERE id = 'session-c'")
        .run(),
    ).toThrow(/CHECK constraint failed/);
  });
});

describe('upsertSession - DAT-10 cost_state column', () => {
  let temp: TempDb;

  beforeEach(() => {
    temp = createMigratedTempDb();
  });

  afterEach(() => {
    temp.cleanup();
  });

  const BASE: SessionUpsert = {
    id: 'session-k',
    projectSlug: 'agenthropic',
    startedAt: '2026-07-11T00:00:00Z',
    lastActivityAt: '2026-07-11T00:05:00Z',
    status: 'active',
  };
  const PARTIAL = { partialReason: 'main-transcript-oversize', partialSkippedBytes: 10 } as const;

  function costState(records: number): ParsedCostState {
    return {
      records,
      malformedRecords: 0,
      latest: { totalCostUsd: records / 10, hasUnknownModelCost: false, models: [] },
    };
  }

  function stored(): unknown {
    const row = temp.db
      .prepare('SELECT cost_state FROM sessions WHERE id = ?')
      .get('session-k') as {
      cost_state: string | null;
    };
    return row.cost_state === null ? null : JSON.parse(row.cost_state);
  }

  it('stores the snapshot as JSON and lets a whole pass overwrite it, NULL included', () => {
    upsertSession(temp.db, { ...BASE, costState: costState(1) });
    expect(stored()).toEqual(costState(1));
    upsertSession(temp.db, { ...BASE, costState: costState(2) });
    expect(stored()).toEqual(costState(2));
    upsertSession(temp.db, { ...BASE, costState: null });
    expect(stored()).toBeNull();
  });

  it('keeps the stored snapshot on a partial pass that read no main transcript', () => {
    upsertSession(temp.db, { ...BASE, costState: costState(3) });
    upsertSession(temp.db, { ...BASE, ...PARTIAL });
    expect(stored()).toEqual(costState(3));
  });

  it('takes a partial pass snapshot when it has one of its own', () => {
    upsertSession(temp.db, { ...BASE, costState: costState(3) });
    upsertSession(temp.db, { ...BASE, ...PARTIAL, costState: costState(4) });
    expect(stored()).toEqual(costState(4));
  });

  it('writes byte-identical JSON on an identical replay', () => {
    const row: SessionUpsert = { ...BASE, costState: costState(5) };
    upsertSession(temp.db, row);
    const first = temp.db.prepare('SELECT * FROM sessions').get();
    upsertSession(temp.db, row);
    expect(temp.db.prepare('SELECT * FROM sessions').get()).toEqual(first);
  });
});

describe('upsertSession - title column (migration 31)', () => {
  let temp: TempDb;

  beforeEach(() => {
    temp = createMigratedTempDb();
  });

  afterEach(() => {
    temp.cleanup();
  });

  const BASE: SessionUpsert = {
    id: 'session-t',
    projectSlug: 'agenthropic',
    startedAt: '2026-07-11T00:00:00Z',
    lastActivityAt: '2026-07-11T00:05:00Z',
    status: 'active',
  };
  const PARTIAL = { partialReason: 'main-transcript-oversize', partialSkippedBytes: 10 } as const;

  function stored(): string | null {
    const row = temp.db.prepare('SELECT title FROM sessions WHERE id = ?').get('session-t') as {
      title: string | null;
    };
    return row.title;
  }

  it('is NULL when the pass carries no title', () => {
    upsertSession(temp.db, BASE);
    expect(stored()).toBeNull();
  });

  it('stores the title and lets a whole pass overwrite it, NULL included', () => {
    upsertSession(temp.db, { ...BASE, title: 'Add session titles' });
    expect(stored()).toBe('Add session titles');
    upsertSession(temp.db, { ...BASE, title: 'Add session titles and agent labels' });
    expect(stored()).toBe('Add session titles and agent labels');
    upsertSession(temp.db, { ...BASE, title: null });
    expect(stored()).toBeNull();
  });

  it('keeps the stored title on a partial pass that read no main transcript', () => {
    upsertSession(temp.db, { ...BASE, title: 'Add session titles' });
    upsertSession(temp.db, { ...BASE, ...PARTIAL });
    expect(stored()).toBe('Add session titles');
  });

  it('takes a partial pass title when it has one of its own', () => {
    upsertSession(temp.db, { ...BASE, title: 'old' });
    upsertSession(temp.db, { ...BASE, ...PARTIAL, title: 'new' });
    expect(stored()).toBe('new');
  });

  it('writes a byte-identical row on an identical replay', () => {
    const row: SessionUpsert = { ...BASE, title: 'Add session titles' };
    upsertSession(temp.db, row);
    const first = temp.db.prepare('SELECT * FROM sessions').get();
    upsertSession(temp.db, row);
    expect(temp.db.prepare('SELECT * FROM sessions').get()).toEqual(first);
  });

  it('refuses a title the label rule would never produce', () => {
    // The CHECK is the storage-layer half of the bound: a write path that
    // skipped `storedLabel` fails loudly instead of widening the column.
    expect(() => upsertSession(temp.db, { ...BASE, title: '' })).toThrow(/CHECK constraint failed/);
    expect(() => upsertSession(temp.db, { ...BASE, title: 'a'.repeat(121) })).toThrow(
      /CHECK constraint failed/,
    );
    upsertSession(temp.db, { ...BASE, title: 'a'.repeat(120) });
    expect(stored()).toBe('a'.repeat(120));
  });
});

describe('upsertSession - credential_kind column (migration 41)', () => {
  let temp: TempDb;

  beforeEach(() => {
    temp = createMigratedTempDb();
  });

  afterEach(() => {
    temp.cleanup();
  });

  const base: SessionUpsert = {
    id: 'session-k',
    projectSlug: 'proj',
    startedAt: null,
    lastActivityAt: null,
    status: 'working',
  };
  const partial = { partialReason: 'main-transcript-oversize' as const };

  function write(row: Partial<SessionUpsert>): unknown {
    upsertSession(temp.db, { ...base, ...row });
    return temp.db.prepare('SELECT credential_kind FROM sessions').pluck().get();
  }

  it('stores the kind, and a whole pass overwrites it', () => {
    expect(write({})).toBe('not_recorded');
    expect(write({ credentialKind: 'api_key' })).toBe('api_key');
    expect(write({ credentialKind: 'subscription_login' })).toBe('subscription_login');
    expect(write({ credentialKind: null })).toBe('not_recorded');
  });

  it('keeps the stored kind on a partial pass that read none', () => {
    write({ credentialKind: 'subscription_login' });
    expect(write(partial)).toBe('subscription_login');
    expect(write({ ...partial, credentialKind: 'api_key' })).toBe('api_key');
  });
});

describe.each(['customTitle', 'agentName'] as const)(
  'upsertSession - %s (migration 42)',
  (field) => {
    let temp: TempDb;

    beforeEach(() => {
      temp = createMigratedTempDb();
    });

    afterEach(() => {
      temp.cleanup();
    });

    function write(row: Partial<SessionUpsert>): unknown {
      upsertSession(temp.db, {
        id: 'session-n',
        projectSlug: 'proj',
        startedAt: null,
        lastActivityAt: null,
        status: 'working',
        ...row,
      });
      const column = field === 'customTitle' ? 'custom_title' : 'agent_name';
      return temp.db.prepare(`SELECT ${column} FROM sessions`).pluck().get();
    }

    it('is overwritten by a whole pass and kept by a partial one that read none', () => {
      const partial = { partialReason: 'main-transcript-oversize' as const };
      expect(write({})).toBeNull();
      expect(write({ [field]: 'one' })).toBe('one');
      expect(write(partial)).toBe('one');
      expect(write({ ...partial, [field]: 'two' })).toBe('two');
      expect(write({ [field]: null })).toBeNull();
    });
  },
);
