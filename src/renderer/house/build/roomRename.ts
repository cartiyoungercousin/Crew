export type RoomFieldAction = 'save' | 'cancel';

export function roomFieldKey(key: string, inInput: boolean): RoomFieldAction | null {
  if (key === 'Escape' || key === 'Esc') return 'cancel';
  if (key === 'Enter' && inInput) return 'save';
  return null;
}
