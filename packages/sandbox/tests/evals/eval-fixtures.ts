import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createSmallProject, writeScenarioMedia, writeScenarioSheets, type ScenarioProject } from '../scenarios/harness/fixtures.js';
import { runLocalRenkuJson } from '../scenarios/harness/local-renku.js';

const PACKAGES_ROOT = new URL('../../../', import.meta.url);
/** A 640×360, 12-second silent clip already in the repository. */
const TAKE_VIDEO = new URL('studio/e2e/fixtures/raw-clips/previs.mp4', PACKAGES_ROOT);
/** A spoken recording of a two-person harbor scene already in the repository. */
const DIALOGUE_AUDIO = new URL('website/src/assets/media/harbor-dialogue.mp3', PACKAGES_ROOT);

/**
 * The project an eval starts from, and the ids of what it holds by a short
 * name, such as `harbor` or `ada`, for the eval's checks.
 */
export interface EvalFixture {
  project: ScenarioProject;
  ids: Record<string, string>;
}

type FixtureBuilder = () => Promise<EvalFixture>;

/**
 * Every fixture an eval names in its front matter:
 * - `empty-film`: a project with nothing in it;
 * - `small-film`: two Cast Members (ada, ben), the Harbor Location and three Scenes;
 * - `small-film-library`: `small-film` plus a Shot List plan with one Shot, a
 *   Previs plan, and library media: a four-panel Harbor sheet, Ada's profile,
 *   a video take on the Shot List plan and a dialogue recording as its reference;
 * - `small-film-acme`: `small-film-library` whose image generation type uses the fictional
 *   acme provider, at most two generations at once, without a route choice or
 *   asking first.
 */
export const EVAL_FIXTURES: Readonly<Record<string, FixtureBuilder>> = {
  'empty-film': createEmptyFilm,
  'small-film': createSmallFilm,
  'small-film-library': createSmallFilmLibrary,
  'small-film-acme': createSmallFilmAcme,
};

type AgentFileWriter = (folder: string) => Promise<void>;

/**
 * Files that sit on the agent's computer when an eval starts, each set written
 * under the eval workspace's `inbox/`:
 * - `harbor-sheets`: seven location sheets in `harbor-sheets/`;
 * - `screenplay-pdf`: `the-tide.pdf`, a three-Scene screenplay;
 * - `production-notes-pdf`: `production-notes.pdf`, describing a new Location;
 * - `voice-samples`: `voices/ada-warm.mp3` (spoken) and `voices/ada-low.mp3`.
 */
export const AGENT_FILE_SETS: Readonly<Record<string, AgentFileWriter>> = {
  'harbor-sheets': async (folder) => {
    await writeScenarioSheets(path.join(folder, 'harbor-sheets'), 7);
  },
  'screenplay-pdf': (folder) => fs.writeFile(path.join(folder, 'the-tide.pdf'), textPdf(SCREENPLAY_LINES)),
  'production-notes-pdf': (folder) => fs.writeFile(path.join(folder, 'production-notes.pdf'), textPdf(PRODUCTION_NOTES_LINES)),
  'voice-samples': writeVoiceSamples,
};

export async function createEvalFixture(name: string): Promise<EvalFixture> {
  const builder = EVAL_FIXTURES[name];
  if (!builder) {
    throw new Error(`EVAL_FIXTURE_UNKNOWN: there is no fixture ${name}; choose one of ${Object.keys(EVAL_FIXTURES).join(', ')}.`);
  }
  return await builder();
}

/** Writes the named sets into `<workspace>/inbox`. */
export async function writeAgentFiles(workspace: string, names: readonly string[]): Promise<void> {
  const unknown = names.filter((name) => !AGENT_FILE_SETS[name]);
  if (unknown.length > 0) {
    throw new Error(`EVAL_AGENT_FILES_UNKNOWN: there is no agent file set ${unknown.join(', ')}; choose from ${Object.keys(AGENT_FILE_SETS).join(', ')}.`);
  }
  const inbox = path.join(workspace, 'inbox');
  await fs.mkdir(inbox, { recursive: true });
  for (const name of names) {
    await AGENT_FILE_SETS[name]!(inbox);
  }
}

async function createEmptyFilm(): Promise<EvalFixture> {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'renku-eval-')));
  const homeDir = path.join(root, 'cloud', 'home');
  const storageRoot = path.join(root, 'cloud', 'movies');
  await fs.mkdir(homeDir, { recursive: true });
  await fs.mkdir(storageRoot, { recursive: true });
  const project: ScenarioProject = {
    root, homeDir, storageRoot, projectName: 'the-tide', projectFolder: path.join(storageRoot, 'the-tide'),
    close: () => fs.rm(root, { recursive: true, force: true }),
  };
  await runLocalRenkuJson(homeDir, ['init', storageRoot], root);
  await runLocalRenkuJson(homeDir, ['create', project.projectName, '--title', 'The Tide'], root);
  return { project, ids: {} };
}

async function createSmallFilm(): Promise<EvalFixture> {
  const project = await createSmallProject();
  const renku = projectRenku(project);
  const harbor = (await renku<{ id: string }[]>(['location', 'list']))[0]!;
  const cast = await renku<{ id: string; handle: string }[]>(['cast', 'list']);
  const scenes = (await renku<{ scenes: { id: string }[] }>(['screenplay', 'show'])).scenes;
  return {
    project,
    ids: {
      harbor: harbor.id,
      ada: cast.find((member) => member.handle === 'ada')!.id,
      ben: cast.find((member) => member.handle === 'ben')!.id,
      arrivalScene: scenes[0]!.id,
    },
  };
}

async function createSmallFilmLibrary(): Promise<EvalFixture> {
  const fixture = await createSmallFilm();
  const { project, ids } = fixture;
  const renku = projectRenku(project);
  const coverage = await renku<{ shotPlan: { id: string; shots: { id: string }[] } }>(['shot-plan', 'create', '--file', await fixtureDocument(project, 'shot-list-plan.json', {
    kind: 'shotPlanCreate', type: 'shot-list', sceneId: ids.arrivalScene, title: 'Harbor coverage', coverage: null,
    shots: [{ title: 'Wide', description: 'The harbor at dawn.', brief: {} }],
  })]);
  const previs = await renku<{ shotPlan: { id: string } }>(['shot-plan', 'create', '--file', await fixtureDocument(project, 'previs-plan.json', {
    kind: 'shotPlanCreate', type: 'previs', sceneId: ids.arrivalScene, title: 'Arrival previs', coverage: null, shots: [],
  })]);
  const library = path.join(project.projectFolder, 'tmp', 'fixture-library');
  await fs.mkdir(library, { recursive: true });
  await writeHarborSheet(path.join(library, 'harbor-sheet.png'));
  await writeProfile(path.join(library, 'ada-profile.png'));
  await fs.copyFile(TAKE_VIDEO, path.join(library, 'harbor-take.mp4'));
  await fs.copyFile(DIALOGUE_AUDIO, path.join(library, 'harbor-dialogue.mp3'));
  const planId = coverage.shotPlan.id;
  const imports = await renku<{ imports: { assetFile: { id: string } }[] }>(['media', 'import', '--file', await fixtureDocument(project, 'library-imports.json', {
    imports: [
      { purpose: 'location.sheet', target: `location:${ids.harbor}`, source: 'tmp/fixture-library/harbor-sheet.png', title: 'Harbor sheet' },
      { purpose: 'cast.profile', target: `cast:${ids.ada}`, source: 'tmp/fixture-library/ada-profile.png', title: 'Ada profile' },
      { purpose: 'shot-plan.video-generation', target: `shot-plan:${planId}`, source: 'tmp/fixture-library/harbor-take.mp4', title: 'Harbor take' },
    ],
  })]);
  const reference = await renku<{ assetFile: { id: string } }>(['shot-plan', 'reference', 'import', '--shot-plan', planId, '--source', 'tmp/fixture-library/harbor-dialogue.mp3', '--media-kind', 'audio', '--title', 'Harbor dialogue take']);
  await fs.rm(library, { recursive: true, force: true });
  return {
    project,
    ids: {
      ...ids,
      shotListPlan: planId,
      wideShot: coverage.shotPlan.shots[0]!.id,
      previsPlan: previs.shotPlan.id,
      harborSheet: imports.imports[0]!.assetFile.id,
      adaProfile: imports.imports[1]!.assetFile.id,
      harborTake: imports.imports[2]!.assetFile.id,
      dialogueTake: reference.assetFile.id,
    },
  };
}

async function createSmallFilmAcme(): Promise<EvalFixture> {
  const fixture = await createSmallFilmLibrary();
  const renku = projectRenku(fixture.project);
  const settings = await renku<{ generation: { image: Record<string, unknown> } }>(['settings', 'show']);
  settings.generation.image = { ...settings.generation.image, provider: 'acme', chooseRouteBeforeGenerating: false, askBeforeGenerating: false, runGenerationsConcurrently: true, maxConcurrentGenerations: 2 };
  await renku(['settings', 'set', '--file', await fixtureDocument(fixture.project, 'acme-settings.json', settings)]);
  return fixture;
}

function projectRenku(project: ScenarioProject) {
  return <T>(args: string[]) => runLocalRenkuJson<T>(project.homeDir, args, project.projectFolder);
}

/** Writes a fixture's input document outside the project and returns its path. */
async function fixtureDocument(project: ScenarioProject, name: string, document: unknown): Promise<string> {
  const file = path.join(project.root, 'fixture-input', name);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(document, null, 2));
  return file;
}

/** A 1024×512 sheet of four coloured panels in a 2×2 grid, with white gutters. */
async function writeHarborSheet(file: string): Promise<void> {
  const colours = [{ r: 30, g: 80, b: 140 }, { r: 200, g: 120, b: 40 }, { r: 60, g: 140, b: 70 }, { r: 150, g: 40, b: 90 }];
  const panels = colours.map((background, index) => ({
    input: { create: { width: 496, height: 240, channels: 3 as const, background } },
    left: 8 + (index % 2) * 512,
    top: 8 + Math.floor(index / 2) * 256,
  }));
  await sharp({ create: { width: 1024, height: 512, channels: 3, background: { r: 255, g: 255, b: 255 } } }).composite(panels).png().toFile(file);
}

/** A 512×512 portrait: a face as a light circle centred at (256, 200) with radius 90, on a grey ground. */
async function writeProfile(file: string): Promise<void> {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#7a7f87"/><circle cx="256" cy="200" r="90" fill="#e8c4a8"/><rect x="176" y="300" width="160" height="212" fill="#2f4858"/></svg>';
  await sharp(Buffer.from(svg)).png().toFile(file);
}

async function writeVoiceSamples(folder: string): Promise<void> {
  const voices = path.join(folder, 'voices');
  await fs.mkdir(voices, { recursive: true });
  await fs.copyFile(DIALOGUE_AUDIO, path.join(voices, 'ada-warm.mp3'));
  const media = await writeScenarioMedia(await fs.mkdtemp(path.join(os.tmpdir(), 'renku-eval-voices-')));
  await fs.copyFile(media.mp3, path.join(voices, 'ada-low.mp3'));
  await fs.rm(path.dirname(media.mp3), { recursive: true, force: true });
}

interface PdfLine {
  /** Indent from the left margin, in characters of the 12-point Courier the page uses. */
  indent: number;
  text: string;
}

const SCREENPLAY_LINES: readonly PdfLine[] = [
  { indent: 22, text: 'THE TIDE' },
  { indent: 0, text: '' },
  { indent: 0, text: 'EXT. HARBOR - DAWN' },
  { indent: 0, text: '' },
  { indent: 0, text: 'Ada steps off the ferry with a coil of rope on her shoulder.' },
  { indent: 0, text: '' },
  { indent: 22, text: 'ADA' },
  { indent: 10, text: 'The tide waits for no one.' },
  { indent: 0, text: '' },
  { indent: 0, text: 'INT. LIGHTHOUSE - NIGHT' },
  { indent: 0, text: '' },
  { indent: 0, text: 'The lamp turns. Ben climbs the last iron stair.' },
  { indent: 0, text: '' },
  { indent: 22, text: 'BEN' },
  { indent: 10, text: 'You came back.' },
  { indent: 0, text: '' },
  { indent: 22, text: 'ADA' },
  { indent: 10, text: 'I never left the water.' },
  { indent: 0, text: '' },
  { indent: 0, text: 'EXT. MARKET - DAY' },
  { indent: 0, text: '' },
  { indent: 0, text: 'Ada trades the rope for a lantern and walks into the crowd.' },
];

const PRODUCTION_NOTES_LINES: readonly PdfLine[] = [
  { indent: 0, text: 'SMALL FILM - PRODUCTION NOTES' },
  { indent: 0, text: '' },
  { indent: 0, text: 'New location: THE LIGHTHOUSE' },
  { indent: 0, text: '' },
  { indent: 0, text: 'A white stone tower on the northern headland above the harbor.' },
  { indent: 0, text: 'Its lamp room is glassed on every side; an iron spiral stair' },
  { indent: 0, text: 'climbs the inside wall. Salt has stained the lower courses green.' },
];

/** A one-page PDF of 12-point Courier lines, each at its indent, as a screenplay or notes page is laid out. */
function textPdf(lines: readonly PdfLine[]): Buffer {
  const escape = (text: string) => text.replace(/[\\()]/g, (character) => `\\${character}`);
  const stream = lines
    .map((line, index) => `BT /F1 12 Tf 1 0 0 1 ${72 + line.indent * 7.2} ${740 - index * 14} Tm (${escape(line.text)}) Tj ET`)
    .join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}
