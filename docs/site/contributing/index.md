# Contributing overview

This page is the entry point for anyone about to work on agenthropic: what the repo is
trying to be, how to get a dev environment up (the scaffold exists as of 2026-07-11 —
the commands below are runnable), how work is decomposed and handed out, and the rules every
contribution — human or agent-authored — has to clear before it merges. The key
takeaway up front: agenthropic is built as **one work package (WP) → one agent → one
PR**, gated by a **coverage bar** — specified at >90%, pinned at **100%** in every
package that shipped — and a fixed set of security
invariants that apply from Phase 1 onward, every WP owes a `WORKLOG.md` entry, git
history carries **no AI attribution**, and **nothing gets committed or pushed without an
explicit ask** from the project owner. None of this is aspirational — it is the literal
Global Definition of Done in
[`development-plan.md`](../../analysis/development-plan.md) §8 and the conventions in
the project's own `CLAUDE.md` (see [Version-control conventions](#version-control-conventions)
below for why that file itself won't be in your checkout).

## Repo intent, in short

agenthropic is a **self-hosted, local-first dashboard for observing Claude Code agent
and subagent activity** — ingesting Claude Code's lifecycle hooks and the
ground-truth `~/.claude/projects/*.jsonl` transcripts into an owned SQLite database,
then rendering the resulting subagent tree, token cost, and (later) Telegram alerts.
It is a **greenfield clean build** in the spirit of a sibling project (`kiko`),
structured with **ports and adapters** so ingest, storage, cost, realtime, and alerting
each sit behind a named interface. Two invariants are non-negotiable design facts, not
implementation details, and every WP is checked against them:

- **Token counts are ground truth**, read from `~/.claude/projects/*.jsonl` — never
  inferred.
- **Agents and subagents are first-class, persisted, queryable entities** with a
  self-referential `parent_agent_id` — the subagent tree is a data fact the projection
  writes once, not something the browser reconstructs from a flat event log.

For the full pitch and the "why build instead of fork" argument, see
[What is agenthropic](../guide/what-is-agenthropic.md) and
[The moat](../guide/the-moat.md); for the architecture these invariants imply, see
[Architecture overview](../architecture/overview.md).

## Where the project stands today

> **Update — 2026-08 (as built).** The section below was written during the pre-code
> bootstrap phase and its answers are **no longer true**. Implementation began
> **2026-07-11**. The table has been rewritten with the real answers, re-measured on
> 2026-08-15 — with the merge-gating row re-verified on **2026-08-25**, the day `main`
> became branch-protected; the paragraph after it preserves why the original said what it
> said.

The scaffold exists and the commands in this guide are runnable:

| Question | Answer today (verified 2026-08-15; the merge-gating row re-verified 2026-08-25) |
|---|---|
| Can I `pnpm install` and run something? | **Yes.** `pnpm install` against the committed `pnpm-lock.yaml`, then `pnpm --filter @agenthropic/server dev` (needs `DASHBOARD_TOKEN`) and `pnpm --filter @agenthropic/web dev`. |
| Is the stack decided? | **Locked and built**: Fastify + TypeBox, `better-sqlite3` (single driver), React/Vite/D3, SSE, in a pnpm monorepo — `apps/server`, `apps/web`, `packages/shared`, `packages/core`, `packages/test-fixtures`, `hooks/`. |
| What Node version? | **Node 22 only** (`.nvmrc`; `engines.node: ">=22 <23"`, `engine-strict` in `.npmrc`; `pnpm test` / `pnpm start` refuse any other major via `scripts/check-node-version.mjs`), `pnpm@11.11.0` pinned via `packageManager`. The move to Node 24 before Node 22's end of life (2027-04-30): [Node support policy](../guide/running.md#node-support-policy). |
| When does the scaffold land? | It landed. `WP-F1`'s dependency on a `WP-S7` **GO** was resolved by an owner override, not by a GO — see the note below. |
| Where do lint/test commands come from? | They exist at the repo root: `pnpm run typecheck` · `lint` · `format:check` · `test` · `gate:spawner` · `gate:licenses`. |
| Is the test suite real? | **131 test files / 2428 tests** (re-measured 2026-09-18; re-measured again 2026-09-23 as **140 test files / 2621 tests**; 2026-09-26: **167 test files / 3060 tests**; 2026-10-08: **180 test files / 3398 tests**; 2026-10-10: **180 test files / 3438 tests**; 2026-10-22: **184 test files / 3487 tests**; 2026-10-23: **185 test files / 3519 tests**; 2026-10-24: **195 test files / 3736 tests**; 2026-10-28: **195 test files / 3747 tests**; 2026-12-26: **315 test files / 6227 tests**; 2026-12-29: **368 test files / 7382 tests**; 2026-12-30: **380 test files / 7738 tests**; 2026-12-31: **424 test files / 8538 tests**), green, with lines/branches/functions/statements each pinned and held at **100** in all five packages. See [Testing & quality](testing.md). |
| How far does the Node guard reach? | **Wider than the Node row above says.** `scripts/check-node-version.mjs` prefixes the root `start`, `test` and `gate:node`; `apps/server`'s `dev`, `start`, `bench` and `test`; `apps/web`'s `dev` and `test`; and the `test` script of `packages/shared`, `packages/core` and `packages/test-fixtures`. It does **not** prefix `typecheck`, `lint`, `format`, `format:check`, `hooks:install`, `apps/web`'s `build` or `render-claims` - none of those loads the native binding. It is a package-script prefix, not a runtime hook, so `npx vitest run --root apps/server` bypasses it. *(**AMENDED 2026-09-23 (J-1)** - the "`pnpm test` / `pnpm start`" phrasing in the Node row was the complete wiring when that row was written.)* |
| Do those gates block a merge? | **Yes — for a contributor.** Since **2026-08-25** `main` is branch-protected with the `ci` check required (lowercase `ci` — the job id in `.github/workflows/ci.yml`, not its `CI` display name), and force-pushes and deletion of `main` are refused for everyone. **Not for the repository owner:** `enforce_admins` is deliberately off, because a single-maintainer repo whose normal working mode is a direct push to `main` cannot lock out its sole maintainer. See [the standing correction](decisions/README.md#a-standing-correction-merge-blocking) and [Governance](governance.md). |

[`TODO.md`](https://github.com/IvanBBaev/agenthropic/blob/main/TODO.md) at the repo root remains the live, authoritative status of
what's done vs. open, and [`DONE.md`](https://github.com/IvanBBaev/agenthropic/blob/main/DONE.md) Milestone 1 records the
implementation phase. The [Roadmap](../guide/roadmap.md) carries the checkpoint calendar.

### Why there was nothing to scaffold — and what changed

CD-8 (the Phase-0 hard-stop) meant **no production code — not even the monorepo
scaffold — before a throwaway feasibility spike returned a verdict.** That sequencing was
encoded as a literal dependency in the plan: `WP-F1` (the scaffold) depended on `WP-S7`
(the GO/NO-GO report), which itself depended on five upstream Phase-0 probes
(`WP-S2`…`WP-S6`) that empirically tested whether the subagent tree could be rebuilt from
the JSONL transcript alone. Two human approval gates sat above even that: Ivan had to
**approve the ten canonical decisions (CD-1…CD-10)** and **approve running Phase 0 at
all** (`TODO.md`, "Gate A").

**What actually happened, stated without varnish:** the spike ran and returned
**CONDITIONAL GO** — not GO. Implementation began on **2026-07-11** by an **explicit
owner override**, while some of the conditions were still open. Record it as an override,
never as a gate that was cleared. Two consequences that still bind today: the
spike-derived accuracy numbers remain **PROVISIONAL** until they are ratified against a
hand-labeled corpus, and the roadmap's kill checkpoints **KC-0 (2026-07-13) and KC-1
(2026-07-27) both passed unmet** — KC-1's third clause was *unsatisfiable by
construction*, because the friction log it referred to was never opened. A checkpoint
whose condition cannot be evaluated has not been passed; it was skipped. Work continues
because the owner said so, not because the evidence said so.

## Reading order before you touch anything

Per [`development-plan.md`](../../analysis/development-plan.md) §1, an implementing
agent (human or AI) should read, in this order:

1. `concept-analysis-v2.md` §3 (the CD-1…CD-10 decisions) and §6 (acceptance criteria).
2. The design basis (architecture, data model, hooks, security model — digested on this
   site under [Architecture](../architecture/overview.md) and
   [Security](../security/model.md)).
3. The project's `CLAUDE.md` — the non-negotiable security constraints in it apply to
   **every** WP, no exceptions.
4. Your assigned WP in [`development-plan.md`](../../analysis/development-plan.md) §5 —
   honour its `deps`, satisfy its Done-when.

## The work-package model: one WP → one agent → one PR

Every unit of work is a **WP** — sized S/M/L for a single agent's working session, with
explicit inputs, concrete deliverables, hard dependencies, a testable Done-when, and
the CD decision(s) it implements
([`development-plan.md`](../../analysis/development-plan.md) §1). The rule is
literal: **one WP, one agent, one PR.** No two WPs write the same file (five
duplicate-pair merges in the plan exist specifically to enforce this — pricing,
`events_raw` append, redaction, the hooks installer, and the storage substrate each
have exactly one owning WP).

```
WP defined (deps, Done-when, owner-agent type)
        │
        ▼
  deps all merged? ──no──► blocked, wait for the wave
        │ yes
        ▼
  one agent picks up the WP
        │
        ▼
  implements + tests to the Done-when
        │
        ▼
  PR: typecheck + lint + tests + coverage(100%) + security/license gates
        │
        ▼
  merge ──► unblocks every WP that named this one in `deps`
```

### WP id scheme and owner-agent types

IDs follow `WP-<TRACK><n>`. Tracks: **S** Phase-0 spike, **F** Foundation/CI, **D**
Data, **IN** Ingest/Normalizer, **C** Cost, **U** Realtime + UI, **A** Alerts, **X**
Delivery/Docs/QA. Each WP is assigned to an **owner-agent type** specialised for it:
`ingest`, `data`, `backend`, `cost`, `frontend`, `devops`, `security`, `qa`, `docs`
([`development-plan.md`](../../analysis/development-plan.md) §1).

### Dependencies are hard, and waves are the schedule

An agent may only start a WP once **every** id in its `deps` is merged. The plan's
**17 topological waves** (§4) are the distribution schedule: every WP in wave *N* can
run concurrently once wave *N-1* is fully merged. The **GO/NO-GO gate is absolute** —
wave 4 (`WP-S7`) blocks all of wave 5 onward via the `WP-F1 → WP-S7` dependency. A
concrete illustration of how strictly "hard dependency" is meant: `WP-F7`'s security
contract tests are **written and merged intentionally red** at wave 8, and stay red
until `WP-U0` wires the loopback/token/origin primitives at wave 9 — the plan
explicitly warns "do not merge `WP-F7` as passing"; its Done-when is jointly owned with
`WP-U0` ([`development-plan.md`](../../analysis/development-plan.md) §7). Deps are not
a suggestion.

### Human-in-the-loop gates

A handful of WPs cannot be closed by an agent alone — they require Ivan's sign-off in
the loop, not just a passing test suite:

- **Gate A** — approving CD-1…CD-10 and approving that Phase 0 runs at all
  (`TODO.md`, "Now").
- **`WP-S1`** — Ivan hand-labels the expected subagent tree per captured session.
- **`WP-S5`** — Ivan signs off that the rendered tree nesting is correct (the "G0.3
  tree smoke gate").
- **`WP-S7`** — the GO / CONDITIONAL-GO / NO-GO verdict itself, which "gates all of
  Phase 1."

## The merge-blocking bar: Global Definition of Done

Every WP, in every phase, is held to the same bar
([`development-plan.md`](../../analysis/development-plan.md) §8):

- Touched code passes **typecheck + lint + tests**; coverage stays **>90%** — the gate
  is **merge-blocking from Phase 1 onward**, not a soft target added later. *(As built the
  bar is stricter than this clause and the enforcement arrived late: the threshold is 100,
  not 90, in all five packages; and the branch-protection rule that turns a red run into a
  withheld merge button did not exist until 2026-08-25. It exists now — `main` requires the
  `ci` check — so the clause holds for a contributor, but not for the repository owner,
  since `enforce_admins` is deliberately off in a single-maintainer repository. Both halves
  of that are covered below, in
  [the standing correction](decisions/README.md#a-standing-correction-merge-blocking), and on
  [Testing & quality](testing.md) §6.1.)*
- No security invariant is weakened: loopback-only bind, mandatory-token-or-fail-startup,
  SSE same-origin, no subprocess spawner, no SSRF, secrets never in SQLite/SSE/logs.
- Ground-truth tokens are **read, never inferred**; every displayed dollar traces to
  (tokens × a dated priced model).
- No all-rights-reserved code is copied (clean-room reimplementation for the
  all-rights-reserved reference projects; attribution for the two whose licenses permit
  copying), verified by the CI provenance scan.
- A `WORKLOG.md` entry is appended for each meaningful WP; AI-harness files stay
  git-excluded.

The **coverage gate** specifically is not deferred: Phase 1's exit gate requires
it "green & blocking" (`WP-X5`, `WP-F3`/`WP-F4`), meaning a PR that drops coverage
below the threshold is rejected by CI, demonstrated as such, before any ingest feature
code is written. `WP-F7`'s security-contract tests and `WP-F5`/`WP-F6`'s static
no-spawner/no-SSRF/license gates land in the **same phase**, deliberately, so security
and coverage are live "from commit one," never bolted on at the end. Full mechanics —
the golden fixture corpus, the three P0 reconciliation tests, and the 12-scenario
negative catalogue — are covered on [Testing & quality](testing.md).

**How that reads against what shipped, on 2026-08-15 — with the enforcement half re-checked
on 2026-08-25.** The threshold is not >90% — it is 100 for lines, branches, functions and
statements in `apps/server`, `apps/web`, `packages/core`, `packages/shared` and
`packages/test-fixtures`, and all five currently hold it. The bar was raised rather than met
because a 90% bar on a package sitting at 100% quietly licenses a ten-point regression,
which is the opposite of a gate. Three separate cheats that can manufacture such a figure —
an ignore pragma, a lowered threshold, an added `exclude` — are each blocked by a test that
reads the config and the sources as *text* and never imports them, so a mock cannot satisfy
it. The "blocking" half shipped last, and separately: `.github/workflows/ci.yml` runs the
security gate, typecheck, lint, format check, the web production build, the full suite with
its coverage thresholds, and the license gate on every push and pull request, and until
**2026-08-25** this paragraph said that enabling a required status check on `main` was an
owner action that had not been taken. It has since been taken. `main` now requires the `ci`
check — lowercase `ci`, the job id in the workflow, not its `CI` display name — and
force-pushes to `main` and deletion of `main` are refused for everyone. The single exemption
is deliberate: `enforce_admins` is off, because agenthropic has one maintainer whose normal
working mode is a direct push to `main`, and turning it on would lock the sole maintainer
out of their own repository. So a red run withholds the merge button from a contributor, not
from the repository owner. Verify with
`gh api repos/IvanBBaev/agenthropic/branches/main/protection --jq '{contexts: .required_status_checks.contexts, enforce_admins: .enforce_admins.enabled}'`
→ `{"contexts":["ci"],"enforce_admins":false}`; the full write-up is
[the standing correction](decisions/README.md#a-standing-correction-merge-blocking). See
[Testing & quality](testing.md) §6.1 for the mechanism and its three honest gaps.

_Amended 2026-09-30 (owner decision D15(a)):_ "demonstrated as such" is still **owed**. No PR
has yet been blocked by a coverage drop. The demonstration will be one throwaway PR that
lowers coverage, its red `ci` run recorded, then closed unmerged — opened only on the
owner's separate go-ahead.

_Amended 2026-10-29:_ demonstrated — PR #2 failed the required `ci` check on the coverage
thresholds alone, was blocked from merging and closed unmerged
([record](https://github.com/IvanBBaev/agenthropic/blob/main/docs/measurement/d15-coverage-gate-demo.md)).

## WORKLOG discipline

Every project keeps a local `WORKLOG.md` — a session journal appended after each
meaningful task. It is git-excluded (see [Version-control
conventions](#version-control-conventions)), so it never appears in the public repo or
on this docs site; it exists purely as the project's own audit trail of what was done
and why. `WP-X10` — "WORKLOG discipline: template + presence check" — is the WP that
formalizes this as a checked convention rather than an informal habit: a template plus
a presence check that a WP isn't considered closed without a corresponding entry
([`TODO.md`](https://github.com/IvanBBaev/agenthropic/blob/main/TODO.md), [`development-plan.md`](../../analysis/development-plan.md)
Track X). It is one of only two dep-free work packages in wave 1 (alongside `WP-S1`),
so it is actionable immediately, ahead of any scaffold.

> **Amended 2026-09-30 (owner decision D16(a)).** There is **no presence check**, and
> none will be built: the clause was dropped from `WP-X10`. `WORKLOG.md` is
> git-excluded, so a check tracked in this repository and run in CI can never see the
> file it would be checking. What remains is the template and the habit: an entry is
> an attestation by whoever did the work, never something CI can verify.

## Version-control conventions

Two rules apply to **every** commit in this repository, stated as-is in the project's
own `CLAUDE.md`:

- **No AI attribution in git history.** No `Co-Authored-By` trailers for an AI agent,
  no "Generated with …" lines in commit messages or PR descriptions.
- **Never commit or push without an explicit ask.** An agent completing a WP does not
  get to merge itself — a human (or an explicit instruction in the working session)
  authorizes the commit and the push.

A practical consequence for anyone cloning the repo fresh: **`CLAUDE.md`, `WORKLOG.md`,
`.claude/`, and `docs/ai/` are all git-excluded** (via `.git/info/exclude`, not
`.gitignore` — so the exclusion rule itself isn't committed either). If you're reading
this docs site, that's exactly what you're seeing: the durable design and process
documentation, republished from those local-only sources into `docs/site/`, without
the harness files themselves ever entering git history.

## Licensing & provenance

Per-artifact licensing is a canonical decision (CD-9), enforced by a CI provenance/
license scan, not left to reviewer memory: reference-project patterns copied from the
two permissively-licensed projects are attributed; patterns adapted from the three
all-rights-reserved-by-default reference projects are **clean-room reimplemented**
(never viewing their source while writing the equivalent). `WP-F6` is the WP that makes
a non-allowlisted dependency license fail CI red. Full rule, the per-project
attribution table, and the scan mechanics live on
[Licensing & provenance](licensing.md).

## Decisions and governance

The ten canonical decisions (CD-1…CD-10) plus the two load-bearing ones (LB1 ingest
primacy, LB2 personal-first/commercial-clean) are the constitution this whole plan
decomposes from. All twelve are now recorded as ADRs, alongside a thirteenth covering
the docs-site generator and a fourteenth on where usage labels are stored, using the standard template at
[`decisions/_adr-template.md`](decisions/_adr-template.md); the indexed set lives at
[Decisions](decisions/README.md). Those ADRs are **append-only**: where the build
diverged from the decision, the divergence is added as a dated as-built section and the
original decision text is left standing, because an ADR that is edited to match reality
stops being a record of what was decided. Repository governance — the security-report
path, code of conduct, and issue/PR templates — is documented on
[Governance](governance.md); one of those artifacts (`CODE_OF_CONDUCT.md`) does not exist yet,
and that page says so.

## See also

- [Testing & quality](testing.md) — the golden fixture corpus, the three P0
  reconciliation tests, the 12-scenario negative catalogue, and the coverage gate in
  detail.
- [Licensing & provenance](licensing.md) — the clean-room vs. attribution rule and the
  CI scan.
- [Decisions](decisions/README.md) — the ADR set for CD-1…CD-10 and LB1/LB2.
- [Governance](governance.md) — security-report path, code of conduct, issue/PR
  templates.
- [Roadmap](../guide/roadmap.md) — the phase-by-phase build sequence this guide's
  WPs slot into.
- [Security model](../security/model.md) — the invariants every WP's Done-when is
  checked against.
- [`development-plan.md`](../../analysis/development-plan.md) — the full 75-WP
  catalog, dependency DAG, waves, and Global Definition of Done (§8).
- [`TODO.md`](https://github.com/IvanBBaev/agenthropic/blob/main/TODO.md) / [`DONE.md`](https://github.com/IvanBBaev/agenthropic/blob/main/DONE.md) — live open work and
  completed milestones.
