/**
 * WP-U0 - Fastify server bootstrap. This is what turns the WP-F7 security
 * contract tests green:
 *
 * - a global onRequest hook (registered BEFORE any route) auth-gates every
 *   /api/* route with a timing-safe Bearer-token compare -> 401 otherwise;
 * - /api/stream may also present the token as `?token=` (EventSource cannot
 *   set headers), same timing-safe compare;
 * - /api/stream enforces same-origin: a present Origin header must be the
 *   loopback origin of this server, else 403. No wildcard CORS;
 * - realtime transport is SSE, never WebSocket.
 *
 * The token is held in a closure; it is never logged, never persisted, and
 * never echoed in any response.
 */
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyRequest,
  type FastifyServerOptions,
} from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { type FormatDriftDto, type HealthDto, HealthSchema } from '@agenthropic/shared';
import {
  isAllowedHost,
  isAllowedOrigin,
  redactTokenInUrl,
  timingSafeTokenEqual,
} from '@agenthropic/shared/node';
import { apiRoutes } from './api/routes';
import type { IngestRejection } from './api/ingest-rejections';
import type { SubstrateProvider } from './api/substrate-provider';
import type { AutoCompactSettings } from './corpus/auto-compact-window';
import type { SkipReason } from './corpus/fs-port';
import type { LogLevel } from './config';
import type { SqliteDatabase } from './db/connection';
import { NOT_FOUND_MESSAGE, registerStaticSite } from './http/static-site';
import { SECURITY_HEADERS } from './http/security-headers';
import { parseLastEventId, RealtimeHub } from './realtime/hub';
import { MAX_ID_LENGTH, MAX_REQUEST_BODY_BYTES } from './limits';
import type { SelfMetrics } from './self-metrics';

/**
 * The R11 / OPS-5 health fields the composition root supplies. Every one is
 * optional: a field the caller does not know is left out, not zeroed.
 */
export type OperationalHealth = Pick<
  HealthDto,
  | 'lastTickAt'
  | 'corpusTrouble'
  | 'lastBackupAt'
  | 'lastBackupAgeSeconds'
  | 'lastBackupError'
  | 'lastMirrorAt'
  | 'lastMirrorError'
  | 'dbBytes'
  | 'walBytes'
  | 'hookDeliveries'
  | 'transcriptRetention'
>;

export interface BuildServerOptions {
  /** Mandatory auth token (already validated by loadConfig). */
  readonly token: string;
  /** Current schema version, surfaced by /api/health. */
  readonly schemaVersion: number;
  /** SSE heartbeat interval; small in tests, ~15s in production. */
  readonly heartbeatIntervalMs?: number;
  /** SSE reconnect hint sent as the `retry:` field. */
  readonly sseRetryMs?: number;
  /**
   * Per-subscriber outbound backlog above which the stream is dropped, in
   * bytes. See `MAX_STREAM_BACKLOG_BYTES` for why a bound has to exist.
   */
  readonly maxStreamBacklogBytes?: number;
  /**
   * Request logging: false (default) is off, true is 'info', a level string
   * is that level (config.logLevel, DASHBOARD_LOG_LEVEL).
   */
  readonly logger?: boolean | LogLevel;
  /**
   * Open, migrated database handle (WP-U2). When absent, the read API routes
   * are not registered and unknown /api/* paths 404 exactly as before.
   */
  readonly db?: SqliteDatabase;
  /**
   * Realtime hub whose published events fan out to /api/stream subscribers
   * (WP-U1). The orchestrator shares ONE hub between ingest and this server;
   * when absent a private hub is constructed so the stream still works.
   */
  readonly hub?: RealtimeHub;
  /**
   * Read-only corpus seam for the WP-C4/C5 cost-analysis endpoint. When
   * absent, that endpoint replies 503 and every other route is unaffected.
   */
  readonly substrateProvider?: SubstrateProvider;
  /**
   * Cumulative ingest skip counters (review H-2): a skipped corpus file
   * freezes that session's dollar totals, so the running total must be
   * visible without log access. When absent (a server built without ingest
   * wiring) /api/health omits the field rather than faking a zero.
   */
  readonly skipCounters?: () => Readonly<Partial<Record<SkipReason, number>>>;
  /**
   * Boot ingest phase (review M-16). The composition root now binds the
   * listening socket BEFORE the startup replay tick, so there is a real window
   * in which the server answers but the corpus is still being re-read —
   * /api/health names it 'replaying' so a probe can tell "warming up" from
   * "startup pass finished". 'idle' does not mean the pass succeeded: a replay
   * that could not read the corpus also ends in 'idle'. When absent (a server
   * built without ingest wiring, or booted with ingest off) the field is
   * omitted rather than faking a phase.
   */
  readonly ingestPhase?: () => 'replaying' | 'idle';
  /**
   * Wall-clock duration of the last completed watcher pass (review M-15).
   * Returns null while no pass has finished yet; /api/health then omits the
   * field — a fake 0 would read as "instant poll", the wrong fact. When the
   * seam itself is absent (a server built without ingest wiring) the field is
   * likewise omitted.
   */
  readonly tickDurationMs?: () => number | null;
  /**
   * Scheduled poll intervals the adaptive back-off (OPS-16) skips after the
   * last pass. Reported only alongside `lastTickDurationMs`: before a pass has
   * finished there is no back-off to describe, so the field is omitted then too.
   */
  readonly pollBackoffIntervals?: () => number;
  /**
   * Messages the M-12 cross-session ownership rule has skipped since boot. A
   * collision means real spend that this session's rows deliberately do NOT
   * carry (it is already counted once, under the session that ingested the
   * message first), so an operator comparing two sessions' totals needs to know
   * it happened; until now it existed only as a stderr line. When the seam is
   * absent the field is omitted; when it is present, a genuine 0 is reported.
   */
  readonly usageCollisions?: () => number;
  /**
   * Sessions the corpus has that ingest could not store, surfaced on
   * /api/health and as the `coverage` disclosure on /api/cost/summary.
   *
   * `reportIngestFailure` argues, correctly, that one poisoned session must not
   * make `status` anything but 'ok' — a server that is correctly surviving a bad
   * transcript is healthy. This does not contradict that: `status` stays 'ok'
   * and the failure is reported as a COUNT, exactly as `ingestSkips` and
   * `crossSessionUsageCollisions` already are. What the per-failure log line and
   * SSE event cannot do is answer the question an operator asks later — "is what
   * I am looking at complete?" — because both are moments, and this is a
   * standing fact. When absent (a server built without ingest wiring) both
   * fields are omitted rather than faking a zero.
   */
  readonly ingestExclusions?: () => {
    readonly failing: number;
    readonly quarantined: number;
    readonly stale: number;
  };
  /**
   * Whether ingest rejected a session (and why), so the per-session read
   * routes can answer 409 instead of a misleading 404. See
   * api/ingest-rejections.ts. Absent on a server built without ingest wiring.
   */
  readonly ingestRejection?: (sessionId: string) => IngestRejection | undefined;
  /** LIM-2: Claude Code's auto-compact settings, read once at boot, for /api/context. */
  readonly autoCompact?: AutoCompactSettings;
  /**
   * R11 / OPS-5: operational state for /api/health — last tick time, corpus
   * trouble, last backup, DB/WAL size, hook delivery counters. The composition
   * root returns only the fields it knows; an absent field is omitted, never
   * faked. Absent on a server built without that wiring.
   */
  readonly operationalHealth?: () => OperationalHealth;
  /**
   * OPS-20: the process's own resident memory and event-loop lag
   * (self-metrics.ts). When wired, /api/health also carries `sseClients`, the
   * open stream count this server holds. Absent on a server built without
   * that wiring, so all four fields are omitted.
   */
  readonly selfMetrics?: () => SelfMetrics;
  /**
   * R13: the format-drift census over the stored sessions (db/format-drift.ts).
   * Absent on a server built without that wiring, so the field is omitted.
   */
  readonly formatDrift?: () => FormatDriftDto;
  /**
   * Directory holding the built SPA, served from this same loopback origin so
   * the product is one command and one port. When absent no static route is
   * registered at all and every non-API path 404s exactly as before, which is
   * what keeps the API-only harnesses in the test suite unchanged. The
   * composition root always passes it (see config.webRoot).
   */
  readonly webRoot?: string;
  /**
   * Extra exact origins the /api/stream same-origin check admits (C-2,
   * `DASHBOARD_ALLOWED_ORIGINS`, validated by loadConfig). Absent or empty is
   * the loopback-only check.
   */
  readonly allowedOrigins?: readonly string[];
}

const STREAM_PATH = '/api/stream';

/** Body of the SEC-4 Host-allowlist refusal; names the header, echoes nothing. */
const MISDIRECTED_MESSAGE = 'Unrecognized Host header.';

/**
 * Ceiling on one subscriber's un-flushed outbound bytes, past which its stream
 * is closed.
 *
 * `raw.write()` on a socket the peer has stopped reading does not fail and does
 * not block - it buffers, in the server's heap, without limit. A laptop that
 * suspends mid-stream, a tab throttled to a stop, an SSH tunnel whose far end
 * died without a FIN: none of these produce a 'close' event, so nothing in the
 * fan-out ever reaps them, and every subsequent frame is appended to a backlog
 * for a reader that will never arrive. On a dashboard that fans out an event
 * per ingest tick, that grows for as long as the process lives. Unbounded
 * memory held for a dead peer is the failure mode being closed here.
 *
 * Dropping is safe precisely because SSE is a reconnecting transport: the
 * `retry:` field is written before any frame, so a browser that is merely slow
 * comes back on its own and the read API re-establishes its view. A client
 * cannot be repaired by holding its backlog - it can only be waited for, and
 * waiting is what costs the memory. 1 MiB is roughly a thousand event frames
 * behind: far past "briefly busy", far short of anything a healthy reader hits.
 */
const MAX_STREAM_BACKLOG_BYTES = 1024 * 1024;

/** The subset of a request the log serializer reads. */
interface LoggableRequest {
  readonly method: string;
  readonly url: string;
}

/**
 * Request log serializer that scrubs the SSE `?token=` before it reaches any
 * log sink - the token can legitimately appear in the stream URL (EventSource
 * cannot set headers), so request logging must redact it.
 */
export function redactedRequestSerializer(request: LoggableRequest): {
  method: string;
  url: string;
} {
  return { method: request.method, url: redactTokenInUrl(request.url) };
}

/**
 * Build the Fastify `logger` option. Logging is OFF by default; when enabled,
 * the request serializer redacts the token so it never lands in a log line.
 */
export function buildLoggerOptions(logger: boolean | LogLevel): FastifyServerOptions['logger'] {
  if (logger === false || logger === 'silent') {
    return false;
  }
  return {
    level: logger === true ? 'info' : logger,
    serializers: { req: redactedRequestSerializer },
  };
}

/** `Bearer ` followed by the token; the scheme name matches in any case. */
const BEARER_PREFIX = /^bearer /i;
const BEARER_SCHEME_LENGTH = 'Bearer '.length;

/**
 * Extract the presented token: `Authorization: Bearer <token>` everywhere;
 * the SSE stream may also use `?token=` because EventSource cannot set
 * headers. Returns undefined when no credential is presented.
 */
function extractToken(request: FastifyRequest, allowQueryToken: boolean): string | undefined {
  const header = request.headers.authorization;
  // RFC 7235 section 2.1: the auth-scheme name is case-insensitive, so
  // `bearer`, `Bearer` and `BEARER` all name the same scheme. Only the scheme
  // is folded; the token itself is still compared byte-exact (timing-safe).
  if (typeof header === 'string' && BEARER_PREFIX.test(header)) {
    return header.slice(BEARER_SCHEME_LENGTH);
  }
  if (allowQueryToken) {
    // Fastify's `request.url` is a getter over `request.raw.url` - the SAME
    // string, but typed `string` rather than `string | undefined`, because the
    // router cannot dispatch a request that carries no URL. Reading it here
    // instead of reaching through `.raw` removes a `?? ''` arm that no test
    // could ever drive, so the branch figure stays a measurement rather than an
    // estimate. (Suppressing it with an ignore pragma would have been the other
    // option, and the wrong one: it drops BOTH arms from the denominator.)
    const url = request.url;
    const queryStart = url.indexOf('?');
    if (queryStart !== -1) {
      const queryToken = new URLSearchParams(url.slice(queryStart + 1)).get('token');
      if (queryToken !== null) {
        return queryToken;
      }
    }
  }
  return undefined;
}

export function buildServer(options: BuildServerOptions) {
  const { token, schemaVersion } = options;
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 15_000;
  const sseRetryMs = options.sseRetryMs ?? 3_000;
  const maxStreamBacklogBytes = options.maxStreamBacklogBytes ?? MAX_STREAM_BACKLOG_BYTES;
  const hub = options.hub ?? new RealtimeHub();

  // SEC-7: the body and path-parameter limits are set, not inherited, so they
  // are visible and tested.
  const app: FastifyInstance = Fastify({
    logger: buildLoggerOptions(options.logger ?? false),
    bodyLimit: MAX_REQUEST_BODY_BYTES,
    // The router answers a longer path parameter with 414 before any schema
    // runs; Fastify's own default is 100. It lives under `routerOptions`: the
    // top-level spelling is deprecated in Fastify 5 (FSTDEP022).
    routerOptions: { maxParamLength: MAX_ID_LENGTH },
  });
  const typed = app.withTypeProvider<TypeBoxTypeProvider>();

  // Uniform error contract for ROOT-scope routes. The hook receiver is
  // registered on this scope by the composition root (index.ts), OUTSIDE the
  // apiRoutes plugin whose scoped setErrorHandler covers only its own
  // encapsulation - without this handler a throwing event-store append
  // (SQLITE_BUSY/FULL, I/O) fell through to Fastify's default handler and
  // leaked the raw driver message in a shape matching no declared schema.
  // 5xx details stay server-side: the raw error goes to the log (a no-op
  // sink when logging is off), never to the client.
  // Fastify's default 404 handler logs `Route <METHOD>:<url> not found` as a
  // plain message, which bypasses the redacting `req` serializer - so an
  // unrouted `POST /api/stream?token=...` wrote the token into the log (and
  // echoed it in the body). This handler logs nothing and echoes nothing.
  app.setNotFoundHandler((_request, reply) => {
    void reply.code(404).send({ error: NOT_FOUND_MESSAGE });
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const statusCode = error.statusCode ?? 500;
    let message = error.message;
    if (statusCode >= 500) {
      request.log.error(error);
      message = 'Internal server error.';
    }
    void reply.code(statusCode).send({ error: message });
  });

  // R18 / SEC-3: hardening headers on every response that goes through
  // `reply.send` - routes, static files, errors, 404s and the 421 below. The
  // hijacked SSE stream writes its own head and adds the same set there.
  app.addHook('onSend', async (_request, reply, payload) => {
    void reply.headers(SECURITY_HEADERS);
    return payload;
  });

  // R18 / SEC-4: Host allowlist against DNS rebinding, ahead of the token gate
  // and for EVERY route - the static SPA included, which is unauthenticated
  // and so the one thing a rebinding page could otherwise load and probe. 421
  // Misdirected Request: the request reached a server that is not the one its
  // Host names. See `isAllowedHost` for why only the hostname is compared.
  app.addHook('onRequest', async (request, reply) => {
    if (!isAllowedHost(request.headers.host, options.allowedOrigins)) {
      return reply.code(421).send({ error: MISDIRECTED_MESSAGE });
    }
  });

  // Security gate - registered before ANY route so no /api/* route can ever
  // be reached unauthenticated.
  //
  // Authorize on the ROUTED path, never on the raw request URL. Fastify runs
  // onRequest AFTER routing, so `request.routeOptions.url` is the matched route
  // pattern (e.g. '/api/stream'). find-my-way percent-decodes the path before
  // matching, so gating on a raw-URL prefix check is bypassable with a request
  // like `/%61pi/health` (which the raw check reads as non-/api but the router
  // decodes to `/api/health`); the routed pattern is immune to that mismatch.
  app.addHook('onRequest', async (request, reply) => {
    const routedPath = request.routeOptions.url;
    if (routedPath === undefined || !routedPath.startsWith('/api/')) {
      return;
    }
    const isStream = routedPath === STREAM_PATH;
    if (isStream) {
      // Same-origin check first: a foreign Origin is rejected outright (403),
      // token or not - the browser attack surface is closed before auth.
      const localPort = request.raw.socket.localPort ?? 0;
      if (!isAllowedOrigin(request.headers.origin, localPort, options.allowedOrigins)) {
        return reply
          .code(403)
          .send({ error: 'Cross-origin access to the event stream is forbidden.' });
      }
    }
    const presented = extractToken(request, isStream);
    if (presented === undefined || !timingSafeTokenEqual(presented, token)) {
      return reply.code(401).send({ error: 'Unauthorized.' });
    }
  });

  typed.get('/api/health', { schema: { response: { 200: HealthSchema } } }, async () => {
    // "No pass yet" and "no seam" both OMIT the field — never a fake number.
    const lastTickDurationMs = options.tickDurationMs?.() ?? null;
    const exclusions = options.ingestExclusions?.();
    return {
      // Owner decision (2026-10-01): the server listens BEFORE the startup
      // replay and says so here, so a client can show "replaying, please wait"
      // instead of an error. Not a failure state: data endpoints answer, but
      // figures are incomplete until this turns 'ok'. No seam, no replay: 'ok'.
      status: options.ingestPhase?.() === 'replaying' ? ('replaying' as const) : ('ok' as const),
      schemaVersion,
      ...(options.skipCounters === undefined ? {} : { ingestSkips: options.skipCounters() }),
      ...(options.ingestPhase === undefined ? {} : { ingest: options.ingestPhase() }),
      ...(lastTickDurationMs === null ? {} : { lastTickDurationMs }),
      ...(lastTickDurationMs === null || options.pollBackoffIntervals === undefined
        ? {}
        : { pollBackoffIntervals: options.pollBackoffIntervals() }),
      ...(options.usageCollisions === undefined
        ? {}
        : { crossSessionUsageCollisions: options.usageCollisions() }),
      ...(exclusions === undefined
        ? {}
        : {
            sessionsExcluded: exclusions.failing,
            sessionsQuarantined: exclusions.quarantined,
          }),
      ...options.operationalHealth?.(),
      // `activeStreams` is declared below with the stream route; this runs
      // only on a request, after the whole server is built.
      ...(options.selfMetrics === undefined
        ? {}
        : { ...options.selfMetrics(), sseClients: activeStreams.size }),
      ...(options.formatDrift === undefined ? {} : { formatDrift: options.formatDrift() }),
    };
  });

  // Active SSE connections, so server shutdown closes them promptly.
  const activeStreams = new Set<() => void>();

  typed.get(STREAM_PATH, (request, reply) => {
    // Fastify serves HEAD for every GET through the GET handler. A hijacked
    // stream has no response to HEAD: it would hang the probe, hold its socket
    // and leak a hub subscriber per request. Refuse before the hijack; the
    // `/api/*` auth hook has already run, so this leaks nothing to a stranger.
    if (request.method === 'HEAD') {
      return reply.code(405).header('allow', 'GET').send();
    }
    // SSE (CD-5: the canonical realtime transport - never WebSocket).
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
      ...SECURITY_HEADERS,
    });
    raw.write(`retry: ${sseRetryMs}\n\n`);
    let closed = false;
    // Both declared before `write` can run: the replay inside `hub.subscribe`
    // writes through `write`, which may reap the stream - and so run `close`,
    // which reads both - before `subscribe` has returned. A `const` assigned
    // later would still be in its temporal dead zone at that moment.
    let unsubscribe = (): void => {};
    let heartbeat: ReturnType<typeof setInterval> | undefined = undefined;
    /**
     * One frame out, plus the backlog check that bounds a stalled peer.
     *
     * The check is AFTER the write, not before: a subscriber is judged on the
     * backlog it has actually accumulated, so a single large frame is never
     * refused - it goes out, and only a peer that then fails to drain it is
     * dropped. Reaping runs through the same `close` as a clean disconnect,
     * which is what makes the drop complete rather than partial: unsubscribing
     * alone would stop the frames while leaving the heartbeat timer and the
     * `activeStreams` entry alive, i.e. a leak in place of a leak.
     */
    const write = (chunk: string): void => {
      raw.write(chunk);
      if (raw.writableLength > maxStreamBacklogBytes) {
        // `discardBacklog`, because this is the one caller reaping a peer that
        // is provably not draining - see `close` for why `end()` cannot free it.
        close(true);
      }
    };
    // Subscribe BEFORE the ': connected' comment goes out: a client that has
    // seen 'connected' is provably subscribed to hub fan-out already.
    //
    // WP-U1 "resumable" (2026-09-26): EventSource sends `Last-Event-ID` on its
    // own reconnect, and the hub replays the buffered frames after it before
    // live fan-out resumes. Anything that is not a plain decimal id is ignored
    // rather than guessed at - the stream then behaves exactly as a fresh one.
    unsubscribe = hub.subscribe(write, parseLastEventId(request.headers['last-event-id']));
    if (closed) {
      // Reaped by the replay itself (a backlog past the bound): the stream is
      // already torn down, so it must not stay subscribed to live fan-out.
      unsubscribe();
      return;
    }
    raw.write(': connected\n\n');
    heartbeat = setInterval(() => {
      // The heartbeat is the reaper for an IDLE stalled peer: with no events
      // to fan out, nothing else would ever call `write`, so a dead socket
      // holding a backlog would sit unexamined until the next ingest tick -
      // or forever, on a quiet corpus.
      write(': heartbeat\n\n');
    }, heartbeatIntervalMs);
    /**
     * Tear one stream down exactly once.
     *
     * A function DECLARATION, not a const: `write` above reaps through it and
     * is defined first, so `close` has to be hoisted into that closure.
     *
     * `discardBacklog` decides between the two ways a socket can be released,
     * and the distinction is the whole point of the backlog bound. `end()`
     * QUEUES a FIN behind whatever is still unsent; on a peer that has stopped
     * reading, nothing is ever sent, so the FIN never leaves, the socket stays
     * open and the buffered frames stay on the heap - the reap would unsubscribe
     * the stream and reclaim none of the memory it was triggered to reclaim.
     * `destroy()` drops the buffer and the socket immediately, which is the only
     * outcome that makes the bound mean anything.
     *
     * It is NOT the default. The other two callers are the peer's own 'close'
     * event - where the socket is already gone and `end()` is simply the tidy
     * release - and the shutdown sweep, where a peer that IS draining should be
     * allowed the frames already written to it rather than have them truncated.
     * Neither has a backlog to discard, so neither pays `destroy()`'s cost.
     */
    function close(discardBacklog = false): void {
      // Idempotent: reaping and the peer's own 'close' event can both fire,
      // and a second `unsubscribe()` on an already-dropped stream would be a
      // no-op only by luck of the hub's implementation.
      if (closed) {
        return;
      }
      closed = true;
      unsubscribe();
      clearInterval(heartbeat);
      activeStreams.delete(close);
      if (discardBacklog) {
        raw.destroy();
      } else {
        raw.end();
      }
    }
    activeStreams.add(close);
    // Wrapped, not passed directly: the 'close' event hands its listener no
    // arguments today, but a bare `close` would silently start discarding
    // backlogs the day it hands one a truthy first argument.
    request.raw.on('close', () => {
      close();
    });
  });

  // `preClose`, not `onClose`: fastify's own close step (`server.close()`, which
  // waits for every open connection) runs before user `onClose` hooks. Up to
  // 5.10 the default `forceCloseConnections: 'idle'` also tore down active
  // sockets; since 5.12 it closes idle ones only. A live SSE stream never ends on
  // its own, so ending the streams in `onClose` deadlocks `app.close()`.
  app.addHook('preClose', (done) => {
    for (const close of [...activeStreams]) {
      close();
    }
    done();
  });

  // Read API routes exist only when a database handle was provided; they are
  // registered INSIDE this scope, so the auth gate above covers all of them.
  if (options.db !== undefined) {
    void app.register(apiRoutes, {
      db: options.db,
      substrateProvider: options.substrateProvider,
      ingestExclusions: options.ingestExclusions,
      ingestRejection: options.ingestRejection,
      autoCompact: options.autoCompact,
    });
  }

  // The built SPA, on the same origin as the API. Registered LAST and outside
  // the auth gate on purpose:
  //  - the gate above keys on the ROUTED pattern and returns early for anything
  //    that is not '/api/...', so these routes are reached unauthenticated by
  //    design - the HTML shell holds no secret, and a browser cannot present a
  //    Bearer header for the page it is still loading (see http/static-site.ts);
  //  - registration order does not affect matching (Fastify prefers a static
  //    route over the wildcard however they were added), so /api/health and
  //    /api/stream keep their own handlers and their own gate. The wildcard
  //    additionally refuses every path whose first segment is 'api', so an
  //    unregistered /api/... can never be answered off the filesystem.
  if (options.webRoot !== undefined) {
    registerStaticSite(app, { webRoot: options.webRoot });
  }

  return app;
}
