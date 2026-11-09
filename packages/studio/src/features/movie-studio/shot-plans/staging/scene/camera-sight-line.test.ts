import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CameraSightLine } from './camera-sight-line';
import type { StagingFrameState } from './staging-evaluation';

function stateWith(position: [number, number, number], aim: [number, number, number]): StagingFrameState {
  return { cameras: new Map([['close', { position, aim, lens: 50 }]]) } as unknown as StagingFrameState;
}

describe('camera sight line', () => {
  it('runs from the selected camera to the first thing it looks at', () => {
    const scene = new THREE.Scene();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 0.2), new THREE.MeshBasicMaterial());
    wall.position.set(0, 1.5, -5);
    scene.add(wall);
    scene.updateMatrixWorld();
    const editor = new THREE.Group();
    const sight = new CameraSightLine(editor, scene);
    sight.update(stateWith([0, 1.5, 0], [0, 1.5, -2]), 'close');
    const [line, dot] = editor.children as [THREE.Line, THREE.Mesh];
    expect(line.visible).toBe(true);
    expect(dot.visible).toBe(true);
    expect(dot.position.z).toBeCloseTo(-4.9, 5);
    sight.update(stateWith([0, 1.5, 0], [0, 1.5, -2]), null);
    expect(line.visible).toBe(false);
    sight.dispose();
  });

  it('reaches into open space when the camera looks at nothing', () => {
    const editor = new THREE.Group();
    const sight = new CameraSightLine(editor, new THREE.Scene());
    sight.update(stateWith([0, 1.5, 0], [0, 1.5, 2]), 'close');
    const [line, dot] = editor.children as [THREE.Line, THREE.Mesh];
    expect(line.visible).toBe(true);
    expect(dot.visible).toBe(false);
    sight.dispose();
  });
});
