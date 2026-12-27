/**
 * The pure half of the Limits page's context panel (LIM-2): how one request's
 * context reads beside its auto-compact window, and what the window rests on.
 *
 * The share is never clamped. The window is the setting as the server found it
 * at its start, so an older request, or one made under a flag or an environment
 * variable, can honestly stand above it.
 */
import type { ContextDto, ContextRequestDto, ContextWindowDto } from '../../dto';
import { formatTokens } from '../../format';

/** Rows asked for: this many agents and this many requests. */
export const CONTEXT_ROWS = 50;

/** `400.0k (default)`, or why there is no number. */
export function windowText(window: ContextWindowDto): string {
  if (window.tokens !== null) return `${formatTokens(window.tokens)} (${window.source})`;
  return window.source === 'settings' ? 'auto-compact is off' : 'no default known';
}

/** `25%` of the window, or null when there is no window to divide by. */
export function windowShare({ context, window }: ContextRequestDto): string | null {
  if (window.tokens === null) return null;
  const share = (context / window.tokens) * 100;
  return share < 1 ? 'under 1%' : `${String(Math.round(share))}%`;
}

/** `100.0k, 25% of 400.0k (default)`. */
export function requestText(request: ContextRequestDto): string {
  const share = windowShare(request);
  const window = windowText(request.window);
  const carried = formatTokens(request.context);
  return share === null ? `${carried}, ${window}` : `${carried}, ${share} of ${window}`;
}

/** What every window on the panel rests on. */
export function settingsText({ file, autoCompact }: ContextDto['settings']): string {
  if (!autoCompact) {
    return "Claude Code's user settings switch auto-compact off, so there is no window to compare with.";
  }
  if (file === 'read') {
    return "A window marked settings is the number in Claude Code's user settings. One marked default is Claude Code's documented default for the model, used where those settings name no number.";
  }
  const why = file === 'missing' ? 'were not found' : 'could not be read';
  return `Claude Code's user settings ${why}, so every window is Claude Code's documented default for the model.`;
}

/** `Showing 50 of 120 agents, the most recent first.`, or null when all are shown. */
export function sliceText(shown: number, total: number, noun: string): string | null {
  return shown < total
    ? `Showing ${formatTokens(shown)} of ${formatTokens(total)} ${noun}, the most recent first.`
    : null;
}
