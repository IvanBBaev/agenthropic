/**
 * `top`: the agents with the most tokens (`/api/cost/top-agents`) or the
 * sessions with the highest cost (`/api/cost/summary`). Each route has its own
 * order and serves no other, so the text says which one it is.
 */
import {
  BASIS_LABEL,
  DEFAULT_TOP_AGENTS,
  MAX_COST_TOP_N,
  MAX_TOP_AGENTS,
  TopAgentsSchema,
  basisOfKind,
  type CostSummaryDto,
  type TopAgentsDto,
} from '@agenthropic/shared';
import { sessionName } from '../api/session-name';
import { completenessNotes, completenessOf, readCostSummary, undatedNote } from './cost-summary';
import { queryOf, readApi, readCommand, scopeOf, wholeNumber } from './read-command';
import { costCell, formatCount, table, tokensCell, usageLegend } from './terminal';

function agentsText({ entries, rankedCount, scope }: TopAgentsDto): string[] {
  const undated = undatedNote(scope.undatedExcluded.tokens);
  if (entries.length === 0) {
    return ['No agent has usage in this scope.', ...undated];
  }
  const rows = entries.map((agent) => ({
    ...agent,
    tokens: agent.totalTokens,
    incomplete: false,
  }));
  return [
    ...table(
      [
        { title: 'TOKENS', align: 'right' },
        { title: 'COST', align: 'right' },
        { title: 'BASIS' },
        { title: 'STATUS' },
        { title: 'TYPE' },
        { title: 'AGENT' },
        { title: 'SESSION' },
        { title: 'MODELS' },
        { title: 'DESCRIPTION' },
      ],
      rows.map((row) => [
        tokensCell(row),
        costCell(row),
        BASIS_LABEL[basisOfKind(row.credentialKind)],
        row.status,
        row.subagentType ?? row.type,
        row.id,
        row.sessionId,
        row.models.length > 0 ? row.models.join(',') : null,
        row.description,
      ]),
    ),
    ...usageLegend(rows),
    '',
    `Top ${formatCount(entries.length)} of ${formatCount(rankedCount)} agents, most tokens first.`,
    ...undated,
  ];
}

function sessionsText(summary: CostSummaryDto): string[] {
  const { topSessions, sessionCount, scope } = summary;
  const notes = [...undatedNote(scope.undatedExcluded.tokens), ...completenessNotes(summary)];
  if (topSessions.length === 0) {
    return ['No session has usage in this scope.', ...notes];
  }
  const rows = topSessions.map((session) => ({
    ...session,
    incomplete: session.partial !== null || session.usageRecordsDropped > 0,
  }));
  return [
    ...table(
      [
        { title: 'COST', align: 'right' },
        { title: 'BASIS' },
        { title: 'TOKENS', align: 'right' },
        { title: 'SESSION' },
        { title: 'PROJECT' },
        { title: 'TITLE' },
      ],
      rows.map((row) => [
        costCell(row),
        BASIS_LABEL[basisOfKind(row.credentialKind)],
        tokensCell(row),
        row.sessionId,
        row.projectSlug,
        sessionName(row),
      ]),
    ),
    ...usageLegend(rows),
    '',
    `Top ${formatCount(rows.length)} of ${formatCount(sessionCount)} sessions, highest cost first.`,
    ...notes,
  ];
}

export const TOP_COMMAND = readCommand({
  name: 'top',
  summary: 'show the top agents by tokens, or the top sessions by cost',
  options: ['from', 'to', 'project', 'limit'],
  views: ['agents', 'sessions'],
  usage: [
    'usage: pnpm run cli top [agents|sessions] [options]',
    '',
    '  agents              the agents with the most tokens (the default)',
    '  sessions            the sessions with the highest cost',
    '',
    'options:',
    '  --from <day>        usage of this UTC day or later (YYYY-MM-DD)',
    '  --to <day>          usage of this UTC day or earlier',
    '  --project <slug>    one project, by its exact slug',
    `  --limit <n>         1 to ${MAX_TOP_AGENTS} agents or ${MAX_COST_TOP_N} sessions (default ${DEFAULT_TOP_AGENTS})`,
    '  --json              print the served payload',
  ],
  async read(values, context, view) {
    const agents = view === 'agents';
    const parameters = {
      ...scopeOf(values),
      topN: wholeNumber(values, 'limit', {
        min: 1,
        max: agents ? MAX_TOP_AGENTS : MAX_COST_TOP_N,
        fallback: DEFAULT_TOP_AGENTS,
      }),
    };
    if (agents) {
      const top = await readApi(
        context,
        '/api/cost/top-agents',
        queryOf(parameters),
        TopAgentsSchema,
      );
      return { json: top, text: agentsText(top) };
    }
    const summary = await readCostSummary(context, parameters);
    const { scope, topSessions, sessionCount, hasMore } = summary;
    return {
      json: { scope, topSessions, sessionCount, hasMore, ...completenessOf(summary) },
      text: sessionsText(summary),
    };
  },
});
