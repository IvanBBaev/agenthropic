/**
 * QA-7 smoke (docs/analysis/role-reviews-2026-10-29/05-qa.md): the real
 * server on the synthetic fixture corpus, the built SPA, a real browser.
 *
 * jsdom tests prove the components; the P0 proofs prove the server. Neither
 * proves that the shipped bundle boots under the server's CSP, signs in, routes
 * and draws the numbers it was handed. These two tests do, end to end:
 *
 * - every route of the router renders a known session, a dollar figure, a DAG
 *   edge or a health fact (the five views plus the session detail route
 *   `#/sessions/<id>`);
 * - one SSE update arrives over the wire AND changes the page without a
 *   reload: a new session is written to the corpus mid-test, an observing
 *   EventSource opened in the page receives its `session-ingested` frame, and
 *   the Live board - refreshed only by the app's own stream - grows a card;
 * - the filters, sorts and panels of 2026-12-26 answer on the same corpus. The
 *   fixtures hold no hook event, no recorded cost and no open question, so
 *   those panels are held to their empty states;
 * - the Limits page, the agent drawer (from the session tree and from the DAG),
 *   the token split of the Cost tables and the transcript retention on the
 *   System page answer too;
 * - the console stays clean (no CSP violation, no uncaught error).
 *
 * Figures are fixture facts at the 1 USD/Mtok synthetic price seeded by
 * serve-fixtures.ts: `depth-2-sync` writes 1,675 tokens, i.e. $0.001675.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { getFixture } from '@agenthropic/test-fixtures';
import { E2E_SLUG, corpusRoot, requireEnv } from './env';

/** The known session: the `depth-2-sync` fixture's main transcript stem. */
function knownSessionId(): string {
  const main = getFixture('depth-2-sync').files.find((f) => !f.relativePath.includes('/'));
  if (main === undefined) throw new Error('depth-2-sync ships no main transcript');
  return main.relativePath.slice(0, -'.jsonl'.length);
}

const KNOWN_SESSION = knownSessionId();
const KNOWN_SHORT = `${KNOWN_SESSION.slice(0, 8)}…`;
const KNOWN_COST = '$0.0017';
/** Its depth-1 agent, between the main agent and the grandchild. */
const KNOWN_CHILD = 'd1d1a001';

/** The git branch the fresh session's transcript lines name. */
const FRESH_BRANCH = 'e2e/cost-by-branch';

/** A brand-new synthetic session, written while the page is open. */
function writeFreshSession(sessionId: string): void {
  const now = new Date().toISOString();
  const lines = [
    {
      parentUuid: null,
      isSidechain: false,
      userType: 'external',
      cwd: '/home/synthetic/project',
      gitBranch: FRESH_BRANCH,
      sessionId,
      version: '2.0.0',
      type: 'user',
      message: { role: 'user', content: 'Synthetic QA-7 prompt: say hello.' },
      uuid: randomUUID(),
      timestamp: now,
    },
    {
      parentUuid: null,
      isSidechain: false,
      gitBranch: FRESH_BRANCH,
      sessionId,
      type: 'assistant',
      message: {
        id: `msg_synth_qa7_${sessionId.slice(0, 8)}`,
        type: 'message',
        role: 'assistant',
        model: 'synthetic-model-a',
        content: [{ type: 'text', text: 'Synthetic QA-7 reply: hello.' }],
        // 50,000 tokens at 1 USD/Mtok: $0.05.
        usage: {
          input_tokens: 20_000,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 0,
          output_tokens: 30_000,
        },
      },
      requestId: `req_synth_qa7_${sessionId.slice(0, 8)}`,
      uuid: randomUUID(),
      timestamp: now,
    },
    // One failed API attempt (2026-12-22), in the shape Claude Code writes it.
    // It carries no usage, so the session's $0.05 is untouched.
    {
      parentUuid: null,
      isSidechain: false,
      gitBranch: FRESH_BRANCH,
      sessionId,
      type: 'system',
      subtype: 'api_error',
      level: 'error',
      error: {
        message: 'Synthetic API error text.',
        formatted: 'Synthetic API error text.',
        status: 529,
        connection: null,
        isNetworkDown: false,
        noResponse: null,
        rateLimits: null,
      },
      retryInMs: 1500,
      retryAttempt: 1,
      maxRetries: 10,
      source: 'request_retry',
      uuid: randomUUID(),
      timestamp: now,
    },
  ];
  const dir = join(corpusRoot(), E2E_SLUG);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `${sessionId}.jsonl`),
    lines.map((l) => JSON.stringify(l)).join('\n') + '\n',
  );
}

async function signIn(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Dashboard token').fill(requireEnv('E2E_TOKEN'));
  await page.getByLabel('Dashboard token').press('Enter');
  await expect(page.getByTestId('connection-chip')).toContainText('live');
}

async function openRoute(page: Page, route: string): Promise<void> {
  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, `#/${route}`);
}

/** Collects every console error, warning and uncaught error of the page. */
function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      problems.push(`${message.type()}: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  return problems;
}

test('five routes render fixture facts and one SSE update reaches the page', async ({ page }) => {
  const consoleProblems = watchConsole(page);

  await signIn(page);

  // 1. Live: the known session's card with its dollar figure.
  await openRoute(page, 'live');
  const board = page.getByRole('region', { name: 'live status board' });
  await expect(board).toContainText(KNOWN_SHORT);
  await expect(board).toContainText(KNOWN_COST);

  // 2. Sessions: the known session in the list, with its dollar figure.
  await openRoute(page, 'sessions');
  const list = page.getByRole('list', { name: 'session list' });
  await expect(list).toContainText(KNOWN_SHORT);
  await expect(list).toContainText(KNOWN_COST);

  // 3. Session detail: the known session's agent tree draws its edges
  //    (depth-2-sync: main -> child -> grandchild).
  await openRoute(page, `sessions/${KNOWN_SESSION}`);
  const tree = page.getByRole('img', { name: `agent tree for session ${KNOWN_SESSION}` });
  await expect(tree.locator('line')).toHaveCount(2);

  // 3b. Throughput (2026-12-22): the same session's panel draws its one minute
  //     (depth-2-sync: all three agents consume in 2026-04-02 00:00 UTC; fresh
  //     input is 30 + 220 + 10 = 260 tokens).
  const throughput = page.getByRole('img', {
    name: `token throughput for session ${KNOWN_SESSION}`,
  });
  await expect(throughput.locator('rect')).toHaveCount(3);
  await expect(page.getByTestId('throughput-peak-fresh')).toContainText('260');
  await expect(page.getByTestId('throughput-peak-agents')).toContainText('3');

  // 3c. Tools (2026-12-23): the main agent and its child each made one `Agent`
  //     call that the synthetic transcripts never answer.
  await expect(page.getByTestId('session-tools-summary')).toContainText(
    '2 calls to 1 tool by 2 agents, 0 flagged errors, 2 calls with no result recorded.',
  );
  await expect(page.getByTestId('session-tools').getByRole('table')).toHaveCount(2);

  // 3d. A tree wider than the window scrolls in its own box (2026-12-24). A
  //     session with hundreds of agents draws one tens of thousands of pixels
  //     wide; the fixture tree is small, so its drawing is widened here.
  await tree.evaluate((svg) => svg.setAttribute('width', '20000'));
  expect((await tree.boundingBox())?.width).toBeCloseTo(20_000, 0);
  const desktop = page.viewportSize() ?? { width: 1280, height: 720 };
  for (const width of [desktop.width, 820]) {
    await page.setViewportSize({ width, height: desktop.height });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      `page overflow at ${String(width)} px`,
    ).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize(desktop);

  // 4. DAG: edges are drawn, exactly as many as the summary announces.
  await openRoute(page, 'dag');
  const dag = page.getByRole('img', { name: 'global orchestration dag' });
  const summary = page.getByRole('region', { name: 'global dag' }).getByText(/\d+ edges\./);
  await expect(summary).toBeVisible();
  const announced = Number(/(\d+) edges\./.exec(await summary.innerText())?.[1]);
  expect(announced).toBeGreaterThan(0);
  await expect(dag.locator('line')).toHaveCount(announced);

  // 4b. Zoom, pan and fold (2026-12-22). jsdom lays nothing out, so the box
  //     that scrolls, the wheel and the pointer's own path are only real here.
  const dagRegion = page.getByRole('region', { name: 'global dag' });
  const viewport = dagRegion.getByRole('group', { name: 'global dag viewport' });
  const zoomLevel = dagRegion.getByTestId('dag-zoom-level');
  const agentsDrawn = await dag.locator('g').count();
  const fullWidth = Number(await dag.getAttribute('width'));
  await expect(zoomLevel).toHaveText('100%');

  //     The buttons: the same picture, drawn larger.
  await dagRegion.getByRole('button', { name: 'Zoom in' }).click();
  await expect(zoomLevel).toHaveText('125%');
  expect((await dag.boundingBox())?.width).toBeCloseTo(Math.round(fullWidth * 1.25), 0);

  //     Ctrl + wheel zooms the picture. (That it also stops the browser
  //     zooming the page is pinned in the jsdom suite, on `preventDefault`.)
  await viewport.hover();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -300);
  await page.keyboard.up('Control');
  await expect(zoomLevel).not.toHaveText('125%');

  //     Dragging pans, once the picture is larger than its box - and a drag
  //     that starts on an agent does not fold it.
  await dagRegion.getByRole('button', { name: 'Actual size' }).click();
  while (
    (await viewport.evaluate((el) => el.scrollWidth <= el.clientWidth)) &&
    (await dagRegion.getByRole('button', { name: 'Zoom in' }).isEnabled())
  ) {
    await dagRegion.getByRole('button', { name: 'Zoom in' }).click();
  }
  expect(await viewport.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  const firstFoldable = dag.locator('g[data-fold="open"]').first();
  const grip = (await firstFoldable.locator('circle').first().boundingBox())!;
  const viewportBox = (await viewport.boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(viewportBox.x + 5, grip.y + grip.height / 2, { steps: 6 });
  await page.mouse.up();
  expect(await viewport.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await expect(dag.locator('g')).toHaveCount(agentsDrawn);

  //     Fit width: the picture is no wider than the box that shows it.
  await dagRegion.getByRole('button', { name: 'Fit width' }).click();
  expect(Number(await dag.getAttribute('width'))).toBeLessThanOrEqual(
    await viewport.evaluate((el) => el.clientWidth),
  );
  await dagRegion.getByRole('button', { name: 'Actual size' }).click();

  //     Fold all: fewer agents drawn, and the note accounts for every one
  //     that is not.
  await dagRegion.getByRole('button', { name: 'Fold all', exact: true }).click();
  const foldNote = dagRegion.getByTestId('dag-fold-note');
  await expect(foldNote).toContainText('folded away and not drawn');
  const [, hiddenText, totalText] = /^(\d+) of the (\d+) agents/.exec(await foldNote.innerText())!;
  expect(Number(totalText)).toBe(agentsDrawn);
  await expect(dag.locator('g')).toHaveCount(agentsDrawn - Number(hiddenText));

  //     A real click on a folded agent in the picture opens one step.
  const beforeUnfold = await dag.locator('g').count();
  await dag.locator('g[data-fold="folded"]').first().click();
  expect(await dag.locator('g').count()).toBeGreaterThan(beforeUnfold);

  //     Unfold all: the whole read is drawn again, edge for edge.
  await dagRegion.getByRole('button', { name: 'Unfold all' }).click();
  await expect(foldNote).toHaveCount(0);
  await expect(dag.locator('g')).toHaveCount(agentsDrawn);
  await expect(dag.locator('line')).toHaveCount(announced);

  // 5. Cost: an all-time dollar figure in the summary.
  await openRoute(page, 'cost');
  const cost = page.getByRole('region', { name: 'cost summary' }).first();
  await expect(cost).toContainText(/Total cost/i);
  await expect(cost).toContainText(/\$\d+\.\d{2}/);

  // 5b. The cost scope through the real route and the real query string:
  //     narrow to the fixture project from the per-project table, then to
  //     today's UTC day from the form, then clear. The scope line is written
  //     from what the server echoes, so it proves the round trip.
  const scopeForm = cost.getByRole('form', { name: 'cost scope' });
  const scopeLine = cost.getByTestId('cost-scope');
  await expect(scopeLine).toHaveCount(0);
  await cost
    .getByRole('table', { name: 'cost per project' })
    .getByRole('button', { name: 'Show only this' })
    .click();
  await expect(scopeLine).toContainText(`Scope: all time · ${E2E_SLUG}.`);
  //     The delegation savings and the agent burners follow the scope through
  //     their own reads and echoes.
  await expect(cost.getByTestId('aggregate-savings-in-scope')).toHaveText(
    `Scope: all time · ${E2E_SLUG}.`,
  );
  await expect(cost.getByTestId('burners-window')).toContainText(`Scope: all time · ${E2E_SLUG}.`);
  await scopeForm.getByLabel('Period').selectOption('today');
  await scopeForm.getByRole('button', { name: 'Apply' }).click();
  await expect(scopeLine).toContainText(/Scope: on \d{4}-\d{2}-\d{2} UTC · /);
  await scopeForm.getByRole('button', { name: 'Clear scope' }).click();
  await expect(scopeLine).toHaveCount(0);
  await expect(cost).toContainText(/\$\d+\.\d{2}/);

  // 5c. Cost by git branch. The fixture transcripts name no branch, so the
  //     whole corpus is one row, and it says so instead of showing a blank.
  const perBranch = cost.getByRole('table', { name: 'cost per branch' });
  await expect(perBranch.getByRole('row')).toHaveCount(2);
  await expect(perBranch).toContainText('no branch recorded');
  await expect(cost.getByTestId('perbranch-withheld')).toHaveCount(0);

  // 5d. Downloads, built in the page from the summary on screen: the per-branch
  //     CSV (its one row, the project slug behind the formula guard) and the
  //     summary JSON. Neither carries the token.
  const [csvDownload] = await Promise.all([
    page.waitForEvent('download'),
    cost.getByTestId('export-per-branch').click(),
  ]);
  expect(csvDownload.suggestedFilename()).toBe('agenthropic-cost-per-branch-all-time.csv');
  const csvText = await readFile(await csvDownload.path(), 'utf8');
  const csvLines = csvText.split('\r\n');
  expect(csvLines[0]).toBe(
    'project_slug,project_recorded,git_branch,branch_recorded,sessions,tokens,cost_usd,unpriced_tokens',
  );
  expect(csvLines[1]).toMatch(new RegExp(`^'${E2E_SLUG},true,,false,\\d+,\\d+,[0-9.]+,\\d+$`));
  expect(csvLines.slice(2)).toEqual(['']);
  const [jsonDownload] = await Promise.all([
    page.waitForEvent('download'),
    cost.getByTestId('export-summary-json').click(),
  ]);
  expect(jsonDownload.suggestedFilename()).toBe('agenthropic-cost-summary-all-time.json');
  const jsonText = await readFile(await jsonDownload.path(), 'utf8');
  expect(jsonText.split('\n').slice(0, 2)).toEqual(['{', '  "scope": {']);
  const served = JSON.parse(jsonText) as { scope: unknown; sessionCount: unknown };
  expect(served.scope).toMatchObject({ from: null, to: null, project: null });
  expect(typeof served.sessionCount).toBe('number');
  for (const text of [csvText, jsonText]) expect(text).not.toContain(requireEnv('E2E_TOKEN'));

  // SSE: back on Live, write a new session and watch it arrive without a reload.
  await openRoute(page, 'live');
  await expect(board).toContainText(KNOWN_SHORT);
  const freshSession = randomUUID();
  const frame = page.evaluate(
    ({ token, sessionId }) =>
      new Promise<string>((resolve, reject) => {
        const source = new EventSource(`/api/stream?token=${encodeURIComponent(token)}`);
        const timer = window.setTimeout(() => {
          source.close();
          reject(new Error('no session-ingested frame for the fresh session'));
        }, 90_000);
        source.addEventListener('session-ingested', (event) => {
          const data = JSON.parse((event as MessageEvent<string>).data) as { sessionId?: unknown };
          if (data.sessionId === sessionId) {
            window.clearTimeout(timer);
            source.close();
            resolve(data.sessionId);
          }
        });
        source.addEventListener('open', () => {
          document.body.dataset.e2eStream = 'open';
        });
      }),
    { token: requireEnv('E2E_TOKEN'), sessionId: freshSession },
  );
  // Write only once the observing stream is open, so the frame cannot be missed.
  await expect(page.locator('body[data-e2e-stream="open"]')).toHaveCount(1);
  const navigations: string[] = [];
  page.on('framenavigated', (navigated) => {
    if (navigated === page.mainFrame()) navigations.push(navigated.url());
  });
  writeFreshSession(freshSession);

  expect(await frame).toBe(freshSession);
  await expect(board).toContainText(`${freshSession.slice(0, 8)}…`);
  await expect(board).toContainText('$0.05');
  expect(navigations).toEqual([]);

  // The Live page's "API errors" section (2026-12-22): the fresh transcript
  // also recorded one failed attempt. The section reads once and does not
  // follow the stream, so it is refreshed by hand; then the attempt is in the
  // list, linked to its session, and drawn in the 24-hour timeline.
  await page.getByRole('button', { name: 'Refresh API errors' }).click();
  const recentErrors = page.getByRole('list', { name: 'most recent API errors' });
  await expect(recentErrors).toContainText('HTTP 529 overloaded');
  await expect(recentErrors).not.toContainText('Synthetic API error text.');
  await expect(recentErrors.locator(`a[href="#/sessions/${freshSession}"]`)).toHaveCount(1);
  await expect(page.getByTestId('api-errors-day').locator('rect.err-bar-529')).toHaveCount(1);

  // The fresh transcript names a branch on its lines: read by the real
  // parser, stored on the usage rows, rolled up and priced - one more row.
  await openRoute(page, 'cost');
  const branchRow = page
    .getByRole('table', { name: 'cost per branch' })
    .getByRole('row')
    .filter({ hasText: FRESH_BRANCH });
  await expect(branchRow).toHaveCount(1);
  await expect(branchRow).toContainText('$0.05');

  // The fresh transcript is dated now, and every fixture transcript in an
  // earlier month: this month's tile holds exactly its $0.05. The projection
  // depends on the day the suite runs, so either answer is accepted - in the
  // first 24 h of a month it refuses to project.
  await expect(page.getByTestId('kpi-month')).toContainText('$0.05');
  await expect(page.getByTestId('kpi-projection')).toContainText(
    /too early to project|\$\d+\.\d{2}/,
  );

  expect(consoleProblems).toEqual([]);
});

test('the system view, the filters, the sorts and the newer panels answer', async ({ page }) => {
  const consoleProblems = watchConsole(page);
  await signIn(page);

  // 1. The status strip is on every view and links to the System view, which
  //    prints the same facts with their meaning. This server took no hook.
  const strip = page.getByRole('region', { name: 'system status' });
  await expect(strip.getByTestId('system-corpus')).toContainText('no trouble');
  await expect(strip.getByTestId('system-hooks')).toContainText('none arrived since start');
  await strip.getByRole('link', { name: 'System details' }).click();
  await expect(page.getByTestId('system-read-at')).toContainText('Read');
  await expect(page.getByTestId('fact-corpus')).toContainText('no trouble');
  await expect(page.getByTestId('fact-ingest')).toContainText(
    'The watcher is reading the transcripts.',
  );
  await expect(
    page
      .getByRole('table', { name: 'session coverage' })
      .getByRole('row')
      .filter({ hasText: 'Sessions excluded' }),
  ).toContainText('0');
  await expect(strip).toHaveCount(1);

  // 1b. How long Claude Code keeps its transcripts. The server reads that from
  //     the Claude Code settings of whoever runs this suite, so the number is
  //     no fixture fact: the page is held to what the server served.
  const health = await page.request.get('/api/health', {
    headers: { Authorization: `Bearer ${requireEnv('E2E_TOKEN')}` },
  });
  const { transcriptRetention } = (await health.json()) as {
    transcriptRetention: { source: string; days?: number; recommendedMinDays: number };
  };
  expect(transcriptRetention.recommendedMinDays).toBe(365);
  const { source, days } = transcriptRetention;
  const retention = page.getByTestId('fact-retention');
  if (days !== undefined) {
    await expect(retention).toContainText(
      new RegExp(`kept ${days < 365 ? 'only ' : ''}${String(days)} days?\\b`),
    );
  } else {
    await expect(retention).toContainText(
      source === 'default' ? "not found, Claude Code's default applies" : 'setting unreadable',
    );
  }

  // 2. Live: the filter narrows the board on the server, and clears. No
  //    fixture leaves a question open, so the "waiting for your answer" band is
  //    not drawn - bands with no session are left out.
  await openRoute(page, 'live');
  const board = page.getByRole('region', { name: 'live status board' });
  const boardFilter = board.getByRole('form', { name: 'filter the board' });
  await expect(board.getByTestId('band-attention')).toBeVisible();
  await expect(board.getByTestId('band-waiting')).toHaveCount(0);
  await boardFilter
    .getByLabel('search the board by session id, title or project')
    .fill(KNOWN_SESSION);
  await boardFilter.getByRole('button', { name: 'Filter', exact: true }).click();
  await expect(board.getByTestId('band-attention')).toContainText('(1)');
  await expect(board).toContainText(KNOWN_SHORT);
  //    A status names where it came from: the fixture's agents stopped writing
  //    in 2026-04 with no ending on record, so the watchdog aged them.
  await expect(board).toContainText(/unknown\s*\(from the watchdog, silent since /);
  await boardFilter.getByRole('button', { name: 'Clear filter' }).click();
  await expect(board.getByTestId('band-attention')).not.toContainText('(1)');

  // 3. Sessions: a filter that matches nothing says so, one that matches keeps
  //    the known session, and "Order by" is answered by the server.
  await openRoute(page, 'sessions');
  const list = page.getByRole('list', { name: 'session list' });
  const listFilter = page.getByRole('form', { name: 'filter sessions' });
  const search = listFilter.getByLabel('search sessions by title, id or project');
  await search.fill('no fixture is called this');
  await listFilter.getByRole('button', { name: 'Filter', exact: true }).click();
  await expect(page.getByTestId('list-no-match')).toBeVisible();
  await search.fill(KNOWN_SESSION);
  await listFilter.getByRole('button', { name: 'Filter', exact: true }).click();
  await expect(list).toContainText(KNOWN_SHORT);
  await expect(list).toContainText(/from the watchdog, silent since /);
  await page.getByLabel('Order by').selectOption({ label: 'Most tokens' });
  await expect(list).toContainText('1,675 tokens');
  await listFilter.getByRole('button', { name: 'Clear filter' }).click();
  //    The whole list, most tokens first: the 177.3k of `usage-dedup` lead.
  await expect(list.getByText(/ tokens/).first()).toContainText('177.3k tokens');

  // 4. Session detail: the tokens and cost per model, and the hook events -
  //    none here, which the panel does not take for "nothing ran".
  await openRoute(page, `sessions/${KNOWN_SESSION}`);
  const models = page.getByRole('table', { name: 'session cost per model' });
  await expect(models.getByRole('row').filter({ hasText: 'synthetic-model-a' })).toContainText(
    '1,675',
  );
  await expect(page.getByTestId('session-models-summary')).toContainText(KNOWN_COST);
  await expect(page.getByTestId('session-events-summary')).toContainText(
    'No hook events stored for this session.',
  );

  // 4b. A click on an agent in the tree opens its details beside the picture.
  //     The depth-1 agent of depth-2-sync wrote 20 + 40 + 200 + 500 = 760
  //     tokens, was spawned by the main agent and spawned the grandchild. The
  //     hash holds which agent is open, and Escape closes it.
  const drawer = page.getByTestId('agent-drawer');
  await page.getByTestId(`tree-node-${KNOWN_CHILD}`).click();
  await expect(page).toHaveURL(new RegExp(`#/sessions/${KNOWN_SESSION}\\?agent=${KNOWN_CHILD}$`));
  await expect(drawer.getByRole('heading', { level: 2 })).toHaveText(
    `Agent depth1-agent ${KNOWN_CHILD} - depth-1 dispatch`,
  );
  await expect(drawer.getByTestId('agent-drawer-status')).toContainText('unknown');
  await expect(drawer).toContainText('760 tokens · $0.0008');
  await expect(drawer.getByRole('list', { name: 'models of this agent' })).toHaveText(
    'synthetic-model-a',
  );
  await expect(drawer.getByRole('list', { name: 'parent of this agent' })).toContainText(
    KNOWN_SHORT,
  );
  await expect(drawer.getByRole('list', { name: 'children of this agent' })).toContainText(
    'grandchild-agent',
  );
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`#/sessions/${KNOWN_SESSION}$`));

  // 5. DAG: an agent's label in the picture is a link to its session. The
  //    default range is the last active days, counted back from the newest
  //    activity. The first test wrote a session dated now, so the known
  //    session, from 2026-04, is outside that range and is not drawn. The step
  //    asserts that once, then asks for all recorded time as a reader would.
  await openRoute(page, 'dag');
  const dag = page.getByRole('img', { name: 'global orchestration dag' });
  const dagScope = page.getByTestId('dag-scope');
  const knownLabel = dag.locator(`a[href="#/sessions/${KNOWN_SESSION}"]`);
  await expect(dag).toBeVisible();
  await expect(dagScope).toContainText('the default range, the last active days');
  const held = /It holds (\d+) of (\d+) recorded agents/.exec(await dagScope.innerText());
  expect(Number(held?.[1])).toBeGreaterThan(0);
  expect(Number(held?.[1])).toBeLessThan(Number(held?.[2]));
  await expect(knownLabel).toHaveCount(0);
  const dagFilter = page.getByRole('form', { name: 'filter the dag' });
  await dagFilter.getByLabel('range of last activity').selectOption({ label: 'All time' });
  await dagFilter.getByRole('button', { name: 'Filter', exact: true }).click();
  await expect(dagScope).toContainText('all recorded time');

  // 5b. The "i" mark beside an agent opens the same details here. A click on
  //     the agent itself folds, so the picture must keep every agent it drew.
  const drawn = await dag.locator('g').count();
  await page.getByTestId(`dag-details-${KNOWN_CHILD}`).click();
  await expect(drawer.getByRole('heading', { level: 2 })).toContainText('depth1-agent');
  await expect(drawer).toContainText('760 tokens · $0.0008');
  await expect(dag.locator('g')).toHaveCount(drawn);
  await drawer.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(drawer).toHaveCount(0);
  await knownLabel.first().click();
  await expect(
    page.getByRole('img', { name: `agent tree for session ${KNOWN_SESSION}` }),
  ).toBeVisible();

  // 6. Cost: a column sorts both ways and returns to the served order, which
  //    for this table is the burn rank.
  await openRoute(page, 'cost');
  const burners = page.getByRole('table', { name: 'top agents by token burn' });
  const tokens = burners.getByRole('columnheader', { name: 'Tokens' });
  const first = burners.locator('tbody tr').first();
  await expect(first).toContainText('177.3k');
  await tokens.getByRole('button').click();
  await expect(tokens).toHaveAttribute('aria-sort', 'descending');
  await expect(first).toContainText('177.3k');
  await tokens.getByRole('button').click();
  await expect(tokens).toHaveAttribute('aria-sort', 'ascending');
  await expect(first).not.toContainText('177.3k');
  await tokens.getByRole('button').click();
  await expect(tokens).not.toHaveAttribute('aria-sort', /./);
  await expect(first).toContainText('177.3k');

  // 6a. The token split. depth-2-sync is the only fixture dated 2026-04-02, so
  //     that day's row is its three requests: 60 input, 115 output, 200 cache
  //     write and 1,300 cache read tokens, and 1,300 of the 1,560 prompt tokens
  //     came from the cache.
  for (const name of ['cost per model', 'cost per day', 'cost per project']) {
    const headings = page.getByRole('table', { name }).getByRole('columnheader');
    for (const heading of ['Input', 'Output', 'Cache write', 'Cache read', 'Cache hit']) {
      await expect(headings.filter({ hasText: heading })).toHaveCount(1);
    }
  }
  const knownDay = page
    .getByRole('table', { name: 'cost per day' })
    .getByRole('row')
    .filter({ hasText: '2026-04-02' });
  for (const figure of ['1,675', '60', '115', '200', '1,300', '83.3%']) {
    await expect(knownDay.getByRole('cell', { name: figure, exact: true })).toHaveCount(1);
  }

  // 6b. No fixture carries Claude Code's own cost record, so there is no drift
  //     to print. The session-records fixture adds one same-model subagent
  //     and 950 tokens to the original four agents and 1,414 tokens.
  await expect(page.getByTestId('pricing-drift')).toContainText(
    "No session carries Claude Code's own cost record, so there is nothing to compare.",
  );
  const leakage = page.getByTestId('delegation-leakage');
  await expect(leakage.getByTestId('leakage-scope')).toHaveText('Every project, all time.');
  const totals = leakage.getByRole('group', { name: 'delegation leakage totals' });
  await expect(totals.getByText('2,364', { exact: true })).toBeVisible();
  await expect(totals.getByText('by 5 subagents', { exact: true })).toBeVisible();
  await expect(leakage.getByRole('table', { name: 'delegation leakage by model' })).toContainText(
    'synthetic-model-a',
  );

  // 7. Limits: the last 24 hours hold one request, the one the first test
  //    wrote: 20,000 input and 30,000 output tokens by one agent. Its context
  //    is the input alone, for it read and wrote no cache. The window beside
  //    it depends on the settings of whoever runs this suite and is not
  //    asserted.
  await openRoute(page, 'limits');
  await expect(page.getByTestId('limits-scope')).toContainText(
    'It does not know the limits of your plan',
  );
  const used = page.getByTestId('limits-throughput');
  await expect(used.getByTestId('limits-peak-freshInput')).toContainText('20.0k');
  await expect(used.getByTestId('limits-peak-output')).toContainText('30.0k');
  await expect(used.getByTestId('limits-peak-cacheRead')).toContainText('none');
  await expect(used).toContainText('The whole window has 1 request.');
  await expect(used).toContainText('The highest is 1 agent,');
  const context = page.getByTestId('limits-context');
  await expect(context.getByTestId('limits-context-summary')).toContainText(
    '1 request by 1 agent. The largest carried 20.0k,',
  );
  const contextRow = context
    .getByRole('table', { name: 'context per agent' })
    .getByRole('row')
    .filter({ hasText: 'synthetic-model-a' });
  await expect(contextRow).toHaveCount(1);
  await expect(contextRow).toContainText('20.0k');

  expect(consoleProblems).toEqual([]);
});
