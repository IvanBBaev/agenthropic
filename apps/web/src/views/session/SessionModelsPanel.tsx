/**
 * The session detail's "Models" panel (SES-2): which models the selected
 * session ran on, with the tokens and dollars of each - the reader of
 * `GET /api/sessions/:id`.
 *
 * - AS SERVED. Rows keep the server's order (costliest first) and every figure
 *   is the server's; the total row is the session's own served total, not a sum
 *   made here.
 * - UNPRICED IS SAID. Tokens of a model with no price row in force have their
 *   own column and name their model, so a low dollar figure is not read as a
 *   cheap session.
 * - FETCHED ONCE, AGED ON SCREEN. Like the Tools panel, it reads once per
 *   selected session (and again on Refresh) and prints the age of the read.
 */
import { useEffect, useState } from 'react';
import { fetchSessionDetail } from '../../api';
import { readNowMs } from '../../clock';
import { formatTokens, hasVisibleText, nameOrBlank } from '../../format';
import { CaveatDetails } from '../caveats';
import { SessionBasis } from '../cost/money';
import { basisOfKind } from '../cost/money-basis';
import { UnpricedCell } from '../cost/shared';
import { DroppedUsageNote, PartialBadge } from '../session-honesty';
import { sessionRejectionText, type SessionRejectionText } from '../session-rejection';
import { snapshotAge } from '../snapshot';
import { UnpricedModelsBanner } from '../unpriced';
import { UsdCell } from '../UsdCell';
import { modelsSummaryText, type SessionModels } from './models-model';

type PanelState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'error';
      readonly message: string;
      readonly rejection: SessionRejectionText | undefined;
    }
  | { readonly kind: 'ready'; readonly detail: SessionModels; readonly fetchedAtMs: number };

function ModelsTable({ detail }: { readonly detail: SessionModels }) {
  return (
    <div className="table-scroll">
      <table className="data-table" aria-label="session cost per model">
        <thead>
          <tr>
            <th>Model</th>
            <th className="num">Tokens</th>
            <th className="num">Cost</th>
            <th className="num">Unpriced</th>
          </tr>
        </thead>
        <tbody>
          {detail.models.map((row) => (
            <tr key={row.model}>
              <td className={hasVisibleText(row.model) ? undefined : 'muted'}>
                {nameOrBlank(row.model, 'model name')}
              </td>
              <td className="num">{formatTokens(row.tokens)}</td>
              <UsdCell costUsd={row.costUsd} />
              <UnpricedCell tokens={row.unpricedTokens} />
            </tr>
          ))}
        </tbody>
        {detail.models.length > 1 && (
          <tfoot>
            <tr>
              <th scope="row">All models</th>
              <td className="num">{formatTokens(detail.totalTokens)}</td>
              <UsdCell costUsd={detail.totalCostUsd} />
              <UnpricedCell tokens={detail.unpricedTokens} />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

export function SessionModelsPanel({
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
    // The caller keys the panel by session id, so a newly selected session
    // starts from 'loading' and a Refresh keeps the read on screen until the
    // next one lands.
    const controller = new AbortController();
    void fetchSessionDetail(token, sessionId, controller.signal).then((result) => {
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
        setState({ kind: 'ready', detail: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, sessionId, reload, onAuthRejected]);

  let body;
  if (state.kind === 'loading') {
    body = <p className="muted">Loading models…</p>;
  } else if (state.kind === 'error') {
    body = (
      <div data-testid="session-models-error">
        <p className="empty-state">
          <span className="status-error">✕</span>{' '}
          {state.rejection === undefined
            ? `Could not load models: ${state.message}`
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
    const { detail } = state;
    const age = snapshotAge(state.fetchedAtMs, nowMs);
    body = (
      <>
        <div
          className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
          data-testid="session-models-provenance"
        >
          Models read {age.label}
          {age.aged ? ' - remembered, not observed.' : '.'}{' '}
          <button type="button" onClick={refresh}>
            Refresh models
          </button>
        </div>
        <div className="muted" data-testid="session-models-summary">
          {modelsSummaryText(detail)}{' '}
          <CaveatDetails summary="what is counted">
            All usage recorded for the session, usage no agent claims included, grouped by the model
            each usage record names. Tokens are input, output, cache writes and cache reads
            together. Cost is those tokens at the API&apos;s list prices, which on a subscription
            plan is not what you are billed. &quot;Unpriced&quot; tokens have no price row in force:
            they are in the token count and not in the cost.
          </CaveatDetails>
        </div>
        {(detail.partial !== null || detail.usageRecordsDropped !== 0) && (
          <p className="muted" data-testid="session-models-honesty">
            <PartialBadge partial={detail.partial} lead="" />
            <DroppedUsageNote
              count={detail.usageRecordsDropped}
              lead={detail.partial === null ? '' : ' · '}
            />
          </p>
        )}
        <UnpricedModelsBanner perModel={detail.models} />
        {detail.models.length > 0 && (
          <>
            <SessionBasis basis={basisOfKind(detail.credentialKind)} />
            <ModelsTable detail={detail} />
          </>
        )}
      </>
    );
  }

  return (
    <section aria-label="session models" data-testid="session-models">
      <h2>Models</h2>
      {body}
    </section>
  );
}
