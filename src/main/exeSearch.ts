const KEY = 'NoDefaultCurrentDirectoryInExePath';

const originalValue: string | undefined =
  process.platform === 'win32' ? process.env[KEY] : undefined;

if (process.platform === 'win32') process.env[KEY] = '1';

export function forAgentEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (process.platform !== 'win32') return env;
  if (originalValue === undefined) delete env[KEY];
  else env[KEY] = originalValue;
  return env;
}
