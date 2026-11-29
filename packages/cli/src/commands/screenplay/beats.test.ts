import { describe, expect, it, vi } from 'vitest';
import type { ProjectDataService } from '@gorenku/studio-core/server';
import { runScreenplayBeatsCommand } from './beats.js';

function service(): ProjectDataService {
  return {
    readSceneBeatsContext: vi.fn().mockResolvedValue({ scene: { id: 'scene_a' } }),
    readSceneBeatsContexts: vi.fn().mockResolvedValue({ scenes: [{ scene: { id: 'scene_a' } }, { scene: { id: 'scene_b' } }] }),
    readSceneStoryboardStatus: vi.fn().mockResolvedValue({ sceneId: 'scene_a', sceneBeatsRevisionId: 'revision_a' }),
    readSceneStoryboardStatuses: vi.fn().mockResolvedValue({ scenes: [{ sceneId: 'scene_a', sceneBeatsRevisionId: 'revision_active' }] }),
    listSceneBeatsRevisions: vi.fn(),
  } as unknown as ProjectDataService;
}

async function run(input: string[], flags: { scene?: string[]; revision?: string }, projectData = service()) {
  const output: string[] = [];
  await runScreenplayBeatsCommand({
    input,
    flags: { project: 'film', ...flags },
    json: true,
    io: { stdout: { log: (message: string) => output.push(message) }, stderr: { error: vi.fn() } },
    homeDir: '/tmp/renku-home',
    service: projectData,
  });
  return { projectData, answer: JSON.parse(output[0]!) as unknown };
}

describe('screenplay beats with several Scenes', () => {
  it('I6: one --scene answers with its context; several answer {scenes} from one Core read', async () => {
    const one = await run(['beats', 'context'], { scene: ['scene_a'] });
    expect(one.answer).toEqual({ scene: { id: 'scene_a' } });
    expect(one.projectData.readSceneBeatsContexts).not.toHaveBeenCalled();

    const several = await run(['beats', 'context'], { scene: ['scene_a', 'scene_b'] });
    expect(several.answer).toEqual({ scenes: [{ scene: { id: 'scene_a' } }, { scene: { id: 'scene_b' } }] });
    expect(several.projectData.readSceneBeatsContexts).toHaveBeenCalledExactlyOnceWith({
      homeDir: '/tmp/renku-home', projectName: 'film', sceneIds: ['scene_a', 'scene_b'], includeVisualReferences: undefined,
    });
    expect(several.projectData.readSceneBeatsContext).not.toHaveBeenCalled();
  });

  it('I6: storyboard status uses --revision for one Scene, and the active revision otherwise', async () => {
    const pinned = await run(['beats', 'storyboard', 'status'], { scene: ['scene_a'], revision: 'revision_a' });
    expect(pinned.projectData.readSceneStoryboardStatus).toHaveBeenCalledWith(expect.objectContaining({ sceneId: 'scene_a', sceneBeatsRevisionId: 'revision_a' }));

    const active = await run(['beats', 'storyboard', 'status'], { scene: ['scene_a'] });
    expect(active.answer).toEqual({ sceneId: 'scene_a', sceneBeatsRevisionId: 'revision_active' });
    expect(active.projectData.readSceneStoryboardStatuses).toHaveBeenCalledWith(expect.objectContaining({ sceneIds: ['scene_a'] }));

    const several = await run(['beats', 'storyboard', 'status'], { scene: ['scene_a', 'scene_b'] });
    expect(several.answer).toEqual({ scenes: [{ sceneId: 'scene_a', sceneBeatsRevisionId: 'revision_active' }] });
    expect(several.projectData.readSceneStoryboardStatuses).toHaveBeenCalledWith(expect.objectContaining({ sceneIds: ['scene_a', 'scene_b'] }));
  });

  it('refuses --revision with several Scenes, a repeated --scene where one is taken, and a missing --scene', async () => {
    await expect(run(['beats', 'storyboard', 'status'], { scene: ['scene_a', 'scene_b'], revision: 'revision_a' }))
      .rejects.toMatchObject({ code: 'CLI_STORYBOARD_STATUS_REVISION_INVALID' });
    await expect(run(['beats', 'list'], { scene: ['scene_a', 'scene_b'] })).rejects.toMatchObject({ code: 'CLI154' });
    await expect(run(['beats', 'context'], { scene: [] })).rejects.toMatchObject({ code: 'CLI090' });
    await expect(run(['beats', 'storyboard', 'status'], {})).rejects.toMatchObject({ code: 'CLI090' });
  });
});
