# ADR-0014: Usage labels live in a table beside the ledger

- **Status:** proposed — built by migration 43; the owner has not ratified it yet
- **Date:** 2026-12-30
- **Deciders:** Ivan Baev (project owner) — to be confirmed
- **Source:** [the data model](../../architecture/data-model.md#usage_attribution--what-the-tokens-were-spent-under)

## Context

The ledger, `token_usage`, says how many tokens a message cost, on which model and for which
agent. Claude Code also records the skill a message ran under, the MCP server and tool, the
agent type, who issued the request, and the effort level. Reads of cost by these labels need
them next to the tokens.

The last label added to the ledger, `git_branch` (migration 33), is a column of
`token_usage`. The obvious choice was to do the same again. Three facts speak against it:

- The ledger holds one row per message and price bucket: five per message, about 2.2 million
  rows on the author's corpus. All five rows of a message have the same labels, so seven
  columns would store each label five times.
- The labels of messages already stored arrive with a re-read of the corpus. As columns, that
  is an `UPDATE` of nearly every ledger row, and `token_usage` has triggers that keep two
  roll-ups and a change counter exact.
- `token_usage` is the project's ground truth. A change that never writes it cannot damage it.

## Decision

The labels are stored in `usage_attribution`, one row per message with at least one label,
keyed by `message_id`. The table holds no session, agent, instant or token count: those stay
in the ledger, and readers join. Neither the migration nor its writer changes a ledger row.

## Acceptance criteria

- Tokens, dollars, roll-ups and the owner of every ledger row are the same before and after
  the migration, on every database version the upgrade matrix covers.
- A label row exists only for a message the ledger holds, and is removed with the message's
  last ledger row.
- A second ingest of an unchanged corpus updates no row.

## Consequences

- **Positive:** the ledger is not rewritten, and the migration only creates an empty table. A
  label row cannot disagree with the ledger about a session, an agent or a time.
- **Negative / costs:** every read by label is a join on `message_id`. A message with no row
  must be reported as "not recorded", so a reader has to use a `LEFT JOIN`; an inner join
  would lose tokens without a sign.
- **Negative / costs:** a change of labels alone moves no change counter. A cache of a read by
  label needs its own key.
- **Follow-ups:** the reads by skill, MCP server, agent type, request source and effort. A
  read by label over the whole ledger takes seconds on the author's corpus, and one over 30 days
  up to 1.7 s, so these reads need a period. A roll-up by label is a separate decision. It can be
  added later from the stored rows, without a re-read of the corpus.

## Alternatives considered

- **Columns on `token_usage`, as `git_branch`.** One join less for the reader. It lost on the
  three facts above.
- **Labels on one of the five bucket rows only.** No repetition, but which row holds them
  would be a convention that every reader has to know, and a message need not have the same
  buckets as another.
- **Only a roll-up by label, like `token_usage_branch_rollup`.** Fast to read, but its source
  would not be stored: it could not be rebuilt or checked without a re-read of the corpus.
