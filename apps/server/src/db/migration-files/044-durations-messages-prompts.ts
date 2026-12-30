import type { Migration } from '../migrations';

export const migration: Migration = {
  id: 44,
  name: 'durations-messages-prompts',
  up(db) {
    // WHY. 2026-12-30. The transcripts say how long the model thought and how
    // long a session waited, which prompt a message was spent on, who wrote to
    // whom, where a session came from, which MCP servers were not ready and
    // which tool calls were refused. None of it was stored. What tool_calls,
    // hook_runs, compactions and api_errors already hold is not repeated here.
    //
    // session_durations. ONE ROW FOR EVERY SESSION READ SINCE THIS MIGRATION,
    // with NULLs when the session recorded no durations. The row is therefore
    // also the mark that the other tables below were filled for the session:
    // with it, no rows there means none were recorded; without it, the session
    // has not been read again and nothing is known. Four figures of Claude
    // Code's own clock, from one record, cumulative at its last write:
    //   wall_ms                 from start to that record, waits for the user in.
    //   api_ms                  waiting for the model, over all agents.
    //   api_without_retries_ms  the same without failed attempts and pauses.
    //   tool_ms                 tools running.
    // Agents run side by side, so the parts can exceed the whole.
    //
    // usage_message_facts. One row per usage message that reaches a prompt or
    // thought, keyed as the ledger is and apart from it for the reasons
    // migration 43 gives. thinking_ms is part of the wait for the model.
    //
    // prompts. A prompt's id, instant and what submitted it; origin is NULL
    // when the record does not say.
    //
    // agent_messages. One row per END of a message: 'sent' is the call that
    // sent it, 'received' the record it arrived as. One message can be two
    // rows, so the ends are never added up. match_key is the id both ends
    // share, NULL when none was recorded. kind 'handback' is a subagent giving
    // its result to its parent. delivered is what the call's answer says. The
    // agent is the one of THIS session; the peer is the other end, as far as
    // the record names it. No row here is an edge of the agent tree.
    //
    // session_lineage. The sessions a session says it derives from. On a
    // resume or a compaction the source is the session itself.
    //
    // mcp_server_problems. One server named as pending or failed by one record.
    // Observations, not attempts: a server that stays down is named again.
    // server is NULL when its name is not one that may be stored.
    //
    // tool_denials. One call that did not run. The tool's name is the call's, in
    // tool_calls. 'interrupted' and 'cancelled' are nobody's refusal. A hook's
    // refusal is 'permission-rule' with decided_by 'hook'.
    //
    // PRIVACY. Ids, instants, numbers, closed words and names under the label
    // storage rule (ingest/label.ts). Never the text of a message or a prompt,
    // a tool input, a reason, an error message, or an address a message was
    // sent to.
    //
    // INDEXES. (session_id, instant) serves the session page and the instant
    // alone a period across sessions, as in migration 41. usage_message_facts
    // is reached through the ledger. The trigger is migration 43's.
    db.exec(`
      CREATE TABLE session_durations (
        session_id             TEXT    NOT NULL PRIMARY KEY,
        wall_ms                INTEGER CHECK (wall_ms >= 0),
        api_ms                 INTEGER CHECK (api_ms >= 0),
        api_without_retries_ms INTEGER CHECK (api_without_retries_ms >= 0),
        tool_ms                INTEGER CHECK (tool_ms >= 0)
      ) WITHOUT ROWID;

      CREATE TABLE usage_message_facts (
        message_id  TEXT    NOT NULL PRIMARY KEY,
        prompt_id   TEXT    CHECK (length(prompt_id) BETWEEN 1 AND 128),
        thinking_ms INTEGER CHECK (thinking_ms >= 0)
      ) WITHOUT ROWID;
      CREATE INDEX idx_usage_message_facts_prompt
        ON usage_message_facts (prompt_id) WHERE prompt_id IS NOT NULL;

      CREATE TRIGGER token_usage_message_facts_delete
      AFTER DELETE ON token_usage
      WHEN NOT EXISTS (SELECT 1 FROM token_usage WHERE message_id = OLD.message_id)
      BEGIN
        DELETE FROM usage_message_facts WHERE message_id = OLD.message_id;
      END;

      CREATE TABLE prompts (
        prompt_id    TEXT NOT NULL PRIMARY KEY CHECK (length(prompt_id) BETWEEN 1 AND 128),
        session_id   TEXT NOT NULL,
        submitted_at TEXT NOT NULL CHECK (submitted_at GLOB
          '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
        origin       TEXT CHECK (origin IN ('human', 'peer', 'task-notification', 'coordinator',
          'auto-continuation', 'unclassified', 'other'))
      );
      CREATE INDEX idx_prompts_session ON prompts (session_id, submitted_at);
      CREATE INDEX idx_prompts_submitted_at ON prompts (submitted_at);

      CREATE TABLE agent_messages (
        id            TEXT    NOT NULL PRIMARY KEY CHECK (length(id) BETWEEN 1 AND 128),
        session_id    TEXT    NOT NULL,
        agent_id      TEXT    NOT NULL,
        direction     TEXT    NOT NULL CHECK (direction IN ('sent', 'received')),
        kind          TEXT    NOT NULL CHECK (kind IN ('message', 'handback')),
        occurred_at   TEXT    NOT NULL CHECK (occurred_at GLOB
          '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
        peer_kind     TEXT    CHECK (peer_kind IN ('agent', 'name', 'session', 'main', 'parent')),
        peer_agent_id TEXT    CHECK (length(peer_agent_id) BETWEEN 1 AND 128),
        peer_name     TEXT    CHECK (length(peer_name) BETWEEN 1 AND 120),
        match_key     TEXT    CHECK (length(match_key) BETWEEN 1 AND 128),
        delivered     INTEGER CHECK (delivered IN (0, 1))
      );
      CREATE INDEX idx_agent_messages_session ON agent_messages (session_id, occurred_at);
      CREATE INDEX idx_agent_messages_occurred_at ON agent_messages (occurred_at);
      CREATE INDEX idx_agent_messages_match_key
        ON agent_messages (match_key) WHERE match_key IS NOT NULL;

      CREATE TABLE session_lineage (
        session_id        TEXT NOT NULL,
        relation          TEXT NOT NULL CHECK (relation IN ('resume', 'compact', 'subprocess', 'other')),
        source_session_id TEXT NOT NULL CHECK (length(source_session_id) BETWEEN 1 AND 128),
        source_started_at TEXT CHECK (source_started_at GLOB
          '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
        PRIMARY KEY (session_id, relation, source_session_id)
      ) WITHOUT ROWID;
      CREATE INDEX idx_session_lineage_source ON session_lineage (source_session_id);

      CREATE TABLE mcp_server_problems (
        uuid        TEXT    NOT NULL,
        state       TEXT    NOT NULL CHECK (state IN ('pending', 'failed')),
        ordinal     INTEGER NOT NULL CHECK (ordinal >= 0),
        session_id  TEXT    NOT NULL,
        agent_id    TEXT    NOT NULL,
        recorded_at TEXT    NOT NULL CHECK (recorded_at GLOB
          '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
        server      TEXT    CHECK (length(server) BETWEEN 1 AND 120),
        error_code  TEXT    CHECK (length(error_code) BETWEEN 1 AND 64),
        will_retry  INTEGER CHECK (will_retry IN (0, 1)),
        PRIMARY KEY (uuid, state, ordinal)
      );
      CREATE INDEX idx_mcp_server_problems_session
        ON mcp_server_problems (session_id, recorded_at);
      CREATE INDEX idx_mcp_server_problems_recorded_at ON mcp_server_problems (recorded_at);

      CREATE TABLE tool_denials (
        uuid        TEXT NOT NULL PRIMARY KEY,
        session_id  TEXT NOT NULL,
        agent_id    TEXT NOT NULL,
        denied_at   TEXT NOT NULL CHECK (denied_at GLOB
          '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
        kind        TEXT NOT NULL CHECK (kind IN ('automode-blocked', 'automode-unavailable',
          'permission-rule', 'user-rejected', 'interrupted', 'cancelled', 'other')),
        decided_by  TEXT CHECK (decided_by IN ('config', 'hook')),
        tool_use_id TEXT CHECK (length(tool_use_id) BETWEEN 1 AND 128)
      );
      CREATE INDEX idx_tool_denials_session ON tool_denials (session_id, denied_at);
      CREATE INDEX idx_tool_denials_denied_at ON tool_denials (denied_at);
    `);
  },
};
