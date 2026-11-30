// The VRM license gate

export interface Vrm0MetaLike {
  metaVersion: '0';
  title?: string;
  author?: string;
  licenseName?: string;
  allowedUserName?: string;
  commercialUssageName?: string;
  violentUssageName?: string;
  sexualUssageName?: string;
  otherLicenseUrl?: string;
}

export interface Vrm1MetaLike {
  metaVersion: '1';
  name?: string;
  authors?: string[];
  licenseUrl?: string;
  avatarPermission?: string;
  commercialUsage?: string;
  allowExcessivelyViolentUsage?: boolean;
  allowExcessivelySexualUsage?: boolean;
  allowRedistribution?: boolean;
  modification?: string;
  otherLicenseUrl?: string;
}

export type VrmMetaLike = Vrm0MetaLike | Vrm1MetaLike;

export type Tone = 'ok' | 'warn' | 'info';

export interface LicenseRow {
  label: string;
  value: string;
  tone: Tone;
}

export interface LicenseSummary {
  formatVersion: '0.x' | '1.0';
  title: string;
  author: string;
  rows: LicenseRow[];
  // Things the user should read twice before accepting. Empty = nothing restrictive stated.
  warnings: string[];
  licenseUrl: string | null;
}

const NOT_STATED = 'Not stated';

function text(value: string | undefined | null): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : NOT_STATED;
}

const VRM0_LICENSES: Record<string, string> = {
  CC0: 'CC0 (public domain)',
  CC_BY: 'CC BY',
  CC_BY_NC: 'CC BY-NC',
  CC_BY_NC_ND: 'CC BY-NC-ND',
  CC_BY_NC_SA: 'CC BY-NC-SA',
  CC_BY_ND: 'CC BY-ND',
  CC_BY_SA: 'CC BY-SA',
  Other: 'Other (see the license link)',
  Redistribution_Prohibited: 'Redistribution prohibited',
};

const VRM0_ALLOWED_USER: Record<string, string> = {
  Everyone: 'Everyone',
  ExplicitlyLicensedPerson: 'Only people the author explicitly licensed',
  OnlyAuthor: 'Only the author',
};

const VRM1_AVATAR_PERMISSION: Record<string, string> = {
  everyone: 'Everyone',
  onlySeparatelyLicensedPerson: 'Only people the author separately licensed',
  onlyAuthor: 'Only the author',
};

const VRM1_COMMERCIAL: Record<string, string> = {
  personalNonProfit: 'Personal, non-profit use only',
  personalProfit: 'Personal use, including for profit',
  corporation: 'Corporate use allowed',
};

const VRM1_MODIFICATION: Record<string, string> = {
  prohibited: 'Modification prohibited',
  allowModification: 'Modification allowed',
  allowModificationRedistribution: 'Modification and redistribution of modified versions allowed',
};

function allowDisallow(value: string | undefined): { value: string; allowed: boolean | null } {
  if (value === 'Allow') return { value: 'Allowed', allowed: true };
  if (value === 'Disallow') return { value: 'Not allowed', allowed: false };
  return { value: NOT_STATED, allowed: null };
}

function yesNo(value: boolean | undefined): { value: string; allowed: boolean | null } {
  if (value === true) return { value: 'Allowed', allowed: true };
  if (value === false) return { value: 'Not allowed', allowed: false };
  return { value: NOT_STATED, allowed: null };
}

function summarizeVrm0(meta: Vrm0MetaLike): LicenseSummary {
  const rows: LicenseRow[] = [];
  const warnings: string[] = [];

  const license = meta.licenseName
    ? (VRM0_LICENSES[meta.licenseName] ?? meta.licenseName)
    : NOT_STATED;
  rows.push({ label: 'License', value: license, tone: meta.licenseName ? 'info' : 'warn' });
  if (!meta.licenseName) warnings.push('The file does not state a license.');
  if (meta.licenseName === 'Redistribution_Prohibited') {
    warnings.push('The author prohibits redistribution of this model.');
  }

  const user = meta.allowedUserName
    ? (VRM0_ALLOWED_USER[meta.allowedUserName] ?? meta.allowedUserName)
    : NOT_STATED;
  rows.push({
    label: 'Who may use this avatar',
    value: user,
    tone: meta.allowedUserName === 'Everyone' ? 'ok' : 'warn',
  });
  if (meta.allowedUserName && meta.allowedUserName !== 'Everyone') {
    warnings.push(`Use is limited: ${user.toLowerCase()}.`);
  }

  const commercial = allowDisallow(meta.commercialUssageName);
  rows.push({
    label: 'Commercial use',
    value: commercial.value,
    tone: commercial.allowed === true ? 'ok' : commercial.allowed === false ? 'warn' : 'info',
  });
  if (commercial.allowed === false) warnings.push('Commercial use is not allowed.');

  rows.push({
    label: 'Violent content',
    value: allowDisallow(meta.violentUssageName).value,
    tone: 'info',
  });
  rows.push({
    label: 'Sexual content',
    value: allowDisallow(meta.sexualUssageName).value,
    tone: 'info',
  });

  const licenseUrl = meta.otherLicenseUrl?.trim() || null;
  if (licenseUrl) rows.push({ label: 'License link', value: licenseUrl, tone: 'info' });

  return {
    formatVersion: '0.x',
    title: text(meta.title),
    author: text(meta.author),
    rows,
    warnings,
    licenseUrl,
  };
}

function summarizeVrm1(meta: Vrm1MetaLike): LicenseSummary {
  const rows: LicenseRow[] = [];
  const warnings: string[] = [];

  const licenseUrl = meta.licenseUrl?.trim() || null;
  rows.push({
    label: 'License',
    value: licenseUrl ?? NOT_STATED,
    tone: licenseUrl ? 'info' : 'warn',
  });
  if (!licenseUrl) warnings.push('The file does not link to a license.');

  const permission = meta.avatarPermission
    ? (VRM1_AVATAR_PERMISSION[meta.avatarPermission] ?? meta.avatarPermission)
    : NOT_STATED;
  rows.push({
    label: 'Who may use this avatar',
    value: permission,
    tone: meta.avatarPermission === 'everyone' ? 'ok' : 'warn',
  });
  if (meta.avatarPermission && meta.avatarPermission !== 'everyone') {
    warnings.push(`Use is limited: ${permission.toLowerCase()}.`);
  }

  const commercial = meta.commercialUsage
    ? (VRM1_COMMERCIAL[meta.commercialUsage] ?? meta.commercialUsage)
    : NOT_STATED;
  rows.push({
    label: 'Commercial use',
    value: commercial,
    tone: meta.commercialUsage === 'personalNonProfit' ? 'warn' : 'info',
  });
  if (meta.commercialUsage === 'personalNonProfit') {
    warnings.push('Only personal, non-profit use is allowed.');
  }

  const redistribution = yesNo(meta.allowRedistribution);
  rows.push({
    label: 'Redistribution',
    value: redistribution.value,
    tone: redistribution.allowed === false ? 'warn' : 'info',
  });

  const modification = meta.modification
    ? (VRM1_MODIFICATION[meta.modification] ?? meta.modification)
    : NOT_STATED;
  rows.push({ label: 'Modification', value: modification, tone: 'info' });

  rows.push({
    label: 'Excessively violent content',
    value: yesNo(meta.allowExcessivelyViolentUsage).value,
    tone: 'info',
  });
  rows.push({
    label: 'Excessively sexual content',
    value: yesNo(meta.allowExcessivelySexualUsage).value,
    tone: 'info',
  });

  const other = meta.otherLicenseUrl?.trim();
  if (other) rows.push({ label: 'Additional license link', value: other, tone: 'info' });

  const authors = (meta.authors ?? []).map((a) => a.trim()).filter(Boolean);
  return {
    formatVersion: '1.0',
    title: text(meta.name),
    author: authors.length > 0 ? authors.join(', ') : NOT_STATED,
    rows,
    warnings,
    licenseUrl: licenseUrl ?? other ?? null,
  };
}

// Readable summary of a VRM file's license metadata. Works for VRM 0.x and 1.0.
export function summarizeVrmLicense(meta: VrmMetaLike): LicenseSummary {
  return meta.metaVersion === '0' ? summarizeVrm0(meta) : summarizeVrm1(meta);
}
