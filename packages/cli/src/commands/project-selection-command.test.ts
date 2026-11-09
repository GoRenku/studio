import { beforeEach, expect, it, vi } from 'vitest';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { createProjectDataService, createStudioCoordinationService } from '@gorenku/studio-core/server';
import { runProjectSelectionCommand } from './project-selection-command.js';

vi.mock('@gorenku/studio-core/server', async (importOriginal) => ({
  ...await importOriginal<typeof import('@gorenku/studio-core/server')>(),
  createProjectDataService: vi.fn(),
  createStudioCoordinationService: vi.fn(),
  createStudioOperationId: () => 'operation',
  resolveRenkuStorageRoot: async () => '/movies',
}));

const readProject = vi.fn();
const readStudioSelectionContext = vi.fn();
const appendStudioEvent = vi.fn();
const io = { stdout: { log: vi.fn() }, stderr: { error: vi.fn() } };
const previsSelection = {
  type: 'scene', id: 'scene_02', sceneTab: 'shotPlans', shotPlanId: 'shot_plan_krezghua', shotPlanTab: 'previs',
  previsRevisionId: 'rev_2', previsCoverageVideoId: 'previs_coverage_9w2k4h7q',
};

beforeEach(() => {
  vi.clearAllMocks();
  readProject.mockResolvedValue({ projectName: 'urban-basilica', id: 'project_one' });
  vi.mocked(createProjectDataService).mockReturnValue({ readProject, readStudioSelectionContext } as never);
  vi.mocked(createStudioCoordinationService).mockReturnValue({ appendStudioEvent } as never);
});

const select = (selection?: string) => runProjectSelectionCommand({ input: ['select', 'urban-basilica'], selection, json: false, io, homeDir: '/home' });

it('focuses Story Arc without a selection', async () => {
  expect(await select()).toBe(0);
  expect(readStudioSelectionContext).not.toHaveBeenCalled();
  expect(appendStudioEvent).toHaveBeenCalledWith(expect.objectContaining({ focus: { screen: 'movieStudio', selection: { type: 'storyArc' } } }));
});

it('opens a checked selection, such as a Previs coverage video', async () => {
  readStudioSelectionContext.mockResolvedValue({ valid: true, selection: previsSelection, context: { surface: 'scene' }, resourceKeys: [] });
  expect(await select(JSON.stringify(previsSelection))).toBe(0);
  expect(readStudioSelectionContext).toHaveBeenCalledWith({ projectName: 'urban-basilica', selection: previsSelection, homeDir: '/home' });
  expect(appendStudioEvent).toHaveBeenCalledWith(expect.objectContaining({
    type: 'studio.focusRequested',
    projectRef: { name: 'urban-basilica', id: 'project_one', storageRoot: '/movies' },
    focus: { screen: 'movieStudio', selection: previsSelection },
  }));
});

it.each([
  ['not JSON', '{scene', 'CLI030', undefined],
  ['a video without its revision', JSON.stringify({ ...previsSelection, previsRevisionId: undefined }), 'CLI031', 'STUDIO_COORDINATION041'],
])('reports a selection that is %s with structured diagnostics', async (_label, value, code, issueCode) => {
  const error = await select(value).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(StructuredError);
  expect(error).toMatchObject({ code });
  if (issueCode) {
    expect((error as StructuredError).issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: issueCode })]));
  }
  expect(appendStudioEvent).not.toHaveBeenCalled();
});

it('reports a selection that names nothing in the project before asking Studio', async () => {
  const diagnostics = [{ code: 'PROJECT_DATA119', severity: 'error', message: 'Movie Studio selection was not found in the selected project.', location: { path: [] } }];
  readStudioSelectionContext.mockResolvedValue({ valid: false, reason: 'selectionNotFound', diagnostics });
  await expect(select(JSON.stringify(previsSelection))).rejects.toMatchObject({ code: 'CLI177', issues: diagnostics });
  expect(appendStudioEvent).not.toHaveBeenCalled();
});
