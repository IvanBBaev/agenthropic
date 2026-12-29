/**
 * DAG-2: the global DAG's filter form, the scope it prints, and what it says
 * about an agent whose parent the scope left out.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DagView, DAG_NODE_LIMIT } from '../src/views/DagView';
import { dagScopeGaps, dagScopeText } from '../src/views/dag/dag-filter';
import { createSseClient } from '../src/sse';
import type { GlobalDagDto } from '../src/dto';
import { agentNode, globalDag, jsonResponse } from './fixtures';
import { MockEventSource } from './mock-event-source';

const fetchMock = vi.fn();
const BASE = `/api/dag/global?limit=${String(DAG_NODE_LIMIT)}`;

beforeEach(() => {
  MockEventSource.reset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('EventSource', MockEventSource);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const serve = (dag: unknown) =>
  fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, dag)));
const renderView = () =>
  render(
    <DagView token="secret-token" sse={createSseClient('secret-token')} onAuthRejected={vi.fn()} />,
  );
const requested = () => fetchMock.mock.calls.map((call) => call[0] as string);
const set = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Filter' }));

const scopeOf = (scope: Partial<GlobalDagDto['scope']>) => globalDag({ scope }).scope;
const orphan = (id: string) => agentNode({ id, type: 'subagent', parentAgentId: 'elsewhere' });

describe('the filter form of the global DAG', () => {
  it('asks for the default range first, and for the trimmed filters once submitted', async () => {
    serve(globalDag({ nodes: [agentNode()] }));
    renderView();
    await screen.findByTestId('dag-scope');
    expect(requested()).toEqual([BASE]);
    expect(screen.queryByRole('button', { name: 'Clear filter' })).toBeNull();

    set('search agents by description, type or id', ' plan ');
    set('filter agents by status', 'error');
    set('filter agents by project', ' proj-a ');
    set('filter agents by session id', ' s1 ');
    set('range of last activity', 'all');
    expect(requested()).toHaveLength(1);
    submit();
    await waitFor(() => expect(requested()).toHaveLength(2));
    expect(requested()[1]).toBe(`${BASE}&q=plan&status=error&project=proj-a&session=s1&range=all`);

    fireEvent.click(await screen.findByRole('button', { name: 'Clear filter' }));
    await waitFor(() => expect(requested()).toHaveLength(3));
    expect(requested()[2]).toBe(BASE);
    expect(
      screen.getByLabelText<HTMLInputElement>('search agents by description, type or id').value,
    ).toBe('');
  });

  it('sends custom days, and refuses a range with no day and an inverted one', async () => {
    serve(globalDag({ nodes: [agentNode()] }));
    renderView();
    await screen.findByTestId('dag-scope');
    expect(screen.queryByLabelText(/Active from/)).toBeNull();
    set('range of last activity', 'custom');
    submit();
    expect(screen.getByRole('alert').textContent).toBe(
      'A custom range needs a first or a last day.',
    );
    set(/Active from/, '2026-07-20');
    set(/^to \(UTC\)/, '2026-07-01');
    submit();
    expect(screen.getByRole('alert').textContent).toBe('The first day is after the last day.');
    expect(requested()).toHaveLength(1);

    set(/^to \(UTC\)/, '2026-07-31');
    submit();
    await waitFor(() => expect(requested()).toHaveLength(2));
    expect(requested()[1]).toBe(`${BASE}&from=2026-07-20&to=2026-07-31`);
    expect(screen.queryByRole('alert')).toBeNull();

    // Days typed for a range that is no longer custom are not sent.
    set('range of last activity', 'recent');
    submit();
    await waitFor(() => expect(requested()).toHaveLength(3));
    expect(requested()[2]).toBe(BASE);
  });

  it('suggests the sessions of the drawn agents with their names', async () => {
    serve(
      globalDag({
        nodes: [agentNode({ sessionId: 's1' })],
        sessions: [
          { id: 's1', title: 'Fix the login test', customTitle: null },
          { id: 's2', title: null, customTitle: null },
          { id: 's3', title: 'Generated', customTitle: 'Mine' },
        ],
      }),
    );
    const { container } = renderView();
    await screen.findByTestId('dag-scope');
    expect(
      [...container.querySelectorAll('datalist option')].map((option) => [
        option.getAttribute('value'),
        option.textContent,
      ]),
    ).toEqual([
      ['s1', 'Fix the login test'],
      ['s2', ''],
      ['s3', 'Mine'],
    ]);
  });

  it('drops the answer of a read that a newer filter replaced', async () => {
    let answerFirst: (response: Response) => void = () => undefined;
    fetchMock.mockImplementationOnce(
      () => new Promise<Response>((resolve) => (answerFirst = resolve)),
    );
    fetchMock.mockImplementation(() =>
      Promise.resolve(jsonResponse(200, globalDag({ scope: { project: 'proj-a' } }))),
    );
    renderView();
    set('filter agents by project', 'proj-a');
    submit();
    await screen.findByText(/in project proj-a/);
    await act(async () => {
      answerFirst(jsonResponse(200, globalDag({ scope: { project: 'late' } })));
      await Promise.resolve();
    });
    expect(screen.getByTestId('dag-scope').textContent).toContain('in project proj-a');
  });

  it('stays, with what was typed, when a read fails', async () => {
    fetchMock.mockResolvedValue(jsonResponse(500, { error: 'boom' }));
    renderView();
    set('filter agents by project', 'proj-a');
    await screen.findByText(/Could not load DAG/);
    expect(screen.getByLabelText<HTMLInputElement>('filter agents by project').value).toBe(
      'proj-a',
    );
  });
});

describe('the scope note', () => {
  it('prints the scope the server applied and joins the description of the picture', async () => {
    serve(
      globalDag({
        nodes: [orphan('a')],
        counts: { edgesAcrossScope: 1 },
        scope: { range: 'recent', from: '2026-06-21', to: '2026-07-20', recordedAgents: 9 },
      }),
    );
    renderView();
    const note = await screen.findByTestId('dag-scope');
    expect(note.textContent).toBe(
      'Scope: agents; the default range, the last active days 2026-06-21 to 2026-07-20 (UTC). ' +
        'It holds 1 of 9 recorded agents. 1 edge to agents outside this scope is not drawn. ' +
        '1 drawn agent has a parent that is not in the picture, and no other agent is shown in that place.',
    );
    const chart = screen.getByRole('img', { name: 'global orchestration dag' });
    expect(chart.getAttribute('aria-describedby')?.split(' ')).toContain('dag-scope');
  });

  it('stays out of the description when every recorded agent is in the scope', async () => {
    serve(globalDag({ nodes: [agentNode()] }));
    renderView();
    const chart = await screen.findByRole('img', { name: 'global orchestration dag' });
    expect(chart.getAttribute('aria-describedby')).not.toContain('dag-scope');
  });

  it('is absent for a server that knows no scope, and nothing is claimed instead', async () => {
    const { scope, sessions, ...older } = globalDag({ nodes: [agentNode()] });
    expect([scope, sessions]).toHaveLength(2);
    serve(older);
    renderView();
    const chart = await screen.findByRole('img', { name: 'global orchestration dag' });
    expect(chart.getAttribute('aria-describedby')).not.toContain('dag-scope');
    expect(screen.queryByTestId('dag-scope')).toBeNull();
  });

  it('tells a scope that matched nothing from an empty store', async () => {
    serve(globalDag({ scope: { project: 'nope', recordedAgents: 9 } }));
    renderView();
    expect((await screen.findByTestId('dag-empty')).textContent).toBe(
      'No recorded agent is in this scope. Widen the range or clear the filter.',
    );
    cleanup();
    serve(globalDag());
    renderView();
    expect((await screen.findByTestId('dag-empty')).textContent).toContain(
      'No agents persisted yet',
    );
  });
});

describe('dagScopeText', () => {
  it.each([
    [{ range: 'all' }, 'agents; all recorded time'],
    [
      { range: 'recent' },
      'agents; the default range, with no day to end on because no such agent has a date',
    ],
    [{ range: 'custom', from: '2026-07-01' }, 'agents; last active from 2026-07-01 (UTC)'],
    [{ range: 'custom', to: '2026-07-02' }, 'agents; last active up to 2026-07-02 (UTC)'],
    [
      { q: 'plan', status: 'error', project: 'p', session: 's1' },
      'agents named like “plan” with status error in project p of session s1; all recorded time',
    ],
  ] as const)('%j', (scope, text) => {
    expect(dagScopeText(scopeOf(scope))).toBe(text);
  });
});

describe('dagScopeGaps', () => {
  it('says nothing when nothing was left out', () => {
    const nodes = [agentNode({ id: 'p' }), agentNode({ id: 'c', parentAgentId: 'p' })];
    expect(dagScopeGaps(globalDag({ nodes }))).toBe('');
  });

  it('counts edges and parted agents in the plural', () => {
    const dag = globalDag({
      nodes: [orphan('a'), orphan('b')],
      counts: { edgesAcrossScope: 3 },
    });
    expect(dagScopeGaps(dag)).toBe(
      '3 edges to agents outside this scope are not drawn. ' +
        '2 drawn agents have parents that are not in the picture, and no other agent is shown in that place.',
    );
  });
});
