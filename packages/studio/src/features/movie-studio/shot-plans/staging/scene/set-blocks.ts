import * as THREE from 'three';
import type { SetBlock } from '@gorenku/studio-core/client';
import { DEGREES } from './motion-math';

/** Shared materials of one stage; colors are cached so blocks of a color share one material. */
export class StageMaterials {
  readonly edges = new THREE.LineBasicMaterial({ color: 0x14181b, transparent: true, opacity: 0.78 });
  private readonly cache = new Map<string, THREE.Material>();

  surface(color: string, doubleSided = false): THREE.Material {
    const key = `${color}:${doubleSided}`;
    let material = this.cache.get(key);
    if (!material) {
      material = new THREE.MeshLambertMaterial({ color: new THREE.Color(color), side: doubleSided ? THREE.DoubleSide : THREE.FrontSide });
      this.cache.set(key, material);
    }
    return material;
  }

  dispose(): void {
    this.edges.dispose();
    for (const material of this.cache.values()) material.dispose();
    this.cache.clear();
  }
}

/** Geometry for one block shape, centred on its position. */
const BLOCK_GEOMETRY: Record<SetBlock['shape'], (size: SetBlock['size']) => THREE.BufferGeometry> = {
  box: ([width, height, depth]) => new THREE.BoxGeometry(width, height, depth),
  cylinder: ([width, height, depth]) => new THREE.CylinderGeometry(width / 2, width / 2, height, 18).scale(1, 1, depth / width),
  sphere: ([width, height, depth]) => new THREE.SphereGeometry(0.5, 18, 12).scale(width, height, depth),
  wedge: ([width, height, depth]) => wedgeGeometry(width, height, depth),
};

/** Adds one block, with outlined edges, to `parent`. */
export function addBlockMesh(parent: THREE.Object3D, block: SetBlock, materials: StageMaterials): THREE.Mesh {
  const geometry = BLOCK_GEOMETRY[block.shape](block.size);
  const mesh = new THREE.Mesh(geometry, materials.surface(block.color, block.shape === 'wedge'));
  mesh.position.set(...block.position);
  mesh.rotation.y = (block.yaw ?? 0) * DEGREES;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  if (block.shape !== 'sphere') {
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 35), materials.edges));
  }
  parent.add(mesh);
  return mesh;
}

/** A ramp that is full height at its north (-z) side and meets the floor at its south side. */
function wedgeGeometry(width: number, height: number, depth: number): THREE.BufferGeometry {
  const x = width / 2;
  const y = height / 2;
  const z = depth / 2;
  const points = [
    [-x, -y, -z], [-x, -y, z], [-x, y, -z],
    [x, -y, -z], [x, -y, z], [x, y, -z],
  ];
  const faces = [
    [0, 1, 2], [3, 5, 4],
    [0, 3, 4], [0, 4, 1],
    [0, 2, 5], [0, 5, 3],
    [1, 4, 5], [1, 5, 2],
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(faces.flat().flatMap((index) => points[index]!), 3));
  geometry.computeVertexNormals();
  return geometry;
}
