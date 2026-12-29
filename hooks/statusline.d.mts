/**
 * Hand-written declarations for `statusline.mjs`, for the TypeScript tests
 * (apps/server/test/hooks-statusline.test.ts). Keep in sync with statusline.mjs.
 */
import type { NowDto } from '@agenthropic/shared';

export declare const DEFAULT_PORT: number;
export declare const TIMEOUT_MS: number;

export declare function shortCount(count: number): string;
export declare function segmentOf(now: NowDto): string;
export declare function statusLine(
  env: Record<string, string | undefined>,
  fetchImpl?: typeof fetch,
  timeoutMs?: number,
): Promise<string>;
