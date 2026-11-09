import { describe, expect, it } from 'vitest';
import { parseStudioSelection } from './selection-validation.js';

describe('Studio selection validation', () => {
  it('preserves the Previs detail tab in the parsed selection', () => {
    const selection = {
      type: 'scene',
      id: 'scene_opening',
      sceneTab: 'shotPlans',
      shotPlanId: 'plan_previs',
      shotPlanTab: 'previs',
    };
    expect(parseStudioSelection(selection)).toEqual({ valid: true, selection });
  });

  it('rejects individual Shot focus on the Previs detail tab', () => {
    expect(parseStudioSelection({
      type: 'scene',
      id: 'scene_opening',
      sceneTab: 'shotPlans',
      shotPlanId: 'plan_previs',
      shotPlanTab: 'previs',
      shotId: 'shot_wide',
    })).toMatchObject({
      valid: false,
      issues: [{ code: 'STUDIO_COORDINATION040', location: { path: ['shotId'] } }],
    });
  });

  it('reads complete nested Shot Plan selection state', () => {
    expect(
      parseStudioSelection({
        type: 'scene',
        id: 'scene_opening',
        sceneTab: 'shotPlans',
        shotPlanId: 'plan_primary',
        shotId: 'shot_wide',
      })
    ).toEqual({
      valid: true,
      selection: {
        type: 'scene',
        id: 'scene_opening',
        sceneTab: 'shotPlans',
        shotPlanId: 'plan_primary',
        shotId: 'shot_wide',
      },
    });
  });

  it.each([
    ['a number', 123],
    ['a blank string', '   '],
    ['an array', ['plan_primary']],
    ['an object', { id: 'plan_primary' }],
  ])('rejects shotPlanId when it is %s', (_label, shotPlanId) => {
    const result = parseStudioSelection({
      type: 'scene',
      id: 'scene_opening',
      sceneTab: 'shotPlans',
      shotPlanId,
    });

    expect(result).toMatchObject({
      valid: false,
      issues: [
        {
          code: 'STUDIO_COORDINATION005',
          location: { path: ['shotPlanId'] },
        },
      ],
    });
  });

  it('enforces nested Scene selection relationships structurally', () => {
    expect(
      parseStudioSelection({
        type: 'scene',
        id: 'scene_opening',
        sceneTab: 'narrative',
        shotPlanId: 'plan_primary',
      })
    ).toMatchObject({
      valid: false,
      issues: [{ code: 'STUDIO_COORDINATION039' }],
    });
    expect(
      parseStudioSelection({
        type: 'scene',
        id: 'scene_opening',
        sceneTab: 'shotPlans',
        shotId: 'shot_wide',
      })
    ).toMatchObject({
      valid: false,
      issues: [{ code: 'STUDIO_COORDINATION040' }],
    });
    expect(parseStudioSelection({
      type: 'scene',
      id: 'scene_opening',
      sceneTab: 'shotPlans',
      shotPlanId: 'plan_primary',
      shotPlanTab: 'assetFiles',
      shotId: 'shot_wide',
    })).toMatchObject({
      valid: false,
      issues: [{ code: 'STUDIO_COORDINATION040', location: { path: ['shotId'] } }],
    });
  });

  it('accepts a Previs revision and coverage video only on the Previs tab', () => {
    const previs = { type: 'scene', id: 'scene_opening', sceneTab: 'shotPlans', shotPlanId: 'plan_staged', shotPlanTab: 'previs' };
    expect(parseStudioSelection({ ...previs, previsRevisionId: 'previs_revision_2', previsCoverageVideoId: 'previs_coverage_whisper' }))
      .toMatchObject({ valid: true, selection: { previsRevisionId: 'previs_revision_2', previsCoverageVideoId: 'previs_coverage_whisper' } });
    expect(parseStudioSelection({ ...previs, shotPlanTab: 'staging', previsRevisionId: 'previs_revision_2' }))
      .toMatchObject({ valid: false, issues: [{ code: 'STUDIO_COORDINATION041', location: { path: ['shotPlanTab'] } }] });
    expect(parseStudioSelection({ ...previs, previsCoverageVideoId: 'previs_coverage_whisper' }))
      .toMatchObject({ valid: false, issues: [{ code: 'STUDIO_COORDINATION041', location: { path: ['previsRevisionId'] } }] });
  });

  it('accepts the exact Shot Plan Assets and Audio selections and rejects unknown detail tabs', () => {
    expect(parseStudioSelection({
      type: 'scene',
      id: 'scene_opening',
      sceneTab: 'shotPlans',
      shotPlanId: 'plan_primary',
      shotPlanTab: 'audio',
    })).toEqual({
      valid: true,
      selection: {
        type: 'scene',
        id: 'scene_opening',
        sceneTab: 'shotPlans',
        shotPlanId: 'plan_primary',
        shotPlanTab: 'audio',
      },
    });
    expect(parseStudioSelection({
      type: 'scene',
      id: 'scene_opening',
      sceneTab: 'shotPlans',
      shotPlanId: 'plan_primary',
      shotPlanTab: 'assetFiles',
    })).toEqual({
      valid: true,
      selection: {
        type: 'scene',
        id: 'scene_opening',
        sceneTab: 'shotPlans',
        shotPlanId: 'plan_primary',
        shotPlanTab: 'assetFiles',
      },
    });
    expect(parseStudioSelection({
      type: 'scene',
      id: 'scene_opening',
      sceneTab: 'shotPlans',
      shotPlanId: 'plan_primary',
      shotPlanTab: 'unknown',
    })).toMatchObject({ valid: false, issues: [{ code: 'STUDIO_COORDINATION005' }] });
  });
});
