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
