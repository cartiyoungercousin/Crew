// Which character is the user's avatar.

export const DEFAULT_OWNER_AVATAR = 'theo';

export function ownerAvatarId(setting: string): string {
  return setting === '' ? DEFAULT_OWNER_AVATAR : setting;
}
