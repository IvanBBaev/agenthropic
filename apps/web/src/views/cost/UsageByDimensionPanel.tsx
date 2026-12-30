/**
 * Usage by one label (DIM-5, DIM-6): the view of `GET /api/cost/by-dimension`,
 * the usage of a period split by the skill, the agent type, the request source,
 * the effort level or the MCP server or tool each message was spent under. It
 * reads one of them at a time, the one chosen in its own menu.
 *
 * A message with nothing recorded has a row of its own, so the rows add up to
 * the ledger's total. The panel gives no count of runs and no duration: nothing
 * stored says where one run of a skill ends, and it says so in words.
 *
 * It reads for itself, inside the page's scope. A page with no days chosen asks
 * for none, and the server answers with its default period: the caption is
 * written from the days the answer echoes, not from the ones the page shows.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { fetchUsageByDimension } from '../../api';
import { readNowMs } from '../../clock';
import type { UsageByDimensionDto, UsageDimension, UsageDimensionFiguresDto } from '../../dto';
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

/** Most models one cell names; the rest are added up behind them. */
const LISTED_MODELS = 3;

interface DimensionText {
  /** In the menu, in the heading of the first column. */
  readonly label: string;
  /** In a sentence, and what one of them is called there. */
  readonly noun: string;
  readonly article: 'a' | 'an';
  /** How the values are read; the part all dimensions share is added to it. */
  readonly explained: ReactNode;
}

const DIMENSIONS: Record<UsageDimension, DimensionText> = {
  skill: {
    label: 'Skill',
    noun: 'skill',
    article: 'a',
    explained: (
      <>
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
      </>
    ),
  },
  agent_type: {
    label: 'Agent type',
    noun: 'agent type',
    article: 'an',
    explained: (
      <p>
        Claude Code names the type on most messages of a subagent. Where a message has no type, as
        with the agents you defined yourself, the row is the type stored for the agent that spent
        it. The main agent of a session has no type and stands under &quot;(main agent)&quot;. Only
        a message whose type is stored in neither place is in the row &quot;not recorded&quot;. The
        rows add up to all usage in the scope.
      </p>
    ),
  },
  request_source: {
    label: 'Request source',
    noun: 'request source',
    article: 'a',
    explained: (
      <p>
        The part of Claude Code that sent the request, in its own words: &quot;sdk&quot; is the main
        conversation of a session, &quot;agent:builtin&quot; a built-in agent and
        &quot;agent:custom&quot; an agent that you or a plugin defined. A message is in the row
        &quot;not recorded&quot; when Claude Code did not write the source; that says nothing about
        who sent it. The rows add up to all usage in the scope.
      </p>
    ),
  },
  effort: {
    label: 'Effort level',
    noun: 'effort level',
    article: 'an',
    explained: (
      <p>
        The effort level a message ran at, not the one asked for when an agent was started. A
        message is in the row &quot;not recorded&quot; when Claude Code did not write the level. The
        rows add up to all usage in the scope. A session that changed its level is counted in each
        of its rows, and the models of a row are the ones that ran at that level.
      </p>
    ),
  },
  mcp_server: {
    label: 'MCP server',
    noun: 'MCP server',
    article: 'an',
    explained: (
      <p>
        Claude Code names the MCP server on the messages it counts toward one. Every other message
        is in the row &quot;not recorded&quot;: either no MCP server was in use, or the name was not
        written or not kept. The rows add up to all usage in the scope. The tokens are those of the
        whole message, not of the tool&apos;s answer alone.
      </p>
    ),
  },
  mcp_tool: {
    label: 'MCP tool',
    noun: 'MCP tool',
    article: 'an',
    explained: (
      <p>
        A tool is shown behind its server, as &quot;server/tool&quot;, because two servers can name
        a tool alike. Where the server was not recorded, the row says so. Every message without a
        tool is in the row &quot;not recorded&quot;, also one that names only a server: either no
        MCP tool was in use, or the name was not written or not kept. The rows add up to all usage
        in the scope. The tokens are those of the whole message, not of the tool&apos;s answer
        alone.
      </p>
    ),
  },
};

const DIMENSION_OPTIONS = Object.entries(DIMENSIONS) as [UsageDimension, DimensionText][];

/** A value as the table names it. A tool without a server starts with the slash. */
function valueLabel(dimension: UsageDimension, value: string): string {
  return dimension === 'mcp_tool' && value.startsWith('/')
    ? `${value.slice(1)} (server not recorded)`
    : nameOrBlank(value, DIMENSIONS[dimension].noun);
}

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
  const [dimension, setDimension] = useState<UsageDimension>('skill');
  const [answer, setAnswer] = useState({ choice, dimension, state: LOADING });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const query = costQueryOf(choice, utcDayOf(readNowMs()));
    const defaulted = query.from === undefined && query.to === undefined;
    void fetchUsageByDimension(token, dimension, controller.signal, query).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        setAnswer({ choice, dimension, state: { kind: 'error', message: result.message } });
      } else {
        setAnswer({ choice, dimension, state: { kind: 'ready', report: result.data, defaulted } });
      }
    });
    return () => controller.abort();
  }, [token, reload, retry, choice, dimension, onAuthRejected, replayEpoch]);

  // An answer never stands under another scope or another dimension than its own.
  const state = answer.choice === choice && answer.dimension === dimension ? answer.state : LOADING;
  const title = `usage by ${DIMENSIONS[dimension].noun}`;
  return (
    <section aria-label={title} data-testid="usage-by-dimension">
      <h2>Usage by {DIMENSIONS[dimension].noun}</h2>
      <label>
        Split usage by{' '}
        <select
          value={dimension}
          onChange={(event) => setDimension(event.target.value as UsageDimension)}
        >
          {DIMENSION_OPTIONS.map(([value, { label }]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {state.kind === 'loading' && <p className="muted">Loading {title}…</p>}
      {state.kind === 'error' && (
        <>
          <p className="empty-state">
            <span className="status-error">✕</span> Could not load {title}: {state.message}
          </p>
          <button type="button" onClick={() => setRetry((count) => count + 1)}>
            Retry {title}
          </button>
        </>
      )}
      {state.kind === 'ready' && (
        <Report dimension={dimension} report={state.report} defaulted={state.defaulted} />
      )}
    </section>
  );
}

function Report({
  dimension,
  report,
  defaulted,
}: {
  readonly dimension: UsageDimension;
  readonly report: UsageByDimensionDto;
  readonly defaulted: boolean;
}) {
  const { total, notRecorded, values, scope } = report;
  const { label, noun, article, explained } = DIMENSIONS[dimension];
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
          <div className="kpis" role="group" aria-label={`usage by ${noun} totals`}>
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
              <span className="kpi-label">
                Tokens with {article} {noun} recorded
              </span>
              <span className="kpi-value">{formatTokens(named)}</span>
              <span className="muted kpi-note">
                {shareText(named, total.tokens)} of all tokens, {plural(report.valueCount, noun)}
              </span>
            </div>
          </div>
          <div className="table-scroll">
            <table className="data-table" aria-label={`usage by ${noun}`}>
              <thead>
                <tr>
                  <th scope="col">{label}</th>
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
                  <th scope="col">Models, by tokens</th>
                </tr>
              </thead>
              <tbody>
                {values.map((row) => (
                  <FiguresRow
                    key={row.value}
                    label={valueLabel(dimension, row.value)}
                    row={row}
                    all={total.tokens}
                  />
                ))}
                <FiguresRow label="not recorded" row={notRecorded} all={total.tokens} />
              </tbody>
            </table>
          </div>
          {unlisted > 0 && (
            <p className="muted" data-testid="dimension-capped">
              {plural(unlisted, `more ${noun}`)} with fewer tokens not listed (
              {formatTokens(unlistedTokens)} tokens).
            </p>
          )}
        </>
      )}
      {dimension === 'skill' && (
        <p className="muted" data-testid="dimension-runs">
          How many times a skill ran, and for how long, is not recorded.
        </p>
      )}
      <CaveatDetails summary="how this is counted" testId="dimension-explained">
        {explained}
        <p>
          The last column names the models of each row with their tokens, the largest first. Its
          dollars are not split by model.
        </p>
      </CaveatDetails>
    </>
  );
}

/** The largest models with their tokens, and what the others spent together. */
function modelsText(models: UsageDimensionFiguresDto['models']): string {
  if (models.length === 0) return '-';
  const rest = models.slice(LISTED_MODELS);
  const restTokens = rest.reduce((sum, { tokens }) => sum + tokens, 0);
  return [
    ...models
      .slice(0, LISTED_MODELS)
      .map(({ model, tokens }) => `${nameOrBlank(model, 'model')} ${formatTokens(tokens)}`),
    ...(rest.length === 0 ? [] : [`${rest.length} more ${formatTokens(restTokens)}`]),
  ].join(', ');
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
      <td>{modelsText(row.models)}</td>
    </tr>
  );
}
