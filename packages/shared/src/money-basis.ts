/**
 * What a dollar figure IS: the four labels and the one rule that picks between
 * them. The server, the CLI and the page all read them from here.
 *
 * Every dollar is a token count at the API's dated list prices. Whether anybody
 * paid that amount depends on how the session was paid for, which is recorded
 * per session (`credentialKind`) and split per row (`credentialTokens`). Three
 * facts are possible, and none stands in for another: a subscription login, an
 * API key, and "the session did not record it" - the common case, which is
 * neither of the first two.
 *
 * THE RULE for a figure that sums several sessions: it is called an API bill
 * only when every token in it came from sessions that used an API key. One kind
 * throughout carries that kind's label. More than one kind is mixed, and a
 * mixed figure is never called a bill.
 *
 * NO RUNTIME IMPORT belongs in this module: the browser bundle takes it by
 * path, without the rest of the package and its schema library.
 */
import type { CostSummaryDto, CredentialKindDto, CredentialTokensDto } from './schemas/cost';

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

/** The token split of a cost summary's totals. */
export function credentialTokensOf({
  perCredential: { subscriptionLogin, apiKey, notRecorded },
}: Pick<CostSummaryDto, 'perCredential'>): CredentialTokensDto {
  return {
    subscriptionLogin: subscriptionLogin.tokens,
    apiKey: apiKey.tokens,
    notRecorded: notRecorded.tokens,
  };
}

/** The basis of one session's dollars. */
export function basisOfKind(kind: CredentialKindDto): Exclude<MoneyBasis, 'mixed' | 'none'> {
  if (kind === 'api_key') return 'bill';
  return kind === 'subscription_login' ? 'api-equivalent' : 'not-recorded';
}
