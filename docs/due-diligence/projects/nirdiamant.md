# NirDiamant/claude-watch — **C+**

**Panel:** C+ (v1) / 2.6 (v2) · **Independent:** **C+** = · **Role: possible complement;
one pattern worth reusing.**

The one project where the panel's grade holds. It ingests live tool-calls correctly
but renders them in the wrong shape for `agenthropic`.

## What it does

- Real live ingest: hook → `/api/events` → SQLite → WebSocket.
- Renders as a **flat chronological feed**, fronted by a static-config
  **"brain-scanner"** view — a regex keyword classifier rather than a semantic analysis.

## Why it's the wrong shape

- **No parent→child nesting; no `SubagentStop` handling.** There is no subagent
  hierarchy at all — the opposite of what `agenthropic` needs.
- Its only "AI" feature requires `ANTHROPIC_API_KEY` and **ships your files to
  Anthropic** to classify them.

## Quality & security

- **Zero tests.**
- **Command injection** in the snapshot name via a double-quoted `execSync` `$(...)`.
- **No LICENSE file**, though MIT is declared.

## The one pattern worth reusing

- Its **non-destructive run-checkpoint**: git `stash` + tag to snapshot working state
  around a run, without a destructive reset. A clean idea, portable to `agenthropic`'s
  session model.

## Verdict

Correct ingest, a visualisation that does not fit this use case, an AI feature that
sends file contents to a third-party API, and a command-injection path. A possible
complement, never a base. **C+.**
