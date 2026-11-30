import { describe, expect, it } from 'vitest';
import { SURFACE } from '../../renderer/shared/theme/sceneTokens';
import { MAX_ROOM_LEVEL } from './levels';
import {
  ALL_THEMES,
  COLLECTION_THEMES,
  COLLECTION_THEME_IDS,
  collectionThemesFor,
  isCollectionTheme,
  REWARD_THEMES,
  REWARD_THEME_IDS,
  ROOM_THEMES,
  THEME_IDS,
  activeTheme,
  isRewardTheme,
  isThemeId,
  levelName,
  rewardOfTheme,
  rewardThemeAllowed,
  themeForLevel,
  themeOf,
  themeUnlocked,
  themesFor,
  unlockedRewardThemes,
} from './themes';

const HEX = /^#[0-9A-Fa-f]{6}$/;

describe('the room themes', () => {
  it('has one themed room for each level, in order, with its own name', () => {
    expect(ROOM_THEMES.map((t) => t.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(ROOM_THEMES.map((t) => t.id)).toEqual([...THEME_IDS]);
    expect(new Set(ROOM_THEMES.map((t) => t.name)).size).toBe(MAX_ROOM_LEVEL);
    for (const t of ROOM_THEMES) {
      expect(t.name.split(/\s+/).length, t.name).toBeLessThanOrEqual(3);
      expect(themeOf(t.id)).toBe(t);
      expect(themeForLevel(t.level)).toBe(t);
      expect(levelName(t.level)).toBe(t.name);
    }
  });

  it('keeps Level 1 the room exactly as it was', () => {
    const t = themeForLevel(1);
    expect(t.id).toBe('starter');
    expect(t.wallA.color.toUpperCase()).toBe(SURFACE.wallA);
    expect(t.wallB.color.toUpperCase()).toBe(SURFACE.wallB);
    expect(t.wainscot.toUpperCase()).toBe(SURFACE.wainscot);
    expect(t.trim.toUpperCase()).toBe(SURFACE.trim);
    expect(t.curtain.toUpperCase()).toBe(SURFACE.curtain);
    expect(t.floor.pattern).toBe('parquet');
    expect(t.floor.color.toUpperCase()).toBe(SURFACE.floorTint);
    expect(t.floor.edge.toUpperCase()).toBe(SURFACE.floorEdge);
    expect(t.tintMix).toBe(0);
  });

  it('writes every colour as a hex, and keeps the light tint gentle', () => {
    for (const t of ROOM_THEMES) {
      for (const c of [
        t.wallA.color,
        t.wallA.accent,
        t.wallB.color,
        t.wallB.accent,
        t.wainscot,
        t.trim,
        t.curtain,
        t.rug.body,
        t.rug.stripe,
        t.floor.color,
        t.floor.accent,
        t.floor.edge,
        t.tint,
        ...t.swatch,
      ])
        expect(c, `${t.id} ${c}`).toMatch(HEX);
      expect(t.tintMix, t.id).toBeGreaterThanOrEqual(0);
      expect(t.tintMix, t.id).toBeLessThanOrEqual(0.2);
    }
  });

  it('makes every level read differently at a glance: no two levels share a wall, floor and trim', () => {
    const key = (i: number): string => {
      const t = ROOM_THEMES[i]!;
      return [t.wallA.color, t.wallB.color, t.floor.pattern, t.floor.color, t.trim].join('|');
    };
    expect(new Set(ROOM_THEMES.map((_, i) => key(i))).size).toBe(MAX_ROOM_LEVEL);
    // and neighbouring levels differ in more than a shade
    const far = (a: string, b: string): number => {
      const p = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      const [ar, ag, ab] = p(a);
      const [br, bg, bb] = p(b);
      return Math.abs(ar! - br!) + Math.abs(ag! - bg!) + Math.abs(ab! - bb!);
    };
    for (let i = 1; i < ROOM_THEMES.length; i++) {
      const a = ROOM_THEMES[i - 1]!;
      const b = ROOM_THEMES[i]!;
      const differs =
        a.floor.pattern !== b.floor.pattern ||
        a.wallA.pattern !== b.wallA.pattern ||
        a.wallB.pattern !== b.wallB.pattern ||
        far(a.floor.color, b.floor.color) > 90 ||
        far(a.wallB.color, b.wallB.color) > 120;
      expect(differs, `${a.id} -> ${b.id}`).toBe(true);
    }
  });

  it('shows the theme of the level by default, and the one the owner picked among the ones the room has reached', () => {
    expect(activeTheme({ level: 3, theme: null }).id).toBe('coffee');
    expect(activeTheme({ level: 3, theme: 'studio' }).id).toBe('studio');
    // a pick above the level is ignored (a stored value is not trusted)
    expect(activeTheme({ level: 3, theme: 'library' }).id).toBe('coffee');
    expect(activeTheme({ level: 10, theme: 'starter' }).id).toBe('starter');
    expect(themeUnlocked(4, 'garden')).toBe(true);
    expect(themeUnlocked(4, 'modern')).toBe(false);
    expect(themesFor(1).map((t) => t.id)).toEqual(['starter']);
    expect(themesFor(5).map((t) => t.id)).toEqual([
      'starter',
      'studio',
      'coffee',
      'garden',
      'modern',
    ]);
    expect(themesFor(10)).toHaveLength(10);
    expect(isThemeId('loft')).toBe(true);
    expect(isThemeId('disco')).toBe(false);
    expect(isThemeId(7)).toBe(false);
  });

  it('clamps the level it is asked about', () => {
    expect(themeForLevel(0).id).toBe('starter');
    expect(themeForLevel(99).id).toBe('penthouse');
    expect(themeForLevel(Number.NaN).id).toBe('starter');
  });
});

describe('reward themes (the Treehouse Office) are not level themes', () => {
  const unlockedAll = ['treehouse-office'];

  it('lives apart from the ten level themes: never listed, never a level default', () => {
    expect([...REWARD_THEME_IDS]).toEqual(['treehouse']);
    expect(REWARD_THEMES.map((t) => t.id)).toEqual(['treehouse']);
    expect(ALL_THEMES).toHaveLength(
      ROOM_THEMES.length + REWARD_THEMES.length + COLLECTION_THEMES.length,
    );
    for (const id of REWARD_THEME_IDS) {
      expect(ROOM_THEMES.some((t) => t.id === id)).toBe(false);
      expect((THEME_IDS as readonly string[]).includes(id)).toBe(false);
    }
    for (let level = -2; level <= 14; level++) {
      expect(themeForLevel(level).reward, `level ${level}`).toBeUndefined();
      expect(isRewardTheme(themeForLevel(level).id)).toBe(false);
      expect(themesFor(level).some((t) => t.id === 'treehouse')).toBe(false);
      expect(levelName(level)).not.toBe('Treehouse Office');
    }
    expect(isThemeId('treehouse')).toBe(true);
    expect(isRewardTheme('treehouse')).toBe(true);
    expect(isRewardTheme('starter')).toBe(false);
  });

  it('is tied to its reward and to no level', () => {
    const t = themeOf('treehouse');
    expect(t.reward).toBe('treehouse-office');
    expect(t.level).toBe(0);
    expect(t.fx).toBe('treehouse');
    expect(rewardOfTheme('treehouse')).toBe('treehouse-office');
    expect(rewardOfTheme('loft')).toBeNull();
  });

  it('may be worn at ANY level once unlocked, and never before', () => {
    for (let level = 1; level <= 10; level++) {
      expect(themeUnlocked(level, 'treehouse')).toBe(true); // the level never holds a reward theme back
      expect(activeTheme({ level, theme: 'treehouse' }, unlockedAll).id, `lv ${level}`).toBe(
        'treehouse',
      );
      // locked: the room falls back to its own level's theme
      expect(activeTheme({ level, theme: 'treehouse' }, []).id).toBe(themeForLevel(level).id);
      expect(activeTheme({ level, theme: 'treehouse' }).id).toBe(themeForLevel(level).id);
    }
    expect(rewardThemeAllowed('treehouse', [])).toBe(false);
    expect(rewardThemeAllowed('treehouse', ['ember'])).toBe(false);
    expect(rewardThemeAllowed('treehouse', ['treehouse-office'])).toBe(true);
    expect(rewardThemeAllowed('loft', [])).toBe(true);
    expect(unlockedRewardThemes([])).toEqual([]);
    expect(unlockedRewardThemes(unlockedAll).map((x) => x.id)).toEqual(['treehouse']);
  });

  it('is written with valid colours, a gentle tint and the timber paint', () => {
    const t = themeOf('treehouse');
    for (const c of [
      t.wallA.color,
      t.wallA.accent,
      t.wallB.color,
      t.wallB.accent,
      t.wainscot,
      t.trim,
      t.curtain,
      t.rug.body,
      t.rug.stripe,
      t.floor.color,
      t.floor.accent,
      t.floor.edge,
      t.tint,
      ...t.swatch,
    ])
      expect(c).toMatch(HEX);
    expect(t.tintMix).toBeLessThanOrEqual(0.2);
    expect(t.wallA.pattern).toBe('timber');
    expect(t.wallB.pattern).toBe('timber');
    expect(t.wallA.canopy).toBe(true);
    expect(t.floor.pattern).toBe('boards');
    expect(t.name.split(/\s+/).length).toBeLessThanOrEqual(3);
  });
});

describe('the collection themes (more rooms to wear)', () => {
  it('lists six rooms, each opening at a level of its own and never a level default', () => {
    expect([...COLLECTION_THEME_IDS]).toEqual(COLLECTION_THEMES.map((t) => t.id));
    expect(COLLECTION_THEMES).toHaveLength(6);
    for (const t of COLLECTION_THEMES) {
      expect(t.collection, t.id).toBe(true);
      expect(t.reward, t.id).toBeUndefined();
      expect(t.level, t.id).toBeGreaterThanOrEqual(3);
      expect(t.level, t.id).toBeLessThanOrEqual(MAX_ROOM_LEVEL);
      expect(ROOM_THEMES.some((r) => r.id === t.id)).toBe(false);
      expect(isCollectionTheme(t.id)).toBe(true);
      expect(isThemeId(t.id)).toBe(true);
      expect(isRewardTheme(t.id)).toBe(false);
      expect(t.line, t.id).toMatch(/\S/);
      expect(t.name.split(/\s+/).length, t.name).toBeLessThanOrEqual(3);
    }
    for (let level = -2; level <= 14; level++) {
      expect(isCollectionTheme(themeForLevel(level).id)).toBe(false);
      expect(themesFor(level).some((t) => isCollectionTheme(t.id))).toBe(false);
    }
  });

  it('opens by level, like the ten that come with one', () => {
    expect(collectionThemesFor(1)).toEqual([]);
    expect(collectionThemesFor(3).map((t) => t.id)).toEqual(['seaside']);
    expect(collectionThemesFor(10)).toHaveLength(6);
    for (const t of COLLECTION_THEMES) {
      expect(themeUnlocked(t.level, t.id)).toBe(true);
      expect(themeUnlocked(t.level - 1, t.id)).toBe(false);
      expect(activeTheme({ level: t.level, theme: t.id }).id).toBe(t.id);
      // a pick the room has not reached falls back to its level's theme
      expect(activeTheme({ level: t.level - 1, theme: t.id }).id).toBe(
        themeForLevel(t.level - 1).id,
      );
    }
  });

  it('writes every colour as a hex, keeps the tint gentle and reads differently from every other room', () => {
    const seen = new Set<string>();
    for (const t of ALL_THEMES) {
      const key = [t.wallA.color, t.wallB.color, t.floor.pattern, t.floor.color, t.trim].join('|');
      expect(seen.has(key), t.id).toBe(false);
      seen.add(key);
    }
    for (const t of COLLECTION_THEMES) {
      for (const c of [
        t.wallA.color,
        t.wallA.accent,
        t.wallB.color,
        t.wallB.accent,
        t.wainscot,
        t.trim,
        t.curtain,
        t.rug.body,
        t.rug.stripe,
        t.floor.color,
        t.floor.accent,
        t.floor.edge,
        t.tint,
        ...t.swatch,
      ])
        expect(c).toMatch(HEX);
      expect(t.tintMix, t.id).toBeLessThanOrEqual(0.2);
    }
  });
});
