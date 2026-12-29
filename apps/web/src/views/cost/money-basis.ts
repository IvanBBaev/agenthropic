/**
 * What a dollar figure on the page IS. The labels and the rule are the shared
 * ones (`packages/shared/src/money-basis.ts`), which the server and the CLI
 * print from too. This module adds the sentences the page explains them with,
 * and the basis of a window of days.
 *
 * The relative path is on purpose, like the one in dto.ts: that module has no
 * runtime import of its own, so the schema library stays out of the bundle.
 */
import { basisOfTokens, type MoneyBasis } from '../../../../../packages/shared/src/money-basis';
import type { DailyCostDto } from '../../dto';
import { isReadableDay } from '../cost-windows';

export {
  BASIS_LABEL,
  basisOfKind,
  basisOfTokens,
  credentialTokensOf,
  type MoneyBasis,
} from '../../../../../packages/shared/src/money-basis';

/** What each label means, in one sentence. */
export const BASIS_MEANING: Readonly<Record<Exclude<MoneyBasis, 'none'>, string>> = {
  bill: 'the sessions used an API key, so the dollars are what the API bills at the dated price table.',
  'api-equivalent':
    'the sessions used a subscription login, so the dollars are what the tokens would cost at API prices, not what was paid.',
  'not-recorded':
    'the sessions did not record how they were paid for, so the dollars are API prices and may or may not have been paid.',
  mixed: 'the figure sums sessions paid for in different ways, so it is not a bill.',
};

/** The rule for a figure that sums several sessions, as the page states it. */
export const MIXED_RULE =
  'A figure that sums several sessions is called an API bill only when every token in it came from sessions that used an API key. If all of them share one kind, it carries the label of that kind. If the kinds differ, it is mixed and never called a bill.';

/**
 * The basis of a window of UTC days, both ends included - the same day rows the
 * window's own total is cut from.
 */
export function basisOfDays(
  perDay: readonly Pick<DailyCostDto, 'day' | 'credentialTokens'>[],
  from: string,
  to: string,
): MoneyBasis {
  const sum = { subscriptionLogin: 0, apiKey: 0, notRecorded: 0 };
  for (const { day, credentialTokens } of perDay) {
    if (!isReadableDay(day) || day < from || day > to) continue;
    sum.subscriptionLogin += credentialTokens.subscriptionLogin;
    sum.apiKey += credentialTokens.apiKey;
    sum.notRecorded += credentialTokens.notRecorded;
  }
  return basisOfTokens(sum);
}
