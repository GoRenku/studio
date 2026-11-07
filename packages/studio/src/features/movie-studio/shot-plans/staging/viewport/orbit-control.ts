import * as THREE from 'three';
import { clamp } from '../scene/motion-math';

/** A camera circling a target point. Angles in radians. */
export interface OrbitView {
  target: THREE.Vector3;
  radius: number;
  theta: number;
  phi: number;
}

/** A plan view from straight above, centred on a floor point. */
export interface TopView {
  centerX: number;
  centerZ: number;
  halfHeight: number;
}

export function initialOrbitView(center: THREE.Vector3, size: number): OrbitView {
  return { target: center.clone().setY(0.9), radius: clamp(size * 0.75, 6, 40), theta: -0.32, phi: 1.05 };
}

export function initialTopView(center: THREE.Vector3, size: number): TopView {
  return { centerX: center.x, centerZ: center.z, halfHeight: clamp(size * 0.45, 4, 30) };
}

export function placeOrbitCamera(camera: THREE.PerspectiveCamera, view: OrbitView, aspect: number): void {
  const { target, radius, theta, phi } = view;
  camera.position.set(
    target.x + radius * Math.sin(phi) * Math.sin(theta),
    target.y + radius * Math.cos(phi),
    target.z + radius * Math.sin(phi) * Math.cos(theta),
  );
  camera.lookAt(target);
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
}

export function placeTopCamera(camera: THREE.OrthographicCamera, view: TopView, aspect: number): void {
  camera.left = -view.halfHeight * aspect;
  camera.right = view.halfHeight * aspect;
  camera.top = view.halfHeight;
  camera.bottom = -view.halfHeight;
  camera.position.set(view.centerX, 60, view.centerZ);
  camera.up.set(0, 0, -1);
  camera.lookAt(view.centerX, 0, view.centerZ);
  camera.updateProjectionMatrix();
}

/** Drag on empty space: orbit, or pan with the right button or Shift. */
export function dragOrbit(view: OrbitView, deltaX: number, deltaY: number, pan: boolean): OrbitView {
  if (!pan) {
    return { ...view, theta: view.theta - deltaX * 0.006, phi: clamp(view.phi - deltaY * 0.006, 0.15, 1.5) };
  }
  const scale = view.radius * 0.0016;
  const right = new THREE.Vector3(Math.cos(view.theta), 0, -Math.sin(view.theta));
  const forward = new THREE.Vector3(-Math.sin(view.theta), 0, -Math.cos(view.theta));
  const target = view.target.clone().addScaledVector(right, -deltaX * scale).addScaledVector(forward, deltaY * scale);
  return { ...view, target };
}

export function dragTop(view: TopView, deltaX: number, deltaY: number, pixelHeight: number): TopView {
  const metresPerPixel = (view.halfHeight * 2) / Math.max(1, pixelHeight);
  return { ...view, centerX: view.centerX - deltaX * metresPerPixel, centerZ: view.centerZ - deltaY * metresPerPixel };
}

export function zoomOrbit(view: OrbitView, wheel: number): OrbitView {
  return { ...view, radius: clamp(view.radius * Math.exp(wheel * 0.0012), 1.5, 120) };
}

export function zoomTop(view: TopView, wheel: number): TopView {
  return { ...view, halfHeight: clamp(view.halfHeight * Math.exp(wheel * 0.0012), 1, 80) };
}
