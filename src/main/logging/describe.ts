// Turns errors and "process gone" events into log text

// "TypeError: x is not a function" plus the first stack lines.
export function describeError(error: unknown, stackLines = 8): string {
  if (error instanceof Error) {
    const head = `${error.name}: ${error.message}`;
    const stack = (error.stack ?? '')
      .split('\n')
      .filter((line) => /^\s+at\s/.test(line))
      .slice(0, stackLines);
    return [head, ...stack].join('\n');
  }
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error) ?? String(error);
  } catch {
    return String(error);
  }
}

export function pageName(url: string): string {
  const path = url.split(/[?#]/)[0] ?? '';
  const match = /\/([^/]+)\/index\.html$/.exec(path);
  if (match?.[1]) return match[1];
  return path.split('/').pop() || 'unknown';
}

export interface RenderGoneDetails {
  reason: string;
  exitCode: number;
}

export function describeRenderGone(details: RenderGoneDetails, url: string): string {
  return `render-process-gone: page=${pageName(url)} reason=${details.reason} exitCode=${details.exitCode}`;
}

export interface ChildGoneDetails {
  type: string;
  reason: string;
  exitCode: number;
  serviceName?: string;
  name?: string;
}

// For app.on('child-process-gone') (GPU, utility and plugin processes).
export function describeChildGone(details: ChildGoneDetails): string {
  const parts = [
    `type=${details.type}`,
    `reason=${details.reason}`,
    `exitCode=${details.exitCode}`,
  ];
  if (details.serviceName) parts.push(`service=${details.serviceName}`);
  if (details.name) parts.push(`name=${details.name}`);
  return `child-process-gone: ${parts.join(' ')}`;
}

/** A clean exit of a utility process is not worth a warning */
export function isCleanExit(details: { reason: string }): boolean {
  return details.reason === 'clean-exit';
}
