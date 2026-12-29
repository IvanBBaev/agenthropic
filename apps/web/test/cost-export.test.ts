/**
 * The cost page's CSV / JSON files (2026-12-22, src/views/cost/export.ts).
 *
 * What this suite pins, byte for byte:
 *  - RFC 4180: a header row, CRLF line ends (the last line too), a field
 *    holding a comma, quote, CR or LF quoted with its quotes doubled;
 *  - the formula-injection guard on TEXT cells only - a number is never
 *    prefixed, so a served negative stays a number;
 *  - numbers as machine-readable numbers: no `$`, no `k`, no exponent; `-0`
 *    is `0`; a non-finite figure is the word `unreadable`, never blank or 0;
 *  - null as an empty cell, with an explicit column wherever the page shows a
 *    qualifier for it;
 *  - the scope, and a slice's `top-N-of-M`, in the file name - and the
 *    per-project table's name carrying no project, as it is not narrowed by one;
 *  - the JSON file being the served summary, pretty-printed.
 */
import { describe, expect, it } from 'vitest';
import {
  BRANCH_COLUMNS,
  branchesCsv,
  CSV_MIME,
  csvCell,
  csvLabel,
  DAY_COLUMNS,
  fileNamePart,
  JSON_MIME,
  MODEL_COLUMNS,
  perBranchCsv,
  perDayCsv,
  perModelCsv,
  perProjectCsv,
  plainNumber,
  PROJECT_COLUMNS,
  scopePart,
  SESSION_COLUMNS,
  summaryJson,
  toCsv,
  topSessionsCsv,
  UNREADABLE_CELL,
} from '../src/views/cost/export';
import {
  branchBreakdown,
  branchCost,
  costScope,
  costSummary,
  credentialTokens,
  OVERSIZE_PARTIAL,
  projectCost,
  sessionCost,
  tokenSplit,
} from './fixtures';

/** The lines of a CSV document, without the CRLF that ends each. */
function lines(csv: string): string[] {
  expect(csv.endsWith('\r\n')).toBe(true);
  return csv.slice(0, -2).split('\r\n');
}

describe('plainNumber', () => {
  it('keeps the shortest round-trip spelling of an ordinary figure', () => {
    expect(plainNumber(0)).toBe('0');
    expect(plainNumber(12)).toBe('12');
    expect(plainNumber(0.0043)).toBe('0.0043');
    expect(plainNumber(1234.5678)).toBe('1234.5678');
    expect(plainNumber(0.30000000000000004)).toBe('0.30000000000000004');
  });

  it('writes -0 as 0', () => {
    expect(plainNumber(-0)).toBe('0');
  });

  it('writes an exponent out, on both ends of the scale', () => {
    expect(plainNumber(1e-7)).toBe('0.0000001');
    expect(plainNumber(1.5e-7)).toBe('0.00000015');
    expect(plainNumber(-2.5e-8)).toBe('-0.000000025');
    expect(plainNumber(1e21)).toBe('1000000000000000000000');
  });

  it('keeps the exponent below 1e-100 rather than rounding a non-zero figure to 0', () => {
    expect(plainNumber(5e-324)).toBe('5e-324');
    expect(plainNumber(-1e-101)).toBe('-1e-101');
  });

  it('writes a served negative as served', () => {
    expect(plainNumber(-0.5)).toBe('-0.5');
  });

  it('names a non-finite figure instead of writing it as a number or a blank', () => {
    expect(UNREADABLE_CELL).toBe('unreadable');
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(plainNumber(value)).toBe('unreadable');
    }
    // A field the guards did not catch arrives as a non-number at runtime.
    expect(plainNumber(undefined as unknown as number)).toBe('unreadable');
  });
});

describe('csvCell', () => {
  it('writes null as an empty cell and a boolean as true / false', () => {
    expect(csvCell(null)).toBe('');
    expect(csvCell(true)).toBe('true');
    expect(csvCell(false)).toBe('false');
  });

  it('passes plain text through', () => {
    expect(csvCell('main')).toBe('main');
    expect(csvCell('')).toBe('');
    expect(csvCell('a=b')).toBe('a=b');
  });

  it('quotes a field holding a comma, a quote, CR or LF, doubling the quotes', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell('two\r\nlines')).toBe('"two\r\nlines"');
  });

  it('prefixes a text cell a spreadsheet would run as a formula', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('-Users-ivan-agenthropic')).toBe("'-Users-ivan-agenthropic");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('\tx')).toBe("'\tx");
    // CR both leads (guarded) and forces quoting.
    expect(csvCell('\rx')).toBe('"\'\rx"');
  });

  it('guards first and quotes second, so the prefix is inside the quotes', () => {
    expect(csvCell('=HYPERLINK("http://example.test","x")')).toBe(
      '"\'=HYPERLINK(""http://example.test"",""x"")"',
    );
  });

  it('guards only the first character - leading space and an apostrophe pass through', () => {
    expect(csvCell(' =1')).toBe(' =1');
    expect(csvCell("'=1")).toBe("'=1");
  });

  it('never prefixes a number, so a negative stays a number', () => {
    expect(csvCell(-0.5)).toBe('-0.5');
    expect(csvCell(Number.NaN)).toBe('unreadable');
  });
});

describe('toCsv', () => {
  it('writes the header and one CRLF-ended line per row', () => {
    expect(
      toCsv(
        ['a', 'b'],
        [
          [1, 'x,y'],
          [null, true],
        ],
      ),
    ).toBe('a,b\r\n1,"x,y"\r\n,true\r\n');
  });

  it('writes the header alone for no rows', () => {
    expect(toCsv(['a'], [])).toBe('a\r\n');
  });
});

describe('file names', () => {
  it('keeps only [A-Za-z0-9._-] and trims separators off both ends', () => {
    expect(fileNamePart('feat/cost by branch')).toBe('feat-cost-by-branch');
    expect(fileNamePart('-Users-ivan-Development-agenthropic')).toBe(
      'Users-ivan-Development-agenthropic',
    );
    expect(fileNamePart('../../etc/passwd')).toBe('etc-passwd');
    expect(fileNamePart('a///b')).toBe('a-b');
    expect(fileNamePart('проект')).toBe('');
  });

  it('caps a part at 60 characters and trims what the cut leaves', () => {
    expect(fileNamePart('x'.repeat(80))).toBe('x'.repeat(60));
    expect(fileNamePart(`${'x'.repeat(59)}-tail`)).toBe('x'.repeat(59));
  });

  it('names the window, with an open end named as such', () => {
    expect(scopePart(costScope(), true)).toBe('all-time');
    expect(scopePart(costScope({ from: '2026-12-22', to: '2026-12-22' }), true)).toBe('2026-12-22');
    expect(scopePart(costScope({ from: '2026-12-01', to: '2026-12-22' }), true)).toBe(
      '2026-12-01_2026-12-22',
    );
    expect(scopePart(costScope({ from: '2026-12-01' }), true)).toBe('from-2026-12-01');
    expect(scopePart(costScope({ to: '2026-12-22' }), true)).toBe('to-2026-12-22');
  });

  it('adds the project only where the table is narrowed by it', () => {
    const scope = costScope({ from: '2026-12-01', to: '2026-12-22', project: 'my project' });
    expect(scopePart(scope, true)).toBe('2026-12-01_2026-12-22-my-project');
    expect(scopePart(scope, false)).toBe('2026-12-01_2026-12-22');
  });

  it('still names a chosen project whose slug sanitises to nothing', () => {
    expect(scopePart(costScope({ project: 'проект' }), true)).toBe('all-time-project');
  });
});

const SCOPED = costScope({ from: '2026-12-01', to: '2026-12-22', project: 'myproject' });

describe('top sessions CSV', () => {
  it('writes every column, with the badges and the unknown project as explicit cells', () => {
    const file = topSessionsCsv(
      costSummary({
        topSessions: [
          sessionCost({
            sessionId: 's-1',
            title: 'Fix, "quickly"',
            customTitle: 'Quick fix',
            tokens: 40_000,
            costUsd: 1.25,
            unpricedTokens: 300,
            partial: OVERSIZE_PARTIAL,
            usageRecordsDropped: 2,
          }),
          sessionCost({ sessionId: 's-2', title: null, projectSlug: null, costUsd: 0.0043 }),
          sessionCost({
            sessionId: 's-3',
            title: '=cmd',
            partial: { reason: 'main-transcript-oversize', skippedBytes: null },
          }),
        ],
      }),
    );
    expect(file.mimeType).toBe(CSV_MIME);
    expect(file.fileName).toBe('agenthropic-cost-sessions-all-time.csv');
    expect(file.rows).toBe(3);
    expect(file.sliceOf).toBeNull();
    expect(lines(file.content)).toEqual([
      SESSION_COLUMNS.join(','),
      's-1,"Fix, ""quickly""",Quick fix,agenthropic,true,40000,1.25,300,main-transcript-oversize,73400320,2,payment not recorded',
      's-2,,,,false,1000,0.0043,0,,,0,payment not recorded',
      "s-3,'=cmd,,agenthropic,true,1000,1,0,main-transcript-oversize,,0,payment not recorded",
    ]);
    expect(SESSION_COLUMNS).toEqual([
      'session_id',
      'title',
      'custom_title',
      'project_slug',
      'project_recorded',
      'tokens',
      'cost_usd',
      'unpriced_tokens',
      'partial',
      'partial_skipped_bytes',
      'usage_records_dropped',
      'cost_basis',
    ]);
  });

  it('names a slice in the file name, with the population it was cut from', () => {
    const file = topSessionsCsv(
      costSummary({ scope: SCOPED, topSessions: [sessionCost()], sessionCount: 51 }),
    );
    expect(file.fileName).toBe(
      'agenthropic-cost-sessions-top-1-of-51-2026-12-01_2026-12-22-myproject.csv',
    );
    expect(file.sliceOf).toBe(51);
    expect(csvLabel('sessions', file)).toBe('Download sessions CSV (top 1 of 51)');
  });

  it('writes an impossible figure as served, and an unreadable one as a word', () => {
    const file = topSessionsCsv(
      costSummary({
        topSessions: [sessionCost({ costUsd: -0.5, tokens: Number.NaN })],
      }),
    );
    expect(lines(file.content)[1]).toBe(
      'aaaaaaaa-1111-2222-3333-444444444444,,,agenthropic,true,unreadable,-0.5,0,,,0,payment not recorded',
    );
  });
});

describe('per project CSV', () => {
  it('lists every project and names the window only, never the selected project', () => {
    const file = perProjectCsv(
      costSummary({
        scope: SCOPED,
        perProject: [
          projectCost({ projectSlug: 'myproject', sessions: 2, costUsd: 3 }),
          projectCost({ projectSlug: '-Users-x-other', costUsd: 1 }),
          projectCost({ projectSlug: null, costUsd: 0.5, unpricedTokens: 10 }),
        ],
      }),
    );
    expect(file.fileName).toBe('agenthropic-cost-per-project-2026-12-01_2026-12-22.csv');
    expect(file.sliceOf).toBeNull();
    expect(lines(file.content)).toEqual([
      PROJECT_COLUMNS.join(','),
      'myproject,true,2,1000,3,0,1000,0,0,0,0,0,payment not recorded',
      "'-Users-x-other,true,1,1000,1,0,1000,0,0,0,0,0,payment not recorded",
      ',false,1,1000,0.5,10,1000,0,0,0,0,0,payment not recorded',
    ]);
    expect(csvLabel('per-project', file)).toBe('Download per-project CSV');
  });
});

describe('per branch CSV', () => {
  const ROWS = [
    branchCost({ gitBranch: 'feat/a,b', sessions: 3, tokens: 40_000, costUsd: 1 }),
    branchCost({ gitBranch: 'HEAD', costUsd: 0.25 }),
    branchCost({ projectSlug: null, gitBranch: null, costUsd: 0, unpricedTokens: 800 }),
    branchCost({ gitBranch: '-rf' }),
  ];

  it('writes "no branch recorded" and the unknown project as explicit columns', () => {
    const file = perBranchCsv(costSummary({ branches: branchBreakdown({ top: ROWS }) }));
    expect(file?.fileName).toBe('agenthropic-cost-per-branch-all-time.csv');
    expect(lines(file?.content ?? '')).toEqual([
      BRANCH_COLUMNS.join(','),
      'agenthropic,true,"feat/a,b",true,3,40000,1,0,payment not recorded',
      'agenthropic,true,HEAD,true,1,1000,0.25,0,payment not recorded',
      ',false,,false,1,1000,0,800,payment not recorded',
      "agenthropic,true,'-rf,true,1,1000,1,0,payment not recorded",
    ]);
  });

  it('names a slice by the population the server counted', () => {
    const file = branchesCsv(SCOPED, branchBreakdown({ top: ROWS.slice(0, 2), count: 14 }));
    expect(file.fileName).toBe(
      'agenthropic-cost-per-branch-top-2-of-14-2026-12-01_2026-12-22-myproject.csv',
    );
    expect(csvLabel('per-branch', file)).toBe('Download per-branch CSV (top 2 of 14)');
  });

  it('has no file at all for a withheld breakdown', () => {
    expect(perBranchCsv(costSummary({ branches: null }))).toBeNull();
  });
});

describe('per day CSV', () => {
  it('names a dated, an undated and an unreadable day in a column of their own', () => {
    const file = perDayCsv(
      costSummary({
        perDay: [
          { day: '2026-12-22', tokens: 100, costUsd: 0.5, unpricedTokens: 0 },
          { day: 'unknown', tokens: 20, costUsd: 0.01, unpricedTokens: 5 },
          { day: '2026-8-5', tokens: 1, costUsd: 1e-7, unpricedTokens: 0 },
          { day: '=bad', tokens: 1, costUsd: Number.POSITIVE_INFINITY, unpricedTokens: 0 },
        ],
      }),
    );
    expect(file.fileName).toBe('agenthropic-cost-per-day-all-time.csv');
    expect(lines(file.content)).toEqual([
      DAY_COLUMNS.join(','),
      '2026-12-22,utc-day,100,0.5,0,100,0,0,0,0,0,payment not recorded',
      ',undated,20,0.01,5,20,0,0,0,0,0,payment not recorded',
      '2026-8-5,unreadable,1,0.0000001,0,1,0,0,0,0,0,payment not recorded',
      "'=bad,unreadable,1,unreadable,0,1,0,0,0,0,0,payment not recorded",
    ]);
  });
});

describe('per model CSV', () => {
  it('writes each model with its tokens, dollars, split and cache-hit ratio', () => {
    const file = perModelCsv(
      costSummary({
        scope: costScope({ from: '2026-12-22', to: '2026-12-22' }),
        perModel: [
          {
            model: 'claude-opus-4-1',
            tokens: 5000,
            costUsd: 2.5,
            unpricedTokens: 0,
            tokenSplit: tokenSplit({
              input: 500,
              output: 1000,
              cacheRead: 2625,
              cacheWrite5m: 75,
              cacheWrite1h: 800,
            }),
            cacheHitRatio: 0.65625,
          },
          {
            model: 'claude-haiku-4',
            tokens: 7,
            costUsd: 1,
            unpricedTokens: 0,
            tokenSplit: tokenSplit({ output: 7 }),
            cacheHitRatio: null,
          },
          { model: '', tokens: 10, costUsd: 0, unpricedTokens: 10 },
        ],
      }),
    );
    expect(file.fileName).toBe('agenthropic-cost-per-model-2026-12-22.csv');
    expect(lines(file.content)).toEqual([
      MODEL_COLUMNS.join(','),
      'claude-opus-4-1,5000,2.5,0,500,1000,75,800,2625,0.65625,payment not recorded',
      // No prompt tokens: the ratio is an empty cell, not a zero.
      'claude-haiku-4,7,1,0,0,7,0,0,0,,payment not recorded',
      ',10,0,10,10,0,0,0,0,0,payment not recorded',
    ]);
  });
});

describe('cost_basis', () => {
  const COLUMNS = [SESSION_COLUMNS, PROJECT_COLUMNS, BRANCH_COLUMNS, DAY_COLUMNS, MODEL_COLUMNS];

  it('is the last column of every file, so the columns before it keep their places', () => {
    for (const columns of COLUMNS) {
      expect(columns.at(-1)).toBe('cost_basis');
      expect(columns.filter((column) => column === 'cost_basis')).toHaveLength(1);
    }
  });

  it('says what a session row was paid with, from the kind its transcript records', () => {
    const file = topSessionsCsv(
      costSummary({
        topSessions: [
          sessionCost({ credentialKind: 'api_key' }),
          sessionCost({ credentialKind: 'subscription_login' }),
          sessionCost({ credentialKind: 'not_recorded' }),
        ],
      }),
    );
    const [, apiKey, login, unknown] = lines(file.content);
    expect(apiKey).toMatch(/,API bill$/);
    expect(login).toMatch(/,API-equivalent$/);
    expect(unknown).toMatch(/,payment not recorded$/);
  });

  it('calls a sum a bill only when every token came from an API key', () => {
    const file = perProjectCsv(
      costSummary({
        perProject: [
          projectCost({ credentialTokens: credentialTokens({ apiKey: 1000 }) }),
          projectCost({ credentialTokens: credentialTokens({ subscriptionLogin: 1000 }) }),
          projectCost({ credentialTokens: credentialTokens({ apiKey: 999, notRecorded: 1 }) }),
          projectCost({ tokens: 0, costUsd: 0, credentialTokens: credentialTokens() }),
        ],
      }),
    );
    const [, bill, equivalent, mixed, none] = lines(file.content);
    expect(bill).toMatch(/,API bill$/);
    expect(equivalent).toMatch(/,API-equivalent$/);
    // The label with a comma in it is one quoted cell.
    expect(mixed).toMatch(/,"mixed, not a bill"$/);
    // No tokens: there is no payment to name, so the cell stays empty.
    expect(none).toMatch(/,$/);
  });
});

describe('summary JSON', () => {
  it('is the served summary, pretty-printed, named by its scope', () => {
    const summary = costSummary({
      scope: SCOPED,
      totals: { tokens: 49_000, costUsd: 1.25, unpricedTokens: 3 },
      topSessions: [sessionCost({ title: '=x' })],
      sessionCount: 9,
      branches: null,
    });
    const file = summaryJson(summary);
    expect(file.mimeType).toBe(JSON_MIME);
    expect(file.fileName).toBe('agenthropic-cost-summary-2026-12-01_2026-12-22-myproject.json');
    expect(file.content).toBe(`${JSON.stringify(summary, null, 2)}\n`);
    expect(JSON.parse(file.content)).toEqual(summary);
    // Text is data in JSON: nothing is prefixed there.
    expect(file.content).toContain('"title": "=x"');
    expect(file.content.split('\n')[1]).toBe('  "scope": {');
  });
});
