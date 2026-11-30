import { Box3, Group, Object3D, Vector3, type Mesh, type Texture } from 'three';
import { assetLoader } from '../../shared/assets/AssetLoader';
import {
  FURNITURE_DEFS,
  THEME,
  defScale,
  resolveDef,
  type FurnitureDef,
  type PaintSpec,
} from './furnitureDefs';
import { addOutline, PROP_OUTLINE } from './style/outline';
import { paintedTexture } from './style/paint';
import { boxMapUv, toonify } from './style/toon';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

export interface PlacedModel {
  def: FurnitureDef;
  group: Group;
  // The model's own nodes (scaled): anchors and named parts live in here.
  root: Object3D;
  anchors: Record<string, Object3D>;
  /** World size after scale (before the def yaw) */
  size: Vector3;
}

export interface MakeOptions {
  // Kenney material name -> colour: these materials are NOT shared (this copy can recolour later).
  recolor?: Record<string, string>;
  noOutline?: boolean;
  shareColours?: boolean;
}

export class EnvironmentKit {
  private readonly gltfs = new Map<string, GLTF>();
  private readonly paints = new Map<string, Texture>();
  readonly missing: string[] = [];

  static async load(): Promise<EnvironmentKit> {
    const kit = new EnvironmentKit();
    const defs = Object.values(FURNITURE_DEFS);
    // One painted texture per manifest id (the first spec that names it sets its look), floor
    // included.
    const specs = new Map<string, PaintSpec>();
    for (const spec of [THEME.floor, ...defs.flatMap((d) => (d.paint ? [d.paint] : []))]) {
      if (spec && !specs.has(spec.texture)) specs.set(spec.texture, spec);
    }
    await Promise.all([
      ...[...new Set(defs.flatMap((d) => (d.model ? [d.model] : [])))].map(async (id) => {
        const gltf = await assetLoader.loadGltf(id);
        if (gltf) kit.gltfs.set(id, gltf);
        else kit.missing.push(id);
      }),
      ...[...specs.values()].map(async (spec) => {
        const texture = await paintedTexture(spec.texture, {
          saturation: spec.saturation,
          contrast: spec.contrast,
          luminance: spec.luminance,
        });
        if (texture) kit.paints.set(spec.texture, texture);
      }),
    ]);
    return kit;
  }

  // An empty kit (nothing loaded): every `make` returns null and everything is procedural.
  static empty(): EnvironmentKit {
    return new EnvironmentKit();
  }

  has(roleOrId: string): boolean {
    const def = resolveDef(roleOrId);
    return !!def?.model && this.gltfs.has(def.model);
  }

  paint(id: string): Texture | null {
    return this.paints.get(id) ?? null;
  }

  // A fresh, toon-shaded copy of a def's model, or null if the model is not available.
  make(roleOrId: string, options: MakeOptions = {}): PlacedModel | null {
    const def = resolveDef(roleOrId);
    if (!def?.model) return null;
    const gltf = this.gltfs.get(def.model);
    if (!gltf) return null;

    const root = cloneScene(gltf);
    const scale = defScale(def);

    // Painted materials (wood, rug fabric) need UVs: box-map them in world metres.
    let paint: { names: readonly string[] | null; map: Texture; tint: string } | undefined;
    if (def.paint) {
      const map = this.paints.get(def.paint.texture);
      if (map) {
        paint = { names: def.paint.materials ?? null, map, tint: def.paint.tint };
        root.traverse((o) => {
          const mesh = o as Mesh;
          if (mesh.isMesh) boxMapUv(mesh.geometry, scale, def.paint?.metersPerRepeat ?? 1);
        });
      }
    }

    toonify(root, {
      materials: { ...def.materials, ...options.recolor },
      uniqueNames:
        options.recolor && !options.shareColours ? Object.keys(options.recolor) : undefined,
      emissive: def.emissive,
      keepTextures: def.textured,
      paint,
      castShadow: def.castShadow,
      receiveShadow: true,
    });

    // Centre on the floor: bottom centre of the model's own bounding box
    root.updateMatrixWorld(true);
    const box = new Box3().setFromObject(root);
    const center = box.getCenter(new Vector3());
    const modelSize = box.getSize(new Vector3());

    const anchors: Record<string, Object3D> = {};
    for (const [name, value] of Object.entries(def.anchors)) {
      if (name === 'interact' || name === 'seat') continue;
      if (typeof value === 'string') {
        const node = root.getObjectByName(value);
        if (node) anchors[name] = node;
      } else if (value && typeof value === 'object') {
        const a = value as { x?: number; y?: number; z?: number; yaw?: number };
        const anchor = new Object3D();
        anchor.name = `anchor:${name}`;
        anchor.position.set(a.x ?? 0, a.y ?? 0, a.z ?? 0);
        anchor.rotation.y = a.yaw ?? 0;
        anchor.userData.box = value;
        root.add(anchor);
        anchors[name] = anchor;
      }
    }

    root.scale.set(scale[0], scale[1], scale[2]);
    root.position.set(
      -center.x * scale[0] + def.offset.x,
      -box.min.y * scale[1] + def.offset.y,
      -center.z * scale[2] + def.offset.z,
    );
    const turn = new Group();
    turn.rotation.y = def.yaw;
    turn.add(root);
    const group = new Group();
    group.name = `Def:${def.id}`;
    group.add(turn);

    if (def.outline && !options.noOutline) addOutline(root, PROP_OUTLINE);

    return {
      def,
      group,
      root,
      anchors,
      size: new Vector3(modelSize.x * scale[0], modelSize.y * scale[1], modelSize.z * scale[2]),
    };
  }
}

// Clone a glTF scene (geometry shared with the cached original).
function cloneScene(gltf: GLTF): Object3D {
  return gltf.scene.clone(true);
}
