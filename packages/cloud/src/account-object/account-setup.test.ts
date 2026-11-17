import {
  linkDefaultModelList,
  readDefaultModelList,
  recordRenkuConfig,
  runWithCoreHost,
  type CoreHost,
} from '@gorenku/studio-core/server';
import { describe, expect, it } from 'vitest';
import { AccountObjectStateStore } from '../account-state/account-object-state-store.js';
import { createAccountObjectCoreHost } from '../core-host/cloud-core-hosts.js';
import { BundledProductFileSource } from '../product-files/bundled-product-file-source.js';
import { createCloudStudioApp } from '../studio/cloud-studio-app.js';
import { readGeneratedProductFiles } from '../testing/generated-product-files.js';
import { NO_SAMPLE_FILM_PLACEMENT } from '../testing/sample-film-placements.js';
import { sqliteDurableStorage } from '../testing/sqlite-durable-storage.js';
import { BUNDLED_DEFAULT_MODEL_LIST, setUpAccount } from './account-setup.js';
import { noStudioConnections } from '../testing/no-studio-connections.js';

const token = { value: 'studio-api-token' };

/** Core composed as a new account's AccountObject composes it, with the generated bundle and any `extraSkillFiles`. */
async function openAccount(extraSkillFiles: Record<string, string> = {}): Promise<{ accountId: string; coreHost: CoreHost }> {
  const generated = await readGeneratedProductFiles();
  const files = { ...generated, skills: { ...generated.skills, ...extraSkillFiles } };
  const coreHost = createAccountObjectCoreHost({
    publicOrigin: 'https://renku.example',
    library: {
      listProjects: async () => ({ storageRoot: '/renku-cloud/acct-a', projects: [] }),
      deleteProject: async (projectName) => ({ projectFolder: `/renku-cloud/acct-a/${projectName}` }),
    },
    accountState: new AccountObjectStateStore({ storage: sqliteDurableStorage(), accountId: 'acct-a', sockets: noStudioConnections }),
    productFiles: new BundledProductFileSource(files),
    sampleFilm: NO_SAMPLE_FILM_PLACEMENT,
  });
  return { accountId: 'acct-a', coreHost };
}

async function studioGet(coreHost: CoreHost, path: string): Promise<{ status: number; body: unknown }> {
  const response = await runWithCoreHost(coreHost, () => createCloudStudioApp(token).request(path, { headers: { 'X-Renku-Studio-Token': token.value } }));
  return { status: response.status, body: await response.json() };
}

describe('the cloud account\'s Renku setup', () => {
  it('J4: links the bundled Default Model List when the account is first used, and Studio\'s default-models route lists it', async () => {
    const account = await openAccount();
    const bundled = JSON.parse((await readGeneratedProductFiles()).skills['skills/media-producer/references/default-models.json']!) as {
      generationTypes: Record<string, { model: string }[]>;
    };
    await expect(studioGet(account.coreHost, '/studio-api/default-models')).resolves.toEqual({ status: 200, body: { resource: { state: 'notLinked' } } });

    await setUpAccount(account);

    const { status, body } = await studioGet(account.coreHost, '/studio-api/default-models');
    const resource = (body as { resource: { state: string; file: string; generationTypes: Record<string, { model: string }[]> } }).resource;
    expect(status).toBe(200);
    expect(resource).toMatchObject({ state: 'linked', file: BUNDLED_DEFAULT_MODEL_LIST });
    expect(resource.generationTypes.image!.length).toBeGreaterThan(0);
    for (const [generationType, entries] of Object.entries(bundled.generationTypes)) {
      expect(resource.generationTypes[generationType]!.map((entry) => entry.model), generationType).toEqual(entries.map((entry) => entry.model));
    }
  });

  it('records the account\'s Renku config, so Studio\'s first-run setup reports a set-up account', async () => {
    const account = await openAccount();
    await expect(studioGet(account.coreHost, '/studio-api/setup')).resolves.toMatchObject({ body: { setup: { status: 'setupRequired' } } });

    await setUpAccount(account);

    await expect(studioGet(account.coreHost, '/studio-api/setup')).resolves.toEqual({
      status: 200,
      body: { setup: { status: 'configured', storageRoot: '/renku-cloud/acct-a' } },
    });
  });

  it('leaves an account that is set up as it is when its object starts again', async () => {
    const generated = await readGeneratedProductFiles();
    const account = await openAccount({
      'skills/media-producer/references/default-models-earlier.json': generated.skills['skills/media-producer/references/default-models.json']!,
    });
    const otherList = 'skill:media-producer/references/default-models-earlier.json';
    await runWithCoreHost(account.coreHost, async () => {
      await recordRenkuConfig('/renku-cloud/an-earlier-name');
      await linkDefaultModelList({ file: otherList });
    });
    await setUpAccount(account);
    await setUpAccount(account);

    await expect(studioGet(account.coreHost, '/studio-api/setup')).resolves.toMatchObject({ body: { setup: { storageRoot: '/renku-cloud/an-earlier-name' } } });
    await expect(runWithCoreHost(account.coreHost, () => readDefaultModelList())).resolves.toMatchObject({ state: 'linked', file: otherList });
  });
});
