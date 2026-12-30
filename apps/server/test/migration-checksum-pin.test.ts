/**
 * The migration checksums, PINNED as literals.
 *
 * `migrationChecksum` records a content hash per migration in `schema_version`
 * and re-verifies it on every run, so an in-place edit of an already-applied
 * migration fails loudly. That guard has one blind spot, and it is the worst
 * possible one: it can only fire against a database that already has rows -
 * i.e. in a USER's database, after the divergence is committed. CI runs against
 * virgin temp databases, where a checksum is written and verified inside the
 * same process, so CI agrees with itself no matter what the value is. Pinning
 * the values here is what turns "the checksum verifies" into "the checksum is
 * THIS".
 *
 * WHAT THE PIN CATCHES
 *
 *  1. An in-place edit of any migration's `up` body, of its id or its name, or
 *     of the frozen module constants the hash also covers (TOKEN_BUCKETS,
 *     PRICING_SEED_EFFECTIVE_FROM, PRICING_SEED). Each of those flips at least
 *     one literal below, in CI, before any operator database sees it. This is
 *     the case the pin serves fully.
 *  2. A change in the transform of the executor THIS TEST runs under. The hashed
 *     text is `up.toString()`, which is TRANSFORMED source, not the bytes on
 *     disk, so the literals are a property of the executor as much as of the
 *     code.
 *
 * MEASURED, AND THE REASON (2) IS NARROWER THAN IT SOUNDS
 *
 * This package has two executors in its run path and they still do not fully
 * agree, but the gap has narrowed. Re-measured on 2026-09-01 by dumping
 * `migrationChecksum` over the exported `migrations` under each executor and
 * comparing the two tables, after review H-1 replaced the whitespace-only
 * normalisation with a lexer that additionally drops comments and separators
 * that are redundant before a closing `)`, `]` or `}`:
 *
 *   vitest (vite's transform, esbuild at the time; what this file pins) and `tsx` (what
 *   `pnpm start`, `pnpm dev` and `pnpm bench` run) now produce an IDENTICAL
 *   checksum for THIRTY-NINE of the forty-four migrations - ids 1-6, 8, 9,
 *   10, 12, 13, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32,
 *   33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43 and 44. They differ on ids 7, 11,
 *   14, 15 and 16. Running the pre-H-1 whitespace-only formula over the SAME two transform outputs puts the
 *   agreement at ZERO, so the agreeing set is what H-1 bought.
 *
 * Migration 17 (`agents-outcome-cause`) was appended after H-1 and joined that
 * agreeing set on the same re-measurement, which is a property of its body
 * rather than luck: it is one `db.exec` of a single template literal, with no
 * number literal, no `new` expression and no arrow function, so it carries
 * none of the five printer differences enumerated next. Migration 18
 * (`model-pricing-opus-5-fable-5-1`, appended 2026-09-10) was built to that
 * same shape on purpose - its ten rates are spelled inside the SQL text of the
 * one template literal rather than as JS number literals, because a `0.5` in
 * JS would have re-printed as `.5` under tsx and made it a sixth divergent id
 * - and it joined the agreeing set on its own measurement. Migration 19
 * (`model-pricing-opus-5-5`, appended 2026-09-26) is a five-row copy of that
 * shape and joined the same way, measured identical under both executors on
 * the day it was written. Migration 20 (`model-pricing-sonnet-5-official`,
 * appended the same day) is the same five-row shape and joined the same way,
 * measured identical under tsx, vitest and `node --experimental-strip-types`.
 * Migration 21 (`sessions-partial-and-dropped-usage`, appended 2026-10-01) is
 * one `db.exec` of a single template literal of three `ALTER TABLE` statements
 * - no JS number literal, no `new`, no arrow function - and joined the set on
 * its own measurement, identical under tsx and vitest on the day it was written.
 * Migration 23 (`alerts-core`, appended 2026-10-24) is one `db.exec` of a single
 * template literal creating the four alerting tables and two indexes - its
 * CHECK bounds (1 and 60, 0 and 1) live in the SQL text, not as JS number
 * literals - and was measured identical under tsx and vitest
 * (fd2b7de682727403689df5cefc879d7cf8a691cfe356578b8af38de3c91acd4e) on the day
 * it was written, with the twenty-two rows above it re-measured unchanged.
 * Migration 24 (`model-pricing-sonnet-5-5`, appended 2026-10-28) is the
 * five-row pricing shape of migrations 19 and 20 and was measured identical
 * under tsx and vitest
 * (29a6e5a896eec71b9c1dee327267c2f3f0ca0889eee22ee31e1398180412b1f2) on the
 * day it was written.
 * Migration 25 (`model-pricing-haiku-5-5-base-tier`, appended 2026-10-30) is
 * the same five-row pricing shape and was measured identical under tsx and
 * vitest
 * (85bf302cb1957935241ebae03b417c88002074e4175337ba3e2414e741b7efb8) on the
 * day it was written.
 * Migration 26 (`sessions-format-census`, appended 2026-11-08) is one `db.exec`
 * of a single template literal of two `ALTER TABLE` statements and was measured
 * identical under tsx and vitest
 * (084792449b0fe890e12a21ffa04037f4096f6ac4d14b1ceb736e68cfa8cf5e27) on the
 * day it was written.
 * Migration 27 (`pricing-audit`, appended 2026-11-14) is one `db.exec` of a
 * single template literal - a table and two append-only triggers, no number
 * literal, no `new`, no arrow function - and was measured identical under tsx
 * and vitest
 * (447e64481647a9ddebcc2897a878d7fa4deecebb97d0ff128dba0d3d3544e5e8) on the
 * day it was written, with migrations 24-26 re-measured unchanged.
 * Migration 28 (`orchestration-edges-prompt-id-source`, appended 2026-11-14)
 * is one `db.exec` of a single template literal - migration 13's edge-table
 * rebuild plus the migration-22 trigger, no number literal, no `new`, no arrow
 * function - and was measured identical under tsx and vitest
 * (08086b97513ebf4617eda7ab87a4e8235dd789c6e7cf76118560bcd25e06bb67) on the
 * day it was written, with migrations 24-27 re-measured unchanged.
 * Migration 29 (`sessions-cost-state`, appended 2026-11-19) is one `db.exec`
 * of a single template literal holding one `ALTER TABLE` - migration 26's
 * shape - and was measured identical under tsx and vitest
 * (8965228d9439fad6a0231b530f6b5a4834c9abecad70a969c939dba7ffe2801c) on the
 * day it was written, with migrations 26-28 re-measured unchanged.
 * Migration 30 (`ingest-failures`, appended 2026-11-20, ARC-5) is the first
 * file migration (`migration-files/`): one `db.exec` of a single template
 * literal holding one `CREATE TABLE`, and was measured identical under tsx and
 * vitest (a80c0837db53f7e36f1fa7a73c38feeed828a6c9be915cd234805404dca7a3ee)
 * on the day it was written.
 * Migration 31 (`sessions-title`, appended 2026-12-09) is a file migration of
 * migration 29's shape - one `db.exec` of a single template literal holding
 * one `ALTER TABLE` - and was measured identical under tsx and vitest
 * (b96e9bafc2fc6d56dbb17629d3015f26f6ca44ce567814475e2f160fd12ff194) on the
 * day it was written.
 * Migration 32 (`agents-description`, appended 2026-12-09) has the same shape
 * - one `ALTER TABLE` in a single template literal - and was measured
 * identical under tsx and vitest
 * (2af2c91322c05006f57596a4cb2fb3d781b5144bfcefaf40cb4afb66d14ce128) on the
 * day it was written.
 * Migration 33 (`usage-git-branch`, appended 2026-12-19) carries a column, a
 * rollup table, its seed and three triggers - the trigger family migration 16
 * builds with helper arrow functions, here written out as literal SQL in three
 * `db.exec` calls of one template literal each, precisely so that it would not
 * join 16 in the residual set. Measured identical under tsx and vitest
 * (f3427390ce90f2a8ce5015c605513eaa7973e1a78c3c3a4a238f3c4ce720f99f) on the
 * day it was written.
 * Migration 34 (`api-errors`, appended 2026-12-22) is one `db.exec` of a single
 * template literal - one table and its two indexes, every CHECK bound inside
 * the SQL text - and was measured identical under tsx and vitest
 * (623ad8bc28aa04642918448e9a24e622f9945ee32bb392452425488591477c28) on the
 * day it was written.
 * Migration 35 (`tool-calls`, appended 2026-12-23) is the same shape - one
 * `db.exec` of a single template literal, a table and its index - and was
 * measured identical under tsx and vitest
 * (3378b927bed197a4d42ad6dbaadc501cefc7203b55170e5fc584d15145d5f18b) on the
 * day it was written.
 * Migration 36 (`model-pricing-fable-5-2`, appended 2026-12-24) is one
 * `db.exec` of a single template literal with every rate inside the SQL text,
 * like migrations 18-20, 24 and 25, and was measured identical under tsx and
 * vitest (c8778ebc62867b0f1117695b9119df0ebb498a19a1540d83798cc9f32c7a5783)
 * on the day it was written.
 * Migration 37 (`model-pricing-opus-5-6-sonnet-5-6`, appended 2026-12-24) is
 * the same shape with ten rows and was measured identical under tsx and vitest
 * (67f9faa7c881174c7990a097d4771bb93578029be251145a3f563a0a4d5bb69f) on the
 * day it was written.
 * Migration 38 (`long-prompt-rates`, appended 2026-12-24) is one `db.exec` of
 * literal SQL and was measured identical under tsx and vitest
 * (626b2511a28e7d652139b67152cd52422c2abcf87bb07fe0a14dd19e598cc0d0) on the
 * day it was written.
 * Migration 39 (`ledger-delete-clock`, appended 2026-12-25) is one `db.exec` of
 * literal SQL and was measured identical under tsx and vitest
 * (7e24c20e1ffb1967218cec12a697925932e582e0ee2538df0d8b51876cafad19) on the
 * day it was written.
 * Migration 40 (`status-evidence`, appended 2026-12-26) is one `db.exec` of
 * literal SQL and was measured identical under tsx and vitest
 * (d282ecc382deeca1db12d5d90fcfdb10a6ccafbd88b553425bc70682db188319) on the
 * day it was written.
 * Migration 41 (`session-records`, appended 2026-12-26) is one `db.exec` of
 * literal SQL and was measured identical under tsx and vitest
 * (e9c867868975444f280608fb9ff89b18c686a405cb7af7097e2863b3684f5a02) on the
 * day it was written.
 * Migration 42 (`identity-outcomes`, appended 2026-12-29) is one `db.exec` of
 * literal SQL and was measured identical under tsx and vitest
 * (37d86c34ef86992a3ca3dc8db1f6076611db022f7a5550e42bcdffbe87da1ec4) on the
 * day it was written.
 * Migration 43 (`usage-attribution`, appended 2026-12-29) is one `db.exec` of
 * literal SQL and was measured identical under tsx and vitest
 * (7f4ac0ccacdb4d2d93b716d927a0db1d2ca83607179340717eaa4d1c433667c4) on the
 * day it was written.
 * Migration 44 (`durations-messages-prompts`, appended 2026-12-30) is one
 * `db.exec` of literal SQL and was measured identical under tsx and vitest
 * (8b19539d1009291fd20070ee15228a60ad49b0edcc4bf19b287cc5219806d7f1) on the
 * day it was written.
 *
 * RE-MEASURED 2026-12-25 for vite 8, whose transform is oxc and no longer
 * esbuild. The tsx values did not move, so no operator database is affected. On
 * the vitest side four rows moved: 7 and 11 now EQUAL their tsx values, 14 and
 * 15 changed and still differ from tsx, and 16 kept its value. The residual set
 * is three: ids 14, 15 and 16. The paragraphs above describe the set as it was
 * before that date, when it also held 7 and 11.
 *
 * The residual three were diffed token by token AFTER normalisation, so what
 * follows is the list of differences that actually survive, not a guess at them.
 * All of them are tsx re-spelling what vite passes through, except the empty
 * statement, which vite's printer adds:
 *
 *   14     `new Map` for `new Map()`, `\0` for `\u0000`, `void 0` for
 *          `undefined`, two concatenated error messages folded into one
 *          template each - plus four EMPTY STATEMENTS, a `;` that vite emits
 *          after a block's closing `}`. That `;` trails a `}` rather than
 *          preceding a closer, so the formula's redundant-separator rule
 *          deliberately does not reach it.
 *   15     one folded error message, two such empty statements, and esbuild's
 *          `keepNames` `__name(...)` wrapper round two arrow functions
 *          (`shapeGuard`, `rejects`), whose single parameter also loses its
 *          parentheses.
 *   16     that same wrapper and those same parentheses, on seven arrow
 *          functions, and nothing else.
 *
 * String QUOTING is deliberately absent from that list. It was checked: both
 * transforms chose the same quotes for every plain string, so no quoting
 * difference survives normalisation beyond the folded messages named above - it
 * is a thing a printer is free to vary, not a thing one currently varies here.
 *
 * Cancelling what does survive would mean re-printing literals and unwrapping
 * helper calls into some canonical form, which by definition changes the bytes
 * tsx produces today - i.e. it would invalidate every checksum already sitting
 * in an operator's database. `migrationChecksum` in `migrations.ts` documents
 * that trade-off; `migrations-checksum-stability.test.ts` pins the residual three
 * as data.
 *
 * The consequence, stated plainly: for those three, a checksum recorded in a
 * real operator database - written by the server, which runs under tsx - is NOT
 * the literal pinned below. Nothing has ever noticed, because each process only
 * ever compares its own transform against itself. So this file pins the CI
 * transform. It detects any content edit (which flips both sets), and it
 * detects a change to the transform vitest uses; it does NOT independently pin
 * the value an operator's `schema_version` holds.
 *
 * WHAT THE PIN DOES NOT DO. None of this is hedging; each is a real limit:
 *
 *  - It does not prove that either transform is the RIGHT one. It pins the one
 *    CI runs so that changing it is a deliberate, visible act.
 *  - It cannot protect a database that was already migrated under a different
 *    transform. Those checksums are bytes in somebody's `schema_version`, and
 *    this test is a compile-time fact that reaches none of them. It makes a flip
 *    detectable before shipping, never repairable afterwards. (`runMigrations`
 *    also backfills a NULL checksum on trust-on-first-verify, so a pre-checksum
 *    database records whatever content is current at its first verified run;
 *    that history is unrecoverable here too.)
 *  - It inherits every blind spot of the formula it pins, and H-1 widened them
 *    from one channel to three. Whitespace is still stripped before hashing, so
 *    a whitespace-only edit inside a string literal is invisible; a comment-only
 *    edit is now invisible too, and so is adding or removing a separator that is
 *    redundant before a closing `)`, `]` or `}`. The last two are by design - a
 *    comment cannot change what a migration does, and neither can a `;` a
 *    printer is free to emit or omit - but they are blind spots all the same,
 *    and migrations.ts documents all three trade-offs itself. And the hash
 *    sees UNEVALUATED template source, so editing how `BUCKET_CHECK` is derived
 *    changes the SQL migration 6 emits while every literal below stays
 *    identical - a gap asserted below rather than merely claimed.
 *  - A green run says nothing about whether a migration is CORRECT. It says only
 *    that it is still the same migration it was.
 *
 * MEASURED ANSWER to the comment-sensitivity question (evidence in the last two
 * tests): two `up` bodies differing ONLY by a comment produce the SAME checksum,
 * and under this executor the formula's own lexer is the only reason. Since
 * vite 8 the transform KEEPS comments, so `toString()` hands them to the hash;
 * the lexer drops them. (tsx still deletes them before the hash runs, and so did
 * vite 7.) The same holds for source no transform has touched, which is what
 * `node --experimental-strip-types` gives it.
 *
 * What that lexer rule bought at H-1, when both executors named at the top of
 * this file were esbuild and deleted comments themselves: comment-dropping
 * contributed nothing to the eleven-of-sixteen agreement reported then - that
 * was the separator rule's doing. What it bought is agreement with a
 * comment-preserving executor, and that was measured too: `node
 * --experimental-strip-types`, which leaves comments standing, went from
 * agreeing with tsx on ZERO of the sixteen to agreeing on the SAME eleven -
 * and, re-measured on 2026-09-01, on migration 17 as well, and on 2026-09-10 on
 * migration 18 too, and on 2026-09-26 on migrations 19 and 20, so all three
 * executors now agree on the same fifteen.
 */
import { describe, expect, it } from 'vitest';
import { migrationChecksum, migrations, type Migration } from '../src/db/migrations';

interface PinnedChecksum {
  readonly id: number;
  readonly name: string;
  /** sha-256 hex, produced by running the real `migrationChecksum` under vitest. */
  readonly checksum: string;
}

/**
 * Derived by executing the real `migrationChecksum` over the real exported
 * `migrations` array - never hand-derived from the formula. Regenerate ONLY with
 * a conscious answer to "why did this change?": a diff here is either an edited
 * migration or a changed transform, and both are incidents.
 *
 * They HAVE been regenerated once, at review H-1, and the answer to "why" is on
 * the record because re-pinning is otherwise exactly the anti-pattern the
 * paragraph above warns about. H-1 changed the normalisation, so all sixteen
 * values below moved. What makes that a re-pin and not an incident is a separate
 * measurement: under `tsx` - the executor an operator's database was actually
 * migrated by - all sixteen checksums came out BYTE-IDENTICAL across the change,
 * so no deployed `schema_version` row was invalidated. Only the vitest-side
 * literals moved, and they are a compile-time artefact of vite's transform, not
 * of anything an operator stores. The tsx side is pinned independently in
 * `migrations-checksum-stability.test.ts` (`OPERATOR_CHECKSUMS`); that table is
 * the one that must never move without a migration-compatibility story, and at
 * H-1 it did not move. A future diff here has no such excuse waiting for it.
 *
 * APPENDING IS NOT RE-PINNING, and the two must never be conflated. Migration
 * 17 was appended to `migrations` on 2026-09-01 and one row was appended below
 * for it. The sixteen rows above that one were re-measured on the same run,
 * under vitest AND under tsx, and came out byte-identical to what they already
 * said - which is what makes this an append rather than the incident the
 * paragraphs above describe. Migration 18 followed the same procedure on
 * 2026-09-10: one row appended, and the seventeen above it re-measured under
 * vitest, tsx and `node --experimental-strip-types` and found byte-identical.
 * That is the only shape a diff in this table may legitimately take: a new row
 * at the end, every older row untouched.
 *
 * One exception is on the record: on 2026-12-25 vite 8 replaced the transform
 * itself, and rows 7, 11, 14 and 15 were re-pinned to what it produces. The tsx
 * table was measured in the same run and did not move.
 */
const PINNED: readonly PinnedChecksum[] = [
  {
    id: 1,
    name: 'events-raw-append-only',
    checksum: '107d36cc226abe28be915d22f365a95dc89d0f0a99295a2811c2f58ccc5eb579',
  },
  {
    id: 2,
    name: 'sessions',
    checksum: '799032eebc8df6dfde58db00cbeb7c5874e37b2a73cd793a73cae065efa9b31f',
  },
  {
    id: 3,
    name: 'events',
    checksum: 'f926d86618cdda580341d152714ac976a8d64d3d80417b56391fde3dcee5f508',
  },
  {
    id: 4,
    name: 'agents-self-referential',
    checksum: 'bb3bdf2fd004b1dea501a5a723641cfcef16672893e236d3f30fda2f23c56be6',
  },
  {
    id: 5,
    name: 'orchestration-edges',
    checksum: '4bda485ca1f35981a00b813c0323ece22a44964038296db11b5eae5f2d3faec6',
  },
  {
    id: 6,
    name: 'token-usage',
    checksum: '6c8d1bb57d038fff2b7bbaab667e8306db6d7249d8ffa97c345f95bbab65eba4',
  },
  {
    id: 7,
    name: 'model-pricing-with-seed',
    checksum: '036cff68ae16eec8f994548b5b853368d5089a432478e4fef4e642b74f59013c',
  },
  {
    id: 8,
    name: 'token-usage-main-agent-attribution',
    checksum: 'c509fc63bcaba634c5c000b955de9eb010d97e1684005363c5b709cabb95278b',
  },
  {
    id: 9,
    name: 'ingest-checkpoints',
    checksum: '30b4d024dfaff2786d78b2bf9815590c7956a30e9045d7556983091aaf967499',
  },
  {
    id: 10,
    name: 'retention-scan-indexes',
    checksum: 'bd559951e62b04612f71864016d1164670a635aeee6101dab134eba2612be596',
  },
  {
    id: 11,
    name: 'model-pricing-seed-convergence',
    checksum: '146c8bca3eedcf1de47511b40ce21b7a2bb8485b0c132f3e1442017a004f5eac',
  },
  {
    id: 12,
    name: 'orchestration-edge-endpoint-indexes',
    checksum: '91d8a4a68a55a0f0bc62bb988103a2c4d6c3e2f7708ab5bea29f79433ce628c5',
  },
  {
    id: 13,
    name: 'orchestration-edges-legacy-explore-source',
    checksum: 'f6f4c01936e782476c5c30402599ba2462b6fdec79e68511411529d6d5ee629b',
  },
  {
    id: 14,
    name: 'model-pricing-canonical-effective-from',
    checksum: 'c737aae51db4ea0e5d658059a0d94b9cc9aec69b5e0660c3a87fed383fbc0993',
  },
  {
    id: 15,
    name: 'token-usage-canonical-occurred-at',
    checksum: '2a227ee460f19ba30c92d32f37093249dedfc9f7d4b6fe50d77be36c54ec3ea9',
  },
  {
    id: 16,
    name: 'token-usage-rollup',
    checksum: '0943cfbc1329162777666d137cd4012112992b128659fd7081f47d427485702a',
  },
  {
    id: 17,
    name: 'agents-outcome-cause',
    checksum: '05ff7a6f95a7ff9432e38bd164c593b95c163fdcd1e461008a75e3fea01f1c41',
  },
  {
    id: 18,
    name: 'model-pricing-opus-5-fable-5-1',
    checksum: 'ec11bd686759b257661764839b23befa7813e89846328f79ce1c3bd48888ce8a',
  },
  {
    id: 19,
    name: 'model-pricing-opus-5-5',
    checksum: '4efb01c611acb6d2723aed7beb74d1e82ec676b970adf64857ce1d40537a6920',
  },
  {
    id: 20,
    name: 'model-pricing-sonnet-5-official',
    checksum: '1ab85d628e8fc59a527933d0bb247289f733f4bac43cb5e24d2de53092dbbaed',
  },
  {
    id: 21,
    name: 'sessions-partial-and-dropped-usage',
    checksum: 'be69986f328412a763d1b92ccdfc887f5a31cf07944cf51439d9c4132bd029fd',
  },
  {
    id: 22,
    name: 'sessions-ingest-seq',
    checksum: '2f3ad6d3e4add8bca1fbdc263dc9469aace137ba169426266dac881803ac23ae',
  },
  {
    id: 23,
    name: 'alerts-core',
    checksum: 'fd2b7de682727403689df5cefc879d7cf8a691cfe356578b8af38de3c91acd4e',
  },
  {
    id: 24,
    name: 'model-pricing-sonnet-5-5',
    checksum: '29a6e5a896eec71b9c1dee327267c2f3f0ca0889eee22ee31e1398180412b1f2',
  },
  {
    id: 25,
    name: 'model-pricing-haiku-5-5-base-tier',
    checksum: '85bf302cb1957935241ebae03b417c88002074e4175337ba3e2414e741b7efb8',
  },
  {
    id: 26,
    name: 'sessions-format-census',
    checksum: '084792449b0fe890e12a21ffa04037f4096f6ac4d14b1ceb736e68cfa8cf5e27',
  },
  {
    id: 27,
    name: 'pricing-audit',
    checksum: '447e64481647a9ddebcc2897a878d7fa4deecebb97d0ff128dba0d3d3544e5e8',
  },
  {
    id: 28,
    name: 'orchestration-edges-prompt-id-source',
    checksum: '08086b97513ebf4617eda7ab87a4e8235dd789c6e7cf76118560bcd25e06bb67',
  },
  {
    id: 29,
    name: 'sessions-cost-state',
    checksum: '8965228d9439fad6a0231b530f6b5a4834c9abecad70a969c939dba7ffe2801c',
  },
  {
    id: 30,
    name: 'ingest-failures',
    checksum: 'a80c0837db53f7e36f1fa7a73c38feeed828a6c9be915cd234805404dca7a3ee',
  },
  {
    id: 31,
    name: 'sessions-title',
    checksum: 'b96e9bafc2fc6d56dbb17629d3015f26f6ca44ce567814475e2f160fd12ff194',
  },
  {
    id: 32,
    name: 'agents-description',
    checksum: '2af2c91322c05006f57596a4cb2fb3d781b5144bfcefaf40cb4afb66d14ce128',
  },
  {
    id: 33,
    name: 'usage-git-branch',
    checksum: 'f3427390ce90f2a8ce5015c605513eaa7973e1a78c3c3a4a238f3c4ce720f99f',
  },
  {
    id: 34,
    name: 'api-errors',
    checksum: '623ad8bc28aa04642918448e9a24e622f9945ee32bb392452425488591477c28',
  },
  {
    id: 35,
    name: 'tool-calls',
    checksum: '3378b927bed197a4d42ad6dbaadc501cefc7203b55170e5fc584d15145d5f18b',
  },
  {
    id: 36,
    name: 'model-pricing-fable-5-2',
    checksum: 'c8778ebc62867b0f1117695b9119df0ebb498a19a1540d83798cc9f32c7a5783',
  },
  {
    id: 37,
    name: 'model-pricing-opus-5-6-sonnet-5-6',
    checksum: '67f9faa7c881174c7990a097d4771bb93578029be251145a3f563a0a4d5bb69f',
  },
  {
    id: 38,
    name: 'long-prompt-rates',
    checksum: '626b2511a28e7d652139b67152cd52422c2abcf87bb07fe0a14dd19e598cc0d0',
  },
  {
    id: 39,
    name: 'ledger-delete-clock',
    checksum: '7e24c20e1ffb1967218cec12a697925932e582e0ee2538df0d8b51876cafad19',
  },
  {
    id: 40,
    name: 'status-evidence',
    checksum: 'd282ecc382deeca1db12d5d90fcfdb10a6ccafbd88b553425bc70682db188319',
  },
  {
    id: 41,
    name: 'session-records',
    checksum: 'e9c867868975444f280608fb9ff89b18c686a405cb7af7097e2863b3684f5a02',
  },
  {
    id: 42,
    name: 'identity-outcomes',
    checksum: '37d86c34ef86992a3ca3dc8db1f6076611db022f7a5550e42bcdffbe87da1ec4',
  },
  {
    id: 43,
    name: 'usage-attribution',
    checksum: '7f4ac0ccacdb4d2d93b716d927a0db1d2ca83607179340717eaa4d1c433667c4',
  },
  {
    id: 44,
    name: 'durations-messages-prompts',
    checksum: '8b19539d1009291fd20070ee15228a60ad49b0edcc4bf19b287cc5219806d7f1',
  },
];

/** The literal whitespace normalisation `migrationChecksum` applies. */
const squeeze = (source: string): string => source.replace(/\s+/g, '');

/** Whole-line `//` comments only: enough for the bodies it is used on here. */
const dropCommentLines = (source: string): string => source.replace(/^\s*\/\/.*$/gm, '');

/**
 * Migration 2's normalised body, verbatim - the shortest migration, pinned as
 * TEXT rather than as a hash. Sixteen hex strings can only ever say "something
 * moved"; this one says what the hash actually eats.
 *
 * Its comment lines are dropped first, because vite 8 leaves them in and their
 * wording is not part of what the hash eats. The rest goes through `squeeze`, i.e. through the pre-H-1 whitespace-only
 * normalisation, deliberately: that is what makes the executor difference
 * legible here. This text ends `);}` under vitest and `)}` under tsx, because
 * tsx's esbuild elides the redundant semicolon. What `migrationChecksum` now
 * consumes is one step further on - its lexer drops that semicolon under BOTH
 * executors, which is precisely why migration 2's checksum is one of the eleven
 * the two executors now agree on.
 */
const PINNED_NORMALISED_MIGRATION_2 =
  'up(db){db.exec(`CREATETABLEsessions(idTEXTPRIMARYKEY,project_slugTEXT,started_atTEXT,last_activity_atTEXT,statusTEXT);`);}';

/**
 * Referenced by both comment probes so neither body can be optimised away to
 * nothing - a probe whose normalised body were empty would collide vacuously.
 */
const probeSink: string[] = [];
const PROBE_SQL = 'CREATE TABLE probe (id INTEGER PRIMARY KEY);';

/**
 * Two migrations identical in id, name and effect, differing ONLY by a comment
 * in the `up` body. Written as ordinary source in this file on purpose: they go
 * through the same transform as `src/db/migrations.ts`, so comparing them
 * measures the EXECUTOR rather than a string this test invented.
 */
const COMMENTED_PROBE: Migration = {
  id: 0,
  name: 'comment-probe',
  up() {
    // This comment is the only difference from UNCOMMENTED_PROBE.
    probeSink.push(PROBE_SQL);
  },
};

const UNCOMMENTED_PROBE: Migration = {
  id: 0,
  name: 'comment-probe',
  up() {
    probeSink.push(PROBE_SQL);
  },
};

/**
 * The same two bodies as raw text that no transform has touched - a stand-in for
 * an executor that PRESERVES comments. `migrationChecksum` reads its input
 * through `up.toString()`, so pinning `toString` is enough to feed the REAL
 * function untransformed source; nothing about the formula is re-derived here.
 */
function migrationWithSource(source: string): Migration {
  const up = (): void => undefined;
  Object.defineProperty(up, 'toString', { value: () => source });
  return { id: 0, name: 'comment-probe', up };
}

const UNTRANSFORMED_WITH_COMMENT = `up() {
    // This comment is the only difference from UNCOMMENTED_PROBE.
    probeSink.push(PROBE_SQL);
  }`;
const UNTRANSFORMED_WITHOUT_COMMENT = `up() {
    probeSink.push(PROBE_SQL);
  }`;

describe('migration checksum pin', () => {
  it('computes exactly the pinned checksum for every migration', () => {
    const computed = migrations.map((migration) => ({
      id: migration.id,
      name: migration.name,
      checksum: migrationChecksum(migration),
    }));
    // One `toEqual` over the whole table rather than a loop of assertions: the
    // failure output then shows every literal that moved at once, which
    // separates "someone edited migration 11" from "the transform changed" at a
    // glance - one row versus thirty.
    expect(computed).toEqual(PINNED);
  });

  it('pins every migration in the exported array - count and exact (id, name) order', () => {
    // A new migration cannot be added without being consciously pinned, and a
    // RENAME is caught too: the name is hashed, so renaming migration 9 changes
    // its checksum, and this assertion names the drift instead of leaving the
    // reader to decode a hex diff.
    expect(migrations).toHaveLength(PINNED.length);
    expect(migrations.map((m) => ({ id: m.id, name: m.name }))).toEqual(
      PINNED.map((p) => ({ id: p.id, name: p.name })),
    );
  });

  it('pins the normalised text the hash actually consumes, for migration 2', () => {
    const migration = migrations.find((m) => m.id === 2);
    if (migration === undefined) {
      throw new Error('migration 2 is missing');
    }
    expect(squeeze(dropCommentLines(migration.up.toString()))).toBe(PINNED_NORMALISED_MIGRATION_2);
  });

  it('hashes the UNEVALUATED template source, so a BUCKET_CHECK edit is invisible', () => {
    // The honest boundary of this pin, measured rather than asserted in prose.
    // Migrations 6 and 7 build their bucket CHECK constraint by interpolating
    // `${BUCKET_CHECK}` - a module constant derived from TOKEN_BUCKETS, but not
    // itself part of the hashed `frozenConstants` blob. `up.toString()` returns
    // the template with that interpolation unevaluated, so changing how
    // BUCKET_CHECK is derived would change the SQL these migrations emit while
    // leaving every literal above untouched.
    const withInterpolation = migrations.filter((m) => m.up.toString().includes('${BUCKET_CHECK}'));
    expect(withInterpolation.map((m) => m.id)).toEqual([6, 7]);

    // Migration 6 is the pure case: not one of the five bucket names the
    // constant expands to appears in the text that gets hashed. (Migration 7 is
    // not asserted this way - it names the same buckets legitimately, as keys of
    // its own `rates` object, so its hash does cover them.)
    const migration6 = withInterpolation[0];
    if (migration6 === undefined) {
      throw new Error('migration 6 is missing');
    }
    const hashed6 = migration6.up.toString();
    for (const bucket of ['input', 'output', 'cache_read', 'cache_write_5m', 'cache_write_1h']) {
      expect(hashed6).not.toContain(`'${bucket}'`);
    }
  });

  it('MEASURED: under this executor a comment-only difference does NOT change the checksum', () => {
    // Since vite 8 the transform leaves comments standing, so the two bodies
    // reach the hash as different text and only the formula's lexer makes them
    // agree. The first assertions pin that premise: a transform that deletes
    // comments again (as vite 7 did, and tsx does) fails HERE with an obvious
    // cause, and tells the reader this test stopped exercising the lexer.
    const commented = squeeze(COMMENTED_PROBE.up.toString());
    const uncommented = squeeze(UNCOMMENTED_PROBE.up.toString());

    // Guard the guard: a body optimised away to nothing would collide for the
    // wrong reason and make this test vacuous.
    expect(commented).toContain('probeSink.push(PROBE_SQL)');
    expect(commented).toContain('//Thiscommentistheonly');
    expect(commented).not.toBe(uncommented);

    expect(migrationChecksum(COMMENTED_PROBE)).toBe(migrationChecksum(UNCOMMENTED_PROBE));
  });

  it('MEASURED: whitespace squeezing keeps a comment, but the formula removes it', () => {
    // The other half of the same measurement, and the half review H-1 changed.
    //
    // Whitespace squeezing on its own still cannot remove a comment - `\s+`
    // squeezes it and leaves the text sitting in the stream, asserted first so
    // the second half cannot pass vacuously.
    expect(squeeze(UNTRANSFORMED_WITH_COMMENT)).toContain('//Thiscommentistheonly');

    // But the REAL `migrationChecksum` no longer normalises by squeezing alone.
    // Hand it those same two bodies as untransformed text - what a
    // comment-preserving executor gives it - and the checksums now AGREE,
    // because its lexer drops the comment before hashing. That is intended: a
    // comment cannot change what a migration does, so a comment-only edit must
    // not brick a healthy database, and a comment-preserving executor must not
    // disagree with a comment-deleting one for that reason alone.
    expect(migrationChecksum(migrationWithSource(UNTRANSFORMED_WITH_COMMENT))).toBe(
      migrationChecksum(migrationWithSource(UNTRANSFORMED_WITHOUT_COMMENT)),
    );

    // Guard against the vacuous way that could pass: normalising everything to
    // the empty string would make any two bodies agree. The surviving text must
    // still carry the statement.
    expect(migrationChecksum(migrationWithSource(UNTRANSFORMED_WITH_COMMENT))).not.toBe(
      migrationChecksum(migrationWithSource('up() {}')),
    );

    // And the measurement that bounds the claim: once the comment is gone, the
    // untransformed body and the transformed one normalise IDENTICALLY. So
    // the comment is the whole of what separates the two texts - it is not merely
    // one difference among several. (Measured: it does
    // NOT hold under tsx, which prints `push(PROBE_SQL)}` where vite prints
    // `push(PROBE_SQL);}` - the same separator elision that
    // PINNED_NORMALISED_MIGRATION_2's docstring describes, and that the real
    // formula cancels under both executors.)
    expect(squeeze(UNTRANSFORMED_WITHOUT_COMMENT)).toBe(squeeze(UNCOMMENTED_PROBE.up.toString()));
  });
});
