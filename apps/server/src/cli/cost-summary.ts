/** What `today` and `top sessions` read from `/api/cost/summary`. */
import { CostSummaryResponseSchema, type CostSummaryDto } from '@agenthropic/shared';
import { queryOf, readApi } from './read-command';
import type { CliContext } from './run';
import { formatCount } from './terminal';

export function readCostSummary(
  context: CliContext,
  parameters: Record<string, string | undefined>,
): Promise<CostSummaryDto> {
  return readApi(context, '/api/cost/summary', queryOf(parameters), CostSummaryResponseSchema);
}

/** The fields that say how complete the summary's figures are, for `--json`. */
export function completenessOf(summary: CostSummaryDto): Partial<CostSummaryDto> {
  const {
    partialSessions,
    usageRecordsDropped,
    sessionsWithMalformedLines,
    malformedLinesSkipped,
    coverage,
  } = summary;
  return {
    partialSessions,
    usageRecordsDropped,
    sessionsWithMalformedLines,
    malformedLinesSkipped,
    ...(coverage === undefined ? {} : { coverage }),
  };
}

/** Usage no window can hold, because its transcript line has no time. */
export function undatedNote(tokens: number): string[] {
  return tokens > 0
    ? [`Not included: ${formatCount(tokens)} tokens with no recorded time, which belong to no day.`]
    : [];
}

/**
 * Why the summary's figures can be too low. The API counts these over the
 * project or the whole corpus, never over the days asked for, so each is a
 * reason for doubt and not a proof that usage of these days is missing.
 */
export function completenessNotes(summary: CostSummaryDto): string[] {
  const reasons = [
    [summary.partialSessions, 'sessions read in part'],
    [summary.usageRecordsDropped, 'usage records without an id'],
    [summary.sessionsWithMalformedLines, 'sessions with unreadable lines'],
    [summary.coverage?.sessionsExcluded ?? 0, 'sessions whose last read failed'],
  ] as const;
  const found = reasons
    .filter(([count]) => count > 0)
    .map(([count, what]) => `${what}: ${formatCount(count)}`);
  return found.length > 0
    ? [`The figures can be too low. Counted over all days, ${found.join('; ')}.`]
    : [];
}
