import type { Migration } from '../migrations';

export const migration: Migration = {
  id: 40,
  name: 'status-evidence',
  up(db) {
    // WHY. 2026-12-26. A status said what was believed and not why. A
    // 'completed' a hook observed, one read from a transcript and an 'unknown'
    // the watchdog inferred were one bare word, and with no instant beside it
    // two pieces of evidence could only be ordered by which arrived first.
    //
    // status_source: which of the five producers the status came from.
    // status_at: the instant the evidence is ABOUT, not when it was read. For a
    // hook, when it was received; for a transcript record, its own timestamp;
    // for the watchdog, the last activity the silence is measured from.
    //
    // agents.ended_as: what ended the run, for a status that ends one. A killed
    // agent is 'completed' in status, so without this column nothing stored would
    // tell it from one that finished its work. Sessions have none: a session
    // carries the status of its main agent, and that has no recorded ending.
    //
    // NULL in both status columns means the row has not been written since this migration and
    // where its status came from is not known. A source with a NULL instant is
    // legal: the watchdog marks an agent that has no readable stamp at all, so
    // no CHECK ties the two together.
    //
    // Not listed in migration 22's ingest_seq triggers, for the reason
    // agents.description is not: the first boot after this migration re-reads
    // the whole corpus (checkpoint revision 11), and stamping every row then
    // would report every session as changed at once. A status that moves does
    // stamp the row, as before.
    db.exec(`
      ALTER TABLE agents ADD COLUMN status_source TEXT
        CHECK (status_source IS NULL OR status_source IN
          ('hook', 'sidecar', 'parent_transcript', 'own_transcript', 'watchdog'));
      ALTER TABLE agents ADD COLUMN status_at TEXT;
      ALTER TABLE agents ADD COLUMN ended_as TEXT
        CHECK (ended_as IS NULL OR ended_as IN ('completed', 'failed', 'killed'));
      ALTER TABLE sessions ADD COLUMN status_source TEXT
        CHECK (status_source IS NULL OR status_source IN
          ('hook', 'sidecar', 'parent_transcript', 'own_transcript', 'watchdog'));
      ALTER TABLE sessions ADD COLUMN status_at TEXT;
    `);
  },
};
