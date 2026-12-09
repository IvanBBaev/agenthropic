import type { Migration } from '../migrations';

export const migration: Migration = {
  id: 32,
  name: 'agents-description',
  up(db) {
    // WHY. 2026-12-09. An agent node said only its subagent type
    // (`general-purpose`, `Explore`, ...), so five nodes of one type in one
    // session could not be told apart without opening the transcript. The
    // spawner already names each spawn: the `Agent` call's short description,
    // which Claude Code copies into the `agent-<hex>.meta.json` sidecar. It is
    // a field read, not an inference, and it is not the spawn prompt.
    //
    // description: the sidecar's `description` after the label storage rule
    // (ingest/label.ts): credential shapes masked, one line, at most 120 code
    // points. NULL means the sidecar carries none (older CLI versions, about
    // one sidecar in four on the author's corpus), the agent is the main
    // agent, the row was never re-parsed since this migration, or the sidecar
    // was not read by the latest pass - the upsert keeps a stored value over
    // a NULL for that last case. The CHECK holds the bound at the storage
    // layer, the same one `sessions.title` (migration 31) carries.
    //
    // The MODEL an agent ran on is deliberately not a column. The sidecar's
    // `model` is the alias the spawner requested, not what ran; the models
    // that ran are already ground truth in `token_usage.model`, and the read
    // models aggregate them from there.
    //
    // Not listed in migration 22's ingest_seq trigger, for the reason
    // `sessions.title` is not: the first boot after this migration re-reads
    // the whole corpus (checkpoint revision 6), and stamping every agent then
    // would report every session as changed at once.
    db.exec(`
      ALTER TABLE agents ADD COLUMN description TEXT
        CHECK (description IS NULL OR length(description) BETWEEN 1 AND 120);
    `);
  },
};
