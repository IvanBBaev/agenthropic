/**
 * How long a session ran, and how much of it was waiting for the model and for
 * tools (2026-12-30), as Claude Code's own clock has it.
 *
 * The figures are on the `cost-state` records of the main transcript (see
 * `cost-state.ts`, which reads their dollars). They are cumulative, so the last
 * readable record is the session's latest state. MEASURED on the author's
 * corpus (2026-12-30, 1,142 records, numbers only): `totalDuration`,
 * `totalAPIDuration`, `totalAPIDurationWithoutRetries` and `totalToolDuration`
 * were non-negative integers on all; 1,102 records had all four above zero, 31
 * had no model and no tool time, 9 no tool time. The time without retries never
 * exceeded the time with them.
 *
 * THE PARTS DO NOT ADD UP TO THE WHOLE. Agents run side by side, so the model
 * time exceeded the session's on 5 records.
 *
 * All four figures come from ONE record. A field that is missing or not a
 * non-negative integer is null, and a record with none of them is passed over.
 *
 * Pure: no I/O, never throws.
 */
import { asRecord } from './owned-records';

/** The latest recorded durations of a session, in milliseconds. */
export interface ParsedSessionDurations {
  /** From start to the record, waiting for the user included. */
  readonly wallMs: number | null;
  /** Waiting for the model, attempts that failed and the pauses between them included. */
  readonly apiMs: number | null;
  readonly apiWithoutRetriesMs: number | null;
  readonly toolMs: number | null;
}

/** `value` when it is a non-negative integer; null otherwise. */
export function milliseconds(value: unknown): number | null {
  return Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : null;
}

/** The last readable durations of a session's MAIN transcript; null when it records none. */
export function extractSessionDurations(
  mainRecords: readonly unknown[],
): ParsedSessionDurations | null {
  let latest: ParsedSessionDurations | null = null;
  for (const raw of mainRecords) {
    const record = asRecord(raw);
    if (record?.['type'] !== 'cost-state') continue;
    const durations: ParsedSessionDurations = {
      wallMs: milliseconds(record['totalDuration']),
      apiMs: milliseconds(record['totalAPIDuration']),
      apiWithoutRetriesMs: milliseconds(record['totalAPIDurationWithoutRetries']),
      toolMs: milliseconds(record['totalToolDuration']),
    };
    if (Object.values(durations).some((value) => value !== null)) latest = durations;
  }
  return latest;
}
