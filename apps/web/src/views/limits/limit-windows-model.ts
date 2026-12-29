/**
 * The pure half of the Limits page's open windows (LIM-4): how sure a window
 * is, what it was worked out from and how a line of a `/usage` answer reads.
 */
import type { LimitSnapshotRowDto, LimitWindowDto } from '../../dto';
import { utcMinuteLabel } from '../session/throughput-model';
import { resetText } from './limit-hits-model';

const STATE_LABELS: ReadonlyMap<string, string> = new Map([
  ['observed', 'observed'],
  ['estimated', 'estimate'],
  ['idle', 'none open'],
  ['unknown', 'not known'],
]);

export function windowStateLabel(state: string): string {
  return STATE_LABELS.get(state) ?? state;
}

/** `reset seen in /usage, 2026-04-01 12:00 UTC`, or what stands in for a reset. */
export function basisText({ anchor, state }: LimitWindowDto): string {
  if (anchor !== null) {
    const where = anchor.source === 'refusal' ? 'in a refusal' : 'in /usage';
    return `reset seen ${where}, ${utcMinuteLabel(anchor.seenAt)}`;
  }
  return state === 'estimated' ? 'usage only, no reset recorded' : 'no reset recorded';
}

/** `7 days, all models`, `7 days, <model>`; a kind added later is printed as it is. */
export function snapshotLimitLabel({ kind, scopeModel }: LimitSnapshotRowDto): string {
  if (kind === 'weekly_all') return '7 days, all models';
  const name = kind === 'weekly_scoped' ? '7 days' : kind;
  return scopeModel === null ? name : `${name}, ${scopeModel}`;
}

/** The reset of a printed percentage; once it is over, the percentage is of a closed window. */
export function snapshotResetText(resetsAt: string | null, nowMs: number): string {
  if (resetsAt === null) return 'not recorded';
  const text = resetText(resetsAt, nowMs);
  return Date.parse(resetsAt) <= nowMs ? `${text}: that window is over` : text;
}
