// The launcher's own AI app connection to the Worker's /mcp, signed in as the
// eval person, for the steps the launcher takes in the account itself. It
// goes straight to the Worker, so the eval's records never hold its calls.
import { StructuredError } from '@gorenku/studio-diagnostics';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

/** Connects to `<origin>/mcp` with a fresh agent token on every request; answers `{ tool, commands, close }`. */
export async function connectWorkerAgent({ origin, agentToken }) {
  const client = new Client({ name: 'renku-eval-launcher', version: '1.0.0' });
  const signedFetch = async (url, init = {}) => {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${(await agentToken()).token}`);
    return await fetch(url, { ...init, headers });
  };
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', origin), { fetch: signedFetch }));
  const tool = async (name, args) => {
    const result = await client.callTool({ name, arguments: args });
    if (result.isError) {
      const failure = result.structuredContent?.error ?? {};
      throw new StructuredError({ code: failure.code ?? 'CLOUD_EVAL_TOOL_FAILED', message: `${name} failed: ${failure.message ?? JSON.stringify(result.content)}` });
    }
    return result.structuredContent;
  };
  return {
    tool,
    /** Runs a batch with renku_command; answers each command's parsed JSON, or fails with the first failure's output. */
    async commands(batch) {
      const report = await tool('renku_command', { commands: batch });
      const failed = report.results?.find((result) => result.outcome !== 'succeeded');
      if (report.status !== 'completed' || failed) {
        throw new StructuredError({ code: 'CLOUD_EVAL_CLOUD_COMMAND_FAILED', message: `renku ${(failed?.args ?? []).join(' ')} failed in the cloud: ${(failed?.stderr ?? JSON.stringify(report)).slice(0, 2000)}` });
      }
      return report.results.map((result) => JSON.parse(result.stdout));
    },
    close: () => client.close(),
  };
}
