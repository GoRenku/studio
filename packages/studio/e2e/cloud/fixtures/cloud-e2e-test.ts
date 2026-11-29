import { test as base, type BrowserContext } from '@playwright/test';
import { connectCloudAgent, type CloudAgent, type CloudAgentClientName } from './cloud-agent';
import { issueCloudAgentToken } from './cloud-agent-authorization';
import { CLOUD_E2E_ORIGIN } from './cloud-e2e-environment';
import { CloudProjectLibrary } from './cloud-projects';
import { signInToRenkuCloud } from './cloud-sign-in';
import { deleteStudioProjects, openStudio } from './cloud-studio-pages';

const SIGN_IN_TIMEOUT_MS = 2 * 60_000;
const CLEANUP_TIMEOUT_MS = 5 * 60_000;

type BrowserStorageState = Awaited<ReturnType<BrowserContext['storageState']>>;

/** The suite's person, signed in once per worker: the browser's session with the Worker. */
export interface SignedInCloudAccount {
  storageState: BrowserStorageState;
}

interface CloudE2eWorkerFixtures {
  signedInAccount: SignedInCloudAccount;
  cloudProjects: CloudProjectLibrary;
}

interface CloudE2eTestFixtures {
  /**
   * Connects an AI app to the Worker's /mcp as the suite's person, sending
   * `pluginVersion` as a Renku Cloud plugin does when given; every connection
   * closes when the case ends.
   */
  connectAgent: (clientName?: CloudAgentClientName, pluginVersion?: string) => Promise<CloudAgent>;
}

export const test = base.extend<CloudE2eTestFixtures, CloudE2eWorkerFixtures>({
  signedInAccount: [
    async ({ browser }, use) => {
      await use({ storageState: await signInToRenkuCloud(browser) });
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

  connectAgent: async ({}, use) => {
    const agents: CloudAgent[] = [];
    await use(async (clientName = 'claude-code', pluginVersion) => {
      const agent = await connectCloudAgent(await issueCloudAgentToken(), clientName, pluginVersion);
      agents.push(agent);
      return agent;
    });
    await Promise.all(agents.map((agent) => agent.close()));
  },
});
