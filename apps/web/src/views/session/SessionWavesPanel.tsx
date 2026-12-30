/**
 * The session detail's "Parallel agents" panel (LAT-3): the waves in which the
 * session's subagents were started, with the sum of their durations beside the
 * wall clock.
 *
 * - NO READ OF ITS OWN. Everything comes from the session tree above it, so it
 *   follows the stream with the tree, and the tree's age line covers it.
 * - ABSENT, NOT EMPTY, for a session without subagents.
 * - FIGURES ONLY. No total over the waves, because waves can overlap, and no
 *   word on whether a wave was worth it.
 */
import type { SessionTreeDto } from '../../dto';
import { AgentOpenList } from '../agent/AgentOpenList';
import { CaveatDetails } from '../caveats';
import { plural } from './tools-model';
import {
  waveParentText,
  waveRatioText,
  waveSpanText,
  waveStartText,
  wavesOf,
  type Wave,
} from './waves-model';

function WaveTable({
  label,
  waves,
  tree,
  nowMs,
}: {
  readonly label: string;
  readonly waves: readonly Wave[];
  readonly tree: SessionTreeDto;
  readonly nowMs: number;
}) {
  return (
    <div className="table-scroll">
      <table className="data-table" aria-label={label}>
        <thead>
          <tr>
            <th>Started</th>
            <th>By</th>
            <th className="num">Agents</th>
            <th className="num">Sum of durations</th>
            <th className="num">Wall clock</th>
            <th className="num">Sum / wall clock</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {waves.map((wave) => (
            <tr key={`${wave.parentId}-${String(wave.startMs)}`}>
              <td>{waveStartText(wave, nowMs)}</td>
              <td title={wave.parentId}>{waveParentText(wave, tree)}</td>
              <td className="num">{wave.agents.length}</td>
              <td className="num">{waveSpanText(wave.sumMs, wave.open)}</td>
              <td className="num">{waveSpanText(wave.wallMs, wave.open)}</td>
              <td className="num">{waveRatioText(wave)}</td>
              <td>
                <AgentOpenList view="sessions" agents={wave.agents} testId="wave-agents" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SessionWavesPanel({
  tree,
  nowMs,
}: {
  readonly tree: SessionTreeDto;
  readonly nowMs: number;
}) {
  const { waves, unplaced } = wavesOf(tree);
  if (waves.length === 0 && unplaced === 0) return null;
  const together = waves.filter((wave) => wave.agents.length > 1);
  const alone = waves.filter((wave) => wave.agents.length === 1);
  return (
    <section aria-label="parallel agents" data-testid="session-waves">
      <h2>Parallel agents</h2>
      <div className="muted" data-testid="session-waves-summary">
        Durations go from first to last activity, so they include waiting. A sum counts parallel
        agents side by side, so it can be longer than the wall clock.{' '}
        <CaveatDetails summary="how to read it">
          A wave is the agents that one agent started less than 5 seconds after each other. The wall
          clock goes from the first activity of any of them to the last. A ratio of 3.0 means that
          the durations add up to three times the wall clock; it does not say how long the same work
          would have taken one after the other. A wave with an agent that has not finished has no
          ratio yet. An agent whose end was not seen counts up to its last recorded activity. Waves
          can overlap, so their figures are not added up. The figures come from the agent tree above
          and are as old as it is.
        </CaveatDetails>
      </div>
      {together.length > 0 ? (
        <WaveTable label="waves of parallel agents" waves={together} tree={tree} nowMs={nowMs} />
      ) : (
        <p className="muted" data-testid="session-waves-none">
          No two agents are recorded as started together.
        </p>
      )}
      {alone.length > 0 && (
        <details className="caveat-details" data-testid="session-waves-alone">
          <summary>Started alone ({plural(alone.length, 'agent', 'agents')})</summary>
          <WaveTable label="agents started alone" waves={alone} tree={tree} nowMs={nowMs} />
        </details>
      )}
      {unplaced > 0 && (
        <p className="muted" data-testid="session-waves-unplaced">
          {plural(unplaced, 'agent is', 'agents are')} in no wave, because the parent or the first
          activity is not recorded.
        </p>
      )}
    </section>
  );
}
