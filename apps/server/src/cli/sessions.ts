/**
 * `sessions`: the sessions list of `/api/sessions`, with the filters and the
 * orders that route serves.
 */
import {
  BASIS_LABEL,
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE_LIMIT,
  MAX_PAGE_OFFSET,
  SESSION_SORT_KEYS,
  SessionListResponseSchema,
  SessionStatusCountsSchema,
  basisOfKind,
  type SessionListDto,
  type SessionSummaryDto,
} from '@agenthropic/shared';
import { sessionName } from '../api/session-name';
import {
  oneOf,
  queryOf,
  readApi,
  readCommand,
  scopeOf,
  shortText,
  wholeNumber,
} from './read-command';
import type { CliContext } from './run';
import {
  costCell,
  formatCount,
  table,
  tokensCell,
  usageLegend,
  type Column,
  type Usage,
} from './terminal';

const STATUSES = Object.keys(SessionStatusCountsSchema.properties);

const COLUMNS: readonly Column[] = [
  { title: 'SESSION' },
  { title: 'STATUS' },
  { title: 'LAST ACTIVITY' },
  { title: 'AGENTS', align: 'right' },
  { title: 'TOKENS', align: 'right' },
  { title: 'COST', align: 'right' },
  { title: 'BASIS' },
  { title: 'PROJECT' },
  { title: 'TITLE' },
];

function usageOf(session: SessionSummaryDto): Usage {
  return {
    tokens: session.totalTokens,
    costUsd: session.totalCostUsd,
    unpricedTokens: session.unpricedTokens,
    incomplete: session.partial !== null || session.usageRecordsDropped > 0,
  };
}

/** The sessions as a table with its legend, or nothing when there are none. */
export function sessionsTable(sessions: readonly SessionSummaryDto[]): string[] {
  if (sessions.length === 0) {
    return [];
  }
  const rows = sessions.map((session) => {
    const usage = usageOf(session);
    return [
      session.id,
      session.status,
      session.lastActivityAt,
      formatCount(session.agentCount),
      tokensCell(usage),
      costCell(usage),
      BASIS_LABEL[basisOfKind(session.credentialKind)],
      session.projectSlug,
      sessionName(session),
    ];
  });
  return [...table(COLUMNS, rows), ...usageLegend(sessions.map(usageOf))];
}

export function readSessions(
  context: CliContext,
  parameters: Record<string, string | undefined>,
): Promise<SessionListDto> {
  return readApi(context, '/api/sessions', queryOf(parameters), SessionListResponseSchema);
}

function sessionsText({ sessions, total, offset }: SessionListDto): string[] {
  if (total === 0) {
    return ['No session matches.'];
  }
  if (sessions.length === 0) {
    return [`No session at this offset; ${formatCount(total)} match.`];
  }
  const range = `${formatCount(offset + 1)} to ${formatCount(offset + sessions.length)}`;
  return [...sessionsTable(sessions), '', `Sessions ${range} of ${formatCount(total)}.`];
}

export const SESSIONS_COMMAND = readCommand({
  name: 'sessions',
  summary: 'list the sessions, filtered and sorted',
  options: ['status', 'search', 'project', 'from', 'to', 'sort', 'limit', 'offset'],
  usage: [
    'usage: pnpm run cli sessions [options]',
    '',
    'options:',
    `  --status <status>   one of: ${STATUSES.join(', ')}`,
    '  --search <text>     part of a session id, a title, an agent name or a project',
    '  --project <slug>    one project, by its exact slug',
    '  --from <day>        last active on this UTC day or later (YYYY-MM-DD)',
    '  --to <day>          last active on this UTC day or earlier',
    `  --sort <key>        one of: ${SESSION_SORT_KEYS.join(', ')} (default recent)`,
    `  --limit <n>         1 to ${MAX_PAGE_LIMIT} (default ${DEFAULT_PAGE_LIMIT})`,
    '  --offset <n>        skip this many (default 0)',
    '  --json              print the served payload',
  ],
  async read(values, context) {
    const list = await readSessions(context, {
      status: oneOf(values, 'status', STATUSES),
      q: shortText(values, 'search'),
      ...scopeOf(values),
      sort: oneOf(values, 'sort', SESSION_SORT_KEYS),
      limit: wholeNumber(values, 'limit', {
        min: 1,
        max: MAX_PAGE_LIMIT,
        fallback: DEFAULT_PAGE_LIMIT,
      }),
      offset: wholeNumber(values, 'offset', { min: 0, max: MAX_PAGE_OFFSET, fallback: 0 }),
    });
    return { json: list, text: sessionsText(list) };
  },
});
