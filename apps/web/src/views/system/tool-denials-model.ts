/**
 * The pure half of the System page's refused tool calls panel (LAT-9). A call that
 * was interrupted or cancelled is never worded as refused.
 */
import type { ToolDenialRowDto, ToolDenialsDto } from '../../dto';
import { formatTokens } from '../../format';

/** Tools and latest refusals asked for. */
export const DENIAL_ROWS = 50;

/** Who refused a call, in the order of the table's columns. */
export const REFUSERS = [
  ['rule', 'Permission rule'],
  ['hook', 'Hook'],
  ['user', 'User'],
  ['autoMode', 'Auto mode'],
  ['autoModeUnavailable', 'Auto mode unavailable'],
  ['other', 'Other'],
] as const satisfies readonly (readonly [keyof ToolDenialRowDto, string])[];

const LABELS: ReadonlyMap<string, string> = new Map(REFUSERS);

/** Who refused; a word that this page does not know is `Other`. */
export const refuserLabel = (by: string): string => LABELS.get(by) ?? 'Other';

const counted = (count: number, one: string) =>
  `${formatTokens(count)} ${count === 1 ? one : `${one}s`}`;

/** `5 calls were refused in 2 sessions.` */
export const refusedText = ({ refused, sessionCount }: ToolDenialsDto): string =>
  refused === 0
    ? 'No refused tool call was recorded here.'
    : `${counted(refused, 'call')} ${refused === 1 ? 'was' : 'were'} refused in ${counted(sessionCount, 'session')}.`;

/** The calls that did not run although nobody refused them, or null when there are none. */
export function notRefusedText({ interrupted, cancelled }: ToolDenialsDto): string | null {
  if (interrupted === 0 && cancelled === 0) return null;
  return `Did not run, but not refused: ${formatTokens(interrupted)} interrupted, ${formatTokens(cancelled)} cancelled.`;
}

/** The sessions whose refusals are not known, or null when there are none. */
export const notRecordedText = ({ sessionsNotRecorded }: ToolDenialsDto): string | null =>
  sessionsNotRecorded === 0
    ? null
    : `Not recorded for ${counted(sessionsNotRecorded, 'session')} of this period: not read again since refusals are stored, so any refused calls there are missing here.`;
