import { describe, expect, it, vi } from 'vitest';
import type { RoomStyleResult } from '@shared/roomStyle/ipc';
import { emptyStyle } from '@shared/roomStyle/style';
import { createPurchaseFlow, type Spender } from './roomStyleFlow';
import { decorPurchase, levelPurchase, type Purchase } from './roomStyleModel';
import { itemOf } from '@shared/roomStyle/shop';
import { stepCost } from '@shared/roomStyle/levels';

const ok: RoomStyleResult = { ok: true, style: emptyStyle(), spent: 45 };
const plant = (): Purchase =>
  decorPurchase('room-a', 'ne.1', 'Right run: cell 1', itemOf('pottedPlant')!, null);

describe('the confirm-before-spend rule', () => {
  it('spends nothing when a button only asks', () => {
    const spend = vi.fn<Spender>();
    const flow = createPurchaseFlow(spend, () => 'id-000001');
    flow.ask(plant());
    flow.ask(levelPurchase('room-a', 1)!);
    expect(spend).not.toHaveBeenCalled();
    expect(flow.get().pending).toMatchObject({ kind: 'level', toLevel: 2, price: stepCost(2) });
  });

  it('spends nothing on cancel, and cancel closes the dialog', () => {
    const spend = vi.fn<Spender>();
    const flow = createPurchaseFlow(spend, () => 'id-000001');
    flow.ask(plant());
    flow.cancel();
    expect(flow.get()).toEqual({ pending: null, busy: false, error: null });
    expect(spend).not.toHaveBeenCalled();
  });

  it('does nothing when there is nothing to confirm', async () => {
    const spend = vi.fn<Spender>();
    const flow = createPurchaseFlow(spend, () => 'id-000001');
    expect(await flow.confirm()).toBeNull();
    expect(spend).not.toHaveBeenCalled();
  });

  it('spends exactly what was asked, once, with a fresh request id, and closes on success', async () => {
    const spend = vi.fn<Spender>(() => Promise.resolve(ok));
    const done = vi.fn();
    const flow = createPurchaseFlow(spend, () => 'id-000042', done);
    const p = plant();
    flow.ask(p);
    const result = await flow.confirm();
    expect(result).toEqual(ok);
    expect(spend).toHaveBeenCalledTimes(1);
    expect(spend).toHaveBeenCalledWith(p, 'id-000042');
    expect(flow.get().pending).toBeNull();
    expect(done).toHaveBeenCalledWith(p, ok);
  });

  it('ignores a second click while the first is in flight (a double click charges once)', async () => {
    let release: (r: RoomStyleResult) => void = () => undefined;
    const spend = vi.fn<Spender>(
      () => new Promise<RoomStyleResult>((resolve) => (release = resolve)),
    );
    const flow = createPurchaseFlow(spend, () => 'id-000001');
    flow.ask(plant());
    const first = flow.confirm();
    const second = flow.confirm();
    const third = flow.confirm();
    expect(flow.get().busy).toBe(true);
    expect(await second).toBeNull();
    expect(await third).toBeNull();
    release(ok);
    await first;
    expect(spend).toHaveBeenCalledTimes(1);
    expect(flow.get().busy).toBe(false);
  });

  it('cannot be changed or cancelled while a purchase is in flight', async () => {
    let release: (r: RoomStyleResult) => void = () => undefined;
    const flow = createPurchaseFlow(
      () => new Promise<RoomStyleResult>((resolve) => (release = resolve)),
      () => 'id-000001',
    );
    const p = plant();
    flow.ask(p);
    const running = flow.confirm();
    flow.ask(levelPurchase('room-a', 1)!); // a different purchase cannot replace the one in flight
    flow.cancel();
    expect(flow.get().pending).toBe(p);
    release(ok);
    await running;
  });

  it('keeps the dialog open with the reason when main refuses, and never claims success', async () => {
    const done = vi.fn();
    const flow = createPurchaseFlow(
      () => Promise.resolve({ ok: false, code: 'funds' }),
      () => 'id-000001',
      done,
    );
    flow.ask(plant());
    const r = await flow.confirm();
    expect(r).toEqual({ ok: false, code: 'funds' });
    expect(flow.get()).toMatchObject({ busy: false, error: 'Not enough Beans.' });
    expect(flow.get().pending).not.toBeNull();
    expect(done).not.toHaveBeenCalled();
    // asking again clears the error
    flow.ask(plant());
    expect(flow.get().error).toBeNull();
  });

  it('survives the call throwing (the connection to main dropped)', async () => {
    const flow = createPurchaseFlow(
      () => Promise.reject(new Error('gone')),
      () => 'id-000001',
    );
    flow.ask(plant());
    expect(await flow.confirm()).toEqual({ ok: false, code: 'unavailable' });
    expect(flow.get().busy).toBe(false);
    expect(flow.get().error).toBe('Room styling is not available right now.');
  });

  it('tells its listeners about every change', async () => {
    const flow = createPurchaseFlow(
      () => Promise.resolve(ok),
      () => 'id-000001',
    );
    const seen = vi.fn();
    const off = flow.subscribe(seen);
    flow.ask(plant());
    await flow.confirm();
    expect(seen.mock.calls.length).toBeGreaterThanOrEqual(3);
    off();
    const before = seen.mock.calls.length;
    flow.ask(plant());
    expect(seen.mock.calls.length).toBe(before);
  });
});
