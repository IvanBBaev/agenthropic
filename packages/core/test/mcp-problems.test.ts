/**
 * MCP servers that were not ready (2026-12-30): one row per server a record
 * names, with the code of a failure and never its message. Every record below is
 * synthetic.
 */
import { describe, expect, it } from 'vitest';
import { extractMcpProblems } from '../src/parser/mcp-problems';

const UUID = '0e0e0e01-0000-4000-8000-000000000001';
const AT = '2026-12-20T10:00:00.000Z';

const delta = (attachment: Record<string, unknown>, fields: Record<string, unknown> = {}) => ({
  type: 'attachment',
  uuid: UUID,
  timestamp: AT,
  attachment: { type: 'deferred_tools_delta', ...attachment },
  ...fields,
});
const read = (...records: unknown[]) =>
  extractMcpProblems([{ owner: 'b2', isMain: false, records }]);
const failed = (entry: unknown) => read(delta({ failedMcpServers: [entry] })).problems[0];

describe('extractMcpProblems', () => {
  it('reads every pending and failed server with its place in the list', () => {
    const parsed = read(
      delta({
        pendingMcpServers: ['gadget-index'],
        failedMcpServers: [
          { name: 'gadget-store', errorCode: 'ENOENT', error: 'private path', willRetry: false },
          { name: 'gadget-mail', errorCode: 'CONNECT_TIMEOUT', error: 'private address' },
        ],
        needsAuthMcpServers: ['private-server'],
      }),
    );
    const at = { uuid: UUID, agentId: 'b2', recordedAt: AT };
    expect(parsed).toEqual({
      problems: [
        {
          ...at,
          state: 'pending',
          ordinal: 0,
          server: 'gadget-index',
          errorCode: null,
          willRetry: null,
        },
        {
          ...at,
          state: 'failed',
          ordinal: 0,
          server: 'gadget-store',
          errorCode: 'ENOENT',
          willRetry: false,
        },
        {
          ...at,
          state: 'failed',
          ordinal: 1,
          server: 'gadget-mail',
          errorCode: 'CONNECT_TIMEOUT',
          willRetry: null,
        },
      ],
      unreadable: 0,
    });
    expect(JSON.stringify(parsed)).not.toContain('private');
  });

  it('keeps the place of a server whose name it cannot read', () => {
    expect(failed('private text')).toMatchObject({ server: null, errorCode: null });
    expect(failed({ name: 'private name with spaces', errorCode: 'ENOENT' })).toMatchObject({
      server: null,
      errorCode: 'ENOENT',
    });
  });

  it.each([['connect failed: private'], [404], ['']])('reads no code from %s', (errorCode) => {
    expect(failed({ name: 'gadget-store', errorCode })).toMatchObject({
      server: 'gadget-store',
      errorCode: null,
    });
  });

  it('passes over a record that names no server, dated or not', () => {
    expect(
      read(
        delta({}),
        delta({ pendingMcpServers: [], failedMcpServers: 'none' }, { timestamp: undefined }),
        delta({ type: 'hook_success', pendingMcpServers: ['gadget-index'] }),
        { ...delta({ pendingMcpServers: ['gadget-index'] }), type: 'user' },
        { type: 'attachment', uuid: UUID, timestamp: AT },
      ),
    ).toEqual({ problems: [], unreadable: 0 });
  });

  it('counts a record it cannot key', () => {
    expect(read(delta({ pendingMcpServers: ['gadget-index'] }, { uuid: null }))).toEqual({
      problems: [],
      unreadable: 1,
    });
  });
});
