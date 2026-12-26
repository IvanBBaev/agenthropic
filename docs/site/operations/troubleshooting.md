# Troubleshooting

This page walks through four operational edge cases agenthropic's design is
explicitly built to survive — a session or agent that appears **stuck**, a subagent
process that **crashes without ever sending `SubagentStop`**, a session that hits a
**mid-session context compaction (`PreCompact`)**, and **two Claude Code instances
running concurrently** — and states, for each one, exactly what the source documents
commit to doing about it. The key takeaway: agenthropic is designed to fail **toward
visible uncertainty, never toward silent wrongness** — a hung agent becomes an
explicit `unknown`, not a permanently green "working" light; a compacted session's
cost history is **preserved and repriced**, never silently reset or double-counted.
This page was written in the **pre-Phase-0 bootstrap phase**, when no server code was
scaffolded and every mechanism below was a **locked design commitment and a
Phase-0/Phase-3 build target**. *(Resolved 2026-07 — implementation began 2026-07-11;
the missing-`Stop` watchdog, the compaction repricing, and the polling ingest watcher
are now running, test-proven code. See the as-built update in the status block below
and the per-section notes; the original design-intent text is kept as the record of
what was committed before any code existed.)*

Sections 1-4 are those four design commitments, each annotated with what actually
shipped. Sections 5-7 are newer and of a different kind: they are an **as-built
operator reference** — how to read `/api/health`, how to read the ingest log when a
transcript is skipped or a session is quarantined, and what retention is and is not
deleting today. They describe code that exists and were written from it.

To check whether an installation is wired up at all (token, hooks, file modes), run
`pnpm run cli doctor` first: see [Checking an installation with `doctor`](doctor.md).

## Status of this page

> **Bootstrap phase, no code shipped.** Consistent with
> [`docs/site/STYLE-GUIDE.md`](../STYLE-GUIDE.md)'s rule to say plainly when something
> is undecided rather than gloss over it: this page is tracked in the docs plan as
> `DOC-S5`, explicitly flagged **"partial — deepens once code lands"** (`docs/DOCS-PLAN.md`).
> Nothing described below is an observed runtime behavior; it is the documented,
> sourced *design intent* for each pathology, gated behind the Phase-0 feasibility
> spike's GO/CONDITIONAL-GO verdict (`CD-8`) and, for the missing-`Stop` and
> `PreCompact` mechanisms specifically, Phase 3 of the [roadmap](../guide/roadmap.md).

> **Update — 2026-07 (as built).** The code landed (implementation began 2026-07-11)
> and three of the four mechanisms are now **running, test-proven behavior**:
>
> - **Missing-`Stop` watchdog (`WP-IN12`): built.** `apps/server/src/ingest/watchdog.ts`
>   sweeps every non-terminal agent and flips a stale one to an explicit `unknown` —
>   never a guessed `completed`. The window is **minutes, not ~15 s**:
>   `DASHBOARD_WATCHDOG_MINUTES`, default 10, a PROVISIONAL constant. The schema gap
>   flagged below is closed — migration 4 ships the five-value `CHECK`
>   (`'working','waiting','completed','error','unknown'`).
> - **`PreCompact` repricing (`WP-C4`/G0.2b): built, and the open question resolved
>   toward JSONL.** The transcript does carry usable compaction boundaries; the
>   baseline is parsed from the JSONL substrate (rows flagged
>   `is_compaction_baseline = 1` — the shipped name for the sketched
>   `is_precompact_baseline`), and repricing holds a delta-of-approximately-zero
>   invariant against the oracle. No hook-time snapshot was needed.
>   *(Amended 2026-09-30, owner decision D19(a): no row is ever flagged `1`. The column is
>   **reserved** — written as `0`, read by nothing — and the baseline lives only in the
>   repricer, `packages/core/src/cost/compaction-repricing.ts`, at analysis time.)*
> - **Stuck-transcript detection: built as a polling watcher, deliberately without
>   `fs.watch`.** `apps/server/src/ingest/corpus-watcher.ts` polls (default 3000 ms,
>   PROVISIONAL) with an `lstat`-only fingerprint and re-ingests changed sessions
>   whole. The `fs.watch`-plus-safety-net shape described in §1 was **not** built —
>   the safety net became the only mechanism, which is simpler and has no
>   missed-event mode.
> - **Two concurrent instances:** still schema-level only, with one honest
>   correction — the shipped uniqueness on `orchestration_edges` is
>   **session-scoped** (`UNIQUE (session_id, parent_agent_id, child_agent_id)`), not
>   the per-`instance` key sketched in §4; `instance`/`host_id` shipped `NOT NULL`
>   as promised. Concurrent instances do not collide because they never share a
>   `session_id`.
>
> Per-section notes below mark the details; the original text is kept as the design
> record.

## The four edge cases at a glance

| Symptom | Mechanism | Target outcome | Owning work | Status |
|---|---|---|---|---|
| A session/agent appears to have stalled — no forward progress, but no clean stop either | *(As built)* Polling ingest watcher (`corpus-watcher.ts`, default 3000 ms, PROVISIONAL) + the `WP-IN12` staleness sweep — **no `fs.watch`**; the design-basis sketch was ~15 s transcript-interrupt marker + idle-timeout fallback via `fs.watch` with a polling safety net | Flags the stall as an explicit signal instead of leaving the UI showing silent, indefinite "working" | Pattern named in `ai/DESIGN.md` §6 (`hoangsonww` graft); landed as the polling watcher + `WP-IN12` (§1 below) | **Built** (polling shape, not `fs.watch`) |
| A subagent process crashes and never emits `SubagentStop` | Missing-Stop watchdog + unknown-state rule | `agents.status` → explicit `unknown` within the watchdog window (`DASHBOARD_WATCHDOG_MINUTES`, default 10, PROVISIONAL), never a permanent `working` | `WP-IN12` — `apps/server/src/ingest/watchdog.ts` | **Built**; migration 4's `CHECK` includes `'unknown'` (§2 below) |
| A session hits `PreCompact` mid-session (context window rewritten) | Compaction-baseline preservation + repricing | Reprices to **baseline + post-compaction spend**, matching the JSONL oracle (delta ≈ 0 invariant) | `WP-C4` — `packages/core/src/parser/compaction.ts` + `packages/core/src/cost/compaction-repricing.ts` | **Built**; `G0.2b` resolved toward JSONL markers (§3 below) |
| Two Claude Code instances run at the same time | Phase-0 hand-labeled corpus pathology + the `instance`/`host_id` key on `orchestration_edges` | Hierarchy correctness (≥95% gate) holds even with two overlapping instances in the corpus; edges are tagged per-instance | `WP-S1` (corpus capture), `WP-D7` (schema column) | Schema key shipped (`instance`/`host_id` `NOT NULL`; uniqueness is session-scoped, §4); hand-labeled ratification still pending (spike numbers PROVISIONAL); no runtime-detection mechanism built or described |

## 1. Stuck session — the watchdog pattern

**What "stuck" means here:** a session or agent that is still nominally `working` but
has stopped producing new events — no tool calls, no transcript growth, no lifecycle
hook — for long enough that treating it as still-live would mislead an operator
watching the dashboard.

`ai/DESIGN.md` §6 names the pattern to copy, verbatim:

> Copy `hoangsonww`'s stuck-session watchdog idea (~15 s: transcript-interrupt
> marker + idle-timeout fallback; `fs.watch` with a polling safety net).

Breaking that down into its stated parts:

- **A ~15-second window** — the borrowed starting point for how long a session can go
  quiet before the watchdog acts. The sources do not state that this number has been
  independently validated against agenthropic's own data; it is the value named in the
  design basis as the pattern to copy, not a tuned or Phase-0-confirmed constant.
- **A transcript-interrupt marker** — a signal derived from the JSONL transcript
  itself going quiet or being interrupted.
- **An idle-timeout fallback** — a second, independent trigger so the watchdog does
  not depend on only one signal source.
- **`fs.watch` with a polling safety net** — the implementation shape: an
  event-driven file watcher on the transcript file, backed by a periodic poll so a
  missed or unreliable `fs.watch` event does not leave the watchdog permanently blind.

> **As built:** the shipped implementation dropped `fs.watch` entirely — there is no
> `fs.watch` call anywhere in the codebase. The "safety net" became the only
> mechanism: `apps/server/src/ingest/corpus-watcher.ts` polls the corpus on a fixed
> interval (default **3000 ms**, PROVISIONAL), fingerprints transcripts by `lstat`
> only, and re-ingests a changed session whole. This is deliberately simpler than the
> sketch — a pure poll has no missed-event failure mode, so it needs no second
> mechanism to guard it. The **~15 s window did not ship either**: staleness is judged
> by the `WP-IN12` sweep in `apps/server/src/ingest/watchdog.ts` against
> `DASHBOARD_WATCHDOG_MINUTES` (default **10 minutes**, PROVISIONAL — chosen for a
> dashboard that observes long-running agent sessions, not the borrowed
> interrupt-detection constant).

```
                 ┌─────────────────────────┐
                 │  agent/session: working  │
                 └────────────┬─────────────┘
                              │  fs.watch (event-driven)
                              │  + periodic poll (safety net)
                              ▼
                 ┌─────────────────────────┐
                 │ transcript still growing?│
                 └───────┬─────────┬────────┘
                     yes │         │ no, for ~15s
                         ▼         ▼
                   stays working   watchdog fires:
                                   transcript-interrupt marker
                                   OR idle-timeout fallback
```

`docs/site/architecture/glossary.md` restates this same pattern under its **Watchdog**
entry and is explicit that the "[d]eployed behavior (not yet built) and the exact
target state name" belong on this page — which is the honest position: the *general*
stuck-session detection idea is named in `ai/DESIGN.md` §6, but the development plan's
only work package that is explicitly labeled a "watchdog" is `WP-IN12`, and `WP-IN12`
is scoped narrowly to the missing-`SubagentStop` → `unknown` rule (§2 below), not to
the broader transcript-interrupt/idle-timeout/`fs.watch` mechanism described here.
Whether `WP-IN12` is meant to be the concrete implementation vehicle for this general
pattern, or whether the two are separate mechanisms that happen to share the word
"watchdog," is **not stated in any source document** — flagged as open rather than
assumed either way (see [Open items](#open-items-not-yet-built) below).

> **As built, the answer is: two cooperating mechanisms, neither of them `fs.watch`.**
> The *ingest watcher* (`corpus-watcher.ts`) notices transcript growth by polling and
> keeps the projections fresh; the *status watchdog* (`watchdog.ts`, `WP-IN12`)
> notices the *absence* of growth and flips a stale non-terminal agent to `unknown`.
> The general transcript-interrupt/idle-timeout/`fs.watch` pattern quoted above was
> the design basis both descend from, but no component implements it as written.

## 2. Crashed session with no `Stop` — the agent is marked `unknown`

**The failure mode:** a subagent (or main agent) process dies — crash, force-kill, a
host reboot — before Claude Code ever emits its `SubagentStop` lifecycle hook. Without
an explicit rule, the agent's `agents.status` row would stay `working` forever, even
though nothing is actually running.

`docs/analysis/development-plan.md`'s Track IN table names the fix directly:

> **`WP-IN12`** (backend, size M, deps `IN7`, `S5`) — **Missing-Stop watchdog +
> unknown-state rule.** A missing `SubagentStop` → **"unknown"** within the window,
> never a permanent "working".

`docs/analysis/concept-analysis-v2.md` §6 states the same rule as an acceptance
criterion for the whole system, not just a nice-to-have:

> A missing `SubagentStop` → explicit **"unknown"** state within the watchdog window,
> never a permanent "working".

[Ingest & reconciliation](../architecture/ingest-reconciliation.md) §8 frames why this
matters at the level of the reconciliation contract (`CD-3`): interim liveness comes
from hooks, but hooks can simply stop arriving. The fail-safe direction is fixed even
though the mechanism isn't fully built: *"an agent can never appear falsely alive
forever; it can only ever fail toward visible uncertainty."*

```
   SubagentStart / working
            │
            ▼
      ┌───────────┐   SubagentStop arrives in time   ┌────────────┐
      │  working  │ ────────────────────────────────▶│ completed  │
      └─────┬─────┘                                    └────────────┘
            │
            │  watchdog window elapses, no SubagentStop
            ▼
      ┌───────────┐
      │  unknown  │   ◄── target state per WP-IN12 / concept-analysis-v2 §6
      └─────┬─────┘
            │
            ?   late SubagentStop or JSONL final arrives afterward —
            │   revert to completed, or stay flagged?
            ▼
       NOT YET DECIDED (concept-analysis-v2 §7, open question 5)
```

> **As built:** two corrections to the diagram. First, its entry label
> "`SubagentStart`" is not a real hook — the shipped hook set
> ([hook ingestion](../architecture/hooks.md)) is four events (`UserPromptSubmit`,
> `Stop`, `SubagentStop`, `PreCompact`); a subagent's existence and `working` state
> come from the JSONL transcript, not from a start hook. Second, the "NOT YET
> DECIDED" leg now has an answer in running code: the watchdog
> (`apps/server/src/ingest/watchdog.ts`) treats `unknown` as **terminal** and never
> flips it again itself. A late *hook* does revert it: `Stop` moves the main agent to
> `waiting` and `SubagentStop` moves the subagent to `completed`, because a live hook's
> evidence is fresher than the row by definition (`applyAgentStatus` moves any differing
> status, `unknown` included). The JSONL transcript wins it back too: the ingest watcher
> re-ingests a changed session whole, and if the transcript's final record shows a real
> terminal state, that JSONL-derived status overwrites the watchdog's `unknown`. So: late
> `SubagentStop` hook → `completed`; late JSONL final → reverts to the transcript's truth.

**A concrete, citable reason this "deepens once code lands":** the `agents` table's
`status` column, per the verbatim DDL fixed in `ai/DESIGN.md` §4 and reproduced on
[the data model page](../architecture/data-model.md), is a four-value `CHECK`
constraint today:

```sql
status TEXT CHECK(status IN ('working','waiting','completed','error')),
```

There is **no `unknown` value in that constraint as written**.
[The data model page](../architecture/data-model.md) flags this explicitly as a schema/roadmap
mismatch: *"the `status` `CHECK` constraint... has no `unknown` value. But the
missing-`SubagentStop` watchdog rule that `WP-IN12` implements... states: 'A missing
`SubagentStop` → explicit "unknown" state...' As written, the verbatim DESIGN §4 DDL
cannot represent that state. This table's `CHECK` constraint will need `unknown` added
before `WP-D6`/`WP-IN12` land."* Until that migration happens, this rule is a stated
requirement with no schema to hold its result — a concrete example of remediation
detail that literally cannot be filled in before the corresponding code (and a schema
change) lands.

> **As built: this gap is closed.** Migration 4 in
> `apps/server/src/db/migrations.ts` ships the `agents` table with the five-value
> constraint —
> `status TEXT CHECK (status IN ('working','waiting','completed','error','unknown'))`
> — so the watchdog's verdict has a schema slot from day one; no follow-up migration
> was needed. The four-value DDL quoted above is the pre-code design sketch this page
> was correctly flagging.

**Also unresolved:** whether a watchdog-set `unknown` state reverts to `completed`
once a late `SubagentStop` or the JSONL final record eventually arrives, or whether it
stays permanently flagged as `unknown` for operator review. `docs/analysis/concept-analysis-v2.md`
§7 lists this as its fifth open Phase-0 question, verbatim: *"once a late
`SubagentStop` or the JSONL final arrives, does a watchdog-set 'unknown/stale' revert
to completed or stay flagged? Needs an explicit state-transition rule."* No source
document answers this either way — do not assume a reversion behavior that has not
been decided. *(Resolved in code: a late hook and a late JSONL final both revert
it — the hook to its observed terminal (`Stop` → `waiting`, `SubagentStop` →
`completed`), the transcript to its own truth through whole-session re-ingest. See the
as-built note under the diagram above.)*

Finally, "crashed-no-Stop" is not a hypothetical: it is one of the four named
pathologies the Phase-0 hand-labeled corpus is required to capture as a real session,
per `WP-S1`: *"≥3 real sessions incl. **crashed-no-Stop**, deep nesting, mid-session
PreCompact, two concurrent instances; each captured as paired JSONL + hook log;
Ivan-labeled expected tree per session"* (`docs/analysis/development-plan.md`). The
hierarchy-correctness gate this feeds is ≥95% against that same labeled corpus
(`docs/analysis/concept-analysis-v2.md` §6) — so this rule has to work against a real
crash, not just a synthetic test case, before Phase 3 can ship it.

## 3. Mid-session `PreCompact` — the cost baseline is preserved, not lost

**The failure mode:** Claude Code can rewrite (compact) a session's context window
mid-session. A naive costing scheme that only tracks a running token total risks
losing or double-counting history at that rewrite boundary — named directly as
negative scenario 6 in `docs/analysis/concept-analysis-v2.md` §3: *"coarse token
costing... misprices after PreCompact."*

The fix is structural. `docs/analysis/development-plan.md`'s Track C table names it:

> **`WP-C4`** — Compaction-baseline preservation + RE-pricing across PreCompact. A
> `PreCompact` session reprices to **baseline + post-compaction spend**, matching the
> oracle.

`docs/analysis/concept-analysis-v2.md` §6 states the same outcome as an acceptance
criterion: *"a session that hit PreCompact still reprices correctly against its
preserved baseline."* [The cost model page](../architecture/cost-model.md) §6 restates
this in full and notes it is one of two v1-only test cases added on top of the
negative-test catalogue (the other being compaction-mid-session hierarchy handling,
concept-analysis-v2 §4.3).

```
  pre-compaction spend        PreCompact event        post-compaction spend
 ───────────────────────►  ┌──────────────────┐  ───────────────────────►
   (tokens × dated price)   │ baseline preserved│    (tokens × dated price)
                            │  (token_usage row) │
                            └──────────────────┘
                                      │
                                      ▼
                total reprice = preserved baseline + post-compaction spend
                                (WP-C4; matches the JSONL oracle exactly)
```

[The data model page](../architecture/data-model.md) carries an illustrative,
not-yet-finalized `is_precompact_baseline` column on `token_usage` as one way this
preservation could be represented; `docs/analysis/development-plan.md`'s `WP-S6`
("G0.4 token-reconciliation probe") is scoped to empirically "capture the PreCompact
baseline" from real corpus sessions as validation input **before** `WP-C4` is built —
i.e. the mechanism is deliberately proven on real data first, not designed in the
abstract.

> **As built:** the column shipped as **`is_compaction_baseline`** (migration 6,
> `apps/server/src/db/migrations.ts` — `INTEGER NOT NULL DEFAULT 0` on
> `token_usage`), a slight rename of the sketch above. Compaction boundaries are
> detected in the pure parser (`packages/core/src/parser/compaction.ts`) from the
> JSONL transcript itself, and repricing lives in
> `packages/core/src/cost/compaction-repricing.ts`, holding the
> baseline-plus-post-compaction total to a delta-of-approximately-zero invariant
> against the JSONL oracle. No hook-time snapshot exists — the `PreCompact` hook
> contributes liveness only; it carries no status verdict the way `Stop` and
> `SubagentStop` do.
>
> *Amended 2026-09-30 (owner decision D19(a)):* the column is **reserved**. The writer
> inserts `0` on every row and nothing reads it; the baseline is never stored, only
> recomputed by the repricer at analysis time.

**What is genuinely undecided:** whether the JSONL transcript itself carries
pre/post-compaction markers precise enough to reconstruct the baseline after the fact,
or whether the baseline must instead be **snapshotted at hook time**, is an open
Phase-0 question. `docs/analysis/concept-analysis-v2.md` §7 states it as open question
4: *"does the log carry pre/post-compaction markers that let `token_usage` preserve a
repriceable baseline, or must it be snapshotted at hook time?"* (`G0.2b`). Until that
probe runs, "compaction reprices correctly" is the target contract this page and the
cost model page describe — not a confirmed implementation mechanism. *(Resolved
2026-07 — the JSONL branch won: the transcript's compaction markers proved usable,
the baseline is parsed from JSONL, and no hook-time snapshot was built. One
sub-question remains open in the code itself: which segment a usage row sitting
exactly on a compaction boundary is assigned to.)*

Like crashed-no-Stop, "mid-session PreCompact" is one of the four pathologies the
Phase-0 corpus (`WP-S1`) is required to capture as a real, hand-labeled session, so
this repricing rule is validated against an actual compaction event, not only a
synthetic one.

## 4. Two Claude Code instances running concurrently

**The scenario:** two separate Claude Code processes are active at the same time —
for example, two terminal sessions on the same Mac Mini, or (per `ai/DESIGN.md` §4's
forward-looking fleet-aggregation language) two different hosts. `WP-S1`
(`docs/analysis/development-plan.md`) names this explicitly as one of the four
pathologies the Phase-0 hand-labeled corpus must capture as a real, paired
JSONL-plus-hook-log session: *"≥3 real sessions incl. crashed-no-Stop, deep nesting,
mid-session PreCompact, **two concurrent instances**."* The same hierarchy-correctness
acceptance gate applies here as for the other three pathologies — `docs/analysis/concept-analysis-v2.md`
§6: *"Hierarchy correctness ≥95% vs a labeled golden corpus of ≥3 real sessions
including crashed-no-Stop, deep nesting, mid-session PreCompact, two concurrent
instances."*

This is honestly the thinnest-sourced of the four edge cases: **no document in scope
describes a specific runtime detection or resolution mechanism for two instances
colliding** (no described operator warning, no described conflict-resolution
algorithm). What *is* sourced is the schema-level disambiguation key that would make
such a collision representable rather than silently merged.
[The data model page](../architecture/data-model.md) reproduces the `orchestration_edges` DDL with two
distinct, both-`NOT NULL` columns:

```sql
CREATE TABLE orchestration_edges (
  ...
  instance           TEXT NOT NULL,   -- which Claude Code process/instance produced this
  host_id            TEXT NOT NULL,   -- which machine — the fleet-aggregation hedge
  ...
  UNIQUE(parent_agent_id, child_agent_id, instance)   -- idempotent: dup edge -> 1 row
);
```

`instance` — "which Claude Code process/instance produced this" — is the column that
specifically corresponds to disambiguating two Claude Code processes running at once,
as distinct from `host_id`, which `ai/DESIGN.md` §4 documents as existing for
*future cross-machine fleet aggregation* rather than same-host concurrency. Both are
`NOT NULL` per `WP-D7`'s done-when (*"Non-null `instance`/`host_id`"*,
`docs/analysis/development-plan.md`), and the edge-uniqueness constraint is itself
scoped per-`instance`, not globally — so two concurrent instances producing what looks
like "the same" parent→child edge still land as two distinct, correctly-attributed
rows rather than colliding into one.

> **As built:** the shipped migration 5 (`apps/server/src/db/migrations.ts`) keeps
> `instance` and `host_id` as `TEXT NOT NULL` exactly as promised, but the uniqueness
> key landed differently from the sketch above: it is
> **`UNIQUE (session_id, parent_agent_id, child_agent_id)`** — session-scoped, with
> **no `instance` in the key**. The concurrency argument still holds, just one level
> up: two concurrent Claude Code instances never share a `session_id` (each session
> is its own transcript file with its own UUID), so their edges can never collide
> under a session-scoped constraint; `instance`/`host_id` remain attribution columns,
> not disambiguators. Edge `source` provenance
> (`tool_use`/`directory`/`task_notification`/`queue_operation`, plus the
> `legacy_explore` heuristic join added by migration 13) is stored per row
> and served verbatim by the API, so inferred edges stay distinguishable from
> observed ones.

Beyond that schema-level hedge, the sources do not go further: there is no described
mechanism for, say, warning an operator that two instances are running, or for merging
their trees in a dashboard view. Treat "two concurrent instances" as **validated by
the Phase-0 golden-corpus gate**, not yet described as a distinct operational
remediation — this is explicitly one of the facts this page cannot source beyond what
is stated above (see [Open items](#open-items-not-yet-built)).

## 5. Reading `/api/health`

`/api/health` is the first thing to look at when the dashboard seems wrong, and it is
built on a rule worth understanding before you read a response: **a field that cannot
be answered honestly is omitted, never faked.**

The endpoint sits behind the same auth gate as every other `/api/*` route, so a probe
needs the token:

```bash
curl -s -H "Authorization: Bearer $DASHBOARD_TOKEN" http://127.0.0.1:7341/api/health
```

Two fields are always present — `status`, which is `"replaying"` until the startup
replay pass finishes and `"ok"` after it, and `schemaVersion`. Everything else is optional:

| Field | Present when | What it means |
|---|---|---|
| `ingestSkips` | the server was built with ingest wiring and ingest is on | Cumulative per-reason counts of skip *events* since boot (§6): every time the corpus reader declined a file, so a file declined again on a later pass counts again (a live transcript over the size cap is re-skipped each time its session is re-read; `oversize: 3` can be one file). An empty object means "wired, and nothing has been skipped". |
| `ingest` | the server was built with ingest wiring and ingest is on | `"replaying"` between the loopback bind and the end of the startup replay, `"idle"` afterwards. A replay that a read error cut short is finished by the scheduled poll and stays `"replaying"` until that drains; if the next poll cannot read the corpus either, the phase ends there — so `"idle"` does not mean the corpus could be read. |
| `lastTickDurationMs` | at least one watcher pass has *finished* | Wall-clock duration of the last completed corpus pass. |
| `pollBackoffIntervals` | at least one watcher pass has *finished* | Poll intervals skipped after that pass so ingest does not run back to back (`0` for a fast pass, at most `9`). Stuck at a non-zero value means every pass is slow: compare `lastTickDurationMs` with `DASHBOARD_POLL_INTERVAL_MS`, and expect new data to show up that many intervals later than usual. *(Added 2026-11-19, OPS-16.)* |
| `crossSessionUsageCollisions` | the ownership-rule seam is wired (ingest is on) | Messages shared by two sessions since boot — skipped because an earlier-starting session owns them, or taken over from a later-starting one (DAT-15). A genuine `0` **is** reported here. |
| `sessionsExcluded` | the ingest-exclusions seam is wired | Sessions whose latest ingest attempt failed — each is either absent from every stored total or present in it only at an older extent than the corpus now holds (a session quarantined after a clean ingest keeps its last good pass), so dollar totals are a lower bound while this is non-zero. `status` stays `"ok"`: the server is surviving correctly, it is just not complete. *(Amended 2026-09-25 (OO): this used to say "counted nowhere".)* |
| `sessionsQuarantined` | the ingest-exclusions seam is wired | The subset of excluded sessions that will not be retried until the session's bytes or the pricing table change — the ones that need a human, typically a missing price. |
| `lastTickAt` | ingest is on and a corpus pass has finished | When the last corpus pass finished. Compare it with the poll interval (`DASHBOARD_POLL_INTERVAL_MS`): a value minutes old means the watcher has stopped ticking. *(Added 2026-11-08, R11.)* |
| `corpusTrouble` | ingest is on and the last pass could not read the corpus | `"read-error"` (the corpus root or a transcript could not be read; the log line says which) or `"no-corpus-root"` (the root does not exist — check `CLAUDE_PROJECTS_DIR`), or `"db-unavailable"` (the database could not be written — the log line carries the SQLite code; `SQLITE_FULL` means free disk space, `SQLITE_READONLY` a permissions or mount problem; ingest resumes by itself and no session is quarantined for it — *added 2026-11-19, OPS-13*). Disappears on the first clean pass. *(Added 2026-11-08, R11.)* |
| `lastBackupAt` | a backup exists | The newest successful backup: one this process wrote, or the newest `agenthropic-*.db` in the backups directory at boot. Older than a day means the daily backup is not landing. *(Added 2026-11-08, R11.)* |
| `lastBackupAgeSeconds` | a backup exists | Seconds since `lastBackupAt`, computed by the server at request time, so a probe needs no clock of its own. Over `86400` means the daily backup is not landing. *(Added 2026-11-19, OPS-17.)* |
| `lastMirrorAt` | `DASHBOARD_BACKUP_MIRROR_DIR` is set and holds a copy | The newest mirrored backup. Lagging `lastBackupAt` by a cycle or more means the copies are failing — read `lastMirrorError`. *(Added 2026-11-19, OPS-17.)* |
| `lastMirrorError` | the most recent mirror copy failed | That copy's error message; the full line is `database backup mirror failed: <message>` on stderr. `ENOENT` usually means the volume is not mounted — the server never creates the mirror directory. Disappears once a copy succeeds. *(Added 2026-11-19, OPS-17.)* |
| `lastBackupError` | the most recent backup attempt failed | That attempt's error message; the full line is `database backup failed: <message>` on stderr. Disappears once a backup succeeds. *(Added 2026-11-08, R11.)* |
| `dbBytes`, `walBytes` | the database file can be read | File sizes in bytes. A WAL that keeps growing means a checkpoint is being held back — usually a long read. *(Added 2026-11-08, R11.)* |
| `hookDeliveries` | always, on the real server | Hook deliveries since boot by outcome. A rising `unauthorized` count means a hook is sending a token the server does not accept — re-run the hook installer with the current `DASHBOARD_TOKEN`; the hook never shows this itself. A rising `failed` count means the append is failing; see the server log. *(Added 2026-11-08, R11.)* |
| `rssBytes` | always, on the real server | Resident memory of the server process. A cold replay peaked at 487–583 MiB in the September 2026 measurement (a smaller corpus than today); a value that keeps climbing on an idle server is worth a restart and a report. *(Added 2026-11-19, OPS-20.)* |
| `eventLoopLagP99Ms`, `eventLoopLagMaxMs` | the real server has taken its first sample | How late the event loop ran a 20 ms timer, over the last complete 60 s window. Single-digit milliseconds is idle. Hundreds of milliseconds means something held the loop — a large API answer, a cost analysis of a big transcript, or a write that waited for ingest to finish its own — and hooks and API requests waited that long. *(Added 2026-11-19, OPS-20. Amended 2026-12-25: ingest runs in a worker thread, so a replay pass or a session re-parse no longer shows here.)* |
| `sseClients` | always, on the real server | Open `/api/stream` connections. It should match the dashboard tabs you have open; a count that only grows means streams are not being released. *(Added 2026-11-19, OPS-20.)* |

The omissions carry information, and it is not the information a zero would carry.
`lastTickDurationMs` is the clearest case: the server code comments that *"no pass
yet" and "no seam" both OMIT the field — never a fake number*, because a reported `0`
reads as "the poll is instantaneous", which is the wrong fact in both situations. So
if you are watching poll duration climb toward the poll interval and the field simply
is not there, the answer is "no pass has completed yet", not "the pass took no time".

`crossSessionUsageCollisions` shows the same rule from the other side. When the seam
exists, a real zero is reported, because zero collisions is a fact worth stating; when
the seam does not exist the field disappears, because the server genuinely does not
know. The response schema is declared with `additionalProperties: false`, so a field
you do not recognise is a bug rather than an undocumented extra.

**A `"replaying"` status is a wait, not an error** *(amended 2026-10-01: until then
`status` stayed `"ok"` during the replay and only `ingest` said otherwise, so a probe
reading `status` alone concluded the numbers were final while the corpus was still being
re-read)*. The server binds first and replays the corpus after, so health answers during
the replay; a replaying server is healthy — it is answering requests — it is just not yet
current. The token screen says *"the server accepted this token and is replaying the
corpus, please wait"* and lets you in when the replay finishes; the header shows a
*replaying the corpus, please wait* chip and re-probes until it clears. Nothing to do
but wait; if it never clears, check the server log for the replay pass.

*(Since 2026-10-05.)* A re-probe that fails during the replay does not take the chip
down: it reads *the server was replaying the corpus when it last answered - the latest
check failed (...) and is being repeated*, and the page keeps asking until the server
answers `"ok"` (or rejects the token). When the replay ends, the open Cost, DAG and
Sessions views re-read by themselves, so figures fetched mid-replay do not outlive the
chip; an open session tree is left alone, because a session is ingested whole. The
page also asks health again whenever the event stream reconnects, so a server that was
restarted under an open tab shows the chip without a reload.

A replay that a read error interrupts *(since 2026-10-05)* keeps the status at
`"replaying"`: the log says `corpus replay: the corpus could not be read`, and the
scheduled poll picks the sweep up where it stopped, one capped pass per poll interval,
so the rest arrives more slowly than the boot loop would have delivered it. The status
turns `"ok"` when that sweep drains. If the very next poll cannot read the corpus
either, the status turns `"ok"` anyway — the wait must not become a lock-out — and the
dashboard opens on what did land; the log line is then the only sign that the corpus is
unreadable, so read it before trusting a total after a boot that printed it. The sessions
the sweep did not reach are still owed: they land through the scheduled poll, in the same
capped passes, once the corpus reads again — under an `"ok"` status, so the totals keep
growing after the status settled. Either ending is logged *(since 2026-10-08; until then
it was silent)*: `corpus replay: the scheduled poll finished the sweep a read error cut
short - health now says 'ok'.` when the sweep drains, or `corpus replay: the corpus still
could not be read on the next poll (<reason>) - the phase ends here and health says 'ok'
on what landed; ...` when the read error persists. A pass that threw after admitting its
chunk used to count that chunk as read *(fixed 2026-10-08)*: the retry skipped it, reported
the sweep drained, and the chunk landed only on a later plain pass.

**A per-session read answering `409`** (since 2026-10-01) means the corpus holds that
session but ingest rejected it. The body's `code` says which way: `ingest-failing` is
retried on the next pass and may clear by itself; `quarantined` needs a human —
typically a missing price (add it to the pricing table, which re-admits every
quarantined session at once) or a transcript that cannot be parsed (it is re-read when
the file changes). The body's `reason` is the sanitized failure; the errno and full
context are in the server log (§6). A `404` still means the session id is unknown.

One thing you might expect on health is **deliberately not there**, and one is there
only as a count *(amended 2026-11-08, R11: backup state was a third, and is now
reported)*:

- **Per-session ingest failure detail.** Health answers "is this process serving
  requests". One poisoned session does not make an otherwise healthy server degraded, and
  reporting it as a failure here would make health lie in the other direction — red for a
  condition the server is correctly surviving. So the failure is *counted*
  (`sessionsExcluded`, `sessionsQuarantined`, above) while `status` stays `"ok"`; the
  which-session-and-why goes to the server log and to the SSE stream every connected
  client is already listening on (§6).
- **Backup state** is no longer in this list: since 2026-11-08 (R11) `lastBackupAt` and
  `lastBackupError` report it. Retention state is still log-only. See
  [Scheduling, as built](backup-restore.md#scheduling-as-built).

## 6. Reading the ingest log — skips, quarantines and the one fatal

The corpus reader never silently drops a file. Every transcript it declines to read is
counted and logged, because a skipped transcript means that session's dollar totals
are **frozen at whatever was last ingested** — a number that looks perfectly normal
and is quietly wrong. Making the skip loud is the whole point.

There are eight skip reasons, and they fall into two groups:

| Reason | Group | What happened |
|---|---|---|
| `oversize` | read hazard | The file is larger than the per-file read cap (1 GiB by default; raise it with `DASHBOARD_MAX_FILE_MIB`, up to 4096) and was deliberately not read, or it is over 256 MiB and stays over that even with its long strings cut. When the file is a session's **main** transcript and the session still has subagent transcripts to read, the session is ingested and marked `partial` (`main-transcript-oversize`, with the skipped size) - see below. |
| `symlink` | read hazard | The path is (or was swapped to) a symlink; the open uses `O_NOFOLLOW`, so it failed with `ELOOP` rather than following the link out of the corpus. |
| `not-regular-file` | read hazard | The open descriptor turned out to be a directory or a character device — a TOCTOU re-check on the *open* file, not on the path. |
| `unreadable` | read hazard | Any other filesystem error (`EACCES`, `EIO`, …); the `code` is carried in the log line. |
| `empty-agent` | shape | A subagent artifact with no parseable content. |
| `empty-main` | shape | A main transcript with no parseable content. |
| `non-artifact` | shape | A file under a session directory that is not a transcript artifact at all. The `agent-<hex>.forked-skill.json` and `.forked-skill.marker.json` files hold only launch settings and are passed over without a report. |
| `duplicate-session` | enumeration | The same session UUID was found under more than one project slug; one deterministic reference is kept and the rest are recorded here. |
| `too-deep` | walk limit | A real directory under `<uuid>/subagents/**` sat deeper than `ReadLimits.maxDepth` (default 4, PROVISIONAL). The walk did not enter it, so nothing beneath it was read. |

**AMENDED 2026-09-23 (J-6).** Two corrections to the sentence above the table.

- **There are nine reasons, not eight.** `too-deep` is the ninth and is listed in the table
  above. Before it existed the walk simply returned at the depth limit, so every artifact
  beneath a too-deep directory was dropped without a counter - the silent drop this whole
  section exists to prevent. Only the substrate walk
  (`walkArtifacts`, `apps/server/src/corpus/disk-substrate.ts`) records it; the cheap
  change-detection walk in `apps/server/src/corpus/fingerprint.ts` still returns silently at
  the same depth, because it produces a fingerprint rather than a skip list.
- **There are four groups, not two.** The table already carried three when this was written
  (`read hazard`, `shape`, `enumeration`); `walk limit` is the fourth. The "two groups" count
  was wrong before `too-deep` landed and is corrected here rather than in place, so the
  original wording stays legible.

The union of record is `SkipReason` in `apps/server/src/corpus/fs-port.ts`; a count stated in
prose is a copy of it, never the source.

Two log-line shapes carry them, and both are worth knowing verbatim because they are
what you grep for:

```
corpus ingest: skipped <relative/path.jsonl> (<reason>[, <ERRNO>]) - this file's records are NOT in the dashboard totals (the session's other files, if any, still are).
corpus watcher: <n> file(s) skipped this pass; skips since boot: oversize=2, unreadable=1.
```

Both are **rate-limited to one line per five minutes** per distinct
`(file, reason, code)` — and likewise for the per-pass aggregate. That is not
log-tidying for its own sake: a permanently oversize transcript is re-skipped on every
poll tick, and one line every three seconds is exactly how an operator learns to
ignore a log. The counters behind the aggregate never rate-limit; they are the
`ingestSkips` object on `/api/health` (§5), so the cumulative truth is always
available even if you missed the lines.

**A partial session** (owner decision 1, 2026-10) is the visible half of an oversize skip.
If the file skipped as `oversize` is the session's main transcript `<uuid>.jsonl`, the
session's subagent transcripts are still ingested, and the session row carries
`partial_reason = 'main-transcript-oversize'` and `partial_skipped_bytes`. The dashboard
shows *"partial — main transcript too large to read; totals are a lower bound"* on the
session, and the cost view says how many partial sessions its totals include. What to do:
nothing is wrong with the database; the totals for that session are simply missing the
main transcript's usage. The cap is deliberate (PROVISIONAL) and is not raised per file.
The mark clears on the next ingest that reads the main transcript. An oversize main
transcript in a session with **no** subagent transcripts leaves nothing to ingest, so that
session has no row at all and is visible only through the skip line and `ingestSkips`.

**"N usage records could not be deduplicated and were excluded"** (owner decision 2, NN1)
means that many usage records in the session had no `message.id`. Dedupe is by
`message.id`, so a record without one cannot be told apart from a streamed retry of the
same message; it is excluded from every total rather than guessed at. Such records are
not an ingest failure and do not quarantine the session.

**"N transcript lines in M sessions could not be read and were skipped"** (OPS-14,
2026-11-19) is the cost view's note for lines that were not valid JSON. Usually this is
a write torn by a crash or a full disk, and sometimes a corrupted file. Since R13 such a
line is skipped and counted rather than failing the session. The session is ingested,
its readable lines are in every total, and the totals are a lower bound by whatever
usage the skipped lines held. The same count is `formatDrift.malformedLinesSkipped` on
`/api/health` (§5), and `/api/cost/summary` carries it as `malformedLinesSkipped` with
`sessionsWithMalformedLines`. The dashboard does not say which sessions are affected.
To find them, look for lines in `~/.claude/projects/**/*.jsonl` that do not parse as
JSON; a torn write is normally the last line of a transcript that was being written when
the process died. What to do: usually nothing, because a torn final line held at most
one record. If you repair or delete the bad line, the file's bytes change, the next
ingest re-reads the session, and the new census replaces the old count. Back up the
file first. Claude Code still owns it, and the dashboard never writes to it.

**A session that fails to ingest** is a different event from a skipped file, and gets
its own line:

```
corpus ingest failure: session <id> (attempt 2/3, will retry): <sanitized reason>
corpus ingest failure: session <id> (attempt 3/3, quarantined: re-read on a change, at most every 32 passes): <sanitized reason>
```

The retry budget is three consecutive failed passes, whether or not the file changed
between them; after that the session is quarantined. A quarantined session is re-read
only when its bytes change, and then on a cadence that doubles with every failed
re-read (1, 2, 4... passes, capped at 32), so a live transcript that ingest refuses
costs a bounded number of re-parses instead of one every poll. Each failed re-read
logs again as `attempt 3/3`. The budget survives a restart *(ARC-5, 2026-11-20)*: it is
persisted in the `ingest_failures` table, so a restarted server reports the same
`sessionsExcluded` / `sessionsQuarantined` before its first pass, and reads each restored
session once on that pass — one that now ingests is cleared, one that still fails keeps
its verdict. The verdict in the parentheses is the useful half —
`will retry` means the watcher intends another pass, `quarantined` means it will
wait for a change. The same report is
published on the SSE stream, so the dashboard can show it without log access, and the
reason is sanitized before it leaves the watcher: no absolute path, no transcript
content, no hook payload, length-capped.

**Corpus-wide trouble logs only on transitions**, never every tick:

```
corpus watcher: the corpus could not be read (<reason>) - the dashboard is stale until this clears.
corpus watcher: no corpus root resolved - nothing to ingest until one appears.
corpus watcher: the corpus is readable again - resuming normal ingest.
```

Entering trouble logs once, recovering logs once, and a steady state — healthy or
troubled — is silent. If you are diagnosing a stale dashboard, the absence of a recent
line means nothing has *changed*; scroll back for the entering-trouble line.

Note the distinction the code insists on: an **unreadable corpus root is not an empty
corpus**. A root whose listing fails says nothing at all about what it holds, so no
caller is allowed to treat it as "no sessions" — doing so would prune fingerprints and
answer "session not found" with total confidence about something the server does not
know. A root that has genuinely vanished (`ENOENT`) is the other case, and that one
really does hold no sessions.

**The one hard stop.** Every hazard above is survivable and gets swallowed into a skip
or a failure report. Exactly one condition is not: a path that resolves *outside* the
canonical corpus root — a traversal or symlink escape. That means a crafted or
compromised corpus, so the server logs and exits non-zero rather than skipping past
it:

```
FATAL: corpus containment violation - path "<candidate>" escapes the corpus root "<root>". A crafted or compromised corpus is a stop-everything signal; shutting down.
```

If you see this line, do not restart the server until you know why a path under
`~/.claude/projects` pointed somewhere else. The replay summary will carry a matching
`halted by a containment violation - see the FATAL line above` line; that is one
incident reported twice, not two.

## 7. Retention — what is deleting your data (the signed policy, and only that)

The short answer, as of 2026-09-10: **the daily pass prunes `events` rows older than 90
days and backup files older than 30 days, never below the newest 7, and nothing else.**
The retention mechanism is built and tested, its policy is the one the owner signed on
2026-09-08 (D3), and its runner is chained after each *successful* daily backup inside
its own try/catch — a failed prune is logged and never stops the backups. Boot logs a dry
run and deletes nothing; `0` in `DASHBOARD_RETENTION_EVENTS_DAYS` or
`DASHBOARD_RETENTION_BACKUP_DAYS` switches that rule off. `token_usage` is **never**
pruned in v1.0, and `DASHBOARD_RETENTION_TOKEN_USAGE_DAYS` is refused at startup. The
full account, including why the mechanism refuses to touch `events_raw` at all, is on
[backup & restore §4](backup-restore.md#4-retention-policy).

What belongs *here* is the operational residue, because it is the part that will
surprise someone reading dollar totals after a prune eventually runs.

`token_usage` is re-derived from the JSONL corpus, so it is tempting to assume a prune
is harmless — the data comes back on the next replay. It does not, reliably, and it
can come back more than once. A restart does **not** re-read unchanged transcripts: a
replay checkpoint is honoured while the session's row exists, and the prune never
touches that table. Two consequences, pointing in opposite directions:

- **An idle session's pruned rows stay gone.** Nothing re-reads its transcript, so the
  reclaim is durable and every dollar total covering that window is permanently lower.
  The only record of what was removed is the retention journal receipt.
- **A changed session's pruned rows come back.** Its fingerprint no longer matches, so
  it is re-read in full and the pruned rows are resurrected from the JSONL. A later
  prune removes and journals the same dollars again — which means summing journal
  receipts can **over-count** what retention actually took off the books.

Which side yields — invalidating the affected checkpoints inside the prune
transaction, or excluding pruned windows on re-ingest — is an open decision (OPEN-1).
Until it is made, both behaviours above are the shipped truth, and this page states
them rather than picking the more comfortable one.

**Old sessions stopped changing after a parser or pricing fix (R12).** Claude Code,
not agenthropic, deletes transcripts older than `cleanupPeriodDays` (default 30). The
projected rows survive — ingest never deletes a session because its JSONL is gone — but
there is nothing left to replay, so fixes reach only sessions whose files still exist.
Check the boot line `claude transcripts: cleanupPeriodDays=...`; a warning there means
the window is short. Raise it in Claude Code's `settings.json` (see
[getting started, step 6](../usage/getting-started.md#6-install-the-claude-code-hooks-and-reach-the-ui-over-a-tunnel))
and treat the backups as the record for anything already deleted.

**The database file did not get smaller after a prune.** Expected: SQLite keeps freed
pages for reuse, so the file stays at its high-water mark and new rows fill the gaps.
The daily cycle truncates the `-wal` file; the main file shrinks only through the
offline `db:vacuum` command — see
[backup & restore, *Reclaiming disk space*](backup-restore.md#reclaiming-disk-space--dbvacuum-r19-2026-11-08).

## Why remediation deepens once the code lands

This section was written before any code existed; the "concretely blocked" list it
carried is now resolved item by item:

- The `agents.status` `CHECK` constraint had no `unknown` value in the design-basis
  DDL. **Resolved:** migration 4 shipped the five-value constraint from the start;
  no follow-up migration was needed (§2).
- The `PreCompact` baseline-preservation mechanism (JSONL marker vs. hook-time
  snapshot) was an open Phase-0 probe (`G0.2b`). **Resolved toward JSONL:** the
  transcript's markers proved usable; the baseline is parsed, stored as
  `is_compaction_baseline` rows, and repriced with a delta-of-approximately-zero
  invariant (§3). *(Amended 2026-09-30, owner decision D19(a): the baseline is parsed and
  repriced at analysis time but not stored; `is_compaction_baseline` is reserved, written
  as `0` and read by nothing.)*
- Whether the general stuck-session watchdog and the `WP-IN12`-scoped missing-Stop
  rule were one mechanism or two was unstated. **Resolved as two cooperating
  mechanisms**, neither of them `fs.watch`: the polling ingest watcher and the
  `WP-IN12` status watchdog (§1).

What the pre-code text promised for "once code lands" has partly happened: the
watchdog window is now a concrete, configurable constant
(`DASHBOARD_WATCHDOG_MINUTES`, default 10 — still PROVISIONAL, i.e. chosen, not
empirically tuned), the compaction-baseline mechanism is finalized, and an `unknown`
agent is a real, visible state served by the API. Still pending: ratification of the
hand-labeled corpus numbers (the spike figures stay PROVISIONAL until then) and any
operator-facing remediation for a detected concurrent-instance collision — none has
been designed or built, and none was surfaced as needed (§4).

## Open items (not yet built)

- **Watchdog identity is unresolved.** `ai/DESIGN.md` §6 names a general
  transcript-interrupt/idle-timeout/`fs.watch` stuck-session pattern; the only
  work package explicitly called a "watchdog" in `docs/analysis/development-plan.md`
  (`WP-IN12`) is scoped narrowly to the missing-`SubagentStop` → `unknown` rule.
  Whether these are the same mechanism is not stated in any source (§1).
  *(Resolved as built — two cooperating mechanisms, neither of them `fs.watch`;
  see the §1 note.)*
- **The `~15 s` watchdog window is a borrowed starting point, not a validated
  constant.** No source states it has been tuned or confirmed against agenthropic's
  own data (§1). *(Superseded as built — the shipped window is
  `DASHBOARD_WATCHDOG_MINUTES`, default 10 minutes; still PROVISIONAL, i.e. chosen
  rather than empirically tuned, so the "not validated" caveat carries over to the
  new number.)*
- **State reversibility after `unknown` is an open question.** `docs/analysis/concept-analysis-v2.md`
  §7, open question 5: does a late `SubagentStop` or JSONL final revert an `unknown`
  agent to `completed`, or does it stay flagged? Unresolved (§2). *(Resolved as
  built — a late hook reverts it to its observed terminal (`Stop` → `waiting`,
  `SubagentStop` → `completed`) and a late JSONL final reverts it via whole-session
  re-ingest; see the §2 note.)*
- **Schema gap:** `agents.status`'s `CHECK` constraint (`working`/`waiting`/`completed`/`error`)
  has no `unknown` value yet, despite `WP-IN12` requiring one — needs a migration
  before `WP-D6`/`WP-IN12` land (§2; flagged first on
  [the data model page](../architecture/data-model.md)). *(Resolved as built —
  migration 4 shipped with `'unknown'` in the constraint.)*
- **`PreCompact` baseline mechanism is an open Phase-0 probe (`G0.2b`).** Whether the
  JSONL transcript carries usable pre/post-compaction markers, or the baseline must be
  snapshotted at hook time, is unanswered (§3). *(Resolved as built — the JSONL
  branch won; one sub-question, boundary-row segment assignment, remains open in
  code.)*
- **Two-concurrent-instances handling is thin.** Sourced only as a Phase-0
  hand-labeled corpus pathology (`WP-S1`) plus the `instance`/`host_id` schema key on
  `orchestration_edges`; no runtime detection or operator-facing remediation mechanism
  is described in any source in scope for this page (§4). *(Still open — the schema
  key shipped, but no runtime detection or remediation was built.)*
- **Retention vs. replay checkpoints is undecided (OPEN-1).** Whether a prune
  invalidates the affected replay checkpoints, or re-ingest excludes pruned windows,
  has not been chosen; until it is, an idle session's pruned rows stay gone and a
  changed session's come back (§7). The retention window and the backup cadence
  numbers are no longer PROVISIONAL — they are the policy the owner signed on 2026-09-08
  (D3). The redacted-field list is the one item on that list still carried as a default
  in code rather than as signed policy.
- **This page's target links** — [security model](../security/model.md),
  [threat model](../security/threat-model.md),
  [backup & restore](backup-restore.md),
  [testing & quality](../contributing/testing.md), and
  [Decisions (ADRs)](../contributing/decisions/README.md) — all already exist in the
  repository as of this writing.

## See also

- [Data model](../architecture/data-model.md) — the verbatim `agents` DDL, the
  `orchestration_edges` DDL with the `instance`/`host_id` columns, and the flagged
  `status` `CHECK`-constraint gap this page relies on.
- [Ingest & reconciliation](../architecture/ingest-reconciliation.md) — the `CD-3`
  reconciliation-precedence contract (tokens JSONL-authoritative, hooks supply interim
  liveness) that the missing-Stop rule sits inside.
- [The DAG moat](../architecture/dag-moat.md) — dual-path edge derivation (`WP-IN8`),
  which is what keeps `orchestration_edges` correct even when one signal path (a
  crashed subagent's hooks) goes silent.
- [Cost model](../architecture/cost-model.md) — the full `PricingProvider`/`CostEngine`
  contract and §6's treatment of compaction-baseline repricing.
- [Hook ingestion](../architecture/hooks.md) — the hook-event catalogue *(as built:
  four hooks are installed — `UserPromptSubmit`, `Stop`, `SubagentStop`, `PreCompact`
  — all treated uniformly as liveness signals; there is no dedicated per-event
  handling, and no `SubagentStart` hook exists)*.
- [Glossary & reference](../architecture/glossary.md) — the **Watchdog** and
  **Compaction baseline** term definitions, and the `unknown`-status open item restated
  from the status-enum table.
- [Roadmap](../guide/roadmap.md) — Phase 0's corpus capture and Phase 3's
  projection/DAG/cost work, where the mechanisms on this page are scheduled to land.
- [Security model](../security/model.md) and
  [threat model](../security/threat-model.md) — the security invariants (loopback-only
  bind, mandatory `timingSafeEqual` token, no request-driven spawner, no SSRF) that
  remain in force regardless of any operational state described on this page; nothing
  above implies relaxing them for debugging convenience.
- [Backup & restore](backup-restore.md) — the adjacent operations runbook for
  SQLite WAL backup/restore, retention, and redaction; a distinct topic from the
  liveness/costing edge cases covered here.
