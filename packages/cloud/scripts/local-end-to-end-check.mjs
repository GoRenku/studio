// Runs Core's migrations in Durable Object SQLite first: a Project database at the oldest schema a
// cloud Project can have (made with Drizzle Kit from Core's migrations up to the one that creates
// project_store_schema) is brought to the bundled schema by a ProjectObject's own start, in
// Wrangler's local runtime (scripts/durable-migration-check-worker.ts); a newer migration then
// applies, and one Durable Object SQLite refuses fails, named.
// Then runs Renku Cloud once in Wrangler's local runtime (workerd, with local Durable Objects, R2 and
// static assets) and walks Studio through it: sign in, an account set up on first use (setup done,
// the bundled Default Model List linked), no routes for a computer, an empty library, create a
// Project, read its shell, Studio's current focus from a tab on its Movie Studio and from the
// Project Library, change its information, list the library, write a supporting file through Core
// and read it back through stored-object delivery (whole, 304, byte range). Then an AI app over /mcp
// with a development agent token from the operator route: renku_guide, renku_command (create a
// Project, info show, cast list, all run in-process in the objects), a small image sent with
// renku_upload and imported with renku_command media import, and renku_download of it. Then Codex
// over /mcp with the panels: the panel tools listed with the agent tools, the image chooser opened
// in the Project's object, its page and an image read (the image as a media link served from R2),
// the person's choice and the agent's consume. Then the sample film, published into the check's
// local R2 by scripts/publish-sample-film.mjs from a small fixture release, is opened through
// Studio and read through the agent, its files naming the shared release blobs; a small fixture
// Project goes up with `renku cloud upload` (the CLI on this computer, signed in with an agent
// token) and comes back into another library with `renku cloud download`, its files
// byte-identical and its rows equal; the downloads page hands it over as one archive; and the
// history page lists the Projects (local workerd has no point-in-time restore, so rewinding is
// left to the unit tests and to Cloudflare). Then every Project is deleted.
// Every value is fictional and the state lives in a temporary folder; nothing reaches Cloudflare.
// Prints each step's time. Local timings say nothing about Cloudflare's network.
// Usage: pnpm --filter @gorenku/studio-cloud test:end-to-end (its pre-script builds the bundle's inputs).
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { createLocalCoreHost, createProjectDataService, installProcessCoreHost } from '@gorenku/studio-core/server';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { experimental_readRawConfig, unstable_dev } from 'wrangler';
import bundledMigrations from '../generated/project-migrations.js';
import { drizzleKitCommand, readCoreMigrations } from './core-migrations.ts';
import { refusedMigrationStatements, splitAtOldestCloudDatabase } from './durable-sqlite-rules.ts';
import { startFakeWorkosApi } from '../tests/fake-workos-api.mjs';
import { exportProjectDatabase } from './project-database-export.mjs';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stateFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'renku-cloud-end-to-end-'));
const operatorToken = randomBytes(24).toString('hex');
const person = { workosUserId: 'user_end_to_end', email: 'director@example.test' };
const project = { projectName: 'the-glass-harbor', title: 'The Glass Harbor' };
const notes = '# Harbor notes\n\nThe lighthouse keeper never sleeps.\n';
const agentProject = { projectName: 'the-tide-mill', title: 'The Tide Mill' };
// Two 1 x 1 PNGs.
const cover = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const still = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const sampleVersion = '0.9.0';
const sampleNotes = '# Urban\n\nA cannon founder who sold his craft to the Sultan.\n';
const movedProject = { projectName: 'the-salt-road', title: 'The Salt Road' };
const movedFiles = {
  'cast/caravan-master.md': '# The caravan master\n',
  'cast/caravan-master-copy.md': '# The caravan master\n',
  'locations/oasis/still.png': cover,
  'locations/oasis/notes/water.md': 'The well runs dry at noon.\n',
};
const cliPath = fileURLToPath(import.meta.resolve('@gorenku/studio-cli'));
installProcessCoreHost(createLocalCoreHost());

/** A free port on this computer for the Worker, so links it signs name its own address. */
async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** A Renku home on this computer whose Project Library is `library`. */
function makeHome(name) {
  const home = path.join(stateFolder, name);
  const library = path.join(home, 'library');
  fs.mkdirSync(path.join(home, '.config', 'renku'), { recursive: true });
  fs.mkdirSync(library, { recursive: true });
  fs.writeFileSync(path.join(home, '.config', 'renku', 'config.yaml'), `version: 0.1.0\nstorageRoot: ${library}\n`);
  return { home, library };
}

function writeFiles(folder, files) {
  for (const [relative, contents] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, relative)), { recursive: true });
    fs.writeFileSync(path.join(folder, relative), contents);
  }
}

/** The folders and files of a Project folder by path, files by SHA-256, apart from .renku/ and tmp/. */
function folderTree(folder) {
  const tree = {};
  const walk = (absolute, relative) => {
    for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
      const projectPath = relative ? `${relative}/${entry.name}` : entry.name;
      if (!relative && (entry.name === '.renku' || entry.name === 'tmp')) continue;
      if (entry.isDirectory()) {
        tree[projectPath] = 'folder';
        walk(path.join(absolute, entry.name), projectPath);
      } else {
        tree[projectPath] = createHash('sha256').update(fs.readFileSync(path.join(absolute, entry.name))).digest('hex');
      }
    }
  };
  walk(folder, '');
  return tree;
}

/** Every table's rows in rowid order. */
function databaseRows(projectFolder) {
  const database = new Database(path.join(projectFolder, '.renku', 'project.sqlite'), { readonly: true, fileMustExist: true });
  try {
    const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name").all();
    return Object.fromEntries(tables.map(({ name }) => [name, database.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).raw(true).all()]));
  } finally {
    database.close();
  }
}

/** Runs the renku program as a person runs it, with `home` as its home folder; answers its exit code and JSON. */
async function renku(home, args) {
  return await new Promise((resolve, reject) => {
    const environment = { ...process.env, HOME: home };
    delete environment.XDG_CONFIG_HOME;
    delete environment.XDG_STATE_HOME;
    const child = spawn(process.execPath, [cliPath, ...args], { env: environment, stdio: ['ignore', 'pipe', 'pipe'] });
    const output = { stdout: [], stderr: [] };
    child.stdout.on('data', (chunk) => output.stdout.push(chunk));
    child.stderr.on('data', (chunk) => output.stderr.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      const stdout = Buffer.concat(output.stdout).toString('utf8');
      const stderr = Buffer.concat(output.stderr).toString('utf8');
      let json;
      try {
        json = JSON.parse(stdout || stderr);
      } catch {
        json = undefined;
      }
      resolve({ code, stdout, stderr, json });
    });
  });
}

// The Worker's own address, which the links it signs name, so the CLI on this computer reaches it.
const port = await freePort();
const origin = `http://127.0.0.1:${port}`;
// A stand-in WorkOS API where the person is a member of the Renku Cloud organization.
const workosApiKey = randomBytes(16).toString('hex');
const workos = await startFakeWorkosApi({ apiKey: workosApiKey, organizationId: 'org_end_to_end', members: [person.workosUserId], keepProcessAlive: false });
// Fictional secrets instead of .dev.vars, and no Wrangler usage metrics.
const envFile = path.join(stateFolder, 'end-to-end.env');
fs.writeFileSync(envFile, [
  `PUBLIC_ORIGIN=${origin}`,
  `SESSION_SIGNING_KEY=${randomBytes(32).toString('hex')}`,
  `OPERATOR_TOKEN=${operatorToken}`,
  `WORKOS_API_ORIGIN=${workos.origin}`,
  'WORKOS_ORGANIZATION_ID=org_end_to_end',
  `WORKOS_API_KEY=${workosApiKey}`,
  'R2_ACCESS_KEY_ID=end-to-end-unused',
  'R2_SECRET_ACCESS_KEY=end-to-end-unused',
].join('\n'));
process.env.WRANGLER_SEND_METRICS = 'false';
// Wrangler resolves the module aliases of wrangler.jsonc from the working directory.
process.chdir(packageRoot);

const timings = [];
let cookie = '';
let studioToken = '';

function fail(message, details) {
  throw new Error(`CLOUD_END_TO_END_FAILED ${message}${details === undefined ? '' : `: ${JSON.stringify(details).slice(0, 2000)}`}`);
}

function expect(condition, message, details) {
  if (!condition) fail(message, details);
}

/** Checks `ready` every 50 ms for up to 5 s, then fails with `message`. */
async function waitUntil(ready, message) {
  const started = performance.now();
  while (!(await ready())) {
    if (performance.now() - started > 5_000) fail(message);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function step(label, run) {
  const started = performance.now();
  const result = await run();
  const ms = performance.now() - started;
  timings.push({ label, ms });
  console.log(`${label.padEnd(58)} ${ms.toFixed(1).padStart(8)} ms`);
  return result;
}

/**
 * A Project database at the oldest schema a cloud Project can have: Core's migrations up to the one
 * that creates project_store_schema, applied with Drizzle Kit as Core's local lifecycle applies
 * them, exported as the Project template is.
 */
function oldestCloudProjectDatabase() {
  const core = readCoreMigrations();
  const { history } = splitAtOldestCloudDatabase(core.migrations);
  const folder = path.join(stateFolder, 'oldest-cloud-database');
  fs.mkdirSync(path.join(folder, 'drizzle', 'meta'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'drizzle', 'meta', '_journal.json'), JSON.stringify({ ...core.journal, entries: core.journal.entries.slice(0, history.length) }));
  for (const migration of history) fs.writeFileSync(path.join(folder, 'drizzle', `${migration.tag}.sql`), migration.sql);
  const databasePath = path.join(folder, 'project.sqlite');
  const config = path.join(folder, 'drizzle.config.json');
  fs.writeFileSync(config, JSON.stringify({ dialect: 'sqlite', out: path.join(folder, 'drizzle'), dbCredentials: { url: databasePath } }));
  execFileSync(process.execPath, [drizzleKitCommand(), 'migrate', '--config', config], { cwd: folder, stdio: 'pipe' });
  return exportProjectDatabase(databasePath);
}

/** The migration check Worker's configuration: the Worker's own compatibility, aliases and defines, one SQLite class and a bucket. */
function migrationCheckConfig() {
  const { rawConfig } = experimental_readRawConfig({ config: path.join(packageRoot, 'wrangler.jsonc') });
  const file = path.join(stateFolder, 'migration-check.wrangler.json');
  fs.writeFileSync(file, JSON.stringify({
    name: 'renku-migration-check',
    main: path.join(packageRoot, 'scripts', 'durable-migration-check-worker.ts'),
    compatibility_date: rawConfig.compatibility_date,
    compatibility_flags: rawConfig.compatibility_flags,
    alias: Object.fromEntries(Object.entries(rawConfig.alias).map(([name, target]) => [name, path.resolve(packageRoot, target)])),
    define: rawConfig.define,
    durable_objects: { bindings: [{ name: 'MIGRATION_CHECK', class_name: 'MigrationCheckObject' }] },
    migrations: [{ tag: 'v1', new_sqlite_classes: ['MigrationCheckObject'] }],
    r2_buckets: [{ binding: 'RENKU_BUCKET', bucket_name: 'renku-migration-check' }],
  }));
  return file;
}

/** The bundled migrations with one more, newer than every database: its tag and the bundle. */
function withNewerMigration(name, sql, schemaGeneration = bundledMigrations.schemaGeneration) {
  const last = bundledMigrations.journal.entries.at(-1);
  const idx = last.idx + 1;
  const tag = `${String(idx).padStart(4, '0')}_${name}`;
  return {
    tag,
    sql,
    migrations: {
      journal: { entries: [...bundledMigrations.journal.entries, { idx, when: last.when + 1_000, tag, breakpoints: true }] },
      migrations: { ...bundledMigrations.migrations, [`m${String(idx).padStart(4, '0')}`]: sql },
      schemaGeneration,
    },
  };
}

const migrationCheck = await unstable_dev(path.join(packageRoot, 'scripts', 'durable-migration-check-worker.ts'), {
  config: migrationCheckConfig(),
  local: true,
  ip: '127.0.0.1',
  port: await freePort(),
  persistTo: path.join(stateFolder, 'migration-check-state'),
  logLevel: 'warn',
  experimental: { disableExperimentalWarning: true },
});
try {
  const oldestDatabase = oldestCloudProjectDatabase();
  const migrate = async (migrations) => await (await migrationCheck.fetch('/', { method: 'POST', body: JSON.stringify({ database: oldestDatabase, migrations }) })).json();

  await step('migrations: the bundle brings the oldest cloud database to its schema (Durable Object)', async () => {
    const answer = await migrate(bundledMigrations);
    expect(answer.migrated && answer.generation === bundledMigrations.schemaGeneration, 'the bundled migrations did not bring the oldest cloud database to the bundled schema', answer);
    console.log(`  ${answer.applied} bundled migrations newer than the oldest cloud database applied`);
  });

  await step('migrations: a newer one applies; one the object refuses fails, named', async () => {
    const accepted = withNewerMigration('migration_check_note', `CREATE TABLE migration_check_note (id TEXT PRIMARY KEY);\n--> statement-breakpoint\nUPDATE project_store_schema SET generation = ${bundledMigrations.schemaGeneration + 1} WHERE singleton_id = 1;`, bundledMigrations.schemaGeneration + 1);
    const applied = await migrate(accepted.migrations);
    expect(applied.migrated && applied.generation === bundledMigrations.schemaGeneration + 1, 'a newer migration did not apply in Durable Object SQLite', applied);
    // Six terms are past Durable Object SQLite's compound-SELECT limit; only running the migration tells.
    const terms = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => `SELECT '${id}'`).join(' UNION ALL ');
    const refused = withNewerMigration('migration_check_terms', `CREATE TABLE migration_check_term (id TEXT PRIMARY KEY);\n--> statement-breakpoint\nINSERT INTO migration_check_term (id) ${terms};`);
    expect(refusedMigrationStatements([refused]).length === 0, 'the generator\'s rules already refuse the compound SELECT');
    const failed = await migrate(refused.migrations);
    expect(!failed.migrated && failed.error.code === 'PROJECT_DATA042' && failed.error.message.includes(`migration ${refused.tag} failed`) && failed.error.message.includes('compound SELECT'), 'a migration Durable Object SQLite refuses did not fail, named', failed);
  });
} finally {
  await migrationCheck.stop();
}

// The sample film release, made the way the release is (a Project in a tar.gz), published into the
// local R2 this check's Worker uses, before the Worker starts.
await step('publish a fixture sample film into the local R2 (Core install, Wrangler)', async () => {
  const fixture = makeHome('sample-fixture');
  await createProjectDataService().createMovieProject({ homeDir: fixture.home, projectName: 'sample-project', title: 'Basilica' });
  writeFiles(path.join(fixture.library, 'sample-project'), { 'cast/urban.md': sampleNotes });
  const archive = path.join(stateFolder, `sample-project-${sampleVersion}.tar.gz`);
  execFileSync('tar', ['-czf', archive, '-C', fixture.library, 'sample-project'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
  execFileSync(process.execPath, [
    path.join(packageRoot, 'scripts', 'publish-sample-film.mjs'),
    '--local', '--persist-to', path.join(stateFolder, 'state'), '--work-folder', path.join(stateFolder, 'sample-publish'),
    '--archive', archive, '--version', sampleVersion,
  ], { cwd: packageRoot, stdio: 'pipe' });
});

const worker = await unstable_dev(path.join(packageRoot, 'src/index.ts'), {
  config: path.join(packageRoot, 'wrangler.jsonc'),
  local: true,
  ip: '127.0.0.1',
  port,
  persistTo: path.join(stateFolder, 'state'),
  envFiles: [envFile],
  logLevel: 'warn',
  experimental: { disableExperimentalWarning: true },
});

async function call(pathAndQuery, init = {}) {
  const headers = { ...(cookie ? { Cookie: cookie } : {}), ...(studioToken && init.method && init.method !== 'GET' ? { 'X-Renku-Studio-Token': studioToken } : {}), ...init.headers };
  const response = await worker.fetch(pathAndQuery, { ...init, headers, redirect: 'manual' });
  const bytes = Buffer.from(await response.arrayBuffer());
  const text = bytes.toString('utf8');
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: response.status, headers: response.headers, bytes, text, json };
}

function sendJson(method, body) {
  return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

try {
  await step('unsigned visitor goes to sign-in (cold Worker)', async () => {
    const page = await call('/', { headers: { 'Sec-Fetch-Mode': 'navigate' } });
    expect(page.status === 302 && page.headers.get('Location') === '/cloud/sign-in', 'an unsigned visitor was not sent to sign-in', page.status);
    const deepLink = await call('/projects/the-glass-harbor/movie-studio', { headers: { 'Sec-Fetch-Mode': 'navigate' } });
    expect(deepLink.status === 302 && deepLink.headers.get('Location') === '/cloud/sign-in', 'an unsigned visitor of a Studio path was not sent to sign-in', deepLink.status);
    const api = await call('/studio-api/projects');
    expect(api.status === 401 && api.json?.error?.code === 'FRONT_DOOR_SIGN_IN_REQUIRED', 'an unsigned Studio API call was not refused', api.json);
  });

  await step('sign in (operator browser session)', async () => {
    const session = await call('/operator/browser-sessions', { ...sendJson('POST', person), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${operatorToken}` } });
    expect(session.status === 200, 'the operator session was refused', session.json);
    cookie = session.headers.get('Set-Cookie').split(';')[0];
  });

  await step('Studio web app with the cloud bootstrap', async () => {
    const page = await call('/', { headers: { 'Sec-Fetch-Mode': 'navigate' } });
    expect(page.status === 200 && page.text.includes('window.__RENKU_STUDIO_BOOTSTRAP__') && page.text.includes('"edition":"cloud"'), 'the Studio page has no cloud bootstrap', page.text.slice(0, 400));
    const deepLink = await call('/projects/the-glass-harbor/movie-studio', { headers: { 'Sec-Fetch-Mode': 'navigate' } });
    expect(deepLink.status === 200 && deepLink.text.includes('__RENKU_STUDIO_BOOTSTRAP__'), 'a Studio path did not fall back to the app', deepLink.status);
    // The Codex panel pages sit among the static assets for the Project objects only.
    const panelPage = await call('/codex-panels/image-edit-target-chooser.html', { headers: { 'Sec-Fetch-Mode': 'navigate' } });
    expect(panelPage.status === 404, 'a panel page was served to a browser', panelPage.status);
  });

  await step('Studio bootstrap token (AccountObject, cold)', async () => {
    const bootstrap = await call('/studio-api/bootstrap', { headers: { 'X-Renku-Studio-Bootstrap': '1' } });
    expect(bootstrap.status === 200 && bootstrap.json.edition === 'cloud' && bootstrap.json.studioApiToken, 'no Studio API token', bootstrap.json);
    studioToken = bootstrap.json.studioApiToken;
  });

  await step('the account is set up on first use', async () => {
    const setup = await call('/studio-api/setup', { headers: { 'X-Renku-Studio-Token': studioToken } });
    expect(setup.status === 200 && setup.json.setup.status === 'configured' && /^\/renku-cloud\/[0-9a-f-]{36}$/.test(setup.json.setup.storageRoot), 'the account is not set up', setup.json);
  });

  await step('default models list the bundled Default Model List', async () => {
    const models = await call('/studio-api/default-models', { headers: { 'X-Renku-Studio-Token': studioToken } });
    const resource = models.json?.resource;
    expect(models.status === 200 && resource?.state === 'linked' && resource.file === 'skill:media-producer/references/default-models.json', 'the bundled list is not linked', models.json);
    expect(Object.values(resource.generationTypes).some((entries) => entries.length > 0), 'the bundled list has no models', resource.generationTypes);
  });

  await step('routes for a computer are not served', async () => {
    for (const [method, path] of [
      ['POST', '/studio-api/setup'],
      ['GET', '/studio-api/studio/update'],
      ['POST', '/studio-api/studio/update'],
      ['POST', '/studio-api/studio/shutdown'],
      ['GET', '/studio-api/provider-credentials'],
      ['PATCH', '/studio-api/provider-credentials'],
      ['GET', '/studio-api/telemetry'],
      ['PUT', '/studio-api/telemetry'],
      ['POST', '/studio-api/studio/events/project-resources-changed'],
      ['POST', '/studio-api/studio/events/generation-previews'],
    ]) {
      const answer = await call(path, { method, headers: { 'X-Renku-Studio-Token': studioToken } });
      expect(answer.status === 404, `${method} ${path} is served`, answer.status);
    }
  });

  await step('library is empty', async () => {
    const library = await call('/studio-api/projects');
    expect(library.status === 200 && library.json.library.projects.length === 0, 'the library is not empty', library.json);
  });

  await step('create a Project (AccountObject + new ProjectObject)', async () => {
    const created = await call('/studio-api/projects', sendJson('POST', project));
    expect(created.status === 201 && created.json.report.projectName === project.projectName, 'the Project was not created', created.json);
    const again = await call('/studio-api/projects', sendJson('POST', project));
    expect(again.status === 400 && again.json.error.code === 'PROJECT_DATA024', 'a second Project with the same name was not refused', again.json);
    const invalid = await call('/studio-api/projects', sendJson('POST', { projectName: 'Not Kebab', title: 'X' }));
    expect(invalid.status === 400 && invalid.json.error.code === 'PROJECT_DATA025', 'an invalid Project name was not refused', invalid.json);
  });

  const projectRef = await step('read the Project shell (ProjectObject)', async () => {
    const shell = await call(`/studio-api/projects/${project.projectName}`);
    expect(shell.status === 200 && shell.json.project.project.title === project.title, 'the shell does not show the Project', shell.json);
    return { name: shell.json.project.project.projectName, id: shell.json.project.project.id, storageRoot: shell.json.project.storageRoot };
  });

  await step('read the Project shell again (warm)', async () => {
    const shell = await call(`/studio-api/projects/${project.projectName}`);
    expect(shell.status === 200, 'the warm shell read failed', shell.json);
  });

  // A Studio tab's connection, through the front door to the AccountObject, as the browser opens it.
  const tab = await step('a Studio tab connects (AccountObject WebSocket)', async () => {
    const query = new URLSearchParams({ token: studioToken, browserSessionId: 'studio_browser_end_to_end' });
    const socket = new WebSocket(`${origin.replace('http', 'ws')}/studio-api/studio/connection?${query}`, { headers: { Cookie: cookie, Origin: origin } });
    const messages = [];
    socket.addEventListener('message', (event) => messages.push(event.data === 'pong' ? 'pong' : JSON.parse(event.data)));
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('close', (event) => reject(new Error(`The Studio connection closed with ${event.code} ${event.reason}`)), { once: true });
    });
    socket.send(JSON.stringify({ type: 'studio.connection.open', engaged: true, presence: { focus: { screen: 'projectLibrary' }, engagement: 'focused' } }));
    await waitUntil(() => messages.length > 0, 'the connection sent no catch-up');
    expect(messages[0].type === 'studio.connection.events' && messages[0].resetCursor === true, 'the catch-up does not start from the end of the log', messages[0]);
    socket.send('ping');
    await waitUntil(() => messages.includes('pong'), 'the connection did not answer a ping');
    return { socket, messages };
  });
  const reportTab = async (focus) => {
    tab.socket.send(JSON.stringify({
      type: 'studio.connection.presence',
      engaged: true,
      presence: { ...(focus.screen === 'movieStudio' ? { projectRef } : {}), focus, engagement: 'focused' },
    }));
    await waitUntil(async () => {
      const current = await call('/studio-api/studio/events/current');
      return focus.screen === 'movieStudio' ? current.json?.project?.id === projectRef.id : current.json?.project === null;
    }, 'the tab\'s focus was not recorded');
  };

  await step('current focus: a tab on Movie Studio (ProjectObject)', async () => {
    await reportTab({ screen: 'movieStudio', selection: { type: 'storyArc' } });
    const current = await call('/studio-api/studio/events/current');
    expect(current.status === 200, 'studio/events/current failed', current.json);
    expect(current.json.studio.running === true && current.json.project?.name === project.projectName && current.json.project.id === projectRef.id, 'the current focus does not describe the Project', current.json);
    expect(current.json.selection?.type === 'storyArc' && current.json.context !== null && current.json.warnings.length === 0, 'the current focus has no context, or warnings', current.json);
  });

  await step('current focus: a tab on the library (AccountObject)', async () => {
    await reportTab({ screen: 'projectLibrary' });
    const current = await call('/studio-api/studio/events/current');
    expect(current.status === 200 && current.json.studio.running === true && current.json.project === null, 'the current focus still names a Project', current.json);
  });

  await step('an event is pushed to the connected tab (AccountObject)', async () => {
    const before = tab.messages.length;
    const shown = await call('/studio-api/studio/events/generation-previews/shown', sendJson('POST', {
      browserSessionId: 'studio_browser_end_to_end', projectRef, requestEventIds: ['studio_event_end_to_end'],
    }));
    expect(shown.status === 200, 'the event was not written', shown.json);
    await waitUntil(() => tab.messages.slice(before).some((message) => message.events?.some((event) => event.type === 'studio.generationPreviewsShown')), 'the event was not pushed to the tab');
    tab.socket.close();
  });

  await step('change the Project information', async () => {
    const patched = await call(`/studio-api/projects/${project.projectName}/information`, sendJson('PATCH', { title: 'The Glass Harbor at Night', logline: 'A lighthouse keeper guards a city of glass.' }));
    expect(patched.status === 200 && patched.json.resource.title === 'The Glass Harbor at Night', 'the information was not changed', patched.json);
  });

  await step('library shows the updated summary', async () => {
    const library = await call('/studio-api/projects');
    const listed = library.json?.library?.projects ?? [];
    expect(listed.length === 1 && listed[0].title === 'The Glass Harbor at Night' && listed[0].logline === 'A lighthouse keeper guards a city of glass.', 'the library summary is not current', listed);
  });

  const material = await step('upload a supporting file (Core writes it to R2)', async () => {
    const uploaded = await call(`/studio-api/projects/${project.projectName}/supporting-files?fileName=harbor-notes.md`, { method: 'POST', body: notes });
    expect(uploaded.status === 201 && uploaded.json.status === 'imported', 'the supporting file was not imported', uploaded.json);
    return uploaded.json.material;
  });

  const sha256 = createHash('sha256').update(notes).digest('hex');
  const contentPath = `/studio-api/projects/${project.projectName}/supporting-files/${material.id}/content`;

  await step('read it back through stored-object delivery', async () => {
    const content = await call(contentPath);
    expect(content.status === 200 && content.text === notes, 'the supporting file did not come back', { status: content.status, text: content.text });
    expect(content.headers.get('ETag') === `"${sha256}"` && !content.headers.has('Renku-Stored-Object'), 'the delivery headers are wrong', Object.fromEntries(content.headers));
    const asset = await call(`/studio-api/projects/${project.projectName}/asset-files/${material.id}`);
    expect(asset.status === 200 && asset.text === notes, 'the asset file route did not deliver the file', asset.status);
  });

  await step('304 when the browser holds this version', async () => {
    const cached = await call(contentPath, { headers: { 'If-None-Match': `"${sha256}"` } });
    expect(cached.status === 304 && cached.bytes.length === 0, 'no 304 for a held version', cached.status);
  });

  await step('byte range', async () => {
    const partial = await call(contentPath, { headers: { Range: 'bytes=2-13' } });
    expect(partial.status === 206 && partial.text === notes.slice(2, 14) && partial.headers.get('Content-Range') === `bytes 2-13/${Buffer.byteLength(notes)}`, 'the range was not served', { status: partial.status, text: partial.text });
  });

  const { token: agentToken } = await step('development agent token (operator)', async () => {
    const issued = await call('/operator/agent-tokens', { ...sendJson('POST', person), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${operatorToken}` } });
    expect(issued.status === 200 && issued.json.token, 'no agent token', issued.json);
    return issued.json;
  });

  // The MCP client speaks to the Worker through Wrangler's local runtime.
  const agentFetch = async (url, init) => {
    const target = new URL(String(url));
    return await worker.fetch(`${target.pathname}${target.search}`, init);
  };
  const agent = new Client({ name: 'claude-code', version: '1.0.0' });
  const mcpUrl = new URL('http://renku-cloud.local/mcp');
  await step('MCP initialize (/mcp, session saved in the AccountObject)', async () => {
    await agent.connect(new StreamableHTTPClientTransport(mcpUrl, { fetch: agentFetch, requestInit: { headers: { Authorization: `Bearer ${agentToken}` } } }));
  });

  const tool = async (name, args) => {
    const result = await agent.callTool({ name, arguments: args });
    expect(!result.isError, `${name} failed`, result.structuredContent ?? result.content);
    return result.structuredContent;
  };
  const commands = async (batch) => {
    const answer = await tool('renku_command', { commands: batch });
    expect(answer.status === 'completed', 'the batch did not complete', answer);
    for (const result of answer.results) expect(result.outcome === 'succeeded', `${result.args.join(' ')} failed`, result.stderr);
    return answer.results.map((result) => JSON.parse(result.stdout));
  };

  await step('renku_guide lists the bundled skills', async () => {
    const guide = await tool('renku_guide', {});
    expect(guide.skills.some((skill) => skill.name === 'media-producer'), 'no media-producer skill', guide.skills.map((skill) => skill.name));
  });

  await step('renku_command: create a Project (AccountObject + new ProjectObject)', async () => {
    const [created] = await commands([{ args: ['create', agentProject.projectName, '--title', agentProject.title, '--json'] }]);
    expect(created.projectName === agentProject.projectName, 'the Project was not created', created);
  });

  await step('renku_command: info show, cast list (ProjectObject, warm)', async () => {
    const [info, cast] = await commands([{ args: ['info', 'show', '--json'] }, { args: ['cast', 'list', '--json'] }]);
    expect(info.project.title === agentProject.title && Array.isArray(cast) && cast.length === 0, 'the Project answers are wrong', { info, cast });
  });

  const [upload, stillUpload] = await step('renku_upload: upload links for two small images', async () => {
    const answer = await tool('renku_upload', { uploads: [{ fileName: 'cover.png', size: cover.length }, { fileName: 'still.png', size: still.length }] });
    expect(answer.uploads[0].path === 'tmp/uploads/cover.png' && answer.uploads.every((link) => link.status === 'waiting' && link.uploadUrl), 'no upload links', answer);
    return answer.uploads;
  });

  await step('send the images to their upload links (front door hashes them into R2)', async () => {
    for (const [link, bytes] of [[upload, cover], [stillUpload, still]]) {
      const target = new URL(link.uploadUrl);
      const sent = await call(target.pathname, { method: 'PUT', body: bytes, headers: { 'Content-Length': String(bytes.length) } });
      expect(sent.status === 201 && sent.json.size === bytes.length, 'the upload was refused', sent.json ?? sent.status);
    }
  });

  const [imported, importedStill] = await step('renku_command: media import the uploads as covers', async () => {
    return await commands([
      { args: ['media', 'import', '--purpose', 'project.cover', '--target', 'project', '--source', upload.path, '--title', 'Cover', '--json'] },
      { args: ['media', 'import', '--purpose', 'project.cover', '--target', 'project', '--source', stillUpload.path, '--title', 'Still', '--json'] },
    ]);
  });

  await step('renku_download: the upload and the imported cover, byte-identical', async () => {
    const answer = await tool('renku_download', { paths: [upload.path] });
    const [link] = answer.files;
    const downloaded = await call(new URL(link.url).pathname);
    expect(downloaded.status === 200 && downloaded.bytes.equals(cover), 'the download does not match the upload', { status: downloaded.status, size: downloaded.bytes.length });
    expect(JSON.stringify(imported).includes('Cover'), 'the import report does not name the cover', imported);
  });

  // Codex shows the panels; it says so in its initialize, which the session keeps.
  const codex = new Client({ name: 'codex-mcp-client', version: '1.0.0' }, { capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } } });
  await step('MCP initialize as Codex: agent tools and panels listed', async () => {
    await codex.connect(new StreamableHTTPClientTransport(mcpUrl, { fetch: agentFetch, requestInit: { headers: { Authorization: `Bearer ${agentToken}` } } }));
    const names = (await codex.listTools()).tools.map((listed) => listed.name);
    expect(names.includes('renku_command') && names.includes('image.edit.target.choose'), 'the panel tools are not listed', names);
    const pages = (await codex.listResources()).resources.map((resource) => resource.uri);
    expect(pages.includes('ui://renku/image-edit/target-chooser'), 'the panel pages are not listed', pages);
  });

  const assetFileIds = [imported.assetFile.id, importedStill.assetFile.id];
  const panelTool = async (name, args) => {
    const result = await codex.callTool({ name, arguments: args });
    expect(!result.isError, `${name} failed`, result.structuredContent ?? result.content);
    return result.structuredContent;
  };
  const { chooser } = await step('panel: open the image chooser (ProjectObject panel server, cold)', async () => {
    return await panelTool('image.edit.target.choose', { project: agentProject.projectName, assetFileIds, suggestedAssetFileId: assetFileIds[0] });
  });

  await step('panel: read its page (static assets, through ASSETS in the object)', async () => {
    const [page] = (await codex.readResource({ uri: 'ui://renku/image-edit/target-chooser' })).contents;
    // Studio's built page, not its development entry.
    expect(page.text?.includes('<html') && !page.text.includes('src="/src/'), 'the panel page is not Studio\'s build', page.text?.slice(0, 400));
    expect(page._meta?.ui?.csp?.resourceDomains?.length === 2, 'the panel page did not come back with its CSP', page._meta);
  });

  await step('panel: read an image as a media link and fetch it from R2', async () => {
    const [media] = (await codex.readResource({ uri: chooser.candidates[0].imageUri })).contents;
    expect(media.mimeType === 'text/uri-list' && media._meta?.['renku/mediaMimeType'] === 'image/png', 'the panel image is not a media link', media);
    const served = await call(new URL(media.text).pathname);
    expect(served.status === 200 && served.headers.get('Content-Type') === 'image/png' && served.bytes.equals(cover), 'the media link did not serve the image', served.status);
  });

  await step('panel: the person chooses (app tool), state kept in the object', async () => {
    const answer = await panelTool('image.edit.target.respond', { chooserId: chooser.chooserId, choice: { status: 'chosen', assetFileId: assetFileIds[1] } });
    expect(answer.chooser.revision === 2 && answer.chooser.choice.assetFileId === assetFileIds[1], 'the choice was not kept', answer);
  });

  await step('panel: the agent consumes the choice once', async () => {
    const consumed = await panelTool('image.edit.target.consume', { chooserId: chooser.chooserId });
    expect(consumed.status === 'chosen' && consumed.assetFileId === assetFileIds[1], 'the choice was not consumed', consumed);
    const again = await panelTool('image.edit.target.consume', { chooserId: chooser.chooserId });
    expect(again.status === 'alreadyConsumed', 'the choice was consumed twice', again);
  });

  await step('panel: open the image chooser again (warm)', async () => {
    await panelTool('image.edit.target.choose', { project: agentProject.projectName, assetFileIds, suggestedAssetFileId: assetFileIds[1] });
    await codex.close();
  });

  await step('sample film: open it from the published release (Studio, a new ProjectObject)', async () => {
    const started = await call('/studio-api/sample-film', { method: 'POST' });
    expect(started.status === 200 && started.json.sampleFilm.installation.state === 'ready' && started.json.sampleFilm.inLibrary === true, 'the sample film was not placed', started.json);
    const library = await call('/studio-api/projects');
    const sample = library.json.library.projects.find((listed) => listed.projectName === 'sample-project');
    expect(sample?.title === 'Basilica', 'the library does not list the sample film', library.json);
    const shell = await call('/studio-api/projects/sample-project');
    expect(shell.status === 200 && shell.json.project.project.title === 'Basilica', 'the sample film does not open', shell.json);
  });

  await step('sample film: its file names the shared release blob (renku_download)', async () => {
    await commands([{ args: ['project', 'open', 'sample-project', '--json'] }]);
    const answer = await tool('renku_download', { paths: ['cast/urban.md'] });
    const link = new URL(answer.files[0].url);
    const downloaded = await call(link.pathname);
    expect(downloaded.status === 200 && downloaded.text === sampleNotes, 'the sample film file did not come back', downloaded.status);
    const grant = JSON.parse(Buffer.from(link.pathname.split('/').at(-1).split('.')[0], 'base64url').toString('utf8'));
    expect(grant.blobKey.startsWith(`sample-film/${sampleVersion}/blobs/`), 'the sample film file is not the shared release blob', grant.blobKey);
  });

  await step('sample film: opening it again answers alreadyInLibrary', async () => {
    const [again] = await commands([{ args: ['sample-film', 'install', '--json'] }]);
    expect(again.outcome === 'alreadyInLibrary' && again.title === 'Basilica', 'the sample film was placed twice', again);
  });

  const computer = makeHome('computer');
  const otherComputer = makeHome('other-computer');
  await step('a small Project on this computer (Core), signed in to the local Worker', async () => {
    await createProjectDataService().createMovieProject({ homeDir: computer.home, projectName: movedProject.projectName, title: movedProject.title, logline: 'Salt for gold across the sand.' });
    const folder = path.join(computer.library, movedProject.projectName);
    writeFiles(folder, { ...movedFiles, 'tmp/scratch.md': 'stays on this computer' });
    fs.mkdirSync(path.join(folder, 'storyboards', 'empty'), { recursive: true });
    const issued = await fetch(`${origin}/operator/agent-tokens`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${operatorToken}` }, body: JSON.stringify(person) });
    const { token } = await issued.json();
    for (const home of [computer.home, otherComputer.home]) {
      const session = { origin, resource: `${origin}/mcp`, clientId: 'end-to-end', tokenEndpoint: `${origin}/unused`, accessToken: token, refreshToken: null, expiresAt: Date.now() + 50 * 60_000 };
      fs.writeFileSync(path.join(home, '.config', 'renku', 'cloud-session.json'), JSON.stringify(session), { mode: 0o600 });
    }
  });

  await step('renku cloud upload (CLI → local Worker → AccountObject, ProjectObject)', async () => {
    const uploaded = await renku(computer.home, ['cloud', 'upload', '--project', movedProject.projectName, '--json']);
    expect(uploaded.code === 0 && uploaded.json?.projectName === movedProject.projectName && uploaded.json.files === 4 && uploaded.json.filesSent === 3, 'the upload failed', uploaded.json ?? uploaded.stderr);
    const library = await call('/studio-api/projects');
    expect(library.json.library.projects.some((listed) => listed.projectName === movedProject.projectName && listed.title === movedProject.title), 'the uploaded Project is not in the library', library.json);
  });

  await step('renku cloud upload again is refused: the name is taken', async () => {
    const again = await renku(computer.home, ['cloud', 'upload', '--project', movedProject.projectName, '--json']);
    expect(again.code !== 0 && again.json?.error?.code === 'CLOUD_PROJECT_TRANSFER_PROJECT_EXISTS', 'a second upload was not refused', again.json ?? again.stderr);
  });

  await step('renku cloud download into another library: same files and rows', async () => {
    const downloaded = await renku(otherComputer.home, ['cloud', 'download', '--project', movedProject.projectName, '--json']);
    expect(downloaded.code === 0 && downloaded.json?.files === 4, 'the download failed', downloaded.json ?? downloaded.stderr);
    const original = path.join(computer.library, movedProject.projectName);
    const copy = path.join(otherComputer.library, movedProject.projectName);
    expect(JSON.stringify(folderTree(copy)) === JSON.stringify(folderTree(original)), 'the downloaded files differ', { original: folderTree(original), copy: folderTree(copy) });
    expect(JSON.stringify(databaseRows(copy)) === JSON.stringify(databaseRows(original)), 'the downloaded rows differ');
    expect(!fs.existsSync(path.join(copy, 'tmp', 'scratch.md')), 'tmp/ came along');
    const opened = await renku(otherComputer.home, ['info', 'show', '--project', movedProject.projectName, '--json']);
    expect(opened.code === 0 && opened.json?.project?.title === movedProject.title, 'the downloaded Project does not open', opened.json ?? opened.stderr);
  });

  await step('renku cloud download over an existing Project is refused', async () => {
    const again = await renku(otherComputer.home, ['cloud', 'download', '--project', movedProject.projectName, '--json']);
    expect(again.code !== 0 && again.json?.error?.code === 'CORE_CLOUD_DOWNLOAD_PROJECT_EXISTS', 'a download over a Project was not refused', again.json ?? again.stderr);
  });

  await step('downloads page: the uploaded Project as one archive', async () => {
    const page = await call('/cloud/downloads');
    const folders = page.text.slice(page.text.indexOf(`aria-label="Folders of ${movedProject.projectName}"`));
    expect(page.status === 200 && page.text.includes(`<h2>${movedProject.projectName}</h2>`), 'the downloads page does not list the Project', page.text.slice(0, 600));
    // The top-level folders come first; a folder that holds folders opens to show them.
    expect(folders.includes('<details><summary><input type="radio" name="folder" value="locations"') && folders.includes('value="locations/oasis/notes"'), 'the downloads page does not offer the Project\'s folders', folders.slice(0, 1200));
    // The page's form posts from the Worker's own address, as the person's browser does.
    const archive = await fetch(`${origin}/cloud/downloads/archive`, { method: 'POST', body: new URLSearchParams({ project: movedProject.projectName }), headers: { Cookie: cookie, Origin: origin } });
    const bytes = Buffer.from(await archive.arrayBuffer());
    expect(archive.status === 200 && Number(archive.headers.get('Content-Length')) === bytes.length, 'the archive was not served', { status: archive.status, length: archive.headers.get('Content-Length'), bytes: bytes.length, encoding: archive.headers.get('Transfer-Encoding') });
    const archivePath = path.join(stateFolder, 'project.tar');
    fs.writeFileSync(archivePath, bytes);
    const members = execFileSync('tar', ['-tf', archivePath], { encoding: 'utf8' }).split('\n').filter((member) => member && !member.endsWith('/')).sort();
    expect(JSON.stringify(members) === JSON.stringify(Object.keys(movedFiles).sort()), 'the archive does not hold the Project\'s files', members);
  });

  await step('history page lists the Projects to rewind', async () => {
    const page = await call('/cloud/history');
    expect(page.status === 200 && page.text.includes(`<h2>${movedProject.projectName}</h2>`) && page.text.includes('Rewind to this time'), 'the history page does not list the Projects', page.text.slice(0, 600));
  });

  await step('delete the sample film and the moved Project', async () => {
    for (const projectName of ['sample-project', movedProject.projectName]) {
      const deleted = await call(`/studio-api/projects/${projectName}`, sendJson('DELETE', { confirmationProjectName: projectName }));
      expect(deleted.status === 200 && deleted.json.report.deleted === true, `${projectName} was not deleted`, deleted.json);
    }
  });

  await step('delete the agent\'s Project', async () => {
    const deleted = await call(`/studio-api/projects/${agentProject.projectName}`, sendJson('DELETE', { confirmationProjectName: agentProject.projectName }));
    expect(deleted.status === 200 && deleted.json.report.deleted === true, 'the agent\'s Project was not deleted', deleted.json);
    await agent.close();
  });

  await step('delete the Project (AccountObject + ProjectObject)', async () => {
    const deleted = await call(`/studio-api/projects/${project.projectName}`, sendJson('DELETE', { confirmationProjectName: project.projectName }));
    expect(deleted.status === 200 && deleted.json.report.deleted === true, 'the Project was not deleted', deleted.json);
    const library = await call('/studio-api/projects');
    expect(library.json.library.projects.length === 0, 'the library still lists the Project', library.json);
    const shell = await call(`/studio-api/projects/${project.projectName}`);
    expect(shell.status === 404, 'the deleted Project still opens', shell.json);
  });

  const total = timings.reduce((sum, timing) => sum + timing.ms, 0);
  console.log(`${'all steps'.padEnd(58)} ${total.toFixed(1).padStart(8)} ms`);
  console.log('Renku Cloud local end-to-end check passed.');
} finally {
  await worker.stop();
  await workos.close();
  fs.rmSync(stateFolder, { recursive: true, force: true });
}
