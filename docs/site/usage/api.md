# API reference

> **How to read this page.** The read API and the realtime SSE feed are **built and
> running**; the sections below describe what `apps/server/src` actually serves. The page
> was first written before any code existed, as a design target derived from the design
> basis (docs/ai/DESIGN.md) and the build plan (docs/analysis/development-plan.md), so it
> still carries that older narrative underneath — every design-era table is kept as the
> record, with an `As built` note wherever the shipped system settled a question the
> design left open. Markings such as _(planned)_ and _(leaning — unconfirmed)_ belong to
> that record and no longer describe the current system. The **security invariants were
> binding then and remain binding now.**

> **Update — 2026-07 (as built).** The read API is built. This page was written before any
> code existed, so the "no application code is built yet" framing above and every
> _(planned shape — exact path undecided)_ marking below are out of date. What actually
> ships in `apps/server/src`:
>
> - **Thirty-eight routes, all under `/api/`, all behind the one auth gate** (re-counted
>   2026-12-31). Thirty-seven `GET` (`/api/health`, `/api/stream`, `/api/sessions`,
>   `/api/sessions/:id`, `/api/sessions/:id/tree`, `/api/sessions/:id/events`,
>   `/api/sessions/:id/throughput`, `/api/sessions/:id/tools`,
>   `/api/sessions/:id/cost-analysis`, `/api/cost/summary`,
>   `/api/cost/delegation-savings`, `/api/cost/reconciliation`, `/api/dag/global`,
>   `/api/changes`, since 2026-12-22 `/api/errors`, since 2026-12-24
>   `/api/cost/top-agents`, since 2026-12-26 `/api/cost/delegation-leakage` and
>   `/api/throughput`, since 2026-12-27 `/api/context`, and since 2026-12-29
>   `/api/limits/hits`, `/api/compactions`, `/api/limits/windows`, `/api/now`,
>   `/api/hooks/health`, `/api/hooks/delivery` and `/api/sessions/:id/timeline`, since
>   2026-12-30 `/api/sessions/:id/workflows`, `/api/sessions/:id/git`,
>   `/api/cost/by-dimension` and `/api/tools/latency`, and since 2026-12-31
>   `/api/sessions/:id/durations`, `/api/mcp/problems`, `/api/sessions/:id/prompts`,
>   `/api/tools/denials`, `/api/sessions/:id/messages`, `/api/sessions/:id/lineage` and
>   `/api/peers`) and one `POST`
>   (`/api/hooks/event`, the hook liveness receiver).
>   Note the `/api` prefix — the design-era table below writes the tree route as
>   `GET /sessions/:id/tree`; the real path is `/api/sessions/:id/tree`.
> - **The gate is registered before any route** and authorizes on the *routed* path
>   (`request.routeOptions.url`), not the raw URL, because the router percent-decodes and
>   a raw-prefix check would let `/%61pi/health` through. Loopback bind, timing-safe
>   token compare and the stream's same-origin check are all as designed and binding.
> - **Every route carries TypeBox response schemas with `additionalProperties: false`,**
>   a uniform `{ "error": "…" }` shape on every non-2xx, and capped limit/offset
>   pagination on everything unbounded (`limit` ≤ 200, `offset` ≤ 1000000, `topN` ≤ 50,
>   DAG `limit` ≤ 5000).
> - **There is no write surface beyond the hook receiver.** The alerts CRUD described in
>   [Operator alerts API](#operator-alerts-api-wp-a8-phase-6) below was **cut** — see the
>   note in that section.
> - **The stream carries three typed event types, not generic projection deltas:**
>   `session-ingested`, `agent-status-changed` and `ingest-failed` (the third
>   documented 2026-08, when the SPA gained a listener for it — a quarantined session
>   is now a visible banner, not a silent absence). Resumability is a **bounded replay**
>   since WP-U1 (2026-09-26): a reconnecting `EventSource` sends `Last-Event-ID` and the
>   hub replays the frames it still holds after that id (a 256-frame window per process,
>   `DEFAULT_REPLAY_CAPACITY` in `apps/server/src/realtime/hub.ts`); frames beyond the
>   window or across a restart are lost, and the views also refetch their snapshot on
>   reconnect — see the "Resumability" row and the "Amended 2026-09-26" note in the
>   realtime-feed section below. *(Amended 2026-10-08: until then this said "Resumability
>   is **not** implemented as replay".)*
>   *(Amended 2026-11-19 — ARC-7: frame ids are now `<bootId>-<n>`, with a random boot id per server process. A client resuming with an id from another boot, or a legacy bare number, is replayed the whole buffer, and the dashboard reads the boot change as a server restart, not a gap, and re-reads every open view.)*
>
> The design-era prose and tables are kept below as the record, with `As built` notes
> where the shipped system settled a question the page left open.

This page covers the two things a client of agenthropic ever talks to: a set of
authenticated HTTP **read** endpoints over the projected SQLite state, and one
authenticated **realtime push** endpoint, `/api/stream`, that fans out projection
deltas over server-sent events. The key takeaway: every endpoint — read, write, and the
stream — sits behind the same mandatory, timing-safe `DASHBOARD_TOKEN` gate and the same
loopback-only bind; the realtime transport is **SSE, not WebSocket** (CD-5); and nothing
this API returns is inferred — every token is copied verbatim from
`~/.claude/projects/*.jsonl`, every dollar is that ground-truth token count times a
dated `model_pricing` row, and the subagent tree is served by a query over the
persisted `orchestration_edges` table, never reconstructed from raw events at request
time.

## Transport & auth preamble

Three rules apply uniformly to **every** route below, read or write, and are restated
here rather than per-endpoint because there is no exception anywhere in the design:

1. **Loopback-only.** The Fastify server (`apps/server`, `WP-U0`) binds `127.0.0.1`
   exclusively — a loopback-or-fail listen call, never `0.0.0.0`, not even behind a
   flag. See [security model, rule 1](../security/model.md#1-bind-loopback-only-127001-never-0000).
2. **Mandatory `timingSafeEqual` token, on every route.** `WP-U2` (Read API foundation)
   states its Done-when as "every read route auth-guarded (timing-safe)" — deliberately
   stricter than DESIGN §8's original "no unauthenticated *write* endpoints" wording,
   closing the exact gap `cast`'s unauthenticated GETs left open. `WP-A8` (operator
   alerts CRUD) carries the identical requirement for the write surface: "all write
   endpoints token-guarded, cross-origin rejected." There is no unauthenticated route in
   this design, full stop — see [security model, rules 2 and 5](../security/model.md#2-auth-token-is-mandatory--timingsafeequal-not-a-no-op-when-unset).
   The server refuses to start at all if `DASHBOARD_TOKEN` is unset; it never falls back
   to "no auth needed."
3. **SSE, same-origin, no wildcard CORS — not WebSocket.** CD-5 in
   `docs/analysis/concept-analysis-v2.md` settles the realtime transport as SSE
   ("server→browser-only feed; revisit WebSocket only if bidirectional control is ever
   needed — it is not"). DESIGN §8's older wording still says "WebSocket"; that wording
   is superseded, and this page — like the [security model](../security/model.md#4-same-origin-check-on-the-realtime-channel)
   — follows the later, canonical decision. A cross-origin `Origin` header on the stream
   is rejected outright; the server never emits a wildcard `Access-Control-Allow-Origin`.

```
                    every request, read or write, passes through:

  client ──▶ [ same-origin check ] ──▶ [ timingSafeEqual(DASHBOARD_TOKEN) ] ──▶ route
                (stream only)              (all routes, no exceptions)
                                                    │
                       ┌────────────────────────────┼───────────────────────────┐
                       ▼                             ▼                           ▼
              read endpoints                  /api/stream (SSE)          alerts CRUD
              (WP-U2 … U4)                    (WP-U1)                    (WP-A8, write)
```

*(As built: the diagram's third branch never happened — the alerts CRUD surface was cut.
The only write route is `POST /api/hooks/event`, which crosses the identical gate.)*

There is no route in this design — present or planned — that is reachable without
crossing both checks that apply to it. See the [security model](../security/model.md)
for the full ten-rule catalogue this API sits inside, and
[configuration](configuration.md) for how `DASHBOARD_TOKEN` itself is supplied to the
running server.

**Every route, before either check (R18, 2026-11-08).** A request whose `Host` hostname
is not `127.0.0.1`, `localhost`, or the hostname of a `DASHBOARD_ALLOWED_ORIGINS` entry
gets `421` `{"error":"Unrecognized Host header."}`. This guards against DNS rebinding,
and the check runs before the token gate. Every response, `421` and SSE included,
carries `Content-Security-Policy`, `X-Frame-Options: DENY` and
`Referrer-Policy: no-referrer`. See [security model](../security/model.md) rule 10.

## Liveness and ingest visibility — `GET /api/health`

`/api/health` is auth-gated like everything else — there is no unauthenticated probe
path — and it answers `200` with a payload whose schema declares two required fields and
twenty-three optional ones *(amended 2026-12-26 for `transcriptRetention`, and 2026-11-19: the count had not kept up with the fields added since R11; six until 2026-11-08)*:

| Field | Type | Always present? | Meaning |
|---|---|---|---|
| `status` | `"ok"` or `"replaying"` | yes | The process is serving. `"replaying"` while the startup replay pass has not finished (the server binds first and replays after, so health answers during the replay); `"ok"` from then on. A replaying server is healthy, just not yet current - the SPA shows "replaying the corpus, please wait" rather than an error. *(Amended 2026-10-01: until then `status` was always `"ok"` and only the optional `ingest` field said the replay was running.)* |
| `schemaVersion` | integer | yes | The migration version the open database is at. |
| `ingestSkips` | object of `{ reason: count }` | no | Cumulative count of skip events per skip reason since boot; a file declined again on a later pass counts again, so it is not a count of distinct files. |
| `ingest` | `"replaying"` or `"idle"` | no | `"replaying"` between the loopback bind and the end of the startup replay; `"idle"` after, for the life of the process. A replay that a read error cut short is not over: the scheduled poll finishes it in the same capped passes, and the phase lasts until that sweep drains. If the next poll cannot read the corpus either, the phase ends there, so `"idle"` still does not mean the corpus could be read; the sessions the sweep did not reach are still owed and land through the scheduled poll, in capped passes, once the corpus reads again - under `"ok"`. Whichever way the phase ends, the server logs it (`corpus replay: the scheduled poll finished the sweep ...` or `corpus replay: the corpus still could not be read on the next poll ...`). *(Amended 2026-10-05: a read error used to end the phase at once, and the first good poll then read the whole remainder in one pass under an `"ok"` status. Amended 2026-10-08: the ending was silent until then, and a pass that threw after admitting its chunk counted the chunk as read, so the retry skipped it and it landed only on a later plain pass.)* |
| `lastTickDurationMs` | number | no | Wall-clock duration of the **last completed** corpus pass. |
| `pollBackoffIntervals` | integer | no | Scheduled poll intervals the watcher skips after that pass: `0` when the pass took at most half an interval, otherwise enough that ingest stays idle at least twice as long as the pass ran, capped at `9`. A non-zero value means passes are slow and the poll is stretched to leave the machine and the database free in between; the next pass that runs picks up everything that changed meanwhile. Present exactly when `lastTickDurationMs` is. *(Added 2026-11-19, OPS-16.)* |
| `crossSessionUsageCollisions` | integer | no | Usage messages shared by two sessions (resume/fork replay) since boot: skipped because an earlier-starting session owns them, or taken over from a later-starting one. *(Amended 2026-11-19, DAT-15 — the owner used to be whichever session was ingested first.)* |
| `sessionsExcluded` | integer | no | Sessions whose latest ingest attempt failed — each is either absent from every stored total or present in it only at an older extent than the corpus now holds (a session quarantined after a clean ingest keeps its last good pass), so dollar totals are a lower bound while this is non-zero. `status` stays `"ok"`: the server is surviving correctly, it is just not complete. *(Amended 2026-09-25 (OO): this used to say "counted nowhere".)* |
| `sessionsQuarantined` | integer | no | The subset of excluded sessions that will not be retried until the session's bytes or the pricing table change — the ones that need a human, typically a missing price. |
| `lastTickAt` | ISO 8601 string | no | When the last corpus pass finished. Omitted until one has, and with ingest off. A value much older than the poll interval means the watcher has stopped. *(Added 2026-11-08, R11.)* |
| `corpusTrouble` | `"read-error"`, `"no-corpus-root"` or `"db-unavailable"` | no | The corpus trouble the poll loop is in right now: the corpus or a transcript could not be read, the corpus root does not exist, or the database could not be written (a full disk, an I/O error, a busy or read-only file — ingest pauses and no session is quarantined for it; *added 2026-11-19, OPS-13*). Omitted while the last pass read the corpus cleanly, and with ingest off. `status` stays `"ok"`. *(Added 2026-11-08, R11.)* |
| `lastBackupAt` | ISO 8601 string | no | The newest successful database backup: one this process wrote, or else the newest `agenthropic-*.db` already in the backups directory at boot. Omitted when there is none. *(Added 2026-11-08, R11.)* |
| `lastBackupAgeSeconds` | integer | no | Whole seconds from `lastBackupAt` to this request; present exactly when `lastBackupAt` is, never negative. More than `86400` means the daily backup is not landing. *(Added 2026-11-19, OPS-17.)* |
| `lastBackupError` | string | no | The message of the most recent backup attempt, if that attempt failed. Omitted once a later backup succeeds. *(Added 2026-11-08, R11.)* |
| `lastMirrorAt` | ISO 8601 string | no | The newest backup copy in `DASHBOARD_BACKUP_MIRROR_DIR`: one this process wrote, or else the newest `agenthropic-*.db` already there at boot. Omitted when no mirror is configured or it holds none. *(Added 2026-11-19, OPS-17.)* |
| `lastMirrorError` | string | no | The message of the most recent mirror copy, if that copy failed. Omitted once a later copy succeeds, and when no mirror is configured. *(Added 2026-11-19, OPS-17.)* |
| `dbBytes`, `walBytes` | integer | no | Size of the database file and of its `-wal` file in bytes, read at request time. `walBytes` is `0` when there is no WAL file. *(Added 2026-11-08, R11.)* |
| `hookDeliveries` | `{ stored, duplicate, unauthorized, rejected, failed }` | no | Hook deliveries since boot: `stored` added an `events_raw` row, `duplicate` was a redelivery that added none, `unauthorized` was a `401` (a hook holding a stale or missing token — the one failure the hook itself never shows, because it runs with `\|\| true`), `rejected` any other `4xx`, `failed` a `5xx`. *(Added 2026-11-08, R11.)* |
| `transcriptRetention` | `{ source, days?, recommendedMinDays }` | no | How long Claude Code keeps the transcripts, read once when the server starts; a later change shows after a restart. `source` is `"settings"` (`days` is the `cleanupPeriodDays` found), `"default"` (the setting was not found, so Claude Code's own default applies) or `"unreadable"` (the server log says why). `days` is present only for `"settings"`. Below `recommendedMinDays` (`365`) the dashboard warns. The path of the settings file is never sent. *(Added 2026-12-26, SYS-2.)* |
| `rssBytes` | integer | no | Resident set size of the server process in bytes, read at request time. *(Added 2026-11-19, OPS-20.)* |
| `eventLoopLagP99Ms`, `eventLoopLagMaxMs` | number | no | How late the event loop ran a 20 ms sampling timer, in milliseconds past the 20 ms: the 99th percentile and the worst sample over the last complete 60 s window (the current window until one completes). Omitted until the first sample. *(Added 2026-11-19, OPS-20.)* |
| `sseClients` | integer | no | Open `/api/stream` connections right now. Present together with `rssBytes`. *(Added 2026-11-19, OPS-20.)* |
| `formatDrift` | `{ sessionsCensused, sessionsWithDrift, malformedLinesSkipped, claudeCodeVersions, byClaudeCodeVersion }` | no | The transcript-format census, aggregated at request time over every session's latest parse. `claudeCodeVersions` maps each Claude Code `version` to the number of sessions that carry it. `byClaudeCodeVersion` lists, per version, the record `type`s and `usage` keys outside the known lists (`unknownRecordTypes`, `unknownUsageKeys`) and the non-synthetic assistant records whose usage reads as zero in every bucket (`zeroUsageRecords`) — a sudden rise there means a usage key was renamed and tokens are being read as zero. `malformedLinesSkipped` counts non-JSON lines that ingest skipped instead of quarantining the session; a session with any is a lower bound. Sessions ingested before the upgrade are not counted until they are re-read. A record type added to the known list later is left out for sessions already stored too *(2026-12-25)*. `unpricedUsage` counts, per version, the assistant usage blocks that carry a dimension the pricing table has no rate for: `speed=<value>`, `service_tier=<value>` or `inference_geo=<value>` for a value other than `standard` / `standard` / `global` or `not_available`, and `server_tool_use.<counter>` for a non-zero web search or fetch counter. Those records are priced as standard, so any entry means their dollar figures may be low. *(Added 2026-11-08, R13; `unpricedUsage` added 2026-11-19, DAT-8 / DAT-9.)* |

**An absent field is never a zero, and that distinction is the point of the endpoint.**
Each optional field is backed by a seam the composition root wires in only when ingest is
running. When the seam is absent — a server built without ingest wiring, or one booted
with `DASHBOARD_INGEST=0` — the field is omitted. When the seam is present but has nothing to report yet (no corpus pass has
finished), the field is *also* omitted, because a `lastTickDurationMs` of `0` would read
as "the poll is instantaneous", which is the wrong fact rather than a missing one. The
handler's own comment states the rule: *"No pass yet" and "no seam" both OMIT the field —
never a fake number.* `crossSessionUsageCollisions` is the one case where a present seam
does report a genuine `0`: zero collisions is a measured result, not an absence.

**Why skips are on the health payload at all.** A skipped corpus file freezes that
session's dollar totals — the transcript that would have advanced them was never read.
That consequence is invisible in the dashboard views, so the running total is surfaced
where an operator can see it without log access. Eight reasons exist, and they are the
complete set:

| Skip reason | What it means |
|---|---|
| `oversize` | The file exceeded the per-file read cap and was deliberately not read. |
| `symlink` | The entry is a symlink; the walk never follows one out of the corpus root. |
| `not-regular-file` | Not a regular file (directory, socket, device). |
| `unreadable` | An I/O error (`ENOENT`, `EACCES`, …) on this file. |
| `empty-agent` | A subagent artifact with no usable records. |
| `empty-main` | A main transcript with no usable records. |
| `non-artifact` | A file under a session directory that is not a transcript artifact. |
| `duplicate-session` | The same session id was discovered under two project slugs. |
| `too-deep` | A real directory under `<uuid>/subagents/**` sat past the walk's depth limit (`ReadLimits.maxDepth`, default 4, PROVISIONAL). The walk did not enter it, so nothing beneath it was read. |

**AMENDED 2026-09-23 (J-6).** **Nine** reasons exist, not eight. `too-deep` is the ninth and
is the last row of the table above. The count above was correct when written: the walk used to
return at the depth limit without recording anything, so artifacts beneath a too-deep directory
were dropped with no counter at all - precisely the invisible freeze this section says the
health payload exists to expose. The authority is the `SkipReason` union in
`apps/server/src/corpus/fs-port.ts`; any count in prose is a copy of it. One scope limit worth
stating: only the substrate walk (`walkArtifacts`,
`apps/server/src/corpus/disk-substrate.ts`) records `too-deep`. The change-detection walk in
`apps/server/src/corpus/fingerprint.ts` still stops silently at the same depth, because its
output is a fingerprint, not a skip list.

`duplicate-session` deserves its own note. When one session id appears under two slugs the
tiebreak keeps the **lexicographically smallest slug** — deterministic by construction, so
two runs over the same corpus agree, rather than mtime-based, which would make ingest
racy. The losing copy is **counted here, not dropped silently**: the number is how you
find out the corpus contains a duplicate at all. The rule itself is PROVISIONAL
(LABEL-ME) and awaits ratification.

## The realtime feed — `/api/stream`

`/api/stream` is the one concrete path the sources name explicitly (`WP-U1`,
`RealtimeHub SSE endpoint`). Every other path in this page is a planned shape, not a
literal one — see the [Read endpoints](#read-endpoints) table below. *(As built: every
path is now literal — see the table's "As built" column.)*

> **As built:** `/api/stream` is a hijacked Fastify reply that writes a `retry: <ms>`
> field, any frames replayed for the request's `Last-Event-ID`, a `: connected` comment,
> then live hub frames, with a `: heartbeat` comment every
> 15 s. Heartbeats are SSE **comment** frames and therefore never surface to
> `EventSource` — client liveness is the connection state, not a heartbeat count. Three
> typed frames are emitted: `session-ingested`, `agent-status-changed` and
> `ingest-failed` (update 2026-08: this page previously said two — the third frame was
> already published but undocumented, and the SPA did not listen for it). The frame-type
> list is a single shared constant (`SERVER_EVENT_TYPES` in `packages/shared`) imported
> by both the server bridge and the SPA's SSE client, because `EventSource` silently
> drops a named event with no registered listener. The token may
> be presented as `?token=` here (and only here) because `EventSource` cannot set
> headers; the server's request-log serializer redacts it. The same-origin check runs
> **before** the token check, so a foreign `Origin` gets 403 whether or not it holds a
> valid token. A `HEAD /api/stream` answers `405` with `Allow: GET` (since 2026-10-10):
> the handler hijacks the reply to stream, and a hijacked HEAD, which can carry no body,
> used to hold the connection open until the client gave up.

| Property | Value | Source |
|---|---|---|
| Transport | Server-sent events (SSE) — one long-lived HTTP response, server→browser only | CD-5; security model rule 4 |
| Path | `/api/stream` (fixed) | `WP-U1` Done-when |
| Direction | Server → browser only; no client-to-server control channel over this connection | CD-5 ("revisit WebSocket only if bidirectional control is ever needed — it is not") |
| Auth | Same mandatory `timingSafeEqual(DASHBOARD_TOKEN)` gate as every other route | `WP-U2`, security model rule 2 |
| Origin check | Same-origin only; a cross-origin `Origin` header is rejected; no wildcard CORS | `WP-U1` Done-when: "a cross-origin `Origin` on `/api/stream` is rejected; no wildcard CORS" |
| Resumability | Resumable — the connection can pick back up after a drop | `WP-U1`: "server→browser, same-origin, auth-gated, **resumable**" |
| What it pushes | Deltas from the projection layer (new/changed `sessions`, `agents`, `orchestration_edges`, `token_usage` rows) | `docs/analysis/development-plan.md` §7: "`WP-U1` needs a projection change-notifier that only exists after `WP-IN7`" |

*As built, the last two rows resolved differently:*

| Property | As built |
|---|---|
| Resumability | **Reconnect with bounded replay (since 2026-09-26; until then reconnect only).** The server sends a `retry:` hint and the browser's `EventSource` auto-reconnects, sending the last frame id it saw as `Last-Event-ID`; the hub keeps the last 256 frames and replays those after that id, in order, before live frames resume (and before the `: connected` comment). A header that is neither `<bootId>-<n>` nor a plain decimal id is ignored. Frames older than the window are still **lost**, and the dashboard reports them as a stream gap. Since ARC-7 (2026-11-19) each id is `<bootId>-<n>`: a header from another process (or a legacy bare number) replays the whole buffer instead of the frames after a meaningless number, and the dashboard re-reads every view when the boot id changes. Frames published by the old process before it died are gone with it. The SPA compensates by treating any stream event as a cue to refetch persisted truth, so the displayed state re-converges — but a client that needs a gapless event log must read `GET /api/sessions/:id/events`, not the stream. |
| What it pushes | Three typed frames only — `session-ingested` (a session was persisted; refetch — shaped `{ type, sessionId, projectSlug, agentCount, edgesInserted, usageRowsInserted, costUsd, occurredAt }`, with `projectSlug` and `costUsd` nullable), `agent-status-changed` (one agent moved between status buckets, including into `unknown` via the missing-Stop watchdog — shaped `{ type, sessionId, agentId, status, previousStatus, occurredAt }`, with `previousStatus` nullable), and `ingest-failed` (a session's ingest failed; a typed arm of the closed shared union since 2026-09-09 — until then it rode a generic catch-all arm, now deleted — shaped `{ "type": "ingest-failed", "payload": { sessionId, reason, attempt, willRetry, occurredAt } }` with a sanitized, single-line, path-free reason, `attempt` a 1-based integer and `willRetry` false once the session is quarantined. The `payload` envelope is the documented wire shape and is deliberately kept although the other two frames carry `occurredAt` at the top level: the SPA carries no schema library and narrows this frame by hand, so the bytes are the contract. It narrows the other two frames by hand as well; all three narrowings are pinned to the shared TypeScript types in `apps/web/test/realtime-wire-shape.test.ts` (since 2026-09-26 for `agent-status-changed` and `session-ingested`), so a server-side field change fails the web typecheck instead of failing silently in the browser. The SPA renders it as a dismissible banner on the live board, because a quarantined session never reaches the read API and would otherwise be invisible). **The union is closed (D5):** an unknown `event:` name is not a fourth kind the client should tolerate; the browser's `EventSource` never delivers a named event with no registered listener, so such a frame is never rendered, and because every frame carries the hub's `id:` sequence it still surfaces as a gap at the next frame that is heard, where the live board counts it — dropped and counted, never rendered. Not a generic row-delta feed over `sessions`/`agents`/`orchestration_edges`/`token_usage`. |

**The event-push model.** `/api/stream` is a fan-out off already-committed projection
state, not a raw firehose of `events_raw` — the same "single-writer pipeline, read-only
fan-out" shape the [architecture overview](../architecture/overview.md) describes for
every read path (API, realtime hub, webhook sink alike). Practically, this means a
client never has to reconcile "hook value or JSONL value" itself: by the time a delta
reaches `/api/stream`, the projection has already applied CD-2's per-field precedence
rule once, at projection time — the stream only ever announces the settled result. The
build-plan notes name a sequencing detail worth carrying into any client implementation:
`WP-U1` is built first against an in-memory change-notifier fake (Phase 1) and rewired
to the real projection emitter only once `WP-IN7` (the projection) lands in Phase 3 —
so the wire *shape* of a pushed delta is fixed early, but the events it can actually
carry only become meaningful once Phase 3's projection exists.

**Same-origin rejection, concretely.** A request to `/api/stream` whose `Origin` header
does not match the dashboard's own origin is rejected before the connection is ever
promoted to a stream — this is the same `shared/security` origin-check primitive
`WP-F7` builds and unit-tests, wired into the bootstrap by `WP-U0`, and it is what stops
an unrelated tab you merely have open from silently attaching to your live feed even if
it somehow obtained or guessed the token (security model rule 4). There is no
same-origin exemption for a valid token presented cross-origin — both checks apply.

**Resumability, as a design constraint, not yet a mechanism.** `WP-U1`'s Done-when names
"resumable" as a requirement but the sources do not fix *how* — e.g., a `Last-Event-ID`
replay against `events_raw.seq` (a `readSince()` the design sketch named for `WP-IN2` — *corrected
2026-09-26: never built; `events_raw` has no `seq` column and the port has only `append` and
`readAll`, see [the data model](../architecture/data-model.md)*) is a plausible shape given the schema, but no source states this as
the literal mechanism. Treat resumability as a fixed requirement and its exact protocol
as _(planned)_.

>
> **Amended 2026-09-26 — resumability built.** The note below was the as-built state until
> that date. `RealtimeHub` now keeps a bounded buffer (256 frames by default) and the stream
> route replays every buffered frame after the request's `Last-Event-ID` before joining live
> fan-out, in one synchronous step so nothing is sent twice or skipped. Limits, stated: frames
> older than the buffer are gone; ids restart per process, so a reconnect across a restart
> can still miss frames undetected by id alone (the SPA's refetch on reconnect repairs the
> state); there is still no `events_raw.seq` cursor.
>
> *(Amended 2026-11-19 — ARC-7 closes the restart case: ids are `<bootId>-<n>`, so an id from another process is recognised as such and replays the whole buffer, and the dashboard re-reads every open view when the boot id changes.)*
>
> **As built (until 2026-09-26):** the mechanism chosen was **browser auto-reconnect, not replay**. The
> server emits a `retry:` hint and nothing else; no `Last-Event-ID` is read or honoured,
> and no `events_raw.seq` cursor is exposed on the stream. That is a real gap against
> `WP-U1`'s "resumable" wording and is recorded here rather than papered over: a client
> that drops the connection misses the frames sent in the interim. The SPA's answer is
> to refetch from the read API on reconnect, which restores correct *state* but not the
> missed *event sequence*.

## Read endpoints

Every row below other than `/api/stream` (above) and `GET /sessions/:id/tree` is a
**_(planned shape — exact path undecided)_** — the sources fix the resource, the backing
data, and the owning work package, but not a literal REST path. Do not treat any path
other than those two as decided.

*(The paths are all decided now. The design-era table is kept below; the "As built"
column names the route that actually shipped.)*

| Resource | Purpose | Backing data | Source WP | As built |
|---|---|---|---|---|
| `GET /sessions/:id/tree` | The session-scoped subagent tree (daily Q1/Q3/Q5) | Query over `orchestration_edges`, joined to `agents` | `WP-U3` — fixed path: "`GET /sessions/:id/tree` built from a query over `orchestration_edges` (proven, not reconstruction)" | `GET /api/sessions/:id/tree` — note the `/api` prefix |
| Sessions & agents _(planned shape)_ | List/get sessions and their agents, including per-agent `status` (`working`/`waiting`/`completed`/`error`) | `sessions`, `agents` projection tables | `WP-U3` | `GET /api/sessions?limit&offset&status&q&project&from&to&sort` (returns `{sessions,total,limit,offset}`) and `GET /api/sessions/:id`. The status enumeration gained a **fifth** value, `unknown` — see below |
| Cost & delegation-savings _(planned shape)_ | Per-session/agent dollar cost and the Haiku/Sonnet-routing delegation-savings figure (daily Q2/Q4) | `token_usage` × `model_pricing`, via `CostEngine` (`WP-C3`), delegation-savings via `WP-C5` | `WP-U4` | Split in three: `GET /api/cost/summary?topN&from&to&project` (DB rollup: totals, per-model, per-day, per-project, top sessions, optionally inside a day window and one project), `GET /api/sessions/:id/cost-analysis?topTierModel` (compaction-aware cost + delegation savings, computed from the JSONL substrate) `GET /api/cost/delegation-savings?topTierModel&from&to&project` (the corpus-wide delegation-savings estimate, rebuilt from stored `token_usage` / `agents` rows, optionally inside the summary's scope), `GET /api/cost/delegation-leakage?from&to&project` (subagent usage that ran on its parent's model - see below) and `GET /api/cost/reconciliation` (DAT-10: the advisory pricing drift alarm - see below) |
| Global orchestration DAG _(planned shape)_ | The cross-session, per-instance persisted DAG (the moat view) | Query over `orchestration_edges` across sessions, keyed by `instance`/`host_id` | `WP-U4`; see [the DAG moat](../architecture/dag-moat.md) | `GET /api/dag/global?limit&project&from&to&status&session&q&range` — returns nodes, edges, a `counts` block whose `truncated` flag the client must surface, and the `scope` it was limited to |
| Token usage _(planned shape)_ | Fine-grained ground-truth token buckets (`speed`/`inference_geo`/`service_tier`), including PreCompact baselines | `token_usage` | `WP-U3`/`WP-U4`, backed by `WP-D8` | **No raw-row endpoint.** Token figures are served folded into the session, tree, DAG and cost responses (`totalTokens`, `costUsd`, `unpricedTokens`); there is no route that returns raw `token_usage` rows. *(Amended 2026-12-22: `GET /api/sessions/:id/throughput` serves one session's usage over time, split into four token kinds per agent - see below.)* |
| Events _(planned shape)_ | Read access to normalized `events` (and, where exposed, `events_raw`) for a session/agent | `events`, `events_raw` | Implied by `WP-U2`'s Read API foundation over the projection; no dedicated WP names an events-listing endpoint explicitly | `GET /api/sessions/:id/events?limit&offset` (WP-D5). Serves the normalized `events` table only — `events_raw` is never exposed |

Every route in this table — fixed or planned — is TypeBox-contract-validated and shares
one auth guard implementation: `WP-U2` (Read API foundation) is explicitly "a Fastify
plugin, TypeBox contracts, auth guard, shared DTOs," so no individual route author can
forget to wrap a new endpoint in the gate. *(As built: this held — the gate is a single
`onRequest` hook on the whole app, and the route plugin is registered inside its scope,
so a new route is gated by construction rather than by remembering.)*

### As-built details worth knowing before you call these

- **`GET /api/cost/reconciliation` is advisory, never a cost figure (DAT-10).** It
  prices the token counts of Claude Code's own `cost-state` record with our dated rates
  and compares the result with Claude Code's own dollar figure, per model: `in-band`,
  `drift` (outside the band - a rate in `model_pricing` is probably wrong), `unpriced`
  (no rate row) or `unverifiable` (web-search requests, a cache split larger than its
  total, or Claude Code's own unknown-cost flag). The payload pins `isAdvisory: true`,
  counts every session it could not reconcile under `skipped` (`noValidRecord`,
  `noSpan`, `unreadable`), and samples at most 50 sessions, worst verdict first.
  `ledgerUsd` is what OUR ledger charges the session and is information only - the
  record also counts side calls the JSONL never logs, so the two never have to agree. A
  malformed price table is `422`, like every other cost route. See
  [the cost model](../architecture/cost-model.md#the-pricing-drift-alarm-dat-10-2026-11-19).
- **`GET /api/sessions/:id/events` never conflates "no events" with "no session".** A
  known session with zero hook events is `200` with an empty array; only an unknown
  session id is `404` (or `409` for a session ingest rejected - see below). Rows are oldest-first with `id` as tiebreak and carry a `total`
  so truncation stays visible.
- **Those event rows are hook *liveness* only.** They are not the DAG, they never
  influence `agents` / `orchestration_edges` / `token_usage`, and their **absence means
  nothing** about whether an agent ran — hooks are a best-effort secondary channel and
  JSONL transcripts are ground truth. Only identifiers are projected into `events`,
  never payload content.
- **Event timestamps are receipt time.** The hook envelope carries no event-originated
  timestamp, so every row reports `occurredAtSource: "receipt"` — the DTO says so on
  every row rather than letting a reader assume the time is when the thing happened.
- **`GET /api/sessions/:id/cost-analysis` distinguishes seven different ways to fail, and
  the distinctions are the product** — see [the failure table](#the-seven-answers-of-the-cost-analysis-endpoint)
  below. Corpus paths and offending lines are never echoed to the client.
- **The `agents.status` enumeration is five values:** `working`, `waiting`, `completed`,
  `error`, `unknown`. `unknown` is what the missing-Stop watchdog assigns and is a
  first-class bucket in every rollup, not an error state to be hidden.
- **A `NULL` status is folded into `unknown` by the API.** The status-count queries
  bucket a row whose `agents.status` column is `NULL` together with the explicit
  `unknown` rows, because an absent status *is* unknown and putting it anywhere else —
  or nowhere — would fake certainty the database does not have. The SPA on the other side
  of the wire draws a per-agent `NULL` as its own `· unrecorded` marker, since at the
  level of one named agent "never recorded" and "watchdog gave up" are worth telling
  apart. Both treatments are deliberate; neither invents a value.
- **Pagination caps are contract, not convention:** `limit` default 50 / max 200,
  `offset` max 1000000, `topN` default 5 / max 50, DAG `limit` default 1000 / max 5000.
  Exceeding one is a `400` with the uniform `{ "error": … }` body, not a clamp.
- **Query-string leniency (current behaviour).** Unknown query parameters are silently
  dropped, not rejected — a misspelled `?limt=5` returns the default page with a `200`.
  Numeric parameters are coerced with JavaScript `Number()` semantics before the range
  check, so forms such as `limit=1e1` (10) and `limit=0x10` (16) are accepted; only a
  value that is not a number, not an integer, or out of range is a `400`.
  *(Amended 2026-09-25 (OO).)*

- **A session ingest rejected is a `409`, not a `404`** (since 2026-10-01), on every
  per-session read - `GET /api/sessions/:id`, `/tree`, `/events`, `/throughput`, `/tools`,
  `/timeline`, `/workflows`, `/git`, `/durations`, `/prompts`, `/messages`, `/lineage` and
  `/cost-analysis`, and `GET /api/context?session=` and `GET /api/peers?session=`.
  When the session is not in the database but ingest holds a failure against it, the
  answer is `409` with a machine-readable body:

  ```json
  { "error": "The corpus holds this session, but ingest rejected it ...",
    "code": "quarantined",
    "reason": "no price for model claude-x" }
  ```

  `code` is `"quarantined"` (ingest has stopped retrying; the session is re-read when its
  transcript changes, or at once when the pricing table does) or `"ingest-failing"` (the
  latest attempt failed and the next pass retries it). `reason` is the watcher's
  sanitized, single-line failure reason with errno codes (`EACCES`, `ENOENT`, ...)
  removed - those go to the server log only, never the body, and the body never carries
  an absolute path. A session id that neither the database nor ingest knows stays `404`.
  `409` rather than `422` because the resource exists and its *state* conflicts with
  serving it; `422` is about the request's content, and a `GET` has none. The registry
  behind it is in-memory and fed by the watcher's failure seam, so it is emptied on a
  restart (the startup replay refills it) and cleared per session on a successful
  ingest.

### The seven answers of the cost-analysis endpoint

`GET /api/sessions/:id/cost-analysis` is the only route that reads the JSONL substrate
live rather than the projected tables, so it has more ways to come up empty than any
other — and it answers each one differently, on purpose:

| Status | Body `error` | When |
|---|---|---|
| `503` | `corpus access is not configured` | No corpus provider was wired at all (a DB-only deployment). The server does not guess where transcripts live. |
| `503` | `no corpus root is present on this machine, so nothing can be analysed` | The provider exists but there is no corpus root here. Retryable: the root is re-resolved per call, so a corpus that appears later fixes this without a restart. |
| `503` | `the corpus root exists but could not be read; retry shortly` | The root is there; this process could not read it on this attempt. Also retryable, and deliberately a different sentence from the one above. |
| `404` | `Session not found.` | The corpus was read and this session id is genuinely not in it. |
| `409` | `The corpus holds this session, but ...` | Since 2026-10-01: ingest rejected the session (`code` `quarantined` or `ingest-failing`, plus a path-free `reason`). Shared with the other per-session reads - see above. Decided **before** the corpus is read, so it takes precedence over every row below for a session the database does not hold. *(Amended 2026-10-05: until then the check ran only after the corpus said "not found", which a rejected session - still on disk - never does; the route answered `422`, or analysed a session every other read refused.)* |
| `422` | `Session transcripts could not be parsed.` | A poisoned transcript — a data problem, not a server bug. |
| `422` | `the session transcript holds no analysable records` | The session was found and read, and holds nothing to analyse. |

A seventh shape shares the `422` status: an unpriced model raises `PricingError`, and its
message (model and message ids only, never a path) is returned verbatim. That is the
answer for a session the database holds (one quarantined *after* a clean ingest keeps its
last good pass, and the live read then speaks for itself); a session ingest never
accepted gets the `409` above instead. The route's
declared schema additionally covers `400` for a malformed request and a detail-free `500`
for anything unexpected.

The reason this table is seven rows rather than one is written into the route itself: these
cases used to share a single `404 Session not found.`, which the code comment records as
*"untrue in most cases"*. With no corpus root — or one that cannot be read — nothing in
the process knows whether the session exists, so answering `404` would be stating a fact
the server has not established. The three `503`s say "this server cannot answer right
now" and invite a retry; the `404` says "the answer is no" and means it.

### Response payloads, field by field

The TypeBox schemas in `packages/shared/src/schemas` are the contract — every response
sets `additionalProperties: false`, so a field not listed here cannot appear.
*(Amended 2026-10-08: the honesty fields landed 2026-10-05 and were missing from these
lists.)*

**`GET /api/sessions`** → `{ sessions, total, limit, offset, openCalls, promptCaches }`. Each session summary is
`id`, `title`, `customTitle`, `agentName`, `projectSlug`, `status`, `startedAt`,
`lastActivityAt` (all but `id` nullable; `title` is the session title Claude Code generated, added 2026-12-09, and is a
name rather than an identity — two sessions can share one),
`agentCount`, `totalTokens`, `totalCostUsd`, `unpricedTokens`, and `statusCounts` — an
object carrying **all five** buckets (`working`, `waiting`, `completed`, `error`,
`unknown`) every time, so a bucket at zero is a stated zero rather than a gap the client
has to interpret. `outcomeCauseCounts` (D9) is the same idea for agent outcome causes:
all six buckets (`concurrency_limit`, `user_interrupt`, `permission_failed`,
`dispatch_unavailable`, `terminated_early`, `unclassified`) every time, each counting the
session's agents whose `outcome_cause` holds that value. Agents with a NULL cause are in
none of them — NULL means no outcome was observed, not success — so the buckets need not
sum to `agentCount`. Every summary also carries the two honesty fields
(`SessionHonestyFields` in `packages/shared/src/schemas/cost.ts`): `partial` (`null`, or
`{ reason: "main-transcript-oversize", skippedBytes }` when only the session's subagent
transcripts could be read; `skippedBytes` is nullable) and `usageRecordsDropped` (an
integer: usage records excluded because they had no `message.id`).

`statusSource` and `statusAt` *(added 2026-12-26, both nullable)* say where `status` came from
and when. `statusSource` is `hook`, `sidecar` (the `agent-<hex>.meta.json` file),
`parent-transcript`, `own-transcript` or `watchdog`. `statusAt` is the time of that evidence:
when a hook was received, the timestamp of the transcript record, the agent's last message for
a sidecar, or the last activity before the silence for the watchdog. A `null` source means the
row has not been written since the upgrade that added the columns, so nothing is known about
where its status came from. A source with a `null` time is possible. The SSE
`agent-status-changed` frame does not carry these fields.

*(Added 2026-12-29.)* `customTitle` is the last title a person gave the session in Claude
Code, and `agentName` the last agent name recorded for it. Both are `null` when there is
none. A client that prints one name uses `customTitle`, then `title`, then the id. The other
answers that name a session carry `customTitle` too: `topSessions` of `/api/cost/summary`,
the rows of `/api/changes`, `sessions` of `/api/dag/global`, and `recent` of `/api/errors`
as `sessionCustomTitle`.

*(Added 2026-12-30.)* `credentialKind` says how the session was paid for, and so what its
dollars are: `"subscription_login"`, `"api_key"` or `"not_recorded"`. It is on each session
summary, on `/api/sessions/:id` and its `/tree`, `/workflows` and `/cost-analysis`, on the rows
of `/api/changes`, on `sessions` of `/api/dag/global` and on `entries` of `/api/cost/top-agents`.
Only the dollars of `"api_key"` are a bill; see the cost summary below for the rule.

Two optional query parameters narrow the list *(Amended 2026-11-19, UX-12)*: `status`
(an exact match on the stored session status) and `q` (a case-insensitive substring of
the session id, the project slug, `title`, `customTitle` **or** `agentName`, matched literally, so `%` and `_` are
not wildcards; case is folded for ASCII only). Both are 1–256 characters and combine with AND. `total` then counts the
matching sessions, and `limit`/`offset` page through those.

Three more parameters narrow the list and one orders it *(added 2026-12-26)*. They combine
with `status` and `q` by AND:

- `project` is an exact project slug, 1–256 characters.
- `from` and `to` are UTC calendar days (`YYYY-MM-DD`), both inclusive, and either may be
  left out. The window is over the session's **last activity**, or its start when no
  activity is recorded, so a session that began before `from` and was still active inside
  the window is listed. A session with neither time is outside every window. The refusals
  are those of the cost summary: a day the calendar does not have, or a `from` after `to`,
  is a `400`.
- `sort` is `recent` (the default: latest activity first), `waiting` (sessions with an agent
  whose `openCalls` row has `waitingOnUser: true` first, then latest activity), `tokens` (most total tokens
  first), `agents` (most agents first) or `duration` (longest time from first to last
  record first). Any other value is a `400`. Ties are broken by latest activity, then by
  id. Under `duration`, a session whose start or end is missing or unreadable, or whose
  end is before its start, comes after every session with a duration.

`openCalls` *(added 2026-12-26)* lists what the working agents of the returned sessions are
inside: one row per agent whose stored status is `working` and that has at least one recorded
tool call with no recorded answer, rows with `waitingOnUser` first and then longest open first. A row is `{ sessionId, agentId,
agentType, subagentType, agentDescription, tool, calledAt, openCount, waitingOnUser,
waitingSince }`. `tool` and
`calledAt` describe the agent's **latest** unanswered call and are nullable; `openCount`
counts all of its unanswered calls. An agent in any other status has no row, because an
interrupted agent keeps its unanswered call forever. No tool input or output is stored or
served.

`waitingOnUser` is `true` when **any** of the agent's unanswered calls is an
`AskUserQuestion`, even if a later call is the one in `tool`. `waitingSince` is the time of the
earliest such question; it is `null` when there is none or its time was not recorded. Both are
computed on each read: the stored `status` stays `working`. The question and its options are
not stored or served. A permission prompt is not reported here, because the transcript does
not tell it apart from a tool that is still running.

`promptCaches` *(added 2026-12-30)* says when the prompt cache of each returned live session
(stored status `working` or `waiting`) runs out. A row is `{ sessionId, lastRequestAt, parts,
lifetimeFrom }`. `parts` has one `{ lifetimeSeconds, expiresAt }` per lifetime in use, `300` or
`3600`, shortest first; `expiresAt` is `lastRequestAt` plus the lifetime and can be in the past.
The last request of the main conversation decides; a subagent's requests are not counted. When
that request wrote to the cache, the lifetimes are the ones it wrote and `lifetimeFrom` is
`request`. When it only read the cache, its usage does not name a lifetime, so the one of the
latest earlier write by the same model is used and `lifetimeFrom` is `earlier-write`. A session
has no row when its last request used no cache, when no such write is recorded, or when the
request has no recorded time: no lifetime is assumed. The instants are estimates. A cache write
that was recorded without its lifetime counts as a 5-minute one, as it does for cost.

**`GET /api/sessions/:id`** → the same summary shape plus `edgeCount` and `models`, a
per-model array of `{ model, tokens, costUsd, unpricedTokens }`.

**`GET /api/sessions/:id/tree`** → `{ sessionId, credentialKind, startedAt, lastActivityAt, agents, edges,
agentCount, edgeCount, openCalls, unattributed, partial, usageRecordsDropped }`. `startedAt`
and `lastActivityAt` (nullable) are the session's own, and `openCalls` holds the same rows as
on the session list, for this session *(all three added 2026-12-26)*. Each agent node carries `id`, `sessionId`, `type`, `subagentType`,
`description`, `models`, `status`, `outcomeCause`, `parentAgentId`, `firstSeenAt`,
`lastSeenAt`, `totalTokens`, `costUsd`, `unpricedTokens` — `outcomeCause` (nullable) names
*why* a terminal status was assigned, so a watchdog `unknown` and a hook-reported one are
distinguishable in the payload. `description` (nullable, added 2026-12-09) is the short
label the spawner gave the subagent, stored masked, on one line and at most 120
characters; it is `null` for the main agent and for a spawn whose sidecar carries none.
`models` (array of strings, added 2026-12-09) lists the models the agent's **own usage
rows** name in this session, most tokens first, ties by name; a model that used no tokens
is not listed. It is read from the usage ledger, so it is what ran — never the alias a
spawn requested — and it is `[]` when no usage is attributed to the node. `statusSource` and
`statusAt` mean the same as on a session summary, and `endedAs` (nullable) is the recorded
ending: `completed`, `failed` or `killed` *(all three added 2026-12-26)*. A killed agent has
the status `completed`, so `endedAs` is the only field that tells it from a normal
completion, and `statusCounts.completed` includes it.

`spawn` *(added 2026-12-29)* is how the subagent was started, or `null` for a main agent and
for a subagent with nothing recorded: `{ askedBackground, ranBackground, askedModel,
askedEffort, askedIsolation, isFork, spawnDepth, worktreePath, worktreeBranch,
worktreeRemoved }`. All but the booleans `isFork` and `worktreeRemoved` are nullable. An
`asked…` field is what the call named; `null` there means it named nothing or was not read,
not that a default applied. `askedBackground` and `ranBackground` are separate facts and can
differ, and `askedModel` is not the model that ran (`models` is). `spawnDepth` is the depth
Claude Code recorded; it is not checked against the edges, which alone make the tree. Texts are
stored masked and at most 120 characters. `worktreePath` names a directory of this machine and
can hold the account's name; no other route serves it.

Each edge carries `id`, `sessionId`, `parentAgentId`, `childAgentId`,
`source`, `instance`, `hostId`, `createdAt`. **`unattributed` is always present** —
`{ totalTokens, costUsd, unpricedTokens }` for usage that resolves to no materialized
agent row. It is rendered even when it is all zeros, because the alternative is tokens
that exist in the database and appear nowhere in the tree.

**`GET /api/sessions/:id/throughput`** *(added 2026-12-22)* → `{ sessionId,
bucketSeconds, buckets, agents, peakMinute, peakConcurrency, timed, untimed, partial,
usageRecordsDropped }`. How fast one session consumed tokens over time, per agent - the
shape of a run of parallel agents that runs into per-minute limits. Read from the stored
usage rows only (no transcript is opened); `404` for an unknown session and `409` for one
ingest rejected, like the tree.

- **Four token kinds, never one total.** Every figure is `{ input, cacheWrite, output,
  cacheRead }`: `input` is uncached input, `cacheWrite` is both cache-write buckets
  (`cache_write_5m` + `cache_write_1h`), `output` is generated tokens and `cacheRead` is
  input served from the prompt cache. Cache reads are usually most of a session's tokens
  by a wide margin, so one tokens-per-minute total would be a cache-read curve with
  everything else as rounding. The API does not say how a provider counts each kind
  against its limits; it keeps them apart so a reader can line them up with whatever
  limits apply.
- **`agents`** is the list of series, ordered by first active minute (then id), with the
  unattributed series - usage whose agent is null or names no agent of this session, the
  same bucket as the tree's `unattributed` - last as `agentId: null`. Each carries the
  agent row's `type`, `subagentType` and `description` (for labels) and its timed
  `tokens`. An agent with no timed tokens is not a series.
- **`buckets`** is dense and oldest first: `{ at, agents, cells }`, where `at` is the
  bucket's UTC start, `cells` holds one `{ agent, input, cacheWrite, output, cacheRead }`
  per series with tokens in it (`agent` indexes `agents`), and `agents` counts the
  attributed agents with tokens in the bucket. The unattributed series is never counted
  as an agent.
- **The bucket rule.** Buckets are UTC-aligned windows of `bucketSeconds`: the smallest of
  1, 2, 5, 10, 15, 30, 60, 120, 180, 360 and 720 minutes or 1 day that keeps the series
  at or under 360 buckets (`MAX_THROUGHPUT_BUCKETS`), measured over the first and last
  timed minute with tokens; a session too long for a day-wide bucket gets a whole number
  of days that fits. So a session up to six hours long is served minute by minute.
- **`peakMinute`** is always per UTC minute, whatever the bucket width:
  `{ freshInput, output, cacheRead }`, each `{ at, tokens }` or `null` when no timed
  minute has any. `freshInput` is `input + cacheWrite` - everything that did not come from
  the cache. Ties go to the earliest minute. **`peakConcurrency`** is the minute with the
  most attributed agents consuming tokens, `{ at, agents }`, or `null`.
- **What "agents in a minute" means.** It is read from usage rows: an agent counts in a
  minute when tokens were recorded for it in that minute. An agent waiting on a long tool
  call made no API call and is not counted, so it is an exact count of agents consuming
  and a lower bound on agents alive. With buckets wider than a minute, a bucket's
  `agents` is agents active at some point in it, not necessarily together - the per-minute
  `peakConcurrency` is the figure for "at once".
- **Rows with no timestamp** cannot be placed in time. They are counted in
  `untimed: { rows, tokens }` and appear in no bucket and no peak; `timed` is the sum of
  every cell. A usage row that carries zero tokens (a message's empty buckets) moves
  nothing: it does not extend the span or make an agent count as active.
- **Read cost.** The per-minute grouping of the session's ledger is cached per session
  under the same never-stale key as the DAG's usage cache (`sessions.ingest_seq`, plus
  the ledger's delete counter, `ingest_clock.deletes`); agent labels are read fresh on
  every call. Measured on a synthetic session the size of a large real one (230 agents,
  300,000 usage rows, 359 buckets, 9,395 cells): 1.1-1.3 s of CPU when the ledger has
  changed since the last read, 57 ms from the cache, and a 783 kB payload. These are CPU
  times, because the machine was swapping during the measurement and its wall-clock times
  say nothing about the query; the session tree cost 2.1 s of CPU in the same run.

**`GET /api/throughput`** → `{ from, until, bucketSeconds, buckets, tokens, requests,
peakMinute, untimedUsage, coverage }`.

*(Added 2026-12-26.)* Tokens per minute, requests per minute and agents working at once,
over all sessions, inside one bounded window. It says what was used. It holds no plan limit
and no remaining headroom, because the server has no such figure.

- **Parameters.** `hours` is a whole number from 1 to 168 (seven days), default 24. `until`
  is an ISO-8601 instant with a zone, or a bare UTC date; it defaults to now. Anything else
  is a `400`. The window is `hours` whole hours that end with the UTC minute holding
  `until`, that minute included: `from` is inclusive and the returned `until` is exclusive.
- **`buckets`** covers the whole window, idle stretches included. Each is `{ at, tokens,
  requests, busiest }`. `tokens` keeps `input`, `output`, `cacheRead` and `cacheWrite` apart.
  `busiest` is the highest single minute inside the bucket for each of `freshInput`,
  `output`, `cacheRead`, `requests` and `agents`; the five need not be the same minute.
  `bucketSeconds` follows the window by the same rule as the session route.
- **A request** is one API message with at least one recorded token. Failed attempts carry
  no tokens and are not counted; they are in `/api/errors`.
- **Agents** are counted as on the session route: an agent counts in a minute when tokens
  were recorded for it in that minute. Usage that no agent of its session claims is in the
  tokens and the requests, and is not an agent.
- **`peakMinute`** is always per UTC minute: `freshInput`, `output` and `cacheRead` as
  `{ at, tokens }`, `requests` as `{ at, requests }` and `agents` as `{ at, agents }`, each
  `null` when the window has none. Ties go to the earliest minute.
- **`untimedUsage`** is `true` when the ledger holds usage with no timestamp. Such usage
  belongs to no minute, so it is in no figure, whatever the window. `coverage` counts the
  sessions ingest could not read, as on the cost summary.
- **Read cost.** The rows are read through the index on the usage time, so the work follows
  the window and not the size of the ledger. Nothing is cached. Measured on synthetic data
  (100,000 usage rows and 20,000 requests inside seven days): about 0.1 s of CPU for the
  whole seven days, 0.02 s for one day, and a payload of 57 to 67 kB.

**`GET /api/context`** → `{ sessionId, agentId, from, until, requestCount, agentCount,
largest, agents, requests, settings, untimedUsage, coverage }`.

*(Added 2026-12-27.)* How much context each request carried, per request and per agent,
beside the auto-compact window of its model. **Context is `input + cacheRead + cacheWrite`
of one API message, summed from its stored usage rows**; output is not part of it. It says
what a request carried. It is not what an agent holds now, and it says nothing about the
limits of your plan.

- **Parameters.** Either a period or one session, not both:
  - `hours` is a whole number from 1 to 168, default 24, and `until` an ISO-8601 instant with
    a zone or a bare UTC date, default now. The period is that of `/api/throughput`.
  - `session` (at most 256 characters) reads one session whole; `from` and `until` are then
    `null`. `agent` narrows it to one agent of that session.
  - `limit` is a whole number from 1 to 200, default 50, and caps `agents` and `requests`
    each. For the current context of one session, ask for `limit=1`: `requests[0]` is its
    most recent request.
- **Refusals.** `400` for a value out of range, for `agent` without `session`, and for
  `session` together with `hours` or `until`. `404` for a session the server does not know
  or an agent that is not in it. `409` for a session ingest rejected.
- **A request** is `{ sessionId, agentId, at, model, tokens, context, window }`. `tokens`
  keeps `input`, `cacheRead` and `cacheWrite` apart. `agentId` is `null` when no agent of
  the session claims the usage, and `at` is `null` when the transcript had no timestamp. A
  message with no input-side token is not listed.
- **`agents`**, the most recently active first, each hold `requests` (a count), `latest` and
  `largest`. `requestCount`, `agentCount` and the outer `largest` cover the whole scope, so a
  list that `limit` cut is recognizable.
- **`window`** is `{ tokens, source }`. With `source: "settings"` the number is from Claude
  Code's user settings (`settings.json` in `CLAUDE_CONFIG_DIR`, else `~/.claude`):
  `modelSettings.<model>.autoCompactWindow` first, then `autoCompactWindow`. With
  `"default"` it is Claude Code's documented default, 400,000 tokens for Fable, Sonnet 5 and
  later, Haiku 5.5 and Opus 4.7 and later. `tokens` is `null` when `autoCompactEnabled` is
  `false` (`"settings"`), or when no default is documented for the model (`"default"`).
- **What the window cannot tell.** The file is read once, when the server starts, and never
  written; a later change shows after a restart. The window is that setting, not the one in
  force when an older request was made. The server does not see the
  `CLAUDE_CODE_AUTO_COMPACT_WINDOW` variable, the `--autocompact` flag, project, local or
  managed settings, or a subagent's own window. So a context above its window is possible,
  and is served as it is.
- **`settings`** says whether the file was `read`, `missing` or `unreadable`, and whether it
  leaves auto-compact on. `untimedUsage` and `coverage` are as on `/api/throughput`; a
  session read includes its usage without a timestamp, so there `untimedUsage` is `false`.
- **Read cost.** A period is read through the index on the usage time and a session through
  the index on the session, so neither walks the whole ledger. The work follows the scope,
  not `limit`: a busy seven-day period is the most expensive read, one session a cheap one.
  Nothing is cached.

**`GET /api/limits/hits`** → `{ hitCount, refusalCount, withoutReset, hits, coverage }`.

*(Added 2026-12-29.)* The usage limits that were reached, over everything recorded. **A hit is
one limit, not one refused request**: a limit belongs to the account, so all requests refused
for the same window and reset time, in any session, are one hit.

- **Parameters.** `limit` is a whole number from 1 to 200, default 50, and caps `hits`. A
  value out of range is a `400`. `hitCount` and `refusalCount` always cover everything, so a
  list that `limit` cut is recognizable.
- **A hit** is `{ window, resetsAt, firstAt, lastAt, refusals, sessions, agents, first,
  overage }`, the most recently reached first. `window` is the name Claude Code recorded, such
  as `five_hour` or `seven_day`, or `null`. `firstAt` and `lastAt` are the first and last
  request it refused; `refusals`, `sessions` and `agents` are counts.
- **`first`** is the agent refused first: `{ sessionId, agentId, type, subagentType,
  description }`. The last three are `null` when that agent is not stored.
- **`overage`** is the state of extra usage at the last refusal: `{ status, disabledReason,
  using }`, as recorded. `null` means not recorded, not "no".
- **`withoutReset`** is `{ refusals, lastAt }`: refused requests that recorded no reset time.
  They cannot be assigned to a hit, so they are counted here and in `refusalCount` only.
- **What it cannot tell.** A limit is seen only when it refuses a request, so one that ran out
  while nothing was asked is not here. Nor does it say how close you are to the next one.
- `coverage` is as on `/api/throughput`.

**`GET /api/limits/windows`** → `{ at, windows, snapshot, untimedUsage, coverage }`.

*(Added 2026-12-29.)* The five-hour and the seven-day usage window open at one instant, worked
out from recorded reset times and recorded usage, and the last `/usage` answer.

- **Parameters.** `until` is the instant to work out, default now; `at` repeats it. Only what
  was recorded by then is used. A bad value is a `400`.
- **A window** is `{ window, state, startsAt, resetsAt, anchor, usage }`. `windows` always has
  `five_hour` first and `seven_day` second.
- **`state`** says how sure it is. `observed`: a recorded reset time is still ahead.
  `estimated`: worked out from earlier reset times or from usage alone. `idle`: nothing was
  used since the last five-hour window ended, so none is open. `unknown`: no reset time of the
  seven-day window is recorded. In the last two, `startsAt`, `resetsAt` and `usage` are `null`.
- **`anchor`** is the recorded reset time the window rests on: `{ resetsAt, seenAt, source }`,
  where `source` is `refusal` or `usage_command`, or `null` when there is none.
- **How an estimate is made.** Seven-day windows follow each other without a gap. A five-hour
  window opens with the first request after the last one ended, at that time rounded down to
  ten minutes. The rounding is what recorded reset times show, not a documented rule.
- **`usage`** is `{ tokens: { input, cacheWrite, output, cacheRead }, requests }` from
  `startsAt` to `at`, over everything recorded, API-key sessions included. `untimedUsage` is
  `true` when some usage has no timestamp and so is in no window.
- **`snapshot`** is the last `/usage` answer, `{ at, limits }`, or `null`. A limit is `{ kind,
  group, scopeModel, percent, resetsAt }` as recorded. `percent` was true at `snapshot.at`; it
  is not brought up to date.
- **What it cannot tell.** Work on another computer or on claude.ai can open a five-hour window
  that is not seen here, so an estimate can be hours off. The size of a limit is not recorded,
  so nothing says how much is left.
- `coverage` is as on `/api/throughput`.

**`GET /api/now`** → `{ at, sessions, agents, subagents, today, limits, session, coverage }`.

*(Added 2026-12-29.)* The state of this moment in one answer that is cheap enough to ask for
every few seconds, for a hook or a status line. It reads no usage row except those of the main
agent of the session you name.

- **Parameters.** `session` is optional. An empty or too long value is a `400`.
- **`sessions`, `agents` and `subagents`** are each `{ working, waiting }`, by stored status.
  `agents` counts the main agent of each session too; `subagents` does not.
- **`today`** is `{ day, tokens, costUsd, costBasis, unpricedTokens, sessions }` for the current
  UTC day, the same figures `/api/cost/summary` gives for that day. `costBasis` *(added
  2026-12-30)* is the label of the dollars as text: `API bill`, `API-equivalent`, `payment not
  recorded` or `mixed, not a bill`, and empty when there is no usage today. When `unpricedTokens` is not `0`,
  `costUsd` is a lower bound. Usage without a timestamp belongs to no day and is not here.
- **`limits.lastHit`** is the most recent entry of `/api/limits/hits`, or `null`.
  `lastWithoutResetAt` is the time of the last refusal that named no reset time, or `null`.
- **`session`** is `null` when you named none, else `{ sessionId, stored, status, context }`.
  `context` is the latest request of the session's main agent, in the shape of a request on
  `/api/context`, or `null` before the first one.
- **An unknown session is not an error here.** A session that has just started may not be read
  yet, so the answer is a `200` with `stored: false`, and the other figures still hold.
- `coverage` is as on `/api/throughput`.

**`GET /api/compactions`** → `{ sessionId, from, until, compactionCount, sessionCount,
agentCount, thrashingAgentCount, dropped, duration, rule, sessions, agents, coverage }`.

*(Added 2026-12-29.)* The compactions of one period of every session, or of one whole session,
per session and per agent. A subagent has its own context, so its compactions are its own.

- **Parameters.** `hours` is a whole number from 1 to 168, default 24, and `until` is the end
  of the period, default now. `session` reads one whole session instead and cannot be combined
  with them; `sessionId` is then set and `from` and `until` are `null`. `limit` is a whole
  number from 1 to 200, default 50, and caps `sessions` and `agents` separately. A bad value is
  a `400`, an unknown session a `404`, and a session that could not be ingested a `409`. The
  counts always cover the whole scope, so a list that `limit` cut is recognizable.
- **A session** is `{ sessionId, compactions, agents, thrashingAgents, lastAt, dropped,
  duration }`. **An agent** is `{ sessionId, agentId, type, subagentType, description,
  compactions, thrashing, dropped, duration, latest }`; `type`, `subagentType` and
  `description` are `null` when the agent is not stored. Both lists put thrashing first, then
  the most recent compaction.
- **`dropped`** is `{ tokens, compactions }` and **`duration`** is `{ ms, compactions }`. Here
  `compactions` counts those that recorded the figure. When it is below the number of
  compactions, the sum is a lower bound.
- **`latest`** is the agent's last compaction: `{ at, trigger, tokensBefore, tokensAfter,
  durationMs }`, as recorded. `null` means not recorded.
- **`thrashing`** follows `rule`, `{ requests: 3, inARow: 3 }`: three times in a row, the next
  compaction came within three requests of the one before. The rule is this dashboard's own,
  not one of Claude Code's. In a period only its own compactions count, so a run that began
  before `from` can be missed. A request without a timestamp counts in every gap, which can
  hide a mark but never make one.
- `coverage` is as on `/api/throughput`.

**`GET /api/hooks/health`** → `{ sessionId, project, from, until, runs, succeeded, errors,
cancelled, timedOut, time, asyncRuns, unnamedRuns, groupCount, sessionCount, toolCallCount,
toolCallTime, groups, sessions, toolCalls, coverage }`.

*(Added 2026-12-29.)* How the hooks of Claude Code ran, as the transcripts recorded it: which
failed, with what exit code, and how much time they took. A hook is named by the base name of
its script. No command line, output or message is stored, so none can be served.

- **Parameters.** `hours` is a whole number from 1 to 168, default 24, and `until` is the end
  of the period, default now. `project` narrows the period to one project, by its exact name.
  `session` reads one whole session instead and cannot be combined with the other three;
  `sessionId` is then set and `from` and `until` are `null`. `limit` is a whole number from 1
  to 200, default 50, and caps `groups`, `sessions` and `toolCalls` separately. A bad value is
  a `400`, an unknown session a `404`, and a session that could not be ingested a `409`. The
  counts always cover the whole scope, so a list that `limit` cut is recognizable.
- **The outcomes.** A run is one of `succeeded`, `errors` and `cancelled`. `timedOut` runs are
  among the `cancelled`. The three can add up to less than `runs`, because an asynchronous run
  may record no exit code.
- **`time`** is `{ ms, runs }`, and its `runs` counts those that recorded a duration. The rest
  are left out, not counted as zero. Hooks of parallel agents overlap, so the sum can be more
  than the time anyone waited.
- **A group** is one hook, event and exit code: `{ label, event, isAsync, exitCode, runs,
  succeeded, errors, cancelled, timedOut, time, sessions, lastAt }`, most errors first. `label`
  is `null` when the transcript did not name the hook. `asyncRuns` counts the asynchronous runs,
  which carry neither a name nor a duration and form groups of their own; `unnamedRuns` counts
  the other runs without a name.
- **A session** is `{ sessionId, project, runs, succeeded, errors, cancelled, timedOut, time,
  lastAt }`, most hook time first.
- **A tool call** is `{ toolUseId, sessionId, agentId, toolName, runs, errors, time, lastAt }`,
  most hook time first. Only calls with a recorded hook duration are listed. `toolCallCount`
  and `toolCallTime` cover all of those.
- `coverage` is as on `/api/throughput`.

**`GET /api/hooks/delivery`** → `{ sessionId, project, from, until, runs, asyncRuns, curlRuns,
unnamedRuns, received, receivedWithoutSession, gap, firstReceivedAt, lastReceivedAt, rowCount,
rows, coverage }`.

*(Added 2026-12-29.)* Whether this dashboard's own hooks reach it: the runs in the transcripts
beside the events the receiver stored, for the four hook events the installer subscribes to
(`UserPromptSubmit`, `Stop`, `SubagentStop`, `PreCompact`).

- **Parameters and refusals** are those of `/api/hooks/health`. `limit` caps `rows`.
- **`received` is exact.** It counts the receiver's log, from which nothing is deleted, and not
  the event list of a session, whose old rows expire. So age never makes a gap.
- **`runs` is an upper bound.** A transcript does not say whose hook ran. Counted are all runs
  that can be ours: `asyncRuns` (asynchronous, no script recorded), `curlRuns` (named `curl`,
  the program our hooks run) and `unnamedRuns` (synchronous, without a name). Hooks of other
  tools can be among them.
- **`gap`** is the sum over all rows of `runs` less `received`, never below zero in a row. So
  many of the counted runs left no event; it is not known that they were ours. A gap of zero
  does not prove that every event arrived, because a run can be missing from a transcript.
- **A row** is one session and event: `{ sessionId, project, event, runs, received, gap,
  lastAt }`, largest gap first. `rowCount` counts all rows, listed or not.
- `receivedWithoutSession` is the part of `received` that named no session and is in no row. It
  is `null` for one session or project. `firstReceivedAt` and `lastReceivedAt` are the ends of
  the whole log, whatever the scope, and `null` when it holds no such event.
- Both sides use the same period. A run at its edge can have its event just outside it.
- `coverage` is as on `/api/throughput`.
- The log is scanned whole on each read. Do not poll this route.

**`GET /api/tools/latency`** → `{ project, from, until, calls, timed, withoutResult, untimed,
undated, toolCount, tools, slowest, coverage }`.

*(Added 2026-12-30.)* How long the tool calls made in one period took, per tool, and the slowest
of them. Names and times only: no input or output of a tool is stored.

- **Parameters.** `hours` is a whole number from 1 to 168, default 24, and `until` is the end of
  the period, default now. `project` narrows it to one project, by its exact name; an unknown one
  has no calls. `limit` is a whole number from 1 to 200, default 50, and caps `tools` and
  `slowest` separately. A bad value is a `400`. The counts always cover the whole scope.
- **The time** runs from the call to its result, in milliseconds. It includes the wait for a
  permission. A tool started in the background answers at once, so its time is the launch.
- **What is timed.** `calls` is the sum of `timed`, `withoutResult` (no result is recorded) and
  `untimed` (there is a result, but its time is missing or earlier than the call). Only `timed`
  calls have a time; the others are never timed as zero.
- **`undated`** counts calls without a start time, in sessions active in the period. No period
  can hold them, so they are in no other figure.
- **A tool** is `{ toolName, calls, timed, withoutResult, untimed, p50Ms, p95Ms, longestMs }`,
  most calls first. The three times are `null` when no call was timed. `toolCount` counts all
  tools, listed or not.
- **The percentile rule** is the nearest rank: with the `n` times of a tool in ascending order,
  p95 is the one at position `ceil(0.95 × n)`, counted from 1. It is never an average of two.
- **A slow call** is `{ toolUseId, toolName, sessionId, project, agentId, calledAt, durationMs }`,
  longest first. `agentId` equals `sessionId` for the main agent.
- `coverage` is as on `/api/throughput`.
- Without `project` all stored calls are scanned on each read. Do not poll this route.

**`GET /api/mcp/problems`** → `{ from, until, sessionCount, times, serverCount, servers,
coverage }`.

*(Added 2026-12-31.)* The MCP servers that sessions recorded as pending or failed in one period.
Names, states and error codes only: the text of an error is not stored.

- **Parameters.** `hours` is a whole number from 1 to 168, default 24, and `until` is the end of
  the period, default now. `limit` is a whole number from 1 to 200, default 50, and caps
  `servers`. A bad value is a `400`. The three counts always cover the whole period.
- **Only problems are recorded.** A server that is not in the answer has no recorded problem in
  the period. That does not say it was healthy, or used. A server waiting for a login is
  not counted as failed.
- **A server** is `{ server, sessions, pendingSessions, failedSessions, pendingTimes, failedTimes,
  lastErrorCode, lastAt, lastSessionId }`, most sessions first. `server` is `null` when the record
  gave no name; all of those are one row. `serverCount` counts all rows, listed or not.
- **Compare servers by `sessions`.** A session can be both pending and failed, so the two session
  counts can add up to more. The times count records, not connection attempts: Claude
  Code names a server that stays down again and again. `times` is the sum over all servers.
- **`lastErrorCode`** is the code of the last failure. It is `null` when that failure had no code,
  and when the server was only pending. `lastAt` and `lastSessionId` are of the last record of
  either state.
- `coverage` is as on `/api/throughput`.

**`GET /api/tools/denials`** → `{ from, until, refused, rule, hook, user, autoMode,
autoModeUnavailable, other, interrupted, cancelled, sessionCount, sessionsNotRecorded, toolCount,
tools, latest, coverage }`.

*(Added 2026-12-31.)* The tool calls that were refused in one period, by who refused them and by
tool. The reason for a refusal is not stored, and neither is the input of the call.

- **Parameters.** `hours` is a whole number from 1 to 168, default 24, and `until` is the end of
  the period, default now. `limit` is a whole number from 1 to 200, default 50, and caps `tools`
  and `latest` separately. A bad value is a `400`. The counts always cover the whole period.
- **`refused`** is the sum of six counts. `rule` is a permission rule, also when the record does
  not say who decided. `hook` is a permission rule decided by a hook, and is not in `rule`. `user`
  is a person. `autoMode` is auto mode. `autoModeUnavailable` means that auto mode could not check the
  call. `other` is a kind of refusal that this version does not know.
- **`interrupted` and `cancelled` are not refusals.** The call did not run, but nobody refused it.
  They are not part of `refused` or `sessionCount`, and not listed in `latest`.
- **A tool** in `tools` is `{ toolName }` with the same nine counts, most refused calls first.
  `toolName` is `null` when the call itself is not stored or has no name; all of those are one row.
  `toolCount` counts all rows, listed or not.
- **`latest`** lists refused calls, latest first, as `{ uuid, refusedAt, by, toolName, sessionId,
  agentId }`. `by` is the name of one of the six counts. `agentId` equals `sessionId` for
  the main agent.
- **`sessionsNotRecorded`** counts the sessions active in the period that were not read since
  refusals are stored. Their refusals are unknown, not zero.
- `coverage` is as on `/api/throughput`.

**`GET /api/peers`** → `{ sessionId, from, until, messages, pairCount, pairs, unplaced,
sessionsNotRecorded, coverage? }`.

*(Added 2026-12-31.)* Which sessions sent messages to each other, in one period or for one session.
Messages between agents of one session are on `/api/sessions/:id/messages`, not here. A message is
not an edge of the agent tree, and its text and address are not stored.

- **Parameters.** `hours` is a whole number from 1 to 168, default 24, and `until` is the end of
  the period, default now. Or `session`, an id: that session is read whole, and `from` and `until`
  are `null`. `session` together with `hours` or `until` is a `400`. `limit` is a whole number from
  1 to 200, default 50, and caps `pairs`; `messages` and `pairCount` always cover everything. With
  `session`, the refusals are those of the session tree.
- **What one message is.** A message can be stored twice, where it was sent and where it arrived.
  The two are one message only when they carry the same key. It counts at the time it was sent, or
  at the time it arrived when no send is stored. Nothing is matched by a name or a time.
- **A pair** is `{ session, peer, peerName, sent, received, notDelivered, lastAt }`, most messages
  first. `sent` went from `session` to the peer and `received` came back. In a period, two stored
  sessions are one pair, and `session` is the one with the lower id. With `session=`, it is always
  the session asked for. `notDelivered` counts the messages of both directions whose send was
  answered with a failure.
- **`session` and `peer`** are `{ sessionId, project, title, customTitle }`.
- **`peer: null` is an unknown session**: the record says that the other end is a session, but that
  session is not in the database. `peerName` is then the name the sender was recorded with, or
  `null`. All unknown sessions with the same name, or with none, share one pair, so `pairCount` can
  be lower than the number of sessions.
- **`unplaced`** is `{ sent, received }`: messages with one stored end and no record of what the
  other end was. It may have been an agent of the same session, so they are in no pair and not in
  `messages`.
- **`sessionsNotRecorded`** counts the sessions of the scope that were last read by a version that
  did not record messages. Their messages are unknown, not zero.
- `coverage` is as on `/api/throughput`.

**`GET /api/sessions/:id/tools`** → `{ sessionId, totals, toolCount, agents, coverage }`.

*(Added 2026-12-23.)* Which tools each agent of the session called, how often, and how the
calls ended. Counters only: no input, output, command, file path, error text or call id is
stored, so none can be served. The refusals are those of the session tree: `404` for a
session the server does not know, `409` for one ingest refused.

- **`agents`** is one entry per agent with at least one recorded call: `{ agentId,
  agentType, subagentType, agentDescription, totals, tools }`. The main agent comes first
  (its id is the session id), then subagents by their first call. **`tools`** lists
  `{ tool, …counters }`, most calls first. `tool` is the name as the transcript wrote it
  (`mcp__<server>__<tool>` for an MCP tool); `null` groups the calls whose name could not
  be stored as written, and comes last.
- **A call** is one `tool_use` block, counted once under the agent whose transcript holds
  it, however often the transcript repeats it.
- **The counters** are the same eight on a tool, an agent's `totals` and the session's
  `totals`. A missing flag is not `false`, so each outcome comes with what is needed to
  read it:

  | Field | Counts |
  |---|---|
  | `calls` | Distinct calls |
  | `noResult` | Calls nothing answers: still running, or the session ended mid-call. Not a failure |
  | `errors` | Answered calls flagged `is_error: true` |
  | `errorFlagMissing` | Answered calls with no `is_error` flag: neither an error nor a success |
  | `interrupted` | Answered calls whose result detail said `interrupted: true` |
  | `interruptFlagRecorded` | Answered calls whose detail carried that flag, true or false |
  | `timedOut` | Answered calls whose detail recorded a timeout |
  | `detailMissing` | Answered calls with no detail of their own, so a timeout or an interrupt would not show |

- **A timeout is not an error here.** Claude Code records the two separately, and a call
  that timed out is usually not flagged as an error, so `errors` does not include it.
- **`toolCount`** is the number of distinct names over the session; the unnamed group is
  not one. **`coverage`** is `{ partial, unnamedCalls, latestIngestFailed? }`: why the
  session was read only in part (then the main agent's calls are missing), the size of the
  unnamed group, and whether the latest ingest failed, so the counts are from an earlier
  read.

**`GET /api/sessions/:id/timeline?before`** → `{ sessionId, window, lanes, marks, coverage }`.

*(Added 2026-12-29.)* The tool calls of one session in time, one lane per agent, with the
moments that can explain a gap. No input, output, question text or call id is served. The
refusals are those of the session tree, and a bad `before` is a `400`.

- **`window`** is `{ from, before }`. A page holds the newest calls that began before
  `before`, up to 2000, or a few more when calls share an instant, because an instant is
  never split. Without `before` it is the newest page. `from` is the start of the page and
  the `before` to send for the older one; `null` means nothing older is stored.
- **`lanes`** is one entry per agent with a call or a mark on the page: `{ agentId, agentType,
  subagentType, agentDescription, calls }`. The main agent comes first (its id is the session
  id), then agents by their first call or mark.
- **A call** is `{ tool, calledAt, resultAt, resultRecorded, isError }`, oldest first. The time
  from `calledAt` to `resultAt` includes any wait for a permission. For work sent to the
  background, the result is the answer to the launch, not the end of the work. `resultAt` is
  `null` when there is no result or it carried no readable time, `isError` is `null` when no
  flag was recorded, and `resultRecorded: false` is not a failure.
- **`marks`** is `{ kind, agentId, at }`, oldest first, at most the newest 500 of the page.
  `compaction`: the agent's context was compacted. `limit`: a usage limit refused a request of
  the agent. `question`: a working agent asked the user something and no answer is stored.
- **`coverage`** is `{ partial, sessionCalls, undatedCalls, calls, marks, latestIngestFailed? }`.
  `sessionCalls` counts every stored call of the session, and `undatedCalls` those with no
  readable time, which are on no page. `calls` and `marks` count this page, including marks
  the cap left out. The other two are as on `/tools`.

**`GET /api/sessions/:id/workflows`** → `{ sessionId, credentialKind, runs, coverage }`.

*(Added 2026-12-30.)* The workflow runs of one session, each with its phases and their agents.
`runs` is empty for a session that ran no workflow. A run's name, status and duration are not
stored, so no field carries them, and no result text is stored. The refusals are those of the
session tree.

- **A run** is `{ runId, journalRecorded, phases }`, in the order of the first activity of its
  agents. `journalRecorded: false` means that the run's journal was not found: its agents are
  known from their transcripts, but no phase, label or result is.
- **A phase** is `{ phase, usage, agents }`, in the order of its first agent. `phase: null`
  holds the agents with no phase stored and comes last. `usage` is `{ tokens, costUsd,
  unpricedTokens }`, what those agents used in this session. An agent named by two runs counts
  in both, so do not add the runs up.
- **An agent** is `{ agentId, inTree, label, resultRecorded, agentType, subagentType,
  agentDescription, firstSeenAt, lastSeenAt }`. `inTree: false` is an agent that the journal
  names and that left no transcript in this session; the fields after `resultRecorded` are then
  `null`. `resultRecorded: false` is not a failure, and `null` means that the journal does not
  name the agent.
- **`coverage`** is `{ latestIngestFailed? }`, as on `/tools`.

**`GET /api/sessions/:id/git`** → `{ sessionId, pullRequests, operations, coverage }`.

*(Added 2026-12-30.)* The pull requests linked to one session and the git operations recorded in
it. Both lists are empty for a session with neither. They come from different records and can
name the same pull request, so do not add them up. The server never contacts the host of a
repository. The refusals are those of the session tree.

- **A pull request** is `{ repository, number, linkedAt }`, last linked first, at most 200.
  `repository` is `owner/name`; the address and the host are not stored. `linkedAt` is when
  Claude Code first linked it to the session, not when it was opened, and is `null` when no
  readable time was recorded.
- **An operation** is `{ kind, action, occurredAt, branch, pullRequest, agentId, agentType,
  subagentType, agentDescription }`, newest first, at most 500. `kind` is `branch`, `commit`,
  `push` or `pr`; `action` is the word of the record, or `null`. `pullRequest` is
  `{ number, repository }` or `null`, and its `repository` can be `null`. `branch` can be a
  remote ref. One tool result can report two operations, such as a commit and a push.
- **A `null`** means that the record did not say, or that the value looked like a credential and
  was not stored. No commit id, commit message or command is stored, so no field carries one.
- **`coverage`** is `{ partial, pullRequests, operations, latestIngestFailed? }`. `pullRequests`
  and `operations` (`{ branch, commit, push, pr }`) count everything stored, including what the
  caps left out. The other two are as on `/tools`. An operation is stored only when a tool
  result reported it, so an empty list does not mean that no git command ran.

**`GET /api/sessions/:id/durations`** → `{ sessionId, wallMs, modelMs, retriesMs, toolsMs, thinking,
hooks, compactions, coverage }`.

*(Added 2026-12-31.)* The wall clock of one session and the parts of its work that carry a
recorded duration, in milliseconds. This is not a breakdown: every part is summed over agents
that can run side by side, and some parts lie inside others, so they can exceed the wall clock.
Do not add them up. There is no field for what is left of the wall clock, because it is not
recorded and cannot be worked out from parts that overlap. The refusals are those of the session
tree.

- **A `null` time is "not recorded"**, never 0. A recorded 0 is served as 0.
- **`wallMs`, `modelMs`, `retriesMs` and `toolsMs`** come from the last cost record of the main
  transcript and end there. `wallMs` includes waiting for the user. `modelMs` includes failed
  attempts and the pauses before retries; `retriesMs` is that part of it, the difference between
  the model time with and without retries. The totals are running ones, and in a few transcripts
  they drop back on the way. The last record then can cover only part of the session.
- **`thinking`, `hooks` and `compactions`** are `{ ms, timed, recorded }`, summed over every
  transcript that was read. `recorded` counts the records and `timed` those with a duration, so
  `ms` covers only `timed` of them. Thinking is part of the model time and is counted once per
  answer of the model. A hook that ran in the background records no duration.
- **`coverage`** is `{ readForDurations, partial, latestIngestFailed? }`. `readForDurations: false`
  means that the session was not read again since these durations are stored, so a `null` can
  still be in the transcript. The other two are as on `/tools`.

**`GET /api/sessions/:id/prompts`** → `{ sessionId, credentialKind, total, notRecorded, notListed,
prompts, coverage }`.

*(Added 2026-12-31.)* What each prompt of one session spent. The refusals are those of the
session tree.

- **Figures.** `total`, `notRecorded`, `notListed` and every prompt carry `{ tokens, costUsd,
  unpricedTokens, messages, agents, models }`. `costUsd` covers the priced tokens only.
  `messages` counts the answers of a model, each once; tool calls are not counted, because their
  records do not name a prompt. `agents` counts the distinct agents with usage, the main agent
  included. A model is `{ model, tokens, unpricedTokens }`, most tokens first.
- **The parts add up.** The tokens, dollars, unpriced tokens and messages of `prompts`,
  `notListed` and `notRecorded` add up to `total`, which is the session's own total. `agents` and
  `models` do not, because several prompts can reach the same ones.
- **A prompt** adds `{ number, submittedAt, origin }`, newest first, at most 500. `number` is its
  place in the session by time, from 1. `origin` is `human`, `peer`, `task-notification`,
  `coordinator`, `auto-continuation`, `unclassified`, `other`, or `null` when the records do not
  say. Neither the text nor the record id is served.
- **`notListed`** is the older prompts together when there are more than 500.
  **`notRecorded`** is usage whose records name no prompt that is stored for this session.
- **`coverage`** is `{ partial, usageRecordsDropped, recorded, prompts, latestIngestFailed? }`.
  `prompts` counts every stored prompt. `recorded: false` means that the session was last read by a
  version that did not record prompts, so `prompts: 0` is then not a count.

**`GET /api/sessions/:id/messages`** → `{ sessionId, recorded, pairs, coverage }`.

*(Added 2026-12-31.)* Who messaged whom in one session. This is not the agent tree: which agent
started which is `parentAgentId` of `/tree`, and no message adds an agent or changes a parent.
A message is counted once, where it was sent. No message text and no address is stored, so no
field carries one. The refusals are those of the session tree.

- **`recorded: false`** means that the session was last read by a version that did not record
  messages. Its empty `pairs` then means "not recorded", not "none".
- **A pair** is `{ sender, recipient, messages, handbacks, delivered, notDelivered, firstAt,
  lastAt }`: every message one agent sent to one recipient. The pairs with the most messages come
  first, at most 200. `handbacks` is the part of `messages` that gave a subagent's result to its
  parent. `delivered` and `notDelivered` are what the tool results said; the rest of `messages`
  has no such statement, which is not a failure.
- **`sender`** is `{ agentId, agentType, subagentType, agentDescription }`. The labels are `null`
  when the session has no such agent stored.
- **`recipient`** has the same fields, and `kind` and `names`. `kind` is `agent` (its id is
  known), `name` (only a name was recorded), `session` (another session, without a name, because
  addresses are not stored), `parent` (the parent of the sender is not stored) or `null` (not
  recorded). `agentId` is `null` for every kind but `agent`. `names` lists the names that the
  sender used for it.
- **`coverage`** is `{ partial, pairs, messages, arrivals, latestIngestFailed? }`. `pairs` and
  `messages` count everything stored, including what the cap left out; `messages` is a sum over
  all agents of the session. `arrivals` is `{ matched, unmatched, unkeyed }`, the messages that
  agents of this session received: the send is in this session too, is not in this session, or
  cannot be told. They are never added to `messages`. The other two are as on `/tools`.

**`GET /api/sessions/:id/lineage`** → `{ sessionId, resumed, compacted, sources, derived,
coverage }`.

*(Added 2026-12-31.)* What the records say about where one session came from. The refusals are
those of the session tree.

- **`resumed` and `compacted`** are facts about the session itself, which keeps its id. The record
  gives neither a time nor a count. `false` means "not recorded": many compactions leave no such
  record, so `compacted: false` does not mean that the session was never compacted.
- **`sources`** are the other sessions this one names, and **`derived`** the sessions that name
  this one, one step in each direction, newest first, at most 200 each. A link is `{ sessionId,
  relation, startedAt, known }`. `relation` is `subprocess` or `other` (a word this version does
  not know). `startedAt` can be `null`; in `sources` it is what the record says, in `derived` the
  start of the stored session. `known: false` means that the session is not in the database.
- **A fork is not recorded**, so no link says "forked from", and nothing is inferred from names,
  times or directories.
- **`coverage`** is `{ partial, recorded, sources, derived, latestIngestFailed? }`. The two counts
  are of all links, listed or not. `recorded: false` means that the session was last read by a
  version that did not record its sources; `derived` does not depend on it.

**`GET /api/sessions/:id/events`** → `{ sessionId, events, total, limit, offset }`, each
event `{ id, rawEventId, agentId, eventType, occurredAt, occurredAtSource }`.
`occurredAtSource` is a union with exactly one member today, `"receipt"`. A one-member
union looks redundant and is not: the hook envelope carries no event-originated
timestamp, so every row's time is when the *server received* it, and the field says so on
every row instead of letting a reader assume it is when the thing happened. If a true
event time is ever wired, the union widens and old rows stay honestly labelled.

**`GET /api/cost/summary?topN&branchN&from&to&project`** → `{ scope, totals, perModel,
perDay, perProject, topSessions, sessionCount, hasMore, branches, perCredential, partialSessions,
usageRecordsDropped, sessionsWithMalformedLines, malformedLinesSkipped, coverage? }`.

*(Added 2026-12-19.)* The summary can be asked for a **scope**: a window of days and one
project. All three parameters are optional, and with none of them the answer is the
whole corpus, as it always was.

| Parameter | Meaning |
|---|---|
| `from` | First day of the window, `YYYY-MM-DD`, inclusive. Absent: no lower bound. |
| `to` | Last day of the window, `YYYY-MM-DD`, inclusive. Absent: no upper bound. |
| `project` | An exact project slug, matched literally: no prefix, no pattern, no case folding. Absent: every project. |

A day here is a **UTC calendar day**, the same day basis as `perDay`. A day the calendar
does not have (`2026-02-30`), a day not spelled `YYYY-MM-DD`, an empty `project`, and a
`from` later than `to` are each a `400`; an inverted window is refused instead of being
answered as empty. A `project` that no session has is not an error: it is answered with
zeros.

What the scope narrows, and what it does not:

| Field | Day window | Project |
|---|---|---|
| `totals`, `perModel`, `perDay`, `topSessions`, `sessionCount`, `hasMore` | narrowed | narrowed |
| `perProject` | narrowed | **not narrowed** |
| `branches`, `perCredential` | narrowed | narrowed |
| `partialSessions`, `usageRecordsDropped`, `sessionsWithMalformedLines`, `malformedLinesSkipped` | **not narrowed** | narrowed |
| `coverage` | **not narrowed** | **not narrowed** |

- `scope` is `{ from, to, project, undatedExcluded }`: the bounds and the project as
  they were applied, each `null` when not asked for, so a client captions its figures
  from the answer and not from its own request. `undatedExcluded` is
  `{ tokens, costUsd, unpricedTokens }` for the usage that carries no timestamp. Such
  usage belongs to no day, so a day window can neither include it nor drop it silently:
  inside the project scope it is summed here instead. It is all zeros when no window was
  asked for, because the `"unknown"` row of `perDay` then carries it.
- `perProject` is one row per project slug, `{ projectSlug, sessions, tokens, costUsd,
  unpricedTokens }`, costliest first; `sessions` counts the sessions with usage in the
  window. `projectSlug` is `null` for the usage whose session has no slug or no session
  row. The list is deliberately not narrowed by `project`: it is what a client offers to
  pick a project from, so it keeps naming the others while one is selected.
- The four lower-bound counts follow the project and never the window. What a partial
  session, a dropped record or a skipped line is missing has no date, so nothing can show
  it fell outside a window; counting it for every window can only overstate the doubt.
- `topSessions` rows are the session's figures **inside the scope**, not its all-time
  figures.

*(Added 2026-12-19.)* **`branches`** is the scope's usage by git branch:
`{ top, count, hasMore, withoutBranch }`, or `null`.

- `top` is the `branchN` costliest rows (1 to 50, default 10), each
  `{ projectSlug, gitBranch, sessions, tokens, costUsd, unpricedTokens }`. A row is one
  branch **of one project**: every repository has a `main`, so the pair is the row's
  identity. Rows are ordered by cost; equal cost falls back to the project and then the
  branch, a missing one after every named one.
- The branch is read, not inferred. Claude Code writes the checked-out branch on every
  transcript line, and each usage record is filed under the branch of its own line. A
  session that changed branch therefore appears under each branch it ran on, with the
  usage it spent there, and `sessions` counts the sessions with usage on that branch in
  the scope. The name is stored masked, on one line and at most 120 characters, like a
  session title.
- `gitBranch` is `null` for usage with no branch recorded: its transcript line names
  none, or the row was stored before branches were read and its transcript has not been
  re-read since. `HEAD` is a recorded value, not an absence: it is the name git gives a
  detached checkout. `projectSlug` is `null` as in `perProject`.
- `count` is the number of rows the slice was cut from and `hasMore` is `true` when the
  slice is shorter, so a client can print "10 of 37 branches". Over all `count` rows the
  tokens add up to `totals.tokens`.
- `withoutBranch` is `{ tokens, costUsd, unpricedTokens }` for the usage in scope with no
  branch recorded, over every project. It is the sum of the `gitBranch: null` rows of the
  whole population, so it is known even when the slice leaves those rows out.
- **`branches` is `null` when the breakdown is withheld.** The server keeps usage by
  branch in a table of its own and prices it by walking that table beside the cost
  rollup. When the two do not list the same usage, one of them is wrong and the server
  cannot say which, so it serves no per-branch figure at all instead of a partial or
  best-effort one. Every other field of the response comes from the cost rollup alone and
  is unaffected. A healthy database never answers `null`; a client must report it as a
  fault and not render an empty list.
- There is no filter by branch: `branches` is a breakdown of the scope, not a parameter
  of it.

*(Added 2026-12-27.)* Each row of **`perModel`**, **`perDay`** and **`perProject`** also
carries the tokens by bucket and the cache-hit ratio:

- `tokenSplit` is `{ input, output, cacheRead, cacheWrite5m, cacheWrite1h }`, the five
  stored token buckets. They are summed from the same rows as `tokens`, so the five always
  add up to the row's `tokens`, unpriced tokens included. Nothing in it is inferred.
- `cacheHitRatio` is a fraction from 0 to 1:
  `cacheRead / (input + cacheWrite5m + cacheWrite1h + cacheRead)`. It is the share of the
  prompt tokens that was read from the cache. Output tokens are in neither part.
- `cacheHitRatio` is `null` when the row has no prompt tokens, because there is nothing to
  divide by. A client must show that as "not available" and not as 0%, which means that
  there were prompt tokens and none of them came from the cache.
  It is also `null` when a negative stored count makes the ratio meaningless; the counts
  are then served as they are.
- To combine rows, add their `tokenSplit` buckets and divide again. An average of the
  ratios is wrong, because the rows differ in size.

*(Added 2026-12-29.)* The summary says how the sessions behind each figure were paid for,
because the same dollars are a bill for one session and an equivalent for another:

- `perCredential` is `{ subscriptionLogin, apiKey, notRecorded }`, each
  `{ tokens, costUsd, unpricedTokens }`. The three add up to `totals`.
- `credentialTokens` on each row of `perModel`, `perDay`, `perProject` and `branches.top`
  is `{ subscriptionLogin, apiKey, notRecorded }` in tokens. The three add up to the row's
  `tokens`, unpriced tokens included.
- `credentialKind` on each row of `topSessions` is `"subscription_login"`, `"api_key"` or
  `"not_recorded"`.
- Only `apiKey` dollars are a bill. `notRecorded` means that the transcript names no
  credential. A client must not show it as paid, nor as a subscription.

`perDay` uses `YYYY-MM-DD` keys, with the literal string `"unknown"` for usage
rows that carry no timestamp — again a named bucket rather than a silent omission.
`topSessions` is the `topN` costliest sessions, a slice; `sessionCount` is the number of
sessions with any usage that the slice was cut from, and `hasMore` is `true` when the
slice is shorter than that count — so a client can print "5 of 51" instead of hedging
that five might be the whole corpus (added 2026-09-09, closing-plan L1). Each
`topSessions` row also carries `title` and `customTitle` (nullable) and `partial` and
`usageRecordsDropped`, as the session summary does. The top-level `partialSessions` and `usageRecordsDropped` are
counts over every session and not only the slice (every session of the project, when one
is asked for); a non-zero value means `totals` is a lower bound. `malformedLinesSkipped` is the corpus-wide count of transcript lines
that were not valid JSON and that ingest skipped instead of failing the session (R13),
and `sessionsWithMalformedLines` is how many sessions they are in. Each such session is
ingested and counted in `totals`, but whatever usage the skipped line held is not, so a
non-zero value also means `totals` is a lower bound. Both are read from the same
per-session census as `formatDrift.malformedLinesSkipped` on `/api/health`, so a session
ingested before R13 is counted only once it is re-read. *(Added 2026-11-19, OPS-14.)*
`coverage` is
`{ sessionsExcluded, sessionsQuarantined, sessionsStale }`: sessions the ingest could not
read or price on its latest attempt. Each is either absent from `totals` or present in it
only at an older extent than the corpus now holds — a session that ingested cleanly and was
later quarantined at the pricing gate keeps its last good pass in `totals` and in
`/api/sessions`. `sessionsStale` says which: it is the subset of `sessionsExcluded` that
still has a session row from an earlier good pass, so `sessionsExcluded - sessionsStale`
sessions are absent from `totals` entirely. It is computed from the database on every
request, and is `0` when the database cannot be read. The gap is still one-directional:
`totals` is a lower bound whenever `sessionsExcluded` is non-zero. The counts survive a
restart: the retry budget behind them is persisted, so a fresh server reports them before
its first pass. *(Amended 2026-09-25 (OO): this used to say excluded sessions are in "no
stored total". Amended 2026-11-20, ARC-5: `sessionsStale` added; until then the route could
not say which, and a restart reset both counts to zero.)* It is **omitted, not zeroed**, when the
server has no ingest seam wired (a DB-only deployment): "we did not ask" and "we asked
and the answer is none" are different facts.

**`GET /api/cost/delegation-savings?topTierModel&from&to&project`** → `{ actualUsd,
hypotheticalUsd, savingsUsd, isEstimate, basis, sessionsTotal, sessionsWithSubagents,
sessionsPriced, skippedSessionCount, skippedSessions, subagentsPriced, subagentsSkipped,
untypedAgents, hypotheticalModels, scope }` — the corpus-wide counterpart of the per-session
`delegationSavings` block, summed across every session that recorded a subagent.
`savingsUsd` is **not** `hypotheticalUsd − actualUsd`: it is the sum over subagents of
`max(0, hypothetical − actual)`, so a subagent that would have been *cheaper* on the
top-tier model contributes `0` savings while its costs still enter both totals. Example:
subagent A actual 10 / hypothetical 2, subagent B actual 1 / hypothetical 5 →
`{ actualUsd: 11, hypotheticalUsd: 7, savingsUsd: 4 }`. The same rule holds per session.
*(Amended 2026-09-25 (OO).)*
`isEstimate` is again the literal `true`, and `basis` is the literal
`"stored-usage-rows"`: the sum is rebuilt from the `token_usage` / `agents` tables, not
by re-reading transcripts, and the two agree row for row on an ingested session (proved
by `api-aggregate-savings-equivalence.test.ts`). The scope counters are mandatory, not
extras: every excluded session is counted in `skippedSessionCount` (with a bounded sample
in `skippedSessions`), every subagent without a resolvable top-tier model in
`subagentsSkipped`, and agent rows with a `NULL` type in `untypedAgents` — an aggregate
quietly computed over a subset would be a lie.

*(Added 2026-12-24.)* It takes the cost summary's **scope**: the same `from`, `to` and
`project` parameters, validated the same way and refused with the same `400` sentences,
and echoed in `scope` as `{ from, to, project, undatedExcluded }`. With none of them every
figure is the whole-corpus, all-time one it always was; `scope` is the only addition. The
rule inside a scope:

- `project` keeps only the sessions whose `project_slug` is exactly that slug.
- A day window keeps only the usage messages dated on one of its UTC days, both ends
  included, for the actual cost **and** the hypothetical one, each at the price in force
  on the message's own date. The top-tier model is still derived from the whole session,
  so a subagent is compared against the same model in every window; actual and
  hypothetical cost therefore add up over disjoint windows.
- Inside a window a session counts in `sessionsWithSubagents` only when some of its
  subagents' usage falls in the window, and a subagent counts in `subagentsPriced` /
  `subagentsSkipped` only when some of its own usage does. `sessionsTotal` is the
  project's sessions with any usage in the window; `untypedAgents` counts over those same
  sessions.
- Undated subagent usage belongs to no day. A window leaves it out of every figure and
  reports it in `scope.undatedExcluded` (all of it `unpricedTokens`, `costUsd` 0: no dated
  price applies). Without a window such a session is excluded whole with the
  `undated-usage` reason, as before.

**`GET /api/cost/delegation-leakage?from&to&project`** → `{ agents, tokens, costUsd,
unpricedTokens, subagentTokens, unresolvedTokens, unresolvedAgents, isEstimate, basis, byModel,
byAgentType, agentTypeCount, scope }` *(added 2026-12-26)* — the subagent usage that ran on the
same model as the subagent's parent. It takes the cost summary's scope, with the same validation
and the same `400` sentences, and echoes it in `scope`.

- **What counts.** Each usage message of a subagent whose stored model id is exactly the
  parent's model. A subagent that used several models counts only with the matching messages.
- **The parent's model is inferred**, so `isEstimate` is the literal `true`. It is the rule of
  the delegation savings, run by the same code: the model of the usage row with the most output
  tokens, on the nearest ancestor that has usage, `<synthetic>` rows ignored. It is read from
  the whole session, so a day window never changes it.
- **The figures are recorded usage.** `costUsd` is what the tokens cost at the price in force on
  their date. No field says what they would have cost on another model, and models are not ranked:
  a cheap parent with a cheap subagent is a `byModel` row like any other.
- **`subagentTokens`** is every subagent token in the scope, on any model; `tokens` is a part of
  it. Subagents with no ancestor that has usage are in it too, and are counted apart in
  `unresolvedAgents` / `unresolvedTokens`.
- **`unpricedTokens`** are the tokens of `tokens` that no dated price covers. They add nothing to
  `costUsd`.
- **`byModel`** adds up to the totals. **`byAgentType`** lists the 20 types with the most tokens
  (`null` is a subagent stored without a type); `agentTypeCount` says how many there are.
- Inside a day window, usage without a timestamp is left out and reported in
  `scope.undatedExcluded`. Without a window it is counted, as unpriced.

**`GET /api/cost/by-dimension?dimension&from&to&project`** → `{ dimension, total, notRecorded,
values, valueCount, scope }` *(added 2026-12-30)* — the usage of a scope split by one label that
Claude Code writes on the messages. `dimension` is required and takes one of the values below;
anything else is a `400`. `from`, `to` and `project` are the cost summary's, with the same
validation and the same `400` sentences.

| `dimension` | A `value` is | `notRecorded` holds |
|---|---|---|
| `skill` | The skill the message was spent under. | Messages with no skill name. |
| `agent_type` | The type on the message. Where the message has none, the type stored for its agent, which is how an agent you defined yourself gets its row. The main agent of a session has no type and is `(main agent)`. | Messages whose type is in neither place. |
| `request_source` | The part of Claude Code that sent the request, as written: `sdk` is the main conversation, `agent:builtin` a built-in agent, `agent:custom` one that you or a plugin defined. | Messages with no source written. |
| `effort` | The effort level the message ran at. It is not the level asked for when an agent was started. | Messages with no level written. |
| `mcp_server` | The MCP server the message counts toward. | Messages with no server name. |
| `mcp_tool` | `server/tool`, because two servers can name a tool alike. A server's name holds no `/`, so the first one ends it. `/tool` is a tool whose server was not recorded. | Messages with no tool name, also when they name a server. |

- **The default is the last 7 UTC days**, today included. It applies when both `from` and `to` are
  missing, because the work grows with the period. `scope` echoes the days that were read. With only
  `to`, the read starts at the oldest usage; for everything, send a `from` that is early enough.
- **Figures.** `total`, `notRecorded` and each entry of `values` have the same fields: `tokens`,
  `costUsd`, `unpricedTokens`, `credentialTokens` (the tokens by how their session was paid for, as in
  the cost summary), `messages`, `sessions`, `agents`, `lastAt`, the instant of the newest
  message, and `models`. `costUsd` prices each message at the rate of its own date.
- **`models`** is `{ model, tokens, messages }` for every model behind the figures, most tokens
  first. Both numbers add up to those of the row, so `dimension=effort` is the usage by effort level
  and model. It has no dollars; the cost by model is in the cost summary.
- **Nothing is dropped.** `total` is all usage in the scope. A message with no stored label is in
  `notRecorded`: for a skill or an MCP name, none was in use, or the name was not written, or it
  was refused by the storage rule. The answer cannot tell these apart, so it never says "no skill".
- **What adds up.** `tokens`, `costUsd`, `unpricedTokens`, `credentialTokens` and `messages` of
  `notRecorded` and of all values add up to `total`. `sessions` and `agents` do not: one that used
  two skills is counted under both, and once in `total`.
- **`values`** lists the 50 values with the most tokens, most first. `valueCount` says how many
  there are.
- **Runs are not recorded.** No field counts the runs of a skill or says how long one took. The
  label marks messages and nothing stored marks where a run starts or ends. The time between the
  first and the last message would include the hours nobody worked, so it is not offered as a
  duration.
- Usage without a timestamp belongs to no day, so it is always left out and reported in
  `scope.undatedExcluded`.

**`GET /api/changes?since&after&limit&offset`** → `{ since, until, interval, basis,
ingestCursor, lateIngested, sessions, totals, coverage, total, limit, offset }` — the "what changed across sessions" answer
(`WP-U11`, daily question 5). `since` is **required**, must be an ISO-8601 instant with
a zone designator (`Z` or `±hh:mm`) or a bare UTC date (`YYYY-MM-DD`), and has no default
(a delta endpoint that invents its own lower bound answers a different question than the
one asked); a malformed or non-existent instant, or a time without a zone, is a `400`.
The accepted value is canonicalized to UTC and echoed back in `since`. One spelling is
normalized rather than rejected: ISO 8601's end-of-day `T24:00:00` (optionally `.000`) is
accepted and read as `00:00` of the **next** day, while `T23:59:60` (leap second) and
`T23:60` are `400`. *(Amended 2026-09-25 (OO).)*
The window is half-open and says so: `interval` is the literal `"(since, until]"`, so a
client chaining `since=until` neither misses nor double-counts an instant, and `until` is
derived from the **data**, never the wall clock, because ingest lags event time. `basis`
is the literal `"event-time"`, so a session whose activity predates `since` but was
ingested afterwards is *not* in the window. The window does not paper over that gap. It
exposes an ingest-order cursor beside it (S-1, 2026-10-23). `ingestCursor` is the
database's ingest high-water mark: every material write to a session, or to one of its
agents, usage rows or orchestration edges, stamps the session with the next value. An
identical rewrite does not stamp it, so a replay leaves the cursor still. A client passes
the previous reply's cursor back as `after` (a non-negative integer, else `400`).
`lateIngested` then lists the sessions stamped in `(after, ingestCursor]` that are *not*
in this window, including undated ones, as `{ after, total, sessionIds, next }`. The list
is oldest stamp first and capped at `limit`. When it is cut, `next` is the stamp to resume
from; otherwise `next` is the cursor itself, including when `after` is ahead of it, as after
a backup restore. Without `after`, `lateIngested` is `null`. Delivery is at-least-once, so
a client dedupes by session id. Each session row carries `id`, `title`, `customTitle`, `credentialKind`, `projectSlug`,
`status`, `startedAt`, `lastActivityAt`, `changedAt`, `change` (`new` / `updated` /
`unknown` — `unknown` is a first-class answer for a session whose start is unparseable,
not a synonym for `updated`), `agentsAppeared`, `tokensAdded`, `costAddedUsd`,
`unpricedTokensAdded`; `totals` spans the whole window rather than the returned page and
includes `tokensAddedOutsideChangedSessions`, the residue that explains why the
per-session rows may not sum to `tokensAdded`, and `credentialTokens`, which splits `tokensAdded`
by how its sessions were paid for *(added 2026-12-30)*; `coverage` counts the rows no window can
ever contain (`undatedSessions`, `undatedAgents`, `undatedUsageRows`). `limit`/`offset`
reuse the house caps (default 50 / max 200; offset max 1000000).

**`GET /api/errors?from&to&project&recentN`** → `{ basis, scope, totals, classes, kinds,
kindCount, perHour, perHourTruncated, recent, coverage? }`.

*(Added 2026-12-22.)* The failed API attempts Claude Code recorded in the transcripts
(`type: "system"`, `subtype: "api_error"`), from the
[`api_errors`](../architecture/data-model.md#api_errors--failed-api-attempts) table. It is
about failures of the model API, not of this server: the `{ error }` body of this server's own
non-2xx answers is unrelated.

| Parameter | Meaning |
|---|---|
| `from`, `to`, `project` | The scope of `GET /api/cost/summary`, with the same rules: UTC days, both inclusive, an exact project slug, and a `400` for a malformed or inverted window. |
| `recentN` | How many of the newest attempts `recent` lists. Default 20, maximum 100. |

- **Every figure counts attempts, not requests.** Claude Code writes one record per failed
  attempt, before it retries, so one request that failed three times and then went through
  is three. `basis` is the literal `"failed-attempts"`.
- `totals` is `{ attempts, sessions, firstAt, lastAt }`. The two instants are `null` when
  the scope holds no attempt.
- `classes` splits the attempts by what was recorded: `http429` (the status the API gives a
  rate limit), `http529` (overloaded), `httpOther`, `connection` (no status, a connection
  error word instead) and `unclassified` (neither). The five add up to `totals.attempts`.
- `kinds` is one row per recorded pair of status and connection word, `{ status,
  connectionCode, attempts, networkDown, lastAt }`, most frequent first and at most 50;
  `kindCount` is how many there are. `networkDown` counts the attempts Claude Code itself
  flagged that way.
- `perHour` lists the UTC hours that have an attempt, oldest first, with the same class
  split. An hour with none is not listed. At most 2,232 hours are served, the newest ones,
  and `perHourTruncated` says when older ones were cut.
- `recent` rows carry the session (`sessionId`, `sessionTitle`, `sessionCustomTitle`, `projectSlug`), the agent
  (`agentId`, `agentType`, `subagentType`, `agentDescription`), the recorded `status`,
  `connectionCode`, `networkDown` and `source`, and the retry counters `retryAttempt`,
  `maxRetries` and `retryInMs`. A field the record did not carry is `null`. The message of
  the error is never stored, so it is never served.
- `coverage` is the cost summary's: corpus-wide, and omitted when the server has no ingest
  seam. The attempts of a session that failed to ingest are missing here or out of date.
  A record without an id or a readable time is not stored, and this endpoint does not count
  those.

**`GET /api/sessions/:id/cost-analysis`** → `{ credentialKind, compaction, delegationSavings, partial,
usageRecordsDropped }` (the last two are the session's honesty fields, as on the summary).
`compaction` is `{ naiveUsd, repricedUsd, deltaUsd, compactionCount, segments }`; a
materially nonzero `deltaUsd` is a mispricing signal and is served as-is rather than
averaged away. `delegationSavings` is `{ actualUsd, hypotheticalUsd, savingsUsd,
perAgent, skippedAgentIds, isEstimate }` — `savingsUsd` is the sum of each `perAgent`
entry's `max(0, hypotheticalUsd − actualUsd)`, not the difference of the two session
totals (see the aggregate endpoint above) — where **`isEstimate` is the literal `true`** —
not a boolean that might be false. The counterfactual cache profile is not observable, so
the schema makes it impossible to serialize this figure without the label. `skippedAgentIds`
lists subagents with no resolvable top-tier model: excluded from the estimate and named,
because a guess would be worse than a gap.

**`GET /api/cost/top-agents?topN&from&to&project`** → `{ entries, rankedCount,
zeroUsageCount, scope }` — the agents that burned the most tokens inside the summary's
scope, ranked over every persisted agent. `topN` is `1`-`100`, default `10`. Each entry
has the fields of a global DAG node (below) and its session's `credentialKind`, but `totalTokens`, `costUsd`,
`unpricedTokens` and `models` count only the usage inside the scope. The order is tokens,
then cost, then agent id. `rankedCount` is how many agents have usage in the scope, so a
cut list can name its denominator; `zeroUsageCount` is how many agents of the project (or
of the corpus) have none there. `scope` echoes what was applied. Its `undatedExcluded` is
the agent usage with no timestamp that a day window leaves out; its dollars are always
`0`, because usage with no date has no dated price, and all of it is in `unpricedTokens`.

**`GET /api/dag/global`** → `{ nodes, edges, sessions, counts, scope }`, where `counts` is
`{ totalSessions, totalAgents, totalEdges, edgesAcrossScope, returnedAgents, returnedEdges, truncated }`.
Returned-versus-total is reported separately, and `truncated` flips when the node cap cut
the response short — a client that renders the DAG without surfacing that flag is showing
a partial graph as if it were the whole one. The totals are of the scope (below), before
the node cap. `totalEdges` is a count over `orchestration_edges`, which carries no foreign key: an edge naming an agent id with
no stored row is counted but can never be returned, so `returnedEdges` can fall short of
`totalEdges` while `truncated` is `false`. The flag speaks only for the node cap; the edge
gap is read from the two edge counts.

*(Since 2026-12-26.)* The read can be limited, and every parameter is optional:

| Parameter | Takes | Limits the agents to |
|---|---|---|
| `project` | An exact project slug | Those of the project's sessions |
| `session` | An exact session id | Those of that session |
| `status` | `working`, `waiting`, `completed`, `error` or `unknown` | Those with that status |
| `q` | 1 to 256 characters | Those with the text in their description, type or id. ASCII letters match in either case; `%` and `_` are ordinary characters |
| `from`, `to` | `YYYY-MM-DD` | Those last active on these UTC days, both included; either one may stand alone |
| `range` | `recent` (default) or `all` | See the default range below. Cannot be combined with `from` or `to` |

Filters combine with AND. A day the calendar does not have, a `from` after `to`, an
unknown `status` or `range` and an empty value are a `400`. A project or session that is
not recorded is an empty graph, not an error.

**The default range.** With no `from`, `to` or `range`, the response covers the 90 UTC
days that end on the newest day with activity among the agents the other filters select.
It ends on recorded activity, not on today, so a project that has been quiet for a year
still shows its last three months. **This changed the bare request**: before, it covered the
whole store, which is now `range=all`. An agent with no recorded date is on no day, so any
window leaves it out; when none of the selected agents has a date there is no window.

`scope` echoes what was applied: `{ range, from, to, project, status, session, q,
recordedAgents }`, with `range` `custom` when days were given and the default range's days
filled in. `recordedAgents` is every agent in the store, so `totalAgents` below it means
the scope left some out.

**An agent whose parent is outside the scope** is returned, and its `parentAgentId` still
names the recorded parent. The edge between them is not returned, because one of its ends
is not in `nodes`. The parent is not added, and the agent is not attached to a grandparent
that is in the scope, because no such edge is recorded. `edgesAcrossScope` counts the
edges left out this way, on either end; they are not in `totalEdges`.

`sessions` names the sessions the returned nodes belong to: one
`{ id, title, customTitle, credentialKind }` for each
distinct `sessionId` in `nodes`, in node order. `title` is the same stored title that
`/api/sessions` serves, and is `null` when none is recorded.

Each node carries the same fields as a session-tree node - `id`, `sessionId`, `type`,
`subagentType`, `description`, `models`, `status`, `outcomeCause`, `parentAgentId`,
`firstSeenAt`, `lastSeenAt`, `totalTokens`, `costUsd`, `unpricedTokens`, `statusSource`,
`statusAt`, `endedAs`, but not `spawn` - and **a node's
usage, and the `models` list read from it, is scoped to the agent's own session**. The query groups `token_usage` by `(agent_id, session_id)` and joins on both
columns, exactly as the per-session tree does, so the two endpoints report the same figure for
the same agent. This is worth stating because nothing in the schema forbids the other reading:
no foreign key stops a usage row in session B from naming an agent id that also exists in
session A, and such a row is session B's *unattributed* usage, not a contribution to the node.
*(Fixed 2026-09-23: the global DAG previously grouped by `agent_id` alone, so a node could
report one agent id's tokens summed across every session the id appeared in - a cross-session
total presented as one agent's spend, and silently larger than the session tree's figure for
the same node.)*

### No API-side inference — ever

Two guarantees hold for every figure this API can ever return, and neither is a
runtime best-effort:

- **Tokens are ground truth, never inferred.** Every `token_usage` row the API surfaces
  was copied verbatim from `~/.claude/projects/*.jsonl` at projection time (`WP-IN5`);
  the API layer performs no estimation, rounding-up, or backfilling of its own. `WP-U4`'s
  Done-when states this precisely for the cost endpoints: "cost matches JSONL × versioned
  pricing; no API-side inference."
- **Cost is tokens × a dated price, computed once, upstream of the API.** `PricingProvider`
  (`WP-C2`) resolves the price that was live at each event's timestamp against
  `model_pricing.effective_from`; `CostEngine` (`WP-C3`) then multiplies ground-truth
  tokens by that resolved price. The API's cost endpoints only ever surface a figure
  `CostEngine` already computed — `WP-C7`'s Done-when is literally "figures match direct
  engine calls (no drift)." A model+bucket combination with no priced row is a **build
  failure** (`WP-C6`'s staleness gate), never a silent runtime "estimated" label — see
  [the cost model](../architecture/cost-model.md).

> **As built:** the no-inference guarantee holds, and an unpriced model is never costed
> at `$0` — but the *shape* of the refusal differs by endpoint, and a client must handle
> both:
>
> - **DB rollups** (`/api/sessions`, `/api/sessions/:id`, `/api/sessions/:id/tree`,
>   `/api/cost/summary`, `/api/cost/top-agents`, `/api/dag/global`) resolve each `token_usage` row against the
>   newest `model_pricing` row with `effective_from <= occurred_at` for that exact
>   `(model, bucket)`. Rows with no resolvable rate contribute `$0` to `costUsd` **and
>   are counted separately in `unpricedTokens`**, which appears on every one of those
>   payloads. The dollar figure is therefore always "cost of what could be priced", and
>   `unpricedTokens` is the declared size of what could not. A client that renders
>   `costUsd` without `unpricedTokens` is misreporting.
> - **`/api/sessions/:id/cost-analysis`** does not degrade: it throws `PricingError` and
>   answers `422` naming the model. The compaction and delegation-savings figures are
>   all-or-nothing by design, and `delegationSavings` carries `isEstimate: true` in the
>   DTO so the hypothetical can never be read as a measurement.

**AMENDED 2026-09-23 (J-2).** "Rows with no resolvable rate" now covers a second case that did
not exist when the bullets above were written: a `model_pricing` row that **is** there but whose
`usd_per_mtok` is negative, non-finite or text-coerced. On the DB-rollup endpoints that rate
resolves to NULL, so the tokens land in `unpricedTokens` exactly like a missing row - they are
never priced from the bad value, and the newest row's failure is never covered up by falling
back to an older `effective_from`. `/api/cost/summary`, which is served from
`token_usage_rollup`, applies the same test in TypeScript (`usableRate` in
`apps/server/src/api/queries.ts`) so the two paths agree; before this it could answer `500`.

The `422` bullet is unchanged and must not be read as covering this: an **unknown model id**
still raises `PricingError` from `packages/core/src/cost/compute-cost.ts` and halts. A bad
stored rate degrades to unpriced; an absent price halts. Those are different endpoints and
different answers.

**AMENDED 2026-11-08 (R2).** "An absent price halts" now applies to this endpoint only.
Ingest prices through `priceUsage` instead of `computeCostUsd`: a session whose model has
no row is stored, and its tokens appear as `unpricedTokens` in every rollup above. Only a
malformed pricing table still halts ingest. *(Amended 2026-12-24, migration 38: an
over-100k-token `claude-haiku-5-5` request no longer does. It is stored and priced at its own
long-prompt rate, or counted in `unpricedTokens` when that rate is missing.)*

**AMENDED 2026-09-30 (owner decisions D13(a), D18(a)).** Two names in the second bullet above
describe things that were never built and now will not be. There is no `PricingProvider`
interface: `WP-C2` was accepted as met by `loadPricing` (`apps/server/src/db/pricing.ts`) plus
the dated resolver inside `computeCostUsd`, one implementation with no second caller. And an
unpriced model+bucket is not a **build failure**: `WP-C6` now means the runtime `PricingError`
halt described above plus a real-corpus boot before every tag (`RELEASE.md` §6).

### The tree is a query, not a reconstruction

`GET /sessions/:id/tree` (`WP-U3`) and the global DAG endpoint (`WP-U4`) both read from
`orchestration_edges` — the persisted, dual-path-derived table that is the moat artifact
itself (see [the data model](../architecture/data-model.md)). Neither endpoint walks
raw events or recomputes parent→child relationships at request time; the Phase 4 exit
gate in the roadmap states this as a release-blocking property: "the tree and global DAG views are
proven to come from a query over the persisted `orchestration_edges` table, not a
reconstruction done in the browser from raw events." This is also why a session's tree
survives a missing `SubagentStart` hook — the edge may have been derived from the JSONL
`Agent`/`Workflow` spawn-chain path instead (`WP-IN8` — the spawn tool is
`Agent`/`Workflow`, never `Task`) — the API has no way to tell, or need to care, which
of the two derivation paths produced a given row, because both write into the same
idempotent table before the API ever queries it.

> **As built:** the query-not-reconstruction property held, and the API does serve
> `orchestration_edges` verbatim. Two corrections to the paragraph above:
>
> - **There is no `SubagentStart` hook.** It does not exist in Claude Code. The shipped
>   installer registers four hooks (`UserPromptSubmit`, `Stop`, `SubagentStop`,
>   `PreCompact`) and **no hook ever asserts a parent→child edge**. The DAG is built
>   entirely from the JSONL transcripts; a session's tree does not merely "survive"
>   missing hooks, it never depended on them.
> - **The API does tell you which derivation path produced a row.** Every edge carries a
>   `source` of `tool_use` (observed) or `directory` / `task_notification` /
>   `queue_operation` / `legacy_explore` / `prompt_id` (inferred), and the SPA is required to draw
>   observed edges solid and inferred edges dashed behind a permanent legend. Provenance
>   is served, not flattened.

**The fifth source, and why it is named separately.** `legacy_explore` is a heuristic
join for pre-2.1.71 bare-`Explore` sidecars (parser-spec gate #7), added in migration 13.
It is the weakest provenance the table can hold: where the other three inferred sources
follow a structural join path, this one matches on a name. It gets its own member of the
union rather than being folded into `tool_use` precisely because collapsing it would
present a name-based guess as an observed spawn — the schema comment says so in as many
words. Treat it as PROVISIONAL: it has **never been observed in the real corpus** and
exists in the test corpus only as the synthetic `legacy-bare-explore` fixture. A client
that renders edges should give it the inferred treatment, not the observed one.

**The sixth source.** `prompt_id` (migration 28) joins a forked skill that left no spawn
anchor at all: its first record names the user turn it ran in, and the parent is the one
other transcript that carries that turn on a user record, narrowed by the sidecar's
`spawnDepth`. Any ambiguity leaves the child an orphan rather than a guess. It is an
inference too, and gets the inferred treatment for the same reason.

## The hook receiver — `POST /api/hooks/event`

This is the only write route the server exposes, and it crosses the same auth gate as
every read route. It accepts one Claude Code hook envelope and appends it to the
append-only `events_raw` substrate.

- **Path:** `POST /api/hooks/event`.
- **Optional header `X-Agenthropic-Delivery-Id`,** capped at 200 characters by the route
  schema. It names one *firing* of one hook, so the receiver can tell a retry of the same
  firing (deduplicate) from the same hook firing twice (two real events). The installer
  never bakes a value into the settings file: the generated command computes it at fire
  time.
- **A repeated or empty header counts as absent.** If the header arrives twice it arrives
  as an array, and the route treats that as no delivery id at all rather than picking one
  — an ambiguous id names no firing, and guessing which one it meant would be worse than
  admitting it is unknown.
- **`202` with `{ "stored": boolean }`.** `stored: false` is a success: it means this
  delivery was already seen and the append deduplicated it.
- **Errors use the same uniform `{ "error": … }` shape** — `400` for a malformed envelope
  or an over-long delivery id, `500` (detail-free, raw error to the log only) if the
  append itself fails. The `400` deliberately does not echo the offending value back.
- **The liveness callback runs even when the append deduplicated.** A sender retries
  exactly when it cannot know whether the first attempt landed; if the process had
  crashed between a committed append and the status update, a retry that skipped the
  callback would lose that terminal status forever. Re-applying is safe because the seam
  is a guarded no-op when the agent already holds the status, so no duplicate SSE
  transition is published. A *thrown* append still skips it: nothing landed, so there is
  nothing to say.

What this route may do is bounded by CD-1: hooks move **liveness**, never structure. The
callback the composition root supplies is `UPDATE`-only by construction — no hook
delivery has ever created an agent, an edge, or a token-usage row.

## Operator alerts API (`WP-A8`, Phase 6)

> **Amended 2026-10-27:** the alerting *core* was built on 2026-10-24 (tables
> `alert_rules`, `webhook_targets`, `alert_events`, `webhook_deliveries`; rules engine;
> Telegram sink), configured only through the `DASHBOARD_ALERTS_CONFIG` file. This API
> is still cut: there is no alerts route, and `/api/hooks/event` is still the only `POST`.
> In the note below, the "no table / no schema module" clause is the pre-2026-10-24
> record.
>
> **Update — 2026-07 (as built): this surface was CUT and does not exist.** `WP-A8`
> (operator alerts API) and `WP-A9` (alerts UI) were cut outright, not deferred. There
> is no `alert_rules` table, no `webhook_targets` table, no alerts schema module, no
> alerts route and no alerts view anywhere in the codebase — the only `POST` route the
> server exposes is `/api/hooks/event`. Alerting as a whole is **v2.0 material**, off
> the v1.0 critical path, and v2.0 is entered only through kill checkpoint **KC-5**,
> which requires evidence of real daily v1.0 use before any of it is written. If that
> evidence never appears, this API is never built — and the roadmap counts that as a
> success, not a shortfall. Everything below is the design record for a surface that
> was deliberately abandoned. See [Telegram alerts](telegram.md) for the full v2.0
> gating story.

The alerts CRUD surface is the write side of this API and lands later than the read API
and stream above — Phase 6 (`WP-A8`, `WP-A9`, `WP-A10`) per the
[roadmap](../guide/roadmap.md#phase-6--operator-alerts-ui--release-hardening), not Phase
4. It is documented here for completeness because it shares this page's transport/auth
preamble exactly:

- **Auth-gated CRUD for `alert_rules` and `webhook_targets`.** `WP-A8`'s Done-when: "all
  write endpoints token-guarded, cross-origin rejected" — the identical gate as every
  read route, with no relaxation for being a write path.
- **Never exposes a token.** A `webhook_targets` row holds a `token_ref`, never the
  Telegram bot secret itself (CD-10); the alerts UI built on this API "shows a target by
  name only — never the underlying secret" (roadmap, Phase 6). The secret is resolved
  server-side from a locally-held reference (launchd env / chmod-600) and never appears
  in an API response, in SQLite, on `/api/stream`, or in logs.
- **Cross-origin rejected**, same as the realtime stream — there is no separate,
  looser CORS policy for the alerts surface.

Full rule configuration (cost thresholds, stuck-agent detection, error conditions) and
the Telegram delivery path this API manages are the dedicated subject of
[Telegram alerts](telegram.md), which itself ships with Phase 5's alerting core, one
phase ahead of this CRUD surface. *(As built: neither the Phase 5 alerting core nor
this Phase 6 CRUD surface was built; both are v2.0, KC-5-gated.)*

## What's fixed vs. planned, at a glance

The `Status` column is the design-era assessment. `As built` records what the shipped
code actually does.

| Claim | Status | As built |
|---|---|---|
| Transport is SSE, not WebSocket; `/api/stream` is the path | **Fixed** — CD-5; `WP-U1` | Holds. SSE, `/api/stream`, no WebSocket anywhere |
| Same-origin enforcement, no wildcard CORS, on the stream | **Fixed** — `WP-U1` Done-when | Holds — and the origin check runs *before* the token check, so a foreign origin is 403 even with a valid token |
| Every route (read + write) is `timingSafeEqual`-gated | **Fixed** — `WP-U2`, `WP-A8` Done-when | Holds for every `/api/*` route including `/api/health` and `POST /api/hooks/event`. `WP-A8` was cut, so it contributes nothing |
| Loopback-only bind for the whole server | **Fixed** — `WP-U0`; security model rule 1 | Holds. `HOST = '127.0.0.1'` is an exported constant with no configuration path |
| `GET /sessions/:id/tree` reads `orchestration_edges` | **Fixed path & mechanism** — `WP-U3` Done-when | Mechanism holds; path is `/api/sessions/:id/tree` |
| Stream is resumable | **Fixed requirement**; exact resume protocol _(planned)_ | **Met since 2026-09-26, bounded:** `Last-Event-ID` replay from a 256-frame window. Until then browser auto-reconnect only, and frames sent while disconnected were lost; beyond the window, or across a restart, they still are |
| Cost/delegation/global-DAG/token/events endpoint paths | _(planned shape — exact path undecided)_ — `WP-U4`/`WP-U3` name the resource, not the route | All decided: `/api/cost/summary`, `/api/sessions/:id/cost-analysis`, `/api/cost/delegation-savings`, `/api/cost/delegation-leakage`, `/api/cost/by-dimension`, `/api/dag/global`, `/api/sessions/:id/events`, and — outside the design-era list — `/api/changes` (WP-U11). **No token-usage endpoint exists** — token figures are folded into the other payloads |
| Alerts CRUD paths | _(planned shape — exact path undecided)_ — `WP-A8` names the surface, not the route | **Cut.** `WP-A8`/`WP-A9` will not be built on the v1.0 path; v2.0 requires KC-5 |
| Underlying stack (Fastify, TypeBox) | _(leaning — unconfirmed)_ per the project's `CLAUDE.md`; treated here as the working assumption because the sources name it, not because it is locked | Confirmed and shipped: Fastify with `@fastify/type-provider-typebox`, `additionalProperties: false` on every response schema |

## See also

- [Security model](../security/model.md) — the full ten-rule catalogue this API
  inherits in its entirety: loopback bind, mandatory token, no spawner, same-origin
  realtime, no unauthenticated endpoints, no SSRF, tunnel-only remote access,
  `ANTHROPIC_API_KEY` isolation, WAL + tested restore.
- [Data model](../architecture/data-model.md) — the `events_raw` → `events` →
  `sessions`/`agents`/`orchestration_edges`/`token_usage` schema this API reads from.
- [Using the dashboard](dashboard.md) — the SPA built on top of this API and the
  realtime feed. *(As built: shipped, with the four planned views plus an opt-in
  per-session cost-analysis panel.)*
- [Configuration](configuration.md) — how `DASHBOARD_TOKEN` and the server's other
  settings are supplied to the process this API runs inside.
- [Telegram alerts](telegram.md) — the Phase 5 alerting core the Phase 6 alerts API in
  this page manages. *(As built: v2.0 only, KC-5-gated, nothing built.)*
- [Roadmap](../guide/roadmap.md) — Phase 4's exit gate in full, and where the alerts API
  sits relative to it in Phase 6.
