import { protocol } from 'electron';
import { DELIVERABLE_SCHEME } from '@shared/deliverables/ipc';
import { log } from '../log';
import { createDeliverableHandler, type ServableLookup } from './deliverableServer';

export const DELIVERABLE_SCHEME_REGISTRATION: Electron.CustomScheme = {
  scheme: DELIVERABLE_SCHEME,
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    stream: true, // video and audio read through Range requests
    corsEnabled: true,
  },
};

export function installDeliverableProtocol(lookup: ServableLookup): void {
  const handler = createDeliverableHandler(lookup);
  protocol.handle(DELIVERABLE_SCHEME, (request) => handler(request));
  log(`${DELIVERABLE_SCHEME}:// serves the files of deliverables, read only`);
}
