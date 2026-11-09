import * as THREE from 'three';
import type { CameraPose } from './staging-evaluation';

const SENSOR_WIDTH_MM = 36;

/** Vertical field of view in degrees for a focal length on a 36 mm wide sensor. */
export function verticalFieldOfView(lens: number, aspect: number): number {
  const horizontal = 2 * Math.atan(SENSOR_WIDTH_MM / (2 * lens));
  return 2 * Math.atan(Math.tan(horizontal / 2) / aspect) * 180 / Math.PI;
}

/** The focal length on a 36 mm wide sensor that gives a vertical field of view, in degrees, at an aspect ratio. */
export function lensForVerticalFieldOfView(fieldOfView: number, aspect: number): number {
  return SENSOR_WIDTH_MM / (2 * Math.tan((fieldOfView * Math.PI / 180) / 2) * aspect);
}

const UP = new THREE.Vector3(0, 1, 0);
const orientation = new THREE.Matrix4();

/**
 * Turns an object the way a camera faces: its -Z side toward `aim`. Plain
 * objects' own lookAt turns +Z toward the target instead, which would point a
 * camera marker backwards.
 */
export function faceLikeCamera(object: THREE.Object3D, position: CameraPose['position'], aim: CameraPose['aim']): void {
  object.position.set(...position);
  orientation.lookAt(object.position, new THREE.Vector3(...aim), UP);
  object.quaternion.setFromRotationMatrix(orientation);
}

/** Points a three.js camera the way a staging camera looks. */
export function applyCameraPose(camera: THREE.PerspectiveCamera, pose: CameraPose, aspect: number): void {
  camera.position.set(...pose.position);
  camera.lookAt(...pose.aim);
  camera.aspect = aspect;
  camera.fov = verticalFieldOfView(pose.lens, aspect);
  camera.updateProjectionMatrix();
}
