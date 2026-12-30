/**
 * The System page's hook panel (HK-1): how the hooks of Claude Code ran, which
 * fail and with what exit code, and how long they took - the reader of
 * `GET /api/hooks/health`. A hook is known by its script's base name only.
 *
 * Read once per scope, on Refresh and when a startup replay ends, like the
 * panels of the Limits page; the read's age is printed.
 */
import { useEffect, useState } from 'react';
import { fetchHookHealth, type HookHealthScope } from '../../api';
import { readNowMs, useNowMs } from '../../clock';
import type { HookHealthDto } from '../../dto';
import { formatTokens, impossibleCountText, isImpossibleCount, shortId } from '../../format';
import { sessionHash } from '../../router';
import { DEFAULT_WINDOW_HOURS, THROUGHPUT_WINDOWS } from '../limits/all-throughput-model';
import { utcMinuteLabel } from '../session/throughput-model';
import { snapshotAge } from '../snapshot';
import type { ViewProps } from '../types';
import {
  cancelledText,
  exitText,
  HOOK_ROWS,
  hookName,
  hookSlice,
  hookSummary,
  timeText,
  topFailure,
  unknownRuns,
} from './hook-health-model';

type PanelState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly read: HookHealthDto; readonly fetchedAtMs: number };

type SetScope = (scope: HookHealthScope) => void;

export function SessionLink({ id }: { readonly id: string }) {
  return (
    <a href={sessionHash(id)} title="Open this session's agent tree">
      <code>{shortId(id)}</code>
    </a>
  );
}

function Slice({ id, text }: { readonly id: string; readonly text: string | null }) {
  if (text === null) return null;
  return (
    <p className="muted" data-testid={`system-hooks-${id}-slice`}>
      {text}
    </p>
  );
}

const errorCount = (errors: number) =>
  errors === 0 ? 'none' : <strong>{formatTokens(errors)}</strong>;

function GroupsTable({ read }: { readonly read: HookHealthDto }) {
  return (
    <>
      <Slice
        id="groups"
        text={hookSlice(read.groups.length, read.groupCount, 'groups', 'the most errors')}
      />
      <div className="table-scroll">
        <table className="data-table" aria-label="hook runs by hook, event and exit code">
          <thead>
            <tr>
              <th>Hook</th>
              <th>Event</th>
              <th>Exit code</th>
              <th className="num">Runs</th>
              <th className="num">Failed</th>
              <th className="num">Cancelled</th>
              <th className="num">Sessions</th>
              <th className="num">Time</th>
              <th>Last run</th>
            </tr>
          </thead>
          <tbody>
            {read.groups.map((group) => (
              <tr key={JSON.stringify([group.label, group.event, group.isAsync, group.exitCode])}>
                <td>
                  {group.label === null ? (
                    <span className="muted">{hookName(group)}</span>
                  ) : (
                    <code>{group.label}</code>
                  )}
                </td>
                <td>{group.event ?? 'not recorded'}</td>
                <td>{exitText(group.exitCode)}</td>
                <td className="num">{formatTokens(group.runs)}</td>
                <td className="num">{errorCount(group.errors)}</td>
                <td className="num">{cancelledText(group)}</td>
                <td className="num">{formatTokens(group.sessions)}</td>
                <td className="num">{timeText(group.time, group.runs)}</td>
                <td>{utcMinuteLabel(group.lastAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function SessionsTable({
  read,
  hours,
  onScope,
}: {
  readonly read: HookHealthDto;
  readonly hours: number;
  readonly onScope: SetScope;
}) {
  return (
    <>
      <h3>Time in hooks per session</h3>
      <Slice
        id="sessions"
        text={hookSlice(read.sessions.length, read.sessionCount, 'sessions', 'the most hook time')}
      />
      <div className="table-scroll">
        <table className="data-table" aria-label="hook time per session">
          <thead>
            <tr>
              <th>Session</th>
              <th>Project</th>
              <th className="num">Runs</th>
              <th className="num">Failed</th>
              <th className="num">Cancelled</th>
              <th className="num">Time</th>
              <th>Last run</th>
              <th>Narrow to</th>
            </tr>
          </thead>
          <tbody>
            {read.sessions.map(({ sessionId, project, ...session }) => (
              <tr key={sessionId}>
                <td>
                  <SessionLink id={sessionId} />
                </td>
                <td>{project ?? <span className="muted">session not stored</span>}</td>
                <td className="num">{formatTokens(session.runs)}</td>
                <td className="num">{errorCount(session.errors)}</td>
                <td className="num">{cancelledText(session)}</td>
                <td className="num">{timeText(session.time, session.runs)}</td>
                <td>{utcMinuteLabel(session.lastAt)}</td>
                <td>
                  {project !== null && (
                    <>
                      <button
                        type="button"
                        aria-label={`Hooks of session ${shortId(sessionId)} only`}
                        onClick={() => onScope({ kind: 'session', sessionId })}
                      >
                        session
                      </button>{' '}
                      <button
                        type="button"
                        aria-label={`Hooks of project ${project} only`}
                        onClick={() => onScope({ kind: 'period', hours, project })}
                      >
                        project
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ToolCallsTable({ read }: { readonly read: HookHealthDto }) {
  return (
    <>
      <h3>Time in hooks per tool call</h3>
      <p className="muted" data-testid="system-hooks-calls">
        {read.toolCallCount === 0
          ? 'No tool call has a hook run with a recorded duration.'
          : `Tool calls that a hook with a recorded duration ran for: ${formatTokens(read.toolCallCount)}. Their hooks took ${timeText(read.toolCallTime, read.toolCallTime.runs)}.`}
      </p>
      <Slice
        id="calls"
        text={hookSlice(
          read.toolCalls.length,
          read.toolCallCount,
          'tool calls',
          'the most hook time',
        )}
      />
      {read.toolCalls.length > 0 && (
        <div className="table-scroll">
          <table className="data-table" aria-label="hook time per tool call">
            <thead>
              <tr>
                <th>Tool</th>
                <th>Session</th>
                <th className="num">Hook runs</th>
                <th className="num">Failed</th>
                <th className="num">Time</th>
                <th>Last run</th>
              </tr>
            </thead>
            <tbody>
              {read.toolCalls.map((call) => (
                <tr key={`${call.sessionId} ${call.agentId} ${call.toolUseId}`}>
                  <td>{call.toolName ?? <span className="muted">tool not stored</span>}</td>
                  <td>
                    <SessionLink id={call.sessionId} />
                  </td>
                  <td className="num">{formatTokens(call.runs)}</td>
                  <td className="num">{errorCount(call.errors)}</td>
                  <td className="num">{timeText(call.time, call.runs)}</td>
                  <td>{utcMinuteLabel(call.lastAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** The sessions ingest could not read; silent when there are none. */
export function Coverage({
  read,
  testId,
}: {
  readonly read: Pick<HookHealthDto, 'coverage'>;
  readonly testId: string;
}) {
  const excluded = read.coverage?.sessionsExcluded ?? 0;
  if (excluded === 0) return null;
  return (
    <p className="truncation-banner" data-testid={testId}>
      {isImpossibleCount(excluded)
        ? `The count of sessions that could not be ingested is ${impossibleCountText(excluded)}, so hook runs may be missing here.`
        : `${String(excluded)} ${excluded === 1 ? 'session' : 'sessions'} could not be ingested on the latest attempt, so hook runs may be missing here.`}
    </p>
  );
}

/** What was read, in the answer's own words: `session s1`, or the period and its project. */
export function Scope({
  read,
}: {
  readonly read: Pick<HookHealthDto, 'sessionId' | 'project' | 'from' | 'until'>;
}) {
  if (read.sessionId !== null) {
    return (
      <>
        Session <SessionLink id={read.sessionId} />, all of it
      </>
    );
  }
  return (
    <>
      {read.project !== null && `Project ${read.project}, `}
      {utcMinuteLabel(read.from)} to {utcMinuteLabel(read.until)}
    </>
  );
}

function Figures({
  read,
  hours,
  onScope,
}: {
  readonly read: HookHealthDto;
  readonly hours: number;
  readonly onScope: SetScope;
}) {
  if (read.runs === 0) {
    return (
      <p className="muted" data-testid="system-hooks-empty">
        No hook run was recorded here.
      </p>
    );
  }
  const failure = topFailure(read);
  const unknown = unknownRuns(read);
  return (
    <>
      <p data-testid="system-hooks-summary">{hookSummary(read)}</p>
      {failure !== null && (
        <p className="truncation-banner" data-testid="system-hooks-failure">
          {failure}
        </p>
      )}
      {unknown !== null && (
        <p className="muted" data-testid="system-hooks-unknown">
          {unknown}
        </p>
      )}
      <p className="muted" data-testid="system-hooks-time-note">
        Time adds up only the runs that recorded a duration. Hooks and agents run beside one
        another, so it can be more than the time anybody waited.
      </p>
      <GroupsTable read={read} />
      <SessionsTable read={read} hours={hours} onScope={onScope} />
      <ToolCallsTable read={read} />
    </>
  );
}

export function HookHealthPanel({ token, onAuthRejected, replayEpoch }: ViewProps) {
  const [hours, setHours] = useState<number>(DEFAULT_WINDOW_HOURS);
  const [scope, setScope] = useState<HookHealthScope>({ kind: 'period', hours, project: null });
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const nowMs = useNowMs();
  const refresh = () => setReload((value) => value + 1);
  const readAll = (period: number) => setScope({ kind: 'period', hours: period, project: null });

  useEffect(() => {
    const controller = new AbortController();
    void fetchHookHealth(token, scope, HOOK_ROWS, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        setState({ kind: 'error', message: result.message });
      } else {
        setState({ kind: 'ready', read: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, scope, reload, onAuthRejected, replayEpoch]);

  if (state.kind === 'loading') {
    return <p className="muted">Loading hook runs…</p>;
  }
  const narrowed = scope.kind === 'session' || scope.project !== null;
  const showAll = narrowed && (
    <button type="button" onClick={() => readAll(hours)}>
      Show all hook runs
    </button>
  );
  if (state.kind === 'error') {
    return (
      <div data-testid="system-hooks-error">
        <p className="empty-state">
          <span className="status-error">✕</span> Could not load hook runs: {state.message}
        </p>
        <button type="button" onClick={refresh}>
          Retry hook runs
        </button>{' '}
        {showAll}
      </div>
    );
  }

  const { read } = state;
  const age = snapshotAge(state.fetchedAtMs, nowMs);

  return (
    <section aria-labelledby="system-hooks-heading" data-testid="system-hook-runs">
      <h2 id="system-hooks-heading">Hook runs</h2>
      <div
        className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
        data-testid="system-hooks-provenance"
      >
        <Scope read={read} />, read {age.label}
        {age.aged ? ' - remembered, not observed; hook runs since are not in it.' : '.'}{' '}
        <button type="button" onClick={refresh}>
          Refresh hook runs
        </button>{' '}
        {showAll}
      </div>
      {scope.kind === 'period' && (
        <label>
          Hooks run in{' '}
          <select
            value={hours}
            onChange={(event) => {
              const period = Number(event.target.value);
              setHours(period);
              setScope({ ...scope, hours: period });
            }}
          >
            {THROUGHPUT_WINDOWS.map((option) => (
              <option key={option.hours} value={option.hours}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <Coverage read={read} testId="system-hooks-coverage" />
      <Figures read={read} hours={hours} onScope={setScope} />
    </section>
  );
}
