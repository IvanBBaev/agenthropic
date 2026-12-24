import type { Migration } from '../migrations';

export const migration: Migration = {
  id: 37,
  name: 'model-pricing-opus-5-6-sonnet-5-6',
  up(db) {
    // WHY. 2026-12-24. The real corpus carries usage on `claude-opus-5-6` with
    // no rate, so it is stored and reported as unpriced. `claude-sonnet-5-6` is
    // the same generation, listed on the same page, and is added before its
    // first use rather than after.
    //
    // SOURCE. https://platform.claude.com/docs/en/about-claude/pricing,
    // fetched 2026-12-24, USD per million tokens:
    //   Claude Opus 5.6     input 4   5m write 5     1h write 8   read 0.20   output 20
    //   Claude Sonnet 5.6   input 2   5m write 2.50  1h write 4   read 0.10   output 10
    // Their cache_read is 0.05x input, not the seed's 0.1x, so every rate is
    // copied from the page rather than derived, and spelled inside the SQL text
    // so the checksum covers every figure. Standard rates only: model_pricing
    // has no dimension for fast mode, batch or US-only inference.
    //
    // ON CONFLICT DO NOTHING and the FLOOR instant for the reasons migration 36
    // gives: a rate an operator already set stays, and stored tokens are priced
    // by migration 16's trigger with no re-ingest. PROVISIONAL like the rest of
    // the seed.
    db.exec(`
      INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from) VALUES
        ('claude-opus-5-6',   'input',          4,   '2026-01-01T00:00:00.000Z'),
        ('claude-opus-5-6',   'output',         20,  '2026-01-01T00:00:00.000Z'),
        ('claude-opus-5-6',   'cache_read',     0.2, '2026-01-01T00:00:00.000Z'),
        ('claude-opus-5-6',   'cache_write_5m', 5,   '2026-01-01T00:00:00.000Z'),
        ('claude-opus-5-6',   'cache_write_1h', 8,   '2026-01-01T00:00:00.000Z'),
        ('claude-sonnet-5-6', 'input',          2,   '2026-01-01T00:00:00.000Z'),
        ('claude-sonnet-5-6', 'output',         10,  '2026-01-01T00:00:00.000Z'),
        ('claude-sonnet-5-6', 'cache_read',     0.1, '2026-01-01T00:00:00.000Z'),
        ('claude-sonnet-5-6', 'cache_write_5m', 2.5, '2026-01-01T00:00:00.000Z'),
        ('claude-sonnet-5-6', 'cache_write_1h', 4,   '2026-01-01T00:00:00.000Z')
      ON CONFLICT (model, bucket, effective_from) DO NOTHING;
    `);
  },
};
