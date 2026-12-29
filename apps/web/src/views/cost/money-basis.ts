/**
 * What a dollar figure on the cost page IS (2026-12-29, CST-4).
 *
 * Every dollar here is a token count at the API's dated list prices. Whether
 * anybody paid that amount depends on how the session was paid for, which is
 * recorded per session (`credentialKind`) and split per row
 * (`credentialTokens`). Three facts are possible, and none stands in for
 * another: a subscription login, an API key, and "the session did not record
 * it" - the common case, which is neither of the first two.
 *
 * THE RULE for a figure that sums several sessions: it is called an API bill
 * only when every token in it came from sessions that used an API key. One kind
 * throughout carries that kind's label. More than one kind is mixed, and a
 * mixed figure is never called a bill.
 */
import type { CredentialKindDto, CredentialTokensDto, DailyCostDto } from '../../dto';
import { isReadableDay } from '../cost-windows';

/** `none` is a figure with no tokens under it: there is nothing to label. */
export type MoneyBasis = 'bill' | 'api-equivalent' | 'not-recorded' | 'mixed' | 'none';

/** The label a figure carries. */
export const BASIS_LABEL: Readonly<Record<MoneyBasis, string>> = {
  bill: 'API bill',
  'api-equivalent': 'API-equivalent',
  'not-recorded': 'payment not recorded',
  mixed: 'mixed, not a bill',
  none: '',
};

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
 * The basis of a sum, from its token split. `!== 0` and not `> 0`: a count that
 * arrived unreadable is a kind that may be present, and must not let the rest
 * of the sum be called a bill.
 */
export function basisOfTokens(tokens: CredentialTokensDto): MoneyBasis {
  const present: MoneyBasis[] = [];
  if (tokens.apiKey !== 0) present.push('bill');
  if (tokens.subscriptionLogin !== 0) present.push('api-equivalent');
  if (tokens.notRecorded !== 0) present.push('not-recorded');
  const [only = 'none'] = present;
  return present.length > 1 ? 'mixed' : only;
}

/** The basis of one session's dollars. */
export function basisOfKind(kind: CredentialKindDto): Exclude<MoneyBasis, 'mixed' | 'none'> {
  if (kind === 'api_key') return 'bill';
  return kind === 'subscription_login' ? 'api-equivalent' : 'not-recorded';
}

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
