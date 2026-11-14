// Runs Renku Cloud once in Wrangler's local runtime (workerd, with local Durable Objects, R2 and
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
// the person's choice and the agent's consume. Then both Projects are deleted.
// Every value is fictional and the state lives in a temporary folder; nothing reaches Cloudflare.
// Prints each step's time. Local timings say nothing about Cloudflare's network.
// Usage: pnpm --filter @gorenku/studio-cloud test:end-to-end (its pre-script builds the bundle's inputs).
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { unstable_dev } from 'wrangler';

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

// Fictional secrets instead of .dev.vars, and no Wrangler usage metrics.
const envFile = path.join(stateFolder, 'end-to-end.env');
fs.writeFileSync(envFile, [
  `SESSION_SIGNING_KEY=${randomBytes(32).toString('hex')}`,
  `OPERATOR_TOKEN=${operatorToken}`,
  `INVITED_EMAILS=${person.email}`,
  'WORKOS_API_KEY=end-to-end-unused',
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

async function step(label, run) {
  const started = performance.now();
  const result = await run();
  const ms = performance.now() - started;
  timings.push({ label, ms });
  console.log(`${label.padEnd(58)} ${ms.toFixed(1).padStart(8)} ms`);
  return result;
}

const worker = await unstable_dev(path.join(packageRoot, 'src/index.ts'), {
  config: path.join(packageRoot, 'wrangler.jsonc'),
  local: true,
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

  const browserSessionId = 'studio_browser_end_to_end';
  const reportTab = async (focus) => {
    const reported = await call('/studio-api/studio/events/browser-sessions/active', sendJson('POST', {
      browserSessionId, activityKind: 'focused', ...(focus.screen === 'movieStudio' ? { projectRef } : {}), focus,
    }));
    expect(reported.status === 200, 'the tab\'s focus was not recorded', reported.json);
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
  fs.rmSync(stateFolder, { recursive: true, force: true });
}
