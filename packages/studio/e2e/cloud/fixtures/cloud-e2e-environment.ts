/** The local front door `wrangler dev` serves; signed links and the recorder link point here too. */
export const CLOUD_E2E_ORIGIN = 'http://localhost:8787';

/** How long a wake may take: the sandbox restores every project of the test account before Studio answers. */
export const SANDBOX_WAKE_TIMEOUT_MS = 5 * 60_000;

/** The WorkOS development test user the suite signs in as, from the developer's shell. */
export interface CloudE2eAccount {
  email: string;
  password: string;
}

export const CLOUD_E2E_SKIP_REASON =
  'Renku Cloud end-to-end cases sign in as a WorkOS development test user. Set RENKU_CLOUD_E2E_EMAIL and RENKU_CLOUD_E2E_PASSWORD in the shell to run them; every case is skipped without them.';

/** The test user, or null when the shell does not name one; the suite is then skipped. */
export function readCloudE2eAccount(): CloudE2eAccount | null {
  const email = process.env.RENKU_CLOUD_E2E_EMAIL?.trim();
  const password = process.env.RENKU_CLOUD_E2E_PASSWORD;
  return email && password ? { email, password } : null;
}

export function requireCloudE2eAccount(): CloudE2eAccount {
  const account = readCloudE2eAccount();
  if (!account) {
    throw new Error(CLOUD_E2E_SKIP_REASON);
  }
  return account;
}

/** The front door's operator token, which forced sleeps need; it must equal OPERATOR_TOKEN in the front door's .dev.vars. */
export function requireOperatorToken(): string {
  const token = process.env.RENKU_CLOUD_E2E_OPERATOR_TOKEN;
  if (!token) {
    throw new Error(
      'RENKU_CLOUD_E2E_OPERATOR_TOKEN is not set. Forced sleeps go through the front door operator route: set it to OPERATOR_TOKEN from packages/front-door/.dev.vars.'
    );
  }
  return token;
}
