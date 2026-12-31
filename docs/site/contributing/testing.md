# Testing & quality

This page is the QA reference for agenthropic: how the **golden real-session fixture
corpus** is captured, promoted, and labeled with ground truth; the **three P0
release-blocker tests** that must be green before Phase 3 is considered done; the
**12-scenario negative-test catalogue**; and the **coverage gate** — specified at >90%,
shipped at 100 — that is live from Phase 1, not a hardening pass bolted on at the
end. The key takeaway up front: this project treats test infrastructure as a first-class,
phase-spanning engineering problem, not overhead — "you cannot unit-test 'the
dashboard'; the four real units are ingest correctness, tree correctness, cost
correctness, live-flow correctness, each with a distinct harness. The golden
real-session fixture corpus is the #1 QA investment — without it, >90% coverage is
high-coverage tests of synthetic happy-paths (**false safety**)" (concept-analysis-v2
§4.3). Everything below traces to
[`development-plan.md`](../../analysis/development-plan.md) Track X (`WP-X1`…`WP-X5`)
and the quantified acceptance criteria in
[`concept-analysis-v2.md`](../../analysis/concept-analysis-v2.md) §6.

> **Update — 2026-08 (as built).** This page was written before a single test existed, so
> the sections below still speak in the future tense about gates that have since been
> built, superseded by something stricter, or blocked on a human act that has not
> happened. This note is the verified state of the suite as of **2026-08-15**, measured by
> running `pnpm -r --workspace-concurrency=1 run test` on a clean tree and reading the
> per-package `coverage/coverage-summary.json` it writes — with the merge-gating bullet
> re-verified on **2026-08-25**, the day `main` became branch-protected. Where a section below
> disagrees with this note, this note is the current truth and the section is the historical
> intent.
>
> - **The three P0 release-blocker tests are green.** They live in `apps/server/test/p0/` —
>   `p0-token-reconciliation.test.ts`, `p0-double-replay.test.ts`, `p0-dag-rebuild.test.ts`,
>   sharing a `harness.ts` (a fourth file beside them, `p0-five-daily-questions.test.ts`, is
>   the CD-10 five-daily-questions proof over real HTTP, not a reconciliation test). One
>   detail matters more than the pass/fail: the
>   token-reconciliation proof does **not** compare the parser against itself. It reads the
>   JSONL with an independent minimal reader written inside the test against the normative
>   rules of [`parser-spec.md`](../../analysis/parser-spec.md) §5.1–5.3, so a parser bug
>   cannot make its own proof pass. The double-replay proof compares two `VACUUM INTO`
>   snapshots with `Buffer.equals` under a fixed clock — byte-identical, not "equivalent" —
>   and then re-asserts the same claim a second, independent way against an ordered logical
>   dump of every table. The DAG-rebuild proof additionally demonstrates the
>   hooks-are-liveness-only rule: appending hook events leaves the DAG dump unchanged.
> - **All twelve negative-catalogue scenarios now have executable bodies, and they are
>   green.** They are split by nature rather than kept in one file: the pure parser and
>   cost facets (#3, #4, #8, #11, #12) live in
>   `packages/core/test/negative/negative-catalogue.core.test.ts`, and the HTTP,
>   persistence and security facets (#1, #2, #3-db, #4-http, #5, #6, #7, #8-halt, #9, #10)
>   live in `apps/server/test/negative/`. Three scenarios appear on both sides on purpose —
>   a malformed JSONL line and a malformed HTTP body are different failures of the same
>   catalogue entry. The security entries are asserted at the level where an oracle would
>   hide: byte-identical `401` bodies across four different wrong-token shapes (no token
>   echo, no length oracle) and a `403` on a foreign `Origin` **both with and without** a
>   valid token, so a probe cannot learn whether its token was good either. One half of
>   scenario #2, "normalized anomaly flagged", remains untestable as the catalogue words it
>   — there is no hook normalizer, because hooks are a secondary signal — and the test file
>   says so in place of quietly dropping the clause; the anomaly surfaces instead through
>   the `WP-IN12` watchdog as a visible `unknown` status.
> - **Totals as of 2026-09-18: 131 test files / 2428 tests, green, across five packages**
>   — `apps/server` 83/1255, `apps/web` 22/697, `packages/core` 14/253,
>   `packages/test-fixtures` 5/139, `packages/shared` 7/84. These counts move with every
>   commit; treat them as a dated measurement, not a constant. *(Re-measured 2026-09-23:
>   **140 test files / 2621 tests**, still green — `apps/server` 90/1358, `apps/web`
>   22/726, `packages/core` 16/314, `packages/test-fixtures` 5/139, `packages/shared`
>   7/84. Coverage still 100% on all four axes in every package. Re-measured 2026-09-26:
  **167 test files / 3060 tests**, still green — `apps/server` 115/1629, `apps/web` 23/860,
  `packages/core` 17/338, `packages/test-fixtures` 5/139, `packages/shared` 7/94; 100% on
  all four axes in every package. Re-measured 2026-10-08: **180 test files / 3398 tests**; 2026-10-10: **180 test files / 3438 tests**; 2026-10-22: **184 test files / 3487 tests**; 2026-10-23: **185 test files / 3519 tests**; 2026-10-24: **195 test files / 3736 tests**; 2026-10-28: **195 test files / 3747 tests**, still
  green — `apps/server` 121/1762, `apps/web` 27/1015, `packages/core` 18/351,
  `packages/test-fixtures` 6/167, `packages/shared` 8/103; 100% on all four axes in every
  package. Re-measured 2026-12-26: **315 test files / 6227 tests**, still green —
  `apps/server` 193/3075, `apps/web` 64/2015, `packages/core` 40/768,
  `packages/test-fixtures` 6/167, `packages/shared` 12/202; 100% on all four axes in every
  package. Re-measured 2026-12-29: **368 test files / 7382 tests**, still green —
  `apps/server` 211/3592, `apps/web` 89/2518, `packages/core` 43/849,
  `packages/test-fixtures` 6/168, `packages/shared` 19/255; 100% on all four axes in every
  package. Re-measured 2026-12-30: **380 test files / 7738 tests**, still green —
  `apps/server` 216/3737, `apps/web` 95/2714, `packages/core` 43/851,
  `packages/test-fixtures` 6/168, `packages/shared` 20/268; 100% on all four axes in every
  package. Re-measured 2026-12-31: **424 test files / 8538 tests**, still green —
  `apps/server` 227/3993, `apps/web` 117/3112, `packages/core` 50/966,
  `packages/test-fixtures` 6/168, `packages/shared` 24/299; 100% on all four axes in every
  package.)*
> - **The coverage gate is no longer ">90%" anywhere in the repo. It is 100.** All five
>   packages run `vitest run --coverage` and all five pin `lines`/`branches`/`functions`/
>   `statements` at `100`, and all five are currently at 100 on every one of those four
>   metrics. `packages/test-fixtures` is no longer excluded from the gate — that carve-out
>   was reversed on the reasoning that a defect in a fixture builder does not fail loudly,
>   it silently weakens every downstream test that consumes the fixture. §6.1 below is the
>   as-built account of why the number is 100 rather than 90 and what stops it from being
>   bought cheaply. **Honest note, kept from the previous revision:** until 2026-07-30
>   `apps/web` ran `vitest run` *without* `--coverage`, so its configured thresholds
>   silently never executed. That was found and fixed.
> - **§2's golden real-session corpus is not what shipped.** The three-tier
>   raw/redacted/manifested promotion of ≥3 captured real sessions was not built. What
>   exists is `packages/test-fixtures` with **eight** typed fixtures — `flat-tool-use`,
>   `nested-workflow`, `queue-operation`, `task-notification-recovery`, `depth-2-sync`,
>   `usage-dedup`, `legacy-bare-explore`, `agent-outcome-errors` — plus per-suite corpora written into temp
>   directories. Tests **never** touch the real `~/.claude/projects`: every corpus is built
>   under `mkdtempSync` with explicitly injected env. The package location that
>   §"What's undecided" called "a named leaning" is settled — it is `packages/test-fixtures`.
> - **§3's labeled ground truth is half-built, and the missing half cannot be built by an
>   agent.** The format, loader, scorer, report and gate runner all exist (§3.1). The
>   labels do not. `packages/test-fixtures/annotations/human/` is empty, and the five
>   `spike/corpus/sessions/<short>/LABEL-ME.md` trees are still unfilled — labeling is
>   Ivan's act, not an agent's. **Consequence, stated plainly: the ≥95% hierarchy
>   correctness gate in §2/§4 has never been scored.** The gate run reports
>   `SUBSTRATE UNAVAILABLE`, `Phase-3 exit clause: NOT MEASURED - no hand-labeled sessions`
>   and a **NOT CERTIFIED** verdict, and it passes as a test in that state, because an
>   unlabeled corpus is an honest state rather than a broken build. Every spike-derived
>   accuracy number in this corpus stays **PROVISIONAL** until that labeling happens. No
>   test result on this page should be read as satisfying that bar.
> - **Merge-blocking for a contributor, not for the repository owner — since 2026-08-25.**
>   `.github/workflows/ci.yml` runs the spawner gate, typecheck, lint, format check, the web
>   production build, the full suite with its coverage thresholds, and the license gate — in
>   that order, security first so a broken invariant fails in seconds. Until 2026-08-25 this
>   bullet read *"nothing here is physically merge-blocking yet"*, and it was true: `main` was
>   unprotected, so a red run withheld nothing. `main` is now branch-protected — the `ci`
>   check is required (lowercase `ci`, the job id in that workflow, **not** its `CI` display
>   name), and force-pushes to `main` and deletion of `main` are refused for everyone. One
>   exemption is deliberate and is stated wherever it applies: `enforce_admins` is off,
>   because this is a single-maintainer repository whose normal working mode is a direct push
>   to `main`, and turning it on would lock the sole maintainer out of their own repository.
>   **How to read the sections below:** where they say "merge-blocking", read
>   *"merge-blocking for anyone who is not the repository owner; CI-failing and loud, but
>   bypassable, for the owner."* Verify with
>   `gh api repos/IvanBBaev/agenthropic/branches/main/protection --jq '{contexts: .required_status_checks.contexts, enforce_admins: .enforce_admins.enabled}'`
>   → `{"contexts":["ci"],"enforce_admins":false}`; the full write-up is
>   [the standing correction](decisions/README.md#a-standing-correction-merge-blocking).

## 1. Four units, not "the dashboard"

The QA lens's starting move is refusing to treat "test the dashboard" as one problem.
It decomposes into four real units, each needing its own harness because each fails in
a structurally different way (concept-analysis-v2 §4.3):

| Unit | What it proves | Fails when |
|---|---|---|
| **Ingest correctness** | A hook event and a JSONL line for the same fact collapse into one `events_raw` row; nothing is lost or double-counted. | Dual-write dedup is wrong, or a crash mid-ingest drops data. |
| **Tree correctness** | The reconstructed subagent hierarchy in `orchestration_edges` matches reality. | A parent→child edge is missing, mis-attributed, or the tree is only "almost correct" — which the QA lens judges **worse than no graph** because it manufactures false trust (concept-analysis-v2 §4.3). |
| **Cost correctness** | Every displayed dollar traces to ground-truth tokens × a dated, versioned price, including across a compaction. | A stale price, a silent zero-cost default, or a `PreCompact` repricing bug. |
| **Live-flow correctness** | The realtime status board reflects reality without a permanent false "working" state. | A missing `SubagentStop` never resolves to a watchdog "unknown". |

On top of these four units, the project's consolidated test model layers a shape and a
priority scheme (concept-analysis-v2 §4.3):

- **A 5-layer pyramid** — Unit / Integration / Security / UI / Manual-real-session.
- **P0/P1/P2 priority tiering** — P0 is release-blocking; the three reconciliation tests
  in §4 below are the canonical P0 set.
- **A negative-test catalogue of 12 scenarios** — 10 inherited from an externally
  produced parallel report's own catalogue, plus two cases added because they are
  specific to this system (compaction-mid-session and `PreCompact` re-pricing) — see §5.

This is scoped as a project-wide, always-on workstream, not a phase: the implementation
plan names it `WS-Test` — "golden real-session fixtures corpus (happy + pathological:
deep nesting, missing Stop, mid-session compaction, two concurrent instances);
reconciliation/idempotency/compaction/security test suites; CI coverage gate at >90%,
blocking merges" — one of four cross-cutting workstreams that "run through every phase"
(implementation-plan.md §B.1), alongside security, docs, and ops.

## 2. The golden real-session fixture corpus

Synthetic fixtures cannot stand in for this corpus: a hand-written happy-path JSONL
transcript cannot prove the tree survives a crash it was never built to have, so the
corpus has to be captured from **real** Claude Code sessions, not authored. Capture and
permanent promotion are two different work packages in two different phases:

```
Phase 0 (throwaway spike)                Phase 1 (permanent corpus)
──────────────────────────               ──────────────────────────
WP-S1 paired-capture harness    ──────►  WP-X1 golden fixture corpus
 · ≥3 real sessions                       · promotes the Phase-0 capture
 · paired JSONL + hook log per            · three artifacts: raw, redacted,
   session                                  manifested
 · Ivan-labeled expected tree             · ≥3 real sessions; all four
   per session                              pathologies each represented
 · throwaway hook block                   · a "manifest self-test" — CI
   reverted after capture                   asserts pathology coverage from
                                             the manifest, not a comment
```

(development-plan §5, `WP-S1`, `WP-X1`.) `WP-X1` depends on `WP-S2`, `WP-S4`, and `WP-F1`
— the two Phase-0 probes that already exercise the corpus, plus the monorepo scaffold —
and is scheduled at **wave 6**, labeled there as "corpus promotion" (development-plan
§4, wave 6). It is not stood up in isolation: `WP-X1` runs alongside `WP-X5` (the
coverage gate config) and `WP-X7` (the docs-site build) in the same wave, all gated on
the Phase-0 `GO`/`CONDITIONAL-GO` verdict (`WP-S7`) that unblocks `WP-F1` in the first
place (development-plan §1, §4).

### The three tiers

`WP-X1`'s own Done-when names three artifacts, not one (development-plan §5, `WP-X1`):

- **raw** — the session exactly as captured by `WP-S1`'s paired harness: the JSONL
  transcript and the hook log side by side, unmodified.
- **redacted** — the same session with payload content scrubbed before it can live in a
  version-controlled repository, applying the payload-redaction policy that CD-10
  requires from Phase 1 (concept-analysis-v2 §3, CD-10). The exact redaction rule is
  still an open input; the retention TTL is not — the v1.0 numbers were signed on
  2026-09-08 (D3: `events` 90 days, backup files 30 days behind a floor of 7,
  `token_usage` never), closing concept-analysis-v2 §7, open question 6 — see [backup & restore](../operations/backup-restore.md).
- **manifested** — accompanied by a manifest that records, per session, which
  pathology(ies) it demonstrates, so a CI check can assert corpus completeness by
  reading the manifest rather than by trusting a code comment — the "manifest
  self-test" (development-plan §5, `WP-X1`).

### The four pathologies

Both `WP-S1`'s capture harness and `WP-X1`'s promoted corpus are required to represent
the same four pathological session shapes (development-plan §5, `WP-S1`;
concept-analysis-v2 §6):

| # | Pathology | Why it's in the corpus |
|---|---|---|
| 1 | **Crashed, no `Stop`** | Proves the missing-`SubagentStop` → watchdog "unknown" rule, and that a crash doesn't leave a permanent false "working" state. |
| 2 | **Deep nesting** | Stresses the DAG-rebuild-from-JSONL path against multi-level subagent-of-subagent chains, not just a flat parent→child pair. |
| 3 | **Mid-session `PreCompact`** | The one EXPANDED's own negative-test catalogue omitted — proves the tree and the cost baseline both survive a context compaction (concept-analysis-v2 §4.3, "its catalogue dropping the compaction case"). |
| 4 | **Two concurrent instances** | Proves `instance`/`host_id` correctly partitions two simultaneously running Claude Code sessions instead of merging their trees. |

The corpus size floor is **≥3 real sessions** (development-plan §5, `WP-S1`/`WP-X1`;
concept-analysis-v2 §6), and it doubles as the population the **≥95% hierarchy
correctness gate** is measured against in Phase 3 (concept-analysis-v2 §6) — see
[ingest & reconciliation](../architecture/ingest-reconciliation.md) §10 for that gate in
full.

> **Amended 2026-09-30 (owner decision D14(a)).** `WP-X1` no longer promises real
> sessions in the repository. The **CI corpus is synthetic**: the fixtures in
> `packages/test-fixtures/src/fixtures/` are invented ids, timestamps and prose, built
> to the parser contract, and nothing in them is copied from a real transcript. The real
> corpus stays on the owner's machine, as the LABEL-ME corpus already does, so the
> "raw" and "redacted" tiers above are not built and no redaction pass for fixtures is
> needed. What survives is the pathology requirement: all four shapes in the table are
> to be represented **synthetically**, with a pathology manifest and a self-test that
> reads it. Before this decision the fixtures covered deep nesting and mid-session
> compaction but not a crashed session with no `Stop` or two concurrent instances, and
> there was no manifest; the two missing fixtures and the manifest are being added in
> the same dispatch. The ≥95% hierarchy gate is unaffected — it is scored only against a
> human-labelled real corpus and refuses a synthetic one (§3.1).

## 2.1 As built: the opt-in real-corpus contract suite (R17, 2026-11-14)

QA-2 asked for two things: an opt-in suite that runs the contracts against the owner's real
`~/.claude/projects`, and two or three redacted golden fixtures committed from it. The second
half is superseded by D14(a) above. No real or redacted session goes into the repository, so
only the opt-in suite was built.

```
AGENTHROPIC_REAL_CORPUS=~/.claude/projects pnpm test:real
```

`AGENTHROPIC_REAL_CORPUS` is a list of corpus roots joined by the platform path delimiter, so
the five spike captures under `spike/corpus/sessions/` can run as one corpus. The suite lives
in `apps/server/test/real-corpus/`. Its `.contract.ts` suffix keeps it outside the default
`*.test.ts` glob, so `pnpm test` and CI never see it, and it throws instead of skipping when
the variable is missing. It
ingests every root through the production `runCorpusIngest` into a throwaway database and
asserts:

| Contract | How |
|---|---|
| 0 failed sessions | Every failure is reported by session id and class (`SubstrateError`, `UsageConflictError`, ...), never by content |
| P0-1 exact, per message and bucket | Each transcript the ingest reads passes through a tapping `CorpusFs`, and an independent reader (`test/p0/raw-usage.ts`, the same one the synthetic P0-1 uses) reads exactly those bytes. A live corpus that grows during a multi-minute ingest therefore cannot make the two sides disagree. Every `token_usage` cell must equal the reader's value, and every message the reader saw must be stored. |
| Attribution | Every usage row's `agent_id` is a transcript that carried the message |
| 0 anchorable orphans | Every subagent has a parent and an `orchestration_edges` row in its session (parser-spec: a parent is never fabricated). The one exception is a parentless subagent that is **provably unanchorable**: an independent read of the raw bytes (`test/real-corpus/unanchorable-orphan.ts`) shows that no join path of parser-spec §4.1 has anything to join on. These orphans are counted and printed by id. Any other orphan fails (parser-spec §4.1, amendment 2026-11-19). |
| Census ratchet | With `AGENTHROPIC_REAL_CORPUS_CENSUS=<file>`, the share of subagents with an edge may not fall below the stored run. The absolute edge count is compared only when the corpus did not shrink, because Claude Code prunes old sessions. A green run rewrites the file. |

The run prints one JSON block of counts: sessions, transcripts, usage messages, cross-session
collisions (M-12), skipped files by reason, unpriced tokens and edges by source. It keeps no
content. It is a release-time check on the owner's machine (`RELEASE.md`
§3), not a CI gate.

## 3. Labeled ground truth: `expected/*.json` and the typed loader

A corpus of real sessions is only useful to CI if there is a machine-checkable answer
key. `WP-X2` — **labeled ground-truth annotations + typed fixture loader** — is that
answer key: "every session has an `expected/*.json`; a test fails if any lacks one"
(development-plan §5, `WP-X2`). Two things make this more than a convention:

- **Coverage is enforced, not requested.** The loader itself fails a session that has no
  matching `expected/*.json`, so a new corpus session cannot silently ship unlabeled and
  invisible to the P0 and negative-catalogue suites that consume it.
- **The loader is typed.** `WP-X2` is scheduled directly after `WP-X1` and depends on
  `WP-D1` (the shared storage-port row types), at **wave 7**, where development-plan
  labels it "labeled fixtures" (development-plan §4, wave 7; §5, `WP-X2`) — the expected
  trees are consumed as typed fixtures against the same row-shape contracts the
  production projection code uses, not as untyped JSON blobs a test has to hand-parse.

Everything downstream — the three P0 tests (§4), the negative catalogue (§5), and the
≥95% hierarchy gate (§2) — is scored against these `expected/*.json` files, which is why
`WP-X2` sits on the critical dependency edge into both `WP-X3` and `WP-X4`
(development-plan §5).

## 3.1 As built: the annotation corpus, the Wilson floor, and a gate that refuses to sign

What shipped is not `expected/*.json` but something with the same job and a stricter
posture about its own authority. The ground truth lives in
`packages/test-fixtures/annotations/`, in a hand-writable markdown format that is
diffable and needs no tooling to author: a `## meta` block declaring the session,
`provenance`, `substrate`, `labeled-by` and `labeled-on`, then a `## edges` block of one
line per subagent — `<child hex> <- ROOT | ORPHAN | UNKNOWN | <parent hex>`, with an
optional trailing comment. Everything outside those two blocks is prose the loader
ignores, so a labeler can leave notes to themselves in the file. The loader, validator,
scorer, report renderer and read-only filesystem adapters are in
`packages/test-fixtures/src/annotations/`; the runner that wires the real parser to them
is `packages/core/test/hierarchy-gate.test.ts`.

Three design choices in that tooling are the point of it, and each exists to stop a
number from meaning less than it appears to.

**The score is a Wilson lower confidence bound, not a ratio.** A naive percentage is
silent about sample size — 3/3 and 300/300 both read "100%", and only one of them is
evidence. `wilsonLowerBound()` computes the one-sided 95% lower bound instead, which
returns 0 when there are no observations at all: no data, no confidence. The direct
consequence is a hard floor on the sample. Solving `n / (n + z²) ≥ 0.95` gives
`n ≥ 0.95 · 1.6449² / 0.05 = 51.4`, so **52 labeled agents is the minimum at which even a
flawless run can clear the bar**, and roughly 90 are needed to survive a single error.
`minimumClaimsForThreshold()` computes that floor and `certifyExitGate()` refuses to
certify below it no matter how good the raw percentage looks. The two prepared templates
— `b24be30c` (42 agents, dual on-disk layout, deepest observed nesting) and `f28af3fd`
(18 agents, an independent depth-2 population, 5 compactions) — total 60, chosen to clear
52 with a little headroom while covering structurally distinct ground. Labeling only one
of them leaves the sample below the floor, and the gate says so.

**Provenance is enforced structurally, not by convention.** `annotations/synthetic/`
holds eight annotations, one per fixture, that state the hierarchy each fixture was
*built* to have. They are genuinely useful — they prove the loader, the scorer, the
report and every join path work end to end, and they regression-guard the depth-2 case —
but they were written by the same side as the parser, so agreement with them proves
internal consistency and nothing else. Every annotation must therefore declare
`provenance: human` or `provenance: synthetic-by-construction`; `scoreCorpus()` throws if
a corpus mixes the two, so a blended figure cannot be produced by accident;
`certifyExitGate()` hard-refuses any non-`human` corpus and prints the reason; and the
report prints an `ADMISSIBILITY` banner above the numbers so no reader can quote the
figure without also reading what it is made of.

**Abstention is a first-class answer.** `UNKNOWN` is not scored as a miss and not scored
as agreement — it is excluded from the accuracy fraction and reported in its own bucket,
because a guess that turns out wrong is strictly worse than an abstention when the exit
gate would be signed against it. `ORPHAN`, by contrast, is a positive claim ("there is no
parent to find here, and a parser that invents one is wrong") and is scored. To stop
abstention from becoming a way to launder a number, the report prints label coverage and
a worst-case figure — every abstention assumed wrong — next to the headline, so an
under-labeled corpus cannot masquerade as a passing one.

**What the gate reports today.** `annotations/human/` is empty. Running
`pnpm --filter @agenthropic/core exec vitest run test/hierarchy-gate.test.ts` therefore
prints `SUBSTRATE UNAVAILABLE - not measured` for each missing substrate and
`Phase-3 exit clause: NOT MEASURED - no hand-labeled sessions`, points at
`packages/test-fixtures/annotations/README.md`, and returns **NOT CERTIFIED**. The test
itself passes in that state, and the code says why in a comment at the branch: *nothing
to certify on this machine — do not manufacture a verdict*. This is the distinction the
whole subsystem is built around. A build that fails because a human has not done a manual
task teaches a team to route around the check; a build that green-washes an unmeasured
gate is worse. Passing while loudly reporting `n = 0` and refusing to certify is the only
option that is both honest about the state and honest about the number.

Until those templates come back filled in, **every hierarchy-accuracy figure anywhere in
this corpus is PROVISIONAL** and the Phase-3 exit clause is unmet — not failed, unmeasured.

## 4. The three P0 release-blocker tests

Three tests are named **release-blockers**: they must be green **and merge-blocking**
in CI before Phase 3 — projection, the DAG moat, reconciliation, cost — can be
considered done, and no other feature work substitutes for them
(development-plan §3, Phase 3 exit gate; concept-analysis-v2 §4.3). *(As built: green, and
merge-blocking since 2026-08-25 for anyone who is not the repository owner — read
"merge-blocking" here per the note at the top of this page.)* The QA
lens calls the third one "the make-or-break test both externals omit"
(concept-analysis-v2 §4.3):

| # | Test | Proves |
|---|---|---|
| 1 | **Σ `token_usage` == JSONL exact**, per session | The ground-truth-tokens invariant holds in the *projected* data, not just the raw log — zero drift, no silent rounding, no double count. |
| 2 | **Double-replay → byte-identical DB state** | Replay-on-startup is deterministic and safe to run on every process start, not just theoretically pure. |
| 3 | **DAG-rebuild from JSONL alone**, after a simulated outage | The persisted `orchestration_edges` tree survives the exact failure mode it exists to survive. |

(concept-analysis-v2 §4.3, §6; development-plan §5, `WP-X3`: "Three P0 reconciliation
release-blocker tests. Σ`token_usage`==JSONL exact; double-replay byte-identical;
DAG-rebuild-from-JSONL-alone.") Ownership is split across two work packages by design:
`WP-X3` (QA/fixture track, deps `X2, IN10, IN7, D1`) owns the test bodies run against the
golden corpus from §2–3; `WP-IN13` (deps `IN10, IN9, X1`) wires them into CI as
"Reconciliation / idempotency / DAG-rebuild suite (P0 blockers). All three P0 tests green
in CI and blocking" (development-plan §5, `WP-IN13`). Both land at **wave 16**, alongside
the operator alerts endpoints — the last thing on the moat's own critical sub-chain
before release (development-plan §4, wave 16 and the "moat spine" note).

Two adjacent, non-P0 bars sharpen what "passing" is allowed to mean, and both are scored
against the same corpus:

- **Hierarchy correctness ≥95%**, not 100% — the QA lens judges 100% untestable on messy
  real sessions, and explicitly **holds stop-the-release authority** on this bar:
  "an 'almost-correct hierarchy' manufactures false trust and is worse than no graph"
  (concept-analysis-v2 §4.3).
- **A missing `SubagentStop` must resolve to an explicit "unknown" state** within the
  watchdog window, never a permanent "working" (concept-analysis-v2 §6; `WP-IN12`).

The full mechanics of *why* these three tests are structured this way — the
`events_raw` substrate, idempotency keys, replay-on-startup, and the contingent outbox —
are the architecture-level deep dive on
[ingest & reconciliation](../architecture/ingest-reconciliation.md) §10; this page is
the QA-process view: who owns the test body, what corpus it runs against, and where it
sits in the release gate.

## 5. The 12-scenario negative-test catalogue

`WP-X4` — **expanded negative-test catalogue (12 scenarios)** — requires that "each maps
to a CD/acceptance criterion" (development-plan §5, `WP-X4`). Its composition is
explicit in the consolidated test model (concept-analysis-v2 §4.3):

- **10 scenarios** carried over from an externally produced parallel report's own
  negative-test catalogue (referenced in concept-analysis-v2 as "EXPANDED" — one of the
  two externally produced parallel reports folded into this analysis; concept-analysis-v2,
  opening summary). These ten are now **recovered verbatim in §5.1** from the source docx
  per finding **LOST-7**; the individual scenario names are that report's §7.1 content.
- **Plus 2 scenarios added because the internal analysis judged the external catalogue
  incomplete for this system specifically**: **compaction-mid-session** and
  **`PreCompact` re-pricing** — "all ten EXPANDED §7.1 negative scenarios pass, plus
  compaction-mid-session and PreCompact re-pricing" (concept-analysis-v2 §6), correcting
  what the QA lens itself flags as the external catalogue "dropping the
  compaction case" outright (concept-analysis-v2 §4.3).

`WP-X4` depends on `WP-X2` (the labeled corpus + typed loader, §3), `WP-IN6` (the pure
Normalizer), and `WP-C4` (compaction-baseline repricing), and is scheduled at
**wave 14**, alongside the reconciliation/backfill and session-tree endpoints
(development-plan §4, wave 14; §5, `WP-X4`). That dependency set is itself informative
about the catalogue's shape: it has to exercise the Normalizer's handling of malformed
or unrecognized input (via `IN6`) and the cost engine's repricing path (via `C4`), not
only the reconciliation logic the three P0 tests already cover.

The base 10 of the catalogue are now recovered from the source in §5.1 (LOST-7); the
table below is the complementary **CD-anchored** view — the acceptance criteria elsewhere
in concept-analysis-v2 §6 and the CD register (§3) name the concrete, individually
testable conditions the catalogue has to trace to, each the kind of scenario "mapped to a
CD/acceptance criterion" that `WP-X4`'s Done-when requires:

| Traceable condition | CD / WP | Category |
|---|---|---|
| An unknown `event_type` is stored, not crashed | CD-2; development-plan §3, Phase 2 exit gate | Ingest robustness |
| Kill+restart resumes JSONL tail-follow at the persisted offset, zero loss/dup | development-plan §3, Phase 2 exit gate | Ingest robustness |
| Missing `SubagentStop` → explicit "unknown" within the watchdog window | concept-analysis-v2 §6; `WP-IN12` | Live-flow honesty |
| A `PreCompact` session reprices correctly against its preserved baseline | concept-analysis-v2 §6; `WP-C4` | Cost correctness |
| A fixture model with no price row **FAILS CI** | concept-analysis-v2 §6; `WP-C6` — _amended 2026-09-30 (D13(a)): a runtime `PricingError` halt at ingest plus a pre-tag real-corpus boot (`RELEASE.md` §6), not a CI failure_ | Cost correctness |
| `events_raw` exposes no UPDATE/DELETE path | CD-4, CD-7; concept-analysis-v2 §6 | Data integrity |
| Server **fails startup** when `DASHBOARD_TOKEN` is unset | CD-7 | Security |
| No-spawner grep/static gate fails the build on a `child_process` import | CD-7; `WP-F5` | Security |
| An SSRF test proves no outbound dial to a payload-supplied URL | CD-7; `WP-F5` | Security — static half live since 2026-09-26 (`gate:spawner` refuses outbound primitives in server-process code, tested in `apps/server/test/scripts-gates.test.ts`); dynamic half live since 2026-10-24 — `apps/server/test/alerts-ssrf-secret-corpus.test.ts` (`WP-A10`) |
| SSE rejects a cross-origin connection | CD-5, CD-7 | Security |

This table is illustrative of the *categories and traceable anchors* the 12-scenario
catalogue draws from in this project's own decision set — it is not a claim that these
are the literal, final 12 entries. The literal **base 10** originate in the external
report's §7.1; they are now recovered verbatim in §5.1 below (finding **LOST-7**).

## 5.1 The recovered EXPANDED §7.1 base catalogue (10 scenarios) — LOST-7

The ten literal scenarios below are the external EXPANDED report's own §7.1 negative-test
catalogue, recovered from the EXPANDED external report (internal source material, not
published in this repo) per
corpus-audit finding **LOST-7** ([`corpus-audit-2026-07-06.md`](../../analysis/corpus-audit-2026-07-06.md)
§4.3). They are the **base 10** of `WP-X4`'s 12-scenario catalogue; the remaining two
(**compaction-mid-session** and **`PreCompact` re-pricing**) are the project-specific
additions described in §5 above (concept-analysis-v2 §6). The *expected-behavior* column
is quoted from the source; the *maps to* column is this project's decision anchor. Two
scenarios were **hardened** as they crossed into the plan of record — flagged inline.

| # | Scenario (EXPANDED §7.1) | Expected behavior (source) | Maps to (CD / NFR / WP) |
|---|---|---|---|
| 1 | **Duplicate hook event** | No duplicate normalized event or double token total. | CD-2 idempotency-keyed `events_raw`; **NFR-DATA-02**; P0 double-replay test (§4). |
| 2 | **`SubagentStop` arrives before `SubagentStart`** | Raw event stored; normalized anomaly flagged; UI shows uncertain edge. | CD-2/CD-3; anomaly + watchdog state (`WP-IN12`); relates to **OPEN-2** (`'unknown'` is in the `agents.status` CHECK since migration 4, which closed it). |
| 3 | **Missing parent id** | Agent marked orphan / pending reparent; no fake root unless explicitly synthesized. | CD-4 self-ref `parent_agent_id`, orphan-safe self-FK (`WP-D6`); **NFR-DATA-01**. |
| 4 | **Malformed JSON** | 400 error; no DB mutation except optional audit log. | CD-2 ingest schema validation (**FR-01**). *Distinct from* the §5 anchor "an unknown `event_type` is stored, not crashed" — this one **rejects**, that one **accepts-and-stores**. |
| 5 | **Unauthenticated POST** | 401/403; no raw event stored. | CD-7 mandatory `DASHBOARD_TOKEN`; **NFR-SEC-02**. |
| 6 | **Invalid-token timing-attack attempt** | Timing-safe compare; no differentiated error leak. | CD-7 timing-safe `DASHBOARD_TOKEN` compare; **NFR-SEC-02**. |
| 7 | **Connection from a foreign origin** _(hardened: WS → SSE)_ | Rejected. | CD-5 same-origin **SSE** (transport corrected from the source's "WebSocket" per CD-5/ADR-0007), CD-7. Overlaps §5's "SSE rejects a cross-origin connection". |
| 8 | **Unknown model pricing** _(hardened)_ | Token counts shown; cost marked unknown/estimated, **not silently zero**. | CD-3/CD-4; the "estimated, never silent zero" rule governs **runtime** display. **Project hardening:** at fixture/build time a model with **no price row FAILS CI** (`WP-C6`) — a stricter gate the source did not have; both hold, at different times. _(Amended 2026-09-30, owner decision D13(a): the build-time facet is now a runtime `PricingError` halt at ingest plus a real-corpus boot before every tag — no CI job. The synthetic CI fixtures use models the seed deliberately does not price, so a CI version would be red or circular.)_ |
| 9 | **Huge payload** | Rejected or truncated per policy; no UI lockup. | Payload-size + redaction policy (CD-10); **NFR-PERF-01** (no UI lockup — render budget). |
| 10 | **Server restart mid-session** | Session resumes / marks stale via watchdog; raw events intact. | CD-1 replay-on-startup; **NFR-OPS-01**; P0 double-replay test (§4). **Refinement:** the project's watchdog separates **stale** (idle session) from **"unknown"** (an agent whose `SubagentStop` never arrived, `WP-IN12`); the source folded both into "stale". |

**Reconciliation with `WP-X4`'s 12 and §5's illustrative anchors.** `WP-X4`'s catalogue =
these 10 + compaction-mid-session + `PreCompact` re-pricing (concept-analysis-v2 §6), so
the recovered 10 are a strict **subset** — no conflict, no duplication. Where the recovered
scenarios **overlap** the §5 illustrative anchor table, they are the same control seen from
the negative-test angle: #5/#6 ↔ "Server fails startup when `DASHBOARD_TOKEN` is unset" +
the timing-safe compare (one CD-7 control, three distinct assertions — keep all three);
#7 ↔ "SSE rejects a cross-origin connection"; #8 ↔ "a fixture model with no price row
FAILS CI" (`WP-C6`, the hardened build-time facet — amended 2026-09-30 to a runtime halt plus a
pre-tag real-corpus boot, see row 8; amended again 2026-11-08, R2: an unknown model is now
stored and counted unpriced, and since migration 38 so is a long prompt without a long-prompt
rate, so the halt half of #8 is a malformed table); #10 ↔ "kill+restart resumes JSONL
tail-follow at the persisted offset" + P0 test #2.

Where the recovered scenarios fill a **gap** — EXPANDED entries with *no* row in §5's
illustrative anchor table, implicit in acceptance criteria but never enumerated as negative
scenarios — the value of the recovery concentrates: **#1** duplicate-hook dedup, **#3**
missing-parent-id orphaning, **#4** malformed-JSON rejection (as distinct from the
accept-and-store `event_type` case), and **#9** huge-payload handling. These four are the
scenarios `WP-X4` most needs written as explicit test bodies.

## 6. The coverage gate: specified at >90%, shipped at 100

The coverage bar is a canonical decision, not a style preference: CD-7 states plainly
that "the coverage gate [is a] boundary condition from commit one, CI-blocking… >90%
coverage blocks merges" (concept-analysis-v2 §3, CD-7), and the build-sequencing
principle underneath it is that "the security invariants and the >90% coverage gate are
load-bearing from Phase 1 — not a hardening pass at the end" (implementation-plan.md
§B.0). Three work packages implement it end to end:

| WP | Owner | What it does |
|---|---|---|
| `WP-F3` | qa | **Vitest coverage harness + >90% gate config** (scope defined). Produces `lcov` + `json-summary` output. |
| `WP-F4` | devops | **CI pipeline skeleton** (GitHub Actions) with the coverage gate **blocking merges**. |
| `WP-X5` | devops | **CI coverage gate (>90%, blocking) live from Phase 1.** A PR dropping below the threshold is blocked, **demonstrated** as such. |

(development-plan §5, `WP-F3`/`WP-F4`/`WP-X5`.) All three land in **wave 6–7**, ahead of
any ingest feature code (development-plan §4, waves 6–7; §7, "security + coverage go
live at Phase 1, never deferred"), and CD-7's coverage-gate obligation is itself
implemented by `WP-X5` in the CD-coverage matrix (development-plan §6, CD-7 row).

*(As built: the ">90%" in CD-7's clause and in those three Done-whens is 100 in every package
that shipped (§6.1 below), and their "blocks merges" half was intent rather than mechanism until
2026-08-25, when `main` became branch-protected on the `ci` check — lowercase `ci`, the job id in
`.github/workflows/ci.yml`, not its `CI` display name. A coverage regression now withholds the
merge button from a contributor, but not from the repository owner, whose `enforce_admins`
exemption is deliberate in a single-maintainer repository — see the note at the top of this page
and [the standing correction](decisions/README.md#a-standing-correction-merge-blocking).)*

*(Amended 2026-09-30, owner decision D15(a): `WP-X5`'s "**demonstrated**" is still owed — no PR
has been blocked by a coverage drop yet. The demonstration will be one throwaway PR that lowers
coverage, its red `ci` run recorded, then closed unmerged. It is opened only on the owner's
separate go-ahead.)*

*(Amended 2026-10-29: demonstrated. PR #2 deleted one `packages/shared` test file; every
test passed, the `ci` check failed at the coverage-threshold step (95.74% lines against 100%),
the PR's merge state read `BLOCKED`, and it was closed unmerged. Record:
[`d15-coverage-gate-demo.md`](https://github.com/IvanBBaev/agenthropic/blob/main/docs/measurement/d15-coverage-gate-demo.md).)*

**Scope is resolved explicitly, not left ambiguous.** The open scope question the gap
analysis raised — whether the shipped UI would be quietly exempted from the bar — is
resolved by *not* exempting it: the web package "counts toward the >90% gate" once
Phase 4 ships it (development-plan §3, Phase 4 exit gate), and alerts modules are held
to the same ">90% covered" bar once the alert track ships them (development-plan §3,
Phase 6 exit gate — post-1.0 per best-path §6.1; `WP-A10`). The one deliberate
carve-out — the labeled-experimental vector-DB stub — no longer exists: `WP-X11` was
**deleted per best-path §6.3 (applied 2026-07-06)**, so no coverage exemption remains
in scope.

**A concrete illustration of "coverage from commit one" in practice:** `WP-F7`'s
security-invariant contract tests (loopback bind, token compare, SSE origin) are
committed **intentionally red** at wave 8, before the server bootstrap (`WP-U0`) exists
to make them pass at wave 9 — "do not merge `WP-F7` as 'passing'; its DoD is jointly
owned with `WP-U0`" (development-plan §7). The same red-then-green discipline the
coverage gate enforces for ordinary unit tests is applied deliberately to the security
suite, not relaxed for it — see [security model](../security/model.md) for the control
catalogue those contract tests protect.

## 6.1 As built: why the number is 100, and what stops it being bought

The gate that shipped is stricter than the gate that was specified. All five packages —
`apps/server`, `apps/web`, `packages/core`, `packages/shared`, `packages/test-fixtures` —
run `vitest run --coverage` and pin `lines`, `branches`, `functions` and `statements` at
`100`, and as of 2026-08-15 all five sit at 100 on all four. The reasoning is written into
the configs themselves, in a comment repeated in each: *a 90% bar on a package sitting at
100% licenses a ten-point regression to pass in silence, which is the opposite of a gate.*
A threshold is only load-bearing when it is set at the level the code actually holds. Set
lower, it does not measure the code; it measures how far the code is allowed to fall
before anyone is told.

That raises the obvious objection: a 100% figure is exactly the kind of number that gets
manufactured. There are three ways to buy one, and each has a test that reads the source
as **text** and never imports it, so a mock or a stub cannot satisfy it.

| The cheat | What it actually does | The guard |
|---|---|---|
| An ignore pragma — `/* v8 ignore */`, `/* c8 ignore */`, `/* istanbul ignore */` | Removes **both** arms of the operator from the denominator, so the uncovered arm stops existing rather than starts being tested | Every file under `src/**` is swept; the offender list must be empty |
| Lowering the threshold | The bar moves to wherever the code happens to be | The config is read as text and each of the four numbers must literally be `100` |
| Adding an `exclude` | A file that is never measured cannot lower the average | The config must contain `include: ['src/**']` and must **not** contain `exclude` |

The guards live in `apps/server/test/coverage-honesty.test.ts` and its counterparts in
`packages/core`, `packages/shared` and `packages/test-fixtures`, plus the
`coverage honesty` block in `apps/web/test/honesty.test.tsx`. Their premise is stated in
the server file's header and is the same premise as the ground-truth-tokens invariant
this whole project is built on: *a coverage figure inflated by hiding code is the same
category of lie as an inferred token count.*

The corollary the guards enforce is that **the remedy for a genuinely unreachable branch
is to delete it, not to hide it.** There is a worked instance of this in the history of
`apps/server`: the branch threshold sat at 99 while `server.ts` carried an unreachable
`??` fallback — Fastify types `request.url` as `string`, so the alternative arm was dead
code. The arm was deleted and the threshold raised to 100. Suppressing it with a pragma
would have produced the same headline number by removing *both* arms from the
denominator, which is the cosmetic version of the same move and the reason the pragma is
banned outright rather than merely discouraged.

**Three asymmetries in that story, stated rather than smoothed over.**

First, `apps/web` does carry an `exclude`: `src/main.tsx` and `src/vite-env.d.ts`.
`main.tsx` is the DOM entry point — a mount call exercised by the browser, not by jsdom —
and is excluded on the same reasoning as a CLI entry point. The exclusion is narrow and
named, but it means `apps/web` is the one package whose 100 is over a set of files chosen
by hand rather than over everything under `src/**`. Worth recording alongside it: seven
type-defensive `??` arms in `src/views/layout/cost-flow.ts` used to be excluded and are
now genuinely reached, through the exported `toFlowNode` / `toFlowLink` converters and an
injectable `pathFor` seam — the exclusion list shrank by being tested away rather than by
being argued away.

Second, and directly downstream of the first, `apps/web`'s honesty test is weaker than the
other four. It sweeps `src/` for pragmas and asserts the offender list is empty, but it
does **not** assert the four thresholds and it does **not** assert the absence of further
`exclude` entries — it cannot, since the package legitimately has one. The practical
consequence is that a change widening the web exclude list, or lowering the web
thresholds, would not trip a guard. That is a real gap in the mechanism, not a
technicality.

*(Closed 2026-09-26.* The web `coverage honesty` block in `apps/web/test/honesty.test.tsx`
now also pins the evaluated shape of `vitest.config.ts`, read as text like the other four:
the `thresholds` object must be exactly `lines`/`branches`/`functions`/`statements` at
`100` with no extra key, `include` exactly `'src/**'`, and `exclude` exactly
`['src/main.tsx', 'src/vite-env.d.ts']`, each of which must exist on disk. It cannot assert
the absence of an `exclude`, so it pins the list instead — the asymmetry in *form* stays,
the gap in *effect* is gone. Four mutations were each killed: `branches: 99`, a third
exclude entry, an extra `perFile` threshold key, and the exclude moved into a variable.
Importing the config was tried first and rejected: `vitest/config` does not load under
jsdom, and the file is outside the web `tsconfig` project.)*

Third, 100% means 100% of `src/**` — not of the repository. Every package's coverage
`include` is `src/**`, so two areas of live code never enter a denominator at all:
`hooks/install.mjs`, which is exercised in earnest by `apps/server/test/hooks-installer.test.ts`
against a throwaway temp directory but is measured by nothing; and the two CI gate scripts
`scripts/check-no-spawner.mjs` and `scripts/check-licenses.mjs`, which have no unit tests
whatsoever and are exercised only by being executed in CI. *(Superseded in part, noted
2026-09-26: since `4b3cd2d` each gate — and the Node-major guard
`scripts/check-node-version.mjs` — exposes a pure core (`scanTree` / `evaluateLicenses` /
`evaluateNodeVersion` plus a formatter) that `apps/server/test/scripts-gates.test.ts` drives
against throwaway fixture trees, so "catches what it claims to catch" is now tested, not only
"exits 0 on this repo". What still holds: the scripts sit outside every coverage
denominator, and their CLI wrappers are deliberately left unexecuted by tests, because
running them would need another subprocess exemption.)* Both gates do run on every CI
invocation and both currently pass — the spawner gate reports `OK (235 files scanned
across 4 roots + repo-root config; 1 allowlisted)` and the license gate `OK (412 installed
packages, all licenses allowlisted)`, measured 2026-08-15; re-measured 2026-09-19 as
`OK (272 files scanned across 4 roots + repo-root config; 1 allowlisted; 6 package.json
manifests checked for forbidden direct dependencies)` and `OK (412 packages / 429
installed versions; 411 allowlisted, 1 under a documented exception)` — but "the gate
script works" is established by its output, not by a test of the script.
*(Re-measured again 2026-09-23: the spawner gate now scans **282** files across the same
4 roots + repo-root config, still 1 allowlisted and 6 manifests checked, and the license
gate is unchanged at 412 packages / 429 installed versions, 411 allowlisted, 1 under the
documented exception. The file count tracks the sources; it is a dated measurement, not a
constant, and neither gate's verdict has moved.)*

*(Amended 2026-09-23 (J-12): the `OK` lines quoted above also predate the spawner gate's
current output shape. Its real final line now reads `check-no-spawner: OK (282 files scanned
across 4 roots + repo-root config; 1 allowlisted; 5 line(s) inline-exempt; 6 package.json
manifests checked for forbidden direct dependencies)`, and the run prints one `inline opt-out
in force` line per exempt line plus two `inline opt-out suppressed nothing (dead marker, not
fatal)` lines above it. The five exempt lines carry the three sanctioned exceptions - two
exceptions need the marker on the `import` as well as on the call. Both extra clauses are
reporting, not failure: exit code 0.)*

*(Amended 2026-09-24: the gate now also checks every `package.json` `scripts` string for a
bind wider than loopback, flags imports of more subprocess-wrapper packages, and flags the
`vm` module. Its final line now ends `6 package.json manifests checked for forbidden direct
dependencies and wide-bind scripts)`; measured at 308 files scanned, still exit 0.)*

*(Amended again 2026-09-24 (II4): the license gate counted a package once per license it
appeared under, so a name installed at two versions under two licenses counted twice. It now
counts unique names, and the line reads `OK (407 packages / 429 installed versions; 406
allowlisted, 1 under a documented exception)`. The dependency tree did not change; the earlier
412 / 411 figures were the double count. All three gate scripts also now recognise themselves
when invoked through a symlinked path, where they previously exited 0 without checking.)*

*(Re-measured 2026-09-26: `check-no-spawner: OK (313 files scanned across 4 roots + repo-root
config; 1 allowlisted; 5 line(s) inline-exempt; 6 package.json manifests checked for forbidden
direct dependencies and wide-bind scripts)` and `check-licenses: OK (406 packages / 428 installed
versions; 405 allowlisted, 1 under a documented exception)`. Both exit 0; the package count moved
with the dependency tree, not with the gate. Later the same day the spawner line gained the
no-SSRF clause `; 93 server-process files checked for outbound network calls)`. Re-measured
2026-10-08: `check-no-spawner: OK (333 files scanned across 4 roots + repo-root config; 1
allowlisted; 5 line(s) inline-exempt; 6 package.json manifests checked for forbidden direct
dependencies and wide-bind scripts; 97 server-process files checked for outbound network calls)`
and `check-licenses: OK (407 packages / 429 installed versions; 406 allowlisted, 1 under a
documented exception)`, both exit 0.)*

And the standing caveat that no coverage number escapes: 100% line and branch coverage
records that every line and branch **executed**, not that every behaviour was
**asserted**. It is a floor under the test suite, not a statement about its depth. What
gives this suite its actual weight is the material in §3.1, §4 and §5 — an independent
reader in the token proof, byte-identical replay snapshots, and twelve enumerated ways
the system is expected to fail well.

## 6.2 As built: test timeouts (R16, 2026-11-08)

Every `vitest.config.ts` now sets `testTimeout` and `hookTimeout` explicitly. Before, all
five packages ran at Vitest's 5 s default, and on a loaded machine (load average ~100) web
tests timed out while the same tests passed at load 12-16 (QA-4).

| Package | Bound | Why |
|---|---|---|
| `apps/server` | 60 s | Nearly every file is integration: a temp-dir SQLite with the full migration chain, a booted server, real sockets |
| `apps/web` | 30 s | jsdom rendering, the suite that actually timed out |
| `packages/core`, `packages/shared`, `packages/test-fixtures` | 15 s | Pure in-memory tests |

The suggested unit/integration `projects` split was not built: about 100 of the ~125
server test files touch a real database or server, so the "unit" project would hold a
handful of files and buy nothing. No retries were added either, because a retry hides a
real race. A genuine hang still fails, just later, and CI's job timeout bounds the run.
`pnpm test` no longer needs `--testTimeout` flags.

## 6.3 As built: no assertion after a fixed sleep (QA-5, 2026-11-19)

A test that sleeps 25-30 ms and then asserts that nothing happened proves only that
nothing happened in 25-30 ms: on a loaded machine it under-detects, and on an idle one it
just slows the suite. Those sleeps are gone; each wait is anchored on an event instead:

- **SSE teardown** (`server-sse.test.ts`) waits for the hub's `subscriberCount` to drop,
  or for the server-side request `close` event the route's own teardown listens to.
- **Backup scheduling** (`backup-scheduling.test.ts`) asserts `vi.getTimerCount() === 0`
  after `stop()` / `close()`: with nothing armed, no amount of elapsed time can start a
  second run.
- **The live board** (`live-view.test.tsx`) awaits the render it expects
  (`waitFor` / `findBy*`). Only the two assertions that prove a refetch or a render did
  *not* happen keep a single macrotask turn (`flushMacrotask`); the mocked `fetch`
  settles on microtasks, which all run before that turn.

New tests follow the same rule: wait for an event, a timer count, or a positive render,
never for a number of milliseconds.

## 6.4 As built: the web/server contract, checked at runtime (QA-11, ARC-10, 2026-11-19)

The web bundle carries no validator: `apps/web/src/dto.ts` is an erased `import type`
bridge to `@agenthropic/shared`, and `apps/web/src/dto-guards.ts` hand-mirrors the
TypeBox schemas. Nothing at runtime tied those shapes together, so a view test could pass
against a fixture the server can never send. `apps/web/test/contract-parity.test.ts`
closes that gap with TypeBox as a web **devDependency** (test-only; the bundle is
unchanged):

- **Fixture builders.** Every DTO builder in `apps/web/test/fixtures.ts` (default and
  populated variants) must pass `Value.Check` against its shared schema. A completeness
  check fails when a new builder is exported without being listed.
- **Recorded P0 payloads.** The P0 proof (`p0-five-daily-questions.test.ts`) records the
  real response of every route `api.ts` guards into `apps/web/test/recorded/` as file
  snapshots. The web test checks each one against its schema and its guard. A server
  change that alters a payload fails the P0 test until the recording is refreshed with
  `vitest -u`, so a contract change cannot land without anyone seeing it.
- **Guards never stricter than the schemas.** The guards are deliberately looser than the
  contract ("shape, not sanity"), so the claim is not equality. The claim is the direction
  that turns into a blackout when it breaks: for every single-leaf mutation (delete, `null`,
  a string, a number) of every guarded fixture and recording, a payload the guard refuses
  must be one the schema refuses too.

## 6.5 As built: the macOS job (QA-6, 2026-11-19)

The product runs on macOS, but the `ci` job runs on `ubuntu-latest` only, so the real
filesystem behaviour the corpus reader, backups, restore and retention depend on was
proven on Linux alone. APFS differs in ways those tests care about: it is case-insensitive
by default, and `lstat`, `O_NOFOLLOW`, `fsync` and `chmod` behave differently. A second job
in `.github/workflows/ci.yml`, `macos`, runs on `macos-latest`:

- **What it runs.** The whole `apps/server` suite and the whole `packages/test-fixtures`
  suite, the two packages whose tests touch the real filesystem. These are whole suites,
  not a hand-picked list of files, so a new filesystem test is covered without anyone
  editing the job. The server suite takes about 35 s on an M4.
- **No coverage.** It calls `vitest run` directly, without `--coverage`. The thresholds
  are the `ci` job's gate, and enforcing them on two packages would fail on code this job
  never runs. Because calling vitest directly skips the package scripts' Node-major guard,
  the job runs `scripts/check-node-version.mjs` first.
- **Not required yet.** Branch protection names only the `ci` context, so a red `macos`
  run is visible but does not block a merge. Making it required is an owner step on
  github.com, to be taken once the job has stayed green for a while.

`apps/server/test/workflow-supply-chain.test.ts` pins the job's shape: the job ids are
exactly `ci` and `macos`, the job runs on `macos-latest` with a timeout, it runs the guard
and both suites, and it never passes `--coverage`.

## 6.6 As built: property tests (QA-8, 2026-11-19)

The example tests pin the cases someone thought of. The parser and cost core rest on a few
rules that must hold for every input, and those are now also checked as properties with
[fast-check](https://fast-check.dev) (MIT, a devDependency of `packages/core` and
`apps/server` only). Each property runs hundreds to a few thousand generated cases per
`pnpm test`; a failure prints a shrunk counterexample.

- **`packages/core/test/property-dedupe.test.ts`.** `dedupeUsageByMessageId` is compared
  with a deliberately naive reference model on arbitrary row sets, including which sets
  must throw `UsageConflictError`. It is also checked for idempotence, first-seen order,
  order-independent per-message totals, a cache-write pair that is always one row's pair
  (C-4), and rejection of any non-integer or negative bucket. Values are drawn from tiny
  ranges on purpose, so the ties that make dedup subtle actually occur.
- **`packages/core/test/property-time.test.ts`.** `canonicalizeTimestamp` returns a
  canonical value byte-identical and maps every `±hh:mm` spelling of one instant to the
  same string. It truncates sub-millisecond digits. Text order of canonical strings
  equals instant order, which is what the server's text comparisons rely on. Any other
  string either throws `RangeError` or comes back canonical and idempotent.
- **`packages/core/test/property-parse-session.test.ts`.** A record's cache-write total
  is `max(flat, 5m + 1h)`, never their sum (NN2). Malformed lines inserted anywhere are
  counted and change nothing else (DAT-7). On generated records whose every field may
  take a wrong type, `parseSession` either returns or throws `SubstrateError` or
  `UsageConflictError`, never a `TypeError`.
- **`apps/server/test/property-transcript-reads.test.ts`.** A byte-level fuzz of the
  two places raw bytes become lines. `splitTranscriptLines` yields exactly the
  newline-terminated records, and a growing file only extends its earlier result. The
  tail cache's "cached read ≡ full read" is checked after every step of random
  append / truncate / same-size-rewrite / touch sequences. The bytes include invalid
  UTF-8, multi-byte characters torn across appends, NULs and a leading BOM. The one
  case left out is a rewrite that grows the file and leaves the overlap window intact,
  the cache's documented residual blind spot (STO-2).

Each property was checked against a deliberate bug before it was kept. These bugs were
all caught, then reverted:

- a cache-write tie going to the earlier row;
- a model collision not being recorded;
- the flat cache-write being added on top of the split;
- the tail cache stripping a BOM;
- the tail cache ignoring a same-size rewrite.

The runs are not seeded, so each CI run explores new cases. To replay a failure, pass the
printed `seed` and `path` to `fc.assert`.

## 6.7 As built: the historical-database upgrade matrix (QA-10, 2026-11-19)

`apps/server/test/migrations-upgrade-matrix.test.ts` checks the claim an operator relies on
when upgrading: a database written by any earlier build, holding real rows, upgrades to a
database that matches one the current build wrote. It runs once for every schema a
database can be at on disk, from 1 to head-1. Schema 16 is the 0.3.0 release.

For each prefix N the test builds two temp-file databases from one logical seed:

- **historical:** migrations 1..N, then the seed spelled the way a schema-N build wrote it,
  then `runMigrations` to head. Before migration 14 an operator pricing row has a bare-date
  `effective_from`. Before migration 15, usage timestamps are written `…Z` without
  milliseconds or with `+02:00`/`-05:00` offsets. Before migration 8 a main-agent usage row
  has a NULL `agent_id`.
- **fresh:** every migration, then the same seed spelled the way head writes it, restricted
  to the tables and columns that existed at N.

The seed covers three sessions (one with no agents), a main agent with nested subagents,
two edge sources, raw and projected events, a checkpoint, and four models: priced,
repriced by a migration, priced only by a later migration, and never priced. It also has a
compaction-baseline row, an untimed row, and the columns added later (`outcome_cause`,
partial and malformed-line census, `pricing_audit`). The test asserts that the two
databases agree on:

- the applied migration ids and the `sqlite_master` schema;
- every row of every data table;
- Σ tokens per bucket, against the seed itself;
- the token rollup;
- the whole `getCostSummary` DTO, whose Σ $ must also equal the dollars priced straight
  from the ledger.

Two columns are excluded: `sessions.ingest_seq` and the `ingest_clock` table. Migration
22's backfill stamps them on one side and the write triggers on the other, and migration
22's own test pins the backfill.

The review asked for committed binary snapshots. Instead, the test rebuilds each
historical schema from its own migration prefix. That gives the same coverage, needs no
binary fixtures, and a new migration adds its prefix to the matrix by itself. Before it was
kept, the test caught two deliberate bugs: a misdated operator rate (prefixes 7–13 failed)
and a misconverted offset timestamp (prefixes 6–14).

## 6.8 As built: the real-browser smoke (QA-7, 2026-11-19)

Every other suite stops short of a browser. The web tests render components in jsdom, and
the server tests speak HTTP to `inject()`. None of them loads the shipped bundle under the
server's CSP, so a broken build, a blocked script or a dead SSE stream would pass them all.
`apps/web/e2e/smoke.e2e.ts` holds two Playwright tests that close that gap:

- `e2e/playwright.config.ts` creates a mkdtemp root (mode 0700) and a random token, then
  starts `e2e/serve-fixtures.ts` under tsx, the executor `pnpm start` uses. That script
  lays the synthetic fixture corpus out under the root, prices the two synthetic models at
  1 USD/Mtok, writes a synthetic Claude Code `settings.json` and calls the server's public
  `start()` on `127.0.0.1` (port 7391, or `E2E_PORT`) with the built SPA.
  `CLAUDE_PROJECTS_DIR` and `CLAUDE_CONFIG_DIR` point into the root, so the server never
  reads the real `~/.claude`, and the result does not depend on who runs the test.
- In the first test, headless Chromium signs in with the token and visits Live, Sessions, a
  session's detail, the DAG and Cost. It checks a known session (`depth-2-sync`) and its
  dollar figure on Live and Sessions, the two edges of that session's agent tree, a global
  DAG with as many drawn edges as its summary announces, and an all-time dollar figure on
  Cost. It also zooms, pans and folds the DAG, narrows the Cost page to a project and a
  day, and downloads a CSV and the JSON summary.
- It then writes a new session into the corpus. An EventSource opened in the page must
  receive that session's `session-ingested` frame, and the Live board must show the new
  card and its dollars with no navigation. The Live board refreshes only on SSE frames.
- A second test opens the System view and reads the status strip, uses the Live and Sessions
  filters and the session order, sorts a cost table, follows a DAG label to its session, and
  reads the source of a status and the Models, Hook events, pricing drift and delegation
  leakage panels. Where the fixtures hold no data it checks the empty state.
- The second test also opens an agent's details from the session tree and from the DAG,
  reads the token split and cache-hit ratio in the cost tables, and opens the Limits page
  for its throughput and context panels. The transcript retention on System and the
  auto-compact window on Limits must be the values of the synthetic settings file.
- It reads the hook runs and the delivery check on System, the limits reached, the usage
  windows and the compactions on Limits, the timeline of a session, and the money labels with
  the "Tokens first" switch on Cost.
- It checks a session's given title and agent name on Sessions and in the session header, how
  a subagent was started (the letter on its node and the part of the agent drawer), the
  workflow runs by phase, and the pull requests and git operations. The pull request link is
  read and never followed. On Cost it goes through all six usage splits and their models. The
  money label is also checked on Live, on Sessions and in the drawer, and `cost_basis` in the
  sessions CSV.
- Near its end it writes one more session, a fork that ran in the background, and expects
  both letters on the node and the generated title behind the given one.
- It reads the panels of 2026-12-31: the parallel agents, where the time went, the prompts, the
  messages between agents, and where a session came from. On a session that recorded none of
  it, it expects the empty wording or no panel, and it reads the four new System panels first
  while they are empty.
- At the very end it writes two sessions linked by one message. The sender says it was started
  as a subprocess of the fork, ran two agents side by side, and recorded an MCP server that
  refused the connection and a refused tool call. The test expects each fact in its panel and
  the prompt cache line on Live. The synthetic error text, the reason and the addresses must
  not be on the System panels.
- Any console error or warning fails either test, CSP violations included.

Run it with `pnpm --filter @agenthropic/web e2e`, which builds the SPA first. It is a local
pre-tag step in [`RELEASE.md`](../../../RELEASE.md) §6, outside `pnpm test` and outside CI
for now. Spec files use the `.e2e.ts` suffix, so Vitest's default include never collects
them. The Playwright and tsx processes run from `node_modules`; the spec itself spawns
nothing, so the no-spawner gate is unchanged.

## 7. Where this lands on the roadmap

| Phase | Wave(s) | Testing-relevant exit gate |
|---|---|---|
| **0 — Feasibility spike** | 1–4 | `WP-S1`'s paired corpus + Ivan-labeled trees captured; `WP-S7` reads `GO`/`CONDITIONAL-GO` on the evidence they produced. |
| **1 — Foundation, security spine, storage, ports** | 6–8 | Coverage harness + CI gate **green & blocking** (`WP-F3`, `WP-F4`, `WP-X5`); golden fixture corpus promoted and labeled (`WP-X1`, `WP-X2`); `WP-F7`'s security contract tests exist, deliberately red. |
| **3 — Projection, the DAG moat, reconciliation, cost** | 14, 16 | **Three P0 tests green & merge-blocking**; hierarchy ≥95% vs. the labeled corpus; 12-scenario negative catalogue green (`WP-X3`, `WP-X4`, `WP-IN13`). |
| **4 — Read API + SPA** | — | Web package counts toward the >90% gate. |
| **6 — Alert-track release hardening** *(post-1.0 per best-path §6.1; the operator alerts UI `WP-A8`/`WP-A9` was cut per §6.2)* | 17 | Alerts modules >90% covered; `RELEASE.md` enumerates every CD-7 gate with a verification step (`WP-A10`, `WP-X9`). |

(development-plan §3, §4.) The hard structural point: none of this is a procedural
checklist an agent could skip under time pressure — `WP-F1` (the monorepo scaffold
itself) has a real dependency edge on `WP-S7`, and `WP-IN13`/`WP-X3` are wired as
**blocking** CI checks, not advisory ones (development-plan §1, §5). Two corrections to
that table from the as-built note: the coverage figure it calls ">90%" is 100 in every
package that shipped, and "blocking" described the intent rather than the mechanism until
2026-08-25 — the workflow ran on every push and pull request, but `main` was unprotected, so
nothing physically withheld a merge. The mechanism now exists: `main` requires the `ci`
check, so a red run withholds the merge button from a contributor — but not from the
repository owner, because `enforce_admins` is deliberately off in a repository with one
maintainer whose normal working mode is a direct push to `main`, and enabling it would lock
that sole maintainer out (see
[the standing correction](decisions/README.md#a-standing-correction-merge-blocking)).

## What's undecided

- **The 12 negative-catalogue test bodies are written** — the item that stood open here
  is closed. The literal base 10 were recovered in §5.1 from the external report's §7.1
  (finding LOST-7), and all twelve now exist as executable tests, split between
  `packages/core/test/negative/` (parser and cost facets) and `apps/server/test/negative/`
  (HTTP, persistence and security facets). Two source-level readings the recovery
  surfaced are settled in the tests themselves: scenario #7 is asserted against **SSE**
  (CD-5 supersedes the source's "WebSocket", and the test proves it by checking the
  `text/event-stream` content type), and scenario #8 holds at both times — build-time
  `no-price-row-FAILS-CI` and a runtime halt that never degrades to a silent `$0`. What
  is genuinely still open is the clause of scenario #2 that asks for a "normalized
  anomaly flagged": there is no hook normalizer to flag it in, so the anomaly is observed
  through the watchdog instead and the gap is recorded in the test file.
- **Where the corpus physically lives in the repo** is settled: `packages/test-fixtures`,
  which is now a real workspace package carrying eight typed fixtures, the annotation
  corpus, and its own coverage gate.
- **The redaction rule** is still open and remains the owner's to set. **The retention
  TTL is no longer open:** the mechanism was built in `apps/server/src/retention/`, and
  the owner signed the v1.0 numbers on 2026-09-08 (D3) — `events` 90 days, `token_usage`
  never, backup files 30 days behind a floor of 7 — wired into the composition root on
  2026-09-10 and run after each successful daily backup. The library default is still a
  byte-identical no-op; the *server* no longer uses it. See
  [backup & restore](../operations/backup-restore.md).
- **The join key behind `token_usage.agent_id`** (`WP-S3`, G0.1b) turned out not to need
  the confidence-scored heuristic the open question contemplated. Attribution is a hard
  structural key: `extractUsageRows()` in `packages/core/src/parser/parse-session.ts`
  stamps each usage row with the owner of the transcript file the line was read from, and
  usage in the main transcript is stamped `null` rather than attributed to a guess. That
  is why the P0 token-reconciliation test can assert **integer** equality per session, per
  model, per bucket instead of a tolerance. What has *not* been ratified is the accuracy
  of the surrounding hierarchy attribution — that is the §3.1 gate, and it is unmeasured.

## See also

- [Contributing overview](index.md) — the Global Definition of Done this page's gates
  are one clause of, and the one-WP-one-agent delivery model that schedules them.
- [Ingest & reconciliation](../architecture/ingest-reconciliation.md) — the `events_raw`
  substrate, idempotency keys, and replay-on-startup mechanics the three P0 tests prove
  correct.
- [The DAG moat](../architecture/dag-moat.md) — the dual-path `orchestration_edges`
  derivation the DAG-rebuild test and the deep-nesting/two-instances pathologies exist
  to validate.
- [Cost model](../architecture/cost-model.md) — the `PreCompact` re-pricing case and the
  no-priceless-model gate (`WP-C6`; a runtime halt plus a pre-tag real-corpus boot since the
  2026-09-30 amendment, not a CI failure).
- [Security model](../security/model.md) — the loopback/token/no-spawner/no-SSRF
  invariants the security-flavored negative-catalogue entries in §5 trace to.
- [Roadmap](../guide/roadmap.md) — the full phase-by-phase build sequence this page's
  waves slot into.
- [Licensing & provenance](licensing.md) — the CI provenance scan that is CD-7's/CD-9's
  sibling build-failing gate to the coverage bar.
- [Decisions (ADRs)](decisions/README.md) — CD-7 and CD-8 as individual ADRs.
- [`development-plan.md`](../../analysis/development-plan.md) — the full Track X
  work-package catalog (`WP-X1`…`WP-X10`; `WP-X11` deleted per best-path §6.3), waves,
  and Global Definition of Done (§8).
- [`concept-analysis-v2.md`](../../analysis/concept-analysis-v2.md) §4.3, §6 — the QA
  lens verdict and the quantified acceptance criteria in full.
