import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import { ANSWERS_FOLDER } from '../../../src/agent-tools/command-answers.js';
import type { ScenarioProject } from './fixtures.js';
import { runLocalRenku, runLocalRenkuJson, type LocalRenkuResult } from './local-renku.js';

/** One renku command as an agent runs it: its arguments and the text files it reads, at project-relative paths. */
export interface RenkuCommandStep {
  args: string[];
  files?: Record<string, string>;
}

/** Where one project lives: its folder and the storage root around it. */
export interface ProjectLocation {
  storageRoot: string;
  projectFolder: string;
}

/**
 * A copy of a scenario project in its own Renku home, where commands run the
 * local way: the test renku program, run directly in the project folder.
 */
export interface LocalTwin extends ProjectLocation {
  homeDir: string;
  run(steps: readonly RenkuCommandStep[]): Promise<LocalRenkuResult[]>;
}

const PROJECT_DATABASE = path.join('.renku', 'project.sqlite');
const JSON_ID = /"id":"([^"\\]+)"/g;
const ISO_TIME = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})/g;

let twinCount = 0;

/** Copies the project as it is now. Make the twin before the cloud side writes, then run the same steps on both. */
export async function createLocalTwin(project: ScenarioProject): Promise<LocalTwin> {
  const base = path.join(project.root, `local-${++twinCount}`);
  const homeDir = path.join(base, 'home');
  const storageRoot = path.join(base, 'movies');
  const projectFolder = path.join(storageRoot, project.projectName);
  await fs.mkdir(homeDir, { recursive: true });
  await fs.cp(project.projectFolder, projectFolder, { recursive: true });
  await runLocalRenkuJson(homeDir, ['init', storageRoot], base);
  await runLocalRenkuJson(homeDir, ['project', 'open', project.projectName], base);
  return {
    homeDir, storageRoot, projectFolder,
    async run(steps) {
      const results: LocalRenkuResult[] = [];
      for (const step of steps) {
        for (const [relativePath, text] of Object.entries(step.files ?? {})) {
          await fs.mkdir(path.dirname(path.join(projectFolder, relativePath)), { recursive: true });
          await fs.writeFile(path.join(projectFolder, relativePath), text, 'utf8');
        }
        results.push(await runLocalRenku(homeDir, step.args, projectFolder));
      }
      return results;
    },
  };
}

/**
 * Names Renku gives files at random, such as a Previs render's `previs-g66v.mp4`,
 * as they came out on each side; they compare as the same name.
 */
export interface GeneratedNames {
  cloud: string[];
  local: string[];
}

/**
 * Compares two projects: every table's rows and every file, apart from ids
 * that exist on one side only (made by the commands under test), the given
 * generated names, times and the storage root. Returns one line per
 * difference; none means they match.
 */
export async function compareProjects(cloud: ProjectLocation, local: ProjectLocation, generatedNames: GeneratedNames = { cloud: [], local: [] }): Promise<string[]> {
  const cloudTables = readTables(path.join(cloud.projectFolder, PROJECT_DATABASE));
  const localTables = readTables(path.join(local.projectFolder, PROJECT_DATABASE));
  const cloudIds = idValues(cloudTables);
  const localIds = idValues(localTables);
  const normalizeCloud = projectNormalizer(cloud.storageRoot, difference(cloudIds, localIds), generatedNames.cloud);
  const normalizeLocal = projectNormalizer(local.storageRoot, difference(localIds, cloudIds), generatedNames.local);
  return [
    ...compareTables(normalizeTables(cloudTables, normalizeCloud), normalizeTables(localTables, normalizeLocal)),
    ...compareEntries('file', await readFiles(cloud.projectFolder, normalizeCloud), await readFiles(local.projectFolder, normalizeLocal)),
  ];
}

type TableRows = Map<string, Record<string, unknown>[]>;

function readTables(databasePath: string): TableRows {
  const database = new Database(databasePath, { readonly: true, fileMustExist: true });
  try {
    const names = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[];
    return new Map(names.map(({ name }) => [name, database.prepare(`SELECT * FROM "${name}"`).all() as Record<string, unknown>[]]));
  } finally {
    database.close();
  }
}

/** Every row id, and every `"id"` inside a JSON document a row stores, such as a Beat's or a screenplay block's. */
function idValues(tables: TableRows): Set<string> {
  const ids = new Set<string>();
  for (const rows of tables.values()) {
    for (const row of rows) {
      if (typeof row.id === 'string') {
        ids.add(row.id);
      }
      Object.values(row).flatMap(storedJsonIds).forEach((id) => ids.add(id));
    }
  }
  return ids;
}

function storedJsonIds(value: unknown): string[] {
  return typeof value === 'string' ? [...value.matchAll(JSON_ID)].map((match) => match[1]!) : [];
}

function difference(left: Set<string>, right: Set<string>): string[] {
  return [...left].filter((value) => !right.has(value));
}

/** Replaces the storage root, ids made on this side only (keeping their prefix), generated names and ISO times. */
function projectNormalizer(storageRoot: string, newIds: string[], generatedNames: string[]): (text: string) => string {
  const ids = newIds.sort((left, right) => right.length - left.length).map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const idPattern = ids.length > 0 ? new RegExp(ids.join('|'), 'g') : null;
  return (text) => {
    const rooted = text.split(storageRoot).join('<storage-root>');
    const named = idPattern ? rooted.replace(idPattern, (id) => `<new-id:${id.replace(/_[^_]+$/, '')}>`) : rooted;
    const generated = generatedNames.reduce((current, name) => current.split(name).join('<generated-name>'), named);
    return generated.replace(ISO_TIME, '<time>');
  };
}

function normalizeTables(tables: TableRows, normalize: (text: string) => string): Map<string, string[]> {
  return new Map([...tables].map(([name, rows]) => [name, rows.map((row) => normalizeRow(row, normalize)).sort()]));
}

function normalizeRow(row: Record<string, unknown>, normalize: (text: string) => string): string {
  const entries = Object.entries(row).map(([column, value]) => [column, normalizeCell(column, value, normalize)]);
  return JSON.stringify(Object.fromEntries(entries));
}

function normalizeCell(column: string, value: unknown, normalize: (text: string) => string): unknown {
  if (value !== null && column.endsWith('_at')) {
    return '<time>';
  }
  if (Buffer.isBuffer(value)) {
    return `<bytes:${createHash('sha256').update(value).digest('hex')}>`;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  return typeof value === 'string' ? normalize(value) : value;
}

function compareTables(cloud: Map<string, string[]>, local: Map<string, string[]>): string[] {
  const differences: string[] = [];
  for (const name of new Set([...cloud.keys(), ...local.keys()])) {
    if (!cloud.has(name) || !local.has(name)) {
      differences.push(`table ${name}: only in ${cloud.has(name) ? 'cloud' : 'local'}`);
      continue;
    }
    differences.push(...multisetDifference(cloud.get(name)!, local.get(name)!, 'cloud', `table ${name}`));
    differences.push(...multisetDifference(local.get(name)!, cloud.get(name)!, 'local', `table ${name}`));
  }
  return differences;
}

function multisetDifference(left: string[], right: string[], side: string, label: string): string[] {
  const remaining = new Map<string, number>();
  for (const row of right) {
    remaining.set(row, (remaining.get(row) ?? 0) + 1);
  }
  return left.flatMap((row) => {
    const count = remaining.get(row) ?? 0;
    remaining.set(row, count - 1);
    return count > 0 ? [] : [`${label}: only in ${side}: ${row}`];
  });
}

/**
 * Every file in the project except its database and the answers renku_command
 * saved for the agent to download, by normalized path, with a digest of its
 * normalized content.
 */
async function readFiles(projectFolder: string, normalize: (text: string) => string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  const entries = await fs.readdir(projectFolder, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    const absolute = path.join(entry.parentPath, entry.name);
    const relative = path.relative(projectFolder, absolute).split(path.sep).join('/');
    if (!entry.isFile() || relative.startsWith(`${PROJECT_DATABASE.split(path.sep).join('/')}`) || relative.startsWith(`${ANSWERS_FOLDER}/`)) {
      continue;
    }
    files.set(normalize(relative), contentDigest(await fs.readFile(absolute), normalize));
  }
  return files;
}

function contentDigest(bytes: Buffer, normalize: (text: string) => string): string {
  const text = bytes.includes(0) ? null : bytes.toString('utf8');
  const comparable = text !== null && Buffer.from(text, 'utf8').equals(bytes) ? normalize(text) : bytes;
  return createHash('sha256').update(comparable).digest('hex');
}

function compareEntries(label: string, cloud: Map<string, string>, local: Map<string, string>): string[] {
  const differences: string[] = [];
  for (const name of [...new Set([...cloud.keys(), ...local.keys()])].sort()) {
    if (!cloud.has(name) || !local.has(name)) {
      differences.push(`${label} ${name}: only in ${cloud.has(name) ? 'cloud' : 'local'}`);
    } else if (cloud.get(name) !== local.get(name)) {
      differences.push(`${label} ${name}: content differs`);
    }
  }
  return differences;
}
