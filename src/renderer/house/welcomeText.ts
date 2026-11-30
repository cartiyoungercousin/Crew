// The note after moving into a house the user owns: what came along, and what had no place left.

const pieces = (n: number): string => `${n} piece${n === 1 ? '' : 's'}`;

export function welcomeHomeText(result: { carried: number; stored?: number }): string {
  const parts: string[] = [];
  if (result.carried > 0) parts.push(`${pieces(result.carried)} you bought since came along.`);
  const stored = result.stored ?? 0;
  if (stored > 0) parts.push(`${pieces(stored)} had no place left here and wait in your storage.`);
  parts.push(
    result.carried > 0 || stored > 0
      ? 'Your other houses keep their things.'
      : 'Your other houses keep their things for when you go back.',
  );
  return parts.join(' ');
}
