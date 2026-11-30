// Registers crew-asset:// with Electron.

import { app, protocol } from 'electron';
import { join } from 'node:path';
import { log } from '../log';
import { ASSET_SCHEME, type AssetRoots } from './assetResolve';
import { createAssetHandler } from './assetServer';
import { DELIVERABLE_SCHEME_REGISTRATION } from '../deliverables/deliverableProtocol';
import { MUSIC_SCHEME_REGISTRATION } from '../music/musicIpc';

export function registerAssetScheme(): void {
  protocol.registerSchemesAsPrivileged([
    DELIVERABLE_SCHEME_REGISTRATION,
    MUSIC_SCHEME_REGISTRATION, // crew-music:// serves the user's music folder (main/music)
    {
      scheme: ASSET_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true, // media elements read music through Range requests
        corsEnabled: true,
      },
    },
  ]);
}

export function assetRoots(): AssetRoots {
  return {
    assets: app.isPackaged
      ? join(process.resourcesPath, 'assets')
      : join(app.getAppPath(), 'assets'),
    user: join(app.getPath('userData'), 'characters'),
  };
}

export function installAssetProtocol(): AssetRoots {
  const roots = assetRoots();
  const handler = createAssetHandler(roots);
  protocol.handle(ASSET_SCHEME, (request) => handler(request));
  log(`crew-asset:// serves ${roots.assets} (user files: ${roots.user})`);
  return roots;
}
