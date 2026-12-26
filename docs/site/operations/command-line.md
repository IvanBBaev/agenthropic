# Reading usage from the terminal

Three commands print what the dashboard's API serves, for a terminal or for a script:

| Command | Shows | Reads |
|---|---|---|
| `pnpm run cli today` | today's tokens and cost per model, and the sessions active now | `/api/cost/summary`, `/api/sessions` |
| `pnpm run cli sessions` | the sessions, filtered and sorted | `/api/sessions` |
| `pnpm run cli top` | the agents with the most tokens, or the sessions with the highest cost | `/api/cost/top-agents`, `/api/cost/summary` |

Run them from the repository root while the server is running. They only read: they write no
file, start no program and change nothing on the server.

```
Today, 2026-07-11 (UTC)

MODEL               TOKENS      COST
claude-fable-5     200,000    $10.00
claude-sonnet-5  1,000,000    $10.00
all models       1,200,000    $20.00
Sessions with usage today: 2.

Active now: 1 working, 0 waiting.
SESSION  STATUS   LAST ACTIVITY         AGENTS     TOKENS    COST  PROJECT  TITLE
a1       working  2026-07-11T02:00:00Z       2  2,000,000  $20.00  proj-a   Fix the build
Tokens and cost are of the whole session, not of today.
```

## Before you run them

The shell needs the same `DASHBOARD_TOKEN` as the server, and `DASHBOARD_PORT` when the
server does not use the default port, 7341. If a command gets no answer,
[`pnpm run cli doctor`](doctor.md) says what is wrong.

## `today`

Today is the current **UTC** day, as in every cost figure of the dashboard, so it can start
or end some hours away from your own midnight.

A session is active when its own status is `working` or `waiting`. A session with another
status is not listed, even if one of its subagents is still working. At most 50 sessions of
each status are listed; the counts are complete.

## `sessions`

| Option | Meaning |
|---|---|
| `--status <status>` | `working`, `waiting`, `completed`, `error` or `unknown` |
| `--search <text>` | part of a session id, a title or a project |
| `--project <slug>` | one project, by its exact slug |
| `--from <day>`, `--to <day>` | last active on these UTC days (`YYYY-MM-DD`), both included |
| `--sort <key>` | a sort key of the API; `pnpm run cli sessions --help` lists them. The default is `recent` |
| `--limit <n>`, `--offset <n>` | the part of the list to print: 1 to 200 sessions, 50 by default |

## `top`

`pnpm run cli top` ranks agents by **tokens**; `pnpm run cli top sessions` ranks sessions by
**cost**. Each order is the only one its route serves, and the last lines of the output name
it. Both take `--from`, `--to` and `--project`, which here select the usage that is counted,
and `--limit` (10 by default, at most 100 agents or 50 sessions).

## Reading the figures

Tokens and dollars are printed as the API serves them.

| Mark | Meaning |
|---|---|
| `>=` | the real figure is higher: usage is missing from it, or some of the tokens have no price |
| `no price` | no price is known for the tokens, so there is no cost to print |
| `-` | the API has no value for this field |

- The API does not say per agent whether usage is missing, so the token figures of
  `top agents` never carry a `>=`.
- Usage whose transcript line has no time belongs to no day. When you ask for days it is
  left out, and its tokens are named in a line of their own.
- "The figures can be too low" lists what could not be read. Those counts are over all days,
  not only the ones you asked for.

## In a script

`--json` prints the served payload instead of the table: the whole answer for `sessions` and
`top agents`, the relevant part of the cost summary for `top sessions`, and both parts, as
`usage` and `active`, for `today`. Use `--silent`, because `pnpm run` prints a banner to the
same stream:

```bash
pnpm --silent run cli sessions --status error --json
```

| Exit code | Meaning |
|---|---|
| 0 | the answer was printed |
| 1 | there is no answer: the server is not running, refused the token or failed |
| 2 | the command line was not understood |

With 1 or 2 these commands print the reason to stderr and nothing to stdout.

## What they do with the token

The same as `doctor`: it is sent only to `127.0.0.1`, redirects are refused, nothing is asked
when Node is told to use a proxy, and it is never printed. A value that was not understood is
not repeated in the message either, in case it was a pasted secret.

Titles and project names are printed without terminal control characters, so a stored name
cannot move the cursor or change the colors. In `--json` they are escaped instead.

## See also

- [Checking an installation with `doctor`](doctor.md)
- [Configuration](../usage/configuration.md)
