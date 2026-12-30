/**
 * (a) Live status board (WP-U6): what every session is doing right now.
 *
 * Ground truth is GET /api/sessions; the SSE stream then keeps the snapshot
 * honest between refetches - `agent-status-changed` moves one agent between
 * its session's status buckets in place, and `session-ingested` (or an event
 * for a session the snapshot does not know) triggers a refetch of persisted
 * truth rather than a client-side guess. `ingest-failed` frames render as
 * dismissible banners: the banner is the only place its failure is visible, so
 * dropping the frame would present a partial corpus as complete.
 *
 * AMENDED 2026-09-23 (coverage-claim): the reason given here used to be "a
 * quarantined session never reaches the read API", which holds only for a
 * session that never ingested at all. One that ingested and LATER began
 * failing keeps the rows of its last good pass, is still listed by
 * /api/sessions, and is still summed into /api/cost/summary - with nothing in
 * either body saying the corpus has since moved on. So the banner is not
 * standing in for an absence; it is the only thing contradicting a session
 * that reaches this page looking current, which is the worse of the two
 * cases. Proved in the server's test/ingest-quarantine-coverage.test.ts. All five status buckets -
 * including `unknown`, the watchdog's honest state - are always rendered,
 * never filtered. Heartbeats are SSE comment frames and never reach
 * EventSource; stream liveness lives in the shell's connection chip.
 *
 * AMENDED 2026-09-03 (LV-2): the board now also renders what the stream's frame
 * sequence proves it MISSED. The refetch-on-recovery effect below repairs the
 * snapshot, so sessions, buckets and costs come back by themselves - but it
 * cannot repair `ingest-failed`: the refetch either does not carry the session
 * at all, or carries it at the extent of its last good pass and says nothing
 * about the difference. A failure announced while this tab was not listening is
 * therefore unrecoverable, and the gap notice is the only thing that can say it
 * happened. It reports a count and a range, never a guess at the contents.
 *
 * AMENDED 2026-09-23 (R-2, lane R): the gap notice was never able to be that
 * only thing, and the sentence above is the reason the hole stayed open. The
 * notice is derived from the server's `id:` sequence, so it cannot exist until
 * a frame arrives AFTER the loss - and the ordinary shape of an interruption on
 * a local machine is a drop, a reconnect, and then quiet, which delivers no such
 * frame. The board then repainted a refetched snapshot as unbroken continuity
 * over a feed it knew had a hole. The seam notice below is the second half: the
 * client's own connection state proves the hole exists, the id sequence proves
 * what was in it, and neither claims the other's evidence.
 *
 * AMENDED 2026-09-03 (LV-7): not every unapplied frame is a reason to refetch.
 * A frame this board has already folded into the row is absorbed by the model
 * and reported as matched, so the handler below leaves the board alone rather
 * than reloading: the row is right, and a stream that redelivers would
 * otherwise buy one full board refetch per redelivered frame. The refetch stays
 * the answer to a DISAGREEMENT - an unknown session, a bucket the snapshot
 * cannot support, a payload this build cannot read.
 *
 * AMENDED 2026-09-08 (LV-9): a status frame that arrives before the first
 * snapshot exists is still dropped, and still does not abort the fetch that is
 * already in flight - but it is no longer forgotten. That fetch may have been
 * read before the dropped transition was persisted, and the board cannot tell;
 * rendering its response as current then presented a snapshot that is knowingly
 * incomplete, with nothing on the page saying so. One refetch once the response
 * has landed settles which side of the read the transition fell on.
 *
 * AMENDED 2026-12-26 (LIV-1): the read carries a filter and a row count (see
 * live/board-filter.ts), and every refetch above repeats them, so paging and
 * filters hold while the stream runs. A status frame patches buckets and never
 * the session's own status, so under a status filter it is also a reason to
 * re-read: only the server can say that a session left the filter.
 *
 * AMENDED 2026-12-26 (ST-3): a session with an open question to the user is in
 * the first band. Every read asks the server for that order as well, or a
 * question older than the 50 most recent sessions would not be on the page. A
 * status frame that moves the asking agent out of `working` takes the session
 * out of the band without waiting for a re-read (`openCallsOf`).
 *
 * AMENDED 2026-12-30 (LAT-10): the prompt cache line counts down on the shared
 * clock from the instants of the last read; no request is sent for it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchSessions } from '../api';
import { readNowMs, useNowMs } from '../clock';
import { createCoalescer } from '../coalesce';
import type { OpenToolCallDto, PromptCacheDto } from '../dto';
import {
  agentDescription,
  agentTypeLabel,
  formatRelativeMs,
  formatRelativeTime,
  formatTokens,
  formatUsd,
  nameOrBlank,
  openCallText,
  projectLabel,
  sessionWhenText,
  shortId,
} from '../format';
import { sessionHash } from '../router';
import { CaveatDetails } from './caveats';
import { ChangesPanel } from './ChangesPanel';
import { BasisTag } from './cost/money';
import { basisOfKind } from './cost/money-basis';
import { ApiErrorsPanel } from './live/ApiErrorsPanel';
import { BoardFilterForm } from './live/BoardFilterForm';
import type { BoardFilter, BoardQuery } from './live/board-filter';
import {
  BOARD_ROWS_MAX,
  boardFilterText,
  boardScopeText,
  FIRST_BOARD_QUERY,
  moreRows,
  SESSION_LIMIT,
} from './live/board-filter';
import { promptCacheText } from './live/prompt-cache';
import type { BoardBand, BoardSession } from './live-model';
import {
  applyAgentStatusChange,
  BOARD_BAND_LABEL,
  BOARD_BANDS,
  boardBand,
  bucketCount,
  isAgentStatusChangedEvent,
  livePatchCount,
  openCallsOf,
  outcomeCauseLine,
  sortSessionsByRecency,
} from './live-model';
import { AGENT_STATUSES, NO_FIGURE_META, STATUS_META } from './status';
import { StatusChip } from './StatusSource';
import type { ViewProps } from './types';
import { DroppedUsageNote, PartialBadge } from './session-honesty';
import { SessionName } from './SessionName';
import { UnpricedNote } from './unpriced';

/**
 * Shape of an `ingest-failed` payload the board can render. The frame rides
 * the shared union's generic arm (`{ type, payload }`), so the payload is
 * narrowed field-by-field here instead of by a shared schema.
 *
 * AMENDED 2026-09-09 (L4). There is no generic arm any more: `ingest-failed`
 * is now a typed arm of the closed union in `packages/shared/src/schemas/
 * realtime.ts`. The `{ type, payload }` envelope survived that change on
 * purpose, so the sentence above still describes the bytes even though it no
 * longer describes the schema - flattening the frame to match its two sibling
 * arms would have made every field test below fail at once, and this board
 * would have turned every quarantine notice into an anonymous tally with no
 * gate going red. What did not change is why the narrowing exists at all:
 * this bundle takes the shared package type-only (see `dto.ts`), so no schema
 * runs here at runtime and this function is the only thing standing between a
 * drifted server and the board. `test/realtime-wire-shape.test.ts` now pins
 * the two shapes together at compile time, so the next such change fails
 * `tsc` rather than failing quietly.
 */
export interface IngestFailureNotice {
  readonly sessionId: string;
  readonly reason: string;
  readonly attempt: number;
  readonly willRetry: boolean;
}

/** Narrow a raw `ingest-failed` frame; null means "unreadable, still bad news". */
export function toIngestFailureNotice(data: unknown): IngestFailureNotice | null {
  if (typeof data !== 'object' || data === null) return null;
  const payload = (data as { payload?: unknown }).payload;
  if (typeof payload !== 'object' || payload === null) return null;
  const record = payload as Record<string, unknown>;
  if (
    typeof record.sessionId !== 'string' ||
    typeof record.reason !== 'string' ||
    typeof record.attempt !== 'number' ||
    typeof record.willRetry !== 'boolean'
  ) {
    return null;
  }
  return {
    sessionId: record.sessionId,
    reason: record.reason,
    attempt: record.attempt,
    willRetry: record.willRetry,
  };
}

/**
 * Frames the stream's `id:` sequence proves this board never received (LV-2).
 * `missed` accumulates across gaps; the range names the most recent gap only,
 * because merging two ranges would claim frames that did arrive between them.
 */
interface StreamGapNotice {
  readonly missed: number;
  readonly from: number;
  readonly to: number;
  /** Observation number of the most recent gap (MM3); see `observationRef`. */
  readonly observation: number;
}

/**
 * Session id carried by a `session-ingested` frame, when readable. The one
 * field read here is pinned to the shared `SessionIngestedEvent` type in
 * `test/realtime-wire-shape.test.ts`, so renaming it server-side fails `tsc`.
 */
export function ingestedSessionId(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null;
  const sessionId = (data as { sessionId?: unknown }).sessionId;
  return typeof sessionId === 'string' ? sessionId : null;
}

type BoardState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | {
      readonly kind: 'ready';
      readonly sessions: readonly BoardSession[];
      readonly total: number;
      /**
       * When the figures in these rows were read from the server. Stamped with
       * `readNowMs` (the event clock) rather than the render clock, because a
       * reading up to CLOCK_INTERVAL_MS old would date the snapshot before it
       * arrived - and this number's whole job is to be compared against now.
       */
      readonly fetchedAtMs: number;
      /** What each working agent was inside at that read (ST-2). */
      readonly openCalls: readonly OpenToolCallDto[];
      /** When each live session's prompt cache runs out, as of that read (LAT-10). */
      readonly promptCaches: readonly PromptCacheDto[];
      /**
       * The last gap/seam observation this read was issued after (MM3). A
       * banner may say its cards were refetched only when this is at least the
       * observation it describes.
       */
      readonly covers: number;
      /** The filter and row count this read asked for (LIV-1). */
      readonly query: BoardQuery;
    };

/**
 * What a gap or seam banner may say about the refetch it triggered (MM3). It
 * used to claim "The cards below were refetched" from the moment the refetch
 * was requested - while the old cards were still on screen, and even after
 * the refetch failed and there were no cards at all.
 */
function refetchClause(board: BoardState, observation: number): string {
  if (board.kind === 'ready' && board.covers >= observation) {
    return 'The cards below were refetched after it.';
  }
  if (board.kind === 'error') return 'A refetch was requested and failed.';
  return 'A refetch was requested.';
}

export function LiveView({ token, sse, onAuthRejected, replayEpoch }: ViewProps) {
  const [board, setBoard] = useState<BoardState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  // LIV-1: what the next read asks for. A new filter starts again from the
  // first page - the old row count described other rows.
  const [query, setQuery] = useState<BoardQuery>(FIRST_BOARD_QUERY);
  const applyFilter = (filter: BoardFilter) => setQuery({ filter, limit: SESSION_LIMIT });
  // One banner per failed session (a retry replaces its predecessor), kept
  // until dismissed or superseded by a successful ingest - never toast-and-gone.
  const [failures, setFailures] = useState<readonly IngestFailureNotice[]>([]);
  const [unreadableFailures, setUnreadableFailures] = useState(0);
  const [streamGap, setStreamGap] = useState<StreamGapNotice | null>(null);
  /**
   * How many times the stream has dropped and come back while this board was
   * mounted (R-2, lane R).
   *
   * Kept apart from `streamGap` because it is a different kind of knowledge.
   * The gap notice is DERIVED - it reads the server's `id:` sequence and can
   * name the frames it proves went missing - and it therefore needs a later
   * frame to exist before it can say anything at all. This counter is
   * OBSERVED: the client saw its own connection die and come back, which is
   * proof that a hole exists without any evidence of what was in it. A stream
   * that drops while the corpus is quiet produces exactly that - a hole no id
   * will ever describe - and it was the case the board rendered as continuity.
   */
  const [interruptions, setInterruptions] = useState(0);
  /** Observation number of the most recent seam (MM3); see `observationRef`. */
  const [seamObservation, setSeamObservation] = useState(0);
  /**
   * Whether a seam was ever observed while this board was mounted (MM2). Not
   * cleared by dismissing the seam: the server's frame ids restart at 1 on
   * every boot, so once the stream has reconnected, any gap count may span two
   * id epochs and miss what was published before the resubscribe. It can
   * undercount, never overcount, so the count is shown as a lower bound.
   */
  const [seamEverObserved, setSeamEverObserved] = useState(false);
  /**
   * Monotonic count of gap/seam observations (MM3). Bumped synchronously
   * before the refetch is requested, so the fetch that answers an observation
   * reads a value at least that high when it starts.
   */
  const observationRef = useRef(0);
  // M-10: the recency labels move on the app's SHARED clock (see clock.ts)
  // rather than a per-render Date.now(). A quiet stream re-renders nothing on
  // its own, so a per-render reading froze "just now" on screen for hours; and
  // sharing the tick with the cost view's UTC windows means no two panels can
  // disagree about what "now" is.
  const nowMs = useNowMs();
  // Mirror of the latest board so SSE handlers patch the current snapshot
  // even before React re-renders between two quick events.
  const boardRef = useRef<BoardState>(board);
  const applyBoard = useCallback((next: BoardState) => {
    boardRef.current = next;
    setBoard(next);
  }, []);
  /**
   * Whether a status frame was thrown away while the FIRST snapshot was still
   * in flight (LV-9). A ref rather than state: it is read once, when that
   * snapshot lands, and never rendered.
   */
  const missedWhileLoadingRef = useRef(false);
  /**
   * Whether a snapshot read is in flight (RR2, 2026-09-30). LV-9 keyed its
   * re-read on the board being `loading`, which is true of the first fetch
   * only: every later fetch runs with the previous board still on screen (a
   * Retry leaves `error` showing, a refetch leaves `ready` showing), so a frame
   * that landed during one of those was dropped or patched onto a board the
   * response then replaced - and that response may have been read before the
   * transition was persisted. The condition LV-9 meant is "a read is in the
   * air", and this is that condition, not a proxy for it.
   */
  const fetchInFlightRef = useRef(false);

  useEffect(() => {
    // Each fetch starts after every frame seen so far, so its read already
    // contains them - the flag belongs to the response in flight, not to the
    // component. Clearing here matters when the first fetch is superseded by a
    // reload before it lands.
    missedWhileLoadingRef.current = false;
    fetchInFlightRef.current = true;
    const covers = observationRef.current;
    const controller = new AbortController();
    void fetchSessions(
      token,
      { limit: query.limit, sort: 'waiting', ...query.filter },
      controller.signal,
    ).then((result) => {
      if (controller.signal.aborted) return;
      fetchInFlightRef.current = false;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        applyBoard({ kind: 'error', message: result.message });
      } else {
        applyBoard({
          kind: 'ready',
          sessions: result.data.sessions,
          openCalls: result.data.openCalls,
          promptCaches: result.data.promptCaches,
          total: result.data.total,
          fetchedAtMs: readNowMs(),
          covers,
          query,
        });
        if (missedWhileLoadingRef.current) {
          // LV-9: a status frame was dropped while this response was in the
          // air, and the response may have been read before that transition was
          // persisted. Settle it the way the board settles every other
          // disagreement.
          // AMENDED 2026-09-30 (RR2): "bounded to one extra fetch per mount"
          // no longer holds - the flag is now armed by ANY read in flight, not
          // by the first one alone. It is bounded to one extra fetch per read
          // that a status frame overlapped, and the re-read is itself a read
          // that a later frame may overlap.
          missedWhileLoadingRef.current = false;
          setReload((value) => value + 1);
        }
      }
    });
    return () => controller.abort();
  }, [token, reload, onAuthRejected, applyBoard, query]);

  useEffect(() => {
    // UX-15: an active session ingests several times a second; its frames are
    // folded into at most one re-read per interval, the last one never lost.
    // LIV-1: status frames that need a re-read share it. With a filter on, most
    // of the frames are about sessions this board does not hold.
    const streamRefetch = createCoalescer(() => setReload((current) => current + 1));
    const unsubscribeIngest = sse.subscribe('session-ingested', (event) => {
      const sessionId = ingestedSessionId(event.data);
      if (sessionId !== null) {
        // A successful ingest supersedes the session's failure banner -
        // keeping it would present a resolved failure as current.
        setFailures((current) => current.filter((notice) => notice.sessionId !== sessionId));
      }
      // New persisted data exists; refetch instead of guessing its summary.
      streamRefetch.request();
    });
    const unsubscribeFailed = sse.subscribe('ingest-failed', (event) => {
      const notice = toIngestFailureNotice(event.data);
      if (notice === null) {
        // A failure frame this build cannot read still announces a failure;
        // count it visibly instead of dropping the bad news on the floor.
        setUnreadableFailures((count) => count + 1);
        return;
      }
      setFailures((current) => [
        ...current.filter((existing) => existing.sessionId !== notice.sessionId),
        notice,
      ]);
    });
    const unsubscribeStatus = sse.subscribe('agent-status-changed', (event) => {
      if (!isAgentStatusChangedEvent(event.data)) {
        // A frame this build cannot read still announces that something
        // changed. Dropping it silently would leave a board that looks
        // current but is not; refetch persisted truth instead.
        setReload((value) => value + 1);
        return;
      }
      // RR2 (2026-09-30): whatever the board shows, a read in the air may
      // predate this transition, and when it lands it replaces the board -
      // including a patch applied below. So it is re-read once it has landed.
      if (fetchInFlightRef.current) missedWhileLoadingRef.current = true;
      const current = boardRef.current;
      if (current.kind !== 'ready') {
        // LV-9 (2026-09-08). The frame is still dropped - there is no snapshot
        // to patch, and refetching one already in flight would only abort it.
        // What was missing is the consequence: that in-flight read may have
        // been taken BEFORE this transition was persisted, and it then lands
        // and is rendered as the current state of the board with nothing on the
        // page saying a frame was discarded. Which side of the read the
        // transition fell on cannot be known from here, so the snapshot is
        // re-read once it has arrived.
        //
        // Only while LOADING. In the error state the next fetch is issued after
        // this frame anyway, so its read already contains the transition and a
        // second one would buy nothing.
        // AMENDED 2026-09-30 (RR2): "the next fetch is issued after this frame"
        // is false while a Retry is already in flight - the error stays on
        // screen for the whole of that read. The flag is now armed above, by
        // the read being in the air, whatever the board shows.
        return;
      }
      const result = applyAgentStatusChange(current.sessions, event.data);
      if (!result.matched) {
        streamRefetch.request();
        return;
      }
      applyBoard({ ...current, sessions: result.sessions });
      // LIV-1: the session's own status may have changed with its agent's, and
      // then it no longer belongs under this filter.
      if (current.query.filter.status !== '') streamRefetch.request();
    });
    const unsubscribeGap = sse.onFrameGap((gap) => {
      // What the gap CONTAINED is unknowable, so the notice claims only what
      // the sequence proves: how many frames, and which ids.
      observationRef.current += 1;
      const observation = observationRef.current;
      setStreamGap((current) => ({
        missed: current === null ? gap.missed : current.missed + gap.missed,
        from: gap.from,
        to: gap.to,
        observation,
      }));
      // Everything except the failure notices is recoverable from the snapshot,
      // so recover it - the banner then covers only what a refetch cannot.
      setReload((value) => value + 1);
    });
    return () => {
      streamRefetch.cancel();
      unsubscribeIngest();
      unsubscribeFailed();
      unsubscribeStatus();
      unsubscribeGap();
    };
  }, [sse, applyBoard]);

  useEffect(() => {
    // A dropped stream is a hole in the board's event feed: the server replays
    // only its bounded recent buffer on reconnect (WEB-1, 2026-10-10: 256
    // frames since 2026-09-26, nothing before that), so every transition that
    // fired beyond that buffer, or across a restart, is simply gone and
    // patched-in-place statuses go stale with no visual sign. Refetch persisted
    // truth once per recovery. The handler runs immediately with the CURRENT
    // state (see sse.ts), so a mount on an already-open stream sets no flag and
    // triggers no extra fetch.
    //
    // AMENDED 2026-09-23 (R-2, lane R): the refetch stays exactly as it was and
    // is no longer the only thing that happens. Repairing the snapshot silently
    // made the recovery INVISIBLE - the cards came back, the shell's chip went
    // back to `live`, and the one loss a refetch cannot repair went unmentioned
    // unless the id sequence happened to be able to prove it later. Now the
    // same signal that justifies the refetch also raises the seam below.
    let wasInterrupted = false;
    return sse.onStateChange((state) => {
      if (state === 'reconnecting' || state === 'closed') {
        wasInterrupted = true;
      } else if (state === 'open' && wasInterrupted) {
        wasInterrupted = false;
        observationRef.current += 1;
        setSeamObservation(observationRef.current);
        setSeamEverObserved(true);
        setReload((value) => value + 1);
        setInterruptions((value) => value + 1);
      }
    });
  }, [sse]);

  const dismissFailure = useCallback((sessionId: string) => {
    setFailures((current) => current.filter((notice) => notice.sessionId !== sessionId));
  }, []);

  // Rendered in every board state: a failure that arrives while the snapshot
  // is still loading (or failed to load) is no less real.
  //
  // AMENDED 2026-09-23 (lane-P): the reason is passed through `nameOrBlank`.
  // This banner is a `role="alert"` whose whole job is to say WHY an ingest
  // failed, and `toIngestFailureNotice` admits any string - it checks the type
  // and stops there. A reason of `''` rendered the sentence "Ingest failed for
  // session ffffffff…:  (attempt 1, will retry)", which announces a failure and
  // then says nothing at all about it: the reader concludes the cause is
  // unknowable rather than unsent, and a whitespace-only reason looked
  // identical. The raw bytes are quoted now, so the reader can quote them back
  // to whoever published the frame.
  const failureBanners = (
    <>
      {failures.map((notice) => (
        <p key={notice.sessionId} className="truncation-banner" role="alert">
          <span className="status-error" aria-hidden="true">
            ✕
          </span>{' '}
          Ingest failed for session <code>{shortId(notice.sessionId)}</code>:{' '}
          {nameOrBlank(notice.reason, 'reason')} (attempt {notice.attempt},{' '}
          {notice.willRetry ? 'will retry' : 'quarantined until its transcript changes'}).{' '}
          <button type="button" onClick={() => dismissFailure(notice.sessionId)}>
            Dismiss
          </button>
        </p>
      ))}
      {streamGap !== null && (
        // R21 (UX-9): the fact (how many frames, which ids) is the banner;
        // why it cannot be repaired folds into a disclosure, every word kept.
        <div className="truncation-banner" role="alert" data-testid="stream-gap">
          {seamEverObserved ? 'At least ' : ''}
          {streamGap.missed} {streamGap.missed === 1 ? 'frame' : 'frames'} published by the server
          never reached this board (most recent gap:{' '}
          {streamGap.from === streamGap.to
            ? `id ${String(streamGap.from)}`
            : `ids ${String(streamGap.from)}-${String(streamGap.to)}`}
          ).{' '}
          <button type="button" onClick={() => setStreamGap(null)}>
            Dismiss
          </button>
          <CaveatDetails summary="what this means">
            {seamEverObserved &&
              'The stream has reconnected since this board opened, and the server restarts its id numbering on every boot, so frames published across a restart may be missing from this count. '}
            {refetchClause(board, streamGap.observation)} An ingest failure announced in the gap
            cannot be recovered by any refetch: a quarantined session is either missing from the
            read API or still showing its last good pass, and neither body says which.
          </CaveatDetails>
        </div>
      )}
      {interruptions > 0 && (
        <div className="truncation-banner" role="alert" data-testid="stream-seam">
          The event stream dropped and reconnected {interruptions}{' '}
          {interruptions === 1 ? 'time' : 'times'} while this board was open.{' '}
          <button type="button" onClick={() => setInterruptions(0)}>
            Dismiss
          </button>
          <CaveatDetails summary="what may be missing">
            The server replays only its recent frame buffer after a reconnect, so frames beyond the
            server's replay buffer, or published across a restart, never reached here. If the server
            restarted, the frames it published during the outage and restart cannot be detected by
            the frame-id sequence at all: the ids begin again at 1 on every boot.{' '}
            {refetchClause(board, seamObservation)} An ingest failure announced in the break cannot
            be recovered by any refetch: a quarantined session is either missing from the read API
            or still showing its last good pass, and neither body says which.
          </CaveatDetails>
        </div>
      )}
      {unreadableFailures > 0 && (
        <p className="truncation-banner" role="alert">
          {unreadableFailures} ingest-failure frame{unreadableFailures === 1 ? '' : 's'} arrived in
          a shape this build cannot read - a session failed to ingest, details unknown.{' '}
          <button type="button" onClick={() => setUnreadableFailures(0)}>
            Dismiss
          </button>
        </p>
      )}
    </>
  );

  // UX-11 (2026-11-19): the Q5 reader ("what changed since X") lives here,
  // under the board, rather than on the Sessions view. It owns its own request
  // and is opt-in (nothing is fetched until a day is submitted), so it renders
  // in every board state - a board that failed to load says nothing about
  // whether the delta endpoint can answer.
  //
  // 2026-12-22: the "API errors" section renders beside it, under the same
  // reasoning - it owns its own request and says nothing about the board, nor
  // the board about it. Unlike the changes panel it reads once on mount (and
  // on Refresh, and when a startup replay ends), like the DAG view.
  const changes = (
    <>
      <h2>API errors</h2>
      <ApiErrorsPanel
        token={token}
        nowMs={nowMs}
        onAuthRejected={onAuthRejected}
        replayEpoch={replayEpoch}
      />
      <h2>Changed since</h2>
      <ChangesPanel token={token} nowMs={nowMs} onAuthRejected={onAuthRejected} />
    </>
  );

  // The second child of the section in every state, so React keeps the draft.
  const slugs =
    board.kind === 'ready' ? board.sessions.flatMap(({ projectSlug }) => projectSlug ?? []) : [];
  const filterForm = (
    <BoardFilterForm
      applied={query.filter}
      projects={[...new Set(slugs)].sort()}
      onApply={applyFilter}
    />
  );

  if (board.kind === 'loading') {
    return (
      <section aria-label="live status board">
        {failureBanners}
        {filterForm}
        <p className="muted">Loading sessions…</p>
        {changes}
      </section>
    );
  }
  if (board.kind === 'error') {
    return (
      <section aria-label="live status board">
        {failureBanners}
        {filterForm}
        <p className="empty-state">
          <span className="status-error">✕</span> Could not load sessions: {board.message}
        </p>
        <button type="button" onClick={() => setReload((value) => value + 1)}>
          Retry
        </button>
        {changes}
      </section>
    );
  }

  const sessions = sortSessionsByRecency(board.sessions);
  // One age for the whole snapshot: every non-bucket figure on every card was
  // read in the same response.
  const snapshotAge = formatRelativeMs(board.fetchedAtMs, nowMs);

  // LIV-1: the cards answer the query they were read with, which is not the one
  // just asked for until its read lands.
  const pending = board.query !== query;
  const matching = boardFilterText(board.query.filter);

  // R21 / UX-2: the board is split into bands (see `boardBand`). A session
  // with a failure banner up is in the attention band whatever its buckets say.
  const failedIds = new Set(failures.map((notice) => notice.sessionId));
  const bandOf = new Map(
    sessions.map((session) => {
      const waits = openCallsOf(session, board.openCalls).some((call) => call.waitingOnUser);
      return [session.id, boardBand(session, failedIds, waits)];
    }),
  );
  const waitingFirst = [...bandOf.values()].includes('waiting');
  const renderCard = (session: BoardSession, band: BoardBand) => {
    const recency = formatRelativeTime(session.lastActivityAt, nowMs);
    const patches = livePatchCount(session);
    const causeLine = outcomeCauseLine(session.outcomeCauseCounts);
    const openCalls = openCallsOf(session, board.openCalls);
    const promptCache = board.promptCaches.find((cache) => cache.sessionId === session.id);
    const when = sessionWhenText(session.startedAt, session.lastActivityAt, nowMs);
    return (
      <li key={session.id} className={`card card-${band}`} data-band={band}>
        <div className="card-head">
          {/* UX-1: the card head opens this session's tree. */}
          <a
            className="card-link"
            href={sessionHash(session.id)}
            title="Open this session's agent tree"
          >
            <SessionName
              id={session.id}
              title={session.title}
              customTitle={session.customTitle}
              agentName={session.agentName}
            />{' '}
            <span className={session.projectSlug === null ? 'muted' : undefined}>
              {projectLabel(session.projectSlug)}
            </span>
          </a>
          <StatusChip served={session} nowMs={nowMs} testId={`session-status-${session.id}`} />
          <span className="muted card-recency">{recency ?? 'no timestamp'}</span>
        </div>
        <div className="card-buckets" aria-label={`status counts for ${session.id}`}>
          {AGENT_STATUSES.map((status) => {
            const meta = STATUS_META[status];
            // A bucket the server omitted is a hole in the snapshot,
            // not a zero - it renders as NO_FIGURE_META (∅, "no figure"),
            // never as "0 waiting".
            const count = bucketCount(session.statusCounts, status);
            return (
              <span
                key={status}
                // UX-2: a zero bucket is visually hidden but still
                // read out, so the card shows what is happening and
                // a screen reader still hears every count.
                className={count === 0 ? 'bucket bucket-zero' : 'bucket'}
              >
                <span className={meta.className} aria-hidden="true">
                  {meta.symbol}
                </span>{' '}
                {/*
                            LV-3 (2026-09-03). `?` is UNRECOGNISED_STATUS_SYMBOL:
                            printing it here said "the server sent a status this
                            build does not know", when the truth is "the server
                            sent no count for a status we do know". NO_FIGURE_META
                            is the vocabulary for a missing figure and already
                            exists. Symbol AND word, like every other entry in
                            this legend, so the fact survives for a reader who
                            gets no glyphs.
                          */}
                {count ?? (
                  <>
                    <span className={NO_FIGURE_META.className}>{NO_FIGURE_META.symbol}</span>{' '}
                    {NO_FIGURE_META.label}
                  </>
                )}{' '}
                {meta.label}
              </span>
            );
          })}
        </div>
        {causeLine !== null && (
          <p className="muted card-causes" data-testid={`outcome-causes-${session.id}`}>
            {causeLine}
          </p>
        )}
        {openCalls.length > 0 && (
          <ul
            className="muted card-open-calls"
            aria-label={`open tool calls for ${session.id}`}
            data-testid={`open-calls-${session.id}`}
          >
            {openCalls.map((call) => (
              <li key={call.agentId} className={call.waitingOnUser ? 'waits-on-user' : undefined}>
                {agentDescription(call.agentDescription) ??
                  agentTypeLabel(call.subagentType, call.agentType)}{' '}
                {openCallText(call, nowMs)}
              </li>
            ))}
          </ul>
        )}
        {promptCache !== undefined && (
          <p className="muted card-causes" data-testid={`prompt-cache-${session.id}`}>
            {promptCacheText(promptCache, nowMs)}
          </p>
        )}
        <div className="card-metrics muted">
          {when !== null && <span data-testid={`card-when-${session.id}`}>{when}</span>}
          <span>
            {session.agentCount} agent{session.agentCount === 1 ? '' : 's'}
          </span>
          <span>{formatTokens(session.totalTokens)} tokens</span>
          <span>
            {formatUsd(session.totalCostUsd)}{' '}
            <BasisTag basis={basisOfKind(session.credentialKind)} />
          </span>
          {/* A3 (2026-09-23): was `session.unpricedTokens > 0 && ...`,
                        which withdrew this whole clause when the count arrived
                        unreadable - the card then showed a dollar figure with
                        nothing beside it, which on this board means "fully
                        priced". See views/unpriced.tsx. */}
          <UnpricedNote tokens={session.unpricedTokens} lead="" />
          {/* Owner decisions 1 and 2: see views/session-honesty.tsx. */}
          <PartialBadge partial={session.partial} lead="" />
          <DroppedUsageNote count={session.usageRecordsDropped} lead="" />
        </div>
        {/* Only on a card the stream has actually rewritten. An
                      unpatched card is uniformly as old as the snapshot, and
                      saying so on every row would bury the rows where it is a
                      warning under the rows where it is a truism. */}
        {patches > 0 && (
          <p className="muted card-provenance" data-testid={`provenance-${session.id}`}>
            Live from the stream: the buckets above, and the time beside them. Read {snapshotAge}{' '}
            and not updated since: the session status, agent count, outcome causes,{' '}
            {openCalls.length > 0 && 'open tool calls, '}
            {promptCache !== undefined && 'prompt cache, '}tokens and cost ({patches} status{' '}
            {patches === 1 ? 'frame' : 'frames'} applied).
          </p>
        )}
      </li>
    );
  };

  return (
    <section aria-label="live status board">
      {failureBanners}
      {filterForm}
      {pending && (
        <p className="muted" role="status">
          Reading the sessions… What is below is from the previous read.
        </p>
      )}
      {sessions.length === 0 ? (
        <p className="empty-state">
          {matching === ''
            ? 'No sessions ingested yet. The board fills when the ingest watcher persists a session, if ingest is enabled.'
            : `No sessions${matching}. Read ${snapshotAge}.`}
        </p>
      ) : (
        <>
          <p className="muted" data-testid="board-scope">
            {boardScopeText(sessions.length, board.total, board.query.filter, waitingFirst)}
          </p>
          <ul className="board-bands" aria-label="sessions">
            {BOARD_BANDS.map((band) => {
              const members = sessions.filter((session) => bandOf.get(session.id) === band);
              if (members.length === 0) return null;
              return (
                <li key={band} className={`board-band band-${band}`}>
                  <h3 className="band-heading" data-testid={`band-${band}`}>
                    {BOARD_BAND_LABEL[band]} <span className="muted">({members.length})</span>
                  </h3>
                  <ul
                    className="board"
                    aria-label={`${BOARD_BAND_LABEL[band].toLowerCase()} sessions`}
                  >
                    {members.map((session) => renderCard(session, band))}
                  </ul>
                </li>
              );
            })}
          </ul>
          {board.total > sessions.length &&
            (board.query.limit < BOARD_ROWS_MAX ? (
              <button type="button" className="load-older" onClick={() => setQuery(moreRows)}>
                Show more sessions
              </button>
            ) : (
              <p className="muted" data-testid="board-cap">
                The board lists at most {BOARD_ROWS_MAX} sessions. Search or filter to reach older
                ones.
              </p>
            ))}
        </>
      )}
      {changes}
    </section>
  );
}
