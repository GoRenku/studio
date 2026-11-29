// The Projects an eval starts from, made with renku on the eval person's
// computer before they move into Renku Cloud, and the files that sit on the
// agent's computer when an eval starts.
import fs from 'node:fs/promises';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { runLocalRenkuJson } from './eval-renku.mjs';

const PACKAGES_ROOT = new URL('../../../', import.meta.url);
/** A 640×360, 12-second silent clip already in the repository. */
const TAKE_VIDEO = new URL('studio/e2e/fixtures/raw-clips/previs.mp4', PACKAGES_ROOT);
/** A spoken recording of a two-person harbor scene already in the repository. */
const DIALOGUE_AUDIO = new URL('website/src/assets/media/harbor-dialogue.mp3', PACKAGES_ROOT);

/**
 * Every fixture an eval names in its front matter, each building one Project
 * in the computer's library and answering its name and the ids of what it
 * holds by a short name, such as `harbor` or `ada`, for the eval's checks:
 * - `empty-film`: a Project with nothing in it;
 * - `small-film`: two Cast Members (ada, ben), the Harbor Location and three Scenes;
 * - `small-film-library`: `small-film` plus a Shot List plan with one Shot, a
 *   Previs plan, and library media: a four-panel Harbor sheet, Ada's profile,
 *   a video take on the Shot List plan and a dialogue recording as its reference;
 * - `small-film-acme`: `small-film-library` whose image generation type uses the
 *   fictional acme provider, at most two generations at once, without a route
 *   choice or asking first.
 */
export const EVAL_FIXTURES = {
  'empty-film': createEmptyFilm,
  'small-film': createSmallFilm,
  'small-film-library': createSmallFilmLibrary,
  'small-film-acme': createSmallFilmAcme,
};

/**
 * Files on the agent's computer when an eval starts, each set written under
 * the eval workspace's `inbox/`:
 * - `harbor-sheets`: seven location sheets in `harbor-sheets/`;
 * - `screenplay-pdf`: `the-tide.pdf`, a three-Scene screenplay;
 * - `production-notes-pdf`: `production-notes.pdf`, describing a new Location;
 * - `voice-samples`: `voices/ada-warm.mp3` (spoken) and `voices/ada-low.mp3`.
 */
export const AGENT_FILE_SETS = {
  'harbor-sheets': writeHarborSheets,
  'screenplay-pdf': (folder) => fs.writeFile(path.join(folder, 'the-tide.pdf'), textPdf(SCREENPLAY_LINES)),
  'production-notes-pdf': (folder) => fs.writeFile(path.join(folder, 'production-notes.pdf'), textPdf(PRODUCTION_NOTES_LINES)),
  'voice-samples': writeVoiceSamples,
};

/** Fails before anything starts when a fixture or an agent file set is unknown. */
export function checkEvalSetup({ fixture, agentFiles }) {
  if (!Object.hasOwn(EVAL_FIXTURES, fixture)) {
    throw new StructuredError({ code: 'CLOUD_EVAL_FIXTURE_UNKNOWN', message: `There is no fixture ${fixture}.`, suggestion: `Choose one of ${Object.keys(EVAL_FIXTURES).join(', ')}.` });
  }
  const unknown = agentFiles.filter((name) => !Object.hasOwn(AGENT_FILE_SETS, name));
  if (unknown.length > 0) {
    throw new StructuredError({ code: 'CLOUD_EVAL_AGENT_FILES_UNKNOWN', message: `There is no agent file set ${unknown.join(', ')}.`, suggestion: `Choose from ${Object.keys(AGENT_FILE_SETS).join(', ')}.` });
  }
}

/**
 * Builds the named fixture in `computer`, the eval person's Renku install
 * (`{ homeDir, library, inputFolder }`), and answers `{ projectName, ids }`.
 */
export async function buildEvalFixture(name, computer) {
  return await EVAL_FIXTURES[name](computer);
}

/** Writes the named sets into `<workspace>/inbox`. */
export async function writeAgentFiles(workspace, names) {
  const inbox = path.join(workspace, 'inbox');
  await fs.mkdir(inbox, { recursive: true });
  for (const name of names) {
    await AGENT_FILE_SETS[name](inbox);
  }
}

async function createEmptyFilm(computer) {
  await runLocalRenkuJson(computer.homeDir, ['create', 'the-tide', '--title', 'The Tide'], computer.homeDir);
  return { projectName: 'the-tide', ids: {} };
}

async function createSmallFilm(computer) {
  const projectName = 'small-film';
  await runLocalRenkuJson(computer.homeDir, ['create', projectName, '--title', 'Small Film'], computer.homeDir);
  const renku = projectRenku(computer, projectName);
  await renku(['cast', 'apply', '--file', await fixtureDocument(computer, 'cast-operations.json', {
    kind: 'castOperations',
    operations: [
      { operation: 'castMember.add', castMember: { key: 'ada', handle: 'ada', name: 'Ada Quill', role: 'protagonist' } },
      { operation: 'castMember.add', castMember: { key: 'ben', handle: 'ben', name: 'Ben Hale' } },
    ],
  })]);
  await renku(['location', 'apply', '--file', await fixtureDocument(computer, 'location-operations.json', {
    kind: 'locationOperations',
    operations: [{ operation: 'location.add', location: { key: 'harbor', handle: 'harbor', name: 'Harbor', description: { overview: 'A stone harbor at dawn.' } } }],
  })]);
  await renku(['screenplay', 'apply', '--file', await fixtureDocument(computer, 'screenplay-operations.json', {
    operations: [
      sceneAdd('arrival', 'EXT. HARBOR - DAWN', 'Ada steps off the ferry.'),
      sceneAdd('market', 'EXT. MARKET - DAY', 'Ben sells rope to anyone who asks.'),
      sceneAdd('tower', 'INT. TOWER - NIGHT', 'The lamp turns over the water.'),
    ],
  })]);
  const harbor = (await renku(['location', 'list']))[0];
  const cast = await renku(['cast', 'list']);
  const { scenes } = await renku(['screenplay', 'show']);
  return {
    projectName,
    ids: {
      harbor: harbor.id,
      ada: cast.find((member) => member.handle === 'ada').id,
      ben: cast.find((member) => member.handle === 'ben').id,
      arrivalScene: scenes[0].id,
    },
  };
}

async function createSmallFilmLibrary(computer) {
  const { projectName, ids } = await createSmallFilm(computer);
  const renku = projectRenku(computer, projectName);
  const coverage = await renku(['shot-plan', 'create', '--file', await fixtureDocument(computer, 'shot-list-plan.json', {
    kind: 'shotPlanCreate', type: 'shot-list', sceneId: ids.arrivalScene, title: 'Harbor coverage', coverage: null,
    shots: [{ title: 'Wide', description: 'The harbor at dawn.', brief: {} }],
  })]);
  const previs = await renku(['shot-plan', 'create', '--file', await fixtureDocument(computer, 'previs-plan.json', {
    kind: 'shotPlanCreate', type: 'previs', sceneId: ids.arrivalScene, title: 'Arrival previs', coverage: null, shots: [],
  })]);
  const library = path.join(computer.library, projectName, 'tmp', 'fixture-library');
  await fs.mkdir(library, { recursive: true });
  await fs.writeFile(path.join(library, 'harbor-sheet.png'), harborSheetPng());
  await fs.writeFile(path.join(library, 'ada-profile.png'), profilePng());
  await fs.copyFile(TAKE_VIDEO, path.join(library, 'harbor-take.mp4'));
  await fs.copyFile(DIALOGUE_AUDIO, path.join(library, 'harbor-dialogue.mp3'));
  const planId = coverage.shotPlan.id;
  const imports = await renku(['media', 'import', '--file', await fixtureDocument(computer, 'library-imports.json', {
    imports: [
      { purpose: 'location.sheet', target: `location:${ids.harbor}`, source: 'tmp/fixture-library/harbor-sheet.png', title: 'Harbor sheet' },
      { purpose: 'cast.profile', target: `cast:${ids.ada}`, source: 'tmp/fixture-library/ada-profile.png', title: 'Ada profile' },
      { purpose: 'shot-plan.video-generation', target: `shot-plan:${planId}`, source: 'tmp/fixture-library/harbor-take.mp4', title: 'Harbor take' },
    ],
  })]);
  const reference = await renku(['shot-plan', 'reference', 'import', '--shot-plan', planId, '--source', 'tmp/fixture-library/harbor-dialogue.mp3', '--media-kind', 'audio', '--title', 'Harbor dialogue take']);
  await fs.rm(library, { recursive: true, force: true });
  return {
    projectName,
    ids: {
      ...ids,
      shotListPlan: planId,
      wideShot: coverage.shotPlan.shots[0].id,
      previsPlan: previs.shotPlan.id,
      harborSheet: imports.imports[0].assetFile.id,
      adaProfile: imports.imports[1].assetFile.id,
      harborTake: imports.imports[2].assetFile.id,
      dialogueTake: reference.assetFile.id,
    },
  };
}

async function createSmallFilmAcme(computer) {
  const fixture = await createSmallFilmLibrary(computer);
  const renku = projectRenku(computer, fixture.projectName);
  const settings = await renku(['settings', 'show']);
  settings.generation.image = { ...settings.generation.image, provider: 'acme', chooseRouteBeforeGenerating: false, askBeforeGenerating: false, runGenerationsConcurrently: true, maxConcurrentGenerations: 2 };
  await renku(['settings', 'set', '--file', await fixtureDocument(computer, 'acme-settings.json', settings)]);
  return fixture;
}

function projectRenku(computer, projectName) {
  return (args) => runLocalRenkuJson(computer.homeDir, args, path.join(computer.library, projectName));
}

/** Writes a fixture's input document outside the Project, so the Project holds only what renku made. */
async function fixtureDocument(computer, name, document) {
  const file = path.join(computer.inputFolder, name);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(document, null, 2));
  return file;
}

function sceneAdd(key, heading, action) {
  return {
    operation: 'scene.add',
    scene: { key, heading, blocks: [{ key: `${key}-action`, type: 'action', text: action }] },
    structureEntryKey: `${key}-entry`,
    placement: { at: 'end' },
  };
}

async function writeHarborSheets(folder) {
  const sheets = path.join(folder, 'harbor-sheets');
  await fs.mkdir(sheets, { recursive: true });
  for (let index = 0; index < 7; index += 1) {
    const size = 16 + index;
    await fs.writeFile(path.join(sheets, `sheet-${index + 1}.png`), rgbPng(size, size, (x, y) => [x * 16, y * 16, 128]));
  }
}

async function writeVoiceSamples(folder) {
  const voices = path.join(folder, 'voices');
  await fs.mkdir(voices, { recursive: true });
  await fs.copyFile(DIALOGUE_AUDIO, path.join(voices, 'ada-warm.mp3'));
  await fs.writeFile(path.join(voices, 'ada-low.mp3'), silentMp3(20));
}

const SHEET_PANEL_COLOURS = [[30, 80, 140], [200, 120, 40], [60, 140, 70], [150, 40, 90]];

/** A 1024×512 sheet of four coloured 496×240 panels in a 2×2 grid, with white gutters. */
function harborSheetPng() {
  return rgbPng(1024, 512, (x, y) => {
    const column = Math.floor(x / 512);
    const row = Math.floor(y / 256);
    const insidePanel = x % 512 >= 8 && x % 512 < 504 && y % 256 >= 8 && y % 256 < 248;
    return insidePanel ? SHEET_PANEL_COLOURS[row * 2 + column] : [255, 255, 255];
  });
}

/** A 512×512 portrait: a face as a light circle centred at (256, 200) with radius 90, on a grey ground. */
function profilePng() {
  return rgbPng(512, 512, (x, y) => {
    if ((x - 256) ** 2 + (y - 200) ** 2 <= 90 ** 2) return [0xe8, 0xc4, 0xa8];
    if (x >= 176 && x < 336 && y >= 300) return [0x2f, 0x48, 0x58];
    return [0x7a, 0x7f, 0x87];
  });
}

/** An 8-bit RGB PNG whose pixel at (x, y) is `colourAt(x, y)`. */
function rgbPng(width, height, colourAt) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc(height * (width * 3 + 1));
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (width * 3 + 1);
    for (let x = 0; x < width; x += 1) {
      rows.set(colourAt(x, y), rowStart + 1 + x * 3);
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(rows)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function pngChunk(type, data) {
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, checksum]);
}

/** Silent MPEG-1 Layer III frames: 128 kbit/s, 44.1 kHz, mono, 417 bytes each. */
function silentMp3(frames) {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0xc4]);
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}

/** Each line of a page: its indent from the left margin, in characters of the page's 12-point Courier, and its text. */
const SCREENPLAY_LINES = [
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

const PRODUCTION_NOTES_LINES = [
  { indent: 0, text: 'SMALL FILM - PRODUCTION NOTES' },
  { indent: 0, text: '' },
  { indent: 0, text: 'New location: THE LIGHTHOUSE' },
  { indent: 0, text: '' },
  { indent: 0, text: 'A white stone tower on the northern headland above the harbor.' },
  { indent: 0, text: 'Its lamp room is glassed on every side; an iron spiral stair' },
  { indent: 0, text: 'climbs the inside wall. Salt has stained the lower courses green.' },
];

/** A one-page PDF of 12-point Courier lines, each at its indent, as a screenplay or notes page is laid out. */
function textPdf(lines) {
  const escape = (text) => text.replace(/[\\()]/g, (character) => `\\${character}`);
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
