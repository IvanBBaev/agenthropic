import type { Migration } from '../migrations';

export const migration: Migration = {
  id: 43,
  name: 'usage-attribution',
  up(db) {
    // WHY. 2026-12-29. The ledger says how many tokens a message cost, on which
    // model and for which agent. It did not say under which skill, for which
    // MCP server, from which kind of request or at which effort level.
    //
    // usage_attribution. One row per message that carries at least one label,
    // keyed as the ledger is. A table of its own and not columns on
    // token_usage: the ledger holds five rows per message, so columns would
    // store each label five times, and filling them would be an UPDATE of
    // every ledger row, each one firing the roll-up and change-counter
    // triggers. Here no statement of this migration, and none of its writer,
    // touches a ledger row. A message without a row carries no label: readers
    // LEFT JOIN and report it as not recorded.
    //
    // The row holds no session, agent or instant. Those are the ledger's, and a
    // second copy could disagree with it.
    //   skill, plugin    what the message ran under, and where that came from.
    //   mcp_server/tool  the MCP server and tool the record names.
    //   agent_type       the type the record names. NULL for a user-defined
    //                    agent, whose type is agents.subagent_type.
    //   request_source   who issued the request; a closed set.
    //   effort           the level the message ran at; a closed set. What a
    //                    spawn asked for is agent_spawns.asked_effort.
    // NULL is "not recorded, or not a value that may be stored", never "none".
    //
    // PRIVACY. Names only: no prompt, no tool input or output, no server
    // address or command. A name is stored only when the label storage rule
    // (ingest/label.ts) changes nothing in it.
    //
    // The trigger removes the row with the last ledger row of its message, for
    // retention and for a message another session takes over alike. A message's
    // five rows can be deleted in two steps, so it looks for the last one.
    db.exec(`
      CREATE TABLE usage_attribution (
        message_id     TEXT PRIMARY KEY,
        skill          TEXT CHECK (length(skill) BETWEEN 1 AND 120),
        plugin         TEXT CHECK (length(plugin) BETWEEN 1 AND 120),
        mcp_server     TEXT CHECK (length(mcp_server) BETWEEN 1 AND 120),
        mcp_tool       TEXT CHECK (length(mcp_tool) BETWEEN 1 AND 120),
        agent_type     TEXT CHECK (length(agent_type) BETWEEN 1 AND 120),
        request_source TEXT CHECK (request_source IN ('sdk', 'agent:builtin', 'agent:custom')),
        effort         TEXT CHECK (effort IN ('low', 'medium', 'high', 'xhigh', 'max'))
      ) WITHOUT ROWID;

      CREATE INDEX idx_usage_attribution_skill
        ON usage_attribution (skill) WHERE skill IS NOT NULL;
      CREATE INDEX idx_usage_attribution_mcp
        ON usage_attribution (mcp_server, mcp_tool) WHERE mcp_server IS NOT NULL;

      CREATE TRIGGER token_usage_attribution_delete
      AFTER DELETE ON token_usage
      WHEN NOT EXISTS (SELECT 1 FROM token_usage WHERE message_id = OLD.message_id)
      BEGIN
        DELETE FROM usage_attribution WHERE message_id = OLD.message_id;
      END;
    `);
  },
};
