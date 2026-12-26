/**
 * The Limits page's first panel (LIM-1): tokens per minute, requests per minute
 * and agents working at once, over all sessions - the reader of
 * `GET /api/throughput`.
 *
 * It says what was used. It holds no limit and draws no line for one: the
 * dashboard has no such figure to draw.
 *
 * Read once per window, on Refresh and when a startup replay ends
 * (`replayEpoch`); it does not follow the stream, so the read's age is printed.
 * The window in the text is the one the SERVER names, so while a newly chosen
 * window loads, the figures still say which window they belong to.
 */
import { useEffect, useState } from 'react';
import { fetchThroughput } from '../../api';
import { readNowMs, useNowMs } from '../../clock';
import type { ThroughputDto } from '../../dto';
import { formatTokens, impossibleCountText, isImpossibleCount } from '../../format';
import {
  THROUGHPUT_MEASURES,
  utcMinuteLabel,
  type ThroughputMeasure,
} from '../session/throughput-model';
import { snapshotAge } from '../snapshot';
import { ThroughputBars } from '../ThroughputBars';
import type { ViewProps } from '../types';
import {
  DEFAULT_WINDOW_HOURS,
  THROUGHPUT_WINDOWS,
  buildMinuteChart,
  describeMinutes,
  minuteBarTitle,
  peakOf,
  type MinuteMeasure,
} from './all-throughput-model';

type PanelState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly throughput: ThroughputDto; readonly fetchedAtMs: number };

function MinuteFigure({
  throughput,
  measure,
  title,
  asOf,
}: {
  readonly throughput: ThroughputDto;
  readonly measure: MinuteMeasure;
  readonly title: string;
  readonly asOf: string | undefined;
}) {
  const summaryId = `limits-summary-${measure}`;
  return (
    <>
      <ThroughputBars
        chart={buildMinuteChart(throughput, measure)}
        label={title}
        describedBy={summaryId}
        barTitle={(bar, _series, value) => minuteBarTitle(throughput, measure, bar, value)}
      />
      <p className="chart-summary" id={summaryId}>
        {describeMinutes(throughput, measure, asOf)}
      </p>
    </>
  );
}

function PeakKpi({
  throughput,
  measure,
  title,
}: {
  readonly throughput: ThroughputDto;
  readonly measure: MinuteMeasure;
  readonly title: string;
}) {
  const peak = peakOf(throughput, measure);
  return (
    <div className="kpi" data-testid={`limits-peak-${measure}`}>
      <span className="kpi-label">{title}</span>
      <span className="kpi-value">{peak === null ? 'none' : formatTokens(peak.value)}</span>
      <span className="muted kpi-note">
        {peak === null ? 'nothing recorded in this window' : `in ${utcMinuteLabel(peak.at)}`}
      </span>
    </div>
  );
}

/** What the figures leave out; silent when they leave out nothing. */
function Gaps({ throughput }: { readonly throughput: ThroughputDto }) {
  const excluded = throughput.coverage?.sessionsExcluded ?? 0;
  return (
    <>
      {excluded !== 0 && (
        <p className="truncation-banner" data-testid="limits-coverage">
          {isImpossibleCount(excluded)
            ? `The count of sessions that could not be ingested is ${impossibleCountText(excluded)}, so these figures may be incomplete.`
            : `${String(excluded)} ${excluded === 1 ? 'session' : 'sessions'} could not be ingested on the latest attempt, so every figure here is a lower bound.`}
        </p>
      )}
      {throughput.untimedUsage && (
        <p className="muted" data-testid="limits-untimed">
          Some stored usage has no timestamp. It belongs to no minute, so it is in no figure here,
          whatever the window.
        </p>
      )}
    </>
  );
}

export function AllThroughputPanel({ token, onAuthRejected, replayEpoch }: ViewProps) {
  const [state, setState] = useState<PanelState>({ kind: 'loading' });
  const [hours, setHours] = useState<number>(DEFAULT_WINDOW_HOURS);
  const [measure, setMeasure] = useState<ThroughputMeasure>('freshInput');
  const [reload, setReload] = useState(0);
  const nowMs = useNowMs();
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    void fetchThroughput(token, hours, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        setState({ kind: 'error', message: result.message });
      } else {
        setState({ kind: 'ready', throughput: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, hours, reload, onAuthRejected, replayEpoch]);

  if (state.kind === 'loading') {
    return <p className="muted">Loading throughput…</p>;
  }
  if (state.kind === 'error') {
    return (
      <div data-testid="limits-throughput-error">
        <p className="empty-state">
          <span className="status-error">✕</span> Could not load throughput: {state.message}
        </p>
        <button type="button" onClick={refresh}>
          Retry throughput
        </button>
      </div>
    );
  }

  const { throughput } = state;
  const age = snapshotAge(state.fetchedAtMs, nowMs);
  const asOf = age.aged ? age.label : undefined;

  return (
    <section aria-labelledby="limits-throughput-heading" data-testid="limits-throughput">
      <h2 id="limits-throughput-heading">Throughput, all sessions</h2>
      <div
        className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
        data-testid="limits-throughput-provenance"
      >
        {utcMinuteLabel(throughput.from)} to {utcMinuteLabel(throughput.until)}, read {age.label}
        {age.aged ? ' - remembered, not observed; usage recorded since is not in it.' : '.'}{' '}
        <button type="button" onClick={refresh}>
          Refresh throughput
        </button>
      </div>
      <label>
        Window{' '}
        <select value={hours} onChange={(event) => setHours(Number(event.target.value))}>
          {THROUGHPUT_WINDOWS.map((option) => (
            <option key={option.hours} value={option.hours}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <Gaps throughput={throughput} />
      <div className="kpis" role="group" aria-label="busiest minutes">
        <PeakKpi throughput={throughput} measure="freshInput" title="Peak fresh input / min" />
        <PeakKpi throughput={throughput} measure="output" title="Peak output / min" />
        <PeakKpi throughput={throughput} measure="cacheRead" title="Peak cache reads / min" />
        <PeakKpi throughput={throughput} measure="requests" title="Peak requests / min" />
        <PeakKpi throughput={throughput} measure="agents" title="Most agents at once" />
      </div>
      <h3>Tokens per minute</h3>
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
        </select>
      </label>
      <MinuteFigure
        throughput={throughput}
        measure={measure}
        title="tokens per minute, all sessions"
        asOf={asOf}
      />
      <h3>Requests per minute</h3>
      <MinuteFigure
        throughput={throughput}
        measure="requests"
        title="requests per minute, all sessions"
        asOf={asOf}
      />
      <p className="muted">
        A request is one API message with recorded tokens. Failed attempts have none and are not
        counted here.
      </p>
      <h3>Agents working at once</h3>
      <MinuteFigure
        throughput={throughput}
        measure="agents"
        title="agents working at once, all sessions"
        asOf={asOf}
      />
      <p className="muted">
        An agent counts in a minute when tokens were recorded for it in that minute, so an agent
        waiting on a long tool call does not.
      </p>
    </section>
  );
}
