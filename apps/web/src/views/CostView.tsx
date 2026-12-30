/**
 * (d) Cost view (WP-U9): totals, per-model and per-day breakdowns, top
 * sessions, and a sankey of dollar flows (model -> all cost -> session).
 * Every dollar figure is server-side ground truth (tokens x dated price);
 * `unpricedTokens` is an honest gap and is surfaced EVERYWHERE it appears -
 * as its own headline tile, as a column in every table, and as a note on
 * flow nodes - never hidden, never rendered as $0.
 *
 * Four additions, three from the 2026-08-09 implementation review and one
 * from 2026-09-01:
 *   - M-9: today / last-7-days KPIs, computed client-side from the served
 *     `perDay` rows with an explicitly UTC day basis (see cost-windows.ts) -
 *     the labels name the boundary instead of assuming the local timezone;
 *   - M-8: a "top agent burners" table ranking the agents by token
 *     burn, so the biggest agent/subagent burner is readable without hovering
 *     SVG <title> tooltips (which keyboard and AT users cannot reach at all);
 *   - M-10: those windows are cut against the app's shared clock (clock.ts)
 *     rather than a per-render `Date.now()`, so a tab left open across UTC
 *     midnight rolls over instead of presenting yesterday's totals under a
 *     label that says today.
 *   - F-1 (2026-09-01): rolling the window over is only half the problem. The
 *     rows do NOT roll over with it - they are fetched once - so past midnight
 *     the today tile summed a day the snapshot could not contain and printed
 *     the result as $0.00. The summary now carries the moment it was read, and
 *     the tile prints "not measured" rather than a zero it never measured.
 *
 * AMENDED 2026-11-14 (R21, UX-8): the page now LEADS with a local-time strip -
 * today, last 7 days and saved by delegation - read from `/api/changes` with
 * local midnight as the window start (see LocalWindows.tsx). The UTC tiles
 * remain, below the totals, as the day basis of the per-day table.
 *
 * AMENDED 2026-11-19 (UX-16): this file is now the orchestrator - the three
 * reads, their state and the page order. Each section renders from its own
 * module under ./cost/ (KpiStrip, SavingsPanel, FlowPanel, Tables,
 * BurnersPanel); the shared constants live in ./cost/shared.tsx.
 *
 * AMENDED 2026-12-19: the summary can be read inside a SCOPE - a window of UTC
 * days and one project (cost/scope.ts, cost/ScopeBar.tsx). The scope narrows
 * the summary read only. The local-time strip, the delegation savings and the
 * agent burners come from other endpoints that take no such filter, so they
 * stay whole-corpus and say so while a scope is applied. Every caption is
 * written from the scope the served summary reports, never from the form.
 *
 * AMENDED 2026-12-24: the delegation savings take the scope too. They are read
 * twice when a scope is applied: once in it, for their own section, captioned
 * from the scope that read echoes; and once whole, for the local-time strip,
 * whose "all time" tile does not follow the scope. With no scope the one
 * all-time read serves both.
 *
 * AMENDED 2026-12-24 (UX-7): the agent burners take the scope as well. The
 * server ranks every agent inside it (`/api/cost/top-agents`), where the page
 * used to rank a recency slice of the global DAG. Only the local-time strip
 * stays whole-corpus.
 *
 * AMENDED 2026-12-26 (CST-1): every table sorts, and the three that list the
 * top of a longer ranking can ask for more rows (cost/table-controls.tsx). The
 * sizes are state here because they are parameters of the reads. They outlive
 * a change of scope: a reader who asked for fifty sessions meant it. Rows drill
 * down too - a day or a branch's project narrows the scope, a session opens.
 *
 * AMENDED 2026-12-26 (CST-2): the page ends with the pricing drift panel. It
 * reads for itself, so its failure stays its own (cost/PricingDriftPanel.tsx).
 *
 * AMENDED 2026-12-26 (CST-5): under the savings, the delegation leakage. It
 * reads for itself too, but inside the page's scope (cost/LeakagePanel.tsx).
 *
 * AMENDED 2026-12-30 (DIM-5): then the usage by skill, on the same terms
 * (cost/UsageByDimensionPanel.tsx). DIM-6 gave that panel a menu: agent type,
 * request source, effort, MCP server or tool in the skill's place, one read each.
 *
 * AMENDED 2026-12-29 (CST-4): every dollar says what it is - an API bill, an
 * API-equivalent, or a figure whose payment was not recorded - by the rule in
 * cost/money-basis.ts, and a switch leads the page with tokens instead
 * (cost/tokens-first.ts). Neither changes a number.
 */
import { useEffect, useState } from 'react';
import { fetchAggregateSavings, fetchCostSummary, fetchTopAgents } from '../api';
import { readNowMs, useNowMs } from '../clock';
import type { CostSummaryDto, ProjectCostDto } from '../dto';
import { PerBranchTable } from './cost/BranchesPanel';
import { BurnersSection, type BurnersState } from './cost/BurnersPanel';
import { FlowPanel } from './cost/FlowPanel';
import { TotalsKpis, WindowKpis } from './cost/KpiStrip';
import { LeakagePanel } from './cost/LeakagePanel';
import { UsageByDimensionPanel } from './cost/UsageByDimensionPanel';
import { MonthKpis } from './cost/MonthKpis';
import { PricingDriftPanel } from './cost/PricingDriftPanel';
import { PerProjectTable } from './cost/ProjectsPanel';
import { SavingsSection, type SavingsState } from './cost/SavingsPanel';
import { costQueryOf, isWholeQuery, isWindowed, utcDayOf, WHOLE_CORPUS } from './cost/scope';
import type { CostScopeChoice } from './cost/scope';
import { SummaryExportControl } from './cost/ExportControls';
import { CostScopeForm, CostScopeNote } from './cost/ScopeBar';
import {
  COST_HONESTY_ID,
  COST_TOP_N,
  REFRESH_LABEL,
  TOP_BRANCHES_N,
  TOP_BURNERS_N,
} from './cost/shared';
import { PerDayTable, PerModelTable, TopSessionsTable } from './cost/Tables';
import { MoneyContext, MoneyNote } from './cost/money';
import { useTokensFirst } from './cost/tokens-first';
import { SessionCostAnalysis } from './SessionCostAnalysis';
import { snapshotAge } from './snapshot';
import { LocalWindowsStrip } from './LocalWindows';
import type { ViewProps } from './types';

export { COST_TOP_N, TOP_BURNERS_N } from './cost/shared';

type CostState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  // `observedAtMs` is not decoration: without it the view cannot tell a day
  // with no spend from a day the snapshot predates. See the F-1 note in
  // cost/KpiStrip.tsx (WindowKpis).
  // `topN` and `branchN` are the sizes this summary was read with, which is how
  // a table knows that a larger one is still on its way.
  | {
      readonly kind: 'ready';
      readonly summary: CostSummaryDto;
      readonly observedAtMs: number;
      readonly topN: number;
      readonly branchN: number;
    };

export function CostView({ token, onAuthRejected, replayEpoch }: ViewProps) {
  const [state, setState] = useState<CostState>({ kind: 'loading' });
  const [tokensFirst, setTokensFirst] = useTokensFirst();
  // Keyed by the choice it answers, like the scoped savings below: a ranking
  // read under one scope is never shown under another.
  const [burners, setBurners] = useState<{
    readonly choice: CostScopeChoice;
    readonly topN: number;
    readonly state: BurnersState;
  } | null>(null);
  // The rows asked for of each top-N table. A new size re-reads its endpoint
  // and leaves the rows on screen until the answer is in.
  const [topN, setTopN] = useState(COST_TOP_N);
  const [branchN, setBranchN] = useState(TOP_BRANCHES_N);
  const [burnersN, setBurnersN] = useState(TOP_BURNERS_N);
  const [savings, setSavings] = useState<SavingsState>({ kind: 'loading' });
  // The savings read IN the applied scope, keyed by the choice it answers so a
  // previous scope's estimate is never shown under a newer choice, and a reply
  // that lands after the choice moved on is never stored (its read is aborted).
  const [scopedSavings, setScopedSavings] = useState<{
    readonly choice: CostScopeChoice;
    readonly state: SavingsState;
  } | null>(null);
  // Per-session analysis (WP-C4/C5) reads transcripts off disk, so it is opt-in
  // per session rather than fetched for every row of the summary.
  const [analysedSessionId, setAnalysedSessionId] = useState<string | null>(null);
  // The scope the reader applied, and the projects the last summary listed.
  // The list outlives the summary it came from on purpose: the form has to
  // stay usable while a read is in flight and after one failed, or a scope
  // that cannot be answered could not be changed either.
  const [choice, setChoice] = useState<CostScopeChoice>(WHOLE_CORPUS);
  const [projects, setProjects] = useState<readonly ProjectCostDto[]>([]);
  // M-10: the reading that cuts the UTC windows below. It has to be read here,
  // above the early returns, because it is a hook - and it ticks, so this view
  // re-renders when the day boundary moves under a long-open tab.
  const nowMs = useNowMs();
  // KK3 (2026-09-25): the explicit re-read, DagView's pattern. Every fetch
  // effect below depends on it, so one bump re-reads all three endpoints and
  // each effect's cleanup aborts the read it supersedes. Deliberately not
  // driven by SSE - whether the fetch-once views go live is an owner call.
  // `replayEpoch` rides beside it in all three: figures read during the
  // startup replay are re-read when the replay ends (see ViewProps).
  const [reload, setReload] = useState(0);
  const refresh = () => setReload((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    // A relative period ("last 7 days") becomes concrete days HERE, against
    // the clock at the moment the read is issued - the same fetch-once rule as
    // the rest of the page. A tab left open past UTC midnight keeps the window
    // it asked for, and the captions keep naming it, because they are written
    // from the scope the server echoes and not from the word "today".
    const query = costQueryOf(choice, utcDayOf(readNowMs()));
    void fetchCostSummary(
      token,
      topN,
      controller.signal,
      query,
      branchN === TOP_BRANCHES_N ? undefined : branchN,
    ).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        setState({ kind: 'error', message: result.message });
      } else {
        // Stamped here, at the moment the rows arrive - not at render, where
        // it would drift, and not from the ticking store, whose reading can be
        // half a minute old and so can name the wrong UTC day near midnight.
        setState({
          kind: 'ready',
          summary: result.data,
          observedAtMs: readNowMs(),
          topN,
          branchN,
        });
        setProjects(result.data.perProject);
      }
    });
    return () => controller.abort();
  }, [token, reload, onAuthRejected, replayEpoch, choice, topN, branchN]);

  useEffect(() => {
    const controller = new AbortController();
    const query = costQueryOf(choice, utcDayOf(readNowMs()));
    void fetchTopAgents(token, burnersN, controller.signal, query).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        setBurners({ choice, topN: burnersN, state: { kind: 'error', message: result.message } });
      } else {
        setBurners({
          choice,
          topN: burnersN,
          state: { kind: 'ready', ranking: result.data },
        });
      }
    });
    return () => controller.abort();
  }, [token, reload, onAuthRejected, replayEpoch, choice, burnersN]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchAggregateSavings(token, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        setSavings({ kind: 'error', message: result.message });
      } else {
        setSavings({ kind: 'ready', aggregate: result.data });
      }
    });
    return () => controller.abort();
  }, [token, reload, onAuthRejected, replayEpoch]);

  useEffect(() => {
    // Concrete days at the moment of the read, as for the summary above. The
    // whole corpus is the all-time read's to answer: no second request.
    const query = costQueryOf(choice, utcDayOf(readNowMs()));
    if (isWholeQuery(query)) return;
    const controller = new AbortController();
    void fetchAggregateSavings(token, controller.signal, query).then((result) => {
      if (controller.signal.aborted) return;
      if (result.kind === 'unauthorized') {
        onAuthRejected();
      } else if (result.kind === 'error') {
        setScopedSavings({ choice, state: { kind: 'error', message: result.message } });
      } else {
        setScopedSavings({ choice, state: { kind: 'ready', aggregate: result.data } });
      }
    });
    return () => controller.abort();
  }, [token, reload, onAuthRejected, replayEpoch, choice]);

  // What the savings section shows: the all-time read for the whole corpus,
  // else the read of THIS choice - loading until it has answered.
  const sectionSavings: SavingsState = isWholeQuery(costQueryOf(choice, utcDayOf(nowMs)))
    ? savings
    : scopedSavings?.choice === choice
      ? scopedSavings.state
      : { kind: 'loading' };

  const sectionBurners: BurnersState =
    burners?.choice === choice ? burners.state : { kind: 'loading' };

  const pickProject = (project: string | null) => setChoice((current) => ({ ...current, project }));

  const scopeForm = <CostScopeForm applied={choice} projects={projects} onApply={setChoice} />;

  if (state.kind === 'loading') {
    return (
      <section aria-label="cost summary">
        {scopeForm}
        <p className="muted">Loading cost summary…</p>
      </section>
    );
  }
  if (state.kind === 'error') {
    return (
      <section aria-label="cost summary">
        {/* Above the error on purpose: a scope the server refuses or cannot
            answer has to stay changeable, or Retry is the only way out. */}
        {scopeForm}
        <p className="empty-state">
          <span className="status-error">✕</span> Could not load cost summary: {state.message}
        </p>
        <button type="button" onClick={refresh}>
          Retry
        </button>
      </section>
    );
  }

  const { summary } = state;
  // KK3: the same snapshot disclosure as the DAG and sessions views. The three
  // reads are issued together, so the summary's stamp dates the page; the
  // caveat is quiet inside the app's "just now" window and a banner outside it.
  const age = snapshotAge(state.observedAtMs, nowMs);
  // Owner decisions 1 and 2. Derived once: the note and every description
  // that names it have to agree about whether it is on the page, because an
  // idref to a paragraph that was not rendered is a caveat that vanishes.
  const hasMalformedLines =
    summary.sessionsWithMalformedLines !== 0 || summary.malformedLinesSkipped !== 0;
  const hasCostHonesty =
    summary.partialSessions !== 0 || summary.usageRecordsDropped !== 0 || hasMalformedLines;
  const costHonestyDescribedBy = hasCostHonesty ? COST_HONESTY_ID : undefined;

  return (
    <section aria-label="cost summary">
      <MoneyContext value={{ tokensFirst, summary }}>
        <p
          className={age.aged ? 'truncation-banner' : 'muted card-provenance'}
          data-testid="cost-provenance"
        >
          Read {age.label}
          {age.aged
            ? ' - every figure on this page is as of that read, and usage recorded since is in none of them.'
            : '.'}{' '}
          <button type="button" onClick={refresh}>
            {REFRESH_LABEL}
          </button>
        </p>
        {/* CST-4: above the first dollar, because it says what the dollars are and
          the switch turns every panel below it. */}
        <MoneyNote summary={summary} tokensFirst={tokensFirst} onTokensFirst={setTokensFirst} />
        {/* R21 (UX-8): the page leads with today / this week / saved, in the
          reader's own timezone. The UTC tiles below stay as they were. */}
        <LocalWindowsStrip
          token={token}
          onAuthRejected={onAuthRejected}
          reload={reload}
          replayEpoch={replayEpoch}
          nowMs={nowMs}
          savings={savings}
          describedBy={costHonestyDescribedBy}
        />
        {/* The scope controls sit BELOW the local-time strip: the strip is not
          narrowed by them, and what follows the form is what it scopes - bar
          the two sections that say otherwise under their own headings. */}
        {scopeForm}
        <CostScopeNote summary={summary} hasCostHonesty={hasCostHonesty} />
        <SummaryExportControl summary={summary} />
        <TotalsKpis
          summary={summary}
          hasCostHonesty={hasCostHonesty}
          costHonestyDescribedBy={costHonestyDescribedBy}
        />
        {/* The today / last-7-days tiles are cut client-side from `perDay`.
          Inside a day window those rows are the window's own, so a "last 7
          days" tile over a one-day window would print one day's figure under
          a week's label. They are left out rather than relabelled; the scope
          sentence above says so. A project-only scope keeps every day, so
          there the tiles stay and are simply the project's. */}
        {!isWindowed(summary.scope) && (
          <WindowKpis
            summary={summary}
            observedAtMs={state.observedAtMs}
            nowMs={nowMs}
            costHonestyDescribedBy={costHonestyDescribedBy}
          />
        )}
        {/* 2026-12-22: the calendar-month tiles judge a day window themselves -
          a window can cover a whole month - so they are not gated above. */}
        <MonthKpis
          summary={summary}
          observedAtMs={state.observedAtMs}
          nowMs={nowMs}
          costHonestyDescribedBy={costHonestyDescribedBy}
        />
        <SavingsSection savings={sectionSavings} />
        <LeakagePanel {...{ token, onAuthRejected, replayEpoch, reload, choice }} />
        <UsageByDimensionPanel {...{ token, onAuthRejected, replayEpoch, reload, choice }} />
        <FlowPanel summary={summary} hasCostHonesty={hasCostHonesty} />
        <PerModelTable summary={summary} costHonestyDescribedBy={costHonestyDescribedBy} />
        <PerProjectTable
          summary={summary}
          costHonestyDescribedBy={costHonestyDescribedBy}
          onPick={pickProject}
        />
        <PerBranchTable
          summary={summary}
          costHonestyDescribedBy={costHonestyDescribedBy}
          onPickProject={pickProject}
          budget={{ requested: branchN, pending: state.branchN !== branchN, onRequest: setBranchN }}
        />
        <PerDayTable
          summary={summary}
          costHonestyDescribedBy={costHonestyDescribedBy}
          onPickDay={(day) =>
            setChoice((current) => ({
              ...current,
              period: 'custom',
              customFrom: day,
              customTo: day,
            }))
          }
        />
        <BurnersSection
          burners={sectionBurners}
          budget={{
            requested: burnersN,
            pending: burners?.topN !== burnersN,
            onRequest: setBurnersN,
          }}
        />
        <TopSessionsTable
          summary={summary}
          costHonestyDescribedBy={costHonestyDescribedBy}
          analysedSessionId={analysedSessionId}
          onAnalyse={setAnalysedSessionId}
          budget={{ requested: topN, pending: state.topN !== topN, onRequest: setTopN }}
        />

        <h2>Session analysis</h2>
        {analysedSessionId === null ? (
          <p className="empty-state" data-testid="analysis-prompt">
            Pick a session above to reprice it across its compaction boundaries and estimate what it
            would have cost without delegation.
          </p>
        ) : (
          <SessionCostAnalysis
            token={token}
            sessionId={analysedSessionId}
            onAuthRejected={onAuthRejected}
          />
        )}
        <PricingDriftPanel
          token={token}
          onAuthRejected={onAuthRejected}
          replayEpoch={replayEpoch}
          reload={reload}
        />
      </MoneyContext>
    </section>
  );
}
