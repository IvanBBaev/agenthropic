# Reading usage from the terminal

Four commands print what the dashboard's API serves, for a terminal or for a script:

| Command | Shows | Reads |
|---|---|---|
| `pnpm run cli today` | today's tokens and cost per model, and the sessions active now | `/api/cost/summary`, `/api/sessions` |
| `pnpm run cli sessions` | the sessions, filtered and sorted | `/api/sessions` |
| `pnpm run cli top` | the agents with the most tokens, or the sessions with the highest cost | `/api/cost/top-agents`, `/api/cost/summary` |
| `pnpm run cli limits` | the usage windows open now and the limits that were reached | `/api/limits/windows`, `/api/limits/hits` |

Run them from the repository root while the server is running. They only read: they write no
file, start no program and change nothing on the server.

```
Today, 2026-07-11 (UTC)

MODEL               TOKENS      COST  BASIS
claude-fable-5     200,000    $10.00  API-equivalent
claude-sonnet-5  1,000,000    $10.00  API-equivalent
all models       1,200,000    $20.00  API-equivalent
Sessions with usage today: 2.

Active now: 1 working, 0 waiting.
SESSION  STATUS   LAST ACTIVITY         AGENTS     TOKENS    COST  BASIS           PROJECT  TITLE
a1       working  2026-07-11T02:00:00Z       2  2,000,000  $20.00  API-equivalent  proj-a   Fix the build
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
| `--search <text>` | part of a session id, a title, an agent name or a project |
| `--project <slug>` | one project, by its exact slug |
| `--from <day>`, `--to <day>` | last active on these UTC days (`YYYY-MM-DD`), both included |
| `--sort <key>` | a sort key of the API; `pnpm run cli sessions --help` lists them. The default is `recent` |
| `--limit <n>`, `--offset <n>` | the part of the list to print: 1 to 200 sessions, 50 by default |

## `top`

`pnpm run cli top` ranks agents by **tokens**; `pnpm run cli top sessions` ranks sessions by
**cost**. Each order is the only one its route serves, and the last lines of the output name
it. Both take `--from`, `--to` and `--project`, which here select the usage that is counted,
and `--limit` (10 by default, at most 100 agents or 50 sessions).

## `limits`

`pnpm run cli limits` prints the five-hour and the seven-day usage window with what this
machine used in each, the last `/usage` answer on record, and the five latest limits that
were reached. It takes no option but `--json`.

Its exit code tells a script whether a limit is in force:

```bash
pnpm --silent run cli limits > /dev/null
case $? in
  0) echo "no recorded limit is in force" ;;
  3) echo "a limit is in force" ;;
  *) echo "no answer" ;;
esac
```

A limit is in force when its reset time is still ahead and either a request was refused, or
the last `/usage` answer said 100% or more. A limit of one model counts too. An exit code of
0 is **not** a promise that there is room left: Claude Code records neither the size of a
limit nor what is left of it, and a refusal recorded without a reset time cannot be judged.
The text names such refusals.

## Reading the figures

Tokens and dollars are printed as the API serves them.

| Mark | Meaning |
|---|---|
| `>=` | the real figure is higher: usage is missing from it, or some of the tokens have no price |
| `no price` | no price is known for the tokens, so there is no cost to print |
| `-` | the API has no value for this field |

- `BASIS` says what the dollars of the row are: `API bill`, `API-equivalent`, `payment not
  recorded`, or `mixed, not a bill` for a sum of more than one kind. These are the
  [labels of the Cost page](../usage/dashboard.md#what-the-dollars-are-and-leading-with-tokens).
  The cell is empty when the row has no tokens.
- The API does not say per agent whether usage is missing, so the token figures of
  `top agents` never carry a `>=`.
- Usage whose transcript line has no time belongs to no day. When you ask for days it is
  left out, and its tokens are named in a line of their own.
- "The figures can be too low" lists what could not be read. Those counts are over all days,
  not only the ones you asked for.

## In a script

`--json` prints the served payload instead of the table: the whole answer for `sessions` and
`top agents`, the relevant part of the cost summary for `top sessions`, both parts, as
`usage` and `active`, for `today`, and both answers, as `windows` and `hits`, for `limits`,
with the limits in force as `inForce`. Use `--silent`, because `pnpm run` prints a banner to the
same stream:

```bash
pnpm --silent run cli sessions --status error --json
```

| Exit code | Meaning |
|---|---|
| 0 | the answer was printed |
| 1 | there is no answer: the server is not running, refused the token or failed |
| 2 | the command line was not understood |
| 3 | only from `limits`: the answer was printed, and a recorded limit is in force |

With 1 or 2 these commands print the reason to stderr and nothing to stdout.

## In the Claude Code status line

`hooks/statusline.mjs` prints today's usage, the agents working now and the last limit
reached as one line. It is not a `cli` command and nothing installs it: you add it to your
own status line. The setup and the meaning of each part are in
[`hooks/README.md`](https://github.com/IvanBBaev/agenthropic/blob/main/hooks/README.md#status-line-segment).

## What they do with the token

The same as `doctor`: it is sent only to `127.0.0.1`, redirects are refused, nothing is asked
when Node is told to use a proxy, and it is never printed. A value that was not understood is
not repeated in the message either, in case it was a pasted secret.

The `TITLE` of a session is the title you gave it in Claude Code, or the generated one when
you gave none.

Titles and project names are printed without terminal control characters, so a stored name
cannot move the cursor or change the colors. In `--json` they are escaped instead.

## See also

- [Checking an installation with `doctor`](doctor.md)
- [Configuration](../usage/configuration.md)
