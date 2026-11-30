import type {
  BuyItemInput,
  BuyItemResult,
  HomeActionResult,
  MoveHouseResult,
  SaveLayoutInput,
  SaveLayoutResult,
  UpgradeResult,
} from '@shared/home/ipc';
import type { TierId } from '@shared/home/blueprint';

export async function saveLayout(input: SaveLayoutInput): Promise<SaveLayoutResult> {
  try {
    return await window.crew.saveLayout(input);
  } catch (error) {
    console.error('Crew House: saving the layout failed', error);
    return {
      ok: false,
      code: 'unavailable',
      issues: [{ path: '', message: 'The house could not be reached.' }],
    };
  }
}

export async function buyItem(input: BuyItemInput): Promise<BuyItemResult> {
  try {
    return await window.crew.buyItem(input);
  } catch (error) {
    console.error('Crew House: buying an item failed', error);
    return { ok: false, code: 'unavailable' };
  }
}

export async function upgradeTier(tier: TierId): Promise<UpgradeResult> {
  try {
    return await window.crew.upgradeTier(tier);
  } catch (error) {
    console.error('Crew House: upgrading the house failed', error);
    return { ok: false, code: 'unavailable' };
  }
}

export async function moveHouse(tier: TierId): Promise<MoveHouseResult> {
  try {
    return await window.crew.moveHouse(tier);
  } catch (error) {
    console.error('Crew House: moving house failed', error);
    return { ok: false, code: 'unavailable' };
  }
}

export async function buyExpansion(slotId: string): Promise<UpgradeResult> {
  try {
    return await window.crew.buyExpansion(slotId);
  } catch (error) {
    console.error('Crew House: buying an expansion failed', error);
    return { ok: false, code: 'unavailable' };
  }
}

export async function pinWorkSpot(
  agentId: string,
  itemUid: string | null,
): Promise<HomeActionResult> {
  try {
    return await window.crew.pinWorkSpot(agentId, itemUid);
  } catch (error) {
    console.error('Crew House: pinning a work spot failed', error);
    return { ok: false, error: 'The house could not be reached.' };
  }
}

export async function resetRoom(roomId: string): Promise<HomeActionResult> {
  try {
    return await window.crew.resetRoom(roomId);
  } catch (error) {
    console.error('Crew House: resetting a room failed', error);
    return { ok: false, error: 'The house could not be reached.' };
  }
}
