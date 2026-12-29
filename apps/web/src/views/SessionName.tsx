/**
 * A session as a reader can name it: the title the person gave it, or the one
 * Claude Code generated when they gave none (`sessionName`), then the
 * shortened session id.
 *
 * The id is ALWAYS printed. A title is a name, not an identity: two sessions
 * can carry the same one, and the id is what every deep link, API path and
 * log line keys on, so a row that showed only the title could not be told from
 * its namesake or looked up anywhere else. A session with no recorded title
 * is its id alone.
 *
 * A generated title that the person replaced is the tooltip of the name. The
 * agent name, where the caller has one, follows the id as a muted note. A
 * session without these facts gets no element for them.
 */
import {
  replacedTitle,
  sessionAgentName,
  sessionName,
  shortId,
  type SessionTitles,
} from '../format';

export function SessionName({
  id,
  title,
  customTitle,
  agentName,
}: SessionTitles & {
  readonly id: string;
  readonly agentName?: string | null | undefined;
}) {
  const titles = { title, customTitle };
  const name = sessionName(titles);
  const replaced = replacedTitle(titles);
  const agent = sessionAgentName(titles, agentName);
  return (
    <>
      {name !== null && (
        <>
          <span
            className="session-title"
            title={replaced === null ? undefined : `Generated title: ${replaced}`}
          >
            {name}
          </span>{' '}
        </>
      )}
      <code>{shortId(id)}</code>
      {agent !== null && <span className="muted session-agent-name"> agent name {agent}</span>}
    </>
  );
}
