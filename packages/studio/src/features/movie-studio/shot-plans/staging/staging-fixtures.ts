import type { ShotPlanStaging } from '@gorenku/studio-core/client';
import type { StudioResolvedStaging } from '@/services/shot-plan-staging/contracts';

/** A small fictional staging: two figures, a fixed camera that moves, a following camera and an image card. */
export function fictionalStaging(): ShotPlanStaging {
  return {
    frameRate: { numerator: 24, denominator: 1 },
    frameCount: 240,
    output: { width: 1280, height: 720 },
    locationId: null,
    cast: [{ castMemberId: 'cast_ferryman', marks: [
      { id: 'ferryman-start', frame: 0, position: [0, 0], facing: 0, body: 'stand' },
      { id: 'ferryman-walk', frame: 48, position: [0, -4] },
      { id: 'ferryman-sit', frame: 96, body: 'sit', blendFrames: 24 },
    ] }],
    extras: [{ key: 'lantern-keeper', label: 'Lantern keeper', standIn: { height: 1.6, color: '#299F94', details: [] }, marks: [
      { id: 'keeper-start', frame: 0, position: [2, -4], facing: 90, lookAt: { kind: 'cast', castMemberId: 'cast_ferryman' } },
    ] }],
    props: [],
    dressing: [{ key: 'chart', label: 'Chart', imageCard: { assetFileId: 'asset_file_chart', size: [1, 0.7], unrollFrom: 'south' }, marks: [
      { id: 'chart-rolled', frame: 0, position: [0, 1, 0], unroll: 0 },
      { id: 'chart-open', frame: 24, unroll: 1 },
    ] }],
    cameras: [
      { key: 'wide', label: 'Wide', lens: 30, placement: { kind: 'fixed', position: [0, 2, 6], aim: [0, 1, 0] }, marks: [
        { id: 'wide-hold', frame: 120, position: [0, 2, 6], aim: [0, 1, 0], lens: 30 },
        { id: 'wide-push', frame: 168, position: [0, 2, 3], lens: 50 },
      ] },
      { key: 'follow', label: 'Follow', lens: 35, marks: [], placement: {
        kind: 'follow', subjects: [{ kind: 'cast', castMemberId: 'cast_ferryman' }], heading: 0, distance: 5, height: 3, aimHeight: 1, lookAhead: 1,
      } },
    ],
    cuts: [{ id: 'open', frame: 0, camera: 'wide' }, { id: 'walk', frame: 24, camera: 'follow' }, { id: 'back', frame: 120, camera: 'wide' }],
    dialogue: [{ id: 'line', speaker: { kind: 'cast', castMemberId: 'cast_ferryman' }, startFrame: 30, endFrame: 60, text: 'Mind the current.' }],
    description: '',
  };
}

export function fictionalResolved(staging = fictionalStaging()): StudioResolvedStaging {
  return {
    version: 1,
    staging,
    location: null,
    castStandIns: [{ castMemberId: 'cast_ferryman', name: 'Ferryman', version: 1, standIn: { height: 1.8, color: '#DCA637', details: [] } }],
    propStandIns: [],
    assetFiles: [{ assetFileId: 'asset_file_chart', mediaKind: 'image', projectRelativePath: 'chart.png', mimeType: 'image/png', url: '/chart.png' }],
  };
}
