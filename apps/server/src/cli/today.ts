/**
 * `today`: the usage and cost of the current UTC day (`/api/cost/summary`) and
 * the sessions active now (`/api/sessions`).
 *
 * Active is what the API can be asked for: a session whose own status is
 * `working` or `waiting`. They are two requests, and their counts are printed
 * side by side, never added.
 */
import {
  BASIS_LABEL,
  DEFAULT_PAGE_LIMIT,
  basisOfTokens,
  credentialTokensOf,
  type CostSummaryDto,
  type SessionListDto,
} from '@agenthropic/shared';
import { completenessNotes, completenessOf, readCostSummary, undatedNote } from './cost-summary';
import { readCommand } from './read-command';
import { readSessions, sessionsTable } from './sessions';
import { costCell, formatCount, table, tokensCell, usageLegend } from './terminal';

function usageText(summary: CostSummaryDto): string[] {
  const { totals, perModel, sessionCount, scope } = summary;
  const all = { model: 'all models', ...totals, credentialTokens: credentialTokensOf(summary) };
  const rows = [...perModel, all].map((row) => ({
    ...row,
    incomplete: false,
  }));
  if (sessionCount === 0) {
    return [
      'No usage recorded yet.',
      ...undatedNote(scope.undatedExcluded.tokens),
      ...completenessNotes(summary),
    ];
  }
  return [
    ...table(
      [
        { title: 'MODEL' },
        { title: 'TOKENS', align: 'right' },
        { title: 'COST', align: 'right' },
        { title: 'BASIS' },
      ],
      rows.map((row) => [
        row.model,
        tokensCell(row),
        costCell(row),
        BASIS_LABEL[basisOfTokens(row.credentialTokens)],
      ]),
    ),
    ...usageLegend(rows),
    `Sessions with usage today: ${formatCount(sessionCount)}.`,
    ...undatedNote(scope.undatedExcluded.tokens),
    ...completenessNotes(summary),
  ];
}

function activeText(working: SessionListDto, waiting: SessionListDto): string[] {
  const listed = [...working.sessions, ...waiting.sessions];
  const cut = [working, waiting].some(({ sessions, total }) => sessions.length < total);
  return [
    `Active now: ${formatCount(working.total)} working, ${formatCount(waiting.total)} waiting.`,
    ...sessionsTable(listed),
    ...(listed.length > 0 ? ['Tokens and cost are of the whole session, not of today.'] : []),
    ...(cut
      ? [`Only the ${DEFAULT_PAGE_LIMIT} latest of a status are listed; "sessions" lists the rest.`]
      : []),
  ];
}

export const TODAY_COMMAND = readCommand({
  name: 'today',
  summary: "show today's usage and cost, and the sessions active now",
  options: [],
  usage: [
    'usage: pnpm run cli today [--json]',
    '',
    'Today is the current UTC day, as everywhere in the cost figures.',
  ],
  async read(_values, context) {
    const day = new Date().toISOString().slice(0, 10);
    const summary = await readCostSummary(context, { from: day, to: day });
    const active = { sort: 'recent', limit: String(DEFAULT_PAGE_LIMIT) };
    const working = await readSessions(context, { ...active, status: 'working' });
    const waiting = await readSessions(context, { ...active, status: 'waiting' });
    const { scope, totals, perCredential, perModel, sessionCount } = summary;
    return {
      json: {
        usage: {
          scope,
          totals,
          perCredential,
          perModel,
          sessionCount,
          ...completenessOf(summary),
        },
        active: { working, waiting },
      },
      text: [`Today, ${day} (UTC)`, '', ...usageText(summary), '', ...activeText(working, waiting)],
    };
  },
});
