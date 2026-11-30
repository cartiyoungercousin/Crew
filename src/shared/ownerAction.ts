export type OwnerAction =
  | { type: 'message'; agentId: string; text: string }
  | { type: 'allow'; agentId: string }
  /** The user denied an approval card */
  | { type: 'deny'; agentId: string }
  | { type: 'handoff'; fromId: string; toId: string }
  | { type: 'broadcast'; agentIds: readonly string[] }
  /** The user started a workflow */
  | { type: 'workflow'; workflowId: string };

export type OwnerActionListener = (action: OwnerAction) => void;
