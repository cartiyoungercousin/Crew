export function textAfterSend(current: string, sent: string): string {
  return current.trim() === sent ? '' : current;
}
