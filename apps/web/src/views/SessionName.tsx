/**
 * A session as a reader can name it: the title Claude Code generated for it
 * when one was recorded, then the shortened session id.
 *
 * The id is ALWAYS printed. A title is a name, not an identity: two sessions
 * can carry the same one, and the id is what every deep link, API path and
 * log line keys on, so a row that showed only the title could not be told from
 * its namesake or looked up anywhere else. A session with no recorded title
 * renders exactly as it did before the field existed.
 */
import { sessionTitle, shortId } from '../format';

export function SessionName({
  id,
  title,
}: {
  readonly id: string;
  readonly title: string | null | undefined;
}) {
  const name = sessionTitle(title);
  return (
    <>
      {name !== null && (
        <>
          <span className="session-title">{name}</span>{' '}
        </>
      )}
      <code>{shortId(id)}</code>
    </>
  );
}
