import { describe, expect, it } from 'vitest';
import { readRenkuAiApp } from './ai-app.js';

describe('readRenkuAiApp', () => {
  it('F1: reads the AI app the sandbox sets per command, and no app when the variable is unset', () => {
    expect(readRenkuAiApp('codex')).toBe('codex');
    expect(readRenkuAiApp('other')).toBe('other');
    expect(readRenkuAiApp(undefined)).toBeNull();
  });

  it('fails clearly for any other value instead of guessing', () => {
    for (const value of ['', 'Codex', 'claude-code', 'codex-mcp-client']) {
      expect(() => readRenkuAiApp(value)).toThrowError(expect.objectContaining({ code: 'CORE_AI_APP_INVALID' }));
    }
  });
});
