/**
 * The words of the session detail's "Models" panel (SES-2), free of React.
 *
 * Every figure is one the server sent. Nothing here adds rows up: the session's
 * own totals travel on the same payload as its models, so the summary and the
 * total row quote those.
 */
import type { SessionDetailDto } from '../../dto';
import { formatTokens, formatUsd } from '../../format';
import { plural } from '../cost/shared';

/** What the panel reads of `GET /api/sessions/:id`. */
export type SessionModels = Pick<
  SessionDetailDto,
  | 'models'
  | 'totalTokens'
  | 'totalCostUsd'
  | 'credentialKind'
  | 'unpricedTokens'
  | 'partial'
  | 'usageRecordsDropped'
>;

export function modelsSummaryText(detail: SessionModels): string {
  if (detail.models.length === 0) {
    return 'No model usage recorded for this session in the transcripts ingested so far.';
  }
  return `${plural(detail.models.length, 'model')}, ${formatTokens(detail.totalTokens)} tokens, ${formatUsd(detail.totalCostUsd)}.`;
}
