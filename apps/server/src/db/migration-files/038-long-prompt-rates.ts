import type { Migration } from '../migrations';

export const migration: Migration = {
  id: 38,
  name: 'long-prompt-rates',
  up(db) {
    // WHY. 2026-12-24. claude-haiku-5-5 has two rate cards: a request whose
    // whole prompt (input + cache reads + cache writes) is over 100,000 tokens
    // is charged at five times the base rates, output included. One dated row
    // could hold one rate, so migration 25 stored the base tier and the cost
    // engine refused every request over it - and one refused request kept its
    // whole session out of the dashboard.
    //
    // WHERE THE FACT LIVES. The tier is a property of a REQUEST, and the only
    // place that sees a whole request is the write path: once the tokens are
    // summed per day the prompt sizes are gone. So the flag is stored beside
    // the tokens it governs, and the two rollups carry the flagged part of
    // their sum:
    //
    //   token_usage.long_prompt   1 when the message's own prompt was over its
    //                             model's base tier. Existing rows are 0 and
    //                             that is a fact, not a default: until now a
    //                             message over the limit was never stored.
    //   *_rollup.long_tokens      the part of `tokens` with long_prompt = 1.
    //                             A second measure, not a key: the primary
    //                             keys, the storage order the readers walk and
    //                             the row counts stay as they were.
    //   model_pricing.usd_per_mtok_long
    //                             the rate for those tokens, on the SAME dated
    //                             row, so both tiers resolve by one lookup.
    //
    // dollars = (tokens - long_tokens) * usd_per_mtok
    //         + long_tokens * usd_per_mtok_long
    //
    // A NULL long rate means "none recorded": tokens that need it are unpriced
    // and reported as such. They are never charged at the base rate.
    db.exec(`
      ALTER TABLE model_pricing ADD COLUMN usd_per_mtok_long REAL
        CHECK (usd_per_mtok_long IS NULL OR usd_per_mtok_long >= 0);
      ALTER TABLE token_usage ADD COLUMN long_prompt INTEGER NOT NULL DEFAULT 0
        CHECK (long_prompt IN (0, 1));
      ALTER TABLE token_usage_rollup ADD COLUMN long_tokens INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE token_usage_branch_rollup ADD COLUMN long_tokens INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE pricing_audit ADD COLUMN usd_per_mtok_long REAL;
      ALTER TABLE pricing_audit ADD COLUMN previous_usd_per_mtok_long REAL;
    `);

    // The published long-prompt rates (platform.claude.com pricing page, read
    // 2026-12-24), USD per million tokens. Written only onto a row that still
    // holds the base rate migration 25 shipped: where the operator recorded a
    // rate of their own, the matching long rate is theirs to record too.
    db.exec(`
      UPDATE model_pricing SET usd_per_mtok_long = 0.5
       WHERE model = 'claude-haiku-5-5' AND bucket = 'input' AND usd_per_mtok = 0.1;
      UPDATE model_pricing SET usd_per_mtok_long = 2.5
       WHERE model = 'claude-haiku-5-5' AND bucket = 'output' AND usd_per_mtok = 0.5;
      UPDATE model_pricing SET usd_per_mtok_long = 0.05
       WHERE model = 'claude-haiku-5-5' AND bucket = 'cache_read' AND usd_per_mtok = 0.01;
      UPDATE model_pricing SET usd_per_mtok_long = 0.625
       WHERE model = 'claude-haiku-5-5' AND bucket = 'cache_write_5m' AND usd_per_mtok = 0.125;
      UPDATE model_pricing SET usd_per_mtok_long = 1
       WHERE model = 'claude-haiku-5-5' AND bucket = 'cache_write_1h' AND usd_per_mtok = 0.2;
    `);

    // Every trigger that writes a rollup row has to carry the new measure, and
    // SQLite cannot alter a trigger, so all nine are dropped and written again.
    // The bodies are migration 16's and migration 33's with `long_tokens`
    // added and nothing else changed; the reasoning behind their shape is
    // spelled out there. The tenth is migration 22's change stamp, which must
    // also see a row that changes tier and nothing else.
    db.exec(`
      DROP TRIGGER token_usage_rollup_usage_insert;
      DROP TRIGGER token_usage_rollup_usage_update;
      DROP TRIGGER token_usage_rollup_usage_delete;
      DROP TRIGGER token_usage_rollup_pricing_insert;
      DROP TRIGGER token_usage_rollup_pricing_update;
      DROP TRIGGER token_usage_rollup_pricing_delete;
      DROP TRIGGER token_usage_branch_rollup_usage_insert;
      DROP TRIGGER token_usage_branch_rollup_usage_update;
      DROP TRIGGER token_usage_branch_rollup_usage_delete;
      DROP TRIGGER token_usage_ingest_seq_update;
    `);

    db.exec(`
      CREATE TRIGGER token_usage_rollup_usage_insert
      AFTER INSERT ON token_usage
      BEGIN
        INSERT INTO token_usage_rollup (session_id, model, bucket, day, rate_effective_from, tokens, row_count, long_tokens)
        VALUES (
          NEW.session_id, NEW.model, NEW.bucket,
          CASE WHEN NEW.occurred_at IS NULL THEN 'unknown'
            ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', NEW.occurred_at), NEW.occurred_at), 1, 10) END, COALESCE((
         SELECT strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from)
           FROM model_pricing mp
          WHERE mp.model = NEW.model
            AND mp.bucket = NEW.bucket
            AND NEW.occurred_at IS NOT NULL
            AND strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) <= COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', NEW.occurred_at), NEW.occurred_at)
          ORDER BY strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) DESC
          LIMIT 1
       ), ''), NEW.tokens, 1, NEW.tokens * NEW.long_prompt
        )
        ON CONFLICT (session_id, model, bucket, day, rate_effective_from) DO UPDATE SET
          tokens    = token_usage_rollup.tokens + excluded.tokens,
          row_count = token_usage_rollup.row_count + excluded.row_count,
          long_tokens = token_usage_rollup.long_tokens + excluded.long_tokens;
      END;

      CREATE TRIGGER token_usage_rollup_usage_update
      AFTER UPDATE ON token_usage
      BEGIN
        INSERT INTO token_usage_rollup (session_id, model, bucket, day, rate_effective_from, tokens, row_count, long_tokens)
        VALUES (
          OLD.session_id, OLD.model, OLD.bucket,
          CASE WHEN OLD.occurred_at IS NULL THEN 'unknown'
            ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', OLD.occurred_at), OLD.occurred_at), 1, 10) END, COALESCE((
         SELECT strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from)
           FROM model_pricing mp
          WHERE mp.model = OLD.model
            AND mp.bucket = OLD.bucket
            AND OLD.occurred_at IS NOT NULL
            AND strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) <= COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', OLD.occurred_at), OLD.occurred_at)
          ORDER BY strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) DESC
          LIMIT 1
       ), ''), -OLD.tokens, -1, -OLD.tokens * OLD.long_prompt
        )
        ON CONFLICT (session_id, model, bucket, day, rate_effective_from) DO UPDATE SET
          tokens    = token_usage_rollup.tokens + excluded.tokens,
          row_count = token_usage_rollup.row_count + excluded.row_count,
          long_tokens = token_usage_rollup.long_tokens + excluded.long_tokens;
        INSERT INTO token_usage_rollup (session_id, model, bucket, day, rate_effective_from, tokens, row_count, long_tokens)
        VALUES (
          NEW.session_id, NEW.model, NEW.bucket,
          CASE WHEN NEW.occurred_at IS NULL THEN 'unknown'
            ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', NEW.occurred_at), NEW.occurred_at), 1, 10) END, COALESCE((
         SELECT strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from)
           FROM model_pricing mp
          WHERE mp.model = NEW.model
            AND mp.bucket = NEW.bucket
            AND NEW.occurred_at IS NOT NULL
            AND strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) <= COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', NEW.occurred_at), NEW.occurred_at)
          ORDER BY strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) DESC
          LIMIT 1
       ), ''), NEW.tokens, 1, NEW.tokens * NEW.long_prompt
        )
        ON CONFLICT (session_id, model, bucket, day, rate_effective_from) DO UPDATE SET
          tokens    = token_usage_rollup.tokens + excluded.tokens,
          row_count = token_usage_rollup.row_count + excluded.row_count,
          long_tokens = token_usage_rollup.long_tokens + excluded.long_tokens;
        DELETE FROM token_usage_rollup
         WHERE session_id = OLD.session_id
           AND model = OLD.model
           AND bucket = OLD.bucket
           AND day = CASE WHEN OLD.occurred_at IS NULL THEN 'unknown'
            ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', OLD.occurred_at), OLD.occurred_at), 1, 10) END
           AND rate_effective_from = COALESCE((
         SELECT strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from)
           FROM model_pricing mp
          WHERE mp.model = OLD.model
            AND mp.bucket = OLD.bucket
            AND OLD.occurred_at IS NOT NULL
            AND strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) <= COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', OLD.occurred_at), OLD.occurred_at)
          ORDER BY strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) DESC
          LIMIT 1
       ), '')
           AND row_count = 0;
      END;

      CREATE TRIGGER token_usage_rollup_usage_delete
      AFTER DELETE ON token_usage
      BEGIN
        INSERT INTO token_usage_rollup (session_id, model, bucket, day, rate_effective_from, tokens, row_count, long_tokens)
        VALUES (
          OLD.session_id, OLD.model, OLD.bucket,
          CASE WHEN OLD.occurred_at IS NULL THEN 'unknown'
            ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', OLD.occurred_at), OLD.occurred_at), 1, 10) END, COALESCE((
         SELECT strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from)
           FROM model_pricing mp
          WHERE mp.model = OLD.model
            AND mp.bucket = OLD.bucket
            AND OLD.occurred_at IS NOT NULL
            AND strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) <= COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', OLD.occurred_at), OLD.occurred_at)
          ORDER BY strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) DESC
          LIMIT 1
       ), ''), -OLD.tokens, -1, -OLD.tokens * OLD.long_prompt
        )
        ON CONFLICT (session_id, model, bucket, day, rate_effective_from) DO UPDATE SET
          tokens    = token_usage_rollup.tokens + excluded.tokens,
          row_count = token_usage_rollup.row_count + excluded.row_count,
          long_tokens = token_usage_rollup.long_tokens + excluded.long_tokens;
        DELETE FROM token_usage_rollup
         WHERE session_id = OLD.session_id
           AND model = OLD.model
           AND bucket = OLD.bucket
           AND day = CASE WHEN OLD.occurred_at IS NULL THEN 'unknown'
            ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', OLD.occurred_at), OLD.occurred_at), 1, 10) END
           AND rate_effective_from = COALESCE((
         SELECT strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from)
           FROM model_pricing mp
          WHERE mp.model = OLD.model
            AND mp.bucket = OLD.bucket
            AND OLD.occurred_at IS NOT NULL
            AND strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) <= COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', OLD.occurred_at), OLD.occurred_at)
          ORDER BY strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) DESC
          LIMIT 1
       ), '')
           AND row_count = 0;
      END;
    `);

    db.exec(`
      CREATE TRIGGER token_usage_rollup_pricing_insert
      AFTER INSERT ON model_pricing
      BEGIN
        DELETE FROM token_usage_rollup
         WHERE model = NEW.model AND bucket = NEW.bucket;
        INSERT INTO token_usage_rollup (session_id, model, bucket, day, rate_effective_from, tokens, row_count, long_tokens)
        SELECT tu.session_id, tu.model, tu.bucket, CASE WHEN tu.occurred_at IS NULL THEN 'unknown'
            ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', tu.occurred_at), tu.occurred_at), 1, 10) END, COALESCE((
         SELECT strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from)
           FROM model_pricing mp
          WHERE mp.model = tu.model
            AND mp.bucket = tu.bucket
            AND tu.occurred_at IS NOT NULL
            AND strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) <= COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', tu.occurred_at), tu.occurred_at)
          ORDER BY strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) DESC
          LIMIT 1
       ), ''),
               SUM(tu.tokens), COUNT(*), SUM(tu.tokens * tu.long_prompt)
          FROM token_usage tu
         WHERE tu.model = NEW.model AND tu.bucket = NEW.bucket
         GROUP BY 1, 2, 3, 4, 5;
      END;

      CREATE TRIGGER token_usage_rollup_pricing_update
      AFTER UPDATE OF model, bucket, effective_from ON model_pricing
      BEGIN
        DELETE FROM token_usage_rollup
         WHERE model = OLD.model AND bucket = OLD.bucket;
        INSERT INTO token_usage_rollup (session_id, model, bucket, day, rate_effective_from, tokens, row_count, long_tokens)
        SELECT tu.session_id, tu.model, tu.bucket, CASE WHEN tu.occurred_at IS NULL THEN 'unknown'
            ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', tu.occurred_at), tu.occurred_at), 1, 10) END, COALESCE((
         SELECT strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from)
           FROM model_pricing mp
          WHERE mp.model = tu.model
            AND mp.bucket = tu.bucket
            AND tu.occurred_at IS NOT NULL
            AND strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) <= COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', tu.occurred_at), tu.occurred_at)
          ORDER BY strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) DESC
          LIMIT 1
       ), ''),
               SUM(tu.tokens), COUNT(*), SUM(tu.tokens * tu.long_prompt)
          FROM token_usage tu
         WHERE tu.model = OLD.model AND tu.bucket = OLD.bucket
         GROUP BY 1, 2, 3, 4, 5;
        DELETE FROM token_usage_rollup
         WHERE model = NEW.model AND bucket = NEW.bucket;
        INSERT INTO token_usage_rollup (session_id, model, bucket, day, rate_effective_from, tokens, row_count, long_tokens)
        SELECT tu.session_id, tu.model, tu.bucket, CASE WHEN tu.occurred_at IS NULL THEN 'unknown'
            ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', tu.occurred_at), tu.occurred_at), 1, 10) END, COALESCE((
         SELECT strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from)
           FROM model_pricing mp
          WHERE mp.model = tu.model
            AND mp.bucket = tu.bucket
            AND tu.occurred_at IS NOT NULL
            AND strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) <= COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', tu.occurred_at), tu.occurred_at)
          ORDER BY strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) DESC
          LIMIT 1
       ), ''),
               SUM(tu.tokens), COUNT(*), SUM(tu.tokens * tu.long_prompt)
          FROM token_usage tu
         WHERE tu.model = NEW.model AND tu.bucket = NEW.bucket
         GROUP BY 1, 2, 3, 4, 5;
      END;

      CREATE TRIGGER token_usage_rollup_pricing_delete
      AFTER DELETE ON model_pricing
      BEGIN
        DELETE FROM token_usage_rollup
         WHERE model = OLD.model AND bucket = OLD.bucket;
        INSERT INTO token_usage_rollup (session_id, model, bucket, day, rate_effective_from, tokens, row_count, long_tokens)
        SELECT tu.session_id, tu.model, tu.bucket, CASE WHEN tu.occurred_at IS NULL THEN 'unknown'
            ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', tu.occurred_at), tu.occurred_at), 1, 10) END, COALESCE((
         SELECT strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from)
           FROM model_pricing mp
          WHERE mp.model = tu.model
            AND mp.bucket = tu.bucket
            AND tu.occurred_at IS NOT NULL
            AND strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) <= COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', tu.occurred_at), tu.occurred_at)
          ORDER BY strftime('%Y-%m-%dT%H:%M:%fZ', mp.effective_from) DESC
          LIMIT 1
       ), ''),
               SUM(tu.tokens), COUNT(*), SUM(tu.tokens * tu.long_prompt)
          FROM token_usage tu
         WHERE tu.model = OLD.model AND tu.bucket = OLD.bucket
         GROUP BY 1, 2, 3, 4, 5;
      END;
    `);

    db.exec(`
      CREATE TRIGGER token_usage_branch_rollup_usage_insert
      AFTER INSERT ON token_usage
      BEGIN
        INSERT INTO token_usage_branch_rollup
          (session_id, model, bucket, day, git_branch, tokens, row_count, long_tokens)
        VALUES (
          NEW.session_id, NEW.model, NEW.bucket,
          CASE WHEN NEW.occurred_at IS NULL THEN 'unknown'
               ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', NEW.occurred_at),
                                    NEW.occurred_at), 1, 10) END,
          COALESCE(NEW.git_branch, ''),
          NEW.tokens, 1, NEW.tokens * NEW.long_prompt
        )
        ON CONFLICT (session_id, model, bucket, day, git_branch) DO UPDATE SET
          tokens    = token_usage_branch_rollup.tokens + excluded.tokens,
          row_count = token_usage_branch_rollup.row_count + excluded.row_count,
            long_tokens = token_usage_branch_rollup.long_tokens + excluded.long_tokens;
      END;

      CREATE TRIGGER token_usage_branch_rollup_usage_update
      AFTER UPDATE ON token_usage
      BEGIN
        INSERT INTO token_usage_branch_rollup
          (session_id, model, bucket, day, git_branch, tokens, row_count, long_tokens)
        VALUES (
          OLD.session_id, OLD.model, OLD.bucket,
          CASE WHEN OLD.occurred_at IS NULL THEN 'unknown'
               ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', OLD.occurred_at),
                                    OLD.occurred_at), 1, 10) END,
          COALESCE(OLD.git_branch, ''),
          -OLD.tokens, -1, -OLD.tokens * OLD.long_prompt
        )
        ON CONFLICT (session_id, model, bucket, day, git_branch) DO UPDATE SET
          tokens    = token_usage_branch_rollup.tokens + excluded.tokens,
          row_count = token_usage_branch_rollup.row_count + excluded.row_count,
            long_tokens = token_usage_branch_rollup.long_tokens + excluded.long_tokens;
        INSERT INTO token_usage_branch_rollup
          (session_id, model, bucket, day, git_branch, tokens, row_count, long_tokens)
        VALUES (
          NEW.session_id, NEW.model, NEW.bucket,
          CASE WHEN NEW.occurred_at IS NULL THEN 'unknown'
               ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', NEW.occurred_at),
                                    NEW.occurred_at), 1, 10) END,
          COALESCE(NEW.git_branch, ''),
          NEW.tokens, 1, NEW.tokens * NEW.long_prompt
        )
        ON CONFLICT (session_id, model, bucket, day, git_branch) DO UPDATE SET
          tokens    = token_usage_branch_rollup.tokens + excluded.tokens,
          row_count = token_usage_branch_rollup.row_count + excluded.row_count,
            long_tokens = token_usage_branch_rollup.long_tokens + excluded.long_tokens;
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
          (session_id, model, bucket, day, git_branch, tokens, row_count, long_tokens)
        VALUES (
          OLD.session_id, OLD.model, OLD.bucket,
          CASE WHEN OLD.occurred_at IS NULL THEN 'unknown'
               ELSE substr(COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', OLD.occurred_at),
                                    OLD.occurred_at), 1, 10) END,
          COALESCE(OLD.git_branch, ''),
          -OLD.tokens, -1, -OLD.tokens * OLD.long_prompt
        )
        ON CONFLICT (session_id, model, bucket, day, git_branch) DO UPDATE SET
          tokens    = token_usage_branch_rollup.tokens + excluded.tokens,
          row_count = token_usage_branch_rollup.row_count + excluded.row_count,
            long_tokens = token_usage_branch_rollup.long_tokens + excluded.long_tokens;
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

    db.exec(`
      CREATE TRIGGER token_usage_ingest_seq_update
      AFTER UPDATE ON token_usage
      WHEN OLD.id IS NOT NEW.id
        OR OLD.session_id IS NOT NEW.session_id
        OR OLD.agent_id IS NOT NEW.agent_id
        OR OLD.message_id IS NOT NEW.message_id
        OR OLD.model IS NOT NEW.model
        OR OLD.bucket IS NOT NEW.bucket
        OR OLD.tokens IS NOT NEW.tokens
        OR OLD.is_compaction_baseline IS NOT NEW.is_compaction_baseline
        OR OLD.occurred_at IS NOT NEW.occurred_at
        OR OLD.long_prompt IS NOT NEW.long_prompt
      BEGIN
        UPDATE ingest_clock SET seq = seq + 1;
        UPDATE sessions SET ingest_seq = (SELECT seq FROM ingest_clock) WHERE id = NEW.session_id;
      END;
    `);
  },
};
