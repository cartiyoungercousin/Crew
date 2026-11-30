import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { shareFileFor } from './wrappedShare';

describe('where a shared picture is written', () => {
  const root = join('userData', 'share-tmp');

  it('gives two shares of the same card two different files, so one clean-up cannot delete the other', () => {
    const a = shareFileFor(root, 'crew-wrapped.png', 'id-one');
    const b = shareFileFor(root, 'crew-wrapped.png', 'id-two');
    expect(a.path).not.toBe(b.path);
    expect(a.folder).not.toBe(b.folder);
  });

  it('stays directly inside the temp folder whatever the id or the file name says', () => {
    const r = shareFileFor(root, '../../evil.sh', '../../etc');
    expect(dirname(r.folder)).toBe(root);
    expect(dirname(r.path)).toBe(r.folder);
    expect(r.path).toMatch(/\.png$/);
    expect(shareFileFor(root, 'a.png', '..').folder).toBe(join(root, 'share'));
  });
});
