# Data model

This page is the annotated SQLite schema reference for agenthropic: the append-only
`events_raw` substrate that every hook payload and every JSONL line lands in, the
deterministic `events` → `sessions`/`agents`/`orchestration_edges`/`token_usage`
projection built on top of it, `model_pricing`, and the Phase 5 alert/webhook tables
grafted from `hoangsonww`. The key takeaway: **the schema is a one-way pipeline, not a
two-store merge** — both ingestion sources write into one immutable, idempotency-keyed
log, and everything queryable (the subagent tree, the DAG, cost) is a pure, replayable
projection over that log, computed once at projection time rather than reconciled ad hoc
on every read (`concept-analysis-v2` CD-2). Only one table's DDL is fixed verbatim by the
design basis today — `agents` (DESIGN §4). Every other table below is a **reference
schema synthesized from the documented column-level decisions** in CD-4 and
[`development-plan.md`](../../analysis/development-plan.md) Track D/C/A; the literal
migrations land in `WP-D4`…`WP-D10`, `WP-C1`, and `WP-A2`, none of which are written yet —
the project is still in its pre-code bootstrap phase. Column names for raw token counts
and price rates are illustrative pending those migrations; every bucket dimension,
constraint, and invariant named in the tables is sourced.

> **Update — 2026-07 (as built).** The paragraph above described the pre-code state.
> Implementation began 2026-07-11, and the schema is now **real**: **twenty-one** ordered,
> idempotent, in-code migrations in `apps/server/src/db/migrations.ts` (thirteen when this
> note was first written; the ledger table below is current as of 2026-09-26), each applied inside
> a transaction that also records its id, name and a **sha-256 content checksum** in the
> runner's own `schema_version` table (running the runner twice applies nothing). The SQL
> blocks on this page have been replaced with the **actual migration DDL**; the original
> synthesized sketches are kept only where they document design rationale, clearly marked.
> Two structural differences from the design narrative matter throughout:
>
> - **`events_raw` receives hook events only.** JSONL is parsed by the pure parser
>   (`packages/core/src/parser`) and projected **directly** into
>   `sessions`/`agents`/`orchestration_edges`/`token_usage` in one transaction per session
>   (`apps/server/src/ingest/ingest-session.ts`) — the separate Normalizer/Projection stages
>   were never built. Hooks contribute **liveness only, never structure**.
> - **The alert/webhook tables exist since 2026-10-24** (migration 23, `alerts-core`),
>   built ahead of KC-5 by explicit owner override. They are populated only when
>   `DASHBOARD_ALERTS_CONFIG` names a config file; otherwise they stay empty. See
>   [Alert & webhook tables](#alert--webhook-tables-v20-core-built-2026-10-24).

## Table inventory

| Table | Layer | Status | Purpose | Primary source |
|---|---|---|---|---|
| `events_raw` | Substrate | **Built** (migration 1) | Immutable, idempotency-keyed landing zone — as built, for **hook deliveries only** (JSONL never lands here) | CD-2, CD-4, `WP-D4` |
| `events` | Normalized | **Built** (migration 3) | As built: the **hook liveness timeline** — identifiers only, FK-linked to `events_raw`, written in the same transaction | CD-4, `WP-D5` |
| `sessions` | Projection | **Built** (migration 2; columns added by later migrations, last `custom_title` and `agent_name` by 42) | One row per Claude Code session | `WP-D6` |
| `agents` | Projection | **Built** (migration 4; `outcome_cause` added by 17, `status_source`, `status_at` and `ended_as` by 40) | Self-referential subagent tree — a data fact, not a UI reconstruction; as built the `status` CHECK carries **five** values incl. `'unknown'`, and a nullable six-value `outcome_cause` says *why* an agent ended | DESIGN §4, `WP-D6`, `WP-U13` |
| `orchestration_edges` | Projection (moat) | **Built** (migration 5; rebuilt by migration 13, indexed by 12) | Persisted, per-instance parent→child edges; the source every tree/DAG view queries; as built derived from JSONL via **five** provenance-tagged join paths | DESIGN §4/§6, CD-4, `WP-D7`, `WP-IN8` |
| `token_usage` | Projection | **Built** (migration 6; attribution repaired by 8, indexed by 10, `occurred_at` canonicalized and guarded by 15) | Ground-truth token rows — as built one row per `(message_id, bucket)` over five priced buckets; never pruned | DESIGN §4, CD-3/CD-4, `WP-D8` |
| `token_usage_rollup` | Derived (work already done) | **Built** (migration 16) | Persisted rollup of `token_usage` at grain `(session_id, model, bucket, day, rate_effective_from)` — tokens and the resolved pricing row, never dollars — kept exact by triggers on both `token_usage` and `model_pricing`; the table `GET /api/cost/summary` reads; equal to a direct grouped scan by construction and pinned to it by an equivalence suite | review M-19, `WP-U4` |
| `token_usage_branch_rollup` | Derived (work already done) | **Built** (migration 33) | Persisted rollup of `token_usage` at grain `(session_id, model, bucket, day, git_branch)` — tokens only, no rate — kept exact by triggers on `token_usage`; what the per-branch part of `GET /api/cost/summary` reads, priced at read time from `token_usage_rollup`; equal to a direct grouped scan by construction | cost by git branch (2026-12-19) |
| `api_errors` | Projection | **Built** (migration 34) | One row per failed API attempt Claude Code recorded in a transcript: status, connection error word, retry counters — never the message text. What `GET /api/errors` reads | API errors over time (2026-12-22) |
| `tool_calls` | Projection | **Built** (migration 35; `result_at` added by 41) | One row per tool call an agent made: the tool's name, the instants of the call and of its result, and the outcome flags — never an input, an output or an error text. What `GET /api/sessions/:id/tools` reads | Tool profile per agent (2026-12-23) |
| `hook_runs` | Projection | **Built** (migration 41) | One row per hook run recorded in a transcript: event, script base name, outcome, exit code, duration — never the command line, the output or the message. What `GET /api/hooks/health` and `GET /api/hooks/delivery` read | Session records (2026-12-26) |
| `limit_refusals` | Projection | **Built** (migration 41) | One row per request a usage limit refused: the window, its reset time and the overage state. What `GET /api/limits/hits`, `GET /api/limits/windows` and `GET /api/sessions/:id/timeline` read | Session records (2026-12-26) |
| `usage_limit_snapshots` | Projection | **Built** (migration 41) | One row per limit in a recorded `/usage` answer: group, kind, percent, reset time. What `GET /api/limits/windows` reads | Session records (2026-12-26) |
| `compactions` | Projection | **Built** (migration 41) | One row per compaction boundary: trigger, tokens before and after, duration. What `GET /api/compactions` and `GET /api/sessions/:id/timeline` read | Session records (2026-12-26) |
| `session_pull_requests` | Projection | **Built** (migration 42) | One row per pull request linked to a session: repository, number, first link instant - never the URL. What `GET /api/sessions/:id/git` reads | Identity and outcomes (2026-12-29) |
| `git_operations` | Projection | **Built** (migration 42) | One row per git operation a tool result reports: kind, action, branch, instant - never a commit message, a commit id or a command. What `GET /api/sessions/:id/git` reads | Identity and outcomes (2026-12-29) |
| `agent_spawns` | Projection | **Built** (migration 42) | How one subagent was started: background, model, effort and isolation asked for, fork, depth, worktree - never the prompt. `GET /api/sessions/:id/tree` reads it, as `spawn` | Identity and outcomes (2026-12-29) |
| `workflow_runs` | Projection | **Built** (migration 42) | One row per workflow run of a session. What `GET /api/sessions/:id/workflows` reads | Identity and outcomes (2026-12-29) |
| `workflow_run_agents` | Projection | **Built** (migration 42) | One row per agent of a run: place, phase, label and whether a result was recorded - never the result. What `GET /api/sessions/:id/workflows` reads | Identity and outcomes (2026-12-29) |
| `usage_attribution` | Projection | **Built** (migration 43) | One row per message with a label: skill, plugin, MCP server and tool, agent type, request source, effort - never a token count and never a prompt. `GET /api/cost/by-dimension` reads every label but the plugin | [ADR-0014](../contributing/decisions/adr-usage-attribution-side-table.md) (2026-12-30) |
| `session_durations` | Projection | **Built** (migration 44) | One row per session read: wall clock, model, model without retries and tool time, as Claude Code recorded them. Read by `GET /api/sessions/:id/durations` | [Durations and the rest](#durations-prompts-messages-and-refusals) (2026-12-30) |
| `usage_message_facts` | Projection | **Built** (migration 44) | The prompt and the thinking time of one usage message. `GET /api/sessions/:id/durations` reads the thinking time, and `GET /api/sessions/:id/prompts` the prompt | same |
| `prompts` | Projection | **Built** (migration 44) | One row per prompt: id, instant, what submitted it - never the text. What `GET /api/sessions/:id/prompts` reads | same |
| `agent_messages` | Projection | **Built** (migration 44) | One row per end of a message between agents or sessions - never the text, never an edge of the tree. Read by `GET /api/sessions/:id/messages` within a session and by `GET /api/peers` between sessions | same |
| `session_lineage` | Projection | **Built** (migration 44) | The sessions a session says it derives from, itself included. What `GET /api/sessions/:id/lineage` reads | same |
| `mcp_server_problems` | Projection | **Built** (migration 44) | One row per MCP server a record names as pending or failed: name, error code - never the message. `GET /api/mcp/problems` reads it | same |
| `tool_denials` | Projection | **Built** (migration 44) | One row per tool call that was refused or did not run: kind, instant, who decided - never the reason. `GET /api/tools/denials` reads it | same |
| `model_pricing` | Reference | **Built** (migration 7, converged by 11, `effective_from` canonicalized and guarded by 14, ten rows for two models added by 18, `claude-opus-5-5` added by 19 and `claude-sonnet-5` re-priced to the official page by 20; `PROVISIONAL` seed) | Versioned per-token rates, dated, per `(model, bucket)` | CD-4, `WP-C1` |
| `pricing_audit` | Reference (audit) | **Built** (migration 27) | Append-only record of every rate the operator `pricing` CLI wrote: model, bucket, instant, new and previous rate, note. Migration-seeded rates are not in it | R15, DAT-4, D3 |
| `ingest_checkpoints` | Operational cache | **Built** (migration 9) | Opt-in durable replay memory: which sessions' bytes have not moved since the last run. A cache of work already done — never dashboard truth | `WP-IN10` |
| `ingest_failures` | Operational state | **Built** (migration 30) | The watcher's retry budget as a per-corpus snapshot: which sessions failed their latest ingest pass, how many times in a row, and the sanitized reason. Replaced after every pass; quarantine is derived on load | ARC-5 |
| `schema_version` | Runner bookkeeping | **Built** (the runner itself) | One row per applied migration: id, name, applied-at, sha-256 content checksum | `WP-D3` |
| `alert_rules` | Alerting (v2.0 core) | **Built** (migration 23) | Trigger conditions mirrored from the alerts config file; `armed_at` bounds which subjects a rule considers | DESIGN §4/§7, `WP-A2` |
| `alert_events` | Alerting (v2.0 core) | **Built** (migration 23) | Fired-alert log; `dedupe_key` UNIQUE makes a rule fire once per subject | DESIGN §4/§7, `WP-A2` |
| `webhook_targets` | Alerting (v2.0 core) | **Built** (migration 23) | Outbound delivery targets (Telegram only), secret held by reference only | DESIGN §4/§7, `WP-A2`, `WP-A3` |
| `webhook_deliveries` | Alerting (v2.0 core) | **Built** (migration 23) | The outbox: one row per (event, target), retried with backoff | DESIGN §4/§7, `WP-A2`, `WP-A7` |

**Not in this inventory: `projects` and `filters`.** DESIGN §4 names them as part of the
`simple10`-derived base schema alongside `sessions`/`agents`/`events`: *"Start from
`simple10`'s clean normalised base (`projects`, `sessions`, `agents`, `events`, `filters` +
disciplined migration tables)..."* No source document — not DESIGN.md, not
`development-plan.md`'s Track D catalog — gives either table a column-level shape, a
purpose beyond that one-line mention, or an owning work package, so neither is modeled here.
Tracked as an open gap in the table below, not invented.

"Phase 5" follows the canonical, adversarially-verified phase table in
[`development-plan.md`](../../analysis/development-plan.md) §3 (Track A, Phase
5–6). Note: DESIGN.md's own, earlier roadmap sketch (§9) labels the same Telegram/alert
work "Phase 2" — the development plan supersedes it as the reconciled schedule; this page
follows the development plan.

## Migrations and the `schema_version` ledger

Every table below is created by a numbered migration in
`apps/server/src/db/migrations.ts` (1-29, frozen) or, from 30 on, one module per migration in
`apps/server/src/db/migration-files/`. There is no `.sql` directory and no external
migration tool: a migration is an `{ id, name, up(db) }` record, the list is asserted to be
ordered at startup, and the runner applies each pending `up()` **inside its own
transaction** together with the row that records it. A second run applies nothing and
leaves the schema byte-identical.

| # | Name | What it does |
|---|---|---|
| 1 | `events-raw-append-only` | `events_raw` + the two ABORT triggers |
| 2 | `sessions` | `sessions` |
| 3 | `events` | `events` + `idx_events_session_id` |
| 4 | `agents-self-referential` | `agents` (five-value `status` CHECK) + two indexes |
| 5 | `orchestration-edges` | `orchestration_edges` + `idx_orchestration_edges_session_id` |
| 6 | `token-usage` | `token_usage` + two indexes |
| 7 | `model-pricing-with-seed` | `model_pricing` + the `PROVISIONAL` rate seed |
| 8 | `token-usage-main-agent-attribution` | Data repair: attribute main-transcript usage rows written before the writer did it |
| 9 | `ingest-checkpoints` | `ingest_checkpoints` (`WITHOUT ROWID`) |
| 10 | `retention-scan-indexes` | `(occurred_at, id)` indexes on `events` and `token_usage` |
| 11 | `model-pricing-seed-convergence` | Data repair: converge databases that ran migration 7 before its seed was edited |
| 12 | `orchestration-edge-endpoint-indexes` | `parent_agent_id` / `child_agent_id` indexes on the edge table |
| 13 | `orchestration-edges-legacy-explore-source` | Rebuilds the edge table to admit the fifth `source` value, `legacy_explore` |
| 14 | `model-pricing-canonical-effective-from` | Rewrites every `model_pricing.effective_from` to the one canonical spelling `YYYY-MM-DDTHH:mm:ss.sssZ`, then installs a guard/canonicalize trigger pair so no other spelling can be stored again |
| 15 | `token-usage-canonical-occurred-at` | The same for `token_usage.occurred_at` — the other operand of the dated-rate comparison; the rewrite halts on an unparseable value rather than guessing |
| 16 | `token-usage-rollup` | `token_usage_rollup` (`WITHOUT ROWID`) + its index, seeded from `token_usage`, then six triggers that keep it exact under every mutation of `token_usage` or `model_pricing` |
| 17 | `agents-outcome-cause` | `ALTER TABLE agents ADD COLUMN outcome_cause`, nullable, with an inline six-value CHECK |
| 18 | `model-pricing-opus-5-fable-5-1` | Ten explicit rate rows — all five buckets for each of the two model ids the real corpus exposed as unpriced |
| 19 | `model-pricing-opus-5-5` | Five explicit rate rows for `claude-opus-5-5`, the next model id the real corpus exposed as unpriced |
| 20 | `model-pricing-sonnet-5-official` | Rewrites the five seeded `claude-sonnet-5` floor rows to the official 2 / 10 rate (decision D10); adds no row |
| 21 | `sessions-partial-and-dropped-usage` | Three `ALTER TABLE sessions ADD COLUMN`s: `partial_reason` and `partial_skipped_bytes` (owner decision 1 - an oversize main transcript makes the session partial) and `usage_records_dropped` (owner decision 2, NN1), each with an inline CHECK |
| 22 | `sessions-ingest-seq` | `sessions.ingest_seq`, a database-wide monotonic counter stamped whenever ingest learns something new about a session — the cursor behind `/api/changes` (S-1) |
| 23 | `alerts-core` | The four v2.0 alert tables (`webhook_targets`, `alert_rules`, `alert_events`, `webhook_deliveries`) + the delivery due-scan and throttle-window indexes |
| 24 | `model-pricing-sonnet-5-5` | Five explicit rate rows for `claude-sonnet-5-5`, the next model id the real corpus exposed as unpriced (2026-10-28) |
| 25 | `model-pricing-haiku-5-5-base-tier` | Five explicit rate rows for `claude-haiku-5-5` at its up-to-100k-prompt tier only (owner decision D1, 2026-10-30); a longer prompt halts in `computeCostUsd` |
| 26 | `sessions-format-census` | `sessions.claude_code_versions` and `sessions.format_census` — the format-drift census of each session's latest parse, aggregated by `/api/health` (R13) |
| 27 | `pricing-audit` | `pricing_audit`, the append-only trail of every rate the `pricing` CLI writes (R15) |
| 28 | `orchestration-edges-prompt-id-source` | Rebuilds the edge table to admit the sixth `source` value, `prompt_id`, and recreates migration 22's ingest-clock trigger with it |
| 29 | `sessions-cost-state` | `ALTER TABLE sessions ADD COLUMN cost_state` — the normalized `cost-state` record of each session's latest main-transcript parse, the input of the pricing drift alarm (DAT-10) |
| 30 | `ingest-failures` | `ingest_failures` (`WITHOUT ROWID`) — the persisted retry budget (ARC-5); the first migration shipped as a file under `migration-files/` |
| 31 | `sessions-title` | `ALTER TABLE sessions ADD COLUMN title` — the session title Claude Code generated (`ai-title`), masked, one line, `CHECK`ed to 1–120 characters |
| 32 | `agents-description` | `ALTER TABLE agents ADD COLUMN description` — the short description the spawner gave a subagent (sidecar `description`), under the same rule and bound as `sessions.title` |
| 33 | `usage-git-branch` | `ALTER TABLE token_usage ADD COLUMN git_branch` — the branch Claude Code wrote on the usage record's transcript line, under the same rule and bound as `sessions.title` — plus `token_usage_branch_rollup` (`WITHOUT ROWID`), seeded from `token_usage`, and three triggers that keep it exact under every mutation of `token_usage` |
| 34 | `api-errors` | `api_errors` (`WITHOUT ROWID`), one row per failed API attempt recorded in a transcript, with an index on `occurred_at` and one on `(session_id, occurred_at)` |
| 35 | `tool-calls` | `tool_calls` (`WITHOUT ROWID`), one row per tool call keyed by the call's own id, with an index on `(session_id, agent_id)` |
| 36 | `model-pricing-fable-5-2` | Five explicit rate rows for `claude-fable-5-2`, a model id the real corpus showed as unpriced (2026-12-24); a rate an operator already set at the same instant is kept |
| 37 | `model-pricing-opus-5-6-sonnet-5-6` | Ten explicit rate rows: `claude-opus-5-6`, a model id the real corpus showed as unpriced, and `claude-sonnet-5-6` from the same page before its first use (2026-12-24); the same rule for a rate an operator already set |
| 38 | `long-prompt-rates` | The second price tier of a model whose long prompts cost more (`claude-haiku-5-5`, over 100,000 tokens): `model_pricing.usd_per_mtok_long`, `token_usage.long_prompt`, `long_tokens` on both usage rollups and the matching pair on `pricing_audit`, plus ten triggers rewritten to maintain them |
| 39 | `ledger-delete-clock` | `ingest_clock.deletes`, moved by one `AFTER DELETE` trigger on each of `sessions`, `agents`, `token_usage` and `orchestration_edges`. A delete stamps no `ingest_seq`, so this counter is what tells the read caches that rows are gone, whichever connection removed them |
| 40 | `status-evidence` | `status_source` (CHECK: `hook`, `sidecar`, `parent_transcript`, `own_transcript`, `watchdog`) and `status_at` on `agents` and on `sessions`, all nullable: which evidence a status came from and the instant that evidence is about. `ended_as` on `agents` only (CHECK: `completed`, `failed`, `killed`): what ended the run |
| 41 | `session-records` | Four tables of facts the transcripts already held: `hook_runs`, `limit_refusals`, `usage_limit_snapshots` and `compactions`. `credential_kind` on `sessions` (CHECK: `subscription_login`, `api_key`, `not_recorded`; the default is `not_recorded`) and a nullable `result_at` on `tool_calls` |
| 42 | `identity-outcomes` | Five tables: `session_pull_requests`, `git_operations`, `agent_spawns`, `workflow_runs` and `workflow_run_agents`. `custom_title` and `agent_name` on `sessions`, under the same rule and bound as `sessions.title` |
| 43 | `usage-attribution` | `usage_attribution`, two partial indexes on it, and one `AFTER DELETE` trigger on `token_usage` that removes a message's labels with its last ledger row. No ledger row is read or written |
| 44 | `durations-messages-prompts` | Seven tables: `session_durations`, `usage_message_facts`, `prompts`, `agent_messages`, `session_lineage`, `mcp_server_problems` and `tool_denials`, their indexes, and one `AFTER DELETE` trigger on `token_usage` that removes a message's row in `usage_message_facts` with its last ledger row. No existing row is read or written |

Three properties of that list are worth stating explicitly, because they are the reason
the ledger table exists at all.

**An applied migration is immutable, and the database can prove it.** Each recorded row
carries a sha-256 over the migration's own `up()` source plus the frozen pricing constants
it closes over. Before applying anything, the runner recomputes every checksum and
**throws** if one no longer matches — naming the migration and telling the operator to
restore its original content and ship the change as a new migration. This is not
defensive decoration: migration 7's seed *was* edited in place after operator databases had
applied it, the runner skipped it by id, and every real message then failed the pricing
halt gate. Migration 11 exists to repair exactly that, and the checksum exists so it cannot
recur silently.

**Legacy databases are upgraded, not rejected.** `CREATE TABLE IF NOT EXISTS` never alters
an existing shape, so a database migrated before checksums existed keeps the three-column
`schema_version`; the runner `ALTER`s the `checksum` column in and leaves it nullable.
`NULL` there means precisely *"applied before checksums existed"* — the runner cannot prove
what content actually ran, so it does the only honest thing available: it backfills the
current checksum once (trust-on-first-verify) and makes every **future** edit loud. It does
not pretend the past was verified.

**Data-repair migrations are first-class.** Migrations 8 and 11 write no DDL at all. They
exist because a schema that only ever adds tables cannot fix a database that already holds
rows written under an older understanding — and re-ingesting is not always available, since
the transcripts behind an old session may no longer be on disk.

**A rewrite is only half a repair; the other half is a trigger** (migrations 14 and 15,
added 2026-09). The dated-rate comparison `effective_from <= occurred_at` runs as a
BINARY-collated text comparison in the API's priced CTE, while the ingest-side halt gate
compares epoch milliseconds; the two agreed only while the stored text sorted
chronologically, and mixed spellings of one instant (`…T00:00:00Z` beside
`…T00:00:00.000Z`, the form Claude Code JSONL actually writes) made the API silently bill
a rate the gate never approved. Each of the two migrations rewrites every stored value to
one spelling **and** installs a `BEFORE` guard that rejects anything that is not a bare UTC
date or a zoned ISO-8601 instant plus an `AFTER` trigger that canonicalizes what the guard
admitted — so the repair cannot be undone by the next `INSERT`, whether it comes from the
writer or from an operator at the `sqlite3` prompt.

## The one-way pipeline: raw → normalized → projected

CD-2 (`concept-analysis-v2.md` §3) states the design in one sentence: *"Both sources
write into append-only, idempotency-keyed `events_raw`; `sessions`/`agents`/
`orchestration_edges`/`token_usage` are a pure replayable projection over it."*
Concretely, three stages, each owned by a distinct work package:

```
┌────────────────────────────┐        ┌──────────────────────────────┐
│   Claude Code hooks (HTTP)  │        │  ~/.claude/projects/*.jsonl  │
│   via HookSource port       │        │  via TokenReader/TokenSource │
└──────────────┬──────────────┘        └───────────────┬──────────────┘
               │                                        │
               └───────────────────┬────────────────────┘
                                    ▼
                     ┌──────────────────────────┐
                     │        events_raw        │   append-only, idempotency-keyed
                     │        (immutable)        │   WP-D4
                     └─────────────┬─────────────┘
                                    │  Normalizer — pure, deterministic (WP-IN6)
                                    ▼
                     ┌──────────────────────────┐
                     │          events           │   normalized, queryable
                     │   raw_event_id FK (WP-D5) │
                     └─────────────┬─────────────┘
                                    │  Projection — precedence-aware (WP-IN7)
                                    ▼
        ┌───────────┬────────────────────┬───────────────────────┬───────────────┐
        │ sessions  │       agents        │  orchestration_edges   │  token_usage  │
        │  (WP-D6)  │  self-ref (WP-D6)   │   the moat (WP-D7)     │   (WP-D8)     │
        └───────────┴────────────────────┴───────────────────────┴───────────────┘
```

Two consequences follow directly from this shape:

1. **Reconciliation happens once, at projection time, per field — never at query
   time.** CD-2's own rule: *"Reconciliation is per-field precedence at projection time,
   not a two-store merge at query time."* A read path (the API, the realtime hub, the
   webhook sink) never has to decide "hook value or JSONL value?" — the projection already
   decided, deterministically, and wrote one row. Full precedence rules (which source wins
   per field, and why) are the subject of
   [ingest & reconciliation](../architecture/ingest-reconciliation.md), not this page.
2. **Replay is the correctness contract, not an optimization.** Because `events →
   sessions/agents/orchestration_edges/token_usage` is a pure function of the immutable
   log, `WP-IN10`'s acceptance test is that double-replay produces a **byte-identical**
   projected database, and a kill-and-restart mid-session must reconstruct identical
   state with zero loss (`concept-analysis-v2` §6). This is also why the schema below
   never lets a projection table's write path be the row of record — `events_raw` is.

> **As built:** the diagram above is the design record. In the running system the JSONL leg
> **bypasses `events_raw` entirely**: the pure parser reconstructs the whole session from the
> transcript, cost is computed as a halt-gate, and one transaction writes
> `sessions`/`agents`/`orchestration_edges`/`token_usage` directly. `events_raw` → `events`
> exists exactly as drawn — but only for the **hook** leg, as a liveness timeline. Both
> consequences survive in different clothes: reconciliation is still decided at write time,
> never at query time (hooks simply never write structure at all), and replay is still the
> correctness contract — re-ingesting an unchanged corpus is provably a no-op because the
> parse is pure and every write is an upsert/`INSERT OR IGNORE` (the double-replay P0 test).
> For JSONL, the transcript file itself is the immutable row of record — Claude Code owns it,
> and the projections can always be rebuilt from it alone.

## `events_raw` — the append-only substrate

The design intent (DESIGN §3; CD-2) was that both ingestion sources write every fact they
see into this one table before anything is interpreted. **As built, only the hook receiver
does** — JSONL is projected directly (see the pipeline note above) — but the table's own
contract shipped intact. It accepts **any** `event_type`, including ones the system has
never seen, so a new or unrecognized Claude Code hook is preserved rather than dropped or
crashing the ingest path (`WP-IN3`: *"accept-any-event... Never-seen `event_type` → 202 + a
row lands (audit-preserving)"*).

The real DDL (migration 1, `events-raw-append-only`; WAL mode and FK enforcement are
asserted on every connection open by the WP-D2 connection module):

```sql
CREATE TABLE events_raw (
  id              INTEGER PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  source          TEXT NOT NULL CHECK (source IN ('hook','jsonl')),
  event_type      TEXT NOT NULL,
  payload         TEXT NOT NULL,
  received_at     TEXT NOT NULL
);
CREATE TRIGGER events_raw_no_update
BEFORE UPDATE ON events_raw
BEGIN
  SELECT RAISE(ABORT, 'events_raw is append-only');
END;
CREATE TRIGGER events_raw_no_delete
BEFORE DELETE ON events_raw
BEGIN
  SELECT RAISE(ABORT, 'events_raw is append-only');
END;
```

Rationale, per column/constraint — updated to the as-built facts:

- **`idempotency_key UNIQUE`** — as built this is a **hook-only** key: a deterministic
  `hook:`-prefixed SHA-256 over the canonicalized envelope (excluding `received_at`,
  computed after redaction). The append is `INSERT OR IGNORE`, so a duplicate or retried
  hook delivery lands exactly one row. The designed **cross-source** contract (`WP-IN1` —
  a hook and a JSONL line for the same fact hashing identically) was **never built**,
  because JSONL never writes here and there is no dual write to collapse.
- **`source` + `event_type` unconstrained beyond the two-value source check** — the table
  is deliberately schema-loose on `event_type` so an unverified or future hook is still
  captured as evidence, never silently discarded. The schema admits `'jsonl'` as a source
  value, but the running system never writes it.
- **No `seq` column** — the design sketch carried one for `readSince()` resumption; as
  built the store exposes `readAll()` only (ordered by rowid) and the SSE stream has no
  resume protocol, so no sequence column exists.
- **No UPDATE/DELETE path, enforced by triggers, not just convention** — shipped exactly
  as specified and test-proven, satisfying the concept-analysis-v2 §6 acceptance
  criterion: *"`events_raw` exposes no UPDATE/DELETE path (enforced by test)."*
- **Redaction happens at the ingest boundary, before the row exists** — built (`WP-IN14`):
  key-name matching plus credential-shape masking runs on the payload *before* the
  idempotency key is computed and before the row is written, so redaction never mutates an
  already written row and the append-only invariant is never violated.

> **Open tension in the sources, not resolved here.** `WP-D10` also names a "retention TTL
> sweeper," and CD-10 requires "retention TTL... from Phase 1." Neither DESIGN.md nor
> `development-plan.md` states how a TTL sweeper's eventual row removal is reconciled with
> the same table's "no UPDATE/DELETE path (enforced by test)" acceptance criterion — e.g.
> whether the sweeper targets only the normalized/projected layer, uses an archive-and-
> truncate strategy, or is a documented, narrowly-scoped exception to the trigger above.
> Tracked as an open issue.
>
> *(As built, the mechanism answers the tension without resolving the decision. `events_raw`
> sits on a hard protected list the pruner refuses to touch, alongside `sessions`, `agents`,
> `orchestration_edges`, `model_pricing` and `schema_version` — so the append-only trigger
> is never contradicted, and only `events` and `token_usage` are prunable at all. The
> archive-and-truncate option is **declared and rejected loudly**: configuring
> `rawEvents: 'archive-segments'` throws, naming itself as the recommended but unimplemented
> resolution of OPEN-1, rather than silently degrading to keep-forever. The library
> default `NO_RETENTION` deletes nothing, ever; the *server* has run under the signed v1.0
> policy since 2026-09-10 — `events` at 90 days, `token_usage` never, backup files at 30
> days behind a floor of 7 — so `WP-D10` is **done**; see the closing note under
> [What's decided vs. open](#whats-decided-vs-open) and
> [backup & restore](../operations/backup-restore.md).)*

## `events` — the hook liveness timeline

The design called this the output of a pure `Normalizer` stage (`WP-IN6`). As built there
is no separate Normalizer — `events` is the **hook liveness projection** (`WP-D5`): when
(and only when) a hook envelope actually lands in `events_raw`, one normalized row is
written here **in the same transaction**, pointing back at the raw row. A duplicate
delivery inserts zero rows in *both* tables. Only identifiers are projected — never the
payload body — so no secrets and no free text leave `events_raw`.

The real DDL (migration 3, `events`):

```sql
CREATE TABLE events (
  id           INTEGER PRIMARY KEY,
  raw_event_id INTEGER NOT NULL REFERENCES events_raw(id),
  session_id   TEXT,
  agent_id     TEXT,
  event_type   TEXT,
  occurred_at  TEXT
);
CREATE INDEX idx_events_session_id ON events(session_id);
```

- **`raw_event_id` FK, explicitly required** — `WP-D5`'s done-when is literally
  *"`events.raw_event_id` FK enforced."* Every normalized row traces back to the exact raw
  fact it was derived from; there is no normalized row without a raw one.
- **`session_id` / `agent_id` nullable** — extraction is total and defensive: only a
  non-empty string id in the payload counts (`session_id`/`agent_id` win over the
  camelCase variants; numbers, booleans, and `''` are never coerced). An unextractable id
  honestly projects as `NULL` — the row belongs to no session timeline — while the raw
  payload stays queryable in `events_raw`.
- **`occurred_at` is receipt time.** Claude Code hook stdin carries no event-originated
  timestamp, so receipt time is the only honest time available; the read DTO surfaces
  this as `occurredAtSource: 'receipt'` so no consumer mistakes it for event time.
- **No `schema_version` column on this table** — the design sketch carried one so the
  Normalizer could key its recognition rules per envelope version; with no Normalizer
  stage, none exists. (Not to be confused with the runner's `schema_version` *table*, which
  does exist and records applied migrations — see
  [Migrations and the `schema_version` ledger](#migrations-and-the-schema_version-ledger).)
- **These rows are liveness signals only.** They are not the DAG, they never influence
  `agents`/`orchestration_edges`/`token_usage`, and the *absence* of events means nothing
  about whether an agent ran — hooks are a secondary best-effort channel; JSONL
  transcripts are ground truth. `GET /api/sessions/:id/events` serves this timeline (a
  known session with zero hook events is a `200` with an empty list, never a `404`).

## `sessions`

`WP-D6` groups `sessions` and `agents` as the two self-contained "projection tables" of
the hierarchy layer. The column-level shape was an open issue when this page was written;
it is now fixed by the real migration (migration 2, `sessions`):

```sql
CREATE TABLE sessions (
  id               TEXT PRIMARY KEY,
  project_slug     TEXT,
  started_at       TEXT,
  last_activity_at TEXT,
  status           TEXT
);
```

The primary key is the **session UUID, never the project slug** — the parser spec (§6.2)
requires that two concurrent sessions in the same project directory stay two distinct
roots. Rows are upserted whole by the per-session ingest transaction.

**Amended 2026-10 (owner decisions 1 and 2, migration 21).** Three honesty columns were
added so a session total can say what it does NOT contain:

```sql
partial_reason        TEXT     -- NULL, or 'main-transcript-oversize'
partial_skipped_bytes INTEGER  -- NULL, or the size of the file that was not read (>= 0)
usage_records_dropped INTEGER NOT NULL DEFAULT 0  -- >= 0
```

- `partial_reason = 'main-transcript-oversize'` means the session's main transcript was
  larger than the per-file read cap (1 GiB by default, `DASHBOARD_MAX_FILE_MIB`) and was skipped while its subagent
  transcripts were read. Every total for that session is a **lower bound**.
  `partial_skipped_bytes` is the size the reader saw, or `NULL` when it is unknown. The cap
  itself is unchanged; the column only makes the skip visible on the session instead of in
  the log alone. A later ingest that reads the main transcript overwrites both back to `NULL`.
- `usage_records_dropped` counts the usage records in the session that carried no
  `message.id`. Without an id there is no dedupe key, and counting such a record could
  double-count a streamed retry, so it is excluded from the totals - never quarantined and
  never given a synthetic key. The dedupe key (`message.id`) is unchanged. A whole read
  overwrites the count; a **partial** pass can only raise it *(since 2026-10-05)*, because it
  did not read the main transcript and the records it cannot see there are still left out
  of totals that keep the main's earlier usage.

Session rows created by the hook path, before any transcript ingest, keep the defaults
(`NULL`, `NULL`, `0`). The API carries the columns as `partial` (`null` or
`{ reason, skippedBytes }`) and `usageRecordsDropped` on every DTO that shows a session total
(session list, detail, tree, the cost summary's top sessions, and the cost-analysis
response); the cost summary also
carries the corpus-wide `partialSessions` and `usageRecordsDropped` aggregates. *(Amended
2026-10-08: until then this list omitted the cost-analysis response.)*

**Amended 2026-12-09 (migration 31).** One naming column was added:

```sql
title TEXT CHECK (title IS NULL OR length(title) BETWEEN 1 AND 120)
```

`title` is the title Claude Code itself generated for the session and wrote into the main
transcript as `{ type: 'ai-title', sessionId, aiTitle }` — the last usable record wins. It
is a field read: no prompt text is read and nothing is inferred from the conversation. It
is also the **first free text from a transcript this database stores** (every other column
is an id, an instant, a counter or a model id), so it passes the label storage rule
(`apps/server/src/ingest/label.ts`) before it is written: credential shapes are masked
with the hook redactor's string pass *before* anything is cut, looking past invisible
characters that may split a token; control and separator characters become a space,
invisible format characters are removed, the masks run once more over the result, and it
is capped at 120 code points. A label with nothing visible in it is stored as `NULL`. The `CHECK` holds the same bound at the storage layer.

The title lives in the main transcript only, so it follows the `cost_state` rule: a whole
read overwrites it, and a partial pass (main transcript over the read cap) keeps the stored
value. `NULL` means no title record was seen, the row was created by a hook, or the row
has not been re-read since the migration. It is a name for the reader, never an identity —
two sessions can share one. Like `cost_state`, it is not in migration 22's `ingest_seq`
trigger: a title appearing is not a change `/api/changes` reports. The API carries it as
`title` on the session summary and detail, the cost summary's top sessions and the
changed-session rows.

**Amended 2026-12-26 (migration 41).** One column says how the session was paid for:

```sql
credential_kind TEXT NOT NULL DEFAULT 'not_recorded'
  -- CHECK: 'subscription_login', 'api_key' or 'not_recorded'
```

It is a closed set of three words, never the credential or a part of it. A dollar figure
means something different for a subscription than for an API key, and this column is what
can tell them apart. `not_recorded` covers a session whose transcript names no kind, a row
created by a hook, and a row not re-read since the migration. A whole read overwrites the
value; a partial pass keeps the stored one. Every answer that names what its dollars are
reads it, among them `/api/cost/summary`, `/api/sessions`, `/api/sessions/:id/cost-analysis`,
`/api/sessions/:id/workflows`, `/api/changes`, `/api/now`, the DAG and the top agents. The
spelling of the API key case is unverified: no session on the author's corpus names an API key. There, 66 of 552 sessions say `subscription_login`
and the rest `not_recorded` (2026-12-26, `PROVISIONAL`).

**Amended 2026-12-29 (migration 42).** Two names a person can set in Claude Code:

```sql
custom_title TEXT  -- CHECK: NULL or 1 to 120 characters
agent_name   TEXT  -- CHECK: NULL or 1 to 120 characters
```

`custom_title` is the last `custom-title` record of the main transcript and `agent_name` the
last `agent-name` record. `title` stays the generated one, so a reader can tell the two apart.
Both follow every rule of `title`: the label storage rule, a whole read overwrites, a partial
pass keeps the stored value. `NULL` means none was set, the row was created by a hook, or it
has not been re-read since the migration. `/api/sessions` serves both, and the other answers
that name a session serve `custom_title`.

## `agents` — the self-referential subagent tree

The design basis fixed this table's DDL verbatim (DESIGN §4):

```sql
-- DESIGN §4 (the design-basis sketch, kept for the record):
CREATE TABLE agents (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL,
  type            TEXT CHECK(type IN ('main','subagent')),
  subagent_type   TEXT,
  status          TEXT CHECK(status IN ('working','waiting','completed','error')),
  parent_agent_id TEXT,          -- self-ref: builds the subagent tree
  FOREIGN KEY (parent_agent_id) REFERENCES agents(id) ON DELETE SET NULL
);
```

The **real DDL** (migration 4, `agents-self-referential`) keeps that shape and extends it
in exactly the ways the later acceptance criteria demanded:

```sql
CREATE TABLE agents (
  id              TEXT PRIMARY KEY,
  session_id      TEXT NOT NULL REFERENCES sessions(id),
  type            TEXT CHECK (type IN ('main','subagent')),
  subagent_type   TEXT,
  status          TEXT CHECK (status IN ('working','waiting','completed','error','unknown')),
  parent_agent_id TEXT REFERENCES agents(id) ON DELETE SET NULL,
  first_seen_at   TEXT,
  last_seen_at    TEXT
);
CREATE INDEX idx_agents_parent_agent_id ON agents(parent_agent_id);
CREATE INDEX idx_agents_session_id ON agents(session_id);
```

This is the invariant the whole project is built to protect: *"Agents & subagents are
first-class, queryable, persisted entities — the subagent tree is a data fact, not a
client-side UI reconstruction from a flat event log"* (DESIGN §3). `ON DELETE SET NULL` on
the self-reference is what `WP-D6` calls "orphan-safe": removing a parent row never
cascades into deleting its subtree, it just detaches it.

> **Schema/roadmap mismatch, flagged not silently resolved.** The `status` `CHECK`
> constraint above allows only `working`, `waiting`, `completed`, `error` — it has no
> `unknown` value. But the missing-`SubagentStop` watchdog rule that `WP-IN12` implements
> and `concept-analysis-v2` §6 requires as an acceptance criterion states: *"A missing
> `SubagentStop` → explicit 'unknown' state within the watchdog window, never a permanent
> 'working'."* As written, the verbatim DESIGN §4 DDL cannot represent that state. This
> table's `CHECK` constraint will need `'unknown'` added before `WP-D6`/`WP-IN12` land;
> until then this is a genuine open gap between the fixed DDL and the later, more detailed
> acceptance criteria — not something this page invents a fix for. See
> [troubleshooting](../operations/troubleshooting.md) for the watchdog itself.

> **Resolved as built:** exactly as predicted — migration 4 adds `'unknown'` to the
> `status` CHECK (five values), and the `WP-IN12` watchdog assigns it: a non-terminal agent
> not seen within the watchdog window flips to `unknown`, a visible real state, never a
> permanent `working`. The added `first_seen_at`/`last_seen_at` columns are the watchdog's
> staleness anchor. A later re-ingest upserts whatever status the JSONL evidence supports,
> so a stale `unknown` yields to the durable record.

> **As built, 2026-09 — one more column.** Migration 17 (`agents-outcome-cause`) adds
>
> ```sql
> ALTER TABLE agents ADD COLUMN outcome_cause TEXT
>   CHECK (outcome_cause IS NULL OR outcome_cause IN
>     ('concurrency_limit','user_interrupt','permission_failed',
>      'dispatch_unavailable','terminated_early','unclassified'));
> ```
>
> `status` answers *where is this agent now*; `outcome_cause` answers *why did it end that
> way*, and most causes are not failures — a user interrupt is the commonest cause that
> resolves to a real agent, and `concurrency_limit` is a scheduling fact with no failed
> agent in it — which is why the two are not folded together. It is a column and not a
> side table because the fact is one closed enum per agent, 1:1 with the row that already
> exists. Every pre-existing row reads `NULL`, the honest value for an outcome nobody
> observed. Ingest writes it from the transcript's terminal record; the API serves it as
> `outcomeCause`, a required nullable field of the agent DTO; the session tree lists any
> non-`NULL` value verbatim. The Live view shows per-cause counts per session
> (`outcomeCauseCounts` on the session summary; D9, decided yes 2026-10-29), with
> `NULL`-cause agents counted in no bucket.

**Amended 2026-12-09 (migration 32).** One naming column was added:

```sql
description TEXT CHECK (description IS NULL OR length(description) BETWEEN 1 AND 120)
```

`description` is the short label the spawner gave the subagent — the `description`
argument of the `Agent` call, which Claude Code copies into the agent's
`agent-<hex>.meta.json` sidecar. It is a field read, and it is not the spawn prompt. It
passes the same label storage rule as `sessions.title` (`apps/server/src/ingest/label.ts`):
credential shapes masked before anything is cut, one line, at most 120 code points, with
the `CHECK` holding the bound at the storage layer.

`NULL` means the sidecar carries no description (older Claude Code versions did not write
one — about one sidecar in four on the author's corpus), the agent is the main agent
(which has no sidecar), or the row has not been re-read since the migration. The upsert
keeps a stored description over an incoming `NULL`, like `outcome_cause` and
`parent_agent_id`: a pass that could not read the sidecar is absence of evidence, and a
sidecar is written once at spawn, so there is no "the description was removed" for a
`NULL` to mean. Like `sessions.title`, the column is not in migration 22's `ingest_seq`
trigger.

**Amended 2026-12-26 (migration 40).** A status now carries its evidence, on `agents` and
on `sessions`:

```sql
status_source TEXT CHECK (status_source IS NULL OR status_source IN
  ('hook', 'sidecar', 'parent_transcript', 'own_transcript', 'watchdog')),
status_at     TEXT
-- agents only
ended_as      TEXT CHECK (ended_as IS NULL OR ended_as IN ('completed', 'failed', 'killed'))
```

`status_source` is the producer the stored status came from. `status_at` is the instant the
evidence is *about*, not the instant it was read: a transcript record's own timestamp, the
time a hook was received, or, for the watchdog, the last activity its silence is measured
from. Both are `NULL` on a row that has not been written since the migration. A source with
a `NULL` instant is legal: the watchdog also marks an agent that has no readable stamp.
`ended_as` says what ended the run, and is `NULL` while the status is not an ending. It exists
because a killed run has the status `completed`: the column is the only place that tells the
two apart. A main agent has no recorded ending of its own, so `sessions` has no such column.
`status`, `status_source`, `status_at` and `ended_as` are always written together, and a
session carries the first three values of its main agent. The columns hold no text from a transcript. Like
`description`, they are not in migration 22's `ingest_seq` triggers. The
session and agent responses of the API carry them as `statusSource`, `statusAt` and
`endedAs`. The rule that picks between two pieces of evidence is in
[ingest and reconciliation](ingest-reconciliation.md#81-the-status-lifecycle-as-built).

**The model an agent ran on is deliberately not a column.** The sidecar has a `model` key,
but it holds the alias the spawner *requested* (`opus`, `inherit`, a full id) and only on
about one sidecar in five — it is not what ran. What ran is already ground truth in
`token_usage.model`, so the API derives each node's `models` list from the agent's own
usage rows in its own session (most tokens first, a model with zero tokens left out) and
nothing is stored twice.

## `orchestration_edges` — the persisted DAG (the moat artifact)

This table is the concrete artifact behind the project's central differentiator (DESIGN
§2.1): *"Global, persistent, per-instance orchestration DAG... A real, queryable,
cross-session per-instance graph is unclaimed ground."* DESIGN §4 states the extension
requirement precisely: edges "must be persisted (not event-derived at render time) and
per-instance (not type-aggregated), and carry an instance/host key for future fleet
aggregation." CD-4 pins the column set: *"self-ref `parent_agent_id`, `instance`/
`host_id`, `derived_from_event_id`, idempotent."*

The **real DDL** — as it stands after migration 28, `orchestration-edges-prompt-id-source`,
with the endpoint indexes migration 12 added and the ingest-clock trigger migration 22 added
(migration 39 adds one more, `orchestration_edges_delete_clock`, which counts deletes):

```sql
CREATE TABLE orchestration_edges (
  id              INTEGER PRIMARY KEY,
  session_id      TEXT NOT NULL,
  parent_agent_id TEXT NOT NULL,
  child_agent_id  TEXT NOT NULL,
  source          TEXT NOT NULL CHECK (source IN ('tool_use','directory','task_notification','queue_operation','legacy_explore','prompt_id')),
  instance        TEXT NOT NULL,
  host_id         TEXT NOT NULL,
  created_at      TEXT,
  UNIQUE (session_id, parent_agent_id, child_agent_id)
);
CREATE INDEX idx_orchestration_edges_session_id ON orchestration_edges(session_id);
CREATE INDEX idx_orchestration_edges_parent_agent_id ON orchestration_edges(parent_agent_id);
CREATE INDEX idx_orchestration_edges_child_agent_id ON orchestration_edges(child_agent_id);
CREATE TRIGGER orchestration_edges_ingest_seq_insert
AFTER INSERT ON orchestration_edges
BEGIN
  UPDATE ingest_clock SET seq = seq + 1;
  UPDATE sessions SET ingest_seq = (SELECT seq FROM ingest_clock) WHERE id = NEW.session_id;
END;
```

Migration 5 created this table with a four-value `source` CHECK and the session index
alone. Three later migrations reshaped it, and all three are instructive:

- **Migration 12** added the two endpoint indexes. The global-DAG query filters on
  `parent_agent_id` and `child_agent_id`, which migration 5 had not indexed at all, so
  every DAG page full-scanned the edge table. Like migration 10's retention indexes, these
  are pure read-path accelerators — a dropped index costs speed, never truth.
- **Migration 13** rebuilt the table to admit a fifth `source` value. SQLite cannot `ALTER`
  a `CHECK` constraint, so the only way to widen it is to create a new table, copy every
  row across, drop the old one, rename, and recreate the three indexes that `DROP TABLE`
  takes with it — which is exactly what the migration does. The cost is real and it was
  paid deliberately: the alternative was to let the parser emit `legacy_explore` edges
  under a disguised `tool_use` label, and provenance honesty is the property the CHECK
  exists to defend in the first place. Without the widening, ingesting a pre-2.1.71 session
  would abort on the constraint and that legacy DAG would silently stay frozen.
- **Migration 28** rebuilt it the same way for a sixth value, `prompt_id`, and had one
  more object to carry across: migration 22's `AFTER INSERT` trigger that advances the
  ingest clock, which `DROP TABLE` takes with it just like the indexes. Losing it would not
  fail anything loudly — new edges would simply stop moving `/api/changes`.

Rationale — updated to the as-built facts:

- **`UNIQUE(session_id, parent_agent_id, child_agent_id)` + `INSERT OR IGNORE`** — the
  acceptance test from `WP-D7`: *"Duplicate logical edge → exactly one row."* The as-built
  logical key is session-scoped rather than instance-scoped (the design sketch had
  `UNIQUE(parent, child, instance)`); a re-ingested session rewrites the same edges as
  no-ops.
- **`instance` / `host_id`, both `NOT NULL`** — shipped exactly as designed: the
  near-zero-cost hedge for cross-machine fleet aggregation (DESIGN §2.4) exists on every
  row even though fleet aggregation itself is post-1.0.
- **`source` replaces `derived_from_event_id`.** The design sketch traced each edge to a
  normalized event; as built there is no JSONL `events` row to point at (JSONL bypasses
  `events_raw`), so provenance is carried by the `source` CHECK instead — it names which
  of the parser's **six join paths** produced the edge: `tool_use` (the `Agent`/`Workflow`
  `tool_use` id join), `directory` (nested `wf_<id>/` containment), `task_notification`,
  `queue_operation`, `legacy_explore` and `prompt_id`. The first four are *structural* — they anchor on
  a position in the transcript. The fifth is a **defensive name-based fallback** for the
  pre-2.1.71 bare-`Explore` sidecar shape (parser gate #7), which carries no `toolUseId`
  and no `spawnDepth` and can only be joined through a progress line that names the child's
  hex. It fires only when every structural anchor has already missed, and it is written
  under its own distinct label rather than folded into `tool_use` precisely so that a
  consumer can always tell a legacy inference from an observed anchor. Nothing in the read
  path collapses the two. Its scope is **implemented but not measured**: the bare-`Explore`
  shape is absent from the corpus available to the project, so the path is exercised only
  by fixtures and stays PROVISIONAL until a real pre-2.1.71 transcript ratifies it.
  The sixth, `prompt_id`, is the last resort for a **forked skill**, which leaves no spawn
  anchor at all: the parent is the single other transcript carrying the child's
  first-record `promptId` on a user record, narrowed by the sidecar's `spawnDepth`; any
  ambiguity leaves the child an orphan (parser-spec §4.1). It is an inference as well,
  and is labelled as one.
- **Derivation is JSONL-only** (`WP-IN8` as built): the designed second path — a
  `SubagentStart`/`SubagentStop` hook pair — was never built, and never could be:
  `SubagentStart` does not exist (Phase-0 `WP-S4` verified the real catalog), and hooks
  contribute liveness only, never structure. The parser keys on the `Agent`/`Workflow`
  spawn tools (**not** `Task`), branches on directory shape, and an orphan that no join
  path can place gets **no** edge — never a guessed one.
- **Why this table exists separately from `agents.parent_agent_id`.** The self-reference
  on `agents` already records an agent's own immediate parent, but `orchestration_edges`
  is what every tree and DAG *view* actually queries — including the **session-scoped**
  tree, not only the global one: `WP-U3`'s done-when for `GET /sessions/:id/tree` is
  *"built from a query over `orchestration_edges` (proven, not reconstruction)."*
  `orchestration_edges` is the single source of truth for all tree/DAG rendering because
  it, and not the bare self-reference, carries the provenance (the `source` join-path
  column), the per-instance/host key, and the idempotent dedupe that a plain parent
  pointer cannot. As built this holds: both the session tree and the global DAG endpoints
  query persisted edges, never a render-time reconstruction.
  *(**AMENDED 2026-09-23 (J-3)**: that covers the edges, not the per-node token figures, which
  come from `token_usage` rather than from `orchestration_edges`. Both endpoints now scope a
  node's usage to `(agent_id, session_id)`; the global DAG grouped by `agent_id` alone until
  this date, so an agent id present in several sessions had them all summed onto one node. See
  [the DAG moat](dag-moat.md).)*

> **Empirically confirmed by the desktop probe.** The 2026-07-04 read-only corpus probe
> ([`phase0-probe.md`](../../analysis/phase0-probe.md)) found **zero** `Task` tool blocks
> across the real `~/.claude/projects/` tree (`Agent` = 142, `Workflow` = 29) — a
> `Task`-keyed reader would reconstruct an **empty** DAG. It also confirmed the two
> layouts coexist within the same Claude Code versions and are driven by the spawn
> mechanism (`Agent` → flat, `Workflow` → nested), so the derivation must branch on
> directory shape, not version. This pre-answers CD-1 as `CONDITIONAL-GO` → build
> (confidence 85); the formal Phase-0 spike (`WP-S1`/`WP-S5`, `WP-S7` GO gate) still
> confirms it on the paired-capture corpus before any production code.

Full derivation and rebuild-from-JSONL-alone guarantees belong to
[the DAG moat](../architecture/dag-moat.md); this page stops at the schema and its
constraints.

## `token_usage` — fine-grained cost buckets

DESIGN §4 (the `hoangsonww` graft) states the bucketing directly: *"`token_usage` bucketed
by `speed` / `inference_geo` / `service_tier` (each changes the per-token rate), preserving
compaction baselines so historical totals still price correctly after a context
rewrite."* CD-3 adds the nullability/backfill rule: *"`token_usage.agent_id` is nullable
at first write, deterministically backfilled once the agent is known."*

The **real DDL** (migration 6, `token-usage`) reshaped the bucketing after contact with
the real JSONL — the `speed`/`inference_geo`/`service_tier` dimensions do not appear in
Claude Code transcripts; what does is per-message `usage` with five priced token kinds:

```sql
CREATE TABLE token_usage (
  id                      INTEGER PRIMARY KEY,
  session_id              TEXT NOT NULL,
  agent_id                TEXT,
  message_id              TEXT NOT NULL,
  model                   TEXT NOT NULL,
  bucket                  TEXT NOT NULL CHECK (bucket IN ('input','output','cache_read','cache_write_5m','cache_write_1h')),
  tokens                  INTEGER NOT NULL,
  is_compaction_baseline  INTEGER NOT NULL DEFAULT 0,
  occurred_at             TEXT,
  UNIQUE (message_id, bucket)
);
CREATE INDEX idx_token_usage_session_id ON token_usage(session_id);
CREATE INDEX idx_token_usage_agent_id ON token_usage(agent_id);
```

Migration 10 later adds `idx_token_usage_occurred_at_id ON token_usage(occurred_at, id)`
(and the matching index on `events`) for the retention scan: pruning selects by age in id
order, in bounded batches, so the trailing `id` makes the batch cursor a covering range
read and keeps the batch boundary stable across runs instead of depending on whatever order
the engine happens to return for equal timestamps.

Rationale — updated to the as-built facts:

- **Long format: one row per `(message_id, bucket)`** over the five priced buckets
  (`input`, `output`, `cache_read`, `cache_write_5m`, `cache_write_1h` — parser-spec
  §5.4). The `UNIQUE(message_id, bucket)` constraint is the storage-level dedup
  guarantee: the parser spec (§5.2) measured naive row summation over-counting by
  **~2.4–2.7×** — 8,540 raw usage rows collapsing to 3,339 deduped messages (2.56×), and
  ≈$900 of phantom spend against ≈$346 of real spend (2.60×) — because the same
  `message_id` recurs across transcript lines. (Earlier revisions of this page quoted the
  bottom of that range, "roughly 2.4×", directly beside the 8,540→3,339 counts that
  contradict it.) The ratio is a `PROVISIONAL` single-corpus observation from the Phase-0
  probe, not a constant; another corpus will give another number. The *direction* is what
  the schema is built on, and the constraint makes double-counting structurally impossible
  rather than merely tested against.
- **The designed bucket dimensions were dropped, not renamed** — `service_tier`, `speed`,
  and `inference_geo` are simply not present in the real JSONL `usage` records, so
  carrying them `NOT NULL` was impossible without inventing values. Pricing resolves per
  `(model, bucket, effective_from)` instead (below).
- **`agent_id` nullable, and attributed at write time — not by a backfill pass.** Because
  ingest parses the whole session before writing, attribution happens inside the parser
  (the hard `tool_use`-id join, parser-spec §5.1) and rows are written already attributed
  in the same transaction. `NULL` means *genuinely unattributable*, is surfaced as
  `unattributed` in the API and UI, and is never guessed. The P0 token-reconciliation
  test proves Σ`token_usage` == JSONL exactly, with no double-count or misattribution.
- **One backfill exists, and it repairs history rather than deferring work.** Migration 8
  (`token-usage-main-agent-attribution`) is a pure `UPDATE`: it sets
  `agent_id = session_id` for rows that are still `NULL` **and** whose session id already
  names a row in `agents` with `type = 'main'`. It exists because databases written before
  the writer attributed main-transcript turns left those rows unattributed, so a session
  root reported a permanent $0 while its spend showed up under `unattributed`. A live
  corpus self-heals on the next re-ingest; the migration covers the sessions whose
  transcripts are no longer on disk to be re-read. It is keyed on an existing main-agent
  row, so it invents nothing — a row with no such node stays `NULL` and stays visibly
  unattributed — and it touches no token value, which makes it idempotent by construction.
- **Tokens are copied verbatim** from the JSONL `usage` counts — ground truth, never
  inferred — satisfying the invariant the illustrative column list was designed around.
- **`is_compaction_baseline` is a dead column — documented as such rather than quietly
  implied to work.** It survives in the DDL from the design sketch, but the writer inserts
  the literal `0` into it on every row and no read path, query, or API field ever consults
  it (impl-review 2026-08-09, finding L-7). It is not a marker you can filter on. Compaction
  repricing is real, but it works entirely from boundaries detected in the parsed substrate
  — see [the cost model](../architecture/cost-model.md), where the `deltaUsd ≈ 0`
  reconciliation invariant is the exit gate. Dropping the column would require a
  table rebuild for no behavioral gain, so it stays; what it must not do is mislead.
  *Amended 2026-09-30 (owner decision D19(a) of the 2026-09-26 WP audit):* the column's
  documented status is **reserved**. It is written as `0`, read by nothing, and means
  nothing today; compaction repricing happens at analysis time in
  `packages/core/src/cost/compaction-repricing.ts`, never from a stored flag. The slot is
  kept for a future persisted marker; until one is specified and built, no code, query or
  API field may read it, and a `1` in it is a bug.
- **No `source_event_id`** — the design sketch traced each row to a normalized event; as
  built token rows come from the parser, not from `events`, so the provenance column has
  nothing to reference. The transcript itself is the audit trail (`message_id` keys back
  into it).

Full cost mechanics — dated-price resolution, delegation-savings, and PreCompact
repricing — belong to [the cost model](../architecture/cost-model.md).

### `git_branch` — where the tokens were spent (migration 33)

Added 2026-12-19: `git_branch TEXT CHECK (git_branch IS NULL OR length(git_branch) BETWEEN
1 AND 120)`. Claude Code writes the checked-out branch on every transcript line
(`gitBranch`); this column holds the one on the usage record's own line, so it is a field
read and not an inference.

- **Per usage row, not per session.** Measured on the author's corpus (the 200 newest main
  transcripts, 2026-12-19): 74 of them recorded more than one branch, one of them 52, and
  in 3 sessions a subagent ran on a branch its parent never recorded (a worktree). One
  branch per session would file the whole of such a session — typically the long,
  expensive ones — under a branch most of it never ran on. That is a `PROVISIONAL`
  single-corpus observation; the direction is what the column is built on.
- **Stored under the label storage rule** (`apps/server/src/ingest/label.ts`), like
  `sessions.title` and `agents.description`: credential shapes masked, one line, at most
  120 code points. A branch name is free text chosen by a person or a model.
- **`NULL` means no branch was recorded**: the line names none, or the row was stored
  before this migration and its transcript has not been re-read since. Why a line would
  name none is not characterised here: in the measurement above every session named at
  least one branch, so that case is provided for and was not observed. `HEAD` is stored as
  written; it is the name git gives a detached checkout.
- **One branch per message.** A message's five bucket rows carry the same branch. It moves
  with the settled read, like the model and the timestamp, and a re-read fills a stored
  `NULL` without waiting for one: that is how the rows stored before the column existed
  get their branch on the one-time re-read that checkpoint revision 7 forces. A stored
  branch is never cleared by a read that carries none.
- **Not in the `ingest_seq` trigger** (migration 22), for the reason `sessions.title` is
  not: the one-time re-read would otherwise report every session as changed on
  `/api/changes`.

## `usage_attribution` — what the tokens were spent under

Added 2026-12-30 by migration 43. The ledger says how many tokens a message cost, on which
model and for which agent. This table says under which skill, for which MCP server and tool,
from which kind of request and at which effort level. Why it is a table and not columns of the
ledger is [ADR-0014](../contributing/decisions/adr-usage-attribution-side-table.md).

```sql
CREATE TABLE usage_attribution (
  message_id     TEXT PRIMARY KEY,
  skill          TEXT CHECK (length(skill) BETWEEN 1 AND 120),
  plugin         TEXT CHECK (length(plugin) BETWEEN 1 AND 120),
  mcp_server     TEXT CHECK (length(mcp_server) BETWEEN 1 AND 120),
  mcp_tool       TEXT CHECK (length(mcp_tool) BETWEEN 1 AND 120),
  agent_type     TEXT CHECK (length(agent_type) BETWEEN 1 AND 120),
  request_source TEXT CHECK (request_source IN ('sdk', 'agent:builtin', 'agent:custom')),
  effort         TEXT CHECK (effort IN ('low', 'medium', 'high', 'xhigh', 'max'))
) WITHOUT ROWID;
```

- **One row per message, not per bucket.** The key is the ledger's `message_id`. Session,
  agent, instant, model and tokens are the ledger's and are not repeated here.
- **`NULL` is "not recorded, or not a value that may be stored"**, never "none". A message
  without any label has no row. A reader must `LEFT JOIN` from `token_usage` and report the
  rest as "not recorded"; an inner join would lose those tokens.
- **Names are stored exact or not at all.** A skill, plugin, server, tool or agent type that
  the label storage rule (`apps/server/src/ingest/label.ts`) would mask or cut is `NULL`: a
  changed name would name something else. An unknown request source or effort is `NULL` too.
- **`agent_type` is empty for a user-defined agent.** The record says `agent:custom` and no
  type; `agents.subagent_type` has it.
- **Compaction calls have no label.** The request that writes a compaction summary is in the
  ledger, but the file it is read from names none of these.
- **`effort` is the level the message ran at.** What a spawn asked for is
  `agent_spawns.asked_effort`.
- **The ledger decides who owns a message.** A label is written only for a message the ledger
  holds under the session being ingested. A copy of that message in another session brings no
  label.
- **Labels are merged.** A re-read replaces a label with a newer value and never with `NULL`,
  and an identical replay updates no row. So a re-read does not remove a name that a later,
  stricter storage rule rejects: the name stays until its message's ledger rows go. A change that
  tightens the rule must clear the stored labels in its own migration and force a re-read, which
  stores again the ones that pass.
- **Rows go with the ledger's.** A trigger deletes the row with the last ledger row of its
  message. There is no retention rule of its own.
- **The kind of credential is the session's.** A label row does not say whether its dollars were
  billed or are an estimate. A reader gets that from `sessions.credential_kind` of the ledger
  row's session.
- **Not in any change counter.** A pass that changes only labels leaves `ingest_seq` and the
  ingest clocks where they were, so a reader must not key a cache on them for these facts.
- **Two indexes**, on `skill` and on `(mcp_server, mcp_tool)`, both only over rows that have
  the value, because few do. Effort, request source and agent type are on most messages. A read
  by one of them visits most of the ledger anyway, so they have no index.

### What the corpus holds

PROVISIONAL, one corpus of 536 sessions with usage, 442,391 messages and 2.2 million ledger rows
(2026-12-30). 437,853 messages have a label row.

| Column           | Messages with a value | Different values |
| ---------------- | --------------------- | ---------------- |
| `effort`         | 437,807               | 4                |
| `request_source` | 287,427               | 3                |
| `agent_type`     | 228,252               | 10               |
| `skill`          | 60,666                | 16               |
| `mcp_server`     | 2,227                 | 11               |
| `mcp_tool`       | 2,227                 | 52               |
| `plugin`         | 55                    | 1                |

The table and its indexes take 35 MB beside a ledger table of 368 MB. A sum of all tokens by one
label, model, bucket and day took 9 to 27 ms for the last 24 hours, 0.2 to 0.6 s for 7 days, 0.6
to 1.7 s for 30 days and 2.3 to 5.6 s for all time (best of three, on a loaded machine).

## `token_usage_branch_rollup` — cost by git branch

Added 2026-12-19 by migration 33 (`usage-git-branch`). It is the sibling of
`token_usage_rollup` below, and like it a table of **work already done**: it equals a
direct grouped scan of `token_usage` by construction.

```sql
CREATE TABLE token_usage_branch_rollup (
  session_id TEXT    NOT NULL,
  model      TEXT    NOT NULL,
  bucket     TEXT    NOT NULL,
  day        TEXT    NOT NULL,
  git_branch TEXT    NOT NULL,
  tokens     INTEGER NOT NULL,
  row_count  INTEGER NOT NULL,
  PRIMARY KEY (session_id, model, bucket, day, git_branch)
) WITHOUT ROWID;
```

- **A second table, so the first keeps its grain.** `token_usage_rollup` bounds every cost
  read and is held to the ledger by its own proof suites. Adding the branch to its key
  would have changed the grain those proofs are written against. This table carries the
  branch instead, and nothing about the first one changed.
- **No rate in the key.** The sibling stores which pricing row won for each
  `(session, model, bucket, day)` group; this table stores only tokens. So nothing here
  resolves a dated rate, no `model_pricing` change can make a row stale, and it needs
  three triggers where the sibling needs six.
- **Priced at read time from the sibling.** Both tables are stored in primary-key order
  and share the first four key columns, so the reader walks them side by side with no sort
  and no lookup table. A group with one rate row prices each of its branch rows at that
  rate. A group with several rate rows and one branch row gives that branch each rate
  row's tokens. Only a group with several of both — a price that took effect mid-day, in a
  session that was on more than one branch that day — is split from `token_usage` itself,
  one indexed slice of one session.
- **`git_branch` is `''` for "no branch recorded"**, a total non-`NULL` encoding for the
  reason `rate_effective_from` has one. The column's `CHECK` on `token_usage` makes `''`
  unstorable there, so it cannot collide with a real branch.
- **`day`, `row_count`, `WITHOUT ROWID` and the trigger bodies** are the sibling's, for
  the sibling's reasons: the day is derived through the same canonical `strftime` form, a
  group of zero-token rows is still a group, and each trigger applies a signed delta and
  prunes an emptied group last.
- **The reader withholds, it does not guess.** The two tables must list the same groups
  with the same token totals. The reader checks every group as it walks, whatever scope
  was asked for, and on the first mismatch it returns no per-branch figure at all:
  `branches` is `null` in the response. It does not throw, because every other figure of
  the summary comes from the sibling alone and is exactly what it was before this table
  existed. It is pinned by `apps/server/test/db-token-usage-branch-rollup.test.ts` on the
  table and `api-cost-branches.test.ts` and `api-cost-summary-equivalence.test.ts` on the
  read; the last one re-derives every per-branch figure from `token_usage` and
  `model_pricing` alone.
- **What it costs.** One more ordered scan and a walk on each cold cost-summary read.
  Measured 2026-12-19 on a synthetic 382,500-row ledger (1,500 sessions, 45,000 groups in
  each rollup) on one M4 Mac mini under heavy concurrent load, best of 15: 13 ms for the
  sibling's scan alone, 39 ms for this table's scan plus the walk. Treat the ratio as the
  finding — the cold read roughly doubles and stays bounded by rollup size, not by ledger
  size — and the absolute numbers as that corpus on that machine.

## `token_usage_rollup` — the bounded cost read

Added 2026-09 by migration 16 (`token-usage-rollup`, review M-19). `token_usage` is the
one table whose retention is deliberately refused — cost history *is* the product — so it
grows with corpus age forever, and `GET /api/cost/summary` used to price and group all of
it on every cold read. This table bounds that read. It is a table of **work already done**,
in the sense the `ingest_checkpoints` entry uses: dropping it costs a rebuild and changes
no output, because it equals a direct grouped scan of `token_usage` by construction.

```sql
CREATE TABLE token_usage_rollup (
  session_id          TEXT    NOT NULL,
  model               TEXT    NOT NULL,
  bucket              TEXT    NOT NULL,
  day                 TEXT    NOT NULL,
  rate_effective_from TEXT    NOT NULL,
  tokens              INTEGER NOT NULL,
  row_count           INTEGER NOT NULL,
  PRIMARY KEY (session_id, model, bucket, day, rate_effective_from)
) WITHOUT ROWID;
CREATE INDEX idx_token_usage_rollup_model_bucket ON token_usage_rollup(model, bucket);
```

- **The grain pins the resolved pricing row, not merely the day.** The review asked for
  `(session, model, day)`; that grain is unsound twice over. Rates are keyed by
  `(model, bucket)`, so input and output tokens of one model cannot share a row that is
  ever repriced from tokens. And a `model_pricing.effective_from` that falls mid-day splits
  one `(session, model, bucket, day)` group across two rates — 1000 tokens at one rate plus
  1000 at another is not 2000 tokens at either, and no arithmetic on a stored total
  recovers the split. Carrying `rate_effective_from` in the key makes the rollup exact on
  precisely the days a price changed, which are the days an operator looks at.
- **Tokens, never dollars.** The row stores what was measured and *which* rate row won;
  the dollar is computed at read time as a lookup on that stored key. A rate correction
  therefore never leaves a stale dollar behind — the pricing triggers below rebuild the
  affected `(model, bucket)` slice instead.
- **A NULL-free key.** SQLite treats `NULL`s as distinct under a uniqueness constraint, so
  a nullable key column would make `ON CONFLICT` never match and the table would collect
  one un-mergeable row per event. `day` is `'unknown'` when `occurred_at` is `NULL` (the
  sentinel the summary already used) and `rate_effective_from` is `''` when no rate
  resolves — a value migration 14's guard makes unstorable in `model_pricing`, so it cannot
  collide with a real one.
- **`WITHOUT ROWID`** so the table *is* its primary key and records no insertion order:
  the file stays byte-identical under the P0 double-replay proof regardless of the order in
  which groups first appeared.
- **Six triggers keep it exact.** `AFTER INSERT` / `UPDATE` / `DELETE` on `token_usage`
  apply the row's delta to its group; `AFTER INSERT` / `UPDATE` / `DELETE` on
  `model_pricing` recompute the affected `(model, bucket)` slice as a **full rebuild**, not a
  delta, because a full rebuild is idempotent and therefore immune to the order in which
  the triggers fire. Migration 38 rewrites them to carry `long_tokens`, the part of `tokens`
  that came from requests over the model's base prompt tier: a second measure, not a key, so
  the grain and the row count stay the same. Every key expression wraps both timestamps in the same canonical
  `strftime` form that migrations 14 and 15 enforce.
- **The reader has no fallback.** `getCostSummary` selects from this table and throws if
  it is absent; it does not quietly rescan `token_usage`. The cutover was a separate change
  from the migration and is pinned by the equivalence suite
  (`apps/server/test/db-token-usage-rollup-equivalence.test.ts`,
  `db-token-usage-rollup-seed.test.ts`, `db-token-usage-rollup-trigger-order.test.ts` on
  the table itself; `api-cost-summary-equivalence.test.ts` on the read) — the suite compares
  the table against a direct grouped scan after every mutation shape, which is the whole
  value of the table. The code records the measured effect on a synthetic 751,275-row
  ledger on one M4 Mac Mini: a cold summary read went from a median of 947 ms of blocked
  event loop to 58 ms, interleaved so neither path got the warmer cache. Treat the shape as
  the finding and the numbers as that ledger on that machine.

## `model_pricing` — versioned rates

CD-4: *"versioned `model_pricing` (`effective_from`, `verified_on`)."* `WP-C1` adds the
concurrency shape: *"Multiple `effective_from` rows per bucket without conflict."*

The **real DDL** (migration 7, `model-pricing-with-seed`) is long-format to match
`token_usage` — one rate row per `(model, bucket, effective_from)` (migration 38 adds the
nullable `usd_per_mtok_long`, the rate for requests over the model's base prompt tier):

```sql
CREATE TABLE model_pricing (
  model          TEXT NOT NULL,
  bucket         TEXT NOT NULL CHECK (bucket IN ('input','output','cache_read','cache_write_5m','cache_write_1h')),
  usd_per_mtok   REAL NOT NULL,
  effective_from TEXT NOT NULL,
  PRIMARY KEY (model, bucket, effective_from)
);
```

- **`effective_from`** shipped as designed: the resolver picks the latest rate with
  `effective_from <=` the usage row's timestamp, and the composite primary key lets
  multiple dated rows per `(model, bucket)` coexist without conflict — `WP-C1`'s
  done-when. **`verified_on` was not built** — the seed carries its provenance in code
  comments instead; a dedicated verification-date column remains a reasonable future
  addition once prices are ratified.
- **The seed is `PROVISIONAL`, and honestly so**: approximate list prices for the exact
  model-id byte-strings observed in the real corpus, floored at an `effective_from` early
  enough to cover all historical messages — a mechanism proof for the cost engine, not a
  billing source. `<synthetic>` is priced $0 by design.
- **No silent $0, enforced at runtime**: an unknown model id, or a missing rate for a
  bucket with nonzero tokens, raises `PricingError` and **halts ingest before any row is
  written** (or returns an explicit `422` on the analysis endpoint) — "refusing to price
  at $0" is a hard gate, not a label. Zero-token buckets need no price row.
- **The designed CI staleness gate** (`WP-C6` — an unpriced model+bucket in the fixture
  corpus fails the build) is not verified as wired in CI; the runtime halt above is the
  enforcement that provably exists. *Amended 2026-09-30 (owner decision D13(a)):* the CI
  gate will not be built. `WP-C6` now means the runtime halt above plus a real-corpus boot
  before every tag, a [HUMAN] box in `RELEASE.md` §6 that also re-reads the Anthropic
  pricing page (D17(a)). The synthetic CI fixtures use models the seed deliberately leaves
  unpriced, so only the real, local corpus can show a stale seed.

### What the seed actually contains

Thirteen models at one `effective_from` floor of `2026-01-01` — five from the original seed
(migrations 7 and 11), each expanded into all five buckets, two added explicitly by
migration 18 on 2026-09-10, one by migration 19 on 2026-09-26, one by migration 24 on
2026-10-28, one by migration 25 on 2026-10-30, one by migration 36 and two by migration 37 on
2026-12-24.
Migration 20 (2026-09-26)
adds no model; it corrects the seeded Sonnet 5 rows in place:

| `model` | input $/Mtok | output $/Mtok |
|---|---|---|
| `claude-opus-4-8` | 5 | 25 |
| `claude-sonnet-5` (corrected by migration 20) | 2 | 10 |
| `claude-fable-5` | 10 | 50 |
| `claude-haiku-4-5-20251001` | 1 | 5 |
| `<synthetic>` | 0 | 0 |
| `claude-opus-5` (migration 18) | 5 | 25 |
| `claude-fable-5-1` (migration 18) | 10 | 50 |
| `claude-opus-5-5` (migration 19) | 4 | 20 |
| `claude-sonnet-5-5` (migration 24) | 2 | 10 |
| `claude-haiku-5-5` (migration 25, ≤100k-token prompts only) | 0.10 | 0.50 |
| `claude-fable-5-2` (migration 36) | 8 | 40 |
| `claude-opus-5-6` (migration 37) | 4 | 20 |
| `claude-sonnet-5-6` (migration 37) | 2 | 10 |

For the four other seed models the three cache buckets are **derived** from the input rate rather
than listed separately: `cache_read` at 0.1×, `cache_write_5m` at 1.25×, `cache_write_1h`
at 2.0×. Migration 18's two models carry all five buckets **explicitly**, copied from the
platform pricing page fetched 2026-09-10: Opus 5 reads cache at 0.50 and writes it at 6.25
(5-minute) / 10 (1-hour), which happens to follow the derivation; Fable 5.1 reads cache at
0.25 — 0.025× its input rate, not 0.1× — and writes it at 12.50 / 20. A derived row would
have priced every Fable 5.1 cache read four times too high, which is why the derivation was
not reused. Migration 19's Opus 5.5 reads cache at 0.20 — 0.05× its input rate, a third
ratio no derivation covers — and writes it at 5 / 8, copied from the same page fetched
2026-09-26. Migration 20 writes Sonnet 5's five rows explicitly too (cache read 0.20, writes
2.50 / 4 — the standard ratios, spelled out so every figure sits in the checksummed SQL).
Migration 24's Sonnet 5.5 reads cache at 0.10 — 0.05× input — and writes it at 2.50 / 4,
copied from the page fetched 2026-10-28. Migration 25's Haiku 5.5 rows are its base tier
(prompts up to 100,000 tokens): cache read 0.01, writes 0.125 / 0.20, copied from the page
fetched 2026-10-30. Its over-100k rates are in the `usd_per_mtok_long` column of the same
rows since migration 38 ([cost model](cost-model.md)). Migration 36's Fable 5.2 reads cache at 0.20 — 0.025× input,
like Fable 5.1 — and writes it at 10 / 16, copied from the page fetched 2026-12-24.
Migration 37's two models read cache at 0.05× input, like Opus 5.5: Opus 5.6 at 0.20 with
writes at 5 / 8, Sonnet 5.6 at 0.10 with writes at 2.50 / 4. All 65 rows carry the same
PROVISIONAL label.

Two details in that table are load-bearing rather than cosmetic. The keys are the **exact
`message.model` byte-strings** emitted in the corpus, verified 2026-07-13 against
`~/.claude/projects` (`claude-opus-4-8` ×4819, `claude-sonnet-5` ×3286, `claude-fable-5`
×1849, `claude-haiku-4-5-20251001` ×2, `<synthetic>` ×17). The cost engine does a hard
exact-string lookup and halts on any id absent from the table, so a bare `opus-4-8` key
without the `claude-` prefix — or a haiku key without its date suffix — would make every
real ingest halt. The right fix for a new model is always to add its exact string, never to
"normalize" the id on the read side.

That is exactly what happened next. A boot over the real corpus on 2026-09-09
(`docs/measurement/time-to-understand-log.md` §0.4) found the corpus had moved on to
`claude-opus-5` (48 of 60 sessions) and `claude-fable-5-1` (4 sessions), neither in the
seed, so 52 sessions halted at the gate and 8 reached the database. A second boot on
2026-09-18, at schema 18 over the same machine's corpus (54 sessions by then), admitted 54 of
54 with `sessionsExcluded` 0 (§0.5 of the same log). Migration 18 adds those two exact
strings and nothing else; it is the first migration shipped under the rule the
migration-11 paragraph below ends on. A third boot on 2026-09-26, still at schema 18, found
the corpus had moved again, to `claude-opus-5-5`: 27 of 61 sessions refused, 34 admitted
(§0.6). Migration 19 adds that one exact string the same way.

The `effective_from` floor is **not** the seed's authoring date. `computeCostUsd` resolves
the latest rate with `effective_from <=` the message timestamp and throws when none is
effective; the real corpus contains messages reaching back to 2026-07-03, roughly 12.2k of
them before the seed was written, so a floor at the authoring date would have halted every
historical ingest. These are one flat mechanism-proof price applied across the whole
observed window, so the floor is set before the corpus begins. **The price numbers remain
PROVISIONAL and still await ratification** — only the coverage floor moved, so that the
engine can price historical data at all.

**Migration 11 exists because those constants were once edited in place.** The original
migration 7 wrote bare keys (`opus-4-8`, `sonnet-5`, `fable-5`, `haiku-4-5`) at a
`2026-07-11` floor; the seed was later corrected to the corpus-exact keys and the earlier
floor. Because the runner skips by recorded id, a database that had already applied the
original 7 kept the old rows — and under the corrected code every real message then failed
the `PricingError` halt gate. Migration 11 converges both histories: it deletes exactly the
original seed's rows (matched on that specific `effective_from` **and** that specific set of
model keys) and upserts the canonical ones. On a database that ran the corrected 7 the
delete matches nothing and the upsert rewrites identical values, so either starting state
ends row-identical, and operator-authored rows — any other model key or `effective_from` —
are never touched. The seed derivation is duplicated inside migration 11's own body rather
than shared through a helper, on purpose: the content checksum covers the function's
source, and a shared helper would let a future rate-multiplier edit escape it. Since then,
the pricing constants are **frozen** and covered by every migration's checksum; a price
change must ship as a new migration carrying its own inline data.

**Migration 18 is that rule applied once.** It inserts ten rows inline — the two corpus
models above, five buckets each, at the same floor spelled in the canonical form migration
14 enforces — with `ON CONFLICT DO UPDATE` on the primary key, so a row an operator wrote
by hand at that instant (the measurement log's scratch-database workaround) converges to
the official figure instead of aborting the boot, while a row at any other instant or for
any other model is never touched. Its numbers live inside the SQL text rather than as
JavaScript literals, so the content checksum comes out identical under every executor the
repo runs (`apps/server/test/migration-checksum-pin.test.ts` explains why a JavaScript
`0.5` would not). One figure it deliberately leaves alone: the pricing page fetched the
same day lists Sonnet 5 at 2 / 10 where the seed carries 3 / 15. That is a rate change,
not a coverage gap, and it waited for the owner's decision (D10) rather than being folded in
here.

**Migration 20 is that decision (2026-09-26).** The pricing page re-read that day says the
$2 / $10 launch price "is now the standard price" and that the scheduled increase to $3 / $15
"will not occur" — so 3 / 15 was never in force, and every Sonnet 5 dollar shown before it
was 1.5× too high on every bucket. The correction therefore rewrites the seed's five floor
rows in place through the same `ON CONFLICT DO UPDATE` rather than adding a later-dated row,
which would have kept the cancelled price in force for every earlier message. Only
`usd_per_mtok` changes, which migration 16's rollup trigger deliberately does not watch (the
rate is applied at read time), so stored Sonnet 5 usage re-prices on the next read with no
re-ingest. A Sonnet 5 row an operator wrote at any other instant is left alone.

### `pricing_audit` — the operator's rate history (migration 27, R15)

Since R15 a rate after the seed is written by the operator `pricing` CLI, not by a
migration ([cost model, *Changing a rate*](cost-model.md#changing-a-rate-the-pricing-cli-r15)).
Each rate the CLI changes writes one row here in the same transaction:

```sql
CREATE TABLE pricing_audit (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  recorded_at           TEXT NOT NULL,
  source                TEXT NOT NULL CHECK (source IN ('cli')),
  model                 TEXT NOT NULL,
  bucket                TEXT NOT NULL CHECK (bucket IN
                          ('input', 'output', 'cache_read', 'cache_write_5m', 'cache_write_1h')),
  effective_from        TEXT NOT NULL,
  usd_per_mtok          REAL NOT NULL,
  previous_usd_per_mtok REAL,
  note                  TEXT
);
```

`previous_usd_per_mtok` is `NULL` when the write created a row, and holds the replaced rate
when it corrected one at the same instant. Migration 38 adds `usd_per_mtok_long` and
`previous_usd_per_mtok_long`, the same pair for the long-prompt rate. Two triggers abort any `UPDATE` or `DELETE`, the
same guard `events_raw` has. Retention never touches the table. It has no foreign key to
`model_pricing`, so the history stays readable after a rate is replaced.

## `ingest_checkpoints` — durable replay memory

This table has no design-basis ancestor; it was added by migration 9 for `WP-IN10`, and it
is the one table on this page that is explicitly **not** a source of truth.

```sql
CREATE TABLE ingest_checkpoints (
  scope           TEXT NOT NULL,
  session_id      TEXT NOT NULL,
  fingerprint     TEXT NOT NULL,
  ingest_revision INTEGER NOT NULL,
  recorded_at     TEXT NOT NULL,
  PRIMARY KEY (scope, session_id)
) WITHOUT ROWID;
```

Its job is to let a restart skip the sessions whose bytes have not moved since the last
run. Every row is a **cache of work already done**: dropping the whole table costs exactly
one full replay and changes no result the dashboard shows. That framing is what licenses
the store to degrade rather than crash — a checkpoint that cannot be read or written is a
performance loss, never a correctness one, so the ingest path continues without it.

Three column decisions carry the reasoning:

- **`scope` is a sha-256 of the resolved corpus root, not the root itself.** An absolute
  path on this machine encodes the operator's home directory, and the same hygiene that
  strips paths out of sanitized failure reports applies to anything the database persists.
  A different corpus root hashes to a different scope and therefore replays in full, which
  is the correct behavior anyway.
- **`ingest_revision` is a code-side semantics stamp** (`REPLAY_CHECKPOINT_REVISION`,
  currently `14`; its history is in `db/replay-checkpoints.ts`). Bumping it invalidates
  every checkpoint at once. That is the intended
  mechanism by which a parser, cost-engine, or schema change forces the corpus to be
  re-read, instead of letting stale projections survive behind a fingerprint that still
  matches. Reuse is only ever claimed for the current revision.
- **`PRIMARY KEY (scope, session_id)` with `WITHOUT ROWID`** — every access is a point
  lookup or a scan on that key, and there is no surrogate id worth storing.

There is a fourth safeguard that is not a column: reuse is granted only when the projection
it stands for actually exists. The lookup joins `EXISTS (SELECT 1 FROM sessions …)`, so a
checkpoint whose session row has since been pruned or never landed is ignored rather than
believed. A checkpoint may never be the reason a session is invisible.

The fingerprint itself, and the in-memory tier that backs this table, are described in
[ingest & reconciliation](../architecture/ingest-reconciliation.md).

## `api_errors` — failed API attempts

Added 2026-12-22 by migration 34 (`api-errors`). When a request to the model API fails,
Claude Code appends a `type: "system"`, `subtype: "api_error"` record to the transcript before
it retries. This table keeps those records, so a slow hour can be told apart from an hour
of retries.

```sql
CREATE TABLE api_errors (
  uuid            TEXT    PRIMARY KEY,
  session_id      TEXT    NOT NULL,
  agent_id        TEXT    NOT NULL,
  occurred_at     TEXT    NOT NULL,  -- CHECK: canonical YYYY-MM-DDTHH:mm:ss.sssZ
  status          INTEGER,           -- CHECK: NULL or 100-599
  connection_code TEXT,              -- CHECK: NULL or 1-120 characters
  network_down    INTEGER,           -- CHECK: NULL, 0 or 1
  source          TEXT,              -- CHECK: NULL or 1-120 characters
  retry_attempt   INTEGER,           -- CHECK: NULL or >= 0
  max_retries     INTEGER,           -- CHECK: NULL or >= 0
  retry_in_ms     INTEGER            -- CHECK: NULL or >= 0
) WITHOUT ROWID;
CREATE INDEX idx_api_errors_occurred_at ON api_errors (occurred_at);
CREATE INDEX idx_api_errors_session ON api_errors (session_id, occurred_at);
```

- **One row is one failed attempt**, not one request. A request that failed three times and
  then went through is three rows.
- **`uuid` is the record's own id**, so reading a line again finds its row and changes
  nothing. A resumed or forked session copies history lines into a new file; such a record is
  stored once, under the session the `token_usage` ownership rule picks.
- **The message text is not stored.** The record carries it in several fields; the parser
  reads none of them. `connection_code` and `source` are short words from the record, and
  they pass the label storage rule (`apps/server/src/ingest/label.ts`) like every other
  label.
- **`NULL` means the record did not carry the field in the expected shape.** Nothing is
  derived from another field: an attempt with no status and no connection word stays
  unclassified.
- **`agent_id` follows the usage ledger**: the transcript the line sits in owns it, and the
  main agent's id is the session id.
- **A record without a `uuid` or a readable `timestamp` is not stored.** The parser counts
  those, but the count is not persisted, so no page can show it. None was seen in the
  measurement below.
- **What the corpus holds.** On the author's corpus (2026-12-22): 3,004 records in 117 main
  transcripts and none in a subagent transcript. 29 carried an HTTP status (529, 401 or
  408; no 429) and 2,961 a connection error word. That is a `PROVISIONAL` single-corpus
  observation.
- **Not in the `ingest_seq` trigger** (migration 22), for the reason `sessions.title` is
  not. Retention has no rule for this table, so its rows do not expire.

## `tool_calls` — one row per tool call

Added 2026-12-23 by migration 35 (`tool-calls`). Every tool call is a `tool_use` block in the
calling agent's transcript, and its outcome is the `tool_result` block that answers it. This
table keeps the name and the outcome flags, so an agent that retried a failing command forty
times can be told apart from one that did not.

```sql
CREATE TABLE tool_calls (
  tool_use_id        TEXT    PRIMARY KEY,  -- CHECK: 1-128 characters
  session_id         TEXT    NOT NULL,
  agent_id           TEXT    NOT NULL,
  tool_name          TEXT,                 -- CHECK: NULL or 1-128 of A-Z a-z 0-9 _ . : -
  called_at          TEXT,                 -- CHECK: NULL or canonical YYYY-MM-DDTHH:mm:ss.sssZ
  result_recorded    INTEGER NOT NULL,     -- CHECK: 0 or 1
  is_error           INTEGER,              -- CHECK: NULL, 0 or 1
  detail_recorded    INTEGER NOT NULL,     -- CHECK: 0 or 1
  interrupted        INTEGER,              -- CHECK: NULL, 0 or 1
  timed_out_after_ms INTEGER,              -- CHECK: NULL or >= 0
  result_at          TEXT                  -- CHECK: NULL or canonical instant (migration 41)
  -- CHECK: no is_error and no detail without a result;
  -- CHECK: no interrupted and no timed_out_after_ms without a detail
) WITHOUT ROWID;
CREATE INDEX idx_tool_calls_session ON tool_calls (session_id, agent_id);
```

- **One row per call, not one counter per tool.** A call is written before its result, often
  in a different ingest pass. The row is inserted unanswered and updated in place when the
  answer arrives, and reading a line again changes nothing. A counter could do neither.
- **`tool_use_id` is the block's own id.** A resumed or forked session copies history into a
  new file; such a call is stored once, under the session the `token_usage` ownership rule
  picks. Inside a session, a call copied into a fork's transcript stays with the parent.
- **`tool_name` is stored as written or not at all.** It is the grouping key, so a cut or
  masked name would merge or split tools. A name outside the alphabet, too long or shaped
  like a credential is `NULL` (`apps/server/src/ingest/tool-name.ts`), and the call is still
  counted.
- **`NULL` is "not recorded", never "no".** `interrupted` and `timed_out_after_ms` are read
  only from an object `toolUseResult` on a record that answers exactly one call; otherwise
  `detail_recorded` is `0`.
- **`result_at` is when the result was recorded** (added 2026-12-26). `result_at - called_at`
  includes the time a call waited for permission. For a call started in the background it is
  the acknowledgement, not the end of the work.
- **`agent_id` follows the usage ledger**: the transcript the block sits in owns the call,
  and the main agent's id is the session id.
- **A block without a usable id is not stored.** The parser counts those, but the count is
  not persisted. None was seen in the measurement below.
- **What the corpus holds.** On the author's corpus (2026-12-23, names, flags and counts
  only): 427,396 distinct calls in 4,880 transcripts of 527 sessions, about two thirds of
  them made by subagents, to 27 tool names plus MCP tools (3,114 calls). The longest
  name is 46 characters and every name fits the alphabet. 40 ids repeat inside one
  transcript and 286 sit in more than one transcript of their session. 82 calls have no
  result. Of the result blocks, 6,958 are flagged as errors, 358,090 as not, and 63,187 carry
  no flag. 603 results record a timeout, and none of those is flagged as an error. 111,817
  carry an `interrupted` flag, and it is `false` on every one. These are `PROVISIONAL`
  single-corpus observations.
- **Size.** A table with this schema less its `CHECK`s, filled with 427,396 synthetic rows
  (random ids of the real length, one short tool name), takes 112 MB: 65 MB for the rows and
  47 MB for the index, about 260 bytes per call. `PROVISIONAL`: real names and flags vary, so
  the real table will differ somewhat.
- **Not in the `ingest_seq` trigger** (migration 22), for the reason `api_errors` is not.
  Retention has no rule for this table, so its rows do not expire.

## Session records — hook runs, limits and compactions

Added 2026-12-26 by migration 41 (`session-records`). Four tables hold facts that Claude Code
writes into a transcript beside the conversation. They share one shape:

- **One row per transcript record**, keyed by the record's own `uuid`, so reading a line
  again changes nothing. A `/usage` record lists several limits, so its key is
  `(uuid, ordinal)`.
- **A copied record is stored once.** A fork's or a resumed session's transcript repeats
  history lines. Inside a session the copy stays with the parent; across sessions the
  `token_usage` ownership rule picks the owner.
- **`agent_id` follows the usage ledger**: the transcript the record sits in owns it, and the
  main agent's id is the session id.
- **Every word passes the label storage rule** (`apps/server/src/ingest/label.ts`): masked,
  one line, at most 120 characters. `NULL` means the record did not carry the field.
- **Each has two indexes**, `(session_id, instant)` and `(instant)`.
- **Not in the `ingest_seq` trigger** (migration 22), for the reason `tool_calls` is not. A
  pass that changes only hook runs, `tool_calls.result_at` or `sessions.credential_kind` may
  leave `ingest_seq` where it was, so a reader must not key a cache or a change feed on it for
  these facts.

A record is stored only when its `uuid` has the shape of a uuid and its `timestamp` is
readable; the parser counts the others.

Known limits:

- **Nothing bounds these tables.** Retention has no rule for them, so their rows do not
  expire, and `hook_runs` is by far the largest.
- **A partial pass** (the main transcript is over the read cap) leaves the main agent's rows
  as they are. When an inline fork of the main agent holds a copy of its records, the copies
  count as the fork's until the next whole pass, and a copy of a call that stops before the
  result sets `result_at` to `NULL`, as it does `result_recorded` to 0.
- **A commit by another connection** between the check for stored rows and the write
  transaction makes the pass compare every record of the session under the write lock. The
  result is the same; the lock is held longer.
- **A record that two subagents repeat** belongs to the transcript that is read first, and
  subagent files are read in directory order. The usage ledger does the same.

### `hook_runs`

```sql
CREATE TABLE hook_runs (
  uuid        TEXT    NOT NULL PRIMARY KEY,
  session_id  TEXT    NOT NULL,
  agent_id    TEXT    NOT NULL,
  recorded_at TEXT    NOT NULL,  -- when the run was recorded, not when it started
  event       TEXT,              -- such as PreToolUse
  label       TEXT,              -- base name of the hook's script
  tool_use_id TEXT,              -- the call a tool event ran for
  is_async    INTEGER NOT NULL,  -- CHECK: 0 or 1
  outcome     TEXT,              -- CHECK: NULL, 'success', 'error' or 'cancelled'
  timed_out   INTEGER,           -- CHECK: NULL, 0 or 1
  exit_code   INTEGER,
  duration_ms INTEGER            -- CHECK: NULL or >= 0
);
```

- **The label is the script's base name and nothing else.** The command line, its arguments,
  the output and the message are never stored.
- **An asynchronous run names no command and no duration**, so its `label` and `duration_ms`
  are `NULL`. This dashboard's own hooks are asynchronous: they can be recognized only by
  `is_async` and the event, not by name. Some records hold a placeholder instead of a
  command; their label is `NULL` too.

### `limit_refusals`

```sql
CREATE TABLE limit_refusals (
  uuid                    TEXT NOT NULL PRIMARY KEY,
  session_id              TEXT NOT NULL,
  agent_id                TEXT NOT NULL,
  occurred_at             TEXT NOT NULL,
  limit_window            TEXT,     -- such as five_hour
  resets_at               TEXT,
  overage_status          TEXT,
  overage_disabled_reason TEXT,
  using_overage           INTEGER   -- CHECK: NULL, 0 or 1
);
```

- **One row is one refused request, not one limit reached.** Agents that run in parallel are
  each refused by the same limit. The limit belongs to the account, so **one limit hit is one
  distinct pair of `limit_window` and `resets_at`, across sessions**. A count of rows is a
  count of refused requests and must not be shown as a count of limits reached.
- **Two accounts are not told apart.** The record names none, so two accounts refused in the
  same window with the same reset time count as one hit.
- **Either half of the pair can be `NULL`** when the record did not carry it. A reader must
  decide what such a row counts as instead of letting a comparison drop it.

### `usage_limit_snapshots`

```sql
CREATE TABLE usage_limit_snapshots (
  uuid        TEXT    NOT NULL,
  ordinal     INTEGER NOT NULL,  -- place in the record's list
  session_id  TEXT    NOT NULL,
  agent_id    TEXT    NOT NULL,
  recorded_at TEXT    NOT NULL,
  limit_group TEXT,
  limit_kind  TEXT    NOT NULL,
  percent     REAL    NOT NULL,  -- CHECK: >= 0; may pass 100
  resets_at   TEXT,
  scope_model TEXT,              -- the model a per-model limit is about
  PRIMARY KEY (uuid, ordinal)
);
```

- A row exists only when someone ran `/usage`. It is what the account showed at that instant,
  not a running measurement.

### `compactions`

```sql
CREATE TABLE compactions (
  uuid          TEXT NOT NULL PRIMARY KEY,
  session_id    TEXT NOT NULL,
  agent_id      TEXT NOT NULL,
  recorded_at   TEXT NOT NULL,
  trigger_word  TEXT,     -- such as auto or manual
  tokens_before INTEGER,  -- CHECK: NULL or >= 0
  tokens_after  INTEGER,  -- CHECK: NULL or >= 0
  duration_ms   INTEGER   -- CHECK: NULL or >= 0
);
```

- **Dropped tokens are `tokens_before - tokens_after`**, so they are not stored. The record
  also carries a running total over the session, `cumulativeDroppedTokens`; it is a different
  number and is not read.

### What the corpus holds

On the author's corpus (2026-12-26, one full ingest of 552 sessions, counts only). These are
`PROVISIONAL` single-corpus observations. Every row's `agent_id` names a stored agent.

| Table | Rows | Sessions | From subagents |
|---|---|---|---|
| `hook_runs` | 340,574 | 206 | 241,808 |
| `limit_refusals` | 353 | 58 | 169 |
| `usage_limit_snapshots` | 32 | 16 | 0 |
| `compactions` | 11,153 | 387 | 6,037 |

- **Hook runs.** 281,846 synchronous runs succeeded, 51,739 failed and 2,313 were cancelled;
  4,676 were asynchronous. 22,202 synchronous runs have no label. The labels are 13 distinct
  names, the longest 19 characters.
- **Limits.** The 353 refusals are 29 limit hits. A reset time is exact: every refusal of one
  hit carries the same instant, so the pair needs no rounding.
- **Compactions.** All were automatic, and each carries both token counts and a duration.
- **Tool results.** Every one of the 480,541 answered calls has a `result_at`, none earlier
  than its `called_at`.
- **Size.** `hook_runs` takes about 128 MB with its indexes, near 375 bytes per run. The other
  three tables take under 5 MB together.

## Identity and outcomes — names, pull requests, spawns and workflow runs

Added 2026-12-29 by migration 42 (`identity-outcomes`): five tables, and `custom_title` and
`agent_name` on [`sessions`](#sessions). They say what a session was called, what it
produced and how its subagents were started. All of it was already in the files Claude Code
writes.

- **Two kinds of text.** An action, a phase and a label pass the label storage rule
  (`apps/server/src/ingest/label.ts`): masked, one line, at most 120 characters. A
  repository, a branch, a worktree path, a model, an effort and an isolation are of use only
  when exact, so they are stored unchanged, or as `NULL` when the rule would change anything
  in them.
- **What is never stored:** a prompt, a tool input or output, a command line, a commit
  message, a commit id, a URL, an agent's answer.
- **`git_operations` is written like the tables of migration 41**: one row per transcript
  record, and the same ownership rule for a copied record.
- **The other four are merged.** Each row is put together from several files, and a pass can
  fail to read one of them. A `NULL` never takes back a stored value, and an identical
  replay updates no row.
- **No foreign keys.** A workflow journal can name an agent that left no transcript.
- **Not in the `ingest_seq` trigger** (migration 22), for the reason `tool_calls` is not. A
  pass that changes only these tables or the two session columns may leave `ingest_seq` where
  it was, so a reader must not key a cache or a change feed on it for these facts.
- **Nothing here is an input of the ledger or the tree.** No token count, cost or parent is
  computed from these tables; a test compares all three before and after the migration.

Known limits:

- **Nothing bounds these tables.** Retention has no rule for them, so their rows do not
  expire.
- **A merged row is not taken back.** If Claude Code rewrote a file without a value it once
  held, the stored value stays.
- **A record that disappears leaves its row.** If a transcript no longer holds a record that
  an earlier pass read, the rows made from it stay, in all five tables.
- **A pass without the main transcript can move a git operation.** An inline fork can hold a
  copy of the main transcript's records. When a pass cannot read the main transcript, the
  operation's `agent_id` becomes that fork's, until the next full pass restores it. The
  operation is never stored twice.
- **A long path is not stored.** A worktree path over 120 characters is `NULL`, not cut.

### `session_pull_requests`

```sql
CREATE TABLE session_pull_requests (
  session_id TEXT    NOT NULL,
  repository TEXT    NOT NULL,  -- owner/name
  number     INTEGER NOT NULL,  -- CHECK: > 0
  linked_at  TEXT,              -- the earliest link; NULL when no link had an instant
  PRIMARY KEY (session_id, repository, number)
);
```

- **The key includes the session**: two sessions can work on one pull request.
- A link whose repository cannot be stored exactly has no row.
- The record also carries the URL. It is not read: repository and number identify the pull
  request.

### `git_operations`

```sql
CREATE TABLE git_operations (
  uuid                    TEXT NOT NULL,
  kind                    TEXT NOT NULL,  -- CHECK: 'branch', 'commit', 'push' or 'pr'
  session_id              TEXT NOT NULL,
  agent_id                TEXT NOT NULL,  -- the main agent's id is the session id
  occurred_at             TEXT NOT NULL,
  action                  TEXT,           -- as recorded, such as created or merged
  branch                  TEXT,           -- for kind 'branch', the ref acted on
  pull_request_number     INTEGER,
  pull_request_repository TEXT,
  PRIMARY KEY (uuid, kind)
);
```

- **The key has two columns** because one tool result can report a commit and a push.
- `NULL` means the record did not say, or the value could not be stored exactly.
- **`pull_request_repository` is taken from the pull request's URL**, which is read for that
  and not stored.
- This is what Claude Code recognised in a tool result, not the history of the repository.

### `agent_spawns`

```sql
CREATE TABLE agent_spawns (
  agent_id         TEXT    NOT NULL PRIMARY KEY,
  session_id       TEXT    NOT NULL,
  asked_background INTEGER,           -- CHECK: NULL, 0 or 1
  ran_background   INTEGER,           -- CHECK: NULL, 0 or 1
  asked_model      TEXT,
  asked_effort     TEXT,
  asked_isolation  TEXT,
  is_fork          INTEGER NOT NULL,  -- CHECK: 0 or 1
  spawn_depth      INTEGER,           -- CHECK: NULL or >= 0
  worktree_path    TEXT,
  worktree_branch  TEXT,
  worktree_removed INTEGER NOT NULL   -- CHECK: 0 or 1
);
```

- **`asked_*` is what the spawner's call named.** `NULL` means it named nothing, or the call
  was not read. The model that ran is in `token_usage.model`.
- **`ran_background` is what the agent's sidecar says.** It is a separate fact: a call can ask
  for the background and the agent still run in the foreground.
- **`spawn_depth` is Claude Code's own figure.** The tree is built from parents and never
  uses it.
- **`worktree_removed`** says the directory was cleanly removed. A path stored before that
  stays.
- An agent with neither a call nor a sidecar has no row. An agent id that two sessions carry
  belongs to the session `agents` gives it to.

### `workflow_runs` and `workflow_run_agents`

```sql
CREATE TABLE workflow_runs (
  session_id       TEXT    NOT NULL,
  run_id           TEXT    NOT NULL,  -- wf_...
  journal_recorded INTEGER NOT NULL,  -- CHECK: 0 or 1
  PRIMARY KEY (session_id, run_id)
);

CREATE TABLE workflow_run_agents (
  session_id      TEXT    NOT NULL,
  run_id          TEXT    NOT NULL,
  agent_id        TEXT    NOT NULL,
  position        INTEGER,  -- place in the journal, from 0
  phase           TEXT,
  label           TEXT,
  result_recorded INTEGER,  -- CHECK: NULL, 0 or 1
  PRIMARY KEY (session_id, run_id, agent_id)
);
```

- **The phases of a run are the distinct phases of its agents.** They have no table.
- **Membership is the run's directory or its journal.** An agent whose transcript lies in the
  directory and that no journal names has `NULL` in `position`, `phase`, `label` and
  `result_recorded`. A run without a journal has `journal_recorded` 0.
- **The run's own name, status and duration are not stored.** They are in
  `workflows/wf_<id>.json`, which also holds prompt text, and ingest does not read that file.

### What the corpus holds now

On the author's corpus (2026-12-29, two full ingests of 554 sessions, counts only). These are
`PROVISIONAL` single-corpus observations.

| Fact | Rows | Notes |
|---|---|---|
| `sessions.custom_title` | 3 | sessions that have one |
| `sessions.agent_name` | 2 | sessions that have one |
| `session_pull_requests` | 56 | in 5 sessions, each with an instant |
| `git_operations` | 1,132 | 648 branch, 347 push, 76 commit, 61 pull request |
| `agent_spawns` | 4,915 | one for every subagent |
| `workflow_runs` | 8 | all with a journal |
| `workflow_run_agents` | 126 | 38 with a phase and a label, 76 with a result |

- **Spawns.** 909 calls named a model, 227 an isolation and none an effort. Of those 227
  agents, 219 have a worktree path and branch, and the other 8 have a removed worktree and no
  path. 96 agents are forks. 33 asked for the background and ran in the foreground.
- **The storage rule dropped nothing.** Every value was stored as recorded. The longest
  worktree path has 85 characters and the longest worktree branch 32.
- **A second ingest changed nothing** in any session whose files had not changed in between:
  544 sessions, compared row by row over every table.

## Durations, prompts, messages and refusals

Added 2026-12-30 by migration 44 (`durations-messages-prompts`): seven tables. They say how long
a session waited for the model and for its tools, which prompt a message was spent on, who wrote
to whom, where a session came from, which MCP servers were not ready, and which tool calls were
refused.

- **What is already stored is not repeated.** The run time of a hook, a compaction or a tool
  call, and the pause before an API retry, are in `hook_runs`, `compactions`, `tool_calls` and
  `api_errors`.
- **"Not recorded" is not zero.** Every session read since migration 44 has a row in
  `session_durations`, with `NULL`s when it recorded no durations. With that row, no rows in
  another of these tables means that none were recorded. Without it, the session has not been
  read again since the upgrade, and a reader must say "not recorded". `sessions.partial_reason`
  tells a session whose main transcript could not be read.
- **What is never stored:** the text of a message or a prompt, a tool input, the reason for a
  refusal, an error message, the address a message was sent to.
- **`agent_messages`, `mcp_server_problems` and `tool_denials` are written like the tables of
  migration 41**: one record is one row (one row per server named, for MCP), an unreadable
  `uuid` or `timestamp` leaves the record out, and a copied record follows the same ownership
  rules.
- **`session_durations`, `prompts` and `session_lineage` are merged like those of migration
  42**: a pass that finds nothing never takes back a stored value. The four durations are replaced
  together, because they come from one record.
- **Nothing here is an input of the ledger or the tree.** No token count, cost or parent is
  computed from these tables. A message between agents is not an edge: it never creates or moves
  an agent and is never written to `orchestration_edges`.
- **No foreign keys.** A message can name an agent, and a lineage row a session, that the
  database does not hold.
- **Not in any change counter.** A pass that changes only these tables leaves `ingest_seq` where
  it was, so a reader must not key a cache on it for these facts.
- **Nothing bounds these tables.** Retention has no rule for them. The rows of
  `usage_message_facts` go with their message's last ledger row.

### `session_durations`

```sql
CREATE TABLE session_durations (
  session_id             TEXT    NOT NULL PRIMARY KEY,
  wall_ms                INTEGER,  -- CHECK on all four: NULL or >= 0
  api_ms                 INTEGER,
  api_without_retries_ms INTEGER,
  tool_ms                INTEGER
) WITHOUT ROWID;
```

- **Claude Code's own clock.** The four figures come from one record of the main transcript,
  `cost-state`, and are totals up to that record. The last readable one counts. A session that
  went on after it has run longer than `wall_ms` says. In 5 of 551 transcripts the totals went down
  from one record to a later one, so there they can cover only part of the session.
- **`wall_ms` includes the time the session waited for the user.**
- **`api_ms - api_without_retries_ms` is the time lost to retries**: failed attempts and the
  pauses between them.
- **The parts do not add up to the whole.** Agents run side by side, so `api_ms` or `tool_ms` can
  exceed `wall_ms`. What is left of the wall clock is not a stored fact.

### `usage_message_facts` and `prompts`

```sql
CREATE TABLE usage_message_facts (
  message_id  TEXT    NOT NULL PRIMARY KEY,
  prompt_id   TEXT,
  thinking_ms INTEGER   -- CHECK: NULL or >= 0
) WITHOUT ROWID;

CREATE TABLE prompts (
  prompt_id    TEXT NOT NULL PRIMARY KEY,
  session_id   TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  origin       TEXT  -- CHECK: NULL or one of the words below
);
```

- **`usage_message_facts` stands beside the ledger** as `usage_attribution` does, for the reasons
  in [ADR-0014](../contributing/decisions/adr-usage-attribution-side-table.md): one row per
  message, written only for a message the ledger holds under the session, merged, and removed by
  a trigger with the message's last ledger row.
- **Join it from the ledger with a `LEFT JOIN`.** The ledger has several rows per message, one
  per price bucket. Tokens can be summed over that join; `thinking_ms` cannot, because it would
  count once per bucket.
- **The prompt is found, not read.** A usage record does not name its prompt. Ingest walks up
  from it, parent by parent, to the nearest user record, which does. When that walk finds none,
  `prompt_id` is `NULL`, and those tokens belong to no prompt. A message with neither a prompt nor
  a thinking time has no row at all.
- **A subagent's messages count to the prompt the session was working on**, so the sum over a
  session's prompts and the messages without one is the session's total.
- **`thinking_ms` is part of the wait for the model**, not beside it.
- **`submitted_at` is the instant of the prompt's earliest record**, and `origin` is
  what the earliest record that names one says. On 268 of 15,444 prompts that is a later record.
- **A prompt belongs to the first session ingested with it.** No prompt was found in two sessions.
  If one ever is, its `session_id` depends on the order of ingest, unlike the owner of a ledger row.
- **`origin` says what submitted the prompt**: `human`, `peer`, `task-notification`,
  `coordinator`, `auto-continuation` or `unclassified`, `other` for a word ingest does not know,
  `NULL` when the record does not say. A prompt is not always a person's.

### `agent_messages`

```sql
CREATE TABLE agent_messages (
  id            TEXT    NOT NULL PRIMARY KEY,
  session_id    TEXT    NOT NULL,
  agent_id      TEXT    NOT NULL,  -- the agent of this session
  direction     TEXT    NOT NULL,  -- CHECK: 'sent' or 'received'
  kind          TEXT    NOT NULL,  -- CHECK: 'message' or 'handback'
  occurred_at   TEXT    NOT NULL,
  peer_kind     TEXT,     -- CHECK: NULL, 'agent', 'name', 'session', 'main' or 'parent'
  peer_agent_id TEXT,
  peer_name     TEXT,
  match_key     TEXT,
  delivered     INTEGER   -- CHECK: NULL, 0 or 1
);
```

- **A row is one end of a message.** `sent` is the call that sent it, `received` the record it
  arrived as. Both are kept, because the transcript of the other end can be missing. **One message
  can be two rows, so the two directions must never be added up.**
- **`match_key` is the id both ends share**, `NULL` when none was recorded. Two rows with one key
  are one message. A row without a key cannot be paired.
- **`handback` is a subagent giving its result to its parent.** Its `peer_kind` is `parent`, and
  the parent is `agents.parent_agent_id`.
- **The peer is the other end, as far as the record names it.** `main` is the main agent, whose id
  is the session id. An agent id or a name can be missing or unknown to the database. A name
  passes the label storage rule. An address (a path, a socket, `scheme:rest`, `host:port`) is a
  place on the machine or the network, so only its kind, `session`, is kept. A message sent to a
  session therefore has no name on the `sent` row.
- **`delivered` is what the answer to the call says**, and `NULL` on a row that was received.

### `session_lineage`

```sql
CREATE TABLE session_lineage (
  session_id        TEXT NOT NULL,
  relation          TEXT NOT NULL,  -- CHECK: 'resume', 'compact', 'subprocess' or 'other'
  source_session_id TEXT NOT NULL,
  source_started_at TEXT,
  PRIMARY KEY (session_id, relation, source_session_id)
) WITHOUT ROWID;
```

- **On a resume or a compaction the source is the session itself**, because Claude Code keeps the
  session's id. The row says that it happened, not when or how often. A reader that follows the
  sources must stop at a session it has seen.
- **A fork from another session is not recorded.** No record names such a source, so no row says
  "forked from", and nothing is inferred from names or times.

### `mcp_server_problems`

```sql
CREATE TABLE mcp_server_problems (
  uuid        TEXT    NOT NULL,
  state       TEXT    NOT NULL,  -- CHECK: 'pending' or 'failed'
  ordinal     INTEGER NOT NULL,  -- the server's place in the record's list
  session_id  TEXT    NOT NULL,
  agent_id    TEXT    NOT NULL,
  recorded_at TEXT    NOT NULL,
  server      TEXT,
  error_code  TEXT,              -- such as ECONNREFUSED
  will_retry  INTEGER,           -- CHECK: NULL, 0 or 1
  PRIMARY KEY (uuid, state, ordinal)
);
```

- **A row is an observation, not an attempt.** Claude Code names a server that stays down again
  each time it writes the state of its tools. The number of rows says how often it was seen down;
  the number of sessions says more.
- **`server` is stored exact or not at all**, like the names of `usage_attribution`. A row without
  a name still counts.
- **`error_code` and `will_retry` are of a failed server only.** A server that waits for a login is
  not a failure and has no row.

### `tool_denials`

```sql
CREATE TABLE tool_denials (
  uuid        TEXT NOT NULL PRIMARY KEY,
  session_id  TEXT NOT NULL,
  agent_id    TEXT NOT NULL,
  denied_at   TEXT NOT NULL,
  kind        TEXT NOT NULL,  -- CHECK: one of the words below
  decided_by  TEXT,           -- CHECK: NULL, 'config' or 'hook'
  tool_use_id TEXT
);
```

- **`kind` is Claude Code's word**: `automode-blocked`, `automode-unavailable`, `permission-rule`,
  `user-rejected`, `interrupted` or `cancelled`, and `other` for a word ingest does not know.
- **`interrupted` and `cancelled` are nobody's refusal.** The call did not run, but no rule, hook
  or person said no.
- **A hook that refuses a call is recorded as `permission-rule`** with `decided_by` `hook`.
- **The tool's name is the call's**: `tool_calls.tool_name`, joined on `tool_use_id`.

### Indexes of migration 44

`prompts`, `agent_messages`, `mcp_server_problems` and `tool_denials` each have two:
`(session_id, instant)` for the page of one session and `(instant)` for a period over all of them.
`usage_message_facts` has one on `prompt_id`, `agent_messages` one on `match_key`, both only over
rows that have the value, and `session_lineage` one on `source_session_id`.

### What the corpus holds

On the author's corpus (2026-12-30, one full ingest of 556 sessions, counts only, PROVISIONAL):

| Table | Rows | Sessions | Notable |
| --- | --- | --- | --- |
| `session_durations` | 556 | 556 | 550 with all four figures, 6 with none; `api_ms` exceeds `wall_ms` in 3 |
| `usage_message_facts` | 449,832 | - | 228,837 with a thinking time |
| `prompts` | 15,444 | 556 | 4,718 from a person, 5,981 from task notifications, 4,560 from peers; 177 do not say |
| `agent_messages` | 18,046 | - | 9,573 sent and 8,473 received; 61 of the sent were not delivered; 5,653 keys have both ends |
| `session_lineage` | 95 | - | 72 compactions, 20 resumes, 3 subprocesses; only the subprocesses name another session |
| `mcp_server_problems` | 6,288 | - | 5,763 failed, 525 pending; every one with a server name |
| `tool_denials` | 855 | - | 211 by a permission rule, 90 of them by a hook; 92 interrupted or cancelled |

3,824 of the 453,656 messages in the ledger belong to no prompt. All but 9 of them are model calls
that Claude Code records outside the transcripts: they have no parent to walk up from, and no row
in `usage_message_facts`.

## `ingest_failures` — the retry budget across restarts

Added by migration 30 for ARC-5 (2026-11-20). Until then the watcher's retry budget lived
only in process memory, so a restart forgot it: until the first pass finished, health and
the cost summary reported zero excluded sessions, and every quarantined session came back
with a fresh budget.

```sql
CREATE TABLE ingest_failures (
  scope       TEXT NOT NULL,
  session_id  TEXT NOT NULL,
  attempts    INTEGER NOT NULL CHECK (attempts >= 1),
  reason      TEXT NOT NULL,
  recorded_at TEXT NOT NULL,
  PRIMARY KEY (scope, session_id)
) WITHOUT ROWID;
```

- **A snapshot, not a log.** After a pass that changed the budget, the store replaces
  every row of the scope in one transaction. A session that ingests cleanly simply drops
  out of the next snapshot.
- **`scope` is the same sha-256 of the resolved corpus root** that `ingest_checkpoints`
  uses, so a budget recorded against one corpus is never loaded for another and no
  absolute path is persisted.
- **Quarantine is derived, not stored.** A restored session with `attempts` at or above
  `MAX_INGEST_ATTEMPTS` (3) is quarantined again on load, so the stored count and the
  verdict can never disagree. `reason` is the sanitized, path-free reason of the latest
  failed pass — never transcript content.
- **Read once on boot.** A restored session's in-memory fingerprint is cleared and its
  retry gap zeroed, so the first pass after a restart reads it once: one that now ingests
  leaves the table, and one that still fails continues its count where it stopped.
- **It degrades like the checkpoint store.** A load that fails yields an empty budget (the
  pre-ARC-5 behavior); a save that fails is retried after the next pass. Neither stops
  ingest.

## Alert & webhook tables (v2.0 core, built 2026-10-24)

DESIGN §4 names these four tables as a graft from `hoangsonww`: *"`alert_rules` +
`alert_events` + `webhook_targets` + `webhook_deliveries` — outbound HTTP delivery
already modelled; the natural Telegram integration point."* `WP-A2` built them as
migration 23, `alerts-core`, written against agenthropic's own schema (the idea is
credited; no source was copied). The DDL as shipped:

```sql
CREATE TABLE webhook_targets (
  id             TEXT PRIMARY KEY,
  kind           TEXT NOT NULL CHECK (kind IN ('telegram')),
  token_ref      TEXT NOT NULL CHECK (token_ref LIKE 'env:_%' OR token_ref LIKE 'file:/_%'),
  chat_id        TEXT NOT NULL,
  max_per_minute INTEGER NOT NULL CHECK (max_per_minute BETWEEN 1 AND 60),
  enabled        INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1))
);

CREATE TABLE alert_rules (
  id            TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('cost_threshold', 'stuck_agent', 'error')),
  target_id     TEXT NOT NULL REFERENCES webhook_targets(id),
  threshold_usd REAL CHECK (
    (kind = 'cost_threshold') = (threshold_usd IS NOT NULL)
    AND (threshold_usd IS NULL OR threshold_usd > 0)
  ),
  enabled       INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  armed_at      TEXT NOT NULL
);

CREATE TABLE alert_events (
  id         TEXT PRIMARY KEY,
  rule_id    TEXT NOT NULL REFERENCES alert_rules(id),
  session_id TEXT NOT NULL,
  agent_id   TEXT,
  fired_at   TEXT NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  payload    TEXT NOT NULL CHECK (json_valid(payload))
);

CREATE TABLE webhook_deliveries (
  id             TEXT PRIMARY KEY,
  target_id      TEXT NOT NULL REFERENCES webhook_targets(id),
  alert_event_id TEXT NOT NULL REFERENCES alert_events(id),
  status         TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
  attempt_count  INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_retry_at  TEXT,
  delivered_at   TEXT,
  last_error     TEXT,
  UNIQUE (alert_event_id, target_id)
);
CREATE INDEX idx_webhook_deliveries_due ON webhook_deliveries(status, next_retry_at);
CREATE INDEX idx_webhook_deliveries_target_delivered
  ON webhook_deliveries(target_id, delivered_at);
```

Rationale:

- **The config file is the source; these tables mirror it.** At boot the file named by
  `DASHBOARD_ALERTS_CONFIG` is upserted into `webhook_targets` / `alert_rules` in one
  transaction. A target or rule absent from the file is set `enabled = 0`, **never
  deleted**, because `alert_events` reference it and the history must survive.
- **`webhook_targets.token_ref`, never a raw secret column** — CD-10's hard invariant.
  The CHECK admits only `env:NAME` or `file:/absolute/path`, so a bot token pasted
  into the config cannot be persisted even by mistake. There is no URL column: the
  Telegram Bot API origin is a code constant (no-SSRF, `WP-A4`).
- **`alert_rules.armed_at`** — the instant the rule was first inserted or last went from
  disabled to enabled (an edit of kind, threshold or target keeps it). The engine only
  considers sessions / agents active at or after it, so enabling a rule never floods the
  operator with history. Re-enabling a *target* does not re-arm its rules.
- **`alert_events.dedupe_key` UNIQUE** (`<ruleId>:<sessionId>` for cost, `<ruleId>:<agentId>`
  for agent rules) — a condition fires exactly once per subject, however many ticks it
  stays true. `session_id` / `agent_id` deliberately carry **no** foreign key, so pruning a
  session never cascades into alert history. `payload` holds ids and figures only.
- **`webhook_deliveries`** is the outbox: due rows are taken in `(next_retry_at, id)` order,
  retried with a 30 s × 2ⁿ backoff (a longer server `retry_after` wins) and failed after
  five attempts. The per-target `max_per_minute` throttle defers a row without charging an
  attempt. `last_error` holds a status code or short reason only, never a URL or token.
- **Retention never touches these tables** — only `events` and `token_usage` are prunable.

## What's decided vs. open

> **Update — 2026-07 (as built).** The table below is the design-time record; here is
> where each open row landed:
>
> - **`sessions` column set** — resolved: migration 2 (id/slug/started/last-activity/status).
> - **`agents.status` missing `'unknown'`** — resolved: migration 4 adds it; the watchdog
>   assigns it.
> - **Retention TTL vs. no-DELETE** — **half resolved.** The *mechanism* is built and the
>   tension is settled in its design: `events_raw` and the other projection tables are on a
>   hard protected list the pruner refuses to touch, so the append-only trigger is never
>   contradicted. What is **not** decided is *policy* — no TTL value is set, and the default
>   configuration is a byte-identical no-op. `WP-D10` therefore remains **not done**; see
>   [ingest & reconciliation](../architecture/ingest-reconciliation.md).
>   **Closed 2026-09-10:** the policy was signed on 2026-09-08 (D3) and wired — `events`
>   rows older than 90 days are pruned, backup files older than 30 days expire behind a
>   floor of the 7 newest, `token_usage` is never pruned, `events_raw` stays on the
>   protected list. `WP-D10` is done; the operator view is
>   [backup & restore](../operations/backup-restore.md).
> - **MVP schema scope** — resolved by shipping. Nine tables exist: `events_raw`, `events`,
>   `sessions`, `agents`, `orchestration_edges`, `token_usage`, `model_pricing`,
>   `ingest_checkpoints`, plus the runner's own `schema_version` — ten since 2026-09, when
>   migration 16 added `token_usage_rollup`. The four alert/webhook
>   tables do not (post-1.0, KC-5).
> - **`projects` / `filters`** — still not modeled anywhere; neither was created. The gap
>   closed itself in practice: `sessions.project_slug` carries the only project fact the
>   dashboard needs.
> - The "reference synthesis" rows are superseded by the real DDL shown above. The
>   decided invariants they encoded shipped — append-only enforcement, idempotency,
>   non-null instance/host, dated pricing, nullable-but-never-guessed `agent_id` — with
>   one exception worth naming rather than glossing: **compaction baselines did not ship
>   as a persisted marker.** The `is_compaction_baseline` column exists and is dead
>   (literal `0` written, never read); the *capability* it stood for shipped anyway, in
>   the repricer that walks the transcript's own compaction boundaries at analysis time.
>   The invariant survived; the column did not earn its place.
>   *(Amended 2026-09-30, owner decision D19(a): the column is documented as
>   **reserved** — written as `0`, read by nothing, repricing at analysis time.)*

| Aspect | Status |
|---|---|
| `agents` DDL | **Fixed**, verbatim, DESIGN §4 |
| `events_raw` / `events` split, append-only enforcement, idempotency key | Decided (CD-2, CD-4); DDL here is a reference synthesis pending `WP-D4`/`WP-D5` |
| `orchestration_edges` column set (`parent_agent_id`, `instance`/`host_id`, `derived_from_event_id`, idempotent) | Decided (CD-4, `WP-D7`); exact FK/child-column naming is a synthesis |
| `token_usage` bucket dimensions + compaction baseline + nullable `agent_id` | Decided (DESIGN §4, CD-3/CD-4); raw token-count column names are illustrative |
| `model_pricing` versioning (`effective_from`, `verified_on`) | Decided (CD-4); rate-column shape is illustrative |
| Alert/webhook table set (`alert_rules`, `alert_events`, `webhook_targets`, `webhook_deliveries`) | **Built** (migration 23, 2026-10-24) — the DDL above is the shipped one |
| `sessions` column set | **Open** — not specified beyond "one row per session" (`WP-D6`) |
| `agents.status` missing `'unknown'` vs. the watchdog requirement | **Open gap**, flagged above |
| Retention TTL sweeper vs. `events_raw`'s no-DELETE invariant | **Open tension**, flagged above |
| MVP schema scope (which tables land in the first cut) | **Open decision** — DESIGN §10 notes `agents`/`sessions`/`events` + `token_usage` as the core, alert/webhook following later; see [roadmap](../guide/roadmap.md) |
| `projects` / `filters` (named in DESIGN §4's `simple10` base schema) | **Open gap** — no owning work package, no column-level shape in any source; not modeled in this inventory, flagged above |

## See also

- [Architecture overview](../architecture/overview.md) — the end-to-end ingest loop this
  schema sits inside.
- [Hook ingestion](../architecture/hooks.md) — the lifecycle-event catalog (four real
  hooks as built) that populates `events_raw`.
- [Ingest & reconciliation](../architecture/ingest-reconciliation.md) — the CD-1
  JSONL-vs-hooks primacy decision and the per-field precedence rules at projection time.
- [The DAG moat](../architecture/dag-moat.md) — dual-path edge derivation and
  rebuild-from-JSONL-alone in depth.
- [Cost model](../architecture/cost-model.md) — dated pricing resolution, compaction
  repricing, and delegation-savings built on `token_usage` and `model_pricing`.
- [Glossary](../architecture/glossary.md) — term and status-value reference.
- [Security model](../security/model.md) — why `webhook_targets.token_ref` never holds a
  secret, and the no-SSRF dispatcher rule.
- [Backup & restore](../operations/backup-restore.md) — WAL mode and the tested-restore
  routine this schema runs under.
- [Roadmap](../guide/roadmap.md) — where each table lands, phase by phase.
- [Decisions (ADRs)](../contributing/decisions/README.md) — CD-2, CD-3, CD-4 as recorded
  decisions.
