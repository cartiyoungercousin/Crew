import { describe, expect, it } from 'vitest';
import { mergeSettings, parseSettingInput, SETTING_DEFAULTS, validateSetting } from '../settings';
import {
  isMoodTrackPrefs,
  isMusicFolderSetting,
  isMusicSource,
  isMusicTrackId,
  MAIN_ONLY_SETTINGS,
  musicTrackUrl,
} from './types';

describe('music settings defaults', () => {
  it('start on the Crew mix with nothing chosen, my songs shuffled and untouched, Spotify pausing Crew', () => {
    expect(SETTING_DEFAULTS['music.source']).toBe('mix');
    expect(SETTING_DEFAULTS['music.mixIncludesMine']).toBe(false);
    expect(SETTING_DEFAULTS['music.folder']).toBe('');
    expect(SETTING_DEFAULTS['music.myShuffle']).toBe(true);
    expect(SETTING_DEFAULTS['music.myAsIs']).toBe(true);
    expect(SETTING_DEFAULTS['music.moodTracks']).toEqual({});
    expect(SETTING_DEFAULTS['music.spotify']).toEqual([]);
    expect(SETTING_DEFAULTS['music.spotifyPausesMusic']).toBe(true);
  });

  it('every default passes its own validator', () => {
    for (const key of Object.keys(SETTING_DEFAULTS).filter((k) => k.startsWith('music.'))) {
      const result = validateSetting(key as 'music.source', (SETTING_DEFAULTS as never)[key]);
      expect(result.ok, key).toBe(true);
    }
  });

  it('a stored bad value falls back to the default', () => {
    const merged = mergeSettings({
      'music.source': 'radio',
      'music.spotify': [{ kind: 'user', id: 'x', name: 'y' }],
      'music.folder': 'C:\\Music\u0000',
      'music.myAsIs': false,
    });
    expect(merged['music.source']).toBe('mix');
    expect(merged['music.spotify']).toEqual([]);
    expect(merged['music.folder']).toBe('');
    expect(merged['music.myAsIs']).toBe(false);
  });
});

describe('music setting validators', () => {
  it('the source is one of three words', () => {
    expect(isMusicSource('mix')).toBe(true);
    expect(isMusicSource('mine')).toBe(true);
    expect(isMusicSource('off')).toBe(true);
    expect(isMusicSource('spotify')).toBe(false);
    expect(isMusicSource(undefined)).toBe(false);
  });

  it('mood preferences name a known mood and a plain track key', () => {
    expect(isMoodTrackPrefs({})).toBe(true);
    expect(isMoodTrackPrefs({ calm: 'lofi-hip-hop-loop', 'late-night': 'jazz-improvisation-looped' })).toBe(true);
    expect(isMoodTrackPrefs({ attentive: 'lofi-hip-hop-loop' })).toBe(false);
    expect(isMoodTrackPrefs({ calm: '../x' })).toBe(false);
    expect(isMoodTrackPrefs({ calm: 5 })).toBe(false);
    expect(isMoodTrackPrefs([])).toBe(false);
    expect(isMoodTrackPrefs(null)).toBe(false);
  });

  it('the folder is empty or a plain path', () => {
    expect(isMusicFolderSetting('')).toBe(true);
    expect(isMusicFolderSetting('C:\\Users\\me\\Music')).toBe(true);
    expect(isMusicFolderSetting('C:\\Music\nmore')).toBe(false);
    expect(isMusicFolderSetting('x'.repeat(2000))).toBe(false);
    expect(isMusicFolderSetting(4)).toBe(false);
  });

  it('the folder can only be written by main, not through the generic setting call', () => {
    expect(MAIN_ONLY_SETTINGS.has('music.folder')).toBe(true);
    expect(MAIN_ONLY_SETTINGS.has('music.source')).toBe(false);
  });

  it('settings input carries the new keys through the shared check', () => {
    expect(parseSettingInput('music.source', 'mine').ok).toBe(true);
    expect(parseSettingInput('music.source', 'radio').ok).toBe(false);
    expect(parseSettingInput('music.spotifyPausesMusic', 'yes').ok).toBe(false);
  });

  it('a track id is 16 hex digits and its address carries nothing else', () => {
    expect(isMusicTrackId('0123456789abcdef')).toBe(true);
    expect(isMusicTrackId('0123456789ABCDEF')).toBe(false);
    expect(isMusicTrackId('0123456789abcde')).toBe(false);
    expect(isMusicTrackId('../../etc/passwd')).toBe(false);
    expect(musicTrackUrl('0123456789abcdef')).toBe('crew-music://lib/0123456789abcdef');
  });
});
