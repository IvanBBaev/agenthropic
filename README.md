# agenthropic

<!-- badges:start -->

[![CI](https://img.shields.io/github/actions/workflow/status/IvanBBaev/agenthropic/ci.yml?branch=main&style=flat-square&logo=githubactions&logoColor=white&label=CI)](https://github.com/IvanBBaev/agenthropic/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-22-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

<!-- badges:end -->

A self-hosted, local-first dashboard for **Claude Code agent and subagent activity**:
which agents ran, who spawned whom, and what each one cost. It runs on your own machine,
with no cloud dependency and no telemetry.

It reads the JSONL transcripts under `~/.claude/projects` as the source of truth and
stores them in SQLite. On top of that it shows two things:

- the **persisted subagent DAG**: every subagent is a queryable row with its parent, not a
  tree rebuilt in the browser;
- **dollar-accurate cost**: tokens read from the transcripts (never estimated) × a dated
  price per model.

Lifecycle hooks are optional. They only report liveness (working, waiting, completed) and
can never create or re-parent a node.

## Quickstart

agenthropic is not on npm. You clone it and run it from source. It needs **Node 22**
(only 22) and pnpm through corepack.

```sh
git clone https://github.com/IvanBBaev/agenthropic.git && cd agenthropic
nvm use && corepack enable && pnpm install
mkdir -p ~/.config/agenthropic && (umask 077 && openssl rand -hex 32 > ~/.config/agenthropic/token)
echo 'export DASHBOARD_TOKEN="$(cat ~/.config/agenthropic/token)"' >> ~/.zshrc && source ~/.zshrc
pnpm start
```

Then open <http://127.0.0.1:7341> and paste the token (`echo "$DASHBOARD_TOKEN"`). The
browser keeps it in `sessionStorage` only, so you paste it again after closing the tab.
`pnpm start` builds the dashboard and serves it and `/api` from one loopback process.

The token is mandatory (at least 16 characters); the server refuses to start without it.
It lives in your shell profile because the hooks must see the same value as the server.
Otherwise every hook delivery gets a 401, and you are never told.

**Next steps:**

- [Running guide](docs/site/guide/running.md): every environment variable, the launchd
  service, the hot-reload developer path, and troubleshooting.
- Wire the hooks, so a status changes as soon as an agent stops:
  `node hooks/install.mjs --out /path/to/project/.claude/settings.json` (`--dry-run` to
  preview). See [the hooks installer](docs/site/usage/hooks-installer.md).
- [Using the dashboard](docs/site/usage/dashboard.md) and the
  [API reference](docs/site/usage/api.md).

## Why hooks matter

Hooks are optional. Most endings are read from the files Claude Code writes: a subagent's
sidecar, its parent's transcript and its own last record say that it `completed` or ended
in an `error`, and a main agent whose last message ended its turn is `waiting`.

A hook reports the same thing at once: `SubagentStop` turns a subagent `completed`, and
`Stop` turns a main agent `waiting`. An agent whose ending is in no file and no hook ages
to `unknown` after the watchdog window (default 10 minutes). The dashboard does not claim
an ending that nobody observed, and it prints where each status came from.

## What it refuses to report

When a number is not known, agenthropic says nothing rather than zero:

- A health field that has no reading yet is **omitted**, not set to `0`.
- An unreadable transcript is counted as a skip, with its reason.
- A subagent whose spawn parent cannot be resolved stays an **orphan**. No parent is
  invented to make the tree look complete.
- Tokens for a model with no price row are counted as **unpriced**, not priced at `$0`.
- Delegation savings are marked as an estimate (`~`). Subagents that cannot be compared
  are excluded and counted next to the estimate.

## Status

**v1.0.0.** The release checklist is [`RELEASE.md`](RELEASE.md), the change log is
[`CHANGELOG.md`](CHANGELOG.md), and tagged releases are on the
[Releases page](https://github.com/IvanBBaev/agenthropic/releases). No package is published to npm: run agenthropic from a
checkout, as in the Quickstart.

What v1.0.0 runs:

- token-gated loopback server;
- SQLite in WAL mode, with daily backups and a verified restore;
- JSONL replay and tail-follow ingest;
- the subagent DAG;
- the cost engine, with dated pricing and an operator pricing CLI;
- the hook receiver and its installer;
- SSE live updates;
- the dashboard: live status, session tree, global DAG, cost flow.

On `main` since then, not in a tagged release yet (the `[Unreleased]` section of
[`CHANGELOG.md`](CHANGELOG.md) has the full list):

- a System page and a status strip on every view: ingest, corpus, backup and hook health,
  the outcome and duration of the recorded hook runs, and whether the dashboard's own hooks
  reach it;
- a Limits page: tokens, requests and working agents per minute over all sessions, how much
  context the requests of each agent carried, the usage limits that were reached, the usage
  windows open now, and the context compactions;
- a timeline of one session: its tool calls per agent, with compactions and limits marked;
- where the time of a session went, how long its parallel agents took beside the wall clock,
  and the tokens and cost of each prompt;
- which agents and which sessions sent messages to each other, and which session another one
  was resumed, compacted or started from;
- on System, how long tool calls took, which MCP servers did not come up, and which tool calls
  were refused;
- sessions named by the title you gave them in Claude Code, and their agent names;
- how each subagent was started (a fork, in a worktree, in the background), the workflow runs
  of a session by phase, and its linked pull requests and git operations;
- search, filters and ordering on Live and Sessions, search and filters on the global DAG,
  and sortable cost tables;
- the details of one agent, opened from the session tree or the DAG;
- a "Waiting for your answer" band, the open tool call of a working agent, an estimate of
  when the prompt cache of a live session expires, and the source of every status;
- models and hook events per session; the token split, the cache hit ratio, pricing drift
  and delegation leakage on Cost;
- usage by skill, agent type, request source, effort level, MCP server and MCP tool, with
  the models of each row;
- a label beside the dollars on the pages, in the terminal commands and in the CSV files
  (`cost_basis`) that says what they are (an API bill, an API-equivalent value, mixed, or not
  recorded), and a switch on Cost that shows tokens first;
- a warning on System when Claude Code is set to delete transcripts early;
- terminal commands: [`pnpm run cli doctor`](docs/site/operations/doctor.md), a read-only
  check of the setup, and
  [`today`, `sessions`, `top` and `limits`](docs/site/operations/command-line.md);
- a [status line script](hooks/README.md#status-line-segment) for Claude Code, which you add
  to your own settings.

The first start after an upgrade from `v1.0.0` re-reads the whole corpus once (schema
migration 44, replay revision 15). Until it ends, the header says that the server is
replaying the corpus.

An opt-in Telegram alerting core is in the tree. It is off unless
`DASHBOARD_ALERTS_CONFIG` is set.

Honest limits:

- Spike-derived accuracy numbers are **PROVISIONAL**. The hierarchy-accuracy gate is
  **NOT CERTIFIED**, because no session has been hand-labelled.
- "Under 30 seconds to understand a session" is the design goal. It has never been timed.
- CI requires the `ci` check on `main`. This blocks merges by contributors but not direct
  pushes by the sole maintainer
  ([why](docs/site/contributing/decisions/README.md#a-standing-correction-merge-blocking)).

## Security

- Binds `127.0.0.1` only; this cannot be configured.
- No browser-driven subprocess spawner.
- The auth token is mandatory and compared in constant time.
- The SSE stream checks the request origin.
- No outbound network calls, except the opt-in Telegram sink.
- Remote access only through an SSH or Tailscale tunnel.

agenthropic never writes to the transcripts: the filesystem port it reads them through has
no write operation at all.

Report vulnerabilities as described in [`SECURITY.md`](SECURITY.md). For the full model,
see [security/model.md](docs/site/security/model.md).

## Documentation

- Docs site: <https://ivanbbaev.github.io/agenthropic/>. The source is in
  [`docs/site/`](docs/site/).
- Contributing: [`CONTRIBUTING.md`](CONTRIBUTING.md).
- Design record: [`docs/analysis/`](docs/analysis/), entry point
  [`PROJECT-STATE-2026-07-06.md`](docs/analysis/PROJECT-STATE-2026-07-06.md).
- Tracker: [`TODO.md`](TODO.md). Milestones: [`DONE.md`](DONE.md).

## Support

agenthropic is built in my own time. If it is useful to you, you can support it:

- **[GitHub Sponsors](https://github.com/sponsors/IvanBBaev)**: preferred, no platform fee.
- **[Ko-fi](https://ko-fi.com/ivanbbaev)**: also accepts PayPal.
- **[Donatree](https://donatr.ee/ivanbbaev/)**: no account needed.

[![Sponsor on GitHub](https://img.shields.io/badge/Sponsor-GitHub-ea4aaa?style=flat-square&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/IvanBBaev)
[![Support on Ko-fi](https://img.shields.io/badge/Ko--fi-Support-ff5e5b?style=flat-square&logo=kofi&logoColor=white)](https://ko-fi.com/ivanbbaev)
[![Donate via Donatree](https://img.shields.io/badge/Donate-Donatree-22c55e?style=flat-square&logo=liberapay&logoColor=white)](https://donatr.ee/ivanbbaev/)
