/**
 * The tokens-first choice (2026-12-29, CST-4): whether the cost page leads with
 * tokens and keeps dollars as the secondary figure.
 *
 * It is a preference of this browser and nothing else: it is kept in
 * `localStorage`, is never sent to the server, and changes no number. Storage
 * can be missing or refuse (a private window, blocked site data, a full quota),
 * so every access is guarded and the page then simply starts dollars-first and
 * forgets the choice on reload.
 */
import { useState } from 'react';

export const TOKENS_FIRST_KEY = 'agenthropic.cost.tokensFirst';

function readChoice(): boolean {
  try {
    return window.localStorage.getItem(TOKENS_FIRST_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeChoice(on: boolean): void {
  try {
    window.localStorage.setItem(TOKENS_FIRST_KEY, String(on));
  } catch {
    // The choice still applies to this page; it is only not remembered.
  }
}

export function useTokensFirst(): readonly [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(readChoice);
  return [
    on,
    (next) => {
      setOn(next);
      writeChoice(next);
    },
  ];
}
