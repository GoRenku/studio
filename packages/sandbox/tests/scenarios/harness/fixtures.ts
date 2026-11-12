import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { runLocalRenkuJson } from './local-renku.js';

const PACKAGES_ROOT = new URL('../../../../', import.meta.url);

/**
 * A person's Renku install for one scenario, made with renku commands: a home
 * folder (config, state, current project) and a storage root holding one
 * project, which is the current project.
 */
export interface ScenarioProject {
  /** The scenario's temporary folder; local copies of the project live here too. */
  root: string;
  homeDir: string;
  storageRoot: string;
  projectName: string;
  projectFolder: string;
  close(): Promise<void>;
}

/** Small media files of every kind scenarios send and receive, as absolute paths. */
export interface ScenarioMedia {
  png: string;
  mp4: string;
  mp3: string;
  pdf: string;
  fdx: string;
}

/** A small film: two Cast Members, one Location and three Scenes. */
export async function createSmallProject(): Promise<ScenarioProject> {
  const project = await createProject('small-film', 'Small Film');
  const input = await fixtureInput(project, {
    'cast-operations.json': {
      kind: 'castOperations',
      operations: [
        { operation: 'castMember.add', castMember: { key: 'ada', handle: 'ada', name: 'Ada Quill', role: 'protagonist' } },
        { operation: 'castMember.add', castMember: { key: 'ben', handle: 'ben', name: 'Ben Hale' } },
      ],
    },
    'location-operations.json': {
      kind: 'locationOperations',
      operations: [{ operation: 'location.add', location: { key: 'harbor', handle: 'harbor', name: 'Harbor', description: { overview: 'A stone harbor at dawn.' } } }],
    },
    'screenplay-operations.json': {
      operations: [
        sceneAdd('arrival', 'EXT. HARBOR - DAWN', 'Ada steps off the ferry.'),
        sceneAdd('market', 'EXT. MARKET - DAY', 'Ben sells rope to anyone who asks.'),
        sceneAdd('tower', 'INT. TOWER - NIGHT', 'The lamp turns over the water.'),
      ],
    },
  });
  await renku(project, ['cast', 'apply', '--file', input['cast-operations.json']!]);
  await renku(project, ['location', 'apply', '--file', input['location-operations.json']!]);
  await renku(project, ['screenplay', 'apply', '--file', input['screenplay-operations.json']!]);
  return project;
}

/** A feature film: 200 Scenes imported from a generated FDX, for the size cases. */
export async function createFeatureProject(): Promise<ScenarioProject> {
  const project = await createProject('feature-film', 'Feature Film');
  const fdx = path.join(project.root, 'fixture-input', 'feature-film.fdx');
  await fs.mkdir(path.dirname(fdx), { recursive: true });
  await fs.writeFile(fdx, featureScreenplayFdx(200));
  await renku(project, ['screenplay', 'import-fdx', '--file', fdx]);
  return project;
}

/** A Final Draft screenplay with numbered Scenes, each with action and one line of dialogue. */
export function featureScreenplayFdx(sceneCount: number): string {
  const places = ['HARBOR', 'MARKET', 'TOWER', 'CHAPEL', 'DOCKS'];
  const times = ['DAWN', 'DAY', 'DUSK', 'NIGHT'];
  const paragraphs = Array.from({ length: sceneCount }, (_, index) => {
    const number = index + 1;
    const place = places[number % places.length]!;
    return [
      `    <Paragraph Type="Scene Heading" Number="${number}"><Text>${number % 2 ? 'EXT.' : 'INT.'} ${place} - ${times[number % times.length]}</Text></Paragraph>`,
      `    <Paragraph Type="Action"><Text>Scene ${number}. The tide turns at the ${place.toLowerCase()}.</Text></Paragraph>`,
      `    <Paragraph Type="Character"><Text>${number % 3 ? 'ADA' : 'BEN'}</Text></Paragraph>`,
      `    <Paragraph Type="Dialogue"><Text>Line ${number}: we keep going.</Text></Paragraph>`,
    ].join('\n');
  });
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="no" ?>',
    '<FinalDraft DocumentType="Script" Template="No" Version="3">',
    '  <Content>',
    ...paragraphs,
    '  </Content>',
    '</FinalDraft>',
    '',
  ].join('\n');
}

/**
 * Writes one small file of each kind into `folder`. The MP4 and FDX are the
 * repository's existing test files; the PNG, MP3 and PDF are generated.
 */
export async function writeScenarioMedia(folder: string): Promise<ScenarioMedia> {
  await fs.mkdir(folder, { recursive: true });
  const media: ScenarioMedia = {
    png: path.join(folder, 'still.png'),
    mp4: path.join(folder, 'clip.mp4'),
    mp3: path.join(folder, 'line.mp3'),
    pdf: path.join(folder, 'notes.pdf'),
    fdx: path.join(folder, 'script.fdx'),
  };
  await fs.writeFile(media.png, gradientPng(16));
  await fs.copyFile(new URL('studio/e2e/fixtures/raw-clips/previs.mp4', PACKAGES_ROOT), media.mp4);
  await fs.writeFile(media.mp3, silentMp3(20));
  await fs.writeFile(media.pdf, onePagePdf('Small Film production notes'));
  await fs.copyFile(new URL('core/src/server/screenplay/fdx/fixtures/representative.fdx', PACKAGES_ROOT), media.fdx);
  return media;
}

/** Writes `count` different small PNG sheets into `folder`, named sheet-1.png and on, and returns their paths. */
export async function writeScenarioSheets(folder: string, count: number): Promise<string[]> {
  await fs.mkdir(folder, { recursive: true });
  const sheets = Array.from({ length: count }, (_, index) => path.join(folder, `sheet-${index + 1}.png`));
  for (const [index, sheet] of sheets.entries()) {
    await fs.writeFile(sheet, gradientPng(16 + index));
  }
  return sheets;
}

async function createProject(projectName: string, title: string): Promise<ScenarioProject> {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'renku-scenario-')));
  const homeDir = path.join(root, 'cloud', 'home');
  const storageRoot = path.join(root, 'cloud', 'movies');
  await fs.mkdir(homeDir, { recursive: true });
  await fs.mkdir(storageRoot, { recursive: true });
  const project: ScenarioProject = {
    root, homeDir, storageRoot, projectName,
    projectFolder: path.join(storageRoot, projectName),
    close: () => fs.rm(root, { recursive: true, force: true }),
  };
  await runLocalRenkuJson(homeDir, ['init', storageRoot], root);
  await runLocalRenkuJson(homeDir, ['create', projectName, '--title', title], root);
  return project;
}

/** Writes the fixture's input documents outside the project, so the project holds only what renku made. */
async function fixtureInput(project: ScenarioProject, documents: Record<string, unknown>): Promise<Record<string, string>> {
  const folder = path.join(project.root, 'fixture-input');
  await fs.mkdir(folder, { recursive: true });
  const paths: Record<string, string> = {};
  for (const [name, document] of Object.entries(documents)) {
    paths[name] = path.join(folder, name);
    await fs.writeFile(paths[name], JSON.stringify(document, null, 2));
  }
  return paths;
}

async function renku(project: ScenarioProject, args: string[]): Promise<void> {
  await runLocalRenkuJson(project.homeDir, args, project.projectFolder);
}

function sceneAdd(key: string, heading: string, action: string): Record<string, unknown> {
  return {
    operation: 'scene.add',
    scene: { key, heading, blocks: [{ key: `${key}-action`, type: 'action', text: action }] },
    structureEntryKey: `${key}-entry`,
    placement: { at: 'end' },
  };
}

function gradientPng(size: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Array.from({ length: size }, (_, y) => Buffer.concat([
    Buffer.from([0]),
    Buffer.from(Array.from({ length: size }, (_, x) => [x * 16, y * 16, 128]).flat()),
  ]));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(Buffer.concat(rows))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, checksum]);
}

/** Silent MPEG-1 Layer III frames: 128 kbit/s, 44.1 kHz, mono, 417 bytes each. */
function silentMp3(frames: number): Buffer {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0xc4]);
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}

function onePagePdf(text: string): Buffer {
  const stream = `BT /F1 18 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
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
