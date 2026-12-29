/**
 * The pure half of the Limits page's hits log (LIM-3): how a window, a reset
 * time and the state of extra usage read. What was not recorded is said to be
 * not recorded, and a name Claude Code adds later is printed as it is.
 */
import type { LimitHitsDto, LimitOverageDto } from '../../dto';
import { formatDuration, formatTokens } from '../../format';
import { utcMinuteLabel } from '../session/throughput-model';

/** Hits asked for. */
export const LIMIT_HIT_ROWS = 50;

const WINDOW_LABELS: ReadonlyMap<string, string> = new Map([
  ['five_hour', '5 hours'],
  ['seven_day', '7 days'],
  ['seven_day_overage_included', '7 days, extra usage included'],
]);

export function limitWindowLabel(window: string | null): string {
  if (window === null) return 'not recorded';
  return WINDOW_LABELS.get(window) ?? window;
}

/** `2026-04-02 13:00 UTC, in 2h 05m`, or `…, passed` once that time is over. */
export function resetText(resetsAt: string, nowMs: number): string {
  const label = utcMinuteLabel(resetsAt);
  const leftMs = Date.parse(resetsAt) - nowMs;
  if (Number.isNaN(leftMs)) return label;
  return leftMs > 0 ? `${label}, in ${formatDuration(leftMs)}` : `${label}, passed`;
}

/** `in use`, `rejected (org_level_disabled)`, `not in use` or `not recorded`. */
export function overageText({ status, disabledReason, using }: LimitOverageDto): string {
  if (using === true) return 'in use';
  const state = status ?? (using === false ? 'not in use' : 'not recorded');
  return disabledReason === null ? state : `${state} (${disabledReason})`;
}

/** `3 limits reached, 14 requests refused.` */
export function hitsSummary({ hitCount, refusalCount }: LimitHitsDto): string {
  const limits = `${formatTokens(hitCount)} ${hitCount === 1 ? 'limit' : 'limits'} reached`;
  const requests = `${formatTokens(refusalCount)} ${refusalCount === 1 ? 'request' : 'requests'} refused`;
  return `${limits}, ${requests}.`;
}
