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
});
