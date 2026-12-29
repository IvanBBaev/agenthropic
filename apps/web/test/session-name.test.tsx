/**
 * The session name (views/SessionName.tsx): a recorded title in front of the
 * short id, and the id alone when there is none. The id is the identity and is
 * printed in every case - a title can repeat across sessions.
 */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { SessionName } from '../src/views/SessionName';

const ID = 'aaaaaaaa-1111-2222-3333-444444444444';

afterEach(cleanup);

describe('SessionName', () => {
  it('prints the title, then the short id', () => {
    const { container } = render(<SessionName id={ID} title="Add session titles" />);
    expect(container.querySelector('.session-title')?.textContent).toBe('Add session titles');
    expect(container.querySelector('code')?.textContent).toBe('aaaaaaaa…');
    expect(container.textContent).toBe('Add session titles aaaaaaaa…');
  });

  it('prints the id alone when no title was recorded', () => {
    for (const title of [null, undefined, '', '   ']) {
      const { container, unmount } = render(<SessionName id={ID} title={title} />);
      expect(container.querySelector('.session-title'), String(title)).toBeNull();
      expect(container.textContent, String(title)).toBe('aaaaaaaa…');
      unmount();
    }
  });

  it('treats a title that is not a string as no title (the guards do not check strings)', () => {
    const { container } = render(<SessionName id={ID} title={42 as unknown as string} />);
    expect(container.querySelector('.session-title')).toBeNull();
    expect(container.textContent).toBe('aaaaaaaa…');
  });

  it('prints the title the person set, with the generated one as its tooltip', () => {
    const { container } = render(<SessionName id={ID} title="Generated" customTitle="Mine" />);
    expect(container.textContent).toBe('Mine aaaaaaaa…');
    expect(container.querySelector('.session-title')?.getAttribute('title')).toBe(
      'Generated title: Generated',
    );
  });

  it('adds the agent name after the id, unless it repeats the name', () => {
    const named = render(<SessionName id={ID} title="Generated" agentName="sorter" />);
    expect(named.container.textContent).toBe('Generated aaaaaaaa… agent name sorter');
    named.unmount();
    const same = render(<SessionName id={ID} title={null} customTitle="Mine" agentName="Mine" />);
    expect(same.container.textContent).toBe('Mine aaaaaaaa…');
  });

  it('adds no element or attribute for a session without the two facts', () => {
    const { container } = render(
      <SessionName id={ID} title="Generated" customTitle={null} agentName={null} />,
    );
    expect(container.innerHTML).toBe(
      '<span class="session-title">Generated</span> <code>aaaaaaaa…</code>',
    );
  });
});
