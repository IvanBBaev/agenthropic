# Changelog

> Dates and content in this file are derived from the git history of `main`.

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Parallel agents.** A session with subagents has a Parallel agents panel under the tree: for
  each group of agents that one agent started within 5 seconds of each other, the sum of their
  durations, the wall clock, and the ratio of the two. A duration goes from first to last
  activity, so it includes waiting, and the page says so. A group with an agent that is still
  running has no ratio yet. The figures come from the session tree; there is no new route.
- **When the prompt cache expires.** The card of a live session shows the time left until its
  prompt cache runs out, counted from the last request of the main conversation and the
  lifetime its usage recorded (5 minutes, 1 hour or both). It counts down on the page's own
  clock and is marked as an estimate. A session whose last request used no cache, or whose
  lifetime was never recorded, shows nothing. `GET /api/sessions` carries it as `promptCaches`.
- **How a subagent was started.** A node of the session tree carries a letter for what
  changes how it is read: `F` a fork, `W` a worktree, `B` ran in the background; a list under
  the tree says the same in words. The agent drawer has a new part, **How it was started**:
  what the call asked for (background, model, effort, isolation) next to where the agent ran
  and which model its usage names, the worktree with its path and branch, and the recorded
  spawn depth. A thing that was not recorded is not shown, and never named as a default. The
  agents of `GET /api/sessions/:id/tree` carry it as `spawn`; the DAG and cost routes do not.
- **Workflow runs.** A session that ran a workflow has a Workflow runs panel: each run with its
  agents grouped by phase, their labels, whether a result was recorded, and the tokens and
  cost of each phase. Each agent opens its details. A run's name, status and duration are not
  recorded, and the panel says so. `GET /api/sessions/:id/workflows` serves it.
- **Where the time went.** The session page shows the wall clock of a session and the recorded time
  of the model, its retries and thinking, the tools, the hooks and compaction, each with its
  source. The parts overlap, so they are not added up, and a part that was not recorded is named
  as such, not shown as 0. `GET /api/sessions/:id/durations` serves it.
- **Git and pull requests.** A session with a linked pull request or a recorded git operation
  has a Git and pull requests panel: the pull requests that Claude Code linked to it, and the
  commits, pushes, merges, rebases and pull request actions that its tool results reported,
  each with its branch or pull request and its agent. The two lists can name the same pull
  request, so they are never added up. No commit id, message or command is stored.
  `GET /api/sessions/:id/git` serves it.
- **Usage per prompt.** A selected session has a Prompts panel: for each prompt its number, its
  time, what submitted it, and the tokens, cost, model calls, agents and models it reached.
  Usage whose records name no prompt is one row, so the rows add up to the session's total. The
  text of a prompt is not stored. Tool calls are not counted, because their records do not name
  a prompt. `GET /api/sessions/:id/prompts` serves it.
- **Messages between agents.** A session whose agents wrote to each other has a Messages between
  agents panel: sender, recipient, number of messages, what was said of their delivery, first and
  last. It is apart from the agent tree: a message never adds an agent or changes a parent. A
  recipient that is not a stored agent is shown as recorded, and a session read before messages
  were recorded says so instead of showing 0. No message text is stored.
  `GET /api/sessions/:id/messages` serves it.
- **Where a session came from.** A selected session has a Where it came from panel: whether it was
  resumed or compacted, and the sessions it derives from or that derive from it, such as one
  started as a subprocess. A session that is not in the database is named by its id. What the
  records cannot tell is said: a fork is not recorded, and neither are many compactions.
  `GET /api/sessions/:id/lineage` serves it.
- **What the dollars are, everywhere they are shown.** The labels of the Cost page ("API
  bill", "API-equivalent", "payment not recorded", "mixed, not a bill") now also stand beside
  the dollars on the Live and Sessions pages, in the agent drawer, "What changed since", the
  workflow runs and the DAG's hover titles. `today`, `sessions` and `top` have a `BASIS`
  column, the status line and the cost alert name the label, and each CSV file has a new last
  column, `cost_basis`. The API answers that carry dollars gain `credentialKind`, `/api/changes`
  gains `credentialTokens` in its totals and `/api/now` gains `today.costBasis`. No amount or
  token count changes. No migration.
- **`doctor` command.** `pnpm run cli doctor` checks an installation and reports: the
  token, the installed hooks, whether hooks are delivered (from `/api/health`), whether
  the program of each configured hook exists, the file modes of the database, journal and
  backups, and how long Claude Code keeps transcripts. It changes nothing, never prints
  the token or a hook's command line, and exits 1 when a check fails.
- **Status line segment.** `node hooks/statusline.mjs` prints one line for a Claude Code
  status line: the tokens and cost of the current UTC day, the agents working now and the
  last limit reached. It reads the running server on `127.0.0.1` with `DASHBOARD_TOKEN` and
  always exits 0. The installer does not wire it; see `hooks/README.md`.
- **`today`, `sessions` and `top` commands.** `pnpm run cli today` prints the usage and cost
  of the current UTC day and the sessions active now, `sessions` the sessions list with the
  filters and sort keys of the API, and `top` the agents with the most tokens or the
  sessions with the highest cost. They read the running server on `127.0.0.1` with
  `DASHBOARD_TOKEN`, change nothing, and print the served payload with `--json`.
- **`limits` command.** `pnpm run cli limits` prints the usage windows open now, the last
  `/usage` answer and the latest limits reached. For scripts, it exits 3 while a recorded
  limit is in force and 0 when none is; 1 and 2 still mean that there is no answer.
- **Session timeline.** A selected session has a Timeline panel: one row per agent with its
  tool calls on a shared time axis, errors and unanswered calls told apart, and marks for
  context compactions, usage limits and open questions. Stretches with no activity for more
  than 30 minutes are cut and listed. `GET /api/sessions/:id/timeline` serves it, up to about
  2000 calls a page, without any input, output or question text.
- **Session titles.** A session is now named by the title Claude Code generated for it
  (the `ai-title` records of the main transcript), in front of its short id, on the Live
  board, the Sessions list, the Cost page and the "Changed since" panel. The session
  search also matches the title. `title` is a new nullable field on the session summary,
  the cost summary's top sessions and the changed-session rows. It is stored by migration
  31 after the label storage rule: credential shapes masked, one line, at most 120
  characters. The first start after the upgrade re-reads the whole corpus once.
- **Your own session titles and agent names.** A session you gave a title in Claude Code is
  now named by it everywhere: the Live board, the Sessions list, the Cost page and its CSV,
  the "Changed since" and API errors panels, the global DAG, and the `today`, `sessions` and
  `top` commands. The generated title stays in the hover text. The Live board and the
  Sessions list also show the agent name of a session that has one. The session search
  matches all three. The API gains `customTitle` next to each session `title`
  (`sessionCustomTitle` in `/api/errors`) and `agentName` on `/api/sessions`. The top
  sessions CSV has a new `custom_title` column after `title`.
- **Global DAG: links to the sessions.** The label under an agent is now the title of its
  session, or the short session id when no title is recorded, and it opens that session in
  the Sessions view. The hover text has the id and the whole title. The same links are a
  list above the picture, for a reader who cannot click it. `/api/dag/global` gains
  `sessions`, one `{ id, title }` for each session the returned nodes belong to.
- **Global DAG: filters, search and a default range.** The DAG has a filter form: agent
  description, type or id, status, project, session and days of last activity.
  `/api/dag/global` takes the same as `q`, `status`, `project`, `session`, `from` and `to`,
  and returns `scope`, what it applied, and `counts.edgesAcrossScope`. **With no range
  asked it now covers the 90 days up to the newest activity, not the whole store**;
  `range=all`, or All time in the form, brings that back. An agent whose parent is filtered
  out is drawn without that edge and is never attached to another agent; the page says how
  many edges and parents are missing.
- **Agent names and models.** A subagent is now named by the short description its
  spawner gave it (read from the `agent-<hex>.meta.json` sidecar) instead of by its type
  alone, so several agents of one type in a session can be told apart: under the node in
  the session tree, in the node titles of the tree and the global DAG, in a "Names and
  models" list under the tree, and in the Cost page's burners table. Each agent also
  lists the models it ran on. `description` (nullable) and `models` (array) are new
  fields on every agent node of `/api/sessions/:id/tree` and `/api/dag/global`. The
  description is stored by migration 32 under the same label storage rule as the session
  title. `models` is not stored: it is read from the usage ledger, so it is what ran, not
  the alias a spawn asked for.
- **Agent details.** A click on an agent in the session tree, or on the `i` beside an agent
  in the global DAG, opens a drawer with that agent's status and its source, times, models,
  tokens and cost, parent, children and tool calls. A list of buttons with each picture
  opens the same drawer from the keyboard, Escape closes it, and the open agent is in the
  page address, so it can be linked. A parent or child that the DAG's filter left out is
  named as such. The drawer uses the session tree and session tools reads that exist
  already; the API does not change.
- **Cost by period and project.** The Cost page has a scope form: a period (today, the
  last 7 or 30 days, or custom days) and a project. The totals, the cost flow and the
  per-model, per-day and top-session tables are then computed for that scope, and each
  figure is captioned with it. A new "Per project" table lists usage by project and
  narrows the page to one with a click. Days are UTC calendar days, both ends included.
  `/api/cost/summary` takes three new optional parameters, `from`, `to` (`YYYY-MM-DD`)
  and `project` (an exact project slug), and returns two new fields: `scope`, the scope
  it applied plus the undated usage a day window leaves out, and `perProject`. A day the
  calendar does not have, or a `from` after `to`, is a `400`. The local-time strip at the
  top is not narrowed by the scope.
- **Delegation savings by period and project.** `/api/cost/delegation-savings` takes the same `from`, `to` and `project` parameters and echoes them in a new `scope` field (with the undated subagent usage a window leaves out); a window counts only subagent usage dated inside it, and the Cost page's savings section now follows the scope.
- **Delegation leakage.** The Cost page shows the subagent usage that ran on the same model as
  its parent: tokens, their recorded cost and their share of all subagent tokens, by model and by
  agent type, in the scope of the page. The new `GET /api/cost/delegation-leakage` takes `from`,
  `to` and `project`. The figure is an estimate, because the parent's model is inferred, by the
  rule the delegation savings already use.
- **Usage by skill.** The Cost page shows the usage of its scope by the skill it was spent under:
  tokens, share, cost, messages, sessions, agents and the day of last use. Messages with no skill
  name have a row of their own, so the rows add up to all usage in the scope. The number of runs and
  their duration are not recorded, and the panel says so. The new `GET /api/cost/by-dimension` takes
  `dimension`, `from`, `to` and `project`; without days it reads the last 7.
- **Usage by agent type, request source, effort level, MCP server and MCP tool.** A menu on the same
  panel, and the values `agent_type`, `request_source`, `effort`, `mcp_server` and `mcp_tool` of the
  same `dimension` parameter. Each row, for a skill too, names the models that spent its tokens. An
  MCP tool is shown with its server, and the main agent has a row of its own among the agent types.
- **Top agents by period and project.** The Cost page's agent burners follow the scope.
  They come from a new endpoint, `/api/cost/top-agents` (`from`, `to`, `project`, and
  `topN` from 1 to 100, default 10), which ranks every stored agent. Before, the page
  ranked the agents of the global DAG, which is cut to the most recent ones, so in a large
  corpus the heaviest agent could be missing.
- **Cost by git branch.** The Cost page has a "Per branch" table: the usage of the chosen
  scope by git branch, per project, costliest first. The branch is the one Claude Code
  wrote on the transcript line of each usage record, so a session that changed branch is
  counted under each branch it ran on, with what it spent there. Usage with no branch
  recorded is its own row. `/api/cost/summary` returns a new field, `branches`
  (`{ top, count, hasMore, withoutBranch }`), and takes a new optional parameter,
  `branchN` (1 to 50, default 10), for the length of the list. `branches` is `null` when
  the per-branch table and the cost rollup do not list the same usage: the breakdown is
  then withheld, and every other figure is served as before. The branch is stored by
  migration 33 on each usage row, under the label storage rule (credential shapes masked,
  one line, at most 120 characters), with a second rollup table beside the cost rollup.
  The first start after the upgrade re-reads the whole corpus once to fill the branches
  in; until a session has been re-read its usage is listed under "no branch recorded".
  The list cannot be filtered by branch, and the scope form has no branch field.
- **Cost tables you can work with.** Every table on the Cost page sorts by any column, and a
  third click brings back the served order. The branch, agent and session tables have a
  "show more" button, up to the server's limits (50 branches, 100 agents, 50 sessions). A
  day or a project in a table narrows the page to it. Top sessions, agent burners and the
  rows of the "Changed since" panel link to their session. No API change.
- **Global DAG: zoom, pan and fold.** The picture can be drawn larger or smaller (buttons,
  Ctrl or Cmd + wheel, `+` / `-` / `0` with the picture focused, "Fit width"), panned by
  scrolling or by dragging, and folded: clicking an agent keeps it and leaves out what is
  below it. "Fold all", "Fold all but running" and "Unfold all" act on the whole read, and
  every fold is also offered as a button in a list, for a reader who cannot click the
  picture. A folded agent shows how many agents it hides and how many of those are
  running; a note above the picture and the prose description under it state the totals.
  Folding changes what is drawn, never what is counted: the banners and the status tally
  are of the read. Fold and zoom survive a refresh. No API change.
- **Cost export.** Each table on the Cost page (per model, per project, per branch, per
  day, sessions) can be downloaded as CSV, and the whole served summary as JSON. The
  files are built in the browser from the summary on screen. Numbers are plain, a null is
  an empty cell with an explicit qualifier column, and text cells are guarded against
  spreadsheet formula injection. A top-N slice says so in its file name and on its button.
- **Token split and cache-hit ratio.** The per-model, per-day and per-project tables on the
  Cost page show the tokens by bucket (input, output, cache write, cache read) and the
  cache-hit ratio: cache reads divided by all prompt tokens (input + cache writes + cache
  reads; output is not counted). With no prompt tokens it reads "not available", never 0%.
  `/api/cost/summary` serves both as `tokenSplit` and `cacheHitRatio` on those rows, and
  the CSV files of the three tables have six more columns, at the end.
- **Month run rate.** The Cost page shows this UTC month so far, a straight-line
  projection of the month and last month's total. The projection uses the time elapsed
  when the page was read, is withheld in the first 24 hours of a month and is labelled as
  not a forecast. A month that the day window or the recorded data does not cover is not
  shown as a month. No API change.
- **API errors.** The Live page charts the failed API attempts Claude Code records in its
  transcripts (rate limits, overload, lost connections) over the last 24 hours and 7 days,
  with a table by kind and the most recent attempts. They are stored by migration 34
  (`api_errors`) and served by `GET /api/errors`, which takes `from`, `to` and `project`.
  Counts are attempts, not requests. The error message text is never stored.
- **Session throughput.** The session detail has a Throughput panel: tokens per agent over
  time, with fresh input, output and cache reads kept apart, the busiest minute of each,
  and the most agents that used tokens in one minute. It is served by the new
  `GET /api/sessions/:id/throughput`. Usage without a timestamp or without a known agent
  is reported as such. No migration.
- **Limits page.** A new page (`#/limits`) shows tokens per minute, requests per minute and
  agents working at once over all sessions, for the last 6 hours to 7 days, with the
  busiest minute of each. It shows what was used; it does not know the limits of your plan
  and says so. It is served by the new `GET /api/throughput`, which takes `hours` (1 to 168,
  default 24) and `until`. Usage without a timestamp is reported as left out. No migration.
- **Context per request.** The Limits page has a second panel: how much context each agent's
  latest and largest request carried (input, cache-read and cache-write tokens, as recorded)
  beside the auto-compact window of its model. The window is read from Claude Code's user
  settings when the server starts, else it is Claude Code's documented default, and the panel
  says which. A model with no documented default is shown without a window. It is served by
  the new `GET /api/context`, over the last `hours` (1 to 168, default 24) or for one
  `session` and `agent`. No migration.
- **Limits reached.** The Limits page has a third panel: every usage limit that refused a
  request, with its window, when it was reached and resets, the agent refused first and the
  state of extra usage. Requests refused by the same limit are one row. It is served by the
  new `GET /api/limits/hits`. No migration.
- **Compactions.** The Limits page has a panel with the compactions of the last 6 hours to 7
  days, per session and per agent: how many, the tokens they dropped, the time they took and
  the latest one. An agent that refills its context within three requests, three times in a
  row, is marked as thrashing. It is served by the new `GET /api/compactions`, over the last
  `hours` (1 to 168, default 24) or for one `session`. No migration.
- **Usage windows now.** The Limits page starts with the five-hour and the seven-day window
  open at this moment: when each began, when it resets, and the tokens and requests this
  machine used in it. A window is worked out from the last reset time Claude Code recorded and
  is labelled an estimate once that time has passed. The percentages of the last `/usage`
  answer are shown as they were, with their time. It is served by the new
  `GET /api/limits/windows`. No migration.
- **This moment in one answer.** The new `GET /api/now` is made for hooks and status lines that
  ask often: the sessions and agents working or waiting, the tokens and cost of the current UTC
  day, the last limit reached and, for a `session` you name, the context of its main agent. It
  does not walk the usage ledger. No migration.
- **Hook runs.** The System page has a panel on how the hooks of Claude Code ran in the last 6
  hours to 7 days: runs, errors, cancelled and timed-out runs by hook, event and exit code, with
  the most frequent failure named first, and the time spent in hooks per session and per tool
  call. It can be narrowed to one project or one session. A hook is shown by the base name of
  its script, never by its command line. It is served by the new `GET /api/hooks/health`. No
  migration.
- **Own delivery check.** The System page says whether the dashboard's own hooks reach the
  dashboard. It compares the events the receiver stored with the runs in the transcripts, per
  session and hook event, and lists each gap with its size. A transcript does not say whose hook
  ran, so the runs are given as "at most". It is served by the new `GET /api/hooks/delivery`. No
  migration.
- **Tool latency.** The System page shows how long tool calls took in the last 6 hours to 7 days,
  in every project or in one: calls, p50, p95 and the longest per tool, and the slowest calls
  with a link to their session and agent. The time includes the wait for a permission, and a
  tool started in the background is timed to its launch only. Calls without a result are
  counted, not timed. It is served by the new `GET /api/tools/latency`. No migration.
- **MCP server problems.** The System page lists the MCP servers that a session recorded as
  pending or failed in the last 6 hours to 7 days: in how many sessions, how many times, the
  last error code, and the last session with a link. Only problems are recorded, so a server
  that is not listed is not called healthy. It is served by the new `GET /api/mcp/problems`.
  No migration.
- **Refused tool calls.** The System page shows which tool calls were refused in the last 6 hours
  to 7 days: by a permission rule, a hook, the user or auto mode, per tool, and the latest ones with
  a link to their session and agent. Calls that were interrupted or cancelled are counted apart,
  because nobody refused them. The reason is not stored. Sessions whose refusals were never read are
  named as not recorded, not as zero. It is served by the new `GET /api/tools/denials`. No migration.
- **Messages between sessions.** The System page shows which sessions sent messages to each other in
  the last 6 hours to 7 days: how many each way, how many were not delivered, and the last one. A
  selected session lists its own peers. A message with both ends stored is counted once. A session
  that is not in the database keeps its row and is called unknown, without a link. A message whose
  other end cannot be told is counted apart, never guessed. These are messages, not who started whom.
  It is served by the new `GET /api/peers`. No migration.
- **What the dollars are, and tokens first.** Every dollar on the Cost page is now labelled
  by how its sessions were paid for: "API bill", "API-equivalent" for a subscription login,
  or "payment not recorded". A sum of different kinds is "mixed, not a bill". A **Tokens
  first** switch leads the page with tokens and keeps the dollars beside them; the choice
  stays in the browser. No amount or token count changes. `GET /api/cost/summary` gains
  `perCredential`, `credentialTokens` on its rows and `credentialKind` on its top sessions.
  No migration.
- **Session models.** The session detail has a Models panel: each model the session ran on,
  with its tokens, cost and unpriced tokens, and the session's totals. It reads the
  existing `GET /api/sessions/:id`, so there is no API change and no migration.
- **Session hook events.** The session detail has a Hook events panel: the hook deliveries
  this server stored for the session, oldest first and 50 to a page, with the time each was
  received and the agent it named. A session with none says so. It reads the existing
  `GET /api/sessions/:id/events`, so there is no API change and no migration.
- **Session tools.** The session detail has a Tools panel: for each agent, the tools it
  called, how often, and how many calls were flagged as errors, were interrupted, timed out
  or have no result. An outcome the transcript does not record is shown as not recorded,
  never as zero. It is served by the new `GET /api/sessions/:id/tools` and stored by
  migration 35 (`tool_calls`): the tool's name, the time and the outcome flags only, never
  an input, an output or an error text. Expect the database to grow by about 260 bytes per
  tool call.
- **Rates for `claude-fable-5-2`.** Its usage was reported as unpriced, so every total that
  contained it was too low. Migration 36 adds the published standard rates (USD per million
  tokens: input 8, output 40, cache read 0.20, cache write 10 for 5 minutes and 16 for 1
  hour). Stored usage is priced on the first start after the upgrade, with no re-read of
  the corpus. A rate already set with the `pricing` CLI from 2026-01-01 is kept.
- **Rates for `claude-opus-5-6` and `claude-sonnet-5-6`** (migration 37), in the same way:
  input 4 and 2, output 20 and 10, cache read 0.20 and 0.10, cache write 5 and 2.50 for 5
  minutes, 8 and 4 for 1 hour.
- **Long-prompt rates for `claude-haiku-5-5`** (migration 38). Anthropic charges a request
  whose prompt is over 100,000 tokens at a second set of rates, output included. Until now
  only the first set was stored, and one such request kept its whole session out of the
  dashboard. It is now stored and priced at its own rates (USD per million tokens: input
  0.50, output 2.50, cache read 0.05, cache write 0.625 for 5 minutes and 1 for 1 hour).
  Sessions refused for this reason are read again on the next start. Without a long-prompt
  rate the tokens are reported as unpriced, never charged at the lower rate. The `pricing`
  CLI takes the second rate as `--input-long`, `--output-long`, `--cache-read-long`,
  `--cache-write-5m-long` and `--cache-write-1h-long`, and shows it in `list` and `audit`.
- **What a working agent is inside.** A working agent with a tool call that has no recorded
  answer names the tool and since when (`in Bash since 10:03 (4m)`), on its Live card and
  under its node in the session tree. Agents in any other status show nothing.
  `/api/sessions` and `/api/sessions/:id/tree` return the calls in a new `openCalls` array.
- **Waiting for your answer.** A session with an agent that asked you a question
  (`AskUserQuestion`) and has no answer yet is listed first on the Live board, in a band of
  its own, with the time of the question. The session tree marks the agent, and the Sessions
  view has the same order. `openCalls` rows have two new fields, `waitingOnUser` and
  `waitingSince`, and `/api/sessions` accepts `sort=waiting`. The question is never stored,
  and permission prompts are not covered.
- **Start, end and duration.** Sessions and agents show when they started, when they were
  last seen and the time between the two; the agents' times are in a list under the session
  tree and in the node titles. The tree response has two new nullable fields, `startedAt`
  and `lastActivityAt`.
- **System status.** A strip under the header shows, on every view, when the transcripts
  were last read, whether the corpus is in trouble, how old the last backup is, and whether
  hook deliveries arrive. The new System page (`#/system`) explains those four and lists
  excluded and quarantined sessions, usage collisions, skipped files by reason, and format
  drift by Claude Code version. It all comes from `/api/health` as it was already served; a
  field the server leaves out reads "not reported", never zero.
- **Transcript-retention warning.** Claude Code deletes transcripts older than its
  `cleanupPeriodDays`, and the dashboard cannot rebuild a session from a deleted
  transcript. The System page now says how long they are kept, and it and the status strip
  warn when that is below 365 days. `/api/health` gains the optional `transcriptRetention`
  (`source`, `days`, `recommendedMinDays`), the reading the server already took at boot. A
  setting that is not found or not readable is stated as such, without a number.
- **Sessions list: more filters and an order.** The list can be narrowed to one project
  (an exact slug) and to a window of UTC days over the last activity, next to the search
  and the status filter, and ordered by most recent activity, most tokens, most agents or
  longest duration. `/api/sessions` takes four new optional parameters: `project`, `from`,
  `to` (`YYYY-MM-DD`, both ends included) and `sort` (`recent`, `tokens`, `agents`,
  `duration`). A day the calendar does not have, a `from` after `to` or an unknown `sort`
  is a `400`. A session with no recorded time is outside every day window. No migration.
- **Live board: search, filters and more rows.** The Live board can be searched by session
  id, title or project and filtered by session status and exact project. "Show more
  sessions" takes it from 50 rows to at most 200. Live updates keep the filter and the row
  count, and a session that no longer matches leaves the list.
- **Pricing drift panel.** The Cost page ends with the report of `/api/cost/reconciliation`:
  how many sessions carry Claude Code's own cost record, and for how many of them its cost
  is outside what our price table allows, which means a rate is probably wrong. Sessions
  outside the band are listed with the figures of each model; those with no rate or that
  cannot be checked are folded below. The panel always covers the whole corpus and feeds
  no total on the page.
- **Where each status comes from.** The Live board, the session tree and the global DAG say
  where a status was read and when, in the same words: `done (from its parent's transcript,
  14:05)`. A row not written since the upgrade has no recorded source and shows only its
  status. An agent that was killed reads `killed`, no longer `done`; the status counts still
  include it under `done`. Sessions and agents in the API have two new nullable fields,
  `statusSource` and `statusAt`, and agents also `endedAs`.
- **Status from transcript evidence.** An agent's ending is now read from the files Claude
  Code writes and not only from hooks: the `finished` flag of its sidecar, the records its
  parent's transcript keeps about it, and its own hand-back. A subagent that ended is
  reported as `completed` or `error` without any hook installed, and a main agent whose
  last message ended its turn as `waiting`. Evidence is ordered by its instant, so a
  resumed agent reads as working again after an earlier ending. Migration 40 stores the
  source of each status, the instant of its evidence and what ended the agent (completed,
  failed or killed).
- **Hook runs, usage limits and compactions are stored (migration 41).** Ingest now keeps,
  from the transcripts: each hook run (event, script base name, outcome, exit code,
  duration), each request a usage limit refused (window, reset time, overage state), each
  `/usage` answer, and each context compaction (trigger, tokens before and after,
  duration). A session also gets the kind of credential it ran on - subscription login, API
  key or not recorded, never the credential - and a tool call the instant its result was
  recorded. A hook's command line, output and message are not stored. The System, Limits,
  Cost and Sessions pages read them, as described in this section.
- **Names, pull requests, git operations, spawns and workflow runs are stored
  (migration 42).** Ingest now keeps, from the files Claude Code writes: the title and agent
  name you set on a session, the pull requests linked to it (repository and number), its git
  operations (kind, action, branch, instant), how each subagent was started (background,
  model, effort, isolation, fork, depth, worktree), and each workflow run with its agents,
  their phase and label. Prompts, commit messages, commands, URLs and results are not
  stored. The entries above show them.
- **What the tokens were spent under is stored (migration 43).** For each message, ingest now
  keeps the skill, plugin, MCP server, MCP tool and agent type it is recorded under, who
  issued the request, and the effort level. The labels are in a table of their own: no token
  count, cost or total changes. Prompts and tool inputs and outputs are not stored. The
  Cost page shows them, as described above, except the plugin, which no page or API field shows
  yet.
- **Durations, prompts, messages, MCP problems and refused calls are stored (migration 44).** Ingest
  now keeps how long a session waited for the model and for its tools, and how much of that went
  to retries; how long the model thought and which prompt each message was spent on; who sent a
  message to whom, between agents and between sessions; the sessions a session says it derives
  from; MCP servers that were pending or failed, with the error code; and tool calls that were
  refused, with who or what refused them. The text of a prompt or a message, a reason and an error
  message are not stored. No token count, cost or edge changes. The recorded
  durations, the prompts and the origin of a session, the messages between its agents and with other
  sessions, the MCP problems and the refused calls are shown, as described above. No page or API
  field shows yet whether a failed MCP server was to be tried again.

### Changed

- **Replay checkpoint revision 15.** The first start after the upgrade re-reads the corpus
  once, so that finished sessions get their recorded endings, hook runs, limits,
  compactions, the facts of migrations 42 and 44 and the labels of migration 43. Agents that
  failed in the past become `error` in that pass. An armed alert rule on `error` fires for each such agent last
  seen since the rule was armed.
- **Global DAG layout.** The DAG is drawn as one block per connected part - in practice
  one per session - set in rows, the most recently active first, and a layer of more than
  ten agents wraps onto further rows. Before, the whole read was one layered picture, with
  every session's subagents on one shared row. Counted on the author's corpus (file names
  only), the 1000 most recently modified transcript files belong to 88 sessions, one of
  them with 231. A synthetic graph with those session sizes is 105,830 px wide and 260 px
  tall laid out the old way, and 4,600 by 4,740 px the new way. The session tree is
  unchanged.
- **Replay checkpoint revision 9.** Finished sessions are read once more after the upgrade,
  so that their past API errors and tool calls appear.
- **A backup copies one fixed state.** The online backup restarts whenever another
  connection commits, so next to a busy writer it could run without end. It now reads from
  its own connection, pinned to the state at its start.
- **A write from another connection no longer empties the read caches.** Migration 39
  counts deleted ledger rows, and the caches of the session tree, throughput and savings
  now start over on a delete or a price change only. Any other write re-reads just the
  session it touched. A database lock is waited for up to 30 s (was 5 s).
- **The web app is built with vite 8** and `@vitejs/plugin-react` 6. Vite 8 depends on
  `lightningcss` (MPL-2.0), a development dependency that the license gate now accepts as
  its second documented exception. Stored migration checksums are unchanged.

### Fixed

- **Credential masks.** A token written after `_`, as in `fix_ghp_...`, was stored as typed.
  The masks for hook payloads and stored labels now find it, and also when it follows a
  letter or a digit. (An `sk-` key there needs its full form: `i18n_sk-translations` is kept.) They also cover the password of a URL (`https://user:password@host`),
  GitLab `glpat-`, `npm_` and Google `AIza` tokens, and temporary AWS key ids (`ASIA`). A
  stored label also masks a token split by an invisible character. Hook payloads that are
  already stored are not changed.
- **Session titles.** A title made only of invisible characters no longer replaces an earlier
  title that a reader can see.
- **Ingest no longer blocks the server.** Reading and parsing a long session held the API,
  the live stream and the hook receiver for seconds each time the session changed. Ingest
  now runs in a worker thread with its own database connection. The thread is not given
  the access token, and if it dies the server exits with an error instead of serving
  figures that no longer update.
- **A hook waits less for ingest.** Usage and tool-call rows already stored with the same
  values are now left out of a session's write, so the database lock is held only for what
  is new.
- **Transcripts over 256 MiB are read.** A main transcript that large, usually one full of
  pasted images, was refused, and its usage was missing from every total. It is now read
  in chunks and strings longer than 4096 characters are cut before parsing; no count
  depends on them. The default of `DASHBOARD_MAX_FILE_MIB` is now 1024 (was 256) and its
  maximum 4096 (was 511).
- **Compaction calls are counted.** Claude Code 2.1.340 and later writes the calls that
  compact a context to a file of their own
  (`<session>/subagents/model-calls/calls.jsonl.record`), and no transcript repeats them.
  Their tokens were missing from every total. They are now counted on the session's main
  agent, at the price of the model that was called. A call whose model or request id cannot
  be read is counted as a dropped usage record, never priced by a guess. The first start
  after the upgrade re-reads the whole corpus once.
- **Six newer Claude Code record types are no longer reported as format drift.**
  `api-request-route`, `call-started`, `data-flow-incomplete`, `data-flow-records`,
  `derived-from` and `session-owner` carry no tokens. They are left out of `formatDrift` for
  sessions already stored too, without re-reading the corpus.
- **Skill launch files are no longer reported as skipped.** Claude Code writes
  `agent-<hex>.forked-skill.json` and `.forked-skill.marker.json` beside a subagent that
  runs a skill. They hold no usage, but each was logged as missing from the totals.
- **Wide agent trees no longer stretch the session page.** In a session with hundreds of
  agents the tree widened the whole right-hand column, so the throughput chart and the
  tools tables grew to tens of thousands of pixels. The tree now scrolls in its own box, and so
  does a tools table wider than its column.
- **Today and Last 7 days tiles.** A negative token or dollar figure in a day row is no longer
  added to the sum, where it cancelled real spend from other days. It is counted as a day that
  could not be read and named on the tile, as the month tiles already did.

## [1.0.0] - 2026-12-04

The v1.0 release: the persisted subagent DAG and the dollar-accurate cost cockpit,
answering the five daily questions from the transcripts alone. agenthropic is still run
from a checkout; no package is published to npm. The full, per-change record of this
release, with its work-package ids and reasoning, is in
[`DONE.md`](DONE.md#appendix--the-pre-100-change-log-moved-from-changelogmd).

### Added

- **Dashboard.** Every session has its own link (`#/sessions/<id>`). The Live board groups
  sessions into Needs attention, Running and Recent bands and shows each failed agent's
  observed outcome cause. The Sessions view has search, a status filter, "Load older
  sessions" paging, local start times and durations, and a "Changed since" panel. Every
  session-tree node shows its tokens and dollars, and an open tree follows status changes
  live.
- **Cost page.** It leads with Today and Last 7 days, shows every amount in cents, states
  its own age and can be refreshed. Partial sessions, dropped usage and unpriced tokens
  are named next to the totals they affect, never folded into them.
- **Pricing drift alarm.** `GET /api/cost/reconciliation` compares the dashboard's dollar
  figure with the one Claude Code records itself, per model.
- **Operator pricing CLI** (`pnpm --filter @agenthropic/server pricing`): list the dated
  rate table, see which stored tokens no rate covers, set dated rates for a model, and read
  the append-only audit trail of every change.
- **Seeded rates for the current models**, including `claude-opus-5`, `claude-opus-5-5`,
  `claude-sonnet-5`, `claude-sonnet-5-5` and `claude-haiku-5-5` (its base tier, prompts up
  to 100,000 tokens), copied from the published pricing page as dated migrations. The seed
  stays PROVISIONAL until the owner ratifies it.
- **Resumable event stream.** The server keeps the last 256 frames and replays the ones a
  reconnecting browser missed. Frame ids carry a per-boot id, so the dashboard recognises a
  server restart and re-reads.
- **`GET /api/changes`** reports which sessions are new or updated since a given moment, with
  an ingest cursor so a chained caller misses nothing.
- **Health that reports what the server is doing:** the corpus watcher's last tick and any
  trouble, the last backup and mirror, database and WAL size, hook delivery counters,
  resident memory, event-loop lag, open stream clients, poll back-off, and a census of
  transcript format drift per Claude Code version.
- **Running it as a service.** `node scripts/service-install.mjs` prints (or, with `--write`,
  writes) a per-user launchd agent that starts the server at login and restarts it after a
  crash. `SIGTERM` and `SIGINT` shut down cleanly.
- **Backups you can trust.** Backups are written atomically and verified before they count.
  The boot takes a verified backup before migrating, and refuses a database written by a
  newer build. When the newest backup of an existing database is missing or at least a day
  old, boot takes one too, so a server restarted more often than once a day still gets its
  daily backup. An optional off-host mirror (`DASHBOARD_BACKUP_MIRROR_DIR`) copies each daily
  backup elsewhere. There is a one-command restore drill (`drill:restore`) and an offline
  `db:vacuum`.
- **Retention on the signed v1.0 policy.** Event rows expire after 90 days and backup files
  after 30 days, always keeping the newest 7; `token_usage` is never pruned. At boot the
  server also warns when Claude Code's own transcript retention (`cleanupPeriodDays`) is
  shorter than a year.
- **Opt-in Telegram alerts.** Off unless `DASHBOARD_ALERTS_CONFIG` names a JSON file of
  targets and rules: a session cost threshold, a stuck agent, an agent that ended in error.
  The bot token is held only by reference. There is no alerts API or UI.
- **Token generator.** `pnpm --silent --filter @agenthropic/server token:generate` prints a
  random dashboard token.
- **`DASHBOARD_ALLOWED_ORIGINS`**, an opt-in list of exact origins the stream admits next to
  loopback, for a `tailscale serve` front end or an SSH forward onto another local port.
- **Accessibility and small screens.** A visible keyboard focus ring on every control, a
  "Skip to main content" link, and a narrow-screen layout for reaching the dashboard from a
  phone over the tunnel.
- **Project health.** A Code of Conduct, a sponsor button, Dependabot with grouped updates,
  and non-required macOS and Node 24 CI jobs.

### Changed

- **The default port is now 7341** (was 4317, the OpenTelemetry OTLP/gRPC port). To upgrade
  an install with hooks, re-run `node hooks/install.mjs`, or keep the old port with
  `DASHBOARD_PORT=4317` and `--port 4317`.
- **The server serves the built dashboard itself**, so one loopback origin carries both the
  API and the page.
- **Node is pinned to major 22.** `pnpm test` and `pnpm start` refuse any other major with a
  clear message.
- **A model with no price row no longer halts ingest.** The session is stored, its uncovered
  tokens are reported as unpriced (never as `$0`), and the startup log and the Cost page say
  so.
- **The startup replay no longer leaves the dashboard dark.** It runs in passes and yields,
  so the server answers with the data ingested so far while health reports `replaying`.
- **Corpus polling backs off** after a long pass, so the event loop stays responsive, and the
  watchdog no longer marks every agent `unknown` after the Mac wakes from sleep.
- **Cost reads are faster**: the cost summary is served from a materialized rollup, and the
  per-row price lookup is an index seek.
- **Shared spend is attributed deterministically.** When a resumed or forked session repeats
  a message, the earlier-starting session owns it, so a rebuilt database attributes every
  dollar the same way.
- **Dollars are rounded only for display**, within a stated, tested bound of the exact total.
- **Transcript timestamps are parsed strictly** and stored in one canonical form; recent-first
  lists order by instant, not by text.
- **Nothing is published to npm.** The root package is now `private`, so an accidental
  publish is refused.
- **CI runs from pinned action SHAs**, and also runs on a pushed `v*` tag.
- **Dependencies updated before the tag**: better-sqlite3 13 and React 19.3 at runtime, and
  ESLint 10, jsdom 31 and the minor and patch group for development.

### Fixed

- **Forked and inline-forked subagents** no longer halt or break a session's ingest, and
  forked skills with no spawn anchor now join their parent instead of staying orphans.
- **An idle main agent stays `waiting`** after its turn instead of flipping back to
  `working`.
- **A database outage no longer quarantines sessions.** A full disk or an I/O error is
  reported as an outage, not charged to every session.
- **Transient read failures heal on the next pass**, and a failed session is reported as
  failed, never as "not found". The retry budget survives a restart.
- **Sessions whose main transcript exceeds the read cap** are flagged partial, with their
  totals marked as a lower bound. Usage records without a message id are counted, not
  silently dropped. Cache-write tokens are no longer lost on a missing breakdown.
- **Status and timestamps stay consistent:** a status change during a refetch is no longer
  undone, a `SubagentStop` can no longer change an agent in another session, and session and
  agent times never move the wrong way.
- **The Cost page no longer shows a `$0.00` it never read**, overspend no longer reads as
  savings, and every count or figure the server cannot vouch for is named as such instead of
  being printed as a number.
- **A FIFO in the corpus no longer hangs an ingest pass.**
- **No Fastify deprecation warning at startup.**
- **Hook delivery:** generated hook commands ignore `~/.curlrc` and proxy settings, and the
  installer writes atomically, keeps backups it never overwrites, and refuses malformed
  input.
- **Load-sensitive tests are deterministic**, so the gate stays green on a busy machine.

### Security

- **Stored data is as private as the transcripts:** the database, its sidecars, backups and
  journals are `0600`, and directories the server creates are `0700`.
- **Browser hardening headers on every response** (a strict Content-Security-Policy,
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`), and a `Host` allowlist that
  answers `421` before the token gate.
- **Explicit input bounds** on hook payloads, path parameters and ids, so an oversized or
  deeply nested body is refused rather than crashing a request.
- **Hook redaction runs in linear time**, so one crafted body cannot stall ingest, and it
  masks a PEM private key block whole.
- **Tokens are refused when hand-typed or weak** (repeated units, too few distinct
  characters) or padded with whitespace, and a token never reaches a log line, including
  Fastify's default 404 log.
- **The no-spawner gate is stricter** (more spawn and native-binding routes, package
  scripts, aliased dependencies, symlinks) and also enforces no outbound requests from the
  server. The license gate no longer exempts a package by name alone.
- **The production dependency audit is clean** of high and critical advisories.
- **The threat model now covers** availability under hostile content, data at rest against
  other local accounts, the token as an ambient secret, and the scope of hook redaction.

### Known limits

- **The Phase-0 spike numbers are PROVISIONAL**, and the hierarchy-accuracy gate is **NOT
  CERTIFIED** by human labels: no session has been hand-labelled yet.
- **Time-to-understand is unmeasured.** "Under 30 seconds to understand a session" is a
  design goal that has never been timed.
- **Merge blocking is not total.** `main` requires the `ci` check, but `enforce_admins` is
  off on purpose: a red run blocks a contributor's merge, not the sole maintainer's push.
- **Replayable only within the transcript window.** The database can be rebuilt only from
  transcripts Claude Code still keeps (see `cleanupPeriodDays`).

## [0.3.0] - 2026-08-25

First versioned release of the source tree. agenthropic is run from a clone, not
installed from a registry: no code ships on npm, and the package published under
this name carries documentation only. v1.0 remains the target for 2026-12-01.

### Added

- Local-first dashboard for Claude Code agent activity: a Fastify server on loopback, SQLite in WAL mode with versioned migrations, an SSE stream and a React single-page app, built as a pnpm workspace on Node 22.
- Session ingest reads `~/.claude/projects/*.jsonl` transcripts as the ground truth for token counts; nothing is inferred from message text.
- Replay on startup rebuilds the database from the transcripts alone, persisted checkpoints stop a restart from re-reading what it already ingested, and a second replay produces a byte-identical database.
- Persisted subagent DAG: parent and child orchestration edges are stored rows over a self-referential `parent_agent_id`, not reconstructed in the browser.
- Edge provenance is recorded and stays visible: `tool_use` is observed, while `directory`, `task_notification`, `queue_operation` and `legacy_explore` are inferred, drawn differently in the dashboard behind a permanent legend.
- Agent status lifecycle with five states (working, waiting, completed, error, unknown) written by ingest, `Stop`, `SubagentStop` and a missing-Stop watchdog; an observed terminal state is sticky, and `unknown` renders as its own bucket rather than being hidden.
- Cost engine over a seeded model-pricing table, with per-session, per-agent, per-model and per-day rollups; a model with no price halts that session's ingest before any row is written, instead of recording a silent $0.
- Compaction repricing across a `PreCompact` boundary, and a delegation-savings figure that is labelled an estimate everywhere it appears.
- Per-session cost analysis computed over a read-only transcript seam, opened on demand from the cost view rather than fetched for every row.
- Authenticated read API covering health, the session list and detail, a session's subagent tree, a session's hook events, per-session cost analysis, the global cost summary and the global DAG.
- Realtime stream at `/api/stream` carrying typed `session-ingested`, `agent-status-changed` and `ingest-failed` events, plus heartbeats and a reconnect hint.
- Hook receiver at `POST /api/hooks/event` that accepts any Claude Code hook event and appends it to an append-only raw store; hooks contribute liveness only and never change the DAG.
- Hooks installer that wires `UserPromptSubmit`, `Stop`, `SubagentStop` and `PreCompact` to the loopback receiver, merging non-destructively into an existing settings file and backing that file up first.
- Web dashboard with four views (live status board, session tree, global DAG, cost flow) behind a token screen that validates the token against the server before storing it.
- Cost windows for today and the last seven days, a top-burners ranking, and unpriced tokens carried as their own figure rather than folded into the dollar total.
- Daily online database backup on a timer, with backup-file expiry that always keeps a minimum number of copies, and a restore path that has been drilled and documented.
- Retention engine: a bounded, transactional prune of the events and token-usage projections with a dry-run mode, an fsync'd cost receipt written inside the delete transaction, and a static guard proving no delete ever targets the raw event, session, agent, edge or pricing tables.
- Ingest visibility on `/api/health`: per-reason skip counters, a `replaying` or `idle` phase, the duration of the last completed corpus poll, and the number of cross-session usage collisions.
- Corpus-scale benchmark against a synthetic corpus, and a hand-labelled hierarchy annotation format whose accuracy gate uses a one-sided Wilson lower bound (n >= 52 with zero errors) and reports "substrate unavailable" instead of passing vacuously.
- Published documentation site at <https://ivanbbaev.github.io/agenthropic/>, built from `docs/` by the stock GitHub Pages Jekyll builder and deployed by a workflow that uses only official actions and adds no dependency to the repository.

### Changed

- Corpus polling costs O(new bytes) instead of re-reading each transcript in full; a tail cache stores only complete-line regions, so chunked decoding stays byte-equivalent to a whole-file read and any divergence falls back to a full read rather than serving a stale prefix.
- The server binds its loopback socket before the startup replay runs, so the dashboard answers immediately and `/api/health` names the warm-up window as `replaying` while `status` stays `ok`.
- The cost summary is computed as a single rollup with a filtered priced query instead of four scans; the benchmark's worst query dropped from 627 ms to 9 ms.
- Coverage thresholds are pinned at 100% statements, branches, functions and lines across all five packages, with per-package guard tests that fail the build if a threshold is lowered or a coverage-ignore pragma reappears.
- A replay pass that ingested nothing now states which of seven distinct outcomes applied, where it previously printed nothing and made "all current", "corpus root missing" and "corpus root unreadable" look identical.
- The cost-analysis route answers its three distinct absences with three distinct messages (not configured, unreadable corpus root, unknown session), carried through to the dashboard.
- Main-agent token usage is attributed to its own agent row, so a session's totals cover the main agent and not only its subagents.

### Fixed

- Streaming turns are upserted by convergence instead of `INSERT OR IGNORE`, so a turn that grows after its first ingest is updated rather than frozen at the first value seen.
- A sender-minted delivery id separates a genuinely repeated hook firing from a redelivery of the same one, so real recurrences are no longer deduplicated away.
- Ingest failures are retried within bounds and surfaced as an `ingest-failed` event instead of being swallowed, so a quarantined session is visible in the dashboard.
- Status reconciliations produced during ingest, such as a `SubagentStop` that arrives before its agent row exists, are published to connected clients, so the interface no longer shows the stale status until a full reload.
- A session UUID appearing under more than one project slug is resolved deterministically at enumeration (the smallest slug wins) and the loser is reported as a `duplicate-session` skip, instead of being dropped by whichever file happened to have the newer mtime.
- The DAG and cost endpoints scope every identifier to the session that owns it and declare truncation with real counts, so a capped list is never presented as a complete one.

### Security

- Loopback-only bind: the host is a module constant with no configuration path, and a post-listen check terminates the process if any bound address is not loopback.
- The dashboard token is mandatory: startup fails when `DASHBOARD_TOKEN` is unset, empty, or shorter than 16 characters.
- Bearer tokens are compared in constant time, with both sides hashed to fixed-length digests first so a length difference cannot leak through timing.
- Every `/api/*` route is gated by a hook registered before any route, authorizing on the routed pattern rather than the raw URL, so a percent-encoded path cannot slip past the prefix check.
- The SSE stream enforces same origin: a foreign `Origin` is rejected with 403 before authentication is even attempted, and there is no wildcard CORS.
- Hook payloads are redacted at the ingest boundary, before the envelope and before the idempotency key is computed, by secret-bearing key name and by credential shape, so persistence never sees a raw body. Token-count fields are allowlisted so observability data survives.
- The `?token=` query parameter that `EventSource` requires on the stream URL is redacted in request logs.
- The corpus filesystem port is read-only by construction, with `O_NOFOLLOW` opens, an fstat re-check against TOCTOU, symlinks observed rather than followed, and a per-file read cap that a tail read cannot bypass; a containment violation stops the server rather than being skipped.
- Two gates run in CI: a static scan that rejects any subprocess spawner, wide bind, WebSocket server or dynamic evaluation across `apps/`, `packages/`, `scripts/` and `hooks/`, and a dependency license allowlist scan over every installed workspace package.
- The hooks installer never places the token in any process's argv (curl reads the environment at fire time), never spawns a process, and never touches the network.

### Not yet shipped

Things a reader might reasonably expect here and will not find:

- No git tag. The version is `0.3.0` across the workspace; the release checklist bumps it to `1.0.0` at release time, and tagging has not been done for any version.
- No code on npm. The root package is publishable so that the name is held, but its tarball is `README`, `LICENSE`, `CHANGELOG` and `SECURITY` only - there is no `bin`, no build output and nothing to run. Every `@agenthropic/*` workspace package stays `private` and unpublished.
- Merge blocking is not total. `main` requires the `ci` check as of 2026-08-25, and refuses force-pushes and deletion, but `enforce_admins` is deliberately off: a red run withholds a contributor's merge and not the sole maintainer's direct push.
- No alerting and no webhooks. The alert port, rules engine and notification sinks are deliberately v2 work and are not on the v1.0 path.
- Retention is implemented but nothing runs it. There is no timer and no HTTP entry point, on purpose, until the retention policy values are signed off; the default policy is a byte-identical no-op that opens no transaction.
- The subagent-hierarchy accuracy claim is not signed off. The annotation loader and the Wilson-bound gate are built, but the hand-labelled corpus they measure against does not exist yet, so the gate reports "substrate unavailable" rather than a passing number.

[Unreleased]: https://github.com/IvanBBaev/agenthropic/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/IvanBBaev/agenthropic/releases/tag/v1.0.0
[0.3.0]: https://github.com/IvanBBaev/agenthropic/tree/40f152457556e7aa0aef9f3edee6edd182e9402c
