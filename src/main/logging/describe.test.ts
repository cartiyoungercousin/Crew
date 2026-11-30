import { describe, expect, it } from 'vitest';
import {
  describeChildGone,
  describeError,
  describeRenderGone,
  isCleanExit,
  pageName,
} from './describe';

describe('describeError', () => {
  it('gives the name, the message and a few stack frames', () => {
    const error = new TypeError('x is not a function');
    const text = describeError(error, 2);
    const lines = text.split('\n');
    expect(lines[0]).toBe('TypeError: x is not a function');
    expect(lines.length).toBeLessThanOrEqual(3);
    for (const line of lines.slice(1)) expect(line).toMatch(/^\s+at /);
  });

  it('handles strings, plain objects and things that cannot be stringified', () => {
    expect(describeError('plain')).toBe('plain');
    expect(describeError({ code: 7 })).toBe('{"code":7}');
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(describeError(loop)).toBe('[object Object]');
    expect(describeError(undefined)).toBe('undefined');
  });
});

describe('pageName', () => {
  it('names the window from its URL', () => {
    expect(pageName('file:///C:/Crew/resources/app.asar/out/renderer/office/index.html')).toBe(
      'office',
    );
    expect(pageName('http://localhost:5173/overlay/index.html?x=1#y')).toBe('overlay');
    expect(pageName('')).toBe('unknown');
  });
});

describe('process-gone lines', () => {
  it('describes a renderer crash with type and code only', () => {
    expect(
      describeRenderGone(
        { reason: 'crashed', exitCode: 133 },
        'file:///x/out/renderer/overlay/index.html',
      ),
    ).toBe('render-process-gone: page=overlay reason=crashed exitCode=133');
  });

  it('describes a child process', () => {
    expect(describeChildGone({ type: 'GPU', reason: 'launch-failed', exitCode: 18 })).toBe(
      'child-process-gone: type=GPU reason=launch-failed exitCode=18',
    );
    expect(
      describeChildGone({
        type: 'Utility',
        reason: 'crashed',
        exitCode: 1,
        serviceName: 'audio.mojom.AudioService',
        name: 'Audio Service',
      }),
    ).toBe(
      'child-process-gone: type=Utility reason=crashed exitCode=1 service=audio.mojom.AudioService name=Audio Service',
    );
    expect(isCleanExit({ reason: 'clean-exit' })).toBe(true);
    expect(isCleanExit({ reason: 'killed' })).toBe(false);
  });
});
