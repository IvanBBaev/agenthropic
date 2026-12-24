/**
 * The cost view's "top agent burners" table (M-8). Split out of CostView.tsx
 * in UX-16 (2026-11-19).
 */
import type { TopAgentsDto } from '../../dto';
import {
  agentDescription,
  agentModelsText,
  agentTypeLabel,
  formatTokens,
  shortId,
} from '../../format';
import { UsdCell } from '../UsdCell';
import { isScoped, isWindowed, scopeNote } from './scope';
import { UnpricedCell } from './shared';

// The burners table has its own state machine: it rides a second endpoint
// (/api/cost/top-agents), and a failure there must degrade ONE section, not take
// the whole cost view down with it.
export type BurnersState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly ranking: TopAgentsDto };

const plural = (count: number): string => (count === 1 ? '' : 's');

/**
 * The M-8 burners table. The server ranks every persisted agent in the scope
 * (UX-7), so nothing here is a slice; the panel states what the list is the top
 * of, what is not in it, and - from the scope the answer echoes, never from the
 * form - which days and project it covers.
 */
function BurnersPanel({ ranking }: { readonly ranking: TopAgentsDto }) {
  const { entries, rankedCount, zeroUsageCount, scope } = ranking;
  const scoped = isScoped(scope);
  const within = scoped ? ' in this scope' : '';
  const undated = scope.undatedExcluded.tokens;
  const scopeLine = scoped && (
    <p className="muted" data-testid="burners-window">
      Scope: {scopeNote(scope)}.
      {isWindowed(scope) &&
        ' Tokens, cost and models count only the usage dated on those UTC days.'}
      {undated > 0 &&
        ` ${formatTokens(undated)} agent tokens carry no timestamp, belong to no day and are not counted here.`}
    </p>
  );
  if (rankedCount === 0) {
    return (
      <>
        {scopeLine}
        <p className="empty-state" data-testid="burners-empty">
          No agent has a recorded token count{scoped ? within : ' yet'}. Usage unattributed to any
          persisted agent is outside this ranking either way.
        </p>
      </>
    );
  }
  return (
    <>
      {scopeLine}
      <p className="muted" data-testid="burners-scope">
        {entries.length < rankedCount
          ? `Top ${String(entries.length)} of ${String(rankedCount)} agents with recorded usage${within}.`
          : `All ${String(rankedCount)} agent${plural(rankedCount)} with recorded usage${within}.`}{' '}
        {zeroUsageCount > 0 &&
          `Not ranked: ${String(zeroUsageCount)} agent${plural(zeroUsageCount)} with zero recorded tokens${within}. `}
        Usage unattributed to any persisted agent is outside this ranking.
      </p>
      <table className="data-table" aria-label="top agents by token burn">
        <thead>
          <tr>
            <th className="num">#</th>
            <th>Agent</th>
            <th>Models</th>
            <th>Session</th>
            <th className="num">Tokens</th>
            <th className="num">Cost</th>
            <th className="num">Unpriced</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((agent, index) => (
            <tr key={agent.id}>
              <td className="num">{index + 1}</td>
              <td>
                {/* The spawn's description first when one was recorded - it is
                    what tells two agents of one type apart - then the type and
                    id every row has. */}
                {agentDescription(agent.description) !== null && (
                  <>
                    <span className="session-title">
                      {agentDescription(agent.description)}
                    </span>{' '}
                  </>
                )}
                {agentTypeLabel(agent.subagentType, agent.type)} <code>{shortId(agent.id)}</code>
              </td>
              {/* What the agent's own usage rows name, most tokens first. A
                  ranked row has tokens, so an empty cell here means the list
                  was not served, and it says so rather than staying blank. */}
              <td>{agentModelsText(agent.models) ?? 'not recorded'}</td>
              <td>
                <code>{shortId(agent.sessionId)}</code>
              </td>
              <td className="num">{formatTokens(agent.totalTokens)}</td>
              <UsdCell costUsd={agent.costUsd} />
              <UnpricedCell tokens={agent.unpricedTokens} />
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

/** The "Top agent burners" section, in each state of its read. */
export function BurnersSection({ burners }: { readonly burners: BurnersState }) {
  return (
    <>
      <h2>Top agent burners</h2>
      {burners.kind === 'loading' && <p className="muted">Loading agent burners…</p>}
      {burners.kind === 'error' && (
        <p className="empty-state">
          <span className="status-error">✕</span> Could not load agent burners: {burners.message}
        </p>
      )}
      {burners.kind === 'ready' && <BurnersPanel ranking={burners.ranking} />}
    </>
  );
}
