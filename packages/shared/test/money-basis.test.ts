/**
 * The label of a dollar figure. The load-bearing assertion: a sum is called a
 * bill only when every token in it came from sessions that used an API key.
 */
import { describe, expect, it } from 'vitest';
import {
  BASIS_LABEL,
  type CredentialTokensDto,
  basisOfKind,
  basisOfTokens,
  credentialTokensOf,
} from '../src/index';

const split = (
  apiKey: number,
  subscriptionLogin: number,
  notRecorded: number,
): CredentialTokensDto => ({ apiKey, subscriptionLogin, notRecorded });

describe('basisOfTokens', () => {
  it.each([
    [split(5, 0, 0), 'API bill'],
    [split(0, 5, 0), 'API-equivalent'],
    [split(0, 0, 5), 'payment not recorded'],
    [split(5, 1, 0), 'mixed, not a bill'],
    [split(5, 0, 1), 'mixed, not a bill'],
    [split(0, 5, 1), 'mixed, not a bill'],
    [split(5, 5, 5), 'mixed, not a bill'],
    [split(0, 0, 0), ''],
  ])('%o is "%s"', (tokens, label) => {
    expect(BASIS_LABEL[basisOfTokens(tokens)]).toBe(label);
  });

  it('never calls a sum with an unreadable count a bill', () => {
    expect(basisOfTokens(split(5, Number.NaN, 0))).toBe('mixed');
  });
});

describe('basisOfKind', () => {
  it.each([
    ['api_key', 'API bill'],
    ['subscription_login', 'API-equivalent'],
    ['not_recorded', 'payment not recorded'],
  ] as const)('%s is "%s"', (kind, label) => {
    expect(BASIS_LABEL[basisOfKind(kind)]).toBe(label);
  });
});

describe('credentialTokensOf', () => {
  it('takes the tokens of each kind of a cost summary', () => {
    const of = (tokens: number) => ({ tokens, costUsd: 0, unpricedTokens: 0, sessions: 1 });
    expect(
      credentialTokensOf({
        perCredential: { apiKey: of(1), subscriptionLogin: of(2), notRecorded: of(3) },
      }),
    ).toEqual(split(1, 2, 3));
  });
});
