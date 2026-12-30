# Using the dashboard

> **How to read this page.** The four views described below are **built and shipped**
> in `apps/web`. The page keeps the design-era text it was first written as — a
> description of *intended* behaviour derived from the design basis (`docs/ai/DESIGN.md`)
> and the build plan (`docs/analysis/development-plan.md`), written before any
> application code existed — and amends it in place rather than replacing it. So a value
> marked _(planned)_ or _(leaning — unconfirmed)_ records what was still open when the
> plan was written, not what is open today; where the built thing settled the question,
> an **As built** box under the paragraph says how. The **security invariants were
> binding then and are binding now.**

> **Update — 2026-12.** A fifth view, [System status](#e-system-status-can-the-figures-be-trusted-right-now)
> (`#/system`), was added after this page was written, and then a sixth,
> [Limits](#f-limits-how-much-was-used-per-minute) (`#/limits`). "Four views" below means
> the four of the original plan.

> **Update — 2026-07 (as built).** All four views described below are built and
> shipped in `apps/web`. What actually runs: a React SPA behind a hand-rolled hash router
> (`#/live`, `#/sessions`, `#/dag`, `#/cost` — `apps/web/src/router.ts`) whose shell
> renders nothing until a token is present, held in **`sessionStorage` only**
> (`apps/web/src/token.ts`). The four views are `LiveView` (WP-U6), `SessionsView`
> (WP-U7), `DagView` (WP-U8) and `CostView` (WP-U9). Corrections to the text below,
> each verified against the repository:
>
> - **`agents.status` has five values, not three and not four**:
>   `working | waiting | completed | error | unknown` (`apps/web/src/views/status.ts`).
>   The enumeration mismatch §1 calls unresolved schema work **is resolved**. A
>   `null` persisted status is a *separate* state rendered as `unrecorded` — it is
>   deliberately **not** folded into `unknown`, because `unknown` is a state the
>   watchdog actively assigns while `null` means nothing was ever recorded.
> - **The routes are real and prefixed `/api`**: `GET /api/sessions/:id/tree`,
>   `GET /api/dag/global`, `GET /api/cost/summary`. They are no longer illustrative
>   naming, and [the API reference](api.md) is no longer a stub.
> - **Only the cost view uses D3.** `CostView`'s sankey layout comes from `d3-sankey`
>   (`apps/web/src/views/layout/cost-flow.ts`); the session tree and global DAG are
>   drawn as hand-rolled SVG over a pure layered-layout module
>   (`apps/web/src/views/layout/layered.ts`) — **no force graph was built**.
> - **An unpriced model is not "a red build."** At runtime the per-session
>   cost-analysis endpoint raises `PricingError` → HTTP 422, and the DB rollups
>   surface the affected tokens as a separate `unpricedTokens` figure. Nothing is
>   ever silently costed at $0.
> - **`model_pricing` has no `verified_on` column.** Its primary key is
>   `(model, bucket, effective_from)` (migration 7, `apps/server/src/db/migrations.ts`),
>   and the seeded rates are explicitly **PROVISIONAL / awaiting ratification**.
> - **The UI honesty rules are implemented, not aspirational** — always-rendered
>   status buckets including zero counts, a permanent observed/inferred edge legend,
>   declared-not-drawn dropped edges, a truncation banner with real numbers, and an
>   unpriced-token KPI. They are listed per view below.

This page documents the four views the dashboard's browser SPA is designed to render,
the five daily questions each one exists to answer, and how the SPA authenticates and
stays live. The key takeaway: every view is a read-only projection over data that
already exists in SQLite before the browser ever opens — the session tree and the
global DAG are **queries over the persisted `orchestration_edges` table**, not anything
reconstructed in JavaScript from an event stream (per `DESIGN.md` §6 and WP-U3/WP-U8's
own Done-when clauses) — and the SPA itself renders nothing until it has proven
possession of the mandatory dashboard token (WP-U5).

## The five daily questions

The dashboard's entire scope is driven by five concrete questions, not feature-parity
envy with the audited rivals. They are recorded verbatim as decision **D3** in
`docs/analysis/implementation-plan.md` ("v1 daily-questions — the MVP definition of
value"), and every downstream work package that builds a view cites one or more of them
by number:

| # | Daily question (verbatim, D3) | Answered by |
|---|---|---|
| Q1 | *What is the subagent tree of this session, and which branch is still running?* | Session subagent tree (§2) for the tree shape; live status (§1) for "still running" |
| Q2 | *Which agent/subagent burned the most tokens (and roughly what did it cost)?* | Cost / Sankey / delegation-savings (§4) |
| Q3 | *Did any session get stuck / error without me noticing?* | Live status board (§1) |
| Q4 | *What did today/this week cost, and how much did Haiku/Sonnet routing save?* | Cost / Sankey / delegation-savings (§4) |
| Q5 | *Show me last night's sessions — persisted, after a restart.* | Live status board's session list (§1), backed by SQLite WAL persistence |

The backend read endpoints that serve these are grouped by the same numbering in
`development-plan.md`: `WP-U3` ("Session/agent/subagent-tree endpoints — **daily
Q1/Q3/Q5**") and `WP-U4` ("Cost, delegation & global-DAG endpoints — **daily Q2/Q4**").
Note that `WP-U4` bundles the global-DAG read endpoint in with the cost/delegation ones
even though the global DAG (§3 below) isn't itself one of the five named questions — it
is the moat feature that cuts across all of them, not an answer to a single one (see
[the moat](../guide/the-moat.md)). This grouping is the development plan's own, quoted
as-is rather than re-derived.

Phase 4's exit gate (`docs/analysis/development-plan.md`, Phase 4 row; restated in the
[roadmap](../guide/roadmap.md#phase-4--read-api-the-dashboard-and-the-five-daily-questions))
is explicit that shipping means **all five** are answerable from the UI, and that **a
new session's story is understandable in under 30 seconds** — the numeric bar every
view below is designed against, not a vague "should feel snappy."

That second half of the gate is **UNMEASURED**. All five questions are answerable from
the shipped UI, and the per-session cost analysis (§4) was built precisely because Q2/Q4
were answerable from the server and not from the browser. But nobody has yet sat a reader
in front of a session they had not seen before and timed them, so "under 30 seconds"
remains the target it was written as. Treat it as a design intention this page is written
against, not as a result anyone can quote back.

## How the four views fit together

```
                    SQLite (WAL) — projected tables, written once at ingest/projection
                              │
        ┌─────────────────────────────────────────────┐
        │ orchestration_edges   agents   token_usage    │
        │ (moat artifact)       (tree)   (ground-truth) │
        └───────────────┬───────────────┬──────────────┘
                         │ query, never render-time      │ query
                         │ reconstruction (WP-U3, WP-U8)  │ (WP-U4)
                         ▼                                ▼
        Read API (loopback, token-gated, WP-U2) ── + ── RealtimeHub (SSE, WP-U1)
                         │                                │
                         └───────────────┬────────────────┘
                                          ▼
                      React/Vite SPA (WP-U5) — loads only behind the token gate
        ┌───────────────┬───────────────┬───────────────┬─────────────────────┐
        │ (a) Live       │ (b) Session   │ (c) Global    │ (d) Cost / Sankey / │
        │ status board   │ subagent tree │ persistent    │ delegation-savings  │
        │ (WP-U6)        │ (WP-U7)       │ DAG (WP-U8)   │ (WP-U9)             │
        └───────────────┴───────────────┴───────────────┴─────────────────────┘
```

This is the same `hook-ingest → SQLite (WAL) → SSE → browser SPA` loop described on
the [architecture overview](../architecture/overview.md); the dashboard is the read
side of that pipeline, not a second data path.

**Keyboard use** *(Amended 2026-11-19, UX-14)*. The first Tab on a page shows a **Skip
to main content** button that moves focus past the header and the navigation into the
open view. It is a button rather than a `#main` link because the hash is the route, and
`#main` would open the unrecognised-route notice. Every focusable control shows the
same light-blue focus ring when it is reached from the keyboard, and the ring stays off
mouse clicks.

**Narrow screens** *(Amended 2026-11-19, UX-13)*. Below 800px wide, for example a phone
reaching the dashboard over the tunnel, the sidebar folds into a wrapping row of links
above the view, the session list and its detail stack instead of sitting side by side,
and a table or chart wider than the screen scrolls inside the view.

## (a) Live status board — working / unknown / done

**Answers:** Q3 ("did any session get stuck / error without me noticing?") and,
alongside §2, the "which branch is still running" half of Q1; its session list also
backs Q5 ("show me last night's sessions").

**What it is.** A board of every agent/subagent, each showing one of a small set of
states, built to be read at a glance rather than studied. `WP-U6`'s Done-when names the
target directly:

> **Live status view** (working/unknown/done) — the **<30s at-a-glance**. A newly-stuck
> agent flips to "unknown" live via SSE within the window. (`development-plan.md`,
> `WP-U6`)

**What backs it.** The `unknown` state is not a UI label invented for the board — it is
a real, persisted status produced by the missing-`SubagentStop` watchdog (`WP-IN12`):
"a missing `SubagentStop` → **'unknown'** within the window, never a permanent
'working' forever" (see [the DAG moat](../architecture/dag-moat.md#dual-path-edge-construction-wp-in8)).
The board reads that same `agents.status` column the tree and DAG views read — it does
not maintain a separate notion of "stuck." One naming note worth flagging rather than
smoothing over: `DESIGN.md` §4's original schema sketch for `agents.status` enumerates
`working`/`waiting`/`completed`/`error`, with no `unknown` value — the three-state
`working`/`unknown`/`done` framing is the later, more specific one named by `WP-U6` and
`WP-IN12` together, and this page follows the newer, work-package-level framing as the
one actually built to. The exact reconciliation between the two enumerations is schema
work not yet written (owned by `WP-D4`). *(As built: it is written. See the box below.)*

> **As built:** the reconciliation landed as a **five-value** enumeration —
> `working | waiting | completed | error | unknown` — i.e. `DESIGN.md` §4's four
> original values **plus** the watchdog's `unknown`, rather than either sketch
> winning. `apps/web/src/views/status.ts` is the single place that fixes the order
> and the glyphs (`● working`, `◌ waiting`, `✓ done`, `✕ error`, `▲ unknown`).
>
> One distinction the design docs never drew, and the code insists on: a row whose
> `status` is **`null`** is *not* `unknown`. It renders as its own `· unrecorded`
> state, because `unknown` is a claim the watchdog actively makes ("this should have
> stopped and didn't") while `null` only means no status was ever written. Folding
> them together would fake certainty. On the API side, however, agents with a `null`
> status are counted **into** the `unknown` bucket of a session's rollup — "an absent
> status IS unknown, and hiding it would fake certainty" (`apps/server/src/api/queries.ts`).
>
> There is a sixth thing the board can show, and it exists to survive a version skew:
> a status string this build of the SPA has never heard of. `statusMeta()` renders it as
> `? unrecognised (<the raw value>)` rather than coercing it into the nearest known
> state or dropping the row. If a future server persists a word this UI predates, you
> will see the word — which is the only outcome that does not quietly misreport it.

**How to read it.** `WP-U6` framed the board as three states read left to right as
urgency: a session/agent still executing is `working`; one whose expected completion
signal never arrived within the watchdog window is `unknown` — the state that should draw
your eye first, since it is exactly the "stuck without me noticing" case Q3 asks about;
one that reported a clean stop is `done`. That urgency ordering survived into the built
board, but the vocabulary grew: what actually renders is the five persisted statuses in
the fixed order `working · waiting · done · error · unknown`, plus `unrecorded` for a row
whose status was never written. Because the flip to `unknown` arrives over SSE (§5 below)
rather than on a page reload, a session that goes stale while the board is already open
updates in place.

**Sleep and clock jumps.** *(Amended 2026-11-19, OPS-21)* Staleness is the wall clock
minus the transcript's own stamps, so a Mac waking from sleep (or an NTP step forward)
would make every silent agent look stale at once. The watcher compares how far the wall
clock moved between two polls with how far the monotonic clock moved; when they differ
by more than 30 s it treats the gap as a clock jump, not as silence, and gives each
`working` agent one full watchdog window from the wake before calling it `unknown`. A
backward step only makes agents look fresher, so it delays a verdict and never invents
one. A flip that still happens is reverted by the next hook or transcript line that
reports the agent's real terminal state.

> **As built:** `LiveView` renders **all five** buckets for every session, including
> the ones sitting at zero (they get a dimmed `bucket-zero` class rather than being
> filtered out) — a board that hides empty buckets would let a reader infer "no
> errors" from an absent error count. It fetches `GET /api/sessions` (50 rows at first)
> and then stays live off three typed SSE frames: `session-ingested` triggers a
> refetch, `agent-status-changed` patches the affected session's counts in place and
> falls back to a refetch when the patch does not match anything it is holding, and
> `ingest-failed` raises a dismissible banner naming the quarantined session and the
> failure reason.
> Heartbeats are SSE *comment* frames and never surface to the client. Where a
> session has tokens that could not be priced, the row shows `~ n unpriced`
> alongside its dollar figure rather than absorbing them into it.
>
> **Observed outcome causes (D9).** When any of a session's agents carries an
> `outcome_cause`, the card adds one plain-text line under the buckets —
> `Observed agent outcomes: concurrency_limit 19 · terminated_early 1.` — listing each
> non-zero cause verbatim, in a fixed order, with no colour. Agents whose cause is NULL
> are counted nowhere: no observed outcome is not "succeeded", so the counts do not sum
> to the agent count, and a session with no causes shows no line at all rather than an
> "ok". The per-agent cause lives in the session tree; this line is the count. Like the
> token and cost figures, it comes from the snapshot fetch — status frames do not update it.
>
> **Who writes each state — and what you see with no hooks installed.** Reading a
> transcript proves *activity*, never *termination*, so ingest only ever writes
> `working` *(until 2026-12-26: an ending recorded in a sidecar or a transcript is now read
> from there, so `done`, `error` and `waiting` also appear with no hooks installed)*. `completed` comes from the `SubagentStop` hook, `waiting` from the `Stop`
> hook (which fires at the end of every **turn**, so it means "idle right now", not
> "finished"), and `unknown` from the watchdog after `DASHBOARD_WATCHDOG_MINUTES` of
> silence. **If you have not installed the hooks (`hooks/install.mjs`), nothing on this
> board will ever read `done`** — agents move `working` → `unknown` and sit there. That
> is not a bug in the board; it is the board declining to claim an ending nobody
> observed. See
> [the status lifecycle](../architecture/ingest-reconciliation.md#81-the-status-lifecycle-as-built).

**Where a status comes from** *(added 2026-12-26)*. A status is followed by its source and
the time of that evidence. The words are the same on this board, in the session tree and in
the global DAG:

| Source | What you read |
| --- | --- |
| a hook | `done (from a hook, 14:05)` |
| the agent's sidecar file | `done (from its sidecar file, last message 14:05)` |
| the transcript of the parent | `done (from its parent's transcript, 14:05)` |
| the agent's own transcript | `done (from its own transcript, 14:05)` |
| the watchdog | `unknown (from the watchdog, silent since 14:05)` |

A time on another day has its date. If the time was not recorded, the text says so. A row not
written since the upgrade has no recorded source, and then only the status is shown. A live
status frame carries no source either, so in the session tree the source of that agent is
gone until the next read.

In the tree and the DAG an agent that was killed or stopped reads `■ killed`, not `✓ done`. The store keeps it under
the status `completed`, so the `done` bucket and the other status counts still include it.

**What a working agent is inside** *(added 2026-12-26)*. A card lists each working agent that
has a tool call with no recorded answer, with the tool and since when:
`Explore in Bash since 10:03 (4m)`. An agent with several such calls names the latest and
counts the rest. An agent in any other status has no line, and the line goes away when a
status frame moves the agent out of `working`. The list comes from the snapshot fetch, so a
call that was answered a moment ago stays until the next one. The card also shows when the
session started, when it was last seen and the time between the two.

**When the prompt cache expires** *(added 2026-12-30)*. The card of a `working` or `waiting`
session shows how long its prompt cache still lasts:
`prompt cache (estimate): 5-minute lifetime, about 3m left`. The time counts from the last
request of the main conversation, and the lifetime is the one its usage recorded, 5 minutes or
1 hour; a request that wrote both shows both. A request that only read the cache restarts the
time but does not record the lifetime, so the line uses the latest earlier write by the same
model and says so. A session whose last request used no cache, or whose lifetime was never
recorded, has no line. The line counts down on the page's clock, which moves every 30 seconds,
and sends no request. Subagents have caches of their own and are not covered.

**Waiting for your answer** *(added 2026-12-26)*. A session with an agent that asked you a
question and has no answer yet is in the first band of the board, before the sessions that need
attention, and its card says `waiting for your answer since 10:03 (4m)`. The board asks the
server for this order, so an old question is on the first page too; filters and **Show more
sessions** keep it. The status buckets do not change: the agent still counts as `working`, and
the `waiting` bucket still means a turn that ended. Two limits. A permission prompt is not
shown, because the transcript does not tell it apart from a running tool. And when the
watchdog marks a long-silent agent `unknown`, the session leaves this band for **Needs
attention**.

**Finding a session on the board** *(added 2026-12-26)*. The form above the cards filters by
search text (session id, either title, agent name or project), by session status and by exact project; nothing is
read until you press **Filter**. The board starts with 50 sessions, and **Show more sessions**
adds 50 at a time up to 200, the most one read of `/api/sessions` returns. Past that the board
says so, and a filter is the way to older sessions. "Show more" re-reads the whole list with
more rows, so all cards have the same age. Each re-read a live update causes repeats the filter
and the row count: a new session that matches appears, and one that no longer matches leaves
the list. A new filter starts again from 50. The status filter compares the session's own
status, not the counts of its agents, so a session filtered as `done` can still show another
count.

**AMENDED 2026-09-23 (J-4).** The sentence above - "the row shows `~ n unpriced`" - described a
two-way rendering, and that was what the code did when it was written: the clause was gated on
`unpricedTokens > 0`, so a count that arrived non-finite (`NaN`, `Infinity`) failed that test in
exactly the same way a measured zero does, and the row printed its dollar figure with nothing
beside it. Five sites shared that gate. They now share one module instead
(`apps/web/src/views/unpriced.tsx`), used by `LiveView`, `SessionsView` and `DagView`, and the
rendering is three-way:

| The served `unpricedTokens` | What the row shows |
| --- | --- |
| a positive number | `~ n unpriced` beside the dollar figure - unchanged |
| exactly `0` | nothing; a measured zero is the one value with nothing to disclose |
| non-finite (`NaN`, `Infinity`) | an explicit `unpriced: tokens unreadable` |

The third row is the one that did not exist before. `dto-guards.ts` validates a DTO's *shape*,
not the sanity of its numbers - its own docblock says so - so a non-finite count reaches the
view intact; under the old test the dollar amount beside it looked complete precisely when
nobody could say whether it was. The same module supplies the hover text on tree and DAG nodes
(`unpricedTitleSuffix`), so the four remaining sites cannot drift apart from each other again.

A second reading is affected the same way. `formatRelativeTime` used to return `null` for a
timestamp it could not parse, which is what it also returns for a timestamp that was never
recorded - so an unparseable value rendered as an absence the server had not claimed. It now
returns `timestamp unreadable` (`UNREADABLE_TIMESTAMP` in `apps/web/src/format.ts`, alongside
`UNREADABLE_TOKENS` and `UNREADABLE_USD`), leaving `null` meaning exactly one thing: nothing
was recorded.

### "Changed since" — what moved after a given day

*(UX-11, 2026-11-19: moved here from the Sessions view.)* Under the board sits the reader of
`GET /api/changes`: pick a day and it lists the sessions with activity after it, with the
window printed as the server served it. Nothing is requested until you submit a day — the
endpoint has no default lower bound and the page does not invent one. It renders whatever
state the board is in, because a board that failed to load says nothing about the delta
endpoint. Each listed session links to its agent tree *(since 2026-12-26)*.

### "API errors" — was it me, or was it the API?

*(Added 2026-12-22.)* The section reads `GET /api/errors` and shows the failed API attempts
Claude Code recorded in the transcripts: rate limits, overload, and connections that got no
answer.

- **Two timelines**, the last 24 hours by UTC hour and the last 7 days in 6-hour bins. Each
  bar is split by what was recorded: HTTP 429 (rate limited), HTTP 529 (overloaded), another
  HTTP status, no HTTP answer, or nothing. A sentence under each one says the same in words.
- **By kind**: each recorded status or connection error word, how many attempts, how many
  of them Claude Code flagged as "network down", and the latest one.
- **Most recent**: the 20 newest attempts with their retry counters, the agent, and a link to
  the session.

Read the numbers as **attempts, not requests**. Claude Code logs one record each time a try
fails, before it retries, so a request that went through on the fourth try is counted three
times here. The message text of an error is never stored or shown.

The section reads once, when the page opens, and again when a startup replay ends or when
you press "Refresh API errors". It does not follow the live stream; the age of the read is
printed beside the button and stands out once it is no longer fresh. Sessions that could not
be ingested, and attempts dated after your browser's clock, are counted in a note instead of
being left out silently.

## (b) Session-scoped subagent tree

**Answers:** Q1 (the tree shape of "what is the subagent tree of this session").

**What it is.** A D3-rendered tree/force graph of one session's agents and subagents,
parent→child. `WP-U7`'s Done-when:

> **Session-scoped subagent tree view** (D3 force+tree, live). From a real fixture the
> tree matches the labeled hierarchy (**≥95%**). (`development-plan.md`, `WP-U7`)

> **Amended 2026-09-30 (owner decision D12(a)).** Both halves of "D3 force+tree, live"
> were dropped from `WP-U7` rather than built. The tree is hand-written SVG over the
> layered layout described below — not D3, and no force layout is planned. "Live" means
> the **Refresh tree** button (and **Refresh sessions** for the list): the view does
> **not** subscribe to the SSE stream, and each pane shows how old its last read is.
> The ≥95% accuracy bar is unchanged and still unmeasured.

**What backs it.** This is the point where the moat's core discipline is most visible
in the UI: the tree is **not** walked from a raw event log by the browser at render
time. `WP-U3`'s backend endpoint states this explicitly — `GET /sessions/:id/tree`
(the work package's own illustrative naming, not yet a built or confirmed route)
*(As built: it is a real route, at `GET /api/sessions/:id/tree`.)* is
"built from a **query over `orchestration_edges`**" (per
[the DAG moat](../architecture/dag-moat.md#persisted-not-event-derived-at-render-time)),
the same persisted table `DESIGN.md` §4 requires to be written once, at ingest/
projection time, rather than recomputed on every page load. The ≥95% accuracy bar is
the same figure Phase 3's exit gate holds the underlying reconstruction to against a
hand-labeled real session, "even without the dedicated subagent-start signal"
(`docs/site/guide/roadmap.md#phase-3--projection-the-dag-moat-reconciliation-cost`) —
the tree view inherits that correctness bar rather than defining a separate, looser one
for display purposes.

> **The ≥95% bar has not been cleared, because it has not been run.** Measuring it needs
> a hand-labelled corpus — the LABEL-ME task, at least 52 labelled agents across real
> sessions — and that corpus does not exist yet. The harness that would score against it
> is built and reports **NOT CERTIFIED** rather than a number, which is the correct
> output for "no ground truth to compare against" and not a failure. Everything the
> Phase-0 probe measured about hierarchy accuracy therefore stays **PROVISIONAL** until
> the owner labels the corpus and ratifies the result. Read the tree as the persisted
> edges it draws — each one carries its own provenance, see the box below — rather than
> as a shape certified to be 95% right.

**How to read it.** Root is the main agent; each edge is a persisted parent→child
`orchestration_edges` row, not an inferred nesting guess; each node's status (see §1) is
what tells you which branch is still running versus finished versus stuck.
`DESIGN.md` §6 names `simple10`'s `buildAgentTree()`/`layoutTree()` (parent→child,
orphan-reparenting, root synthesis) plus its dependency-free N-body force graph as the
rendering model to match for this view specifically — table-stakes to hit, not the
moat itself (the moat is §3, next).

> **As built:** `SessionsView` renders hand-written SVG over a **deterministic
> layered layout** (`apps/web/src/views/layout/layered.ts`), not a force simulation
> — the force-graph model above was studied and not adopted. What the view adds
> beyond the design text is edge provenance and three honesty affordances:
>
> - Every edge is drawn **solid when observed** (`source = tool_use`) and **dashed
>   when inferred** (`directory`, `task_notification`, `queue_operation`,
>   `legacy_explore`, `prompt_id`), with the provenance also in each edge's `<title>` and a legend
>   that is permanently on screen rather than behind a hover or a toggle. The legend
>   names all six sources by their stored word, so an edge you can see is an edge whose
>   evidence you can name — the five dashed sources are five different strengths of
>   guess, not one undifferentiated "inferred". `legacy_explore` is the weakest of them
>   and is kept separate for exactly that reason (see
>   [the API reference](api.md#as-built-details-worth-knowing-before-you-call-these)).
> - Edges whose endpoint is not in the payload are **counted and declared in text**
>   ("reference agents outside this payload and are not drawn"), never drawn to a
>   node that isn't there and never silently dropped.
> - Cyclic nodes are likewise declared rather than laid out as if acyclic, and the
>   `unattributed` bucket is always rendered — including when it is empty.

**How an agent was started** *(added 2026-12-29)*. A node carries a letter for what changes how
it is read: `F` a fork, `W` a worktree, `B` ran in the background. `B` follows how the agent
ran, not what its call asked for. Hovering the node gives the same in words, and so does the
list under the diagram whose heading explains the letters. A node without a letter has none of
the three recorded. The nodes of the global DAG carry no letters; the drawer they open has the
same facts.

**Naming an agent** *(added 2026-12-09)*. Under each node the tree prints the short
description the spawner gave that subagent, cut to the width of the slot (22 characters),
and falls back to the agent type when no description was recorded — the main agent and
spawns from older Claude Code versions have none. The description is what tells several
`general-purpose` nodes apart; the type is not lost to it. Hovering a node shows the type,
the whole description and the models the agent ran on, and the same three facts are
listed in prose under the diagram, in the **Names and models** disclosure — one row per
agent that has a description or a model — because the diagram is an image to a screen
reader and a cut label is not the whole text. The models are the ones the agent's own
usage records name: what ran, not what a spawn asked for. The global DAG adds the same
two facts to each node's hover title, and the Cost page's burners table prints the
description in front of the type and id and has a **Models** column.

**Where each status comes from** *(added 2026-12-26)*. The hover title of a node gives the
source and time of its status, in the same words as the Live board. The disclosure *Where the
status of N agents comes from*, under the diagram, lists the same text for each agent that has
a recorded source. The global DAG has the same titles and the same list.

**Inside a tool, and when it ran** *(added 2026-12-26)*. A working node with an unanswered
tool call has a third line, such as `in Bash · 4m`, and the list under the diagram gives the
whole tool name and the clock time. An agent that waits for your answer reads `asks you · 4m`
instead. The session's start, last seen instant and duration are
above the diagram; those of each agent are in the **Start, end and duration** disclosure and
in the node's hover title. The end is worded `last seen` because it is the last record that
names the agent: for an agent still working it is not an end.

**Naming a session** *(added 2026-12-09)*. Wherever a session is listed — the Live board,
this list, the Cost page's top sessions and the "Changed since" panel — it is named by the
title Claude Code generated for it, in front of its short id. The id is always printed,
because a title can repeat across sessions. A session with no recorded title shows the id
alone, exactly as before.

**Your own title comes first** *(added 2026-12-29)*. If you gave the session a title in
Claude Code, every place above shows that title instead of the generated one, and so do the
API errors panel, the global DAG and the cost flow. The generated title is then the hover
text of the name. The Live board and the Sessions list also print the agent name of a session
that has one, after the id. A selected session with either of the two has a line above its
agent tree with all of them. A session with neither looks as before.

**Finding a session** *(Amended 2026-11-19, UX-12; 2026-12-09)*. Above the list are a search box
(either title, agent name, session id or project slug, case-insensitive substring) and a status filter; both are
applied on the server, so the "Showing N of M" line counts the *matching* sessions. An
empty filtered read says that nothing matched — it never uses the "no sessions ingested
yet" wording, which is a claim about the whole corpus. **Load older sessions** asks the
next read for 50 more rows instead of appending a second page, so every row on screen
still comes from one response with one age. One read serves at most 200 rows; past that,
the view says so and points at the search and the filters.

The same form takes a project (the exact slug; the projects of the rows on screen are
offered as suggestions) and a first and last **UTC** day of activity *(added 2026-12-26)*.
A window that ends before it starts is refused in the form, before any read. **Order by**
applies at once: most recent activity (the default), waiting
for your answer first, most tokens, most agents or longest
duration. Only the default order has day headings. Under the token order each row shows
its token total, and under every order but the default the button reads **Load more
sessions**, because the next rows rank lower and are not necessarily older.

Two further things the view renders that the text above never described, because neither
existed when it was written:

- **Each agent's observed outcome cause is listed as text, beside the picture rather than
  inside it.** `SessionsView` builds an "observed agent outcomes" list from `tree.agents` (the
  payload as served, not the layout, so an agent the layout could not place still has its
  outcome said) and names one row per agent whose `outcomeCause` is non-null. The list is read
  from the same field the node's hover `<title>` carries, which matters because the SVG is
  `role="img"`: a cause that lived only in a `<title>` would be a fact the picture knows and a
  screen-reader user is never told. Four renderings are kept apart deliberately
  (`outcomeCauseText`, `apps/web/src/views/SessionsView.tsx`): `null` renders **nothing at
  all** - never "ok", never "succeeded", never a dash a reader could take for a zero, because
  no observed outcome is not a claim of success; a known cause renders **verbatim**, because a
  friendlier paraphrase would have to decide whether a refused spawn is a failure and it is
  not; a cause word this build does not know renders as `unrecognised (<raw value>)`; and a
  field that is not a string at all renders as `unrecognised (<absent>)`, since "no cause word
  was sent" and "no outcome was observed" are different facts and must not be spelled the same
  way. The cause is shown for **any** agent that carries one, not only for `status: error` -
  on the measured corpus most observed causes are `concurrency_limit` (a spawn that was
  refused, so the agent never ran) or `user_interrupt` (a person stopped it), and filtering to
  `error` would have hidden them while promoting them would have invented failures.
- **The unattributed line carries its own unpriced figure.** It is the page's only statement
  about usage no agent claimed, so it follows the same three-way rule as §1's rows (see the
  amendment there): `~ n unpriced` when positive, silence at a measured zero, and
  `unpriced: tokens unreadable` when the count arrives non-finite. A withdrawn clause here
  would say the unattributed dollars are the whole of it.
- **One selected session drives the whole page** *(UX-11, 2026-11-19)*. Under the tree, the
  same session offers **Analyse cost of session …** — the per-session cost analysis panel
  described in §(d). It stays opt-in, because it re-reads transcripts off disk, and it
  closes when you select another session, so the tree and the analysis never describe two
  different sessions. (Until this change every row carried its own "analyse" button with a
  selection separate from the tree's.)

### Agent details: one agent in a drawer

*Added 2026-12-27.* A click on an agent in the tree opens a drawer beside the page with what
the store holds about that agent. In the [global DAG](#c-global-persistent-per-instance-orchestration-dag)
the `i` beside a node opens it, because a click on the node itself folds or unfolds its
branch. **Details of one agent** is the same thing as a list of buttons, for the keyboard.

- **What it shows:** the status with its source, the open tool call when there is one, the
  recorded outcome, the times, the models, the tokens and cost, how it was started, the parent, the children, and
  the agent's own rows of the Tools panel below. Every figure is printed as served.
- **How it was started** *(added 2026-12-29)* says what the call asked for and what is recorded
  of the run, each as its own fact: "The call asked for the background, but it ran in the
  foreground." When the call named a model, the line also names the models of the agent's usage,
  which are what ran. A fork, the effort, the isolation, the worktree with its path and branch,
  and the recorded spawn depth have a line each when they are recorded. What is not recorded is
  left out; it does not mean a default. The worktree path names a directory of this machine: it
  is shown here and is in no download and no link of the dashboard.
- **Parent and children** come from the stored edges and from the agent's own parent field.
  When only the field names a relative, the line says that no edge is stored. In the DAG, a
  relative that the filter or the node limit left out is named as not in the DAG read on
  this page; no edge is drawn for it.
- **The address holds the open agent:** `#/sessions/<session>?agent=<agent>`, or
  `#/dag?agent=<agent>&session=<session>`. Such a link opens the drawer again.
- **Closing:** **Close**, or Escape while the focus is in the drawer. The focus goes back to what opened it. A live update
  changes the status in the drawer and neither closes nor scrolls it; tokens and cost stay as
  read until **Refresh agent**.
- **Not in it:** no prompt, tool input or tool output, and not the prompt the agent was
  started with.

### Parallel agents: durations beside the wall clock

*Added 2026-12-30.* A session with subagents gets a **Parallel agents** panel directly under the
tree. It has one row per wave: when it started, which agent started it, the number of agents, the
sum of their durations, the wall clock, and the first divided by the second. It makes no request
of its own: it is worked out from the tree, follows the stream with it, and is as old as it is.

- **A wave** is the agents that one agent started less than 5 seconds after each other. Agents
  that were started alone are folded under **Started alone**; their ratio is 1.0 by definition.
- **A duration goes from first to last activity**, so it includes waiting, for a tool or for a
  permission. The sum is over parallel agents, so it can be longer than the wall clock.
- **A ratio of 3.0** means that the durations add up to three times the wall clock. It does not
  say how long the same work would have taken one agent after the other, and the panel gives no
  verdict.
- **Still running** stands in place of the ratio while an agent of the wave has not finished; the
  sum and the wall clock are then marked *so far*. An agent whose end was not seen counts up to
  its last recorded activity.
- **Not known** means that the last activity of an agent of the wave is missing or unreadable, or
  that the wall clock is zero, which leaves no ratio.
- **Waves can overlap**, so there is no total. Agents whose parent or first activity is not
  recorded are in no wave, and a line says how many they are.

### Where the time went: the recorded durations

*Added 2026-12-31.* Above the Models panel, **Where the time went** shows the wall clock of the
selected session and, in a table, each part of its work that has a recorded duration - the
browser side of `GET /api/sessions/:id/durations`
([API reference](api.md#response-payloads-field-by-field)). It is read once when a session is
selected, shows its age, and has a **Refresh durations** button.

- **The parts do not add up to the wall clock.** Each is summed over all agents, and agents run
  side by side, so a part can be longer than the wall clock. Thinking and retries lie inside the
  model time. The panel therefore has no total, no percentages and no bar.
- **The wall clock includes waiting for you.** What is left of it is not recorded and cannot be
  worked out from parts that overlap, so the panel does not show it.
- **Every part names its source.** The wall clock, model, retry and tool times are running totals
  that Claude Code writes to the main transcript, taken from the last such record. A session that
  went on after it ran longer than they say.
- **Thinking, hooks and compaction** are summed over every transcript that was read. The source
  says how many of the records carry a duration; a hook that ran in the background has none.
- **Not recorded is not 0.** A part without a duration has no row and is named under the table. A
  session that was not read again since durations are stored says so.
- **In a few transcripts the totals drop back on the way.** There the last record can cover only
  part of the session, so its times can be too low.

### Models: what each model used

*Added 2026-12-26.* Under the tree, the selected session gets a **Models** panel - the
browser side of `GET /api/sessions/:id`
([API reference](api.md#response-payloads-field-by-field)). One row per model, costliest
first, with an **All models** row when there is more than one. It is read once when a
session is selected, has its own **Refresh models** button and age line, and does not
follow the stream.

- **Tokens** are input, output, cache writes and cache reads together, for all usage of the
  session, including usage that no agent claims.
- **Cost** is those tokens at the API's list prices. On a subscription plan that is not what
  you are billed.
- **Unpriced** tokens have no price row in force. They are in the token count and not in the
  cost, and a line above the table names their models.
- **The totals are the server's.** The All models row and the summary print the session's own
  totals; the page adds nothing up. When part of the transcript could not be read, or usage
  records were excluded, the panel says so.

### Prompts: what each request cost

*Added 2026-12-31.* Under the Models panel, the selected session gets a **Prompts** panel - the
browser side of `GET /api/sessions/:id/prompts`
([API reference](api.md#response-payloads-field-by-field)). One row per prompt, newest first:
when it was submitted, what submitted it, and the tokens, cost, model calls, agents and models
that it reached. It is read once when a session is selected, has its own **Refresh prompts**
button and age line, and does not follow the stream.

- **A prompt is its number and its time.** Its text is not stored.
- **From** is not always a person: Claude Code also submits prompts itself, for example when a
  background task ends. **Not said** means that the records do not tell.
- **The rows add up to the session** in tokens, cost, unpriced tokens and model calls. Usage
  whose records name no stored prompt is the row **no prompt recorded**. Only the newest 500
  prompts have a row of their own; the older ones share one row.
- **Agents and models do not add up**, because several prompts can reach the same ones.
- **Model calls** are answers of a model. Tool calls are not included, because their records do
  not name a prompt.
- **Cost** carries the basis of the session, like every dollar figure. A row with no priced
  token reads **unpriced** instead of an amount.
- **After an upgrade** a session that was not read again yet says that its prompts were not
  recorded, instead of showing none.

### Tools: what each agent called

*Added 2026-12-23.* Under the tree, the selected session gets a **Tools** panel - the
browser side of `GET /api/sessions/:id/tools`
([API reference](api.md#response-payloads-field-by-field)). One table per agent, the main
agent first, one row per tool, most calls first, with an **All tools** row when there is
more than one. It is read once when a session is selected, has its own **Refresh tools**
button and age line, and does not follow the stream.

- **Calls** counts each tool use once, under the agent whose transcript holds it.
- **Errors** counts results flagged as errors. `3 (2 unflagged)` means three flagged errors
  and two results that carried no flag, which are neither errors nor successes.
- **Interrupted** and **Timed out** come from a detail that many results do not carry, so
  they are printed against the calls that recorded it: `0 of 12 recorded`, or
  **not recorded** when none did. A bare `0` appears only when every answered call could
  have said otherwise. A call that timed out is usually not flagged as an error, so look
  at both columns.
- **No result** is a call nothing has answered: still running, or the session ended
  mid-call. It is not a failure. A row with no answered call at all reads
  **no result yet** in the outcome columns.
- **Names and counters only.** No input, output, command, file path or error text is
  stored, so the panel cannot say why a call failed; the transcript can. A name that could
  not be stored as written is counted as **unnamed tool**, and a note says how many.
- **After an upgrade** the table fills as the first start re-reads the corpus. Until a
  session has been re-read, the panel says no tool call is recorded for it.

### Timeline: when each agent was busy

*Added 2026-12-29.* Under the Tools panel, the selected session gets a **Timeline** panel -
the browser side of `GET /api/sessions/:id/timeline`
([API reference](api.md#response-payloads-field-by-field)). It has one row per agent, the main
agent first, with the number of calls, the first and last time, and every tool call drawn on
one shared time axis. Hover over a mark for the tool and its times. The panel is read once
when a session is selected, has its own **Refresh timeline** button and age line, and does not
follow the stream.

- **The marks.** A low bar is an answered call, a full-height red bar an error, and a thin
  hollow mark a call with no result, which is not a failure.
- **A bar is the wait for a tool's result**, including the time a permission prompt was open.
  Time the model spent writing is not drawn. An agent started in the background answers its
  launch at once, so look at that agent's own row for its work.
- **The letters.** **C** is a context compaction, **L** a usage limit that was reached, and
  **Q** a question to you with no stored answer. They are also listed under the drawing.
- **Quiet stretches are cut.** Where nothing happened for more than 30 minutes, the axis shows
  a dashed band instead, and the list under the drawing says how long it was.
- **Long sessions come in pages** of about 2000 calls, newest first, with buttons for older and
  newer calls.
- **No contents.** No input, output or question text is stored. Notes say when the session was
  read only in part, when the page is from an earlier read, and how many calls have no
  readable time and so are not drawn.

### Workflow runs: agents by phase

*Added 2026-12-30.* A session that ran a workflow gets a **Workflow runs** panel under the
Timeline panel - the browser side of `GET /api/sessions/:id/workflows`
([API reference](api.md#response-payloads-field-by-field)). A session that ran none has no such
panel. It is read once when a session is selected, has its own **Refresh workflow runs** button
and age line, and does not follow the stream.

- **A run** is shown by its id, with the number of its agents and of the recorded results. A
  run's name, status and duration are not recorded, and the panel says so once.
- **The agents are grouped by phase**, with the tokens and cost of each phase. They are the
  agents of the tree above; click one to open its details. One marked **agent not stored** left
  no transcript, so it has no details to open.
- **The times** go from the first activity of any of the agents to the last. They are not the
  length of the run.
- **Result** says only whether a result was recorded. *not recorded* is not a failure: the agent
  may still be working, or was stopped. *not known* means that the run's journal does not name
  the agent. No result text is stored.
- **A run whose journal was not found** still lists its agents, without phases, labels or
  results.

### Git and pull requests: what the session left in git

*Added 2026-12-30.* A session with a linked pull request or a recorded git operation gets a
**Git and pull requests** panel under the panels above - the browser side of
`GET /api/sessions/:id/git` ([API reference](api.md#response-payloads-field-by-field)). A session
with neither has no such panel. That means that nothing was recorded, not that no git command
ran. It is read once when a session is selected, has its own **Refresh git operations** button
and age line, and does not follow the stream.

- **Linked pull requests** are those that Claude Code linked to the session. *First linked* is
  the time of the link, not when the pull request was opened.
- **Git operations** are what tool results reported: commits, pushes, merges, rebases and pull
  request actions, newest first, each with its branch or pull request. Click the agent to open
  its details.
- **The two lists are not added up.** Both can name the same pull request.
- **A pull request is a link** to github.com that opens in a new tab. The host is not recorded,
  so the link is wrong for a repository on another host. The server itself never opens it.
- **Not recorded** in place of a branch means that the record names none, or that the name looked
  like a credential and was not stored. No commit id, message or command is stored.

### Messages between agents: who wrote to whom

*Added 2026-12-31.* A session whose agents sent each other messages gets a **Messages between
agents** panel under the panels above - the browser side of `GET /api/sessions/:id/messages`
([API reference](api.md#response-payloads-field-by-field)). A session known to have none has no
such panel. It is read once when a session is selected, has its own **Refresh messages** button
and age line, and does not follow the stream.

- **It is not the agent tree.** A row says who wrote to whom, not who started whom. No message
  adds an agent to the tree or the DAG, or moves one.
- **Each row is a sender and a recipient**, with the number of messages, the first and the last.
  A message is counted once, where it was sent. The total over the table is a sum over all agents
  of the session together. A *hand-back* is a subagent's result sent to its parent.
- **A recipient is shown as it was recorded**, also when the session has no such agent stored.
  *another session* has no name, because addresses are not stored; several sessions can share
  that row.
- **Delivery** is what the tool result said. *not said* is not a failure.
- **Messages that arrived with no matching send** in this session are stated in a sentence of
  their own and never added: the sender is in another session, or its transcript was not read.
- **Not recorded** means that the session was last read by a version that did not record messages.
  It does not mean that there were none.

### Messages with other sessions

*Added 2026-12-31.* A session that exchanged messages with other sessions gets this panel: each peer
with the messages sent to it and received from it, how many were not delivered, and the last one. It
covers the whole session, is read once when the session is selected, and has its own **Refresh
peers** button. A session known to have no such message has no panel. The words mean the same as in
[Messages between sessions](#messages-between-sessions) on the System page.

### Where it came from: resumed, compacted or started by another session

*Added 2026-12-31.* The selected session gets a **Where it came from** panel - the browser side of
`GET /api/sessions/:id/lineage` ([API reference](api.md#response-payloads-field-by-field)). It is
read once when a session is selected, has its own **Refresh origin** button and age line, and does
not follow the stream.

- **Resumed and compacted** are said about the session itself, because it keeps its id. The
  records say neither when it happened nor how often.
- **Derives from** and **Sessions that derive from this one** list the links to other sessions,
  for example one that started this one as a subprocess. Click a session to open it. One that is
  not in the database is named by its full id and has no link.
- **Not recorded is not "no".** Many compactions leave no record here, and a fork from another
  session leaves none. The [Timeline](#timeline-when-each-agent-was-busy) panel marks the
  compactions that were recorded with a time.
- **After an upgrade** a session that was not read again yet says that its origin was not recorded.

### Hook events: what the hooks reported

*Added 2026-12-26.* Last in the column, the selected session gets a **Hook events**
panel - the browser side of `GET /api/sessions/:id/events`
([API reference](api.md#response-payloads-field-by-field)). It lists the hook deliveries
this server stored for the session, oldest first: when each was received, the hook's name,
what Claude Code fires it for, and the agent it named. It is read once when a session is
selected, has its own **Refresh hook events** button and age line, and does not follow the
stream.

- **Received** is when this server got the event, in your local time. A hook sends no time
  of its own.
- **Agent** is the agent the hook named. "None named" is printed as it is, not guessed to
  be the main agent.
- **One page is 50 events.** **Earlier events**, **Later events** and **Latest events** move
  through the rest, and the summary says which events of how many are on screen.
- **No events is not "nothing ran".** Hooks are optional and best effort
  ([installing the hooks](hooks-installer.md)). The tree, the tokens and the cost never come
  from them.
- **An old session can look empty or start late.** Stored hook events older than 90 days
  are deleted after the daily backup. `DASHBOARD_RETENTION_EVENTS_DAYS` changes the period,
  and `0` keeps them ([configuration](../guide/running.md)).

### Throughput: tokens over time, per agent

*Added 2026-12-22.* Between the Hook events panel and the cost analysis, the selected session gets a
**Throughput** panel - the browser side of `GET /api/sessions/:id/throughput`
([API reference](api.md#response-payloads-field-by-field)). It is read from stored usage
rows, so unlike the cost analysis it is fetched as soon as a session is selected, and it
has its own **Refresh throughput** button and age line: once the read is older than the
app's "just now" it says it is remembered, not observed, and usage recorded since is not
in it. It does not follow the stream.

- **Four figures at the top, all per UTC minute:** the busiest minute of fresh input, of
  output and of cache reads, and the most agents that consumed tokens in one minute. Each
  names its minute. A kind with no timed tokens reads **none**, never `0`.
- **The chart is a stacked bar per bucket**, one band per agent, for **one** token kind
  at a time - picked in the **Draw** list: *fresh input* (uncached input plus cache
  writes, the default), *output* or *cache reads*. They are never summed: cache reads are
  usually most of a session's tokens, and a single total would hide the other two under
  them. The panel does not know any rate limit or how a provider counts each kind against
  one; keeping them apart is what lets you line them up with yours.
- **Bucket width** follows the session's length: one minute for a session of up to six
  hours, wider for longer ones (up to a day, then whole days), so the chart stays at most
  360 bars. The width is printed beside the **Draw** list. The peaks stay per minute
  whatever the width.
- **Agents are named as the tree names them:** the spawn's description when one was
  recorded, else the type, then the short id. The seven agents with the most of the drawn
  kind keep a colour each; the rest are one grey band labelled **other N series**, so a
  session with 230 agents still draws every token. Usage no agent of the session claims is
  its own amber band, **unattributed usage**, and is never counted as an agent.
- **"Agents in a minute" counts agents with tokens recorded in that minute.** An agent
  waiting on a long tool call made no API call and is not in it - the figure is exact for
  consumption and a lower bound on how many agents were alive.
- **What is not on the chart is said under it.** Usage rows with no timestamp are on no
  bar and in no peak; their count and tokens are printed below the chart. A partial
  session or dropped usage records carry the same notes as everywhere else (see
  [Partial sessions](#partial-sessions-and-excluded-usage-records)). The chart is
  `role="img"` with a prose summary under it that says every figure the bars show, and the
  summary and both notes are its accessible description.

## (c) Global, persistent, per-instance orchestration DAG

**Answers:** no single one of the five questions by name — it is the cross-cutting moat
feature, not a Q-numbered item (see [the mapping caveat](#the-five-daily-questions)
above) — but it is what makes "which branch across *all* my recent sessions is doing
the work" answerable at all, something none of the five audited rivals can do (per
[the moat](../guide/the-moat.md)).

**What it is.** The same kind of parent→child graph as §2, except it spans **every**
session for this instance, not just one. `WP-U8`'s Done-when:

> **Global persistent per-instance orchestration DAG view** (the moat). Spans multiple
> sessions, sourced from a query over persisted edges. (`development-plan.md`, `WP-U8`)

**What backs it.** This is precisely the feature [the DAG moat](../architecture/dag-moat.md)
page exists to explain in depth: `orchestration_edges` rows carry a non-null
`instance`/`host_id` column from the very first migration (`WP-D7`'s Done-when; CD-4 in
`concept-analysis-v2.md`), which is what makes a query spanning multiple sessions
possible without a schema change — the same table §2's session-scoped tree reads, just
queried without a `session_id` filter. No other audited project has this: `simple10`'s
tree is session-scoped and event-derived at render time; `hoangsonww`'s
"DAG cockpit" (`OrchestrationDAG.tsx`) is a *type-aggregated* 3–4-layer diagram
reconstructed post-hoc on `SubagentStop`, not a per-instance persisted graph
(`DESIGN.md` §6). agenthropic's version is per-instance (one node per actual agent run,
never collapsed into a "type" category) and persisted (written once, queried many
times) — see [the DAG moat's contrast table](../architecture/dag-moat.md#contrast-with-rivals)
for the full rival-by-rival comparison.

> **Empirical footing.** The persisted, per-instance DAG this view queries is not a
> speculative design bet. The [Phase-0 corpus probe](../../analysis/phase0-probe.md)
> read the real `~/.claude/projects/` corpus and empirically **pre-answered CD-1 as
> `CONDITIONAL-GO` (confidence 85)**: JSONL is a trustworthy, outage-surviving single
> source of truth for the persisted subagent DAG — *provided* the parser keys on the
> `Agent`/`Workflow` spawn tools (not `Task`), walks **both** on-disk layouts (85% of
> agent files are nested), and indexes subagents as parents. That de-risks, but does
> **not** replace, the formal Phase-0 spike.
>
> The last clause of that paragraph used to read "no production code ships before the
> `WP-S7` GO gate," and it is no longer what happened: implementation began on
> **2026-07-11 by an explicit owner override** of that condition, recorded as such. The
> override moved the build; it did not ratify the numbers. `CONDITIONAL-GO` and
> `confidence 85` are still the probe's own **PROVISIONAL** figures, unsigned, and the
> hierarchy-accuracy bar above them is still uncertified for want of a labelled corpus.

**How to read it.** Same visual grammar as §2 (nodes = agent instances, edges =
persisted parent→child relationships, node status = working/unknown/done from §1), but
the frame is "everything this Mac Mini has run," not one session. `DESIGN.md` §6 names
the first planned layout improvement for this view once it exists — "ELK/Graphviz
layout over the persisted tree" — as future work with no committed timing, not
something scoped into the current view (`WP-U8` builds the query and the render; the
layout upgrade is separately deferred).

> **As built:** `DagView` reads `GET /api/dag/global` and shares `SessionsView`'s
> layered layout, its five-source solid/dashed provenance legend and its
> declared-not-drawn dropped edges. The one thing unique to it is **truncation
> honesty**: the view asks for 1000 nodes — the endpoint's own default, with a hard
> ceiling of 5000 (both PROVISIONAL constants in
> `packages/shared/src/schemas/common.ts`, not ratified limits) — and when the cap
> bites the view shows a
> banner with the real figures — "Truncated: showing *n* of *N* agents and *m* of *M*
> edges (node limit 1000)" — instead of presenting a partial graph as the whole
> picture. The slice the server returns is the **most recently active** agents, so a
> truncated graph is a recency window and the banner says so rather than letting it
> read as "everything there is." The ELK/Graphviz layout upgrade is still not built.
>
> **Amended 2026-12-22.** "Shares `SessionsView`'s layered layout" is no longer the whole
> of it. The DAG is laid out as **one block per connected part** — in practice one per
> session — by that same layered module, and the blocks are set in rows, the most recently
> active first (`apps/web/src/views/layout/forest.ts`). A layer of more than ten agents
> wraps onto further rows. The reason is size: as one layered picture every session's
> subagents shared one row. Counted on the author's corpus (file names only), the 1000
> most recently modified transcript files belong to 88 sessions, one of them with 231; a
> synthetic graph with those session sizes came out 105,830 px wide and 260 px tall the
> old way, and 4,600 by 4,740 px the new way. The session tree (§2) still uses the layered
> layout alone, unwrapped.

**Filters and search** (2026-12-26). The form at the top limits which agents are read: by a
text in the agent's description, type or id, by status, by exact project, by exact session
id (the sessions of the current picture are suggested, with their titles) and by the days
of last activity. **Filter** applies it and **Clear filter** goes back to the default.

- The default range is **Recent**: the 90 UTC days that end on the newest day with recorded
  activity, not on today. **All time** reads the whole store and
  **Custom days** takes a first day, a last day or both. The limit of 1000 agents applies
  on top of any range.
- The *Scope* line says what the server applied, the default range included, and how many
  of the recorded agents that is. An agent with no recorded date is left out of every
  range but All time.
- **When an agent's parent does not match**, the agent is drawn without that edge, as if it
  stood alone. It is not joined to another agent, because no such link is recorded. The
  *Scope* line counts the edges that were left out and the agents drawn without their
  parent. To see a whole tree, filter by its session and choose All time.

**Moving around in it** (2026-12-22). The picture sits in a box that scrolls, with a row of
controls above it:

- **Zoom** — the `−` and `+` buttons, **Actual size** and **Fit width**; Ctrl or Cmd + wheel
  (a trackpad pinch) zooms around the pointer; with the picture focused, `+`, `-` and `0`
  do the same. The range is 10% to 200%. A bare wheel is left alone, so it scrolls.
- **Pan** — scroll the box (scrollbars, trackpad, touch, the arrow keys once it has the
  focus), or drag the picture with the mouse.
- **Fold** — click an agent that has something below it: the agent stays, and everything
  that can only be reached through it is left out. Click it again to unfold. **Fold all**
  leaves only the agents nothing points at (normally one per block) and then opens one
  level per click; **Fold all but running** keeps
  open every path that leads to an agent recorded as `working` or `waiting`; **Unfold all**
  draws the whole read again. The same toggles are listed as buttons under *Fold or unfold
  one agent*, because the picture is an image to assistive technology and a click on it
  cannot be the only way.
- **Open a session** — the label under an agent is the name of its session, cut to 20
  characters, or the short session id when no title is recorded. Click it to open that
  session in the Sessions view; the hover text has the id, the whole name and, when your own
  title is shown, the generated one. *Open a
  session of this read* lists the same links outside the picture, including the sessions
  of agents that are folded away.

A fold changes what is drawn, never what is counted. The folded agent carries a ring and
the number it hides — `+12`, or `+12 (2 running)` — and a note above the picture gives the
totals; when a running agent is among them the note is shown as a warning. The agent and
edge figures at the top of the page, the truncation banner and the status tally in the
prose description are all of the read, folded or not, and the description says how many
of the agents it has just counted are not drawn. An agent with two parents stays drawn
while either parent is open, so folding one of them can hide nothing; the page then says
"folded, hiding nothing" instead of a count of zero. Fold and zoom survive **Refresh DAG**
(by agent id) and are forgotten when the page is left.

## (d) Cost / Sankey / delegation-savings

**Answers:** Q2 (which agent/subagent burned the most tokens/cost) and Q4 (today/this
week's cost and Haiku/Sonnet routing savings).

**What it is.** A Sankey-style flow of token spend, plus a delegation-savings figure.
`WP-U9`'s Done-when:

> **Cost / Sankey / delegation-savings view** (daily Q2/Q4). Every displayed dollar
> traces to ground-truth tokens × dated price. (`development-plan.md`, `WP-U9`)

**What backs it.** Every number here is the read-side of the equation
[the cost model](../architecture/cost-model.md) describes in full: `cost = Σ
(tokens_in_bucket × dated_rate_for_bucket)`, computed server-side by `CostEngine` from
`token_usage` (ground-truth, copied verbatim from `~/.claude/projects/*.jsonl`, never
inferred) and `model_pricing` (a dated, versioned table — `effective_from`/
`verified_on` *(As built: the shipped table has `effective_from` only; **no
`verified_on` column was ever created**.)* — never a single hardcoded constant).
Delegation-savings is the same
equation run twice per row and diffed: `Σ max(0, top-tier-equiv − actual)` against
whatever model actually ran (see
[cost model §7](../architecture/cost-model.md#7-delegation-savings-quantifying-haikusonnet-routing)).
A model observed in a fixture with no priced row is a **red build**, never a silent
"estimated" label (`WP-C6`, the staleness-fails-CI gate) *(As built: the enforcement
is at **runtime**, not only in CI — see the box below.)* *(Amended 2026-09-30, owner
decision D13(a): there is no CI half. `WP-C6` now means the runtime `PricingError` halt
plus a real-corpus boot before every tag, a [HUMAN] box in `RELEASE.md` §6.)* — so a dollar figure this view
shows is never a guess, and the delegation-savings metric is explicitly tied to the
model-routing decision it's meant to inform, not displayed as a decoration
(`WP-C5`; see [cost model §7](../architecture/cost-model.md#7-delegation-savings-quantifying-haikusonnet-routing)
on the named vanity-metric risk and its mitigation).

**How to read it.** Sankey flow width is proportional to token volume, colored/grouped
by model or bucket (`speed`/`inference_geo`/`service_tier` — DESIGN §4); the
delegation-savings figure sits alongside it as "what routing to a cheaper model already
saved you," re-priced against the top-tier rate that would otherwise have applied.
`DESIGN.md` §6 names `hoangsonww`'s D3 Sankey as the rendering technique worth studying
directly — its *aggregation* shortcut (type-aggregated categories instead of a
per-instance graph) is what agenthropic does not copy for §3's DAG, but the Sankey
rendering idea itself is fair game for this cost view.

> **As built:** `CostView` reads `GET /api/cost/summary` (default top-5 sessions) and
> lays out a `model → all cost → session` sankey with `d3-sankey`. Three things
> differ from, or are more specific than, the text above:
>
> - **Unpriced tokens are their own KPI**, captioned "no price row matched — not
>   counted in $", and an `Unpriced` column appears in the per-model, per-day and
>   top-session tables. That column renders `~ n` or a plain `0` — never a blank
>   cell, which a reader could mistake for "none."
> - **A model with usage but a $0 price is listed in text**, under "Not in the flow
>   (usage but $0 priced)", rather than drawn as a zero-width flow that would be
>   invisible. The same applies to the "other sessions" remainder outside the top-N.
> - **Two different failure modes, not one.** The DB rollups behind this view never
>   halt: unpriced tokens contribute $0 to the total *and* are surfaced separately.
>   The per-session `GET /api/sessions/:id/cost-analysis` endpoint does the opposite
>   — it raises `PricingError` and returns **HTTP 422** rather than serve a figure it
>   cannot justify, and its delegation-savings number carries an explicit
>   `isEstimate: true`. The seeded rates themselves are still **PROVISIONAL and
>   unratified** (`apps/server/src/db/migrations.ts`), so treat the dollar amounts as
>   correctly-computed from numbers that have not yet been signed off.

**AMENDED 2026-09-23 (J-4).** The first bullet above says the `Unpriced` column "renders `~ n`
or a plain `0` - never a blank cell, which a reader could mistake for 'none.'" That is still
what the column does, and a non-finite count renders there as `~ tokens unreadable` rather
than as a number. The **tiles** around it did not hold to the same rule, and now do:

| Where | Old rendering | Now |
| --- | --- | --- |
| **Total cost** tile | the `priced tokens only` caption was gated on `unpricedTokens > 0`, so an unreadable count silently removed it while the `Unpriced tokens` tile two columns over printed `tokens unreadable` about the same field | an unreadable count gets its own caption, "the unpriced-token count came back unreadable - what this leaves out is unknown" (`kpi-total-unpriced-unknown`) |
| **Today (UTC)** and **Last 7 days (UTC)** tiles | the same `> 0` gate, and a second way to fail it: `computeCostWindows` sums whole `perDay` rows with `+`, so one row whose `unpricedTokens` arrived non-finite makes the whole window sum `NaN`, and `NaN > 0` is false | the note is three-way (`UnpricedWindowNote`) - `~ n unpriced` when positive, silence at a measured zero, and an explicit unreadable caption otherwise (`kpi-today-unpriced-unknown`, `kpi-today-partial-unpriced-unknown`, `kpi-week-unpriced-unknown`) |

The total itself is untouched in each case: it is a real sum of real priced tokens. What
changed is that nothing beside it now claims to know what it leaves out. The stale-tab arm of
the Today tile gained the same note for its own reason - it printed cost and tokens with only
a staleness caveat, and a reader told about one gap reasonably assumes there is no other.

**AMENDED 2026-09-23 (J-4).** The second bullet's "the same applies to the 'other sessions'
remainder outside the top-N" now has a fuller answer above the table, because the endpoint
serves two facts the view did not previously have: `sessionCount` (how many sessions carry any
usage at all - the population the slice was cut from) and `hasMore` (whether the slice is
truncated). They are separate facts and the scope line uses them separately:

- With `hasMore` **true**, the line reads "the *n* costliest of *N* sessions with recorded
  usage", and a remainder is attributed to the sessions the table does not list.
- With `hasMore` **false**, it reads "every session with recorded usage is listed here - all
  *N*", and a remainder above `USD_EPSILON` is reported as **unaccounted for**, in those words:
  there is no unlisted session to attribute it to, so the served total and the served rows
  disagree and the page says so rather than inventing a bucket.
- With rows served but `listedSessionCount === 0`, it says none of the *N* sessions reached
  the table.

The empty state is split along the same seam rather than being one sentence. "No sessions
recorded yet" is now only said when `sessionCount` is `0` **and** the totals report no usage;
when the totals do report usage over a zero session count, the empty state names the
contradiction and both served figures instead of denying the usage the KPIs above it are
rendering. That is the same disagreement the remainder sentence handles at the other end of
the table, and it gets the same treatment: state it, name both figures, attribute nothing.

### What the dollars are, and leading with tokens

*(Added 2026-12-29.)* Every dollar on the page is recorded tokens at the dated price
table. Whether that amount was also paid depends on how the session was paid for, so each
figure carries a label. Claude Code records a credential for some sessions and not for
others, which makes three states and not two:

| Label | When | What the dollars are |
|---|---|---|
| **API bill** | the sessions used an API key | what the API bills at the dated price table |
| **API-equivalent** | the sessions used a subscription login | what the tokens would cost at API prices, not what was paid |
| **payment not recorded** | the sessions did not record how they were paid for | API prices, which may or may not have been paid |

**The rule for a sum** (a day, a model, a project, a branch, a tile, the total): A figure
that sums several sessions is called an API bill only when every token in it came from
sessions that used an API key. If all of them share one kind, it carries the label of that
kind. If the kinds differ, it is **mixed, not a bill**.

- **Where the labels are.** The line at the top of the page describes the whole scope, and
  for a mixed scope it lists the dollars and tokens of each kind. Each tile has its own
  label, and the per-model, per-project, per-branch and per-day tables have a *Basis*
  column. The projection carries the label of the month it is projected from. A session
  opened from the top-sessions table is labelled by its own kind.
- **Outside the Cost page.** *(Added 2026-12-30.)* The same labels stand beside the dollars
  of a session card on the Live page, a row and the detail of the Sessions page (tree,
  models, workflow phases), the agent drawer and the "What changed since" panel. Each takes the kind of
  its own session; the total of "What changed since" follows the rule for a sum. On a node of
  the tree or of the DAG, the label is in the hover title. The CSV files, the
  [commands](../operations/command-line.md), the status line and the
  [cost alert](telegram.md) carry it too.
- **Panels that are not split by kind** (the local-time strip, delegation savings and
  leakage, pricing drift) take the label of the page when the page is of one
  kind and covers the same scope. Otherwise they say that their dollars are API prices and
  not a bill.
- **"payment not recorded" is not a guess at a subscription.** Sessions from versions of
  Claude Code that do not record a credential stay in this state.

**Tokens first** is a switch in the same line. With it on, each tile leads with its tokens
and keeps the dollars as the second figure, the model, project, branch and session tables
order their rows by tokens, and the bars of the per-day table are drawn from tokens (its
days keep their order). No number changes. Two things stay in
dollars: the projection, which is an estimate of cost, and the choice of which rows a
"costliest first" table holds, so the switch only reorders the rows that are listed. The
choice is kept in this browser only. Without browser storage the page starts with dollars
first.

### The two recent-window KPIs, and the timezone they mean

Q4 asks what *today* and *this week* cost, and the view answers with two tiles above the
sankey: **Today (UTC)** and **Last 7 days (UTC)**. The parenthetical is not decoration.
The server buckets usage by the UTC calendar date of the timestamp on the JSONL line, so
a tile labelled plainly "today" would mean UTC-today to the server and local-today to
whoever is reading it — the same figure, quietly meaning two different windows. Both
tiles therefore name their own boundary, print the exact dates they cover
(`YYYY-MM-DD`, and `weekStart → today` for the week), and are followed by a line saying
outright that these are UTC calendar days over the recorded usage timestamps, not your
local timezone.

The seven-day width is a **PROVISIONAL** constant (`WEEK_WINDOW_DAYS`), and the window is
inclusive of today, so it spans `today − 6 … today`. Two edges are handled deliberately
rather than swept up: usage dated *after* today is excluded from both windows, because a
future date means two machines disagree about the clock and folding it in would inflate a
window it does not belong to (the "today" boundary is the later of the page's clock tick
and the moment the snapshot was read, so a read landing just after UTC midnight does not
file the new day's rows as future-dated while the tick lags); and usage carrying **no timestamp at all** lands in the
per-day table's literal `unknown` row, sits outside every window, and is disclosed in
that same note when it is non-zero. Neither is dropped, and neither is folded into a
window to make the tiles add up.

A figure that is not a finite number, or is negative, is never summed: tokens and dollars cannot
be below zero, and a negative one would cancel real spend from another day. The tile counts the
days it affects and says that its figures are a lower bound.

One staleness caveat, on record as review item M-10: the view has no clock tick and no
SSE-driven refetch, so on a tab left open across UTC midnight the "today" boundary is
only as fresh as the last render.

*Amended 2026-09-25 (KK3):* the clock does tick now, and the page states its own age: a
"Read … ago" line above the tiles says every figure is as of that read, and a **Refresh
costs** button re-reads the summary, the burners and the savings together (the summary's
error state has a Retry). There is still no SSE-driven refetch - the page never refreshes
itself.

The rest of this section predates the ticking clock and still holds: the tile does not leave the
reader to work out the consequence. When the page's UTC day has moved past the day the snapshot
was read on, the Today tile takes one of two arms instead of printing its usual figure:

- the snapshot holds **nothing** dated the new today, so the sum is zero by construction: the
  tile prints `not measured`, names the date it was read on and points at the Refresh costs control. `$0.00` would
  be the worse outcome of the two - a number nobody measured, in the format reserved for
  numbers somebody did;
- the snapshot holds **something** dated today (a writer whose clock ran ahead dated rows in
  before the read): the figure is real, so it is printed, with a caveat that it is a lower
  bound and anything since the read is unread. Blanking a real figure would destroy
  information.

The Last 7 days tile is deliberately weaker in the same situation: six of its days are measured
whatever happened to the seventh, so it prints its figure with a note rather than withholding
it.

### This month, its straight-line projection, and last month

*(Added 2026-12-22.)* Below the recent-window tiles is a second row of three, cut from the
same per-day rows and on the same UTC day basis:

- **This month (UTC)** is the sum of the current UTC calendar month's days up to and
  including today.
- **Straight-line projection (UTC)** is this month so far divided by the share of the
  month that had elapsed when the page was read. It assumes the rest of the month runs at
  the rate so far. It is a straight line, not a forecast, and the tile says so.
- **Last month (UTC)** is the previous UTC calendar month's total, for comparison.

How the projection is worked out:

- **The elapsed share is counted in hours, not whole days.** Counting today as a whole
  day would keep the projection low all day and drop it again at midnight; leaving today
  out would push it up. Elapsed time grows as the day's spend does, so the line moves
  smoothly across midnight.
- **It is measured at the read, not at the clock.** The figures hold nothing recorded
  after the page was read, so dividing them by a later share would lower the projection
  every minute the tab stays open. When the read was on an earlier day, the tile names
  the day it was read on.
- **No projection in the first 24 hours of a month.** An hour of usage multiplied by
  roughly 720 says whether you happened to be working that hour, not what the month will
  cost. The tile reads *too early to project* until a full day has passed.

What the tiles refuse to show, and why:

- **Last month is shown only when the rows reach back before it.** The rows cannot tell a
  quiet month from a month before recording began. When no usage is dated before last
  month's first day, the tile reads *not covered* and says where the recorded usage
  starts.
- **Inside a day window**, each tile is computed only when the window covers it: this
  month from its first day through the day of the read, last month in full. *Last 30
  days* usually covers this month but not last month. A tile the window does not cover
  reads *not computed* and names the window. When neither month is covered, the row is
  replaced by one sentence saying so.
- **With a project chosen**, the tiles are that project's, and they say so.
- **A tab left open into a new month** shows *not measured* for this month rather than
  `$0.00`, does not project, and marks last month as a lower bound.
- **Gaps are disclosed as on the other tiles.** Unpriced tokens show as `~ n unpriced`,
  and the projection then says *priced tokens only*. A day with a negative or unreadable
  figure is left out of every sum and counted, and the tile says its figures are a lower
  bound. Undated usage, usage dated after today and days the page cannot read belong to
  no month. The sentence under the tiles gives their amount.
- **Dollars are notional on a subscription plan.** Every figure is the recorded tokens at
  the dated price table, not what you are billed. The sentence under the tiles says this.

### The scope: a period and a project

*(Added 2026-12-19.)* Above the totals is a small form with two controls. **Period** is
All time, Today, Last 7 days, Last 30 days or Custom days; **Project** lists every
project with usage and what it cost. **Apply** re-reads the summary for that scope, and
**Clear scope** goes back to the whole corpus.

- **Days are UTC calendar days**, the server's day basis, and the form says so on every
  option. Both ends of a window are included. "Last 7 days" is today and the six days
  before it. A custom period can leave either end open.
- **A relative period is resolved when the read is issued.** A tab left open past UTC
  midnight keeps the window it asked for until you press *Refresh costs*; the captions
  keep naming the days the figures are for.
- **Every caption comes from the answer, not from the form.** The server returns the
  scope it applied, and the totals tiles, the top-sessions sentence and the scope line
  are written from that. While a new scope is loading, the figures still on screen keep
  the caption of the scope they were computed in.
- **What the scope narrows:** the totals, the cost flow, and the per-model, per-day and
  top-session tables. Inside a day window the *Today (UTC)* and *Last 7 days (UTC)* tiles
  are left out: they are cut from the per-day rows, which are then the window's own, so
  a "last 7 days" tile over a one-day window would print one day under a week's label.
  With only a project chosen they stay, and are that project's. The calendar-month tiles
  check the window themselves, as described above.
- **The delegation savings follow the scope too** *(added 2026-12-24)*. A project keeps
  only that project's sessions. A day window counts only the subagent usage dated inside
  it, both for what it cost and for what the same tokens would have cost on the top-tier
  model, each at the price of its own date. The top-tier model is still taken from the
  whole session, so where the calendar is cut never changes what a subagent is compared
  against. A session counts as delegating in a window only when some of its subagents
  worked in it. The line under the section heading names the scope the estimate was
  computed in, from the server's answer, and inside a window it says how many subagent
  tokens carry no timestamp and are left out.
- **The delegation leakage follows the scope too** *(added 2026-12-26)*; see
  [below](#delegation-leakage-subagents-on-the-model-of-their-parent).
- **Usage by skill, agent type, effort or MCP tool follows the scope too** *(added 2026-12-30)*,
  except that with no days chosen it reads the last 7; see
  [below](#usage-by-skill-agent-type-effort-or-mcp-tool).
- **Burners:** the agent ranking follows the scope too *(since 2026-12-24)*: an agent's
  tokens, cost and models count only its usage inside the scope.
- **What it does not narrow:** the local-time strip at the top. Its *Saved by delegation*
  tile stays the all-time estimate: the savings are counted by UTC day, and the strip is
  in local time.
- **Undated usage** has no day. Inside a day window it is left out of the totals and the
  scope line reports how much, instead of dropping it without a word.
- **The lower-bound caveats do not shrink with a window.** Partial sessions, dropped
  usage records and skipped lines are counted for the chosen project, never for the
  window: what they are missing cannot be dated.

The **Per project** table lists usage per project inside the chosen window, costliest
first, with the number of sessions behind each row. *Show only this* narrows the page to
that project; on the chosen row the button becomes *Show all projects*. The table is not
narrowed by the project filter, so the other projects stay listed while one is selected.
Usage whose session carries no project is gathered in one "project unknown" row, which
cannot be selected.

The **Per model**, **Per day** and **Per project** tables also split the tokens *(added
2026-12-27)*: *Input*, *Output*, *Cache write* (the 5-minute and the 1-hour writes
together), *Cache read* and *Cache hit*. The four token columns add up to the row's
*Tokens*.

- **Cache hit** is `cache read / (input + cache write + cache read)`: the share of the
  prompt tokens that was read from the cache. Output tokens are not counted in it. The
  line above the per-model table repeats the formula.
- **"not available"** means the row has no prompt tokens, so there is no ratio. `0.0%` is
  different: there were prompt tokens and none came from the cache. When you sort by the
  column, rows without a ratio go last in both directions.
- **It is a ratio of tokens, not of dollars or requests.** Unpriced tokens count in it like
  any others.

The **Per branch** table *(added 2026-12-19)* lists the usage of the chosen scope by git
branch, costliest first: project, branch, sessions, tokens, cost and unpriced tokens.
Unlike the per-project table it is narrowed by both the window and the project.

- **Where the branch comes from.** Claude Code writes the checked-out branch on every
  transcript line. Each usage record is filed under the branch of its own line, so the
  table is read from the transcripts and nothing in it is inferred. A session that
  changed branch is counted under each branch it ran on, with what it spent there; the
  *Sessions* column counts the sessions with usage on that branch.
- **A branch is listed per project.** `main` in one project and `main` in another are two
  rows.
- **"no branch recorded"** is usage whose transcript line names no branch, and usage
  stored before branches were read. The sentence above the table says how much that is in
  the current scope, even when the row itself is not among the ones shown. After an
  upgrade everything starts there and moves to its branch as the one-time re-read of the
  corpus reaches each session.
- **`HEAD`** is the name git gives a detached checkout. It is shown as recorded.
- **A slice says so.** The table opens with the ten costliest branches. When there are more,
  the sentence above it states how many there are, how much of the scope's total the
  rows account for, and how much is on the branches it does not list.
- **"The per-branch breakdown is withheld"** means the server found that its per-branch
  table and its cost rollup do not list the same usage. It then shows no per-branch
  figure instead of one it cannot stand behind. The rest of the page is unaffected. This
  does not happen in a healthy database; if you see it, the database needs attention.
- There is no branch filter yet. Clicking the project in a row narrows the page to that
  project, not to that branch.

### Sorting, more rows and drilling down

*(Added 2026-12-26.)* The tables on the page can be worked with, not only read.

- **Sort.** Click a column header to sort by it: numbers start with the largest, text with
  A. A second click reverses the order and a third brings back the order the server sent. A
  row whose value is missing or unreadable goes last in both directions. Sorting reorders
  only the rows listed.
- **Show more.** The per-branch, top-agents and top-sessions tables open with the top 10, 10
  and 5 rows. When there are more, a button under the table doubles the number, up to 50
  branches, 50 sessions and 100 agents, which is the most the server returns. At that limit
  the page says so. While such a table is sorted and still incomplete, a line under it says
  that the order covers the listed rows only.
- **Drill down.** A day in the per-day table sets the scope to that day, and a project in the
  per-project or per-branch table sets it to that project. **Clear scope** goes back.
- **Open the session.** A row of the top-sessions table and of the agent burners links to its
  session. Clicking the session itself in the top-sessions table still opens the cost
  analysis under it.
- **The cost flow does not grow.** It draws the five costliest sessions however many the table
  lists.

### Downloading the figures: CSV and JSON

*(Added 2026-12-22.)* Each table on the page has a **Download … CSV** button under it
(per model, per project, per branch, per day, sessions). Under the scope line there is one
**Download summary JSON** button. The files are built in the browser from the summary
already on screen. Nothing else is read, so a file holds exactly what the page shows.

- **The JSON file is the whole summary as the server served it**, pretty-printed: the
  scope, the totals, every table, the populations behind the slices and the honesty counts
  (partial sessions, dropped records, skipped lines, coverage). Use it when you need the
  qualifiers as well as the rows.
- **A CSV file is one table**: a header row, RFC 4180 quoting, CRLF line ends, UTF-8
  without a byte order mark.
- **Numbers are plain numbers.** `cost_usd` is decimal US dollars as served (`0.0043`, not
  `<$0.01`), counts are integers, and no figure is written with an exponent.
  `unpriced_tokens` sits beside every `cost_usd`: the dollars do not include those tokens.
  A figure the page calls impossible is written as served (a negative stays negative), and
  one that is not a number at all is the word `unreadable`, never `0` or an empty cell.
- **The per-model, per-day and per-project files have the token split**, before the last column:
  `input_tokens`, `output_tokens`, `cache_write_5m_tokens`, `cache_write_1h_tokens`,
  `cache_read_tokens` and `cache_hit_ratio`. The two cache writes are separate here. The
  ratio is a fraction (`0.9`, not `90%`), and it is empty when the page says *not
  available*.
- **The last column is `cost_basis`** *(added 2026-12-30)*: the *Basis* label of the row's
  dollars, or an empty cell for a row without tokens. The columns before it are the same as
  before. The JSON file has the tokens of each payment kind on every row, and `perCredential` for the
  whole scope.
- **An empty cell is a null.** Where the page names one, the file has a column that says
  so: `project_recorded` (*project unknown*), `branch_recorded` (*no branch recorded*),
  `day_kind` (`utc-day`, `undated` for usage with no timestamp, or `unreadable` for a day
  the page cannot read, which is then written as served), and the session badges
  `partial` and `usage_records_dropped`.
- **Formula injection is guarded.** Titles, branch names, model names and project slugs
  are free text. A text cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage
  return gets a leading `'`, so a spreadsheet shows it instead of running it. Claude Code
  names project directories `-Users-…`, so every real project slug reads `'-Users-…` in a
  CSV. Numbers never get the prefix.
- **The file name carries the scope**, for example
  `agenthropic-cost-per-day-2026-12-01_2026-12-22-myproject.csv`: the UTC day window
  (`all-time`, one day, `from-…` or `to-…` for an open end) and the chosen project. The
  per-project file names the window only, because that table is not narrowed by the
  project filter.
- **A slice says so in its name and on its button.** The sessions table and the per-branch
  table hold the costliest rows only. When there are more, the file is named
  `…-sessions-top-5-of-51-…` and the button reads *(top 5 of 51)*. There is no note row
  and no notes column: a note row breaks parsers and moves when you sort, and a notes
  column repeats one sentence on every row as if it were data. **Show more** makes the file
  longer too. Sorting does not change it: the rows are written in the order served.
- **No table, no file.** A table the page does not show (no rows in this scope) has no
  button, and neither does a withheld per-branch breakdown. The sentence in its place says
  why.

### Top agent burners — ranked by tokens, not by dollars

Q2 asks which agent burned the most. The sankey answers it in SVG `<title>` tooltips,
which keyboard and assistive-technology users cannot reach at all, so the view also
renders a plain ranked table (review item M-8). It reads its own endpoint,
`GET /api/cost/top-agents`, in the scope chosen at the top of the page, and has its own loading/error state: a failure there degrades that
one section instead of taking the whole cost view down.

The ranking key is **`totalTokens`, not `costUsd`** — and that choice is the point.
`totalTokens` sums every usage row including the unpriced ones, so it is the true burn
even for an agent whose model has no price row; ranking by dollars would quietly demote
exactly the agents whose cost is unknown, which is the same class of lie as a silent
$0.00. Each row still shows the dollar figure and the unpriced gap alongside. Ties break
by cost and then by id, so the order is stable across refetches rather than reshuffling
equal rows as if data had moved.

Three scope facts are printed above the table rather than left for the reader to assume:

- which scope the ranking covers, from the server's answer, and inside a day window how
  many agent tokens carry no timestamp and are left out;
- how many agents are listed, out of how many with recorded usage in the scope (the table
  opens with the top 10 — **PROVISIONAL**, chosen to answer "who burned the most?" without
  becoming a second DAG view), and how many were **not ranked for zero recorded tokens**:
  a burner list of non-burners is noise, but making them silently vanish is a different
  problem, so the count is disclosed;
- that usage which is not attributed to any persisted agent sits outside this ranking
  entirely.

*Amended 2026-12-24 (UX-7):* the ranking used to be computed in the browser from the
global DAG, which the server cuts by **recency**, so past the node cap it could miss the
biggest burner and had to say so. The server now ranks every persisted agent, and the
partial-ranking banners are gone with the cause.

### The per-session cost analysis panel

Clicking a session in the **Top sessions** table opens the analysis panel underneath it —
the browser-side consumer of `GET /api/sessions/:id/cost-analysis`. It is **opt-in per
session** by design: that endpoint re-reads transcripts off disk, which is far too
expensive to fire for every row of a summary table. Until you pick one, the panel says so
plainly rather than rendering an empty frame.

It shows two things that must not be read the same way:

- **Compaction repricing is measured.** Naive and repriced totals are both ground truth,
  and their `deltaUsd` is **not a saving** — on a complete substrate it should be about
  zero. The panel therefore prints the delta with an explicit sign and, at or above one
  cent (`DELTA_SIGNAL_USD`, **PROVISIONAL**), calls it what it is: a discrepancy worth
  looking at, a signal that the substrate or the pricing is incomplete. Sub-cent deltas
  are rounding and are not dressed up as findings.
- **Delegation savings is a counterfactual.** The API pins its `isEstimate` field to the
  literal `true` so it cannot be switched off, because the cache profile of the run that
  never happened is not observable. The panel renders it with a `~`, an explicit
  *estimate* badge and the hypothetical model named — never as a bare dollar amount
  sitting flush with the measured figures above it. Subagents with no resolvable
  top-tier model are **excluded** from the estimate rather than guessed at, and their
  count is shown next to it.

The panel's failure text is likewise not interchangeable. A 503, a 404, a 409 and a 422 each
imply a different action by the reader, so each keeps its own sentence (the 409, ingest
having rejected the session, uses the same sentence as the Sessions view's tree pane), and the 503/422
cases quote the server's own message instead of restating a single hard-coded cause —
an earlier version told readers "this server has no corpus configured" about a machine
whose corpus was merely missing. Naming the wrong cause is worse than naming none: it
sends the reader to fix something that is not broken. The full list of answers that
endpoint can give is on [the API reference](api.md#the-seven-answers-of-the-cost-analysis-endpoint).

### Delegation leakage: subagents on the model of their parent

Under the delegation savings, a panel counts the subagent usage that ran on the same model as its
parent: the work that was delegated without changing the model. It shows the tokens, what they
cost at the price of their date, and their share of all subagent tokens in the scope. Two tables
split them by model and by agent type.

- **It is an estimate, and says so.** Tokens, models and prices are the recorded ones, but the
  parent's model is inferred: the model of the usage row with the most output tokens, on the
  nearest ancestor that has usage. The delegation savings use the same rule.
- **It does not judge the model.** There is no "would have cost" figure, and models are not
  ranked. A cheap parent with a cheap subagent is a row like any other.
- **What it cannot decide, it reports.** Subagents whose parent's model is unknown stay in the
  subagent total and are counted in a line of their own. Tokens without a price are shown as
  unpriced, never as $0. Inside a day window, usage without a timestamp is left out and the line
  above the tiles says how much.
- The agent-type table lists the 20 types with the most tokens and says how many it leaves out.

The panel reads for itself: a failed read leaves the rest of the page in place and has its own
Retry button.

### Usage by skill, agent type, effort or MCP tool

Under the delegation leakage, a panel splits the usage of the scope by one label that Claude Code
writes on each message. It opens with the skill. The menu *Split usage by* changes it to one of
these:

- **Agent type.** The type written on the message, or else the type stored for the agent that spent
  it. The main agent of a session has no type and has the row "(main agent)".
- **Request source.** The part of Claude Code that sent the request, in its own words: `sdk` is the
  main conversation, `agent:builtin` a built-in agent, `agent:custom` one that you or a plugin
  defined.
- **Effort level.** The level each message ran at, not the one asked for when an agent was started.
- **MCP server** and **MCP tool.** A tool is shown behind its server, `server/tool`, because two
  servers can name a tool alike. The tokens are those of the whole message, not of the tool's answer
  alone.

For every row the table shows its tokens, their share of all tokens in the scope, their cost and
what kind of dollars it is, the tokens without a price, the messages, the sessions, the agents, the
day it was last used and the models with the most tokens. The dollars are not split by model.

- **With no days chosen it reads the last 7 UTC days**, and says so. The rest of the page then
  covers all time, so the two totals differ. Choose days in the scope form to read a longer period.
- **The rows add up to all usage in the scope.** Messages with nothing recorded are in the row "not
  recorded". For a skill or an MCP name, either none was in use, or the name was not written or not
  kept; the records do not say which. Sessions and agents do not add up, because one that used two skills is in both rows.
- **The number of runs of a skill and their duration are not recorded**, and the panel says so. Nothing stored
  marks where one run of a skill ends and the next begins, and the time between the first and the
  last message includes the hours nobody worked. The messages, sessions, agents and the last day are
  what the records support.
- The table lists the 50 names with the most tokens and says how many it leaves out and how many
  tokens they have.

The panel reads for itself: a failed read leaves the rest of the page in place and has its own
Retry button.

### Pricing drift: does Claude Code agree with our price table?

Claude Code writes its own running cost into some transcripts. The last panel of the Cost
page shows what the server finds when it prices the tokens of that same record with this
project's dated rates. It is an alarm for a wrong rate, not a second cost figure: it
compares, and nothing on it feeds a total elsewhere on the page.

It always covers all projects and all time, whatever scope the page has. The tiles count the
checked sessions by verdict:

- **Outside the band**: Claude Code's cost is lower or higher than our rates allow. A rate in
  the price table is probably wrong. These sessions are listed with their models.
- **No rate**: a model of the session is not in our price table.
- **Cannot be checked**: the record cannot settle the question, for example because web
  searches are billed per request.
- **In band**: no drift. These sessions are counted, not listed.

The band is the lowest and highest cost the tokens can have. The record does not say when each
token was used, so a rate that changed during the session leaves a range. Where both ends print
the same, one figure is shown. The "Our ledger" column is this page's own cost for the session.
It does not have to match: Claude Code also counts calls that it never writes to the transcript.
The server sends at most 50 sessions, the worst verdicts first, and the panel says so when
some are left out. A failed read of this report leaves the rest of the page in place.
[The API reference](api.md) describes the response.

## (e) System status: can the figures be trusted right now?

*Added 2026-12.* The other views show what was read. This one shows whether the reading
itself works. Everything on it except the [hook runs](#hook-runs), the
[delivery check](#own-delivery-check), the [tool latency](#tool-latency), the
[MCP server problems](#mcp-server-problems), the [refused tool calls](#refused-tool-calls) and the
[messages between sessions](#messages-between-sessions) comes from [`GET /api/health`](api.md), read
when the page opens, again every 30 seconds, and once more when a corpus replay ends.

**The strip under the header** is on every view and carries four facts:

| Fact | What it says |
|---|---|
| last ingest pass | How long ago the watcher last read the transcripts. It turns into a warning after 5 minutes. During a replay it says so instead. |
| corpus | `no trouble`, or what stops the watcher: a read error, a missing folder, or a database that cannot be written. |
| last backup | The age of the newest backup, with a warning after 25 hours. A failed backup or a failed mirror copy is named. |
| hooks | How many hook deliveries arrived since the server started, and how many were not accepted. |

**The System page** (`#/system`) explains those four and lists the rest:

- **Sessions and usage**: sessions excluded, sessions quarantined, and usage collisions
  (the same message found in more than one session, counted once).
- **Skipped files**: how often a file was passed over since the server started, by reason.
- **Format drift**: record types, usage keys and usage without a rate that this build does
  not fully read, by the Claude Code version that wrote them, and how many sessions each
  version wrote.

*Added 2026-12-26.* The System page also has a **transcripts** line: how long Claude Code keeps
the files this dashboard reads. Claude Code deletes transcripts older than its
`cleanupPeriodDays`, and after that the dashboard can no longer rebuild those sessions from
them. Below 365 days the line is a warning, and only then the strip shows it too. When the
setting is not found, the line says that Claude Code's default applies, and when it cannot be
read, it says so; neither is a warning, because there is no number to judge. The server log and
`doctor` do warn in those two cases. The setting is read when the server starts. The dashboard
never changes it: [raise it in Claude Code's settings](getting-started.md#6-install-the-claude-code-hooks-and-reach-the-ui-over-a-tunnel)
and restart the server.

Three rules hold in both places. A field the server did not send reads **not reported**,
never zero. The hook figures count from the last server start, so `none arrived since start`
is normal until a Claude Code session runs. When a refresh fails, the last report stays on
screen with its age, and nothing in the strip is shown as good until a new one arrives.

### Hook runs

*Added 2026-12-29.* This panel of the System page shows how the hooks of Claude Code
itself ran, whoever wrote them. It is not the **hooks** line above, which counts the deliveries
this server received. It comes from [`GET /api/hooks/health`](api.md), over the last 6 hours to
7 days, and is read when the page opens, when you change the scope and when you press
**Refresh**.

- **The most frequent failure** is named first: the hook, the event, the exit code and how many
  of the failed runs it explains. Exit code 127 means that the command was not found.
- **The table** has one row per hook, event and exit code, most errors first. A hook is the
  base name of its script. Its command line and output are never stored.
- **Asynchronous runs** have rows of their own. Claude Code records neither their name nor
  their duration.
- **Time in hooks**, per session and per tool call, adds only the runs that recorded a
  duration. Hooks of parallel agents overlap, so the sum can be more than the time you waited.
- **`session` and `project`** beside a session narrow the whole panel to it. **Show all hook
  runs** widens it again.

### Own delivery check

*Added 2026-12-29.* Do this dashboard's own hooks reach the dashboard? The panel compares the
events the receiver stored with the hook runs in the transcripts, for the four hook events the
installer subscribes to. It comes from [`GET /api/hooks/delivery`](api.md), with the same
periods and narrowing as the hook runs, and is read when the page opens, when you change the
scope and when you press **Refresh delivery check**.

- **The first sentence is the answer**: no event arrived, almost nothing arrives (fewer than one
  event for ten runs), the size of the gap, or no gap.
- **Events received** is exact. It is counted in the receiver's log, which is never pruned, so an
  old session shows no gap because of its age.
- **Runs, at most** is an upper bound. A transcript does not say whose hook ran, and an
  asynchronous run names no script, so hooks of other tools can be among the counted runs.
- **Gap** is the counted runs of one session and event for which no event is stored. The table
  puts the largest first.
- **A large gap** means that the hooks do not reach the dashboard, or that they are not
  installed and the runs belong to other tools. The page cannot tell which: it does not read
  the settings file of Claude Code. The **hooks** line above shows what arrived since the
  server started.

### Tool latency

*Added 2026-12-30.* How long did tool calls take? The panel shows the calls made in the last
6 hours to 7 days, in every project or in one. It comes from
[`GET /api/tools/latency`](api.md), and is read when the page opens, when you change the period
or the project and when you press **Refresh tool latency**.

- **Per tool**: the calls, how many were timed, p50, p95 and the longest, most calls first.
- **p50 and p95** are nearest-rank percentiles: the times of a tool are sorted, and the figure is
  the first that at least 50% or 95% of them do not exceed. It is always the time of a real call.
  Below 20 timed calls, p95 is the longest one.
- **The time runs from the call to its result.** It includes the wait for a permission, so a slow
  tool can be a slow answer from you. A tool started in the background answers at once, so its
  time is the launch and not the work.
- **Calls without a result** are counted, not timed. They are still running, were interrupted,
  or their session ended first. A call whose result time was not recorded is not timed either.
- **Slowest calls** lists the longest calls of all tools, with a link to the session and the agent.
- **Tool calls of project** takes the exact name of a project. The field suggests those of the
  slowest calls. Empty it to see every project again.

### MCP server problems

*Added 2026-12-31.* Which MCP servers did not come up? The panel lists the servers that a session
recorded as pending or failed in the last 6 hours to 7 days. It comes from
[`GET /api/mcp/problems`](api.md), and is read when the page opens, when you change the period and
when you press **Refresh MCP server problems**.

- **Sessions** is the figure to compare: the sessions in which the server was pending or failed.
  One session can be both, so the two columns after it can add up to more.
- **Times** count records, not connection attempts. Claude Code names a server that stays down
  again each time it records the state of its tools, so one long session can give many.
- **Last error code** is that of the last failure. **did not fail** means the server was
  only pending, and **not recorded** means the failure had no code. The error text is not stored.
- **server not named** collects the records that gave no name.
- **A server that is not listed is not proven healthy.** Only problems are recorded, so the server
  may have worked or may not have been used. A server waiting for a login is not counted as failed.

### Refused tool calls

*Added 2026-12-31.* Which tool calls were not allowed, and who refused them? The panel covers the last
6 hours to 7 days. It comes from [`GET /api/tools/denials`](api.md), and is read when the page
opens, when you change the period and when you press **Refresh refused tool calls**.

- **Who refused.** A **permission rule**, a **hook**, the **user** or **auto mode**. **Auto mode
  unavailable** means that auto mode could not check the call. **Other** is a kind of refusal that this
  version does not know. A record that does not say who decided counts as a permission rule.
- **Interrupted** and **Cancelled** are not refusals. The call did not run, but nobody refused it, so
  these calls are counted apart and are not in the list of the latest.
- **Latest refused calls** links each call to its session and to its agent.
- **unknown tool** collects the calls whose own record is not stored or has no name.
- **Not recorded** counts the sessions that were not read since refusals are stored. Refused calls
  there are unknown, so an empty panel with this note does not mean that nothing was refused.
- **The reason is not stored**, so the panel cannot show it.

### Messages between sessions

*Added 2026-12-31.* Which sessions talk to each other? The panel covers the last 6 hours to 7 days.
It comes from [`GET /api/peers`](api.md), and is read when the page opens, when you change the
period and when you press **Refresh messages between sessions**.

- **Each row is a pair of sessions**, with the messages from A to B, those from B to A, how many of
  both were not delivered, and the last one. Which session is A has no meaning. A message is
  counted once, also when both sessions recorded it.
- **unknown session** is a session that is not in this database, for example one on another
  machine. It has no link. Several unknown sessions can share a row; where a name was recorded, the
  row says so.
- **A message whose other end cannot be told** is stated in a sentence under the table and is in no
  row. It may have gone to an agent of its own session.
- **Not recorded** counts the sessions last read by a version that did not record messages. An empty
  panel with this note does not mean that there were no messages.
- **It is not who started whom.** A message never adds or moves an agent in the tree or the DAG.

## (f) Limits: how much was used per minute?

*Added 2026-12-26.* Providers count limits per minute and per window, so this page
(`#/limits`) sets the usage of all sessions out the same way. It comes from
[`GET /api/throughput`](api.md). **It shows what was used. It does not know the limits of
your plan, so it cannot say how much is left**, and the page says so at the top.

- **Window**: the last 6 hours, 24 hours (the default), 3 days or 7 days.
- **Five figures at the top, all per UTC minute**: the busiest minute of fresh input, of
  output, of cache reads and of requests, and the most agents that worked in one minute.
  Each names its minute, and a kind with nothing recorded reads **none**.
- **Three charts**: tokens per minute, for one token kind at a time (the **Draw** list),
  requests per minute, and agents working at once. In a longer window a bar covers more
  than one minute; its height is then the busiest single minute inside it, never a sum or
  an average, so it can be read against a per-minute limit.
- **A request** is one API message with recorded tokens. Failed attempts are not counted
  here; the Live page charts them.
- **An agent waiting on a long tool call is not counted** in that minute, as on the
  session's Throughput panel.
- **What is missing is said**: usage with no timestamp, and sessions that could not be read.

The page is read when it opens, when the window changes and on **Refresh throughput**. It
does not follow the stream, so it prints the age of the read.

### Usage windows now

*Added 2026-12-29.* The first panel shows the five-hour and the seven-day window open now, from
[`GET /api/limits/windows`](api.md), with its own **Refresh usage windows** button.

- **State**: **observed** while a reset time that Claude Code recorded is still ahead,
  **estimate** after that, **none open** when nothing was used since the last five-hour window
  ended, and **not known** when no seven-day reset is recorded.
- **Based on** names the recorded reset time behind the row: seen in a refused request or in an
  answer of `/usage`, and when.
- **An estimate can be hours off.** Work on another computer or on claude.ai can open a
  five-hour window that this machine does not see.
- **The usage** is everything recorded on this machine since the window began, API-key sessions
  included.
- **Last `/usage` answer**: the percentages that Claude Code printed, with the time they were
  true at. Usage since is not in them, and a line whose reset has passed says that its window
  is over. Run `/usage` in Claude Code to record a new one.

### Context per request

*Added 2026-12-27.* The third panel of the page shows how much context the requests of each
agent carried, from [`GET /api/context`](api.md). **Context is the input, cache-read and
cache-write tokens of one request, added up as recorded.** It has its own **Period** list and
its own **Refresh context** button.

- **One row per agent**, the most recent first: its number of requests, the context of its
  latest request and of its largest one, and the auto-compact window of the model. The per
  cent is the context as a share of that window.
- **Newest requests** opens a list of single requests with the three token kinds apart.
- **The window says where it comes from**: **settings** when Claude Code's user settings
  file sets it, **default** when it does not and Claude Code documents a default for the
  model. Otherwise the row reads **no default known**, or **auto-compact is off**, and shows
  no per cent.
- **A request can be above its window.** The settings are read when the server starts, so an
  older request may have run under another value, and a variable, a flag or a project setting
  can change the window without this page seeing it.
- **At most 50 agents and 50 requests are listed**; the panel says so when there are more.

### Compactions

*Added 2026-12-29.* The fourth panel shows how often conversations were compacted, from
[`GET /api/compactions`](api.md). It has its own **Compacted in** list, with the same periods
as the top of the page, and its own **Refresh compactions** button.

- **Two tables**: one row per session and one row per agent. A subagent has its own context,
  so ten agents compacted once each are not one agent compacted ten times.
- **Tokens dropped and time compacting** are sums of what Claude Code recorded. When some
  compactions did not record the figure, the cell says how many did.
- **Last compaction** of an agent shows its time, the tokens before and after it, and what
  triggered it.
- **thrashing** marks an agent that filled its context again within three requests of a
  compaction, three times in a row. It spends its work on compacting; a smaller task or
  smaller files and tool results usually help. The rule is this dashboard's own.
- **Only the chosen period counts for the mark**, so a run that began earlier can be missed in
  a short period.
- **At most 50 sessions and 50 agents are listed**, thrashing ones first; the panel says so
  when there are more.

### Limits reached

*Added 2026-12-29.* The last panel lists every usage limit that refused a request, from
[`GET /api/limits/hits`](api.md). It covers everything recorded, so it has no **Period** list;
**Refresh limits reached** reads it again.

- **One row per limit, not per request.** A limit belongs to the account, so agents that were
  refused by the same one, in any session, share a row. The row counts them.
- **When and which window**: the first and the last refusal, the window (5 hours or 7 days),
  and when it resets, with the time left or **passed**.
- **First agent refused** names the agent that met the limit first and links to its session.
- **Extra usage** is its state at the last refusal, as Claude Code recorded it. **not
  recorded** does not mean that it was off.
- **A limit is seen only when it refuses a request.** The panel does not show how much of a
  limit is left.
- **At most 50 limits are listed**; the panel says so when there are more.

## Partial sessions and excluded usage records

*Added 2026-10 (owner decisions 1 and 2).* Two notes can appear beside a session total.
Each one appears only when there is something to disclose. A session with neither note is
whole and had nothing excluded.

- **"partial — main transcript too large to read; totals are a lower bound"**, followed by
  the size that was not read when it is known. The session's main transcript was over the
  per-file read cap (1 GiB by default, `DASHBOARD_MAX_FILE_MIB`), so only its subagent transcripts were read. It
  appears on the live board card, the session list row, above the subagent tree's
  unattributed line, on the session's row in the cost view's top-sessions table, and in
  the per-session cost-analysis panel. *(Amended 2026-10-08: until then this list had four
  places and omitted the cost-analysis panel.)*
- **"N usage records could not be deduplicated and were excluded"**. That many usage
  records in the session had no `message.id`. They are left out of every total rather than
  risk double-counting. It appears in the same five places, and additionally at the cost
  view's summary, as the corpus-wide count described next. *(Amended 2026-10-08: until then
  this said "the same four places".)*

The cost view adds a corpus-wide line above the top-sessions table:
*"Includes N partial sessions (lower bound)."* and the corpus-wide count of excluded usage
records. Both cover every session, not only the rows listed. A server that does not send
these fields is refused as out of date rather than shown as "whole".

*Added 2026-11-19 (OPS-14).* The same line also says *"N transcript lines in M sessions
could not be read and were skipped, so those sessions' totals are a lower bound."* when
ingest met lines in a transcript that were not valid JSON, typically a write torn by a
crash. Those sessions are still ingested and their other lines are counted; only the
unreadable lines are missing. This note is corpus-wide only. The session rows do not
carry it. See
[troubleshooting §6](../operations/troubleshooting.md) for what to do about either note
(usually nothing).

## Auth & realtime: the SPA loads only behind the token gate

The dashboard is not a public page with a login screen bolted on — it renders **nothing**
without the token. `WP-U5`'s Done-when states this as the shell's own contract:

> **React/Vite SPA shell + token auth + resilient SSE client.** Loads only behind the
> token gate; no token → no data/stream. (`development-plan.md`, `WP-U5`)

Two things follow directly from "no token → no data/stream":

- **No unauthenticated read.** Every view above is served by an endpoint `WP-U2` (Read
  API foundation) requires to be timing-safe auth-guarded — "every read route
  auth-guarded (timing-safe)," stricter than treating reads as automatically safe (the
  exact gap `cast`'s unauthenticated GETs left open — see
  [security model, rule 5](../security/model.md#5-no-unauthenticated-endpoints--read-or-write)).
  The token itself is a `DASHBOARD_TOKEN` compared with Node's `timingSafeEqual`, never
  a plain `===`, and the server refuses to start at all if it is unset — never a
  no-op-when-unset fallback (`hoangsonww`'s mistake; see
  [security model, rule 2](../security/model.md#2-auth-token-is-mandatory--timingsafeequal-not-a-no-op-when-unset)).
  A sample env line always uses a placeholder, never a real value:

  ```
  DASHBOARD_TOKEN=<token>
  ```

- **Realtime is SSE, not WebSocket, and it is "resilient."** The transport decision is
  already settled (CD-5, `concept-analysis-v2.md`): a server→browser-only feed, so SSE
  — which auto-reconnects and needs no same-origin WS handshake — was chosen over
  WebSocket, and `DESIGN.md` §8's older "WebSocket" wording is superseded by that later,
  canonical decision (see [architecture overview, transport](../architecture/overview.md#transport-sse-not-websocket)).
  `WP-U1` (`RealtimeHub` SSE endpoint) is done-when "a cross-origin `Origin` on
  `/api/stream` is rejected; no wildcard CORS" — the same-origin enforcement is a
  contract test, not a convention (`WP-F7`). "Resilient" in `WP-U5`'s framing and the
  Phase 4 "what ships" wording ("served over a resilient, reconnecting stream" —
  `docs/site/guide/roadmap.md#phase-4--read-api-the-dashboard-and-the-five-daily-questions`)
  means the client reconnects the SSE feed on its own after a drop; the exact reconnect
  backoff mechanics are not specified anywhere in the source docs and are treated here
  as _(planned)_, not fixed.

> **As built:** the token gate and the SSE client both exist, with two specifics the
> design text left open and one requirement that is **not met as stated**:
>
> - The SPA holds the token in **`sessionStorage` only** — never `localStorage`,
>   never a cookie, never logged and never rendered (`apps/web/src/token.ts`). It
>   travels as a `Bearer` header on API calls; the `?token=` query form is used
>   **only** on `/api/stream`, because `EventSource` cannot set headers, and the
>   server's log serializer strips it.
> - The client exposes four connection states — `connecting → open → reconnecting →
>   closed` — surfaced in the header chip. Malformed frames are dropped silently
>   rather than crashing the view, and exactly three typed server frames exist:
>   `session-ingested`, `agent-status-changed` and `ingest-failed` (the shared list
>   in `packages/shared/src/realtime/event-types.ts` is authoritative for both ends).
> - **"Resilient" resolved to the browser's built-in `EventSource` reconnect**, hinted
>   by a server-sent `retry:` field — there is no custom backoff schedule. Since WP-U1
>   (2026-09-26) a reconnect is also a **bounded replay**: the reconnecting `EventSource`
>   sends `Last-Event-ID` and the server replays the frames it still holds after that id
>   (a 256-frame window per process, `DEFAULT_REPLAY_CAPACITY` in
>   `apps/server/src/realtime/hub.ts`). Frames beyond the window, or across a server
>   restart, are lost, so the views still refetch their snapshot on reconnect. *(Amended
>   2026-10-08: until then this said "there is **no replay**: a reconnect re-subscribes
>   to the live feed, it does not redeliver frames missed while disconnected. `WP-U5`'s
>   "resumable" wording is therefore not satisfied in the literal sense; the views
>   compensate by refetching their snapshot on reconnect.")*
>   *(Amended 2026-11-19 — ARC-7: frame ids are now `<bootId>-<n>`, with a random boot id per server process. A client resuming with an id from another boot, or a legacy bare number, is replayed the whole buffer, and the dashboard reads the boot change as a server restart, not a gap, and re-reads every open view.)*

The full endpoint and stream reference — routes, payload shapes field by field, the
health payload, and the reconnection semantics — lives on
[the API reference](api.md), which documents every route the server actually
registers. When this page was first written that reference was still an unwritten Phase 4
deliverable, which is why several paragraphs above hedge about "illustrative naming";
it is written now, and it is the authority wherever the two pages differ.

## Access: reached only through a tunnel

The dashboard is never reachable at a routable address, from a phone, a second laptop,
or anywhere off the Mac Mini itself, except through an SSH local port-forward or a
Tailscale tunnel terminating at the loopback socket — the bind stays `127.0.0.1`
regardless of which carrier you use, and the mandatory token check applies identically
whether the request originated at the Mac Mini's own keyboard or arrived over either
tunnel (`DESIGN.md` §8; see [remote access](../security/remote-access.md) for the
step-by-step setup of both options, and [security model](../security/model.md) for why
a reverse proxy to the open port is never an acceptable substitute).

## What's undecided

This is a design-basis page, not a shipped-system page — stated plainly rather than
glossed over. *(As built: four of these five are now settled; each carries its
resolution inline.)*

- **The exact route shapes and payloads** for every endpoint behind these four views
  (`GET /sessions/:id/tree` and similar names above are `WP-U3`'s own illustrative
  naming in its Done-when text, not a confirmed, frozen API surface) — the authoritative
  reference is [the API reference](api.md), a Phase 4 deliverable not yet written.
  *(As built: **resolved.** The routes are real, `/api`-prefixed, TypeBox-schema'd with
  `additionalProperties: false`, and documented on [the API reference](api.md).)*
- **The `agents.status` enumeration mismatch** between `DESIGN.md` §4's original sketch
  (`working`/`waiting`/`completed`/`error`) and the later `working`/`unknown`/`done`
  framing `WP-U6`/`WP-IN12` build the live status board to — see §1 above. The concrete
  migration DDL that resolves this is `WP-D4`'s deliverable, not yet written.
  *(As built: **resolved** as the union — five values,
  `working | waiting | completed | error | unknown` — plus a distinct `null` =
  "unrecorded" state that is deliberately not merged into `unknown`.)*
- **The SSE reconnect/backoff mechanics** behind "resilient" (`WP-U5`) are named as a
  requirement, not yet specified in detail. *(As built: **resolved by choosing the
  minimum** — `EventSource`'s own reconnect plus a server `retry:` hint. No custom
  backoff. Since WP-U1 (2026-09-26) a reconnect replays the frames the hub still holds
  after the client's `Last-Event-ID` — a 256-frame window per process; frames beyond
  that window or across a restart are lost, and the views refetch their snapshot on
  reconnect. Amended 2026-10-08: until then this said "No custom backoff, and no replay
  of frames missed while disconnected.")* *(Amended 2026-11-19 — ARC-7: frame ids are now `<bootId>-<n>`, with a random boot id per server process. A client resuming with an id from another boot, or a legacy bare number, is replayed the whole buffer, and the dashboard reads the boot change as a server restart, not a gap, and re-reads every open view.)*
- **The exact D3 layout** for the global DAG (§3) beyond "queried from persisted
  edges" — `DESIGN.md` §6 names ELK/Graphviz as the first extension "when needed," with
  no committed timing or library choice. *(As built: **still open.** The DAG ships on a
  hand-written deterministic layered layout; ELK/Graphviz was not adopted and has no
  committed timing.)* *(Amended 2026-12-22: still hand-written and deterministic, and no
  longer one layered picture — one block per connected part, packed in rows, with zoom,
  pan and fold. See §(c).)*
- **Stack and repo structure** — React/Vite/D3, a pnpm monorepo, and the exact package
  names implied by paths like `apps/web` throughout this page are leanings per
  `DESIGN.md` §10, not locked decisions. *(As built: **locked.** pnpm monorepo with
  `apps/server`, `apps/web`, `packages/shared`, `packages/core`,
  `packages/test-fixtures`, `hooks/`; React + Vite; D3 only via `d3-sankey`, and only
  in the cost view.)*

## See also

- [The DAG moat](../architecture/dag-moat.md) — the persisted `orchestration_edges`
  mechanics behind the session tree (§2) and global DAG (§3) views.
- [Cost model](../architecture/cost-model.md) — the full pricing/bucket/
  delegation-savings design behind the cost/Sankey view (§4).
- [Architecture overview](../architecture/overview.md) — the full ingest loop this
  dashboard is the read side of.
- [The moat](../guide/the-moat.md) — why the global DAG is the one feature no audited
  rival ships, and how it relates to the other four moat items.
- [API reference](api.md) — the endpoint/stream reference this page defers to: the twelve
  real routes, their response fields, and the health payload.
- [Security model](../security/model.md) — the full loopback/token/same-origin
  catalogue every view and endpoint above inherits.
- [Remote access](../security/remote-access.md) — SSH/Tailscale tunnel setup for
  reaching the dashboard off the Mac Mini.
- [Roadmap](../guide/roadmap.md) — Phase 4's exit gate and where it sits relative to
  Phase 3's DAG/cost work and Phase 5's alerting.
