/**
 * The session detail's "Prompts" panel (LAT-7): what each prompt of the
 * selected session spent - the reader of `GET /api/sessions/:id/prompts`.
 *
 * - A PROMPT IS ITS NUMBER AND ITS TIME. Its text is not stored.
 * - THE ROWS ADD UP. Usage without a prompt and the prompts that are not listed
 *   are rows too, and the total row is the session's own served total.
 * - UNPRICED IS SAID. A row with no priced token says so in place of dollars.
 * - FETCHED ONCE, AGED ON SCREEN, like the Models panel.
 */
import { useEffect, useState } from 'react';
import { fetchSessionPrompts } from '../../api';
import { readNowMs } from '../../clock';
import type { PromptFiguresDto, SessionPromptsDto } from '../../dto';
import { formatTokens } from '../../format';
import { CaveatDetails } from '../caveats';
import { costText } from '../cost/LeakagePanel';
import { SessionBasis } from '../cost/money';
import { basisOfKind } from '../cost/money-basis';
import { UnpricedCell } from '../cost/shared';
import { DroppedUsageNote, PartialBadge } from '../session-honesty';
import { sessionRejectionText, type SessionRejectionText } from '../session-rejection';
import { snapshotAge } from '../snapshot';
import { UnpricedModelsBanner } from '../unpriced';
import { receivedText } from './events-model';
import { cutText } from './git-model';
import {
  hasPromptRows,
  hasUnclaimedUsage,
  originText,
  promptModelsText,
  promptsNotListed,
  promptsSummaryText,
} from './prompts-model';
import { countText, plural } from './tools-model';

type PanelState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'error';
      readonly message: string;
      readonly rejection: SessionRejectionText | undefined;
    }
  | { readonly kind: 'ready'; readonly answer: SessionPromptsDto; readonly fetchedAtMs: number };

function FigureCells({ figures }: { readonly figures: PromptFiguresDto }) {
  return (
    <>
      <td className="num">{formatTokens(figures.tokens)}</td>
      <td className="num">{costText(figures, true)}</td>
      <UnpricedCell tokens={figures.unpricedTokens} />
      <td className="num">{countText(figures.messages)}</td>
      <td className="num">{countText(figures.agents)}</td>
      <td>{promptModelsText(figures.models)}</td>
    </>
  );
}

function PromptsTable({
  answer,
  nowMs,
}: {
  readonly answer: SessionPromptsDto;
  readonly nowMs: number;
}) {
  const notListed = promptsNotListed(answer);
  return (
    <div className="table-scroll timeline-scroll">
      <table className="data-table" aria-label="session usage per prompt">
        <thead>
          <tr>
            <th className="num">Prompt</th>
            <th>Submitted</th>
            <th>From</th>
            <th className="num">Tokens</th>
            <th className="num">Cost</th>
            <th className="num">Unpriced</th>
            <th className="num">Model calls</th>
            <th className="num">Agents</th>
            <th>Models</th>
          </tr>
        </thead>
        <tbody>
          {answer.prompts.map((prompt) => (
            <tr key={prompt.number}>
              <td className="num">{countText(prompt.number)}</td>
              <td title={prompt.submittedAt}>{receivedText(prompt.submittedAt, nowMs)}</td>
              <td>{originText(prompt.origin)}</td>
              <FigureCells figures={prompt} />
            </tr>
          ))}
          {notListed > 0 && (
            <tr>
              <td colSpan={3}>{plural(notListed, 'older prompt', 'older prompts')}, not listed</td>
              <FigureCells figures={answer.notListed} />
            </tr>
          )}
          {hasUnclaimedUsage(answer) && (
            <tr>
              <td colSpan={3}>no prompt recorded</td>
              <FigureCells figures={answer.notRecorded} />
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={3}>
              Whole session
            </th>
            <FigureCells figures={answer.total} />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export function SessionPromptsPanel({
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
    void fetchSessionPrompts(token, sessionId, controller.signal).then((result) => {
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
        setState({ kind: 'ready', answer: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, sessionId, reload, onAuthRejected]);

  let body;
  if (state.kind === 'loading') {
    body = <p className="muted">Loading prompts…</p>;
  } else if (state.kind === 'error') {
    body = (
      <div data-testid="session-prompts-error">
        <p className="empty-state">
          <span className="status-error">✕</span>{' '}
          {state.rejection === undefined
            ? `Could not load prompts: ${state.message}`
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
    const { answer } = state;
    const { coverage } = answer;
    const cut = cutText(answer.prompts.length, coverage.prompts, 'newest');
    const age = snapshotAge(state.fetchedAtMs, nowMs);
    body = (
      <>
        <div
          className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
          data-testid="session-prompts-provenance"
        >
          Prompts read {age.label}
          {age.aged ? ' - remembered, not observed.' : '.'}{' '}
          <button type="button" onClick={refresh}>
            Refresh prompts
          </button>
        </div>
        <div className="muted" data-testid="session-prompts-summary">
          {promptsSummaryText(answer)}{' '}
          <CaveatDetails summary="what is counted">
            Each usage record of the session is in one row, so the tokens, the cost, the unpriced
            tokens and the model calls of the rows add up to the session. Agents and models do not
            add up: several prompts can reach the same ones. A model call is one answer of a model;
            tool calls are not counted here, because their records do not name a prompt. The text of
            a prompt is not stored. Not every prompt is from a person: Claude Code also submits one,
            for example when a background task ends. &quot;No prompt recorded&quot; is usage whose
            records name no prompt that is stored for this session. Cost is tokens at the API&apos;s
            list prices, without the unpriced tokens.
          </CaveatDetails>
        </div>
        {(coverage.partial !== null || coverage.usageRecordsDropped !== 0) && (
          <p className="muted" data-testid="session-prompts-honesty">
            <PartialBadge partial={coverage.partial} lead="" />
            <DroppedUsageNote
              count={coverage.usageRecordsDropped}
              lead={coverage.partial === null ? '' : ' · '}
            />
          </p>
        )}
        {coverage.latestIngestFailed === true && (
          <p className="truncation-banner" data-testid="session-prompts-stale">
            The latest ingest of this session failed, so these figures are from an earlier read and
            may be behind its transcripts.
          </p>
        )}
        {!coverage.recorded && (
          <p className="muted" data-testid="session-prompts-not-recorded">
            This session was last read by a version that did not record prompts, so its usage cannot
            be split by prompt.
          </p>
        )}
        <UnpricedModelsBanner perModel={answer.total.models} />
        {hasPromptRows(answer) && (
          <>
            <SessionBasis basis={basisOfKind(answer.credentialKind)} />
            {cut !== null && <p className="muted">{cut}</p>}
            <PromptsTable answer={answer} nowMs={nowMs} />
          </>
        )}
      </>
    );
  }

  return (
    <section aria-label="session prompts" data-testid="session-prompts">
      <h2>Prompts</h2>
      {body}
    </section>
  );
}
