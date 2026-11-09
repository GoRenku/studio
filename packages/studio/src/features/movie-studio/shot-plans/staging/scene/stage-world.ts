import * as THREE from 'three';
import type { SetBlock, StagingCardEdge, StagingDressing } from '@gorenku/studio-core/client';
import type { StudioResolvedStaging } from '@/services/shot-plan-staging/contracts';
import { CameraGizmos } from './camera-gizmos';
import { CameraSightLine } from './camera-sight-line';
import { EditorOverlays } from './editor-overlays';
import { addBlockMesh, StageMaterials } from './set-blocks';
import { applyFigurePose, buildStandInRig, type StandInRig } from './stand-in-rig';
import { stageFigures, type StageFigure } from './staging-entities';
import type { StagingFrameState } from './staging-evaluation';

/** What a click in the set view landed on. */
export type StagePick = { kind: 'figure' | 'object' | 'camera' | 'setPiece'; key: string };

/** Objects on this layer show in the set view and never in the camera window or recording. */
export const EDITOR_LAYER = 1;

const CARD_EDGE_ANGLES: Record<StagingCardEdge, number> = { south: 0, north: Math.PI, east: Math.PI / 2, west: -Math.PI / 2 };

interface ImageCardModel {
  pivot: THREE.Group;
  sheet: THREE.Group;
  roll: THREE.Mesh;
  depth: number;
  edgeAngle: number;
}

interface ObjectModel {
  group: THREE.Group;
  card: ImageCardModel | null;
}

/**
 * The three.js scene of one resolved staging: set, stand-ins, props and
 * dressing. The set view, the camera window and the recorder all render it.
 */
export class StageWorld {
  readonly scene = new THREE.Scene();
  readonly pickables: THREE.Object3D[] = [];
  readonly setPieces = new Map<string, THREE.Group>();
  private readonly materials = new StageMaterials();
  private readonly rigs = new Map<string, StandInRig>();
  private readonly objects = new Map<string, ObjectModel>();
  private readonly textures: THREE.Texture[] = [];
  private readonly imageMaterials: THREE.Material[] = [];
  private readonly loading: Promise<unknown>[] = [];
  private readonly redrawListeners = new Set<() => void>();
  private loadingError: Error | null = null;
  private disposed = false;
  private readonly gizmos: CameraGizmos | null = null;
  private readonly sightLine: CameraSightLine | null = null;
  private overlays: EditorOverlays | null = null;
  private readonly editorRoot: THREE.Group | null = null;

  constructor(resolved: StudioResolvedStaging, options: { editor: boolean }) {
    const { staging } = resolved;
    const aspect = staging.output.width / staging.output.height;
    this.addLights(resolved);
    for (const object of resolved.location?.layout.objects ?? []) {
      const group = this.blockGroup(object.blocks, { kind: 'setPiece', key: object.key });
      this.setPieces.set(object.key, group);
      this.scene.add(group);
    }
    for (const figure of stageFigures(resolved)) {
      const rig = buildStandInRig(figure.standIn, this.materials);
      for (const mesh of rig.meshes) this.register(mesh, { kind: 'figure', key: figure.key });
      this.rigs.set(figure.key, rig);
      this.scene.add(rig.root);
    }
    const propBlocks = new Map(resolved.propStandIns.map((entry) => [entry.propId, entry.standIn.blocks]));
    for (const prop of staging.props) {
      const key = `prop:${prop.propId}`;
      this.addObject(key, { group: this.blockGroup(propBlocks.get(prop.propId)!, { kind: 'object', key }), card: null });
    }
    const imageUrls = new Map(resolved.assetFiles.map((file) => [file.assetFileId, file.url]));
    for (const dressing of staging.dressing) {
      const key = `dressing:${dressing.key}`;
      this.addObject(key, dressing.imageCard
        ? this.imageCard(dressing as Required<Pick<StagingDressing, 'imageCard'>>, imageUrls.get(dressing.imageCard.assetFileId)!, key)
        : { group: this.blockGroup(dressing.blocks!, { kind: 'object', key }), card: null });
    }
    if (options.editor) {
      this.editorRoot = new THREE.Group();
      this.scene.add(this.editorRoot);
      this.gizmos = new CameraGizmos(this.editorRoot, staging.cameras.map((camera) => camera.key), aspect, (mesh, pick) => this.register(mesh, pick));
      this.sightLine = new CameraSightLine(this.editorRoot, this.scene);
      this.setFigurePaths(stageFigures(resolved));
    }
  }

  /** Redraws walking paths and mark rings after marks change, without rebuilding the stage. */
  setFigurePaths(figures: StageFigure[]): void {
    if (!this.editorRoot) return;
    this.overlays?.dispose();
    this.overlays = new EditorOverlays(this.editorRoot, figures);
    this.editorRoot.traverse((object) => object.layers.set(EDITOR_LAYER));
  }

  /** Resolves once every image card texture has loaded, or rejects if a card failed. */
  ready(): Promise<void> {
    return Promise.all(this.loading).then(() => {
      if (this.loadingError) throw this.loadingError;
    });
  }

  /** Image cards may finish loading while the editor is paused. */
  onRedraw(listener: () => void): () => void {
    this.redrawListeners.add(listener);
    return () => { this.redrawListeners.delete(listener); };
  }

  apply(state: StagingFrameState, editor?: { selectedKey: string | null; selectedCamera: string | null }): void {
    for (const [key, rig] of this.rigs) {
      const pose = state.figures.get(key);
      if (pose) applyFigurePose(rig, pose);
    }
    for (const [key, model] of this.objects) {
      const pose = state.objects.get(key);
      if (!pose) continue;
      model.group.position.set(...pose.position);
      if (model.card) {
        model.card.pivot.rotation.y = model.card.edgeAngle + pose.yaw;
        const unroll = Math.max(0.02, pose.unroll);
        model.card.sheet.scale.z = unroll;
        model.card.roll.position.z = model.card.depth / 2 - model.card.depth * unroll;
      } else {
        model.group.rotation.y = pose.yaw;
      }
    }
    this.gizmos?.update(state, editor?.selectedCamera ?? null);
    this.sightLine?.update(state, editor?.selectedCamera ?? null);
    this.overlays?.update(state, editor?.selectedKey ?? null);
  }

  /** Finds what a raycast hit belongs to. */
  pickOf(object: THREE.Object3D | null): StagePick | null {
    for (let current = object; current; current = current.parent) {
      const pick = current.userData.stagePick as StagePick | undefined;
      if (pick) return pick;
    }
    return null;
  }

  dispose(): void {
    this.disposed = true;
    this.redrawListeners.clear();
    this.gizmos?.dispose();
    this.sightLine?.dispose();
    this.overlays?.dispose();
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) object.geometry.dispose();
    });
    for (const texture of this.textures) texture.dispose();
    for (const material of this.imageMaterials) material.dispose();
    this.materials.dispose();
  }

  private register(mesh: THREE.Object3D, pick: StagePick): void {
    mesh.userData.stagePick = pick;
    this.pickables.push(mesh);
  }

  private addObject(key: string, model: ObjectModel): void {
    this.objects.set(key, model);
    this.scene.add(model.group);
  }

  private blockGroup(blocks: SetBlock[], pick: StagePick): THREE.Group {
    const group = new THREE.Group();
    for (const block of blocks) this.register(addBlockMesh(group, block, this.materials), pick);
    return group;
  }

  private imageCard(dressing: Required<Pick<StagingDressing, 'imageCard'>>, url: string, key: string): ObjectModel {
    const { size: [width, depth], unrollFrom } = dressing.imageCard;
    const group = new THREE.Group();
    const pivot = new THREE.Group();
    group.add(pivot);
    // The sheet is anchored at the unroll edge (local +z) and grows toward -z.
    const sheet = new THREE.Group();
    sheet.position.z = depth / 2;
    pivot.add(sheet);
    const paper = new THREE.Mesh(new THREE.BoxGeometry(width, 0.012, depth).translate(0, 0, -depth / 2), this.materials.surface('#DBCA9E'));
    paper.receiveShadow = true;
    const imageMaterial = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.imageMaterials.push(imageMaterial);
    const image = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.985, depth * 0.98).rotateX(-Math.PI / 2).translate(0, 0.0075, -depth / 2), imageMaterial);
    image.receiveShadow = true;
    sheet.add(paper, image);
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.057, 0.057, width, 14).rotateZ(Math.PI / 2), this.materials.surface('#D8C498'));
    roll.position.y = 0.05;
    roll.castShadow = true;
    pivot.add(roll);
    for (const mesh of [paper, image, roll]) this.register(mesh, { kind: 'object', key });
    this.loading.push(new THREE.TextureLoader().loadAsync(url).then((texture) => {
      if (this.disposed) {
        texture.dispose();
        return;
      }
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      imageMaterial.map = texture;
      imageMaterial.needsUpdate = true;
      this.textures.push(texture);
    }).catch((caught: unknown) => {
      this.loadingError = new Error('An image card could not be loaded.', { cause: caught });
    }).finally(() => {
      if (!this.disposed) for (const listener of this.redrawListeners) listener();
    }));
    return { group, card: { pivot, sheet, roll, depth, edgeAngle: CARD_EDGE_ANGLES[unrollFrom] } };
  }

  private addLights(resolved: StudioResolvedStaging): void {
    this.scene.add(new THREE.HemisphereLight(0xe9eef2, 0x55544d, 1.9));
    const bounds = new THREE.Box3();
    for (const object of resolved.location?.layout.objects ?? []) {
      for (const block of object.blocks) bounds.expandByPoint(new THREE.Vector3(...block.position));
    }
    const center = bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3());
    const reach = bounds.isEmpty() ? 12 : Math.max(8, bounds.getSize(new THREE.Vector3()).length() * 0.6);
    const sun = new THREE.DirectionalLight(0xffffff, 2.3);
    sun.position.set(center.x - 7, center.y + 14, center.z + 9);
    sun.target.position.copy(center);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 80 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;
    // A soft fill from the opposite side keeps walls facing away from the sun readable.
    const fill = new THREE.DirectionalLight(0xdfe6ee, 1.1);
    fill.position.set(center.x + 8, center.y + 9, center.z - 7);
    fill.target.position.copy(center);
    this.scene.add(sun, sun.target, fill, fill.target);
  }
}
