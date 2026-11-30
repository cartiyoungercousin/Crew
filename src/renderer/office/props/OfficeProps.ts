// The little things in the office that answer a click

import { Box3, Vector3, type Object3D } from 'three';
import { itemOf } from '@shared/roomStyle/shop';
import type { OfficeScene, Projected } from '../scene/OfficeScene';
import { ModelChip } from '../scene/ModelChip';
import {
  COFFEE,
  PROP_KINDS,
  RUSTLE,
  WHIRL,
  coffeeAnimating,
  coffeeFeedback,
  coffeeHint,
  coffeeIdle,
  coffeePoke,
  coffeeStep,
  decay,
  hoverText,
  lampFeedback,
  mugFill,
  rustleAngle,
  rustleKick,
  steamAmount,
  whirlOffset,
  type CoffeeState,
  type PropKind,
} from './propModel';

// The hover id of a prop (the pointer cursor shows and the chip names it).
export const PROP_PREFIX = 'prop:';

export interface PropHit {
  kind: PropKind;
  /** A mesh of the thing under the pointer (a plant: which plant) */
  object: Object3D | null;
}

export interface PropsDeps {
  scene: OfficeScene;
  layer: HTMLElement;
  project(world: Vector3, out: Projected): void;
  // The item id of the decor piece with this key, or null (the placed pieces of the shown room).
  decorItem(key: string): string | null;
  fetchCoffee(): boolean;
  reducedMotion(): boolean;
  // Something needs frames.
  wake(): void;
}

const _box = new Box3();
const _anchor = new Vector3();
const _at: Projected = { x: 0, y: 0, visible: true };
/** How long a line of feedback stays on the chip after a click (ms) */
const FEEDBACK_MS = 1600;

export class OfficeProps {
  private readonly chip: ModelChip;
  private readonly live: HTMLDivElement;
  private hovered: PropHit | null = null;
  private feedback: { text: string; until: number } | null = null;
  private coffee: CoffeeState = coffeeIdle();
  private clockAge = -1;
  private readonly rustles = new Map<Object3D, { amp: number; age: number }>();
  private clock = 0;
  private pointer = { x: 0, y: 0 };
  /** Counts for the checks and the tests: how many times each prop was used */
  readonly uses: Record<PropKind, number> = { globe: 0, plant: 0, coffee: 0, clock: 0, lamps: 0 };

  constructor(private readonly deps: PropsDeps) {
    this.chip = new ModelChip(deps.layer);
    this.chip.element.classList.add('door-tip', 'prop-tip');
    this.chip.element.dataset.testid = 'prop-tip';
    this.live = document.createElement('div');
    this.live.className = 'rm-live';
    this.live.setAttribute('role', 'status');
    this.live.dataset.testid = 'prop-live';
    deps.layer.appendChild(this.live);
  }

  // The prop under a screen point, or null (at most three raycasts
  hit(clientX: number, clientY: number): PropHit | null {
    const scene = this.deps.scene;
    if (scene.pickGlobe(clientX, clientY)) return { kind: 'globe', object: null };
    const utility = scene.pickUtility(clientX, clientY);
    if (utility) {
      if (utility.id === 'plant') return { kind: 'plant', object: utility.object };
      if (utility.id === 'coffee-machine') return { kind: 'coffee', object: utility.object };
      if (utility.id === 'clock') return { kind: 'clock', object: utility.object };
      return null;
    }
    const key = scene.pickDecorPiece(clientX, clientY);
    const id = key ? this.deps.decorItem(key) : null;
    const item = id ? itemOf(id) : null;
    if (item?.light) return { kind: 'lamps', object: null };
    return null;
  }

  hoverId(clientX: number, clientY: number): string | null {
    const hit = this.hit(clientX, clientY);
    this.pending = hit;
    this.pointer = { x: clientX, y: clientY };
    return hit ? `${PROP_PREFIX}${hit.kind}` : null;
  }
  private pending: PropHit | null = null;

  setHover(id: string | null): void {
    if (id === null || !id.startsWith(PROP_PREFIX)) {
      if (this.hovered === null) return;
      this.hovered = null;
      this.refreshChip();
      return;
    }
    this.hovered = this.pending ?? { kind: id.slice(PROP_PREFIX.length) as PropKind, object: null };
    this.refreshChip();
  }

  click(clientX: number, clientY: number): boolean {
    const hit = this.hit(clientX, clientY);
    if (!hit) return false;
    this.use(hit.kind, hit.object);
    return true;
  }

  trigger(kind: PropKind): string {
    const object = kind === 'plant' ? this.firstPlant() : null;
    if (kind === 'plant' && !object) return 'No plant in this room';
    if (kind === 'clock' && !this.deps.scene.room?.hasClock) return 'No clock in this room';
    if (kind === 'coffee' && !this.hasCoffee()) return 'No coffee machine in this room';
    return this.use(kind, object);
  }

  available(): PropKind[] {
    return PROP_KINDS.filter((kind) => {
      if (kind === 'globe' || kind === 'lamps') return true;
      if (kind === 'plant') return this.firstPlant() !== null;
      if (kind === 'clock') return this.deps.scene.room?.hasClock === true;
      return this.hasCoffee();
    });
  }

  private hasCoffee(): boolean {
    return this.deps.scene.room?.utilities.some((u) => u.id === 'coffee-machine') === true;
  }

  private firstPlant(): Object3D | null {
    return this.deps.scene.room?.utilities.find((u) => u.id === 'plant')?.object ?? null;
  }

  private use(kind: PropKind, object: Object3D | null): string {
    const reduced = this.deps.reducedMotion();
    const scene = this.deps.scene;
    this.uses[kind]++;
    let said = '';
    switch (kind) {
      case 'globe':
        scene.globe.kick(reduced);
        said = 'Spinning';
        break;
      case 'plant': {
        if (object && !reduced) {
          const had = this.rustles.get(object);
          this.rustles.set(object, { amp: rustleKick(had?.amp ?? 0), age: 0 });
        }
        said = 'Rustle';
        break;
      }
      case 'clock':
        if (!reduced) this.clockAge = 0;
        said = 'Tick tock';
        break;
      case 'lamps': {
        said = lampFeedback(scene.toggleLamps());
        break;
      }
      case 'coffee': {
        const { state, event } = coffeePoke(this.coffee);
        this.coffee = reduced && event === 'brew' ? { phase: 'ready', t: 0 } : state;
        said = coffeeFeedback(event);
        // taking the ready mug
        if (event === 'grab' && !reduced && this.deps.fetchCoffee())
          said = 'Somebody is on the way';
        if (reduced || event !== 'brew') this.applyCoffee();
        break;
      }
    }
    this.say(said);
    this.deps.wake();
    return said;
  }

  private say(text: string): void {
    this.feedback = { text, until: performance.now() + FEEDBACK_MS };
    if (this.live.textContent !== text) this.live.textContent = text;
    this.refreshChip();
  }

  private chipText(): string | null {
    const hit = this.hovered;
    if (!hit)
      return this.feedback && performance.now() < this.feedback.until ? this.feedback.text : null;
    const now = performance.now();
    const said = this.feedback && now < this.feedback.until ? this.feedback.text : null;
    return hoverText(hit.kind, said ?? (hit.kind === 'coffee' ? coffeeHint(this.coffee) : null));
  }

  private refreshChip(): void {
    const text = this.chipText();
    this.chip.setText(text);
    this.chip.setHovered(text !== null);
  }

  // Hang the chip over what it names.
  private placeChip(): void {
    if (!this.chip.shown) return;
    const hit = this.hovered;
    if (hit?.kind === 'lamps') {
      // a lamp is any decor piece that gives light: the chip hangs over the pointer
      const rect = this.deps.layer.getBoundingClientRect();
      this.chip.setOnScreen(true);
      this.chip.place(this.pointer.x - rect.left, this.pointer.y - rect.top - 16);
      return;
    }
    if (!this.anchorOf(hit?.kind ?? 'lamps', hit?.object ?? null, _anchor)) {
      this.chip.setOnScreen(false);
      return;
    }
    this.deps.project(_anchor, _at);
    this.chip.setOnScreen(_at.visible);
    this.chip.place(_at.x, _at.y - 8);
  }

  private anchorOf(kind: PropKind, object: Object3D | null, out: Vector3): boolean {
    const scene = this.deps.scene;
    let target: Object3D | null = null;
    if (kind === 'globe') target = scene.globe.group;
    else if (kind === 'plant') target = object ? this.plantRoot(object) : null;
    else if (kind === 'coffee')
      target = scene.room?.utilities.find((u) => u.id === 'coffee-machine')?.object ?? null;
    else if (kind === 'clock')
      target = scene.room?.utilities.find((u) => u.id === 'clock')?.object ?? null;
    if (!target) return false;
    _box.setFromObject(target);
    if (_box.isEmpty()) return false;
    out.set((_box.min.x + _box.max.x) / 2, _box.max.y, (_box.min.z + _box.max.z) / 2);
    return true;
  }

  private plantRoot(object: Object3D): Object3D | null {
    const room = this.deps.scene.room;
    if (!room) return null;
    for (const u of room.utilities) {
      if (u.id !== 'plant') continue;
      for (let o: Object3D | null = object; o; o = o.parent) if (o === u.object) return u.object;
    }
    return null;
  }

  update(dt: number): void {
    const scene = this.deps.scene;
    const room = scene.room;
    this.clock += dt;
    if (room) {
      for (const [object, r] of this.rustles) {
        r.age += dt;
        r.amp = decay(r.amp, dt, RUSTLE.rate);
        if (r.amp === 0) {
          room.rustle(object, 0);
          this.rustles.delete(object);
        } else room.rustle(object, rustleAngle(r.amp, r.age));
      }
      if (this.clockAge >= 0) {
        this.clockAge += dt;
        if (this.clockAge >= WHIRL.seconds) {
          this.clockAge = -1;
          room.whirlClock(0);
        } else room.whirlClock(whirlOffset(this.clockAge));
      }
    }
    if (this.coffee.phase !== 'idle') {
      const before = this.coffee.phase;
      this.coffee = coffeeStep(this.coffee, dt);
      if (before === 'brewing' && this.coffee.phase === 'ready') this.say('Ready');
      this.applyCoffee();
    }
    if (this.feedback && performance.now() >= this.feedback.until) {
      this.feedback = null;
      this.refreshChip();
    }
    this.placeChip();
  }

  private applyCoffee(): void {
    this.deps.scene.room?.brew(
      this.deps.reducedMotion() && this.coffee.phase !== 'idle' ? 0 : steamAmount(this.coffee),
      mugFill(this.coffee),
      this.clock,
    );
  }

  get animating(): boolean {
    return (
      this.rustles.size > 0 ||
      this.clockAge >= 0 ||
      coffeeAnimating(this.coffee) ||
      this.deps.scene.globe.kicked ||
      this.deps.scene.lampsFading
    );
  }

  // The room was rebuilt: what was in flight is over (its objects are gone).
  reset(): void {
    this.rustles.clear();
    this.clockAge = -1;
    this.coffee = coffeeIdle();
    this.hovered = null;
    this.refreshChip();
  }

  list(): { id: PropKind }[] {
    return this.available().map((id) => ({ id }));
  }

  screenOf(kind: PropKind): { x: number; y: number } | null {
    const scene = this.deps.scene;
    const target =
      kind === 'globe'
        ? scene.globe.group
        : kind === 'plant'
          ? this.firstPlant()
          : (scene.room?.utilities.find(
              (u) => u.id === (kind === 'coffee' ? 'coffee-machine' : kind),
            )?.object ?? null);
    if (!target) return null; // (a lamp is any decor piece that gives light: no one place)
    _box.setFromObject(target);
    if (_box.isEmpty()) return null;
    _box.getCenter(_anchor);
    this.deps.project(_anchor, _at);
    const rect = scene.renderer.domElement.getBoundingClientRect();
    return { x: Math.round(rect.left + _at.x), y: Math.round(rect.top + _at.y) };
  }

  state(kind: PropKind): Record<string, number | string | boolean | null> {
    const scene = this.deps.scene;
    switch (kind) {
      case 'globe':
        return { kicked: scene.globe.kicked, uses: this.uses.globe };
      case 'plant':
        return { rustling: this.rustles.size, uses: this.uses.plant };
      case 'clock':
        return { whirling: this.clockAge >= 0, uses: this.uses.clock };
      case 'coffee':
        return {
          phase: this.coffee.phase,
          seconds: this.coffee.t,
          brewSeconds: COFFEE.brew,
          uses: this.uses.coffee,
        };
      case 'lamps':
        return { switch: scene.lampSwitch, shown: scene.lampsShown, uses: this.uses.lamps };
    }
  }

  dispose(): void {
    this.chip.dispose();
    this.live.remove();
  }
}
