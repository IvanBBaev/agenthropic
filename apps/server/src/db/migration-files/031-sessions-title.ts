import type { Migration } from '../migrations';

export const migration: Migration = {
  id: 31,
  name: 'sessions-title',
  up(db) {
    // WHY. 2026-12-09. A session was identified on screen by eight characters
    // of its uuid and a project slug: nothing a reader could recognise it by.
    // Claude Code already writes a generated title for every session into the
    // main transcript (`ai-title` records), so the name is a field read, not
    // an inference, and no prompt text is involved.
    //
    // title: the last usable `aiTitle` of the latest pass that read the main
    // transcript, after the label storage rule (ingest/label.ts): credential
    // shapes masked, one line, at most 120 code points. NULL means no title
    // record was seen, the row was never re-parsed since this migration, or
    // the row was created by a hook. This is the first free text from a
    // transcript that this database stores; the CHECK holds the bound at the
    // storage layer, so no write path can widen it by accident.
    //
    // Not listed in migration 22's ingest_seq trigger, like cost_state: a
    // title appearing is not a change /api/changes reports, and the first
    // boot after this migration re-reads the whole corpus (checkpoint
    // revision 5) - stamping every session then would report all of them as
    // changed at once.
    db.exec(`
      ALTER TABLE sessions ADD COLUMN title TEXT
        CHECK (title IS NULL OR length(title) BETWEEN 1 AND 120);
    `);
  },
};
