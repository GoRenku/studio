import * as THREE from 'three';
import type { StagingFrameState } from './staging-evaluation';
import { faceLikeCamera, verticalFieldOfView } from './camera-view';
import type { StagePick } from './stage-world';

const IDLE = 0x8b8f93;
const SELECTED = 0xf0c552;
const ON_AIR = 0xe5484d;
const FRUSTUM_DEPTH = 0.95;

interface CameraGizmo {
  group: THREE.Group;
  body: THREE.MeshBasicMaterial;
  lines: THREE.LineSegments;
  lineMaterial: THREE.LineBasicMaterial;
  lens: number | null;
}

/** Camera bodies and view outlines drawn in the set view only. */
export class CameraGizmos {
  private readonly gizmos = new Map<string, CameraGizmo>();

  private readonly aspect: number;

  constructor(parent: THREE.Object3D, cameraKeys: string[], aspect: number, register: (mesh: THREE.Object3D, pick: StagePick) => void) {
    this.aspect = aspect;
    for (const key of cameraKeys) {
      const group = new THREE.Group();
      const body = new THREE.MeshBasicMaterial({ color: IDLE });
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.15, 0.28), body);
      box.position.z = 0.1;
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 0.1, 10), body);
      lens.rotation.x = Math.PI / 2;
      lens.position.z = -0.08;
      const lineMaterial = new THREE.LineBasicMaterial({ color: IDLE, transparent: true, opacity: 0.8 });
      const lines = new THREE.LineSegments(new THREE.BufferGeometry(), lineMaterial);
      group.add(box, lens, lines);
      register(box, { kind: 'camera', key });
      register(lens, { kind: 'camera', key });
      parent.add(group);
      this.gizmos.set(key, { group, body, lines, lineMaterial, lens: null });
    }
  }

  update(state: StagingFrameState, selectedCamera: string | null): void {
    for (const [key, gizmo] of this.gizmos) {
      const pose = state.cameras.get(key);
      if (!pose) continue;
      faceLikeCamera(gizmo.group, pose.position, pose.aim);
      const color = key === selectedCamera ? SELECTED : key === state.cutCamera ? ON_AIR : IDLE;
      gizmo.body.color.setHex(color);
      gizmo.lineMaterial.color.setHex(color);
      if (gizmo.lens !== pose.lens) {
        gizmo.lens = pose.lens;
        gizmo.lines.geometry.dispose();
        gizmo.lines.geometry = frustumGeometry(pose.lens, this.aspect);
      }
    }
  }

  dispose(): void {
    for (const gizmo of this.gizmos.values()) {
      gizmo.group.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) object.geometry.dispose();
      });
      gizmo.body.dispose();
      gizmo.lineMaterial.dispose();
    }
  }
}

function frustumGeometry(lens: number, aspect: number): THREE.BufferGeometry {
  const halfHeight = FRUSTUM_DEPTH * Math.tan(verticalFieldOfView(lens, aspect) * Math.PI / 360);
  const halfWidth = halfHeight * aspect;
  const corners = [[-halfWidth, -halfHeight], [halfWidth, -halfHeight], [halfWidth, halfHeight], [-halfWidth, halfHeight]]
    .map(([x, y]) => [x!, y!, -FRUSTUM_DEPTH]);
  const points: number[] = [];
  for (const corner of corners) points.push(0, 0, -0.12, ...corner);
  for (let index = 0; index < 4; index += 1) points.push(...corners[index]!, ...corners[(index + 1) % 4]!);
  // A small roof marks the top of the frame.
  points.push(-halfWidth * 0.4, halfHeight + 0.02, -FRUSTUM_DEPTH, 0, halfHeight + 0.14, -FRUSTUM_DEPTH,
    0, halfHeight + 0.14, -FRUSTUM_DEPTH, halfWidth * 0.4, halfHeight + 0.02, -FRUSTUM_DEPTH);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return geometry;
}
