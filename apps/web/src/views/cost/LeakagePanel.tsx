/**
 * Delegation leakage (CST-5): the view of `GET /api/cost/delegation-leakage`,
 * the subagent usage that ran on the same model as the subagent's parent.
 *
 * It shows tokens, their actual cost and their share, per model and per agent
 * type. It names no cheaper model, prints no "would have cost" figure and does
 * not rank models: whether a row was worth its price is the reader's call.
 *
 * It reads for itself, so a failure here does not take the cost page with it,
 * but inside the page's scope. The caption is written from the scope the
 * answer echoes, and an answer to an older choice is not shown under a new one.
 */
import { useEffect, useState } from 'react';
import { fetchDelegationLeakage } from '../../api';
import { PanelBasis } from './money';
import { readNowMs } from '../../clock';
import type { DelegationLeakageDto } from '../../dto';
import { agentTypeLabel, formatTokens, formatUsd, formatUsdDense, nameOrBlank } from '../../format';
import { CaveatDetails } from '../caveats';
import type { ViewProps } from '../types';
import {
  costQueryOf,
  isScoped,
  isWindowed,
  scopeNote,
  utcDayOf,
  type CostScopeChoice,
} from './scope';
import { plural, UnpricedCell } from './shared';

type LeakageFigures = Pick<
  DelegationLeakageDto,
  'agents' | 'tokens' | 'costUsd' | 'unpricedTokens'
>;

type LeakageState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly report: DelegationLeakageDto };

const LOADING: LeakageState = { kind: 'loading' };

/** `tokens` as a part of `all`; the edges are worded, never rounded to 0 or 100. */
export function shareText(tokens: number, all: number): string {
  if (tokens === 0 || all === 0) return '0%';
  if (tokens === all) return '100%';
  const percent = (tokens / all) * 100;
  if (percent < 0.1) return 'under 0.1%';
  if (percent > 99.9) return 'over 99.9%';
  return `${percent.toFixed(1)}%`;
}

/** The cost, or a word for it when no price covers any of the tokens. */
export function costText(
  { tokens, unpricedTokens, costUsd }: Omit<LeakageFigures, 'agents'>,
  dense: boolean,
): string {
  if (tokens > 0 && unpricedTokens === tokens) return 'unpriced';
  return dense ? formatUsdDense(costUsd) : formatUsd(costUsd);
}

export function LeakagePanel({
  token,
  onAuthRejected,
  replayEpoch,
  reload,
  choice,
}: Pick<ViewProps, 'token' | 'onAuthRejected' | 'replayEpoch'> & {
  /** The page's refresh counter: Refresh re-reads this panel too. */
  readonly reload: number;
  /** The scope chosen on the page. */
  readonly choice: CostScopeChoice;
}) {
  const [answer, setAnswer] = useState({ choice, state: LOADING });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const query = costQueryOf(choice, utcDayOf(readNowMs()));
    void fetchDelegationLeakage(token, controller.signal, query).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        setAnswer({ choice, state: { kind: 'error', message: result.message } });
      } else {
        setAnswer({ choice, state: { kind: 'ready', report: result.data } });
      }
    });
    return () => controller.abort();
  }, [token, reload, retry, choice, onAuthRejected, replayEpoch]);

  const state = answer.choice === choice ? answer.state : LOADING;
  return (
    <section aria-label="delegation leakage" data-testid="delegation-leakage">
      <h2>
        Delegation leakage <span className="badge-estimate">estimate</span>
      </h2>
      <p className="muted" data-testid="leakage-counts">
        Counts subagent usage that ran on the same model as its parent; it is an estimate, because
        the parent&apos;s model is inferred.
      </p>
      {state.kind === 'loading' && <p className="muted">Loading delegation leakage…</p>}
      {state.kind === 'error' && (
        <>
          <p className="empty-state">
            <span className="status-error">✕</span> Could not load delegation leakage:{' '}
            {state.message}
          </p>
          <button type="button" onClick={() => setRetry((count) => count + 1)}>
            Retry delegation leakage
          </button>
        </>
      )}
      {state.kind === 'ready' && <LeakageReport report={state.report} />}
    </section>
  );
}

function LeakageReport({ report }: { readonly report: DelegationLeakageDto }) {
  const { scope, subagentTokens } = report;
  const undated = scope.undatedExcluded.tokens;
  const unlistedTypes = report.agentTypeCount - report.byAgentType.length;
  return (
    <>
      <PanelBasis scope={scope} />
      <p className="muted" data-testid="leakage-scope">
        {isScoped(scope) ? `Scope: ${scopeNote(scope)}.` : 'Every project, all time.'}
        {isWindowed(scope) &&
          undated > 0 &&
          ` ${formatTokens(undated)} subagent tokens carry no timestamp and are left out of this window.`}
      </p>
      {subagentTokens === 0 ? (
        <p className="empty-state">No subagent usage in this scope.</p>
      ) : (
        <>
          <div className="kpis" role="group" aria-label="delegation leakage totals">
            <Tile
              label="Tokens on the parent's model"
              value={formatTokens(report.tokens)}
              note={`by ${plural(report.agents, 'subagent')}`}
            />
            <Tile
              label="What they cost"
              value={costText(report, false)}
              note={
                report.unpricedTokens === 0
                  ? 'at the price of their date'
                  : `${formatTokens(report.unpricedTokens)} tokens have no price and are not in it`
              }
            />
            <Tile
              label="Share of subagent tokens"
              value={shareText(report.tokens, subagentTokens)}
              note={`of ${formatTokens(subagentTokens)} subagent tokens`}
            />
          </div>
          {report.unresolvedAgents > 0 && (
            <p className="muted" data-testid="leakage-unresolved">
              The parent&apos;s model is unknown for {plural(report.unresolvedAgents, 'subagent')} (
              {formatTokens(report.unresolvedTokens)} tokens). They are in the subagent total, not
              in the count above.
            </p>
          )}
          {report.tokens === 0 ? (
            <p className="empty-state">
              No subagent usage in this scope is known to have run on the model of its parent.
            </p>
          ) : (
            <>
              <LeakageTable
                name="delegation leakage by model"
                heading="Model"
                all={subagentTokens}
                rows={report.byModel.map((row) => ({
                  ...row,
                  label: nameOrBlank(row.model, 'model'),
                }))}
              />
              <LeakageTable
                name="delegation leakage by agent type"
                heading="Agent type"
                all={subagentTokens}
                rows={report.byAgentType.map((row) => ({
                  ...row,
                  label: agentTypeLabel(row.agentType, null),
                }))}
              />
              {unlistedTypes > 0 && (
                <p className="muted" data-testid="leakage-types-capped">
                  {plural(unlistedTypes, 'more agent type')} with fewer tokens not listed.
                </p>
              )}
            </>
          )}
        </>
      )}
      <CaveatDetails summary="how this is counted" testId="leakage-explained">
        <p>
          The parent&apos;s model is the one on the usage row with the most output tokens, taken
          from the nearest ancestor that has usage, over the whole session whatever days are chosen.
          Each usage message of a subagent counts only if its own model is exactly that one.
        </p>
        <p>
          Tokens and models are the recorded ones. The cost is what those tokens cost, each at the
          price of its own date. The panel does not judge whether the model was the right one.
        </p>
      </CaveatDetails>
    </>
  );
}

function Tile({
  label,
  value,
  note,
}: {
  readonly label: string;
  readonly value: string;
  readonly note: string;
}) {
  return (
    <div className="kpi">
      <span className="kpi-label">{label}</span>
      <span className="kpi-value">{value}</span>
      <span className="muted kpi-note">{note}</span>
    </div>
  );
}

function LeakageTable({
  name,
  heading,
  all,
  rows,
}: {
  readonly name: string;
  readonly heading: string;
  /** All subagent tokens in the scope: what every share is a part of. */
  readonly all: number;
  readonly rows: readonly (LeakageFigures & { readonly label: string })[];
}) {
  return (
    <table className="data-table" aria-label={name}>
      <thead>
        <tr>
          <th scope="col">{heading}</th>
          <th scope="col" className="num">
            Subagents
          </th>
          <th scope="col" className="num">
            Tokens
          </th>
          <th scope="col" className="num">
            Share of subagent tokens
          </th>
          <th scope="col" className="num">
            Cost
          </th>
          <th scope="col" className="num">
            Unpriced tokens
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            <td>{row.label}</td>
            <td className="num">{row.agents}</td>
            <td className="num">{formatTokens(row.tokens)}</td>
            <td className="num">{shareText(row.tokens, all)}</td>
            <td className="num">{costText(row, true)}</td>
            <UnpricedCell tokens={row.unpricedTokens} />
          </tr>
        ))}
      </tbody>
    </table>
  );
}
