import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fictionalResolved } from '../staging-fixtures';
import { StageWorld } from './stage-world';

function deferredTexture() {
  let resolve!: (texture: THREE.Texture) => void;
  let reject!: (error: Error) => void;
  vi.spyOn(THREE.TextureLoader.prototype, 'loadAsync').mockReturnValue(new Promise<THREE.Texture>((loaded, failed) => { resolve = loaded; reject = failed; }));
  return { resolve, reject };
}

describe('staging image cards', () => {
  afterEach(() => vi.restoreAllMocks());

  it('notifies both viewports after a delayed texture updates its material', async () => {
    const loading = deferredTexture();
    const world = new StageWorld(fictionalResolved(), { editor: false });
    const setView = vi.fn();
    const monitor = vi.fn();
    const unsubscribe = world.onRedraw(setView);
    world.onRedraw(monitor);
    expect(setView).not.toHaveBeenCalled();
    const texture = new THREE.Texture();
    loading.resolve(texture);
    await world.ready();
    expect(setView).toHaveBeenCalledOnce();
    expect(monitor).toHaveBeenCalledOnce();
    const image = world.pickables.find((object) => object instanceof THREE.Mesh && object.material instanceof THREE.MeshLambertMaterial && object.material.map === texture);
    expect(image).toBeDefined();
    expect(texture.colorSpace).toBe(THREE.SRGBColorSpace);
    unsubscribe();
    const dispose = vi.spyOn(texture, 'dispose');
    world.dispose();
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('disposes textures that arrive after the world closes without requesting a redraw', async () => {
    const loading = deferredTexture();
    const world = new StageWorld(fictionalResolved(), { editor: false });
    const redraw = vi.fn();
    world.onRedraw(redraw);
    world.dispose();
    const texture = new THREE.Texture();
    const dispose = vi.spyOn(texture, 'dispose');
    loading.resolve(texture);
    await world.ready();
    expect(dispose).toHaveBeenCalledOnce();
    expect(redraw).not.toHaveBeenCalled();
  });

  it('reports a failed image load to previews and recording readiness', async () => {
    const loading = deferredTexture();
    const world = new StageWorld(fictionalResolved(), { editor: false });
    const redraw = vi.fn();
    const unsubscribe = world.onRedraw(redraw);
    unsubscribe();
    loading.reject(new Error('Image unavailable'));
    await expect(world.ready()).rejects.toThrow('An image card could not be loaded.');
    expect(redraw).not.toHaveBeenCalled();
    world.dispose();
  });
});
