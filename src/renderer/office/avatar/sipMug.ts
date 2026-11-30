import { Group, Object3D } from 'three';
import { MUG_GEOMETRY, loadMugModel } from './mugModel';
import type { CharacterRig } from '../character/CharacterRig';
import { HeldGrip } from './heldGrip';
import { SIP_MUG_IN, SIP_MUG_OUT, SIP_START } from './heldItems';

export class SipMug {
  readonly mug = new Group();
  private grip: HeldGrip | null = null;
  private rig: CharacterRig | null = null;
  private amount = 0;
  private disposed = false;

  constructor() {
    this.mug.name = 'SipMug';
    this.mug.visible = false;
    void loadMugModel().then((root) => {
      if (!root || this.disposed) return;
      this.mug.add(root);
    });
  }

  /** Hang the mug on this rig's right hand (null hand or an animal: nothing to do) */
  attach(rig: CharacterRig): void {
    this.mug.removeFromParent();
    this.rig = rig;
    this.grip = !rig.animal ? new HeldGrip(rig) : null;
    if (!this.grip?.hasArms) this.grip = null;
    const hand: Object3D | null = rig.getBone('rightHand');
    if (this.grip && hand) hand.add(this.mug);
    else this.grip = null;
    this.mug.visible = false;
  }

  update(t: number, yaw: number, dt: number): void {
    const rig = this.rig;
    const grip = this.grip;
    if (!rig || !grip) return;
    const want = t >= SIP_MUG_IN && t < SIP_MUG_OUT ? 1 : 0;
    this.amount += (want - this.amount) * Math.min(1, dt * 7);
    if (Math.abs(want - this.amount) < 0.004) this.amount = want;
    this.mug.visible = want === 1 || this.amount > 0.05;
    if (this.amount <= 0.001) {
      this.mug.matrixAutoUpdate = true;
      return;
    }
    rig.root.updateWorldMatrix(true, true);
    const body = grip.bodyFrame(yaw, rig.height);
    const plan = body ? grip.sipPlan(body) : null;
    if (!body || !plan) return;
    grip.gripMug(
      {
        mug: this.mug,
        t: Math.max(0, t - SIP_START),
        rim: MUG_GEOMETRY.rim,
        grip: MUG_GEOMETRY.grip,
      },
      body,
      plan,
      this.amount,
    );
  }

  dispose(): void {
    this.disposed = true;
    this.mug.removeFromParent();
  }
}
