/**
 * The words of the pricing drift panel (CST-2), kept apart from its markup.
 *
 * Nothing here computes money. The server compares Claude Code's own cost
 * figure with the band this project's rates allow and sends a verdict; this
 * module only names that verdict and groups the rows by what they ask of the
 * reader. Two dollar figures are compared once, in `boundaryNote`, and then as
 * PRINTED TEXT: to explain a row whose figures look equal, not to judge it.
 */
import type {
  CostReconciliationDto,
  ModelCostReconciliationDto,
  SessionCostReconciliationDto,
} from '../../dto';
import { formatUsd, quoteRawValue } from '../../format';
import { plural } from './shared';

const VERDICT_LABELS: ReadonlyMap<unknown, string> = new Map([
  ['drift', 'outside the band'],
  ['unpriced', 'no rate'],
  ['unverifiable', 'cannot be checked'],
  ['in-band', 'in band'],
]);

const REASON_LABELS: ReadonlyMap<unknown, string> = new Map([
  ['web-search-requests', 'web searches are billed per request, not by token'],
  ['cache-split-exceeds-total', 'the 1-hour cache writes exceed all cache writes'],
  ['unknown-model-cost', 'Claude Code itself had no price for a model'],
]);

/** A word this build does not know is quoted, never folded into a known one. */
function wordFor(labels: ReadonlyMap<unknown, string>, raw: unknown): string | null {
  const known = labels.get(raw);
  if (known !== undefined) return known;
  return typeof raw === 'string' ? `unrecognised (${quoteRawValue(raw)})` : null;
}

// The guard leaves both words unchecked on purpose (its rule 2), so each is
// read as `unknown` here, whatever the DTO type promises.
export function verdictText(verdict: unknown): string {
  return wordFor(VERDICT_LABELS, verdict) ?? 'unrecognised (no verdict sent)';
}

export function reasonText(reason: unknown): string | null {
  return wordFor(REASON_LABELS, reason);
}

export interface DriftGroups {
  /** Drift, and any verdict this build does not know: shown in full. */
  readonly flagged: readonly SessionCostReconciliationDto[];
  /** No rate, or not checkable: folded away. */
  readonly unchecked: readonly SessionCostReconciliationDto[];
}

/** In-band sessions are counted by the tiles and listed nowhere. */
export function groupSessions(sessions: readonly SessionCostReconciliationDto[]): DriftGroups {
  const flagged: SessionCostReconciliationDto[] = [];
  const unchecked: SessionCostReconciliationDto[] = [];
  for (const session of sessions) {
    if (session.verdict === 'in-band') continue;
    const isUnchecked = session.verdict === 'unpriced' || session.verdict === 'unverifiable';
    (isUnchecked ? unchecked : flagged).push(session);
  }
  return { flagged, unchecked };
}

/** The panel's one-sentence answer; `isAlarm` puts it in a banner. */
export function headline(report: CostReconciliationDto): {
  readonly isAlarm: boolean;
  readonly text: string;
} {
  const { sessionsReconciled: checked, verdicts } = report;
  if (verdicts.drift > 0) {
    return {
      isAlarm: true,
      text:
        `⚠ ${String(verdicts.drift)} of ${plural(checked, 'checked session')}: Claude Code's own ` +
        'cost is outside what our price table allows. A rate in the table is probably wrong.',
    };
  }
  if (checked === 0) return { isAlarm: false, text: 'No session could be checked.' };
  if (verdicts.inBand === checked) {
    return {
      isAlarm: false,
      text: `No drift: Claude Code's own cost is inside the band for every checked session (${String(checked)}).`,
    };
  }
  return {
    isAlarm: false,
    text: `No drift found, but only ${String(verdicts.inBand)} of ${plural(checked, 'checked session')} could be confirmed in band.`,
  };
}

/** Why some recorded sessions were not checked, or null when all were. */
export function skippedText(skipped: CostReconciliationDto['skipped']): string | null {
  const parts = [
    [skipped.noValidRecord, 'without a valid cost record'],
    [skipped.noSpan, 'without a start or end time'],
    [skipped.unreadable, 'with a stored record that could not be read'],
  ] as const;
  const present = parts.filter(([count]) => count > 0);
  if (present.length === 0) return null;
  return `Not checked: ${present.map(([count, why]) => `${plural(count, 'session')} ${why}`).join(', ')}.`;
}

/** The band as served, or null when there is none to show. */
export function bandText(model: ModelCostReconciliationDto): string | null {
  if (model.computedLowUsd === null || model.computedHighUsd === null) return null;
  const low = formatUsd(model.computedLowUsd);
  const high = formatUsd(model.computedHighUsd);
  return low === high ? low : `${low} to ${high}`;
}

/** A drift row whose figure prints the same as a band edge explains itself. */
export function boundaryNote(model: ModelCostReconciliationDto): string | null {
  if (model.verdict !== 'drift') return null;
  if (model.computedLowUsd === null || model.computedHighUsd === null) return null;
  const reported = formatUsd(model.reportedUsd);
  const edges = [formatUsd(model.computedLowUsd), formatUsd(model.computedHighUsd)];
  return edges.includes(reported) ? 'outside by less than the digits shown' : null;
}
