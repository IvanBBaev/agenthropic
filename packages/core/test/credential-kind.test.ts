/**
 * The credential kind of a session, read from Claude Code's
 * `api-request-route` records: one of a closed set or null, never the recorded
 * word, the last record that names a kind decides, never thrown.
 */
import { describe, expect, it } from 'vitest';
import { getFixture } from '@agenthropic/test-fixtures';
import { extractCredentialKind, parseSession, REQUEST_ROUTE_RECORD_TYPE } from '../src/index';

const route = (credential?: unknown): Record<string, unknown> => ({
  type: REQUEST_ROUTE_RECORD_TYPE,
  provider: 'anthropic',
  credential,
});

describe('extractCredentialKind', () => {
  it('is null when nothing names a kind', () => {
    expect(extractCredentialKind([])).toBeNull();
    expect(extractCredentialKind([null, 'login', 7, ['login'], { type: 'user' }])).toBeNull();
    expect(extractCredentialKind([{ type: 'user', credential: 'login' }])).toBeNull();
  });

  it('reads a login as a subscription login', () => {
    expect(extractCredentialKind([route('login')])).toBe('subscription_login');
  });

  it('reads the words "api key" in any spelling as an API key', () => {
    for (const word of ['api_key', 'api-key', 'api key', 'apiKey', 'API_KEY']) {
      expect(extractCredentialKind([route(word)]), word).toBe('api_key');
    }
  });

  it('gives null for every other value, and never hands the value on', () => {
    const others = [
      'unrecorded',
      'Login',
      'login ',
      'api__key',
      'my api key',
      'api_key:synthetic-value',
      '',
      undefined,
      null,
      1,
      { kind: 'login' },
    ];
    for (const other of others) {
      expect(extractCredentialKind([route(other)]), JSON.stringify(other)).toBeNull();
    }
  });

  it('lets the last record that names a kind decide', () => {
    expect(extractCredentialKind([route('login'), route('api_key')])).toBe('api_key');
    expect(extractCredentialKind([route('api_key'), route('login')])).toBe('subscription_login');
  });

  it('does not let a later unrecorded route take the kind back', () => {
    expect(extractCredentialKind([route('login'), route('unrecorded')])).toBe('subscription_login');
  });
});

describe('parseSession - credential kind', () => {
  it('reads it from the main transcript', () => {
    expect(parseSession(getFixture('session-records')).credentialKind).toBe('subscription_login');
    expect(parseSession(getFixture('flat-tool-use')).credentialKind).toBeNull();
  });

  it('does not read a subagent transcript', () => {
    const fixture = getFixture('flat-tool-use');
    const files = fixture.files.map((file) =>
      /agent-.*\.jsonl$/.test(file.relativePath)
        ? { ...file, lines: [...file.lines, JSON.stringify(route('login'))] }
        : file,
    );
    expect(parseSession({ files }).credentialKind).toBeNull();
  });
});
