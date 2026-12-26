/**
 * Workflow runs, read from the dispatch journal Claude Code keeps beside the
 * agents of each run (2026-12-26): which agents a run started, under which
 * phase and label, and which of them returned a result.
 *
 * The journal is `subagents/workflows/wf_<id>/journal.jsonl`; the `wf_<id>`
 * directory IS the run's id. MEASURED on the author's corpus (2026-12-26,
 * 8 journals beside 126 workflow agents; keys, value types and counts only):
 *
 *   type       records  fields
 *   started        126  key, agentId on all; label and phase on 38, always together
 *   result          76  key, agentId, result (an object on 38, a string on 38)
 *   launched         4  none; always the first line
 *
 * No record carries a timestamp: the journal gives an order, not instants (and
 * parser-spec 6.3 forbids reading a total order into it). Every agent was
 * started once and returned at most once, every `result` answered a `started`
 * line, and every named agent had its transcript in the same directory. Labels
 * were at most 19 characters long, phases 9.
 *
 * WHAT IS READ, and nothing else: `type`, `agentId`, `label`, `phase`. The
 * `result` value is what the agent wrote, so only the fact that one was
 * recorded leaves this module. `key` is a hash of the agent's input and is not
 * read either; 17 of the 126 starts repeated an earlier key of their run, which
 * may be a retry, a resumed run or the same task given twice - the journal does
 * not say which.
 *
 * NO RESULT IS NOT A FAILURE: the agent may still be running, may have failed,
 * or its run may have been stopped. The journal holds no status word.
 *
 * NOT IN THE JOURNAL: the run's name, status, duration and declared phases.
 * Those are in `workflows/wf_<id>.json` beside `subagents/`, which the disk
 * adapter does not read and which also holds the script and prompt previews.
 * So `phases` lists the phases that started an agent, no others.
 *
 * UNREADABLE RECORDS: a `started` or `result` line that names no agent by a
 * usable hex is left out and counted. The corpus held none.
 *
 * Pure: no I/O, never throws.
 */

/** One agent of a workflow run, as the journal records it. */
export interface ParsedWorkflowAgent {
  /** The agent's hex, as in `agent-<hex>.jsonl`. */
  readonly agentId: string;
  /** The phase it was started under; null when not recorded. */
  readonly phase: string | null;
  /** The short name the workflow gave it; null when not recorded. */
  readonly label: string | null;
  /** Whether the journal holds a result for it. False is not a failure. */
  readonly resultRecorded: boolean;
}

/** One workflow run. */
export interface ParsedWorkflowRun {
  /** The `wf_<id>` directory name. */
  readonly runId: string;
  /** The distinct phases that started an agent, in order of first appearance. */
  readonly phases: readonly string[];
  /** One entry per distinct agent, in journal order. */
  readonly agents: readonly ParsedWorkflowAgent[];
}

/** What the parser read of a session's workflow journals. */
export interface ParsedWorkflowRuns {
  /** One entry per journal, in the order given; a run that started no agent is kept. */
  readonly runs: ParsedWorkflowRun[];
  /** `started` / `result` records left out: no usable `agentId`. */
  readonly unreadable: number;
}

/** One journal file, already split into records. */
export interface WorkflowJournal {
  /** The `wf_<id>` directory the journal sits in. */
  readonly runId: string;
  readonly records: readonly unknown[];
}

const AGENT_HEX = /^[0-9a-f]{1,64}$/;

/**
 * One line of at most 200 characters, no control character or line separator.
 * A longer or multi-line value is not a label but text, and is dropped whole:
 * a cut could leave half of a credential that the storage rule
 * (`ingest/label.ts`) would no longer recognise.
 */
const LABEL = /^[^\p{Cc}\p{Zl}\p{Zp}]{1,200}$/u;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** A label, verbatim; null when it is not one or holds nothing a reader could see. */
function labelOf(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' && LABEL.test(value) ? value : null;
}

/**
 * The workflow runs of a session, one per journal. Of an agent started twice
 * the first line keeps its phase and label. A result with no `started` line
 * still places its agent in the run, with neither.
 */
export function extractWorkflowRuns(journals: readonly WorkflowJournal[]): ParsedWorkflowRuns {
  let unreadable = 0;
  const runs = journals.map(({ runId, records }): ParsedWorkflowRun => {
    const started = new Map<string, Pick<ParsedWorkflowAgent, 'phase' | 'label'>>();
    const returned = new Set<string>();
    for (const raw of records) {
      const record = asRecord(raw);
      const type = record?.['type'];
      if (record === undefined || (type !== 'started' && type !== 'result')) continue;
      const agentId = record['agentId'];
      if (typeof agentId !== 'string' || !AGENT_HEX.test(agentId)) {
        unreadable += 1;
        continue;
      }
      if (type === 'result') returned.add(agentId);
      else if (!started.has(agentId)) {
        started.set(agentId, { phase: labelOf(record['phase']), label: labelOf(record['label']) });
      }
    }
    const agents = [...new Set([...started.keys(), ...returned])].map(
      (agentId): ParsedWorkflowAgent => ({
        agentId,
        ...(started.get(agentId) ?? { phase: null, label: null }),
        resultRecorded: returned.has(agentId),
      }),
    );
    const phases = new Set(agents.map((agent) => agent.phase).filter((phase) => phase !== null));
    return { runId, phases: [...phases], agents };
  });
  return { runs, unreadable };
}
