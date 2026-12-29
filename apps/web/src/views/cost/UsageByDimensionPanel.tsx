/**
 * Usage by skill (DIM-5): the view of `GET /api/cost/by-dimension`, the usage
 * of a period split by the skill each message was spent under.
 *
 * A message with no recorded skill has a row of its own, so the rows add up to
 * the ledger's total. The panel gives no count of runs and no duration: nothing
 * stored says where one run of a skill ends, and it says so in words.
 *
 * It reads for itself, inside the page's scope. A page with no days chosen asks
 * for none, and the server answers with its default period: the caption is
 * written from the days the answer echoes, not from the ones the page shows.
 */
import { useEffect, useState } from 'react';
import { fetchUsageByDimension } from '../../api';
import { readNowMs } from '../../clock';
import type { UsageByDimensionDto, UsageDimensionFiguresDto } from '../../dto';
import { formatTokens, nameOrBlank } from '../../format';
import { CaveatDetails } from '../caveats';
import type { ViewProps } from '../types';
import { costText, shareText } from './LeakagePanel';
import { BasisCell, LedFigures } from './money';
import { basisOfTokens } from './money-basis';
import { costQueryOf, scopeNote, utcDayOf, windowText, type CostScopeChoice } from './scope';
import { plural, UnpricedCell } from './shared';

type PanelState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | {
      readonly kind: 'ready';
      readonly report: UsageByDimensionDto;
      /** No day was asked for, so the server chose the period. */
      readonly defaulted: boolean;
    };

const LOADING: PanelState = { kind: 'loading' };

export function UsageByDimensionPanel({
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
    const defaulted = query.from === undefined && query.to === undefined;
    void fetchUsageByDimension(token, 'skill', controller.signal, query).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        setAnswer({ choice, state: { kind: 'error', message: result.message } });
      } else {
        setAnswer({ choice, state: { kind: 'ready', report: result.data, defaulted } });
      }
    });
    return () => controller.abort();
  }, [token, reload, retry, choice, onAuthRejected, replayEpoch]);

  const state = answer.choice === choice ? answer.state : LOADING;
  return (
    <section aria-label="usage by skill" data-testid="usage-by-dimension">
      <h2>Usage by skill</h2>
      {state.kind === 'loading' && <p className="muted">Loading usage by skill…</p>}
      {state.kind === 'error' && (
        <>
          <p className="empty-state">
            <span className="status-error">✕</span> Could not load usage by skill: {state.message}
          </p>
          <button type="button" onClick={() => setRetry((count) => count + 1)}>
            Retry usage by skill
          </button>
        </>
      )}
      {state.kind === 'ready' && <Report report={state.report} defaulted={state.defaulted} />}
    </section>
  );
}

function Report({
  report,
  defaulted,
}: {
  readonly report: UsageByDimensionDto;
  readonly defaulted: boolean;
}) {
  const { total, notRecorded, values, scope } = report;
  const undated = scope.undatedExcluded.tokens;
  const named = total.tokens - notRecorded.tokens;
  const unlisted = report.valueCount - values.length;
  const unlistedTokens = named - values.reduce((sum, row) => sum + row.tokens, 0);
  return (
    <>
      <p className="muted" data-testid="dimension-scope">
        Scope: {scopeNote(scope)}.
        {defaulted &&
          ' No days are chosen on this page, so this panel reads the most recent ones; choose days above to read a longer period.'}
        {undated > 0 &&
          ` ${formatTokens(undated)} tokens carry no timestamp and are left out of every period.`}
      </p>
      {total.messages === 0 ? (
        <p className="empty-state">No usage in this scope.</p>
      ) : (
        <>
          <div className="kpis" role="group" aria-label="usage by skill totals">
            <div className="kpi">
              <span className="kpi-label">All usage in this scope</span>
              <LedFigures
                costUsd={total.costUsd}
                tokens={total.tokens}
                period={windowText(scope)}
                suffix={
                  total.unpricedTokens === 0
                    ? ''
                    : ` · ${formatTokens(total.unpricedTokens)} tokens have no price`
                }
                basis={basisOfTokens(total.credentialTokens)}
              />
            </div>
            <div className="kpi">
              <span className="kpi-label">Tokens with a skill recorded</span>
              <span className="kpi-value">{formatTokens(named)}</span>
              <span className="muted kpi-note">
                {shareText(named, total.tokens)} of all tokens, {plural(report.valueCount, 'skill')}
              </span>
            </div>
          </div>
          <table className="data-table" aria-label="usage by skill">
            <thead>
              <tr>
                <th scope="col">Skill</th>
                <th scope="col" className="num">
                  Tokens
                </th>
                <th scope="col" className="num">
                  Share
                </th>
                <th scope="col" className="num">
                  Cost
                </th>
                <th scope="col">Dollars are</th>
                <th scope="col" className="num">
                  Unpriced tokens
                </th>
                <th scope="col" className="num">
                  Messages
                </th>
                <th scope="col" className="num">
                  Sessions
                </th>
                <th scope="col" className="num">
                  Agents
                </th>
                <th scope="col">Last used (UTC)</th>
              </tr>
            </thead>
            <tbody>
              {values.map((row) => (
                <FiguresRow
                  key={row.value}
                  label={nameOrBlank(row.value, 'skill')}
                  row={row}
                  all={total.tokens}
                />
              ))}
              <FiguresRow label="not recorded" row={notRecorded} all={total.tokens} />
            </tbody>
          </table>
          {unlisted > 0 && (
            <p className="muted" data-testid="dimension-capped">
              {plural(unlisted, 'more skill')} with fewer tokens not listed (
              {formatTokens(unlistedTokens)} tokens).
            </p>
          )}
        </>
      )}
      <p className="muted" data-testid="dimension-runs">
        How many times a skill ran, and for how long, is not recorded.
      </p>
      <CaveatDetails summary="how this is counted" testId="dimension-explained">
        <p>
          Claude Code names the skill on each message it spends under one. A message with no name is
          in the row &quot;not recorded&quot;: either no skill was in use, or the name was not
          written or not kept. The rows add up to all usage in the scope. An agent that used two
          skills is counted in both rows.
        </p>
        <p>
          Nothing stored says where one run of a skill ends and the next begins, so there is no
          count of runs. The time between the first and the last message of a skill includes the
          hours nobody worked, so it is not shown as a duration. The messages, the sessions, the
          agents and the last day are what the records support.
        </p>
      </CaveatDetails>
    </>
  );
}

function FiguresRow({
  label,
  row,
  all,
}: {
  readonly label: string;
  readonly row: UsageDimensionFiguresDto;
  /** All tokens in the scope: what every share is a part of. */
  readonly all: number;
}) {
  return (
    <tr>
      <td>{label}</td>
      <td className="num">{formatTokens(row.tokens)}</td>
      <td className="num">{shareText(row.tokens, all)}</td>
      <td className="num">{costText(row, true)}</td>
      <BasisCell tokens={row.credentialTokens} />
      <UnpricedCell tokens={row.unpricedTokens} />
      <td className="num">{row.messages}</td>
      <td className="num">{row.sessions}</td>
      <td className="num">{row.agents}</td>
      <td>{row.lastAt === null ? '-' : row.lastAt.slice(0, 10)}</td>
    </tr>
  );
}
