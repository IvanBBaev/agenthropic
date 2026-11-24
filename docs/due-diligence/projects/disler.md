# disler/claude-code-hooks-multi-agent-observability — **C−**

**Panel:** B+ (v1) / 2.7 (v2) · **Independent:** **C−** ▼▼ · **Role: teaching
example only.**

The most-starred candidate (**1,475★ / 385 forks**, vs the report's "~1,400 / 372"),
and the widest gap between its popularity and its fit for this use case. **No commits
since 2026-02-08.**

## Subagent data is not persisted as structure

- The hook **sends** `agent_id` / `agent_type`, but the **server drops them**
  (`db.ts:127`) — they survive only inside an opaque JSON blob, not as columns.
- Schema is a **single `events` table**: **no parent column**, and **no graph library
  anywhere** (grep finds no d3 / cytoscape / dagre / reactflow).
- "Trace every task handoff across the swarm" is, in reality, flat swim-lanes keyed on
  an application label. **No hierarchy is reconstructable** from what it stores.

## Quality & legal blockers

- **Zero tests.**
- **No license** — `private:true`, no `license` field → all-rights-reserved. A hard
  OPCⁿ blocker.
- Effectively **one real runtime dependency** (Vue) plus two dead deps.
- No commits since 8 Feb 2026.

## Security — not suitable for network exposure

- Unauthenticated `POST /events`; **CORS `*`**.
- **SSRF**: the server dials an arbitrary `responseWebSocketUrl` taken from the request
  payload (`index.ts:198-201`).
- The `.env` / key guard the report credited is **commented out**
  (`pre_tool_use.py:324-327`).

## The one thing it's good for

- `send_event.py` (~180 lines) is the **clearest teaching example** of the whole
  ingest pattern: hook → HTTP → SQLite → WebSocket → browser. Read it to learn the
  loop; do not build on it.

## Verdict

Popular and a clear introduction to the pattern, but without hierarchy, tests, a
license, recent activity or an exposure-safe server, it is not a base for this
project. Its hook script is the part worth studying. **C−.**
