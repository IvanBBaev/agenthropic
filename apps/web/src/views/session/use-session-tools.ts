/**
 * One session's tool calls, read once and again on `refresh`. Shared by the
 * session page's Tools panel and the agent drawer (SES-4).
 */
import { useEffect, useState } from 'react';
import { fetchSessionTools } from '../../api';
import { readNowMs } from '../../clock';
import type { SessionToolsDto } from '../../dto';
import { sessionRejectionText, type SessionRejectionText } from '../session-rejection';

export type SessionToolsState =
  | { readonly kind: 'loading' }
  | {
      readonly kind: 'error';
      readonly message: string;
      readonly rejection: SessionRejectionText | undefined;
    }
  | { readonly kind: 'ready'; readonly profile: SessionToolsDto; readonly fetchedAtMs: number };

export function useSessionTools(
  token: string,
  sessionId: string,
  onAuthRejected: () => void,
): { readonly state: SessionToolsState; readonly refresh: () => void } {
  const [state, setState] = useState<SessionToolsState>({ kind: 'loading' });
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    // One reader per session: the caller keys it by session id, so a newly
    // selected session starts from 'loading' and a Refresh keeps the read on
    // screen until the next one lands.
    const controller = new AbortController();
    void fetchSessionTools(token, sessionId, controller.signal).then((result) => {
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
        setState({ kind: 'ready', profile: result.data, fetchedAtMs: readNowMs() });
      }
    });
    return () => controller.abort();
  }, [token, sessionId, reload, onAuthRejected]);

  return { state, refresh };
}
