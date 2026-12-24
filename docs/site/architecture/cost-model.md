# Cost model

This page covers how agenthropic turns raw token counts into trustworthy dollar figures:
the `token_usage` buckets that each carry their own per-token rate, the dated
`model_pricing` table those buckets are priced against, the compaction-baseline
repricing that keeps historical totals correct after a context rewrite, the
delegation-savings metric that re-prices Haiku/Sonnet routing at top-tier rates to
quantify what routing actually saved, and the CI rule that turns pricing staleness into
a build failure instead of a silent wrong number. The key takeaway: **every dollar this
system ever displays traces to a single, auditable equation — ground-truth tokens ×
a dated, versioned price** — never a runtime estimate, never a hardcoded constant nobody
re-verified (the "cost-trust chain," concept-analysis-v2 §3, `H-COST`). Cost correctness
is treated as one of the four real testable units of this project, alongside ingest,
tree, and live-flow correctness (concept-analysis-v2 §4.3).

> **Update — 2026-07 (as built).** The cost engine is real: pure functions in
> `packages/core/src/cost` (`compute-cost.ts`, `compaction-repricing.ts`,
> `delegation-savings.ts`), the pricing table in migration 7, and a served read surface
> (`GET /api/sessions/:id/cost-analysis`, `GET /api/cost/summary`). The equation held —
> every dollar is tokens × a dated price — but four details landed differently than
> this page sketches:
>
> - **The buckets are token buckets, not routing dimensions.** Real JSONL does not
>   carry `speed`/`inference_geo`/`service_tier`; `token_usage` buckets by what the
>   transcripts actually record — `input`, `output`, `cache_read`, `cache_write_5m`,
>   `cache_write_1h` — one row per `(message_id, bucket)`.
> - **`model_pricing` is dated but has no `verified_on` column**: primary key
>   `(model, bucket, effective_from)`, rates in USD per Mtok. The seed is
>   **PROVISIONAL** — approximate list prices, floor-dated — not a verified feed.
> - **Staleness is a runtime halt, not (yet) a CI gate.** A model or bucket with
>   nonzero tokens and no resolvable price raises `PricingError`: at ingest this halts
>   **before any row is written**, and at the API it surfaces as a `422` — never a
>   silent `$0`. Read-side aggregates additionally surface tokens that resolve to no
>   dated rate as `unpricedTokens` (contributing `$0`, visibly). Whether the `WP-C6`
>   staleness-fails-CI gate is wired as a CI job at all has **still not been
>   verified** — treat the CI-gate claims below as design intent. This bullet used to say
>   "wired as a **merge-blocking** CI job," folding two separate doubts into one phrase.
>   The merge-blocking half stopped being in doubt on **2026-08-25**, when `main` became
>   branch-protected on the `ci` check: any step inside the `ci` job now withholds a
>   contributor's merge button — not the repository owner's, `enforce_admins` being
>   deliberately off so that the sole maintainer, whose normal working mode is a direct
>   push to `main`, is not locked out of his own repository (see
>   [the standing correction](../contributing/decisions/README.md#a-standing-correction-merge-blocking)).
>   What is unverified is the **gate itself**, not the enforcement wrapped around it. And
>   if `WP-C6` is ever wired, it has to land as a step *inside* the `ci` job: `ci` is the
>   only required context, so a separate job would go red without withholding anything.
>   *Amended 2026-09-30 (owner decision D13(a) of the 2026-09-26 WP audit):* the question
>   is settled — the CI half will **not** be built. `WP-C6` now reads "unknown model halts
>   ingest loudly (runtime `PricingError`) + a real-corpus boot in the release checklist";
>   the boot is a [HUMAN] box in `RELEASE.md` §6, run before every tag together with a
>   re-read of the Anthropic pricing page (D17(a)). A CI step over the synthetic fixtures
>   could not do the job: they use `synthetic-model-a`/`-b`, which the seed deliberately
>   does not price.
> - **Compaction (G0.2b) resolved toward JSONL**: boundaries are parsed from the
>   transcript substrate itself; the `PreCompact` hook contributes liveness only.
>   Delegation savings shipped with its honesty labels: a literal `isEstimate: true`
>   and `skippedAgentIds` for agents it refuses to guess a model for.

## In one picture

```
~/.claude/projects/*.jsonl                 model_pricing (dated, versioned)
  (ground-truth token counts)                effective_from / verified_on
        │                                           │
        ▼                                           ▼
   token_usage                              PricingProvider
   bucketed by:                             (timestamp-aware
   speed / inference_geo /                   dated-price resolver)
   service_tier,                                    │
   compaction baseline preserved,                    │
   agent_id nullable → backfilled                    │
        │                                            │
        └──────────────────┬─────────────────────────┘
                            ▼
                        CostEngine
              cost = Σ (tokens_in_bucket × dated_rate_for_bucket)
                            │
              ┌─────────────┴─────────────┐
              ▼                           ▼
    per-session / per-agent      delegation-savings
      dollar cost                (actual model vs.
                                  top-tier re-price)
              │                           │
              └─────────────┬─────────────┘
                             ▼
                  Cost query API → cost/Sankey view
```

This is the same `hook-ingest → SQLite (WAL) → read API` shape described in the
[architecture overview](../architecture/overview.md); the cost model is the pricing
layer bolted onto the `token_usage` projection, not a separate pipeline.

*(As built, the picture's shape holds with two label changes: the bucketing column
reads `input / output / cache_read / cache_write_5m / cache_write_1h` rather than
speed/geo/tier, and `model_pricing` carries `effective_from` only — no `verified_on`.
`agent_id` is attributed before the write — subagent rows by the parser's hard join,
main-transcript rows by the writer, which resolves the parser's `null` to the session
id; migration 8 back-fills only rows persisted before that resolution existed.)*

## 1. Ground truth in, dollars out

Every figure on this page starts from the same non-negotiable invariant that governs
the rest of the system: **token counts are read from `~/.claude/projects/*.jsonl`,
never inferred** (DESIGN §3; concept-analysis-v2 CD-3). The cost model does not
introduce a second, cheaper source of token counts — it consumes the exact same
ground-truth numbers the subagent tree and the live status view consume, and adds
exactly one thing on top: a price.

concept-analysis-v2 states this as a named crosscut, the **cost-trust chain**
(§3, `H-COST`, CD-3 + CD-4):

> every displayed dollar traces to *(ground-truth tokens × a dated, priced model)*; a
> model observed in fixtures with **no price** row **FAILS CI** — silent staleness is a
> red build, not a runtime "estimated" label. This extends the byte-exact-tokens
> guarantee to the priced output.

The risk this guards against is named explicitly in the source analysis: the
`token_usage`/compaction-baseline graft is **"the most subtle piece of the entire
costing model"** — getting it wrong "means silently wrong dollar figures — which
undermines the moat's credibility" (concept-analysis.md §3.3). The negative-test
catalogue backs this with a dedicated regression: "compaction-mid-session and
PreCompact re-pricing" is one of the two v1-only cases added on top of the ten
EXPANDED §7.1 negative scenarios (concept-analysis-v2 §6, Tree correctness). The rest
of this page is the mechanism that closes that gap: buckets that track what actually
changes the rate, a pricing table that is dated rather than a single constant, and a
compaction baseline so a context rewrite mid-session doesn't corrupt history.

### What a total does NOT contain (owner decisions 1 and 2, 2026-10)

"Ground truth" is only as whole as what was read, so three known gaps are disclosed on
the figures they affect rather than left silent:

- **Partial sessions.** A main transcript larger than the per-file read cap (256 MiB
  by default, `DASHBOARD_MAX_FILE_MIB`) is not read; its subagent transcripts still are. The session is then marked
  `partial` (`reason: 'main-transcript-oversize'`, with the skipped byte size), and every
  total it contributes to is a **lower bound**. The dashboard says so on the session and
  the cost summary says how many partial sessions its totals include.
- **Usage records without `message.id` (NN1).** Dedupe is by `message.id`, taking the
  per-bucket maximum. A record with no id has no dedupe key, so it is **excluded** and
  counted per session as `usageRecordsDropped`. It is not quarantined and is not given a
  synthetic key; the dedupe key is unchanged.
- **Partial `cache_creation` splits (NN2).** When a usage block's `cache_creation` object
  is absent, empty, or sums to less than the flat `cache_creation_input_tokens`, the flat
  figure wins: the 5m and 1h parts that *are* stated are kept, and the unsplit remainder is
  booked to `cache_write_5m`. No split is ever invented. Before this change the unsplit
  remainder was dropped, which under-counted cache-write tokens. Booking the remainder at
  the 5-minute rate is itself a lower bound if the tokens were really 1-hour writes, since
  the 1h rate is higher.

## 2. `token_usage`: bucketed by whatever changes the rate

The base schema (`simple10`-derived: `projects`/`sessions`/`agents`/`events`/`filters`)
does not model cost at fine grain. `token_usage` is a graft from `hoangsonww`, adopted
specifically because its bucketing is production-grade (DESIGN §4):

> **`token_usage`** bucketed by `speed` / `inference_geo` / `service_tier` (each
> changes the per-token rate), preserving **compaction baselines** so historical
> totals still price correctly after a context rewrite. Production-grade costing.

| Bucket dimension | Why it exists |
|---|---|
| `speed` | Throughput/latency characteristic of the request — carries its own rate. |
| `inference_geo` | Regional routing of the inference call — carries its own rate. |
| `service_tier` | The API service tier the call was served under — carries its own rate. |

> **As built, the table above is design history.** The real corpus's `usage` blocks do
> not carry `speed`/`inference_geo`/`service_tier` at all — the dimensions that
> actually change the rate in the transcripts are the **token buckets** themselves:
> `input`, `output`, `cache_read`, `cache_write_5m`, `cache_write_1h`. Migration 6
> (`apps/server/src/db/migrations.ts`) stores one row per `(message_id, bucket)` —
> long format, `UNIQUE (message_id, bucket)`, because naive row summation over-counts
> by **~2.4–2.7×** — a `PROVISIONAL` single-corpus range, not a constant (parser-spec
> §5.2; earlier revisions of this page quoted only the bottom of it as "roughly 2.4×"):
>
> ```sql
> CREATE TABLE token_usage (
>   id                      INTEGER PRIMARY KEY,
>   session_id              TEXT NOT NULL,
>   agent_id                TEXT,
>   message_id              TEXT NOT NULL,
>   model                   TEXT NOT NULL,
>   bucket                  TEXT NOT NULL CHECK (bucket IN ('input','output','cache_read','cache_write_5m','cache_write_1h')),
>   tokens                  INTEGER NOT NULL,
>   is_compaction_baseline  INTEGER NOT NULL DEFAULT 0,
>   occurred_at             TEXT,
>   UNIQUE (message_id, bucket)
> );
> ```
>
> `tokens` is copied verbatim from JSONL — the never-inferred rule shipped intact.
> `agent_id` is nullable. Subagent rows are attributed **inside the parser** via the
> hard join (parser-spec §5.1), before any row is written; main-transcript rows arrive
> from the parser with a `null` agent id and the writer (`db/token-usage.ts`) resolves
> them to the session id — the main agent's node id — at insert time. Migration 8
> back-fills that same resolution into rows persisted before it existed. A `NULL` that
> survives both means genuinely unattributable.
>
> One column in that DDL does nothing, and is documented rather than quietly implied to
> work: **`is_compaction_baseline` is dead** (implementation review 2026-08-09, finding
> L-7). The writer inserts a literal `0` into it and no read path anywhere consults it —
> compaction is handled entirely by the repricer over parsed boundaries ([§6](#6-compaction-baseline-repricing)),
> not by a flag on a row. It survives because dropping a column costs a full table
> rebuild for no behavioral gain; what it must not do is mislead a reader into thinking a
> baseline flag is what makes compaction repricing work.
>
> *Amended 2026-09-30 (owner decision D19(a)):* the column is now documented as
> **reserved**, not dead-and-pending-removal. It is written as `0`, read by nothing, and
> carries no meaning today; repricing happens at analysis time in
> `packages/core/src/cost/compaction-repricing.ts`. It stays in the schema so a future
> persisted marker has a slot without a table rebuild — and until one is specified, no
> code may start reading it.

The source docs name these three dimensions as rate-changing without enumerating their
literal values or exact column types — that detail is schema work not yet written
(owned by `WP-D8` in the development plan, Track D, wave 10). Two further properties
are load-bearing and *are* specified:

- **`token_usage.agent_id` may be `NULL` at first write.** A token row can land before
  the owning agent is resolved; it is **deterministically backfilled** once the agent
  is known — never left as a guess, never double-counted after backfill
  (concept-analysis-v2 CD-3; acceptance criteria §6: "a reconciliation test asserts no
  double-count or misattribution after backfill").
- **A compaction baseline is preserved**, not overwritten, when a session hits
  `PreCompact` (DESIGN §4) — see [§6](#6-compaction-baseline-repricing) below.

The authoritative DDL is migration 6, quoted in the as-built note above — the
illustrative wide-format sketch this page originally carried (per-dimension columns,
`compaction_baseline_id`, an FK to `agents`) never became the real table.

The ingest work that populates this table shipped as the parser writing projections
directly (see [ingest & reconciliation](../architecture/ingest-reconciliation.md)):
tokens copied **verbatim** — no inference — and "Σ `token_usage` per session ==
JSONL exact" is one of the three P0 release-blocker tests, built and green in the
server suite.

## 3. `model_pricing`: a dated table, not a hardcoded constant

The pricing side of the equation is the second `hoangsonww` graft (DESIGN §4):
`model_pricing` "to drive the dollar-cost + delegation-savings tile." The design
decision that governs it (`D6` in the implementation plan) is explicit about *why* it
must be dated rather than a single constant:

> **Decision.** A single `model_pricing` seed (dated, with model IDs) is the source of
> truth; a test asserts every model seen in fixtures has a price, and the constant
> carries a "verified on \<date\>" stamp. Re-verify rates on each cost-feature change.
> **Why.** Turns a silent staleness liability into a failing test.

This directly answers the anti-pattern this system deliberately avoids. `cast`'s
delegation-savings formula is worth reusing (§7 below), but its pricing table is, in
the source, **hardcoded and stale** (concept-analysis.md §6.4). The concept review
names the concrete threat: the model lineup is **actively churning**
(named examples as of the source analysis: *Opus 4.8, Sonnet 5, Haiku 4.5, Fable 5* —
concept-analysis-v2 §5, Weaknesses) and "there is no stated source-of-truth for prices,
no update process, and no test that fails when a rate goes stale. A wrong dollar figure
quietly discredits the whole cost moat" (concept-analysis.md §6.4).

CD-4's canonical schema rule is the fix:

> **versioned** `model_pricing` (`effective_from`, `verified_on`).

The real table is migration 7 (`model-pricing-with-seed`):

```sql
CREATE TABLE model_pricing (
  model          TEXT NOT NULL,
  bucket         TEXT NOT NULL CHECK (bucket IN ('input','output','cache_read','cache_write_5m','cache_write_1h')),
  usd_per_mtok   REAL NOT NULL,
  effective_from TEXT NOT NULL,
  PRIMARY KEY (model, bucket, effective_from)
);
```

Multiple `effective_from` rows can exist for the same `(model, bucket)` without
conflict — that is the whole point of dating the table, and the composite primary key
enforces it. Two honest departures from the CD-4 sketch:

- **`verified_on` was not built.** The re-verification stamp lives in the seed's
  source comment and its PROVISIONAL label, not in a column.
- **The seed rates are approximate list prices, floor-dated** — a single
  `PRICING_SEED_EFFECTIVE_FROM` (`2026-01-01`) for every seeded row, deliberately earlier
  than the oldest transcript on disk so no historical message can fall off the front of
  the dated lookup — with cache buckets derived from the input rate (`cache_read` = 0.1×,
  `cache_write_5m` = 1.25×, `cache_write_1h` = 2.0×) and a `'<synthetic>'` model priced at
  zero so synthetic rows never halt pricing. The seed is **PROVISIONAL**: the model ids
  were checked against the real corpus (2026-07-13), the dollar figures were not
  independently verified.
- **A later migration converged the seed rather than editing it.** An applied migration is
  immutable — the runner records a content checksum per migration and refuses to start if
  one changed — so widening the seed's coverage required migration 11 to re-apply it
  idempotently, with the cache-rate derivation duplicated inside that migration's body
  and the module-level seed constants themselves folded into every migration's content
  checksum, so an edit to either fails loudly. [The data model](../architecture/data-model.md) carries the full seed table,
  the coverage counts it was verified against, and the migration-checksum mechanism.
- **Migration 18 (2026-09-10) widened the table for the two model ids the real corpus
  actually uses**, `claude-opus-5` and `claude-fable-5-1`, after a boot over the owner's
  corpus showed 52 of 60 sessions halting at the `PricingError` gate for want of a row. Its
  ten rows are explicit per bucket rather than derived, because Fable 5.1's published
  cache-read rate is 0.025× input, not the 0.1× the derivation assumes: seven models, 35
  rows, the same floor, the same PROVISIONAL label. A boot on 2026-09-18 at schema 18 over
  the same corpus admitted all 54 sessions it held that day (`sessionsExcluded` 0).
- **Migration 19 (2026-09-26) did the same for `claude-opus-5-5`**, after a boot at schema
  18 that day refused 27 of 61 sessions on it. Five explicit rows again, because Opus 5.5's
  published cache-read rate is 0.05× input, a third ratio no derivation covers: eight
  models, 40 rows, the same floor, the same PROVISIONAL label.
- **Migration 20 (2026-09-26) corrected `claude-sonnet-5` from the seed's 3 / 15 to the
  official 2 / 10** (open decision D10), cache buckets included. The pricing page says the
  scheduled 3 / 15 increase never took effect, so the five floor rows are rewritten in place
  rather than superseded by a later-dated row; no row is added, and stored Sonnet 5 usage
  re-prices at read time without a re-ingest.
- **Migration 24 (2026-10-28) added `claude-sonnet-5-5`** after a scan of the last fourteen
  days of the corpus found 1119 records stamped with it and no row to price them. Five
  explicit rows at 2 / 10, cache-read 0.10 (0.05× input, so copied, not derived): nine
  models, 45 rows, the same floor, the same PROVISIONAL label. `claude-haiku-5-5` is left
  out on purpose: its page price is tiered by prompt length (up to and over 100k tokens)
  and `model_pricing` has no tier dimension, so it is a cost-model decision, not a row. It
  does not occur in the corpus; if it appears, the halt gate refuses it loudly. _(Owner
  decision 2026-10-29: it stays unseeded — no base-tier row and no tier dimension.)_

  _Amended 2026-10-30 (owner decision D1):_ the premise above was wrong. The 2026-10-29
  data/FinOps review (DAT-1) found 16 assistant records on `claude-haiku-5-5` in one
  transcript, every prompt at most 100,000 tokens, so that session halted. **Migration 25
  seeds its base tier** — the page's rates for prompts up to 100,000 tokens: input 0.10,
  output 0.50, cache read 0.01, 5m write 0.125, 1h write 0.20 (fetched 2026-10-30; ten
  models, 50 rows, same floor, PROVISIONAL). The over-100k tier (0.50 / 2.50 / 0.05 /
  0.625 / 1) is **not** seeded and `model_pricing` still has no tier dimension. Instead,
  `computeCostUsd` carries an explicit per-model base-tier prompt limit
  (`BASE_TIER_PROMPT_LIMITS`, today only `claude-haiku-5-5` → 100,000): a request whose
  prompt — input + cache reads + cache writes, per request, as the page defines it — is
  over the limit halts with a `PricingError` rather than being priced at the lower tier.
  Exactly 100,000 is base tier. Halting rather than pricing tier 2 in core is deliberate:
  the dashboard's read path prices stored `token_usage` rows per bucket through SQL and
  the rollup, which keep no per-request prompt length, so a tier-2 price in core would
  disagree with every dollar the API serves. Because the halt sits at the ingest gate, no
  over-limit row is ever stored. Real tier-2 pricing needs a tier dimension (DAT-1/DAT-4
  follow-up), not a row.

  _Amended 2026-12-24 (R2b):_ **migration 38 adds that dimension**, and an over-100k request
  is now priced. `model_pricing.usd_per_mtok_long` holds the long-prompt rate on the same
  dated row as the base rate, so both resolve by one lookup. Ingest, the last place that sees
  a whole prompt, sets `token_usage.long_prompt` on all five rows of such a message, and both
  rollups carry the flagged part of their sum as `long_tokens`. The dollars of a group are
  `(tokens − long_tokens) × usd_per_mtok + long_tokens × usd_per_mtok_long`. The seeded long
  rates are the page's: 0.50 / 2.50 / 0.05 / 0.625 / 1. A row without a long rate never falls
  back to the base rate: those tokens are stored, contribute `$0` and are counted unpriced.

  _Amended 2026-11-08 (R2):_ an unpriced model no longer halts ingest. The ingest path
  now prices through `priceUsage` (same file), which returns the dollar figure **and** the
  count of tokens no row in force covers, instead of throwing on an unknown model id or a
  missing bucket rate. The session is written, those tokens contribute `$0`, and the read
  layer already surfaces them as `unpricedTokens`. The over-limit `claude-haiku-5-5`
  request above is the exception that still halts: its model *is* priced, at a tier that
  would be wrong, so storing it would be a confident wrong dollar, not a visible gap. That
  halt stays until a tier dimension lands (R2b).

- **Migration 36 (2026-12-24) added `claude-fable-5-2`**, whose usage the dashboard had been
  reporting as unpriced: input 8, output 40, cache read 0.20 (0.025× input), 5m write 10, 1h
  write 16, copied from the pricing page fetched that day. Eleven models, 55 rows, the same
  floor, the same PROVISIONAL label. Standard rates only: fast mode, batch and US-only
  inference have no dimension in `model_pricing`. Unlike the earlier pricing migrations it
  does not replace a row that already exists at that instant, because an operator may have
  set the rate with the CLI below; it fills only the buckets that are missing.
- **Migration 37 (2026-12-24) added `claude-opus-5-6` and `claude-sonnet-5-6`** under the same
  rule. Opus 5.6 was in use and unpriced: input 4, output 20, cache read 0.20, writes 5 / 8.
  Sonnet 5.6 was added before its first use: input 2, output 10, cache read 0.10, writes
  2.50 / 4. Thirteen models, 65 rows.

**What is genuinely undecided:** the *authoritative dated source* for these rates and
the *refresh cadence* that keeps the staleness-fails-CI test honest as the model lineup
churns is an open Phase-0 input, not yet answered (concept-analysis-v2 §7, question 7:
"the authoritative dated source for `model_pricing` and the refresh cadence that keeps
the staleness-fails-CI test honest"). This page does not assert real dollar figures for
that reason — the rate columns above are placeholders, not published prices.

*Amended 2026-09-30 (owner decisions D13(a) and D17(a)):* the refresh cadence is answered.
Before every tag, a human re-reads the Anthropic pricing page and boots the real corpus
(a [HUMAN] box in `RELEASE.md` §6); a changed rate lands as a new dated migration, never
an edit. There is no staleness-fails-CI test for it to keep honest any more
([§9](#9-the-no-priceless-model-fails-ci-rule)). The authoritative source is still the
pricing page read by hand, not a feed.

*Amended 2026-11-14 (R15, DAT-4, owner decision D3):* a rate no longer needs a release.
Migrations keep the seed; every rate after it is written by the operator CLI below, which
puts one row in `pricing_audit` for each rate it changes. A migration is still the right
place for a rate that every install must carry, but a model the seed does not know is no
longer a wait for the next tag.

### Changing a rate: the `pricing` CLI (R15)

```bash
pnpm --filter @agenthropic/server pricing unpriced   # which stored tokens no rate covers
pnpm --filter @agenthropic/server pricing list [--model <id>]
# Stop the server first; `set` refuses while anything answers on DASHBOARD_PORT.
pnpm --filter @agenthropic/server pricing set claude-example-1 --effective-from 2026-01-01 \
  --input 3 --output 15 --cache-read 0.3 --cache-write-5m 3.75 --cache-write-1h 6 \
  --note "pricing page, 2026-11-14"
pnpm --filter @agenthropic/server pricing audit [--model <id>] [--limit <n>]
```

The CLI resolves the database the way the server does (`DASHBOARD_DB_PATH`, else
`data/agenthropic.db` under `apps/server`) and never creates one. Its rules:

- **`unpriced` gives the floor.** It lists, per model, the tokens that no dated rate
  covers, the session count and the first and last day of that usage. These are the same
  tokens the API reports as `unpricedTokens`, read from the same rollup rows. A rate whose
  `--effective-from` is later than the first day leaves the older usage unpriced, and
  `unpriced` keeps saying so.
- **A model with no rate needs all five.** `set` refuses a partial set for a model with no
  rows at all, because a half-priced model shows some buckets as `$0` with nothing saying
  why. A model that already has rates takes any subset.
- **A model with a long-prompt tier needs both rates of a bucket** _(migration 38)_. For
  `claude-haiku-5-5` each rate flag has a `-long` twin (`--input 0.1 --input-long 0.5`), and
  `set` refuses one without the other. For every other model a `-long` flag is refused,
  because nothing would ever be charged at it.
- **The same instant corrects; a later instant adds.** `set` at an `effective_from` that
  already has a row replaces that rate, and the audit row records the old value. A later
  instant adds a new dated row, and the earlier rate stays in force for earlier messages.
  Instants are stored in canonical form (migration 14), so `2026-01-01` and
  `2026-01-01T00:00:00Z` are the same row.
- **Rates are plain decimals** (`3`, `0.3`). `1e3`, a negative number and `Infinity` are
  refused before anything is opened. A rate that equals the stored one is reported as
  `unchanged` and writes no audit row.
- **`set` refuses while a server runs.** Every write to `model_pricing` fires migration
  16's triggers, which rebuild that model's slice of `token_usage_rollup` by scanning
  `token_usage`. On a large store that holds the write lock longer than the server's
  `busy_timeout`. The read-only commands run at any time. A server started after the
  write picks the new rate up on its first read; no re-ingest is needed.

`pricing_audit` is append-only (triggers refuse `UPDATE` and `DELETE`, like `events_raw`).
It records who wrote (`source = 'cli'`), when, the model, bucket, instant, the new rate,
the rate it replaced (`NULL` for a new row) and the note. Rates seeded by migrations are not
in it; the migrations themselves are their record.

## 4. `PricingProvider`: a dated lookup, not "the current price"

Pricing a historical event correctly requires resolving the rate **that was in effect
when the tokens were spent**, not the rate in effect right now. This is the
`PricingProvider` port named in the canonical adapter set (CD-6; see the
[ports & adapters table](../architecture/overview.md#ports--adapters) on the overview
page). Its contract, from the development plan (`WP-C2`):

> **`PricingProvider` port + timestamp-aware dated-price resolver.** An event resolves
> to the OLD rate before a change, the new rate at/after.

*Amended 2026-09-30 (owner decision D18(a)):* `WP-C2` is **accepted as met in substance**.
There is no `PricingProvider` interface in the code and none will be added: the port is
`loadPricing` (`apps/server/src/db/pricing.ts`) plus the dated resolver in
`computeCostUsd` (`packages/core/src/cost/compute-cost.ts`, latest `effective_from` at or
before `occurred_at`). One implementation and no second caller do not justify an
interface. `PricingProvider` below names that pair, not a type.

Conceptually, the resolver is a "latest row at or before this timestamp" lookup per
bucket:

```sql
SELECT price_per_input_token, price_per_output_token
FROM model_pricing
WHERE model_id = :model_id
  AND speed = :speed AND inference_geo = :inference_geo AND service_tier = :service_tier
  AND effective_from <= :event_timestamp
ORDER BY effective_from DESC
LIMIT 1;
```

This is why a rate change (a new `model_pricing` row with a later `effective_from`)
never rewrites the cost of events that already happened — the dated resolver picks the
row that was live at the time, per bucket.

> **As built:** exactly this lookup shipped, twice. `resolveRate` in
> `packages/core/src/cost/compute-cost.ts` picks the latest `effective_from` at or
> before the usage row's `occurred_at` for the exact `(model, bucket)`; the read-side
> SQL (`pricedCte` in `apps/server/src/api/read-models/shared.ts`) performs the same dated join. A bucket with
> **zero** tokens needs no price row; a bucket with nonzero tokens and no resolvable
> rate raises `PricingError` in the engine — and in the read aggregates is surfaced as
> `unpricedTokens` rather than silently priced.

**AMENDED 2026-09-23 (J-2).** "No resolvable rate" used to mean only "no row". It now also
means "a row whose stored rate cannot be used", and the two halves of the system answer that
case differently. Keep them apart - blurring them is how a reader concludes that a bad rate
halts ingest, which it does not.

| Case | Where | What happens |
|---|---|---|
| Model id / bucket with nonzero tokens and **no** dated row at or before `occurred_at` | `computeCostUsd`, `packages/core/src/cost/compute-cost.ts` | **`PricingError`, unchanged.** At ingest this halts before the write transaction opens; at `GET /api/sessions/:id/cost-analysis` it is a `422`. The docblock still reads "silence here is phantom-free but money-wrong". |
| A dated row exists but `usd_per_mtok` is negative, non-finite or text-coerced | the read SQL in `apps/server/src/api/read-models/shared.ts` | **Resolves to NULL: the tokens are served as unpriced and contribute `$0`, visibly.** No halt, no 500, and no dollar figure derived from the bad value. |

Three specifics worth stating, because each was a live wrong answer before:

- **The validity test is applied to the latest row only. It never falls back to an older
  `effective_from`.** Falling back would price at a rate that is no longer in force, which is a
  quietly wrong number rather than a missing one. The SQL selects the newest dated row first and
  *then* tests it: `CASE WHEN typeof(mp.usd_per_mtok) IN ('integer', 'real') AND
  mp.usd_per_mtok >= 0 AND mp.usd_per_mtok < 9e999 THEN mp.usd_per_mtok END`.
- **The rollup-backed summary applies the same test in TypeScript** (`usableRate` in the same
  file), so `/api/cost/summary` and the SQL-priced session, tree and DAG routes agree on which
  tokens are unpriced. Previously an unusable rate could 500 the summary.
- **`upsertPricingRate` now refuses the value at write time** (`apps/server/src/db/pricing.ts`)
  with "a rate is never stored unusable". The read-side test is therefore belt-and-braces for
  rows written by a migration, by hand or by an older build - `usd_per_mtok` has REAL affinity
  but no `CHECK`, so SQLite will still accept text or a negative number from outside this
  function.

## 5. `CostEngine`: every dollar = tokens × dated price

`CostEngine` (CD-6) is the pure computation that combines `token_usage` with
`PricingProvider` lookups (development plan `WP-C3`, Track C, Phase 3):

> **CostEngine** — ground-truth tokens × dated bucketed price. Cost matches a
> hand-computed value from JSONL tokens × seed.

In formula form, for a session or agent:

```
cost = Σ over each token_usage row r:
         PricingProvider.rateFor(r.model_id, r.speed, r.inference_geo,
                                  r.service_tier, r.recorded_at)
         × r.tokens
```

Nothing in this equation infers, estimates, or rounds a token count — the only
computed quantity is the price lookup, and that lookup is itself a deterministic,
dated function of data already in `model_pricing`. The Phase-4 read-API exit gate
restates the same guarantee from the consumer side: "every displayed dollar traces to
ground-truth tokens × dated price" (development plan §3, Phase 4 exit gate), and
`WP-U4`'s Done-when is explicit that this must hold with **no API-side inference**.

> **As built:** `computeCostUsd` is a pure function (no DB imports) in
> `packages/core/src/cost/compute-cost.ts`, and it doubles as the ingest **halt gate**:
> `apps/server/src/ingest/ingest-session.ts` prices the parsed session *before* opening
> the write transaction, so a `PricingError` means **no row of any kind is written** —
> a session is never persisted with silently unpriceable tokens. The same error
> surfaces as a `422` from `GET /api/sessions/:id/cost-analysis`.
>
> **Amended 2026-11-08 (R2):** ingest no longer halts on an unknown model id or a
> missing bucket rate. It prices through `priceUsage`, stores the session, and counts the
> uncovered tokens as unpriced — the replay logs a `tokens have no price row in force`
> warning and the Cost page names the models in a banner. The halt gate now covers only a
> malformed pricing table (a negative or non-finite rate), which still means no row is
> written. (Until migration 38, 2026-12-24, it also covered a `claude-haiku-5-5` request over
> its 100,000-token base tier.)
> `GET /api/sessions/:id/cost-analysis` still calls `computeCostUsd` and still answers
> `422` on an unknown model.

### The rounding rule (DAT-12, 2026-11-19)

Dollars are summed in two places. The ingest gate (`priceUsage`) adds one
`tokens × rate / 1e6` term per message bucket, in message order. The API (`getCostSummary`)
adds one term per `token_usage_rollup` group, over an exact integer token total, in
primary-key order. Both are IEEE-754 doubles, so they cannot be bit-identical. The rule
that makes them agree in a checkable way:

1. **A dollar amount is a double from end to end, and nothing rounds it except the
   display.** `formatUsd` in the web app shows cents at or above $0.01, four decimals
   below that, and a floor marker under $0.0001. No path rounds a term or a subtotal:
   rounding each term to the cent would drift by up to half a cent per term.
2. **Each path is within `(n + 4) × 2⁻⁵³ × S` of the exact total.** Here `n` is the
   number of terms that path adds and `S` is the exact rational total: one unit of
   roundoff per addition, plus a few per term for the rate's binary representation, the
   multiply and the divide. The two paths are therefore within the sum of their bounds of
   each other.
3. **Both paths show the same cents unless the exact total sits within that bound of a
   half-cent.** There, any binary representation has to pick a side.

`apps/server/test/money-rounding-rule.test.ts` checks the rule against an exact BigInt
oracle in pico-dollars. Rates carry at most six decimals, so `tokens × rate × 10⁶` is an
integer. The file has three tests:

- a fast-check property over arbitrary multi-session usage;
- a fixed long-horizon case: 20,000 messages over sixty days, ≈ $3,515;
- a check that per-term rounding to the cent would break the bound.

On the fixed case the gate lands 1.0 × 10⁻¹¹ USD from the exact total (bound 3.9 × 10⁻⁸)
and the API 1.4 × 10⁻¹² (bound 3.1 × 10⁻¹¹). The API's per-group order is the nearer of
the two there, as the structural argument in `getCostSummary` predicts.

Integer money was considered and not adopted. One token at $0.08/Mtok costs 8 × 10⁻⁸ USD,
and rates with up to six decimals make the exact unit a pico-dollar. In pico-dollars, a
total passes `Number.MAX_SAFE_INTEGER` at about $9,000, so exact integer money would mean
BigInt on every read path. The bound above makes that unnecessary for any total a
dashboard shows.

## 6. Compaction-baseline repricing

`PreCompact` is one of the twelve (nine confirmed, per the hook-catalog caveat — see
[hook ingestion](../architecture/hooks.md); as built it is one of the **four** hooks
the installer actually registers) Claude Code lifecycle events this system
ingests (DESIGN §5). When a session's context is compacted, a naive costing scheme that
only tracks a running total risks silently corrupting history — this is exactly the
"compaction sleeper" the source analysis flags: getting the compaction-baseline graft
wrong "means silently wrong dollar figures" (concept-analysis.md §3.3), which is why
"compaction-mid-session and PreCompact re-pricing" was added as a dedicated regression
case on top of the ten EXPANDED §7.1 negative scenarios (concept-analysis-v2 §6, Tree
correctness).

The fix is structural, not a patch: `token_usage` **preserves the pre-compaction
baseline** rather than discarding it (DESIGN §4), and the CostEngine reprices against
that preserved baseline plus the post-compaction spend:

> **Compaction-baseline preservation + RE-pricing across PreCompact.** A PreCompact
> session reprices to baseline + post-compaction spend, matching the oracle.
> (development plan `WP-C4`)

The MVP acceptance criterion states the outcome directly: **"a session that hit
PreCompact still reprices correctly against its preserved baseline"**
(concept-analysis-v2 §6, Cost). This is also called out as one of the two v1-only test
cases added on top of the negative-test catalogue (compaction-mid-session and
PreCompact re-pricing — concept-analysis-v2 §4.3).

**What is genuinely undecided:** whether the JSONL transcript itself carries
pre/post-compaction markers precise enough to reconstruct the baseline after the fact,
or whether the baseline must be **snapshotted at hook time** instead, is an open
Phase-0 question (`G0.2b`, concept-analysis-v2 §7, question 4). Until that probe runs,
treat "compaction reprices correctly" as the target contract, not a confirmed
implementation mechanism.

> **Resolved as built: the JSONL branch won.** Compaction boundaries are detected in the
> parsed transcript substrate itself — no hook-time snapshot exists, and the `PreCompact`
> hook contributes a liveness timestamp only. Note that no row is *flagged* as a baseline:
> `token_usage.is_compaction_baseline` is a reserved column, written as `0` and read by nothing ([§2](#2-token_usage-bucketed-by-whatever-changes-the-rate)),
> and the whole mechanism lives in the repricer
> (`packages/core/src/cost/compaction-repricing.ts`), which cuts each transcript's usage
> stream at its own boundaries and prices the segments.

Three segmentation rules are settled, and one of them was open when this page was first
written:

- **Boundaries are per-transcript.** A boundary with a `null` agent id cuts only the main
  agent's usage stream; a boundary carrying an agent hex cuts only that subagent's stream
  (compaction mid-agent).
- **A usage row timestamped exactly *at* a boundary belongs to the segment the boundary
  opens** — the boundary record precedes the usage that follows it. This is the sub-question
  the earlier text left open; it is now decided, in code and in test.
- **Every transcript that carries usage or boundaries emits all `boundaryCount + 1`
  segments, empty ones included**, so a reset that recorded no priced usage stays visible
  instead of vanishing from the breakdown.

The result deliberately exposes both figures — `naiveUsd` (the boundary-blind single-pass
sum, which is exactly `computeCostUsd`) and `repricedUsd` (the sum of per-segment costs) —
so that their difference is inspectable rather than assumed. **That difference is the exit
gate.** On a complete, correctly deduped substrate the per-message usage rows are ground
truth and cost is linear over them, so `deltaUsd` *must* be ~0 within floating-point
epsilon. A materially nonzero delta means rows were lost or double-assigned during
segmentation; it is a loud mispricing signal, never something to average away. What the
segmented view buys over the naive sum is not a different total but the breakdown: where
each context reset falls, the `preTokens` baseline it preserved, and how much spend belongs
to each cache lineage.

## 7. Delegation-savings: quantifying Haiku/Sonnet routing

The moat backlog names this explicitly as a build target, not a nice-to-have (DESIGN
§2, item 2):

> **Live dollar-cost attribution + delegation-savings** (Haiku/Sonnet routing vs
> top-tier). Borrow `cast`'s ~50-LOC formula.

The pattern being borrowed — the *idea*, re-priced clean-room, never the source code
(see [§8](#8-licensing-clean-room-not-copy-paste) below) — is scoped explicitly in the
implementation plan's Phase-3 delegation-savings tile, which names `cast`'s `analytics.ts`
as the (never-copied) source of the idea:

> Delegation-savings metric — reimplemented clean-room from cast's idea (all-rights-
> reserved; do **not** copy `analytics.ts`): conservative `max(0, sonnetEquiv −
> actualHaiku)` off ground-truth JSONL tokens.
>
> — implementation-plan.md, Phase 3 — Delegation-savings tile

agenthropic's version generalizes the two-model comparison into a top-tier re-price
across whatever model actually ran (development plan `WP-C5`, Track C):

> **Delegation-savings metric** (clean-room, tied to the model-routing decision).
> Savings = **Σ max(0, top-tier-equiv − actual)**, matching a hand check.

In formula form, per session or agent:

```
delegation_savings = Σ over each token_usage row r where r.model_id != top_tier_model:
                        max(0,
                            PricingProvider.rateFor(top_tier_model, r.bucket…, r.recorded_at) × r.tokens
                            − PricingProvider.rateFor(r.model_id,    r.bucket…, r.recorded_at) × r.tokens
                        )
```

This is the direct dual-price extension the roadmap names for the delegation-savings
tile — "**Dual-price `token_usage` (actual vs top-tier)** → quantify Haiku/Sonnet
routing savings" (DESIGN §9). Note that the development plan's reconciled Phase
sequencing lands the whole cost engine — including delegation-savings (`WP-C5`) —
in **Phase 3** (Track C, development-plan §3), which supersedes DESIGN §9's earlier
draft placement of "delegation-savings tile" as a standalone Phase 4 item; treat
`development-plan.md` as the canonical phase numbering per its own provenance note.

> **As built:** shipped in `packages/core/src/cost/delegation-savings.ts` with the
> conservative formula intact — savings = Σ `max(0, hypothetical − actual)` per agent —
> and served through `GET /api/sessions/:id/cost-analysis`. The honesty labels are
> structural, not cosmetic: the result carries a literal `isEstimate: true` type (it can
> never be reported as a measured number), agents whose model cannot be established are
> listed in `skippedAgentIds` rather than priced against a guess, and `'<synthetic>'`
> rows keep their own (zero-rate) model instead of being re-priced at top tier.

**Which model counts as "top tier" is answered per subagent, not globally.** The plan left
this free; the implementation resolves it in three steps. An explicit `topTierModel` wins —
the caller names the routing alternative being measured, and the API exposes it as an
optional query parameter on `GET /api/sessions/:id/cost-analysis`. Otherwise the model is
*derived* from the subagent's nearest ancestor that actually has usage: walk `parentAgentId`
upward (main-agent usage carries a `null` agent id) behind a defensive cycle guard, and take
that ancestor's settled model — the model of its greatest-`output` usage row, following the
message-id dedup convention. And if the ancestor chain yields no model at all — an orphan, a
dangling parent pointer, a cycle — that subagent has **no observable routing decision**, so
it is excluded from the sums and named in `skippedAgentIds`. That is the same refusal the
rest of the system makes: the number omitted is more useful than a number invented.

The estimate label is earned rather than decorative. The hypothetical carries the subagent's
actual cache-read/cache-write profile over unchanged, but had the work truly run inline the
parent's cache lineage would have differed in both directions — more cache reads over a
bigger prefix, no separate context warm-up, possibly earlier compaction — and no ground truth
for that counterfactual exists anywhere in the substrate.

> **Known arithmetic caveat (implementation review 2026-08-09, finding L-8).** The
> `max(0, …)` clamp is applied **per agent** before summing, so the reported total is the sum
> of non-negative per-agent terms, not `max(0, Σ hypothetical − Σ actual)`. The two differ
> whenever some delegation cost *more* than its top-tier equivalent would have: those agents
> contribute 0 instead of a negative offset, which makes the headline figure
> optimism-leaning by construction. This matches the plan's "conservative
> `max(0, sonnetEquiv − actualHaiku)`" wording read per-term, and it is recorded here rather
> than silently reconciled — the per-agent breakdown is served alongside the total precisely
> so a reader can do the other arithmetic.

**A named risk, and its mitigation.** concept-analysis-v2 flags this metric directly as
a vanity-metric risk: "delegation-savings risks being a vanity metric unless the
decision it informs is named" (§5, Weaknesses). The mitigation on record is to tie the
figure to a concrete routing decision rather than display it as a standalone number —
"tie delegation-savings to the named routing decision (`WP-C5`) so it isn't vanity"
(best-path-decision.md §6, item 6) — i.e., the metric must inform *whether* to route a
given workload to a cheaper model, not merely decorate a dashboard tile.

## 8. Licensing: clean-room, not copy-paste

`cast`'s delegation-savings formula is a pattern worth reusing; its **source code is
not**. `cast` carries no `license` field and no LICENSE file — "MIT" appears only as a
README badge, which under Berne convention makes it **all-rights-reserved by default**
(concept-analysis.md §6.2; concept-analysis-v2 CD-9). The canonical rule:

> CLEAN-ROOM reimplement `cast` `controlGate` + delegation-savings and `nirdiamant`
> checkpoint (never view their source while writing). Enforced by a CI
> provenance/license scan. (concept-analysis-v2 CD-9)

This is enforced structurally, not by policy alone — a CI license/provenance scan is a
build-failing gate (development plan `WP-F6`; Phase 1 exit gate: "no-spawner/no-SSRF/
license gates green"). Full rule and enforcement detail:
[licensing & provenance](../contributing/licensing.md).

## 9. The no-priceless-model-fails-CI rule

This is the rule the task scope names directly, and it is the load-bearing test that
makes every other guarantee on this page trustworthy rather than aspirational. Two
equivalent statements of it appear across the source material:

- CD-4's acceptance criterion: **"a fixture model with no price row FAILS CI;
  `model_pricing` is versioned (`effective_from`/`verified_on`)"** (concept-analysis-v2
  §6, Cost).
- The development-plan work package that implements it (`WP-C6`, Track C, owner `qa`):

  > **Staleness-fails-CI gate.** A model+bucket in the golden corpus with no priced
  > row → **red build**.

The design intent is explicit that this must be a **build failure**, not a runtime
degradation: "silent staleness is a red build, not a runtime 'estimated' label"
(concept-analysis-v2 §3, `H-COST`). Concretely, `WP-C6` depends on `WP-C1`/`WP-C2`
(the pricing table + resolver) and `WP-X1`/`WP-X5` (the golden fixture corpus and the
CI coverage gate) — every model+bucket combination that appears in the golden fixture
corpus must resolve to a priced row, or the merge is blocked (Phase 3 exit gate,
development-plan §3: "no priceless model" is one of the named, merge-blocking release
criteria alongside the three P0 reconciliation tests).

> **As built — an honest status split.** The *runtime* half of this rule is built and
> test-proven: a priceless model with nonzero tokens raises `PricingError`, which halts
> ingest before any write and returns `422` from the cost API — strictly stronger than
> a runtime "estimated" label. The *CI* half — a dedicated staleness gate that turns a
> priceless fixture model into a red build (`WP-C6`) — has **not been verified as wired
> into CI** at the time of this update; until that is confirmed, treat "staleness fails
> CI" as design intent backed by the runtime halt, not as an observed CI behavior.
>
> One clarification the paragraph above needs since **2026-08-25**: "or the merge is
> blocked" is no longer the uncertain half of that sentence. `main` is branch-protected
> and requires the `ci` check, so a red run does withhold the merge button — from a
> contributor. It does not withhold it from the repository owner, whose exemption is
> deliberate and stated rather than accidental: `enforce_admins` is off because
> agenthropic has one maintainer whose normal working mode is a direct push to `main`
> ([the standing correction](../contributing/decisions/README.md#a-standing-correction-merge-blocking)).
> None of that moves this section's verdict. **No `WP-C6` staleness gate has been verified
> to run as a step inside the `ci` job**, and a gate that never runs blocks nobody's merge,
> however `main` is protected. (A gate added as a *separate* job would not block one either:
> `ci` is the only required context.)
>
> **Amended 2026-09-30 (owner decision D13(a) of the 2026-09-26 WP audit).** The CI half
> will not be built, and this section's rule is restated rather than left as unmet intent.
> `WP-C6` now reads: **unknown model halts ingest loudly (runtime `PricingError`) + a
> real-corpus boot in the release checklist.** The boot is a [HUMAN] box in `RELEASE.md`
> §6, run before every tag: `pnpm start` against the real `~/.claude/projects` and a
> throwaway database, where `0 failed` on the `corpus replay:` line passes and any
> `corpus replay failure:` line carrying a `PricingError` message is a red box. The reason
> a CI step would not help: the CI corpus is synthetic and uses `synthetic-model-a`/`-b`,
> which the seed deliberately leaves unpriced, so the models that can actually go stale
> only ever appear in the real corpus, which stays local. The acceptance wording "FAILS
> CI" quoted above is history, not a live criterion.
>
> **Amended 2026-11-08 (R2).** The runtime half no longer halts: an unknown model is
> ingested and its tokens counted unpriced, and the boot logs
> `corpus replay: N tokens have no price row in force`. That warning is now the red box in
> `RELEASE.md` §6, alongside any remaining `PricingError` failure line.

## 10. Read surface (as built: shipped)

The cost figures this page describes are computed server-side; nothing here is a
client-side estimate. The read surface is now real: `GET /api/cost/summary`
(per-model and per-session dollar totals, with `unpricedTokens` surfaced) and
`GET /api/sessions/:id/cost-analysis` (compaction-aware repricing plus
delegation savings, `isEstimate` visible), both in `apps/server/src/api/routes.ts`,
plus the SPA cost view built over them. The work packages as planned:

| Work package | Track | What it exposes |
|---|---|---|
| `WP-C7` | cost (backend) | Cost query API — TypeBox-validated, loopback+token-gated cost/savings endpoints; "figures match direct engine calls (no drift)." |
| `WP-U4` | backend | Cost, delegation & global-DAG read endpoints (daily question 2/4); "cost matches JSONL × versioned pricing; no API-side inference." |
| `WP-U9` | frontend | Cost / Sankey / delegation-savings view; "every displayed dollar traces to ground-truth tokens × dated price." |

These endpoints inherit the same security posture as every other write/read surface in
the system — loopback bind, mandatory `timingSafeEqual` token, same-origin SSE (see
[security model](../security/model.md)) — there is no cost-specific exemption.

### The pricing drift alarm (DAT-10, 2026-11-19)

Claude Code appends a `type: 'cost-state'` record to the main transcript: its running
per-model token counts and the dollar figure it computed for them. The record is NOT
ground truth and never feeds the ledger - its token counts include side calls (title
generation and the like) that the JSONL never logs, so in the 2026-11-19 corpus scan only
106 of 875 per-model entries matched the transcript's tokens. What it is good for is a
check on OUR price table: price ITS OWN token counts with our dated rates and compare
with ITS OWN dollar figure.

- **Stored, not judged, at ingest.** The parser keeps the LAST valid record of the main
  transcript (the record is cumulative); `sessions.cost_state` (migration 29) holds it as
  JSON. A malformed record is skipped and counted, never thrown.
- **Judged at read time.** `GET /api/cost/reconciliation` reconciles every stored
  snapshot against the CURRENT `model_pricing`, so a corrected rate changes the verdict
  at once and no stored verdict can go stale.
- **A band, not a point.** Every rate in force at any time during the session's span
  (`started_at` to `last_activity_at`) widens the band, and a cache write the record does
  not split by TTL is priced at both the 5-minute and the 1-hour rate. A figure inside
  the band, within a relative tolerance of `1e-6` for float noise, is `in-band`; outside
  it is `drift`.
- **What it cannot check is said, not guessed.** A model with no rate row is `unpriced`.
  Web-search requests are billed per request, and `model_pricing` holds no per-request
  rate, so a model that made any is `unverifiable` unless its figure is already below the
  token floor (then it is `drift`). In the 2026-11-19 scan every one of the 92 entries
  with web searches was explained by exactly $0.01 per request - recorded here as
  evidence for DAT-8, not hardcoded. Claude Code's own `hasUnknownModelCost` flag also
  makes an otherwise in-band session `unverifiable`.
- **Result of the 2026-11-19 scan:** all 763 checkable entries were in band; the other
  entries were the 92 web-search ones and 20 unpriced ones.

## 11. Why this needs no `ANTHROPIC_API_KEY`

The cost model is a pure computation over data already resident in SQLite —
ground-truth token counts from `token_usage` and dated rates from `model_pricing`. It
makes no live API calls to price anything, so it does not need the Anthropic API key in
the dashboard's environment at all. This aligns with the standing security rule: "don't
hold `ANTHROPIC_API_KEY` in the dashboard's env unless a feature truly requires it"
(DESIGN §8), reaffirmed by CD-10 ("`ANTHROPIC_API_KEY` stays out of the dashboard env
entirely" — the only feature that would need it is the labeled-experimental vector-DB
track, which is off the critical path per the roadmap).

## What's undecided

This was a design-basis page; the list below records what was open when it was
written, with the as-built resolution appended to each item:

- **The authoritative pricing source and refresh cadence** are unresolved
  (concept-analysis-v2 §7, question 7) — `WP-C1` owns the dated seed, but where those
  dated rates come from and how often they are re-verified is not yet decided.
  *Still open:* the shipped seed is approximate list prices, explicitly PROVISIONAL;
  no authoritative feed or cadence exists yet.
- **The compaction-baseline mechanism** (whether JSONL carries usable pre/post markers,
  or the baseline must be snapshotted at hook time) is a Phase-0 probe
  (`G0.2b`), not yet answered — see [§6](#6-compaction-baseline-repricing).
  *Resolved:* boundaries are parsed from the JSONL substrate; no hook-time snapshot. The
  once-open boundary tie-break is decided too — a row timestamped at a boundary belongs to
  the segment that boundary opens — and the `deltaUsd ≈ 0` reconciliation invariant is the
  gate that keeps the segmentation honest.
- **The exact `token_usage` and `model_pricing` DDL** (column names, types, indices) is
  not written anywhere in the source docs yet; the sketches in [§2](#2-token_usage-bucketed-by-whatever-changes-the-rate)
  and [§3](#3-model_pricing-a-dated-table-not-a-hardcoded-constant) are illustrative,
  not authoritative — that is `WP-D8` and `WP-C1`'s deliverable.
  *Resolved:* migrations 6 and 7 are written and quoted on this page.
- **The decision delegation-savings is meant to inform** is named as a risk
  ("vanity metric unless the decision it informs is named," concept-analysis-v2 §5) with
  a stated mitigation (tie it to `WP-C5`'s routing decision, best-path-decision.md §6)
  but not yet a concrete, shipped decision rule. *Still open:* the metric ships with
  `isEstimate`/`skippedAgentIds` honesty labels, but no automated routing decision
  consumes it yet.
- **Phase numbering has drifted between documents.** DESIGN §9's original roadmap table
  places the delegation-savings tile at a standalone Phase 4; the reconciled
  `development-plan.md` folds the entire cost engine into Phase 3. Treat the
  development plan as canonical (its own provenance note records it as the
  adversarially-verified, post-reconciliation source). *Moot as built:* the 2026-07
  implementation wave landed the cost engine and its read surface together.

## See also

- [Architecture overview](../architecture/overview.md) — the full ingest loop and the
  two governing invariants (ground-truth tokens; persisted agent hierarchy).
- [Data model](../architecture/data-model.md) — full annotated DDL for `agents`,
  `sessions`, `events_raw`/`events`, `token_usage`, `orchestration_edges`.
- [Ingest & reconciliation](../architecture/ingest-reconciliation.md) — the
  reconciliation precedence (CD-3) behind `token_usage.agent_id`, and the pipeline order
  that makes pricing a halt gate before any write.
- [The DAG moat](../architecture/dag-moat.md) — the sibling persisted-data-fact
  artifact (`orchestration_edges`) built on the same `events_raw` substrate.
- [Security model](../security/model.md) — loopback bind, mandatory token, same-origin
  enforcement that also gates every cost read endpoint.
- [Licensing & provenance](../contributing/licensing.md) — the clean-room rule that
  governs the delegation-savings formula specifically.
- [Roadmap](../guide/roadmap.md) — phase sequencing for the cost-engine work packages.
