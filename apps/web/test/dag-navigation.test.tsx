/**
 * The global DAG's zoom, pan and fold (2026-12-22), through the real view.
 *
 *   main (done) -> kid (working) -> grandkid (waiting)      session A
 *   other (done) -> leaf (done)                             session B
 *   loner (done)                                            session C
 *
 * Laid out, that is three blocks: A is 140 by 260, B opens a column beside it
 * and C fits under B - a picture 280 wide and 260 tall at full size.
 *
 * What the suite pins hardest is that a fold never hides without saying so:
 * the count on the folded agent, the note above the picture and the prose
 * description all change together, and the running agents are named in each.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DagView } from '../src/views/DagView';
import { createSseClient, type SseClient } from '../src/sse';
import type { GlobalDagDto } from '../src/dto';
import { agentNode, globalDag, jsonResponse, orchestrationEdge } from './fixtures';
import { MockEventSource } from './mock-event-source';

const SESSION_B = 'bbbbbbbb-5555-6666-7777-888888888888';
const SESSION_C = 'cccccccc-9999-aaaa-bbbb-cccccccccccc';

const fetchMock = vi.fn();
let sse: SseClient;
const onAuthRejected = vi.fn();

beforeEach(() => {
  MockEventSource.reset();
  fetchMock.mockReset();
  onAuthRejected.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('EventSource', MockEventSource);
  sse = createSseClient('secret-token');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function family(): GlobalDagDto {
  return globalDag({
    nodes: [
      agentNode({ id: 'main', status: 'completed' }),
      agentNode({ id: 'kid', type: 'subagent', subagentType: 'Explore', status: 'working' }),
      agentNode({ id: 'grandkid', type: 'subagent', subagentType: 'Plan', status: 'waiting' }),
      agentNode({ id: 'other', sessionId: SESSION_B, status: 'completed' }),
      agentNode({ id: 'leaf', sessionId: SESSION_B, type: 'subagent', status: 'completed' }),
      agentNode({ id: 'loner', sessionId: SESSION_C, status: 'completed' }),
    ],
    edges: [
      orchestrationEdge({ id: 1, parentAgentId: 'main', childAgentId: 'kid' }),
      orchestrationEdge({ id: 2, parentAgentId: 'kid', childAgentId: 'grandkid' }),
      orchestrationEdge({
        id: 3,
        sessionId: SESSION_B,
        parentAgentId: 'other',
        childAgentId: 'leaf',
      }),
    ],
    counts: { totalSessions: 3 },
  });
}

async function renderDag(dag: GlobalDagDto = family()) {
  fetchMock.mockResolvedValue(jsonResponse(200, dag));
  render(<DagView token="secret-token" sse={sse} onAuthRejected={onAuthRejected} />);
  await screen.findByRole('img', { name: 'global orchestration dag' });
}

const svg = () => screen.getByRole('img', { name: 'global orchestration dag' });
const box = () => screen.getByRole('group', { name: 'global dag viewport' });
const zoomLevel = () => screen.getByTestId('dag-zoom-level').textContent;
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
const node = (id: string) => screen.getByTestId(`dag-node-${id}`);
const drawn = (id: string) => screen.queryByTestId(`dag-node-${id}`) !== null;
const titleOf = (id: string) => node(id).querySelector('title')?.textContent ?? '';
const summary = () => document.getElementById('dag-chart-summary')?.textContent ?? '';

/** jsdom lays nothing out, so a box has no size unless a test gives it one. */
function sizeBox(width: number, height: number): void {
  Object.defineProperty(box(), 'clientWidth', { value: width, configurable: true });
  Object.defineProperty(box(), 'clientHeight', { value: height, configurable: true });
}

describe('DagView - zoom', () => {
  it('draws the picture at full size and says so', async () => {
    await renderDag();

    expect(zoomLevel()).toBe('100%');
    expect(svg().getAttribute('width')).toBe('280');
    expect(svg().getAttribute('height')).toBe('260');
    expect(svg().getAttribute('viewBox')).toBe('0 0 280 260');
    // Nothing to return to yet.
    expect(button('Actual size').disabled).toBe(true);
  });

  it('draws the same picture larger or smaller, and returns to full size', async () => {
    await renderDag();

    fireEvent.click(button('Zoom in'));
    expect(zoomLevel()).toBe('125%');
    expect(svg().getAttribute('width')).toBe('350');
    expect(svg().getAttribute('height')).toBe('325');
    // The picture itself did not change: same coordinate space, same nodes.
    expect(svg().getAttribute('viewBox')).toBe('0 0 280 260');
    expect(node('main').querySelector('circle:not([class])')?.getAttribute('cx')).toBe('70');

    fireEvent.click(button('Zoom out'));
    fireEvent.click(button('Zoom out'));
    expect(zoomLevel()).toBe('80%');
    expect(svg().getAttribute('width')).toBe('224');

    fireEvent.click(button('Actual size'));
    expect(zoomLevel()).toBe('100%');
    expect(button('Actual size').disabled).toBe(true);
  });

  it('stops at both limits and disables the button that would pass them', async () => {
    await renderDag();

    while (!button('Zoom out').disabled) fireEvent.click(button('Zoom out'));
    expect(zoomLevel()).toBe('10%');
    expect(button('Zoom in').disabled).toBe(false);

    while (!button('Zoom in').disabled) fireEvent.click(button('Zoom in'));
    expect(zoomLevel()).toBe('200%');
    expect(button('Zoom out').disabled).toBe(false);
  });

  it('fits the picture to the width of its box', async () => {
    await renderDag();
    sizeBox(140, 100);

    fireEvent.click(button('Fit width'));

    expect(zoomLevel()).toBe('50%');
    expect(svg().getAttribute('width')).toBe('140');
  });

  it('leaves the scale alone when the box has no width to fit to', async () => {
    await renderDag();

    // jsdom: clientWidth is 0. Fitting to nothing must not collapse the picture.
    fireEvent.click(button('Fit width'));

    expect(zoomLevel()).toBe('100%');
  });

  it('keeps the middle of the box where it is while the buttons zoom', async () => {
    await renderDag();
    sizeBox(200, 100);
    box().scrollLeft = 100;
    box().scrollTop = 40;

    fireEvent.click(button('Zoom in'));

    // The middle of the box was content point (200, 90); at 125% that point is
    // at (250, 112.5), and it must still be 100 and 50 into the box.
    expect(box().scrollLeft).toBe(150);
    expect(box().scrollTop).toBe(62.5);
  });

  it('keeps the top left corner where it is when fitting the width', async () => {
    await renderDag();
    sizeBox(140, 100);
    box().scrollLeft = 100;
    box().scrollTop = 40;

    fireEvent.click(button('Fit width'));

    expect(box().scrollLeft).toBe(50);
    expect(box().scrollTop).toBe(20);
  });

  it('zooms from the keyboard when the picture has the focus', async () => {
    await renderDag();

    fireEvent.keyDown(box(), { key: '+' });
    expect(zoomLevel()).toBe('125%');
    fireEvent.keyDown(box(), { key: '=' });
    expect(zoomLevel()).toBe('156%');
    fireEvent.keyDown(box(), { key: '-' });
    expect(zoomLevel()).toBe('125%');
    fireEvent.keyDown(box(), { key: '_' });
    expect(zoomLevel()).toBe('100%');
    // Already at full size: nothing to do.
    fireEvent.keyDown(box(), { key: '0' });
    expect(zoomLevel()).toBe('100%');
    fireEvent.keyDown(box(), { key: '-' });
    fireEvent.keyDown(box(), { key: '0' });
    expect(zoomLevel()).toBe('100%');
    // Any other key is the browser's: the arrows scroll the box by themselves.
    fireEvent.keyDown(box(), { key: 'ArrowRight' });
    expect(zoomLevel()).toBe('100%');
  });

  it('leaves the browser its own zoom keys', async () => {
    await renderDag();

    fireEvent.keyDown(box(), { key: '+', ctrlKey: true });
    fireEvent.keyDown(box(), { key: '+', metaKey: true });
    fireEvent.keyDown(box(), { key: '-', altKey: true });

    expect(zoomLevel()).toBe('100%');
  });

  it('zooms on Ctrl or Cmd + wheel around the pointer, and stops the page zooming', async () => {
    await renderDag();
    box().scrollLeft = 10;
    box().scrollTop = 4;

    const allowed = fireEvent.wheel(box(), {
      ctrlKey: true,
      deltaY: -100,
      clientX: 30,
      clientY: 20,
    });

    // false: the listener called preventDefault, so the browser does not also
    // zoom the whole page.
    expect(allowed).toBe(false);
    expect(zoomLevel()).toBe('116%');
    // Content point (40, 24) is still 30 and 20 into the box.
    expect(box().scrollLeft).toBeCloseTo(40 * 1.1618 - 30, 6);
    expect(box().scrollTop).toBeCloseTo(24 * 1.1618 - 20, 6);

    fireEvent.wheel(box(), { metaKey: true, deltaY: 100 });
    expect(zoomLevel()).toBe('100%');
  });

  it('leaves a bare wheel to scroll the box and the page', async () => {
    await renderDag();

    const allowed = fireEvent.wheel(box(), { deltaY: -100 });

    expect(allowed).toBe(true);
    expect(zoomLevel()).toBe('100%');

    // The listener was there and chose to do nothing: the same wheel with Ctrl zooms.
    fireEvent.wheel(box(), { ctrlKey: true, deltaY: -100 });
    expect(zoomLevel()).toBe('116%');
  });
});

describe('DagView - pan by dragging', () => {
  it('scrolls the box by the distance dragged, once the press has become a drag', async () => {
    await renderDag();

    fireEvent.mouseDown(box(), { button: 0, clientX: 100, clientY: 100 });
    // Two pixels: still a click that wobbled.
    fireEvent.mouseMove(box(), { clientX: 102, clientY: 101 });
    expect(box().scrollLeft).toBe(0);

    fireEvent.mouseMove(box(), { clientX: 60, clientY: 80 });
    expect(box().scrollLeft).toBe(40);
    expect(box().scrollTop).toBe(20);
    // Once dragging, small moves count too.
    fireEvent.mouseMove(box(), { clientX: 59, clientY: 80 });
    expect(box().scrollLeft).toBe(41);

    fireEvent.mouseUp(box());
    fireEvent.mouseMove(box(), { clientX: 0, clientY: 0 });
    expect(box().scrollLeft).toBe(41);
  });

  it('does not move without a press, or on a press of another button', async () => {
    await renderDag();

    fireEvent.mouseMove(box(), { clientX: 60, clientY: 80 });
    fireEvent.mouseDown(box(), { button: 2, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(box(), { clientX: 60, clientY: 80 });

    expect(box().scrollLeft).toBe(0);
    expect(box().scrollTop).toBe(0);
  });

  it('does not fold the agent a drag happens to end on', async () => {
    await renderDag();

    fireEvent.mouseDown(node('main'), { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(node('main'), { clientX: 60, clientY: 80 });
    fireEvent.mouseUp(node('main'));
    fireEvent.click(node('main'));

    expect(node('main').getAttribute('data-fold')).toBe('open');
    expect(drawn('kid')).toBe(true);

    // The next press is a new gesture: a plain click folds.
    fireEvent.mouseDown(node('main'), { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseUp(node('main'));
    fireEvent.click(node('main'));

    expect(node('main').getAttribute('data-fold')).toBe('folded');
  });

  it('treats a press that barely moves as the click it is', async () => {
    await renderDag();

    fireEvent.mouseDown(node('main'), { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(node('main'), { clientX: 101, clientY: 101 });
    fireEvent.mouseUp(node('main'));
    fireEvent.click(node('main'));

    expect(node('main').getAttribute('data-fold')).toBe('folded');
  });

  it('ends the drag when the pointer leaves, and swallows no later click for it', async () => {
    await renderDag();

    fireEvent.mouseDown(box(), { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(box(), { clientX: 60, clientY: 80 });
    fireEvent.mouseLeave(box());
    fireEvent.mouseMove(box(), { clientX: 0, clientY: 0 });
    expect(box().scrollLeft).toBe(40);

    // Released outside: no click reached the box, so nothing is owed a swallow.
    fireEvent.click(node('main'));
    expect(node('main').getAttribute('data-fold')).toBe('folded');
  });
});

describe('DagView - fold', () => {
  it('marks what can be folded and nothing else', async () => {
    await renderDag();

    expect(node('main').getAttribute('data-fold')).toBe('open');
    expect(node('kid').getAttribute('data-fold')).toBe('open');
    expect(titleOf('main')).toContain(' - click to fold what is below');
    // Nothing below these two.
    expect(node('grandkid').hasAttribute('data-fold')).toBe(false);
    expect(node('loner').hasAttribute('data-fold')).toBe(false);
    expect(titleOf('loner')).not.toContain('fold');
    // No fold, no note.
    expect(screen.queryByTestId('dag-fold-note')).toBeNull();
    expect(summary()).not.toContain('Folded away');
    expect(button('Unfold all').disabled).toBe(true);

    // Clicking an agent with nothing below it does nothing.
    fireEvent.click(node('loner'));
    expect(svg().querySelectorAll('g')).toHaveLength(6);
  });

  it('folds an agent on a click and says, in three places, what that hides', async () => {
    await renderDag();

    fireEvent.click(node('kid'));

    // The picture: kid stays, grandkid and the edge to it are gone.
    expect(drawn('kid')).toBe(true);
    expect(drawn('grandkid')).toBe(false);
    expect(svg().querySelectorAll('line')).toHaveLength(2);
    // 1. On the agent: a ring, the count, and how many of them are running.
    expect(node('kid').getAttribute('data-fold')).toBe('folded');
    expect(node('kid').querySelector('.node-fold-ring')).not.toBeNull();
    expect(node('kid').querySelector('.node-fold')?.textContent).toBe('+1 (1 running)');
    expect(titleOf('kid')).toContain(
      ' - folded: 1 agent below not drawn, 1 running - click to unfold',
    );
    // 2. Above the picture - as a warning, because a running agent is out of sight.
    const note = screen.getByTestId('dag-fold-note');
    expect(note.textContent).toBe(
      '1 of the 6 agents in this read is folded away and not drawn, with 1 edge. 1 folded agent is recorded as running.',
    );
    expect(note.getAttribute('class')).toBe('truncation-banner');
    // 3. In the description a reader gets instead of the picture. The tally
    // before it still counts the folded agent: it is a tally of the read.
    expect(summary()).toContain('1 working');
    expect(summary()).toContain(
      ' Folded away and not drawn, though counted above: 1 agent and 1 edge, 1 of those agents recorded as running.',
    );
    // The class is still the recorded status and nothing else.
    expect(node('kid').getAttribute('class')).toBe('status-working');
  });

  it('unfolds on a second click', async () => {
    await renderDag();

    fireEvent.click(node('kid'));
    fireEvent.click(node('kid'));

    expect(drawn('grandkid')).toBe(true);
    expect(node('kid').getAttribute('data-fold')).toBe('open');
    expect(node('kid').querySelector('.node-fold-ring')).toBeNull();
    expect(screen.queryByTestId('dag-fold-note')).toBeNull();
  });

  it('states a fold that hides nothing running quietly', async () => {
    await renderDag();

    fireEvent.click(node('other'));

    expect(node('other').querySelector('.node-fold')?.textContent).toBe('+1');
    expect(titleOf('other')).toContain(' - folded: 1 agent below not drawn - click to unfold');
    const note = screen.getByTestId('dag-fold-note');
    expect(note.textContent).toBe(
      '1 of the 6 agents in this read is folded away and not drawn, with 1 edge.',
    );
    expect(note.getAttribute('class')).toBe('muted chart-note');
    expect(summary()).toContain(
      ' Folded away and not drawn, though counted above: 1 agent and 1 edge.',
    );
    expect(summary()).not.toContain('recorded as running');
  });

  it('adds up several folds', async () => {
    await renderDag();

    fireEvent.click(node('main'));
    fireEvent.click(node('other'));

    expect(drawn('kid')).toBe(false);
    expect(drawn('grandkid')).toBe(false);
    expect(drawn('leaf')).toBe(false);
    expect(node('main').querySelector('.node-fold')?.textContent).toBe('+2 (2 running)');
    expect(titleOf('main')).toContain(' - folded: 2 agents below not drawn, 2 running');
    expect(screen.getByTestId('dag-fold-note').textContent).toBe(
      '3 of the 6 agents in this read are folded away and not drawn, with 3 edges. 2 folded agents are recorded as running.',
    );
    expect(summary()).toContain(
      ' Folded away and not drawn, though counted above: 3 agents and 3 edges, 2 of those agents recorded as running.',
    );
    expect(svg().querySelectorAll('line')).toHaveLength(0);
  });

  it('folds everything, everything but what is running, and nothing', async () => {
    await renderDag();

    fireEvent.click(button('Fold all'));
    // One agent per connected part is left: the three that nothing points at.
    expect(['main', 'kid', 'grandkid', 'other', 'leaf', 'loner'].filter(drawn)).toEqual([
      'main',
      'other',
      'loner',
    ]);
    expect(button('Unfold all').disabled).toBe(false);

    // Unfolding `main` shows one step: `kid`, itself still folded.
    fireEvent.click(node('main'));
    expect(drawn('kid')).toBe(true);
    expect(drawn('grandkid')).toBe(false);
    expect(node('kid').getAttribute('data-fold')).toBe('folded');

    fireEvent.click(button('Fold all but running'));
    // kid is working and grandkid is waiting: everything that leads to them
    // stays open. Session B has nothing running and folds.
    expect(['main', 'kid', 'grandkid', 'other', 'leaf', 'loner'].filter(drawn)).toEqual([
      'main',
      'kid',
      'grandkid',
      'other',
      'loner',
    ]);
    expect(screen.getByTestId('dag-fold-note').getAttribute('class')).toBe('muted chart-note');

    fireEvent.click(button('Unfold all'));
    expect(svg().querySelectorAll('g')).toHaveLength(6);
    expect(button('Unfold all').disabled).toBe(true);
  });

  it('offers no fold where nothing has anything below it', async () => {
    await renderDag(
      globalDag({ nodes: [agentNode({ id: 'main' })], counts: { totalSessions: 1 } }),
    );

    expect(button('Fold all').disabled).toBe(true);
    expect(button('Fold all but running').disabled).toBe(true);
    expect(button('Unfold all').disabled).toBe(true);
    expect(screen.queryByTestId('dag-fold-list')).toBeNull();
  });

  it('offers every fold as a real button too, for a reader who cannot click the picture', async () => {
    await renderDag();
    const list = screen.getByTestId('dag-fold-list');

    expect(list.querySelector('summary')?.textContent).toBe(
      'Fold or unfold one agent (3 drawn agents with something below)',
    );
    const kid = within(list).getByRole('button', { name: 'Explore kid - session aaaaaaaa…' });
    expect(kid.getAttribute('aria-expanded')).toBe('true');
    expect(within(list).getAllByRole('button')).toHaveLength(3);

    fireEvent.click(kid);

    expect(drawn('grandkid')).toBe(false);
    expect(kid.getAttribute('aria-expanded')).toBe('false');
    expect(kid.closest('li')?.textContent).toBe(
      'Explore kid - session aaaaaaaa… folded +1 (1 running)',
    );

    // Folding `main` takes `kid` out of the picture, and out of the list.
    fireEvent.click(within(list).getByRole('button', { name: /^main main - session/ }));
    expect(list.querySelector('summary')?.textContent).toBe(
      'Fold or unfold one agent (2 drawn agents with something below)',
    );
    expect(within(list).queryByRole('button', { name: /^Explore kid/ })).toBeNull();

    fireEvent.click(within(list).getByRole('button', { name: 'main main - session aaaaaaaa…' }));
    fireEvent.click(within(list).getByRole('button', { name: /^Explore kid/ }));
    expect(drawn('grandkid')).toBe(true);
  });

  it('says so when a fold hides nothing, instead of showing a count of zero', async () => {
    // `shared` has two parents. Folding one of them leaves it drawn through
    // the other.
    await renderDag(
      globalDag({
        nodes: [
          agentNode({ id: 'left' }),
          agentNode({ id: 'right' }),
          agentNode({ id: 'shared', type: 'subagent' }),
        ],
        edges: [
          orchestrationEdge({ id: 1, parentAgentId: 'left', childAgentId: 'shared' }),
          orchestrationEdge({ id: 2, parentAgentId: 'right', childAgentId: 'shared' }),
        ],
        counts: { totalSessions: 1 },
      }),
    );

    fireEvent.click(node('left'));

    expect(drawn('shared')).toBe(true);
    expect(node('left').getAttribute('data-fold')).toBe('folded');
    expect(node('left').querySelector('.node-fold')).toBeNull();
    expect(titleOf('left')).toContain(
      ' - folded, hiding nothing: what is below it is also below an open agent - click to unfold',
    );
    expect(screen.queryByTestId('dag-fold-note')).toBeNull();
    const list = screen.getByTestId('dag-fold-list');
    expect(list.querySelector('summary')?.textContent).toContain('2 drawn agents');
    expect(list.querySelector('li')?.textContent).toBe(
      'main left - session aaaaaaaa… folded, hiding nothing',
    );
    // It is still a fold, and "Unfold all" still undoes it.
    expect(button('Unfold all').disabled).toBe(false);
  });

  it('counts one foldable agent in the singular', async () => {
    await renderDag(
      globalDag({
        nodes: [agentNode({ id: 'main' }), agentNode({ id: 'kid', type: 'subagent' })],
        edges: [orchestrationEdge({ id: 1, parentAgentId: 'main', childAgentId: 'kid' })],
        counts: { totalSessions: 1 },
      }),
    );

    expect(screen.getByTestId('dag-fold-list').querySelector('summary')?.textContent).toBe(
      'Fold or unfold one agent (1 drawn agent with something below)',
    );
  });

  it('does not relabel edges the server never returned an end for', async () => {
    const dag = family();
    await renderDag({
      ...dag,
      edges: [
        ...dag.edges,
        orchestrationEdge({ id: 9, parentAgentId: 'main', childAgentId: 'not-served' }),
      ],
      counts: { ...dag.counts, totalEdges: 4, returnedEdges: 4 },
    });
    const dropped = () => screen.getByTestId('dag-caveats').textContent;
    expect(dropped()).toContain('1 edge reference agents outside the returned slice');

    fireEvent.click(node('main'));

    // Two edges are folded away; the dropped one is still one, and still said.
    expect(screen.getByTestId('dag-fold-note').textContent).toContain('with 2 edges.');
    expect(dropped()).toContain('1 edge reference agents outside the returned slice');
  });
});

describe('DagView - links to the sessions', () => {
  const TITLE = 'Fix the flaky login test in the browser suite';
  const titled = (): GlobalDagDto => ({
    ...family(),
    sessions: [
      { id: agentNode().sessionId, title: null, customTitle: null, credentialKind: 'not_recorded' },
      { id: SESSION_B, title: TITLE, customTitle: null, credentialKind: 'not_recorded' },
      { id: SESSION_C, title: '  ', customTitle: null, credentialKind: 'not_recorded' },
    ],
  });
  const link = (id: string) => node(id).querySelector('a')!;
  const list = () => within(screen.getByTestId('dag-session-list'));

  it('labels an agent with the title of its session, cut to its slot, and links there', async () => {
    await renderDag(titled());

    expect(link('leaf').getAttribute('href')).toBe(`#/sessions/${SESSION_B}`);
    expect(link('leaf').textContent).toBe('Fix the flaky login…');
    // The hover text has room for the id and the whole title.
    expect(titleOf('leaf')).toContain(` - session bbbbbbbb… "${TITLE}" - `);
    // Nothing visible recorded: the short id, as before.
    expect(link('loner').textContent).toBe('cccccccc…');
    expect(titleOf('loner')).toContain(' - session cccccccc… - ');
  });

  it('names a session by the title the person set, with the generated one on hover', async () => {
    await renderDag({
      ...titled(),
      sessions: [
        { id: SESSION_B, title: TITLE, customTitle: 'Login', credentialKind: 'not_recorded' },
      ],
    });

    expect(link('leaf').textContent).toBe('Login');
    expect(titleOf('leaf')).toContain(
      ` - session bbbbbbbb… "Login" (generated title "${TITLE}") - `,
    );
    expect(list().getByText('Login').getAttribute('title')).toBe(`Generated title: ${TITLE}`);
  });

  it('offers every session as a real link too, folded ones included', async () => {
    await renderDag(titled());
    fireEvent.click(button('Fold all'));

    expect(list().getByText('Open a session of this read (3 sessions)')).toBeTruthy();
    expect(
      list()
        .getAllByRole('link')
        .map((a) => [a.getAttribute('href'), a.textContent]),
    ).toEqual([
      [`#/sessions/${agentNode().sessionId}`, expect.stringMatching(/^\S+…$/)],
      [`#/sessions/${SESSION_B}`, `${TITLE} bbbbbbbb…`],
      [`#/sessions/${SESSION_C}`, 'cccccccc…'],
    ]);
    // The picture is one image to assistive technology, so no tab stop inside it.
    expect(link('other').getAttribute('tabindex')).toBe('-1');
  });

  it('labels by id when the server sends no sessions', async () => {
    await renderDag({ ...titled(), sessions: undefined } as unknown as GlobalDagDto);

    expect(link('leaf').textContent).toBe('bbbbbbbb…');
    expect(list().getAllByRole('link')).toHaveLength(3);
  });

  it('opens the session without folding the agent', async () => {
    await renderDag(titled());

    // `fireEvent` answers false once the default action was prevented.
    expect(fireEvent.click(link('main'))).toBe(true);
    expect(drawn('kid')).toBe(true);
  });

  it('does not follow a link a drag ends on, and leaves the drag to the box', async () => {
    await renderDag(titled());

    fireEvent.mouseDown(link('main'), { button: 0, clientX: 100, clientY: 100 });
    expect(fireEvent.dragStart(link('main'))).toBe(false);
    fireEvent.mouseMove(box(), { clientX: 60, clientY: 100 });
    fireEvent.mouseUp(box());
    expect(fireEvent.click(link('main'))).toBe(false);
    expect(drawn('kid')).toBe(true);
    expect(fireEvent.click(link('main'))).toBe(true);
  });
});

describe('DagView - fold and zoom across reads', () => {
  it('keeps both across a refresh, by agent id', async () => {
    await renderDag();
    fireEvent.click(button('Zoom in'));
    fireEvent.click(node('kid'));

    // A new payload object carrying the same agents.
    fetchMock.mockResolvedValue(jsonResponse(200, family()));
    fireEvent.click(button('Refresh DAG'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(node('kid').getAttribute('data-fold')).toBe('folded'));

    expect(drawn('grandkid')).toBe(false);
    expect(zoomLevel()).toBe('125%');
  });

  it('folds nothing for an id the new read no longer carries', async () => {
    await renderDag();
    fireEvent.click(node('kid'));

    const dag = family();
    fetchMock.mockResolvedValue(
      jsonResponse(
        200,
        globalDag({
          nodes: dag.nodes.filter((agent) => agent.id !== 'kid' && agent.id !== 'grandkid'),
          edges: dag.edges.filter((edge) => edge.id === 3),
          counts: { totalSessions: 3 },
        }),
      ),
    );
    fireEvent.click(button('Refresh DAG'));
    await waitFor(() => expect(drawn('kid')).toBe(false));

    expect(screen.queryByTestId('dag-fold-note')).toBeNull();
    // The stale id is not a fold of this payload.
    expect(button('Unfold all').disabled).toBe(true);
  });

  it('keeps both across a failed refresh and the retry after it', async () => {
    await renderDag();
    fireEvent.click(button('Zoom in'));
    fireEvent.click(node('kid'));

    fetchMock.mockResolvedValue(jsonResponse(500, { error: 'boom' }));
    fireEvent.click(button('Refresh DAG'));
    await screen.findByText(/Could not load DAG/);

    fetchMock.mockResolvedValue(jsonResponse(200, family()));
    fireEvent.click(button('Retry'));
    await screen.findByRole('img', { name: 'global orchestration dag' });

    expect(drawn('grandkid')).toBe(false);
    expect(zoomLevel()).toBe('125%');
  });
});
