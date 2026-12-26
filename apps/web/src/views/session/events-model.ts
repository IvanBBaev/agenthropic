/**
 * The words and the paging of the session detail's "Hook events" panel (SES-3),
 * free of React.
 *
 * A hook event is a liveness signal the dashboard's receiver stored. It is not
 * the agent tree, and having none says nothing about whether an agent ran:
 * hooks are optional and best effort. The words here keep to that.
 */
import type { SessionEventsDto, SessionHookEventDto } from '../../dto';
import {
  UNREADABLE_TIMESTAMP,
  formatLocalClock,
  localDayLabel,
  nameOrBlank,
  shortId,
} from '../../format';
import { plural } from '../cost/shared';

/** Rows per page - the server's own default page size. */
export const SESSION_EVENTS_PAGE = 50;

/** What the panel reads of `GET /api/sessions/:id/events`. */
export type SessionEventsPage = Pick<SessionEventsDto, 'events' | 'total' | 'offset'>;

/** The hooks this project registers, and what Claude Code fires each one for. */
const HOOK_MEANINGS: ReadonlyMap<string | null, string> = new Map([
  ['UserPromptSubmit', 'a prompt was submitted'],
  ['Stop', 'the main agent finished a turn'],
  ['SubagentStop', 'a subagent finished'],
  ['PreCompact', 'a context compaction was about to start'],
]);

/** Undefined for a hook this build does not know: its name is all there is to say. */
export function hookMeaning(eventType: string | null): string | undefined {
  return HOOK_MEANINGS.get(eventType);
}

export function hookName(eventType: string | null): string {
  return eventType === null ? 'no hook name recorded' : nameOrBlank(eventType, 'hook name');
}

/** The local day and time the server received the event. */
export function receivedText(occurredAt: string | null, nowMs: number): string {
  if (occurredAt === null) return 'no time recorded';
  const at = Date.parse(occurredAt);
  if (Number.isNaN(at)) return UNREADABLE_TIMESTAMP;
  return `${localDayLabel(at, nowMs)} ${formatLocalClock(at)}`;
}

/** The agent the hook named. One that named none is not guessed to be the main agent. */
export function hookAgentText(event: SessionHookEventDto, sessionId: string): string {
  if (event.agentId === null) return 'none named';
  return event.agentId === sessionId ? 'Main agent' : shortId(event.agentId);
}

export function eventsSummaryText(page: SessionEventsPage): string {
  if (page.total === 0) {
    return 'No hook events stored for this session. That says nothing about whether its agents ran: hooks are optional, and one is stored only when it is installed and reaches this server.';
  }
  const total = plural(page.total, 'hook event');
  if (page.events.length === 0) return `${total}, none of them on this page.`;
  if (page.events.length === page.total) return `${total}, oldest first.`;
  const last = page.offset + page.events.length;
  return `Events ${String(page.offset + 1)}-${String(last)} of ${String(page.total)}, oldest first.`;
}

/** Where each paging button leads; null when there is nothing that way. */
export interface EventsPaging {
  readonly earlier: number | null;
  readonly later: number | null;
  readonly latest: number | null;
}

export function eventsPaging(page: SessionEventsPage): EventsPaging {
  const lastPage = Math.max(
    0,
    Math.floor((page.total - 1) / SESSION_EVENTS_PAGE) * SESSION_EVENTS_PAGE,
  );
  const next = page.offset + SESSION_EVENTS_PAGE;
  const more = next < page.total;
  return {
    // A page past the end (rows gone since the last read) steps back to the last one.
    earlier:
      page.offset === 0 ? null : Math.max(0, Math.min(page.offset - SESSION_EVENTS_PAGE, lastPage)),
    later: more ? next : null,
    latest: more ? lastPage : null,
  };
}
