/**
 * The Live page's "API errors" section (2026-12-22): the failed API attempts
 * Claude Code recorded in the transcripts, over time - the reader of
 * `GET /api/errors`.
 *
 * What it is for: telling "the API pushed back" (rate limits, overload) from
 * "the machine was offline" from "my own work was slow", which the board above
 * cannot do. So the timelines split each bar by what the API said, and the
 * kinds table lists the recorded (status, connection word) pairs verbatim.
 *
 * Four rules, each one the rest of the app already keeps:
 *
 * - ATTEMPTS, NOT REQUESTS. Every record is one failed attempt that Claude Code
 *   logged before it retried, so one request can be several of them. The
 *   section says so wherever it counts.
 * - FETCHED ONCE, AGED ON SCREEN. Like `DagView`, the section reads once (and
 *   again on Refresh, and when a startup replay ends - `replayEpoch`), and the
 *   read's age is printed and escalates once it is no longer "just now". It
 *   does not follow the stream.
 * - THE WINDOW IS THE SERVER'S. The request asks for the UTC days covering the
 *   last 7 days, and the sentence under the heading prints the window the
 *   SERVED scope names. The timelines are rolling windows over the served
 *   hours; whatever falls outside them is counted and said.
 * - WHAT INGEST COULD NOT READ IS NAMED. `coverage` counts sessions whose
 *   latest ingest failed; their attempts are missing or out of date here.
 */
import { useEffect, useState } from 'react';
import { fetchApiErrors } from '../../api';
import { readNowMs } from '../../clock';
import type { ApiErrorEventDto, ApiErrorReportDto } from '../../dto';
import {
  agentDescription,
  agentTypeLabel,
  formatLocalClock,
  formatRelativeTime,
  projectLabel,
  shortId,
} from '../../format';
import { sessionHash } from '../../router';
import { CaveatDetails } from '../caveats';
import { SessionName } from '../SessionName';
import { snapshotAge } from '../snapshot';
import {
  API_ERROR_CLASS_BAR,
  API_ERROR_CLASS_LABEL,
  API_ERROR_CLASSES,
  type ApiErrorWindow,
  apiErrorKindLabel,
  classTotal,
  describeApiErrorWindow,
  retryText,
  rollingWindow,
  utcClock,
  utcDayClock,
} from './api-errors-model';

/** How many of the newest attempts the list shows (the server's default, made explicit). */
export const API_ERRORS_RECENT_N = 20;

const DAY_MS = 86_400_000;

/**
 * The first UTC day the request asks for: the day holding the instant 7 days
 * and one hour before `nowMs`, so the 7-day timeline's first bin is inside the
 * served window whatever the hour.
 */
export function apiErrorsFromDay(nowMs: number): string {
  return new Date(nowMs - 7 * DAY_MS - 3_600_000).toISOString().slice(0, 10);
}

type PanelState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | {
      readonly kind: 'ready';
      readonly report: ApiErrorReportDto;
      /** Stamped with `readNowMs` when the response landed - see `DagView`. */
      readonly fetchedAtMs: number;
    };

const CHART_WIDTH = 480;
const CHART_HEIGHT = 72;

function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

/** One rolling timeline: stacked bars by class, a `<title>` per bar, and its prose twin. */
function Timeline({
  window,
  title,
  summaryId,
  binLabel,
  testId,
}: {
  readonly window: ApiErrorWindow;
  readonly title: string;
  readonly summaryId: string;
  readonly binLabel: (startMs: number) => string;
  readonly testId: string;
}) {
  const { bins } = window;
  const peak = Math.max(1, ...bins.map((bin) => bin.attempts));
  const slot = CHART_WIDTH / bins.length;
  return (
    <figure className="err-timeline" data-testid={testId}>
      <figcaption className="muted">{title}</figcaption>
      <svg
        role="img"
        aria-label={title}
        aria-describedby={summaryId}
        viewBox={`0 0 ${String(CHART_WIDTH)} ${String(CHART_HEIGHT)}`}
        width={CHART_WIDTH}
        height={CHART_HEIGHT}
      >
        <line className="err-axis" x1={0} x2={CHART_WIDTH} y1={CHART_HEIGHT} y2={CHART_HEIGHT} />
        {bins.map((bin, index) => {
          let top = CHART_HEIGHT;
          return (
            <g key={bin.startMs}>
              <title>{`${binLabel(bin.startMs)}: ${plural(bin.attempts, 'failed attempt', 'failed attempts')}`}</title>
              {API_ERROR_CLASSES.filter((key) => bin[key] > 0).map((key) => {
                const height = (bin[key] / peak) * (CHART_HEIGHT - 4);
                top -= height;
                return (
                  <rect
                    key={key}
                    className={API_ERROR_CLASS_BAR[key]}
                    x={index * slot}
                    y={top}
                    width={Math.max(slot - 1, 1)}
                    height={height}
                  />
                );
              })}
            </g>
          );
        })}
      </svg>
      <p className="chart-summary" id={summaryId}>
        {describeApiErrorWindow(window, title, binLabel)}
      </p>
    </figure>
  );
}

/** Who recorded the attempt: the main agent, or the subagent with its type and name. */
function agentText(row: ApiErrorEventDto): string {
  if (row.agentId === row.sessionId) return 'main agent';
  const name = agentDescription(row.agentDescription);
  const type =
    row.agentType === null && row.subagentType === null
      ? 'agent not stored'
      : agentTypeLabel(row.subagentType, row.agentType);
  return `${type}${name === null ? '' : ` "${name}"`} ${shortId(row.agentId)}`;
}

export function ApiErrorsPanel({
  token,
  nowMs,
  onAuthRejected,
  replayEpoch,
}: {
  readonly token: string;
  readonly nowMs: number;
  readonly onAuthRejected: () => void;
  readonly replayEpoch?: number;
}) {
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    const from = apiErrorsFromDay(readNowMs());
    void fetchApiErrors(token, { from, recentN: API_ERRORS_RECENT_N }, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return;
        if (result.kind === 'unauthorized') {
          onAuthRejected();
        } else if (result.kind === 'error') {
          setState({ kind: 'error', message: result.message });
        } else {
          setState({ kind: 'ready', report: result.data, fetchedAtMs: readNowMs() });
        }
      },
    );
    return () => controller.abort();
    // `replayEpoch`: a report read during the startup replay is re-read when
    // the replay ends (see ViewProps).
  }, [token, reload, onAuthRejected, replayEpoch]);

  if (state.kind === 'loading') {
    return <p className="muted">Loading API errors…</p>;
  }
  if (state.kind === 'error') {
    return (
      <div data-testid="api-errors-error">
        <p className="empty-state">
          <span className="status-error">✕</span> Could not load API errors: {state.message}
        </p>
        <button type="button" onClick={refresh}>
          Retry
        </button>
      </div>
    );
  }

  const { report } = state;
  const age = snapshotAge(state.fetchedAtMs, nowMs);
  const { totals, classes, scope, coverage } = report;
  const windowText =
    scope.from === null
      ? scope.to === null
        ? 'in every recorded day'
        : `up to ${scope.to} (UTC)`
      : scope.to === null
        ? `since ${scope.from} (UTC)`
        : `from ${scope.from} to ${scope.to} (UTC)`;
  const projectText = scope.project === null ? 'every project' : projectLabel(scope.project);
  const day = rollingWindow(report.perHour, nowMs, 1, 24);
  const week = rollingWindow(report.perHour, nowMs, 6, 28);
  const outside = Math.max(day.afterEnd, week.afterEnd);
  const unreadableHours = day.unreadableHours;
  const splitDisagrees = classTotal(classes) !== totals.attempts;

  return (
    <div className="api-errors" data-testid="api-errors">
      <div
        className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
        data-testid="api-errors-provenance"
      >
        Read {age.label}
        {age.aged ? ' - remembered, not observed.' : '.'}{' '}
        <button type="button" onClick={refresh}>
          Refresh API errors
        </button>
      </div>
      <div className="muted" data-testid="api-errors-scope">
        {totals.attempts === 0
          ? `No failed API attempts recorded ${windowText}, in ${projectText}, in the transcripts ingested so far.`
          : `${plural(totals.attempts, 'failed API attempt', 'failed API attempts')} in ${plural(totals.sessions, 'session', 'sessions')} recorded ${windowText}, in ${projectText}.`}{' '}
        <CaveatDetails summary="what is counted">
          Each is one attempt Claude Code logged in a transcript before it retried, so one request
          can fail several times and count several times; a request that then went through counts
          too. Only transcripts the ingest has read are counted, and a record without an id or a
          readable time is not. The message of the error is never stored - only its status, its
          connection word and the retry counters.
        </CaveatDetails>
      </div>
      {coverage !== undefined && coverage.sessionsExcluded > 0 && (
        <p className="truncation-banner" data-testid="api-errors-coverage">
          {plural(coverage.sessionsExcluded, 'session', 'sessions')} could not be ingested on the
          latest attempt ({coverage.sessionsStale} of them still shown at an older extent): their
          failed attempts are missing here, or out of date.
        </p>
      )}
      {splitDisagrees && (
        <p className="truncation-banner" data-testid="api-errors-split-disagrees">
          The split by class adds up to {classTotal(classes)}, but the same read counts{' '}
          {totals.attempts} attempts - the two disagree, and this page cannot say which is right.
        </p>
      )}
      {totals.attempts > 0 && (
        <>
          <ul className="chart-legend" aria-label="API error classes">
            {API_ERROR_CLASSES.map((key) => (
              <li key={key}>
                <svg width={10} height={10} aria-hidden="true">
                  <rect className={API_ERROR_CLASS_BAR[key]} width={10} height={10} />
                </svg>{' '}
                {API_ERROR_CLASS_LABEL[key]}: {classes[key]}
              </li>
            ))}
          </ul>
          <Timeline
            window={day}
            title="Last 24 hours, by UTC hour"
            summaryId="api-errors-day-summary"
            binLabel={utcClock}
            testId="api-errors-day"
          />
          <Timeline
            window={week}
            title="Last 7 days, in 6-hour bins"
            summaryId="api-errors-week-summary"
            binLabel={utcDayClock}
            testId="api-errors-week"
          />
          {(outside > 0 || unreadableHours > 0 || report.perHourTruncated) && (
            <p className="truncation-banner" data-testid="api-errors-outside">
              {outside > 0 &&
                `${plural(outside, 'attempt is', 'attempts are')} dated after this browser's current hour and drawn in neither timeline. `}
              {unreadableHours > 0 &&
                `${plural(unreadableHours, 'hour', 'hours')} of the served series could not be read and ${unreadableHours === 1 ? 'is' : 'are'} drawn in neither timeline. `}
              {report.perHourTruncated &&
                'The served hourly series was cut to its newest hours, so the oldest attempts in the window are in the totals but not in the series.'}
            </p>
          )}
          <h3>By kind</h3>
          <p className="muted" data-testid="api-errors-kinds-scope">
            {report.kindCount > report.kinds.length
              ? `The ${String(report.kinds.length)} most frequent of ${plural(report.kindCount, 'kind', 'kinds')}, ${windowText}.`
              : `${plural(report.kindCount, 'kind', 'kinds')}, ${windowText}, most frequent first.`}{' '}
            A kind is the HTTP status the API answered with, or the connection error recorded when
            it gave no answer.
          </p>
          <table className="data-table" aria-label="API errors by kind">
            <thead>
              <tr>
                <th>Kind</th>
                <th className="num">Attempts</th>
                <th className="num">Network down</th>
                <th>Latest</th>
              </tr>
            </thead>
            <tbody>
              {report.kinds.map((kind) => (
                <tr key={JSON.stringify([kind.status, kind.connectionCode])}>
                  <td>{apiErrorKindLabel(kind.status, kind.connectionCode)}</td>
                  <td className="num">{kind.attempts}</td>
                  <td className="num">{kind.networkDown}</td>
                  <td>{formatRelativeTime(kind.lastAt, nowMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>Most recent</h3>
          <p className="muted" data-testid="api-errors-recent-scope">
            {report.recent.length < totals.attempts
              ? `The ${plural(report.recent.length, 'newest attempt', 'newest attempts')} of ${String(totals.attempts)}.`
              : `All ${plural(report.recent.length, 'attempt', 'attempts')}, newest first.`}{' '}
            &quot;Network down&quot; is Claude Code&apos;s own flag on the record.
          </p>
          <ul className="err-recent" aria-label="most recent API errors">
            {report.recent.map((row) => {
              const at = Date.parse(row.occurredAt);
              return (
                <li key={row.id} data-testid={`api-error-${row.id}`}>
                  <span className="muted">
                    {formatRelativeTime(row.occurredAt, nowMs)}
                    {Number.isNaN(at) ? '' : ` (${formatLocalClock(at)})`}
                  </span>{' '}
                  <strong>{apiErrorKindLabel(row.status, row.connectionCode)}</strong>
                  {row.networkDown === true ? ', network down' : ''} -{' '}
                  {retryText(row.retryAttempt, row.maxRetries, row.retryInMs)}
                  {row.source === null ? '' : ` (${row.source})`} -{' '}
                  <a href={sessionHash(row.sessionId)} title="Open this session's agent tree">
                    <SessionName
                      id={row.sessionId}
                      title={row.sessionTitle}
                      customTitle={row.sessionCustomTitle}
                    />
                  </a>{' '}
                  <span className="muted">
                    {projectLabel(row.projectSlug)}, {agentText(row)}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
