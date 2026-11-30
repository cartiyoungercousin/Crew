import { describe, expect, it, vi } from 'vitest';
import { openFolder } from './openFolder';

describe('openFolder', () => {
  it('creates the folder, opens it and reports ok', async () => {
    const ensureDir = vi.fn();
    const openPath = vi.fn().mockResolvedValue('');
    await expect(openFolder('C:/data', { ensureDir, openPath })).resolves.toEqual({ ok: true });
    expect(ensureDir).toHaveBeenCalledWith('C:/data');
    expect(openPath).toHaveBeenCalledWith('C:/data');
  });

  it('turns the shell error text into a failure', async () => {
    const result = await openFolder('C:/data', {
      ensureDir: vi.fn(),
      openPath: vi.fn().mockResolvedValue('Failed to open path'),
    });
    expect(result).toEqual({ ok: false, error: 'Failed to open path' });
  });

  it('turns a thrown error into a failure and never rejects', async () => {
    const result = await openFolder('C:/data', {
      ensureDir: () => {
        throw new Error('Access denied');
      },
      openPath: vi.fn(),
    });
    expect(result).toEqual({ ok: false, error: 'Access denied' });
  });
});
