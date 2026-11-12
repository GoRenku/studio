import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createStudioCoordinationService } from '@gorenku/studio-core/server';
import { createStudioEventsRoute } from './studio-events.js';

describe('Studio event polling', () => {
  let homeDir: string;

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-studio-events-route-'));
  });

  afterEach(async () => {
    await fs.rm(homeDir, { recursive: true, force: true });
  });

  it('G5: answers a cursor from before a restart with the event store end and resetCursor', async () => {
    const coordination = createStudioCoordinationService({ homeDir });
    await coordination.appendStudioEvent({
      type: 'studio.browserSessionActive',
      browserSessionId: 'studio_browser_one',
      source: { kind: 'studio', browserSessionId: 'studio_browser_one' },
    });
    const route = createStudioEventsRoute({ coordination, projectData: {} as never, token: { value: 'token' } });
    const current = (await (await route.request('/')).json()) as { nextCursor: string; resetCursor: boolean };
    expect(current.resetCursor).toBe(false);

    const stale = await route.request(`/?after=${Number(current.nextCursor) + 1_000}`);

    expect(stale.status).toBe(200);
    expect(await stale.json()).toEqual({ events: [], nextCursor: current.nextCursor, warnings: [], resetCursor: true });
  });
});

describe('Studio Preview delivery', () => {
  let homeDir: string;
  const projectRef = { name: 'harbor-film', id: 'project_harbor', storageRoot: '/projects' };
  const preview = {
    kind: 'mediaGenerationPreview', documentPath: 'tmp/a.json', provider: 'acme', model: 'acme/still-v1', mediaKind: 'image',
    prompt: 'Dawn', references: [], configuration: {}, editable: true, diagnostics: [], requestSha256: null, estimate: null,
  };

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-studio-preview-route-'));
  });

  afterEach(async () => {
    await fs.rm(homeDir, { recursive: true, force: true });
  });

  function setup() {
    const coordination = createStudioCoordinationService({ homeDir });
    const route = createStudioEventsRoute({ coordination, projectData: {} as never, token: { value: 'token' }, cliNotificationToken: 'notify' });
    const requestPreviews = () => route.request('/generation-previews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Renku-Studio-Notification-Token': 'notify' },
      body: JSON.stringify({ projectRef, previews: [preview], source: { kind: 'cli', command: 'generation preview show' } }),
    });
    return { coordination, route, requestPreviews };
  }

  it('F5: answers waiting when no tab is on the project, and the waiting previews show once one opens', async () => {
    const { route, requestPreviews } = setup();

    const answer = await requestPreviews();

    expect(answer.status).toBe(200);
    const { eventId, delivery } = (await answer.json()) as { eventId: string; delivery: string };
    expect(delivery).toBe('waiting');
    const waiting = await route.request(`/generation-previews/waiting?projectId=${projectRef.id}`);
    expect(waiting.headers.get('X-Renku-Activity')).toBe('background');
    expect(await waiting.json()).toEqual({ requestEventIds: [eventId], previews: [preview] });

    const unauthorized = await route.request('/generation-previews/shown', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ browserSessionId: 'studio_browser_one', projectRef, requestEventIds: [eventId] }),
    });
    expect(unauthorized.status).toBe(403);
    const shown = await route.request('/generation-previews/shown', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Renku-Studio-Token': 'token' },
      body: JSON.stringify({ browserSessionId: 'studio_browser_one', projectRef, requestEventIds: [eventId] }),
    });
    expect(shown.status).toBe(200);
    expect(await (await route.request(`/generation-previews/waiting?projectId=${projectRef.id}`)).json()).toEqual({ requestEventIds: [], previews: [] });
  });

  it('G4: answers delivered when a live tab is on the project', async () => {
    const { coordination, requestPreviews } = setup();
    await coordination.appendStudioEvent({
      type: 'studio.browserSessionActive', browserSessionId: 'studio_browser_one', activityKind: 'focused', projectRef,
      focus: { screen: 'movieStudio', selection: { type: 'storyArc' } },
      source: { kind: 'studio', browserSessionId: 'studio_browser_one' },
    });

    expect(await (await requestPreviews()).json()).toMatchObject({ delivery: 'delivered' });
  });

  it('asks for the project whose waiting previews it reads', async () => {
    const { route } = setup();

    const response = await route.request('/generation-previews/waiting');

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'STUDIO_SERVER036' } });
  });
});
