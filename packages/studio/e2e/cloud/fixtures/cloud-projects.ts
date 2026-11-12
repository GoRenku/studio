import type { CloudAgent } from './cloud-agent';
import { finalDraftScreenplay, previsStaging, stillPng, type FinalDraftScene } from './cloud-fixture-files';

/** A project the suite made in the test account through the agent tools. */
export interface CloudProject {
  projectName: string;
  title: string;
}

export interface ScreenplayScene {
  id: string;
  heading: string;
}

/** An imported file as `media import --json` reports it. */
export interface ImportedAssetFile {
  id: string;
  title: string | null;
  projectRelativePath: string;
}

/**
 * The projects one worker made, named per run so cases never share one.
 * They are deleted when the worker ends, so the test account's sandbox does
 * not restore every earlier run's projects on each wake.
 */
export class CloudProjectLibrary {
  readonly created: string[] = [];
  private readonly runStamp = Date.now().toString(36);

  /** Creates an empty project with `renku create`, which also makes it the current project. */
  async create(agent: CloudAgent, caseId: string): Promise<CloudProject> {
    const projectName = `cloud-e2e-${caseId.toLowerCase()}-${this.runStamp}-${this.created.length + 1}`;
    const title = `Cloud E2E ${caseId} ${this.runStamp}`;
    await agent.runCommands([{ args: ['create', projectName, '--title', title, '--json'] }]);
    this.created.push(projectName);
    return { projectName, title };
  }
}

/** Imports a Final Draft screenplay into the current project and returns its Scenes. */
export async function importScreenplay(agent: CloudAgent, scenes: readonly FinalDraftScene[]): Promise<ScreenplayScene[]> {
  const source = 'tmp/uploads/screenplay.fdx';
  await agent.renkuJson(['screenplay', 'import-fdx', '--file', source], { [source]: finalDraftScreenplay(scenes) });
  return await readScenes(agent);
}

export async function readScenes(agent: CloudAgent): Promise<ScreenplayScene[]> {
  return (await agent.renkuJson<{ scenes: ScreenplayScene[] }>(['screenplay', 'show'])).scenes;
}

/** Adds the Harbor Location to the current project and returns its id. */
export async function addHarborLocation(agent: CloudAgent): Promise<string> {
  const operations = 'tmp/operations/location-operations.json';
  await agent.renkuJson(['location', 'apply', '--file', operations], {
    [operations]: JSON.stringify({
      kind: 'locationOperations',
      operations: [{ operation: 'location.add', location: { key: 'harbor', handle: 'harbor', name: 'Harbor', description: { overview: 'A stone harbor at dawn.' } } }],
    }),
  });
  return onlyId(await agent.renkuJson<{ id: string }[]>(['location', 'list']), 'Location');
}

/** Adds Ada Quill to the current project's cast and returns her id. */
export async function addAdaCastMember(agent: CloudAgent): Promise<string> {
  const operations = 'tmp/operations/cast-operations.json';
  await agent.renkuJson(['cast', 'apply', '--file', operations], {
    [operations]: JSON.stringify({
      kind: 'castOperations',
      operations: [{ operation: 'castMember.add', castMember: { key: 'ada', handle: 'ada', name: 'Ada Quill', role: 'protagonist' } }],
    }),
  });
  return onlyId(await agent.renkuJson<{ id: string }[]>(['cast', 'list']), 'Cast Member');
}

/** Sends a still from the AI app's computer and imports it for a purpose and target, as the skills do. */
export async function importStill(agent: CloudAgent, input: { fileName: string; purpose: string; target: string; title: string }): Promise<ImportedAssetFile> {
  const [source] = await agent.uploadFiles([{ fileName: input.fileName, bytes: stillPng() }]);
  const report = await agent.renkuJson<{ assetFile: ImportedAssetFile }>(['media', 'import', '--purpose', input.purpose, '--target', input.target, '--source', source!, '--title', input.title]);
  return report.assetFile;
}

/**
 * A Previs Shot Plan on the current project's first Scene with a saved
 * one-camera staging, written the way the agent writes one, ready to record.
 */
export async function createStagedPrevisPlan(agent: CloudAgent, sceneId: string): Promise<string> {
  const plan = 'tmp/operations/staged-plan.json';
  const staging = 'tmp/operations/staging.json';
  const { shotPlan } = await agent.renkuJson<{ shotPlan: { id: string } }>(['shot-plan', 'create', '--file', plan], {
    [plan]: JSON.stringify({ kind: 'shotPlanCreate', type: 'previs', sceneId, title: 'Room hold', coverage: null, shots: [] }),
  });
  await agent.renkuJson(['shot-plan', 'staging', 'write', '--shot-plan', shotPlan.id, '--expected-version', 'new', '--file', staging], {
    [staging]: JSON.stringify(previsStaging()),
  });
  return shotPlan.id;
}

function onlyId(rows: readonly { id: string }[], kind: string): string {
  if (rows.length !== 1) {
    throw new Error(`Expected the new project to hold one ${kind}, found ${rows.length}.`);
  }
  return rows[0]!.id;
}
