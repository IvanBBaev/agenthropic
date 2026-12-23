import type { Migration } from '../migrations';

export const migration: Migration = {
  id: 36,
  name: 'model-pricing-fable-5-2',
  up(db) {
    // WHY. 2026-12-24. The real corpus carries usage on `claude-fable-5-2` and
    // the seed has no row for it. Since R2 that no longer halts ingest: the
    // tokens are stored and reported as unpriced, so every total that contains
    // them reads lower than the usage really cost.
    //
    // SOURCE. https://platform.claude.com/docs/en/about-claude/pricing,
    // fetched 2026-12-24, USD per million tokens:
    //   Claude Fable 5.2   input 8   5m write 10   1h write 16   read 0.20  output 40
    // Its cache_read is 0.025x input, not the seed's 0.1x, so every rate is
    // copied from the page rather than derived, and spelled inside the SQL text
    // as in migrations 18-20, 24 and 25 so the checksum covers every figure.
    // Standard rates only: model_pricing has no dimension for fast mode, batch
    // or US-only inference.
    //
    // ON CONFLICT DO NOTHING, unlike the earlier pricing migrations. They
    // predate the operator CLI (R15). This id was unpriced while the CLI
    // existed, so an operator may already have set its rates at this very
    // instant; replacing them here would change a figure `pricing_audit`
    // records as in force, with no audit row to say so. The operator's rate
    // stays, and only the missing buckets are filled.
    //
    // FLOOR. The seed's canonical instant (2026-01-01), so every message ever
    // stamped with this id is priced. Migration 16's trigger rebuilds the
    // rollup slice, so tokens already stored are priced with no re-ingest.
    // PROVISIONAL like the rest of the seed.
    db.exec(`
      INSERT INTO model_pricing (model, bucket, usd_per_mtok, effective_from) VALUES
        ('claude-fable-5-2', 'input',          8,   '2026-01-01T00:00:00.000Z'),
        ('claude-fable-5-2', 'output',         40,  '2026-01-01T00:00:00.000Z'),
        ('claude-fable-5-2', 'cache_read',     0.2, '2026-01-01T00:00:00.000Z'),
        ('claude-fable-5-2', 'cache_write_5m', 10,  '2026-01-01T00:00:00.000Z'),
        ('claude-fable-5-2', 'cache_write_1h', 16,  '2026-01-01T00:00:00.000Z')
      ON CONFLICT (model, bucket, effective_from) DO NOTHING;
    `);
  },
};
