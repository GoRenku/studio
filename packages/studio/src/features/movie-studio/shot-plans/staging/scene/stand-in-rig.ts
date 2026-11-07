import * as THREE from 'three';
import type { CastStandIn, CastStandInDetail } from '@gorenku/studio-core/client';
import type { FigurePose } from './figure-motion';
import type { StageMaterials } from './set-blocks';
import { figureDimensions, type FigureDimensions } from './stand-in-poses';

/** The jointed blocky figure of one stand-in. */
export interface StandInRig {
  root: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  shoulders: [THREE.Group, THREE.Group];
  elbows: [THREE.Group, THREE.Group];
  hips: [THREE.Group, THREE.Group];
  knees: [THREE.Group, THREE.Group];
  meshes: THREE.Mesh[];
  dimensions: FigureDimensions;
}

/** A box hanging down from its pivot. */
const hanging = (width: number, height: number, depth: number) => new THREE.BoxGeometry(width, height, depth).translate(0, -height / 2, 0);
/** A box standing up from its pivot. */
const standing = (width: number, height: number, depth: number) => new THREE.BoxGeometry(width, height, depth).translate(0, height / 2, 0);

export function buildStandInRig(standIn: CastStandIn, materials: StageMaterials): StandInRig {
  const d = figureDimensions(standIn.height);
  const body = materials.surface(standIn.color);
  const shade = materials.surface(`#${new THREE.Color(standIn.color).multiplyScalar(0.62).getHexString()}`);
  const meshes: THREE.Mesh[] = [];
  const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, position?: [number, number, number], edges = true) => {
    const mesh = new THREE.Mesh(geometry, material);
    if (position) mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (edges) mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 35), materials.edges));
    parent.add(mesh);
    meshes.push(mesh);
    return mesh;
  };
  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.position.y = d.legLength;
  root.add(pelvis);
  const torso = new THREE.Group();
  pelvis.add(torso);
  const neck = new THREE.Group();
  neck.position.y = d.torso + d.neck;
  torso.add(neck);
  const head = new THREE.Group();
  head.rotation.order = 'YXZ';
  neck.add(head);
  add(torso, standing(d.shoulderWidth * 0.86, d.torso, d.depth), body);
  add(pelvis, new THREE.BoxGeometry(d.hipWidth + d.legThickness, d.legThickness * 1.1, d.depth * 0.92), body);
  add(head, standing(d.head * 0.78, d.head, d.head * 0.86), body);
  // A dark band marks the eyes, so the figure's facing reads at a glance.
  add(head, new THREE.BoxGeometry(d.head * 0.6, d.head * 0.1, 0.012), materials.surface('#1d2023'), [0, d.head * 0.63, -d.head * 0.43 - 0.006], false);
  const shoulders: THREE.Group[] = [];
  const elbows: THREE.Group[] = [];
  const hips: THREE.Group[] = [];
  const knees: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * d.shoulderWidth / 2, d.torso * 0.93, 0);
    torso.add(shoulder);
    const elbow = new THREE.Group();
    elbow.position.y = -d.upperArm;
    shoulder.add(elbow);
    const hip = new THREE.Group();
    hip.position.set(side * d.hipWidth / 2, 0, 0);
    pelvis.add(hip);
    const knee = new THREE.Group();
    knee.position.y = -d.thigh;
    hip.add(knee);
    add(shoulder, hanging(d.armThickness, d.upperArm, d.armThickness), body);
    add(elbow, hanging(d.armThickness * 0.92, d.forearm + d.armThickness * 0.5, d.armThickness * 0.92), body);
    add(hip, hanging(d.legThickness, d.thigh, d.legThickness), body);
    add(knee, hanging(d.legThickness * 0.92, d.shin - d.legThickness * 0.45, d.legThickness * 0.92), body);
    add(knee, new THREE.BoxGeometry(d.legThickness * 0.96, d.legThickness * 0.45, d.legThickness * 1.75), shade, [0, -d.shin + d.legThickness * 0.22, -d.legThickness * 0.38]);
    shoulders.push(shoulder);
    elbows.push(elbow);
    hips.push(hip);
    knees.push(knee);
  }
  for (const detail of standIn.details) {
    STAND_IN_DETAILS[detail]({ head, torso, d, materials, shade, add });
  }
  return {
    root, pelvis, torso, head,
    shoulders: shoulders as [THREE.Group, THREE.Group],
    elbows: elbows as [THREE.Group, THREE.Group],
    hips: hips as [THREE.Group, THREE.Group],
    knees: knees as [THREE.Group, THREE.Group],
    meshes,
    dimensions: d,
  };
}

interface DetailParts {
  head: THREE.Group;
  torso: THREE.Group;
  d: FigureDimensions;
  materials: StageMaterials;
  shade: THREE.Material;
  add: (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, position?: [number, number, number], edges?: boolean) => THREE.Mesh;
}

/** One shape per stand-in detail; the list is closed by the Core schema. */
const STAND_IN_DETAILS: Record<CastStandInDetail, (parts: DetailParts) => void> = {
  beard: ({ head, d, materials, add }) => add(head, new THREE.BoxGeometry(d.head * 0.62, d.head * 0.3, d.head * 0.3), materials.surface('#4A4033'), [0, d.head * 0.15, -d.head * 0.32]),
  goatee: ({ head, d, materials, add }) => add(head, new THREE.BoxGeometry(d.head * 0.22, d.head * 0.26, d.head * 0.2), materials.surface('#908A79'), [0, d.head * 0.1, -d.head * 0.4]),
  crown: ({ head, d, materials, add }) => add(head, new THREE.CylinderGeometry(d.head * 0.5, d.head * 0.47, d.head * 0.3, 10, 1, true), materials.surface('#B9994F', true), [0, d.head * 1.05, 0]),
  apron: ({ torso, d, materials, add }) => add(torso, new THREE.BoxGeometry(d.shoulderWidth * 0.6, d.torso * 1.05, 0.02), materials.surface('#4B3B2C'), [0, d.torso * 0.3, -d.depth / 2 - 0.012]),
  longHair: ({ head, d, shade, add }) => add(head, new THREE.BoxGeometry(d.head * 0.84, d.head * 0.62, d.head * 0.5), shade, [0, d.head * 0.62, d.head * 0.26]),
  hat: ({ head, d, materials, add }) => {
    add(head, new THREE.CylinderGeometry(d.head * 0.72, d.head * 0.72, d.head * 0.06, 14), materials.surface('#3E3A33'), [0, d.head * 1.0, 0]);
    add(head, new THREE.CylinderGeometry(d.head * 0.4, d.head * 0.44, d.head * 0.34, 14), materials.surface('#3E3A33'), [0, d.head * 1.18, 0]);
  },
  helmet: ({ head, d, materials, add }) => add(head, new THREE.CylinderGeometry(d.head * 0.44, d.head * 0.5, d.head * 0.32, 10), materials.surface('#8B9298'), [0, d.head * 0.98, 0]),
};

export function applyFigurePose(rig: StandInRig, pose: FigurePose): void {
  rig.root.position.set(pose.x, 0, pose.z);
  rig.root.rotation.y = pose.facing;
  rig.pelvis.position.y = pose.pelvisY;
  rig.torso.rotation.set(...pose.torso);
  rig.head.rotation.set(...pose.head);
  for (const side of [0, 1] as const) {
    rig.shoulders[side].rotation.set(pose.shoulders[side][0], 0, pose.shoulders[side][1]);
    rig.elbows[side].rotation.x = pose.elbows[side];
    rig.hips[side].rotation.x = pose.hips[side];
    rig.knees[side].rotation.x = pose.knees[side];
  }
}
