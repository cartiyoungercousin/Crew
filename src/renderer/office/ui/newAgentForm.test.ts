import { describe, expect, it } from 'vitest';
import { sharedFolderNote, sharedFolderWith } from './newAgentForm';

const a = (name: string, workspacePath: string, extra: Record<string, unknown> = {}) => ({
  config: { name, workspacePath, ...extra },
});

describe('sharedFolderWith', () => {
  const agents = [
    a('Mia', 'C:\\Work\\App'),
    a('Leo', 'C:\\Work\\App', { worktreeOf: 'C:\\Work\\App' }),
    a('Zed', 'C:\\Work\\Other'),
    a('Fay', 'c:/work/app/', { remote: { ownerId: 'x' } }),
    a('Sess', 'C:\\Work\\Other', { external: { cwd: 'C:/work/app' } }),
  ];
  it('names own agents working directly in the folder (separators, case, trailing slash)', () => {
    expect(sharedFolderWith(agents, 'c:/WORK/app/', false)).toEqual(['Mia', 'Sess']);
  });
  it('is empty when the new agent gets its own branch', () => {
    expect(sharedFolderWith(agents, 'C:\\Work\\App', true)).toEqual([]);
  });
  it('skips isolated and friends agents, and empty folders', () => {
    expect(sharedFolderWith(agents, 'C:\\Work\\Nowhere', false)).toEqual([]);
    expect(sharedFolderWith(agents, null, false)).toEqual([]);
    expect(sharedFolderWith(agents, '  ', false)).toEqual([]);
  });
});

describe('sharedFolderNote', () => {
  it('says who, and offers Own branch only when it exists', () => {
    expect(sharedFolderNote(['Mia'], false)).toBe(
      'Mia already works directly in this folder. Their edits and always-allow rules will be shared.',
    );
    expect(sharedFolderNote(['Mia', 'Leo'], true)).toContain('Mia and Leo already work');
    expect(sharedFolderNote(['Mia'], true)).toContain('Tick Own branch');
    expect(sharedFolderNote(['A', 'B', 'C', 'D'], false)).toContain('A, B and 2 more');
  });
});
