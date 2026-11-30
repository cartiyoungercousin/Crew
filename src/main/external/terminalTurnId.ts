let counter = 0;

// A stamp that no other session object, in this run or an earlier one, has: the wall clock and a
// counter
export function newSessionStamp(): string {
  counter = (counter + 1) % 1_679_616;
  return `${Date.now().toString(36)}${counter.toString(36).padStart(4, '0')}`;
}

export function terminalTurnId(agentId: string, stamp: string, n: number): string {
  return `${agentId}:t${stamp}-${n}`;
}
