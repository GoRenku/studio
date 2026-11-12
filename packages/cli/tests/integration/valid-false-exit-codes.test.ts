import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { runRenkuCli } from '../../src/cli.js';

// A command whose answer is `valid: false` must exit 1, so an agent's batch
// (and any script) stops on it. Each family gets a representative invalid
// input that reaches its own validation.

const PROJECT = 'invalid-inputs';

interface InvalidInput {
  family: string;
  args: (documentPath: (name: string) => string) => string[];
  documents?: Record<string, unknown>;
  code: string;
}

const INVALID_INPUTS: InvalidInput[] = [
  {
    family: 'cast',
    args: (file) => ['cast', 'validate', '--file', file('cast.json')],
    documents: { 'cast.json': { kind: 'castOperations', operations: [{ operation: 'castMember.add', castMember: { key: 'nameless', handle: 'nameless' } }] } },
    code: 'PROJECT_DATA200',
  },
  { family: 'cast design', args: (file) => ['cast', 'design', 'validate', '--file', file('empty.json')], code: 'PROJECT_DATA200' },
  { family: 'cast arc', args: (file) => ['cast', 'arc', 'validate', '--file', file('empty.json')], code: 'CHARACTER_ARC_INVALID' },
  {
    family: 'location',
    args: (file) => ['location', 'validate', '--file', file('location.json')],
    documents: { 'location.json': { kind: 'locationOperations', operations: [{ operation: 'location.add', location: { key: 'nowhere' } }] } },
    code: 'PROJECT_DATA200',
  },
  {
    family: 'prop',
    args: (file) => ['prop', 'validate', '--file', file('prop.json')],
    documents: { 'prop.json': { kind: 'propOperations', operations: [{ operation: 'prop.add', prop: { key: 'nothing' } }] } },
    code: 'PROJECT_DATA200',
  },
  { family: 'production-design', args: (file) => ['production-design', 'location', 'validate', '--file', file('empty.json')], code: 'PROJECT_DATA200' },
  {
    family: 'screenplay',
    args: (file) => ['screenplay', 'apply', '--dry-run', '--file', file('screenplay.json')],
    documents: { 'screenplay.json': { operations: [{ operation: 'scene.add', scene: { key: 'headless' } }] } },
    code: 'SCREENPLAY_INVALID_CONTENT',
  },
  { family: 'screenplay beats', args: (file) => ['screenplay', 'beats', 'validate', '--file', file('empty.json')], code: 'SCENE_BEATS_INVALID' },
  { family: 'shot-plan', args: (file) => ['shot-plan', 'validate', '--file', file('empty.json')], code: 'CORE_SHOT_PLAN_INVALID' },
  { family: 'lookbook', args: (file) => ['lookbook', 'validate', '--file', file('empty.json')], code: 'CORE_LOOKBOOK_TARGET_KIND_INVALID' },
  { family: 'settings', args: (file) => ['settings', 'set', '--file', file('empty.json')], code: 'PROJECT_SETTINGS002' },
  { family: 'settings casting', args: (file) => ['settings', 'casting', 'set', '--file', file('empty.json')], code: 'CASTING_DOCUMENT_INVALID' },
  {
    family: 'generation',
    // Review documents are named by their project-relative path.
    args: () => ['generation', 'validate', '--file', 'tmp/operations/media-generation/request.json'],
    documents: { 'operations/media-generation/request.json': {} },
    code: 'CORE_MEDIA_GENERATION_REVIEW_INVALID',
  },
  { family: 'generation models', args: (file) => ['generation', 'models', 'import', '--file', file('empty.json'), '--if-revision', 'absent'], code: 'CORE_MEDIA_MODEL_LIBRARY_INVALID' },
  { family: 'project', args: () => ['project', 'select', PROJECT, '--selection', '{"type":"scene","id":"scene_missing"}'], code: 'CLI177' },
  { family: 'director', args: () => ['director', 'context', '--selection', '{"type":"nothing"}'], code: 'CLI031' },
];

describe('valid: false answers exit 1', () => {
  let homeDir: string;
  let temporaryFolder: string;

  beforeAll(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-valid-false-'));
    const storageRoot = path.join(homeDir, 'movies');
    temporaryFolder = path.join(storageRoot, PROJECT, 'tmp');
    for (const args of [['init', storageRoot], ['create', PROJECT, '--title', 'Invalid Inputs'], ['project', 'open', PROJECT]]) {
      expect(await runRenkuCli(args, { homeDir, io: captureIo([], []) })).toBe(0);
    }
    const documents: Record<string, unknown> = Object.assign({ 'empty.json': {} }, ...INVALID_INPUTS.map((input) => input.documents ?? {}));
    for (const [name, document] of Object.entries(documents)) {
      await fs.mkdir(path.dirname(path.join(temporaryFolder, name)), { recursive: true });
      await fs.writeFile(path.join(temporaryFolder, name), JSON.stringify(document));
    }
  });

  it.each(INVALID_INPUTS.map((input) => [input.family, input] as const))('%s', async (_family, input) => {
    const stdout: string[] = [];
    const stderr: string[] = [];
    const args = [...input.args((name) => path.join(temporaryFolder, name)), '--json'];

    expect(await runRenkuCli(args, { homeDir, io: captureIo(stdout, stderr) })).toBe(1);
    expect(stdout).toEqual([]);
    expect(JSON.parse(stderr.join('\n'))).toMatchObject({ valid: false, error: { code: input.code } });
  });
});

function captureIo(stdout: string[], stderr: string[]) {
  return {
    stdout: {
      log(message: string) {
        stdout.push(message);
      },
    },
    stderr: {
      error(message: string) {
        stderr.push(message);
      },
    },
  };
}
