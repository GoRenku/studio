import { CLOUD_E2E_ORIGIN, CLOUD_E2E_PERSON, requireOperatorToken } from './cloud-e2e-environment';

/** The Worker's MCP resource, which agent tokens are issued for. */
export const CLOUD_MCP_URL = new URL('/mcp', CLOUD_E2E_ORIGIN);

/**
 * An agent token for the suite's person, from the Worker's development
 * sign-in (the operator route the local end-to-end check uses; no WorkOS):
 * a bearer token for this Worker's /mcp, as an AI app holds one after it
 * signs in. It lasts an hour, so each connection asks for its own.
 */
export async function issueCloudAgentToken(): Promise<string> {
  const issued = await fetch(`${CLOUD_E2E_ORIGIN}/operator/agent-tokens`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${requireOperatorToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(CLOUD_E2E_PERSON),
  });
  if (!issued.ok) {
    throw new Error(`The Worker's development sign-in gave no agent token: ${issued.status} ${await issued.text()}`);
  }
  return ((await issued.json()) as { token: string }).token;
}
