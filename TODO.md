# TODO — the open board

Open work for **agenthropic** after `v1.0.0`, which was tagged and released on 2026-12-04
([release](https://github.com/IvanBBaev/agenthropic/releases/tag/v1.0.0)). What is left is
the **KC-5** entry evidence, the owner's open acts from the release, and a short v1.x
backlog. The full v1.0 assignment board (Step 0, the phases, the waves, the role-review
backlog and the WP audit) is kept verbatim as the last appendix of [`DONE.md`](DONE.md).
For the project's history and the document map, see
[`docs/analysis/PROJECT-STATE-2026-07-06.md`](docs/analysis/PROJECT-STATE-2026-07-06.md).

> **Status:** `[ ]` open · `[~]` in progress · `[x]` done (then move to `DONE.md`).
> **v1.0 = the DAG + cost cockpit answering the five daily questions — no alerts**
> (best-path §6.1).
>
> **Owner decisions on the KC defaults.** Five times the owner explicitly chose to
> continue where a checkpoint's default said otherwise: implementation start before the
> CD-8 conditions were met (2026-07-11); continued work after KC-0 (2026-07-18) and
> KC-1 (2026-07-29) passed unmet; the v2.0 alerts core (A1–A7 + A10) built ahead of
> KC-5's entry condition, shipping dark (2026-10-24); and the `v1.0.0` tag cut on
> 2026-12-04, three days after KC-4 passed untagged. Each decision covered dispatching
> work only. Nothing was archived; the open physical acts stayed open and the owner's;
> the spike numbers stayed PROVISIONAL; no new analysis was written (roadmap §8); A8/A9
> stayed cut; every security invariant binds unchanged. The release shipped with the same
> open owner boxes as before.
>
> **Schedule of record:** [`roadmap-v1-v2-2026-07-06.md`](docs/analysis/roadmap-v1-v2-2026-07-06.md)
> — kill checkpoints **KC-0…KC-5 with default-death**. Only KC-5 is left, and it is
> earned, not dated. Check the KC calendar below before dispatching anything.

---

## The KC calendar — check this FIRST

Dates from roadmap §4. Every failure branch is the **default** — it executes without a
meeting, a reassessment, or a new analysis.

| Checkpoint | Date | Stay-alive condition | Outcome |
|---|---|---|---|
| **KC-0** | **2026-07-13** | All Step-0 boxes checked | **Passed unmet** (2 of 5 boxes open); the archive default was overridden by the owner. |
| **KC-1** | **2026-07-27** | WP-S7 verdict written **+** the THROWAWAY DAG-with-dollars render exists **+** the friction log has not crowned a rival (≥4/5 questions) | **Passed unmet** (clauses 1 and 2 green, clause 3 unsatisfiable: the log was never opened); the archive default was overridden by the owner. |
| **KC-2** | **2026-09-14** | Phase 1–2 exit gates green; at most **one** velocity rebase applied | **Met**; ticked 2026-09-18 (late bookkeeping, not a late condition). |
| **KC-3** | **2026-10-12** | The three P0 moat proofs green & merge-blocking | **Condition met on the date** — CI run `37306525655` on `2d85a71`, `ci` required on `main`. The tick is Ivan's. |
| **KC-4** | **2026-12-01** | v1.0 tagged | **Passed without a tag.** The owner chose the late tag over the archive default; `v1.0.0` was tagged and released on 2026-12-04. |
| **KC-5** | earned, not dated | 14 consecutive days of real daily v1.0 use + ≥3 friction-log entries wanting alerts | **Open.** On failure: v2.0 cancelled; maintenance mode. |

**Agent rules at a failed checkpoint:** no agent ever archives, deletes, `git`-resets or
`rm`s anything — "archive" is Ivan's manual act. A session that finds a KC date passed
unfulfilled does exactly three things: **(1)** report the failed checkpoint and its
default branch, **(2)** stop dispatching new work, **(3)** decline new analysis (the
roadmap §8 freeze) and new code. Only Ivan's explicit instruction in chat overrides a
default.

---

## KC-5 — the entry evidence _(Ivan's own acts; none of this is agent work)_

- [ ] **R1 run it** — install the service and the hooks. The agent half is done
  (2026-11-08): `scripts/service-install.mjs` writes the launchd plist and prints the
  `launchctl` steps without running them. Open: run it with `--write`, `launchctl
  bootstrap`, install the hooks. [PRD-1, OPS-1]
- [ ] **Open the friction log and keep it for 14 consecutive days** of real daily use
  ([`docs/measurement/friction-log.md`](docs/measurement/friction-log.md)). Three or more
  entries wanting alerts earn v2.0. Fewer means maintenance mode, which is a success of the
  roadmap, not a failure. _(A Step-0 box since 2026-07-10.)_
- [ ] **Install ≥1 free rival dashboard** and try the five daily questions against it
  ([`docs/measurement/rival-dashboard-2026-10.md`](docs/measurement/rival-dashboard-2026-10.md)).
  _(A Step-0 box since 2026-07-10.)_ Then **R24**: re-scope
  [`comparison.md`](docs/site/guide/comparison.md) against first-party OTel. [PRD-4]

## The owner's open acts from the v1.0 release

- [ ] **R23 — every `[HUMAN]` box in [`RELEASE.md`](RELEASE.md):** do it or waive it in
  writing. Still unticked: the KC calendar check, LABEL-ME ratification, the two KC-0
  physical acts (above), private vulnerability reporting, the COPY-with-attribution review,
  post-1.0 code in the tagged tree, the five daily questions with the time-to-understand
  stopwatch, the pricing page re-read, the installed hook firing from real Claude Code
  (QA-12), and the release commit / tag / push / GitHub Release box (the act is done; the
  tick is the owner's). No agent ticks these. [OSS-9, PRD-2]
- [~] **R7 / WP-X2 — LABEL-ME.** The loader and the hierarchy gate are built
  (`packages/test-fixtures/annotations/`, `packages/core/test/hierarchy-gate.test.ts`;
  n ≥ 52 with zero errors). A written waiver stands in `RELEASE.md` §3 (D8, 2026-10-30).
  Filling the `__________` blanks in `annotations/templates/` into `annotations/human/`
  and running `pnpm --filter @agenthropic/core exec vitest run test/hierarchy-gate.test.ts`
  lifts the waiver and drops PROVISIONAL. [QA-1, PRD-8]
- [ ] **`RELEASE.md` §5 on the operator's own database** — the live drill and the kept
  pre-tag backup. The drill passed on throwaway real-corpus copies; the run on the
  operator's own database is not recorded.
- [ ] **The `v0.3.0` decision** — tag it retroactively or not (`RELEASE.md` §7). It was
  never tagged.

## v1.x backlog _(not started; each item needs the owner's yes)_

- [ ] **R2b** — a `model_pricing` tier dimension, so tier-2 prompts are priced instead of
  refused.
- [ ] **R21 remainder** — delegation savings are all-time only: the Cost page's period
  and project scope (2026-12-19) narrows the cost summary and not the savings estimate.
  _(The other half is done: a session has a persisted label since 2026-12-09, the Claude
  Code title, migration 31.)_
- [ ] **Dependabot #11, #10, #7, #5** — `@eslint/js` 9.39.5 (never tested together with
  eslint 10), vite 8, TypeScript 6 and `@vitejs/plugin-react` 6. The last three fail for real.
- [ ] **WP-IN11** contingent outbox — **deliberately deferred** per the probe (JSONL
  self-reconciles). Add only on a sub-second-liveness or hooks-only-data trigger.

The rest of the v1.x and v2.0 list stays in the role-review synthesis
([`10-synthesis.md`](docs/analysis/role-reviews-2026-10-29/10-synthesis.md)), not on this
board.

## v2.0 · Alerting core _(entered only via KC-5)_

The core (WP-A2…A7 plus A10) was built ahead of KC-5 by owner decision on 2026-10-24 and
ships **off by default**: it runs only when `DASHBOARD_ALERTS_CONFIG` names a config file,
and there is no alerts API or UI. **WP-A8/A9 stay cut** (best-path §6.2). The implementation
decisions AD-1…AD-8 and the v2.0 exit gate are in the archived board in `DONE.md`. If
KC-5 is never earned, v2.0 never starts, and that is a success of the roadmap, not a
failure.

---

## Standing constraints _(apply to every lane — see the plan §8 Global DoD)_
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
  · `WORKLOG.md` entry per meaningful WP (written by the orchestrator) · AI-harness files
  stay git-excluded · no commits without an explicit ask.

---
_Plan of record: [`docs/analysis/development-plan.md`](docs/analysis/development-plan.md)
(as amended by [`best-path-decision.md`](docs/analysis/best-path-decision.md) §6) ·
schedule of record: [`roadmap-v1-v2-2026-07-06.md`](docs/analysis/roadmap-v1-v2-2026-07-06.md)
(KC-0…KC-5 · analysis freeze §8) ·
decisions: [`concept-analysis-v2.md`](docs/analysis/concept-analysis-v2.md) ·
entry point: [`PROJECT-STATE-2026-07-06.md`](docs/analysis/PROJECT-STATE-2026-07-06.md) ·
completed: [`DONE.md`](DONE.md)._
