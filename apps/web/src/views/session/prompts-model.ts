/**
 * What the "Prompts" panel says (LAT-7), as pure functions over the
 * `GET /api/sessions/:id/prompts` answer. Every figure is one the server sent;
 * nothing is added up here.
 */
import type { PromptFiguresDto, SessionPromptsDto } from '../../dto';
import { formatTokens, nameOrBlank } from '../../format';
import { costText } from '../cost/LeakagePanel';
import { plural } from './tools-model';

/** Models a cell names before it says how many more there are. */
const NAMED_MODELS = 3;

/** The largest models with their tokens, and what the others spent together. */
export function promptModelsText(models: PromptFiguresDto['models']): string {
  if (models.length === 0) return '-';
  const rest = models.slice(NAMED_MODELS);
  const restTokens = rest.reduce((sum, { tokens }) => sum + tokens, 0);
  return [
    ...models
      .slice(0, NAMED_MODELS)
      .map(({ model, tokens }) => `${nameOrBlank(model, 'model name')} ${formatTokens(tokens)}`),
    ...(rest.length === 0 ? [] : [`${String(rest.length)} more ${formatTokens(restTokens)}`]),
  ].join(', ');
}

const ORIGINS: ReadonlyMap<string, string> = new Map([
  ['human', 'a person'],
  ['peer', 'another session'],
  ['task-notification', 'a finished background task'],
  ['coordinator', 'a coordinating agent'],
  ['auto-continuation', 'automatic continuation'],
  ['unclassified', 'not classified'],
  ['other', 'something else'],
]);

/** What submitted a prompt. A word this build does not know is printed as it came. */
export function originText(origin: string | null): string {
  if (origin === null) return 'not said';
  return ORIGINS.get(origin) ?? nameOrBlank(origin, 'origin');
}

/** How many of the session's prompts are not rows of their own. */
export function promptsNotListed({ coverage, prompts }: SessionPromptsDto): number {
  return coverage.prompts - prompts.length;
}

/** Whether any usage is outside the stored prompts. */
export function hasUnclaimedUsage({ notRecorded }: SessionPromptsDto): boolean {
  return notRecorded.messages !== 0 || notRecorded.tokens !== 0;
}

/** Whether there is a row to draw. */
export function hasPromptRows(answer: SessionPromptsDto): boolean {
  return answer.coverage.prompts !== 0 || hasUnclaimedUsage(answer);
}

/** The line under the heading. */
export function promptsSummaryText({ coverage, total }: SessionPromptsDto): string {
  const spent =
    total.tokens === 0
      ? 'no usage recorded'
      : `${formatTokens(total.tokens)} tokens, ${costText(total, false)}`;
  const prompts = coverage.recorded
    ? plural(coverage.prompts, 'prompt', 'prompts')
    : 'Prompts not recorded';
  return `${prompts}, ${spent}.`;
}
