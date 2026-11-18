import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  claimStudioRuntimeDescriptor,
  createStudioCoordinationService,
  type StudioBrowserSession,
} from '@gorenku/studio-core/server';
import { attachFdxExportCheck, type FdxExportCheck } from './fdx-export-check.js';
import { LocalStudioBrowserSessionStore } from './local-browser-session-store.js';

const projectRef = { name: 'harbor-film', id: 'project_harbor', storageRoot: '/projects' };

describe('local FDX export check', () => {
  let homeDir: string;
  let exportPath: string;
  let store: LocalStudioBrowserSessionStore;
  let check: FdxExportCheck;

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-fdx-export-check-'));
    exportPath = path.join(homeDir, 'harbor-film', 'screenplay', 'edit', 'script.fdx');
    await fs.mkdir(path.dirname(exportPath), { recursive: true });
    await fs.writeFile(exportPath, '<FinalDraft/>');
    const runtime = await claimStudioRuntimeDescriptor({ homeDir, host: '127.0.0.1', port: 5173, serverUrl: 'http://127.0.0.1:5173' });
    store = new LocalStudioBrowserSessionStore({ homeDir });
    await store.attachServer(runtime.serverInstanceId);
    check = attachFdxExportCheck({ store, homeDir, projectData: { readFdxExportLocation: async () => ({ exportPath }) } });
  });

  afterEach(async () => {
    check.close();
    await fs.rm(homeDir, { recursive: true, force: true });
  });

  async function showProject(connection: StudioBrowserSession['connection'] = 'open') {
    await store.save({
      browserSessionId: 'studio_browser_one',
      projectRef,
      focus: { screen: 'movieStudio', selection: { type: 'storyArc' } },
      engagement: 'visible',
      engagedAt: null,
      lastActivityAt: new Date().toISOString(),
      connection,
      closedAt: connection === 'open' ? null : new Date().toISOString(),
    });
  }

  async function announcements() {
    const read = await createStudioCoordinationService({ homeDir }).readStudioEvents();
    return read.events.filter((event) => event.type === 'studio.projectResourcesChanged');
  }

  it('does not announce the first look at a file', async () => {
    await showProject();
    await check.check();
    await check.check();
    expect(await announcements()).toEqual([]);
  });

  it('announces a save into the handoff file on the next check', async () => {
    await showProject();
    await check.check();
    await fs.writeFile(exportPath, '<FinalDraft>changed</FinalDraft>');
    await check.check();
    expect(await announcements()).toEqual([
      expect.objectContaining({ projectRef, resourceKeys: ['screenplay:fdx-export'] }),
    ]);
  });

  it('announces a deleted handoff file', async () => {
    await showProject();
    await check.check();
    await fs.rm(exportPath);
    await check.check();
    expect(await announcements()).toHaveLength(1);
  });

  it('checks nothing when no live tab shows the Project', async () => {
    await showProject('ended');
    let located = 0;
    check.close();
    check = attachFdxExportCheck({ store, homeDir, projectData: { readFdxExportLocation: async () => { located += 1; return { exportPath }; } } });
    await check.check();
    await fs.writeFile(exportPath, '<FinalDraft>changed</FinalDraft>');
    await check.check();
    expect(located).toBe(0);
    expect(await announcements()).toEqual([]);
  });
});
