/**
 * The session detail's "Tools" panel (2026-12-23): which tools each agent of
 * the selected session called, how often, and how the calls ended - the
 * reader of `GET /api/sessions/:id/tools`.
 *
 * Tables, not a chart: the question is "which tool, how many, how many went
 * wrong", which a reader answers by scanning a row, and a table is the form a
 * screen reader can walk cell by cell.
 *
 * Four rules, each one the rest of the app already keeps:
 *
 * - COUNTERS ONLY. The server stores no input, output, command, path or error
 *   text, so there is nothing else to show, and the panel says so.
 * - A MISSING FLAG IS NOT FALSE. Each outcome is printed against the calls
 *   that recorded it (see `tools-model.ts`); "not recorded" is said, never
 *   rendered as a zero.
 * - NO RESULT IS NOT A FAILURE. A call nothing answers yet (still running, or
 *   the session ended mid-call) is counted under "No result" and nowhere else.
 * - FETCHED ONCE, AGED ON SCREEN. Like the API errors section, the panel reads
 *   once per selected session (and again on Refresh); it does not follow the
 *   stream, and the read's age is printed.
 */
import { useEffect, useState } from 'react';
import { fetchSessionTools } from '../../api';
import { readNowMs } from '../../clock';
import type { AgentToolsDto, SessionToolsDto, ToolCallCountsDto } from '../../dto';
import { CaveatDetails } from '../caveats';
import { sessionRejectionText, type SessionRejectionText } from '../session-rejection';
import { snapshotAge } from '../snapshot';
import {
  agentHeading,
  countText,
  errorsText,
  interruptedText,
  plural,
  sessionSummaryText,
  timedOutText,
  toolLabel,
} from './tools-model';

type PanelState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'error';
      readonly message: string;
      readonly rejection: SessionRejectionText | undefined;
    }
  | { readonly kind: 'ready'; readonly profile: SessionToolsDto; readonly fetchedAtMs: number };

/** The outcome cells of one row, shared by tool rows and the agent's total row. */
function OutcomeCells({ counts }: { readonly counts: ToolCallCountsDto }) {
  return (
    <>
      <td className="num">{countText(counts.calls)}</td>
      <td className="num">{errorsText(counts)}</td>
      <td className="num">{interruptedText(counts)}</td>
      <td className="num">{timedOutText(counts)}</td>
      <td className="num">{countText(counts.noResult)}</td>
    </>
  );
}

function AgentTable({
  agent,
  sessionId,
}: {
  readonly agent: AgentToolsDto;
  readonly sessionId: string;
}) {
  const heading = agentHeading(agent, sessionId);
  return (
    <>
      <h4>{heading}</h4>
      <div className="table-scroll">
        <table className="data-table" aria-label={`tool calls of ${heading}`}>
          <thead>
            <tr>
              <th>Tool</th>
              <th className="num">Calls</th>
              <th className="num">Errors</th>
              <th className="num">Interrupted</th>
              <th className="num">Timed out</th>
              <th className="num">No result</th>
            </tr>
          </thead>
          <tbody>
            {agent.tools.map((row) => (
              <tr key={JSON.stringify(row.tool)}>
                <td>
                  {row.tool === null ? (
                    <span className="muted">{toolLabel(null)}</span>
                  ) : (
                    <code>{toolLabel(row.tool)}</code>
                  )}
                </td>
                <OutcomeCells counts={row} />
              </tr>
            ))}
          </tbody>
          {agent.tools.length > 1 && (
            <tfoot>
              <tr>
                <th scope="row">All tools</th>
                <OutcomeCells counts={agent.totals} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </>
  );
}

export function SessionToolsPanel({
  token,
  sessionId,
  nowMs,
  onAuthRejected,
}: {
  readonly token: string;
  readonly sessionId: string;
  readonly nowMs: number;
  readonly onAuthRejected: () => void;
}) {
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    // One panel per session: the caller keys it by session id, so a newly
    // selected session starts from 'loading' and a Refresh keeps the read on
    // screen until the next one lands.
    const controller = new AbortController();
    void fetchSessionTools(token, sessionId, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        setState({
          kind: 'error',
          message: result.message,
          rejection: sessionRejectionText(result),
        });
      } else {
        setState({ kind: 'ready', profile: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, sessionId, reload, onAuthRejected]);

  let body;
  if (state.kind === 'loading') {
    body = <p className="muted">Loading tool calls…</p>;
  } else if (state.kind === 'error') {
    body = (
      <div data-testid="session-tools-error">
        <p className="empty-state">
          <span className="status-error">✕</span>{' '}
          {state.rejection === undefined
            ? `Could not load tool calls: ${state.message}`
            : state.rejection.text}
        </p>
        {state.rejection?.retryable !== false && (
          <button type="button" onClick={refresh}>
            Retry
          </button>
        )}
      </div>
    );
  } else {
    const { profile } = state;
    const age = snapshotAge(state.fetchedAtMs, nowMs);
    const { coverage } = profile;
    body = (
      <>
        <div
          className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
          data-testid="session-tools-provenance"
        >
          Tool calls read {age.label}
          {age.aged ? ' - remembered, not observed.' : '.'}{' '}
          <button type="button" onClick={refresh}>
            Refresh tools
          </button>
        </div>
        <div className="muted" data-testid="session-tools-summary">
          {sessionSummaryText(profile.totals, profile.toolCount, profile.agents.length)}{' '}
          <CaveatDetails summary="what is counted">
            A call is one tool use in an agent&apos;s transcript, counted once under the agent whose
            transcript holds it. &quot;Errors&quot; are results flagged as errors; a result with no
            flag is &quot;unflagged&quot;, neither an error nor a success. &quot;Interrupted&quot;
            and &quot;Timed out&quot; are read from the result&apos;s detail, which many results do
            not carry, so each is counted against the calls that recorded it. &quot;No result&quot;
            is a call nothing has answered yet - still running, or the session ended mid-call - and
            is not a failure. Only names and outcome flags are stored: no input, output, command,
            file path or error text.
          </CaveatDetails>
        </div>
        {coverage.partial !== null && (
          <p className="truncation-banner" data-testid="session-tools-partial">
            This session&apos;s main transcript was too large to read, so the main agent&apos;s
            calls are missing here: these counts are a lower bound.
          </p>
        )}
        {coverage.latestIngestFailed === true && (
          <p className="truncation-banner" data-testid="session-tools-stale">
            The latest ingest of this session failed, so these counts are from an earlier read and
            may be behind its transcripts.
          </p>
        )}
        {coverage.unnamedCalls > 0 && (
          <p className="muted" data-testid="session-tools-unnamed">
            {plural(coverage.unnamedCalls, 'call carries', 'calls carry')} a tool name that could
            not be stored as written (too long, outside the tool-name alphabet, or shaped like a
            credential); they are counted as &quot;unnamed tool&quot;.
          </p>
        )}
        {profile.agents.map((agent) => (
          <AgentTable key={agent.agentId} agent={agent} sessionId={profile.sessionId} />
        ))}
      </>
    );
  }

  return (
    <section aria-label="session tools" data-testid="session-tools">
      <h2>Tools</h2>
      {body}
    </section>
  );
}
