import { test as base, type BrowserContext } from '@playwright/test';
import { connectCloudAgent, type CloudAgent, type CloudAgentClientName } from './cloud-agent';
import { authorizeCloudAgent, type CloudAgentAuthorization } from './cloud-agent-authorization';
import { CLOUD_E2E_ORIGIN, requireCloudE2eAccount, type CloudE2eAccount } from './cloud-e2e-environment';
import { CloudProjectLibrary } from './cloud-projects';
import { signInToRenkuCloud } from './cloud-sign-in';
import { deleteStudioProjects, openStudio } from './cloud-studio-pages';

/** Signing in includes the sandbox's first wake, which builds nothing but restores the account. */
const SIGN_IN_TIMEOUT_MS = 15 * 60_000;
const CLEANUP_TIMEOUT_MS = 10 * 60_000;

type BrowserStorageState = Awaited<ReturnType<BrowserContext['storageState']>>;

/** The test user, signed in once per worker: the browser's front door session and the AI app's tokens. */
export interface SignedInCloudAccount {
  account: CloudE2eAccount;
  storageState: BrowserStorageState;
  agentAuthorization: CloudAgentAuthorization;
}

interface CloudE2eWorkerFixtures {
  signedInAccount: SignedInCloudAccount;
  cloudProjects: CloudProjectLibrary;
}

interface CloudE2eTestFixtures {
  /** Connects an AI app to the front door's /mcp as the test user; every connection closes when the case ends. */
  connectAgent: (clientName?: CloudAgentClientName) => Promise<CloudAgent>;
}

export const test = base.extend<CloudE2eTestFixtures, CloudE2eWorkerFixtures>({
  signedInAccount: [
    async ({ browser }, use) => {
      const account = requireCloudE2eAccount();
      const context = await browser.newContext({ baseURL: CLOUD_E2E_ORIGIN });
      let signedIn: SignedInCloudAccount;
      try {
        const page = await context.newPage();
        await signInToRenkuCloud(page, account);
        const storageState = await context.storageState();
        signedIn = { account, storageState, agentAuthorization: await authorizeCloudAgent(page, account) };
      } finally {
        await context.close();
      }
      await use(signedIn);
    },
    { scope: 'worker', timeout: SIGN_IN_TIMEOUT_MS },
  ],

  cloudProjects: [
    async ({ browser, signedInAccount }, use) => {
      const projects = new CloudProjectLibrary();
      await use(projects);
      if (projects.created.length === 0) {
        return;
      }
      const context = await browser.newContext({ baseURL: CLOUD_E2E_ORIGIN, storageState: signedInAccount.storageState });
      try {
        const page = await context.newPage();
        await openStudio(page, '/');
        await deleteStudioProjects(page, projects.created);
      } finally {
        await context.close();
      }
    },
    { scope: 'worker', timeout: CLEANUP_TIMEOUT_MS },
  ],

  storageState: async ({ signedInAccount }, use) => {
    await use(signedInAccount.storageState);
  },

  connectAgent: async ({ signedInAccount }, use) => {
    const agents: CloudAgent[] = [];
    await use(async (clientName = 'claude-code') => {
      const agent = await connectCloudAgent(signedInAccount.agentAuthorization, clientName);
      agents.push(agent);
      return agent;
    });
    await Promise.all(agents.map((agent) => agent.close()));
  },
});
