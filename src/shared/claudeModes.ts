import type { PermissionProfile } from './agent';
import { SAFETY_ORDER, engineHasProfile } from './engines';

export const CLAUDE_APP_MODE_NAME: Readonly<Record<PermissionProfile, string | null>> = {
  read_only: null,
  plan: 'Plan',
  ask: 'Manual',
  accept_edits: 'Accept edits',
  auto: 'Auto',
};

export function claudeAppModeNote(profile: PermissionProfile): string {
  const name = CLAUDE_APP_MODE_NAME[profile];
  return name === null
    ? 'The Claude app has no matching mode.'
    : `Called ${name} in the Claude app.`;
}

type Mapped = { profile: PermissionProfile; exact: boolean; claudeName: string };

const MODES: Readonly<Record<string, Mapped>> = {
  default: { profile: 'ask', exact: true, claudeName: 'Manual' },
  manual: { profile: 'ask', exact: true, claudeName: 'Manual' },
  acceptedits: { profile: 'accept_edits', exact: true, claudeName: 'Accept edits' },
  plan: { profile: 'plan', exact: true, claudeName: 'Plan' },
  auto: { profile: 'auto', exact: true, claudeName: 'Auto' },
  // no full-access profile exists in Crew, so Bypass lands on the nearest one below it
  bypasspermissions: { profile: 'auto', exact: false, claudeName: 'Bypass' },
  // refuses anything not already allowed: Crew's closest is read-only
  dontask: { profile: 'read_only', exact: false, claudeName: "Don't ask" },
};

export interface InheritedProfile {
  profile: PermissionProfile;
  exact: boolean;
  claudeName: string;
}

export function profileFromClaudeMode(
  raw: unknown,
  adapter: 'claude-cli' = 'claude-cli',
): InheritedProfile | null {
  if (typeof raw !== 'string') return null;
  const mapped = MODES[raw.trim().toLowerCase()];
  if (!mapped) return null;
  if (engineHasProfile(adapter, mapped.profile)) return { ...mapped };
  const at = SAFETY_ORDER.indexOf(mapped.profile);
  for (let i = at - 1; i >= 0; i--) {
    const p = SAFETY_ORDER[i];
    if (p && engineHasProfile(adapter, p)) {
      return { profile: p, exact: false, claudeName: mapped.claudeName };
    }
  }
  return null;
}

// The chat line that says what Crew did with the permissions.
export function inheritedProfileNote(inherited: InheritedProfile, profileName: string): string {
  return inherited.exact
    ? `Kept ${profileName} from the Claude app. You can change it with the Permissions button above the message box.`
    : `Closest match to ${inherited.claudeName} in the Claude app: ${profileName}. You can change it with the Permissions button above the message box.`;
}

export function claudeModeForHandoff(profile: PermissionProfile): string | null {
  switch (profile) {
    case 'plan':
      return 'plan';
    case 'accept_edits':
      return 'acceptEdits';
    case 'auto':
      return 'auto';
    case 'ask':
    case 'read_only':
      return null;
  }
}
