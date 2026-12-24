# Configuration reference

> **How to read this page.** The configuration surface is **built**; the
> [reference table](#reference-table) below is the environment the server actually reads.
> The page began life as a design target derived from the design basis
> (`docs/ai/DESIGN.md`) and the build plan (`docs/analysis/development-plan.md`), written
> before any code existed, and that older narrative is kept underneath as the record —
> so a row marked _(planned)_ or _(leaning — unconfirmed)_ describes what the design left
> open at the time, not what is open now. Each such row carries an `As built` note saying
> how it resolved. The alerting slice (webhook targets, alert rules, the Telegram
> `token_ref`) was never built and is v2.0 material. The **security invariants were
> binding then and remain binding now.**

> **Update — 2026-07 (as built; revised 2026-09).** The configuration surface is built
> and is smaller and more decided than this page assumes. Verified against
> `apps/server/src/config.ts`:
>
> - **Configuration is environment variables and nothing else.** There is no config
>   file, no JSON/YAML/`.env` loader, and therefore **no precedence question** — the
>   `(planned)` precedence discussion below describes a layering that was never built.
>   `loadConfig(env)` reads twelve variables and throws on anything unparseable rather
>   than falling back to a default.
> - **The full env surface:** `DASHBOARD_TOKEN` (mandatory, **minimum 16 characters**),
>   `DASHBOARD_PORT` (default **7341**), `DASHBOARD_DB_PATH` (default
>   **`data/agenthropic.db`**), `DASHBOARD_INGEST` (`1`/`true`/`0`/`false`, default on),
>   **`CLAUDE_PROJECTS_DIR`** (the corpus-root override this page says may not exist —
>   it does), `DASHBOARD_POLL_INTERVAL_MS` (default 3000),
>   `DASHBOARD_WATCHDOG_MINUTES` (default 10), `DASHBOARD_WEB_ROOT` (the built SPA
>   directory the single-port server serves next to `/api`; default `apps/web/dist`,
>   resolved from the server module's own location rather than the working directory),
>   `DASHBOARD_ALLOWED_ORIGINS` (extra exact origins for the stream's same-origin check;
>   empty by default), and the three retention knobs
>   `DASHBOARD_RETENTION_EVENTS_DAYS` (default 90), `DASHBOARD_RETENTION_BACKUP_DAYS`
>   (default 30) and `DASHBOARD_RETENTION_BACKUP_KEEP_MIN` (default 7). One more
>   variable, **`DASHBOARD_INSTANCE`**, reaches the server outside `loadConfig` — the
>   composition root passes it straight to the corpus identity resolver.
>   *(Amended 2026-11-20: this list is the 2026-09 surface. `loadConfig` has since
>   gained `DASHBOARD_ALERTS_CONFIG`, `DASHBOARD_LOG_LEVEL`, `DASHBOARD_MAX_FILE_MIB`
>   and `DASHBOARD_BACKUP_MIRROR_DIR`, and it refuses a set
>   `DASHBOARD_RETENTION_TOKEN_USAGE_DAYS`. The [reference table](#reference-table) is
>   the current surface; read the count from it, not from this note.)*
> - **The bind host has no variable at all.** It is the exported constant
>   `HOST = '127.0.0.1'`. Not overridable, not even by env.
> - **The two poll/watchdog defaults are PROVISIONAL (LABEL-ME)** — marked so in the
>   source, not yet ratified. Do not quote them as tuned values.
> - **Retention runs under the v1.0 policy signed on 2026-09-08 (D3):** `events` rows
>   older than 90 days are pruned, `token_usage` is never pruned, backup files older
>   than 30 days expire behind a keep-7 floor. The runner is chained onto the daily
>   backup and runs only after a successful write; boot logs a dry run. See
>   [Backup directory and retention](#backup-directory-and-retention) below.
>   **Redaction is live** — applied at the hook ingest boundary before anything is
>   stored, though its policy is pending sign-off.
> - **Backups run on a schedule.** A daily timer writes an online backup next to the
>   database, then the retention pass expires old ones behind the keep-minimum floor.
>   The cadence is a constant; the window and the floor are the settings above.
> - **Alerting (v2.0 core) is built and off by default** (2026-10-24). It is enabled
>   only by `DASHBOARD_ALERTS_CONFIG`, an absolute path to a JSON file of targets and
>   rules; unset, nothing in the process dials out. There is no operator alerts API
>   (`WP-A8`/`WP-A9` are cut) — the file is the only surface. See
>   [Telegram alerts](telegram.md).
>
> Design-era prose is kept below with `As built` notes where the shipped code settled a
> question this page left open.

This page is the complete reference for every configuration and environment option the
design basis and build plan have fixed for agenthropic, as a table plus per-option
detail. The key takeaway: **two values are non-negotiable and fixed today** — the
loopback bind (always `127.0.0.1`, never configurable to anything else) and the
`DASHBOARD_TOKEN` (mandatory, `timingSafeEqual`-checked, fail-startup-when-unset) — and
everything else on this page (the listen port, the SQLite path, the backup directory,
the exact config-file format) is either a **fixed requirement with an illustrative
shape** or **explicitly `(planned)`**, because `WP-U0`'s config loader is designed but
its concrete file format is not yet decided. Nothing below should be read as a value
you can put in a `.env` file today — this documents what the loader will accept once
`WP-U0` lands, so Phase 1 implements exactly this and nothing weaker. *(As built:
`WP-U0` landed. The environment variables in the next section are real and usable now —
though there is no `.env` file support; they must be actual environment variables.)*

## Reference table

**As built — the environment the server reads today.** There is no general config file
(the alerts JSON named by `DASHBOARD_ALERTS_CONFIG` is the one exception) and no other
variable; anything not in this table cannot be configured. Every row above
`DASHBOARD_INSTANCE` is parsed by `loadConfig`; `DASHBOARD_INSTANCE` is read separately,
by the corpus identity resolver. `loadConfig` also refuses one variable outright:
`DASHBOARD_RETENTION_TOKEN_USAGE_DAYS`, when set, is a startup error, because v1.0 never
prunes `token_usage` (see [Backup directory and retention](#backup-directory-and-retention)).
The other `DASHBOARD_RETENTION_*` names in `apps/server/src/retention/policy.ts` belong to
the library loader `loadRetentionPolicy`, which the server never calls.

| Variable | Required? | Default | What it controls | Validation |
|---|---|---|---|---|
| `DASHBOARD_TOKEN` | **Mandatory** | none — the process **throws at startup** if unset | Bearer token for every `/api/*` route and the SSE stream; hashed to SHA-256 then compared with `timingSafeEqual` | Must be present, **≥ 16 characters**, and free of leading/trailing whitespace and control characters (no HTTP header can carry such a value); each failure is a startup error, the short-token one naming the actual length |
| `DASHBOARD_PORT` | optional | `7341` | TCP port on the loopback bind | Integer 0–65535; anything else is a startup error |
| `DASHBOARD_DB_PATH` | optional | `data/agenthropic.db` | Path to the WAL-mode SQLite file | Free-form path |
| `DASHBOARD_INGEST` | optional | on | Master switch for corpus ingest. Tests boot with `0` so they never touch the real corpus | `1`/`true`/`0`/`false` only; anything else is a startup error |
| `CLAUDE_PROJECTS_DIR` | optional | unset → the canonical `~/.claude/projects` | Corpus root override — where session transcripts are read from | Empty string counts as unset, so a stray `CLAUDE_PROJECTS_DIR=` cannot silently mean the working directory |
| `DASHBOARD_POLL_INTERVAL_MS` | optional | `3000` — **PROVISIONAL (LABEL-ME), not ratified** | Tail-follow poll cadence (`WP-IN5`) | Positive integer |
| `DASHBOARD_WATCHDOG_MINUTES` | optional | `10` — **PROVISIONAL (LABEL-ME), not ratified** | Inactivity window after which the missing-Stop watchdog marks an agent `unknown` (`WP-IN12`) | Positive integer |
| `DASHBOARD_RETENTION_EVENTS_DAYS` | optional | `90` — signed v1.0 policy (D3, 2026-09-08) | Age window for normalized `events` rows; the daily retention pass prunes older rows after a successful backup (`WP-D10`) | Non-negative integer up to `36500` (100 years); `0` disables the rule; empty counts as unset |
| `DASHBOARD_RETENTION_BACKUP_DAYS` | optional | `30` — signed v1.0 policy | Age window for backup files in `<dirname(DASHBOARD_DB_PATH)>/backups` | Non-negative integer up to `36500` (100 years); `0` disables the rule; empty counts as unset |
| `DASHBOARD_RETENTION_BACKUP_KEEP_MIN` | optional | `7` — signed v1.0 policy | Keep-minimum floor for backup files: the newest N survive whatever the window says; the floor wins over the age | Positive integer (never below 1) |
| `DASHBOARD_WEB_ROOT` | optional | `apps/web/dist`, resolved from the server module's own location (`import.meta.url`), not from the working directory | Directory of the built SPA that the single-port server serves alongside `/api`; when the bundle is absent every non-`/api` path answers `503` with a "not built yet, run `pnpm start`" message | Free-form path; empty string counts as unset |
| `DASHBOARD_ALLOWED_ORIGINS` | optional | empty — the stream admits only `http://127.0.0.1:<port>` and `http://localhost:<port>` | Extra browser origins the `/api/stream` same-origin check admits, for a tunnel whose browser-visible origin is not the server's own loopback port (C-2, 2026-10-23). Since R18 (2026-11-08) each entry's hostname is also admitted by the Host-header allowlist (`421` for any other name except `127.0.0.1`/`localhost`). Never changes the bind host and never relaxes the token | Comma-separated; each entry must be an exact serialized `http`/`https` origin (lower-case host, no default port, no path or trailing slash, no credentials) — anything else, including `*` and `null`, is a startup error; empty counts as unset |
| `DASHBOARD_ALERTS_CONFIG` | optional | unset — alerting off; the server builds no rules engine, no dispatcher and no sink, and nothing in the process dials out | Path to the v2.0 alerts JSON file (targets + rules, see [Telegram alerts](telegram.md)); read and validated at boot, synced into `webhook_targets` / `alert_rules`, then evaluated every poll interval | Must be an absolute path — a relative one is a startup error; empty counts as unset. The file must be owned by the server user or root and not group/other-writable. An unreadable, malformed or schema-invalid file, or a `tokenRef` that does not resolve, fails startup with a message naming the file and the JSON path but never a value |
| `DASHBOARD_BACKUP_MIRROR_DIR` | optional | unset — no mirror; backups live only in `<dirname of DASHBOARD_DB_PATH>/backups/` | A second directory every daily backup is copied into right after it is written (OPS-17, 2026-11-19): a Time Machine volume, a NAS mount, another disk. Copies are 0600 and never pruned by the server; a failed copy is logged and reported as `lastMirrorError` in `/api/health` and stops nothing. See [backup & restore](../operations/backup-restore.md#scheduling-as-built) | Must be an absolute path — a relative one is a startup error; empty counts as unset. Must differ from the backups directory (a startup error otherwise). The directory is never created: a missing one fails each copy, so an unmounted volume is reported instead of filled on the local disk |
| `DASHBOARD_LOG_LEVEL` | optional | `warn` | Server log level (R11 / OPS-6, 2026-11-08). `warn` logs failures only; `info` adds one line per request, with the token redacted from the URL; `silent` turns the logger off | One of `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`; anything else is a startup error; empty counts as unset |
| `DASHBOARD_MAX_FILE_MIB` | optional | `1024` | Per-file corpus read cap in MiB (R14 / DAT-3, 2026-11-08; the default was 256 until 2026-12-25). A transcript over 256 MiB is read in chunks and its very long strings (pasted images, whole-file tool results) are cut before parsing, which changes no count. A larger file is skipped as `oversize`; an oversize **main** transcript leaves its session ingested from its subagents and marked `partial` (a lower bound). Both the watcher and the cost-analysis view use this one value | Integer in `[1, 4096]`. Reading is synchronous, so a very large live transcript holds up the server for a few seconds each time it changes |
| `DASHBOARD_INSTANCE` | optional | the machine's hostname | The `instance` label stamped on every persisted agent and orchestration edge | Free-form string; unset falls back to `hostname()` |

**What "integer" means in those rows (parsing hardened 2026-09).** Every numeric variable
goes through one helper, `parseDigits`: plain decimal digits (`/^\d+$/`) that also survive
`Number.isSafeInteger`. Anything else is a startup error rather than a coercion, because
`Number()` alone is far too lenient for configuration - it reads whitespace as `0` and
accepts hex, exponent, signed and decimal-point spellings. So `DASHBOARD_PORT=" 80"`,
`0x1F`, `+80`, `4e3` and `80.0` all fail loudly instead of quietly becoming a port.
`DASHBOARD_POLL_INTERVAL_MS` carries one extra bound: it is capped at **2147483647**, Node's
timer ceiling, because a larger `setInterval` delay is silently clamped to 1 ms - a value
meant as "poll once a month" would otherwise spin. `DASHBOARD_WATCHDOG_MINUTES` has no
ceiling beyond the safe-integer range. And `DASHBOARD_DB_PATH=` (set but empty) counts as
**unset**, the same house rule `CLAUDE_PROJECTS_DIR` and `DASHBOARD_WEB_ROOT` follow:
`better-sqlite3` opens `''` as an anonymous temporary database, so the empty value would
discard every row at exit and put the backups under a working-directory-relative path.

There is **no** listen-host variable: the bind is the exported constant
`HOST = '127.0.0.1'` with no configuration path at all.

**Why `DASHBOARD_INSTANCE` matters more than its size suggests.** Every agent and every
edge is written with both a `hostId` (always the OS hostname) and an `instance`. Because
`instance` is never null, the global DAG is queryable *per instance* — which is what lets
one database hold work from more than one logical dashboard on the same machine and still
keep the graphs apart. Left unset it equals the hostname, and the distinction simply
collapses to "this machine", which is the right default for a single-instance install.

*The design-era table follows, kept as the record. Every `(planned)` row in it is now
resolved or withdrawn; see the `As built` column.*

| Option | Required? | Default | What it controls | Source | As built |
|---|---|---|---|---|---|
| `DASHBOARD_TOKEN` | **Mandatory** | none — server **refuses to start** if unset | Bearer token, compared with `timingSafeEqual`, gating every read endpoint, every write endpoint, and the SSE stream | `WP-U0`, `WP-F7`; DESIGN §8 | Holds, plus a **16-character minimum** the design did not state |
| Listen host | **Fixed** | `127.0.0.1` — `0.0.0.0` is never an accepted value, not even behind a flag | The bind address for every listener the server opens (read API, hook-ingest receiver, `/api/stream`) | `WP-U0`, `WP-F7`; DESIGN §8 | Holds — a constant, not a defaulted option |
| Listen port | _(planned — default undecided)_ | _(planned)_ | TCP port the Fastify server listens on, loopback-side only | `WP-U0` (stack itself leaning, unconfirmed per the project `CLAUDE.md`) | Decided: `DASHBOARD_PORT`, default **7341** |
| `~/.claude/projects` path | Fixed conventional location; an override mechanism, if any, is _(planned)_ | the standard Claude Code transcript directory | Ground-truth source of session/agent/token-usage JSONL, read by the `TokenReader`/`TokenSource` port | CD-6 (`concept-analysis-v2.md`); `WP-IN5` | An override **does** exist: `CLAUDE_PROJECTS_DIR` |
| SQLite database path | _(planned — exact path undecided)_ | _(planned)_ | Location of the single WAL-mode SQLite file (+ its `-wal`/`-shm` siblings) | `WP-D2`; [data model](../architecture/data-model.md) | Decided: `DASHBOARD_DB_PATH`, default `data/agenthropic.db` |
| WAL mode / `foreign_keys` | **Fixed**, not a toggle | asserted `ON` on every connection open | Journal mode and FK enforcement pragma-checked at connect time, not merely configured once | `WP-D2`; DESIGN §8 | Holds — both pragmas are set *and* read back on every open, and a mismatch throws rather than warns |
| Backup directory | _(planned)_ | _(planned)_ | Where `WP-F8`'s online-backup artifacts (`agenthropic-<ts>.db`) land | `WP-F8`; [backup & restore](../operations/backup-restore.md) §2 | Derived, not configured: `<dirname(DASHBOARD_DB_PATH)>/backups`. The naming convention shipped as designed |
| Backup retention window | _(planned — no default days fixed)_ | _(planned)_ | How long backup files are kept before the pruning step deletes them | `WP-D10`; [backup & restore](../operations/backup-restore.md) §4 | Decided (D3, 2026-09-08): 30 days behind a floor of 7, as the defaults of `DASHBOARD_RETENTION_BACKUP_DAYS` / `DASHBOARD_RETENTION_BACKUP_KEEP_MIN`. Row-level retention is signed too: `events` at 90 days (`DASHBOARD_RETENTION_EVENTS_DAYS`), `token_usage` never |
| `model_pricing` source | Fixed requirement; seed content/refresh mechanism _(planned)_ | seeded, versioned, dated (`effective_from`, `verified_on`) | Per-token rates keyed by `model` × `service_tier` × `speed` × `inference_geo`, driving every dollar figure shown | `WP-C1`; DESIGN §4; [data model](../architecture/data-model.md) | Table exists and is seeded by migrations 7/11 (five models, cache buckets derived) 18 (`claude-opus-5`, `claude-fable-5-1`, all five buckets explicit, 2026-09-10), 19 (`claude-opus-5-5`, after the 2026-09-26 real-corpus boot refused 27 of 61 sessions on it) 20 (`claude-sonnet-5` re-priced to the official page, fetched 2026-09-26) 24 (`claude-sonnet-5-5`, found unpriced by the 2026-10-28 corpus scan) and 25 (`claude-haiku-5-5`, its ≤100k-prompt tier only; owner decision D1, 2026-10-30), keyed `(model, bucket, effective_from)`. **There is no `verified_on` column**, and the seeded rates are marked as awaiting ratification. There is no refresh mechanism and no configuration for one; since 2026-09-30 the cadence is a pre-tag [HUMAN] re-read of the pricing page plus a real-corpus boot (`RELEASE.md` §6) |
| Alert rules (`alert_rules`) | Operator-configured | none by default | Cost-threshold, stuck-agent, and error trigger conditions | `WP-A2`, `WP-A5`; Phase 5, roadmap | Built (v2.0 core, 2026-10-24): the `rules` array of the `DASHBOARD_ALERTS_CONFIG` file, synced into `alert_rules` at boot; no API (`WP-A8` cut) |
| Webhook targets (`webhook_targets`) | Operator-configured | none by default | Outbound delivery destinations (Telegram today); dialed **only** from this operator-set table, never from an event payload | `WP-A2`, `WP-A4`; [Telegram alerts](telegram.md) | Built: the `targets` array of the same file, synced into `webhook_targets`; Telegram is the only kind, dialed only at the fixed Bot API origin |
| Telegram bot token | **Mandatory when Telegram alerting is enabled** | none — held by reference only | The `@baev_bot_bot` bot token, resolved through `token_ref` (`launchd` env or a `chmod 600` dotfile), never a raw column value | `WP-A3`, `WP-A6`; CD-10 | Built: `tokenRef` is `env:NAME` or `file:/absolute/path` (the file must not be group/world-readable); resolved at boot to prove it works, re-read per send, never stored, logged or sent over SSE |

Every non-fixed row above is either `(planned)` — a shape the design commits to but
without a literal default yet — or `(leaning — unconfirmed)`, tied directly to the
still-open stack decision (the project `CLAUDE.md`: pnpm monorepo, Fastify,
better-sqlite3, React/Vite/D3 are leaning, not confirmed). Nothing in this table is
invented to fill the gap. *(As built: the stack is no longer leaning — pnpm monorepo,
Fastify + TypeBox, better-sqlite3 and React/Vite are what shipped.)*

## How configuration is supplied

`WP-U0`'s Definition-of-Done names a **config loader** explicitly, alongside the
loopback-or-fail bind, the timing-safe token middleware, the same-origin helper, and
TypeBox plugin registration — so a config-loading layer is a fixed part of the server
bootstrap, not a later addition. What is **not** fixed by any source document is the
loader's literal shape: whether it reads only process environment variables, layers a
config file (JSON/YAML/`.env`) underneath the environment, or does both with a defined
precedence. Treat the following as the *designed intent*, marked `(planned)` where the
concrete mechanism is still open:

> **As built:** the loader reads **process environment variables only**. No config file
> of any format is read, so the precedence question below never had to be answered — it
> is not an open decision, it is a path not taken. `launchd`'s
> `EnvironmentVariables` dictionary and a `chmod 600` dotfile that exports variables
> into the process both still work, because both end up as environment variables; but
> the server itself knows nothing about either mechanism. The `token_ref` resolver was
> never built (nothing needs it — see the alerting note above).

- **Environment variables** — the mechanism every security-critical option (the table
  above) is expressed through in every source example, e.g. `DASHBOARD_TOKEN=<token>`
  ([security model](../security/model.md) rule 2). This is fixed for the security-gating
  values; whether *non*-secret options (listen port, DB path, backup directory) also
  read from the environment, from a config file, or from both is `(planned)`.
- **`launchd` env** — the reference operational pattern for running agenthropic
  continuously on its target host (a Mac Mini M4), following `simple10`'s
  `AGENTS_OBSERVE_RUNTIME=local`-under-`launchd` pattern named in DESIGN §7. Secrets
  held this way live in the launch agent's `EnvironmentVariables` dictionary, never in
  a file the server process itself reads and could accidentally echo.
- **A `chmod 600` dotfile** — the alternate secret-holding mechanism `WP-A3` names
  explicitly for the `token_ref` resolver (see below). A static gate rejects any
  secret-holding file with permissions wider than `0600` — this is a build-failing
  check, not a runtime warning.
- **Precedence between environment, launchd env, and a config file** is
  **`(planned)` — not fixed by any source document.** `WP-U0`'s own scope statement
  stops at "config loader" without specifying a resolution order; do not assume any
  particular layering (e.g. "env overrides file") until `WP-U0` actually ships and
  states one.

```
Operator sets values (DASHBOARD_TOKEN, TELEGRAM token_ref, …)
                │
                ▼
   ┌────────────────────────────┐        ┌────────────────────────────────┐
   │  launchd env (preferred)    │  or    │  chmod 600 dotfile              │
   │  EnvironmentVariables dict  │        │  (>0600 → rejected, WP-A3 gate) │
   └──────────────┬───────────────────────────────────┬────────────────────┘
                  │                                    │
                  ▼                                    ▼
              config loader (WP-U0) / token_ref resolver (WP-A3)
                                  │
                                  ▼
              held in server process memory only for the process lifetime
              never written to SQLite · never sent over SSE · never logged
```

## Security-critical options, in depth

### `DASHBOARD_TOKEN` — mandatory, timing-safe, fail-startup-when-unset

Every endpoint the server exposes — read, write, and the SSE stream — sits behind this
token, compared with Node's `crypto.timingSafeEqual`, never a naive `===` string
compare (which leaks timing information about how many leading bytes matched). If the
environment variable is unset, **the server refuses to start** rather than falling back
to "no auth needed" — there is no opt-in/opt-out toggle. This directly corrects
`hoangsonww`'s documented mistake: its `DASHBOARD_TOKEN` is opt-in and becomes a silent
no-op when unset, so a deployment that forgets to set it has *no* auth at all despite
shipping an auth feature (DESIGN §8; [security model](../security/model.md) rule 2).

`WP-F7` builds the `timingSafeEqual` primitive as a unit-tested, initially-failing
contract test; `WP-U0`'s Fastify bootstrap wires it in and is done-when that contract
test turns green, explicitly including "fails startup when token unset." Sample env
file — always a placeholder, never a real value:

```
DASHBOARD_TOKEN=<token>
```

> **As built:** all of this holds, with three additions the design did not state. The
> token must be **at least 16 characters** — a shorter value is rejected at startup with
> an error naming its length, so a one-character "token" is not a valid deployment.
> And the comparison hashes *both* sides to SHA-256 digests before `timingSafeEqual`,
> so differing input lengths leak nothing through timing and cannot trip
> `timingSafeEqual`'s equal-length precondition. And a token with leading or trailing
> whitespace or a control character is refused at startup like a short one: no HTTP
> header can carry such a value, so no request could ever have authenticated. The token
> is held in a closure, never
> persisted, and the request-log serializer strips it from the SSE `?token=` URL before
> any log line is written.

### Listen host — fixed at `127.0.0.1`, never `0.0.0.0`

This is not a default that can be overridden — it is a fixed, loopback-or-fail bind.
`0.0.0.0` is never an accepted value, not behind a flag, not for convenience during
development. Three of the six audited rival dashboards (`simple10`, `cast`,
`claude-code-templates`) bind `0.0.0.0` by default and are LAN- or network-reachable
the moment the process starts regardless of what their auth layer does
([security model](../security/model.md) rule 1; DESIGN §8). `WP-U0` implements the
loopback-or-fail listen call; `WP-F7`'s contract tests assert the process refuses to
start bound to anything else, and the Phase 1 exit gate requires those tests green.

```
ANTI-PATTERN — never a real config value in this codebase, not even as an example:
  HOST=0.0.0.0
```

If you need to reach the dashboard from off the host, that is a tunnel problem, not a
bind-address problem — see [remote access](../security/remote-access.md): SSH
port-forward or Tailscale only, terminating at `127.0.0.1`, never a reverse proxy to a
widened bind.

### `DASHBOARD_ALLOWED_ORIGINS` — exact extra origins for the stream, empty by default

The SSE stream refuses (`403`) any request whose `Origin` header is present and is not
the server's own loopback origin, built from the port the request arrived on. A tunnel
that changes what the browser sees breaks that equality: an SSH forward onto a different
local port (`ssh -L 8080:127.0.0.1:7341` → `Origin: http://127.0.0.1:8080`) or a
`tailscale serve` HTTPS front end (`Origin: https://<tailscale-host>`) gets a `403` on
the stream while every other route works. `DASHBOARD_ALLOWED_ORIGINS` names those
front-end origins, comma-separated, and the check admits exactly them as well — a
verbatim string match, no wildcard, no prefix or case leniency. Unset or empty, the
check is unchanged. Entries are validated at startup: an entry that is not already the
exact origin a browser sends (`https://host.example`, not `https://host.example/` or
`https://Host.example:443`) would silently never match, so it is a startup error instead;
`*` and `null` can never pass. The variable only widens which browser pages may *open*
the stream: the token is still required, and the bind host is still `127.0.0.1`.

Since R18 (2026-11-08) the **hostname** of each entry is also admitted by the Host-header
allowlist. That allowlist answers `421` on every route for any other name except
`127.0.0.1` and `localhost`. A front end that forwards the browser's Host unchanged
(`tailscale serve`, a reverse proxy) therefore needs its entry here for the whole
dashboard, not only for the stream. An SSH forward needs no entry, because it arrives as
`localhost`/`127.0.0.1` on any port.

```
DASHBOARD_ALLOWED_ORIGINS=https://<tailscale-host>
```

### `token_ref` — secrets held by reference, never by value

> **Amended 2026-10-27: this section is now built.** Since 2026-10-24 a target's
> `tokenRef` in the `DASHBOARD_ALERTS_CONFIG` file is `env:NAME` or `file:/absolute/path`;
> a file with any group/other mode bit is refused at boot, the token is re-read per send,
> and it is never stored in SQLite, logged or sent over SSE. See the
> `DASHBOARD_ALERTS_CONFIG` row above and [Telegram alerts](telegram.md). The note below
> is the record from before that date.
>
> **Update — 2026-07 (as built until 2026-10-24): nothing in this section exists.** There is no
> `webhook_targets` table, no `token_ref` column, no resolver, and no permissions gate,
> because there is no outbound secret to hold — Telegram delivery and the whole alerting
> slice are v2.0 material behind KC-5. The invariant below is recorded as a **design
> commitment that binds whoever eventually builds alerting**, not as a mechanism you can
> configure today.

The Telegram bot token (and any future webhook credential) is never stored as a raw
value anywhere the server writes to disk or sends over the wire. `WP-A3` owns a
`token_ref` **resolver**: the `webhook_targets` table stores a reference string, and the
resolver looks up the actual secret at delivery time from one of two operator-controlled
locations — `launchd` environment variables, or a file whose permissions are `chmod
600` and no wider. A static gate rejects any secret-holding dotfile with permissions
looser than `0600` as a build-failing condition, not a review-time reminder. CD-10
states the invariant directly: the token is held "via `token_ref` → launchd env /
chmod-600 (never in SQLite, never to the browser)." See
[Telegram alerts](telegram.md) for the delivery side of this, and
[data model](../architecture/data-model.md)'s `webhook_targets.token_ref` column for
the storage side — that column is a reference string, and no column in the alerting
schema ever holds the actual bot token.

## The ground-truth data source: `~/.claude/projects`

agenthropic's token counts are **ground truth**, read verbatim from
`~/.claude/projects/*.jsonl` — never inferred or estimated. This path is the standard
location Claude Code itself writes session transcripts to, and it is the source the
`TokenReader`/`TokenSource` port (CD-6) and the JSONL tail-follower (`WP-IN5`) read
from. No source document names an environment variable or config key for overriding
this location; whether one exists is `(planned)`. Treat the conventional path as fixed
today and any override mechanism as undecided.

> **As built:** an override exists and is named **`CLAUDE_PROJECTS_DIR`**. Unset (or set
> to the empty string, which is deliberately treated as unset so a stray
> `CLAUDE_PROJECTS_DIR=` cannot resolve to the working directory) means the canonical
> `~/.claude/projects`. Corpus reading is additionally governed by
> `DASHBOARD_INGEST` — set it to `0` or `false` and the watcher never opens the corpus
> at all, which is how the test suite guarantees it cannot touch real transcripts. The
> tail-follow cadence is `DASHBOARD_POLL_INTERVAL_MS` (default 3000, **PROVISIONAL**).

## Storage: SQLite path and WAL mode

The single persisted store is SQLite, and it always runs in **WAL** journaling mode
with `foreign_keys` enforcement — both are pragma-asserted on **every connection open**
by `WP-D2`, not configured once and trusted to stay set. This is a structural
requirement (the ingest side writes continuously while the read side reads concurrently
for live views), not a tuning knob an operator can turn off. The exact filesystem path
the database lives at is `(planned)` — no source document fixes it; see
[data model](../architecture/data-model.md) for the schema this file holds and
[backup & restore](../operations/backup-restore.md) §1 for why WAL specifically.

> **As built:** the path is `DASHBOARD_DB_PATH`, default `data/agenthropic.db`; the
> parent directory is created on open. The pragma discipline is stronger than
> "configured once": both pragmas are set and then **read back**, and a connection that
> does not report WAL journaling or enforced foreign keys throws and refuses to be used.

```sql
-- Asserted on every connection open (WP-D2), not merely configured once:
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
```

## Backup directory and retention

`WP-F8` owns the backup routine (online-backup, safe against a live WAL database) and
its **tested-restore** proof; `WP-D10` owns the retention TTL sweeper and payload
redaction at the ingest boundary. Both the backup directory path and the retention
window (in days) are `(planned)` — no source document fixes either number. What *is*
fixed is the requirement itself: a backup exists, its restore path is actually
exercised (not assumed to work because a file exists), and CD-10 requires retention TTL
and payload redaction live from Phase 1, not deferred as later cleanup. Full detail,
including the tested-restore drill and the reference `launchd` scheduling shape:
[backup & restore](../operations/backup-restore.md).

> **As built:** this section splits three ways.
>
> - **Backup is a scheduled job, not just a function.** `backupDatabase(db, destPath)`
>   uses the online-backup API (safe under a live WAL database) and
>   `restoreDatabase(src, dest)` copies the backup to a staged `<dest>.restoring` file,
>   opens it with the same pragma assertions and **refuses to swap in a database that
>   fails `PRAGMA integrity_check`** — `dest` is left as it was. On top of that,
>   the composition root schedules the job — see below.
> - **Retention runs.** The v1.0 policy was signed on 2026-09-08 (D3) and the runner is
>   chained onto the daily backup job, strictly after a successful write. See below.
> - **Redaction IS live.** It runs at the hook ingest boundary, before the payload is
>   hashed into the idempotency key or written anywhere, and uses key-based plus
>   value-based matching with an allowlist so token *counts* survive the scrub. Its
>   policy implements the recommended resolution of OPEN-3 and is itself pending owner
>   sign-off.

### The daily backup job

The server schedules its own backups. At startup the composition root calls
`scheduleDailyBackups(db, <dirname(DASHBOARD_DB_PATH)>/backups, retention)`, and each
pass writes `agenthropic-<timestamp>.db` into that directory and then — only if that
write succeeded — runs the retention pass described in the next section, which prunes
expired `events` rows and expires old backup files. The backup directory is derived
from the database path; the cadence is compiled in; the windows are settings:

| Setting | Value | Meaning |
|---|---|---|
| `BACKUP_INTERVAL_MS` (constant) | 24 hours | How often a pass fires. |
| `DASHBOARD_RETENTION_BACKUP_DAYS` | 30 (`0` disables) | Backups older than this are eligible for deletion. |
| `DASHBOARD_RETENTION_BACKUP_KEEP_MIN` | 7 | Safety floor: the newest seven always survive, whatever the window says. |

The floor is the part that is not really a policy number: however wrong the window
turns out to be, a retention pass that could leave zero backups would be a data-loss
mechanism rather than a retention one, so the floor cannot be configured below 1 and
wins over the age window.

The reason this exists at all is recorded in the source as review M-20: `events_raw` is
the one table that cannot be re-derived from the corpus, and *a backup capability that
nothing ever runs is not a backup*. The timer is `unref`-ed, so it never keeps a
process alive past server close, and a failed backup logs, skips that cycle's retention
pass and waits for the next tick — the server outliving its backup schedule is the
better failure of the two, and nothing is ever pruned in a cycle whose backup did not
land. An overlapping manual run is skipped rather than allowed to write into the
directory concurrently.

### Retention: the signed v1.0 policy

The retention module (`apps/server/src/retention/`) is implemented, tested and — since
the policy was signed on **2026-09-08 (decision D3)** — wired. `loadConfig` reads three
variables for it:

| Variable | Default | Validation | Purpose |
|---|---|---|---|
| `DASHBOARD_RETENTION_EVENTS_DAYS` | `90` | non-negative integer up to `36500`; `0` disables | Age window for normalized `events` rows. Older rows are pruned by the daily pass. |
| `DASHBOARD_RETENTION_BACKUP_DAYS` | `30` | non-negative integer up to `36500`; `0` disables | Age window for backup files in `<dirname(DASHBOARD_DB_PATH)>/backups`. |
| `DASHBOARD_RETENTION_BACKUP_KEEP_MIN` | `7` | positive integer (never below 1) | Keep-minimum floor for backup files; the floor wins over the age window. |

There is deliberately **no variable for `token_usage`**: those rows are the ground truth
behind every reported dollar and are never pruned in v1.0. The wired policy has no input
for such a window, a test proves it cannot name that table whatever the `events` window
is, and `loadConfig` **refuses to start** if `DASHBOARD_RETENTION_TOKEN_USAGE_DAYS` is
set to anything but the empty string, so a stale value cannot be mistaken for a working
knob. The remaining `DASHBOARD_RETENTION_*` names the module knows
(`_TOKEN_USAGE_ACK_COST_LOSS`, `_BACKUP_DIR`, `_MAX_ROWS_PER_RUN`, `_RAW_EVENTS`) are
read only by the library loader `loadRetentionPolicy`, which the running server does not
call — setting them changes nothing. The backup directory is always derived from
`DASHBOARD_DB_PATH`, the per-run row budget is the module default (10 000), and
`events_raw` is always kept forever.

**How it runs.** `start()` builds the policy with `signedRetentionPolicy`, logs it in
words together with a **dry run** (`retention policy: ...` followed by
`retention dry run (nothing deleted): ...` — counts only; boot never deletes), and hands
the runner to the daily backup timer. Each tick writes the backup first and runs the
retention pass **only if that write succeeded**; the pass logs one `retention: ...` line,
a failure is logged as `retention failed: <message>` and never crashes the server, and
every run that actually deleted rows writes its receipt through the append-only journal
next to the database (`<DASHBOARD_DB_PATH>.retention-journal.jsonl`) inside the delete
transaction. `/api/health` does not report retention state; the log lines are the
signal. The full operational picture, including the log-line grammar:
[backup & restore](../operations/backup-restore.md) §4.

Three properties of the mechanism still hold under the signed policy:

- **`0` is a byte-identical no-op.** Setting both windows to `0` yields `NO_RETENTION`,
  which deletes nothing, ever: the runner short-circuits before opening a transaction,
  reading a row or touching the filesystem, and behaviour is indistinguishable from a
  build without the module.
- **`events_raw` is never a delete target.** It is the append-only substrate, enforced by
  triggers, and the prune issues no DML against it under any policy. `archive-segments` is
  parsed only so the refusal can be *explained* — configuring it is a loud error, not a
  silent no-op, because it would need a migration this lane may not make.
- **Cost-bearing rows cost you an explicit acknowledgement.** Pruning `token_usage`
  permanently lowers every dollar total the dashboard reports for that window, so a
  policy that names it must set `acknowledgeCostLoss` and the prune refuses to run
  without a durable journal receipt. The signed v1.0 policy has no way to set either:
  it never names `token_usage` at all. Six tables are protected outright and can never
  be prune targets:
  `events_raw`, `sessions`, `agents`, `orchestration_edges`, `model_pricing` and
  `schema_version`.

## Cost engine: `model_pricing` source

`WP-C1` owns the versioned `model_pricing` table and its authoritative, dated seed —
DESIGN §4 names it as the table that drives the dollar-cost and delegation-savings
tiles, and CD-4 fixes the versioning columns (`effective_from`, `verified_on`)
literally. The seed itself must be pricing that is genuinely dated and verified, not a
hardcoded snapshot quietly going stale: `WP-C6`'s staleness gate fails CI outright if
the golden fixture corpus contains a model+bucket combination with no matching priced
row — a cost can never silently compute to zero for an unpriced model. The refresh
cadence for keeping this table current after ship is `(planned)`. See
[data model](../architecture/data-model.md) `model_pricing` and
[cost model](../architecture/cost-model.md) for dated-price resolution and
delegation-savings mechanics.

> **As built:** the table exists, seeded by a migration, keyed
> `(model, bucket, effective_from)` so several dated rows can coexist per model+bucket.
> Three corrections to the paragraph above:
>
> - **There is no `verified_on` column.** Only `effective_from` shipped; CD-4's second
>   versioning column was not implemented.
> - **The seeded rates are not ratified.** They are marked PROVISIONAL in the source and
>   must not be quoted as verified pricing.
> - **The refusal is at runtime, not only in CI.** Model ids are matched as **exact
>   byte-strings** from the corpus, with no normalization; a model with no matching row
>   raises `PricingError` and halts the affected computation rather than costing it at
>   `$0`. In the DB-backed rollups the same gap surfaces as `unpricedTokens` — counted
>   and displayed, never folded into the dollar figure. There is still no refresh
>   mechanism and nothing to configure for one.
>
> The one widening that has happened so far was a migration, not a mechanism. A boot over
> the owner's real corpus on 2026-09-09 found 52 of 60 sessions refused at the gate for
> `claude-opus-5` and `claude-fable-5-1`; migration 18 (2026-09-10) ships official
> five-bucket rows for both at the seed's floor, and because the corpus watcher re-reads
> `model_pricing` on every pass, sessions parked for want of a row are re-admitted on the
> next tick without a restart. A boot on 2026-09-18 at schema 18 confirmed it on the same
> machine: all 54 sessions the corpus held that day were admitted, `sessionsExcluded` 0.
> It happened again on 2026-09-26: the corpus had moved to `claude-opus-5-5`, a boot at
> schema 18 refused 27 of 61 sessions, and migration 19 ships that model's five rows. A
> missing row is cured by a row, never by relaxing the gate.
>
> **Amended 2026-09-30 (owner decisions D13(a) and D17(a)).** Both open halves of the
> paragraph above were settled by decision rather than built. `WP-C6`'s CI gate will not
> exist — the fixture corpus is synthetic and uses models the seed deliberately does not
> price, so the check would be red or circular; the gate is the runtime `PricingError`
> halt plus a real-corpus boot. The refresh cadence is **before every tag**: a [HUMAN]
> box in `RELEASE.md` §6 re-reads Anthropic's pricing page and boots the release commit
> against the real corpus — the same boot that caught both outages above. It is a release
> step, not a mechanism, so there is still nothing to configure.

## Alert rules and webhook targets

> **As built — 2026-10-24.** The v2.0 alerting core exists (migration 23 adds
> `webhook_targets`, `alert_rules`, `alert_events` and `webhook_deliveries`), built by
> explicit owner override ahead of KC-5. There is **no operator alerts API** — `WP-A8`/
> `WP-A9` stay cut — so the "create through the API" path below is replaced by a JSON
> file named by `DASHBOARD_ALERTS_CONFIG` and synced into the tables at boot (a rule
> removed from the file is disabled, never deleted, so its history survives). The SSRF
> invariant holds as designed: the only outbound origin is the Telegram Bot API constant
> in the sink, and no URL is ever built from ingested data. Setup steps are in
> [Telegram alerts](telegram.md#set-it-up).

`alert_rules` and `webhook_targets` are entirely **operator-configured** — there is no
default rule and no default target. An operator creates a rule (`cost_threshold`,
`stuck_agent`, or `error`, per `WP-A5`) and a delivery target (Telegram today, per
`WP-A2`) through the authenticated operator alerts API that `WP-A8` builds in Phase 6.
The webhook dispatcher (`WP-A4`) only ever calls a target row from this
operator-configured table — it never constructs a delivery URL from data that arrived
inside an ingested event, closing the SSRF path `disler`'s dispatcher left open
(DESIGN §8; [security model](../security/model.md) rule 6). Configuring the Telegram
relay itself — the bot token's `token_ref`, the rule kinds, and the throttled delivery
behavior — is the dedicated subject of [Telegram alerts](telegram.md), which ships with
Phase 5 per the roadmap, after the read API and dashboard (Phase 4).

## Security defaults

Every default on this page, where one exists at all, resolves toward the more
restrictive option, never the more permissive one:

- **Loopback-only** — the listen host has no configuration surface at all; it is
  `127.0.0.1` or the process does not start.
- **Auth is mandatory** — `DASHBOARD_TOKEN` unset means the process does not start,
  never "auth is off until you set one."
- **Realtime transport is same-origin SSE** — no wildcard CORS, ever; a cross-origin
  `Origin` on `/api/stream` is rejected (CD-5).
- **Secrets are held by reference** — `token_ref` resolves to `launchd` env or a
  `chmod 600` file; a raw secret is never accepted as a config value that gets written
  to SQLite, sent over SSE, or logged.

The full ten-rule catalogue — rule → why → how each is enforced, with the CI gate
backing every one — lives in [the security model](../security/model.md); this page
only restates the subset that is directly configuration-shaped.

## What's decided vs. open

| Aspect | Status | As built |
|---|---|---|
| `DASHBOARD_TOKEN` mandatory, `timingSafeEqual`, fail-startup-when-unset | **Fixed** (DESIGN §8, `WP-U0`, `WP-F7`) | Holds, plus a 16-character minimum |
| Listen host `127.0.0.1`, `0.0.0.0` never accepted | **Fixed** (DESIGN §8, `WP-U0`, `WP-F7`) | Holds — a constant with no configuration path |
| WAL mode + `foreign_keys` asserted on connect | **Fixed** (`WP-D2`, DESIGN §8) | Holds — set *and* read back; a mismatch throws |
| Secret handling via `token_ref` (`launchd` env / `chmod 600`, `>0600` rejected) | **Fixed mechanism** (`WP-A3`, CD-10) | **Not built** — no secret exists to hold; binding only on a future v2.0 alerting build |
| Listen port default | **Planned** — undecided | Decided: `DASHBOARD_PORT`, default 7341 |
| Config loader's env-vs-file precedence | **Planned** — `WP-U0` names a "config loader," format/precedence undecided | **Moot** — environment variables only; no file is read |
| SQLite database path | **Planned** — undecided | Decided: `DASHBOARD_DB_PATH`, default `data/agenthropic.db` |
| Backup directory + retention window (days) | **Planned** — requirement fixed (CD-10, `WP-F8`/`WP-D10`), numbers undecided | Backups run daily into `<dirname(DASHBOARD_DB_PATH)>/backups`. Retention is **signed** (D3, 2026-09-08) and wired after each successful backup: backup files expire at 30 days behind a floor of 7, `events` rows at 90 days, `token_usage` never — `DASHBOARD_RETENTION_BACKUP_DAYS` / `_BACKUP_KEEP_MIN` / `_EVENTS_DAYS` |
| `~/.claude/projects` override mechanism | **Planned** — conventional path assumed fixed, override undecided | Decided: `CLAUDE_PROJECTS_DIR` (plus `DASHBOARD_INGEST` as a master off switch) |
| `model_pricing` seed refresh cadence | **Planned** — versioning columns fixed (CD-4), cadence undecided | Still no cadence and no refresh mechanism; `verified_on` was never added and the seeded rates are PROVISIONAL. Coverage widens by migration only — 18 added `claude-opus-5` and `claude-fable-5-1` on 2026-09-10, 19 added `claude-opus-5-5` and 20 re-priced `claude-sonnet-5` to the official page after 2026-09-26, 24 added `claude-sonnet-5-5` on 2026-10-28, 25 added the `claude-haiku-5-5` base tier on 2026-10-30, 36 added `claude-fable-5-2`, 37 added `claude-opus-5-6` and `claude-sonnet-5-6` and 38 added the `claude-haiku-5-5` long-prompt rates on 2026-12-24 — and that is the one refresh path that exists |
| Stack underneath all of the above (Fastify, better-sqlite3, pnpm monorepo) | **Leaning — unconfirmed** (the project `CLAUDE.md`) | Confirmed and shipped |
| Poll interval / watchdog window | *(not in the design-era table)* | `DASHBOARD_POLL_INTERVAL_MS` = 3000 and `DASHBOARD_WATCHDOG_MINUTES` = 10, both **PROVISIONAL (LABEL-ME)** — chosen, not ratified |
| Instance label | *(not in the design-era table)* | `DASHBOARD_INSTANCE`, defaulting to the machine hostname — the non-null `instance` column that makes the global DAG queryable per instance |

## See also

- [Security model](../security/model.md) — the full ten-rule invariant catalogue this
  page's security defaults are drawn from.
- [Data model](../architecture/data-model.md) — the schema `model_pricing`,
  `webhook_targets.token_ref`, and the WAL-mode store hold.
- [Backup & restore](../operations/backup-restore.md) — the tested-restore drill and
  retention/redaction mechanics behind the backup options above.
- [Telegram alerts](telegram.md) — configuring the alert rules and the Telegram
  delivery target this page only summarizes. *(As built: v2.0 only, KC-5-gated, nothing
  built and nothing to configure.)*
- [Getting started](getting-started.md) — installation and first run. *(As built:
  Phase 1 shipped; the run instructions there are current.)*
- [Roadmap](../guide/roadmap.md) — where each configuration slice lands, phase by
  phase.
