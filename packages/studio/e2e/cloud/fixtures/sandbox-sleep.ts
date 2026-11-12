import type { Page } from '@playwright/test';
import { CLOUD_E2E_ORIGIN, requireOperatorToken, type CloudE2eAccount } from './cloud-e2e-environment';

/** The front door's sandbox phases, as GET /cloud/status reports them. */
export type SandboxPhase = 'asleep' | 'starting' | 'ready' | 'failed';

const accountIds = new Map<string, string>();

/**
 * Puts the test user's sandbox to sleep now through the operator route: the
 * same final save and stop an idle sandbox gets, without waiting 15 minutes.
 */
export async function forceSandboxSleep(account: CloudE2eAccount): Promise<void> {
  const authorization = { Authorization: `Bearer ${requireOperatorToken()}` };
  const accountId = await findAccountId(account.email, authorization);
  const response = await fetch(`${CLOUD_E2E_ORIGIN}/operator/sandboxes/${accountId}/sleep`, { method: 'POST', headers: authorization });
  if (!response.ok) {
    throw new Error(`The operator sleep route answered ${response.status}: ${await response.text()}`);
  }
  const answer = (await response.json()) as { asleep?: unknown };
  if (answer.asleep !== true) {
    throw new Error(`The operator sleep route did not report the sandbox asleep: ${JSON.stringify(answer)}`);
  }
}

/** The sandbox phase the person's browser sees; reading it never wakes the sandbox. */
export async function readSandboxPhase(page: Page): Promise<SandboxPhase> {
  const response = await page.request.get('/cloud/status');
  if (!response.ok()) {
    throw new Error(`GET /cloud/status answered ${response.status()}: ${await response.text()}`);
  }
  return ((await response.json()) as { phase: SandboxPhase }).phase;
}

async function findAccountId(email: string, authorization: Record<string, string>): Promise<string> {
  const known = accountIds.get(email);
  if (known) {
    return known;
  }
  const response = await fetch(`${CLOUD_E2E_ORIGIN}/operator/accounts?email=${encodeURIComponent(email)}`, { headers: authorization });
  if (response.status === 404 && !(await response.clone().text()).includes('FRONT_DOOR_ACCOUNT_UNKNOWN')) {
    throw new Error('The front door has no operator routes: OPERATOR_TOKEN in packages/front-door/.dev.vars must be set and equal RENKU_CLOUD_E2E_OPERATOR_TOKEN.');
  }
  if (!response.ok) {
    throw new Error(`The operator account lookup answered ${response.status}: ${await response.text()}`);
  }
  const { accountId } = (await response.json()) as { accountId: string };
  accountIds.set(email, accountId);
  return accountId;
}
