import type { StructuredError } from '@gorenku/studio-diagnostics';
import { errorResponse } from '../http/error-response.js';

/** The MCP resource this front door protects: its own /mcp address. */
export function mcpResource(request: Request): string {
  return `${new URL(request.url).origin}/mcp`;
}

/** Protected-resource metadata: tells MCP clients to sign in through AuthKit. */
export async function serveProtectedResourceMetadata(request: Request, env: Env): Promise<Response> {
  return Response.json({
    resource: mcpResource(request),
    authorization_servers: [env.AUTHKIT_DOMAIN],
    bearer_methods_supported: ['header'],
  });
}

/** The 401 an MCP client turns into its normal sign-in flow. */
export function agentSignInChallenge(request: Request, error: StructuredError): Response {
  const metadata = `${new URL(request.url).origin}/.well-known/oauth-protected-resource`;
  return errorResponse(401, error, {
    'WWW-Authenticate': `Bearer error="unauthorized", error_description="${error.message.replaceAll('"', "'")}", resource_metadata="${metadata}"`,
  });
}
