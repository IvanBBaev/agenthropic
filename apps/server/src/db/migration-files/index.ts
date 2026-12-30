/**
 * Schema migrations from id 30 onwards, one module per migration (ARC-4,
 * 2026-11-19).
 *
 * `db/migrations.ts` holds migrations 1-29 in a single in-code list that is
 * frozen: an applied migration's checksum is recorded in every database it
 * touched, so that list is never edited, and new migrations no longer grow it.
 *
 * Adding migration N:
 *   1. create `NNN-short-name.ts` here (zero-padded id, kebab-case name) that
 *      exports `const migration: Migration` with `id: N`;
 *   2. import it below and append it to `fileMigrations` - ids strictly
 *      increasing, which the runner asserts on every run;
 *   3. bump the `currentSchemaVersion` pins in the tests.
 *
 * `test/db-migration-files.test.ts` holds the directory to this convention.
 */
import type { Migration } from '../migrations';
import { migration as migration030 } from './030-ingest-failures';
import { migration as migration031 } from './031-sessions-title';
import { migration as migration032 } from './032-agents-description';
import { migration as migration033 } from './033-usage-git-branch';
import { migration as migration034 } from './034-api-errors';
import { migration as migration035 } from './035-tool-calls';
import { migration as migration036 } from './036-model-pricing-fable-5-2';
import { migration as migration037 } from './037-model-pricing-opus-5-6-sonnet-5-6';
import { migration as migration038 } from './038-long-prompt-rates';
import { migration as migration039 } from './039-ledger-delete-clock';
import { migration as migration040 } from './040-status-evidence';
import { migration as migration041 } from './041-session-records';
import { migration as migration042 } from './042-identity-outcomes';
import { migration as migration043 } from './043-usage-attribution';
import { migration as migration044 } from './044-durations-messages-prompts';

export const fileMigrations: readonly Migration[] = [
  migration030,
  migration031,
  migration032,
  migration033,
  migration034,
  migration035,
  migration036,
  migration037,
  migration038,
  migration039,
  migration040,
  migration041,
  migration042,
  migration043,
  migration044,
];
