/** The AI app a Renku Cloud command runs for: Codex, or another app such as Claude Code. */
export type RenkuAiApp = 'codex' | 'other';

/** The name Codex gives itself when it opens an MCP session. */
const CODEX_MCP_CLIENT_NAME = 'codex-mcp-client';

/** The AI app of an MCP session, from the client name it gave when it opened. */
export function renkuAiAppOfMcpClient(clientName: string | undefined): RenkuAiApp {
  return clientName === CODEX_MCP_CLIENT_NAME ? 'codex' : 'other';
}
