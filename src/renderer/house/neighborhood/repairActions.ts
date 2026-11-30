import type { PayFenceRepairResult } from '@shared/home/ipc';

export async function payFenceRepair(prankId: string): Promise<PayFenceRepairResult> {
  try {
    return await window.crew.payFenceRepair({ prankId });
  } catch (error) {
    console.error('Crew House: repairing the fence failed', error);
    return { ok: false, code: 'unavailable' };
  }
}
