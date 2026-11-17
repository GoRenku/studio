import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createProjectDataService,
} from '../project-data-service.js';
import { createDeterministicIdGenerator } from '../entity-ids.js';
import { createSampleMovieProject } from '../testing/project-data-fixtures.js';
import { createStudioCoordinationService } from './service.js';
import { resolveStudioEventStorePath } from '../account-state/local-studio-event-log.js';
import { currentCoreHost } from '../core-host/core-host.js';
import { projectStudioCurrent } from './current-projection.js';
import { claimStudioRuntimeDescriptor } from './runtime-descriptor.js';
import { recordStudioTab } from '../testing/studio-browser-sessions.js';

describe('StudioCoordinationService', () => {
  let homeDir: string;

  beforeEach(async () => {
    homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'renku-studio-events-'));
  });

  it('appends events and reads them with byte-offset cursors', async () => {
    const coordination = createStudioCoordinationService({ homeDir });
    const first = await coordination.appendStudioEvent({
      type: 'studio.projectResourcesChanged',
      projectRef: {
        name: 'constantinople',
        id: 'project_test0001',
        storageRoot: path.join(homeDir, 'projects'),
      },
      resourceKeys: ['castMembers'],
      source: { kind: 'cli', command: 'renku cast apply' },
      createdAt: new Date(Date.now() - 60_000).toISOString(),
    });

    const firstRead = await coordination.readStudioEvents();
    expect(firstRead.events.map((event) => event.id)).toEqual([first.id]);
    expect(firstRead.nextCursor).not.toBe('0');

    const second = await coordination.appendStudioEvent({
      type: 'studio.projectResourcesChanged',
      projectRef: {
        name: 'constantinople',
        id: 'project_test0001',
        storageRoot: path.join(homeDir, 'projects'),
      },
      resourceKeys: ['locations'],
      source: { kind: 'cli', command: 'renku location apply' },
    });

    const secondRead = await coordination.readStudioEvents({
      after: firstRead.nextCursor,
    });
    expect(secondRead.events.map((event) => event.id)).toEqual([second.id]);
    expect(secondRead.resetCursor).toBe(false);
  });

  it('G5: tells a reader whose cursor is past the end of a restored event store to continue from its end', async () => {
    const coordination = createStudioCoordinationService({ homeDir });
    await coordination.appendStudioEvent({
      type: 'studio.projectResourcesChanged',
      projectRef: { name: 'constantinople', id: 'project_test0001', storageRoot: path.join(homeDir, 'projects') },
      resourceKeys: ['castMembers'],
      source: { kind: 'cli', command: 'renku cast apply' },
    });
    const end =String((await fs.stat(resolveStudioEventStorePath({ homeDir }))).size);
    const staleCursor = String(Number(end) + 500);

    await expect(coordination.readStudioEvents({ after: staleCursor })).resolves.toEqual({
      events: [],
      nextCursor: end,
      warnings: [],
      resetCursor: true,
    });
    await expect(coordination.readStudioEvents({ after: end })).resolves.toMatchObject({
      events: [],
      nextCursor: end,
      resetCursor: false,
    });
  });

  it('G5: resets a cursor to the start when the event store is gone', async () => {
    const coordination = createStudioCoordinationService({ homeDir });

    await expect(coordination.readStudioEvents({ after: '120' })).resolves.toEqual({
      events: [],
      nextCursor: '0',
      warnings: [],
      resetCursor: true,
    });
    await expect(coordination.readStudioEvents({ after: '0' })).resolves.toMatchObject({
      nextCursor: '0',
      resetCursor: false,
    });
  });

  it('rejects generation Preview events without at least one ordinary Preview', async () => {
    const coordination = createStudioCoordinationService({ homeDir });

    await expect(coordination.appendStudioEvent({
      type: 'studio.generationPreviewsRequested',
      projectRef: {
        name: 'constantinople',
        id: 'project_test0001',
        storageRoot: path.join(homeDir, 'projects'),
      },
      previews: [],
      source: { kind: 'cli', command: 'generation preview show' },
    })).rejects.toMatchObject({ code: 'STUDIO_COORDINATION003' });
  });

  it('rejects malformed nested selection ids before appending an event', async () => {
    const coordination = createStudioCoordinationService({ homeDir });

    await expect(
      coordination.appendStudioEvent({
        type: 'studio.focusRequested',
        focus: {
          screen: 'movieStudio',
          selection: {
            type: 'scene',
            id: 'scene_opening',
            sceneTab: 'shotPlans',
            shotPlanId: 123,
          },
        },
        source: { kind: 'cli', command: 'renku project select' },
      } as never)
    ).rejects.toMatchObject({
      code: 'STUDIO_COORDINATION003',
      issues: [
        expect.objectContaining({
          code: 'STUDIO_COORDINATION005',
          location: expect.objectContaining({
            path: ['focus', 'selection', 'shotPlanId'],
          }),
        }),
      ],
    });
    await expect(coordination.readStudioEvents()).resolves.toMatchObject({
      events: [],
    });
  });

  it('creates the Renku config directory before appending events', async () => {
    const isolatedHomeDir = path.join(homeDir, 'fresh-home');
    const coordination = createStudioCoordinationService({ homeDir: isolatedHomeDir });

    await coordination.appendStudioEvent({
      type: 'studio.projectResourcesChanged',
      projectRef: {
        name: 'constantinople',
        id: 'project_test0001',
        storageRoot: path.join(isolatedHomeDir, 'projects'),
      },
      resourceKeys: ['castMembers'],
      source: { kind: 'cli', command: 'renku cast apply' },
    });

    await expect(
      fs.stat(resolveStudioEventStorePath({ homeDir: isolatedHomeDir }))
    ).resolves.toMatchObject({ size: expect.any(Number) });
  });

  it('reports the filesystem cause when Studio events cannot be appended', async () => {
    const blockedHomeDir = path.join(homeDir, 'blocked-home');
    await fs.mkdir(path.join(blockedHomeDir, '.local', 'state'), { recursive: true });
    await fs.writeFile(
      path.join(blockedHomeDir, '.local', 'state', 'renku'),
      'not a directory',
      'utf8'
    );
    const coordination = createStudioCoordinationService({ homeDir: blockedHomeDir });

    let appendError: unknown;
    try {
      await coordination.appendStudioEvent({
        type: 'studio.projectResourcesChanged',
        projectRef: {
          name: 'constantinople',
          id: 'project_test0001',
          storageRoot: path.join(blockedHomeDir, 'projects'),
        },
        resourceKeys: ['castMembers'],
        source: { kind: 'cli', command: 'renku cast apply' },
      });
    } catch (error) {
      appendError = error;
    }

    expect(appendError).toMatchObject({
      code: 'STUDIO_COORDINATION001',
      suggestion: expect.stringContaining('writable'),
    });
    expect(appendError).toBeInstanceOf(Error);
    expect((appendError as Error).message).toMatch(/EEXIST|ENOTDIR/);
  });

  it('summarizes invalid historical lines with one structured warning', async () => {
    const eventStorePath = resolveStudioEventStorePath({ homeDir });
    await fs.mkdir(path.dirname(eventStorePath), { recursive: true });
    await fs.writeFile(
      eventStorePath,
      [
        '{not valid json}',
        JSON.stringify({
          id: 'studio_event_old_focus',
          version: '0.1.0',
          createdAt: new Date().toISOString(),
          type: 'studio.focusRequested',
          projectRef: {
            name: 'constantinople',
            id: 'project_test0001',
            storageRoot: path.join(homeDir, 'projects'),
          },
          focus: {
            screen: 'movieStudio',
            selection: { type: 'storyboard' },
          },
          source: { kind: 'cli', command: 'renku project select' },
        }),
        JSON.stringify({
          id: 'studio_event_valid',
          version: '0.1.0',
          createdAt: new Date().toISOString(),
          type: 'studio.projectResourcesChanged',
          projectRef: {
            name: 'constantinople',
            id: 'project_test0001',
            storageRoot: path.join(homeDir, 'projects'),
          },
          resourceKeys: ['castMembers'],
          source: { kind: 'cli', command: 'renku cast apply' },
        }),
        '',
      ].join('\n'),
      'utf8'
    );

    const result = await createStudioCoordinationService({
      homeDir,
    }).readStudioEvents();

    expect(result.events).toHaveLength(1);
    expect(result.warnings).toEqual([
      expect.objectContaining({
        code: 'STUDIO_COORDINATION007',
        message:
          'Skipped 2 invalid historical Studio coordination event lines.',
        severity: 'warning',
        location: expect.objectContaining({ path: ['events'] }),
      }),
    ]);

    await expect(currentCoreHost().account({ homeDir }).studioEvents.summary()).resolves.toMatchObject({
      lineCount: 3,
      invalidEventCount: 2,
      warningCount: 1,
    });
  });

  it('does not expose historical focus as current when Studio is stopped', async () => {
    const coordination = createStudioCoordinationService({ homeDir });
    const stoppedAt = new Date(Date.now() - 180_000);
    await claimStudioRuntimeDescriptor({
      homeDir,
      host: '127.0.0.1',
      port: 5173,
      serverUrl: 'http://127.0.0.1:5173',
      now: stoppedAt,
    });
    await recordStudioTab({ homeDir }, {
      projectRef: {
        name: 'constantinople',
        id: 'project_test0001',
        storageRoot: path.join(homeDir, 'projects'),
      },
      focus: {
        screen: 'movieStudio',
        selection: { type: 'projectInformation' },
      },
      engagedAt: stoppedAt.toISOString(),
      lastActivityAt: stoppedAt.toISOString(),
    });

    const current = await coordination.readStudioCurrent();

    expect(current.studio.running).toBe(false);
    expect(current.project).toBeNull();
    expect(current.selection).toBeNull();
    expect(current.context).toBeNull();
  });

  it('treats Project Library focus as no selected current project', async () => {
    const coordination = createStudioCoordinationService({ homeDir });
    await claimStudioRuntimeDescriptor({
      homeDir,
      host: '127.0.0.1',
      port: 5173,
      serverUrl: 'http://127.0.0.1:5173',
    });
    await recordStudioTab({ homeDir }, {
      projectRef: {
        name: 'constantinople',
        id: 'project_test0001',
        storageRoot: path.join(homeDir, 'projects'),
      },
      focus: {
        screen: 'movieStudio',
        selection: { type: 'storyArc' },
      },
    });
    await recordStudioTab({ homeDir }, {
      focus: {
        screen: 'projectLibrary',
      },
    });

    const current = await coordination.readStudioCurrent();

    expect(current.studio.running).toBe(true);
    expect(current.project).toBeNull();
    expect(current.selection).toBeNull();
    expect(current.context).toBeNull();
  });

  it('names the Project readStudioCurrent opens without opening it, and none once the tab leaves Movie Studio', async () => {
    const coordination = createStudioCoordinationService({ homeDir });
    // No such Project exists, so opening it would fail.
    const projectRef = { name: 'absent-film', id: 'project_absent', storageRoot: path.join(homeDir, 'projects') };
    await recordStudioTab({ homeDir }, {
      projectRef,
      focus: { screen: 'movieStudio', selection: { type: 'storyArc' } },
    });

    await expect(coordination.readStudioFocusedProject()).resolves.toEqual(projectRef);

    await recordStudioTab({ homeDir }, { focus: { screen: 'projectLibrary' } });
    await expect(coordination.readStudioFocusedProject()).resolves.toBeNull();
  });

  it('keeps a tab current through a short connection loss when the operational runtime descriptor is stale', async () => {
    const storageRoot = path.join(homeDir, 'projects');
    await writeConfig(homeDir, storageRoot);
    await createProjectDataService().createMovieProject({
      homeDir,
      projectName: 'constantinople',
      title: 'Preparation of the Siege',
      idGenerator: createDeterministicIdGenerator(),
    });
    const coordination = createStudioCoordinationService({ homeDir });
    const now = new Date();
    // The server's last heartbeat is past the 90 s staleness limit but within the 2 min grace period.
    await claimStudioRuntimeDescriptor({
      homeDir,
      host: '127.0.0.1',
      port: 5173,
      serverUrl: 'http://127.0.0.1:5173',
      now: new Date(now.getTime() - 100_000),
    });
    await recordStudioTab({ homeDir }, {
      projectRef: {
        name: 'constantinople',
        id: 'project_test0001',
        storageRoot,
      },
      focus: {
        screen: 'movieStudio',
        selection: { type: 'projectInformation' },
      },
    });

    const current = await coordination.readStudioCurrent();

    expect(current.studio.running).toBe(true);
    expect(current.project).toMatchObject({
      name: 'constantinople',
      id: 'project_test0001',
    });
    expect(current.selection).toEqual({ type: 'projectInformation' });
    expect(current.context).toMatchObject({
      kind: 'projectInformation',
      title: 'Preparation of the Siege',
    });
  });

  it('uses the focused tab as current Studio selection', async () => {
    const storageRoot = path.join(homeDir, 'projects');
    await writeConfig(homeDir, storageRoot);
    const projectData = createProjectDataService();
    await createSampleMovieProject({
      homeDir,
      projectData,
    });
    const screenplay = await projectData.readScreenplayStructure({ projectName: 'constantinople', homeDir });
    const scene = screenplay.screenplay.scenes[0]!;
    const coordination = createStudioCoordinationService({ homeDir });

    await recordStudioTab({ homeDir }, {
      browserSessionId: 'studio_browser_scene',
      projectRef: {
        name: 'constantinople',
        id: 'project_test0001',
        storageRoot,
      },
      focus: {
        screen: 'movieStudio',
        selection: {
          type: 'scene',
          id: scene.id as string,
          sceneTab: 'shotPlans',
        },
      },
    });

    const current = await coordination.readStudioCurrent();

    expect(current.studio.running).toBe(true);
    expect(current.selection).toEqual({
      type: 'scene',
      id: scene.id,
      sceneTab: 'shotPlans',
    });
    expect(current.context).toMatchObject({
      kind: 'scene',
      id: scene.id,
      sceneTab: {
        id: 'shotPlans',
        label: 'Shot Plans',
      },
    });
  });

  it('round-trips Previs browser focus and explicit focus requests', async () => {
    const storageRoot = path.join(homeDir, 'projects');
    await writeConfig(homeDir, storageRoot);
    const projectData = createProjectDataService();
    await createSampleMovieProject({ homeDir, projectData });
    const project = { projectName: 'constantinople', homeDir };
    const screenplay = await projectData.readScreenplayStructure(project);
    const scene = screenplay.screenplay.scenes[0]!;
    const plan = await projectData.createShotPlan({
      ...project,
      sceneId: scene.id,
      type: 'previs',
      title: 'Gate approach',
      coverage: null,
      shots: [],
    });
    const coordination = createStudioCoordinationService({ homeDir });
    const projectRef = { name: project.projectName, id: 'project_test0001', storageRoot };
    const source = { kind: 'studio' as const, browserSessionId: 'studio_browser_previs' };
    const selection = {
      type: 'scene' as const,
      id: scene.id,
      sceneTab: 'shotPlans' as const,
      shotPlanId: plan.shotPlan.id,
    };
    for (const shotPlanTab of ['audio', 'previs', 'assetFiles', 'previs'] as const) {
      await recordStudioTab({ homeDir }, {
        browserSessionId: source.browserSessionId,
        projectRef,
        focus: { screen: 'movieStudio', selection: { ...selection, shotPlanTab } },
      });
      const current = await coordination.readStudioCurrent();
      expect(current.selection).toEqual({ ...selection, shotPlanTab });
      expect(current.context).toMatchObject({ kind: 'scene', id: scene.id });
      expect(current.warnings).toEqual([]);
    }

    const focus = {
      screen: 'movieStudio' as const,
      selection: { ...selection, shotPlanTab: 'previs' as const },
    };
    const request = await coordination.appendStudioEvent({
      type: 'studio.focusRequested',
      projectRef,
      focus,
      source: { kind: 'cli', command: 'renku project select' },
    });
    expect((await coordination.readStudioCurrent()).pendingRequest).toMatchObject({
      eventId: request.id,
      focus,
    });
    await recordStudioTab({ homeDir }, { browserSessionId: source.browserSessionId, projectRef, focus });
    await coordination.appendStudioEvent({
      type: 'studio.focusRequestApplied',
      requestEventId: request.id,
      browserSessionId: source.browserSessionId,
      projectRef,
      focus,
      source,
    });
    const current = await coordination.readStudioCurrent();
    expect(current.selection).toEqual(focus.selection);
    expect(current.pendingRequest).toBeNull();
    expect(current.warnings).toEqual([]);
  });

  it('projects the focused Prop into current Studio context', async () => {
    const storageRoot = path.join(homeDir, 'projects');
    await writeConfig(homeDir, storageRoot);
    const projectData = createProjectDataService();
    await createSampleMovieProject({
      homeDir,
      projectData,
    });
    const propReport = await projectData.applyPropOperations({
      homeDir,
      document: {
        kind: 'propOperations',
        operations: [
          {
            operation: 'prop.add',
            prop: {
              key: 'field-cannon',
              handle: 'field-cannon',
              name: 'Field Cannon',
            },
          },
        ],
      },
    });
    const propId = propReport.generatedIds?.[0]?.id as string;
    const coordination = createStudioCoordinationService({ homeDir });

    await recordStudioTab({ homeDir }, {
      browserSessionId: 'studio_browser_prop',
      projectRef: {
        name: 'constantinople',
        id: 'project_test0001',
        storageRoot,
      },
      focus: {
        screen: 'movieStudio',
        selection: {
          type: 'prop',
          id: propId,
        },
      },
    });

    const current = await coordination.readStudioCurrent();

    expect(current.selection).toEqual({
      type: 'prop',
      id: propId,
    });
    expect(current.context).toMatchObject({
      kind: 'prop',
      id: propId,
      name: 'Field Cannon',
    });
  });

  it.each(['visible', 'hidden'] as const)('keeps the most recently engaged tab current when it becomes %s and other tabs remain visible', async (engagement) => {
    const storageRoot = path.join(homeDir, 'projects');
    await writeConfig(homeDir, storageRoot);
    const projectData = createProjectDataService();
    await createSampleMovieProject({
      homeDir,
      projectData,
    });
    const screenplay = await projectData.readScreenplayStructure({ projectName: 'constantinople', homeDir });
    const scene = screenplay.screenplay.scenes[0]!;
    const coordination = createStudioCoordinationService({ homeDir });
    const now = Date.now();
    const projectRef = {
      name: 'constantinople',
      id: 'project_test0001',
      storageRoot,
    };

    await recordStudioTab({ homeDir }, {
      browserSessionId: 'studio_browser_old',
      projectRef,
      focus: {
        screen: 'movieStudio',
        selection: { type: 'projectInformation' },
      },
      engagement: 'visible',
      engagedAt: new Date(now - 5_000).toISOString(),
      lastActivityAt: new Date(now - 1_000).toISOString(),
    });
    await recordStudioTab({ homeDir }, {
      browserSessionId: 'studio_browser_scene',
      projectRef,
      focus: {
        screen: 'movieStudio',
        selection: {
          type: 'scene',
          id: scene.id as string,
          sceneTab: 'shotPlans',
        },
      },
      engagement,
      engagedAt: new Date(now - 3_000).toISOString(),
      lastActivityAt: new Date(now - 1_500).toISOString(),
    });
    // Visible with the latest activity, but never engaged.
    await recordStudioTab({ homeDir }, {
      browserSessionId: 'studio_browser_library',
      focus: { screen: 'projectLibrary' },
      engagement: 'visible',
      engagedAt: null,
      lastActivityAt: new Date(now - 500).toISOString(),
    });

    const current = await coordination.readStudioCurrent();

    expect(current.selection).toEqual({
      type: 'scene',
      id: scene.id,
      sceneTab: 'shotPlans',
    });
    expect(current.context).toMatchObject({
      kind: 'scene',
      id: scene.id,
      sceneTab: {
        id: 'shotPlans',
        label: 'Shot Plans',
      },
    });
    const report = await coordination.readStudioEvents();
    const lostSessions = (await currentCoreHost().account({ homeDir }).studioBrowserSessions.list())
      .map((session) => ({ ...session, connection: 'lost' as const, closedAt: new Date(now).toISOString() }));
    expect((await projectStudioCurrent({ homeDir, events: report.events, sessions: lostSessions, warnings: [],
      now: new Date(now + 121_000) })).selection).toBeNull();
    await recordStudioTab({ homeDir }, {
      browserSessionId: 'studio_browser_library',
      focus: { screen: 'projectLibrary' },
    });
    expect((await coordination.readStudioCurrent()).selection).toBeNull();
  });

  it('reports unresolved selected project data through current-context diagnostics', async () => {
    const storageRoot = path.join(homeDir, 'projects');
    await writeConfig(homeDir, storageRoot);
    await createProjectDataService().createMovieProject({
      homeDir,
      projectName: 'constantinople',
      title: 'Preparation of the Siege',
      idGenerator: createDeterministicIdGenerator(),
    });
    const coordination = createStudioCoordinationService({ homeDir });
    const now = new Date();
    await claimStudioRuntimeDescriptor({
      homeDir,
      host: '127.0.0.1',
      port: 5173,
      serverUrl: 'http://127.0.0.1:5173',
      now,
    });
    await recordStudioTab({ homeDir }, {
      projectRef: {
        name: 'constantinople',
        id: 'project_test0001',
        storageRoot,
      },
      focus: {
        screen: 'movieStudio',
        selection: { type: 'scene', id: 'missing_scene' },
      },
      engagedAt: now.toISOString(),
      lastActivityAt: now.toISOString(),
    });

    const current = await coordination.readStudioCurrent();

    expect(current.project).toMatchObject({
      name: 'constantinople',
      id: 'project_test0001',
    });
    expect(current.selection).toEqual({
      type: 'scene',
      id: 'missing_scene',
    });
    expect(current.context).toBeNull();
    expect(current.warnings).toEqual([
      expect.objectContaining({
        code: 'STUDIO_COORDINATION031',
        severity: 'error',
      }),
    ]);
  });

  it('does not expose superseded focus requests after the newest request is applied', async () => {
    const coordination = createStudioCoordinationService({ homeDir });
    const projectRef = {
      name: 'constantinople',
      id: 'project_test0001',
      storageRoot: path.join(homeDir, 'projects'),
    };
    await coordination.appendStudioEvent({
      type: 'studio.focusRequested',
      projectRef,
      focus: {
        screen: 'movieStudio',
        selection: { type: 'storyArc' },
      },
      source: { kind: 'cli', command: 'renku project select' },
    });
    const newestRequest = await coordination.appendStudioEvent({
      type: 'studio.focusRequested',
      focus: {
        screen: 'projectLibrary',
      },
      source: { kind: 'cli', command: 'renku info set' },
    });
    await coordination.appendStudioEvent({
      type: 'studio.focusRequestApplied',
      requestEventId: newestRequest.id,
      browserSessionId: 'studio_browser_one',
      focus: {
        screen: 'projectLibrary',
      },
      source: {
        kind: 'studio',
        browserSessionId: 'studio_browser_one',
      },
    });

    const current = await coordination.readStudioCurrent();

    expect(current.pendingRequest).toBeNull();
  });

  it('exposes only the newest unresolved focus request as pending', async () => {
    const coordination = createStudioCoordinationService({ homeDir });
    const projectRef = {
      name: 'constantinople',
      id: 'project_test0001',
      storageRoot: path.join(homeDir, 'projects'),
    };
    await coordination.appendStudioEvent({
      type: 'studio.focusRequested',
      projectRef,
      focus: {
        screen: 'movieStudio',
        selection: { type: 'storyArc' },
      },
      source: { kind: 'cli', command: 'renku project select' },
    });
    const newestRequest = await coordination.appendStudioEvent({
      type: 'studio.focusRequested',
      projectRef,
      focus: {
        screen: 'movieStudio',
        selection: { type: 'projectInformation' },
      },
      source: { kind: 'cli', command: 'renku info set' },
    });

    const current = await coordination.readStudioCurrent();

    expect(current.pendingRequest?.eventId).toBe(newestRequest.id);
  });
});

async function writeConfig(homeDir: string, storageRoot: string): Promise<void> {
  const configDir = path.join(homeDir, '.config', 'renku');
  await fs.mkdir(configDir, { recursive: true });
  await fs.writeFile(
    path.join(configDir, 'config.yaml'),
    `version: 0.1.0\nstorageRoot: ${storageRoot}\n`,
    'utf8'
  );
}
