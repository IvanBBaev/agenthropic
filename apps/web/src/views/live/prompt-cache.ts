/** LAT-10: the prompt cache line of a live card, counted down on the page's clock. */
import type { PromptCacheDto } from '../../dto';
import { formatDuration, UNREADABLE_TIMESTAMP } from '../../format';

function partText(part: PromptCacheDto['parts'][number], nowMs: number): string {
  const lifetime = part.lifetimeSeconds === 3600 ? '1-hour' : '5-minute';
  const leftMs = Date.parse(part.expiresAt) - nowMs;
  if (Number.isNaN(leftMs)) return `${lifetime} lifetime, expiry ${UNREADABLE_TIMESTAMP}`;
  if (leftMs <= 0) return `${lifetime} lifetime, expired`;
  // The page's clock ticks every 30 s, so it can be behind a request that was
  // just read: the time left never exceeds the lifetime itself.
  const left = formatDuration(Math.min(leftMs, part.lifetimeSeconds * 1000));
  return `${lifetime} lifetime, ${leftMs < 60_000 ? '' : 'about '}${left} left`;
}

/**
 * e.g. `prompt cache (estimate): 5-minute lifetime, about 3m left`. A session
 * that uses both lifetimes names both, the one that runs out first in front.
 */
export function promptCacheText(cache: PromptCacheDto, nowMs: number): string {
  const parts = cache.parts.map((part) => partText(part, nowMs)).join('; ');
  const source =
    cache.lifetimeFrom === 'earlier-write' ? ' (lifetime recorded by an earlier request)' : '';
  return `prompt cache (estimate): ${parts}${source}`;
}
