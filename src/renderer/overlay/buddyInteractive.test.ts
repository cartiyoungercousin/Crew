import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { VISUAL_STATES } from '@shared/agent';
import { buddyInteractive, interactiveKey } from './buddyInteractive';

describe('buddyInteractive', () => {
  it('only a buddy waiting for an approval takes the mouse', () => {
    expect(buddyInteractive('needs_approval', false)).toBe(true);
    for (const v of VISUAL_STATES.filter((s) => s !== 'needs_approval')) {
      expect(buddyInteractive(v, false), v).toBe(false);
    }
  });

  it('a ringing buddy takes the mouse whatever it was doing', () => {
    for (const v of VISUAL_STATES) expect(buddyInteractive(v, true), v).toBe(true);
  });
});

describe('interactiveKey', () => {
  const agent = (id: string, visual: string, pending = 0) => ({
    config: { id },
    visual,
    pendingApprovals: new Array(pending).fill({}),
  });

  it('lists the waiting and the ringing agents, sorted', () => {
    const agents = [
      agent('c', 'idle'),
      agent('b', 'running', 1),
      agent('a', 'needs_approval'),
      agent('d', 'idle'),
    ];
    expect(interactiveKey(agents, 'd')).toBe('a,b,d');
  });

  it('is empty when nobody needs the owner and changes when one stops', () => {
    expect(interactiveKey([agent('a', 'idle'), agent('b', 'error')], null)).toBe('');
    expect(interactiveKey([agent('a', 'needs_approval')], null)).toBe('a');
    expect(interactiveKey([agent('a', 'thinking')], null)).toBe('');
  });
});

describe('the rule is wired into the mouse path', () => {
  const read = (...p: string[]) => readFileSync(join(__dirname, ...p), 'utf8');

  it('the scene hit test (hover, pick-up, menu, click-through) only accepts buddies that need the owner', () => {
    const scene = read('scene', 'OverlayScene.ts');
    expect(scene).toContain('buddyInteractive(b.visual, id === this.ringingId)');
    expect(scene).toContain('this.stage.hitTest(x, y, ');
  });

  it('the overlay closes the hover card and releases the window when a hovered buddy stops needing the owner', () => {
    const overlay = read('Overlay.tsx');
    expect(overlay).toContain('interactiveKey(');
    expect(overlay).toMatch(/dropped/);
  });
});
