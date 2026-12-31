# DONE

Completed milestones for **agenthropic**. Newest first. Open work lives in
[`TODO.md`](TODO.md); the sequenced build plan is
[`docs/analysis/development-plan.md`](docs/analysis/development-plan.md).

> Status legend used in `TODO.md`: `[ ]` open · `[~]` in progress · `[x]` done (moved here).

---

## Milestone 2 — v1.0.0 release preparation

_The agent half of `RELEASE.md` §6–7, done on 2026-11-25 (W5-PREP) and merged into `main`
**without a tag and without a push**. No `RELEASE.md` box is ticked: every box needs a run
on the release commit or an owner act, and neither has happened yet._

_**Closed 2026-12-07.** `v1.0.0` was tagged on `4d00a91` and released on 2026-12-04
([release](https://github.com/IvanBBaev/agenthropic/releases/tag/v1.0.0)); CI is green on
`main` and on the tag, and the docs site carries the post-tag status (W5-POST, `ffcacc2`).
The `RELEASE.md` boxes are still the owner's to tick._

### 2026-12-31 · Time, prompts, messages, MCP problems and refused calls

On `main`, after the `v1.0.0` tag; the wording for an upgrade is in `CHANGELOG.md`
`[Unreleased]`.

- **Parallel agents.** The agents that one agent started together, with the sum of their
  durations beside the wall clock (`921254f`).
- **Prompt cache countdown.** The card of a live session estimates when its prompt cache
  expires (`e75a631`).
- **Where the time went.** The recorded time of the model, its retries and thinking, the tools,
  the hooks and compaction of a session, each with its source (`0f2e4ad`).
- **Usage per prompt.** The tokens, cost, calls and agents of each prompt, without its text
  (`49feba2`).
- **Messages and origin.** Who wrote to whom inside a session (`288bafe`) and between sessions
  (`139afe6`), and the session that another one came from (`e807c57`).
- **System panels.** Tool latency with the slowest calls (`b121d6c`, `a0ebf63`), MCP servers
  that were pending or failed (`a1af28d`, `35ff503`), and refused tool calls with who refused
  them (`90cc946`).
- **What is stored.** Migration 44 and replay revision 15: durations, prompts, messages, lineage,
  MCP problems and denials, never their text. The first start after an upgrade reads the corpus
  once more (`5e5ec9e`, `3ac32cb`, `c838d4a`).
- **Browser smoke.** It also opens each of these panels, first empty and then with two
  synthetic sessions that message each other (`60305e1`).

### 2026-12-30 · Session names, workflow runs, git operations and usage by label

On `main`, after the `v1.0.0` tag; the wording for an upgrade is in `CHANGELOG.md`
`[Unreleased]`.

- **Session names.** A session is named by the title the person gave it in Claude Code, on the
  pages, in the terminal commands and in the CSV. Live and Sessions also show its agent name
  (`dbbda93`, `0c1708c`).
- **How a subagent was started.** The session tree marks a fork, a worktree and a background
  run, and the agent details say what was asked for and what is recorded (`00a84d8`,
  `eddfdec`).
- **Workflow runs.** The runs of a session, with their agents by phase and what each phase used
  (`de6edb0`, `2e5419a`, `b13012b`).
- **Git and pull requests.** The pull requests linked to a session and the git operations its
  tool results reported (`adb4348`, `e042ccb`, `5aa493d`).
- **What the dollars are.** The labels of the Cost page also stand beside the dollars on the
  other pages and in the terminal, and every CSV file has a `cost_basis` column (`b052c72`,
  `782d17e`, `cb78abd`).
- **Usage by label.** The Cost page splits usage by skill, agent type, request source, effort
  level, MCP server and MCP tool, with the models of each row (`3dc0532`, `22574d2`,
  `207924d`, `f668f27`). The labels are stored per message. Migration 43 and replay revision
  14: the first start after an upgrade reads the corpus once more (`73d04c1`, `dd89d3a`,
  `16f944e`, `e14a960`).
- **Browser smoke.** It also opens the session names, how a subagent was started, the workflow
  runs, the git panel, the money labels outside Cost and all six usage splits (`653966c`).

### 2026-12-29 · Hook runs, usage windows, compactions, session timeline and cost labels

On `main`, after the `v1.0.0` tag; the wording for an upgrade is in `CHANGELOG.md`
`[Unreleased]`.

- **Hook runs.** The System page shows the outcome and duration of the hook runs that Claude
  Code recorded, per hook (`139472a`, `5871153`, `bcc4b31`), and compares the runs of the
  dashboard's own hooks with the events it received (`32c5a38`, `03796eb`, `aa63903`).
- **Limits page.** The usage windows open now, with the source of each figure and no
  percentage that is not recorded (`c02cae8`, `cd78a4e`, `f4bcfd8`), and the context
  compactions with the tokens dropped and the time spent (`62d0044`, `fc5c893`, `d01c668`).
- **Session timeline.** The tool calls of one session on a lane per agent, with compactions
  and limits marked (`fec7c39`, `a74b1c0`, `0bf2c59`).
- **Cost.** Every tile and row says what its dollars are, and a "Tokens first" switch puts
  tokens before dollars (`c855d1e`, `0fe94ea`).
- **Terminal.** `pnpm run cli limits`, with an exit code for scripts (`5dc10a9`, `330e726`);
  `GET /api/now`, one small read for hooks and status lines (`52e615d`, `3ca27c9`); and
  `hooks/statusline.mjs`, a status line script that the operator adds to Claude Code
  (`62635e6`, `1f4bb50`).
- **Session records.** Names, linked pull requests, git operations, how each subagent was
  started and workflow runs are stored; no page shows them yet. Migration 42 and replay
  revision 13: the first start after an upgrade reads the corpus once more (`aefc55f`,
  `c5d525b`, `2bb1c6c`, `ed74312`).
- **Credential mask.** It also covers a credential glued to other text, a password in a URL
  and a token broken by invisible characters, and it keeps ordinary names that start with
  `sk-` (`b68866b`, `cf040fc`, `a787722`, `5102c5a`).
- **Browser smoke.** It also opens the hook runs, the delivery check, the limits, usage
  windows and compactions, the session timeline, and the cost labels with the switch
  (`1c83e3a`). Its server no longer reads the Claude Code settings of the machine
  (`c0d15c5`, `8e39fc6`).

### 2026-12-29 · Agent details, context per request, DAG filters and the token split

On `main`, after the `v1.0.0` tag; the wording for an upgrade is in `CHANGELOG.md`
`[Unreleased]`.

- **Agent details.** The session tree and the global DAG open a drawer with one agent's status
  and its source, times, models, tokens and cost, parent, children and tool calls
  (`f04d2f2`, `3846fc6`).
- **Global DAG.** Search and filters, and a default range of the 90 days up to the newest
  activity (`acdb45e`, `693cfa0`).
- **Limits page.** The context of each agent's latest and largest request, beside the
  auto-compact window of its model (`8f7fa32`, `d6ddf59`, `52ba17e`), and the usage limits
  that refused a request, with their reset time and the agent refused first (`3002724`,
  `9f7dcc5`, `1832e8e`).
- **Cost.** The tables per model, day and project split the tokens into input, output, cache
  write and cache read, with the cache hit ratio (`031cff1`, `efd9345`).
- **System health.** A warning when the Claude Code setting that deletes old transcripts is
  below the recommended number of days (`52da9d6`, `4781b62`).
- **Sessions.** The Hook events panel says that stored events are deleted after the retention
  period (`4aa612f`).
- **Session records.** Hook runs, limit refusals, usage-limit snapshots, compactions and the
  kind of credential have tables in the store; the Limits page is the first to read
  them. Migration 41 and replay revision 12: the first start after an upgrade reads the
  corpus once more (`f005f7e`, `5c26396`, `d2fe894`, `ae1765b`).
- **Browser smoke.** It also opens the Limits page, the agent details and the token split.

### 2026-12-26 · Status evidence, system health, filters and terminal commands

On `main`, after the `v1.0.0` tag; the wording for an upgrade is in `CHANGELOG.md`
`[Unreleased]`.

- **System health.** A strip on every view and a System page (`#/system`) show whether the
  figures can be trusted now: ingest, corpus, backup and hooks (`7489d96`, `d939a74`).
- **Status from the transcripts.** `completed`, `error` and `waiting` are read from sidecars
  and transcripts, so they appear without hooks. Migration 40 and replay revision 11: the
  first start after an upgrade reads the corpus once more (`036ca1e`, `ed46e04`, `e64792f`).
  Each status is shown with its source and time, and a killed agent is named as such
  (`5871892`, `427ea63`).
- **Live.** Search, status and project filters and up to 200 rows (`5faa443`, `8fc805b`);
  the open tool call of a working agent, with start, end and duration (`805e7a1`,
  `ec7f5c2`); a band of the sessions that asked you a question (`55cd5c6`, `b1e49f2`). A
  permission prompt is not covered by that band.
- **Sessions.** Filters by project and UTC days, and an order (`184f178`, `5660845`); a
  Models panel (`eb24d03`, `a01ab42`) and a Hook events panel (`93da834`, `474e74f`) in the
  session detail.
- **Global DAG.** A node carries the title of its session and links to it (`a960f5b`,
  `374acef`).
- **Cost.** Sortable tables, longer lists and links to the sessions (`663ef07`, `e17fbe8`);
  a pricing drift panel (`5c20bdf`, `3feeef4`); an estimate of the subagent usage that ran on
  the model of its parent (`93441d2`, `3041982`).
- **Limits page.** `#/limits` shows tokens, requests and working agents per minute over all
  sessions, for the last 6 hours to 7 days. It shows what was used, not what is left of a
  plan (`59f2920`, `962d68d`, `18d5dc7`).
- **Terminal commands.** `pnpm run cli doctor` checks the setup and changes nothing
  (`63555d1`, `9c831ed`); `today`, `sessions` and `top` print usage from the running server
  (`7d4ea18`, `ba7834f`).

### 2026-12-25 · vite 8 (Dependabot #17)

- `vite` 8 and `@vitejs/plugin-react` 6. The vitest pins of the migration checksums moved;
  the values `tsx` produces, which are the ones stored in databases, did not.
- `lightningcss` (MPL-2.0), a direct dependency of vite 8, is accepted by the owner as a
  documented license exception, by exact name together with its platform binaries.

### 2026-12-24 · v1.x backlog — R21 remainder, R2b, UX-7, UX-10 and dependency majors

- **R21 remainder.** Delegation savings follow the Cost page's period and project scope.
- **R2b.** Requests over 100k prompt tokens are priced at the model's long-prompt rate
  (`usd_per_mtok_long`, migration 38). Without a recorded long rate their tokens are
  reported as unpriced, never billed at the base rate.
- **UX-7.** The Cost page's top agents come from `/api/cost/top-agents`, which ranks every
  stored agent and follows the scope.
- **UX-10.** The inferred-edge rule is amended: no confidence score is shown.
- **Dependencies.** The updates of Dependabot #21 and #23 (its successor), #19, #22, #15 (vitest 5), #16 (`@eslint/js`
  10), #7 (TypeScript 6) and #18 (`@types/better-sqlite3` 9). #17 (vite 8) stays open; the
  reason is in `TODO.md`.

### 2026-12-04 · W5-TAG — KC-4 override, release date and the `v1.0.0` tag

- **KC-4 passed untagged.** The v1.0 hard date, 2026-12-01, passed without a tag. On
  2026-12-04 the owner chose the late tag over the archive default (recorded in `TODO.md`).
- **Release date.** The `[1.0.0]` heading in `CHANGELOG.md` now reads 2026-12-04, the tag
  day.
- **Date-dependent test fixed.** The tag-day `pnpm test` failed one test in
  `apps/server/test/backup-scheduling.test.ts`. The `start()` test runs on the real clock
  but seeded its "recent" event at the fixed 2026-09-01, which left the 90-day events window
  on 2026-11-30, so the first pass pruned two rows instead of one. The event is now one day
  before the real clock. Product code is unchanged.
- **Tag.** The annotated tag `v1.0.0` goes on the commit that records this entry. Apart from
  that test fixture it differs from the rehearsed release candidate `b555a2b` only in docs,
  so the W5-REL rehearsal numbers stand for it. The GitHub release carries the prepared
  notes.
- **Unchanged.** No `RELEASE.md` box is ticked. LABEL-ME stays PROVISIONAL, and the
  `[HUMAN]` boxes, the pre-tag backup of the release database and the `v0.3.0` decision stay
  the owner's.

### 2026-11-29 · W5-REL — rehearsal on the release candidate `b555a2b`, with §5

- **Dependency updates merged first.** With the owner's approval, four Dependabot PRs were
  squash-merged into `main` one at a time. Each was rebased onto the previous merge first,
  and CI on `main` was green on all three jobs after each one:
  - #13, the minor-and-patch group (`e8c90ed`);
  - #4, better-sqlite3 13 (`4662ab0`);
  - #8, ESLint 10 (`694fe8f`);
  - #9, jsdom 31 (`6ca50f6`).

  Still open and not merged: #11, which is now `@eslint/js` 10.0.1; #10, vite 8; #7,
  TypeScript 6; and #5, `@vitejs/plugin-react` 6. `b555a2b` adds one `[1.0.0]` change-log
  bullet for the four updates on top of `6ca50f6`.
- **Rehearsal on `b555a2b` — 2026-11-29, Node 22.23.2, pnpm 11.11.0, clean branch
  worktree.** Apart from this record, it is the tree the release commit is cut from. The
  appendix block ran from 20:45 to 20:55, at load averages of 55–81 on 10 cores.
  - Every step exited 0: install, typecheck, lint, format:check, the web build, `gate:node`
    and **`pnpm test`**. The test counts were shared 10 / 188, test-fixtures 6 / 167,
    core 28 / 511, server 165 / 2511 and web 33 / 1212. That is 242 files / 4,589 tests,
    unchanged by the updates, with 100% on all four axes in five packages.
  - The spawner gate scanned 469 files: 1 allowlisted, 6 inline-exempt lines, 6 manifests,
    and 143 server-process files checked for outbound calls.
  - The license gate read 472 packages / 519 installed versions: 471 allowlisted and
    1 documented exception (`caniuse-lite`). The updates removed 51 packages from the tree.
  - `pnpm audit --prod --audit-level=high` found no known vulnerabilities.
  - `test:real` against `~/.claude/projects` passed 6/6:
    - sessions: 473 discovered, 471 ok, 0 failed, 2 skipped (1 oversize file, 1 empty
      main);
    - agents: 4,058 transcripts read, 3,586 subagents, 3,585 edged, 1 unanchorable orphan,
      0 cross-session usage collisions;
    - unpriced tokens: 557,372,379, the same `claude-fable-5-2` sessions as in W5-R10.
  - The bench ran and was correct: 141 of 141 sessions ok, 0 failed, 324 agents, 183 edges,
    635,205 usage rows, 0 ingest failures.
    - All six load marks were above the core count (55–81), so the timings are upper
      bounds only and not a baseline: cold replay 94.46 s, warm tick 16.5 ms, incremental
      tick 53.9 ms.
  - The web e2e passed (1 test).
  - The hierarchy exit gate printed NOT CERTIFIED (synthetic provenance, n = 14 < 52).
  - The §2 outbound and corpus-write greps found:
    - one outbound call, the marked `fetch` in `telegram-sink.ts`;
    - corpus writes in comments only.
  - The §4 `controlGate` grep and the nirdiamant grep came back empty.
  - The §6 docs grep matched only history marked as such.
  - The `gh api` checks:
    - license `MIT`;
    - Pages on and serving;
    - branch protection requiring `ci`;
    - CI green on `6ca50f6`;
    - private vulnerability reporting still off. That is a §0 [HUMAN] item.
- **§5 on a throwaway real-corpus database**, in the same way as W5-R10.
  - **Setup.** `pnpm --filter @agenthropic/server start` with a random `DASHBOARD_TOKEN`,
    port 4392 and a `DASHBOARD_DB_PATH` under `~/Development/_temp/w5-rel/boot/`. The
    owner's live data directory was not touched.
  - **First boot, empty database.** It logged `corpus replay: 471/473 sessions ok,
    0 failed, 2 skipped, 4060 agents, 3588 edges, 1520550 usage rows, 2 files skipped` after
    342 s, then listened on `127.0.0.1:4392`.
  - **The drill.** It ran with that server still up.
    - Schema: v30 (this build v30).
    - Row counts: 17 tables restored with matching counts (`token_usage` 1,520,550,
      `agents` 4,060, `orchestration_edges` 3,588, `sessions` 471).
    - Timings: backup 11.0 s, restore + verify 7.5 s.
    - It printed `restore drill OK: …/backups/drill-2026-11-29T19-01-26-748Z.db`.
    - The server stopped on SIGTERM with exit 0, and the port was released.
  - **Second boot.** The incremental replay took the 4 sessions that had changed (4 ok,
    2 skipped). It logged `database backup at boot: wrote
    …/backups/agenthropic-2026-11-29T19-01-47-530Z.db` and exited 0 on SIGTERM.
  - **Not covered.** This is not the database the release boots on, so the §5 boxes stay
    unticked. The drill file is a rehearsal file, not the pre-tag backup.
- **No box ticked.** The tag, its push and the GitHub Release are the owner's.

### 2026-11-28 · W5-R10 — tenth rehearsal, with the §5 live drill

- **Tenth rehearsal — 2026-11-28, on `ee4a973` (`main` = `origin/main`, CI green), clean
  detached checkout, Node 22.23.2, pnpm 11.11.0.** Apart from the `[1.0.0]` date and this
  record, it is the tree a release commit would be cut from. The appendix block took 56
  minutes (17:46–18:42) at load averages from 116 to 281 on 10 cores: other sessions
  loaded the machine throughout.
  - Install, typecheck, lint, format:check, the web build, `gate:node` and **`pnpm test`
    exited 0**: shared 10 / 188, test-fixtures 6 / 167, core 28 / 511, server 165 / 2511,
    web 33 / 1212. That is 242 files / 4,589 tests, the same as the ninth rehearsal, with
    100% on all four axes in five packages.
  - The spawner gate scanned 469 files: 1 allowlisted, 6 inline-exempt lines, 6 manifests,
    143 server-process files checked for outbound calls. The license gate read 523 packages /
    572 installed versions: 522 allowlisted, 1 documented exception (`caniuse-lite`). Both
    match the ninth rehearsal.
  - `test:real` against `~/.claude/projects` passed 6/6: 469 sessions discovered, 467 ok,
    0 failed, 2 skipped (1 oversize file, 1 empty main), 4,007 transcripts read, 3,539
    subagents, 3,538 edged, 1 unanchorable orphan, 0 cross-session usage collisions. It
    reported 557,372,379 unpriced tokens. All of them are `claude-fable-5-2` (26 sessions,
    2026-11-10 to 2026-11-26), which has no seeded price row; they are shown as unpriced,
    never as `$0`.
  - The bench ran and was correct: 141 of 141 sessions ok, 0 failed, 635,205 usage rows,
    0 ingest failures. All six load marks were above the core count (172–281), so its
    timings are not recorded and are not a baseline. The web e2e passed (1 test).
  - The §2 outbound and corpus-write greps, the §4 `controlGate` grep and the §6 docs grep
    gave the same results as the ninth rehearsal: the §6 matches are history marked as such.
    The §4 `gh api` license check read `MIT`. The hierarchy exit gate printed NOT CERTIFIED
    (synthetic provenance, n = 14 < 52).
- **§5 live drill, on a real-corpus database.** There is no release database yet, so it ran
  the 2026-10-31 way:
  - **Setup.** `pnpm --filter @agenthropic/server start` on the same checkout, with a random
    32-byte `DASHBOARD_TOKEN`, port 4391, and a throwaway `DASHBOARD_DB_PATH` under
    `~/Development/_temp/w5-r10/boot/`. The owner's live data directory was not touched.
  - **First boot, empty database.** `corpus replay: 467/469 sessions ok, 0 failed, 2
    skipped, 4007 agents, 3539 edges, 1498225 usage rows, 2 files skipped`. It listened on
    `127.0.0.1:4391` after 29 minutes under load. There was no boot backup, because the
    database did not exist before the boot.
  - **The drill.** It ran against the database while that server was still up, ingesting
    live: schema v30 (this build v30), and 17 tables restored with matching row counts
    (`token_usage` 1,498,745, `agents` 4,007, `orchestration_edges` 3,539, `sessions` 467).
    The backup took 22.3 s and the restore + verify 21.9 s. It printed
    `restore drill OK: …/backups/drill-2026-11-28T17-11-51-416Z.db`. The server then
    stopped cleanly on SIGTERM.
  - **Second boot, R9 on a real database.** The incremental replay took the 4 sessions that
    had changed (2 ok, 0 failed, 2 skipped). The server then logged `database backup at boot: wrote
    …/backups/agenthropic-2026-11-28T17-13-38-074Z.db`: the database existed, and no
    `agenthropic-*.db` backup did (the drill file does not count). SIGTERM gave
    `shutting down` and exit 0, and the port was released.
  - **Not covered.** This is not the database the release boots on, so the §5 box stays
    unticked. The drill backup above is a rehearsal file, not the pre-tag backup. Not
    re-run: the §0/§7 `gh api` checks beyond the license read. No box ticked.

### 2026-11-28 · W5-CI — CI on `main` made host-independent

- **Found by the §0 `gh api` check.** CI on the last pushed `main` (`64b3e9a`) has failed
  since 2026-11-19 (`6b833e9`, first red run). Local rehearsals did not catch it, because
  the failure depends on the host.
- **Cause 1, all three jobs.** The QA-11 recordings `apps/web/test/recorded/p0-dag-global.json`
  and `p0-session-tree.json` (from `df186a0`) held the recording machine's `os.hostname()`
  in every edge's `hostId`. Every runner has another name, so the file snapshot mismatched.
  The P0 test now mocks `hostname()` to `p0-proof-host`, and both recordings were
  re-recorded with it (`1dd5583`). The earlier recordings are still in the pushed history.
- **Cause 2, `node24` only.** That job writes `24` into `.nvmrc` before the gate. The OSS-12
  check then read `24` where it expected `22`. It now expects `24` when `GITHUB_JOB` is
  `node24` and checks the 22 pin through `package.json` `engines` (`eec86a3`).
- **Gate on Node 22.23.2:** typecheck, lint, format:check, the web build and `pnpm test`
  (242 files / 4,589 tests, coverage thresholds held) exited 0. No `RELEASE.md` box ticked.
- **CI green on `ee4a973`** (run `46159004240`, all three jobs: `ci`, `node24`, `macos`;
  the Pages run `46159004287` also passed), confirmed after `main` was pushed. `ee4a973` is
  not the release commit, so the §0 "CI green on the release commit" box stays unticked.

### 2026-11-27 · W5-CL — R9 folded into `[1.0.0]`, ninth rehearsal

- **Change log.** The R9 boot catch-up backup (`c08825e`) moved from `[Unreleased]` into the
  "Backups you can trust" bullet of `[1.0.0]` (`b27971e`). `[Unreleased]` is empty again. This
  assumes the tag lands on `c08825e` or later. Where the tag goes is Ivan's decision.
- **Ninth rehearsal — 2026-11-27, on `b27971e` (branch `docs/w5-cl-changelog-r9`, `main` +
  the change-log commit), clean checkout, Node 22.23.2, pnpm 11.11.0.** It is the first run
  that covers R9. Apart from the `[1.0.0]` date and this record, it is the tree a release
  commit would be cut from. It took 39 minutes (22:57–23:36) at load averages from 36 to 159
  on 10 cores: other sessions loaded the machine during `pnpm test`.
  - Install, typecheck, lint, format:check, the web build, `gate:node` and **`pnpm test`
    exited 0**: shared 10 / 188, test-fixtures 6 / 167, core 28 / 511, server 165 / 2511,
    web 33 / 1212. That is 242 files / 4,589 tests (R9 added one file / 11 tests), with 100%
    on all four axes in five packages.
  - The spawner gate scanned 469 files: 1 allowlisted, 6 inline-exempt lines, 6 manifests,
    143 server-process files checked for outbound calls. The license gate read 523 packages /
    572 installed versions: 522 allowlisted, 1 documented exception (`caniuse-lite`).
  - `test:real` against `~/.claude/projects` passed 6/6: 469 sessions discovered, 467 ok,
    0 failed, 2 skipped, 3499 subagents, 3498 edged, 1 unanchorable orphan.
  - The bench ran and was correct: 141 of 141 sessions ok, 0 failed, 635,205 usage rows,
    0 ingest failures. All six load marks were above the core count (62–75), so its timings
    are not recorded and are not a baseline. The web e2e passed (1 test).
  - The §2/§4/§6 greps gave the same results as the eighth rehearsal. The hierarchy exit
    gate printed NOT CERTIFIED (synthetic provenance, n = 14 < 52).
  - Not re-run: the §5 live drill and the `gh api` checks. Not pushed, so no CI. No box
    ticked.

### 2026-11-26 · W5-R1 — eighth rehearsal, on the 1.0.0 tree

- **Eighth rehearsal — 2026-11-26, on `a14fe3f` (`main`), clean checkout, Node 22.23.2,
  pnpm 11.11.0.** It is the first run on the version-1.0.0 tree (after W5-PREP and R11).
  It is not a release-commit run: R9 (`c08825e`) landed on `main` while it ran and is not
  covered. The whole `RELEASE.md` appendix block ran in 12 minutes (12:52–13:04). The
  machine was heavily loaded: load average 37 at the start, 81 at the peak, 25 at the end.
  - `pnpm install --frozen-lockfile`, typecheck, lint, format:check, the web build,
    `gate:node` and **`pnpm test` exited 0**: shared 10 / 188, test-fixtures 6 / 167,
    core 28 / 511, server 164 / 2500, web 33 / 1212. That is 241 files / 4,578 tests, the
    same as the seventh rehearsal, with 100% on all four axes in five packages.
  - The spawner gate scanned 468 files: 1 allowlisted, 6 inline-exempt lines, 6 manifests,
    143 server-process files checked for outbound calls. All figures match the seventh
    rehearsal.
  - The license gate read 523 packages / 572 installed versions: 522 allowlisted, 1 documented
    exception (`caniuse-lite`, CC-BY-4.0).
  - `test:real` against `~/.claude/projects` passed 6/6: 465 sessions discovered, 463 ok,
    0 failed, 2 skipped, 3418 subagents, 3417 edged, 1 unanchorable orphan. The corpus has
    grown since the seventh rehearsal (454 / 3341).
  - The bench ran and was correct: 141 of 141 sessions ok, 0 failed, 635,205 usage rows,
    0 ingest failures. All six load marks were above the core count (26–48 on 10 cores), so
    its timing figures are upper bounds. They are not recorded here and are not a baseline.
  - The web e2e (Playwright) passed (1 test).
  - §2: the no-SSRF grep matched only `telegram-sink.ts` (the call and its header comment). The
    corpus write-symbol grep matched only the in-file comments. There is no `0.0.0.0` in
    server source. §4: the `controlGate|nirdiamant` grep was empty. §6 leftovers: only history
    marked as such (`running.md:13`, `hooks-installer.md:550`).
  - The hierarchy exit gate printed NOT CERTIFIED (synthetic provenance, n = 14 < 52), as in
    every rehearsal until LABEL-ME.
  - Not re-run: the §5 live drill and the `gh api` checks. CI on `a14fe3f` was not checked
    because it is not pushed. No box ticked.

### 2026-11-25 · W5-PREP — version, change log, wording
- **Version 1.0.0** in all six manifests (the root and the five workspace packages). No
  source reads the package version, so the bump changes no behaviour; every package stays
  `private: true` and unpublished.
- **Change log cut (OSS-4).** The `[Unreleased]` section of `CHANGELOG.md` was condensed
  into a user-level `[1.0.0]` section (Added / Changed / Fixed / Security / Known limits),
  and `[Unreleased]` is empty again. The full per-change record it replaced, with the
  work-package ids and the reasoning, moved verbatim to the appendix at the end of this
  file. `CHANGELOG.md` now ends with link references for `[Unreleased]`, `[1.0.0]` and
  `[0.3.0]`; the last points at the 0.3.0 commit `40f1524`, because `v0.3.0` was never
  tagged.
- **v1.0 wording** in `README.md` (Status), `SECURITY.md` (supported versions: `main` and
  `1.0.x`) and the docs site (`docs/site/README.md`, the FAQ, "The moat", "What is
  agenthropic" and the comparison page). The site pages are amended with dated notes, not
  rewritten. The wording points to the Releases page, so it stays true once the tag exists.
- Not touched: code, tests, the analysis corpus (frozen), LABEL-ME, the retention values,
  and every v2.0 item.

### Still open for v1.0.0, and owned by Ivan
- **The release date.** `## [1.0.0] - 2026-12-01` in `CHANGELOG.md` is the KC-4 planned
  date, used as a placeholder. Set it to the day the tag is cut.
- **The release-commit runs** (`RELEASE.md` §1–§5): the full gate, `test:real`, the bench
  figures next to the previous tag's (there is none, see below), and the §5 restore drill.
  The latest figures are from the ninth rehearsal (2026-11-27, `b27971e`, above). They are
  not a substitute.
- **The §6 owner boxes**, including the time-to-understand stopwatch and LABEL-ME (§0).
  Until LABEL-ME closes, the `[1.0.0]` section's PROVISIONAL / NOT CERTIFIED lines stay.
- **The tag, the push and the GitHub Release** (`RELEASE.md` §7). Push `main` together with
  the tag, not before it: once `main` is pushed, the README and the docs site say v1.0.0,
  and the `[1.0.0]` link and the Releases page are empty until the tag exists.
- **Whether to tag `v0.3.0` retroactively** at `40f1524`. If it is tagged, the `[0.3.0]`
  link reference can point at the tag instead of the commit.

---

## Milestone 1 — Implementation (Phases 1–4)

_Started 2026-07-11 by an explicit owner override of CD-8, and continued past two
kill checkpoints that were **not** satisfied. That is recorded here rather than
smoothed over: KC-0 (2026-07-13) passed with 2 of 5 boxes open, and KC-1
(2026-07-27) passed with clauses 1 and 2 green but clause 3 — "the friction log has
not crowned a rival" — **unsatisfiable by construction**, because the friction log
was never opened. A checkpoint whose condition cannot be evaluated has not been
passed; it has been skipped. The override covers **dispatching only**: it does not
relax the security invariants, the LABEL-ME ratification (Phase-0 numbers stay
PROVISIONAL), Ivan's two physical KC acts, or no-commit-without-an-explicit-ask._

### 2026-07-11 → 2026-07-17 · Phase-1 foundation, security spine, parser
- Monorepo scaffold (`apps/server` · `apps/web` · `packages/shared` · `packages/core` ·
  `packages/test-fixtures` · `hooks/`, Node 22), lint + prettier, v8 coverage harness,
  CI, the **no-spawner gate** and the **license provenance scan**.
- SQLite/WAL with pragmas asserted at open, the migration runner, `events_raw` as an
  **append-only** substrate enforced by SQLite triggers, sessions/agents/edges/usage.
- Fastify bootstrap: **loopback-or-fail** plus a post-listen address re-verification
  that hard-exits, timing-safe token compare, same-origin SSE, TypeBox.
- Security review with a **critical auth fix**; WP-IN8 read-side reconstruction parser
  built and independently verified; a parser join-model defect found and rewritten;
  the disk substrate adapter and corpus ingest runner landed with two source defects
  fixed along the way.

### 2026-07-20 · Wave 1 — five parallel lanes + integration
- Ingest loop (poll tick, fingerprint-gated admission, replay-on-startup as the first
  tick) and the missing-Stop watchdog → `'unknown'`, an honest visible state.
- Cost engine: compaction repricing, delegation savings carrying `isEstimate: true`,
  and a model with no price **halting** with `PricingError` — never a silent $0.
- Read API + the SSE hub (CD-5: SSE, same-origin checked, never WebSocket), with the
  session tree and global DAG served by a query over the **persisted** edges.
- Hook receiver that **stores** unknown event types instead of crashing, redaction at
  the ingest boundary, and the hooks installer.
- SPA shell: token gate (sessionStorage only), connection chip, hash router, SSE client.

### 2026-07-29 → 2026-07-30 · Waves 2–4 — proofs, negatives, the real UI, release readiness
- **The three P0 moat proofs are green** (`apps/server/test/p0/`): Σ `token_usage` ==
  JSONL, checked by an **independent reader written inside the test** so a parser bug
  cannot make its own proof pass; a **byte-identical** double replay (`VACUUM INTO`
  snapshots compared with `Buffer.equals` under a fixed clock); and the DAG rebuilt
  from JSONL alone after a simulated outage, with hooks separately proven
  liveness-only — appending them leaves the DAG dump unchanged.
- **The 12-scenario negative catalogue** passes in full, including byte-identical 401
  bodies across four wrong-token shapes (no token echo, no length oracle), a 403 on a
  foreign `Origin` **with and without** a valid token (no auth oracle), and an unpriced
  model halting before the write transaction leaves the DB entirely empty.
- **The four dashboard views are real**: live status, session tree, global DAG,
  cost/Sankey — with `unknown` as a first-class always-rendered bucket kept distinct
  from a `null` "unrecorded" status, observed vs inferred edges visually distinguished
  behind a permanent legend, truncation announced with real numbers, and
  `unpricedTokens` given its own KPI instead of being drawn as a $0 flow.
- **WP-D5 closed honestly**: the `events` table was created but never written to — a
  lie by omission in a shipped schema. It is now **wired**, not retired: raw row plus
  normalized projection in one transaction, identifiers only (never payload content),
  receipt time labelled as such via `occurredAtSource: 'receipt'`, and a reader at
  `GET /api/sessions/:id/events`.
- **Release readiness**: `RELEASE.md` with the backup→restore drill **actually executed**
  (`integrity_check` = ok), README badges backed by real signals only, and a GitHub
  Pages workflow using official actions and zero new dependencies.
- **Two honesty defects found and fixed rather than shipped**: the README still claimed
  "Pre-code … no application code yet", untrue since 2026-07-11; and ">90% coverage,
  CI-gated" actually held for three of five packages — `apps/web` ran without
  `--coverage`, so its thresholds never executed.
- **Full gate, real numbers:** typecheck · lint · format:check all green ·
  `gate:spawner` OK (174 files, 4 roots) · `gate:licenses` OK (412 packages) ·
  **72 test files / 879 tests passing** — server 489 (99.75% stmts / 97.70% branches),
  core 168 (100% / 95.62%), shared 72 (100% / 100%), web 127 (99.07% / 91.50%),
  test-fixtures 23 (a documented, deliberate coverage-gate exclusion).

### 2026-07-31 → 2026-08-09 · Hardening waves — coverage truth, corpus-scale performance, the status lifecycle, and every `null` made to speak
- **The coverage number was made true, then pinned.** `packages/test-fixtures` ran
  `vitest run` with no `--coverage`, so its thresholds had never once executed; fixed
  and brought into the gate. Thresholds were then raised from the workspace floor of 90
  to the level each package actually holds, verified by a deliberate failing run at 101.
  Every `/* v8 ignore */` under any `src/` was **deleted and replaced with a real test**
  (one was hiding genuinely reachable cycle-cutting code), and per-package guard tests
  now sweep the source **as text, never imports** and fail the build if a pragma —
  or a threshold below 100, or an `exclude` — ever returns. All five packages sit at
  **100% statements / branches / functions / lines, enforced**.
- **Five audited correctness defects; four fixed, the fifth became a feature.**
  `INSERT OR IGNORE` froze the first mid-stream read of a streaming turn forever
  (permanent under-count) → convergence upsert with per-bucket MAX whose `WHERE` guard
  keeps the byte-identical replay proof green; hook idempotency conflated recurrence
  with redelivery (a 50-turn session stored ONE `Stop` row) → sender-minted per-firing
  `deliveryId`; ingest failures were swallowed while `/api/health` said `ok` → bounded
  fingerprint-keyed retry + an SSE failure event; main-agent tokens sat unattributed so
  every root node read $0 → storage-layer fix + backfill migration 8. The fifth —
  everything was written `'completed'` — became the **status lifecycle**: `working`
  (ingest) / `waiting` (`Stop`) / `completed` (`SubagentStop`) / `unknown` (watchdog),
  observed terminals sticky, inferred states advancing only on a strictly newer anchor.
  The WP-IN12 watchdog is live code now, not an inert knob.
- **Corpus-scale benchmark** (`apps/server/bench/`, with an `assertSynthetic()` guard
  that refuses any path near the real corpus) exposed two read-path defects, both
  proven at the sqlite3 prompt before fixing: an unfiltered priced CTE made paging
  price all 752k usage rows (627 ms → 9 ms byte-identical), and the cost summary ran
  that scan four times → one rollup. The projection it produced — warm tick 3.6% duty
  cycle, **cold replay ~137 s** — is recorded as a product risk feeding OPEN-1/2/3,
  answered meanwhile by persisted replay checkpoints. **Corrected 2026-09-01:** that
  line used to say "over the real **1855-session** corpus". `1855` counts **subagent
  transcripts**, not sessions — the census of record (`docs/analysis/parser-spec.md`
  §4.2) is **141 sessions** — so the ~137 s was extrapolated onto a target roughly 13x
  the real session count. The bench now runs at census scale and has **measured** cold
  replay at **39.92 s and 34.87 s over 996.4 MiB / 141 sessions** (Node v22.23.2,
  darwin arm64), as one synchronous event-loop stall. **Resolved 2026-09-01: the ~137 s
  is retired as wrong, not carried as "unverified"** — unverified means we do not know,
  and we now know. This line used to refuse to rescale the projection into the
  measurement, on the grounds that 12.80 GiB and 0.97 GiB describe different corpora.
  That refusal was right, and is exactly what kept the question answerable. What settled
  it was provenance, not rescaling: the 12.80 GiB was never measured either. It implies
  12.80 GiB / 1855 = **7.0659 MiB** per session; the measured corpus gives
  996.4 MiB / 141 = **7.0667 MiB**. Two supposedly independent quantities do not agree to
  **0.011%** by chance — it is one clone size multiplied by two different session counts,
  i.e. the same 13x transcripts-for-sessions error expressed in bytes rather than counts,
  which is why it survived the round of corrections that fixed the counts. Corrected, the
  projection targeted **the exact scale since measured**, so the two are directly
  comparable: it overstated cold replay by **3.43-3.92x**. The product risk is unchanged
  at either scale.
- **Web honesty audit: 11 violations, each fixed test-first.** Two real crashes (an
  unrecognised status word took out both D3 views; the live board painted `NaN` from a
  missing bucket) and nine confident lies in copy — `null` slug as "no project", an
  absent count as "0 waiting", `$0.00` beside unpriced tokens, the session-level
  `unknown` not rendered at all. Chart facts became visible prose (`chart-summary.ts`)
  instead of hover-only `<title>`s hidden by `role="img"`.
- **Every load-bearing `null` was split into named facts.** `tick()` returns a
  seven-arm `TickOutcome` union and the boot line says which one happened (a missing
  corpus root and a healthy quiet one no longer boot identically silent); the
  cost-analysis route stopped answering three different absences with one false
  `404 Session not found.` — no-root 503, unreadable-root 503 and true 404 are now
  three distinct sentences, carried through to the SPA verbatim.
- **Landed alongside:** the WP-D10 retention mechanism (bounded transactional prune,
  fsync'd cost receipt inside the delete transaction, a static guard proving no DML
  ever targets the ground-truth tables; policy VALUES still blocked on OPEN-1/2/3) ·
  the WP-X2 annotations loader + hierarchy gate (one-sided Wilson bound, n ≥ 52,
  "substrate unavailable" rather than a vacuous pass) · `SessionCostAnalysis.tsx`,
  closing the exit-gate claim that was true of the server and false of the dashboard ·
  the time-to-understand protocol (`docs/measurement/`, runnable by Ivan alone).
- **A five-lane read-only audit** (security · honesty · concurrency) re-verified all
  seven security invariants PASS and produced twelve verified findings; the six Ivan
  approved were fixed — honest compaction KPI labels, the hook `applyStatus` seam
  surviving crash-retry redelivery, transactional status pairs, LiveView refetching
  persisted truth on SSE reconnect, unreadable-root in the substrate union, the
  `formatUsd` `<$0.0001` floor — and the new suite promptly caught a real bug in one
  fix's own wiring (`deps.onTickOutcome?.(tick())` — an optional call short-circuits
  its *arguments*, so an unwired watcher never ticked).
- **Full gate, real numbers (2026-08-09):** typecheck · lint · format:check green ·
  `gate:spawner` OK (214 files) · `gate:licenses` OK (412 packages) · **1318 tests
  passing, 100/100/100/100 in all five packages** — server 731, web 232, core 193,
  test-fixtures 90, shared 72. Test count rose 879 → 1318 across the span.

### 2026-09-01 → 2026-09-02 · The v1.0 exit gate goes 3-of-5 to 5-of-5 — by first disproving it

- **The gate was tested end-to-end for the first time, and two of the five daily questions
  failed.** `apps/server/test/p0/p0-five-daily-questions.test.ts` boots a real server over a
  real corpus (`materializeCorpus` → `runCorpusIngest` → `buildServer`) and asks every question
  over HTTP with a Bearer token. Until it existed, the ✅ marks had been assembled from
  server-side and UI-side unit tests separately, with **no test that booted a server and asked
  anything**. Q4 and Q5 turned red the moment one did.
- **WP-U10 — Q4's "failed" half had no producer.** `status = 'error'` was declared in four
  places (the SQLite `CHECK` constraint, the `AgentStatus` union, an `error_count` SUM, a DTO
  field) and **written by nothing in `src/`**. Every consumer was correct, every test passed,
  and 100% coverage on all four axes could not see it — coverage measures whether written code
  RAN, never whether a declared value is ever PRODUCED. The dashboard had a column that was
  structurally always zero, so a crashed agent was indistinguishable from an idle one. Closed
  by `packages/core/src/parser/agent-outcome.ts` (classifier) plus `ERROR_CAUSES` in
  `apps/server/src/ingest/normalize-session.ts` (promotion), driven end-to-end by a new
  `agent-outcome-errors` fixture. The **discriminating** assertion is the sibling one: two
  errored spawns on the same parent record must land on *different* statuses
  (`terminated_early` → `'error'`, `user_interrupt` → `'unknown'`), because flattening the
  five observed causes into one bucket would be a fresh lie in place of the old one.
- **WP-U11 — Q5 had no endpoint.** "What changed across sessions" required the caller to stitch
  `/api/dag/global` with `/api/cost/summary` `perDay` client-side. Closed by `GET /api/changes`
  (`apps/server/src/api/routes.ts:449`), auth-gated like every other route.
- **The corpus figures behind WP-U10 were wrong on the board and right in the code.** `TODO.md`
  claimed "30 error terminals in four causes"; `agent-outcome.ts` had said "33 in five" since
  it was written. Re-verified over 2633 transcripts / 442,140 records: **ok 1369 / error 33** —
  19 `concurrency_limit`, 7 `user_interrupt`, 3 `permission_failed`, 2 `dispatch_unavailable`,
  2 `terminated_early`. The board's scan had collected `Task`/`Agent` spawns but not `Workflow`
  ones, which made `permission_failed` look like a bucket invented without a corpus behind it.
  Recorded as a dated **ERRATUM**, not a silent edit. The `ok` count moved 1243 → 1369 with
  corpus growth; **the error count and the cause set did not move at all**, so the five causes
  are a property of how agents fail rather than of what was on disk in July.
- **A near-miss worth keeping.** The first re-verification returned "36" by asking whether a
  failed tool result *mentioned* a subagent — precisely the tool-level `is_error` heuristic
  `agent-outcome.ts` names as forbidden ("a failed grep and a missing file are not a failed
  agent"), which swept in 15 `Exit code 1` Bash results. It was one substring away from being
  reported as a correction to a docstring that was already correct. A wrong denominator
  announces itself; a wrong **predicate** returns a plausible number in the right units.
- **`eslint .` was reporting on files that are not in the repo** — 5 warnings, all from a stale
  187 MB `.claude/worktrees/…` copy. `.claude/` is harness-local and git-excluded, so the noise
  described files that will never be committed while masking any real warning in files that
  will. `.claude/**` added to the ignores in `eslint.config.mjs`; lint is now **0 warnings**.
- **Full gate, real numbers (2026-09-02, verified by a run under the pinned Node 22 — not
  relayed from an agent's report):** typecheck · lint · format:check · `gate:spawner` ·
  `gate:licenses` all exit 0 · **2032 tests in 126 files passing, 100/100/100/100 in all five
  packages** — server 1213, web 387, core 251, test-fixtures 101, shared 80. Test count rose
  1318 → 2032 since 2026-08-09.
- **Toolchain trap, recorded because it cost a wasted debugging pass:** the shell default
  `node` on this machine is **v26**, `better-sqlite3` is compiled for Node 22, and a v26 run
  fabricates a large cascade of unrelated failures that reads exactly like real breakage. Every
  run above was made under `v22.23.2`. The repo still pins nothing (**NODE-PIN**, open).

### 2026-09-02 · The 5-of-5 audited by mutation testing — two of the five ticks did not survive

- **The exit gate was attacked instead of re-run.** A falsification lane injected deliberate
  defects at the exact sites each of the five daily questions claims to verify. Two assertions
  turned out to be **unable to fail**, both by the same mechanism that hid WP-U10: an arm of the
  code with no producer in the fixture.
- **The dated price was decorative.** `apps/server/test/p0/harness.ts` seeded a *single* pricing
  epoch, so `ORDER BY effective_from DESC` and `ASC` select the same row — the end-to-end proof
  of "every dollar = tokens × **dated** price" never exercised the dating. Fixed by seeding a
  superseded, **strictly dominated** 7 USD/Mtok 2019 rate behind the live 1 USD/Mtok 2020 one:
  never the right answer for any row, and 7× off, so no rounding tolerance can absorb a wrong
  pick. `DESC` → `ASC` now turns **Q5 red** at `apps/server/src/api/queries.ts:59` and **Q2 red**
  at `apps/server/src/db/migrations.ts:917`. The split also documented itself: `/api/cost/summary`
  is served from the `token_usage_rollup` materialization, `/api/changes` from the API's own
  `pricedCte`. Dated-price resolution is implemented **three** times in this repo; the P0 gate
  had been exercising none of them *as dated*.
- **`/api/changes`'s `'updated'` label had no producer.** Every fixture session is minutes long
  and they sit in two tight clusters, so both windows the test asked for contained only sessions
  that also *started* inside them. Swapping the `'new'` and `'updated'` arms
  (`queries.ts:1563`) passed green. Fixed by **deriving** a third window at the midpoint of the
  earliest session that measurably spans time — not hard-coding a date that rots when a fixture
  moves — plus per-row `change`-map equality across all three windows, a
  `new + updated + unknown == total` partition check, and explicit anti-vacuity assertions that
  both labels actually occur.
- **Both remedies were null-hypothesis tested.** Restore the old fixture/test text, keep the
  mutation: **6 passed (6)** in each case. So the new kills belong to the new assertions and not
  to some pre-existing check that would have caught the defect anyway. Without that control the
  audit would have been indistinguishable from the thing it was auditing.
- **A published mutation result of my own was withdrawn.** The previous entry recorded M17 (drop
  `'error'` from the sticky arm of `AGENT_STATUS_CASE`) as a kill on "1 failed | 12 passed". The
  baseline was already **red**: my own test passed `parentAgentId: ROOT_ID` while `beforeEach`
  seeds only the session, so SQLite threw `FOREIGN KEY constraint failed` with *and* without the
  mutation. Seeded the parent, re-ran honestly — M17 kills **exactly one** test across the whole
  1214-test server suite. **A mutation kill is only valid if the baseline is green first**, and
  that rule is now written down because breaking it produced a plausible-looking number.
- **"Real corpus" was the wrong word on the board.** The exit-gate line said the P0 proof runs
  "real corpus → real `runCorpusIngest` → real `buildServer`". In this repo "real corpus" means
  `~/.claude/projects`, which P0 has never touched. Everything downstream of the files *is* real
  — no stubs, no fakes, no in-memory shortcut — but the proof covers 8 curated, all-parseable
  fixture sessions and says nothing about the 141-session / 996.4 MiB census. Corrected in place
  with a dated note stating both halves.
- **The dead-value sweep found three more, all verified before being written down** — and none
  patched silently, because two are contract decisions: **WP-U12** seven `*Row` interfaces in
  `packages/shared` with zero importers that also **contradict the schema** (`AgentRow` says
  `started_at`/`ended_at` against `first_seen_at`/`last_seen_at`; `TokenUsageRow` describes a
  *wide* row against a *tall* table) — a type nobody imports can never fail a typecheck;
  **WP-U13** `agents.outcome_cause` written by ingest and read by nothing, the exact mirror of
  WP-U10; **WP-U14** the realtime schema assertion `Value.Check(RealtimeEventSchema, event)`,
  which cannot fail on shape because the union's third arm accepts any `{type: string, payload:
  object}` — a tautological assertion sitting inside the suite meant to catch tautologies.
- **The corpus figure moved a third time, and the important half did not.** Re-measured over
  **2693 transcripts / 461,334 records, 0 unparseable**: **ok 1421 / error 33**, causes
  19 / 7 / 3 / 2 / 2. `ok` has gone 1243 → 1369 → 1421 across three scans in two days — corpus
  growth, nothing else — while the error count and the five causes have not moved at all. That
  stability is the finding: the causes are a property of how agents fail, not of what was on disk.
- **Full gate, my own run under `v22.23.2` (not relayed):** typecheck · lint · format:check ·
  `gate:spawner` (262 files, 1 allowlisted) · `gate:licenses` (412 packages) all exit 0 ·
  **2035 tests in 126 files, 100/100/100/100 in all five packages** — server 1214, web 387,
  core 253, test-fixtures 101, shared 80.

### 2026-09-02 · WP-U12 closed — and the closure corrected the plan that opened it

- **The seven dead `*Row` interfaces are gone, and so are three type aliases the board had
  called load-bearing.** `packages/shared/src/types/rows.ts` declared six string unions and
  seven interfaces that claimed, in their own docstring, to be "the cross-package data
  contracts" that "every workspace consumes". All seven interfaces had **zero importers**;
  two had drifted into contradicting the schema they claimed to mirror (`AgentRow` declaring
  `started_at`/`ended_at` against `first_seen_at`/`last_seen_at`; `TokenUsageRow` describing a
  *wide* row against a *tall* `token_usage` table). Four of the names were meanwhile redeclared
  locally, and correctly, at their point of use — which is exactly why the originals were free
  to rot. A type nobody imports can never fail a typecheck.
- **The interesting half is what the fix found out about the plan.** TODO.md's action read
  "delete the seven interfaces, keep the six type aliases — they are load-bearing (`AgentStatus`
  63 references, `OrchestrationEdgeSource` 17, `AgentType` 10, …)". Three of the six were not
  load-bearing and those counts were not references to that file. `index.ts` re-exported
  `AgentStatus`, `AgentType` and `OrchestrationEdgeSource` **explicitly** from `./schemas/common`
  while also carrying `export type * from './types/rows'` — and **an explicit re-export shadows a
  star re-export**. Every consumer outside the package already resolved to `schemas/common`; the
  copies in `rows.ts` were reachable only from inside that one file. The number had been produced
  by counting **name occurrences and calling them references** — substring, not resolution: the
  identical error this board already records twice, committed by the same hand that wrote the
  warnings. Two independent declarations of one union with nothing holding them in step is drift
  waiting to happen; they happened to still agree, which is luck, not a guarantee.
- **What shipped.** `types/rows.ts` → `types/enums.ts`, holding only the three unions that are
  genuinely load-bearing and genuinely have no schema of their own — `AgentOutcomeCause`,
  `TokenBucket`, `RawEventSource`. `schemas/common.ts` is now the single declaration of the other
  three, and the better one, being derived from the runtime TypeBox validator rather than sitting
  beside it. Two importers updated (`index.ts:1`, `ports/event-store.ts:7`). **The index line is
  now an explicit named re-export rather than `export type *`** — the star export is what let a
  duplicate declaration hide in plain sight, so with every export named the next duplicate is a
  compile error instead of a silent shadow. A stale `dist/src/types/rows.d.ts` orphaned by
  incremental `tsc -b` was removed too; it is gitignored, untracked and regenerated, but it had
  already fooled one grep during this very change.
- **Gates, real numbers, all five packages green and unmoved:** typecheck · lint · format:check
  exit 0; `gate:spawner` OK (262 files, 1 allowlisted); `gate:licenses` OK (412 packages);
  **2035 tests in 126 files, all passing, 100% on all four axes everywhere**. `packages/shared`
  coverage counters are byte-identical before and after (83/18/8/83) — the deleted code
  contributed **zero** runtime statements, which is the measurement that confirms it was dead
  rather than merely quiet.

### 2026-09-02 · WP-U14 test half — the assertion that could not fail now fails on demand

- **The tautology is gone, and it was hiding two worse things.** `realtime-bridge.test.ts:104`
  asserted `Value.Check(RealtimeEventSchema, event)` on an event that lands on the union's
  catch-all arm — and `GenericRealtimeEventSchema` accepts **any** `{type: string, payload:
  object}`, so the check could not see one thing about the payload it was nominally validating.
  While replacing it: the check was applied **only** to that catch-all event. The two events with
  real typed arms — `session-ingested` and `agent-status-changed`, where a union check has genuine
  bite (`additionalProperties: false`, a literal `type`, integer minimums) — were asserted with
  `toEqual`/`toMatchObject` alone and **never met the shared schema at all**. The teeth were
  everywhere the check was not.
- **The fix names the arm.** `acceptingArms(event)` returns which of the three arms accept an
  event, in a fixed order, so "some arm said yes" becomes "exactly this arm said yes and the other
  two refused" — a claim that fails if any arm is loosened or a typed event decays onto the
  catch-all. The generic-arm case additionally carries a **negative control**: hoisting
  `occurredAt` out of the payload must be refused by all three arms, which is the one thing that
  arm genuinely enforces and the only thing that gives the positive assertion any weight.
- **Verified by mutation — baseline green first, `realtime.ts` restored byte-identical (`cmp -s`)
  after every run.** Generic arm `additionalProperties: false → true`: the **old** form was re-run
  as a scratch test under the mutation and **passed** — the tautology is measured, not asserted —
  while the new form dies with `expected [ 'generic' ] to deeply equal []`.
  `SessionIngestedEventSchema.agentCount` `Integer → String`: dies with `expected [] to deeply
  equal [ 'session-ingested' ]`. `previousStatus` `nullable(…) → AgentStatusSchema`: **survived
  the first repair**, because `toMatchObject({previousStatus: null})` passes just as well against
  a schema that forbids the null; killed only after the null-previous-status test got its own arm
  assertion. That third one is the finding worth keeping — the repair was itself incomplete, and
  nothing but the mutation would have said so.
- **Not closed, and not an agent's to close:** whether `GenericRealtimeEventSchema` should exist
  at all, and whether `ingest-failed` deserves a typed arm. That is a CD-5 transport-contract
  question — what an unknown event type over SSE is allowed to mean — and it stays on the board.
- **Gates:** typecheck · lint · format:check exit 0; `gate:spawner` OK (262 files, 1 allowlisted);
  `gate:licenses` OK (412 packages); **2035 tests / 126 files, all passing, 100% on all four axes
  in all five packages**, coverage counters unmoved.

### 2026-09-03 · WP-U13 API half — the column ingest wrote for nobody now reaches the wire

- **`outcomeCause` is a served field, not just a stored one.** It is a required, nullable property
  on `AgentNodeDto` (`packages/shared/src/schemas/graph.ts`) and is selected and mapped by **both**
  node readers in `apps/server/src/api/queries.ts` — `getSessionTree` and the global-DAG query.
  NULL is served as NULL: "no outcome was observed" is not a claim that the agent succeeded, and
  the causes stay distinct on the wire exactly as the column holds them.
- **The board said "the five causes"; there are six.** Migration 17's CHECK
  (`apps/server/src/db/migrations.ts:1096-1097`) admits `unclassified` alongside the five named in
  the census, and an API union that dropped it would have rejected rows the database can legally
  hold — a 500 on serialization for data that is entirely valid. The count in the finding was
  copied from the *census* (which only ever observed five) and read as if it were the *schema*.
- **The union had no runtime validator at all** — only a hand-written alias in
  `packages/shared/src/types/enums.ts`. Adding a TypeBox schema beside it would have rebuilt the
  WP-U12 defect one week after closing it: two declarations of one name, one shadowed and dead. So
  the declaration was **moved, not copied** — `schemas/common.ts` owns `AgentOutcomeCauseSchema`
  and derives the type from it; `enums.ts` records why it left. All eight import sites resolve
  through `@agenthropic/shared`, so no consumer changed.
- **Proved by mutation, not by coverage** (baseline green first; `queries.ts` restored
  byte-identical with `cmp -s` after every run). The seeds give each agent a *different* cause and
  leave both mains NULL, so a reader that hard-coded a constant or derived the cause from `status`
  cannot produce the expected list. Mapper → `null`: **killed**, both endpoints. Dropping
  `ag.outcome_cause` from the session-tree SELECT: **killed**, and *only* `api-sessions` failed.
  Dropping it from the global-DAG SELECT: **killed**, and *only* `api-dag` failed. Each SELECT
  list has its own witness — neither hides behind the other's coverage.
- **Not closed, and not an agent's to close:** whether a ~2-agent `error` bucket justifies any
  dashboard surface at all. Nothing in the web app reads `outcomeCause` yet, and this closure
  deliberately did not invent a place for it. The UI half stays on the board as Ivan's.
- **Gates, my own run under `v22.23.2`:** typecheck · lint · format:check exit 0; `gate:spawner`
  OK (262 files, 1 allowlisted); `gate:licenses` OK (412 packages); **2040 tests / 126 files, all
  passing, 100% on all four axes in all five packages** (shared's statement count moved 83 → 84 —
  the one new schema line — and nothing else moved).

### 2026-08-25 → 2026-09-26 · 0.3.0, the closing plan, Waves 0–2, and the hardening wave

_Written 2026-09-26 as a Wave-4 R2 item, from the three commits of the span (`40f1524`,
`39e565a`, `4b3cd2d`) and the `TODO.md` Closing board rows. The per-item detail — commands,
counts, mutation results — lives there and in `CHANGELOG.md` `[Unreleased]`; this is the
milestone record, not a second copy._

- **`40f1524` (2026-08-25) — defect wave D-5…D-8 and 0.3.0.** A symlinked session directory
  was walked and fingerprinted (D-5; the guard consolidated into `corpus/corpus-paths.ts`);
  a session whose subagents all failed to price showed `$0.00` beside "no subagent ran"
  (D-6); the coverage banner overstated what excluded sessions are missing from (D-7); the
  SSE backlog reap freed nothing because it called `end()` (D-8). Two comments that cited a
  non-existent equivalence suite were corrected. Version 0.3.0 across the root and all five
  packages. The same day `main` began requiring the `ci` check and Pages went live.
- **`39e565a` (2026-09-09) — the defect and honesty waves 2026-08-25 → 09-08, and the
  closing plan.** `GET /api/changes`; migration 17 `agents.outcome_cause` with the six-cause
  classifier; the cost summary served from the `token_usage_rollup` materialization with
  equivalence, seed and trigger-order suites and migration checksum pins; the single-port
  static site; the hooks installer's ours/ambiguous/foreign classifier; the web error
  boundary, DTO guards, provenance stamps and stream-gap banner. The closing plan
  (`docs/analysis/closing-plan-2026-09-08.md`) and decisions **D1–D8** were accepted by Ivan
  on 2026-09-09; this commit is D1's "commit the whole tree", CI and Pages green on it.
- **Closing-board Waves 0–2 (2026-09-09 → 09-10, dispatched early; committed partly in
  `39e565a` and the rest in `4b3cd2d` — migration 18, L6's `.nvmrc`, L9, L10 and L11 are in
  the latter).** L1 `sessionCount` /
  `hasMore` on the cost summary; L2 two-sided `hubIsWhole`; L3 the reconnect-attempt chip
  (D6); L4 the closed three-arm realtime union (D5, WP-U14); L5 `outcomeCause` in the session
  tree (D4, WP-U13 UI half); L6 NODE-PIN (`.nvmrc` 22, `engines`, the run-time guard); L7 the
  gate docs; L8 BENCH-SHAPE measured at the real shape (81.68–92.29 s, **unratified**);
  L9 retention wired on the signed D3 values (WP-D10 closed); L10 the LABEL-ME rendering
  kit; L11 the time-to-understand kit — whose real-corpus boot found 52 of 60 sessions
  unpriced, fixed by migration 18. **KC-2 met**, ticked 2026-09-18.
- **Docs-truth sweeps #3–#6 (2026-09-19 → 09-23)** re-verified the public corpus against the
  code (hundreds of substitutions, each checked before applying), fixed the Pages-only link
  and Liquid defects, and settled the owner items the sweeps could settle.
- **`4b3cd2d` (2026-09-26) — the hardening wave.** Transient read failures heal with backoff
  re-reads; session and agent anchors are monotonic; timestamps are canonical at the ingest
  boundary; status writes are scoped to the owning session and a cross-session
  `SubagentStop` is refused; retention gained exact budgets, all-or-nothing journal
  receipts and a staged restore that checks before touching the target; the hooks
  installer writes atomically and its curl ignores `curlrc`/proxy; the spawner, licence and
  Node-version gates were tightened; it also carries migrations 18 and 19 — 19 prices
  `claude-opus-5-5` after a real-corpus boot refused 27 of 61 sessions. CI `success` on that
  SHA.
- **Still Ivan's from this span:** the BENCH-SHAPE tick, the KC-3 tick (2026-10-12), D9
  (recommended "no for v1.0"), and everything in Wave 3.

### 2026-09-26 · D10 closed as migration 20, and the last two realtime arms pinned

- **Sonnet 5 priced at the official rate (D10).** The seed carried `claude-sonnet-5` at 3 / 15.
  The platform pricing page, re-read 2026-09-26, says the $2 / $10 launch price "is now the
  standard price" and the scheduled increase to $3 / $15 "will not occur" — so 3 / 15 was never
  in force and every Sonnet 5 dollar shown was 1.5× too high, on every bucket. Migration 20
  (`model-pricing-sonnet-5-official`) rewrites the five seeded floor rows in place (2 / 10,
  cache read 0.2, writes 2.5 / 4) instead of adding a later-dated row, which would have kept the
  cancelled price in force for every earlier message. No row is added (still 40); an operator's
  Sonnet 5 row at any other instant is untouched; stored usage re-prices on the next read,
  because the rollup does not store the rate. The other seed models were re-checked against the
  same page and are unchanged. Still PROVISIONAL — the WP-C1 ratification tick is Ivan's.
- **Proved, not asserted.** Checksum `1ab85d62…` identical under tsx, vitest and
  `node --experimental-strip-types`. Four new migration tests (fresh database, in-place rewrite
  with every other row byte-identical, operator row at another instant, read-time re-pricing
  with the rollup unchanged); mutation input 2 → 3 killed by five tests. Every dollar
  expectation that read the seeded Sonnet rate was re-derived by hand; migration 19's tests
  are now bounded to `<= 19`.
- **The two hand-narrowed realtime arms are pinned** (the L4 follow-up). An exhaustive
  `satisfies Record<keyof AgentStatusChangedEvent, true>` field list makes a shared-schema
  field change a compile error in `apps/web`; a drop-one-field sweep proves
  `isAgentStatusChangedEvent` reads every field; a `SessionIngestedEvent`-typed frame pins
  `ingestedSessionId`. Three mutations (field added, `sessionId` renamed, the `agentId` check
  removed) — all red.
- **A pre-existing test race, found by the final gate run and fixed.** The web test for a 401
  on the stored token asserted the SSE stream closed the moment the entry screen appeared;
  React 19 runs the closing effect cleanup after that commit when the 401 lands outside `act`,
  so it failed about once in seventeen coverage runs. Proved by deferring the close one
  macrotask (old assertion 3 of 3 red, new one 3 of 3 green) and by removing it (new one red).
  The test now waits for the eventual close and asserts a stream existed. No product code
  changed.
- **The web coverage guard caught up with the other four packages.** `RELEASE.md` §1 had
  told the release reader to diff `apps/web/vitest.config.ts` by hand, because nothing
  stopped a lowered web threshold or a widened web `exclude`. The web honesty block now pins
  the exact thresholds object and the exact exclude list; four mutations each fail it.
- **The no-SSRF half of `WP-F5`, built.** The Phase-1 row was ticked with only the spawner
  half in place; no-SSRF, a CD-7 CI-blocking condition, rested on a release-time grep. The
  gate now refuses outbound network primitives and HTTP clients in server-process source
  and manifests (93 files clean today). Nineteen new gate tests; six mutations of the gate
  each killed. Eight documents that said "upheld by review, not by CI" carry a dated
  correction.
- **An audit of every ticked v1.0 work package against its Done-when.** Four read-only
  auditors over tracks F, D, IN, C, U and X, every finding re-verified before use. Built: the
  resumable SSE stream (WP-U1, bounded `Last-Event-ID` replay), Claude Code version detection
  (parser-gate #10), and the tests three met-but-unproven clauses lacked (WP-D10 redaction
  idempotence, WP-IN9 per-row attribution, WP-X8 install-to-`events_raw`). Each new test was
  shown to fail on a matching regression; writing U1 also surfaced and fixed a
  temporal-dead-zone bug in the stream route's reap path, and one guard that mutation showed
  to be dead code. Nine findings that are product or process calls went to the board as
  decisions D11–D19, not code.
- **Documentation drift found on the way:** the migration ledger stopped at 18 and three pages
  said "eighteen migrations" although 19 already existed. Ledger rows 19 and 20 added, counts
  set to twenty.
- **Gates under Node 22:** all eight green — typecheck, lint, format, web build, 3,060 tests
  (web 860 · shared 94 · test-fixtures 139 · core 338 · server 1629) at 100% coverage,
  `gate:spawner`, `gate:licenses`. Pushed to `claude/fervent-maxwell-2hmdro`.

### 2026-09-18 → 2026-10-27 · RELEASE.md command-block rehearsals (moved from RELEASE.md)
- Moved here on 2026-11-14 (R22), when `RELEASE.md` was cut back to a checklist that
  carries no counts. The record below is verbatim from its appendix:

> Last rehearsal of this block on a non-release tree: **2026-09-18**, HEAD `39e565a` plus
> the uncommitted working tree — every command above exited 0 (131 test files / 2428 tests,
> 100% on all four axes in all five packages; the spawner allowlist held the policy file
> only; 412 packages under the license gate with one documented exception), and the §2, §4
> and §6 scriptable verifications passed. *(Partial re-run 2026-09-23 on the same HEAD with
> a further-changed working tree - `pnpm -r test`, `gate:spawner` and `gate:licenses` only,
> not the restore drill or the `gh api` checks: all three exited 0, at 140 test files / 2621
> tests with the same 100% in all five packages, 282 files scanned by the spawner gate, and
> 412 packages / 429 installed versions under the license gate with the same one documented
> exception. That is a re-measurement, not a second rehearsal.)* *(Second rehearsal 2026-09-26 on
> `af10c87` (branch `claude/fervent-maxwell-2hmdro`, clean tree): all seven CI commands plus
> `gate:node` exited 0 at 167 test files / 3060 tests with 100% in all five packages; the spawner
> gate scanned 313 files with only the policy file allowlisted; the license gate read 406 packages /
> 428 installed versions, 405 allowlisted, 1 documented exception. §2's no-SSRF grep was empty and
> the corpus write-symbol grep matched only the two in-file comments; §3 P0 4 files / 19 tests
> green; §5 `backup.test.ts` 4/4, and the §5 live-drill command, run against a scratch database
> migrated to schema 20 rather than the owner's, printed `restore drill OK` - which proves the
> command, not the live drill. `apps/web/vitest.config.ts` is unchanged since `2f8d103` (exclude
> list two entries, thresholds 100 ×4). Not re-checked: branch protection and Pages (no `gh` in
> that session); CI's latest `main` run was `success` on `4b3cd2d`, and the branch commits have no
> CI run because `ci.yml` fires on pushes to `main` and on pull requests only.)* *(Third rehearsal
> 2026-10-08 on `2d85a71` plus the uncommitted working tree: all seven CI commands plus `gate:node`
> exited 0 at 180 test files / 3398 tests with 100% in all five packages (`format:check` failed once on
> one test file written in that session and passed after `prettier --write`); the spawner gate scanned
> 333 files with only the policy file allowlisted and 97 server-process files checked for outbound
> network calls; the license gate read 407 packages / 429 installed versions, 406 allowlisted, 1
> documented exception. §2 greps as on 2026-09-26; §3 P0 4 files / 20 tests green; §5 `backup.test.ts`
> 4/4. Not re-checked: the live drill, branch protection, Pages. Schema is 21 since 2026-10-01.)* *(Fourth rehearsal 2026-10-27 on
> `7dcf795`, clean tree, Node 22.23.2: all seven CI commands plus `pnpm install --frozen-lockfile`
> and `gate:node` exited 0 at 195 test files / 3736 tests (server 132 / 2013, web 27 / 1043, core
> 21 / 364, test-fixtures 6 / 167, shared 9 / 149) with 100% in all five packages; the spawner gate
> scanned 360 files with only the policy file allowlisted, 109 server-process files checked for
> outbound network calls, and the Telegram `fetch` as the only outbound inline opt-out; the license
> gate read 407 packages / 429 installed versions, 406 allowlisted, 1 documented exception. §2's
> no-SSRF grep matched only `telegram-sink.ts` (the amended expectation) and the corpus write-symbol
> grep only the two in-file comments; §3 P0 4 files green inside the server run; §5 `backup.test.ts`
> green inside the same run. Schema is 23 since 2026-10-24. Not re-checked: the live drill, branch
> protection, Pages, CI on `7dcf795` (not pushed).)* A rehearsal ticks no box: every box on this page
> is ticked on the release commit only. The record is on the `TODO.md` Wave 4 row.

- **Fifth rehearsal — 2026-11-14, on `0f6f3fc` (`main`), clean tree, Node 22.23.2.** Recorded
  here directly, not in `RELEASE.md`. It ran on a heavily loaded machine (load average about 246).
  - `pnpm install --frozen-lockfile`, all seven CI commands and `gate:node` exited 0.
  - Tests: 210 files / 4119 tests (server 146 / 2266, web 27 / 1099, core 22 / 416,
    test-fixtures 6 / 167, shared 9 / 171), with 100% on all four axes in all five packages.
  - The spawner gate scanned 395 files with one allowlisted file, 6 inline-exempt lines and
    118 server-process files checked for outbound calls. The Telegram `fetch` at
    `telegram-sink.ts:97` is the only outbound opt-out. The other exempt lines are
    `check-licenses.mjs` (`pnpm licenses list`), the fixed-argv `tsx` measurement in
    `apps/server/test/migrations-checksum-stability.test.ts` (test code, justified in its
    header) and the `0.0.0.0` fixture in `packages/shared/test/security.test.ts`. Two markers
    sit on comment lines and suppress nothing; the gate reports them as not fatal.
  - The license gate read 407 packages / 429 installed versions: 406 allowlisted, 1 documented
    exception (`caniuse-lite`, CC-BY-4.0).
  - §2: the no-SSRF grep matched only `telegram-sink.ts` (the call and its header comment). The
    corpus write-symbol grep matched only the in-file comments. §4: the
    `controlGate|nirdiamant` grep was empty. §6: the leftovers grep matched only history marked
    as such (`running.md:13`, `hooks-installer.md:550`).
  - Not re-run: `test:real` (last run 2026-11-14 on R22: 1 orphan remains), the §5 live drill,
    and the `gh api` checks (branch protection, Pages, LICENSE, PVR). CI on `0f6f3fc` was not
    checked because it is not pushed.

- **Sixth rehearsal — 2026-11-20, on `ba6010b` (`main`), clean tree, Node 22.23.2.** Recorded
  here directly (W4-R1R2). The machine was heavily loaded (load average about 76 throughout).
  `main` has since moved to `5ecbfe5` (QA-9c, test-only); the figures below are for `ba6010b`.
  - `pnpm install --frozen-lockfile`, `gate:node`, typecheck, lint, format:check and the web
    build exited 0.
  - `pnpm test` **exited 1**: shared 10 / 188, test-fixtures 6 / 167 and core 27 / 497 passed at
    100% on all four axes. Server: 161 of 163 files passed (2480 of 2482 tests). The two failures:
    - `money-rounding-rule.test.ts`, "holds over a long horizon: 20,000 messages…": a 60 s
      timeout (the case took 75.6 s under load).
    - `startup-replay.test.ts`, the OPS-13 database-outage case: after two synchronous
      `vi.advanceTimersByTime(1000)` calls the server still reported `replaying` with 2 of
      3 sessions (`pollBackoffIntervals: 1`). Only `setInterval` is faked, while the OPS-16
      poll back-off measures pass duration with the real clock: a startup pass slower than
      500 ms at load makes the next interval a skip, so one advance is not one pass.
      *(Diagnosis corrected 2026-11-20 by QA-FLAKE-1; the first record blamed an async tick,
      but the tick is synchronous.)*
    - Both files then passed 3/3 in isolation at the same load. The recursive run stopped at
      the server, so web was run separately: 33 / 1203, 100% on all four axes.
  - The spawner gate scanned 464 files: 1 allowlisted, 6 inline-exempt lines (the same
    six sites as the fifth rehearsal), 6 manifests, 141 server-process files checked for
    outbound calls.
  - The license gate read 523 packages / 572 installed versions: 522 allowlisted, 1 documented
    exception (`caniuse-lite`, CC-BY-4.0).
  - `test:real` against `~/.claude/projects` passed 6/6: 454 sessions discovered, 452 ok, 0 failed,
    2 skipped (1 oversize, 1 empty-main), 3279 subagents, 3278 edged, 1 unanchorable orphan.
  - The web e2e (Playwright) passed. The bench was not run: it measures latency, and the load
    would invalidate it.
  - §2/§4 greps: same result as the fifth rehearsal (only `telegram-sink.ts`; comments only;
    empty). §6 leftovers: only history marked as such.
  - Not re-run: the §5 live drill and the `gh api` checks. CI on `ba6010b` was not checked
    because it is not pushed.

- **Seventh rehearsal — 2026-11-21, on `74a440f` (`main`), clean tree, Node 22.23.2.** Recorded
  here directly (W4-R1R2b), the first run after QA-FLAKE-1 (`45bbfdb`), ARC-5 (`f2bf5d9`) and
  QA-FLAKE-2 (`74a440f`). The machine was heavily loaded (load average 54 at the start, 72 at
  the end).
  - `pnpm install --frozen-lockfile`, `gate:node`, typecheck, lint, format:check, the web
    build and **`pnpm test` exited 0**: shared 10 / 188, test-fixtures 6 / 167, core 28 / 511,
    server 164 / 2500, web 33 / 1212, 100% on all four axes in five packages (241 files /
    4,578 tests). The two server tests that failed the sixth rehearsal and the web paging test
    that timed out in the ARC-5 gate all passed under load.
  - The spawner gate scanned 468 files: 1 allowlisted, 6 inline-exempt lines (the same six
    sites), 6 manifests, 143 server-process files checked for outbound calls.
  - The license gate read 523 packages / 572 installed versions: 522 allowlisted, 1 documented
    exception (`caniuse-lite`, CC-BY-4.0).
  - `test:real` against `~/.claude/projects` passed 6/6: 454 sessions discovered, 452 ok, 0
    failed, 2 skipped, 3341 subagents, 3340 edged, 1 unanchorable orphan. (A first invocation
    without `AGENTHROPIC_REAL_CORPUS` set failed fast on the opt-in guard, as designed.)
  - The web e2e (Playwright) passed. The bench was not run: the load would invalidate it.
  - §2: the no-SSRF grep matched only `telegram-sink.ts` (the call and its header comment); the
    corpus write-symbol grep matched only the in-file comments; no `0.0.0.0` in server source.
    §4: the `controlGate|nirdiamant` grep was empty. §6 leftovers: only history marked as such
    (`running.md:13`, `hooks-installer.md:550`).
  - The hierarchy exit gate printed NOT CERTIFIED (synthetic provenance, n = 14 < 52), as in
    every rehearsal until LABEL-ME.
  - Not re-run: the §5 live drill and the `gh api` checks. CI on `74a440f` was not checked
    because it is not pushed. No box ticked.

### Still open, and owned by Ivan — not by any agent
- ~~**Everything above is UNCOMMITTED.**~~ **Closed 2026-07-30** — committed and pushed
  as `9b6c6b3` on Ivan's explicit instruction (198 files, +27 133 / −1 113). CI is
  `success` on that commit, so the README badge now attests to Waves 1–4 rather than
  to the Phase-1 foundation alone. The 2026-07-31 → 2026-08-09 hardening span was
  committed and pushed 2026-08-09, again on an explicit ask ("push"). Further
  commits still require their own explicit ask.
- The two physical KC acts: open the friction log, install ≥1 rival dashboard.
- **LABEL-ME ratification** — until the hand-labeled corpus exists, the Phase-0 numbers
  stay PROVISIONAL and the hierarchy ≥95% gate cannot be signed by machine.
- ~~LICENSE tracking~~ **closed 2026-07-30** — tracked in `9b6c6b3`; GitHub now reports
  `MIT` instead of `license: null`. ~~Enabling GitHub Pages~~ **closed 2026-08-25** — and
  not the way the 2026-08-07 entry here claimed: `enablement: true` on
  `actions/configure-pages` could never switch Pages on, because `pages: write` authorises
  deploying to an existing site and not creating one. Three runs died proving it. Pages was
  created by an owner-credentialled `POST …/pages -f build_type=workflow`, run
  `32863218759` was re-run and went green, and the site serves at
  <https://ivanbbaev.github.io/agenthropic/>. ~~Branch protection on `main`~~ **closed
  2026-08-25** — `main` requires the `ci` check and refuses force-pushes and deletion, so
  CD-7's "coverage blocks merges" is physically enforced against a contributor.
  `enforce_admins` is deliberately off: one maintainer whose normal mode is a direct push
  would otherwise be locked out, so for Ivan the gate stays a red run rather than a barrier.
- **Retention policy VALUES (OPEN-1/2/3).** The WP-D10 mechanism is built and tested;
  the actual retention windows are a product decision informed by the cold-replay cost —
  **measured** 34.87–39.92 s at census scale (141 sessions, 996.4 MiB, 2026-09-01). The
  ~137 s projection that used to be quoted here is retired, not weighed alongside it: it
  overstated the same scale by 3.43-3.92x (see above) — and only Ivan sets them. Note what
  the measured band still does **not** establish: it was measured over a *synthetic* corpus
  whose per-session size is 3.7x below the real one, so it transfers as a lower bound rather
  than a figure (**BENCH-SHAPE**). Until then the server runs `NO_RETENTION`.
- **"<30s to understand a session" is unmeasured.** The protocol and log template now
  exist (`docs/measurement/time-to-understand-protocol.md`), but only Ivan can sit in
  front of a real corpus with a stopwatch; an agent cannot sign a usability claim.

---

## Milestone 0 — Analysis & planning (pre-code)

_Everything in this milestone is design, audit, and planning documentation — the
evidence base the build stands on. No application code existed while it ran;
implementation began 2026-07-11 and is recorded in Milestone 1 above._

### 2026-07-03 · Repo bootstrap & design basis
- `git init`, branch `main`, personal identity verified (`ivanbbaev@gmail.com`).
- `.git/info/exclude` — AI-harness files + source `*.docx` excluded (local-only).
- Read both source due-diligence `.docx`; extracted architecture, data model, hook
  set, security model, roadmap.
- **Decision: greenfield clean build** (not a fork of hoangsonww).
- `docs/ai/DESIGN.md` — digested design of record (moat, patterns-to-steal, security
  model). `CLAUDE.md` (stack marked TBD) + `README.md` stub written.

### 2026-07-03 · Independent due-diligence dossier
- Built `docs/due-diligence/` — index, methodology, report meta-audit, market
  landscape, security, recommendation + **6 per-project deep dives** (simple10,
  hoangsonww, cast, disler, nirdiamant, claude-code-templates), each with `file:line`
  evidence.
- Documented the vendor panel's self-contradiction (its own model ranks simple10 #1;
  recommendation flips to hoangsonww on a false "simple10 has no DAG" tie-break).
- Independent grades recorded: simple10 A−, hoangsonww B−, cast C, disler C−,
  nirdiamant C+, claude-code-templates C (missed by the vendor).

### 2026-07-03 · Conceptual-brief analysis & implementation plan (v1)
- `docs/analysis/concept-analysis.md` — four senior lenses (Architect · Developer ·
  QA · BA) + brutal gap analysis + holistic read + strengths/weaknesses + deep
  dimension analysis + risk register. **Three headline findings:** (1) ingest
  source-of-truth / reconciliation unspecified; (2) licensing — cast/disler/nirdiamant
  are all-rights-reserved (reimplement, don't copy); (3) scope outruns a solo owner.
- `docs/analysis/implementation-plan.md` — Part A resolves 7 open questions into
  decisions D1–D7; Part B is the phased, coverage-gated, security-first plan.
- Delivery bar saved to memory (`quality-and-release-conventions`).

### 2026-07-03 · Adversarial review of the external `due-diligence/` docs
- Ran a 5-lens adversarial workflow (Opus, high effort) cross-checking the two
  externally-produced parallel reports (BASE + EXPANDED) against ground truth.
- `docs/analysis/external-docs-review.md` — verdict: both factually sound and better
  than the vendor report; both pass the two tripwires (simple10-has-a-DAG,
  hoangsonww-RCE-is-a-spawner). **BASE is more precise, EXPANDED more formalized**;
  EXPANDED carries real defects (duplicated §10 holistic tables, security deferred to
  Phase 6, Phase-0-is-paperwork, SSRF omitted, generation artifacts). Their
  convergence validates the internal analysis.

### 2026-07-04 · v2 consolidation + agent-distributable development plan
- `docs/analysis/concept-analysis-v2.md` — authoritative re-run of the six lenses
  (Architect · Developer · QA · BA · gap · holistic) folding in v1 + BASE + EXPANDED +
  the adversarial review. Resolves the **two load-bearing decisions** (LB1 ingest
  primacy; LB2 personal-first/commercial-clean) and the **ten canonical decisions
  CD-1…CD-10** with quantified acceptance criteria and a what-changed-vs-v1 table.
- `docs/analysis/development-plan.md` — CD-1…CD-10 decomposed into **75 live
  agent-distributable work packages** across 8 tracks by an 8-owner decomposition
  workflow, then **adversarially verified** by a 9th agent: dependency DAG proven
  acyclic, **17 parallel waves** + a **critical path** computed, CD-coverage confirmed
  (all ten), and **twelve corrections applied** (added the missing `WP-U0` Fastify
  bootstrap; rewired ~20 placeholder cross-track deps; merged 5 duplicate pairs; fixed
  the `WP-F1 → WP-S7` hard-stop). 7-phase roadmap with exit gates; Phase-0 GO/NO-GO
  gates all production code.
- `TODO.md` — open items keyed to the development-plan WPs (Phase-0 spike is the only
  currently-actionable wave; everything else blocked on the GO verdict).

### 2026-07-04 · Best-path decision memo + empirical Phase-0 probe (CD-1 answered)
- `docs/analysis/best-path-decision.md` — durable strategic memo capturing the deep
  best-path analysis (adversarial workflow: 6 theses × 3 critics + judge, 25 agents,
  the two load-bearing empirical claims hand-verified). Verdict: **moat-first greenfield
  spine + attributed simple10 tree**; alerts + non-moat off the critical path; a 6-risk
  register, keep/change tables, and an honest kill-the-program dissent. Confidence 76.
- `docs/analysis/phase0-probe.md` — **the empirical CD-1 verdict.** An 8-agent read-only
  workflow (census → reconstruct → reconcile → independent re-verification → judge) over
  the **real `~/.claude/projects` corpus** (17 projects · 117 sessions · 33 subagent dirs ·
  148 flat + ~849 nested agent files), plus hand-verification of the two load-bearing facts.
  **CD-1 = `CONDITIONAL-GO → build`, confidence 85.** Depth-1 edge is a **0%-orphan hard
  key**; depth-2 recovers 100% (self-referential index); **100%** of tokens attribute to an
  `agentId`; **Σ must be summed from child transcripts** (parent rollup ≈0%). Ships an
  **11-item parser-requirements acceptance gate** for Track S.
- **Three corrections to prior docs, evidenced:** (1) the spawn tool is **`Agent`/`Workflow`,
  not `Task`** (0 `Task` blocks — a `Task`-keyed parser builds an empty DAG); (2) layout is
  **spawn-mechanism-driven, not version-driven**; (3) the **durable outbox is now
  `YAGNI`-leaning**, not load-bearing (JSONL self-reconciles by backfill; ~0 historical
  crashes) — while **dual-layout parsing** (85% nested) and **child-transcript token
  summation** (0% parent rollup) are proven **load-bearing**. Memo annotated with an
  empirical-update callout; `docs/analysis/README.md` index extended.

### 2026-07-04 · Public docs corpus authored (`docs/site/`) — 44 pages, 13 ADRs
- _(Recovered milestone — happened on 2026-07-04 but was never logged here; recorded
  2026-07-06 per audit finding PROC-3.)_
- `docs/DOCS-PLAN.md` + `docs/site/` — the full public documentation corpus authored by
  a **22-writer / 22-reviewer fan-out workflow**: index, getting-started, architecture
  set (ingest, data model, DAG, cost, realtime, security), guides, reference, and
  **13 accepted ADRs**; a parallel session added the Track-U usage pages the same day.
- Final state: **44 pages · 603 internal links · 0 broken** (link-checked).

### 2026-07-06 · Propagated the four empirical CD-1 corrections across the doc corpus
- A **50-agent propagation workflow** (apply → adversarial-verify pipeline over 24 candidate
  docs + a completeness sweep + a cross-doc consistency judge) carried the four
  probe-verified findings out of `phase0-probe.md` into the **entire living corpus** — design
  record, analysis, plan, and the full `docs/site/` tree (architecture pages, guide, ADRs,
  usage): **C1** spawn tool is `Agent`/`Workflow` not `Task`; **C2** layout is
  spawn-mechanism-driven, branch on **directory shape** not version; **C3** the durable outbox
  is **YAGNI-leaning**, not load-bearing (JSONL self-reconciles; dual-layout parsing +
  child-transcript token summation are the real hedges); **V** CD-1 is **pre-answered
  `CONDITIONAL-GO` (confidence 85)** — while the `WP-S7` GO gate **still stands** everywhere.
- **Concurrency race investigated and cleared:** a parallel session authored the Track-U usage
  pages at the same time; confirmed legitimate (snapshot + its own WORKLOG entry) — **nothing
  reverted**; the one overlap (`hooks-installer.md`) resolved clean.
- **Manual residual cleanup** the automated pass missed, then a **final adversarial sweep →
  ZERO C1/C2/C3/V residuals** corpus-wide; every remaining "Task" is a correction-statement or
  an unrelated noun. Gate ("no production code before `WP-S7`") intact in all five key docs.

### 2026-07-06 · Full-corpus audit + red-team counter-analysis (durable, self-contained)
- `docs/analysis/corpus-audit-2026-07-06.md` — the six-part analysis (documentation ·
  gap · holistic · business · five senior lenses incl. the **first-ever UX/UI pass**)
  persisted as a **self-contained document for a context-free future session**: stable
  finding register (**AMEND-1…7 · OPEN-1…9 · LOST-1…8 · EMP-1…3 · PROC-1…7**), the
  33-decision consistency ledger, the docs-site C1–C19 list, the precedence chain, and
  **10 ranked actions**. Headline: **best-path §6 is still unapplied** to
  development-plan/TODO (AMEND-1…6); AMEND-7 verified **resolved** by the same-day
  propagation workflow.
- `docs/analysis/red-team-audit-2026-07-06.md` — deliberately **adversarial
  counter-analysis**: the kill-condition was defused not passed (friction log never run);
  the corpus contains false statements about itself; moat-on-rented-land (undocumented
  internals; the ignored OTel signal); n=1 evidence quoted as format guarantees;
  governance fiction (13 accepted ADRs under an unsigned Gate A; **0 git commits**
  protecting 132k words); economics without anesthesia. §9 records what survives
  (security posture, probe method, event-sourcing spine, depth-1 hard key); §10 forces
  **three exits** (kill · two-week brutal timebox · status quo) recommending the
  timebox; §11 declares a **stop condition on further analysis**.
- `docs/analysis/README.md` — both documents indexed; stale probe numbers fixed
  (“18 nested” → **~849 nested, 85.2%**).
- `docs/analysis/PROJECT-STATE-2026-07-06.md` — **single entry point for a
  context-free future session** (navigation-only, supersedes nothing): complete
  timeline 07-03→07-06, document map with authority order, current-truth snapshot,
  the pending decision funnel (Gate A · red-team exits · friction log · commit
  authorization), and “if Ivan says X, do Y” playbooks. Linked from
  `docs/analysis/README.md` (top) and `CLAUDE.md` (Current state).

### 2026-07-06 · Corpus cleanup & reorganization — amendments applied, TODO.md rebuilt as a parallel-agent assignment board
- **AMEND-1…6 applied** (the audit's biggest debt): best-path §6 carried into
  `development-plan.md` + `concept-analysis-v2.md` as dated strikethrough edits citing
  §6 (new §2b "Best-path §6 amendments applied"): alerts off the v1.0 critical path
  (§6.1), `WP-A8`/`WP-A9` cut / `WP-A10` kept (§6.2), `WP-X11` deleted (§6.3), single
  `better-sqlite3` driver in `WP-D2` + CD-9 dual-driver copy item struck (§6.4),
  `WP-S1` slimmed / `WP-S4` demoted to liveness-only (§6.5), `packages/core` in
  `WP-F1` (§6.6). v1.0 = persistent DAG + cost attribution — no alerts.
- **TODO.md rewritten as the assignment board** for a fresh orchestrator session:
  lane = agent = disjoint path ownership, orchestrator-only tracker files, 4 waves for
  the Phase-0 spike (S1+X10 → S2/S3/S4 → S5/S6 → S7), optional DOC lanes (A–D) that
  need no Gate A, and the standing constraints footer.
- **Superseded docs bannered, none moved** (603 links preserved): v1
  concept-analysis/implementation-plan rows + footer in `docs/analysis/README.md`;
  `due-diligence/recommendation.md` + its README (PROC-7); root `README.md` and
  project `CLAUDE.md` refreshed to current truth (PROC-1/PROC-2); the missing
  2026-07-04 docs-corpus milestone backfilled above (PROC-3); PROC-6 old-vs-new phase
  numbering noted in DESIGN §9 / animated-room-analysis.
- **docs/site consistency pass** (the substantive C1–C19 findings): fleet/moat
  reframing + alerts-as-post-1.0 (C1, the-moat/roadmap/faq), ingest diagram + threat
  model (C3), 12-hooks-assumed-9-documented hedge (C4), comparison table reconciled
  (C10), four-things list (C15), coverage bar normalized to **>90%** corpus-wide
  (C8, closing OPEN-8 per the standing delivery bar), `WP-X11`/dual-driver blessings
  struck in security/model, ADR-CD-9/CD-10, testing, licensing, overview, faq,
  the-moat, data-model, DOCS-PLAN; LOST-8 ("fork simple10" = contestable judgment
  call) softened in the two audit docs.
- `PROJECT-STATE-2026-07-06.md` updated to reflect all of the above + a new
  "dispatch parallel agents" playbook. _Process note: one of three parallel cleanup
  agents died mid-task on a session limit; its remaining edits were verified against
  its transcript and completed inline — nothing double-applied._

### 2026-07-06 · v1/v2 roadmap — the last analysis (#9 of 9), kill checkpoints with default-death
- `docs/analysis/roadmap-v1-v2-2026-07-06.md` authored **on explicit owner instruction
  overriding red-team §11** (the override is acknowledged in the document itself; the
  price is that it is final — the **analysis freeze** in its §8 permits only verdict
  records afterwards).
- Re-measured numbers: **76 md files · 141,270 words · 0 commits · 0 LOC** — the corpus
  grew ~8.5k words *after* the audit that ordered it to stop; three new indictments
  recorded (virtuous growth as failure mode, agreement ≠ progress, a coordination
  protocol for a never-hired workforce).
- **Kill checkpoints KC-0…KC-5, death as the default:** Gate A sign-or-archive by
  **2026-07-13** (KC-0, includes opening the friction log + installing a rival); Phase-0
  spike verdict + restored *executable* kill condition by **07-27** (KC-1); Phases 1–2
  by **09-14** (KC-2, single velocity rebase allowed); the three P0 moat proofs by
  **10-12** (KC-3); **v1.0 hard date 2026-12-01** (KC-4, immovable); v2 entry earned by
  14 days of real daily use + friction-log evidence (KC-5).
- **v1.0 roadmap detailed** over the 63-WP committed path: red-team **Exit B absorbed
  into Phase 0 *inside* CD-8** (throwaway DAG-with-dollars render = fused S5+S6
  deliverable, no CD bend needed); three velocity scenarios (hobby pace ships the day
  KC-4 kills it — descope or die); descope ladder + forbidden descopes; explicit
  NOT-in-v1.0 list; one plan defect found and fixed in the schedule (`WP-X9` release
  checklist sat in post-1.0 Phase 6 while v1.0 releases at wave 16 — pulled forward).
- **v2.0 = alerts core A1–A7 + A10** in 5 waves (~3–4 weeks at scenario B), entered
  only via KC-5; A8/A9 stay cut; v2 candidates admitted only with a friction-log entry
  as ticket. Beyond-v2 table: fleet only on a second host; vector-DB/public
  bind/spawner = **never**.
- Indexed in `docs/analysis/README.md` (reading order + table row) and
  `PROJECT-STATE-2026-07-06.md` (timeline, document map, pending-decision funnel —
  red-team §10's open exit choice marked superseded pending signature; the
  "more analysis" playbook now answers with the KC table).
- **Operational wiring for a context-free orchestrator (any model):** `TODO.md` Step 0
  rewritten as the KC-0 signature block (Gate A + KC schedule + friction log + rival
  install, deadline 2026-07-13) with the **KC calendar table** and the
  agent-rules-at-a-failed-checkpoint (report + stop + decline — no agent ever
  archives/deletes); phase headers dated (KC-2/KC-3/KC-4); the Wave-3 joint THROWAWAY
  DAG-with-dollars deliverable (Exit B absorbed) made a KC-1 stay-alive condition;
  WP-S7 deadline = KC-1 + must record the first measured velocity number; WP-X9 moved
  to the Phase-4 tail; the Post-1.0 alerts block gated on KC-5. `PROJECT-STATE`
  (date-check-first rule, re-measured §1 numbers, "scheduled with teeth" §4 block,
  four §6 playbooks updated/added) and the project `CLAUDE.md` (schedule-of-record
  bullet) now lead every cold start to the KC calendar.

### 2026-07-10 · Phase-0 feasibility spike executed end-to-end (WP-S1…S7) + DOC-A…D recovery
- Ran the **entire** Phase-0 throwaway spike in one day via parallel background lanes,
  under CD-8 (no production code scaffolded). All output under `spike/` (THROWAWAY,
  git-excluded); `~/.claude/projects` + `spike/corpus` stayed read-only; no agent ran git.
  Gate A partially signed the same day (3/5 Step-0 boxes: CD-1…CD-10 + LB1/LB2, the KC
  schedule, approve-running-Phase-0).
- **Wave 1** — S1 hostile corpus (5 real sessions · 224 agents · ~66 MB, deliberately
  loaded with crashed-no-Stop, depth-2 nesting, mid-session PreCompact, two concurrent
  same-slug instances); X10 WORKLOG-discipline template.
- **Wave 2** — S2 ingest-primacy → **CD-1 = JSONL-PRIMARY confirmed** (edge accuracy
  100% ×5 sessions, 0/463 hook-sourced; discovered `<task-notification>` as a 3rd flat
  join path recovering compaction-evicted parent blocks); S3 token→agent join → **HARD
  KEY 6654/6654, zero heuristic** (discovered `queue-operation` as a 3rd structural
  schema that closes `run_in_background` spawns to 224/224); S4 hooks → **`SubagentStart`
  is not a real Claude Code hook** (never fires), only `UserPromptSubmit` leaves a
  footprint (37), compaction read from `compact_boundary` (30, all `trigger=auto`).
- **Wave 3** — S5 tree smoke gate **PASS 5/5** + EMP-1 resolved (**wave-partial ordering,
  not a total order**; max inverted Δt 0.003 s; `promptId` is a batch key not an ordinal)
  + concurrency (`69ac12d0` 103 agents vs `a362e15d` 57 — **two independent roots**, empty
  intersection); S6 reconciliation (**parent rollup 0.00%**, disjoint `message.id` sets;
  dedup 8540→3339 messages, naive over-count 2.4–2.7×; corpus ≈ **$345.91** over
  206,001,429 tokens) + the **THROWAWAY DAG-with-dollars render** (fused S5+S6, Exit B
  absorbed — a **KC-1 stay-alive condition**; it exists).
- **Wave 4** — S7 verdict → **new** `docs/analysis/phase0-verdict.md`: **CONDITIONAL GO
  ~90%** — the subagent DAG + dollar cost is mechanically reconstructable from
  `~/.claude/projects/*.jsonl` alone, zero inference, on the hostile corpus. Beyond the
  11-item gate the spike surfaced **three new production-parser MUSTs** (`<task-notification>`
  flat join · `queue-operation` 3rd join schema · `message.id` dedup + bucket/model
  pricing). First measured velocity number recorded for the roadmap §3 rebase.
- **DOC-A…D** (needed no Gate A): `recovered-source-material.md` (LOST-1…4),
  `ux0-design.md` (LOST-6), `open-decisions.md` (OPEN-1…9), the Satisfies column on the
  `concept-analysis-v2.md` CD table, and `testing.md` §5.1 negative catalogue (LOST-7).
- **All results are self-check / PROVISIONAL** — scored against machine inventories, not
  Ivan's hand-labeled trees. Filling the five `spike/corpus/sessions/*/LABEL-ME.md`
  (224 per-edge blanks) is the human act that ratifies the GO (KC-0/KC-1).

### 2026-07-11 · First commit & push to public origin; parser spec
- `docs/analysis/parser-spec.md` — **new**, the normative parser contract distilled from
  S1…S7: the **14-item requirements gate** (original 11 + the three new MUSTs), the four
  structural join paths, token→cost rules (dedup + bucket/model pricing), the
  self-referential depth-2 tree index, the amended EMP-1 wave-partial ordering, and the
  exact `docs/site` edits to apply **at scaffold time**. Design document only — scaffolds
  nothing; CD-8 still gates code.
- **First commit `9dfcc9c`** (79 files: `DONE/README/TODO` + all of `docs/`; clean
  English message, no AI attribution) **pushed** to `github.com/IvanBBaev/agenthropic`
  (**PUBLIC**, by Ivan's informed choice after the visibility discrepancy was surfaced).
  Pre-push hygiene: excluded `.DS_Store` and the top-level source `due-diligence/`
  (`.docx` was already excluded; an 825 KB source `.pdf` was leaking). Harness files,
  the throwaway `spike/`, and source docs correctly kept out.
- `docs/analysis/README.md` — indexed `phase0-verdict.md` + `parser-spec.md` (were
  dangling). `~/Development/CLAUDE.md` workspace map — added the missing `agenthropic`
  row (public, pre-code). CD-8 unchanged; still waiting on Ivan for KC-0 (2026-07-13).

---
_Each entry is also recorded in `WORKLOG.md` (the local-only session journal) with affected files._

---

## Appendix — the pre-1.0.0 change log (moved from CHANGELOG.md)

_Moved verbatim on 2026-11-25 (W5-PREP, OSS-4), when `CHANGELOG.md`'s `[Unreleased]`
section was condensed into the user-level `[1.0.0]` section. This is the full
per-change record from 0.3.0 to 1.0.0, with the work-package ids and the reasoning the
condensed section leaves out. The headings are the original `Added` / `Changed` /
`Fixed` groups; within each group the entries run roughly newest first._

#### Added

- Persisted ingest failure budget (ARC-5): migration 30 adds `ingest_failures`, a
  per-corpus snapshot of the watcher's retry budget (session, consecutive failed
  attempts, sanitized reason), replaced after every pass that changed it. A restart now
  restores it, so `/api/health` and `/api/cost/summary` report excluded and quarantined
  sessions before the first pass, a per-session read of a rejected session answers
  `409` instead of `404`, and a quarantined session no longer gets a fresh budget; each
  restored session is read once on the first pass. `coverage` on `/api/cost/summary`
  gains `sessionsStale`, the excluded sessions still in `totals` at an older extent, and
  the KPI strip says how many. The 2026-11-20 release rehearsal (on `ba6010b`) predates
  this change and does not cover it.
- Mutation follow-up (QA-9c): core tests now kill the remaining parser survivors from the
  QA-9 baseline — decoy blocks in the spawn and error-result scans (an `is_error` on a
  non-`tool_result` block, an `Agent` name on a non-`tool_use` block, an id-less
  `Workflow` block, a `workflow_id` on an `Agent` block, stray entries before the
  `toolUseResult` join block), the legacy join key read only from `progress` records,
  the usage-owner index limited to assistant records with usage, fork parents recorded
  only for forks, and the `null` / numeric shapes the compaction and cost-state type
  guards must refuse.
- Mutation follow-up (QA-9b): server tests now kill the read-model survivors from the
  QA-9 baseline — the `isEstimate` / `basis` and `interval` / `basis` literals checked on
  the read models themselves (the response schema serializes literals from the schema,
  hiding a wrong value on the wire), the sorted `hypotheticalModels`, the savings cache's
  unstamped sentinel against a session stamped `1`, `lateIngested.next` on a complete
  page whose last row is below the clock, and the `until` clamp for a `since` beyond
  the corpus.
- Mutation follow-up (QA-9a): core tests now kill the format-census and filename-pattern
  survivors from the QA-9 baseline — the literal known record types and usage keys, the
  sentinel keys, the 64-character value cut, object values, empty and non-string
  versions, first-version attribution, assistant-only usage, the anchored `agent-<hex>`
  patterns and the `wf_` workflow-directory prefix.
- Mutation baseline (QA-9): a one-off Stryker run over `packages/core` (parser, usage
  dedupe, cost) and the server read models, recorded in
  `docs/measurement/mutation-2026-11-19.md` — core 89.74 %, server 92.13 %, with the
  surviving mutants sorted into test gaps, message text and equivalent mutants. Not a CI
  gate; `RELEASE.md` §1 asks for a comparison run before each tag.
- Real-browser smoke (QA-7): `pnpm --filter @agenthropic/web e2e` boots the real server on
  the synthetic fixture corpus with the built SPA. Headless Chromium checks the five routes
  and one SSE update that reaches the page without a reload. It is a local pre-tag step in
  `RELEASE.md` §6.
- Release hook step (QA-12): `RELEASE.md` §6 has the owner fire the installed hook once from
  real Claude Code and confirm the delivery on `/api/health`, because the test suite replays
  the generated curl command with `fetch` and never runs it.
- Release bench step (QA-13): `RELEASE.md` §3 runs the corpus-scale bench on the release
  commit and records cold-replay and warm-tick times next to the previous tag's run, so a
  performance regression is caught before a tag instead of after it.
- Unpriced usage in the format census (DAT-8, DAT-9): `/api/health` `formatDrift` now
  counts, per Claude Code version, the usage blocks the pricing table has no rate for - a
  `speed` such as `fast`, a non-standard `service_tier`, a data-residency `inference_geo`, or
  a non-zero web search / fetch counter in `server_tool_use`. Those records are still priced
  as standard; the census makes the possible under-report visible instead of silent.
- Palette as CSS custom properties (UX-18): every colour of the stylesheet is a property on
  `:root`, so a light theme becomes one `prefers-color-scheme` override, and a gate test keeps
  colour literals out of the rules. The `waiting` status is now grey, as the ux0 design
  specifies and as the waiting chip already was, instead of purple.
- Dense-table dollar cells (UX-19): the cost tables show every amount in cents, so a column
  lines up on its decimal point. A non-zero sub-cent amount shows `<$0.01` (or `>-$0.01`),
  never `$0.00`, and its precise figure is in the cell's tooltip. KPIs keep four decimals.
- Memoised layouts (UX-17): the global DAG and the session tree are laid out once per served
  payload instead of on every clock tick, and the cost windows are cut once per summary and
  UTC day. The snapshot labels still age every tick; the layout and the windows change only
  when the payload or the UTC day does.
- Version parity in the gate (OSS-18): a server test checks that the root `package.json`
  and the five workspace manifests carry one version, and that the RELEASE.md §7 version
  check lists exactly the packages in `pnpm-workspace.yaml`.
- Dependabot major groups (OSS-13): packages that only work at matching majors get one PR
  per family instead of PRs that fail on their own. The families are vitest with
  @vitest/coverage-v8, eslint with @eslint/js, vite with @vitejs/plugin-react, and react
  with react-dom and their @types. `@types/node` majors are ignored: the types follow the
  Node pin, which moves by the Node support policy.
- Node 24 rehearsal (OSS-12): a non-required `node24` CI job runs the full gate (install,
  typecheck, web build, every suite with the coverage thresholds) under Node 24, with
  `.nvmrc` rewritten to `24` in its own checkout only. A "Node support policy" section in
  `docs/site/guide/running.md` states the rule (one LTS major at a time, today Node 22) and
  the three steps off Node 22 before its end of life on 2027-04-30.
- Server module split (ARC-4): the API reads moved out of `api/queries.ts` into one module
  per read model under `apps/server/src/api/read-models/` (`sessions`, `cost`, `dag`,
  `savings`, `changes`, plus the shared priced-CTE fragments); `api/queries.ts` is now a
  re-export of the same public names. The ops policy moved out of the composition root
  into `apps/server/src/ops/` (startup replay, tick-trouble state machine, ingest-failure
  and skipped-file reporting, daily backups, health fields, boot retention report);
  `index.ts` keeps the wiring and re-exports them. `db/migrations.ts` is frozen at
  migration 29: migration 30 onwards is one module per migration in
  `apps/server/src/db/migration-files/`, held to that convention by a test. Code motion
  only - no change to any query, response or schema.
- Cost view split (UX-16): `CostView.tsx` is now the orchestrator - the three reads,
  their state and the page order - and each section renders from its own module under
  `apps/web/src/views/cost/` (totals and window tiles, delegation savings, cost flow,
  breakdown tables, agent burners). No change to what the page shows.
- Sessions view (UX-11): one selected session now drives both the agent tree and the
  opt-in cost analysis - the separate per-row "analyse" selection is gone - and the
  "Changed since" reader moved to the Live view.
- Pricing drift alarm (DAT-10): the parser now reads Claude Code's own `cost-state`
  record from the main transcript and stores the latest valid snapshot in
  `sessions.cost_state` (migration 29). `GET /api/cost/reconciliation` prices that
  record's token counts with the current dated rates and compares them with Claude
  Code's own dollar figure, per model: `in-band`, `drift`, `unpriced` or
  `unverifiable`. Advisory only - it never changes a ledger figure.
- Money rounding rule (DAT-12): dollars stay doubles end to end and are rounded only for
  display. The ingest gate and the API are each held within a stated float bound of the
  exact total, checked against a BigInt pico-dollar oracle by a property test, a
  20,000-message long-horizon case and an early-rounding guard. See
  docs/site/architecture/cost-model.md, "The rounding rule".
- Historical-database upgrade matrix (QA-10): for every on-disk schema from 1 to head-1
  (16 is 0.3.0), a database with representative rows written the way that build wrote them
  is upgraded and compared with a fresh head database holding the same facts. Schema, every
  data row, Σ tokens, the rollup and the cost summary must match, and Σ $ must equal the
  raw-ledger price. See docs/site/contributing/testing.md section 6.7.

- Property tests (QA-8): fast-check properties for usage dedup (against a reference
  model), timestamp canonicalization (offset spellings, text order equals instant
  order), the parser's cache-write mapping and malformed-line handling, plus a
  byte-level fuzz of the JSONL line splitter and the tail cache's
  cached-read-equals-full-read guarantee. See docs/site/contributing/testing.md section
  6.6.
- Adaptive poll back-off (OPS-16): a corpus pass blocks the event loop for its whole
  duration, so after a pass longer than half the poll interval the watcher skips enough
  scheduled polls to keep the loop idle at least twice as long as the pass ran, capped at
  9 intervals (about 30 s at the 3 s default). A fast pass changes nothing. `/api/health`
  reports the current skip as `pollBackoffIntervals`, next to `lastTickDurationMs`.
- CI: a non-required `macos` job (QA-6) runs the whole `apps/server` and
  `packages/test-fixtures` suites on `macos-latest`, without coverage and behind the
  Node-major guard. The real-filesystem tests (corpus reader, backup/restore, retention,
  file modes) now run on APFS as well as Linux. `workflow-supply-chain.test.ts` pins the
  job's shape.
- Running guide: two troubleshooting entries (OPS-12). One covers `pnpm install --prod`:
  `start` needs the `vite` and `tsx` devDependencies, so the dev-tooling checkout is the
  only run path. The other recovers a `better-sqlite3` `NODE_MODULE_VERSION` mismatch
  after an install under another Node major, via `nvm use` and `pnpm -r rebuild
  better-sqlite3`, plus a load check that prints ABI `127`.
- Cost summary: `/api/cost/summary` now carries `sessionsWithMalformedLines` and
  `malformedLinesSkipped`, the corpus-wide count of transcript lines ingest skipped as
  invalid JSON (R13), and the cost view's honesty line says "N transcript lines in M
  sessions could not be read and were skipped" so the totals beside it read as a lower
  bound. Until now the count reached only `/api/health` `formatDrift`. Troubleshooting
  §6 gains the runbook entry (OPS-14).
- Contract parity tests (QA-11, ARC-10): every web fixture builder and the recorded P0
  payload of every guarded route are checked against the shared TypeBox schemas, and
  every single-leaf mutation proves the web guards are never stricter than the contract.
  TypeBox is a web devDependency only; the bundle is unchanged.
- Watchdog clock-jump guard (OPS-21): after a Mac sleep or an NTP step forward, the
  corpus watcher sees the wall clock run ahead of the monotonic clock by more than 30 s
  and measures each agent's silence from the wake, so `working` agents get one full
  watchdog window instead of all flipping to `unknown` at once.
- Sessions view: a search box (session id or project slug) and a status filter, both
  applied by `GET /api/sessions` through the new optional `q` and `status` parameters,
  with `total` counting the matching sessions; and a "Load older sessions" button that
  grows the one list read 50 rows at a time up to the 200-row page cap (UX-12).
- **Narrow-screen layout (UX-13).** Below 800px the sidebar becomes a wrapping top nav,
  the header wraps, the Sessions split stacks into one column, and wide tables and
  charts scroll inside the view instead of widening the page. This is for reaching the
  dashboard from a phone over the tunnel.
- **Keyboard focus ring and skip link (UX-14).** Every control now shows one focus ring
  when it is reached from the keyboard. The ring is drawn outside the control, so it
  stays visible on the blue buttons, and the token input no longer removes it. A **Skip
  to main content** button comes first in the tab order and moves focus into the open
  view without changing the route.
- **Code of Conduct and sponsor button (OSS-15).** `CODE_OF_CONDUCT.md` adopts the
  Contributor Covenant 2.1. A report goes through a GitHub issue that asks for a private
  channel, the same route `SECURITY.md` uses, because the project publishes no contact
  email. `.github/FUNDING.yml` lists the three sponsor links from the README, so GitHub
  shows its Sponsor button.
- **Optional off-host backup mirror (OPS-17).** Set `DASHBOARD_BACKUP_MIRROR_DIR` to an
  absolute path (a Time Machine volume, a NAS mount) and every daily backup is also
  copied there, 0600, via a `.partial` file and a rename. The server never creates or
  prunes the mirror; a failed copy is logged and reported, and stops nothing.
  `/api/health` gains `lastBackupAgeSeconds`, `lastMirrorAt` and `lastMirrorError`.
- **Self-observability on `/api/health` (OPS-20).** The real server now reports
  `rssBytes` (resident memory), `eventLoopLagP99Ms` and `eventLoopLagMaxMs` (how late the
  event loop ran a 20 ms sampling timer over the last complete 60 s window) and
  `sseClients` (open `/api/stream` connections). A blocked loop shows here before a hook
  times out. A server built without the wiring omits all four.
- **Pinned CI supply chain and an update policy (SEC-9, OSS-10).** Every GitHub Action
  now runs from a full commit SHA with its release in a trailing comment, instead of a
  movable major tag. A new `.github/dependabot.yml` proposes weekly updates for the
  Actions and the npm workspace: minor and patch bumps grouped, majors one per PR.
  `apps/server/test/workflow-supply-chain.test.ts` fails on an unpinned `uses:`, on one
  Action pinned to two SHAs, or on a CI install without `--frozen-lockfile`.
- **Explicit input bounds on the HTTP surface (SEC-7).** A hook payload nested more
  than 64 containers deep now gets `400` ("Hook payload nests deeper than 64 levels.")
  instead of a stack-overflow `500`, and nothing is stored. `bodyLimit` (1 MiB) and
  `maxParamLength` (256, up from Fastify's 100) are set and tested, not inherited.
  `topTierModel` is capped at 256 characters. Session and agent ids longer than 256 in a
  hook payload are no longer lifted into the `events` projection.
- **Dashboard token generator and hand-typed-token refusal (SEC-6).**
  `pnpm --silent --filter @agenthropic/server token:generate` prints 32 random bytes as
  base64url, ready to redirect into an untracked file. Startup now also refuses a token that
  repeats one short unit or uses fewer than 6 distinct characters, and every refusal names
  the generator. The 16-character minimum is unchanged.
- **Dashboard UX minimum (R21, UX-1/2/3/5/6/8/9).** A session has its own link
  (`#/sessions/<id>`), and Live cards link to it. The Live board now groups sessions into
  Needs attention / Running / Recent bands with a coloured edge, and it hides empty bands and
  zero status buckets. An open session tree follows agent status changes over SSE without a
  refetch. Every tree node prints its tokens and dollars. Sessions show their local start
  time and duration, grouped by local day. The Cost page leads with Today, Last 7 days
  (local time, read from `/api/changes` at local midnight) and Saved by delegation (all
  time). Caveat paragraphs fold into a headline plus a `<details>` disclosure that keeps
  every sentence. Banners that say the data is wrong stay banners.

- **Opt-in real-corpus contract suite (R17, QA-2).** `AGENTHROPIC_REAL_CORPUS=~/.claude/projects
  pnpm test:real` ingests a real Claude Code projects directory (one or more roots) into a
  throwaway database and asserts the moat contracts on it: zero failed sessions, P0-1 exact
  per message and bucket against an independent reader of the very bytes the ingest read,
  every usage row attributed to the transcript that carried it, and no subagent without an
  edge. An optional `AGENTHROPIC_REAL_CORPUS_CENSUS` file ratchets the edge census so
  attribution can only improve between runs. It prints counts only, never content, and stays
  out of `pnpm test` and CI.

- **Operator pricing CLI with an audit trail (R15, DAT-4, owner decision D3).**
  `pnpm --filter @agenthropic/server pricing` lists the dated rate table (`list`), shows
  which stored tokens no rate covers and from which day (`unpriced`), writes dated rates
  for one model (`set`, all five buckets for a model with none, refused while the server
  runs) and prints the write history (`audit`). Each changed rate writes one row in the
  new append-only `pricing_audit` table (migration 27) with the rate it replaced. A model
  missing from the seed no longer waits for a release.

- **Threat model covers the review's gaps (R26, SEC §4).** `docs/site/security/threat-model.md`
  §6 states availability under authenticated hostile content, data at rest against other
  local accounts, the token as an ambient secret in Claude Code's environment (who can read
  it, what a leak grants) and the scope of hook redaction, each with its open v1.x/v2.0
  items. `SECURITY.md` now puts superlinear per-request cost (ReDoS, unbounded recursion on
  the hook path) in scope.
- **Hook receiver stays responsive during the startup replay (R20, OPS-8).** Replay passes
  are now capped at 32 MiB of transcript as well as 25 sessions (a larger session is read
  alone), and the replay pauses 10 ms before every pass instead of one `setImmediate` turn,
  so a hook delivery that arrives mid-replay is stored before the next pass instead of
  timing out against the hook's 3-second `curl` limit.
- **Transcript format-drift census (R13).** `/api/health` gains `formatDrift`: the Claude
  Code versions seen per session, and per version the unknown record types, unknown
  `usage` keys and all-zero usage records — so an upstream rename that would read tokens
  as zero shows up before the dollar figures go wrong. Both facts are persisted per
  session (migration 26). A non-JSON transcript line is now skipped and counted
  (`malformedLinesSkipped`) instead of quarantining the whole session.
- **Transcript retention modelled (R12).** At boot the server reads Claude Code's
  `cleanupPeriodDays` from `settings.json` (`$CLAUDE_CONFIG_DIR` honoured) and logs it:
  info at 365 days or more, a warning below that, when unset (Claude Code's 30-day
  default) or when unreadable. A test pins that re-ingesting after a transcript was
  deleted keeps every projected row. The docs no longer claim the projection is
  replayable without bound: it is replayable only within the transcript window, and the
  database and backups are the record past it.
- **SQLite maintenance (R19).** Every connection sets `synchronous = NORMAL` and
  `busy_timeout = 5000`; the daily backup cycle ends with `wal_checkpoint(TRUNCATE)`
  whatever the backup did (busy or failed checkpoints are logged, never thrown). New
  offline command `pnpm --filter @agenthropic/server db:vacuum`: refuses while a server
  answers on `DASHBOARD_PORT`, keeps a verified `pre-vacuum-<timestamp>.db` backup, then
  vacuums and reports the space given back. No automatic `VACUUM` — it would block the
  single-connection server.

- **Browser hardening headers and a Host allowlist (R18).** Every response, SSE
  included, now carries
  `Content-Security-Policy: default-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'`,
  `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer`. A request whose `Host`
  hostname is not `127.0.0.1`, `localhost` or the hostname of a
  `DASHBOARD_ALLOWED_ORIGINS` entry gets `421` on every route, before the token gate,
  which blocks DNS rebinding. A front end that forwards the browser's Host unchanged
  now needs its `DASHBOARD_ALLOWED_ORIGINS` entry for the whole dashboard, not only for
  the stream.

- **Explicit test timeouts in every package.** Each `vitest.config.ts` sets
  `testTimeout`/`hookTimeout` (server 60 s, web 30 s, the pure packages 15 s) instead of
  Vitest's 5 s default, which timed tests out on a loaded machine. No retries.

- **The per-file corpus read cap is configurable and defaults to 256 MiB** (was a fixed
  64 MiB). `DASHBOARD_MAX_FILE_MIB` (1-511) sets it; the watcher and the cost-analysis
  provider share the value. The first real-corpus boot had skipped five main transcripts
  of 79-170 MB; they are now read. A file over the cap is still skipped and its session
  marked `partial`, as before.

- **The RELEASE §5 drill is now one command.** `pnpm --filter @agenthropic/server
  drill:restore` backs up the server's database read-only with the shipped
  `backupDatabase()`, restores it with `restoreDatabase()` into a scratch directory and
  compares every table's row count. It keeps the backup as `backups/drill-<ts>.db`
  (0600, never pruned) and warns when the database is behind the build's schema. It
  replaces a `node -e` snippet that read the stale repo-root database and wrote 0644
  copies.

- **Health reports what the server is doing, not only that it is up (R11).**
  `GET /api/health` gains optional fields: `lastTickAt` and `corpusTrouble` for the
  corpus watcher, `lastBackupAt` and `lastBackupError` for the daily backup (seeded at
  boot from the newest backup file), `dbBytes` and `walBytes`, and `hookDeliveries`
  (`stored`, `duplicate`, `unauthorized`, `rejected`, `failed` since boot). A rising
  `unauthorized` count is the first visible sign of a hook holding a stale token.
  `status` keeps its two values. The server logger is now on, at the level set by the
  new `DASHBOARD_LOG_LEVEL` (default `warn`, `info` for one line per request).

- **Atomic, verified backups and schema guards (R9).** A backup is written to
  `<name>.db.partial`, checked with `PRAGMA integrity_check` and only then renamed, so a
  crash or a corrupt copy never leaves a file that retention counts as the newest backup.
  The boot refuses a database written by a newer build (a `schema_version` id this build
  does not know) instead of running against an unknown schema, and takes a verified
  `agenthropic-<timestamp>-pre-migration-v<from>.db` backup before it migrates an existing
  database; a failed backup stops the boot before any migration. `restoreDatabase` also
  refuses a file without `schema_version` or with a newer schema. A backup at every boot is
  not part of this change.

- **Unpriced models are projected, not refused (R2).** A session whose model has no
  `model_pricing` row in force used to fail ingest whole with a `PricingError`, so one new
  model id hid every token of every session that touched it. Ingest now prices through
  `priceUsage`: the session is stored, the uncovered tokens contribute `$0` and are served
  as `unpricedTokens` as before, the startup replay logs
  `corpus replay: N tokens have no price row in force`, and the Cost page shows a banner
  naming each unpriced model. Ingest still halts on a malformed pricing table or a
  `claude-haiku-5-5` request over its 100,000-token base tier (a tier dimension, R2b, is
  still to come). `GET /api/sessions/:id/cost-analysis` still answers `422` on an unknown
  model. The `RELEASE.md` §6 real-corpus boot now treats that warning as a red box.

- **launchd service installer (R1 / OPS-1).** `node scripts/service-install.mjs` prints,
  and with `--write` writes, a per-user launchd agent that starts the server at login and
  restarts it after a crash. The plist is `0600` because it holds the token. It pins an
  absolute Node 22 path and runs the source as one `node --import <tsx loader>` process,
  so a `launchctl bootout` reaches the server instead of a wrapper. The script
  never runs `launchctl`; it prints the commands instead.

- **Observed outcome causes on the Live board (D9).** Every session summary from
  `GET /api/sessions` now carries `outcomeCauseCounts` — all six cause buckets
  (`concurrency_limit`, `user_interrupt`, `permission_failed`, `dispatch_unavailable`,
  `terminated_early`, `unclassified`), always present, counting the session's agents whose
  `outcome_cause` holds that value. Agents with a NULL cause count nowhere: no observed outcome
  is not success, so the buckets need not sum to `agentCount`. Each Live card adds one
  plain-text line — `Observed agent outcomes: concurrency_limit 19 · terminated_early 1.` —
  with the causes verbatim and no colour, and shows nothing when every bucket is zero. No
  migration: the column exists since migration 17. Closes the WP-U13 UI half.
- **Opt-in Telegram alerts (v2.0 alerting core).** Set `DASHBOARD_ALERTS_CONFIG` to the absolute
  path of a JSON file of targets and rules and the server raises three kinds of alert: a session
  whose priced cost reaches a dollar threshold, an agent the watchdog marked stuck, and an agent
  that ended in error. Each condition fires once per session or agent. Alerts go to a Telegram
  chat with retry and backoff and a per-chat rate limit. The bot token is held only by reference
  (`env:NAME` or a `file:` path that only its owner can read). It is never stored, logged or
  streamed, and the only host the server ever calls is the Telegram Bot API. With the variable
  unset nothing changes, and a bad file or an unresolvable token stops startup with a message
  that names the problem, not the value. Turning a rule on alerts only on activity from then on,
  never on history. Ships in v1.0.0 off by default (owner decision 2026-10-29, `RELEASE.md` §4).
  Setup: `docs/site/usage/telegram.md`.
- **The Sessions view now answers "what changed since X".** A "Changed since" form reads
  `GET /api/changes` for a chosen UTC day and lists the changed sessions as plain text. It states
  the served `(since, until]` event-time window and the totals for the whole window, and, when
  they apply, that the list is a slice, how many tokens fell outside the listed sessions, and how
  many undated rows no window can include. Nothing is fetched until the reader picks a day (D11).
- **Synthetic WP-X1 pathology corpus.** `packages/test-fixtures` adds `crashed-no-stop` (transcripts
  end mid-turn, the spawn never gets a tool_result, no Stop) and the `concurrent-instance-a`/`-b`
  pair (same slug, interleaved timestamps, look-alike spawns 2 ms apart). A typed
  `PATHOLOGY_MANIFEST` maps all four pathologies to their fixtures, and a self-test fails on a
  pathology with no fixture or an entry naming a missing one. The synthetic hierarchy corpus is
  now 14 edges over eleven fixtures, all reproduced (D14).

- The event stream is resumable: the server keeps the last 256 frames and, when a browser
  reconnects with `Last-Event-ID` (which `EventSource` sends by itself), replays the frames it
  missed before live frames resume. A longer absence, or a reconnect across a server restart,
  can still miss frames; the dashboard keeps reporting those as a stream gap.
- `GET /api/changes` names the sessions a chained caller would otherwise miss (S-1). Every reply
  carries `ingestCursor`, an ingest-order high-water mark kept by a new migration (22): a session
  is stamped whenever it, or one of its agents, usage rows or edges, materially changes. An
  identical replay rewrite does not stamp it. Passing the cursor back as `after=` adds
  `lateIngested`, the sessions stamped since then that fall outside the event-time window
  (`{ after, total, sessionIds, next }`, capped at `limit`). The window, its totals and its
  invariants are unchanged; delivery is at-least-once, deduped by session id.
- `DASHBOARD_ALLOWED_ORIGINS` (C-2): an opt-in, comma-separated list of exact origins the
  `/api/stream` same-origin check admits next to the loopback origin, for a `tailscale serve`
  front end or an SSH forward onto a different local port, which otherwise get a `403` on the
  stream. Empty by default, so the check is unchanged; every entry must be an exact `http`/`https`
  origin or the server refuses to start (`*` and `null` never pass). The token and the loopback
  bind are untouched.
- The parser reports which Claude Code versions wrote a session (`claudeCodeVersions`), for
  provenance only; parsing still branches on directory shape, never on the version.
- Security gate: `pnpm run gate:spawner` now enforces no-SSRF, the half of `WP-F5` that was
  never built. Server-process source (`apps/server/src/`, `packages/*/src/`) fails CI on
  `fetch(`, a node network module (`http`, `https`, `http2`, `net`, `tls`, `dgram`, `dns`), an
  HTTP client package import, a `WebSocket` or `EventSource` client or `XMLHttpRequest`, and
  the server and library manifests may not declare an HTTP client package. Browser code and
  tests stay out of scope by path. The OK line now also reports how many server-process files
  were checked (93 today, all clean).
- `GET /api/changes` reports what the corpus poll found since a given moment: each session is labelled `new`, `updated` or `unknown`, with a counter for each, so a client can tell "nothing changed" from "cannot tell" (`ChangesDto` in `packages/shared`).
- Failed agents are classified: migration 17 adds `agents.outcome_cause`, written from the transcript's terminal record with six causes (`concurrency_limit`, `user_interrupt`, `permission_failed`, `dispatch_unavailable`, `terminated_early`, `unclassified`); only `terminated_early` promotes an agent to `status: error`, a status that previously had no producer, and the cause travels on the session-tree and global-DAG wire as `outcomeCause`.
- The server serves the built dashboard from its own loopback port, so one origin carries both the API and the page; documented in the running guide.
- Hooks installer: entries are written with `async: true` and `timeout: 5` and call `curl --silent --show-error`; an existing entry is classified as ours, ambiguous or foreign, and an ambiguous one stops the installer without echoing the command it could not classify.
- Dashboard: an error boundary around every view, runtime guards on the DTOs a view renders, a snapshot-age stamp on the Sessions and DAG views that escalates aged provenance, a "Re-check server" button, and a stream-gap banner when the event stream's last event id shows that frames were missed.
- Cost view: the "Today (UTC)" tile distinguishes measured, not measured and lower bound (naming the UTC hour it was observed), the top-sessions table states in dollars what it covers and what it does not, the hub node's hover and prose carry both drawn sides and their gap when they disagree, and the sankey's text alternative lists its caveats first.
- Live view: a status frame dropped while the first snapshot was in flight triggers exactly one re-read of the snapshot once it lands, `lastActivityAt` never moves backwards, and per-session counts are capped at the served ceiling.
- Token screen: the token never appears in an error message, the three server verdicts (rejected, unreachable, malformed) are told apart, storage access is guarded, and an empty submit is handled.
- Tests: the five daily questions answered over HTTP in the P0 suite, dated pricing with two effective rates in the P0 harness, rollup equivalence, seed and trigger-order suites, migration checksum pins, and a static-site suite; the corpus benchmark takes `--records` and `--record-bytes` and no longer projects beyond what it measured.
- The connection chip counts consecutive failed reconnect attempts from the second one on:
  `○ reconnecting (attempt 2)`, or `○ connecting… (attempt 2)` for a stream that never opened.
  The count sits inside the label, so it reaches the polite live region; the SSE client exposes
  the ledger as `failedAttempts` and the state handler receives it as a second argument.
- The session tree lists each agent's observed outcome cause verbatim in an
  "observed agent outcomes" list beside the picture, for any agent whose `outcomeCause` is
  non-NULL whatever its status. NULL renders nothing, never "ok"; a value the client does not
  recognise renders as `unrecognised (<raw value>)` with the raw value kept.
- `GET /api/cost/summary` states the population its `topSessions` slice was cut from: two required
  fields, `sessionCount` (every session with usage in the rollup, priced or unpriced) and `hasMore`
  (`true` when the slice is shorter than that count), so a client can print "5 of 51 sessions"
  instead of hedging that five might be the whole corpus. The shared schema refuses the old shape.
- Measurement: `docs/measurement/cold-replay-2026-09.md` records five cold-replay runs at the real corpus's per-session shape (81.68–92.29 s at 61 sessions × 26.80 MiB; 61.65 s at the 2026-09-01 shape) with their command lines, a sizes-only census and the raw harness logs under `docs/measurement/runs/2026-09-09/`; the figures are marked unratified and the earlier synthetic band stays until the owner ticks BENCH-SHAPE.
- Migration 18 seeds explicit five-bucket rates for `claude-opus-5` and `claude-fable-5-1` at the seed's floor, copied from the platform pricing page (fetched 2026-09-10; PROVISIONAL like the rest of the seed). Fable 5.1's cache-read rate is 0.025× input, so the seed's 0.1× derivation was not reused; `model_pricing` now holds 35 rows for seven models, and the migration's upsert converges a hand-written row at the same instant instead of aborting.
- Retention is wired on the signed v1.0 policy: `events` rows older than `DASHBOARD_RETENTION_EVENTS_DAYS` (default 90) and backup files older than `DASHBOARD_RETENTION_BACKUP_DAYS` (default 30, never below the newest `DASHBOARD_RETENTION_BACKUP_KEEP_MIN`, default 7) are pruned by a runner chained after each successful daily backup; `0` disables a rule, `token_usage` is never pruned and a set `DASHBOARD_RETENTION_TOKEN_USAGE_DAYS` refuses to start; boot logs a dry run and deletes nothing.
- LABEL-ME labelling kit: `pnpm --filter @agenthropic/test-fixtures render-claims -- <template id>` renders one evidence page per hierarchy claim (both transcript records, the parser's own reading and the fields it matched) into a git-ignored `.render/` directory, read-only over the local `spike/` corpus, and exits 1 printing `substrate unavailable` (lowercase; the hierarchy gate's own line is the uppercase `SUBSTRATE UNAVAILABLE - not measured`) where that corpus is absent.
- Time-to-understand kit: `docs/measurement/time-to-understand-log.md` §0 holds a launch line proven to boot against the real corpus with a scratch database, a sizes-only session pre-selection and the observed boot figures; the gate stays UNSIGNED until the owner runs the protocol.
- Migration 19 seeds five-bucket rates for `claude-opus-5-5` (input 4, output 20, cache read 0.2,
  five-minute cache write 5, one-hour cache write 8 USD per MTok, effective 2026-01-01), copied
  from the platform pricing page on 2026-09-26 and PROVISIONAL like the rest of the seed. On the
  owner's corpus the schema-18 boot refused 27 of 61 sessions at the pricing halt gate, every one
  of them on this id; the schema-19 boot admits 61/61 with no `unknown model id` line
  (`docs/measurement/time-to-understand-log.md` §0.6–0.7). The gate itself is unchanged: the
  cure for an unknown id is a price row, never a relaxed check.
- Migration 20 corrects `claude-sonnet-5` from the seed's 3 / 15 to the official rate (input 2,
  output 10, cache read 0.2, five-minute cache write 2.5, one-hour cache write 4 USD per MTok),
  read from the platform pricing page on 2026-09-26, which says the $2 / $10 launch price is now
  standard and the scheduled increase to $3 / $15 will not occur. Every Sonnet 5 dollar shown
  before it was 1.5x too high. The five seeded floor rows are rewritten in place rather than
  superseded by a later-dated row, so the cancelled price never becomes history; no row is
  added (still 40), a Sonnet 5 row an operator wrote at another instant is untouched, and stored
  usage re-prices on the next read without a re-ingest. PROVISIONAL like the rest of the seed.
- Tests: `apps/web/test/realtime-wire-shape.test.ts` pins the two hand-narrowed sibling arms to
  the shared types as it already pinned `ingest-failed`. An exhaustive `satisfies
  Record<keyof AgentStatusChangedEvent, true>` field list makes a field added to, removed from or
  renamed in the shared schema a compile error in `apps/web`, and a drop-one-field sweep proves
  `isAgentStatusChangedEvent` refuses a frame missing any of them; a `SessionIngestedEvent`-typed
  frame pins the one field `ingestedSessionId` reads. Each pin was mutation-checked (a field
  added, `sessionId` renamed, the guard's `agentId` check removed): all three went red.
- Tests: regression cases for the spawner-gate audit holes AU-1..AU-5 and the installer's
  symlink-safe main-module check AU-6 (9 cases, red-proven against the pre-fix scripts).
- Tests: package-root pruning in the spawner gate (AU-3; source, census and manifest walkers plus
  a green control) and the installer's no-overwrite backup name (6 cases, red-proven against the
  pre-fix scripts).
- Tests: cache-write coherence across mixed partial shapes (C-4, 5 cases), the self-parent guard
  on all three join paths (C-6, 3), instant-ordered timestamp merges (S-2, 8) and the auth
  scheme's case (C-1, 6), all red-proven against the pre-fix code; one case documenting the S-1
  late-ingest limitation (since replaced by the cursor tests). The P0 reconciliation's independent reader now applies NN2 and the C-4
  pair rule too.
- Tests: `packages/core/test/transcript-timespan.test.ts` pins the C-3 min/max span (out-of-order,
  backwards, offset spellings, instant tie, unparsable in any position; 5 cases, red-proven).
- Tests: the C-2 origin allowlist — exact-match semantics in `isAllowedOrigin` (4 cases), the
  `DASHBOARD_ALLOWED_ORIGINS` parser (3 cases, 11 refused spellings) and an allowlisted origin
  opening a real stream while a foreign one still gets `403`; all red-proven.
- Tests: the S-1 cursor — a late-ingested older session named in `lateIngested` and not in the
  window, a chained third call empty, identical rewrites and `INSERT OR IGNORE` leaving the cursor
  still, child-row changes re-stamping their session, paging by `next`, a cursor ahead of the
  clock, `400` on a bad `after`, four new invariant violations; migration 22's backfill, triggers
  and `CHECK`s; its checksum pinned (tsx and vitest agree, 17 of 22). These replace the S-1
  limitation case.
- Tests: `apps/server/test/api-dag.test.ts` pins that a dangling `orchestration_edges` row, an
  edge naming an agent id with no stored row, is counted in `totalEdges` but never returned, with
  `truncated` still `false`; `api.md` says the same, so a client reads the edge gap from the two
  edge counts and not from the flag, which speaks only for the node cap.

#### Changed

- The owner of a message id shared by two sessions no longer depends on ingest order
  (DAT-15). A resume or fork copies history lines verbatim, so two session files can
  carry the same message. The first session ingested used to own it, so a rebuilt
  database could attribute the spend differently. Now the earlier-starting session owns
  it, a known start beats an unknown one, and a tie goes to the smaller session id. When
  the owner arrives after the other copy was stored, it takes the message over: the
  stored rows are replaced, the previous owner is reported as changed on `/api/changes`,
  and the collision still counts in `crossSessionUsageCollisions`. Global token totals
  were already order-independent and stay the same.
- The live board and the open session tree coalesce ingest refetches (UX-15). A burst
  of `session-ingested` frames used to re-read the session list once per frame. Now
  the first frame re-reads at once and the rest of a 2-second window fold into one
  trailing re-read, so the last ingest of a burst is still shown.
- The per-row price lookup is pinned to an index seek (DAT-13). A test reads the
  query plan of the priced-usage query and fails if SQLite ever scans or sorts
  `model_pricing` for it. The existing primary key `(model, bucket,
  effective_from)` already serves the lookup, so no new index was added.
- **`@agenthropic/shared` splits off its node-only and test-only code (ARC-12).** The root
  entry, which the SPA imports, no longer re-exports the `node:crypto` security primitives
  or the in-memory test doubles. They moved to two subpath entries:
  `@agenthropic/shared/node` and `@agenthropic/shared/testing`.
  `packages/shared/test/entry-points.test.ts` walks the root entry's module graph and
  fails if a `node:` import or a test double comes back.
- **CI also runs on a pushed `v*` tag (OSS-11).** Until now a tag push started no run,
  so the post-tag "CI green on the tag ref" check named a run that did not exist.
  `timeout-minutes` and the cancel-superseded `concurrency` group were already in place;
  `workflow-supply-chain.test.ts` now pins all three.
- **SSE frame ids carry a boot id, and the dashboard re-reads on a server restart
  (ARC-7).** Ids are now `<bootId>-<n>`, with a random 12-hex boot id per server process,
  instead of a bare counter that restarted at 1. A client resuming with an id from another
  boot (or a legacy bare number) is replayed the whole buffer instead of the frames after a
  number that meant something else. The dashboard reads a boot change as a restart, not a
  gap, and bumps its replay epoch, so the DAG, cost and sessions views re-read the corpus.
  Frames the old process published before it died are still gone with it.
- **`tsx` is pinned to an exact version, 4.23.0 (ARC-2).** Every stored migration checksum
  was produced by the tsx/esbuild transform, so a printer change in a tsx bump would make
  every existing database refuse to boot. `apps/server` and `packages/test-fixtures` used a
  caret range (`^4.20.0`) held only by the lockfile. `apps/server/test/tsx-pin.test.ts`
  fails on a range, on consumers that disagree, or on an installed copy that is not the pin.
  Residual: tsx's own esbuild range is held by the lockfile (`--frozen-lockfile` in CI), with
  the checksum stability test as the backstop.
- **The real-corpus contract tolerates only provably unanchorable orphans.** The R17 suite
  used to require 0 orphan subagents, which a corpus holding one honest orphan can never
  satisfy without inventing a parent. It now requires 0 *anchorable* orphans. A parentless
  subagent passes only when an independent read of the raw bytes shows that no join path in
  parser-spec §4.1 has anything to join on: no directory parent, no sidecar anchor, no task
  notification, no foreign mention of its hex, and no foreign mention of its first record's
  `promptId`. Such orphans are printed by count and id. Every other orphan still fails, and
  so does a subagent with a parent but no stored edge (parser-spec §4.1, amendment
  2026-11-19).

- **README, docs landing page and release checklist rewritten (R22, OSS-3/4/6/8).** The README
  leads with a five-line Quickstart, explains why hooks matter, and lists what agenthropic
  refuses to report. The docs landing page describes the current tree instead of the pre-code
  plan. `RELEASE.md` now keeps every box unticked until the release commit and states no
  counts. It also gains steps for private vulnerability reporting, the docs-site truth pass,
  the version bump, the CHANGELOG cut and `gh release create`. The rehearsal history moved to
  `DONE.md`.

- The default port is now 7341 instead of 4317. 4317 is the OpenTelemetry OTLP/gRPC port, so a
  local collector or Claude Code's own telemetry export would take it first. The server, the hooks
  installer, the Vite dev proxy and the docs move together. To upgrade an install that already
  has hooks, either re-run `node hooks/install.mjs` or keep the old port with
  `DASHBOARD_PORT=4317` and `--port 4317`.
- **Nothing is published to npm, and the docs now say so (D7, 2026-10-30).** The README and the
  0.3.0 notes said the root `agenthropic` package was on npm carrying documentation only; the
  registry has no such package (`npm view agenthropic` → E404). The root `package.json` is now
  `private: true` and its `publishConfig` is gone, so an accidental `npm publish` is refused;
  the README states plainly that agenthropic is installed from a checkout only.

- Docs truth pass, second round: `README.md` and the site count twenty-one migrations everywhere
  the count appears; the data-model pricing row names migrations 19 (`claude-opus-5-5`) and 20
  (`claude-sonnet-5` re-priced to the official page); the padded-token startup refusal is on
  `running.md`, `configuration.md`, `hooks-installer.md`, `security/model.md` and `SECURITY.md`
  beside the two refusals it joined; `api.md`'s stream row lists the fields of `session-ingested`
  and `agent-status-changed`; `SECURITY.md`, `security/model.md` and the CD-10 ADR describe the
  three redaction rules and the gate's native-layer patterns; `hooks-installer.md` documents the
  port and `~` refusals. Every change is a dated amendment.
- A comment on the unscoped priced CTE in `apps/server/src/api/queries.ts` records the verified
  `EXPLAIN QUERY PLAN` (the per-session index is used by all three callers, identical to an
  explicitly scoped CTE), so the next reader does not re-open the question.
- A startup replay that a corpus read error cut short now says in the log which scheduled poll
  ended the replay phase, and on what. The poll that drains the sweep logs
  `corpus replay: the scheduled poll finished the sweep a read error cut short - health now says 'ok'.`;
  a poll that still cannot read the corpus logs an error naming the reason and saying that the
  sessions the sweep did not reach are still owed and land through the scheduled poll, in capped
  passes, once the corpus reads again. Until now the ending was silent: the boot log said the
  corpus could not be read, `/api/health` later said `ok`, and nothing said which poll ended the
  phase or how much of the corpus it ended on.
- Docs truth pass: `api.md` lists `partial` and `usageRecordsDropped` on every payload that
  carries them and describes the stream's frame order with the `Last-Event-ID` replay; the pages
  that still called resumability "not implemented" now describe the bounded 256-frame replay; the
  ingest pages describe the startup replay as capped watcher passes and the replay checkpoint store
  as always wired by the server; the cost-analysis endpoint counts seven answers; `409` appears
  on every page that lists the per-session read statuses; the honesty note counts five places; the
  tick outcome table carries `pending`; and the migration count reads twenty-one. Every change is
  a dated amendment that quotes the sentence it replaces.
- **Docs record the 2026-09-30 owner decisions from the WP audit (D12–D19) as dated amendments.**
  The session tree stays a layered SVG refreshed on demand (WP-U7); an unknown model halts ingest,
  and `RELEASE.md` §6 gains a [HUMAN] pre-tag pricing-page re-read plus real-corpus boot instead of
  a CI staleness gate (WP-C6, WP-C1); WP-C2 is met without a `PricingProvider` interface; the
  WORKLOG presence check is dropped (WP-X10); the X5 red-run demonstration is recorded as pending;
  and `token_usage.is_compaction_baseline` is documented as reserved.

- `/api/cost/summary` is served from the `token_usage_rollup` materialization rather than computed over `token_usage` on every request; an equivalence suite pins both paths to the same answer.
- `packages/shared` drops its unused `*Row` interfaces; `types/rows.ts` becomes `types/enums.ts` with named exports.
- `formatUsd` floors sub-cent amounts symmetrically on both signs and prints `cost unreadable` for a non-finite figure; `formatRelativeTime` tolerates 90 s of clock skew and names anything further ahead as `ahead of this clock` instead of `just now`.
- The spawner gate refuses symlinks, checks every manifest for forbidden direct dependencies and reports its denominators; the licence gate reports the `caniuse-lite` CC-BY-4.0 exception as not allowlisted rather than folding it into the allowlist.
- The realtime contract test asserts which schema arm accepted each event, not only that one did.
- The realtime event union is closed: `ingest-failed` has its own typed arm (`IngestFailedEventSchema`,
  `payload: { sessionId, reason, attempt ≥ 1, willRetry, occurredAt }`, no extra properties on
  either level) and the generic `{ type: string, payload }` catch-all arm is removed along with
  its `GenericRealtimeEvent` type. The bytes on the wire do not change; the SPA re-exports the
  new type and pins its hand-written narrowing to it, so the envelope can no longer drift
  silently.
- Documentation retires the `~137 s` startup projection (wrong by 3.4-3.9x against a measured run) and labels the 34.87-39.92 s replay band as synthetic: the benchmark corpus averages 7.04 MiB per session where the real one averages 26.19 MiB.
- Documentation re-synced with the code on 2026-09-18/19: the data-model page names eighteen
  migrations and ten built tables, every summary blurb carries the signed retention policy, the
  API page lists twelve routes with `/api/cost/delegation-savings`, `/api/changes`,
  `outcomeCause` on tree nodes and the optional `coverage` block on the cost summary, the
  governance open item is closed, stale counts are re-dated and `SECURITY.md` names 0.3.0. On
  the docs site, fifteen `.md` links whose text wrapped onto a second source line are joined
  onto one line (`jekyll-relative-links` 0.6.1 does not rewrite a wrapped link, so the live
  pages carried raw `.md` hrefs), thirty-five links from `docs/` to repo-root files
  (`README.md`, `CONTRIBUTING.md`, `TODO.md`, `DONE.md`, `RELEASE.md`, `SECURITY.md`,
  `CHANGELOG.md`, `LICENSE`) and two directory links point at GitHub instead of a Pages 404,
  and the Pages workflow pins `github.source` to `/docs` in the generated `_config.yml` so the
  Primer footer's "Improve this page" link carries the `docs/` segment on every page (before,
  all 82 edit links opened `edit/main/<page>` and 404ed); the pin is validated with a local build
  of the pinned github-pages 232 stack (Jekyll 3.10.0, jekyll-github-metadata 2.16.1), where all
  84 rendered pages carry `edit/main/docs/<page>`. The same build showed that Liquid swallowed the
  `{{DASHBOARD_TOKEN}}` curl template on the live hooks-installer, running and hooks pages, so
  the copyable hook command read `Authorization: Bearer ` with an empty value; the five spots are
  wrapped in `{% raw %}` tags hidden inside HTML comments (invisible on GitHub, honoured on Pages)
  and render the template verbatim. A third docs-truth sweep (four agents, every finding verified against the code) corrected the
  remaining drift: the security pages state that the auth gate covers `/api/*` with the SPA
  carve-out and that retention is signed and running (D3, 2026-09-08); the hook pages show the
  generated entries as built (`--silent --show-error --fail --max-time 3`, `timeout: 5`, `"async":
  true`), name the per-firing `deliveryId` in the idempotency key and withdraw the claim that a
  `Stop` body is byte-identical on every turn (amended 2026-09-02); the getting-started page no
  longer says the server hosts no UI or has no `start` script — `pnpm start` builds the SPA and the
  server serves it on the API's own origin, and `DASHBOARD_WEB_ROOT` (default `apps/web/dist`,
  resolved from the server module's own location) is documented on the configuration page as the
  eleventh variable; the route count is twelve (nine read endpoints), `GET /api/health` carries six
  optional fields, backup files expire at 30 days but never below the newest 7, CI runs on every
  push to `main` and on every pull request, the root package is publishable (`publishConfig.access:
  public`, no `private` flag) but never published, the migration count is eighteen, and the
  cost-model page states the attribution order (parser hard join for subagent rows, the writer
  resolving `null` to the session id for main-transcript rows, migration 8 back-filling only
  pre-resolution rows) and that migration 11 iterates the module-level seed constants folded into
  every migration's checksum.
  A fourth docs-truth sweep (five agents, 2026-09-22) corrected the architecture, usage, guide,
  contributing and ADR pages against the code: the as-built parent-resolution order and the
  five-valued `orchestration_edges.source` (migration 13), compaction boundaries read from
  `compactMetadata` rather than the `PreCompact` hook, a late `Stop` / `SubagentStop` hook
  reverting a watchdog `unknown`, migration 18 writing ten pricing rows, the six optional
  health fields wherever they are listed, the three-step `pnpm start`, eight typed fixtures,
  four P0 proofs, the seven CI commands in `RELEASE.md`, the signed retention policy wherever
  it was still called unset, the community files' commit and the four registered hooks in
  `governance.md`, and dated as-built addenda on seven ADRs.
  A fifth docs-truth sweep (six agents, 2026-09-23) re-verified the architecture glossary and
  overview, the security threat model and remote-access pages, the backup/restore run book,
  six ADRs, the hooks README, the analysis entry point, the parser spec and the docs plan
  against the code: eighteen migrations, the `enums.ts` home of `TokenBucket`, migration 18's
  ten explicit pricing rows, the signed retention values, the M-13 `SubagentStop` replay, the
  fourth P0 proof, the shipped Pages pipeline and the `guide/running` page are now stated
  where the pages had kept their 2026-07/08 reading.
  A sixth truth sweep (five agents, 2026-09-23) turned to code comments, fixture annotations
  and the time-to-understand protocol: 51 comment and annotation corrections across 40 files
  now state the per-turn `Stop`, the five edge sources, main-agent usage on the main node,
  the real `UsageConflictError` conditions, the signed retention policy that never prunes
  `token_usage`, the `Agent` (never `Task`) spawn blocks and the `/api/*` scope of the auth
  gate. No behaviour changed. A follow-up the same day settled nine of the sweep's open
  comment items (the `parse-session.ts` path numbering now follows `resolveParent`, the
  slug hint in `index.ts` is credited to review M-18, the hook sender is stated not to
  retry, the `Shell.tsx` notice says every `/api/*` route is gated).
- `scripts/time-to-understand.mjs` accepts the `[::1]` loopback (it read `host` split on
  `:`, which left `[`), pages through every session instead of the newest 200, and takes
  the fleet-scoped Q4 savings truth from `/api/cost/delegation-savings` rather than one
  session's cost analysis.
- Linting ignores `.claude/**`.
- Node is pinned to major 22: `.nvmrc` = `22`, `engines.node` tightened from `>=22` to
  `>=22 <23` with `engine-strict` in `.npmrc`, CI reads `.nvmrc`, and `pnpm test` / `pnpm start`
  run `scripts/check-node-version.mjs` first, which refuses any other major with a pointed
  message. Before, a v26 `node` first on PATH passed the install (pnpm checks `engines` against
  the Node that runs pnpm, not the one that runs the scripts) and then faked a whole-suite
  failure when the `better-sqlite3` binding refused to load.
  The guard was then wired wider than those two scripts: it also prefixes the root
  `gate:node`, `apps/server`'s `dev`, `start`, `bench` and `test`, `apps/web`'s `dev` and
  `test`, and the `test` script of `packages/shared`, `packages/core` and
  `packages/test-fixtures` - every entry point that loads the native binding, plus the root
  scripts. `typecheck`, `lint`, `format`, `format:check`, `hooks:install`, `apps/web build` and
  `render-claims` are deliberately left unguarded, and a direct `npx vitest` / `tsx`
  invocation bypasses the guard because it never goes through a package script.
- Ingest parses transcript timestamps strictly. The accepted grammar is `YYYY-MM-DDTHH:mm:ss[.fraction]` (1–9 fraction digits, truncated to milliseconds) followed by `Z` or `±hh:mm`. Anything else is rejected rather than coerced, including:
  - zone-less datetimes, which were read in the host's local time;
  - date-only values;
  - non-ISO spellings;
  - rolled-over dates such as `2026-02-30` or `T24:00`;
  - leap seconds (`:60`).
  A session carrying such a timestamp now fails ingest visibly and by name in the replay summary instead of being stored at a shifted instant. A bare `YYYY-MM-DD` is still accepted as UTC midnight, but only for a pricing row's `effectiveFrom`.
- `DailyCostSchema.day` states on the wire that it is the UTC calendar day of the row's
  `occurred_at` and not the viewer's local day, or the literal `'unknown'`. Documentation only;
  the bytes are unchanged.
- The shared `HealthSchema` (`packages/shared/src/schemas/health.ts`) now describes the
  `/api/health` body the server serves — `status` and `schemaVersion` required, the ingest
  fields optional — and the server route validates against it instead of a private copy, so the
  exported `HealthDto` type can no longer drift from the wire. Bytes unchanged.
- The corpus skip log line speaks per file, not per session: `corpus ingest: skipped <path>
  (<reason>) - this file's records are NOT in the dashboard totals (the session's other files, if
  any, still are)`. The old line said "this session's records", which was false for a session whose
  main transcript is oversize but whose subagent transcripts ingested (observed 2026-09-26: a
  151 MiB main transcript skipped, its 367 agents served and the session listed with a dollar
  figure and nothing marking the gap). The running guide and the troubleshooting page say the same.
- A quarantined session's log verdict reads `quarantined: re-read on a change, at most every 32
  passes` instead of `will retry`, and the retry budget counts consecutive failed passes whether
  or not the transcript grew between them (the fix is under Fixed below).
- The running guide has a "Stopping it" note: `Ctrl-C` stops everything, but `kill -TERM` sent to
  the `pnpm` wrapper's PID is not forwarded to the `tsx` child, which keeps listening (observed
  2026-09-26); signal the server process found by its port.
- Tests: the restore-staged corrupt-backup case carries a 20 s timeout (about 3 s of real work
  that brushed the 5 s default under coverage load, observed 2026-09-25); a test pins the global
  DAG's node cap (a parent older than its children falls outside the cap, and every returned edge
  has both ends among the returned nodes), and the `getGlobalDag` docstring now names the edge
  filter as the mechanism, not the cap.
- Tests: the retention static guard (no DML against a protected table in any retention source)
  now also runs as an allowlist over the live schema, so `ingest_checkpoints` and
  `token_usage_rollup`, which sat in neither the prunable nor the protected list, are covered, and
  a table added by a future migration is covered from that migration on. A behavioural test proves
  a prune leaves the replay checkpoints byte-identical (a planted `DELETE FROM ingest_checkpoints`
  in the delete path turned exactly the two new checks red).
- Tests and docs: a known limit of the subagent-stop replay is written down and pinned. The replay
  reads the prunable `events` projection, so a `SubagentStop` whose projection row expired (90
  days) before its session was first ingested is not replayed; the agent is listed `working` and
  then ages to `unknown`, never a wrong status, and the raw stop stays in `events_raw`. Closing it
  needs an index on the append-only substrate, which is an owner decision.

#### Fixed

- **The web "Load older sessions" paging test no longer times out under load (QA-FLAKE-2).**
  It took 37 s against the 30 s limit in the 2026-11-20 gate at load ~90 and passed in
  isolation. One `getByRole('button', ...)` on the 50-row first page computed the accessible
  name of every row button, about 425 ms of a roughly 900 ms run when the test ran alone. The button's role and
  accessible name are now pinned in a three-row test, and the paging test finds the button
  by its text, which roughly halves its isolated run time.
- **Two load-sensitive server tests are now deterministic (QA-FLAKE-1).** Both failed in the
  2026-11-20 rehearsal at load ~76 and passed in isolation.
  - The startup-replay cases that drive the scheduled poll by hand advanced one interval per
    expected pass. A startup pass that took over half an interval of real time triggered
    the poll back-off (OPS-16), which skipped the next interval, so the OPS-13 case saw 2 of
    3 sessions. They now advance until the watcher reports the next pass, capped at the
    back-off ceiling. A clock that makes the startup pass slow reproduces the old failure
    every time and passes with the fix.
  - The DAT-12 long-horizon rounding case keeps its 20,000 messages and gets its own 240 s
    ceiling. It took 75.6 s under load against the 60 s default, mostly writing 100,000
    `token_usage` rows. The exact-rate oracle now checks each of its twenty rates once
    rather than per term.
- **Database outages no longer quarantine sessions (OPS-13).** A database that cannot be
  written - a full disk, an I/O error, a busy or read-only file (`SQLITE_FULL`,
  `SQLITE_IOERR*`, `SQLITE_BUSY*`, `SQLITE_READONLY*` and the other codes in
  `apps/server/src/db/sqlite-errors.ts`) - used to fail every session of every pass, so
  three such polls quarantined the whole corpus and an idle session stayed out of every
  dollar total until a restart. Such a fault now ends the pass instead: no session is
  charged a retry, the sweep and the replay cap carry over, the poll logs the outage
  once and its recovery once, and `GET /api/health` reports `corpusTrouble:
  'db-unavailable'` (a boot replay it cuts short stays `replaying`, as with a read
  error). A database fault the stale-agent watchdog hits is reported the same way
  instead of escaping the poll timer. Content faults (a malformed line, a constraint
  failure) keep the per-session retry and quarantine path.

- A FIFO in the corpus no longer hangs an ingest pass (SEC-8). The confined reads now
  open with `O_NONBLOCK`, so a FIFO swapped in after the walk's `lstat` opens at once
  and is rejected as `ENOTREG` instead of blocking until something writes to it.
- **No Fastify deprecation warning at startup.** The SEC-7 path-parameter cap was passed as
  the top-level `maxParamLength` option, which Fastify 5 deprecates (FSTDEP022) and warned
  about on every server build. It now sits under `routerOptions`; the cap (256) and its 414
  answer are unchanged.
- **Forked skills with no spawn anchor now join their parent instead of staying orphans.**
  A forked skill's sidecar carries no `toolUseId`, and its parent leaves no `tool_use`
  block, async result or queue record behind, so the live corpus held 50 parentless
  subagents. The parser now joins such a child through the user turn its first record
  names (`promptId`): the parent is the one other transcript that carries that turn on a
  user record, narrowed by the sidecar's `spawnDepth`. Any ambiguity leaves the child an
  orphan. The edge is recorded as a sixth, inferred `source`, `prompt_id`. Migration 28
  rebuilds `orchestration_edges` to admit it and keeps the rows, indexes and ingest-clock
  trigger (parser spec §4.1).
- **Inline forks (Claude Code 2.1.319+) no longer break a session's ingest.** A subagent
  forked from another subagent opens with a verbatim copy of its parent's records, usage
  rows and spawn blocks included, and no `fork-context-ref`. The copied usage rows collided
  with the parent's, so the whole session failed with `UsageConflictError`. The copied spawn
  block also made each fork look like its own spawner, so forks fell back to main as
  `task_notification` edges. For a fork whose sidecar says `isFork: true`, rows whose
  `message.id` also has usage on its resolved parent now stay with the parent. A spawn block
  carried by several transcripts now resolves to the non-fork owner (parser spec §4.1 and
  §5.3 amendments, 2026-11-14).
- **An idle main agent now stays `waiting` after its turn.** Claude Code writes a
  `stop_hook_summary` record once the `Stop` hooks have run. Its later timestamp moved the
  agent's last activity forward, so the next ingest read it as new work and flipped the
  agent from `waiting` back to `working` seconds after every turn. That record no longer
  ends an agent's timespan (parser spec §6.4 amendment); a real new turn still wakes it.
- **`SIGTERM` and `SIGINT` now shut the server down cleanly (R8 / OPS-2).** Before, a
  signal killed the process with the database open and SSE streams cut mid-write. The
  server now runs the same close path a failed boot runs and exits `0`. It exits `1` on a
  second signal or after a 10-second grace period. A clean `0` keeps launchd from
  restarting a deliberate stop.
- The production dependency audit is clean of high and critical advisories (R5 / OSS-2). fastify
  moves to 5.12.8 and `@fastify/type-provider-typebox` to 6.3.0; the lockfile is deduped so the
  patched `fast-uri` and `find-my-way` are the only copies. CI now runs
  `pnpm audit --prod --audit-level=high` before the typecheck, cancels superseded runs on the same
  ref and caps the job at 30 minutes. The loopback startup check also refuses a pipe or socket
  listener, which the new fastify types report as a plain string. Open live streams are now ended
  in a `preClose` hook: fastify 5.12 no longer drops active sockets on close by default, so a
  connected browser would otherwise hold a shutdown open forever.
- The stored data is now as private as the transcripts it comes from (R4 / SEC-2). The database,
  its `-wal` and `-shm` sidecars, the backups and the retention journal were created with umask
  defaults (0644 in 0755), so another account on the host could read them past the auth token.
  They are now 0600 from creation and directories the server creates are 0700. A failed backup
  removes the file it started. Upgrading needs no migration: each boot tightens what an older
  install left open and refuses to continue if a file stays exposed. The directory holding the
  database is not changed; if it is open, the boot logs the `chmod 700` to run.
- Hook ingest can no longer be stalled by a single crafted body (R3 / SEC-1). Two redactor
  patterns, the JWT shape and the `NAME=value` assignment rule, were quadratic on long runs of
  their character class (`'a.'` x 40k chars took 35 s on the event loop). Both now attempt once
  per run and run in linear time with byte-identical output, pinned by a differential test
  against the original patterns and a 256 KiB adversarial time-budget test.
- Forked subagents no longer halt ingest. A fork transcript opens with a
  `fork-context-ref` record and then repeats the parent's spawning assistant message under the
  fork's `agentId`. The usage dedupe saw one `message.id` on two agents and threw
  "conflicting agent attribution", so the whole session failed to ingest (four files in the
  real corpus). The parser now drops that inherited copy and keeps the tokens on the parent;
  any other cross-agent `message.id` collision stays loud. parser-spec §5.3 records the rule.
- Sessions on `claude-sonnet-5-5` are priced instead of halting ingest. The model had no
  `model_pricing` row, so each of its sessions stopped with an `unknown model id` PricingError
  and was left out of the dashboard (1119 assistant records in the local corpus). Migration 24
  `model-pricing-sonnet-5-5` seeds its five buckets from the official pricing page fetched
  2026-10-28 (2 / 10 / 0.1 / 2.5 / 4 USD per million tokens) at the 2026-01-01 floor; nine
  models, 45 rows. The other seeded models were re-checked against the same page and are
  unchanged. `claude-haiku-5-5` is not seeded: its price is tiered by prompt length and
  `model_pricing` has no tier dimension. PROVISIONAL like the rest of the seed until WP-C1
  ratifies.
- Sessions on `claude-haiku-5-5` are priced instead of halting ingest (owner decision D1). The
  local corpus holds 16 assistant records on it, all with prompts of at most 100,000 tokens, and
  the one session carrying them stopped with an `unknown model id` PricingError. Migration 25
  `model-pricing-haiku-5-5-base-tier` seeds the page's up-to-100k tier (0.1 / 0.5 / 0.01 / 0.125
  / 0.2 USD per million tokens for input / output / cache read / 5m write / 1h write, fetched
  2026-10-30) at the 2026-01-01 floor; ten models, 50 rows. `model_pricing` still has no tier
  dimension, so a `claude-haiku-5-5` request whose prompt (input + cache reads + cache writes)
  exceeds 100,000 tokens now halts with a PricingError naming the prompt size instead of being
  priced at the lower tier. PROVISIONAL like the rest of the seed until WP-C1 ratifies.
- An alert rule can no longer change `kind` while keeping its id; boot fails and names the
  rule. Dedupe is keyed on rule id and subject, so the new condition stayed silent for every
  session or agent the old one had already fired on.
- Telegram alert messages now replace bidi overrides/isolates and zero-width characters in ids
  with spaces, as they already did control characters. An id carrying a right-to-left override
  could make the message read in a different order than it was written.
- Shutdown with alerting on now waits for an alert delivery that is already in flight before it
  closes the database. It used to close the database mid-send, so a message Telegram had
  accepted could not be marked sent and was delivered a second time on the next boot.
- A throttled alert target can no longer starve the others. Each delivery pass took the 100
  oldest due rows across all targets, so a target over its per-minute budget with a backlog of
  100 or more filled every pass with rows it then skipped, and another target's alerts were never
  sent. The budget now caps each target's share of the batch in the query itself; a target with
  no sink (disabled or removed) is not capped, so its rows still fail in one pass.
- The alerts config named by `DASHBOARD_ALERTS_CONFIG` is now refused at startup when
  group or other can write it, or when it is owned by a user other than the server user or
  root. The file picks the chat alerts go to and which secret is sent with them, so a file
  another local user could rewrite could redirect alerts to them. Read bits stay allowed (the
  file holds no secret); the check runs before the file is read.
- The licence gate no longer exempts a package because of its name alone. Anything in the
  `@agenthropic/*` scope used to be skipped as workspace-local, so a registry package published
  under that scope would never have had its licence checked. A package is now skipped only when
  it is in that scope and every path pnpm reports for it lies outside `node_modules`; an entry
  with no paths is checked. The real tree's result is unchanged (407 packages / 429 installed
  versions).
- The Cost view's ingest-coverage banner renders once for an infinite excluded-session count.
  The two banner arms were independent conditions and an infinity satisfied both, so the page
  named the count unreadable and then said "Infinity sessions could not be ingested" in a second
  banner. The quarantined clause inside that banner now names its own impossible counts: an
  unreadable or negative quarantined count was silent, an infinite one was printed as a figure,
  and a quarantined count larger than the excluded count read as "20 of those" beside "3
  sessions" - it is now reported as the two served counts disagreeing.
- The Cost view's top-sessions note keeps its grammar when every listed row carries an unreadable
  cost: "The only row carries an unreadable cost" or "All N rows carry an unreadable cost, so
  none of the $X all-time total can be placed". It used to say "1 of the 1 rows carries" and
  that "the readable rows account for $0.00", a sum over a set with nothing in it.
- The dropped-usage and partial-session notes name a count no read can produce (`NaN`, an
  infinity, a negative) as unreadable or as a count that cannot be right. They used to print
  "Includes NaN partial sessions" or "-1 usage records could not be deduplicated", and every
  description on the Cost and Sessions views pointed a reader at that sentence.
- The partial-session badge names a served skipped size of zero as a contradiction ("skipped
  size 0, which contradicts a transcript too large to read") instead of rounding it to
  "(0.0 MiB not read)".
- The "Changed since" window names a present-but-blank `basis` as `blank basis ("")` instead of
  interpolating it bare, which read "over : the end is ...".
- On the Sessions view the persisted-count disagreement notice now carries an id and is named
  in the subagent chart's `aria-describedby` (in document order, only while rendered), the same
  rule the cycle notice follows; a reader of the chart's description used to miss that the
  picture is drawn from the rows and not from the persisted counts. A negative persisted count
  is named as one that cannot be right rather than quoted as a measurement ("says -1 agents").
- The no-spawner gate catches `process.execve` (dot and bracket form), which replaces the
  running process with any executable and spelled no forbidden name, and a `Worker` started
  with `eval: true`. Its dynamic-import rules accept a backtick specifier, and the `spawn`,
  `fork` and `eval` call rules accept whitespace before the parenthesis.
- The no-spawner gate tests an npm-aliased dependency (`"cs": "npm:cross-spawn@7"`) by the
  package it installs, not only by its key, against the subprocess, WebSocket and HTTP-client
  denylists. An alias used to pass all three.
- `pnpm hooks:install` run through a symlinked path (a symlinked checkout, or macOS `/tmp`)
  installs instead of exiting 0 having written and printed nothing: the installer uses the
  same realpath entry-point check as the gate scripts.
- The no-spawner gate prunes `node_modules`, `dist` and `coverage` only at a package root (next
  to a `package.json`, or at the repo root). It used to prune them at any depth, so a source file
  under `src/dist/` or `hooks/coverage/`, or a manifest under a nested `node_modules`, was never
  read and the run still printed OK. Output on this repo is unchanged.
- The hooks installer's backup copy never overwrites an existing entry: it refuses an existing
  destination and takes the next free `-1` .. `-99` suffix instead, and stops before writing
  anything when all are taken. It used to overwrite a same-millisecond backup and write through
  a symlink planted at the backup name.
- A message whose partial records mix the flat `cache_creation_input_tokens` shape and the split
  `cache_creation` shape no longer double-counts its cache writes (C-4): the 5m/1h pair now comes
  whole from the partial with the largest cache-write total (a tie goes to the later partial)
  instead of a separate maximum per bucket, so the total never exceeds what any record reports.
- No agent can be its own parent (C-6): a parent candidate found in the child's own transcript
  (directory, tool_use or queue_operation join) is ignored, as the progress join already did, and
  the agent falls through to the spec's existing re-anchor to main.
- Session and agent timestamps merge by instant, not by text (S-2): `MIN`/`MAX` and the status
  "newer activity" check compare with `julianday()`, so a legacy offset-spelled value
  (`+02:00`) no longer beats an earlier or later canonical `Z` value. Canonical rows are
  unchanged.
- The `Authorization` scheme is matched case-insensitively (C-1, RFC 7235): `bearer` and
  `BEARER` are accepted; the token compare is unchanged.
- An agent's `startedAt` / `endedAt` are the earliest and latest instants among its records, not
  the first and last records in file order (C-3): 48 of 3777 real transcripts were out of order,
  so the span could shrink or invert. Timestamps compare as instants, and since every timestamp
  is now a span candidate, an unparsable one anywhere fails the session (parser-spec §6.4).
- `/api/changes` no longer claims that chaining `since=until` is gap-free (S-1): the route and
  shared-schema docs now say a session ingested after the previous call with older event times
  is missed, and name the overlap-and-dedupe remedy. The gap itself is now closed by the
  `ingestCursor` / `after=` cursor (see Added).
- Redaction masks a PEM `PRIVATE KEY` block whole, body included, and masks a block whose END
  line was cut off to the end of the string; `passphrase` joined the secret-bearing field names.
  A pasted private key used to pass through in the clear, because its body matches no prefix
  shape and its key name was not on the list.
- A secret-named shell, env or config assignment inside a string value keeps its name and loses
  its value: `export DASHBOARD_TOKEN=...` becomes `export DASHBOARD_TOKEN=[REDACTED]`, and
  `?token=...&page=2` keeps its `page`. The value of such an assignment is a random string no
  credential shape recognises, and it is the commonest way a credential reaches a hook payload.
- `hooks/install.mjs --remove` over a settings file whose `hooks` object, or whose foreign event
  list, was already empty no longer takes a backup and rewrites the file as `{}`. Only a container
  the removal itself emptied is dropped; an already-empty one is the operator's shape.
- The hooks installer refuses a `--port` that is not a plain run of decimal digits (`0x1388`,
  `5e3`, `+5000` and `' 5000'` all used to install as 5000) and an `--out` path that begins with
  an unexpanded `~`, which used to create a directory literally named `~` under the working
  directory and install into it.
- A `SubagentStop` from Claude Code 2.1.251 and later carries the parent session's
  `transcript_path` and names the subagent's own file as `agent_transcript_path`. The liveness
  reader now takes the agent file first, so the stop is no longer resolved through the parent's
  transcript. The plain key stays for older senders.
- A hook name longer than 200 characters files the envelope as `unknown` instead of becoming the
  indexed `event_type` of every stored row; the body itself is still stored verbatim.
- The spawner gate flags `process.binding`, `internalBinding` and `process.dlopen`, in dot and
  bracket form: the native layer `child_process` is built on, which spelled no forbidden module
  name and so passed the gate.
- The live board's stream-gap banner no longer says the server replays nothing on reconnect. It
  says the server replays only its bounded recent buffer, so frames beyond that buffer, or
  published across a restart, never reached the page. The resumable stream shipped 2026-09-26
  and the banner still described the stream before it.
- The cost view's coverage banner now fires on an excluded-session count that is unreadable or
  below zero and names the value, calling the totals a lower bound. The `> 0` gate used to stay
  silent on such a count, against the page's own rule for unreadable values.
- A top-session row whose cost is unreadable is now counted and named ("1 of the 3 rows carries
  an unreadable cost, so the readable rows account for ...") instead of poisoning the sum into
  "The rows account for cost unreadable of the ... all-time total" and silently dropping the
  remainder sentence.
- The "changed since" panel names a residue count or an outside-every-window count that is
  unreadable or below zero instead of hiding it behind a `> 0` gate, and renders an absent
  `basis` as "an unstated clock (no basis sent)" instead of a blank.
- The session tree says when the persisted `agentCount` or `edgeCount` disagrees with the rows
  served, or comes back unreadable, and that the picture is drawn from the rows while the counts
  are quoted as served. The counts used to be printed "(persisted)" with no comparison, the one
  three-arm notice the dashboard lacked.
- The partial-session badge no longer rounds a skipped size under 0.1 MiB to "0.0 MiB not read";
  it reads "under 0.1 MiB not read", and an unreadable or negative skipped size is named instead
  of rendered as `NaN`.
- `DASHBOARD_TOKEN` padded with whitespace, or carrying a control character, now fails at
  startup with a message that names the problem (and never the value). Such a token used to
  pass the length check, start the server, and then refuse every request, because no HTTP
  header can carry the value byte for byte.
- `HEAD /api/stream` answers `405` with `Allow: GET` instead of hijacking a reply that could
  never carry a body and holding the connection open until the client gave up.
- The transcript tail cache now fingerprints a file by its modification time as well as its
  size, so a same-size rewrite that lands entirely before the overlap window is re-read in
  full instead of being served from the cache. Node's file port reports the time from the
  same `fstat` as the size.
- Backup-file pruning no longer follows symlinks: a link planted in the backup directory is
  skipped, never counted toward the floor, and never deleted through, and a dangling one no
  longer throws the retention pass down.
- `session-ingested.costUsd` is net of the messages another session already owns: a fork that
  replays its parent's history announces only the dollars it keeps, instead of the whole
  substrate priced a second time. The halt gate still prices everything before any write.
- The cost-summary cache now also keys on SQLite's `data_version`, which moves whenever
  another connection commits, so a `token_usage` write made through a second handle (a manual
  repair, a restore followed by a write) invalidates the cache on the next read. Previously
  only this connection's own writes and `model_pricing` edits did.
- A capped replay pass that threw after admitting its chunk, for instance when the corpus root
  became unreadable between the watcher's own root resolution and the runner's, recorded the chunk
  as read in the sweep. The retry skipped the unread chunk, reported the sweep drained, and the
  chunk landed only on a later plain pass, after `/api/health` had said `ok`. The sweep is now
  recorded only when the pass completes, so the retry admits the same chunk again.
- Sessions ingested before the partial flag and the dropped-usage count existed never received
  them: the replay checkpoint called their transcripts unchanged and skipped the re-read, so they
  stayed "not partial, nothing dropped" for good. The checkpoint revision is now 2, which costs
  one full corpus re-read on the first boot after the upgrade.
- A startup replay interrupted by a corpus read error no longer finishes in one uncapped pass.
  The failed pass keeps its 25-session cap for the retry, and `/api/health` stays `replaying`
  until the scheduled poll has drained the rest; if the very next poll cannot read the corpus
  either, the phase ends and the log carries the error.
- `GET /api/sessions/:id/cost-analysis` answers `409` for a session ingest rejected, like every
  other session read. The check ran only after the corpus said "not found", which a rejected
  session, still on disk, never does; the route answered `422` or analysed it.
- The dropped-usage count of a session no longer shrinks when its main transcript grows past the
  read cap. A partial pass cannot see the main's id-less records, so it can only raise the count;
  a whole read still overwrites it.
- Dashboard: a health check that fails during the startup replay no longer takes the "replaying
  the corpus" notice down and stops the polling. The notice stays, says the latest check failed,
  and the check is repeated until the server answers `ok`.
- Dashboard: the Cost, DAG and Sessions views re-read by themselves when the replay ends. They
  fetch once, so a view opened mid-replay kept its partial figures after the notice had gone.
- Dashboard: health is asked again when the event stream reconnects, so a server restarted under
  an open tab shows the replaying notice, and a stale failed check is withdrawn without a click.
- Token screen: editing the field while the first check is in flight no longer starts the
  "accepted, replaying" wait for the token that was replaced, nor lets the user in with it.
- Session cost analysis: a partial session in which no compaction was found is no longer told
  "This session was never compacted". The main transcript, where the session's own boundaries
  are, was skipped, so the panel says none was found in the transcripts that were read.
- Cost view: the partial-sessions and dropped-usage note sits with the totals instead of under
  "Top sessions", and the totals, the recent windows, the per-model, per-day and top-session
  tables and the flow diagram name it as their description. The two KPI rows gained
  `role="group"`, without which neither their label nor the description is exposed.
- Session analysis and session tree: the partial / dropped-usage line is named by
  `aria-describedby` on the figures it qualifies (compaction and delegation KPI groups, their
  tables, the tree chart), and only while it is rendered.
- Sessions whose main transcript is larger than the 64 MiB read cap were served as complete.
  They are now flagged **partial**: the dashboard shows a "partial — main transcript too large
  to read; totals are a lower bound" badge with the unread size, and cost totals say how many
  partial sessions they include (migration 21).
- Usage records without a message id are no longer dropped silently: each session reports how
  many "could not be deduplicated and were excluded", and the cost summary shows the
  corpus-wide count.
- Cache-write tokens are no longer lost when a record's `cache_creation` breakdown is missing
  or incomplete: the flat total is used, and any unsplit remainder is counted as 5-minute cache
  writes (a lower bound if it was really 1-hour).
- A quarantined or failing session no longer reads as "Session not found": the per-session
  reads (`/api/sessions/:id`, `/tree`, `/events`, `/cost-analysis`) answer `409` with
  `{ error, code: "quarantined" | "ingest-failing", reason }` — sanitized, no path, no errno
  (errno goes to the server log only). Unknown session ids stay `404`. The session tree and
  the cost analysis read "ingest quarantined this session: …" or "ingest is retrying this
  session: …", and a quarantined session no longer offers a Retry that cannot succeed.
- The dashboard was dark for ~40 s while a large corpus replayed at boot. The startup replay
  now runs in passes of 25 sessions and yields between them, so the server answers (with the
  data ingested so far) and `GET /api/health` reports `status: "replaying"` (widened from the
  literal `"ok"`) until it finishes; the entry screen waits and lets the user in once the
  replay is done, and the header shows a replaying chip until it clears.
- The per-session cost analysis shows the partial badge and the excluded-usage note, taken from
  the transcript read the analysis was computed from; both notices are styled like unpriced
  figures.
- A status change that arrived during a refetch could be silently undone: the live board armed
  its "re-read after a dropped frame" guard only while its very first snapshot loaded, so a frame
  landing while a Retry or a later refetch was in flight was dropped or patched onto a board the
  older response then replaced. The board now re-reads once whenever a status frame overlaps any
  read in flight.
- The "Last 7 days" tile printed $0.00 for a window it never read: once a cost page outlived its
  snapshot by more than a week, every day in the window postdated the read. It now says "not
  measured" with the read date, as the Today tile does.
- The aggregate delegation savings panel no longer lets overspend read as savings: "Saved by
  delegating" is a sum of per-subagent savings each floored at $0.00, and when it exceeds the
  difference between the two figures beside it the panel now says so, as the per-session panel
  does.
- An infinite compaction delta no longer raises both the mispricing and the "unknown" banner; a
  difference that cannot be read is treated as unknown only.
- A cost-analysis lookup no longer calls an unreadable session "not found": when a session's
  project directory or transcript cannot be probed (a permission or I/O error), the server answers
  503 with the corpus-relative path it could not read instead of treating the entry as absent,
  whether the session was located through the database hint or by enumerating the corpus.
- Tests: a 2026-09-26 audit of every ticked v1.0 work package against its Done-when found
  three clauses the code met but no test proved. Redaction is now proven deterministic and
  idempotent, and a redelivered or re-ingested secret-bearing hook event stores one row with
  unchanged bytes (WP-D10). Every `token_usage` row is proven attributed to exactly one agent
  of its own session across the whole fixture registry (WP-IN9). The request the installed hook
  command sends is proven to reach `events_raw` through the real loopback server, including the
  per-firing delivery id (WP-X8). Each new test was shown to fail on a matching regression.
- Coverage gate: `apps/web` was the one package whose thresholds and coverage `exclude` list
  no test guarded, so lowering a web threshold or taking another file out of the web
  denominator passed CI. `apps/web/test/honesty.test.tsx` now pins the exact thresholds object
  (four keys, all `100`, no extras), `include` as `'src/**'` and `exclude` as exactly
  `src/main.tsx` and `src/vite-env.d.ts`, each of which must exist. Four mutations each fail it.
- Tests: `apps/web/test/app.test.tsx` "bounces back to the entry screen … 401" asserted the SSE
  stream closed at the instant the entry screen appeared, but React 19 runs the Shell's closing
  effect cleanup after that commit when the 401 arrives outside `act`, so it failed about once
  in seventeen coverage runs. It now waits for the eventual close and first asserts that a
  stream existed. Proved both ways: with the close deferred one macrotask the old assertion
  failed 3 of 3 and the new one passes 3 of 3; with the close removed the new one fails.
- Server-side served-honesty audit (2026-09-23): a stored rate that is negative, non-finite or
  non-numeric no longer prices tokens on the session, tree and DAG routes or 500s the cost summary
  (the tokens are served as unpriced), and `upsertPricingRate` now refuses such a rate at write
  time; an expanded-year `since` no longer inverts the `/api/changes` window; the global DAG no
  longer attributes one session's usage to an agent of another; config refuses whitespace, hex,
  exponent and fractional numbers, treats `DASHBOARD_DB_PATH=''` as unset instead of opening a
  temporary database, and caps the poll interval below Node's timer ceiling; a non-numeric token
  count fails loudly instead of counting as zero; an unreadable project or agent directory is
  recorded as a skip instead of vanishing; a session with an unreadable file is no longer
  checkpointed; a failed backup prune reports the files it had already deleted.
- Real-corpus ingest halted on two unpriced model ids: with the shipped seed, 52 of 60 sessions on the owner's machine were refused by the `PricingError` gate (`claude-opus-5` ×48, `claude-fable-5-1` ×4) and never reached the database. Migration 18 prices them, and the corpus watcher re-admits parked sessions on its next pass without a restart. Confirmed on 2026-09-18 by a boot at schema 18 over the same corpus: 54 of 54 sessions admitted, `sessionsExcluded` 0.
- The `✕ error 0` status bucket was structurally always zero because nothing produced `status: error`; the outcome classifier above is its producer.
- The Cost tile printed a calendar-guaranteed `$0.00` for today after UTC rollover, before any transcript could have been written.
- One-sided formatter guards let `$-0.0000` and `$NaN` reach the page, and a future-dated timestamp read as `just now`.
- The connection chip stayed on `server unreachable` after a single failed boot-time probe, and never said `reconnecting` while the stream was reconnecting.
- A session whose only status was null was counted under the unrecognised-status glyph.
- The cost sankey's hub hover printed d3-sankey's larger side as a single unexplained figure, and the layout labelled a hub "all cost" when only its entering side matched the served total.

- The SSE client's state guard compared the state word alone, so the second and every later
  failure of an already-reconnecting stream produced no notification at all; every attempt now
  reaches the chip.
- The gate documentation (`SECURITY.md`, the site's security-model and licensing pages) still
  quoted the spawner and licence gates' 2026-08-15 output, said nothing about the manifest scan
  for forbidden direct dependencies, and claimed the licence scanner was the only
  `spawner-gate-allow` site; all three now match the gates' 2026-09-09 output and name the
  three marker sites.
- Server behavioural follow-up:
  - Retention `DASHBOARD_RETENTION_*` values accept plain digits only, as the other variables already did.
  - The post-listen loopback check fails closed when the server reports no bound address, instead of passing over an empty list.
  - A retention run that fails part-way logs what it had already pruned.
  - The realtime hub counts the subscribers it drops.
  - A corpus directory deeper than the walk limit is recorded as a `too-deep` skip instead of vanishing.
  - A pass that could not read an agent's parent transcript no longer erases the stored `parent_agent_id`.
  - A `SubagentStop` whose agent id is the session id no longer marks the main agent and its session `completed`.
- The gate documentation said the `spawner-gate-allow` marker sits on "three sites". Three is the
  number of sanctioned exceptions, not a line count: they are carried on five marked lines, because
  two of them need the marker on the `import` as well as on the call. The gate now reports its own
  hatches - one line per exempt line, a non-fatal line per marker that suppresses nothing, and a
  `N line(s) inline-exempt` total - so the prose contradicted the tool's own output. `SECURITY.md`
  and the site's security-model and licensing pages now state both numbers and the reason, and the
  gate output quoted on the licensing and testing pages matches the line the gate prints today.
  This supersedes the "name the three marker sites" claim in the entry above.
- The cost summary's `coverage` block no longer claims more than it knows. Its comment read "by
  construction, a session that failed to ingest left none behind", and that holds only for a
  session that NEVER ingested. One that ingests cleanly and only later grows transcript lines
  naming a model with no price row halts at the pricing gate before any transaction opens, spends
  its retry budget and is quarantined - while the rows of its last good pass stay committed, stay
  summed into `totals`, and stay listed by `/api/sessions`, with nothing in either body marking
  them as the older extent they are. So `sessionsExcluded` does not mean "this much usage is
  missing from the number above"; it means "these sessions are either absent from it or present in
  it at an older extent than the corpus now holds", and the route cannot yet tell the reader which.
  `apps/server/test/ingest-quarantine-coverage.test.ts` pins the case end to end, measuring $1.00
  and 1,000,000 tokens inside `totals` for the very session reported alongside as excluded and
  quarantined. Ingest behaviour is deliberately unchanged - the halt gate is correct - and the
  Cost view's banner already said "incomplete or absent ... a lower bound", so it needed no edit.
  The four prose sites that gave the false reason (`sse.ts`, the `LiveView` docblock and its two
  gap banners) now give the true one, which is the stronger claim: such a session reaches the
  dashboard looking healthy, so the `ingest-failed` banner is not standing in for an absence, it is
  the only thing contradicting a session that looks current.
- Served strings that render as nothing are named instead of leaving a hole. `dto-guards.ts`
  checks containers and load-bearing numbers and deliberately not strings, so `''` and whitespace
  reach the views as legitimately as any word - and they produced an empty `<code></code>` where a
  session id belongs, an empty project column, an `unrecognised ()` whose parenthesis promised a
  value and exhibited none, and a banner reading `Could not load sessions: ` that announced a
  failure and named none. A blank `subagentType` additionally SHADOWED a good `type`, turning a
  recorded fact into a hole. `format.ts` grows one shared vocabulary for this - `hasVisibleText`
  (whitespace counts as nothing, because three spaces are pixel-identical to none), `quoteRawValue`
  and `nameOrBlank` - and `shortId`, `projectLabel`, `agentTypeLabel`, the status labels, the skip
  and outcome-cause labels, the model cells and the API error copy all route through it. The raw
  value is quoted rather than paraphrased away, so `blank id ("")` and `unrecognised ("  ")` carry
  their own evidence; a condition this build wrote itself stays unquoted, because the quotes are
  what mark the server's own bytes. The shell legend explains the quoting, and is still generated
  from the status constants so no glyph can be painted without appearing in it.
- Hook deliveries: three ways the append path could lose evidence without saying so. A POST with no
  body reached the handler as `payload: undefined`, whose `payload TEXT NOT NULL` violation
  `INSERT OR IGNORE` swallowed exactly as it swallows a duplicate key - so a dropped delivery was
  answered `202 {"stored": false}`, the reply that means "already held". The two are opposites and
  nothing logged, counted or 5xx'd the difference; such a request is now a 400, and `stored: false`
  again means only what it says. The redaction scrub copied fields with `scrubbed[key] = ...`, so a
  `__proto__` field named an accessor on `Object.prototype` and was never copied: it vanished from
  the returned structure and its value became that structure's prototype, while every id reader on
  the path uses `record[key]` and walks the chain - leaving a liveness row and a status transition
  that no bytes in `events_raw` could account for. And the session-status mirror sat behind an
  early return on the AGENT row moving, so a `Stop` that found its agent already `waiting` skipped
  the mirror with it, leaving the session asserting `working` after a hook had just observed its
  main agent idle, and never re-converging. The mirror now runs on every resolved target.
- The Live board can show a seam for an interruption the frame sequence cannot prove. The stream
  gap notice is derived from the server's `id:` sequence, so it cannot exist until a frame arrives
  AFTER the loss - and the ordinary shape of an interruption on a local machine is a drop, a
  reconnect, and then quiet, which delivers no such frame. The board repainted a refetched snapshot
  as unbroken continuity over a feed it knew had a hole. The client's own connection state now
  proves the hole exists while the id sequence proves what was in it, and neither claims the
  other's evidence.
- **Transient read failures now heal without a byte change.** A session whose last ingest read incomplete (a file that was briefly unreadable) used to keep its fingerprint, so the watcher never read it again until the files changed on disk. The watcher now re-reads such sessions on an exponential backoff of 1, 2, 4, … passes, capped at 32. A clean read clears the schedule, and a byte change still triggers an immediate re-read. Quarantine and the attempt limit are unchanged.
- **`agents.last_seen_at` and `sessions.last_activity_at` never move backwards.** A pass that reads less than an earlier one (a duplicate-slug dedupe picking a shorter copy, or a skipped subagent transcript) used to overwrite both anchors with an earlier time. That misordered the lists, and the next unchanged replay could flip a stopped session from `waiting` back to `working`. Both columns are now monotonic (`MAX`), and a NULL no longer erases a known value. An identical replay still writes byte-identical rows.
- **A `SubagentStop` can no longer change an agent in another session.** A stop hook naming an agent id that belongs to a different session (or carrying no session id) is now refused before any status write or session mirror. The raw event is still stored. This applies on both the live and the replay path.
- **Status writes are scoped to the owning session at the SQL layer.** `applyAgentStatus` and `reconcileAgentStatus` now read and update with `WHERE id = ? AND session_id = ?`. A caller that bypasses the hook-layer check still cannot move another session's agent. The id-only `setAgentStatus` stays for the watchdog, whose ids come from the table itself.
- **The watchdog no longer calls an agent `unknown` because of one corrupt stamp.** A corrupt `last_seen_at` used to force `unknown` without ever looking at `first_seen_at`. The anchor is now the first parseable stamp of the two, and `unknown` is reserved for rows where neither parses.
- **Transcript timestamps are stored in one canonical ISO form.** Agent and session start/last-activity values are rewritten to `toISOString` form at the ingest boundary. Offset and no-millisecond spellings used to be stored verbatim and then compared as text by the monotonic `MAX` and the status CASE, which could order them wrongly. A transcript whose first or last record timestamp is not a zoned ISO datetime now fails that session's ingest with a named error instead of storing it.
- **Recent-first lists order by instant, not by stored text.** `/api/sessions` (and its page boundaries), the session tree and the global DAG's node cap and order now compare canonical instants. Rows stored earlier in mixed spellings no longer put an older session first or keep an older agent over the newest one under `limit`.
- **The retention prune's cost receipt no longer prices invalid rates.** A negative, infinite or non-numeric `usd_per_mtok` is treated as unpriced there too, matching every dashboard route. It used to produce negative, infinite or text-coerced dollars in the receipt.
- **A usage timestamp whose UTC form would need an expanded year is rejected.** `token_usage.occurred_at` values such as `9999-12-31T23:00:00-05:00` used to canonicalize to `+010000-…`, which does not order as text. They now halt the write like any other ambiguous timestamp.
- **An edge whose `source` word this build has not learned is no longer drawn as `inferred`.** Both
  graphs classified an edge by `source === 'tool_use' ? observed : inferred`, so any word outside the
  five the parser emits took the dashed stroke and the title `inferred (<word>)`. `inferred` is a
  positive claim that the server DERIVED the parent-child link, and it was being made on the sole
  evidence that the word was not the observed one - while an unlearned source could equally be a new
  OBSERVATION, in which case the same dash understated the graph. A third vocabulary entry
  (`apps/web/src/views/provenance.ts`, the mirror of `status.ts` for this enum) now gives such an
  edge its own dotted stroke and quotes the raw word: `unrecognised ("mcp_spawn")`, and
  `unrecognised (no source word sent)` where no string arrived at all - the two renderings this
  codebase has already removed twice elsewhere, `inferred (undefined)` and `inferred ()`. The
  accessible census is three-way for the same reason, and the legend is generated from the new
  module, so no stroke is drawn that the legend does not explain. Also amended: the runtime-guard
  exemption in `apps/web/src/dto-guards.ts` named `source` among the fields it skips because "the
  views already funnel an unrecognised value into an explicit bucket" - for this field no such
  renderer existed.
- **The DAG caption no longer prints the corpus edge count as the number of edges drawn.**
  `totalEdges` counts the whole `orchestration_edges` table while the returned `edges` keep only
  those whose both endpoints are among the returned agents, and the table carries no foreign key to
  agents - so an edge naming an agent id with no stored row is counted forever and returned never,
  giving `returnedEdges 0` against `totalEdges 1` with `truncated` false. That fell to the
  untruncated caption, which qualifies nothing. The caption now reads `1 of 3 edges` whenever the
  two counts disagree, a notice states how many were counted but not returned, and
  `describeAgentGraph` carries the same sentence so the diagram's text alternative is not poorer
  than the prose beside it. The notice rules out the node limit (provable: the answer is not marked
  truncated) and declines to name what the cause is, which is a fact about the server's join that
  the client does not hold.

- **A session's start and an agent's first sighting no longer move forward.** This closes the
  residual left by the `last_activity_at` / `last_seen_at` monotonic fix: `sessions.started_at` and
  `agents.first_seen_at` were still overwritten on every pass. A pass whose earliest record is later
  than one already observed (compaction evicted the head, a skipped file, a duplicate-slug copy that
  starts later) now keeps the earlier stored start, and a NULL no longer erases a known one.
- **An observed error outcome now sets the agent's status to `error` even when its transcript has
  stopped growing.** The outcome (e.g. `terminated_early`) is read from the parent transcript, but
  the status CASE applied a new status only when the child's own `last_seen_at` advanced. A killed
  child therefore stayed `working` (later `unknown`) next to an `outcome_cause` that contradicted
  it, and was never counted as an error. An already-observed `completed` stays sticky.
- **A retention day window above 100 years is now refused at startup.** `DASHBOARD_RETENTION_EVENTS_DAYS`
  and `DASHBOARD_RETENTION_BACKUP_DAYS` had no upper bound, and neither did the policy's `maxAgeDays`.
  A window of about 1e8 days loaded fine, then produced an invalid cutoff date, so every daily
  retention run failed. The row prune runs first, so its failure also stopped the backup-file rule,
  which was valid, and backups piled up behind one logged error a day. Windows are now capped at
  36500 days, both in the config and in `assertRetentionPolicy`.
- **A retention journal receipt is now written in full or not at all.** The append ignored the
  byte count `writeSync` returned, so after a short write it `fsync`ed a truncated receipt and the
  prune committed as if the receipt were whole. It now loops until every byte is written, and a
  write that makes no progress throws, which rolls the deletion back.
- **A retention run no longer reports "more remain" when exactly the budget had expired.**
  `budgetExhausted` was `rowsMatched >= limit`, so a run that deleted the last `maxRowsPerRun`
  rows printed `N+` and the next run found nothing. The window query now checks whether another
  expired row lies past the budget.
- **A restore no longer damages the destination before it has checked the backup.**
  `restoreDatabase` deleted the destination's `-wal`/`-shm` pair and copied the backup over it,
  and only then ran `integrity_check`. A missing backup therefore failed after the live WAL was
  gone, and a corrupt one after the live file was overwritten. The backup is now copied to
  `<dest>.restoring`, checked there, and swapped in only when the check passes. On failure the
  destination is untouched and the staged copy is kept for inspection.
- **`openDatabase` closes the handle when its own setup throws.** A file that is not a database,
  or a connection that failed the WAL / foreign-key assertion, threw with the handle still open
  and unreachable.
- **`/api/health` no longer reports ingest fields when ingest is off.** With `DASHBOARD_INGEST=0`
  it still answered `ingest: "idle"`, `ingestSkips: {}` and `crossSessionUsageCollisions: 0`,
  describing a pass that never ran. Those fields and `lastTickDurationMs` are now omitted, as
  `sessionsExcluded` already was. The docs also now say that `"idle"` means the startup pass
  finished, not that it succeeded.
- **Hook commands ignore `~/.curlrc` and proxy settings.** The generated `curl` now starts with
  `--disable` and passes `--noproxy '*'`, so a curlrc cannot add tracing or a proxy and an
  `http_proxy` / `ALL_PROXY` cannot route the token and prompt away from loopback. Hooks from the
  previous installer are recognised and upgraded in place.
- **The hooks installer refuses a non-object `hooks` value and writes atomically.** An existing
  `"hooks": []` was silently replaced; it is now refused before any backup or write. The settings
  file is written to a temporary sibling and renamed over the target, following a symlinked
  `--out` and keeping the file mode; a failed write leaves the original bytes and names the backup.
- **The spawner gate covers more ways around it.** It now fails on a `package.json` script that
  binds wider than loopback (the wide address or a `--host` without a loopback value), on imports
  and direct dependencies of more subprocess-wrapper packages (`tinyexec`, `zx`, `nano-spawn`,
  `spawndamnit`, `cross-spawn-async`, besides the existing ones), and on the `vm` module.
- **A restore closes its check handle when `integrity_check` throws.** An I/O error during the
  check left the staged copy open with its `-wal` / `-shm` pair until the process exited.
- **The hooks installer keeps a dangling symlinked `--out`, and its temp file is exclusive.** A
  link whose target did not exist yet was replaced by a regular file; the target is now created
  and the link kept, and a missing target directory is refused. The temporary sibling is created
  exclusively, so a file or link already at that name is removed rather than written through. A
  failed write that followed a directory creation now names that directory instead of saying
  nothing was written.
- **Two dashboard texts no longer overstate.** The missed-frames detail no longer says a
  quarantined session is absent from the read API (it may still show its last good pass), and the
  empty live board no longer promises that the watcher will fill it, since ingest may be off.
- **The gate scripts no longer pass silently through a symlinked path.** Each compared
  `import.meta.url` (symlinks resolved) with `process.argv[1]` (not resolved), so running a gate by
  an absolute path through a symlink skipped it and exited 0. They now compare real paths.
- **The license gate counts unique package names.** A name installed at two versions under two
  licenses was counted twice; the same tree now reads 407 packages, not 412.
- **The Pages workflow scopes its token per job.** Only the deploy job can mint an OIDC token;
  the build job keeps `contents: read` and `pages: write`.
- **An unrouted request no longer writes its token into a log line.** Fastify's default 404
  handler logged `Route <METHOD>:<url> not found` as a plain message, bypassing the redacting
  request serializer, so `POST /api/stream?token=...` put the token in the log (and echoed it in the
  body). A root not-found handler now answers `{ error: 'Not found.' }` and logs nothing.
- **The cycle notice counts only agents in a cycle.** Agents below a cycle were counted as sitting
  in it (A->B, B->A, B->C, C->D read "4 agents"); the DAG and sessions views now name the cycle
  members and the agents below it separately.
- **The graph summaries disclose unreadable unpriced counts.** A negative or non-finite unpriced
  count was summed away, so +100 and -100 read as "no unpriced tokens"; each such agent is now
  named with its value and a readable total next to it is stated as a minimum. The cost sankey's
  hover text and prose follow the same rule, and its folded "other models" node reads as unreadable
  instead of summing +100 and -100 to 0.
- **The burners ranking no longer claims completeness when the counts disagree.** An untruncated
  answer whose returned agents differ from the served total now gets a banner, and a partial list
  never reads "All N".
- **The cost page states its age and can be refreshed.** A "Read ... ago" line, a Refresh costs
  button and a Retry on the error state replace a tile that told the reader to reload.
- **The Today tile no longer misfiles a new day just after UTC midnight.** The day boundary is the
  later of the clock tick and the read time, so a lagging tick no longer marks the new day's rows
  future-dated and warns that the corpus and the browser disagree.
- **The per-session analysis says when the difference is unreadable, and can retry.** A
  non-finite difference used to hide the mispricing signal silently; it now shows its own notice,
  and the error state has a Retry.
- **The live board's gap and reconnect banners no longer claim a refetch that has not happened.**
  They say the cards were refetched only once a refetch started after the gap has succeeded, and
  say it failed when it did. The reconnect banner no longer promises that a later frame will
  reveal what was missed: frame ids restart at 1 on every server boot, so after a reconnect a gap
  count is shown as a lower bound.
- **A legacy task-notification no longer links a child to a parent from quoted prose.** The
  parser read the first `<tool-use-id>` anywhere in a message that merely mentioned the tag; it now
  accepts only a message that starts with a closed task-notification element and reads the id
  inside it, so an unanchored child stays an orphan instead of getting an invented edge.
- **Token redaction in logged URLs leaves the rest of the URL byte-for-byte.** The docstring
  promised the path and other parameters were kept verbatim, but the URL was re-serialized
  (`%20` became `+`, a bare flag gained `=`). Only the `token` value is now rewritten, in place.
- **Read-API docs no longer overstate what the coverage counters mean or how `since` parses.**
  Excluded or quarantined sessions may still be in the totals at an older extent (not "counted
  nowhere"); `savingsUsd` is documented as a sum of per-subagent floored savings, not the
  difference of the two totals; `since` accepts zone offsets and `T24:00` (the 400 message now says
  so); unknown query parameters are ignored and numeric ones are coerced, as documented behaviour.
- **The web client's status and number texts claim only what it observed.** A frame with several
  failing handlers is counted as one dropped frame, and the dropped-frames note names no single
  cause; a server-error health answer no longer asserts the dashboard server is running (a proxy
  may have answered); token counts round before choosing a unit (`999,950` shows `1.0M`, with a `B`
  tier) and `-0` shows `0`; a health `schemaVersion` must be a safe non-negative integer; and the
  root error boundary no longer blames the server's data for a failure it cannot attribute.
- **A live session the pricing gate keeps refusing is no longer re-read on every poll.** The
  retry budget restarted whenever the transcript grew, so a session still being written while its
  model id was unpriced (12 of the 27 on 2026-09-26) was parsed in full on every tick: 10–18 s
  ticks that blocked the event loop and made every API call take 20–37 s. Consecutive failed passes
  now count whatever the bytes did; at three the session is quarantined, and a byte change re-reads
  it on a doubling schedule (1, 2, 4… passes apart, capped at 32) instead of at once. A successful
  read, a pricing-table change, the session leaving the disk or a corpus-root change clear it, and
  `sessionsQuarantined` on `/api/health` still counts it.
- **An unreadable slug or transcript no longer forgets the sessions it hides.** A slug directory
  whose listing or probe fails (EACCES, EIO, EMFILE under load), or a main transcript whose probe
  fails, made its sessions absent from the pass, and the watcher read that absence as "left the
  disk": it pruned their fingerprints and retry budgets, and the checkpoint commit dropped their
  persisted rows, so one transient fault cost a full re-read of every session under the slug the
  moment it recovered, or a from-scratch replay after a restart. Known sessions the enumeration
  reported as unreadable are now held, by the slug they were last enumerated under or by their own
  transcript path; a session hydrated from a checkpoint and never yet enumerated is held whenever
  anything at all was unreadable; a session that really vanished under a readable slug is still
  pruned on the same pass.
- **Corpus reader: an `lstat` that fails with anything other than ENOENT/ENOTDIR** (EACCES, EPERM,
  EIO) on a slug directory, a main transcript, a session directory or a subagent artifact is now
  recorded as an `unreadable` skip with its errno code instead of being mistaken for a vanished
  entry, so an affected session is no longer ingested main-only, silently checkpointed as complete
  and never re-read; enumeration reports it under `ingestSkips` on `/api/health` and the watcher
  keeps it on the re-read schedule until the probe recovers.
- **The hooks installer reports the write failure even when its cleanup fails too.** When the
  settings write failed and removing the temporary sibling threw as well (a directory sitting at
  the temp path, `EISDIR`), the bare cleanup error surfaced and the "Failed to write … a backup was
  taken at …" message was lost; the cleanup is now guarded, and the write failure is always the
  error reported, with the original as its `cause`.
- **Web, DAG view: a count that runs the other way is no longer reported as a slice or a negative
  gap.** Both disagreement checks were inequalities, but the sentences they gated described only
  "fewer returned than counted", and the edge banner subtracted the two raw. A read that drew three
  agents while counting two printed "3 of the 2 agents … are drawn … so this picture is a slice",
  and one that returned three edges while counting two printed "-1 of the 2 edges … were not
  returned … They are not in the picture below". The page, the caption and the accessible summary
  now name the direction ("3 agents are drawn, but this same read counts only 2", "3 edges returned
  against 2 counted") and say the answer and its own count disagree, without claiming a slice or a
  missing edge they cannot see.

---

## Appendix — the v1.0 assignment board (moved from TODO.md, 2026-12-07)

_The whole board as it stood when `v1.0.0` shipped, kept verbatim: headings are one level
deeper, the KC-4 row carries its outcome and the Wave 5 row is closed. Its open boxes were
carried over to the reduced [`TODO.md`](TODO.md); the boxes below are not updated any more._

Open work for **agenthropic**, keyed to the work packages (WPs) in
[`docs/analysis/development-plan.md`](docs/analysis/development-plan.md) as amended by
[`best-path-decision.md`](docs/analysis/best-path-decision.md) §6 (applied 2026-07-06).
Completed milestones move to [`DONE.md`](DONE.md). For the project's history and the
document map, see [`docs/analysis/PROJECT-STATE-2026-07-06.md`](docs/analysis/PROJECT-STATE-2026-07-06.md).

> **Status:** `[ ]` open · `[~]` in progress · `[x]` done (then move to `DONE.md`).
> **v1.0 = the DAG + cost cockpit answering the five daily questions — no alerts**
> (best-path §6.1). The original CD-8 gate ("no production code until `WP-S7` reads GO")
> is history: implementation began 2026-07-11.
>
> **Owner decisions on the KC defaults.** Five times the owner explicitly chose to
> continue where a checkpoint's default said otherwise: implementation start before the
> CD-8 conditions were met (2026-07-11); continued work after KC-0 (2026-07-18) and
> KC-1 (2026-07-29) passed unmet; the v2.0 alerts core (A1–A7 + A10) built ahead of
> KC-5's entry condition, shipping dark (2026-10-24); and the `v1.0.0` tag cut on
> 2026-12-04, three days after KC-4 passed untagged (2026-12-04). Each decision covered dispatching
> work only. Nothing was archived; the open physical acts stayed open and the owner's;
> the spike numbers stayed PROVISIONAL; no new analysis was written (roadmap §8); A8/A9
> stayed cut; every security invariant binds unchanged. **KC-4 (v1.0 tagged by
> 2026-12-01) passed without a tag; the owner chose the late tag over the archive default
> on 2026-12-04.** The release ships with the same open owner boxes as before.
>
> **Schedule of record:** [`roadmap-v1-v2-2026-07-06.md`](docs/analysis/roadmap-v1-v2-2026-07-06.md)
> — kill checkpoints **KC-0…KC-5 with default-death**. Gate A signs by **2026-07-13**
> (KC-0) or the project archives by default; **v1.0 hard date 2026-12-01** (KC-4).
> Check today's date against the KC calendar below before dispatching anything.

---

### How to run this board with parallel agents (the coordination protocol)

An orchestrating session (any model) dispatches the lanes below to parallel subagents.
The rules that keep them from colliding:

1. **One lane = one agent = the listed path ownership.** An agent WRITES only inside its
   lane's paths; it may READ anything in the repo.
2. **Orchestrator-only files:** `TODO.md`, `DONE.md`, `WORKLOG.md`,
   `docs/analysis/PROJECT-STATE-*.md`, `CLAUDE.md`. Lane agents never edit these — they
   return a report; the orchestrator updates the trackers and writes the WORKLOG entry.
3. **Lanes in the same wave are disjoint by construction** — dispatch them concurrently.
   A lane whose dependency WP is not `[x]` must not start.
4. **Spike lanes are read-only against `~/.claude/projects`** — never write, move or
   "fix" real transcripts. All spike output stays under `spike/` and is labeled
   THROWAWAY (it dies after WP-S7; nothing under `spike/` is production code).
5. **No agent runs git commands.** Committing is Ivan's explicit call, always.
   **Amended 2026-10-28:** the remaining v1.0 work runs as branch lanes — one worktree per lane
   under `~/Development/_branches/`, disjoint write sets, hot files written only on `main`. See
   [`branch-lanes-2026-10-28.md`](docs/analysis/branch-lanes-2026-10-28.md).
6. Everything written is **English**; security invariants (bottom of this file) bind
   every lane; if a probe needs a listener (it shouldn't), loopback + token, no exceptions.

---

### Step 0 — Gate A + the KC signature _(Ivan; blocks the spike lanes; **deadline 2026-07-13 = KC-0, sign-or-archive**)_

Per the schedule of record ([`roadmap-v1-v2-2026-07-06.md`](docs/analysis/roadmap-v1-v2-2026-07-06.md)
§8), signing Gate A and the KC schedule can be one act. A dated deferral note is **no
longer a valid third state** — KC-0's failure branch is archive.

- [x] **Approve CD-1…CD-10** ([`concept-analysis-v2.md`](docs/analysis/concept-analysis-v2.md) §3)
  and **LB1/LB2** (§2). The plan is recommendation-only until signed. (date: **2026-07-10**)
- [x] **Accept the KC schedule** — the roadmap §4 checkpoints, **including default-death**.
  (date: **2026-07-10**)
- [ ] **Open the friction log** (add start/end dates to best-path §9) — runs concurrently
  with Phase 0; its day-14 reading is a KC-1 kill clause. **← Ivan's own act; still open.**
- [ ] **Install ≥1 free rival dashboard** and try the five daily questions against it
  during the log window — the cheapest experiment, never yet run (red-team §6). If a
  rival answers **≥4 of 5 acceptably**, KC-1 fires regardless of the spike verdict.
  **← Ivan's own act; still open.**
- [x] **Approve running Phase 0** (the throwaway feasibility spike below). (date: **2026-07-10**)

> **Gate A is PARTIALLY signed (2026-07-10).** The three decision boxes are signed, which
> authorizes Phase 0 to run — the spike lanes below are unblocked as of today. **KC-0 is
> NOT yet satisfied:** its stay-alive condition is *all five* Step-0 boxes checked by
> **2026-07-13**. The two remaining boxes are physical acts only Ivan can perform (start
> the friction log; install and try a rival dashboard). If they are still `[ ]` on
> 2026-07-13, KC-0's default branch — archive — fires regardless of spike progress.

**Also parked with Ivan (not blocking, decide any time):** approve `LICENSE` (MIT —
PROC-4; a standard MIT `LICENSE` draft, © 2026 Ivan Baev, now sits in the tree
uncommitted — approving means asking for it to be committed, or request a different
license and it gets replaced). _(Committing the docs is **done** — first commit `9dfcc9c` pushed to the PUBLIC
origin 2026-07-11; future commits/pushes still need an explicit ask. The former "pick a
red-team exit" item is **retired**: the KC table replaced the exit choice — Exit B is
absorbed into Phase 0 inside CD-8, Exit A is every checkpoint's failure branch, Exit C
is eliminated by the KC-0 deadline.)_

### The KC calendar — check today's date against this FIRST

Binding once Step 0 is signed; dates from roadmap §4. Every failure branch is the
**default** — it executes without a meeting, a reassessment, or a new analysis.

| Checkpoint | Date | Stay-alive condition | On failure (the default) |
|---|---|---|---|
| **KC-0** | **2026-07-13** | All Step-0 boxes above checked | Archive — **DATE PASSED UNMET (2 of 5 boxes open); default overridden by owner instruction, see above** |
| **KC-1** | **2026-07-27** | WP-S7 verdict written **+** the THROWAWAY DAG-with-dollars render exists **+** the friction log has not crowned a rival (≥4/5 questions) | Archive — **DATE PASSED UNMET: clauses 1 and 2 green, clause 3 unsatisfiable (log never opened); default overridden by owner instruction, see above** |
| **KC-2** | **2026-09-14** | Phase 1–2 exit gates green; at most **one** velocity rebase applied — **MET; ticked 2026-09-18, four days after the date** (the session that owns the tick was inactive 2026-09-10 → 09-18, so the bookkeeping is late, not the condition: nothing in the tree changed after 2026-09-10). Phase 1 and Phase 2 exit gates ✅ (their rows below), all eight gates green on 2026-09-18 over that unchanged tree (2,428 tests, 100% coverage ×5), CI `success` on the pushed SHA `39e565a`, **zero** velocity rebases applied. The descope ladder was not pulled. | Descope ladder (roadmap §5) or archive |
| **KC-3** | **2026-10-12** | The three P0 moat proofs green & merge-blocking — _the merge-blocking half became satisfiable on **2026-08-25**, when `main` started requiring the `ci` check; it blocks a contributor, not the owner (`enforce_admins: false`)._ **Condition MET on the date; tick still Ivan's (late bookkeeping, as KC-2).** Re-verified 2026-10-22: the last pushed `main` SHA before the date, `2d85a71` (2026-10-05), has CI run `37306525655` = `success`, with `p0-token-reconciliation` (6), `p0-double-replay` (4), `p0-dag-rebuild` (4) and the fourth proof `p0-five-daily-questions` (6) green in its log; `gh api …/branches/main/protection` → `contexts: ["ci"]`, `enforce_admins: false`. The uncommitted working tree is green on all eight gates under Node 22.23.2 (3,449 tests). | Archive |
| **KC-4** | **2026-12-01** | **v1.0 tagged. The date does not move.** **PASSED WITHOUT A TAG; the owner chose the late tag on 2026-12-04, and `v1.0.0` was tagged and released that day.** | Archive + public write-up |
| **KC-5** | earned, not dated | 14 consecutive days of real daily v1.0 use + ≥3 friction-log entries wanting alerts | v2.0 cancelled; maintenance mode |

**Agent rules at a failed checkpoint:** no agent ever archives, deletes, `git`-resets or
`rm`s anything — "archive" is Ivan's manual act. A session that finds a KC date passed
unfulfilled does exactly three things: **(1)** report the failed checkpoint and its
default branch, **(2)** stop dispatching new work, **(3)** decline new analysis (the
roadmap §8 freeze) and new code. Only Ivan's explicit instruction in chat overrides a
default.

#### Empirical prelude — the desktop Phase-0 probe already ran _(2026-07-04)_
A read-only probe of the real `~/.claude/projects` corpus **pre-answers CD-1**:
[`phase0-probe.md`](docs/analysis/phase0-probe.md) → **`CONDITIONAL-GO → build`, confidence 85**
(depth-1 = 0%-orphan hard key · depth-2 recovers 100% · 100% of tokens attribute to an
`agentId` · Σ summed from child transcripts). This **de-risks but does not replace** the formal
spike (WP-S1/WP-S5 still need the paired-capture corpus + Ivan's tree sign-off). It hands
Track S an **11-item parser-requirements acceptance gate** — the reconstructor is GREEN only
when it: (1) keys spawns on **`Agent`/`Workflow`, never `Task`** (0 `Task` blocks exist);
(2) walks **both** layouts (flat + nested `workflows/wf_*`; nested = 85%); (3) uses two join
schemas; (4) indexes subagents as **parents** (self-referential); (5) joins on structural
block-id equality, never substring; (6) **sums tokens from child transcripts** (parent rollup
≈0%); (7–11) legacy `2.1.70` fallback · compaction resets (63/117) · concurrency-safe on
`session-uuid`+timestamps (92/117 overlap) · version detection but **branch on directory
shape** · intra-workflow edge reconstruction via `journal.jsonl`+`promptId` **(unproven —
EMP-1; proving it is in-scope for Lane S5)**.

---

### Phase 0 · feasibility spike — ✅ COMPLETE 2026-07-10 (verdict CONDITIONAL GO ~90%)

_Full record in [`DONE.md`](DONE.md) (2026-07-10 entry) and the verdict
[`phase0-verdict.md`](docs/analysis/phase0-verdict.md); parser findings consolidated in
[`parser-spec.md`](docs/analysis/parser-spec.md). All spike output under `spike/`
(THROWAWAY, git-excluded)._

- [x] **Wave 1** — S1 hostile corpus (5 sessions · 224 agents; crashed-no-Stop, depth-2,
  mid-PreCompact, two concurrent same-slug) · X10 WORKLOG template.
- [x] **Wave 2** — S2 ingest-primacy → **CD-1 JSONL-PRIMARY confirmed** (edge 100% ×5,
  0/463 hook-sourced; found `<task-notification>` 3rd flat join path) · S3 join-key →
  **HARD KEY 6654/6654** (found `queue-operation` 3rd schema → 224/224) · S4 hooks →
  **`SubagentStart` is not a real hook**, only `UserPromptSubmit` fires.
- [x] **Wave 3** — S5 tree smoke **PASS 5/5** + EMP-1 (**wave-partial ordering, not
  total**; two same-slug sessions = **two independent roots**) · S6 reconciliation
  (**parent rollup 0.00%**, `message.id` dedup 8540→3339, corpus ≈$345.91) + the
  **THROWAWAY DAG-with-dollars render** (KC-1 stay-alive condition — exists).
- [x] **Wave 4** — S7 verdict → [`phase0-verdict.md`](docs/analysis/phase0-verdict.md):
  **CONDITIONAL GO ~90%**. Three new parser MUSTs beyond the 11-item gate
  (`<task-notification>` flat join · `queue-operation` 3rd join schema · `message.id`
  dedup + bucket/model pricing) captured in
  [`parser-spec.md`](docs/analysis/parser-spec.md). First velocity number recorded.

> **Still self-check — the one open spike-adjacent act is Ivan's.** Every number above is
> scored against machine inventories, not Ivan's hand-labeled trees. Filling the five
> `spike/corpus/sessions/*/LABEL-ME.md` (224 per-edge blanks — esp. confirming `69ac12d0`
> + `a362e15d` stay two independent roots) is the **KC-0/KC-1 human act** that upgrades
> the WP-S7 GO from *conditional / self-check* to *human-verified* and ratifies it.

---

### Optional documentation lanes — ✅ ALL COMPLETE 2026-07-10

Ran alongside the spike (no Gate A needed); each closed its `corpus-audit-2026-07-06.md`
finding IDs. Recorded in [`DONE.md`](DONE.md) (2026-07-10 entry).

- [x] **Lane DOC-A** (LOST-1/2/3/4) → [`recovered-source-material.md`](docs/analysis/recovered-source-material.md):
  24-capability feature matrix as a UI checklist, OTel `query_source` note,
  hook-schema-drift risk, cost sizing. Indexed in the README table.
- [x] **Lane DOC-B** (LOST-5/7) → Satisfies column on the
  [`concept-analysis-v2.md`](docs/analysis/concept-analysis-v2.md) CD table + the
  10-scenario negative-test catalogue in `docs/site/contributing/testing.md` §5.1.
- [x] **Lane DOC-C** (LOST-6 + audit §9.5) → [`ux0-design.md`](docs/analysis/ux0-design.md):
  IA map, five question-to-screen flows, ASCII wireframes for the four views, the
  uncertainty/honesty visual language (inferred edges, estimated costs, `'unknown'`
  status always visible).
- [x] **Lane DOC-D** (OPEN-1…9) → [`open-decisions.md`](docs/analysis/open-decisions.md):
  each open question with its recommended resolution, as sign-off checkboxes.
  _(Deciding them still stays with Ivan.)_

---

### Implementation board _(released by the WP-S7 GO verdict; running under the owner overrides)_

Authored and dependency-ordered in the development plan (§4 waves, §5 catalog), as
amended by best-path §6. Status as of **2026-07-29**: **Phases 1–2 are substantially
complete, Phase 3 is complete except its proof suites, Phase 4 is complete on the
server side and in progress on the SPA.** _(Updated **2026-07-30**: the SPA landed too —
all four views ship. Everything below is now **committed and pushed** — `9b6c6b3` on
`main`, on Ivan's explicit "push"; further commits still need their own explicit ask.)_
_(Updated **2026-08-09**: the 2026-07-31 → 2026-08-09 hardening waves are committed and
pushed on a second explicit "push" — coverage pinned at **100/100/100/100 in all five
packages** with zero pragmas and guard tests, the status lifecycle + WP-IN12 watchdog
live, the corpus-scale benchmark + read-path fixes, the WP-D10 retention mechanism
(values still OPEN-1/2/3), the web/API honesty audits, and the six approved audit
fixes — **1318 tests**. See DONE.md Milestone 1 for the full record.)_
_(Updated **2026-08-15**: the 2026-08-10 → 2026-08-15 review-remediation waves are done but
**UNCOMMITTED** (base `2f8d103`) — the 14-item parser gate is now **14/14 implemented** (the
last one, #7 legacy bare-`Explore`, ships as a defensive fallback with a DISTINCT persisted
`legacy_explore` provenance; #7 and N1 stay **absent from real corpus**, so they remain
PROVISIONAL fallbacks, not measured paths), plus M-14 duplicate-`session-uuid` dedup at
enumeration (gate item #9 hardened: two slugs holding the same session uuid now ingest once,
smallest slug wins, the loser is counted as a `duplicate-session` skip), M-15 byte-offset
tail-read cache (a poll pass costs O(new bytes); `lastTickDurationMs` on `/api/health`), and
M-16 listen-before-replay with `ingest: 'replaying' | 'idle'` on `/api/health`. Gates on the
merged tree: typecheck · lint · format:check · gate:spawner · gate:licenses green, **105 test
files / 1540 tests, 100/100/100/100 in all five packages**. New PROVISIONAL constants:
`OVERLAP_BYTES` = 4096, tail-cache caps 128 MiB / 512 entries, M-14 smallest-slug-wins.)_

> **Recorded architectural divergence (deliberate, not a defect to refactor):** JSONL is
> parsed and ingested straight into the projections (`sessions` · `agents` ·
> `orchestration_edges` · `token_usage`) inside a single transaction per session.
> `events_raw` therefore holds **hook events only**, and the WP-IN6→IN7 normalizer /
> projection pair was never built as separate stages. This keeps CD-1 (JSONL-primary)
> intact — hooks contribute **liveness only, never structure** — and keeps replay
> idempotent, but the WP rows below are marked accordingly rather than silently ticked.

#### Phase 1 · Foundation, security spine, storage, ports _(security + coverage LIVE; KC-2 window — Phases 1–2 complete by **2026-09-14**)_
- [x] **Foundation/CI (F):** WP-F1 scaffold — pnpm monorepo `apps/server` · `apps/web` ·
  `packages/shared` · `packages/core` (server/web-import-free moat IP, best-path §6.7) ·
  `packages/test-fixtures` · `hooks/`, Node 22 · F2 lint (eslint + prettier `format:check`) ·
  F3 coverage-harness (v8) · F4 CI (`.github/workflows/ci.yml`) · F5 no-spawner gate
  (`scripts/check-no-spawner.mjs`) · F6 license scan (`scripts/check-licenses.mjs`) ·
  F7 security contract tests (`apps/server/test/security-contract.test.ts` — **GREEN**,
  turned by WP-U0) · F8 backup/tested-restore (`db/backup.ts` + `test/backup.test.ts`).
  - **Correction 2026-09-26 — F5 was ticked half-built.** `WP-F5` is "static no-spawner +
    **no-SSRF** gate" (development-plan; roadmap Phase 1 "no-spawner + no-SSRF static gates
    (F5)"), and CD-7 makes no-SSRF CI-blocking, but `check-no-spawner.mjs` never carried an
    outbound pattern: the invariant rested on `RELEASE.md` §2's grep and review (the docs
    said so honestly; this row did not). **Now built:** an outbound-network family applied to
    server-process source (`apps/server/src/`, `packages/*/src/`) — `fetch(`, node
    `http`/`https`/`http2`/`net`/`tls`/`dgram`/`dns`, 13 HTTP client packages as specifiers,
    `WebSocket`/`EventSource` clients, `XMLHttpRequest` — plus an HTTP-client denylist for
    the server and library manifests; browser code and tests are out of scope by path. OK
    line gains `; 93 server-process files checked for outbound network calls`, still exit 0
    on this repo. `scripts-gates.test.ts` 41 → 60; six gate mutations each killed (fetch
    pattern off, `net` dropped, `got` dropped, scope widened to every file, manifest check
    off, scope narrowed to packages). The dynamic SSRF test stays the v2.0 dispatcher's
    Done-when (`WP-A4`/`WP-A10`).
- [x] **Data (D):** WP-D1 ports+shared types (`packages/shared/src/ports`, `types/rows.ts` — since WP-U12 `types/enums.ts`; the dead `*Row` types were deleted) ·
  D2 SQLite/WAL — **better-sqlite3 only**, pragmas asserted at open · D3 migration runner ·
  D4 `events_raw` append-only substrate (proven in `test/events-raw.test.ts`) ·
  D6 sessions+agents · D7 `orchestration_edges` · D8 `token_usage`.
- [x] **WP-D5 `events`** — **wired**, not retired. `SqliteEventStore.append` now writes the
  raw row and its normalized projection in **one transaction** (proven by a rollback test);
  a duplicate idempotency key produces zero rows in both tables. Only identifiers are
  projected — never payload content. `occurred_at` is **receipt time**, because the WP-IN1
  envelope carries no event-originated timestamp, and every DTO row says so via
  `occurredAtSource: 'receipt'` rather than letting a consumer mistake one for the other.
  Id extraction is total and defensive (the receiver accepts any shape: non-object payloads
  and non-string ids yield NULL, no silent coercion). Read side: `GET /api/sessions/:id/events`
  — Bearer-gated, 404 unknown session vs **200 + empty array** for a session with no hook
  events (different facts, not conflated), oldest-first with an `id` tiebreak, paginated
  with `total` so truncation stays visible. Hooks remain **liveness only, never structure**:
  P0 proof 3 still shows the DAG dump unchanged by hook appends. _(Honest residue:
  `jsonl`-source envelopes are stored raw but deliberately not projected; rows whose
  `session_id` could not be extracted belong to no session timeline and are reachable only
  via `events_raw`; the shared `InMemoryEventStore` fake does not mirror the projection.)_
- [x] **WP-D10 retention+redaction** _(closed 2026-09-10 — L9 wired the signed D3 values)_ — redaction is live (**`apps/server/src/hooks/redact.ts`**
  — the old `hooks/redact.ts` path recorded here was stale; the repo-root `hooks/` holds only
  the installer, and `hooks/README.md:146` already cited the correct path). It runs at the hook
  ingest boundary **before** the envelope, so the idempotency key is computed over the redacted
  payload and persistence never sees the raw body; `redactTokenInUrl` is separately wired into
  the Fastify log serializer. The corpus path needs none — it persists no raw payload.
  **Retention mechanism now implemented** (2026-08-07, `apps/server/src/retention/`): bounded,
  transactional prune over the `events`/`token_usage` projections with a dry-run mode, an
  fsync'd JSONL cost receipt written inside the delete transaction, a `keepMinimum`-floored
  backup-file expiry, and a static source guard proving no DML ever targets `events_raw`,
  `sessions`, `agents`, `orchestration_edges`, `model_pricing` or `schema_version`. Default
  (`NO_RETENTION`) is a byte-identical no-op that opens no transaction; pruning `token_usage`
  is refused outright without an explicit `acknowledgeCostLoss`. 80 tests, 100% coverage.
  **Held `[~]` until 2026-09-10 because:** the policy VALUES stayed blocked on OPEN-1/2/3 — Ivan's decision,
  not an agent's — and nothing invokes the runner on a timer or over HTTP, deliberately, until
  the policy is signed. The two additive prune indexes are now **built** (migration 10
  `retention-scan-indexes`: `idx_events_occurred_at_id`, `idx_token_usage_occurred_at_id` —
  keyed `(occurred_at, id)` because the batch cursor is (age, id), not age alone). They are
  pure read-path accelerators — a dropped index costs speed, never truth — so nothing else in
  the suite would have noticed their absence; `migrations.test.ts` asserts them over
  `sqlite_master` for exactly that reason. Known residue: a pruned `token_usage` row whose source JSONL still exists returns on
  the next replay — totals self-heal upward, never silently down, but space is not durably
  reclaimed until segment archival exists (an argument for pruning `events` only, for now).
  - **Decided 2026-09-09 (D3, Closing board):** `DASHBOARD_RETENTION_EVENTS_DAYS=90`;
    `token_usage` never pruned in v1.0 (`NO_RETENTION` kept, `acknowledgeCostLoss` refusal
    stays); backups `DASHBOARD_RETENTION_BACKUP_DAYS=30`, `_KEEP_MIN=7`. Wiring is Wave-2 lane L9.
  - **Wired 2026-09-10 (L9, closes the row):** `loadRetentionValues` in `apps/server/src/config.ts`
    (defaults 90 / 30 / 7; `0` disables a rule; a malformed value throws;
    `DASHBOARD_RETENTION_TOKEN_USAGE_DAYS` set → refuses to start), `signedRetentionPolicy`
    in `retention/policy.ts` (`tokenUsage` always `null`), and `index.ts` chains
    `retention.run` after each *successful* daily backup inside its own try/catch; boot logs
    a dry run and prunes nothing. Journal: `<DASHBOARD_DB_PATH>.retention-journal.jsonl`.
    Docs: configuration.md, backup-restore.md, running.md, ADR CD-10 as-built 2026-09-10.
    Residual by decision: `token_usage` is unbounded in v1.0.
- [x] **NODE-PIN** _(toolchain, done 2026-09-09 — L6)_ — **the repo does not pin a Node version
  locally, and the default one on this machine silently fakes a whole-suite failure.**
  `package.json` declares `engines.node >= 22` and CI pins `node-version: 22`, but there is no
  `.nvmrc`, and the shell default resolves to `/opt/homebrew/bin/node` **v26.7.0**. The installed
  `better-sqlite3` binding is built for `NODE_MODULE_VERSION 127` (Node 22) and refuses to load on
  `147`, cascading into `Cannot read properties of undefined (reading 'close'/'cleanup')` across
  every DB-touching test — the P0 proofs, `security-contract`, `hook-receiver` and
  `security-stream` included — plus ~16 spurious `localStorage is undefined` failures in
  `apps/web` under jsdom. Measured 2026-09-01: the same tree shows a full cascade on v26 and
  **15 real failures on v22**. The failure is loud, large, and blames the wrong files.
  **The fix is a fork Ivan has to pick, so it is not taken here:** either (a) pin to 22 — add
  `.nvmrc`, tighten `engines` to `>=22 <23` — or (b) actually support 26, which means rebuilding
  the native binding and widening CI to a version matrix. Declaring `>=22` while shipping a
  binding that only loads on 22 is the part that is currently untrue either way. Workaround
  meanwhile: `export PATH="$HOME/.nvm/versions/node/v22.23.2/bin:$PATH"`.
  - **Decided 2026-09-09 (D2, Closing board):** (a) — `.nvmrc` = `22`, `engines.node` tightened
    to `>=22 <23`, README says so. Wave-1 lane L6.
  - **Done 2026-09-09 (L6):** `.nvmrc` = `22`; `engines.node` `>=22 <23`; `.npmrc`
    `engine-strict=true`; CI `node-version-file: .nvmrc`; README, `SECURITY.md`,
    `CONTRIBUTING.md`, three site pages. **Found while proving:** pnpm checks `engines` against
    the Node that runs pnpm — here corepack's shim hard-codes nvm's v22.23.2 (userAgent
    `node/v22.23.2`) — while `pnpm run` hands scripts the first `node` on PATH (`pnpm exec
    node -v` → v26.7.0). So a scratch copy with `engines` `>=22 <23` installs cleanly under the
    v26 shell and would still run vitest under v26: the plan's "fails at install" proof is
    vacuous on this machine, and the headline cascade lives at run time. Hence
    `scripts/check-node-version.mjs` (reads `.nvmrc`, compares majors, missing-is-loud, no
    child process), run first by `test` and `start` and standalone as `gate:node`. Proved:
    under the v26 shell `pnpm run test` stops at the guard with a pointed message (rc=1);
    under v22 it prints OK and the suite runs. Beyond D2's letter, within its intent — Ivan
    may veto the script. Not taken: pnpm's `useNodeVersion` (downloads its own Node; heavier
    than asked). Seven gates re-run after: all rc=0, spawner scans 266 files. **Coverage
    caveat:** `scripts/**` sits outside every package's coverage include, like the two
    existing gate scripts, so the 100 % table says nothing about this guard; its evidence is
    a ten-case `.nvmrc` probe (missing, empty, `lts/*`, trailing comment → rc=1; `22`, `22\n`,
    `v22`, `22.23.2` → OK; other major → rc=1), run 2026-09-09.
    **AMENDED 2026-09-23 (finding C-8).** "Run first by `test` and `start`" was true of the
    ROOT scripts only; every per-package entry point bypassed the guard. Measured that day:
    `pnpm --filter @agenthropic/server exec node -p process.version` → v26.7.0, unguarded.
    Now wired into `apps/server`'s `dev`/`start`/`bench`/`test`, `apps/web`'s `dev`/`test`
    and the `test` script of `packages/shared`, `packages/core`, `packages/test-fixtures`, as
    `node ../../scripts/check-node-version.mjs && …` (the script resolves `.nvmrc` from
    `import.meta.url`, so the relative path works from `apps/*` and `packages/*` alike).
    Proved: rc=0 from `apps/server` and `packages/shared` under v22, rc=1 from `apps/web`
    under v26 with the pointed message, and `pnpm run test` now prints the guard's OK line
    **six** times (root + five packages). Deliberately NOT wired: `build`, `typecheck`,
    `lint`, `format:check`, `render-claims` - the native ABI does not participate in them.
    Still bypassable by invoking `vitest`/`tsx` directly, which goes through no package script.
- [x] **BENCH-SHAPE** _(benchmark — closed 2026-10-31 on owner delegation D9)_ — **the measured `34.87-39.92 s` cold replay
  does not describe the real corpus, and the gap is per-session size, not total bytes.**
  Established 2026-09-01 at the source: `corpus-scale.ts` deliberately never reads
  `~/.claude/projects` (`:82`, `:740`) — it plants a synthetic corpus (`:1349`) whose per-session
  size is two literals, `DEFAULT_RECORDS = 1800` x `DEFAULT_RECORD_BYTES = 4100` (`:253-254`) =
  **7.038 MiB** (~7.07 with subagents). That single constant is the whole provenance of both
  retired figures: `141 x 7.07 = 996.4 MiB` and `1855 x 7.07 = 12.80 GiB`. Measured on disk the
  same day, the real corpus is **51 sessions / 2477 subagent transcripts / 1335.5 MiB =
  26.19 MiB per session** — 34% more bytes in total, but **3.7x the benchmark's per-session
  size** and 1.8x the WP-S1 median it was calibrated against. Linear-in-bytes puts real cold
  replay near ~47-53 s; a session is parsed as a unit, so any per-session superlinearity lands
  precisely on the axis that is 3.7x off. **Settle it by rerunning with `--records` /
  `--record-bytes` at the real shape — NOT done here, because a benchmark rerun changes a number
  Ivan has to stand behind.** Feeds OPEN-1/2/3. See the 2026-09-01 WORKLOG entry.
  - **Measured 2026-09-09, unratified** — five runs at the real shape, command lines and raw
    logs in `docs/measurement/cold-replay-2026-09.md` + `runs/2026-09-09/`: **81.68–92.29 s**
    at today's real per-session shape (61 sessions × 26.80 MiB, 2,747 B/record), **61.65 s** at
    this row's 2026-09-01 shape (53 × 26.19 MiB); the band scales with records, not bytes
    (byte-linear transfer underestimates it 1.10–1.61×), and the real shape costs 4.1–6.1× the
    band per session; synthetic lower bound (subagent bytes folded into one file). Ivan ticks
    this row; the doc's §7 lists every line that changes then.
  - **Closed 2026-10-31 (D9, agent-measured)** — superseded by a direct measurement on the real
    corpus instead of a synthetic rerun: **≈120.4 s** cold replay for 5.70 GiB / 362 sessions /
    2,490 subagent files on `dcf3aee`, one sample on a machine at load 67–91 (upper side, not a
    band). Both synthetic figures are now historical. Evidence:
    `docs/measurement/real-corpus-boot-2026-10-31.md`.
- [x] **WP-U0** _(backend)_ — Fastify bootstrap: loopback-or-fail (plus post-listen address
  re-verification that hard-exits), timing-safe token compare, same-origin SSE check,
  TypeBox, config. _(D9 merged into C1; WP-X11 vector-DB stub **deleted** per best-path §6.3.)_
- [x] **Delivery/QA (X):** WP-X1 golden fixture corpus (`packages/test-fixtures` — 6
  fixtures: flat tool_use · nested workflow · queue-operation · task-notification recovery ·
  depth-2 sync · usage dedup) · X5 blocking >90% coverage gate (enforced per package in CI).
- [~] **WP-X2** labeled annotations + loader — the **loader half is built** (2026-08-07):
  `packages/test-fixtures/annotations/` holds the schema, the loader, blank templates for
  60 claims, and `packages/core/test/hierarchy-gate.test.ts`, which computes the one-sided
  Wilson lower bound and fails the gate unless it clears 0.95. The arithmetic is pinned:
  n ≥ 0.95 · 1.6449² / 0.05 → **n ≥ 52 with zero errors**, ~n ≥ 90 to survive a single one.
  With no filled annotations present the gate reports **"substrate unavailable"** rather
  than passing vacuously. **Still blocked on Ivan's LABEL-ME act** — the human ground truth
  itself: fill the `__________` blanks in `annotations/templates/`, save into
  `annotations/human/`, then run
  `pnpm --filter @agenthropic/core exec vitest run test/hierarchy-gate.test.ts`.
  ⚠️ Caveat to weigh before committing filled templates: `spike/` is git-excluded, so the
  annotations would land without the substrate they were labelled against, degrading the
  gate back to "substrate unavailable" for anyone else checking out the repo.
- [x] **WP-X6** README badges + donation — CI (real workflow status) · Node (from
  `engines.node`) · MIT (linked to `LICENSE`). Coverage/npm/CodeQL badges deliberately
  **not** added: nothing real backs them today. Support section added.
- [x] **WP-X7** GitHub Pages build — `.github/workflows/pages.yml` (official
  `configure-pages` → `jekyll-build-pages` → `upload-pages-artifact` → `deploy-pages`
  flow, zero new dependencies). Publishes **`docs/`, not `docs/site/`** — 129 relative
  links point outward to `../analysis`, so a site-only publish would break them;
  `docs/ai/` is git-excluded and absent from the CI checkout. **UNBLOCKED 2026-08-25 — the
  site is live** at <https://ivanbbaev.github.io/agenthropic/>. The blocker was real while
  it lasted: the 2026-08-07 claim recorded here ("`enablement: true` turns Pages on via the
  API, so the one-time Settings → Pages click is gone") was **wrong, and two real runs
  disproved it** (`31318246506` on 2026-08-09, `31879212583` on 2026-08-15): `Create Pages
  site failed. Error: Resource not accessible by integration`. `pages: write` authorises
  **deploying to** an existing Pages site; **creating** one needs repo-administration rights
  that the default `GITHUB_TOKEN` never has. That is why it took an owner-credentialled call:
  `gh api -X POST repos/IvanBBaev/agenthropic/pages -f build_type=workflow` → `has_pages:
  true`, `build_type: workflow`. Re-running the previously failed `32863218759` then
  **succeeded**, and `curl` returns HTTP 200 on both `/` and `/site/`.
- [x] **WP-A1** alert port (v2-facing; not on the v1.0 critical path). _Done 2026-10-24:
  `AlertSinkPort` + `AlertNotification` union in `packages/shared`, with an in-memory fake._
- **Exit gate:** coverage >90% green & blocking ✅ (now genuinely including `apps/web` —
  its script ran without `--coverage` until 2026-07-30, so the thresholds silently never
  executed) · security/license gates red on violation ✅ · WP-F7 green via WP-U0 ✅ ·
  `events_raw` append-only proven ✅ · WAL + tested restore ✅ · badges green ✅ — and as
  of 2026-07-30 the badge finally means what it says: CI is `success` on `9b6c6b3`, the
  first pushed commit containing Waves 1–4 (until then the newest run on `main` was
  `eded0b3` from 2026-07-12, so the badge attested only to the Phase-1 foundation) ·
  Pages builds ✅ **as of 2026-08-25**, and ticked the only way this box allows — by a green
  `pages.yml` run (`32863218759`, re-run after enablement), not by assumption. Three runs
  had failed before it, all the same cause: `30528892265` (`Get Pages site failed … Not
  Found`), then `31318246506` and `31879212583` after `enablement: true` was added (`Create
  Pages site failed … Resource not accessible by integration`). The `enablement: true` fix
  did **not** work; a workflow token cannot create a Pages site, which is why enablement had
  to be an owner-credentialled call (see WP-X7 above).

#### Phase 2 · Ingest substrate
- [x] **WP-IN1** envelope + idempotency-key (`hooks/envelope.ts`) · **IN2** EventStore
  append-only (`db/event-store.ts`) · **IN3** HookSource authed loopback receiver,
  accept-any-event (`hooks/routes.ts`) · **IN5** JSONL follow + durable resume
  (`corpus/` — enumeration, containment-safe reads, `fingerprint.ts` as the durable
  per-session offset/identity) · **IN14** redaction at the ingest boundary
  (`hooks/redact.ts`). **WP-C1** pricing table + seed (`db/pricing.ts`) · **C2**
  PricingProvider (`loadPricing`). Hooks installer **WP-X8** (`hooks/install.mjs`,
  _absorbs IN4_).
- [ ] **WP-IN11** contingent outbox — **deliberately deferred** per the probe (JSONL
  self-reconciles). Add only on a sub-second-liveness or hooks-only-data trigger.
- **Exit gate:** one fact → one `events_raw` row ✅ · kill/restart resumes, zero loss/dup ✅
  (fingerprint replay) · unknown `event_type` stored not crashed ✅ · redaction live ✅.

#### Phase 3 · Projection, the DAG moat, reconciliation, cost _(P0 blockers — exit = **KC-3, by 2026-10-12**)_
- [x] **WP-IN8** dual-path `orchestration_edges` **(moat core — satisfies the 14-item
  parser gate of [`parser-spec.md`](docs/analysis/parser-spec.md): `Agent`/`Workflow` not
  `Task`, both layouts, all four join paths, self-referential parent index)** · **IN9**
  reconciliation + backfill **(load-bearing — child-transcript token summation is the
  ledger; `message.id` dedup applied)** · **IN10** replay-on-startup (the watcher's first
  tick; a `ContainmentError` is a stop-everything exit) · **IN12** missing-Stop→`unknown`
  watchdog (`ingest/watchdog.ts`).
- [x] **WP-IN6** pure Normalizer · **IN7** projection — **the decomposition IS built**
  (verified 2026-08-15; the "folded into `ingest-session.ts`, not built" note recorded here
  was stale). `ingest/normalize-session.ts` is the pure half — 243 lines, four **type-only**
  imports, no database, clock, filesystem or environment, so the parent-first ordering rule
  and the FK-safety nulling rule are decided as a value and asserted without a DB.
  `ingest/project-session.ts` is the impure half — the single transaction, the edge
  `created_at` stamp, and the M-13 replay of stored `SubagentStop` verdicts.
  `ingest/ingest-session.ts` is down to 123 lines of orchestration between the two.
- [x] **Cost:** WP-C3 CostEngine (`core/cost/compute-cost.ts`) · C4 compaction repricing ·
  C5 delegation-savings (`isEstimate: true` carried in the DTO) · C6 priceless-fails —
  `PricingError` HALTS the session ingest **before any row is written** (no partial
  session, never a silent $0); read-side gaps surface as `unpricedTokens`.
- [x] **WP-C7** cost API — `/api/cost/summary` plus `GET /api/sessions/:id/cost-analysis`
  (C4/C5 over a read-only substrate seam; 503 unconfigured · 404 unknown · 422 on
  `PricingError` **and** on a poisoned transcript · detail-free 500 on a crafted corpus;
  `isEstimate` is `Type.Literal(true)` so it cannot serialise as `false`). **UI consumer
  added 2026-08-07** (`apps/web/src/views/SessionCostAnalysis.tsx`, opt-in per session from
  the CostView top-sessions table — the route reads transcripts off disk, so it is never
  fetched for every row). Until then the endpoint had no reader, which is what made the
  Phase-4 exit-gate claim true of the server and false of the dashboard. The panel carries
  the honesty contracts visibly: `isEstimate` surfaces as a badge, a `~` on every modelled
  figure and the named hypothetical model; `skippedAgentIds` is reported as an explicit
  exclusion ("a guess would be worse than a gap"); and `deltaUsd` is labelled a **mispricing
  signal, not a saving** — called out at ≥ $0.01, silent below (rounding must not cry wolf).
  The four failures (503/404/422/other) render as four distinct sentences, which is the
  whole reason `ApiResult` carries a status.
- [x] **WP-X3** three release-blocker tests · **IN13** P0 suite — `apps/server/test/p0/`.
  Σ token_usage == JSONL proven against an **independent reader written inside the test**
  (not the production parser); double-replay proven **byte-identical** via `VACUUM INTO`
  snapshots under a fixed clock, cross-checked by a full ordered logical dump; DAG-from-
  JSONL-alone proven equal to the reference DB **and** hooks proven liveness-only (the DAG
  dump is unchanged by appending them), plus a kill/reopen outage replay.
- [x] **WP-X4** 12-scenario negative catalogue — `apps/server/test/negative/` +
  `packages/core/test/negative/`, all 12 green, each citing its scenario number and mapped
  criterion. _(Scenario #2's "anomaly flagged" half is documented against the current
  honest posture — raw stored + WP-IN12 `unknown` — because no hook normalizer seam
  exists; if one is ever built, that test must be extended.)_
- **Exit gate:** three P0 tests green ✅ & merge-blocking ✅ since 2026-08-25 — for a
  contributor; the owner stays exempt by design (`enforce_admins: false`), so on Ivan's own
  pushes this is discipline, not a barrier · hierarchy ≥95% without
  `SubagentStart` — **blocked on LABEL-ME** (the ≥95% is measured against Ivan's hand-labeled
  corpus; machine-vs-machine cannot sign it) · PreCompact reprices vs baseline ✅ (core) ·
  no priceless model ✅.

#### Phase 4 · Read API + SPA + the five daily questions — **v1.0 ships at this exit gate** _(KC-4 hard date: **2026-12-01** — it does not move)_
- [x] **WP-U1** SSE RealtimeHub (CD-5: SSE, same-origin checked, one hub shared by the
  ingest loop and the stream route) · **U2** read API foundation (Bearer-gated, TypeBox
  response schemas, uniform `{error}`) · **U3** session/tree endpoints (served by a query
  over the **persisted** edges) · **U4** cost/global-DAG endpoints · **U5** SPA shell +
  token gate (sessionStorage only) + SSE client + hash router.
- [x] **WP-U6** live status view (`GET /api/sessions?limit=50` + SSE; an
  `agent-status-changed` moves an agent between buckets in place, anything else refetches
  the **persisted** truth — never a client-side invention) · **U7** session tree view (SVG
  tree drawn **only** from persisted edges) · **U8** global persistent DAG view · **U9**
  cost/Sankey view (model → cost hub → top sessions + an explicit "other sessions"
  remainder; **no invented model×session split**). Honesty carried into the UI: `unknown`
  is a first-class always-rendered bucket and is **not** merged with a `null` "unrecorded"
  status; observed (`tool_use`) edges are solid, inferred (`directory` /
  `task_notification` / `queue_operation`) are dashed with a permanent legend; edges to
  missing nodes are counted and declared, not drawn; `counts.truncated` surfaces a banner
  with real numbers; `unpricedTokens` gets its own KPI and a `~n` column, and a
  $0-priced model with usage is listed in text rather than drawn as a $0 flow.
- [x] **WP-X9** release checklist — [`RELEASE.md`](RELEASE.md): every CD-7 gate, every CD-9
  check, the backup→restore drill (**actually executed** against `data/agenthropic.db`:
  readonly open → online backup → `integrity_check` = ok), and an explicit **blockers**
  section that names what is still open instead of hiding it. Two of those four blockers
  are now closed: `apps/web` coverage is enforced (2026-07-30) and `LICENSE` is tracked
  (`9b6c6b3`, GitHub reports `MIT`). **All four are now closed:** branch protection on
  `main` and GitHub Pages both landed on 2026-08-25, the two that had been "Ivan's alone"
  since this line was written (the `enablement: true` fix had failed against a workflow
  token — see WP-X7; corrected 2026-08-15, resolved 2026-08-25).
- [x] **WP-U10 — a producer for `status = 'error'` (Q4's "failed" half).** Found 2026-09-01 by
  the E2E proof: the value is declared in four places and written by none. Blocks the v1.0
  exit gate, since "what failed" is one of the five questions. The producer must respect CD-1
  — a *failure* is structure-adjacent and belongs to JSONL ground truth if the transcript
  carries one; hooks may only confirm liveness.
  **Scanned 2026-09-01 — the signal exists, and it is worth ~2 agents.** Read-only pass over
  2555 transcripts / 422,461 JSON lines. *Ruled out:* `stop_reason` (corpus-wide only
  `tool_use` 122,679, `end_turn` 3,050, `stop_sequence` 829, `refusal` 2 — no error value, and
  876 of 1252 workflow transcripts *end* on `tool_use`); tool-level `is_error: true` (862 of
  2552 files — a failed `grep`, not a failed agent); `isApiErrorMessage: true` (780 records,
  `apiErrorStatus` 429 ×486 / 529 ×36 / 500 ×7 — a failed *turn*, the session continues).
  *Confirmed:* the **parent-side `Task`/`Agent`/`Workflow` `tool_result` with `is_error: true`**
  — 1243 ok vs **33** error corpus-wide, and those 33 are **five** distinct facts that must not
  be flattened: 19 spawn refused by the concurrency limit (no agent ever ran), 7 user interrupts
  (not a failure), **3 tool-permission failures** (`Tool permission request failed:
  AbortError`), 2 model-unavailable, **2 genuinely terminated mid-run by an API session limit**.
  So the honest count is ~2, not 33. That is still the right change: it replaces a
  *structurally impossible* zero with a *measured* one.
  **ERRATUM 2026-09-02.** This paragraph read "30 ... four distinct facts" and omitted the 3
  permission failures, which made `permission_failed` — one of the six causes the code ships —
  look like a speculative bucket with no corpus behind it. It is measured. The error came from
  a scan that matched only `Task`/`Agent` spawn blocks; `agent-outcome.ts` had 33-and-five right
  all along, and it is the file that carries the argument, so the board was the wrong half.
  Re-verified 2026-09-02 by a two-pass scan (spawn `tool_use.id` collected first, then
  `tool_result` matched by `tool_use_id` — never by substring, gate #5) over 2633 transcripts /
  442,140 records: **ok 1369 / error 33**, in exactly those five causes. The `ok` count moved
  1243 -> 1369 because the corpus grew; the error count and the cause set did not move at all.
  A first attempt at this re-verification returned "36 errors" by testing whether the result
  *mentioned* a subagent — i.e. the tool-level `is_error` heuristic this very module forbids,
  which pulled in 15 `Exit code 1` Bash results. Recorded because the wrong number was one
  substring away from being reported as a correction to a docstring that was already right.
  **ERRATUM, third pass, 2026-09-02.** Re-measured once more over **2693 transcripts /
  461,334 records, 0 unparseable**: **ok 1421 / error 33**, causes 19/7/3/2/2. So the `ok`
  figure has moved 1243 -> 1369 -> 1421 across three scans in two days — that is corpus
  growth and nothing else — while **the error count and the five causes have not moved at
  all**. `packages/core/src/parser/agent-outcome.ts` carries the current number and the full
  provenance chain; this board line has now lagged it twice, which is itself the argument for
  keeping the figure in the file that makes the argument rather than in the tracker.
  "Stuck" needs nothing new — dangling
  `tool_use` is 3 main + 7 subagent + 0 workflow files of 2555, already covered honestly by
  the watchdog's `'unknown'`. Evidence in `WORKLOG.md`, entry of 2026-09-01 (second).
  **CLOSED 2026-09-02.** `packages/core/src/parser/agent-outcome.ts` classifies the parent-side
  errored spawn; `apps/server/src/ingest/normalize-session.ts` promotes exactly one cause
  (`terminated_early`, via `ERROR_CAUSES`) onto `agents.status = 'error'`, and
  `isTerminalAgentStatus` in `apps/server/src/ingest/watchdog.ts` already listed `'error'`, so an
  errored agent is never swept back to `'unknown'`. Driven end-to-end by a new synthetic fixture
  `agent-outcome-errors` whose two sibling spawns share one parent record: the terminated-early
  one lands on `'error'`, the user-interrupt one on `'unknown'`. **That second assertion is the
  point** — the fixture proves the causes do NOT collapse into one bucket, which is the defect a
  19/7/3/2/2 distribution makes tempting.
- [x] **WP-U11 — Q5 "what changed across sessions" is answered by no single endpoint.** Eight
  routes exist; none is a diff/delta. Today the answer requires the caller to stitch
  `/api/dag/global` with `/api/cost/summary` `perDay` client-side. Either add the endpoint or
  amend the exit gate to state that this question is answered by the *dashboard*, not the API
  — but it must not stay ticked as if one call answered it.
  **CLOSED 2026-09-02** by the first route rather than the amendment: `GET /api/changes`
  (`apps/server/src/api/routes.ts:449`), auth-gated like every other endpoint and covered by
  `apps/server/test/api-changes.test.ts`.
- [x] **WP-U12 — seven dead `*Row` interfaces in `packages/shared/src/types/rows.ts`, and they
  are wrong.** Found 2026-09-02 by the dead-value sweep, verified by me the same day: all seven
  (`SessionRow`, `AgentRow`, `TokenUsageRow`, …) have **zero importers** anywhere in the
  monorepo, while `packages/shared/src/index.ts:1` re-exports them wholesale
  (`export type * from './types/rows'`). The same names appear at `db-sessions.test.ts:5`,
  `db-agents.test.ts:10`, `event-store.test.ts:57` and `src/db/pricing.ts:35`, but each is a
  **locally redeclared, correctly-shaped duplicate** — which is precisely why nobody noticed the
  originals rot. They are not merely unused, they contradict the schema: `AgentRow` declares
  `started_at`/`ended_at` where the table has `first_seen_at`/`last_seen_at`, and `TokenUsageRow`
  describes a **wide** row (`input`, `output`, `cache_read`, `cache_write_5m`, `cache_write_1h`)
  against a `token_usage` table that is **tall**. A type nobody imports can never fail a
  typecheck; an exported one is a trap for the next reader, and this package is the shared
  contract.

  **CLOSED 2026-09-02 — and the plan written on this line was half wrong, in exactly the way the
  board warns about twice.** The action recorded here was "delete the seven interfaces, keep the
  six type aliases — they are load-bearing (`AgentStatus` 63 references, `AgentOutcomeCause` 26,
  `OrchestrationEdgeSource` 17, `TokenBucket` 13, `AgentType` 10, `RawEventSource` 8)." Three of
  those six were **not** load-bearing and those three counts are **not** references to this file.
  `packages/shared/src/index.ts` re-exported `AgentStatus`, `AgentType` and
  `OrchestrationEdgeSource` **explicitly** from `./schemas/common` (lines 28-33) alongside the
  `export type * from './types/rows'` on line 1 — and an explicit re-export **shadows** a star
  re-export. So every consumer outside the package was already resolving to `schemas/common`; the
  copies in `types/rows.ts` were reachable only from inside that one file. I had counted **name
  occurrences and called them references** — substring, not resolution, the same error this board
  already records twice. Two identical declarations of one union with nothing holding them in
  step is drift waiting to happen; they happened to still agree.

  **What was actually done.** `types/rows.ts` → `types/enums.ts`: the seven interfaces and the
  three shadowed aliases deleted, `schemas/common.ts` left as the single declaration of each of
  the three (the better one — derived from the runtime TypeBox validator rather than sitting
  beside it); `AgentOutcomeCause`, `TokenBucket` and `RawEventSource` kept, these three being the
  ones that really are load-bearing and really have no schema. Two importers updated
  (`index.ts:1`, `ports/event-store.ts:7`). The index line is now an explicit named re-export
  rather than `export type *` — **a star export is what let the duplicate hide**, so with every
  export named the next duplicate is a compile error instead of a silent shadow. The four correct
  local redeclarations (`db-sessions.test.ts:5`, `db-agents.test.ts:10`, `event-store.test.ts:57`,
  `src/db/pricing.ts:35`) are untouched and still correct.
- [x] **WP-U13 — `agents.outcome_cause` is written by ingest and read by nothing.** The mirror of
  WP-U10: that was a value read by no writer, this is a column written for no reader. Produced at
  `apps/server/src/ingest/normalize-session.ts:267,277` → `apps/server/src/db/agents.ts:130,146,156`;
  no `src/` path ever selects it. Migration 17 justified the column with "the dashboard can say
  *why*" — the dashboard cannot, because nothing serves it. This one is **not** a cleanup: the five
  causes are exactly the distinction Q4 was reopened to preserve (19 of 33 are `concurrency_limit`,
  a scheduling fact with no failed agent in it), so collapsing them is the defect and surfacing
  them is an API-response-shape change plus a UI decision. **Blocked on Ivan for the UI half** —
  whether a ~2-agent `error` bucket justifies any dashboard surface at all is his call, not an
  agent's. The API half (expose `outcomeCause` on the agent DTO) can move independently.
  - **Decided 2026-09-09 (D4, Closing board):** yes, minimal — the cause as text on `error`
    rows in the Live view and the session tree; no new view, no colour. Wave-1 lane L5. As
    applied: any non-NULL `outcomeCause` renders, whatever the status (see the Closing board);
    the Live-view half was D9 — decided yes 2026-10-29 and built in lane L8 (`7b2cad2`).

  **API HALF CLOSED 2026-09-03; the UI half is still Ivan's.** `outcomeCause` is now a required,
  nullable field on `AgentNodeDto` (`packages/shared/src/schemas/graph.ts`) and is selected and
  served by **both** node readers in `apps/server/src/api/queries.ts` — `getSessionTree` and the
  global-DAG query. NULL is served as NULL: "no outcome was observed" is not a claim that the
  agent succeeded, and the six causes stay distinct on the wire exactly as they are in the column.

  **Two corrections to the line above, both found while closing it.** (1) The board says "the five
  causes" three times; there are **six** — migration 17's CHECK
  (`apps/server/src/db/migrations.ts:1096-1097`) admits `unclassified` alongside the five, and an
  API union that dropped it would reject rows the database can legally hold. (2) The union had **no
  TypeBox schema at all**, only a bare type alias in `packages/shared/src/types/enums.ts`. Putting
  it on the wire needs a runtime validator, and adding one next to a hand-written alias would have
  rebuilt the exact WP-U12 defect (two declarations of one name, one of them shadowed and dead). So
  the declaration was **moved, not copied**: `schemas/common.ts` now owns
  `AgentOutcomeCauseSchema` and `AgentOutcomeCause = Static<typeof …>`, and `enums.ts` records why
  it left. All eight import sites go through `@agenthropic/shared`, so no consumer changed.

  **Verified by mutation, baseline green first, `queries.ts` restored byte-identical (`cmp -s`)
  after every run.** The seeds deliberately carry *different* causes per agent, and both mains
  carry NULL, so a reader that hard-coded a constant or derived the cause from `status` cannot
  produce the expected list:
  | mutation | result |
  |---|---|
  | mapper `outcomeCause: row.outcome_cause → null` | **KILLED** — both endpoints fail (`api-dag`, `api-sessions`) |
  | drop `ag.outcome_cause` from the **session-tree** SELECT | **KILLED** — and *only* `api-sessions` fails |
  | drop `ag.outcome_cause` from the **global-DAG** SELECT | **KILLED** — and *only* `api-dag` fails, both of its cases |

  The last two rows are the point: each SELECT list has its own test, so deleting one column does
  not hide behind the other's coverage. **Still open, and unchanged:** whether a ~2-agent `error`
  bucket justifies any dashboard surface at all is Ivan's call, not an agent's — nothing in the
  web app reads `outcomeCause` yet, and this closure deliberately did not invent a place for it.
- [x] **WP-U14 — the realtime schema assertion cannot fail.** `RealtimeEventSchema`
  (`packages/shared/src/schemas/realtime.ts:48-64`) appears in **no** `src/` path; its single use is
  `apps/server/test/realtime-bridge.test.ts:104`,
  `expect(Value.Check(RealtimeEventSchema, event)).toBe(true)`. Because the union's third arm is
  `GenericRealtimeEventSchema` (`{ type: string, payload: Record<string, unknown> }`), **any** object
  with a string `type` and an object `payload` validates — the assertion is tautological, and it sits
  inside the suite that was supposed to catch tautologies. **Action:** assert the *specific* schema
  per event type (`session-ingested`, `agent-status-changed`), and decide whether the generic arm
  should exist at all — that second half is a CD-5 transport-contract question (what an unknown
  event type over SSE is allowed to mean), not a test fix.
  - **Decided 2026-09-09 (D5, Closing board):** closed union — a typed `ingest-failed` arm,
    `GenericRealtimeEventSchema` deleted, an unknown `type` dropped client-side and counted;
    documented in `docs/site/usage/api.md`. Wave-1 lane L4.

  **TEST HALF CLOSED 2026-09-02; the contract half is still Ivan's.** The tautology is replaced by
  a named-arm helper, `acceptingArms(event)`, which reports *which* of the three arms accept an
  event — so "some arm said yes" becomes "exactly this arm said yes and the other two refused."
  Two further gaps turned up while fixing it, both worse than the one on the board: the check was
  applied **only** to the event that lands on the catch-all, while `session-ingested` and
  `agent-status-changed` — the two arms where a union check has real bite
  (`additionalProperties: false`, a literal `type`, integer minimums) — were asserted with
  `toEqual`/`toMatchObject` alone and **never met the shared schema at all**. The check had teeth
  everywhere it was not used.

  **Verified by mutation, baseline green first, `realtime.ts` restored byte-identical (`cmp -s`)
  after every run:**
  | mutation | old assertion | new assertion |
  |---|---|---|
  | generic arm `additionalProperties: false → true` | **SURVIVED** (measured, not assumed — the old form was re-run as a scratch test under the mutation and still passed) | **KILLED** — `expected [ 'generic' ] to deeply equal []` |
  | `SessionIngestedEventSchema.agentCount` `Integer → String` | n/a (no assertion existed) | **KILLED** — `expected [] to deeply equal [ 'session-ingested' ]` |
  | `previousStatus` `nullable(AgentStatusSchema) → AgentStatusSchema` | n/a | **SURVIVED at first**, then killed after the null-previous-status test got its own arm assertion — `toMatchObject({previousStatus: null})` passes just as well against a schema that forbids the null |

  The third row is the one worth keeping: the first repair was itself incomplete, and only the
  mutation said so. **Was still open** until 2026-09-09: whether `GenericRealtimeEventSchema`
  should exist at all, and whether `ingest-failed` deserves a typed arm — a CD-5
  transport-contract question (what an unknown event type over SSE is allowed to mean), not an
  agent's call. Decided by D5 (Ivan, "all", 2026-09-08), landed as L4 below.

  **CONTRACT HALF CLOSED 2026-09-09 (L4 / D5).** `GenericRealtimeEventSchema` and its type are
  deleted; `IngestFailedEventSchema` is the union's third arm — `type: Literal('ingest-failed')`,
  `payload: { sessionId, reason, attempt: Integer ≥ 1, willRetry, occurredAt }`,
  `additionalProperties: false` on both levels — and `RealtimeEventSchema` is a closed three-arm
  union. The `payload` envelope stays on purpose, byte-identical on the wire: the SPA carries no
  TypeBox and narrows this frame by hand (`toIngestFailureNotice`), so a flattened arm would have
  turned every quarantine notice into an anonymous counter with no gate going red — the same drift
  class WP-IN5's unheard event came from. The bridge now returns `IngestFailedEvent`; `hub.ts` keeps
  the CR/LF collapse as defence in depth (a closed union can no longer hand it a hostile `type`, and
  the hub test says so with a visible `offUnion` cast). `acceptingArms` reports exactly one arm for
  each of the three events the server emits, with negative controls per field (hoisted `occurredAt`,
  extra payload key, `attempt` 0 / 2.5, non-boolean `willRetry`, non-string `reason`, wrong `type`
  literal); the shared schema test refuses `{ type: 'custom', payload }` on the union. **Verified by
  mutation, restored byte-identical (`cmp`) after every run:** payload `additionalProperties →
  true`, outer `additionalProperties → true`, `attempt Integer → Number`, `attempt minimum 1 → 0`,
  `willRetry → Unknown`, `reason → Unknown`, `type Literal → String` — all seven **KILLED** by both
  suites; the last one SURVIVED the first pass and is what the wrong-literal negatives were added
  for. `docs/site/usage/api.md` documents the closed union and what an unknown `event:` name means
  (EventSource never delivers it, so never rendered; it still burns a hub `id`, so it surfaces as a
  stream gap and is counted there). Web half (peer lane): `IngestFailedEvent` re-exported type-only
  through `dto.ts`, a new `realtime-wire-shape.test.ts` pins the narrowing to the shared type
  (compiles only while the envelope exists; the flat shape → `null` is documented as a test),
  LiveView docblock amended. Peer's follow-up worth a line, not a wave: `session-ingested` and
  `agent-status-changed` are still narrowed by hand in `live-model.ts` with no type pin.
  **Follow-up closed 2026-09-26:** both arms are now pinned in `realtime-wire-shape.test.ts`
  (`agent-status-changed` in `live-model.ts`, `session-ingested` in `LiveView.tsx`, where it
  actually lives). The status guard gets an exhaustive `satisfies Record<keyof
  AgentStatusChangedEvent, true>` field list plus a drop-one-field sweep; the ingest reader gets a
  typed frame. Mutation-checked, restored byte-identical (`cmp`): a field added to the shared
  schema → `tsc -b apps/web` red on the field list; `sessionId` renamed → red on the typed frame;
  the guard's `agentId` check removed → `refuses a frame missing agentId` red. Web tests +9.
- **Exit gate (= the v1.0 definition, best-path §6.1):** all 5 daily questions answerable — **5
  of 5 ✅** as of 2026-09-02. This read **3 of 5 ✅, 2 RED** on 2026-09-01, the day the claim was
  first tested end-to-end instead of asserted
  (`apps/server/test/p0/p0-five-daily-questions.test.ts`: the 8 **synthetic fixtures**
  materialized as real JSONL on real disk → real `runCorpusIngest` → real `buildServer`, every
  question asked over HTTP with a Bearer token). **WORDING CORRECTED 2026-09-02** — this line
  read "real corpus", which in this repo means `~/.claude/projects`; the P0 proof has never
  touched it. Everything downstream of the files IS real (no stubs, no fakes, no in-memory
  shortcut), and that is the claim the gate can carry. What it cannot carry is scale or
  messiness: 8 curated sessions, all parseable, and P0 says nothing about the 141-session /
  996.4 MiB census.
  **AUDITED BY MUTATION 2026-09-02, and two of the five ticks did not survive first contact.**
  A falsification lane re-ran the gate with deliberate defects injected at the sites each
  question claims to verify. Two assertions could not fail: (a) the P0 fixture seeded a single
  flat pricing epoch, so `ORDER BY effective_from DESC` and `ASC` were indistinguishable and
  the "dated" half of "tokens x dated price" was never exercised — fixed by seeding a
  superseded, strictly-dominated 7 USD/Mtok 2019 rate behind the live 1 USD/Mtok 2020 one, after
  which `DESC->ASC` turns Q5 RED via `api/queries.ts:59` and Q2 RED via `migrations.ts:917`;
  (b) no fixture session spanned a `/api/changes` window boundary, so `change_kind`'s `'updated'`
  arm had no producer and swapping `'new'`/`'updated'` in `queries.ts:1563` passed green — fixed
  by deriving a third window at the midpoint of the earliest session that measurably spans time,
  plus per-row `change`-map equality, a `new + updated + unknown == total` partition check and
  explicit anti-vacuity assertions. **Both remedies were null-hypothesis tested** (restore the
  old fixture/test text, keep the mutation: 6 passed (6)), so the kills belong to the new
  assertions and not to something that was already there. The 5-of-5 stands on this audit; it
  did not stand on the run that first claimed it. Q1 "what is running now"
  ✅ · Q2 "where did tokens/money go" ✅ (recomputed independently from `token_usage` +
  `model_pricing`, matching at all four grains) · Q3 "what did session X spawn and why" ✅ (all five
  provenance kinds, depth-2 chain) · **Q4 "what failed / stuck" ✅** (closed 2026-09-02, WP-U10) —
  "stuck" was always answered by `statusCounts.unknown`; "failed" had **no data source** until then.
  `status = 'error'` existed in the CHECK constraint, the union and the `error_count` SUM while
  **nothing in `src/` ever wrote it**, so a crashed agent was indistinguishable from an idle one.
  Where the P0 test used to carry a *tripwire* asserting that bucket was structurally always zero,
  it now asserts the positive property: a named session reports `statusCounts.error > 0`, the global
  DAG carries an `'error'` node, and its user-interrupted sibling on the same parent record is
  asserted `'unknown'` — the causes must not collapse · **Q5 "what changed across sessions" ✅**
  (closed 2026-09-02, WP-U11 — `GET /api/changes`; until then no diff/delta endpoint existed among
  the eight routes and the answer required stitching `/api/dag/global` with `/api/cost/summary`
  `perDay` client-side). This tick had been **overstated twice** — once before 2026-08-07
  (`/api/sessions/:id/cost-analysis` had no dashboard reader, so the compaction/delegation question
  was answerable only by curl; `SessionCostAnalysis.tsx` closed it) and again until the E2E proof
  above, because the ✅ was assembled from server and UI unit tests separately, with no test that
  booted a server and asked anything · <30s to understand a session — **unmeasured**: nobody has yet
  sat in front of it with a real corpus and timed it, and until Ivan does, this stays ⏳ (an agent
  cannot sign a usability claim) · tree & global DAG served by a query over persisted edges ✅ ·
  every dollar traces to tokens×price ✅.

#### Closing board — the road to v1.0 = 100% _(plan of record: [`closing-plan-2026-09-08.md`](docs/analysis/closing-plan-2026-09-08.md); added 2026-09-08)_

"100%" is defined there as **`v1.0.0` tagged by KC-4 with every `RELEASE.md` box ticked,
`[HUMAN]` ones included**. The last 15% splits ~5% agent code/docs · ~3% owner decisions ·
~7% owner acts and measurements. Lanes below carry the plan's lane ids; a lane's full paths,
exit and proof live in the plan. Dated one-word answers under D1…D8 are the sign-off.

- [x] **Wave 0 · 2026-09-08 → 2026-09-14 (KC-2)** — W0-A CHANGELOG `[Unreleased]` for the
  133-file uncommitted tree (agent) · W0-B decision batch **D1 commit · D2 Node pin · D3
  retention values · D4 `outcomeCause` surface · D5 SSE contract · D6 SS-1 wording · D7 the
  two KC-0 acts (do/waive) · D8 LABEL-ME commit caveat** (Ivan; defaults in plan §2) · W0-C
  commit + push on D1, CI green on the pushed SHA (Ivan) · KC-2 tick on 2026-09-14.
  - **Decisions recorded 2026-09-09** (Ivan, in chat: all eight recommended defaults of plan
    §2 accepted) — **D1 yes**: commit + push the whole uncommitted tree now, CI green on the
    pushed SHA before anything else is layered on · **D2 (a)**: `.nvmrc` = `22`,
    `engines.node` `>=22 <23`, README says so · **D3**: `DASHBOARD_RETENTION_EVENTS_DAYS=90`;
    `token_usage` never pruned in v1.0 (`NO_RETENTION` kept, the `acknowledgeCostLoss` refusal
    stays); backups `DASHBOARD_RETENTION_BACKUP_DAYS=30`, `_KEEP_MIN=7` · **D4 yes, minimal**:
    the cause as text on `error` rows in the Live view and the session tree, no new view, no
    colour · **D5 closed union**: typed `ingest-failed` arm, `GenericRealtimeEventSchema`
    deleted, an unknown `type` is dropped client-side and counted, documented in
    `docs/site/usage/api.md` · **D6**: chip reads `○ reconnecting (attempt N)` from the second
    failed attempt on, N from a real `SseClient` channel · **D7 do**: both KC-0 acts in Wave 3
    (the friction log doubles as KC-5 evidence) · **D8 commit**: the filled
    `annotations/human/` files plus a README note; CI keeps reporting "substrate unavailable",
    the locally ratified number goes to `DONE.md` with date and n.
  - W0-A done 2026-09-09: `CHANGELOG.md` `[Unreleased]` written from the 2026-08-25 → 09-08
    WORKLOG entries. W0-C done 2026-09-09: the whole tree (156 files) committed as `39e565a`
    and pushed; CI run `34375436756` and Pages run `34375436730` green on that SHA. Both
    ran after the web lane finished CF-2/LV-9 and all seven gates were re-run locally (test
    1214/1214, coverage 100/100/100/100). The KC-2 tick was recorded on 2026-09-18 — four
    days late, condition met on the date (see the KC table) — which closes the row.
- [~] **Wave 1 · 2026-09-15 → 2026-09-28** — eight disjoint agent lanes: **L1** cost-summary
  `sessionCount`/`hasMore` · **L2** two-sided `hubIsWhole` + `describeCostFlow` owns the hub
  disclosure + CV-5 statement · **L3** `SseClient` attempt channel (D6) · **L4** typed
  `ingest-failed`, generic arm removed (D5; closes WP-U14) · **L5** `outcomeCause` on error
  rows (D4; closes WP-U13) · **L6** NODE-PIN (D2) · **L7** `SECURITY.md` + two site pages
  describing the widened `scripts/` gates · **L8** BENCH-SHAPE rerun at the real shape
  (agent measures, Ivan ratifies by ticking).
  - **L3 + L5 done 2026-09-09** (web lane, dispatched early — the row's gate is "W0-C green",
    the date range is the window). L3: `SseClient` keeps a ledger of consecutive failed
    attempts (`failedAttempts`, reset on open) and `SseStateHandler` is widened additively to
    `(state, failedAttempts)`; the chip reads `○ reconnecting (attempt N)` / `○ connecting…
    (attempt N)` from N ≥ 2, inside the label so it reaches the live region. Underneath, a real
    bug: `setState` compared the state word alone, so the 2nd+ failure of a reconnecting stream
    produced no notification — fixed and test-pinned. L5: `outcomeCauseText()` plus an
    `observed agent outcomes` list in TreePanel, read from `tree.agents` (not the layout) and
    outside the `role="img"` SVG; NULL renders nothing (test-pinned), an unrecognised value
    renders `unrecognised (<raw>)`. Web tests 665 → 681. Re-verified here 2026-09-09: all
    seven gates rc=0 under Node 22 (681/81/101/253/1214 tests, 100% coverage). CHANGELOG
    `[Unreleased]` carries both. Uncommitted, rides with the next explicit commit ask.
  - **L6 done 2026-09-09** (this lane) — see the NODE-PIN row for the mechanism and the
    run-time finding; CHANGELOG `[Unreleased]` carries it.
  - **L7 done 2026-09-09** (this lane) — `SECURITY.md` §2, `docs/site/security/model.md` §3
    as-built note, `docs/site/contributing/licensing.md` update block. Numbers re-taken from
    the gates' own output on this tree (spawner: 266 files / 4 roots / 1 allowlisted /
    6 manifests; licences: 412 packages / 429 installed versions / 411 allowlisted /
    1 documented exception, printed on its own line — the old "412 installed packages, all
    licenses allowlisted" wording predates finding L-1). The G-3 direct-dependency manifest
    scan is now described in all three, and the `spawner-gate-allow` census is corrected from
    "only the licence scanner" to three sites (licence scanner, the migrations-checksum
    test's `tsx` run, the shared loopback test). Docs only, no gate to re-run; prettier
    explicit on the three files green. Wave 1 open after L7: L1, L4, L8.
  - **L1 done 2026-09-09** (this lane: server + shared half) — `CostSummaryResponseSchema`
    gained two required fields, `sessionCount` (integer ≥ 0: every session with a rollup row,
    priced or unpriced — the population the slice was cut from, never the slice length) and
    `hasMore` (`sessionCount > topSessions.length`); `getCostSummary` fills them from
    `bySession.size`. Tests: the shared schema test demands both (the pre-L1 shape is refused;
    negative / fractional counts and a non-boolean flag fail), the route test proves two seeded
    sessions at default topN → `2 / false`, `topN=1` → `2 / true`, and a `DEFAULT_COST_TOP_N +
    1` corpus → `hasMore: true` with the exact count while an unpriced-only session still
    counts; the ledger oracle in the equivalence suite carries the fields, so its `topN ∈ {0, 1,
    2, n−1}` sweep checks them too (`topN=0` is HTTP-unreachable — querystring minimum 1 — and
    lives only there). `docs/site/usage/api.md` names the shape. Gates (Node 22): shared 82/82,
    server 1216/1216, typecheck, lint, format rc=0. The web half is the peer lane's L2, landing
    in parallel: fixture defaults derived from `topSessions` (not `0/false`, which would render
    "3 of 0"), `isCostSummary` requiring a number and a boolean (shape, not sanity — no integer
    check by that module's rule 1), CV-5 hedge → "N of M" statement, plus a discrepancy branch
    when `hasMore` is false yet dollars sit outside the slice. Monorepo gates re-run over the
    union once the peer reports. CHANGELOG `[Unreleased]` carries it. Wave 1 open after L1: L4,
    L8 (this lane) and the L2 web half (peer lane).
  - **L4 done 2026-09-09** (both halves) — closed realtime union: typed `IngestFailedEventSchema`
    (payload envelope kept, wire bytes unchanged), `GenericRealtimeEventSchema` deleted,
    `RealtimeEventSchema` three arms; bridge/hub typed accordingly; `acceptingArms` names exactly
    one arm per emitted event with per-field negative controls; seven mutations over the new arm all
    killed by both suites. Full detail on the WP-U14 row. Gates (Node 22): shared 84/84, server
    1216/1216, typecheck, lint rc=0; `format:check` red only on `apps/web/test/cost-view.test.tsx`,
    a peer-lane file mid-flight (CV-5), not touched here. Web half by the peer lane: `dto.ts` type-
    only re-export, `realtime-wire-shape.test.ts` pin, LiveView docblock amended. Wave 1 open after
    L4: L8 (this lane) and the L2 web half (peer lane, running).
  - **L8 measured 2026-09-09**, awaiting Ivan's tick — see the BENCH-SHAPE row's sub-bullet and
    `docs/measurement/cold-replay-2026-09.md`. Wave 1 open after L8: the L2 web half + CV-5
    (peer lane). Wave 2 launched 2026-09-09 on Ivan's launch-agents order: L9 (retention wiring,
    D3), L10 (LABEL-ME kit, D8), L11 (time-to-understand kit) — three background agents in this
    session's lanes; the board moves only after their gates are re-run here under Node 22.
  - **Doc drift fixed 2026-09-09** (found by the web lane): `graph.ts:12`, `common.ts:61` and
    `queries.ts:281` called the outcome cause "five-valued" / "the five causes"; the schema has
    six literals (`unclassified` is the sixth). Amended in place. `agent-outcome.ts:23`'s "five
    legible causes" is the corpus count (19/7/3/2/2 = 33) and stays.
  - **DagView, decided not omitted (2026-09-09):** `DagView.tsx` renders the same `AgentNodeDto`
    and could surface the cause identically; left untouched under D4's "minimal". Takes a lane
    only if the Wave-3 friction log asks for it.
  - **D4 as applied (2026-09-09):** `ERROR_CAUSES` in `normalize-session.ts` is a one-element
    set — only `terminated_early` yields `status: error` — so a literal "on `error` rows"
    filter would render 1 of the 6 causes and hide the 19-of-33 `concurrency_limit` refusals,
    while the plan's proof line wants each cause verbatim. Surface: any agent row whose
    `outcomeCause` is non-NULL renders it as text, whatever the status; NULL renders nothing
    (never "ok"). Text only, no new view, no colour — the rest of D4 stands. Ivan may veto.
  - **Open decision D9 (Ivan):** the Live view has no per-agent row — it renders session cards
    whose buckets are counts — so D4's "in the Live view" half is void as written. Attaching a
    cause there needs a session-level field on the sessions DTO (server + shared, this lane).
    Recommended default: **no for v1.0** — the session tree is where agents are; DagView is out
    of D4's "minimal" scope by the same reading. Found-not-taken by the web lane, not invented.
    **Decided 2026-10-29 (Ivan): yes.** Built in lane L8: `SessionSummary.outcomeCauseCounts`
    (six required buckets, NULL-cause agents in none; `apps/server/src/api/queries.ts`) and one
    plain-text line per Live card, `Observed agent outcomes: <cause> <n> · …`, absent when every
    bucket is zero (`outcomeCauseLine` in `apps/web/src/views/live-model.ts`). No migration
    (column since 17), no colour, snapshot-only like tokens/cost. WP-U13 UI half: both views done.
  - **L2 closed 2026-09-09** before Wave 1 opened: the web lane's CF-2 made `hubIsWhole`
    two-sided (`flow.hub` carries both drawn sides; labels `all cost` / `drawn cost` /
    `larger drawn side`), `describeCostFlow` states the hub note itself, and the CV-5 dollar
    statement over the top-sessions table was already in CostView — all in `39e565a`. Wave 1
    is seven lanes: L1, L3–L8.
  - Note 2026-09-09 for **L7**: `SECURITY.md:117-123` and `docs/site/security/model.md:277-283`
    enumerate the spawner gate more narrowly than `scripts/check-no-spawner.mjs` now checks
    (understated, not false) — found by the web lane, left for L7.
  - Open, found-not-taken 2026-09-09 (web lane, LV-9): a status frame applied while a
    RELOAD fetch is in flight is still discarded by the landing response. Deliberately not
    generalised — a "refetch if superseded" rule loops under a steady frame rate, the request
    storm LV-7 warned against. Takes a lane only if the Wave-3 friction log raises it.
  - **Row state 2026-09-18:** L1–L7 closed on 2026-09-09 (L2 before the wave opened, L3/L5
    by the web lane); the only open item is L8's ratification tick, which is Ivan's. `[~]`
    for that tick alone — no agent work is left on this row.
- [~] **Wave 2 · 2026-09-29 → 2026-10-12 (KC-3)** — **L9** retention wiring on the signed
  values (closes WP-D10) · **L10** LABEL-ME kit: one evidence page per claim, read-only over
  `spike/` · **L11** time-to-understand kit: five sessions picked, log rows ready ·
  KC-3 tick on 2026-10-12 (P0-1/2/3 green + `ci` required).
  - **Launched early on 2026-09-09** (Ivan's launch-agents order); all three lanes closed on
    2026-09-10 and their gates were re-run here under Node 22. The row stays `[~]` only for
    the KC-3 tick itself — Ivan's, on 2026-10-12. Its preconditions were re-verified on
    2026-09-18 without ticking (not due): `main` still requires the `ci` check
    (`gh api …/branches/main/protection` → `contexts: ["ci"]`, `strict: false`,
    `enforce_admins: false`) and P0-1/2/3 are green in the 2026-09-18 gate run.
  - **L9 done 2026-09-10** — see the WP-D10 row (now `[x]`) for the wiring; server suite
    1255/1255 with the new config/index/policy tests, 100% coverage held.
  - **L10 done 2026-09-10** — LABEL-ME kit in `packages/test-fixtures`:
    `src/annotations/render-claims.ts` (logic, under the coverage gate; 139 tests) +
    `annotations/tools/render-claims.ts` (tsx CLI, `pnpm --filter @agenthropic/test-fixtures
    render-claims -- <template id>`) + git-ignored `annotations/.render/`; README §3
    rewritten. Real renders over the local `spike/` corpus: b24be30c 42 claims (20 with both
    records, 22 with the parent record absent; joins tool_use 20 / directory 22), f28af3fd
    18 claims (all with both records; tool_use 15 / queue_operation 3). `human/` stays empty
    by design — filling the 60 claims is Wave 3, Ivan's; the hierarchy gate is still NOT
    CERTIFIED. Side effect: `pnpm-lock.yaml` +3 lines (tsx devDep for test-fixtures, needed
    for `--frozen-lockfile` in CI).
  - **L11 done 2026-09-09/10** — `docs/measurement/time-to-understand-log.md` §0: a launch
    line proven to boot over the real corpus with a scratch DB, a sizes-only pre-selection,
    the observed boot figures. The gate stays UNSIGNED until Ivan's stopwatch run. Its
    finding is the defect below.
  - **Defect found by L11, fixed 2026-09-10 — the real corpus was 52/60 unpriced.** With the
    shipped seed, `claude-opus-5` (×48) and `claude-fable-5-1` (×4) had no `model_pricing`
    row, so the halt gate parked 52 of 60 sessions and the dashboard showed 8. Migration 18
    `model-pricing-opus-5-fable-5-1` seeds both ids with all five buckets explicit, from the
    platform pricing page fetched 2026-09-10 (Fable 5.1 `cache_read` 0.25 = 0.025× input —
    the seed's 0.1× derivation would have been 4× too high), at the same floor, upsert on the
    PK so an operator's hand-written row converges instead of aborting; numbers live in the
    SQL text so the checksum is executor-stable (ec11bd68…, pinned in both checksum suites;
    agreeing set now 13 of 18). 35 rows / seven models; five new migration tests (fresh
    seed, the 0.025× exception, 17→18 upgrade, operator-row convergence, rollup re-pricing
    `''` → floor); schema/db-pricing suites bumped to 35. PROVISIONAL like the rest of the
    seed until WP-C1 ratifies. The corpus watcher re-reads pricing every pass, so parked
    sessions are re-admitted without a restart. **Re-run over the real corpus on 2026-09-18**
    (log §0.5): schema 18, 54 of 54 sessions admitted, `sessionsExcluded` 0, zero
    `unknown model id` halts — the fix is confirmed on the corpus that exposed the defect.
  - **Open decision D10 (Ivan) — the Sonnet 5 rate.** The seed carries `claude-sonnet-5` at
    3 / 15; the pricing page fetched 2026-09-10 lists Sonnet 5 at 2 / 10 standard. A rate
    change is not a coverage gap, so it was deliberately NOT folded into migration 18. If
    2 / 10 is the right rate for the observed window, every sonnet-5 dollar shown today is
    1.5× too high; whether the seed's figure was ever right is itself unratified (WP-C1).
    Recommended default: migration 19 with the official five-bucket rows at the same floor,
    shipped together with the WP-C1 ratification tick.
    **Decided and applied 2026-09-26** (Ivan, in chat: "continue" after the D10 offer) as
    **migration 20** — 19 had meanwhile gone to `claude-opus-5-5`. The pricing page re-read that
    day settles the "was the seed ever right" half too: footnote 3 says the $2 / $10 launch
    price "is now the standard price" and the scheduled 3 / 15 increase "will not occur", so the
    five floor rows are rewritten in place (`ON CONFLICT DO UPDATE`), not superseded by a dated
    row. Still 40 rows; the other seed models re-checked against the same page and unchanged
    (opus-4-8 5/25/0.5, fable-5 10/50/1, haiku-4-5 1/5/0.1). Checksum `1ab85d62…`, identical
    under tsx, vitest and `node --experimental-strip-types`. Four new migration tests; every
    existing dollar expectation that read the seeded Sonnet rate re-derived by hand (api-cost,
    cost-summary cache, aggregate-savings, dag-scoping), and the rollup tie test's sonnet inputs moved
    200k → 300k so every slice stays exactly $3. Mutation (input 2 → 3) killed by 5 tests.
    Server 1625 → 1629. **The WP-C1 ratification tick stays Ivan's.**
- [ ] **Wave 3 · 2026-10-13 → 2026-11-08 — Ivan's, no new features** — fill the 60 claims,
  run the hierarchy gate, drop PROVISIONAL (closes WP-X2 + LABEL-ME) · stopwatch run on five
  sessions (closes the `<30s` clause) · **friction log, 14 consecutive days** (Step-0 box;
  doubles as KC-5 evidence) · one rival dashboard, five questions (Step-0 box) · agents take
  only log-raised defects; at most one velocity rebase.
- [ ] **Wave 4 · 2026-11-09 → 2026-11-22 — release candidate** — R1 mechanical
  `RELEASE.md` §1–3/5/6 pass (agent) · R2 docs truth pass + `CHANGELOG` `[1.0.0]` + `DONE.md`
  milestone + `0.3.0 → 1.0.0` (agent; the last three done 2026-11-25, see Wave 5) · R3 the
  `[HUMAN]` boxes, COPY-with-attribution review,
  live backup→restore drill, usability signature (Ivan).
  - **R1 rehearsed 2026-09-18** on the uncommitted tree (HEAD `39e565a` + 83 modified
    files): the appendix block — install, typecheck, lint, format:check, test (131 files /
    2,428 tests, 100% ×4 in five packages), gate:spawner (allowlist = the policy file only),
    gate:licenses (412 packages, one documented exception) — every exit code 0; §2 no-SSRF
    and corpus-read-only greps clean; §3 P0 4 files / 19 tests green; §5 automated
    `backup.test.ts` green; §6 dollar-trace suites green, `has_pages` true, Pages
    `HTTP/2 200`, license MIT, branch protection unchanged. The R2 dated figures were
    refreshed the same day (test totals 106/1554 → 131/2,428 in eleven places, `0.1.0` →
    `0.3.0` in four as-built notes, P0 3/13 → 4/19). A rehearsal ticks no `RELEASE.md`
    box; the `[HUMAN]` boxes, the §5 live drill, §7 and the whole pass re-run on the
    release commit. The same day, the R2 items that are true today: `PROJECT-STATE` gained
    a 2026-09-18 update block, ADR-0004/ADR-0006 and the decisions index a 2026-09-18
    addendum (eighteen migrations; `events_raw` still without an UPDATE/DELETE path), the
    analysis README bar paragraph a re-measured line. **2026-09-19:** the public
    `data-model.md` was still at thirteen migrations — inventory row and section for
    `token_usage_rollup` (16), `agents.outcome_cause` (17) in the `agents` section, ledger
    rows 14–18, the retention row closed (WP-D10 done 2026-09-10), ten tables not nine;
    `ingest-reconciliation.md`'s "WP-D10 is not done" got the same dated close. Later the
    same day the 2026-09-10 retention close reached the remaining summary blurbs —
    `README.md`, the site README, `data-model.md`'s library note, `glossary.md`,
    `testing.md`, the decisions index (ADR-0012 row), ADR CD-6 / CD-10, `comparison.md`,
    `faq.md` (three places), `roadmap.md` (two), `running.md` (the three
    `DASHBOARD_RETENTION_*` rows plus the loader paragraph) and `troubleshooting.md` §7;
    `api.md` now counts twelve routes and carries the `/api/cost/delegation-savings` and
    `/api/changes` payloads, `outcomeCause` on the tree node and the optional `coverage`
    block on the cost summary; `governance.md`'s "drafted, unpublished" rows closed
    (published in `ef40885`, 2026-08-15; `CODE_OF_CONDUCT.md` still absent); stale counts
    re-dated (`licensing.md`, `testing.md`, ADR CD-8, ADR LB-2, `roadmap.md` web tests);
    `SECURITY.md` `0.1.0 → 0.3.0`; `CHANGELOG.md`'s `substrate unavailable` token
    corrected. 36 substitutions across 20 files; `format:check` green; leak grep 0. The
    two "broken anchor" findings (`hooks-installer.md` → `#leak-free-token-acquisition-
    security-critical`, `telegram.md` → `#the-designed-setup-flow-planned`) were false
    positives: rendered with the pinned kramdown 2.4.0 + parser-gfm 1.1.0 stack and
    compared with GitHub's slugging, all 152 intra-site fragment links resolve (0 failing,
    0 missing targets, 0 kramdown-vs-GitHub differences) — only a naive slug rule that
    keeps the `_` emphasis markers would break them, and neither renderer uses it.
    Nothing changed. The same check surfaced a real Pages-only defect: `jekyll-relative-links` 0.6.1 does not rewrite a `.md` link whose text wraps onto a second source line (`LINK_TEXT_REGEX` stops at a newline), so the live `telegram.html` and `testing.html` carried raw `.md#…` hrefs that land on the unrendered Markdown file. 15 such links across 8 site pages (`cost-model.md`, `ingest-reconciliation.md`, `contributing/index.md`, `licensing.md`, `testing.md`, `faq.md`, `troubleshooting.md`, `telegram.md`) joined onto one source line each, blockquote and list prefixes preserved; rescan 0, `format:check` green, leak grep 0. A full read-only link audit followed the same day (1289 links across 89 `docs/**/*.md` sources; 0 missing local targets, 0 missing live pages of 81 expected, 0 dead external links, 1 external probe blocked by a 403 that a browser passes). The 35 links in 14 files from `docs/` to repo-root files (`README.md`, `CONTRIBUTING.md`, `TODO.md`, `DONE.md`, `RELEASE.md`, `SECURITY.md`, `CHANGELOG.md`, `LICENSE`) 404ed on Pages because the repo root is outside the Pages source; they now point at the GitHub `blob/main` URL (rescan 0), and two directory links (`external-docs-review.md` → `due-diligence/projects/`, `cold-replay-2026-09.md` → `runs/2026-09-09/`) point at the GitHub `tree/main` URL, since a directory without a README has no Pages index. The audit also found that the Primer footer's "Improve this page" link on all 82 pages was `edit/main/<page>` without the `docs/` segment (the Pages API reports `source.path` as `/` under a workflow build); `.github/workflows/pages.yml` now pins `github.source: { branch: main, path: /docs }` in the generated `_config.yml`. Verified against the pinned `jekyll-github-metadata` 2.16.1 source (`SiteGitHubMunger#github_namespace` deep-merges a `github:` config hash over its drop; `EditLinkTag#parts` joins `repository_url / edit / branch / path / page.path`) and then against a local build of the pinned github-pages 232 stack (Jekyll 3.10.0 + jekyll-github-metadata 2.16.1 + Primer 0.6.0 loaded from a scratch gem home on the system Ruby 2.6, `PAGES_REPO_NWO` set, no token): all 84 rendered pages carry `edit/main/docs/<page>`, 0 without; the live build on the next push is the final confirmation (Ivan's act). The same local build reproduced a Pages-only rendering defect the live site has today: Liquid runs before kramdown and treats `{{DASHBOARD_TOKEN}}` as a variable, so the copyable curl hook command on `hooks-installer.html` (×2), `running.html` and `hooks.html` read `Authorization: Bearer ` with nothing after it and the `{{…}}` mention vanished; the five spots are now wrapped in `{% raw %}` / `{% endraw %}` inside HTML comments (hidden on GitHub, honoured by Liquid), and the rebuilt pages show the template verbatim with no Liquid warning. `format:check` green after each batch, leak grep 0. Row stays open. Docs-truth sweep #3 (2026-09-19; four narrow agents after a first single agent died of context thrashing): every finding verified against the code before applying. 8 findings on the two security pages (the auth gate covers `/api/*` with the SPA carve-out; retention is signed and running under D3) and 39 substitutions on ten more files: `configuration.md` documents `DASHBOARD_WEB_ROOT` and counts eleven variables; `getting-started.md` no longer says the server hosts no UI or lacks a `start` script (`pnpm start` builds the SPA and the server serves it on the API's own origin, the dev SPA is the second-process route, curl expands the hook token at fire time); `hooks-installer.md` / `hooks.md` show `"async": true` and `--show-error`, name the per-firing `deliveryId` in the idempotency key and withdraw the byte-identical-Stop-body claim (amended 2026-09-02); `the-moat.md` no longer says retention is switched off and gains as-built notes for `orchestration_edges` / `token_usage`; `private: true` replaced by "publishable (`publishConfig.access: public`) but never published"; `README.md` counts nine read endpoints, six optional health fields, 30-day / floor-7 backups and CI on push to `main` plus PRs; `dashboard.md` twelve routes; `cost-model.md` attribution order (parser hard join, writer resolves `null` to the session id, migration 8 back-fills only pre-resolution rows) and migration-11 checksum wording; `docs/site/README.md` eighteen migrations, re-verified 2026-09-19. Left unverified on purpose: the Tailscale/Origin behaviour note, the WP-X9 wording, the `CostEngine` design name, the cost-model boot measurement, the "12-scenario" catalogue count, the simple10 licence row, branch protection, the 2026-09-10 wiring date. Raw-guard check, `format:check` and leak grep green. Row stays open. Docs-truth sweep #4 (2026-09-22; five agents over the pages the first three sweeps had not covered: architecture, `api.md` / `running.md` / `troubleshooting.md` / `telegram.md`, the guide pages and `testing.md`, the root community files plus `licensing.md` / `governance.md` / `STYLE-GUIDE.md`, and the ADRs): every finding verified against the code before applying; 67 substitutions across 27 files. Headline corrections: `dag-moat.md` states the as-built parent-resolution order (`directory` first, then `tool_use`, `queue_operation`, `task_notification`, `legacy_explore`), names migration 13 as the authority and the real migration-12 index names, and says `SubagentStop` carries a status verdict, never an edge; `ingest-reconciliation.md` reads compaction boundaries from `compactMetadata`, not the `PreCompact` hook; `data-model.md` and the ADR index count migration 18 as ten pricing rows; `api.md` and `troubleshooting.md` list all six optional health fields; `running.md` shows the real three-step `start` (Node-major guard first) and `--show-error`; `troubleshooting.md` no longer says hooks are liveness-only — a late `Stop` / `SubagentStop` reverts a watchdog `unknown` — and the retention window and cadence are the signed D3 policy; `telegram.md` marks the SSRF static gate as planned (no such pattern in `check-no-spawner.mjs`), counts the four test-side `fetch` sites and the `waiting`/unset watchdog inputs; `faq.md`, `SECURITY.md` and `STYLE-GUIDE.md` say the root package is unpublished (not `private: true`, which the workspace packages are) and retention is signed; `comparison.md`, `roadmap.md` (KC-2 row now MET) and `STYLE-GUIDE.md` count three P0 moat proofs plus the fourth over real HTTP, and the static-gate list drops the non-existent SSRF guard; `testing.md` counts eight fixtures and annotations, closes OPEN-2 (migration 4) and the retention TTL; `CONTRIBUTING.md` says `main` requires the `ci` check with `enforce_admins` off; `RELEASE.md` lists all seven CI commands (web build added, no box ticked) and the real auth enforcement points; `licensing.md` says an unused exception is reported, not fatal; `governance.md` records the community files in `ef40885`, only `CODE_OF_CONDUCT.md` missing, branch protection closed and four registered hooks; the ADRs gain dated as-built addenda (Normalizer/Projection stages exist since 2026-08-09 over parser output, fourth P0 proof, fifth edge mechanism, time-to-understand aid present but unmeasured, closing plan accepted 2026-09-08, five ADRs carry the desktop-probe update). The brief given to the agents wrongly said `source` has four values (migration 13 makes it five); no lane repeated the slip, and the three pages still saying four were fixed on top. Left unverified on purpose: GitHub-side state, measured figures, the 2026-09-10 wiring dates, the bot handle, the launchd deployment, design-era names and counts. Raw-guard, `format:check`, leak grep and `RELEASE.md` box-tick checks green. Row stays open. Docs-truth sweep #5 (2026-09-23; six agents, lanes J–O over architecture overview/glossary, security threat-model/remote-access, operations backup-restore, guide what-is-agenthropic, PR template, six ADRs + ADR template, `hooks/README.md`, the analysis entry point/README/closing plan, `parser-spec.md`, `DOCS-PLAN.md`): 29 findings verified against the code, all applied (plus 3 cross-lane: `testing.md` names the fourth P0 file; `open-decisions.md` gets dated D3 notes, Decided cells left to the owner); records only for the corpus figure, the CLAUDE.md/DESIGN.md quotations in `threat-model.md`, branch-protection state, the 412-package licence count and the Claude Code 2.1.251 payload claims. Raw-guard, `format:check`, leak grep and `RELEASE.md` box-tick checks green. Row stays open. Truth sweep #6 (2026-09-23; five agents, lanes P–T over server hooks/api/corpus, db/ingest/retention, core + shared, web/scripts/installer, fixtures/annotations/measurement docs): 48 code-comment and fixture-annotation findings verified against the code, all applied as 51 substitutions across 40 files (one duplicate dropped; the log reference block in the owner's time-to-understand measurement log left to Ivan). Owner items recorded, not edited: two stale comments inside checksummed migration 10, the `Shell.tsx` user-facing "every route is auth-gated" string, path numbering in `parse-session.ts` and a few dated-history comments. Suspected script defects reported, not fixed: `time-to-understand.mjs` answers the fleet Q4 per session, lists sessions without paging past 200, and its `[::1]` allow entry never matches (fails closed). All seven CI gates green (131 files / 2,428 tests, 100% coverage), leak grep 0, `RELEASE.md` untouched. Row stays open. Sweep #6 follow-up (2026-09-23; two agents): nine owner items settled in comments and one string (`parse-session.ts` renumbered to the real `resolveParent` order, `runner.ts`, `corpus-watcher.ts` pricing re-admission, `envelope.ts` + `install.mjs` no-retry sender, `top-burners.ts`, `dto-guards.ts` four exemptions, `CostView.tsx` four additions, `Shell.tsx:237` `/api/*`, `index.ts` M-13→M-18) plus four web test comments; the three `time-to-understand.mjs` defects fixed (IPv6 loopback, pagination, fleet Q4 savings). Still open for Ivan: migration 10's two stale comments (checksummed), `impl-review-2026-08-09.md:90` merging M-13 with M-18, T12. Seven gates green, 2,428 tests, 100% coverage. Row stays open.
  - **R1 rehearsed again 2026-09-26** on `af10c87` (branch `claude/fervent-maxwell-2hmdro`,
    clean tree), on Ivan's "continue by the roadmap": all seven CI commands plus `gate:node`
    exit 0 — 167 test files / 3,060 tests, 100% ×4 in five packages; spawner 313 files, the
    policy file the only allowlisted one; licences 406 packages / 428 installed versions, one
    documented exception. §2 no-SSRF grep empty, corpus write-symbol grep matches only the two
    in-file comments, no `0.0.0.0` in server source; §3 P0 4 files / 19 tests; §5
    `backup.test.ts` 4/4, and the live-drill command run against a **scratch** database at
    schema 20 printed `restore drill OK` (proves the command, not the live drill — that box
    stays Ivan's). `apps/web/vitest.config.ts` unchanged since `2f8d103`. CI's latest `main`
    run is `success` on `4b3cd2d`; the branch commits have no CI run (`ci.yml` fires on
    `main` pushes and PRs). Branch protection and Pages were not re-checked (no `gh`). No box
    ticked. **R2 figures refreshed the same day:** the 2026-09-23 "140 / 2621" reading was
    already stale on `main` (server 1,358 → 1,625 before this session's work), now dated
    2026-09-26 "167 / 3060" beside it in `README.md`, `RELEASE.md` §1, the site README,
    `testing.md` (per package), `contributing/index.md`, `comparison.md` ×2, `faq.md`,
    `roadmap.md`, `what-is-agenthropic.md` ×2 and the analysis README; gate outputs re-dated
    in `testing.md` and `licensing.md`. Historical readings kept, not overwritten.
  - **R1 §1 gap closed 2026-09-26** (found in the rehearsal above, where the box tells the
    reader to diff `apps/web/vitest.config.ts` by hand): the web honesty block now pins the
    exact thresholds object and the exact `exclude` list, read as text like the other four
    packages (importing the config fails under jsdom and is outside the web tsconfig).
    Mutations killed: `branches: 99`, a third exclude entry, an extra `perFile` key, the
    exclude moved into a variable. Web tests 860 → 862. `RELEASE.md` §1, `testing.md`
    "Three asymmetries", `CONTRIBUTING.md` (which also said "raising" for "lowering") and
    PROJECT-STATE amended. No box ticked.
  - **Doc drift fixed 2026-09-26:** `testing.md` "Third" still said the gate scripts have "no
    unit tests whatsoever"; `apps/server/test/scripts-gates.test.ts` (41 tests, in `4b3cd2d`)
    drives each gate's pure core against fixture trees. Amended with a dated note; what still
    holds (scripts outside every coverage denominator, CLI wrappers unexecuted) is kept.
  - **R1 rehearsed again 2026-10-08** on `2d85a71` plus the uncommitted working tree: all seven
    CI commands plus `gate:node` exit 0 — 180 test files / 3,398 tests, 100% ×4 in five
    packages (`format:check` failed once on a test file of that session, green after
    `prettier --write`); spawner 333 files, the policy file the only allowlisted one, 97
    server-process files checked for outbound calls; licences 407 packages / 429 installed
    versions, one documented exception. §2 greps clean; §3 P0 4 files / 20 tests; §5
    `backup.test.ts` 4/4 (the live drill stays Ivan's). Branch protection and Pages not
    re-checked. No box ticked. **R2 figures refreshed the same day:** a dated 2026-10-08
    "180 / 3398" beside the 2026-09-26 reading in `README.md`, `RELEASE.md` §1 and §7, the site
    README, `testing.md` (per package), `contributing/index.md`, `comparison.md` ×2, `faq.md`,
    `roadmap.md` ×2, `what-is-agenthropic.md` ×2 and the analysis README; gate outputs re-dated
    in `testing.md` and `licensing.md`; P0 19 → 20 in `RELEASE.md`. Historical readings kept.
    **Docs-truth pass #7 the same day** (one agent over 14 verified findings, every change a
    dated amendment quoting the old sentence): `api.md` carries `partial` /
    `usageRecordsDropped` on all four payloads and the `Last-Event-ID` frame order; the
    "resumability is not implemented" claims on `api.md`, `dashboard.md` ×2 and `overview.md`
    now describe the bounded 256-frame replay; `ingest-reconciliation.md` describes the startup
    replay as capped watcher passes and (with `glossary.md`) the checkpoint store as always
    wired by the server; seven cost-analysis answers (anchor renamed, `dashboard.md` link
    followed); `409` on `dashboard.md` and `hooks-installer.md`; five honesty places on
    `dashboard.md` / `data-model.md`; `pending` in the outcome table; twenty-one migrations in
    `README.md`, `comparison.md`, `faq.md`, `what-is-agenthropic.md`, `roadmap.md`.
    `configuration.md`'s eleven variables and `dag-moat.md`'s "three P0 tests" verified true
    and left. Row stays open.
  - **R1 rehearsed again 2026-10-27** on clean `7dcf795` (the v2.0 alerting core, built
    2026-10-24 by owner override of KC-5's entry condition): install, typecheck, lint,
    format:check, web build, test (195 files / 3,736 tests, 100% in five packages),
    gate:spawner (1 allowlisted, 6 inline-exempt lines — the Telegram sink's `fetch` the only
    outbound opt-out), gate:licenses (407 packages, one documented exception), gate:node —
    every exit code 0; §2 greps match only `telegram-sink.ts`; §3 P0 4 files. The core
    invalidated three `RELEASE.md` boxes: §2 no-SSRF and secrets now name the sink and the
    `WP-A10` corpus test, and §4 "nothing post-1.0" became a `[HUMAN]` box — **Ivan decides
    whether v1.0.0 ships the core dark or not at all** (§7 notes follow that decision).
    **Decided 2026-10-29: ships dark** (lane L10; RELEASE §4 box checked, §7 note narrowed).
    R2 the same day: `SECURITY.md` §9 and ~25 "no outbound request / alerting not built"
    passages across `faq.md`, `what-is-agenthropic.md`, `model.md`, `threat-model.md`,
    `comparison.md`, `roadmap.md`, `the-moat.md`, ADR CD-7 / CD-10, `configuration.md`,
    `getting-started.md`, `api.md`, `testing.md` got dated "Amended 2026-10-27"
    corrections. Not re-checked: live drill, branch protection, Pages, CI on `7dcf795`
    (not pushed). No box ticked. Row stays open.
  - **R1 rehearsed again 2026-11-14** on clean `0f6f3fc`: install, all seven CI commands and
    `gate:node` exited 0 (210 files / 4,119 tests, 100% in five packages); §2/§4/§6 greps as
    expected. The same day the docs truth pass (`0f6f3fc`) added dated amendments to the
    pages that still called the alerting core or `events_raw` unbuilt. Full record in
    `DONE.md`. Not re-run: `test:real` (1 orphan remains), live drill, `gh api` checks.
    No box ticked. Row stays open.
  - **R1 rehearsed again 2026-11-20** on clean `ba6010b`, at load ≈ 76 (W4-R1R2): install,
    `gate:node`, typecheck, lint, format:check, web build, `gate:spawner`, `gate:licenses`,
    `test:real` and the web e2e exited 0; **`pnpm test` exited 1** on two server tests,
    `money-rounding-rule` (long-horizon case, 60 s timeout) and `startup-replay` (OPS-13
    outage case: the poll was still `replaying` after the fake-timer advance). Both files
    pass 3/3 in isolation at the same load, and the web suite (skipped by the recursive
    run's early stop) passes separately. In the `startup-replay` case a slow startup pass
    makes the OPS-16 poll back-off (real clock) skip the next interval, so one fake-timer
    advance is not one pass. It is queued as QA-FLAKE-1. `test:real` on the live corpus: 452 ok / 0 failed / 2 skipped,
    3278/3279 subagents edged, 1 unanchorable orphan, 6/6 green. Docs truth pass (R2):
    route and variable counts dropped from four pages, with dated amendments. Full record
    in `DONE.md`. No box ticked. Row stays open.
  - **R1 rehearsed again 2026-11-21** on clean `74a440f`, at load ≈ 54–72 (W4-R1R2b), after
    QA-FLAKE-1, ARC-5 and QA-FLAKE-2: install, `gate:node`, typecheck, lint, format:check, web
    build, **`pnpm test` (241 files / 4,578 tests, 100% in five packages)**, `gate:spawner`,
    `gate:licenses`, `test:real` (452 ok / 0 failed, 3340/3341 subagents edged, 1 unanchorable
    orphan) and the web e2e all exited 0; §2/§4/§6 greps as expected. Full record in
    `DONE.md`. Not re-run: live drill, `gh api` checks. No box ticked. Row stays open.
- [x] **Wave 5 · by 2026-12-01 (KC-4)** — release commit, `v1.0.0` tag, push (Ivan) ·
  post-tag CI/Pages/badges green, `DONE.md` closed, this board reduced to the KC-5 items
  (orchestrator). One week of buffer; the critical path is D1 → Wave 3's 14 days → R3.
  - **Release prep done 2026-11-25** (`6015bb5..265f1dd`, merged into `main`, no tag, not
    pushed): version `1.0.0` in all six manifests, `CHANGELOG.md` cut into a user-level
    `[1.0.0]` section with link references (the per-change record moved to the `DONE.md`
    appendix), v1.0.0 wording in `README.md`, `SECURITY.md` and the docs site, and the
    `DONE.md` "Milestone 2" entry. No `RELEASE.md` box ticked. Open (Ivan): the
    `[1.0.0]` date (`2026-12-01` is a placeholder), the §1–§5 runs on the release commit,
    the tag and the GitHub Release, pushing `main` together with the tag, and the
    `v0.3.0` decision. Row stays open.
  - **R1 rehearsed again 2026-11-26** on clean `a14fe3f`, the version-1.0.0 tree, at load
    ≈ 37–81 (W5-R1). Install, `gate:node`, typecheck, lint, format:check, the web build,
    **`pnpm test` (241 files / 4,578 tests, 100% in five packages)**, `gate:spawner`,
    `gate:licenses`, `test:real` (463 ok / 0 failed, 3417/3418 subagents edged, 1
    unanchorable orphan), the bench (correct; timings are not a baseline under load) and the
    web e2e all exited 0. The §2/§4/§6 greps came out as expected. The full record is in
    `DONE.md`. It does not cover R9 (`c08825e`, which landed after it). Not re-run: the live
    drill and the `gh api` checks. No box ticked. Row stays open.
  - **R9 folded into `[1.0.0]` and R1 rehearsed again 2026-11-27** (W5-CL). The R9 change-log
    entry moved from `[Unreleased]` into `[1.0.0]` (`b27971e`). This assumes the tag lands on
    `c08825e` or later; that is Ivan's decision. The ninth rehearsal on `b27971e` was the
    first to cover R9, at load ≈ 36–159. Every step exited 0: **`pnpm test` (242 files /
    4,589 tests, 100% in five packages)**, the gates, `test:real` (467 ok / 0 failed,
    3498/3499 subagents edged, 1 orphan), the bench (correct; its timings are not a
    baseline) and the web e2e. The greps came out as expected. The full record is in
    `DONE.md`. No box ticked. Row stays open.
  - **CI on pushed `main` red since 2026-11-19, fixed 2026-11-28** (W5-CI). The QA-11
    recordings held the recording host's name, and the OSS-12 check misread the node24 job's
    `.nvmrc` (`1dd5583`, `eec86a3`). CI green on `ee4a973` (run `46159004240`, all three
    jobs). `ee4a973` is not the release commit, so the §0 "CI green on the release commit"
    box stays unticked. The details are in `DONE.md`. Row stays open.
  - **R1 rehearsed again 2026-11-28, with the §5 live drill** (W5-R10). The tenth rehearsal
    ran on clean `ee4a973` (pushed, CI green) at load ≈ 116–281. Every step exited 0:
    **`pnpm test` (242 files / 4,589 tests, 100% in five packages)**, the gates, `test:real`
    (467 ok / 0 failed, 3538/3539 subagents edged, 1 orphan), the bench (correct; its
    timings are not a baseline) and the web e2e. The greps came out as expected. The §5
    drill passed on a throwaway real-corpus database (17 tables matched), and a second boot
    logged the R9 catch-up backup. The full record is in `DONE.md`. No box ticked. Row
    stays open.
  - **Pre-tag state 2026-11-29.** `main` = `origin/main` = `3f81fac`, CI green on all three
    jobs. No `v1*` tag exists, and README and the docs site already say v1.0.0, so the
    `[1.0.0]` link and Releases stay empty until the tag lands. An untracked release-notes
    draft for RELEASE §7 is ready; only the owner's TBDs remain (the §0 label lines, §1/§3
    figures re-measured on the release commit, the §3 bench, the §5 backup path and date).
    Dependabot, after an `@dependabot rebase` onto `ee4a973` (nothing merged): #13
    minor-and-patch, #9 jsdom 31, #8 eslint 10 and #4 better-sqlite3 13 are green on all
    three jobs and mergeable; #11 @eslint/js 9.39.5 is green on `ci` only and was never
    tested together with #8; #10 vite 8, #7 TypeScript 6 and #5 @vitejs/plugin-react 6 fail
    for real and are v1.x work. Merging any of them before the tag is the owner's call;
    each merge needs the others rebased. Row stays open.
  - **Dependencies merged and the release candidate rehearsed, 2026-11-29** (W5-REL). With
    the owner's approval, #13, #4, #8 and #9 were merged into `main` one at a time, with CI
    green after each. #11, #10, #7 and #5 stay open as v1.x work. The rehearsal on `b555a2b`
    ran at load ≈ 55–81, and every step exited 0:
    - **`pnpm test`: 242 files / 4,589 tests, 100% in five packages**;
    - the gates, with the license gate now at 472 packages;
    - the prod audit, which found nothing;
    - `test:real`: 471 ok / 0 failed, 3585/3586 subagents edged, 1 orphan;
    - the bench, which was correct; its timings are upper bounds only;
    - the web e2e.

    The §5 drill passed on a throwaway real-corpus database (17 tables matched), and the
    second boot wrote the R9 backup. The full record is in `DONE.md`. No box ticked. Row
    stays open.
  - **KC-4 override and the `v1.0.0` tag, 2026-12-04** (W5-TAG). KC-4 (v1.0 tagged by
    2026-12-01) passed without a tag. On 2026-12-04 the owner chose the late tag over the
    archive default. The `[1.0.0]` date in `CHANGELOG.md` is now 2026-12-04, and the
    annotated tag `v1.0.0` goes on the commit that records this. The tag-day gate found one
    date-dependent test: `backup-scheduling.test.ts` seeded a fixed "recent" event that left
    the 90-day window on 2026-11-30; it is now relative to the real clock. Apart from that
    test fixture, the tagged commit differs from the rehearsed `b555a2b` only in docs. The
    override covers the tag and the GitHub release only. LABEL-ME stays PROVISIONAL, the `[HUMAN]` boxes stay open, and every security
    invariant binds unchanged. No box ticked. Row stays open.
  - **Closed 2026-12-07** (W5-POST). CI is green on `main` and on the tag, Pages deployed
    and the CI badge reads passing. The docs site carries the post-tag status (`ffcacc2`),
    `DONE.md` Milestone 2 is closed (`f865d03`), and the board was reduced to the KC-5 items;
    this copy moved into `DONE.md`. The `RELEASE.md` boxes stay the owner's to tick.

#### Role-review backlog (2026-10-29) _(plan of record: [`10-synthesis.md`](docs/analysis/role-reviews-2026-10-29/10-synthesis.md); roadmap §9)_

_Eight senior role reviews on `db3f042`. P0 rows block the tag; P1 rows land by 2026-11-22
(Wave 4 end). Ids are the synthesis's; sources in brackets. v1.x/v2.0 items stay in the
synthesis, not on this board._

**P0 — tag blockers**
- [ ] **R1** run it: launchd service + hooks installed, friction log day 1 on 2026-10-30 (Ivan; agent writes plist + install script) [PRD-1, OPS-1]
  — agent half done 2026-11-08: `scripts/service-install.mjs` writes the launchd plist (0600, absolute
  Node 22, one `node --import <tsx loader>` process, KeepAlive on failure) and prints the launchctl steps without running them.
  Open: Ivan runs `--write` + `launchctl bootstrap`, installs the hooks, starts the friction log.
- [x] **R2** decouple projection from pricing; `pricing_status` + unpriced banner [ARC-1, DAT-2, PRD-3]
  — R2a done 2026-11-08: ingest prices through `priceUsage` and stores a session whose model has no row,
  counting those tokens unpriced (`IngestOutcome.unpricedTokens`, `totalUnpricedTokens` + a startup warning
  as the pricing status); the Cost page names unpriced models in a banner. Ingest still halts on a malformed
  table or an over-100k `claude-haiku-5-5` request. **R2b open (v1.x):** a `model_pricing` tier dimension so
  tier-2 prompts are priced instead of refused.
- [x] **R3** fix the `ENV_ASSIGNMENT` ReDoS in `hooks/redact.ts`; length cap; time-budget test [SEC-1]
  — done 2026-10-31 (`d310067`): JWT and `ENV_ASSIGNMENT` rewritten to linear, output pinned to the
  originals by a 20k-input differential test; 256 KiB adversarial time-budget test. The length cap was
  deliberately not applied (no gain once linear; it would break dedupe idempotency and drop evidence).
- [x] **R4** private modes for DB dir, DB/WAL/SHM, backups; startup permission check [SEC-2]
  — done 2026-11-06 (`0f9ea3c`): `apps/server/src/db/file-modes.ts` makes every data file 0600 from
  creation (retention journal included) and created directories 0700. Each boot tightens an older
  install and refuses a file that stays exposed. The parent of `DASHBOARD_DB_PATH` is warned about,
  never chmod-ed, since it may be a shared folder.
- [x] **R5** `pnpm audit --prod` free of high (fastify ≥5.12.7) [OSS-2]
  — done 2026-11-08: fastify 5.12.8 and type-provider-typebox 6.3.0, lockfile deduped (fast-uri and
  find-my-way on patched lines); `pnpm audit --prod --audit-level=high` is clean and now a CI step.
  The loopback check fails closed on a pipe or socket path, which fastify 5.12 types in `addresses()`.
- [x] **R6** npm: `private: true` + remove the claim, or publish (Ivan decides, D7) [OSS-1] _(done 2026-10-30, `1229091` — D7 answered `private: true`)_
- [ ] **R7** LABEL-ME ≥52 agents by 2026-11-16, or written waiver in RELEASE §3 (Ivan, D8) [QA-1, PRD-8] _(D8 2026-10-30: waiver written in RELEASE §3 + agent cross-check recorded; Ivan may still label and lift it)_

**P1 — by 2026-11-22**
- [x] **R8** SIGTERM/SIGINT → `close()` [OPS-2]
  — done 2026-11-08: `installShutdown` in `apps/server/src/index.ts` runs `close()` once, exits 0;
  a second signal, a throwing close or a 10 s overrun exits 1. Verified on a real process: exit 0
  under `node --import tsx`. The tsx CLI parent SIGKILLs its child ~30 ms after relaying SIGTERM
  (exit 143), so the launchd plist now runs one `node --import <tsx loader>` process.
- [x] **R9** atomic + verified backups, backup at start, pre-migration backup, downgrade guard, restore schema check [OPS-3/4/9, ARC-8, DAT-16]
  — done 2026-11-08 except "backup at start": `backupDatabase` writes `.partial`, runs
  integrity_check, renames; `prepareSchema` in `apps/server/src/index.ts` refuses a newer
  schema and takes a `-pre-migration-v<from>` backup before pending migrations; `restoreDatabase`
  checks `schema_version`. A backup at every boot was left out: the first backup still comes
  after 24 h, and adding one at boot needs a decision on how it counts toward retention.
  — 2026-11-26: "backup at start" done. Boot takes one catch-up backup (`bootBackupDue` +
  `runCatchUp` in `apps/server/src/ops/backups.ts`) when the database existed before boot and
  the newest backup is missing or at least 24 h old. No retention pass runs at boot, so backups
  stay at most one a day and the signed policy applies unchanged. Close waits for it.
  Tests: `apps/server/test/backup-boot.test.ts`; docs: `operations/backup-restore.md`.
- [x] **R10** RELEASE §5 drill on the real DB, with a real restore [OPS-10, OSS-5] _(done 2026-10-31 by an agent (D9) on a copy of a 342 MB real-corpus DB — drill + shipped `restoreDatabase()` OK, counts identical; re-run at the tag — `docs/measurement/real-corpus-boot-2026-10-31.md`)_
  — 2026-11-08: the drill is now `pnpm --filter @agenthropic/server drill:restore`
  (`apps/server/src/db/restore-drill.ts`): read-only source, shipped backup + restore,
  per-table row-count compare, 0600 `drill-<ts>.db` kept. RELEASE §5 rewritten to use it.
- [x] **R11** `/health` reflects watcher/backup/DB/corpus state; logger on [OPS-5, OPS-6]
  — done 2026-11-08: `lastTickAt`, `corpusTrouble`, `lastBackupAt`/`lastBackupError`,
  `dbBytes`/`walBytes` and `hookDeliveries` on `/api/health` (`operationalHealth` in
  `apps/server/src/index.ts`); `DASHBOARD_LOG_LEVEL`, default `warn`. Log rotation
  documented 2026-11-25 (`docs/site/guide/running.md`, "Log files and rotation"): rename
  the files and `launchctl kickstart -k`; no `newsyslog` recipe, because it cannot make
  launchd reopen the files.
- [x] **R12** model `cleanupPeriodDays`; fix `overview.md:154` (Ivan: D12) [ARC-3, OPS-11] _(D12 done 2026-10-30 — setting raised to 99999; done 2026-11-08: boot line reads `cleanupPeriodDays` from Claude Code's `settings.json` and warns below 365 days; a vanished transcript is pinned to keep its rows; overview, backup-restore §2, getting-started step 6 and troubleshooting §7 corrected)_
- [x] **R13** drift census on `/health`; persist CC version; skip-and-count bad lines [ARC-6, QA-3, DAT-7, DAT-11] _(done 2026-11-08: `/api/health` `formatDrift` — per-version unknown record types, unknown usage keys and all-zero usage records, plus Claude Code versions per session; both persisted per session (migration 26); a non-JSON line is skipped and counted instead of quarantining the session)_
- [x] **R14** configurable file cap (256 MiB default); partial flag in API + UI [DAT-3, DAT-5, OPS-15] _(real-corpus boot 2026-10-31: 5 main transcripts skipped as oversize — 79–170 MB, all under 256 MiB; their main-agent tokens are missing from the totals)_
  — done 2026-11-08: `DEFAULT_MAX_FILE_BYTES` is 256 MiB; `DASHBOARD_MAX_FILE_MIB` (1-511)
  overrides it and `apps/server/src/index.ts` passes one `readLimits` to the watcher and the
  substrate provider (`apps/server/test/max-file-cap.test.ts`). The partial flag was already
  served by the API and shown in the UI. Re-checking the five sessions on the real corpus is
  Ivan's to run.
- [x] **R15** operator pricing CLI with audit row; re-decide haiku-5-5 (D1, D3) [DAT-1, DAT-4] _(haiku half done 2026-10-31 — migration 25 seeds the ≤100k base tier, `computeCostUsd` halts a longer prompt; CLI half done 2026-11-14 (`a900a50`): `pnpm --filter @agenthropic/server pricing list|unpriced|audit|set`, migration 27 `pricing_audit` (append-only, previous rate kept), `set` needs all five rates for a new model and refuses while the server answers; `unpriced` shows the floor date a new rate must reach back to)_
- [x] **R16** Vitest `testTimeout` / projects split [QA-4]
  — done 2026-11-08: explicit `testTimeout`/`hookTimeout` in every `vitest.config.ts`
  (server 60 s, web 30 s, core/shared/test-fixtures 15 s). No projects split: ~100 of ~125
  server test files are integration, so the split would buy nothing (testing.md §6.2).
- [x] **R17** opt-in real-corpus contract suite [QA-2] _(done 2026-11-14 (`ff4468c`): `AGENTHROPIC_REAL_CORPUS=<roots> pnpm test:real` — 0 failed sessions, P0-1 exact per message/bucket against an independent reader tapped onto the ingest's own reads, usage attribution, 0 orphans, optional edge-census ratchet file; counts-only output, out of `pnpm test`/CI; green on the five spike roots (224/224 subagents edged); the committed redacted-fixtures half is superseded by D14(a); **amended 2026-11-19:** the orphan assertion is now "0 *anchorable* orphans" — a parentless subagent passes only when the raw bytes prove no §4.1 join path can reach it (`test/real-corpus/unanchorable-orphan.ts`, parser-spec §4.1 amendment); live corpus 2026-11-19: 449 sessions, 0 failures, 3143/3144 subagents edged, 1 unanchorable orphan, 6/6 green)_
- [x] **R18** CSP, `frame-ancestors`, XFO, Referrer-Policy; Host allowlist [SEC-3, SEC-4] _(done 2026-11-08: root `onSend` header set (SSE head too) + `onRequest` Host allowlist → 421, hostname-only, `allowedOrigins` hostnames admitted; `isAllowedHost` in shared; security model rule 10)_
- [x] **R19** pragmas, periodic checkpoint, vacuum policy [DAT-16, OPS-7, OPS-19] _(done 2026-11-08: `synchronous=NORMAL` + `busy_timeout=5000` on every connection; end-of-cycle `wal_checkpoint(TRUNCATE)`; offline `db:vacuum` command with a kept pre-vacuum backup; no automatic VACUUM by design)_
- [x] **R20** replay yields; hook receiver stays responsive [OPS-8] _(done 2026-11-08: replay passes capped at 32 MiB as well as 25 sessions (an oversized session is read alone); a 10 ms timer window before every pass instead of one `setImmediate` turn; an e2e test pins that a hook POST sent mid-replay is answered 202 before the next pass and stored)_
- [x] **R21** UX minimum: deep links, ATTENTION band, live tree, node tokens/$, session labels, local Today, collapsed honesty prose [UX-1/2/3/5/6/8/9] _(done 2026-11-14 (`6180e99`): hash deep links, attention/running/recent bands, SSE-patched tree, node tokens/$, local-day session groups, local Today/7-day cost tiles via /api/changes, caveats folded into details; persisted session label (first prompt) needs a schema change and stays open, savings are all-time only)_
- [x] **R22** release mechanics + docs refresh (CHANGELOG cut, `gh release`, SECURITY channel, RELEASE state, landing page, README ~120 lines) [OSS-3/4/6/7/8] _(done 2026-11-14 (`89eaf74`): README rewritten (Quickstart with `nvm use` + `corepack enable`, why hooks matter, what it refuses to report, no count chains); docs landing page describes the current tree; `RELEASE.md` keeps every box unticked until the release commit, states no counts, adds the [HUMAN] PVR box (PVR `enabled:false` on 2026-11-14), the docs-site truth pass, version bump, CHANGELOG cut with link refs, `gh release create`, and the retroactive-`v0.3.0` decision; rehearsal history moved to `DONE.md`; `ingest-reconciliation.md` §6.1 carries the R25 figure. Open for Ivan: enable PVR, decide on `v0.3.0`, add a screenshot — none exists)_
- [ ] **R23** every `[HUMAN]` box: do or waive in writing by 2026-11-16 (Ivan, D9) [OSS-9, PRD-2]
- [ ] **R24** re-scope `comparison.md` against first-party OTel after the rival trial [PRD-4]
- [x] **R25** re-measure cold replay on the current corpus [DAT-17] _(done 2026-10-31 (D9): ≈120.4 s for 5.70 GiB on a loaded machine; `cold-replay-2026-09.md` marked historical; the architecture page `ingest-reconciliation.md` refresh rides on R22)_
- [x] **R26** threat-model gaps (availability, multi-user, ambient token, redaction scope) [SEC §4] _(done 2026-11-13 (`2123392`): `threat-model.md` §6 — availability under authenticated hostile content, data at rest vs other local accounts, who can read the token and what a leak grants, redaction scope; open items named (SEC-7 depth cap/`bodyLimit`, SEC-6 401 backoff, SEC-5 token file); `SECURITY.md` scopes superlinear per-request cost in)_
- [x] **Owner decisions D1–D15** answered (synthesis §6); **lane L11 frozen until KC-5** (D10) _(answered 2026-10-30 on owner delegation — synthesis §6.1)_

#### WP audit 2026-09-26 — every ticked v1.0 work package against its Done-when

_Prompted by WP-F5, found ticked with only its spawner half built. Four read-only auditors
compared each `[x]` WP in tracks F, D, IN, C, U and X (S, A, X11 and the deferred IN11 out
of scope) with its development-plan Done-when and with the code; every finding below was
re-verified here before it was acted on. Deviations already recorded as owner-decided were
not counted._

- [x] **WP-D10 — "redacted re-ingest byte-identical + idempotent" had no test.** The code was
  right (redaction runs before the idempotency key); nothing proved it. Added: `redactSecrets`
  determinism and idempotence (`hooks-redact.test.ts`), and a SQLite-backed route test posting
  a secret-bearing body, its redelivery, and the stored redacted payload itself — one row,
  bytes unchanged (`hooks-routes.test.ts`). Mutation "key computed over the unredacted body"
  is killed by the new test only.
- [x] **WP-IN9 — "every row attributed to exactly one agent" was proven for one fixture.**
  The P0 reconciliation suite now asserts it over the whole registry: no NULL or dangling
  `agent_id`, the agent belongs to the row's session, a message's five bucket rows never
  split across agents, and subagent-attributed rows exist (non-vacuous). Mutation
  `agentId ?? sessionId → ?? null` in `db/token-usage.ts` killed by the new test only.
- [x] **WP-X8 — no end-to-end smoke from the installed command to `events_raw`.** New
  `hooks-end-to-end.test.ts` reads method, URL, content type, delivery-id header and token
  variable out of the generated command string (curl is not run: no subprocess in tests),
  replays it with `fetch` against the real server on loopback over the SQLite store, for every
  registered event; a no-token request is refused; two firings with identical stdin and
  different delivery ids store two rows. Mutations killed: installer endpoint path, content
  type, and the delivery-id header name (the last was invisible until the two-firings case was
  added). The real-session confirmation half remains the owner's.
- [x] **WP-IN8, parser-gate #10 — "CC-version detection for provenance" was never built.**
  Only the branch-on-shape half existed; `parser-spec.md` counted #10 green on that. Added
  `ParsedSession.claudeCodeVersions` in `packages/core` (sorted distinct per-record `version`
  strings across main, subagent and sidecar files; optional on the type, always present on the
  output, like `outcomes`); parsing still never branches on it. Three tests (two fixtures, a
  session spanning an upgrade with duplicates and non-string values, a version-less session);
  core 338 → 341 at 100%. **Not persisted** — no reader needs it; a column would be a
  migration and a UI question, left until one asks.
- [x] **WP-U1 — "resumable" was never built.** The stream wrote a `retry:` hint and nothing
  else; frames published during a reconnect were lost (recorded in `api.md` and ADR CD-5 as a
  gap, never on this board). `RealtimeHub` now keeps the last 256 frames (`replayCapacity`,
  0 disables) and `/api/stream` replays every buffered frame after the request's
  `Last-Event-ID` — which `EventSource` sends by itself on reconnect, so the SPA needed no
  change — before live fan-out and before `: connected`, in one synchronous step. A header
  that is not a plain decimal id is ignored. Found and fixed while writing it: the replay
  writes through the route's `write`, which can reap the stream, and `close` read
  `unsubscribe` and `heartbeat` from their temporal dead zone — both hoisted, a writer that
  throws during replay is dropped and counted, and a stream reaped by its own replay is
  unsubscribed at once (tested with a 1-byte backlog bound). A guard meant to skip ids "from
  an earlier process" survived mutation because it was dead code; removed, and the real
  restart limit written down instead (an old id inside the new process's range cannot be
  recognised). Nine tests; mutations killed: replay off-by-one, buffer never filled, the
  reaped-during-replay check. Web comments that said "no replay buffer" amended.
- [x] **Stale docs:** `api.md` credited `WP-IN2` with a `readSince()` that was never built;
  the WP-D1 row cited `types/rows.ts` (now `enums.ts`).

**Open decisions from the audit (Ivan)** — found, verified here, deliberately not built. Each is a
one-word answer; the recommended default is first.

> **Decisions recorded 2026-09-30** (Ivan, in chat: "all (a)" — every recommended default
> accepted). Dispatched the same day in three disjoint lanes: D11 (web, `apps/web`), D14
> (fixtures, `packages/test-fixtures`), D12/D13/D15–D19 (docs: `development-plan.md`,
> `RELEASE.md`, `docs/site`). D15's throwaway PR is opened only on Ivan's separate go-ahead.

- [x] **D11 — Q5 has no dashboard reader.** `GET /api/changes` closed WP-U11 on the server, but
  nothing in `apps/web/src` calls it, while the Phase-4 exit gate asks the *views* to answer
  the five questions — the "true of the server, false of the dashboard" pattern this board
  already caught twice. **(a)** a minimal "changed since" list on the Sessions view, text
  only, like D4 (one agent lane, ~1 day) · (b) amend the gate to "answerable through the
  documented API" and say so in `RELEASE.md` §6.
  - **Done 2026-09-30 (a):** `ChangesPanel` on the Sessions view reads `/api/changes`; web tests 862 → 913, 100% coverage.
- [x] **D12 — WP-U7 "D3 force+tree, live".** The tree is a hand-rolled layered SVG (no
  force graph) and does not subscribe to SSE (`SessionsView.tsx:37`, "an open owner
  decision" never raised here). **(a)** amend the WP: layered tree stays, "live" means the
  refresh control that exists · (b) subscribe the tree to `session-ingested` /
  `agent-status-changed` and refetch the selected tree (small) · (c) build the force layout
  (large).
  - **Done 2026-09-30 (a):** WP-U7 amended in the plan and `dashboard.md`.
- [x] **D13 — WP-C6 "staleness-fails-CI" cannot mean what it says.** The golden fixtures are
  synthetic and use `synthetic-model-a/b`, which the seed deliberately does not price (the P0
  harness adds its own rows), so a literal "every corpus model+bucket has a seeded row" test
  would be red today, or circular if the fixtures borrowed seeded ids. What actually stopped
  the 52/60 and 27/61 stale-seed outages was the runtime `PricingError` halt plus a real-corpus
  boot. **(a)** amend C6 to "unknown model halts ingest loudly (runtime) + a real-corpus boot
  in the release checklist", adding that boot line to `RELEASE.md` · (b) keep C6 open.
  - **Done 2026-09-30 (a):** WP-C6 amended; `RELEASE.md` §6 [HUMAN] pre-tag real-corpus boot box (shared with D17).
- [x] **D14 — WP-X1 "≥3 real sessions, redacted, manifested, all four pathologies".** All eight
  fixtures are synthetic by design (`fixtures/types.ts:6-8`); crashed-no-Stop and
  two-concurrent-instances are not represented; there is no pathology manifest. **(a)** accept
  synthetic fixtures as the CI corpus (the real corpus stays local, as LABEL-ME's already
  does) and add the two missing pathologies synthetically (agent lane) · (b) promote redacted
  real sessions (needs your corpus and a redaction pass).
  - **Done 2026-09-30 (a):** `crashed-no-stop` + `concurrent-instance-a/-b` fixtures and `PATHOLOGY_MANIFEST`; synthetic hierarchy corpus 14/14 edges; WP-X1 amended.
- [x] **D15 — WP-X5 "a PR dropping below the threshold is blocked (demonstrated)".** Never
  demonstrated. **(a)** one throwaway PR lowering coverage, red `ci` run recorded, PR closed
  (needs your go-ahead to open it) · (b) accept the gate's configuration as the evidence.
  - **Decided 2026-09-30 (a), not yet run:** docs record it as pending; the throwaway PR waits for Ivan's go-ahead.
  - **Done 2026-10-29 (a):** PR #2 red at the coverage-threshold step (run 40945826253), merge state `BLOCKED`, closed unmerged, branch deleted — [`d15-coverage-gate-demo.md`](docs/measurement/d15-coverage-gate-demo.md) (lane L9).
- [x] **D16 — WP-X10 "WORKLOG presence check".** None exists; WORKLOG is a git-excluded local
  file. **(a)** drop the clause — a tracked check for an untracked file cannot run in CI ·
  (b) a local-only warning script.
  - **Done 2026-09-30 (a):** clause dropped from WP-X10 with its reason.
- [x] **D17 — WP-C1 "refresh cadence".** No cadence is defined; the seed has been refreshed
  three times by outage (migrations 18-20). **(a)** a `RELEASE.md` line: re-read the pricing
  page and boot the real corpus before every tag · (b) a dated calendar cadence.
  - **Done 2026-09-30 (a):** `RELEASE.md` §6 pre-tag pricing re-read; WP-C1 amended.
- [x] **D18 — WP-C2 "PricingProvider port".** No port interface; `loadPricing` is a plain
  function and the dated resolver is met. **(a)** accept as met in substance · (b) add the
  interface (trivial, but an interface with one implementation and no second caller).
  - **Done 2026-09-30 (a):** WP-C2 accepted as met in substance; plan, `cost-model.md`, ADR CD-6 amended.
- [x] **D19 — `token_usage.is_compaction_baseline` is written as 0 and read by nothing.**
  Repricing happens at analysis time (`docs/site/architecture/hooks.md`), so the column is
  dead. **(a)** keep it, documented as reserved · (b) drop it in a migration.
  - **Done 2026-09-30 (a):** documented as reserved across `data-model.md`, `cost-model.md` and five other site pages.

> **Decisions recorded 2026-10-01** (Ivan, in chat — the recommended default on each of the
> four open owner items from the 2026-09-26 WORKLOG). Agent lanes dispatched the same day.

- [x] **E1 — oversize main transcript served as complete** (151 MiB > 64 MiB cap). **Decided:**
  keep the cap; add a `partial` flag with its reason, carried through the DTOs and shown in the
  views; aggregates say they include N partial sessions (lower bound).
- [x] **E2 — `/api/health` dark for ~40 s during the boot replay.** **Decided:** health listens
  at once and reports `replaying` until the replay ends.
- [x] **E3 — quarantined and nonexistent sessions both 404.** **Decided:** a quarantined session
  gets a distinct response carrying a machine-readable `quarantined` code and its reason;
  nonexistent stays 404.
- [x] **E4 — NN1/NN2 usage silently dropped.** **Decided:** count and show — an empty/partial
  `cache_creation` object falls back to the flat `cache_creation_input_tokens`; records without
  `message.id` are counted per session and surfaced; nothing is quarantined.
  - **Done 2026-10-01 (E1–E4):** migration 21 (`partial_reason`, `partial_skipped_bytes`,
    `usage_records_dropped`); partial/dropped fields on every per-session DTO, cost summary and
    cost analysis; 409 `quarantined`/`ingest-failing` via `watcher.rejectionOf`; chunked boot
    replay (25 sessions/pass) with health `replaying`; parser-spec §5.2 amended.
  - **Open (owner):** NN2 remainder → 5m (lower bound if 1h)? Should an `unreadable` main
    transcript also mark a session partial? An oversize main with no subagents creates no
    session row (invisible, not partial). Partial counts on DAG/changes aggregates, and on
    `/api/cost/delegation-savings` (API-2, 2026-10-10: the aggregate carries no
    `partialSessions`/`usageRecordsDropped`, so a partial session's savings are a lower bound
    the payload cannot say)? Replay cap 25 — constant or env var?
- [x] **RR2 — second web review pass** (the 2026-09-26 RR coverage gap). Done 2026-10-01: four
  defects fixed test-first (LiveView refetch race, week tile unmeasured $0.00, aggregate savings
  floor note, infinite delta double banner); the two carried candidates refuted.

> **Hooks/scripts audit 2026-10-22** (Wave 3 defect lane; read-only audit, findings verified
> against the code). Fixes in `scripts/check-no-spawner.mjs` and `hooks/install.mjs`; the
> red-first tests live in `apps/server/test/` (apps lane).

- [x] **AU-1 / AU-2 / AU-4 / AU-5 / AU-6 — gate and installer holes.** The spawner gate now
  catches `process.execve` (dot and bracket form), npm-aliased forbidden / HTTP-client
  dependencies (`aliasedPackageName`), the Worker `eval` option, backtick `data:` and
  concatenated dynamic imports, and whitespace before `(` in the spawn/fork/eval call rules.
  The installer recognises itself when run through a symlinked path (`isMainModule`, the same
  fix the three gate scripts already carry).
  - **Done 2026-10-22:** nine cases in `scripts-gates.test.ts` / `hooks-installer.test.ts`;
    six fail against the pre-fix scripts (the three AU-6 guard cases pass on the old URL
    compare too), all nine pass after. Server 121 files / 1789 tests, 100% × 4; workspace
    180 / 3458; `gate:spawner` OK on the real tree.
- [x] **AU-3 — `PRUNE_DIRS` (`dist`, `coverage`, `node_modules`) are pruned silently at any
  depth** in the spawner gate's walkers and census, so a source file under e.g.
  `apps/server/src/dist/` is never scanned and never reported as skipped.
  - **Done 2026-10-22:** `isPrunedAt` prunes only next to a `package.json` (or at the scan
    root) in all three walkers; real-tree output unchanged (333 files, 6 manifests, 0
    offenders). Four cases in `scripts-gates.test.ts`, three red against the old gate.
- [x] **AU nits (recorded, not defects on their own):** ~~the licence gate trusts the whole
  `@agenthropic/*` scope by name~~ (fixed 2026-10-23: skipped only when every path lies outside
  `node_modules`; real-tree output unchanged, 407 / 429; one red-proven case); ~~the installer's backup `copyFileSync` has no
  `COPYFILE_EXCL`~~ (fixed 2026-10-22: `COPYFILE_EXCL` + `-1`..`-99` suffix, two red-proven
  cases); ~~a hand-formatted `settings.json` is reformatted (with a backup) on the
  first re-install~~ (fixed 2026-10-27: install decides `unchanged` on meaning, as L-3 does for
  `--remove`; one red-proven case + a guard-rail).
- [x] **Packages / API audit 2026-10-22 (read-only, handed to the apps lane):** closed
  2026-10-27 — every finding is fixed or decided (C-5: no change). The only open act is the
  C-2 real-browser repro behind `tailscale serve`, which is Ivan's, not an agent task.
  - **Done 2026-10-22:** C-4 (cache-write pair, `usage/dedupe.ts`), C-6 (self-parent guard,
    `parse-session.ts`), S-2 (`julianday()` merges, `db/instant-order.ts`), C-1 (case-insensitive
    scheme) — red-proven tests; P0 independent reader aligned (NN2 + C-4). S-1: docs over-claims
    fixed + a limitation test; the gap itself needs an **owner decision** (additive `ingest_seq`
    cursor via migration + `after=`/`cursor` — recommended; or an ingest-time basis; or docs only).
    Workspace 184 files / 3487 tests, all gates green. S-1 (medium)
  `/api/changes` `until` is an event-time high-water mark, so a late-ingested older session is
  skipped by chained `since=until` callers · S-2 (low) text `MIN`/`MAX` on legacy
  offset-spelled timestamps · C-1 (low) case-sensitive `Bearer` · C-4 per-bucket 5m/1h max can
  double-count cache writes on mixed partial shapes · C-6 no self-parent guard on edges.
  **Owner decisions:** C-2 Origin check built from the socket `localPort` may 403 behind a
  remapped tunnel / `tailscale serve` (needs a real-browser repro) · C-3 `transcriptTimespan`
  uses file order, not min/max · C-5 an equal-output model tie rejects the session.
  - **Decided 2026-10-23 (Ivan, in chat — the recommended default on each):** S-1 additive
    `ingest_seq` cursor · C-2 opt-in `DASHBOARD_ALLOWED_ORIGINS` allowlist (empty = today's
    behaviour) · C-3 min/max by instant + parser-spec · C-5 keep the loud `UsageConflictError`
    (a streaming tie cannot occur; a tie means a corrupt substrate) — no code change.
  - **Done 2026-10-23 (C-3):** `transcriptTimespan` takes min/max by instant (48 of 3777 real
    transcripts out of order); an unparsable timestamp anywhere is a `SubstrateError`;
    parser-spec §6.4; 5 red-proven cases.
  - **Done 2026-10-23 (C-2):** `DASHBOARD_ALLOWED_ORIGINS` — exact extra origins for the
    `/api/stream` same-origin check, validated at startup (exact `http`/`https` origin, no `*` /
    `null`), empty = unchanged; documented in `configuration.md` and `remote-access.md`. The
    real-browser repro behind `tailscale serve` is still Ivan's to run.
  - **Done 2026-10-23 (S-1):** migration 22 `sessions-ingest-seq` (`ingest_seq` column +
    `ingest_clock` + triggers on sessions/agents/token_usage/edges that fire only on a material
    change; backfill = rowid). `/api/changes` serves `ingestCursor` always and `lateIngested`
    with `after=`; event-time window and invariants unchanged; P0 double replay still
    byte-identical; documented in `usage/api.md`.

#### Post-1.0 / v2.0 · Alerting core _(off the v1.0 critical path — best-path §6.1; **entered only via KC-5**: 14 consecutive days of real daily v1.0 use + ≥3 friction-log entries wanting alerts — roadmap §6. If that evidence never materializes, v2.0 never starts, and that is a success of the roadmap, not a failure.)_
- [x] **WP-A2** alert/webhook schema · **A3** secret `token_ref` resolver · **A4** no-SSRF
  webhook dispatcher · **A5** rules engine (cost/stuck/error) · **A6** Telegram sink · **A7**
  delivery log + retry/backoff + dedupe. _Done 2026-10-24 (owner override, ahead of KC-5):
  migration 23 `alerts-core`; `apps/server/src/db/alerts.ts` (store) and
  `apps/server/src/alerts/` (`token-ref`, `format-telegram`, `telegram-sink`, `rules-engine`,
  `dispatcher`, `load-config`, `index` = `startAlerting`); wired in `start()` behind
  `DASHBOARD_ALERTS_CONFIG`. Documented in `usage/telegram.md`, `usage/configuration.md`,
  `architecture/data-model.md`._
- [x] **WP-A10** SSRF/secret-leak negative corpus — _done 2026-10-24:
  `alerts-ssrf-secret-corpus.test.ts` (no payload-URL dial-out, token never in
  SQLite/logs/errors, static scan of `src/alerts/**`)._
- ~~**WP-A8** operator alerts API · **A9** alerts UI~~ — **CUT per best-path §6.2** (near-zero
  value for a single operator). **A10 kept** (SSRF/secret-leak negative corpus).
  _(WP-X9 release checklist moved to the Phase-4 tail — roadmap §5.)_
- **Implementation decisions (2026-10-24, owner override above; defaults chosen by the
  orchestrator, Ivan may reverse any):**
  - **AD-1 Off by default.** Alerting runs only when `DASHBOARD_ALERTS_CONFIG` names a
    config file. Unset → no engine, no dispatcher, no outbound dial (v1.0 behaviour).
  - **AD-2 Config is a file, not CRUD** (A8/A9 stay cut). One JSON file, TypeBox-validated
    at startup; invalid → startup fails loud. It holds targets + rules and **never a
    secret** — only `tokenRef` names. On boot it is synced into `webhook_targets` /
    `alert_rules` (upsert by id; a rule/target removed from the file is disabled, never
    deleted, so `alert_events` FKs survive).
  - **AD-3 `tokenRef` grammar:** `env:NAME` (read from the process environment, i.e.
    launchd) or `file:/absolute/path` (regular file, owned by the server's uid, mode with
    **no group/other bits** — anything looser is rejected, CD-10). Resolved at dispatch
    time, held only in memory, never logged, never in SQLite/SSE/an error message.
  - **AD-4 Targets:** `telegram` only (`{ id, kind, tokenRef, chatId }`). The endpoint host
    is the constant `https://api.telegram.org`; no URL is ever configurable or read from
    data. Because the bot token sits in the Telegram URL path, the URL itself is a secret
    and is never logged; errors carry status codes, not URLs.
  - **AD-5 Rules (exactly three kinds):** `cost_threshold { thresholdUsd }` — a session's
    priced cost reaches **≥** the limit (fires exactly at the limit); `stuck_agent` — an
    agent the watchdog moved to `unknown`; `error` — an agent whose status is `error`.
    Evaluated over the projection only, after each ingest tick.
  - **AD-6 Dedupe/throttle:** `dedupe_key = <ruleId>:<subjectId>` with a UNIQUE index — a
    condition fires once per subject, ever. Per-target throttle: at most
    `maxPerMinute` (default 10) sends; excess stays `pending` until the window frees.
  - **AD-7 Delivery:** `webhook_deliveries` state machine `pending → sent | failed`;
    exponential backoff 30 s × 2^n, max 5 attempts, then `failed`. 4xx other than 429 is
    terminal. No retry loop tighter than the poll tick.
  - **AD-8 Arming (added during build):** each rule carries `armed_at` — set on insert and
    reset only on a disabled → enabled transition (an edit of kind/threshold/target keeps
    it). The engine considers only sessions/agents active at or after it, so turning a rule
    on never floods the chat with history. Re-enabling a *target* does not re-arm its rules.
    Per pass, a rule records at most `MAX_EVENTS_PER_RULE_PER_PASS` new events; the rest
    drain on later ticks.
- **Exit gate:** one real condition → exactly one throttled notification · SSRF test proves
  no payload-URL dial-out · secret never in SQLite/SSE/logs · alerts modules >90% covered ·
  `RELEASE.md` enumerates every CD-7 gate + CD-9 check + a restore.

---

### Standing constraints _(apply to every lane — see the plan §8 Global DoD)_
- [ ] Loopback-only bind · mandatory-token-or-fail-startup · SSE same-origin · **no
  subprocess spawner** · no SSRF · secrets never in SQLite/SSE/logs.
- [ ] Ground-truth tokens **read, never inferred**; every dollar = tokens × dated price.
- [ ] No all-rights-reserved code copied (clean-room cast/disler/nirdiamant; attribute
  simple10/hoangsonww) — CI provenance scan enforces it.
- [ ] Coverage stays at **100%** on all four axes in all five packages — raised from the
  CD-7 floor of >90% on 2026-07-30 and pinned in every `vitest.config.ts`. Since
  **2026-08-25** it is **merge-blocking for a contributor and CI-failing for the owner**:
  `main` requires the `ci` check, but `enforce_admins` is off by design, because one
  maintainer working by direct push would otherwise be locked out of their own repository.
  (Earlier revisions of this line said ">90%, merge-blocking from Phase 1", and then
  "CI-failing, not merge-blocking, that rule is still unset" — the first was wrong on both
  halves, the second was right until the rule existed.) · `WORKLOG.md` entry per
  meaningful WP (written by the orchestrator) · AI-harness files stay git-excluded ·
  no commits without an explicit ask.

---
_Plan of record: [`docs/analysis/development-plan.md`](docs/analysis/development-plan.md)
(as amended by [`best-path-decision.md`](docs/analysis/best-path-decision.md) §6) ·
schedule of record: [`roadmap-v1-v2-2026-07-06.md`](docs/analysis/roadmap-v1-v2-2026-07-06.md)
(KC-0…KC-5 · analysis freeze §8) ·
decisions: [`concept-analysis-v2.md`](docs/analysis/concept-analysis-v2.md) ·
entry point: [`PROJECT-STATE-2026-07-06.md`](docs/analysis/PROJECT-STATE-2026-07-06.md) ·
completed: [`DONE.md`](DONE.md)._
