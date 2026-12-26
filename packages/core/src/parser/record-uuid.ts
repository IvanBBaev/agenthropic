/**
 * The `uuid` a transcript record identifies itself by, for the readers that
 * store it as a row's key (hook runs, usage limits, compactions).
 */

/** The 8-4-4-4-12 hex shape, in either case. The version digits are not checked. */
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * `value` verbatim when it has the shape of a uuid; null otherwise. A stored key
 * is thereby bounded and holds nothing but hex, whatever the record carried.
 */
export function recordUuid(value: unknown): string | null {
  return typeof value === 'string' && UUID.test(value) ? value : null;
}
