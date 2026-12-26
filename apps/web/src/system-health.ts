/**
 * The one reading of `/api/health` that the shell's status strip and the
 * System view share (SYS-1). It is taken once, in the shell, and handed down
 * through a context: two components each asking the server would show two
 * readings of the same fact on one page.
 */
import { createContext, useEffect, useState } from 'react';
import { fetchHealthReport } from './api';
import { readNowMs } from './clock';
import type { HealthDto } from './dto';

/** Pause between an answer and the next question. */
export const SYSTEM_HEALTH_POLL_MS = 30_000;

export interface SystemHealth {
  /** The last report that arrived, or `null` while none has. */
  readonly report: HealthDto | null;
  /** When `report` arrived, on this browser's clock. */
  readonly readAtMs: number;
  /**
   * Why the latest read failed; `null` when it did not. A failed read keeps
   * the older report, and this is what stops it from passing as current.
   */
  readonly error: string | null;
}

export const NO_SYSTEM_HEALTH: SystemHealth = { report: null, readAtMs: 0, error: null };

export const SystemHealthContext = createContext<SystemHealth>(NO_SYSTEM_HEALTH);

/** Read the report now, again on each `replayEpoch`, and every poll after an answer. */
export function useSystemHealth(
  token: string,
  onAuthRejected: () => void,
  replayEpoch: number,
): SystemHealth {
  const [state, setState] = useState<SystemHealth>(NO_SYSTEM_HEALTH);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async (): Promise<void> => {
      const result = await fetchHealthReport(token, controller.signal);
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
        return;
      }
      if (result.kind === 'ok') {
        setState({ report: result.data, readAtMs: readNowMs(), error: null });
      } else {
        setState((previous) => ({ ...previous, error: result.message }));
      }
      timer = setTimeout(() => void read(), SYSTEM_HEALTH_POLL_MS);
    };
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [token, onAuthRejected, replayEpoch]);

  return state;
}
