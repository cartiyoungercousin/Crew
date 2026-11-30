// "Look for a newer version" (About, direct-download builds).

export const VERSION_URL = 'https://getcrew.pages.dev/version.json';
export const DOWNLOAD_PAGE_URL = 'https://getcrew.pages.dev/';
export const VERSION_TIMEOUT_MS = 5000;

export type VersionResult = { latest: string; newer: boolean } | { error: string };

/** The slice of a fetch response this reads */
export interface FetchResponse {
  ok: boolean;
  json(): Promise<unknown>;
}
export type Fetcher = (
  url: string,
  init: { credentials: 'omit'; signal: AbortSignal; headers: Record<string, string> },
) => Promise<FetchResponse>;

export const electronFetcher: Fetcher = async (_url, init) => {
  const { net } = await import('electron');
  return net.fetch(VERSION_URL, init);
};

function parts(v: string): number[] | null {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

// True when `a` is a higher x.y.z than `b` (a pre-release suffix is ignored).
export function semverGt(a: string, b: string): boolean {
  const pa = parts(a);
  const pb = parts(b);
  if (!pa || !pb) return false;
  for (let i = 0; i < 3; i++) if (pa[i]! !== pb[i]!) return pa[i]! > pb[i]!;
  return false;
}

export async function lookForNewerVersion(
  fetcher: Fetcher,
  current: string,
  timeoutMs: number = VERSION_TIMEOUT_MS,
): Promise<VersionResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetcher(VERSION_URL, {
      credentials: 'omit',
      signal: controller.signal,
      headers: { accept: 'application/json' },
    });
    if (!res.ok) return { error: 'The site did not answer.' };
    const body = (await res.json()) as { version?: unknown } | null;
    const latest = typeof body?.version === 'string' ? body.version.trim() : '';
    if (!parts(latest)) return { error: 'The answer was not a version.' };
    return { latest, newer: semverGt(latest, current) };
  } catch {
    return { error: 'Could not reach the site.' };
  } finally {
    clearTimeout(timer);
  }
}
