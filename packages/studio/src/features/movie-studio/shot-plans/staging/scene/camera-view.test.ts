import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyCameraPose, faceLikeCamera } from './camera-view';

describe('camera markers', () => {
  it('face the same way as the camera they stand for', () => {
    const pose = { position: [0, 2.2, 5.6] as [number, number, number], aim: [0, 1.3, -0.3] as [number, number, number], lens: 32 };
    const marker = new THREE.Group();
    faceLikeCamera(marker, pose.position, pose.aim);
    const camera = new THREE.PerspectiveCamera();
    applyCameraPose(camera, pose, 16 / 9);
    const markerForward = new THREE.Vector3(0, 0, -1).applyQuaternion(marker.quaternion);
    const cameraForward = camera.getWorldDirection(new THREE.Vector3());
    expect(markerForward.distanceTo(cameraForward)).toBeLessThan(1e-6);
    // A master camera south of the table looks north, toward -z.
    expect(markerForward.z).toBeLessThan(-0.9);
  });

  it('turns a close-up marker toward the figure it frames', () => {
    const marker = new THREE.Group();
    faceLikeCamera(marker, [-0.95, 1.44, 0.7], [1.25, 1.31, 0.45]);
    expect(new THREE.Vector3(0, 0, -1).applyQuaternion(marker.quaternion).x).toBeGreaterThan(0.9);
  });
});
