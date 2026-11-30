import { join } from 'node:path';
import { runGit, type GitOptions, type GitResult } from './git';

const LFS: Readonly<Record<string, RegExp>> = {
  clean: /^git-lfs clean -- %f$/,
  smudge: /^git-lfs smudge (?:--skip )?-- %f$/,
  process: /^git-lfs filter-process(?: --skip)?$/,
};
/** submodules inside submodules */
const MAX_DEPTH = 5;

async function ownFilters(dir: string): Promise<string[] | null> {
  const listed = await runGit(
    [
      'config',
      '--show-scope',
      '--includes',
      '-z',
      '--get-regexp',
      '^(filter\\..*\\.(clean|smudge|process)|lfs\\.extension\\..*)$',
    ],
    { cwd: dir },
  );
  if (listed.code === 1) return []; // nothing set
  if (listed.code !== 0) return null;
  const names = new Set<string>();
  const all = new Set<string>();
  let extended = false;
  const parts = listed.stdout.split('\0');
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const scope = parts[i]!;
    const owners = scope === 'global' || scope === 'system';
    const entry = parts[i + 1]!;
    const cut = entry.indexOf('\n');
    const key = cut < 0 ? entry : entry.slice(0, cut);
    const value = cut < 0 ? '' : entry.slice(cut + 1);
    if (key.startsWith('lfs.')) {
      if (!owners) extended = true;
      continue;
    }
    const dot = key.lastIndexOf('.');
    const what = key.slice(dot + 1).toLowerCase();
    const name = key.slice('filter.'.length, dot);
    all.add(name);
    if (!owners && !LFS[what]?.test(value)) names.add(name);
  }
  return [...(extended ? all : names)];
}

async function submodules(dir: string): Promise<string[] | null> {
  const listed = await runGit(['ls-files', '-s', '-z'], { cwd: dir });
  if (listed.code !== 0) return null;
  return listed.stdout
    .split('\0')
    .filter((l) => l.startsWith('160000 '))
    .map((l) => join(dir, l.slice(l.indexOf('\t') + 1)));
}

async function collect(dir: string, names: Set<string>, depth: number): Promise<boolean> {
  const own = await ownFilters(dir);
  if (own === null) return false;
  for (const n of own) names.add(n);
  const inside = await submodules(dir);
  if (inside === null) return false;
  if (inside.length > 0 && depth >= MAX_DEPTH) return false;
  for (const sub of inside) {
    // Not checked out: git does not look into it either.
    const there = await runGit(['rev-parse', '--show-prefix'], { cwd: sub });
    if (there.code !== 0 || there.stdout.trim() !== '') continue;
    if (!(await collect(sub, names, depth + 1))) return false;
  }
  return true;
}

// settings go through the environment, not `-c`, because a filter's name may hold an `=`.
export function filtersOff(names: Iterable<string>): Record<string, string> {
  const env: Record<string, string> = {};
  let n = 0;
  const set = (key: string, value: string) => {
    env[`GIT_CONFIG_KEY_${n}`] = key;
    env[`GIT_CONFIG_VALUE_${n}`] = value;
    n += 1;
  };
  for (const name of names) {
    for (const what of Object.keys(LFS)) set(`filter.${name}.${what}`, '');
    set(`filter.${name}.required`, 'false');
  }
  if (n > 0) env.GIT_CONFIG_COUNT = String(n);
  return env;
}

// `git status <args>` in `dir`, running no program the project itself names.
export async function quietStatus(
  dir: string,
  args: readonly string[],
  options: Omit<GitOptions, 'cwd' | 'env'> = {},
): Promise<GitResult> {
  const names = new Set<string>();
  const root = await runGit(['rev-parse', '--show-toplevel'], { cwd: dir });
  const top = root.stdout.replace(/\r?\n$/, '');
  if (root.code !== 0 || top === '') return root.code === 0 ? { ...root, code: -1 } : root;
  if (!(await collect(top, names, 0)))
    return { code: -1, stdout: '', stderr: 'could not read the git settings', timedOut: false };
  return runGit(['status', ...args], { ...options, cwd: dir, env: filtersOff(names) });
}

export async function isClean(dir: string): Promise<boolean> {
  const result = await quietStatus(dir, ['--porcelain', '-z', '--untracked-files=normal']);
  return result.code === 0 && result.stdout === '';
}
