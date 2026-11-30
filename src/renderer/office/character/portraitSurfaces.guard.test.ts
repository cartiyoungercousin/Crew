import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// The scans read every renderer file; under a busy full-suite run that takes longer than 5 s
vi.setConfig({ testTimeout: 60_000 });

// One face renderer for the whole app.

const renderer = resolve(import.meta.dirname, '../..');

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

const files = sources(renderer);
const rel = (path: string): string => relative(renderer, path).replace(/\\/g, '/');
const read = (path: string): string => readFileSync(path, 'utf8');
const where = (pattern: RegExp): string[] =>
  files
    .filter((f) => pattern.test(read(f)))
    .map(rel)
    .sort();

describe('portraits: one renderer, one framing', () => {
  it('only the known scenes, the picker cards and the portrait code create a WebGL renderer', () => {
    expect(where(/new WebGLRenderer\(/)).toEqual([
      'house/HouseScene.ts',
      'office/character/CharacterPreview.ts', // the picker's still full-body cards
      'office/character/characterPortrait.ts', // the face portraits
      'office/character/clipStrip.ts',
      'office/character/contactSheet.ts',
      'office/character/custom/CustomPreview.ts',
      'office/scene/OfficeScene.ts',
      'office/scene/decor/itemThumbs.ts',
      'overlay/scene/BuddyStage.ts',
    ]);
  });

  it('only the portrait code turns a character into a picture', () => {
    expect(where(/\.toDataURL\(|\.toBlob\(/)).toEqual([
      'house/photos/develop.ts',
      'house/ui/ToolTray.tsx', // the spray can's stencil swatches (2D icons, not characters)
      'house/world/catalog/thumbnail.ts',
      'office/character/characterPortrait.ts',
      'office/character/clipStrip.ts', // dev-only animation filmstrips
      'office/character/contactSheet.ts', // dev-only cast contact sheets
      'office/scene/decor/itemThumbs.ts',
      'office/ui/historyExport/exportPng.ts',
      'office/ui/wrapped/cardExport.ts',
    ]);
  });

  it('the portrait code frames through portraitFraming and takes the head from the rig', () => {
    const text = read(join(renderer, 'office/character/characterPortrait.ts'));
    expect(text).toContain("from './portraitFraming'");
    expect(text).toContain('portraitFraming(');
    expect(text).toContain("getBone('head')");
    expect(text).not.toMatch(/rig\.height\s*\*\s*0\.5\b/); // the old "half the body height away" camera
  });

  it('every face surface goes through AgentSticker (sticker or AgentFace), so all of them get the fixed portraits', () => {
    // AgentSticker.tsx is the one component that reads the portrait cache
    expect(where(/characterPortrait'/)).toEqual([
      'office/character/debugHandle.ts',
      'office/ui/AgentSticker.tsx',
    ]);
    const users = [
      'house/ui/ChatPanel.tsx', // the house chat list and its thread header
      'office/ui/rooms/HallwayChip.tsx',
      'office/ui/WorkflowBoardCards.tsx',
      'office/ui/WorkflowBoardTray.tsx',
      'office/ui/ChatPanel.tsx', // the office chat header
      'overlay/ChatBubble.tsx', // the desk overlay's chat header
    ];
    for (const file of users) {
      expect(read(join(renderer, file)), file).toMatch(/AgentSticker|AgentFace/);
    }
  });

  it('no chat header or sticker draws its own initial: that is AgentSticker.tsx alone', () => {
    const own = where(/\.trim\(\)\.charAt\(0\)\.toUpperCase\(\)/).filter(
      (f) => f !== 'office/ui/AgentSticker.tsx' && f !== 'quickchat/QuickChat.tsx',
    );
    expect(own).toEqual([]);
  });
});
