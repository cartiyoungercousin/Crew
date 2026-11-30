import type { Session } from 'electron';

// Where Crew's own pages come from.
export interface OwnPages {
  // file:// URL of the built renderer folder (production), with a trailing slash.
  fileRoot: string | null;
  /** Origin of the Vite dev server (development only), e.g. "http://localhost:5173" */
  devOrigin: string | null;
}

export interface PermissionDetails {
  requestingUrl?: string;
  /** Request handler: the devices asked for */
  mediaTypes?: string[];
  mediaType?: string;
  isMainFrame?: boolean;
}

export function isOwnPage(url: string | undefined, pages: OwnPages): boolean {
  if (!url) return false;
  if (pages.fileRoot && url.startsWith(pages.fileRoot)) return true;
  if (pages.devOrigin) {
    try {
      return new URL(url).origin === pages.devOrigin;
    } catch {
      return false;
    }
  }
  return false;
}

// True only for an audio-only microphone request, or a clipboard write, from one of Crew's own
// top-level pages
export function allowPermission(
  permission: string,
  details: PermissionDetails,
  pages: OwnPages,
): boolean {
  // navigator.clipboard.writeText (macOS asks for this; without it every Copy button silently fails
  // there)
  if (permission === 'clipboard-sanitized-write') {
    return details.isMainFrame !== false && isOwnPage(details.requestingUrl, pages);
  }
  if (permission !== 'media') return false;
  if (details.isMainFrame === false) return false;
  if (!isOwnPage(details.requestingUrl, pages)) return false;
  if (details.mediaTypes !== undefined) {
    return details.mediaTypes.includes('audio') && !details.mediaTypes.includes('video');
  }
  return details.mediaType === 'audio';
}

// Install the request and check handlers on a session (call once, before the windows load).
export function installPermissionHandlers(session: Session, pages: OwnPages): void {
  session.setPermissionRequestHandler((_contents, permission, callback, details) => {
    callback(
      allowPermission(
        permission,
        {
          requestingUrl: details.requestingUrl,
          isMainFrame: details.isMainFrame,
          ...('mediaTypes' in details
            ? { mediaTypes: (details as { mediaTypes?: string[] }).mediaTypes ?? [] }
            : {}),
        },
        pages,
      ),
    );
  });
  session.setPermissionCheckHandler((_contents, permission, _origin, details) =>
    allowPermission(
      permission,
      {
        requestingUrl: details.requestingUrl,
        isMainFrame: details.isMainFrame,
        ...('mediaType' in details
          ? { mediaType: (details as { mediaType?: string }).mediaType ?? 'unknown' }
          : {}),
      },
      pages,
    ),
  );
}
