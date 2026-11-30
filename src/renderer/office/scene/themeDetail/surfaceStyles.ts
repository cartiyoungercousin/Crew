// What each room theme's surfaces are made of

import type { RoomTheme, ThemeId } from '@shared/roomStyle/themes';
import { mix, shade } from '../paintKit';
import type { FloorSpec } from './floorSurfaces';
import type { PanelSpec, WallSpec } from './wallSurfaces';

export const WALL_H = 2.7;

export type FloorStyle = FloorSpec | 'kit' | 'boards';
export type WallStyle = WallSpec | 'canvas';

export interface ThemeSurfaces {
  floor: FloorStyle;
  wallA: WallStyle;
  wallB: WallStyle;
  panelling: PanelSpec | null | 'none';
}

function hexOf(css: string): string {
  const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(css);
  if (!m) return css;
  const h = (n: string): string => Math.round(Number(n)).toString(16).padStart(2, '0');
  return `#${h(m[1]!)}${h(m[2]!)}${h(m[3]!)}`;
}
const darker = (hex: string, k: number): string => hexOf(shade(hex, -k));
const lighter = (hex: string, k: number): string => hexOf(shade(hex, k));
const between = (a: string, b: string, k: number): string => hexOf(mix(a, b, k));

/** The surfaces of a theme */
export function surfacesFor(theme: RoomTheme): ThemeSurfaces {
  const A = theme.wallA;
  const B = theme.wallB;
  const F = theme.floor;
  switch (theme.id as ThemeId) {
    case 'starter':
      return {
        floor: 'kit',
        wallA: { kind: 'plaster', color: A.color, accent: A.accent, height: WALL_H, mottle: 0.04 },
        wallB: { kind: 'plaster', color: B.color, accent: B.accent, height: WALL_H, mottle: 0.04 },
        panelling: null,
      };
    case 'studio':
      return {
        floor: {
          kind: 'planks',
          color: F.color,
          accent: F.accent,
          metres: 2.4,
          rows: 8,
          grain: 0.85,
          nails: true,
          splatter: ['#E4572E', '#3FA7D6', '#F0C040', '#7CC9A2', '#C86AA8'],
        },
        wallA: {
          kind: 'stripes',
          color: A.color,
          accent: A.accent,
          height: WALL_H,
          stripe: 0.18,
          sheen: false,
        },
        wallB: {
          kind: 'stripes',
          color: B.color,
          accent: B.accent,
          height: WALL_H,
          stripe: 0.18,
          sheen: false,
        },
        panelling: {
          kind: 'beadboard',
          color: theme.wainscot,
          accent: darker(theme.wainscot, 0.45),
          grain: 0.5,
        },
      };
    case 'coffee':
      return {
        floor: {
          kind: 'tiles',
          color: F.color,
          accent: between(F.accent, F.color, 0.55),
          metres: 2.4,
          tile: 0.4,
          check: true,
          grout: between(F.edge, F.color, 0.45),
          speckle: 0.4,
        },
        wallA: { kind: 'plaster', color: A.color, accent: A.accent, height: WALL_H, mottle: 0.07 },
        wallB: { kind: 'brick', color: B.color, accent: B.accent, height: WALL_H, weather: 0.7 },
        panelling: {
          kind: 'raised',
          color: theme.wainscot,
          accent: darker(theme.wainscot, 0.55),
          grain: 0.55,
        },
      };
    case 'garden':
      return {
        floor: {
          kind: 'flagstone',
          color: '#E7DBBA',
          accent: '#B9A97F',
          metres: 3,
          stones: 4,
          moss: '#8FA867',
        },
        wallA: { kind: 'plaster', color: A.color, accent: A.accent, height: WALL_H, mottle: 0.06 },
        wallB: {
          kind: 'botanical',
          color: B.color,
          accent: '#86AC74',
          extra: '#FFF3C8',
          height: WALL_H,
        },
        panelling: {
          kind: 'beadboard',
          color: theme.wainscot,
          accent: darker(theme.wainscot, 0.22),
          grain: 0,
        },
      };
    case 'modern':
      return {
        floor: {
          kind: 'tiles',
          color: F.color,
          accent: F.accent,
          metres: 2.4,
          tile: 0.6,
          grout: darker(F.color, 0.12),
          speckle: 0.9,
        },
        wallA: { kind: 'plaster', color: A.color, accent: A.accent, height: WALL_H, mottle: 0.03 },
        wallB: { kind: 'slats', color: B.color, accent: B.accent, height: WALL_H },
        panelling: 'none',
      };
    case 'library':
      return {
        floor: {
          kind: 'planks',
          color: F.color,
          accent: darker(F.color, 0.14),
          metres: 2.4,
          rows: 8,
          grain: 0.95,
        },
        wallA: {
          kind: 'damask',
          color: A.color,
          accent: lighter(A.color, 0.22),
          height: WALL_H,
        },
        wallB: { kind: 'books', color: B.color, accent: B.accent, height: WALL_H },
        panelling: {
          kind: 'raised',
          color: theme.wainscot,
          accent: darker(theme.wainscot, 0.6),
          grain: 0.65,
        },
      };
    case 'evening':
      return {
        floor: {
          kind: 'carpet',
          color: F.color,
          accent: lighter(F.color, 0.2),
          metres: 1.5,
          size: 256,
          diamond: true,
        },
        wallA: {
          kind: 'stripes',
          color: A.color,
          accent: between(A.color, '#9A9CD0', 0.45),
          extra: between(A.color, '#C9B7E0', 0.5),
          height: WALL_H,
          stripe: 0.2,
          sheen: true,
        },
        wallB: {
          kind: 'stripes',
          color: B.color,
          accent: between(B.color, '#B79AD6', 0.4),
          extra: between(B.color, '#D9C3E8', 0.5),
          height: WALL_H,
          stripe: 0.2,
          sheen: true,
        },
        panelling: {
          kind: 'raised',
          color: theme.wainscot,
          accent: darker(theme.wainscot, 0.5),
          grain: 0,
        },
      };
    case 'den':
      return {
        floor: {
          kind: 'carpet',
          color: F.color,
          accent: '#E4A58E',
          metres: 1.5,
          size: 256,
          loops: true,
        },
        wallA: { kind: 'dots', color: A.color, accent: lighter(A.color, 0.55), height: WALL_H },
        wallB: { kind: 'dots', color: B.color, accent: lighter(B.color, 0.55), height: WALL_H },
        panelling: {
          kind: 'beadboard',
          color: theme.wainscot,
          accent: darker(theme.wainscot, 0.18),
          grain: 0,
        },
      };
    case 'loft':
      return {
        floor: {
          kind: 'concrete',
          color: F.color,
          accent: darker(F.color, 0.28),
          metres: 3,
          cloud: 0.8,
        },
        wallA: {
          kind: 'brick',
          color: A.color,
          accent: A.accent,
          height: WALL_H,
          weather: 0.85,
          whitewash: true,
          extra: '#E9E3D8',
        },
        wallB: { kind: 'formed', color: B.color, accent: darker(B.color, 0.28), height: WALL_H },
        panelling: {
          kind: 'corrugated',
          color: lighter(theme.wainscot, 0.12),
          accent: darker(theme.wainscot, 0.25),
        },
      };
    case 'penthouse':
      return {
        floor: {
          kind: 'marble',
          color: F.color,
          accent: F.accent,
          metres: 3,
          slab: 1.5,
          inlay: '#C9A24B',
        },
        wallA: { kind: 'plaster', color: A.color, accent: A.accent, height: WALL_H, mottle: 0.05 },
        wallB: {
          kind: 'fluted',
          color: B.color,
          accent: B.accent,
          extra: '#C9A24B',
          height: WALL_H,
        },
        panelling: {
          kind: 'raised',
          color: theme.wainscot,
          accent: darker(theme.wainscot, 0.6),
          grain: 0.7,
        },
      };
    case 'seaside':
      return {
        floor: {
          kind: 'planks',
          color: F.color,
          accent: F.accent,
          metres: 2.4,
          rows: 8,
          grain: 0.55,
          nails: true,
        },
        wallA: { kind: 'plaster', color: A.color, accent: A.accent, height: WALL_H, mottle: 0.04 },
        wallB: {
          kind: 'stripes',
          color: B.color,
          accent: B.accent,
          extra: lighter(B.accent, 0.35),
          height: WALL_H,
          stripe: 0.22,
          sheen: false,
        },
        panelling: {
          kind: 'beadboard',
          color: theme.wainscot,
          accent: darker(theme.wainscot, 0.2),
          grain: 0.1,
        },
      };
    case 'sakura':
      return {
        floor: {
          kind: 'planks',
          color: F.color,
          accent: F.accent,
          metres: 2.4,
          rows: 10,
          grain: 0.4,
        },
        wallA: {
          kind: 'waves',
          color: A.color,
          accent: A.accent,
          extra: lighter(A.color, 0.25),
          height: WALL_H,
        },
        wallB: { kind: 'slats', color: B.color, accent: B.accent, height: WALL_H },
        panelling: {
          kind: 'beadboard',
          color: theme.wainscot,
          accent: darker(theme.wainscot, 0.18),
          grain: 0.3,
        },
      };
    case 'terracotta':
      return {
        floor: {
          kind: 'tiles',
          color: F.color,
          accent: between(F.accent, F.color, 0.5),
          metres: 2.4,
          tile: 0.45,
          grout: between(F.edge, F.color, 0.55),
          speckle: 0.8,
          bond: true,
        },
        wallA: { kind: 'plaster', color: A.color, accent: A.accent, height: WALL_H, mottle: 0.1 },
        wallB: { kind: 'plaster', color: B.color, accent: B.accent, height: WALL_H, mottle: 0.1 },
        panelling: {
          kind: 'beadboard',
          color: theme.wainscot,
          accent: darker(theme.wainscot, 0.3),
          grain: 0.3,
        },
      };
    case 'lodge':
      return {
        floor: {
          kind: 'flagstone',
          color: F.color,
          accent: F.accent,
          metres: 3,
          stones: 4,
          moss: '#7F8A5C',
        },
        wallA: { kind: 'slats', color: A.color, accent: A.accent, height: WALL_H },
        wallB: { kind: 'brick', color: B.color, accent: B.accent, height: WALL_H, weather: 0.9 },
        panelling: {
          kind: 'raised',
          color: theme.wainscot,
          accent: darker(theme.wainscot, 0.55),
          grain: 0.8,
        },
      };
    case 'observatory':
      return {
        floor: {
          kind: 'planks',
          color: F.color,
          accent: F.accent,
          metres: 2.4,
          rows: 8,
          grain: 0.95,
        },
        wallA: {
          kind: 'fluted',
          color: A.color,
          accent: darker(A.color, 0.3),
          extra: '#D6B25E',
          height: WALL_H,
        },
        wallB: { kind: 'dots', color: B.color, accent: B.accent, height: WALL_H },
        panelling: {
          kind: 'raised',
          color: theme.wainscot,
          accent: darker(theme.wainscot, 0.6),
          grain: 0.7,
        },
      };
    case 'arcade':
      return {
        floor: {
          kind: 'tiles',
          color: F.color,
          accent: F.accent,
          metres: 2.4,
          tile: 0.5,
          check: true,
          grout: darker(F.color, 0.3),
          speckle: 0.2,
        },
        wallA: { kind: 'formed', color: A.color, accent: darker(A.color, 0.28), height: WALL_H },
        wallB: {
          kind: 'stripes',
          color: B.color,
          accent: B.accent,
          extra: '#F25DA3',
          height: WALL_H,
          stripe: 0.24,
          sheen: true,
        },
        panelling: {
          kind: 'corrugated',
          color: lighter(theme.wainscot, 0.1),
          accent: darker(theme.wainscot, 0.25),
        },
      };
    case 'treehouse':
      return {
        floor: 'boards',
        wallA: 'canvas',
        wallB: 'canvas',
        panelling: {
          kind: 'beadboard',
          color: theme.wainscot,
          accent: darker(theme.wainscot, 0.4),
          grain: 0.65,
        },
      };
  }
}
