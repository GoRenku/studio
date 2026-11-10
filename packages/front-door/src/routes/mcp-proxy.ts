import type { RenkuSandbox } from '../sandbox-object/renku-sandbox.js';

/** Agent traffic to the sandbox's MCP web connection. */
export async function proxyMcp(request: Request, sandbox: DurableObjectStub<RenkuSandbox>): Promise<Response> {
  return await sandbox.forward('mcp', request);
}
