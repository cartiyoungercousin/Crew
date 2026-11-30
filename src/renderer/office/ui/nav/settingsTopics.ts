// The sections of the Settings panel, by the heading each one carries (".setting-title")

export interface SettingsTopic {
  title: string;
  keywords: string;
  crewOnly?: boolean;
}

export const SETTINGS_TOPICS: readonly SettingsTopic[] = [
  { title: 'AI engines', keywords: 'claude codex gemini cli sign in install model api key billing anthropic' },
  { title: 'Appearance', keywords: 'theme dark light interface mode professional crew look' },
  { title: 'Sound', keywords: 'volume music mute effects audio', crewOnly: true },
  {
    title: 'Your music',
    keywords: 'folder songs mp3 spotify playlist shuffle skip',
    crewOnly: true,
  },
  { title: 'Spoken updates', keywords: 'narration voice speak read aloud' },
  { title: 'Voice input', keywords: 'push to talk microphone dictate' },
  { title: 'Motion', keywords: 'reduced motion animation calm' },
  { title: 'Characters', keywords: 'cast face portrait avatar', crewOnly: true },
  { title: 'Your avatar', keywords: 'owner you character', crewOnly: true },
  { title: 'Desk buddies', keywords: 'overlay desktop buddies pets', crewOnly: true },
  {
    title: 'Graphics',
    keywords: 'quality gpu fps performance sky golden hour day night time',
    crewOnly: true,
  },
  { title: 'Calls', keywords: 'ring notify attention alert' },
  {
    title: 'Starting Crew',
    keywords:
      'login startup boot sign in launch open automatically tray menu bar background close window',
  },
  { title: 'Quitting Crew', keywords: 'quit close exit ask confirm claude app session' },
  { title: 'Hotkeys', keywords: 'shortcuts keys keyboard bindings' },
  { title: 'Permissions', keywords: 'approve allow ask auto edit profile' },
  { title: 'Guard rules', keywords: 'block deny safety rules protect' },
  { title: 'GitHub', keywords: 'pull request issues sign in repo' },
  { title: 'Terminal sessions', keywords: 'external sessions claude terminal watch' },
  { title: 'Your data', keywords: 'history export delete reset privacy backup' },
  { title: 'About', keywords: 'version licence credits update' },
];

export function scrollToSettingsTopic(title: string): boolean {
  const heading = [
    ...document.querySelectorAll<HTMLElement>('.settings-modal .setting-title'),
  ].find((h) => h.textContent?.trim() === title);
  if (!heading) return false;
  heading.scrollIntoView({ block: 'start', behavior: 'auto' });
  return true;
}
