/**
 * The line above a selected session's panels: the name the person gave it, the
 * generated title that name replaced, and the agent name it ran as.
 *
 * Only for a session that has a title of the person or an agent name. Any other
 * session is named by its row in the list already, and gets no line here.
 *
 * The list's own row is used when the session is among the rows on screen. A
 * deep link can open one that is not, and then the session is read by itself.
 * A failed read leaves the line out: the Models panel below makes the same read
 * and says why it failed.
 */
import { useEffect, useState } from 'react';
import { fetchSessionDetail } from '../../api';
import type { SessionSummaryDto } from '../../dto';
import { replacedTitle, sessionTitle } from '../../format';
import { SessionName } from '../SessionName';

type SessionNames = Pick<SessionSummaryDto, 'title' | 'customTitle' | 'agentName'>;

export function SessionHeader({
  token,
  sessionId,
  listed,
  onAuthRejected,
}: {
  readonly token: string;
  readonly sessionId: string;
  readonly listed: SessionNames | undefined;
  readonly onAuthRejected: () => void;
}) {
  const [read, setRead] = useState<SessionNames>();
  const isListed = listed !== undefined;

  useEffect(() => {
    if (isListed) return undefined;
    const controller = new AbortController();
    void fetchSessionDetail(token, sessionId, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') onAuthRejected();
      else if (result.kind === 'ok') setRead(result.data);
    });
    return () => controller.abort();
  }, [isListed, token, sessionId, onAuthRejected]);

  const names = listed ?? read;
  if (names === undefined) return null;
  if (sessionTitle(names.customTitle) === null && sessionTitle(names.agentName) === null) {
    return null;
  }
  const replaced = replacedTitle(names);
  return (
    <p data-testid="session-header">
      <SessionName
        id={sessionId}
        title={names.title}
        customTitle={names.customTitle}
        agentName={names.agentName}
      />
      {replaced !== null && <span className="muted"> · generated title: {replaced}</span>}
    </p>
  );
}
