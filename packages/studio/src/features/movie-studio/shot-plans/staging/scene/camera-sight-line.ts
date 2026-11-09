import * as THREE from 'three';
import type { StagingFrameState } from './staging-evaluation';

const COLOR = 0xf0c552;
/** How far the line reaches when the camera looks at nothing in the set. */
const OPEN_LENGTH = 15;

/**
 * The selected camera's line of sight in the set view: from the camera along
 * the middle of its frame to the first thing it meets, with a dot there.
 */
export class CameraSightLine {
  private readonly line: THREE.Line;

  private readonly material: THREE.LineBasicMaterial;

  private readonly dot: THREE.Mesh;

  private readonly raycaster = new THREE.Raycaster();

  private readonly surfaces: THREE.Object3D;

  constructor(parent: THREE.Object3D, surfaces: THREE.Object3D) {
    this.surfaces = surfaces;
    this.material = new THREE.LineBasicMaterial({ color: COLOR, transparent: true, opacity: 0.9 });
    this.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), this.material);
    this.dot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), new THREE.MeshBasicMaterial({ color: COLOR }));
    this.line.visible = false;
    this.dot.visible = false;
    // Only the set and the stand-ins stop the line; editor drawings are on another layer.
    this.raycaster.layers.set(0);
    parent.add(this.line, this.dot);
  }

  update(state: StagingFrameState, selectedCamera: string | null): void {
    const pose = selectedCamera ? state.cameras.get(selectedCamera) : undefined;
    const direction = pose ? new THREE.Vector3(...pose.aim).sub(new THREE.Vector3(...pose.position)) : null;
    if (!pose || !direction || direction.lengthSq() === 0) {
      this.line.visible = false;
      this.dot.visible = false;
      return;
    }
    const origin = new THREE.Vector3(...pose.position);
    direction.normalize();
    this.raycaster.set(origin, direction);
    this.raycaster.far = OPEN_LENGTH;
    const hit = this.raycaster.intersectObject(this.surfaces, true)[0];
    const end = hit ? hit.point : origin.clone().addScaledVector(direction, OPEN_LENGTH);
    (this.line.geometry as THREE.BufferGeometry).setFromPoints([origin, end]);
    this.line.visible = true;
    this.dot.position.copy(end);
    this.dot.visible = Boolean(hit);
  }

  dispose(): void {
    this.line.geometry.dispose();
    this.material.dispose();
    this.dot.geometry.dispose();
    (this.dot.material as THREE.Material).dispose();
  }
}
