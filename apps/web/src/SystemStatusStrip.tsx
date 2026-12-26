/**
 * The status strip under the header (SYS-1): the age of the last ingest pass,
 * corpus trouble, the backup, and whether hooks arrive - on every view, because
 * each of them decides whether the figures below can be believed.
 *
 * Not a live region. The strip is re-read every half minute, and announcing it
 * each time would bury the connection status, which is one.
 */
import { useNowMs } from './clock';
import { formatRelativeMs } from './format';
import { viewHash } from './router';
import type { SystemHealth } from './system-health';
import { retentionFact, systemFacts, type FactTone } from './views/system/system-model';

/** A tone is never colour alone: each carries its glyph, and the words carry the rest. */
export const TONES: Readonly<Record<FactTone, { className: string; symbol: string }>> = {
  ok: { className: 'chip chip-ok', symbol: '✓' },
  quiet: { className: 'chip chip-wait', symbol: '·' },
  warn: { className: 'chip chip-warn', symbol: '!' },
  error: { className: 'chip chip-error', symbol: '✕' },
};

export function SystemStatusStrip({ health }: { readonly health: SystemHealth }) {
  const nowMs = useNowMs();
  const { report, error } = health;
  // The transcript retention joins the four only when it is a warning (SYS-2).
  const facts =
    report === null
      ? []
      : [
          ...systemFacts(report, health.readAtMs),
          ...[retentionFact(report)].filter((fact) => fact.tone === 'warn'),
        ];
  return (
    <section className="system-strip" aria-label="system status" data-testid="system-strip">
      {report === null && error === null && (
        <span className="muted">Reading the system status…</span>
      )}
      {report === null && error !== null && (
        <span className={TONES.error.className}>system status unreadable</span>
      )}
      {report !== null && error !== null && (
        <span className={TONES.warn.className}>
          not refreshed, as read {formatRelativeMs(health.readAtMs, nowMs)}
        </span>
      )}
      {facts.map((fact) => {
        // A green chip from a reading that could not be repeated would vouch
        // for a state nobody has checked since.
        const tone = TONES[fact.tone === 'ok' && error !== null ? 'quiet' : fact.tone];
        return (
          <span key={fact.id} data-testid={`system-${fact.id}`}>
            <span className="muted">{fact.label}</span>{' '}
            <span className={tone.className}>
              <span aria-hidden="true">{tone.symbol}</span> {fact.value}
            </span>
          </span>
        );
      })}
      <a href={viewHash('system')}>System details</a>
    </section>
  );
}
