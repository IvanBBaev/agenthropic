/**
 * The session detail's "Timeline" panel (SES-5): what ran when, one line per
 * agent - the reader of `GET /api/sessions/:id/timeline`.
 *
 * - A TABLE FIRST. Each agent is a row with its calls, errors and times as
 *   text; the drawing is the last cell, so nothing is readable from it alone.
 * - ONE PAGE AT A TIME. The server serves the newest calls and says where the
 *   page starts; "Older calls" asks for what is before that instant, and the
 *   instants already visited are the way back.
 * - FETCHED ONCE, AGED ON SCREEN. Like the Tools panel: read per selected
 *   session, per page and on Refresh, with the age of the read printed.
 */
import { useEffect, useMemo, useState } from 'react';
import { fetchSessionTimeline } from '../../api';
import { readNowMs } from '../../clock';
import type { SessionTimelineDto, TimelineMarkDto } from '../../dto';
import { CaveatDetails } from '../caveats';
import { sessionRejectionText, type SessionRejectionText } from '../session-rejection';
import { snapshotAge } from '../snapshot';
import {
  MARK_LETTERS,
  markLabel,
  markWhen,
  placeable,
  timelineDrawing,
  timelineSummaryText,
  type TimelineDrawing,
  type TimelineRow,
} from './timeline-model';
import { agentHeading, countText, plural } from './tools-model';

type PanelState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'error';
      readonly message: string;
      readonly rejection: SessionRejectionText | undefined;
    }
  | { readonly kind: 'ready'; readonly timeline: SessionTimelineDto; readonly fetchedAtMs: number };

const percent = (value: number): string => `${value.toFixed(3)}%`;

const MARK_KINDS: readonly TimelineMarkDto['kind'][] = ['compaction', 'limit', 'question'];

/** An answered call is a low bar, an error a full one, a call with no result a hollow one. */
const BAR_SHAPES = {
  answered: { y: 6, height: 12 },
  error: { y: 2, height: 20 },
  open: { y: 6, height: 12 },
} as const;

function LaneDrawing({
  row,
  drawing,
  label,
}: {
  readonly row: TimelineRow;
  readonly drawing: TimelineDrawing;
  readonly label: string;
}) {
  return (
    <svg className="timeline-lane" role="img" aria-label={`${label}: ${row.callsText}`}>
      {drawing.ticks.map((tick) => (
        <line
          key={tick.x}
          className="timeline-grid"
          x1={percent(tick.x)}
          x2={percent(tick.x)}
          y1="0"
          y2="24"
        />
      ))}
      {drawing.cuts.map((cut) => (
        <rect
          key={cut.x}
          className="timeline-cut"
          x={percent(cut.x)}
          width={percent(cut.width)}
          y="0"
          height="24"
        >
          <title>{`Nothing recorded, cut short: ${cut.text}`}</title>
        </rect>
      ))}
      {row.bars.map((bar, index) => (
        <rect
          key={index}
          className={`timeline-call timeline-${bar.outcome}`}
          x={percent(bar.x)}
          width={percent(bar.width)}
          {...BAR_SHAPES[bar.outcome]}
        >
          <title>{bar.title}</title>
        </rect>
      ))}
      {row.marks.map((mark, index) => (
        <g key={index} className={`timeline-mark timeline-${mark.kind}`}>
          <title>{mark.title}</title>
          <line x1={percent(mark.x)} x2={percent(mark.x)} y1="0" y2="24" />
          <text x={percent(mark.x)} dx={mark.x > 95 ? -9 : 3} y="9">
            {MARK_LETTERS[mark.kind]}
          </text>
        </g>
      ))}
    </svg>
  );
}

function TimelineTable({
  timeline,
  drawing,
}: {
  readonly timeline: SessionTimelineDto;
  readonly drawing: TimelineDrawing;
}) {
  return (
    <div className="table-scroll timeline-scroll">
      <table className="data-table timeline-table" aria-label="session timeline">
        <thead>
          <tr>
            <th>Agent</th>
            <th>Calls</th>
            <th>First - last</th>
            <th className="timeline-column">
              <svg className="timeline-axis" role="img" aria-label="time axis">
                {drawing.ticks.map((tick) => (
                  <g key={tick.x}>
                    {tick.day !== null && (
                      <text x={percent(tick.x)} y="11">
                        {tick.day}
                      </text>
                    )}
                    <text x={percent(tick.x)} y="25">
                      {tick.clock}
                    </text>
                  </g>
                ))}
              </svg>
            </th>
          </tr>
        </thead>
        <tbody>
          {drawing.rows.map((row) => {
            const label = agentHeading(row.lane, timeline.sessionId);
            return (
              <tr key={row.lane.agentId}>
                <td title={row.lane.agentId}>{label}</td>
                <td>{row.callsText}</td>
                <td>{row.spanText}</td>
                <td>
                  <LaneDrawing row={row} drawing={drawing} label={label} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Legend({ timeline }: { readonly timeline: SessionTimelineDto }) {
  const swatch = (outcome: keyof typeof BAR_SHAPES) => (
    <svg className="timeline-swatch" aria-hidden="true">
      <rect
        className={`timeline-call timeline-${outcome}`}
        x="1"
        width="10"
        {...BAR_SHAPES[outcome]}
      />
    </svg>
  );
  return (
    <ul className="chart-legend" aria-label="timeline legend">
      <li>{swatch('answered')} answered</li>
      <li>{swatch('error')} error</li>
      <li>{swatch('open')} no result recorded</li>
      {MARK_KINDS.filter((kind) => timeline.marks.some((mark) => mark.kind === kind)).map(
        (kind) => (
          <li key={kind}>
            <strong>{MARK_LETTERS[kind]}</strong> {markLabel(kind)}
          </li>
        ),
      )}
    </ul>
  );
}

function MarksList({
  timeline,
  nowMs,
}: {
  readonly timeline: SessionTimelineDto;
  readonly nowMs: number;
}) {
  const { marks, coverage } = timeline;
  if (marks.length === 0) return null;
  const names = new Map(
    timeline.lanes.map((lane) => [lane.agentId, agentHeading(lane, timeline.sessionId)]),
  );
  return (
    <CaveatDetails summary={plural(coverage.marks, 'event', 'events')} testId="timeline-marks">
      {marks.length < coverage.marks && (
        <p>Only the newest {countText(marks.length)} are listed and drawn.</p>
      )}
      <ul>
        {marks.map((mark, index) => (
          <li key={index}>
            {markWhen(mark, nowMs)}: {markLabel(mark.kind)}, {names.get(mark.agentId)}
          </li>
        ))}
      </ul>
    </CaveatDetails>
  );
}

function Notes({ timeline }: { readonly timeline: SessionTimelineDto }) {
  const { coverage } = timeline;
  return (
    <>
      {coverage.partial !== null && (
        <p className="truncation-banner" data-testid="session-timeline-partial">
          This session&apos;s main transcript was too large to read, so the main agent&apos;s calls
          are missing here.
        </p>
      )}
      {coverage.latestIngestFailed === true && (
        <p className="truncation-banner" data-testid="session-timeline-stale">
          The latest ingest of this session failed, so this timeline is from an earlier read and may
          be behind its transcripts.
        </p>
      )}
      {coverage.undatedCalls > 0 && (
        <p className="muted" data-testid="session-timeline-undated">
          {plural(coverage.undatedCalls, 'call has', 'calls have')} no readable time, so no page
          shows {coverage.undatedCalls === 1 ? 'it' : 'them'}.
        </p>
      )}
    </>
  );
}

function Timeline({
  timeline,
  nowMs,
}: {
  readonly timeline: SessionTimelineDto;
  readonly nowMs: number;
}) {
  // The clock ticks every second; the geometry changes only with the read, and
  // the day names in it only with the day.
  const today = new Date(nowMs).setHours(0, 0, 0, 0);
  const drawing = useMemo(() => timelineDrawing(timeline, today), [timeline, today]);
  if (timeline.lanes.length === 0) return null;
  return (
    <>
      <TimelineTable timeline={timeline} drawing={drawing} />
      <Legend timeline={timeline} />
      {drawing.cuts.length > 0 && (
        <CaveatDetails
          summary={plural(drawing.cuts.length, 'quiet stretch', 'quiet stretches')}
          testId="timeline-cuts"
        >
          <p>
            Nothing on this page is recorded in these times, so the axis is cut short there (the
            dashed bands).
          </p>
          <ul>
            {drawing.cuts.map((cut) => (
              <li key={cut.x}>{cut.text}</li>
            ))}
          </ul>
        </CaveatDetails>
      )}
      <MarksList timeline={timeline} nowMs={today} />
    </>
  );
}

export function SessionTimelinePanel({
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
  // The `before` of every page opened on the way here; empty on the newest one.
  const [trail, setTrail] = useState<readonly string[]>([]);
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((value) => value + 1);
  const before = trail.at(-1) ?? null;

  useEffect(() => {
    // The caller keys the panel by session id, so a newly selected session
    // starts from 'loading' on its newest page; paging and Refresh keep the
    // read on screen until the next one lands.
    const controller = new AbortController();
    void fetchSessionTimeline(token, sessionId, before, controller.signal).then((result) => {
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
        setState({ kind: 'ready', timeline: placeable(result.data), fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, sessionId, before, reload, onAuthRejected]);

  let body;
  if (state.kind === 'loading') {
    body = <p className="muted">Loading timeline…</p>;
  } else if (state.kind === 'error') {
    body = (
      <div data-testid="session-timeline-error">
        <p className="empty-state">
          <span className="status-error">✕</span>{' '}
          {state.rejection === undefined
            ? `Could not load the timeline: ${state.message}`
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
    const { timeline } = state;
    const age = snapshotAge(state.fetchedAtMs, nowMs);
    const older = timeline.window.from;
    // A button acts on the page it is printed under, not on one still loading.
    const settled = timeline.window.before === before;
    body = (
      <>
        <div
          className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
          data-testid="session-timeline-provenance"
        >
          Timeline read {age.label}
          {age.aged ? ' - remembered, not observed.' : '.'}{' '}
          <button type="button" onClick={refresh}>
            Refresh timeline
          </button>
        </div>
        <div className="muted" data-testid="session-timeline-summary">
          {timelineSummaryText(timeline)}{' '}
          <CaveatDetails summary="how to read it">
            Each bar runs from a tool call to its result, in your local time. That includes the time
            a call waited for your permission, and it is not the time the model was thinking. A call
            that starts an agent in the background is answered at once, so its bar is short; the
            agent&apos;s own line shows its work. A call with no result, or a result with no time,
            is a thin mark at its start: how long it took is not known. A call that began before
            this page starts is on the older page only. Point at a bar for its tool and times. No
            input, output or question text is stored.
          </CaveatDetails>
        </div>
        <Notes timeline={timeline} />
        <Timeline timeline={timeline} nowMs={nowMs} />
        {(older !== null || trail.length > 0) && (
          <div role="group" aria-label="timeline pages">
            <button
              type="button"
              className="load-older"
              disabled={older === null || !settled}
              onClick={() => setTrail([...trail, older!])}
            >
              Older calls
            </button>{' '}
            <button
              type="button"
              className="load-older"
              disabled={trail.length === 0 || !settled}
              onClick={() => setTrail(trail.slice(0, -1))}
            >
              Newer calls
            </button>{' '}
            <button
              type="button"
              className="load-older"
              disabled={trail.length === 0}
              onClick={() => setTrail([])}
            >
              Latest calls
            </button>
          </div>
        )}
      </>
    );
  }

  return (
    <section aria-label="session timeline" data-testid="session-timeline">
      <h2>Timeline</h2>
      {body}
    </section>
  );
}
