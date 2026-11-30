// The toolbar's small music controls, drawn to static markup for each state

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NO_MUSIC,
  musicControl,
  publishMusicView,
  registerMusicCommands,
  trackLine,
  type MusicView,
} from '../../audio/musicControl';
import { MusicControls, type MusicDensity } from './MusicControls';

const source = vi.hoisted(() => ({ value: 'mix' as 'mix' | 'mine' | 'off' }));
vi.mock('../../../shared/useSettings', () => ({
  useSetting: () => [source.value, () => undefined],
}));

const playing: MusicView = {
  ready: true,
  blocked: null,
  builtIn: [{ key: 'lofi-hip-hop-loop', title: 'Lofi Hip Hop Loop' }],
  now: {
    key: 'lofi-hip-hop-loop',
    title: 'Lofi Hip Hop Loop',
    artist: 'omfgdude',
    origin: 'crew',
    playing: true,
    paused: false,
    canPrevious: true,
    canNext: true,
    source: 'mix',
  },
};

function html(density: MusicDensity = 0): string {
  return renderToStaticMarkup(
    createElement(MusicControls, { density, cardOpen: false, onToggleCard: () => undefined }),
  );
}

afterEach(() => {
  publishMusicView(NO_MUSIC);
  source.value = 'mix';
});

describe('MusicControls', () => {
  it('shows the card button, previous, pause and next while music plays, with the track in the tooltips', () => {
    publishMusicView(playing);
    const out = html();
    expect(out).toContain('data-state="playing"');
    for (const id of ['music-card-button', 'music-previous', 'music-play', 'music-next']) {
      expect(out).toContain(`data-testid="${id}"`);
    }
    expect(out).toContain('aria-label="Pause music"');
    expect(out).toContain('Lofi Hip Hop Loop');
    expect(out).toContain('omfgdude');
    expect(out).toContain('aria-label="Next track"');
    expect(out).not.toContain('aria-disabled="true"');
  });

  it('offers Play while paused', () => {
    publishMusicView({ ...playing, now: { ...playing.now, playing: false, paused: true } });
    const out = html();
    expect(out).toContain('data-state="paused"');
    expect(out).toContain('aria-label="Play music"');
  });

  it('keeps every control, but inert and explained, while the sound is muted', () => {
    publishMusicView({ ...playing, blocked: 'muted' });
    const out = html();
    expect(out).toContain('data-state="blocked"');
    expect(out).toContain('Sound is muted');
    expect(out.match(/aria-disabled="true"/g)?.length).toBe(3);
    expect(out).not.toMatch(/ disabled=""/);
  });

  it('says the music is off, and offers to play the Crew mix, when the source is off', () => {
    source.value = 'off';
    publishMusicView({ ...playing, now: { ...playing.now, playing: false, source: 'off' } });
    const out = html();
    expect(out).toContain('data-state="off"');
    expect(out).toContain('aria-label="Play the Crew mix"');
    expect(out).toContain('Music is off');
  });

  it('keeps every control while music is not running yet (before audio starts)', () => {
    const out = html();
    expect(out).toContain('data-state="blocked"');
    expect(out).toContain('data-testid="music-play"');
  });

  it('gives up the card button, then Previous, as the toolbar narrows', () => {
    publishMusicView(playing);
    const quiet = html(1);
    expect(quiet).toContain('data-testid="music-card-button"');
    expect(quiet).not.toContain('data-testid="music-previous"');
    const tight = html(2);
    expect(tight).not.toContain('data-testid="music-card-button"');
    expect(tight).not.toContain('data-testid="music-previous"');
    expect(tight).toContain('data-testid="music-play"');
    expect(tight).toContain('data-testid="music-next"');
  });

  it('says there is no other track when Next has nowhere to go', () => {
    publishMusicView({ ...playing, now: { ...playing.now, canNext: false } });
    const out = html();
    expect(out).toContain('No other track to skip to');
  });
});

describe('the music store', () => {
  it('starts with a view that says not ready, and commands that do nothing', () => {
    expect(NO_MUSIC.ready).toBe(false);
    expect(() => musicControl.next()).not.toThrow();
  });

  it('calls the registered commands and forgets them (and the view) when removed', () => {
    const commands = { toggle: vi.fn(), next: vi.fn(), previous: vi.fn() };
    const remove = registerMusicCommands(commands);
    publishMusicView(playing);
    musicControl.toggle();
    musicControl.next();
    musicControl.previous();
    expect(commands.toggle).toHaveBeenCalledTimes(1);
    expect(commands.next).toHaveBeenCalledTimes(1);
    expect(commands.previous).toHaveBeenCalledTimes(1);
    remove();
    musicControl.next();
    expect(commands.next).toHaveBeenCalledTimes(1);
    expect(html()).toContain('data-state="blocked"'); // the view went back to "not ready"
  });

  it('formats a track line with or without an artist', () => {
    expect(trackLine({ title: 'A', artist: 'B' })).toBe('A · B');
    expect(trackLine({ title: 'A', artist: null })).toBe('A');
    expect(trackLine({ title: null, artist: 'B' })).toBe('');
  });
});
