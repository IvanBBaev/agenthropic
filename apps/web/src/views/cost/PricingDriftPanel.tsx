/**
 * Pricing drift (CST-2): the view of `GET /api/cost/reconciliation`.
 *
 * Claude Code writes its own running cost into some transcripts. The server
 * prices the token counts of that same record with this project's dated rates
 * and says whether Claude Code's figure fits. This panel shows the answer. It
 * compares, it does not recompute: every dollar here is printed as served, and
 * none of them feeds a total elsewhere on the page.
 *
 * It reads for itself instead of joining CostView's reads, because it is
 * outside the page's scope (the route takes no window and no project) and
 * because a failure here must not take the cost page with it.
 */
import { Fragment, useEffect, useState } from 'react';
import { fetchCostReconciliation } from '../../api';
import type {
  CostReconciliationDto,
  ModelCostReconciliationDto,
  SessionCostReconciliationDto,
} from '../../dto';
import { PanelBasis } from './money';
import { formatUsd, nameOrBlank, shortId } from '../../format';
import { sessionHash } from '../../router';
import { CaveatDetails } from '../caveats';
import type { ViewProps } from '../types';
import {
  bandText,
  boundaryNote,
  groupSessions,
  headline,
  reasonText,
  skippedText,
  verdictText,
} from './pricing-drift-model';
import { plural } from './shared';

type DriftState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly report: CostReconciliationDto };

export function PricingDriftPanel({
  token,
  onAuthRejected,
  replayEpoch,
  reload,
}: Pick<ViewProps, 'token' | 'onAuthRejected' | 'replayEpoch'> & {
  /** The page's refresh counter: Refresh re-reads this panel too. */
  readonly reload: number;
}) {
  const [state, setState] = useState<DriftState>({ kind: 'loading' });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void fetchCostReconciliation(token, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        setState({ kind: 'error', message: result.message });
      } else {
        setState({ kind: 'ready', report: result.data });
      }
    });
    return () => controller.abort();
  }, [token, reload, retry, onAuthRejected, replayEpoch]);

  return (
    <section aria-label="pricing drift" data-testid="pricing-drift">
      <h2>Pricing drift</h2>
      <p className="muted">
        Advisory. Compares the cost Claude Code recorded for a session with what our price table
        allows for the same tokens. Covers all projects and all time, whatever scope is chosen
        above, and feeds no total on this page.
      </p>
      <PanelBasis scope={null} />
      {state.kind === 'loading' && <p className="muted">Loading pricing drift…</p>}
      {state.kind === 'error' && (
        <>
          <p className="empty-state">
            <span className="status-error">✕</span> Could not load pricing drift: {state.message}
          </p>
          <button type="button" onClick={() => setRetry((count) => count + 1)}>
            Retry pricing drift
          </button>
        </>
      )}
      {state.kind === 'ready' && <DriftReport report={state.report} />}
    </section>
  );
}

function DriftReport({ report }: { readonly report: CostReconciliationDto }) {
  const malformed =
    report.malformedRecords > 0 ? (
      <p className="muted" data-testid="drift-malformed">
        {plural(report.malformedRecords, 'malformed cost record')} ignored while reading the
        transcripts.
      </p>
    ) : null;
  if (report.sessionsWithCostState === 0) {
    return (
      <>
        <p className="empty-state">
          No session carries Claude Code&apos;s own cost record, so there is nothing to compare.
        </p>
        {malformed}
      </>
    );
  }

  const { verdicts } = report;
  const { flagged, unchecked } = groupSessions(report.sessions);
  const answer = headline(report);
  const skipped = skippedText(report.skipped);
  const uncheckedTotal = verdicts.unpriced + verdicts.unverifiable;
  return (
    <>
      <p className={answer.isAlarm ? 'truncation-banner' : undefined} data-testid="drift-headline">
        {answer.text}
      </p>
      <div className="kpis">
        <Tile
          label="Checked"
          value={report.sessionsReconciled}
          note={`of ${plural(report.sessionsWithCostState, 'session')} with a cost record`}
        />
        <Tile label="Outside the band" value={verdicts.drift} note="a rate is probably wrong" />
        <Tile label="No rate" value={verdicts.unpriced} note="a model is not in our price table" />
        <Tile
          label="Cannot be checked"
          value={verdicts.unverifiable}
          note="the record cannot settle it"
        />
        <Tile label="In band" value={verdicts.inBand} note="no drift" />
      </div>
      {skipped !== null && (
        <p className="muted" data-testid="drift-skipped">
          {skipped}
        </p>
      )}
      {malformed}
      {flagged.length > 0 && (
        <DriftTable
          label="sessions outside the band"
          sessions={flagged}
          total={Math.max(verdicts.drift, flagged.length)}
        />
      )}
      {unchecked.length > 0 && (
        <CaveatDetails
          summary={`${plural(uncheckedTotal, 'session')} with no rate or not checkable`}
          testId="drift-unchecked"
        >
          <DriftTable
            label="sessions not fully checked"
            sessions={unchecked}
            total={uncheckedTotal}
          />
        </CaveatDetails>
      )}
      <CaveatDetails summary="how to read this" testId="drift-explained">
        <p>
          The record holds token totals for a whole session, not when each token was used. When a
          rate changed during the session the exact cost is not known, only its lowest and highest
          possible value: the band.
        </p>
        <p>
          The ledger column is this page&apos;s own cost for the session. It does not have to match
          the recorded cost: Claude Code also counts calls that it never writes to the transcript.
        </p>
        <p>
          Claude Code recorded {formatUsd(report.reportedUsd)} in total for the checked sessions.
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
  readonly value: number;
  readonly note: string;
}) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-note">{note}</div>
    </div>
  );
}

/**
 * Amounts use the four-decimal `formatUsd`, not the dense cents of the other
 * tables: a comparison of two sub-cent figures that both print `<$0.01` would
 * show the reader nothing.
 */
function DriftTable({
  label,
  sessions,
  total,
}: {
  readonly label: string;
  readonly sessions: readonly SessionCostReconciliationDto[];
  readonly total: number;
}) {
  return (
    <>
      {sessions.length < total && (
        <p className="muted" data-testid="drift-capped">
          Showing {sessions.length} of {total}: the server sends the worst verdicts first, then the
          highest cost.
        </p>
      )}
      <table className="data-table" aria-label={label}>
        <thead>
          <tr>
            <th scope="col">Session / model</th>
            <th scope="col">Verdict</th>
            <th scope="col" className="num">
              Claude Code recorded
            </th>
            <th scope="col" className="num">
              Our rates allow
            </th>
            <th scope="col" className="num">
              Our ledger
            </th>
          </tr>
        </thead>
        <tbody>
          {sessions.map((session) => (
            <Fragment key={session.sessionId}>
              <tr>
                <td>
                  <a href={sessionHash(session.sessionId)} title="Open this session's agent tree">
                    <code title={session.sessionId}>{shortId(session.sessionId)}</code>
                  </a>
                </td>
                <VerdictCell
                  verdict={verdictText(session.verdict)}
                  notes={[reasonText(session.reason)]}
                />
                <td className="num">{formatUsd(session.reportedUsd)}</td>
                <td className="num muted">per model</td>
                <td className="num">{formatUsd(session.ledgerUsd)}</td>
              </tr>
              {session.models.map((model) => (
                <ModelRow key={model.model} model={model} />
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </>
  );
}

function ModelRow({ model }: { readonly model: ModelCostReconciliationDto }) {
  const band = bandText(model);
  return (
    <tr>
      <td>↳ {nameOrBlank(model.model, 'model')}</td>
      <VerdictCell
        verdict={verdictText(model.verdict)}
        notes={[reasonText(model.reason), boundaryNote(model)]}
      />
      <td className="num">{formatUsd(model.reportedUsd)}</td>
      <td className={band === null ? 'num muted' : 'num'}>{band ?? 'no band'}</td>
      <td className="num muted">per session</td>
    </tr>
  );
}

function VerdictCell({
  verdict,
  notes,
}: {
  readonly verdict: string;
  readonly notes: ReadonlyArray<string | null>;
}) {
  const present = notes.filter((note) => note !== null);
  return (
    <td>
      {verdict}
      {present.length > 0 && <span className="muted"> - {present.join('; ')}</span>}
    </td>
  );
}
