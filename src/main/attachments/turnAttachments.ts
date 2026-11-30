// At the start of a turn

import { realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  MAX_ATTACHMENT_BYTES,
  engineAttachmentPrompt,
  splitAttachmentTrailer,
  type TurnAttachment,
} from '@shared/attachments';
import type { EngineKind } from '@shared/engines';
import { relativeInside } from './stageAttachments';

export interface TurnInput {
  text: string;
  // Absolute paths of the pictures that are still there (Codex takes them as `--image`).
  imagePaths: string[];
}

export interface TurnFs {
  // The file's size when it is a regular file, else null.
  fileSize: (path: string) => number | null;
  realpath: (path: string) => string;
}

const realFs: TurnFs = {
  fileSize: (path) => {
    try {
      const info = statSync(path);
      return info.isFile() ? info.size : null;
    } catch {
      return null;
    }
  },
  realpath: (path) => {
    try {
      return realpathSync(path);
    } catch {
      return resolve(path);
    }
  },
};

export function prepareTurnInput(
  engine: EngineKind,
  workspace: string,
  text: string,
  fs: TurnFs = realFs,
): TurnInput {
  const { body, files } = splitAttachmentTrailer(text);
  if (files.length === 0) return { text, imagePaths: [] };

  const root = fs.realpath(workspace);
  const imagePaths: string[] = [];
  const checked: TurnAttachment[] = files.map((file) => {
    const absolute = resolve(workspace, ...file.rel.split('/'));
    const real = fs.realpath(absolute);
    const inside = relativeInside(root, real) !== null;
    const size = inside ? fs.fileSize(real) : null;
    const present = size !== null && size <= MAX_ATTACHMENT_BYTES;
    if (present && file.image) imagePaths.push(real);
    return { ...file, present };
  });
  return { text: engineAttachmentPrompt(engine, body, checked), imagePaths };
}
