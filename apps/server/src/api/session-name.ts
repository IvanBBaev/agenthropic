/**
 * The name a session is shown under, wherever the server itself prints one
 * (the CLI's tables). The API serves both titles, and the web applies the same
 * rule in its own `sessionName` (`apps/web/src/format.ts`).
 */
export interface SessionTitles {
  /** The title Claude Code generated. */
  readonly title: string | null;
  /** The last title the person set. */
  readonly customTitle: string | null;
}

/**
 * The title the person set wins over the generated one; null when there is
 * neither, and the caller then has the session id alone. Both are stored as
 * visible text or NULL, so neither can be a blank that hides the other.
 */
export function sessionName({ title, customTitle }: SessionTitles): string | null {
  return customTitle ?? title;
}
