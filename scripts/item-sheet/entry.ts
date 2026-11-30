// the browser side of the item sheet (scripts/item-sheet/run.mjs)

import {
  AmbientLight,
  Box3,
  Color,
  DirectionalLight,
  BoxGeometry,
  Group,
  HemisphereLight,
  Mesh,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { TONES, toneOf, type Tone } from '@shared/roomStyle/palette';
import type { OfficeItem } from '@shared/roomStyle/shopTypes';
// the rows and the builders to draw
import { ROWS, BUILDERS } from 'item-sheet-source';
import { LIGHTING_PRESETS } from '../../src/renderer/shared/theme/sceneTokens';
import { auditPiece } from '../../src/renderer/office/scene/decor/items/audit';
import { setLampGlow, toonMaterial } from '../../src/renderer/office/scene/style/toon';
import { CAMERA_DIRECTION } from '../../src/renderer/office/scene/homeView';

const boxGeometry = (w: number, h: number, d: number): BoxGeometry => new BoxGeometry(w, h, d);
const q = new URLSearchParams(location.search);
const mode = q.get('mode') === 'night' ? 'night' : 'day';
const cols = Number(q.get('cols') ?? 5);
const cell = Number(q.get('cell') ?? 260);
const time = Number(q.get('t') ?? 0);
const turn = Number(q.get('turn') ?? 0);
const lookArg = q.get('look');
const idsArg = q.get('ids') ?? 'new';

const toneFor = (item: OfficeItem, variant: string | null): Tone | null =>
  item.family && variant ? toneOf(item.family, variant) : null;
const variantIds = (item: OfficeItem): (string | null)[] => [
  null,
  ...(item.family ? TONES[item.family].map((t) => t.id) : []),
  ...(item.looks ?? []).map((l) => l.id),
];
const hasVariant = (item: OfficeItem, id: string): boolean => variantIds(item).includes(id);
const OFFICE_ITEMS: readonly OfficeItem[] = ROWS;
const PROCEDURAL_BUILDERS = BUILDERS;
const procedural = OFFICE_ITEMS.filter((i) => i.procedural && i.procedural !== 'aquarium');
const items: OfficeItem[] =
  idsArg === 'all' || idsArg === 'new'
    ? procedural
    : idsArg
        .split(',')
        .map((id) => OFFICE_ITEMS.find((i) => i.id === id))
        .filter((i): i is OfficeItem => !!i);

interface CellReport {
  id: string;
  name: string;
  issues: string[];
  skipped?: string;
}

function lightsFor(scene: Scene): void {
  const p = LIGHTING_PRESETS[mode === 'night' ? 'night' : 'day'];
  const key = new DirectionalLight(p.keyColor, p.keyIntensity);
  key.position.set(...p.keyOffset);
  const hemi = new HemisphereLight(p.hemiSky, p.hemiGround, p.hemiIntensity);
  scene.add(key, hemi, new AmbientLight('#FFFFFF', 0.05));
}

const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(cell, cell);
const out = document.createElement('canvas');
const rows = Math.max(1, Math.ceil(items.length / cols));
out.width = cols * cell;
out.height = rows * (cell + 34);
const ctx = out.getContext('2d') as CanvasRenderingContext2D;
ctx.fillStyle = mode === 'night' ? '#1F2547' : '#F3E6D3';
ctx.fillRect(0, 0, out.width, out.height);
document.body.style.margin = '0';

setLampGlow(mode === 'night' ? 1 : 0);
const reports: CellReport[] = [];

items.forEach((item, index) => {
  const x = (index % cols) * cell;
  const y = Math.floor(index / cols) * (cell + 34);
  const report: CellReport = { id: item.id, name: item.name, issues: [] };
  reports.push(report);
  const build = item.procedural ? PROCEDURAL_BUILDERS[item.procedural] : undefined;
  const scene = new Scene();
  scene.background = new Color(mode === 'night' ? '#2B3566' : '#F3E6D3');
  lightsFor(scene);
  const wall = item.kinds[0] === 'wall';
  if (!build) {
    report.skipped = 'no builder yet';
  } else {
    let variant: string | null = null;
    if (lookArg && hasVariant(item, lookArg)) variant = lookArg;
    else if (lookArg === 'second') variant = variantIds(item)[1] ?? null;
    const root = new Group();
    const built = build({
      tone: toneFor(item, variant),
      look: item.looks?.some((l) => l.id === variant) ? variant : null,
      kind: item.kinds[0] ?? 'floor',
    });
    root.add(built.group);
    built.animate?.(0, 'still');
    report.issues = auditPiece(item, item.kinds[0] ?? 'floor', built.group, !!built.animate);
    built.animate?.(time, 'full');
    root.rotation.y = turn * (Math.PI / 2);
    scene.add(root);
    // the surface it stands on: a floor tile, or a wall with the floor below it
    const size = item.size ?? { w: 0.5, d: 0.5 };
    if (wall) {
      const slab = new Mesh(boxGeometry(size.w + 0.9, item.height + 0.9, 0.06), toonMaterial('#EAD7B7'));
      slab.position.set(0, item.height / 2, -0.03);
      scene.add(slab);
    } else {
      const tile = new Mesh(
        boxGeometry(Math.max(size.w, 0.5) + 0.5, 0.04, Math.max(size.d, 0.5) + 0.5),
        toonMaterial('#E3BE94'),
      );
      tile.position.y = -0.02;
      scene.add(tile);
    }
    // frame it: fit the box of the piece (and its tile) into the cell
    const box = new Box3().setFromObject(scene);
    const lights = scene.children.filter((c) => (c as { isLight?: boolean }).isLight);
    for (const l of lights) scene.remove(l);
    const fit = new Box3().setFromObject(scene);
    for (const l of lights) scene.add(l);
    const centre = fit.getCenter(new Vector3());
    const radius = fit.getSize(new Vector3()).length() / 2;
    const camera = new OrthographicCamera(-radius, radius, radius, -radius, 0.1, 100);
    camera.position.copy(centre).addScaledVector(CAMERA_DIRECTION, 30);
    camera.lookAt(centre);
    camera.zoom = 1.12;
    camera.updateProjectionMatrix();
    void box;
    renderer.render(scene, camera);
    ctx.drawImage(renderer.domElement, x, y);
  }
  // label and verdict
  ctx.fillStyle = mode === 'night' ? '#FFF6E8' : '#4A3B32';
  ctx.font = '600 13px sans-serif';
  ctx.fillText(`${item.name}  (${item.id})`, x + 8, y + cell + 14);
  ctx.font = '11px sans-serif';
  ctx.fillStyle = report.issues.length > 0 || report.skipped ? '#C4574B' : '#5B8C5A';
  const verdict = report.skipped ?? (report.issues.length > 0 ? report.issues[0] : 'ok');
  ctx.fillText(
    `${item.kinds[0]}  ${item.size?.w ?? '-'}x${item.size?.d ?? '-'}x${item.height}  ${(verdict ?? '').slice(0, 58)}`,
    x + 8,
    y + cell + 28,
  );
});


(window as unknown as { __sheet: unknown }).__sheet = {
  png: out.toDataURL('image/png'),
  reports,
};
