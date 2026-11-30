// Small pools of reused voices for the beds' short events

import type { Bag } from '../graph';
import type { BubbleEvent, CrackleEvent, DropEvent } from '../events';

interface BubbleVoice {
  osc: OscillatorNode;
  gain: GainNode;
  pan: StereoPannerNode;
  busyUntil: number;
}

export class BubblePool {
  private readonly voices: BubbleVoice[] = [];
  private cursor = 0;

  constructor(bag: Bag, out: AudioNode, count = 8) {
    for (let i = 0; i < count; i++) {
      const osc = bag.osc('sine', 800);
      const gain = bag.gain(0);
      const pan = bag.panner(0);
      osc.connect(gain);
      gain.connect(pan);
      pan.connect(out);
      this.voices.push({ osc, gain, pan, busyUntil: 0 });
    }
  }

  trigger(t: number, e: BubbleEvent, level: number): boolean {
    for (let k = 0; k < this.voices.length; k++) {
      const v = this.voices[(this.cursor + k) % this.voices.length]!;
      if (v.busyUntil > t) continue;
      this.cursor = (this.cursor + k + 1) % this.voices.length;
      const tau = e.dur / 3;
      const peak = e.amp * level;
      v.osc.frequency.setValueAtTime(e.f0, t);
      v.osc.frequency.exponentialRampToValueAtTime(e.f1, t + e.dur * 0.8);
      v.pan.pan.setValueAtTime(e.pan, t);
      v.gain.gain.setValueAtTime(0, t);
      v.gain.gain.linearRampToValueAtTime(peak, t + 0.004);
      v.gain.gain.setTargetAtTime(0, t + 0.004, tau);
      v.busyUntil = t + 0.004 + tau * 6;
      return true;
    }
    return false;
  }
}

interface BurstVoice {
  filter: BiquadFilterNode;
  gain: GainNode;
  pan: StereoPannerNode;
  busyUntil: number;
}

export class BurstPool {
  private readonly voices: BurstVoice[] = [];
  private cursor = 0;

  constructor(bag: Bag, out: AudioNode, count = 8) {
    for (let i = 0; i < count; i++) {
      const src = bag.noise('white', i % 2 === 0 ? 'a' : 'b', { wander: false, mono: true });
      const filter = bag.biquad('bandpass', 3000, 4);
      const gain = bag.gain(0);
      const pan = bag.panner(0);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(pan);
      pan.connect(out);
      this.voices.push({ filter, gain, pan, busyUntil: 0 });
    }
  }

  trigger(t: number, e: DropEvent | CrackleEvent, level: number, attack = 0.0006): boolean {
    for (let k = 0; k < this.voices.length; k++) {
      const v = this.voices[(this.cursor + k) % this.voices.length]!;
      if (v.busyUntil > t) continue;
      this.cursor = (this.cursor + k + 1) % this.voices.length;
      v.filter.frequency.setValueAtTime(e.freq, t);
      v.filter.Q.setValueAtTime(e.q, t);
      v.pan.pan.setValueAtTime(e.pan, t);
      v.gain.gain.setValueAtTime(0, t);
      v.gain.gain.linearRampToValueAtTime(e.amp * level, t + attack);
      v.gain.gain.setTargetAtTime(0, t + attack, e.tau);
      v.busyUntil = t + attack + e.tau * 7;
      return true;
    }
    return false;
  }
}
