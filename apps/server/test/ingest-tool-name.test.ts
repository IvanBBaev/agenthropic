/**
 * The tool-name storage rule (2026-12-23): a name is stored exactly as the
 * transcript wrote it, or not at all - never cut, masked or repaired, because
 * it is the key the tool report groups by.
 */
import { describe, expect, it } from 'vitest';
import { MAX_TOOL_NAME_LENGTH, storedToolName } from '../src/ingest/tool-name';

describe('storedToolName', () => {
  it('stores built-in and MCP names as written', () => {
    for (const name of [
      'Bash',
      'Read',
      'mcp__server-name__tool_name',
      'mcp__a.b__c:d',
      'x'.repeat(MAX_TOOL_NAME_LENGTH),
    ]) {
      expect(storedToolName(name)).toBe(name);
    }
  });

  it('keeps a name that only contains a key prefix (DP-3)', () => {
    expect(storedToolName('mcp__desk_sk-search-docs')).toBe('mcp__desk_sk-search-docs');
  });

  it('refuses a missing, blank, too long or out-of-alphabet name whole', () => {
    for (const name of [
      null,
      '',
      ' ',
      'Bash ',
      'x'.repeat(MAX_TOOL_NAME_LENGTH + 1),
      'two words',
      'line\nbreak',
      'bidi\u202eoverride',
      'zero\u200bwidth',
      'émoji',
      '<script>',
      'a/b',
    ]) {
      expect(storedToolName(name), JSON.stringify(name)).toBeNull();
    }
  });

  it('refuses a name shaped like a credential instead of masking it', () => {
    expect(storedToolName(`sk-ant-${'a'.repeat(30)}`)).toBeNull();
    expect(storedToolName(`ghp_${'A'.repeat(20)}`)).toBeNull();
  });
});
