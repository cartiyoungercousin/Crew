// A recording stand-in for the Web Audio calls the ambience layer makes

export interface ParamEvent {
  kind: 'set' | 'linear' | 'exp' | 'target' | 'curve' | 'cancel';
  /** The value (or the target), when the call has one */
  value?: number;
  at: number;
}

export class FakeParam {
  value: number;
  readonly events: ParamEvent[] = [];
  readonly inputs: FakeNode[] = [];

  constructor(initial = 0) {
    this.value = initial;
  }
  setValueAtTime(value: number, at: number): this {
    this.events.push({ kind: 'set', value, at });
    return this;
  }
  linearRampToValueAtTime(value: number, at: number): this {
    this.events.push({ kind: 'linear', value, at });
    return this;
  }
  exponentialRampToValueAtTime(value: number, at: number): this {
    this.events.push({ kind: 'exp', value, at });
    return this;
  }
  setTargetAtTime(value: number, at: number): this {
    this.events.push({ kind: 'target', value, at });
    return this;
  }
  setValueCurveAtTime(values: ArrayLike<number>, at: number): this {
    if (values.length < 2) throw new Error('a value curve needs at least two points');
    this.events.push({ kind: 'curve', value: values[values.length - 1], at });
    return this;
  }
  cancelScheduledValues(at: number): this {
    this.events.push({ kind: 'cancel', at });
    return this;
  }
  get lastTarget(): number | undefined {
    for (let i = this.events.length - 1; i >= 0; i--) {
      const e = this.events[i]!;
      if (e.kind === 'target' || e.kind === 'set') return e.value;
    }
    return this.value;
  }
}

export class FakeNode {
  readonly outputs: { node: FakeNode | FakeParam }[] = [];
  disconnected = false;
  started: number[] = [];
  stopped: number[] = [];
  buffer: { length: number; sampleRate: number; duration: number; data: Float32Array } | null =
    null;
  loop = false;
  type = '';
  wave: unknown = null;
  readonly params: Record<string, FakeParam> = {};

  constructor(
    readonly kind: string,
    paramNames: readonly string[] = [],
  ) {
    for (const name of paramNames)
      this.params[name] = new FakeParam(name === 'Q' ? 1 : name === 'frequency' ? 350 : 0);
  }

  param(name: string): FakeParam {
    return this.params[name]!;
  }
  get gain(): FakeParam {
    return this.params['gain']!;
  }
  get frequency(): FakeParam {
    return this.params['frequency']!;
  }
  get Q(): FakeParam {
    return this.params['Q']!;
  }
  get pan(): FakeParam {
    return this.params['pan']!;
  }
  get playbackRate(): FakeParam {
    return this.params['playbackRate']!;
  }
  get delayTime(): FakeParam {
    return this.params['delayTime']!;
  }

  connect(target: FakeNode | FakeParam): FakeNode | FakeParam {
    this.outputs.push({ node: target });
    if (target instanceof FakeParam) target.inputs.push(this);
    return target;
  }
  disconnect(): void {
    this.disconnected = true;
  }
  start(at = 0): void {
    this.started.push(at);
  }
  stop(at = 0): void {
    this.stopped.push(at);
  }
  setPeriodicWave(wave: unknown): void {
    this.wave = wave;
  }
}

export interface FakeContext {
  readonly ctx: BaseAudioContext;
  readonly nodes: FakeNode[];
  readonly destination: FakeNode;
  time: number;
  state: 'running' | 'suspended';
  emit(type: string): void;
  listenerCount(type: string): number;
  count(kind: string): number;
  all(kind: string): FakeNode[];
}

export function fakeContext(sampleRate = 8000): FakeContext {
  const nodes: FakeNode[] = [];
  const make = (kind: string, params: readonly string[] = []): FakeNode => {
    const n = new FakeNode(kind, params);
    nodes.push(n);
    return n;
  };
  const destination = new FakeNode('destination');
  const listeners: Record<string, Set<() => void>> = {};
  const fake: FakeContext & Record<string, unknown> = {
    nodes,
    destination,
    time: 0,
    state: 'running',
    count: (kind: string) => nodes.filter((n) => n.kind === kind).length,
    all: (kind: string) => nodes.filter((n) => n.kind === kind),
    sampleRate,
    get currentTime() {
      return fake.time;
    },
    createGain: () => make('gain', ['gain']),
    createBiquadFilter: () => make('biquad', ['frequency', 'Q', 'gain', 'detune']),
    createBufferSource: () => make('bufferSource', ['playbackRate', 'detune']),
    createOscillator: () => make('oscillator', ['frequency', 'detune']),
    createStereoPanner: () => make('panner', ['pan']),
    createChannelMerger: () => make('merger'),
    createDelay: () => make('delay', ['delayTime']),
    createDynamicsCompressor: () => {
      const n = make('compressor', ['threshold', 'knee', 'ratio', 'attack', 'release']);
      return Object.assign(n, n.params);
    },
    createPeriodicWave: () => ({ wave: true }),
    createBuffer: (_channels: number, length: number, sr: number) => {
      const data = new Float32Array(length);
      return { length, sampleRate: sr, duration: length / sr, data, getChannelData: () => data };
    },
    addEventListener: (type: string, fn: () => void) => {
      (listeners[type] ??= new Set()).add(fn);
    },
    removeEventListener: (type: string, fn: () => void) => {
      listeners[type]?.delete(fn);
    },
    emit: (type: string) => {
      for (const fn of [...(listeners[type] ?? [])]) fn();
    },
    listenerCount: (type: string) => listeners[type]?.size ?? 0,
    close: () => Promise.resolve(),
    resume: () => Promise.resolve(),
  } as unknown as FakeContext & Record<string, unknown>;
  return Object.assign(fake, { ctx: fake as unknown as BaseAudioContext });
}

export function allEvents(
  context: FakeContext,
): { kind: string; param: string; event: ParamEvent }[] {
  const out: { kind: string; param: string; event: ParamEvent }[] = [];
  for (const node of context.nodes) {
    for (const [name, p] of Object.entries(node.params)) {
      for (const event of p.events) out.push({ kind: node.kind, param: name, event });
    }
  }
  return out;
}
