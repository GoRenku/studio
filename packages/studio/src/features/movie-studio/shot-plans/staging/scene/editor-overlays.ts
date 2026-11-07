import * as THREE from 'three';
import type { StageFigure } from './staging-entities';
import type { StagingFrameState } from './staging-evaluation';

const PATH_COLOR = 0xf0c552;
const RING_COLOR = 0xd9dde0;

/** Walking paths, mark rings and the selection ring, drawn in the set view only. */
export class EditorOverlays {
  private readonly group = new THREE.Group();
  private readonly selection: THREE.Mesh;
  private readonly materials: THREE.Material[] = [];

  constructor(parent: THREE.Object3D, figures: StageFigure[]) {
    parent.add(this.group);
    const pathMaterial = new THREE.LineDashedMaterial({ color: PATH_COLOR, dashSize: 0.18, gapSize: 0.12, transparent: true, opacity: 0.85 });
    const ringMaterial = new THREE.MeshBasicMaterial({ color: RING_COLOR, transparent: true, opacity: 0.7, side: THREE.DoubleSide });
    this.materials.push(pathMaterial, ringMaterial);
    for (const figure of figures) {
      const points = figure.marks.flatMap((mark) => mark.position ? [new THREE.Vector3(mark.position[0], 0.02, mark.position[1])] : []);
      if (points.length < 2) continue;
      const path = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), pathMaterial);
      path.computeLineDistances();
      this.group.add(path);
      for (const point of points) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.2, 28), ringMaterial);
        ring.rotation.x = -Math.PI / 2;
        ring.position.copy(point);
        this.group.add(ring);
      }
    }
    const selectionMaterial = new THREE.MeshBasicMaterial({ color: PATH_COLOR, side: THREE.DoubleSide });
    this.materials.push(selectionMaterial);
    this.selection = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.4, 36), selectionMaterial);
    this.selection.rotation.x = -Math.PI / 2;
    this.selection.visible = false;
    this.group.add(this.selection);
  }

  /** Rings the selected figure or object on the floor. */
  update(state: StagingFrameState, selectedKey: string | null): void {
    const figure = selectedKey ? state.figures.get(selectedKey) : undefined;
    const object = selectedKey ? state.objects.get(selectedKey) : undefined;
    const at = figure ? [figure.x, figure.z] : object ? [object.position[0], object.position[2]] : null;
    this.selection.visible = at !== null;
    if (at) this.selection.position.set(at[0]!, 0.025, at[1]!);
  }

  dispose(): void {
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Line) object.geometry.dispose();
    });
    for (const material of this.materials) material.dispose();
    this.group.removeFromParent();
  }
}
