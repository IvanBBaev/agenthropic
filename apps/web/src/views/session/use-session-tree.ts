/**
 * One session's tree, read once per session and kept live over the stream
 * (UX-3). Moved out of `SessionsView` for SES-4: the agent drawer over the
 * global DAG follows its session by the same rules as the session page.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchSessionTree } from '../../api';
import { readNowMs } from '../../clock';
import { createCoalescer } from '../../coalesce';
import type { AgentNodeDto, SessionTreeDto } from '../../dto';
import { isAgentStatusChangedEvent } from '../live-model';
import { sessionRejectionText, type SessionRejectionText } from '../session-rejection';
import type { ViewProps } from '../types';

export type TreeState =
  | { readonly kind: 'idle' }
  | {
      readonly kind: 'loading';
      /** See `last` below. */
      readonly last: TreeReady | null;
    }
  | {
      readonly kind: 'error';
      readonly message: string;
      /** Set when the 409 named an ingest rejection (see session-rejection.ts). */
      readonly rejection?: SessionRejectionText;
      /**
       * SES-4: the last good read of the SAME session. The session page shows
       * the error in its place; the agent drawer keeps it under the error, so a
       * failed live re-read does not empty the drawer under the reader.
       */
      readonly last: TreeReady | null;
    }
  | TreeReady;

export interface TreeReady {
  readonly kind: 'ready';
  readonly tree: SessionTreeDto;
  readonly fetchedAtMs: number;
  /** UX-3: status frames applied to this read since it landed. */
  readonly livePatches: number;
}

/** The last good read of `sessionId` that a state holds, or null. */
export function lastTreeRead(state: TreeState, sessionId: string): TreeReady | null {
  const read = state.kind === 'ready' ? state : state.kind === 'idle' ? null : state.last;
  return read !== null && read.tree.sessionId === sessionId ? read : null;
}

/**
 * UX-3: the tree after one `agent-status-changed` frame. Only the named node's
 * status moves - the frame carries no tokens or dollars, so those stay as read
 * and the caller counts the patch. The frame does not name its evidence either,
 * and the source, instant and ending of the read belong to the old status, so
 * they are cleared: the node says no source until the next read. `null` when the
 * frame names no node in this tree (an agent first seen after the read): there
 * is nothing to patch, and the caller re-reads instead of drawing a node it has
 * no row for.
 */
export function patchTreeStatus(
  tree: SessionTreeDto,
  agentId: string,
  status: AgentNodeDto['status'],
): SessionTreeDto | null {
  if (!tree.agents.some((agent) => agent.id === agentId)) return null;
  return {
    ...tree,
    agents: tree.agents.map((agent) =>
      agent.id === agentId
        ? { ...agent, status, statusSource: null, statusAt: null, endedAs: null }
        : agent,
    ),
  };
}

function frameSessionId(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null;
  const sessionId = (data as Record<string, unknown>)['sessionId'];
  return typeof sessionId === 'string' ? sessionId : null;
}

export interface SessionTreeRead {
  readonly state: TreeState;
  readonly refresh: () => void;
}

/** `sessionId` null reads nothing. */
export function useSessionTree({
  token,
  sessionId,
  sse,
  onAuthRejected,
}: Pick<ViewProps, 'token' | 'sse' | 'onAuthRejected'> & {
  readonly sessionId: string | null;
}): SessionTreeRead {
  const [state, setState] = useState<TreeState>({ kind: 'idle' });
  // Mirror of the latest tree so a stream handler patches the current read
  // even before React re-renders between two quick frames (LiveView's pattern).
  const treeRef = useRef<TreeState>(state);
  const applyTree = useCallback((next: TreeState) => {
    treeRef.current = next;
    setState(next);
  }, []);
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    if (sessionId === null) {
      applyTree({ kind: 'idle' });
      return;
    }
    const controller = new AbortController();
    // UX-3: a re-read of the tree already on screen keeps it there until the
    // new one lands, so a live refresh never blanks the pane under the reader.
    const current = treeRef.current;
    if (current.kind !== 'ready' || current.tree.sessionId !== sessionId) {
      applyTree({ kind: 'loading', last: lastTreeRead(current, sessionId) });
    }
    void fetchSessionTree(token, sessionId, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        applyTree({
          kind: 'error',
          message: result.message,
          rejection: sessionRejectionText(result),
          last: lastTreeRead(treeRef.current, sessionId),
        });
      } else {
        applyTree({
          kind: 'ready',
          tree: result.data,
          fetchedAtMs: readNowMs(),
          livePatches: 0,
        });
      }
    });
    return () => controller.abort();
  }, [token, sessionId, reload, onAuthRejected, applyTree]);

  // UX-3: the open tree follows the stream. Frames for other sessions are
  // ignored; a status frame this tree cannot place, and every ingest of the
  // selected session, re-read the tree rather than guess at it.
  useEffect(() => {
    if (sessionId === null) return undefined;
    // UX-15: ingests of the open session are coalesced like the live board's.
    const ingestRefetch = createCoalescer(() => setReload((value) => value + 1));
    const unsubscribeIngest = sse.subscribe('session-ingested', (event) => {
      if (frameSessionId(event.data) === sessionId) ingestRefetch.request();
    });
    const unsubscribeStatus = sse.subscribe('agent-status-changed', (event) => {
      const data = event.data;
      if (!isAgentStatusChangedEvent(data)) {
        if (frameSessionId(data) === sessionId) setReload((value) => value + 1);
        return;
      }
      if (data.sessionId !== sessionId) return;
      const current = treeRef.current;
      // A frame that lands while the tree is still loading is answered by that
      // read only if the read was taken after it - which nothing proves - so it
      // is re-read once more rather than dropped. An errored pane keeps its
      // own Retry: a frame is not evidence the error has cleared.
      if (current.kind === 'loading') {
        setReload((value) => value + 1);
        return;
      }
      if (current.kind !== 'ready' || current.tree.sessionId !== sessionId) return;
      const patched = patchTreeStatus(current.tree, data.agentId, data.status);
      if (patched === null) {
        setReload((value) => value + 1);
        return;
      }
      applyTree({ ...current, tree: patched, livePatches: current.livePatches + 1 });
    });
    return () => {
      ingestRefetch.cancel();
      unsubscribeIngest();
      unsubscribeStatus();
    };
  }, [sse, sessionId, applyTree]);

  return { state, refresh };
}
