import { describe, expect, it } from 'vitest';
import { summarizeVrmLicense } from './vrmLicense';

describe('summarizeVrmLicense: VRM 0.x', () => {
  it('summarizes a permissive model', () => {
    const s = summarizeVrmLicense({
      metaVersion: '0',
      title: 'Test Girl',
      author: 'Someone',
      licenseName: 'CC_BY',
      allowedUserName: 'Everyone',
      commercialUssageName: 'Allow',
      violentUssageName: 'Disallow',
      sexualUssageName: 'Disallow',
      otherLicenseUrl: 'https://example.com/license',
    });
    expect(s.formatVersion).toBe('0.x');
    expect(s.title).toBe('Test Girl');
    expect(s.author).toBe('Someone');
    const row = (label: string) => s.rows.find((r) => r.label === label)?.value;
    expect(row('License')).toBe('CC BY');
    expect(row('Who may use this avatar')).toBe('Everyone');
    expect(row('Commercial use')).toBe('Allowed');
    expect(row('Violent content')).toBe('Not allowed');
    expect(row('Sexual content')).toBe('Not allowed');
    expect(s.licenseUrl).toBe('https://example.com/license');
    expect(s.warnings).toEqual([]);
  });

  it('warns about restrictive terms', () => {
    const s = summarizeVrmLicense({
      metaVersion: '0',
      title: 'Locked',
      licenseName: 'Redistribution_Prohibited',
      allowedUserName: 'OnlyAuthor',
      commercialUssageName: 'Disallow',
    });
    expect(s.warnings.join(' ')).toMatch(/redistribution/i);
    expect(s.warnings.join(' ')).toMatch(/only the author/i);
    expect(s.warnings.join(' ')).toMatch(/commercial use is not allowed/i);
  });

  it('says "Not stated" and warns when the license fields are missing', () => {
    const s = summarizeVrmLicense({ metaVersion: '0' });
    expect(s.title).toBe('Not stated');
    expect(s.author).toBe('Not stated');
    expect(s.rows.find((r) => r.label === 'License')?.value).toBe('Not stated');
    expect(s.warnings.join(' ')).toMatch(/does not state a license/i);
  });

  it('passes unknown license names through', () => {
    const s = summarizeVrmLicense({ metaVersion: '0', licenseName: 'Mystery' });
    expect(s.rows.find((r) => r.label === 'License')?.value).toBe('Mystery');
  });
});

describe('summarizeVrmLicense: VRM 1.0', () => {
  it('summarizes a permissive model', () => {
    const s = summarizeVrmLicense({
      metaVersion: '1',
      name: 'Avatar One',
      authors: ['Ann', 'Bo'],
      licenseUrl: 'https://vrm.dev/licenses/1.0/',
      avatarPermission: 'everyone',
      commercialUsage: 'corporation',
      allowRedistribution: true,
      modification: 'allowModification',
      allowExcessivelyViolentUsage: false,
      allowExcessivelySexualUsage: false,
    });
    expect(s.formatVersion).toBe('1.0');
    expect(s.title).toBe('Avatar One');
    expect(s.author).toBe('Ann, Bo');
    const row = (label: string) => s.rows.find((r) => r.label === label)?.value;
    expect(row('License')).toBe('https://vrm.dev/licenses/1.0/');
    expect(row('Who may use this avatar')).toBe('Everyone');
    expect(row('Commercial use')).toBe('Corporate use allowed');
    expect(row('Redistribution')).toBe('Allowed');
    expect(row('Modification')).toBe('Modification allowed');
    expect(row('Excessively violent content')).toBe('Not allowed');
    expect(row('Excessively sexual content')).toBe('Not allowed');
    expect(s.licenseUrl).toBe('https://vrm.dev/licenses/1.0/');
    expect(s.warnings).toEqual([]);
  });

  it('warns about restrictive terms', () => {
    const s = summarizeVrmLicense({
      metaVersion: '1',
      name: 'Locked',
      authors: [],
      licenseUrl: '',
      avatarPermission: 'onlyAuthor',
      commercialUsage: 'personalNonProfit',
      allowRedistribution: false,
    });
    expect(s.author).toBe('Not stated');
    expect(s.warnings.join(' ')).toMatch(/does not link to a license/i);
    expect(s.warnings.join(' ')).toMatch(/only the author/i);
    expect(s.warnings.join(' ')).toMatch(/non-profit/i);
    expect(s.rows.find((r) => r.label === 'Redistribution')?.value).toBe('Not allowed');
  });
});
