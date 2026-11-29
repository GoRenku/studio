import { describe, expect, it, vi } from 'vitest';
import { MEDIA_GENERATION_CONTEXT_SECTIONS } from '@gorenku/studio-core/client';
import { showGenerationContext } from './context.js';

/** Stands in for Core: answers one context per target, holding the read's input. */
function contextReader() {
  return vi.fn(async ({ targets, ...input }: { targets: unknown[] }) => ({
    contexts: targets.map((target) => ({ valid: true, ...input, target })),
  }));
}

describe('generation context command', () => {
  it('parses purpose, target, revision, and repeatable Beat scope before delegating once', async () => {
    const readMediaGenerationContexts = contextReader();
    const result = await showGenerationContext({
      flags: {
        purpose: 'scene.storyboard-sheet',
        target: ['scene:scene_1'],
        revision: 'revision_1',
        beat: ['beat_2', 'beat_1'],
      },
      runtime: {
        projectName: 'movie',
        homeDir: '/tmp/home',
        projectDataService: { readMediaGenerationContexts },
      },
    } as never);
    expect(readMediaGenerationContexts).toHaveBeenCalledOnce();
    expect(readMediaGenerationContexts).toHaveBeenCalledWith({
      projectName: 'movie',
      homeDir: '/tmp/home',
      purpose: 'scene.storyboard-sheet',
      targets: [{ kind: 'scene', id: 'scene_1' }],
      sceneStoryboardScope: {
        sceneBeatsRevisionId: 'revision_1',
        beatIds: ['beat_2', 'beat_1'],
      },
    });
    expect(result).toMatchObject({ valid: true, purpose: 'scene.storyboard-sheet', target: { kind: 'scene', id: 'scene_1' } });
  });

  it('does not invent a scope for other purposes', async () => {
    const readMediaGenerationContexts = contextReader();
    await showGenerationContext({
      flags: { purpose: 'cast.profile', target: ['cast:cast_1'] },
      runtime: { projectDataService: { readMediaGenerationContexts } },
    } as never);
    expect(readMediaGenerationContexts).toHaveBeenCalledWith({
      purpose: 'cast.profile',
      targets: [{ kind: 'castMember', id: 'cast_1' }],
    });
  });

  it('preserves the exact Shot Plan dialogue target', async () => {
    const readMediaGenerationContexts = contextReader();
    await showGenerationContext({
      flags: {
        purpose: 'shot-plan.dialogue-audio',
        target: ['shot-plan:shot_plan_1'],
      },
      runtime: { projectDataService: { readMediaGenerationContexts } },
    } as never);
    expect(readMediaGenerationContexts).toHaveBeenCalledWith({
      purpose: 'shot-plan.dialogue-audio',
      targets: [{ kind: 'shotPlan', id: 'shot_plan_1' }],
    });
  });

  it('A3: several targets read in one call and answer {contexts: [...]} in the order given, with the chosen sections', async () => {
    const readMediaGenerationContexts = contextReader();
    const result = await showGenerationContext({
      flags: { purpose: 'cast.profile', target: ['cast:cast_2', 'cast:cast_1'], section: ['media', 'target-context', 'media'] },
      runtime: { projectDataService: { readMediaGenerationContexts } },
    } as never);
    expect(readMediaGenerationContexts).toHaveBeenCalledOnce();
    expect(readMediaGenerationContexts).toHaveBeenCalledWith({
      purpose: 'cast.profile',
      targets: [{ kind: 'castMember', id: 'cast_2' }, { kind: 'castMember', id: 'cast_1' }],
      sections: ['media', 'target-context'],
    });
    expect(result).toEqual({ contexts: [
      expect.objectContaining({ target: { kind: 'castMember', id: 'cast_2' } }),
      expect.objectContaining({ target: { kind: 'castMember', id: 'cast_1' } }),
    ] });
  });

  it('A4: refuses an unknown section before reading, listing the valid names', async () => {
    const readMediaGenerationContexts = contextReader();
    await expect(showGenerationContext({
      flags: { purpose: 'cast.profile', target: ['cast:cast_1'], section: ['prompts'] },
      runtime: { projectDataService: { readMediaGenerationContexts } },
    } as never)).rejects.toMatchObject({
      code: 'CORE_MEDIA_GENERATION_CONTEXT_SECTION_UNKNOWN',
      suggestion: `Use one of: ${Object.keys(MEDIA_GENERATION_CONTEXT_SECTIONS).join(', ')}.`,
    });
    expect(readMediaGenerationContexts).not.toHaveBeenCalled();
  });

  it('A4: --list-sections lists each section with its report keys, and takes no other context flag', async () => {
    const readMediaGenerationContexts = contextReader();
    const runtime = { projectDataService: { readMediaGenerationContexts } };
    await expect(showGenerationContext({ flags: { listSections: true }, runtime } as never)).resolves.toEqual({
      sections: Object.entries(MEDIA_GENERATION_CONTEXT_SECTIONS).map(([name, reportKeys]) => ({ name, reportKeys })),
    });
    await expect(showGenerationContext({ flags: { listSections: true, target: ['cast:cast_1'] }, runtime } as never))
      .rejects.toMatchObject({ code: 'CLI001' });
    expect(readMediaGenerationContexts).not.toHaveBeenCalled();
  });
});
