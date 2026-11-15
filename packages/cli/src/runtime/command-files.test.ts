import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createProjectDataService, initRenkuConfig, type ProjectRelativePath } from '@gorenku/studio-core/server';
import { runRenkuCommand } from '../cli.js';
import type { CommandFiles } from './command-files.js';

let root: string;
let homeDir: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-command-files-'));
  homeDir = path.join(root, 'home');
  await initRenkuConfig(path.join(root, 'movies'), { homeDir });
  await createProjectDataService().createMovieProject({ homeDir, projectName: 'movie', title: 'Harbor' });
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('the files a command reads and writes by path', () => {
  it('reads a command\'s --file document from the files its runtime passes, not from this computer', async () => {
    const documents = new Map([['tmp/operations/cast-operations.json', JSON.stringify({
      operations: [{ op: 'createCastMember', castMember: { id: 'ada', name: 'Ada', role: 'lead', summary: 'A harbor pilot.' } }],
    })]]);
    const read: string[] = [];
    const files: CommandFiles = {
      readBytes: async (file) => {
        read.push(file);
        const text = documents.get(file);
        if (text === undefined) {
          throw new Error(`no ${file}`);
        }
        return new TextEncoder().encode(text);
      },
      writeText: async (file) => file,
      source: (file) => ({ sourceProjectPath: file as ProjectRelativePath }),
    };
    const stdout: string[] = [];
    const stderr: string[] = [];
    const exitCode = await runRenkuCommand(['cast', 'validate', '--project', 'movie', '--file', 'tmp/operations/cast-operations.json', '--json'], {
      homeDir,
      commandFiles: files,
      io: { stdout: { log: (line) => stdout.push(line) }, stderr: { error: (line) => stderr.push(line) } },
    });

    // The document was read from the run's files, so the command validated its contents instead of failing to find it.
    expect(read).toEqual(['tmp/operations/cast-operations.json']);
    expect({ exitCode, stdout }).toEqual({ exitCode: 1, stdout: [] });
    expect(JSON.parse(stderr.join('\n'))).toMatchObject({
      error: { code: 'PROJECT_DATA200' },
      issues: expect.arrayContaining([expect.objectContaining({ location: expect.objectContaining({ filePath: 'tmp/operations/cast-operations.json' }) })]),
    });
  });

  it('I3: imports an FDX from the Project file its runtime names, as an upload to Renku Cloud is', async () => {
    const upload = path.join(root, 'movies', 'movie', 'tmp', 'uploads', 'script.fdx');
    await fs.mkdir(path.dirname(upload), { recursive: true });
    await fs.writeFile(upload, [
      '<?xml version="1.0" encoding="UTF-8" standalone="no" ?>',
      '<FinalDraft DocumentType="Script" Template="No" Version="3"><Content>',
      '<Paragraph Type="Scene Heading"><Text>INT. ROOM - DAY</Text></Paragraph>',
      '<Paragraph Type="Action"><Text>Mara waits by the window.</Text></Paragraph>',
      '</Content></FinalDraft>',
    ].join('\n'));
    const files: CommandFiles = {
      readBytes: async () => {
        throw new Error('An FDX to import is copied by Core, not read as a document.');
      },
      writeText: async (file) => file,
      source: (file) => ({ sourceProjectPath: file as ProjectRelativePath }),
    };
    const stdout: string[] = [];
    const stderr: string[] = [];
    const exitCode = await runRenkuCommand(['screenplay', 'import-fdx', '--project', 'movie', '--file', 'tmp/uploads/script.fdx', '--json'], {
      homeDir,
      commandFiles: files,
      io: { stdout: { log: (line) => stdout.push(line) }, stderr: { error: (line) => stderr.push(line) } },
    });

    expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: [] });
    expect(JSON.parse(stdout.join('\n'))).toMatchObject({ status: 'imported', screenplayImport: { sourceFilename: 'script.fdx' }, counts: { scenes: 1 } });
  });
});
