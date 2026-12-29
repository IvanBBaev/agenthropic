/**
 * The Limits view (LIM-1): what was used, set out the way limits are counted.
 * Each panel reads its own route and owns its loading and error states, so a
 * new one is a single line below.
 */
import { AllThroughputPanel } from './limits/AllThroughputPanel';
import { CompactionsPanel } from './limits/CompactionsPanel';
import { ContextPanel } from './limits/ContextPanel';
import { LimitHitsPanel } from './limits/LimitHitsPanel';
import { LimitWindowsPanel } from './limits/LimitWindowsPanel';
import type { ViewProps } from './types';

export function LimitsView(props: ViewProps) {
  return (
    <>
      <p className="muted" data-testid="limits-scope">
        This page shows what was used. It does not know the limits of your plan, so it cannot say
        how much is left.
      </p>
      <LimitWindowsPanel {...props} />
      <AllThroughputPanel {...props} />
      <ContextPanel {...props} />
      <CompactionsPanel {...props} />
      <LimitHitsPanel {...props} />
    </>
  );
}
