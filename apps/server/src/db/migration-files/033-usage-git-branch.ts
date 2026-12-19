import type { Migration } from '../migrations';

export const migration: Migration = {
  id: 33,
  name: 'usage-git-branch',
  up(db) {
    // WHY. 2026-12-19. "What did this branch cost?" had no answer: the ledger
    // knew a session and a project, never a branch. Claude Code writes the
    // checked-out branch on every transcript line (`gitBranch`), so the branch
    // a usage record ran on is a field read, not an inference.
    //
    // WHY PER USAGE ROW AND NOT PER SESSION. Measured on the author's corpus
    // (the 200 newest main transcripts, 2026-12-19): 74 recorded more than one
    // branch, one of them 52, and 3 sessions had a subagent on a branch its
    // parent never recorded (a worktree). One branch per session would file
    // the whole of such a session - typically the long, expensive ones - under
    // a branch most of it never ran on. The branch therefore lives where the
    // tokens do.
    //
    // git_branch: the `gitBranch` of the message's own line after the label
    // storage rule (ingest/label.ts): credential shapes masked, one line, at
    // most 120 code points - the third free text from a transcript this
    // database stores, after `sessions.title` and `agents.description`, and
    // held to the same bound by the same CHECK. NULL means the line named no
    // branch, or the row was stored before this migration and its transcript
    // has not been re-read since. WHY a line would name none is not claimed
    // here: in the measurement above every session named at least one.
    // `HEAD` is stored as written: it is the name git gives a detached
    // checkout.
    //
    // Not listed in migration 22's ingest_seq trigger, for the reason
    // `sessions.title` is not: the first boot after this migration re-reads
    // the whole corpus (checkpoint revision 7) to fill the column, and
    // stamping every session then would report all of them as changed.
    db.exec(`
      ALTER TABLE token_usage ADD COLUMN git_branch TEXT
        CHECK (git_branch IS NULL OR length(git_branch) BETWEEN 1 AND 120);
    `);

    // THE BRANCH ROLLUP, and why it is a second table.
    //
    // `token_usage_rollup` (migration 16) is what every cost read is bounded
    // by, and it is held to the ledger by three proof suites. Its grain is
    // deliberately left alone. This table is its sibling at the grain
    //
    //     (session_id, model, bucket, day, git_branch)
    //
    // storing TOKENS, never dollars, and - unlike its sibling - NOT the
    // resolved pricing row. That omission is the design: with no rate in the
    // key, no trigger here resolves a dated rate and no `model_pricing` change
    // can make a row stale, so this table needs none of migration 16's pricing
    // triggers. A reader prices a row by looking up the rate key the sibling
    // already resolved for the same (session, model, bucket, day). On the rare
    // day that sibling holds more than one rate key for the group - a price
    // that took effect mid-day - the reader splits that one group from the
    // ledger instead (api/read-models/cost-branches.ts). The two tables must
    // agree on the token total of every such group, and the reader refuses to
    // answer when they do not.
    //
    // THE KEY ORDER is the sibling's with the rate key swapped for the branch.
    // Both tables are WITHOUT ROWID, so each is stored in its primary-key
    // order, and with a shared four-column prefix the two storage orders list
    // the same groups in the same sequence: the reader walks them side by side
    // with no sort and no lookup table.
    //
    // `git_branch` is '' for "no branch recorded", a total non-NULL encoding
    // for the reason `rate_effective_from` has one: NULLs are DISTINCT in a
    // uniqueness constraint, so ON CONFLICT would never match. '' cannot
    // collide with a real branch - the CHECK above makes it unstorable.
    //
    // `row_count`, the WITHOUT ROWID choice and the signed-upsert / prune-last
    // trigger bodies are migration 16's, for migration 16's reasons, which are
    // spelled out there and not repeated: a group of zero-token rows is still
    // a group, a subtract may run before the row it targets exists, and a
    // group that touches 0 between a subtract and its add must survive.
    db.exec(`
      CREATE TABLE token_usage_branch_rollup (
        session_id TEXT    NOT NULL,
        model      TEXT    NOT NULL,
        bucket     TEXT    NOT NULL,
        day        TEXT    NOT NULL,
        git_branch TEXT    NOT NULL,
        tokens     INTEGER NOT NULL,
        row_count  INTEGER NOT NULL,
        PRIMARY KEY (session_id, model, bucket, day, git_branch)
      ) WITHOUT ROWID;
    `);

    // THE SQL IS WRITTEN OUT, not built by helper functions as migration 16's
    // is. A helper arrow function is exactly what put migration 16 among the
    // migrations whose checksum differs between tsx and vitest (esbuild's
    // keepNames wraps it); one `db.exec` of one literal carries no printer
    // class at all (test/migrations-checksum-stability.test.ts). The price is
    // repetition, so read it as three shapes:
    //
    //   the day      CASE WHEN x.occurred_at IS NULL THEN 'unknown' ELSE
    //                substr(COALESCE(strftime(..., x.occurred_at), x.occurred_at), 1, 10)
    //                Migration 16's expression, token for token in what it
    //                computes: the two tables are joined on `day`, so they
    //                must derive it identically, and deriving it through the
    //                canonicalizing function is what makes the key the same
    //                whichever trigger on one event SQLite fires first.
    //   the delta    one signed upsert, +tokens/+1 for NEW, -tokens/-1 for OLD.
    //   the prune    delete the OLD group when its row_count reached 0, last.
    //
    // Seeded from the ledger itself, not from the sibling rollup: one grouped
    // scan with the triggers' own expressions and no dated-rate lookup. Every
    // stored row has a NULL branch at this point, so the seed is the sibling
    // summed over its rate keys - which a test asserts rather than assumes.
    db.exec(`
      INSERT INTO token_usage_branch_rollup
        (session_id, model, bucket, day, git_branch, tokens, row_count)
      SELECT tu.session_id, tu.model, tu.bucket,
             CASE WHEN tu.occurred_at IS NULL THEN 'unknown'
                  ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', tu.occurred_at),
                                       tu.occurred_at), 1, 10) END,
             COALESCE(tu.git_branch, ''),
             SUM(tu.tokens), COUNT(*)
        FROM token_usage tu
       GROUP BY 1, 2, 3, 4, 5;
    `);

    // An UPDATE that changes only `git_branch` - the backfill a re-read
    // performs - moves the row's tokens from the '' group to the branch's.
    // The same UPDATE reaches migration 16's trigger with an unchanged key,
    // where its subtract and add cancel exactly.
    db.exec(`
      CREATE TRIGGER token_usage_branch_rollup_usage_insert
      AFTER INSERT ON token_usage
      BEGIN
        INSERT INTO token_usage_branch_rollup
          (session_id, model, bucket, day, git_branch, tokens, row_count)
        VALUES (
          NEW.session_id, NEW.model, NEW.bucket,
          CASE WHEN NEW.occurred_at IS NULL THEN 'unknown'
               ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', NEW.occurred_at),
                                    NEW.occurred_at), 1, 10) END,
          COALESCE(NEW.git_branch, ''),
          NEW.tokens, 1
        )
        ON CONFLICT (session_id, model, bucket, day, git_branch) DO UPDATE SET
          tokens    = token_usage_branch_rollup.tokens + excluded.tokens,
          row_count = token_usage_branch_rollup.row_count + excluded.row_count;
      END;

      CREATE TRIGGER token_usage_branch_rollup_usage_update
      AFTER UPDATE ON token_usage
      BEGIN
        INSERT INTO token_usage_branch_rollup
          (session_id, model, bucket, day, git_branch, tokens, row_count)
        VALUES (
          OLD.session_id, OLD.model, OLD.bucket,
          CASE WHEN OLD.occurred_at IS NULL THEN 'unknown'
               ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', OLD.occurred_at),
                                    OLD.occurred_at), 1, 10) END,
          COALESCE(OLD.git_branch, ''),
          -OLD.tokens, -1
        )
        ON CONFLICT (session_id, model, bucket, day, git_branch) DO UPDATE SET
          tokens    = token_usage_branch_rollup.tokens + excluded.tokens,
          row_count = token_usage_branch_rollup.row_count + excluded.row_count;
        INSERT INTO token_usage_branch_rollup
          (session_id, model, bucket, day, git_branch, tokens, row_count)
        VALUES (
          NEW.session_id, NEW.model, NEW.bucket,
          CASE WHEN NEW.occurred_at IS NULL THEN 'unknown'
               ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', NEW.occurred_at),
                                    NEW.occurred_at), 1, 10) END,
          COALESCE(NEW.git_branch, ''),
          NEW.tokens, 1
        )
        ON CONFLICT (session_id, model, bucket, day, git_branch) DO UPDATE SET
          tokens    = token_usage_branch_rollup.tokens + excluded.tokens,
          row_count = token_usage_branch_rollup.row_count + excluded.row_count;
        DELETE FROM token_usage_branch_rollup
         WHERE session_id = OLD.session_id
           AND model = OLD.model
           AND bucket = OLD.bucket
           AND day = CASE WHEN OLD.occurred_at IS NULL THEN 'unknown'
                      ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', OLD.occurred_at),
                                           OLD.occurred_at), 1, 10) END
           AND git_branch = COALESCE(OLD.git_branch, '')
           AND row_count = 0;
      END;

      CREATE TRIGGER token_usage_branch_rollup_usage_delete
      AFTER DELETE ON token_usage
      BEGIN
        INSERT INTO token_usage_branch_rollup
          (session_id, model, bucket, day, git_branch, tokens, row_count)
        VALUES (
          OLD.session_id, OLD.model, OLD.bucket,
          CASE WHEN OLD.occurred_at IS NULL THEN 'unknown'
               ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', OLD.occurred_at),
                                    OLD.occurred_at), 1, 10) END,
          COALESCE(OLD.git_branch, ''),
          -OLD.tokens, -1
        )
        ON CONFLICT (session_id, model, bucket, day, git_branch) DO UPDATE SET
          tokens    = token_usage_branch_rollup.tokens + excluded.tokens,
          row_count = token_usage_branch_rollup.row_count + excluded.row_count;
        DELETE FROM token_usage_branch_rollup
         WHERE session_id = OLD.session_id
           AND model = OLD.model
           AND bucket = OLD.bucket
           AND day = CASE WHEN OLD.occurred_at IS NULL THEN 'unknown'
                      ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', OLD.occurred_at),
                                           OLD.occurred_at), 1, 10) END
           AND git_branch = COALESCE(OLD.git_branch, '')
           AND row_count = 0;
      END;
    `);
  },
};
