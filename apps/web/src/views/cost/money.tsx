/**
 * The labels that say what the dollars are, and the tokens-first switch
 * (2026-12-29, CST-4). The rule itself lives in money-basis.ts.
 *
 * The figures on this page sit in a dozen panels, so what they share - the
 * reader's lead, and the basis of the scope the summary was computed in -
 * travels by context. Its default is the page without either: dollars first,
 * nothing known about how a session was paid for.
 */
import { createContext, use } from 'react';
import type { ReactNode } from 'react';
import type { CostScopeDto, CostSummaryDto, CredentialTokensDto } from '../../dto';
import { formatTokens, formatUsd } from '../../format';
import { CaveatDetails } from '../caveats';
import {
  BASIS_LABEL,
  BASIS_MEANING,
  basisOfTokens,
  MIXED_RULE,
  type MoneyBasis,
} from './money-basis';
import { isScoped } from './scope';

export interface MoneyView {
  readonly tokensFirst: boolean;
  /** The served summary, or null while there is none. */
  readonly summary: CostSummaryDto | null;
}

export const MoneyContext = createContext<MoneyView>({ tokensFirst: false, summary: null });

export function useTokensLead(): boolean {
  return use(MoneyContext).tokensFirst;
}

const BY_TOKENS = { column: 'tokens', direction: 'descending' } as const;

/** The order of an unsorted ranking: by tokens when they lead, else as served. */
export function useLedOrder(): typeof BY_TOKENS | null {
  return useTokensLead() ? BY_TOKENS : null;
}

function credentialTokensOf(summary: CostSummaryDto): CredentialTokensDto {
  const { subscriptionLogin, apiKey, notRecorded } = summary.perCredential;
  return {
    subscriptionLogin: subscriptionLogin.tokens,
    apiKey: apiKey.tokens,
    notRecorded: notRecorded.tokens,
  };
}

/** The label of a tile's dollars. Nothing for a figure with no tokens under it. */
export function BasisTag({ basis }: { readonly basis: MoneyBasis }) {
  return basis === 'none' ? null : (
    <span className="muted kpi-note money-basis">{BASIS_LABEL[basis]}</span>
  );
}

export function TotalBasisTag({ summary }: { readonly summary: CostSummaryDto }) {
  return <BasisTag basis={basisOfTokens(credentialTokensOf(summary))} />;
}

/** The label of a table row's dollars. */
export function BasisCell({ tokens }: { readonly tokens: CredentialTokensDto }) {
  return <td className="money-basis">{BASIS_LABEL[basisOfTokens(tokens)]}</td>;
}

/**
 * The two figures of a tile that shows both, led by the one the reader chose.
 * The other one stays in the note; neither is recomputed.
 */
export function LedFigures({
  costUsd,
  tokens,
  period,
  suffix = '',
  basis = 'none',
}: {
  readonly costUsd: number;
  readonly tokens: number;
  /** What the figures cover, printed before the secondary one. */
  readonly period: string;
  readonly suffix?: string;
  readonly basis?: MoneyBasis;
}) {
  const usd = formatUsd(costUsd);
  const count = `${formatTokens(tokens)} tokens`;
  const tokensFirst = useTokensLead();
  return (
    <>
      <span className="kpi-value">{tokensFirst ? count : usd}</span>
      <span className="muted kpi-note">
        {period} · {tokensFirst ? usd : count}
        {suffix}
      </span>
      <BasisTag basis={basis} />
    </>
  );
}

function sameScope(a: CostScopeDto, b: CostScopeDto): boolean {
  return a.from === b.from && a.to === b.to && a.project === b.project;
}

/**
 * What the dollars of a panel are when its own answer does not say how the
 * sessions were paid for. A panel that covers the summary's scope is a part of
 * that scope, so a scope of one kind settles it. In every other case the page
 * does not know, and says so.
 *
 * `scope` null is a panel that covers every project and all time.
 */
export function PanelBasis({ scope }: { readonly scope: CostScopeDto | null }) {
  const { summary } = use(MoneyContext);
  const covered =
    summary !== null &&
    (scope === null ? !isScoped(summary.scope) : sameScope(scope, summary.scope));
  const basis = covered ? basisOfTokens(credentialTokensOf(summary)) : 'mixed';
  if (basis === 'none') return null;
  return (
    <p className="muted money-basis" data-testid="panel-basis">
      {basis === 'mixed'
        ? 'Dollars here are API prices. This panel does not split them by how the sessions were paid for, so they are not a bill.'
        : `Dollars here: ${BASIS_LABEL[basis]} - see "How dollars are labelled" above.`}
    </p>
  );
}

/** What one session's dollars are; its kind is served with its row. */
export function SessionBasis({ basis }: { readonly basis: Exclude<MoneyBasis, 'none' | 'mixed'> }) {
  return (
    <p className="muted money-basis" data-testid="session-basis">
      Dollars here: {BASIS_LABEL[basis]} - {BASIS_MEANING[basis]}
    </p>
  );
}

const PARTS = [
  ['bill', 'apiKey'],
  ['api-equivalent', 'subscriptionLogin'],
  ['not-recorded', 'notRecorded'],
] as const;

function scopeSentence(summary: CostSummaryDto, basis: MoneyBasis): ReactNode {
  if (basis === 'none') return null;
  const lead = isScoped(summary.scope) ? 'Dollars in this scope' : 'Dollars on this page';
  if (basis !== 'mixed') return `${lead}: ${BASIS_LABEL[basis]} - ${BASIS_MEANING[basis]}`;
  const parts = PARTS.filter(([, key]) => summary.perCredential[key].tokens !== 0).map(
    ([kind, key]) => {
      const { tokens, costUsd } = summary.perCredential[key];
      return `${BASIS_LABEL[kind]} ${formatUsd(costUsd)} (${formatTokens(tokens)} tokens)`;
    },
  );
  return `${lead}: ${BASIS_LABEL.mixed} - ${parts.join(', ')}.`;
}

/** The switch, the sentence for the applied scope, and the rule behind a disclosure. */
export function MoneyNote({
  summary,
  tokensFirst,
  onTokensFirst,
}: {
  readonly summary: CostSummaryDto;
  readonly tokensFirst: boolean;
  readonly onTokensFirst: (on: boolean) => void;
}) {
  const sentence = scopeSentence(summary, basisOfTokens(credentialTokensOf(summary)));
  return (
    <div className="money-note" role="group" aria-label="dollars and tokens">
      <label>
        <input
          type="checkbox"
          checked={tokensFirst}
          onChange={(event) => onTokensFirst(event.target.checked)}
        />{' '}
        Tokens first
      </label>
      {sentence !== null && (
        <p className="muted" data-testid="money-basis-scope">
          {sentence}
        </p>
      )}
      <CaveatDetails summary="How dollars are labelled" testId="money-basis-rule">
        <p>Every dollar on this page is a token count at the API&apos;s dated list prices.</p>
        <ul>
          {(['bill', 'api-equivalent', 'not-recorded', 'mixed'] as const).map((basis) => (
            <li key={basis}>
              <strong>{BASIS_LABEL[basis]}</strong>: {BASIS_MEANING[basis]}
            </li>
          ))}
        </ul>
        <p>{MIXED_RULE}</p>
      </CaveatDetails>
    </div>
  );
}
