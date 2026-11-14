import { describe, expect, it } from 'vitest';
import { renkuAiAppOfMcpClient } from './ai-app.js';

describe('renkuAiAppOfMcpClient', () => {
  it('F1: names Codex from the client name its MCP session gave, and every other client as another app', () => {
    expect(renkuAiAppOfMcpClient('codex-mcp-client')).toBe('codex');
    for (const clientName of ['claude-code', 'Codex', '', undefined]) {
      expect(renkuAiAppOfMcpClient(clientName)).toBe('other');
    }
  });
});
