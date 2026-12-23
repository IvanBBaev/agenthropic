/**
 * The session detail's "Throughput" panel (2026-12-22) - the UI consumer of
 * `GET /api/sessions/:id/throughput`: tokens over time per agent, the
 * busiest minutes, and how many agents consumed at once. It is the picture of
 * a run of parallel agents pressing against per-minute limits.
 *
 * What it does NOT claim, and says so on the page:
 *  - nothing here knows a rate limit or how a provider counts each token kind
 *    against one. The chart draws one kind at a time (fresh input, output or
 *    cache reads) so a reader can line it up with whatever limit applies;
 *  - "agents in a minute" counts agents with tokens recorded in that minute.
 *    An agent waiting on a long tool call made no API call and is not in it;
 *  - usage rows with no timestamp are on no bar. They are counted in words
 *    under the chart, never spread over it.
 *
 * Read once per selection and on Refresh, like the tree beside it, so it
 * carries the same age line: once the read is older than the app's "just
 * now", it says it is remembered, not observed.
 */
import { useEffect, useState } from 'react';
import { fetchSessionThroughput } from '../../api';
import { readNowMs, useNowMs } from '../../clock';
import type { SessionThroughputDto } from '../../dto';
import { formatTokens, impossibleCountText, isImpossibleCount, shortId } from '../../format';
import { DroppedUsageNote, PartialBadge } from '../session-honesty';
import { sessionRejectionText } from '../session-rejection';
import { snapshotAge } from '../snapshot';
import {
  THROUGHPUT_MEASURES,
  bucketWidthLabel,
  buildThroughputChart,
  describeThroughput,
  utcMinuteLabel,
  type ThroughputChart,
  type ThroughputMeasure,
} from './throughput-model';

type PanelState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string; readonly retryable: boolean }
  | {
      readonly kind: 'ready';
      readonly throughput: SessionThroughputDto;
      readonly fetchedAtMs: number;
    };

/** The drawing box; the SVG scales to its container through `viewBox`. */
const WIDTH = 640;
const HEIGHT = 200;
const LEFT = 56;
const TOP = 12;
const BOTTOM = 24;
const PLOT_WIDTH = WIDTH - LEFT - 8;
const PLOT_HEIGHT = HEIGHT - TOP - BOTTOM;

function ThroughputBars({
  chart,
  label,
  describedBy,
}: {
  readonly chart: ThroughputChart;
  readonly label: string;
  readonly describedBy: string;
}) {
  const barWidth = PLOT_WIDTH / chart.bars.length;
  const gap = barWidth > 3 ? 1 : 0;
  // A chart of zeros still has an axis; it is drawn flat rather than divided by 0.
  const scale = chart.max > 0 ? PLOT_HEIGHT / chart.max : 0;
  const first = chart.bars[0];
  const last = chart.bars[chart.bars.length - 1];
  return (
    <svg
      role="img"
      aria-label={label}
      aria-describedby={describedBy}
      viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
      width="100%"
      className="throughput-chart"
    >
      <line
        className="throughput-axis"
        x1={LEFT}
        x2={LEFT + PLOT_WIDTH}
        y1={TOP + PLOT_HEIGHT}
        y2={TOP + PLOT_HEIGHT}
      />
      <text className="node-figures" x={LEFT - 6} y={TOP + 8} textAnchor="end">
        {formatTokens(chart.max)}
      </text>
      <text className="node-figures" x={LEFT - 6} y={TOP + PLOT_HEIGHT} textAnchor="end">
        0
      </text>
      {first !== undefined && last !== undefined && (
        <>
          <text className="node-figures" x={LEFT} y={HEIGHT - 6}>
            {utcMinuteLabel(first.at)}
          </text>
          <text className="node-figures" x={LEFT + PLOT_WIDTH} y={HEIGHT - 6} textAnchor="end">
            {utcMinuteLabel(last.at)}
          </text>
        </>
      )}
      {chart.series.map((series, seriesIndex) => (
        <g key={`${series.kind}-${String(seriesIndex)}`} className={series.className}>
          {chart.bars.map((bar, barIndex) => {
            const value = bar.values[seriesIndex] as number;
            if (!(value > 0)) return null;
            const below = bar.values.slice(0, seriesIndex).reduce((sum, other) => sum + other, 0);
            const height = Math.max(value * scale, 1);
            return (
              <rect
                key={barIndex}
                x={LEFT + barIndex * barWidth}
                y={TOP + PLOT_HEIGHT - below * scale - height}
                width={Math.max(barWidth - gap, 0.5)}
                height={height}
                fill="currentColor"
              >
                <title>{`${utcMinuteLabel(bar.at)}: ${series.label} ${formatTokens(value)} of ${formatTokens(bar.total)} tokens - ${String(bar.agents)} ${bar.agents === 1 ? 'agent' : 'agents'} in this bar`}</title>
              </rect>
            );
          })}
        </g>
      ))}
    </svg>
  );
}

export interface ThroughputPanelProps {
  readonly token: string;
  readonly sessionId: string;
  readonly onAuthRejected: () => void;
}

export function ThroughputPanel({ token, sessionId, onAuthRejected }: ThroughputPanelProps) {
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  const [requestKey, setRequestKey] = useState(0);
  const [measure, setMeasure] = useState<ThroughputMeasure>('freshInput');
  const nowMs = useNowMs();

  useEffect(() => {
    // A Refresh keeps the read on screen until the new one lands (the tree's
    // UX-3 rule); the panel is remounted for every new session.
    const controller = new AbortController();
    void fetchSessionThroughput(token, sessionId, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        const rejection = sessionRejectionText(result);
        setState({
          kind: 'error',
          message:
            rejection?.text ??
            (result.status === 404
              ? 'The database holds no such session, so there is no throughput to show.'
              : `Could not load throughput: ${result.message}`),
          retryable: rejection?.retryable ?? true,
        });
      } else {
        setState({ kind: 'ready', throughput: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, sessionId, onAuthRejected, requestKey]);

  const refresh = () => setRequestKey((key) => key + 1);

  if (state.kind === 'loading') {
    return (
      <p className="muted" data-testid="throughput-loading">
        Reading throughput of session {shortId(sessionId)}…
      </p>
    );
  }
  if (state.kind === 'error') {
    return (
      <p className="empty-state" data-testid="throughput-error">
        <span className="status-error">✕</span> {state.message}{' '}
        {state.retryable && (
          <button type="button" onClick={refresh}>
            Retry throughput
          </button>
        )}
      </p>
    );
  }

  const { throughput } = state;
  const age = snapshotAge(state.fetchedAtMs, nowMs);
  const chart = buildThroughputChart(throughput, measure);
  const summaryId = `throughput-summary-${sessionId}`;
  const untimedId = `throughput-untimed-${sessionId}`;
  const honestyId = `throughput-honesty-${sessionId}`;
  const hasHonesty = throughput.partial !== null || throughput.usageRecordsDropped !== 0;
  const { rows: untimedRows, tokens: untimedTokens } = throughput.untimed;
  const hasUntimed = untimedRows !== 0;
  // Document order: the chart's own summary, then the notes under it.
  const describedBy = [
    summaryId,
    ...(hasUntimed ? [untimedId] : []),
    ...(hasHonesty ? [honestyId] : []),
  ].join(' ');
  const { peakMinute, peakConcurrency } = throughput;
  const peakKpi = (title: string, peak: (typeof peakMinute)['output'], testId: string) => (
    <div className="kpi" data-testid={testId}>
      <span className="kpi-label">{title}</span>
      <span className="kpi-value">{peak === null ? 'none' : formatTokens(peak.tokens)}</span>
      <span className="muted kpi-note">
        {peak === null ? 'no timed minute has any' : `tokens in ${utcMinuteLabel(peak.at)}`}
      </span>
    </div>
  );

  return (
    <div data-testid="session-throughput">
      <div
        className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
        data-testid="throughput-provenance"
      >
        Throughput read {age.label}
        {age.aged ? ' - remembered, not observed; usage recorded since is not in it.' : '.'}{' '}
        <button type="button" onClick={refresh}>
          Refresh throughput
        </button>
      </div>
      <div className="kpis" role="group" aria-label="busiest minutes">
        {peakKpi('Peak fresh input / min', peakMinute.freshInput, 'throughput-peak-fresh')}
        {peakKpi('Peak output / min', peakMinute.output, 'throughput-peak-output')}
        {peakKpi('Peak cache reads / min', peakMinute.cacheRead, 'throughput-peak-cache')}
        <div className="kpi" data-testid="throughput-peak-agents">
          <span className="kpi-label">Most agents in a minute</span>
          <span className="kpi-value">
            {peakConcurrency === null ? 'none' : String(peakConcurrency.agents)}
          </span>
          <span className="muted kpi-note">
            {peakConcurrency === null
              ? 'no attributed agent has timed usage'
              : `first in ${utcMinuteLabel(peakConcurrency.at)}`}
          </span>
        </div>
      </div>
      <p className="muted">
        Fresh input is uncached input plus cache writes; cache reads are shown on their own because
        they are usually most of a session&apos;s tokens. This panel does not know any rate limit or
        how a provider counts each kind against one. An agent counts in a minute when tokens were
        recorded for it in that minute, so an agent waiting on a long tool call does not.
      </p>
      {chart.bars.length === 0 ? (
        <p className="empty-state" data-testid="throughput-empty" id={summaryId}>
          {describeThroughput(throughput, chart, measure, undefined)}
        </p>
      ) : (
        <>
          <label>
            Draw{' '}
            <select
              className="throughput-measure"
              value={measure}
              onChange={(event) => setMeasure(event.target.value as ThroughputMeasure)}
            >
              {THROUGHPUT_MEASURES.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>{' '}
            per {bucketWidthLabel(throughput.bucketSeconds)}
          </label>
          <ThroughputBars
            chart={chart}
            label={`token throughput for session ${sessionId}`}
            describedBy={describedBy}
          />
          <p className="chart-summary" id={summaryId}>
            {describeThroughput(throughput, chart, measure, age.aged ? age.label : undefined)}
          </p>
          <ul className="chart-legend" aria-label="throughput legend">
            {chart.series.map((series, index) => (
              <li key={`${series.kind}-${String(index)}`}>
                <span className={series.className} aria-hidden="true">
                  ■
                </span>{' '}
                {series.label} - {formatTokens(series.total)}
              </li>
            ))}
          </ul>
        </>
      )}
      {hasUntimed && (
        <p className="muted" id={untimedId} data-testid="throughput-untimed">
          {isImpossibleCount(untimedRows)
            ? `The count of usage rows with no timestamp is ${impossibleCountText(untimedRows)}.`
            : `${String(untimedRows)} usage ${untimedRows === 1 ? 'row carries' : 'rows carry'} no timestamp, so ${untimedRows === 1 ? 'it is' : 'they are'} on no bar and in no peak:`}{' '}
          {formatTokens(untimedTokens.input + untimedTokens.cacheWrite)} fresh input,{' '}
          {formatTokens(untimedTokens.output)} output, {formatTokens(untimedTokens.cacheRead)} cache
          reads.
        </p>
      )}
      {hasHonesty && (
        <p className="muted" id={honestyId} data-testid="throughput-honesty">
          <PartialBadge partial={throughput.partial} lead="" />
          <DroppedUsageNote
            count={throughput.usageRecordsDropped}
            lead={throughput.partial === null ? '' : ' · '}
          />
        </p>
      )}
    </div>
  );
}
