import type { Migration } from '../migrations';

export const migration: Migration = {
  id: 42,
  name: 'identity-outcomes',
  up(db) {
    // WHY. 2026-12-29. A session could not be found by the name its owner gave
    // it, nor by the pull request it produced, and an agent did not say how it
    // was started. All of it was in the transcripts and nowhere here.
    //
    // PRIVACY. These columns hold names people typed, so what is NOT here
    // matters as much: no prompt, no tool input or output, no command line, no
    // commit message, no commit id, no URL, no agent answer. Titles, names,
    // actions, phases and labels have passed the label storage rule
    // (ingest/label.ts): credential shapes masked, one line, at most 120
    // characters. A value that must be exact to be of use (repository, branch,
    // worktree path, model, effort, isolation) is stored only when that rule
    // changes nothing in it, and is NULL otherwise. A pull request link
    // without a storable repository has no row.
    //
    // sessions.custom_title, sessions.agent_name: the last ones set in Claude
    // Code. NULL when none was. `title` stays the generated one.
    //
    // session_pull_requests. One row per pull request Claude Code linked to a
    // session. Keyed per session: two sessions can work on one pull request.
    //   linked_at  the first link's instant; NULL when no link had one.
    // git_operations. One row per operation a tool result reports. One result
    // can report a commit and a push, so the key is the record's uuid and the
    // kind. NULL in a column means the record did not say.
    //   action     such as 'created' or 'merged', as recorded.
    //   branch     the branch label; for kind 'branch' the ref acted on.
    //
    // agent_spawns. How one subagent was started. A table of its own and not
    // columns on agents: agents is what the tree and the change counters are
    // built on, and none of this may move either.
    //   asked_*         what the spawner's call named; NULL when it named
    //                   nothing, or when the call was not read.
    //   ran_background  what the agent's sidecar says. Kept apart from
    //                   asked_background: the two do differ.
    //   spawn_depth     Claude Code's own figure. The tree never uses it.
    //   worktree_*      where the agent worked. worktree_removed says the
    //                   directory was cleanly removed; a path seen before that
    //                   stays.
    //
    // workflow_runs, workflow_run_agents. One row per run and per agent of it.
    // A run's phases are the distinct phases of its agents.
    //   journal_recorded  0 when only the agents' files were found.
    //   position          the agent's place in the journal, from 0.
    //   result_recorded   whether the journal has a result, never the result.
    //                     NULL when the journal does not name the agent.
    // The run's own name, status and duration are in another file, which also
    // holds prompt text and which nothing here reads.
    //
    // No foreign keys, as on the tables of migration 41: a journal can name an
    // agent that left no transcript.
    //
    // Not listed in migration 22's ingest_seq triggers, for the reason
    // tool_calls is not: the first boot after this migration re-reads the
    // whole corpus (checkpoint revision 13) to fill all of this. Retention has
    // no rule for these tables, so nothing in them expires.
    db.exec(`
      ALTER TABLE sessions ADD COLUMN custom_title TEXT
        CHECK (custom_title IS NULL OR length(custom_title) BETWEEN 1 AND 120);
      ALTER TABLE sessions ADD COLUMN agent_name TEXT
        CHECK (agent_name IS NULL OR length(agent_name) BETWEEN 1 AND 120);

      CREATE TABLE session_pull_requests (
        session_id TEXT    NOT NULL,
        repository TEXT    NOT NULL CHECK (length(repository) BETWEEN 3 AND 120),
        number     INTEGER NOT NULL CHECK (number > 0),
        linked_at  TEXT    CHECK (linked_at IS NULL OR linked_at GLOB
          '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
        PRIMARY KEY (session_id, repository, number)
      );
      CREATE INDEX idx_session_pull_requests_pr ON session_pull_requests (repository, number);

      CREATE TABLE git_operations (
        uuid                    TEXT    NOT NULL,
        kind                    TEXT    NOT NULL CHECK (kind IN ('branch', 'commit', 'push', 'pr')),
        session_id              TEXT    NOT NULL,
        agent_id                TEXT    NOT NULL,
        occurred_at             TEXT    NOT NULL CHECK (occurred_at GLOB
          '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
        action                  TEXT    CHECK (action IS NULL OR length(action) BETWEEN 1 AND 120),
        branch                  TEXT    CHECK (branch IS NULL OR length(branch) BETWEEN 1 AND 120),
        pull_request_number     INTEGER CHECK (pull_request_number IS NULL OR pull_request_number > 0),
        pull_request_repository TEXT    CHECK (pull_request_repository IS NULL
          OR length(pull_request_repository) BETWEEN 3 AND 120),
        PRIMARY KEY (uuid, kind)
      );
      CREATE INDEX idx_git_operations_session ON git_operations (session_id, occurred_at);
      CREATE INDEX idx_git_operations_occurred_at ON git_operations (occurred_at);

      CREATE TABLE agent_spawns (
        agent_id         TEXT    NOT NULL PRIMARY KEY,
        session_id       TEXT    NOT NULL,
        asked_background INTEGER CHECK (asked_background IS NULL OR asked_background IN (0, 1)),
        ran_background   INTEGER CHECK (ran_background IS NULL OR ran_background IN (0, 1)),
        asked_model      TEXT    CHECK (asked_model IS NULL OR length(asked_model) BETWEEN 1 AND 120),
        asked_effort     TEXT    CHECK (asked_effort IS NULL OR length(asked_effort) BETWEEN 1 AND 120),
        asked_isolation  TEXT    CHECK (asked_isolation IS NULL
          OR length(asked_isolation) BETWEEN 1 AND 120),
        is_fork          INTEGER NOT NULL CHECK (is_fork IN (0, 1)),
        spawn_depth      INTEGER CHECK (spawn_depth IS NULL OR spawn_depth >= 0),
        worktree_path    TEXT    CHECK (worktree_path IS NULL OR length(worktree_path) BETWEEN 1 AND 120),
        worktree_branch  TEXT    CHECK (worktree_branch IS NULL
          OR length(worktree_branch) BETWEEN 1 AND 120),
        worktree_removed INTEGER NOT NULL CHECK (worktree_removed IN (0, 1))
      );
      CREATE INDEX idx_agent_spawns_session ON agent_spawns (session_id);

      CREATE TABLE workflow_runs (
        session_id       TEXT    NOT NULL,
        run_id           TEXT    NOT NULL CHECK (length(run_id) BETWEEN 4 AND 120),
        journal_recorded INTEGER NOT NULL CHECK (journal_recorded IN (0, 1)),
        PRIMARY KEY (session_id, run_id)
      );

      CREATE TABLE workflow_run_agents (
        session_id      TEXT    NOT NULL,
        run_id          TEXT    NOT NULL,
        agent_id        TEXT    NOT NULL,
        position        INTEGER CHECK (position IS NULL OR position >= 0),
        phase           TEXT    CHECK (phase IS NULL OR length(phase) BETWEEN 1 AND 120),
        label           TEXT    CHECK (label IS NULL OR length(label) BETWEEN 1 AND 120),
        result_recorded INTEGER CHECK (result_recorded IS NULL OR result_recorded IN (0, 1)),
        PRIMARY KEY (session_id, run_id, agent_id)
      );
      CREATE INDEX idx_workflow_run_agents_agent ON workflow_run_agents (agent_id);
    `);
  },
};
