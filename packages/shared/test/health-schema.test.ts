import { describe, expect, it } from 'vitest';
import { Value } from '@sinclair/typebox/value';
import { HealthSchema, type HealthDto } from '../src/index';

/**
 * `HealthSchema` IS the object the server registers on `GET /api/health`, so
 * these tests pin the wire contract: which fields are required, what each
 * optional field admits, and that nothing else gets through.
 */
describe('HealthSchema', () => {
  it('accepts the minimal payload: status and schemaVersion only', () => {
    const dto: HealthDto = { status: 'ok', schemaVersion: 18 };
    expect(Value.Check(HealthSchema, dto)).toBe(true);
  });

  it('accepts the full payload with every optional field present', () => {
    const dto: HealthDto = {
      status: 'ok',
      schemaVersion: 18,
      ingestSkips: { oversize: 2, 'duplicate-session': 1, 'too-deep': 0 },
      ingest: 'idle',
      lastTickDurationMs: 12.5,
      crossSessionUsageCollisions: 0,
      sessionsExcluded: 3,
      sessionsQuarantined: 1,
    };
    expect(Value.Check(HealthSchema, dto)).toBe(true);
  });

  it('accepts the OPS-17 backup fields and rejects a negative or fractional backup age', () => {
    const dto: HealthDto = {
      status: 'ok',
      schemaVersion: 18,
      lastBackupAt: '2026-11-08T03:00:00.000Z',
      lastBackupAgeSeconds: 5400,
      lastMirrorAt: '2026-11-08T03:00:00.000Z',
      lastMirrorError: 'ENOENT',
    };
    expect(Value.Check(HealthSchema, dto)).toBe(true);
    expect(Value.Check(HealthSchema, { ...dto, lastBackupAgeSeconds: -1 })).toBe(false);
    expect(Value.Check(HealthSchema, { ...dto, lastBackupAgeSeconds: 1.5 })).toBe(false);
  });

  it('accepts the OPS-16 poll back-off and rejects a negative or fractional one', () => {
    const dto: HealthDto = {
      status: 'ok',
      schemaVersion: 18,
      lastTickDurationMs: 4500,
      pollBackoffIntervals: 2,
    };
    expect(Value.Check(HealthSchema, dto)).toBe(true);
    expect(Value.Check(HealthSchema, { ...dto, pollBackoffIntervals: 0 })).toBe(true);
    expect(Value.Check(HealthSchema, { ...dto, pollBackoffIntervals: -1 })).toBe(false);
    expect(Value.Check(HealthSchema, { ...dto, pollBackoffIntervals: 0.5 })).toBe(false);
  });

  it('accepts status "replaying": the server is up and still reading the corpus at boot', () => {
    const dto: HealthDto = { status: 'replaying', schemaVersion: 18, ingest: 'replaying' };
    expect(Value.Check(HealthSchema, dto)).toBe(true);
  });

  it('rejects a status other than "ok" or "replaying"', () => {
    expect(Value.Check(HealthSchema, { status: 'degraded', schemaVersion: 18 })).toBe(false);
    expect(Value.Check(HealthSchema, { status: 'idle', schemaVersion: 18 })).toBe(false);
  });

  it('rejects an extra top-level property (no accidental data leakage into the DTO)', () => {
    expect(Value.Check(HealthSchema, { status: 'ok', schemaVersion: 18, token: 'leak' })).toBe(
      false,
    );
  });

  it('rejects a non-integer schemaVersion', () => {
    expect(Value.Check(HealthSchema, { status: 'ok', schemaVersion: 18.5 })).toBe(false);
  });

  it('rejects ingestSkips with a non-integer count', () => {
    expect(
      Value.Check(HealthSchema, {
        status: 'ok',
        schemaVersion: 18,
        ingestSkips: { oversize: 1.5 },
      }),
    ).toBe(false);
  });

  it('rejects an ingest phase outside "replaying" | "idle"', () => {
    expect(Value.Check(HealthSchema, { status: 'ok', schemaVersion: 18, ingest: 'running' })).toBe(
      false,
    );
  });

  it('accepts a formatDrift census and rejects a fractional or extra drift field', () => {
    const formatDrift = {
      sessionsCensused: 4,
      sessionsWithDrift: 1,
      malformedLinesSkipped: 2,
      claudeCodeVersions: { '2.1.80': 3, '2.2.0': 1 },
      byClaudeCodeVersion: {
        '2.2.0': {
          unknownRecordTypes: { 'brand-new': 1 },
          unknownUsageKeys: { prompt_tokens: 2 },
          zeroUsageRecords: 2,
          unpricedUsage: { 'speed=fast': 3 },
        },
      },
    };
    expect(Value.Check(HealthSchema, { status: 'ok', schemaVersion: 26, formatDrift })).toBe(true);
    expect(
      Value.Check(HealthSchema, {
        status: 'ok',
        schemaVersion: 26,
        formatDrift: { ...formatDrift, malformedLinesSkipped: 0.5 },
      }),
    ).toBe(false);
    expect(
      Value.Check(HealthSchema, {
        status: 'ok',
        schemaVersion: 26,
        formatDrift: {
          ...formatDrift,
          byClaudeCodeVersion: {
            '2.2.0': {
              unknownRecordTypes: {},
              unknownUsageKeys: {},
              zeroUsageRecords: 0,
              unpricedUsage: {},
              x: 1,
            },
          },
        },
      }),
    ).toBe(false);
    // DAT-8: unpricedUsage is required and holds integer counts.
    for (const unpricedUsage of [undefined, { 'speed=fast': -1 }]) {
      expect(
        Value.Check(HealthSchema, {
          status: 'ok',
          schemaVersion: 26,
          formatDrift: {
            ...formatDrift,
            byClaudeCodeVersion: {
              '2.2.0': {
                unknownRecordTypes: {},
                unknownUsageKeys: {},
                zeroUsageRecords: 0,
                unpricedUsage,
              },
            },
          },
        }),
      ).toBe(false);
    }
  });

  it('accepts each transcriptRetention source and rejects a path or an unknown one', () => {
    const check = (transcriptRetention: unknown): boolean =>
      Value.Check(HealthSchema, { status: 'ok', schemaVersion: 40, transcriptRetention });
    expect(check({ source: 'settings', days: 0.5, recommendedMinDays: 365 })).toBe(true);
    expect(check({ source: 'default', recommendedMinDays: 365 })).toBe(true);
    expect(check({ source: 'unreadable', recommendedMinDays: 365 })).toBe(true);
    expect(check({ source: 'elsewhere', recommendedMinDays: 365 })).toBe(false);
    expect(check({ source: 'default' })).toBe(false);
    expect(check({ source: 'default', recommendedMinDays: 365, settingsPath: '/x' })).toBe(false);
  });

  it('requires exactly status and schemaVersion, so an optional field cannot silently become required', () => {
    expect(HealthSchema.required).toEqual(['status', 'schemaVersion']);
  });
});
