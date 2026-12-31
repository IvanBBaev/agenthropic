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
 * - so do the panels of 2026-12-29: the hook runs and the own delivery check on
 *   System, the limits reached, the usage windows and the compactions on
 *   Limits, the session timeline, and the money labels and the "Tokens first"
 *   switch on Cost;
 * - and those of 2026-12-30: the names a person gave a session, how an agent
 *   was started, the workflow runs, the git operations and pull requests, the
 *   usage per skill, agent type, source, effort and MCP tool, and the money
 *   labels outside Cost;
 * - and those of 2026-12-31: the tool latency, the MCP server problems, the
 *   refused tool calls and the messages between sessions on System; the parallel
 *   agents, the time of a session by part, its usage per prompt, the messages
 *   between its agents, where it came from and its messages with other sessions
 *   on its page; and the prompt cache line of a live card;
 * - the console stays clean (no CSP violation, no uncaught error).
 *
 * Figures are fixture facts at the 1 USD/Mtok synthetic price seeded by
 * serve-fixtures.ts: `depth-2-sync` writes 1,675 tokens, i.e. $0.001675. The
 * transcript retention and the auto-compact window are fixture facts too, from
 * the synthetic Claude Code settings in env.ts.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  SESSION_RECORDS_AGENT_ID,
  SESSION_RECORDS_SESSION_ID,
  getFixture,
} from '@agenthropic/test-fixtures';
import { E2E_CLAUDE_SETTINGS, E2E_SLUG, corpusRoot, requireEnv } from './env';

/** The session id of a fixture: its main transcript's stem. */
function fixtureSessionId(name: Parameters<typeof getFixture>[0]): string {
  const main = getFixture(name).files.find((f) => !f.relativePath.includes('/'));
  if (main === undefined) throw new Error(`${name} ships no main transcript`);
  return main.relativePath.slice(0, -'.jsonl'.length);
}

/** The known session. */
const KNOWN_SESSION = fixtureSessionId('depth-2-sync');
const KNOWN_SHORT = `${KNOWN_SESSION.slice(0, 8)}…`;
const KNOWN_COST = '$0.0017';
/** Its depth-1 agent, between the main agent and the grandchild. */
const KNOWN_CHILD = 'd1d1a001';

/** The session with records beside its conversation: refusals, compactions, a login. */
const RECORDS_SHORT = `${SESSION_RECORDS_SESSION_ID.slice(0, 8)}…`;

/** The agent it started, in a worktree of its own. */
const RECORDS_CHILD = SESSION_RECORDS_AGENT_ID;

/** The session with one workflow run of two agents. */
const WORKFLOW_SESSION = fixtureSessionId('nested-workflow');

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
    // Two hook runs and one compaction (2026-12-29). The panels for them read
    // at most the last 7 days, which no dated fixture is in. The second run is
    // asynchronous, so it records no command: it can be one of this
    // dashboard's own hooks. None of the three lines carries usage.
    {
      parentUuid: null,
      isSidechain: false,
      gitBranch: FRESH_BRANCH,
      sessionId,
      type: 'attachment',
      attachment: {
        type: 'hook_success',
        hookName: 'UserPromptSubmit',
        hookEvent: 'UserPromptSubmit',
        toolUseID: `synthetic-prompt-${sessionId.slice(0, 8)}`,
        command: 'node "/opt/synthetic-place/guard.mjs" --synthetic-flag',
        stdout: 'Synthetic hook output.',
        stderr: '',
        exitCode: 0,
        durationMs: 41,
      },
      uuid: randomUUID(),
      timestamp: now,
    },
    {
      parentUuid: null,
      isSidechain: false,
      gitBranch: FRESH_BRANCH,
      sessionId,
      type: 'attachment',
      attachment: {
        type: 'async_hook_response',
        hookName: 'Stop',
        hookEvent: 'Stop',
        toolUseID: `synthetic-stop-${sessionId.slice(0, 8)}`,
        processId: 'synthetic-process',
        response: {},
        stdout: '',
        stderr: '',
        exitCode: 0,
      },
      uuid: randomUUID(),
      timestamp: now,
    },
    {
      parentUuid: null,
      isSidechain: false,
      gitBranch: FRESH_BRANCH,
      sessionId,
      type: 'system',
      subtype: 'compact_boundary',
      content: 'Synthetic compaction text.',
      compactMetadata: {
        trigger: 'auto',
        preTokens: 167_000,
        postTokens: 21_000,
        durationMs: 42_000,
      },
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

/** The one agent of {@link writeForkSession}. */
const FORK_CHILD = 'f0f0b001';

/**
 * A session whose agent is a fork that ran in the background, which no fixture
 * has, and whose given title replaced a generated one. It records no usage.
 */
function writeForkSession(sessionId: string): void {
  const spawnId = 'toolu_01SynthSmokeForkSpawn';
  const line = (fields: Record<string, unknown>): Record<string, unknown> => ({
    parentUuid: null,
    isSidechain: false,
    sessionId,
    uuid: randomUUID(),
    timestamp: new Date().toISOString(),
    ...fields,
  });
  const write = (path: string, lines: readonly unknown[]): void =>
    writeFileSync(path, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');

  const dir = join(corpusRoot(), E2E_SLUG);
  const agents = join(dir, sessionId, 'subagents');
  mkdirSync(agents, { recursive: true });
  // The main transcript goes last, so no read finds it without its agent.
  write(join(agents, `agent-${FORK_CHILD}.meta.json`), [
    {
      agentType: 'fork',
      description: 'Synthetic fork task.',
      toolUseId: spawnId,
      spawnDepth: 1,
      isFork: true,
      requestShape: 'background',
    },
  ]);
  write(join(agents, `agent-${FORK_CHILD}.jsonl`), [
    line({
      isSidechain: true,
      agentId: FORK_CHILD,
      type: 'user',
      message: { role: 'user', content: 'Synthetic fork task.' },
    }),
  ]);
  write(join(dir, `${sessionId}.jsonl`), [
    line({ type: 'user', message: { role: 'user', content: 'Synthetic prompt: fork.' } }),
    line({
      type: 'assistant',
      message: {
        id: `msg_synth_fork_${sessionId.slice(0, 8)}`,
        type: 'message',
        role: 'assistant',
        model: 'synthetic-model-a',
        content: [
          {
            type: 'tool_use',
            id: spawnId,
            name: 'Agent',
            input: {
              prompt: 'Synthetic fork task.',
              subagent_type: 'fork',
              run_in_background: true,
            },
          },
        ],
      },
    }),
    { type: 'ai-title', sessionId, aiTitle: 'Synthetic generated title' },
    { type: 'custom-title', sessionId, customTitle: 'Synthetic given title' },
  ]);
}

/** The two agents that {@link writeLinkedSessions} starts together. */
const WAVE_AGENTS = ['a1a1b001', 'a1a1b002'] as const;

/**
 * Two sessions of the last hour, for the panels that no dated fixture can fill.
 * The first started two agents 100 ms apart an hour ago, long enough to count as
 * finished, which ran for 10 and 6 minutes; had one call refused; found one MCP
 * server failed; was started by `source`; wrote the 1-hour prompt cache; and
 * sent a message to the second, which recorded its arrival.
 */
function writeLinkedSessions(sender: string, receiver: string, source: string): void {
  const hourMs = 3_600_000;
  const start = Date.now() - hourMs;
  const messageId = randomUUID();
  const line = (
    sessionId: string,
    offsetMs: number,
    fields: Record<string, unknown>,
  ): Record<string, unknown> => ({
    parentUuid: null,
    isSidechain: false,
    sessionId,
    uuid: randomUUID(),
    timestamp: new Date(start + offsetMs).toISOString(),
    ...fields,
  });
  const write = (path: string, lines: readonly unknown[]): void =>
    writeFileSync(path, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const call = (offsetMs: number, id: string, content: readonly unknown[], usage?: unknown) =>
    line(sender, offsetMs, {
      type: 'assistant',
      message: {
        id: `msg_synth_${id}_${sender.slice(0, 8)}`,
        type: 'message',
        role: 'assistant',
        model: 'synthetic-model-a',
        content,
        ...(usage === undefined ? {} : { usage }),
      },
    });
  const answer = (offsetMs: number, id: string, fields: Record<string, unknown> = {}) =>
    line(sender, offsetMs, {
      type: 'user',
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: id,
            content: 'Synthetic result.',
            is_error: fields['toolDenialKind'] !== undefined,
          },
        ],
      },
      ...fields,
    });
  const spawnId = (agent: string): string => `toolu_01SynthSmokeWave${agent}`;
  const runMs = [600_000, 360_000] as const;

  const dir = join(corpusRoot(), E2E_SLUG);
  const agents = join(dir, sender, 'subagents');
  mkdirSync(agents, { recursive: true });
  // The receiver goes first and the sender's main transcript last, so no read
  // of the sender finds it without its agents or the other end.
  write(join(dir, `${receiver}.jsonl`), [
    line(receiver, hourMs - 20_000, {
      type: 'user',
      message: { role: 'user', content: 'Synthetic prompt: wait for a message.' },
    }),
    line(receiver, hourMs - 9_000, {
      type: 'user',
      message: { role: 'user', content: 'Synthetic private message.' },
      origin: {
        kind: 'peer',
        from: 'uds:/tmp/synthetic-place/sender.sock',
        name: 'synthetic-sender',
        msg_id: messageId,
      },
    }),
  ]);
  WAVE_AGENTS.forEach((agent, i) => {
    write(join(agents, `agent-${agent}.meta.json`), [
      {
        agentType: 'general-purpose',
        description: `Synthetic wave task ${i + 1}.`,
        toolUseId: spawnId(agent),
        spawnDepth: 1,
      },
    ]);
    write(
      join(agents, `agent-${agent}.jsonl`),
      [0, runMs[i]!].map((ms) =>
        line(sender, 1_000 + i * 100 + ms, {
          isSidechain: true,
          agentId: agent,
          type: 'user',
          message: { role: 'user', content: 'Synthetic wave task.' },
        }),
      ),
    );
  });
  write(join(dir, `${sender}.jsonl`), [
    { type: 'derived-from', sessionId: sender, sessions: [{ id: source, via: 'subprocess' }] },
    line(sender, 0, {
      type: 'user',
      promptId: randomUUID(),
      origin: { kind: 'human' },
      message: { role: 'user', content: 'Synthetic prompt: start two agents.' },
    }),
    line(sender, 100, {
      type: 'attachment',
      attachment: {
        type: 'deferred_tools_delta',
        failedMcpServers: [
          {
            name: 'gadget-store',
            errorCode: 'ECONNREFUSED',
            error: 'connect ECONNREFUSED private-address',
            willRetry: true,
          },
        ],
      },
    }),
    call(
      900,
      'wave',
      WAVE_AGENTS.map((agent) => ({
        type: 'tool_use',
        id: spawnId(agent),
        name: 'Agent',
        input: { prompt: 'Synthetic wave task.', subagent_type: 'general-purpose' },
      })),
    ),
    answer(361_100, spawnId(WAVE_AGENTS[1])),
    answer(601_000, spawnId(WAVE_AGENTS[0])),
    call(700_000, 'refused', [
      {
        type: 'tool_use',
        id: 'toolu_01SynthSmokeRefused',
        name: 'Bash',
        input: { command: 'synthetic-private-command' },
      },
    ]),
    answer(700_500, 'toolu_01SynthSmokeRefused', {
      toolDenialKind: 'permission-rule',
      permissionDecision: { source: 'config', reason: 'Synthetic private reason.' },
    }),
    call(hourMs - 10_000, 'send', [
      {
        type: 'tool_use',
        id: 'toolu_01SynthSmokeSend',
        name: 'SendMessage',
        input: {
          to: 'uds:/tmp/synthetic-place/receiver.sock',
          recipient_kind: 'session',
          message: 'Synthetic private message.',
        },
      },
    ]),
    answer(hourMs - 9_750, 'toolu_01SynthSmokeSend', {
      toolUseResult: { success: true, msg_id: messageId },
    }),
    call(hourMs, 'cache', [{ type: 'text', text: 'Synthetic reply: both are done.' }], {
      input_tokens: 100,
      cache_creation_input_tokens: 2_000,
      cache_read_input_tokens: 0,
      cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 2_000 },
      output_tokens: 50,
    }),
  ]);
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
    'project_slug,project_recorded,git_branch,branch_recorded,sessions,tokens,cost_usd,unpriced_tokens,cost_basis',
  );
  expect(csvLines[1]).toMatch(
    new RegExp(`^'${E2E_SLUG},true,,false,\\d+,\\d+,[0-9.]+,\\d+,"mixed, not a bill"$`),
  );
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

  // 1b. How long Claude Code keeps its transcripts, from the synthetic settings
  //     that serve-fixtures.ts writes: 200 days, short of the recommended 365.
  const health = await page.request.get('/api/health', {
    headers: { Authorization: `Bearer ${requireEnv('E2E_TOKEN')}` },
  });
  expect(await health.json()).toMatchObject({
    transcriptRetention: {
      source: 'settings',
      days: E2E_CLAUDE_SETTINGS.cleanupPeriodDays,
      recommendedMinDays: 365,
    },
  });
  await expect(page.getByTestId('fact-retention')).toContainText('kept only 200 days');

  // 1c. Hook runs. Only the fresh session is inside the panel's 7 days: one
  //     synchronous run with a script and a time, one asynchronous run with
  //     neither. The command line is never shown, only the script's name.
  const hooks = page.getByRole('region', { name: 'Hook runs' });
  await expect(hooks.getByTestId('system-hooks-summary')).toHaveText(
    '2 runs in 1 session: 2 succeeded, 0 failed, none cancelled. Time in hooks: 41ms (1 of 2 runs).',
  );
  const hookRows = hooks
    .getByRole('table', { name: 'hook runs by hook, event and exit code' })
    .locator('tbody tr');
  await expect(hookRows).toHaveCount(2);
  await expect(hookRows.filter({ hasText: 'guard.mjs' })).toContainText('UserPromptSubmit');
  await expect(hookRows.filter({ hasText: 'guard.mjs' })).toContainText('41ms');
  await expect(hookRows.filter({ hasText: 'script not recorded' })).toContainText('Stop');
  await expect(hooks).not.toContainText('synthetic-place');

  // 1d. The own delivery check: the asynchronous Stop run can be one of this
  //     dashboard's hooks, and nothing was ever posted to the receiver.
  const delivery = page.getByTestId('system-delivery');
  await expect(delivery.getByTestId('system-delivery-verdict')).toContainText(
    "No event arrived. The transcripts record at most 1 run of this dashboard's own hooks here, and the receiver stored none.",
  );
  await expect(delivery.getByTestId('system-delivery-history')).toHaveText(
    'The receiver has never stored an event of these hooks.',
  );
  const deliveryRows = delivery
    .getByRole('table', { name: 'own hook delivery by session and event' })
    .locator('tbody tr');
  await expect(deliveryRows).toHaveCount(1);
  await expect(deliveryRows.getByRole('cell', { name: 'Stop', exact: true })).toHaveCount(1);

  // 1e. The four panels of 2026-12-31. No tool call, server problem, refusal or
  //     message is inside their period yet: each says that none was recorded,
  //     not that all is well. Step 9 fills them.
  const latency = page.getByTestId('system-tool-latency');
  await expect(latency.getByTestId('system-latency-empty')).toContainText(
    'No tool call was recorded here.',
  );
  const mcp = page.getByTestId('system-mcp-problems');
  await expect(mcp.getByTestId('system-mcp-empty')).toContainText(
    'No MCP server was recorded as pending or failed here.',
  );
  await expect(mcp.getByTestId('system-mcp-limits-note')).toContainText(
    'does not mean it is healthy',
  );
  const denials = page.getByTestId('system-tool-denials');
  await expect(denials.getByTestId('system-denials-summary')).toContainText(
    'No refused tool call was recorded here.',
  );
  const peers = page.getByTestId('system-peers');
  await expect(peers.getByTestId('system-peers-empty')).toContainText(
    'No message between two sessions was recorded here.',
  );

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
  //    The dollars of a card say what they are: no login is on record here.
  await expect(board).toContainText('payment not recorded');
  await expect(board).not.toContainText('API-equivalent');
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
  //    A row goes by the title the person gave last, beside the agent name, and
  //    labels its dollars: this session ran on a subscription login.
  const recordsItem = list.getByRole('listitem').filter({ hasText: RECORDS_SHORT });
  await expect(recordsItem).toContainText('Gadget sorting, second try');
  await expect(recordsItem).toContainText('agent name gadget-sorter');
  await expect(recordsItem).toContainText('API-equivalent');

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

  // 4a. The session records none of the newer facts, and its panels say so. Its
  //     agents started one under the other, so no two started together; its
  //     tokens are in no prompt; the panels of messages have nothing to show.
  const waves = page.getByTestId('session-waves');
  await expect(waves.getByTestId('session-waves-none')).toHaveText(
    'No two agents are recorded as started together.',
  );
  await expect(waves.getByTestId('session-waves-alone')).toContainText('Started alone (2 agents)');
  const durations = page.getByTestId('session-durations');
  await expect(durations.getByTestId('session-durations-wall')).toBeVisible();
  await expect(durations.getByTestId('session-durations-missing')).toContainText('Not recorded:');
  const prompts = page.getByTestId('session-prompts');
  await expect(prompts.getByTestId('session-prompts-summary')).toContainText(
    '0 prompts, 1,675 tokens,',
  );
  const promptTable = prompts.getByRole('table', { name: 'session usage per prompt' });
  await expect(
    promptTable.getByRole('row').filter({ hasText: 'no prompt recorded' }),
  ).toContainText('1,675');
  const lineage = page.getByTestId('session-lineage');
  await expect(lineage.getByTestId('session-lineage-facts')).toContainText(
    'No resume, no compaction and no link to another session is recorded.',
  );
  const messages = page.getByTestId('session-messages');
  await expect(messages).toHaveCount(0);
  const sessionPeers = page.getByTestId('session-peers');
  await expect(sessionPeers).toHaveCount(0);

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

  // 4c. The timeline of the session with records: the main agent's four calls,
  //     two answered, one refused and one never, and on both agents one compaction and one
  //     refusal. The subagent's one call hands its result back and has no answer.
  await openRoute(page, `sessions/${SESSION_RECORDS_SESSION_ID}`);
  const timeline = page.getByTestId('session-timeline');
  await expect(timeline.getByTestId('session-timeline-summary')).toContainText(
    '5 tool calls by 2 agents.',
  );
  const mainLane = timeline.getByRole('img', { name: /: 4 calls \(1 error, 1 with no result\)$/ });
  await expect(mainLane.locator('.timeline-call')).toHaveCount(4);
  await expect(mainLane.locator('.timeline-answered')).toHaveCount(2);
  await expect(mainLane.locator('.timeline-open')).toHaveCount(1);
  const childLane = timeline.getByRole('img', { name: /: 1 call \(1 with no result\)$/ });
  for (const lane of [mainLane, childLane]) {
    await expect(lane.locator('.timeline-compaction')).toHaveCount(1);
    await expect(lane.locator('.timeline-limit')).toHaveCount(1);
  }
  await expect(timeline.getByTestId('timeline-marks')).toContainText('4 events');

  // 4d. Its names stand above the panels. Its one agent ran in a worktree, so
  //     the tree marks it W, and the details say what the call asked for and
  //     what was recorded instead. Its dollars are labelled there too.
  const header = page.getByTestId('session-header');
  await expect(header).toContainText('Gadget sorting, second try');
  await expect(header).toContainText('agent name gadget-sorter');
  await expect(header).not.toContainText('generated title');
  await expect(page.getByTestId(`node-spawn-${RECORDS_CHILD}`)).toHaveText('W');
  await expect(page.getByTestId('tree-agent-spawns').locator('summary')).toHaveText(
    'F fork · W worktree · B ran in the background: 1 agent',
  );
  await page.getByTestId(`tree-node-${RECORDS_CHILD}`).click();
  await expect(drawer.getByRole('heading', { name: 'How it was started' })).toBeVisible();
  const started = drawer.getByRole('list', { name: 'how this agent was started' });
  for (const fact of [
    'The call asked for the background, but it ran in the foreground.',
    'The call asked for the model haiku. Its usage names synthetic-model-a: that is what ran.',
    'The call asked for the isolation worktree.',
    'Worktree /tmp/synthetic-worktrees/sort, on branch agent/sort.',
  ]) {
    await expect(started).toContainText(fact);
  }
  await expect(drawer).toContainText('API-equivalent');
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);

  // 4e. Its pull request and git operations. The link leaves the dashboard, so
  //     it is read and never followed; no commit id is stored to be shown.
  const git = page.getByTestId('session-git');
  await expect(git.getByTestId('session-git-summary')).toContainText(
    '1 pull request linked to this session. 3 git operations recorded: 1 commit, 1 push, 1 pull request action.',
  );
  const pullRequest = git
    .getByRole('table', { name: 'linked pull requests' })
    .getByRole('link', { name: 'example-org/gadgets#7' });
  await expect(pullRequest).toHaveAttribute(
    'href',
    'https://github.com/example-org/gadgets/pull/7',
  );
  await expect(pullRequest).toHaveAttribute('rel', 'noopener noreferrer');
  const operations = git.getByRole('table', { name: 'git operations' });
  await expect(operations.locator('tbody tr')).toHaveCount(3);
  for (const fact of ['feat/gadgets', 'pull request created', 'agent/sort']) {
    await expect(operations).toContainText(fact);
  }
  await expect(git).not.toContainText('private-sha');
  await expect(page.getByTestId('session-workflows')).toHaveCount(0);

  // 4e2. The same session in the panels of 2026-12-31. A part with no recorded
  //      time is named, not shown as zero. All its tokens belong to prompts, of
  //      a person or of another session. One message names its recipient, one
  //      hands a result back. The answer came from a session
  //      that is not stored, which the panel says; for the message sent by name
  //      no other end is known, so it is counted apart. No text of a message, reason or report is shown.
  await expect(waves.getByTestId('session-waves-none')).toBeVisible();
  const parts = durations.getByRole('table', { name: 'recorded durations' });
  await expect(parts.getByRole('row').filter({ hasText: 'Thinking' })).toContainText(
    'answers with a duration: 1 of 3',
  );
  await expect(parts.getByRole('row').filter({ hasText: 'Compaction' })).toContainText('1m 24s');
  await expect(durations.getByTestId('session-durations-missing')).toContainText('model');
  await expect(prompts.getByTestId('session-prompts-summary')).toContainText('2,850 tokens,');
  await expect(promptTable).toContainText('a person');
  await expect(messages.getByTestId('session-messages-summary')).toContainText('2 messages sent');
  const messageTable = messages.getByRole('table', { name: 'messages by sender and recipient' });
  await expect(messageTable.locator('tbody tr')).toHaveCount(2);
  await expect(messageTable).toContainText('gadget-buyer');
  await expect(messageTable).toContainText('1 (1 hand-back)');
  await expect(lineage.getByTestId('session-lineage-facts')).toContainText(
    'This session was resumed, and it kept its id.',
  );
  await expect(sessionPeers.getByTestId('session-peers-summary')).toContainText(
    '1 message with 1 peer.',
  );
  const peerRow = sessionPeers
    .getByRole('table', { name: 'peers of the session' })
    .locator('tbody tr');
  await expect(peerRow).toHaveCount(1);
  await expect(peerRow).toContainText('unknown session, recorded as gadget-buyer');
  await expect(sessionPeers.getByTestId('session-peers-unplaced')).toContainText('1 message');
  for (const panel of [prompts, messages, sessionPeers]) {
    await expect(panel).not.toContainText('Synthetic private');
  }

  // 4f. A workflow run: two agents, one with a phase, a label and a recorded
  //     result, one with none of the three. An agent opens its details.
  await openRoute(page, `sessions/${WORKFLOW_SESSION}`);
  const workflows = page.getByTestId('session-workflows');
  await expect(workflows.getByRole('heading', { name: 'Run wf_9f8e7d6c5b4a' })).toBeVisible();
  await expect(workflows).toContainText('a result is recorded for 1 of 2.');
  const run = workflows.getByRole('table', { name: 'workflow run wf_9f8e7d6c5b4a' });
  const phases = run.getByRole('rowheader');
  await expect(phases).toHaveCount(2);
  await expect(phases.first()).toContainText('Review');
  await expect(phases.first()).toContainText('1,101 tokens, $0.0011 payment not recorded');
  await expect(phases.last()).toContainText('phase not recorded');
  const reviewer = run.getByRole('row').filter({ hasText: 'review:gadgets' });
  await expect(reviewer.getByRole('cell', { name: 'recorded', exact: true })).toHaveCount(1);
  await expect(workflows).not.toContainText('Synthetic private answer.');
  await reviewer.getByRole('button').click();
  await expect(drawer.getByRole('heading', { level: 2 })).toContainText('deadbe01');
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);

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

  // 6c. What the dollars are. One session of the corpus names a subscription
  //     login, the others name nothing, so its row is API-equivalent, theirs
  //     are not recorded, and the page's total is mixed and called no bill.
  const totalTiles = page.getByRole('group', { name: 'totals', exact: true });
  const costTile = totalTiles.locator('.kpi').filter({ hasText: 'Total cost' });
  await expect(costTile).toContainText('mixed, not a bill');
  await expect(page.getByTestId('money-basis-scope')).toContainText(
    'Dollars on this page: mixed, not a bill - API-equivalent $0.0029 (2,850 tokens), payment not recorded ',
  );
  const topSessions = page.getByRole('table', { name: 'top sessions by cost' });
  await expect(topSessions.getByRole('columnheader', { name: 'Basis' })).toHaveCount(1);
  const recordsRow = topSessions
    .getByRole('row')
    .filter({ has: page.locator(`a[href="#/sessions/${SESSION_RECORDS_SESSION_ID}"]`) });
  await expect(recordsRow.getByRole('cell', { name: 'API-equivalent', exact: true })).toHaveCount(
    1,
  );
  await expect(
    knownDay.getByRole('cell', { name: 'payment not recorded', exact: true }),
  ).toHaveCount(1);

  // 6d. "Tokens first" is off at the start. On, the token tile leads and the
  //     month's tile shows its tokens with the dollars in the note; off again,
  //     the dollars lead.
  const month = page.getByTestId('kpi-month');
  const tokensFirst = page
    .getByRole('group', { name: 'dollars and tokens' })
    .getByRole('checkbox', { name: 'Tokens first' });
  await expect(tokensFirst).not.toBeChecked();
  await expect(totalTiles.locator('.kpi').first()).toContainText('Total cost');
  await expect(month.locator('.kpi-value')).toHaveText('$0.05');
  await tokensFirst.check();
  await expect(totalTiles.locator('.kpi').first()).toContainText('Total tokens');
  await expect(month.locator('.kpi-value')).toHaveText('50.0k tokens');
  await expect(month.locator('.kpi-note').first()).toContainText('$0.05');
  await tokensFirst.uncheck();
  await expect(totalTiles.locator('.kpi').first()).toContainText('Total cost');
  await expect(month.locator('.kpi-value')).toHaveText('$0.05');

  // 6e. The table of sessions as a file: the title the person gave, quoted for
  //     its comma, and what the dollars are in the last column.
  const [sessionsDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('export-sessions').click(),
  ]);
  const sessionLines = (await readFile(await sessionsDownload.path(), 'utf8')).split('\r\n');
  expect(sessionLines[0]).toMatch(/^session_id,title,custom_title,.*,cost_basis$/);
  const recordsLine = sessionLines.find((l) => l.startsWith(SESSION_RECORDS_SESSION_ID));
  expect(recordsLine).toContain('"Gadget sorting, second try"');
  expect(recordsLine).toMatch(/,API-equivalent$/);
  expect(sessionLines.join('\n')).not.toContain(requireEnv('E2E_TOKEN'));

  // 6f. Usage by what a message was spent on. With no days chosen it reads the
  //     most recent ones, whose one message names no skill. On the day of the
  //     session with records each split has that session's labels, on one
  //     message of 950 tokens each. The agents of the two concurrent sessions
  //     ran that day too, on the other model and of the same type, which is
  //     known for them without a label; so that row has both models and is mixed.
  const usage = page.getByTestId('usage-by-dimension');
  const usageRow = (split: string, label: string) =>
    usage
      .getByRole('table', { name: `usage by ${split}` })
      .getByRole('row')
      .filter({ has: page.getByRole('cell', { name: label, exact: true }) });
  await expect(usage.getByTestId('dimension-scope')).toContainText(
    'No days are chosen on this page',
  );
  await expect(usageRow('skill', 'not recorded')).toContainText('50.0k');
  const costScope = page.getByRole('form', { name: 'cost scope' });
  await costScope.getByLabel('Period').selectOption({ label: 'Custom days (UTC)' });
  await costScope.getByLabel('First day (UTC)').fill('2026-01-22');
  await costScope.getByLabel('Last day (UTC)').fill('2026-01-22');
  await costScope.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(usage.getByTestId('dimension-scope')).toContainText('2026-01-22');
  for (const [option, split, label, also] of [
    ['Skill', 'skill', 'gadget-kit:sort'],
    ['Agent type', 'agent type', 'general-purpose', 'synthetic-model-b 456'],
    ['Request source', 'request source', 'agent:builtin'],
    ['Effort level', 'effort level', 'low'],
    ['MCP server', 'MCP server', 'gadget-store'],
    ['MCP tool', 'MCP tool', 'gadget-store/list_gadgets'],
  ] as const) {
    await usage.getByLabel('Split usage by').selectOption({ label: option });
    const row = usageRow(split, label);
    await expect(row).toHaveCount(1);
    await expect(row.getByRole('cell').last()).toHaveText(
      also === undefined ? 'synthetic-model-a 950' : `synthetic-model-a 950, ${also}`,
    );
    const basis = also === undefined ? 'API-equivalent' : 'mixed, not a bill';
    await expect(row.getByRole('cell', { name: basis, exact: true })).toHaveCount(1);
  }
  await costScope.getByRole('button', { name: 'Clear scope' }).click();
  await expect(page.getByTestId('cost-scope')).toHaveCount(0);

  // 7. Limits: the last 24 hours hold one request, the one the first test
  //    wrote: 20,000 input and 30,000 output tokens by one agent. Its context
  //    is the input alone, for it read and wrote no cache. The window beside
  //    it is the 250,000 tokens of the synthetic settings, of which 20,000 is 8%.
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
    '1 request by 1 agent. The largest carried 20.0k, 8% of 250.0k (settings),',
  );
  const contextRow = context
    .getByRole('table', { name: 'context per agent' })
    .getByRole('row')
    .filter({ hasText: 'synthetic-model-a' });
  await expect(contextRow).toHaveCount(1);
  await expect(contextRow).toContainText('20.0k 8%');
  await expect(contextRow).toContainText('250.0k (settings)');

  // 7b. The limits reached: the two agents of the session with records were
  //     refused in one 5-hour window, whose reset is long past.
  const hits = page.getByTestId('limits-hits');
  await expect(hits.getByTestId('limits-hits-summary')).toHaveText(
    '1 limit reached, 2 requests refused.',
  );
  const hitRows = hits.getByRole('table', { name: 'limits reached' }).locator('tbody tr');
  await expect(hitRows).toHaveCount(1);
  for (const fact of [
    '5 hours',
    '2026-01-22 13:00 UTC, passed',
    RECORDS_SHORT,
    'rejected (org_level_disabled)',
  ]) {
    await expect(hitRows).toContainText(fact);
  }

  // 7c. The usage windows now. The 5-hour one is worked out from that old
  //     reset, so it is an estimate, and holds the fresh session's one request.
  //     No reset of a 7-day window for all models is recorded, so that one is
  //     not known. The last /usage answer is quoted with both its limits past.
  const windows = page.getByTestId('limits-windows');
  const windowRows = windows.getByRole('table', { name: 'usage windows now' }).locator('tbody tr');
  await expect(windowRows).toHaveCount(2);
  const fiveHours = windowRows.filter({ hasText: '5 hours' });
  for (const figure of ['estimate', '1', '20.0k', '30.0k']) {
    await expect(fiveHours.getByRole('cell', { name: figure, exact: true })).toHaveCount(1);
  }
  await expect(fiveHours).toContainText('reset seen in a refusal, 2026-01-22 09:01 UTC');
  await expect(windowRows.filter({ hasText: '7 days' })).toContainText('not known');
  const answerRows = windows.getByRole('table', { name: 'last /usage answer' }).locator('tbody tr');
  await expect(answerRows).toHaveCount(2);
  await expect(answerRows.filter({ hasText: 'session' })).toContainText('100%');
  await expect(answerRows.filter({ hasText: '7 days, Synthetic Model' })).toContainText('41.5%');
  await expect(answerRows.filter({ hasText: 'passed: that window is over' })).toHaveCount(2);

  // 7d. Compactions of the last days: the fresh session's one, from 167,000 to
  //     21,000 tokens. The fixture's two are of January.
  const compactions = page.getByTestId('limits-compactions');
  await expect(compactions.getByTestId('limits-compactions-summary')).toHaveText(
    '1 compaction of 1 agent in 1 session. Tokens dropped: 146.0k. Time spent compacting: 42s.',
  );
  const compacted = compactions
    .getByRole('table', { name: 'compactions per agent' })
    .locator('tbody tr');
  await expect(compacted).toHaveCount(1);
  await expect(compacted).toContainText('167.0k to 21.0k');

  // 8. The two marks no fixture has, and a given title over a generated one.
  //    The session is written here, after every step that counts sessions.
  const forkSession = randomUUID();
  await openRoute(page, 'live');
  await expect(board).toContainText(KNOWN_SHORT);
  writeForkSession(forkSession);
  await expect(board).toContainText(`${forkSession.slice(0, 8)}…`, { timeout: 30_000 });
  await openRoute(page, `sessions/${forkSession}`);
  await expect(header).toContainText('Synthetic given title');
  await expect(header).toContainText('generated title: Synthetic generated title');
  await expect(page.getByTestId(`node-spawn-${FORK_CHILD}`)).toHaveText('F B');

  // 9. Two sessions of the last hour, linked by one message. The card of the
  //    sender counts its 1-hour prompt cache down and calls it an estimate.
  const sender = randomUUID();
  const receiver = randomUUID();
  const shortOf = (id: string): string => `${id.slice(0, 8)}…`;
  await openRoute(page, 'live');
  await expect(board).toContainText(KNOWN_SHORT);
  writeLinkedSessions(sender, receiver, forkSession);
  await expect(board).toContainText(shortOf(sender), { timeout: 30_000 });
  await expect(board).toContainText(shortOf(receiver));
  await expect(page.getByTestId(`prompt-cache-${sender}`)).toHaveText(
    /^prompt cache \(estimate\): 1-hour lifetime, about (1h|5\dm).* left$/,
  );
  await expect(page.getByTestId(`prompt-cache-${receiver}`)).toHaveCount(0);

  // 9b. Its page: two agents worked 16 minutes in 10 of wall clock, the session that
  //     started it, and the one it wrote to.
  await openRoute(page, `sessions/${sender}`);
  const wave = waves.getByRole('table', { name: 'waves of parallel agents' }).locator('tbody tr');
  await expect(wave).toHaveCount(1);
  for (const figure of ['16m', '10m', '1.6']) await expect(wave).toContainText(figure);
  await expect(
    lineage.getByRole('table', { name: 'Derives from' }).locator('tbody tr'),
  ).toContainText('as a subprocess');
  await expect(sessionPeers.getByTestId('session-peers-summary')).toContainText(
    '1 message with 1 peer.',
  );
  await expect(peerRow).toContainText(shortOf(receiver));

  // 9c. The same facts in the four System panels, for all sessions of the day.
  //     The refused call is timed too: its answer is the refusal.
  await openRoute(page, 'system');
  await expect(latency.getByTestId('system-latency-summary')).toContainText('of 3 tools:');
  const slowest = latency.getByRole('table', { name: 'slowest tool calls' }).locator('tbody tr');
  await expect(slowest.first()).toContainText('Agent');
  await expect(slowest.first()).toContainText('10m');
  await expect(mcp.getByTestId('system-mcp-summary')).toContainText('1 server');
  const problems = mcp
    .getByRole('table', { name: 'MCP servers pending or failed' })
    .locator('tbody tr');
  await expect(problems).toHaveCount(1);
  for (const fact of ['gadget-store', 'ECONNREFUSED']) await expect(problems).toContainText(fact);
  await expect(mcp).not.toContainText('private-address');
  await expect(denials.getByTestId('system-denials-summary')).toContainText(
    '1 call was refused in 1 session.',
  );
  const refused = denials
    .getByRole('table', { name: 'latest refused tool calls' })
    .locator('tbody tr');
  await expect(refused).toHaveCount(1);
  for (const fact of ['Bash', shortOf(sender)]) await expect(refused).toContainText(fact);
  await expect(denials).not.toContainText('rivate');
  await expect(peers.getByTestId('system-peers-summary')).toContainText(
    '1 message between 1 pair of sessions.',
  );
  const pair = peers
    .getByRole('table', { name: 'sessions that message each other' })
    .locator('tbody tr');
  await expect(pair).toHaveCount(1);
  for (const id of [sender, receiver]) await expect(pair).toContainText(shortOf(id));
  await expect(peers).not.toContainText('synthetic-place');

  expect(consoleProblems).toEqual([]);
});
