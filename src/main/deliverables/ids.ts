// Ids of deliverables: 24 hex digits, a hash of what makes the item the same item again

import { createHash } from 'node:crypto';

const digest = (text: string): string => createHash('sha1').update(text).digest('hex').slice(0, 24);

export const fileId = (key: string): string => digest(`file|${key}`);

export const replyId = (agentId: string, turnId: string, text: string): string =>
  digest(`reply|${agentId}|${turnId}|${createHash('sha1').update(text).digest('hex')}`);
