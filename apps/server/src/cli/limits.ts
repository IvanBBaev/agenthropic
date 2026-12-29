/**
 * `limits`: the usage windows open now (`/api/limits/windows`) and the limits
 * that were reached (`/api/limits/hits`), with an exit code a script can test.
 *
 * WHAT THE EXIT CODE SAYS. 3 means that a limit is recorded as reached and its
 * reset time is still ahead. 0 means only that no such record exists: Claude
 * Code records neither the size of a limit nor what is left of it, and a
 * refusal without a reset time cannot be placed, so 0 is never "there is room".
 */
import {
  LimitHitsSchema,
  LimitWindowsSchema,
  type LimitHitsDto,
  type LimitWindowsDto,
} from '@agenthropic/shared';
import { MAX_LIMIT_HIT_ROWS } from '../limits';
import { queryOf, readApi, readCommand } from './read-command';
import { formatCount, plainText, table } from './terminal';

/** An answer was printed, and it says that a limit is in force. */
export const LIMIT_IN_FORCE_EXIT_CODE = 3;

/** The hits the text lists; `--json` has every one that was served. */
const LISTED_HITS = 5;

interface LimitInForce {
  /** A refused request, or a `/usage` answer of 100 percent or more. */
  readonly source: 'refusal' | 'usage_command';
  readonly window: string | null;
  readonly scopeModel: string | null;
  readonly resetsAt: string;
}

/** Judged at the server's `at`, so the clock of this shell plays no part. */
function limitsInForce(windows: LimitWindowsDto, { hits }: LimitHitsDto): LimitInForce[] {
  const now = Date.parse(windows.at);
  const ahead = (resetsAt: string | null): resetsAt is string =>
    resetsAt !== null && Date.parse(resetsAt) > now;
  const inForce: LimitInForce[] = [];
  for (const { window, resetsAt } of hits) {
    if (ahead(resetsAt)) {
      inForce.push({ source: 'refusal', window, scopeModel: null, resetsAt });
    }
  }
  for (const { kind, scopeModel, percent, resetsAt } of windows.snapshot?.limits ?? []) {
    if (percent >= 100 && ahead(resetsAt)) {
      inForce.push({ source: 'usage_command', window: kind, scopeModel, resetsAt });
    }
  }
  return inForce;
}

function inForceText(inForce: readonly LimitInForce[]): string[] {
  if (inForce.length === 0) {
    return ['No recorded limit is in force. What is left of a limit is not recorded.'];
  }
  return inForce.map(({ source, window, scopeModel, resetsAt }) => {
    const name = `${window ?? 'unnamed window'}${scopeModel === null ? '' : ` (${scopeModel})`}`;
    const why = source === 'refusal' ? 'a request was refused' : '/usage said 100% or more';
    return plainText(`In force: ${name}, until ${resetsAt}; ${why}.`);
  });
}

function windowsText({ windows, untimedUsage }: LimitWindowsDto): string[] {
  const count = (value: number | undefined): string | null =>
    value === undefined ? null : formatCount(value);
  return [
    ...table(
      [
        { title: 'WINDOW' },
        { title: 'STATE' },
        { title: 'STARTED' },
        { title: 'RESETS' },
        { title: 'REQUESTS', align: 'right' },
        { title: 'INPUT', align: 'right' },
        { title: 'CACHE WRITE', align: 'right' },
        { title: 'OUTPUT', align: 'right' },
        { title: 'CACHE READ', align: 'right' },
      ],
      windows.map(({ window, state, startsAt, resetsAt, usage }) => [
        window,
        state,
        startsAt,
        resetsAt,
        count(usage?.requests),
        count(usage?.tokens.input),
        count(usage?.tokens.cacheWrite),
        count(usage?.tokens.output),
        count(usage?.tokens.cacheRead),
      ]),
    ),
    'Requests and tokens are the ones recorded on this machine.',
    ...(windows.some(({ state }) => state === 'estimated')
      ? ['estimated: worked out from the last known reset time and the usage since']
      : []),
    ...(untimedUsage ? ['Some usage has no recorded time and is in no window.'] : []),
  ];
}

function snapshotText({ snapshot }: LimitWindowsDto): string[] {
  if (snapshot === null) {
    return ['No /usage answer is recorded.'];
  }
  return [
    plainText(`Last /usage answer, ${snapshot.at}; the percentages are of that time:`),
    ...table(
      [
        { title: 'LIMIT' },
        { title: 'MODEL' },
        { title: 'USED', align: 'right' },
        { title: 'RESETS' },
      ],
      snapshot.limits.map(({ kind, scopeModel, percent, resetsAt }) => [
        kind,
        scopeModel,
        `${percent}%`,
        resetsAt,
      ]),
    ),
  ];
}

function hitsText({ hits, hitCount, withoutReset }: LimitHitsDto): string[] {
  const listed = hits.slice(0, LISTED_HITS);
  return [
    ...(listed.length === 0
      ? ['No limit with a reset time was reached.']
      : [
          `Limits reached: ${formatCount(hitCount)}, the latest ${formatCount(listed.length)} listed.`,
          ...table(
            [
              { title: 'WINDOW' },
              { title: 'FIRST REFUSAL' },
              { title: 'RESETS' },
              { title: 'REFUSED', align: 'right' },
              { title: 'SESSIONS', align: 'right' },
              { title: 'AGENTS', align: 'right' },
            ],
            listed.map(({ window, firstAt, resetsAt, refusals, sessions, agents }) => [
              window,
              firstAt,
              resetsAt,
              formatCount(refusals),
              formatCount(sessions),
              formatCount(agents),
            ]),
          ),
        ]),
    ...(withoutReset.refusals > 0
      ? [
          plainText(
            `Refused with no recorded reset time: ${formatCount(withoutReset.refusals)}, ` +
              `the last at ${withoutReset.lastAt ?? 'an unknown time'}. ` +
              'Whether such a limit is still in force is not known.',
          ),
        ]
      : []),
  ];
}

export const LIMITS_COMMAND = readCommand({
  name: 'limits',
  summary: 'show the usage windows and the limits reached; exits 3 while one is in force',
  options: [],
  usage: [
    'usage: pnpm run cli limits [options]',
    '',
    'options:',
    '  --json              print the served payloads',
    '',
    'exit codes:',
    '  0                   no recorded limit is in force',
    '  1                   there is no answer',
    '  2                   the command line was not understood',
    `  ${LIMIT_IN_FORCE_EXIT_CODE}                   a recorded limit is in force`,
  ],
  async read(_values, context) {
    const windows = await readApi(context, '/api/limits/windows', queryOf({}), LimitWindowsSchema);
    // Every hit the route serves, not only the listed ones: a weekly limit can
    // be in force while later five-hour ones have come and gone.
    const hits = await readApi(
      context,
      '/api/limits/hits',
      queryOf({ limit: String(MAX_LIMIT_HIT_ROWS) }),
      LimitHitsSchema,
    );
    const inForce = limitsInForce(windows, hits);
    const failedReads = hits.coverage?.sessionsExcluded ?? 0;
    return {
      exitCode: inForce.length > 0 ? LIMIT_IN_FORCE_EXIT_CODE : 0,
      json: { inForce, windows, hits },
      text: [
        plainText(`Limits at ${windows.at}`),
        ...inForceText(inForce),
        '',
        ...windowsText(windows),
        '',
        ...snapshotText(windows),
        '',
        ...hitsText(hits),
        ...(failedReads > 0
          ? [
              `Usage and limits can be missing: sessions whose last read failed: ${formatCount(failedReads)}.`,
            ]
          : []),
      ],
    };
  },
});
