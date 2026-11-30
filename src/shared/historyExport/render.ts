// One door for the window: an export model and a format in, the file's content out

import type { ExportFormat } from './ipc';
import { toHtml } from './html';
import { toMarkdown } from './markdown';
import { toMermaid } from './mermaid';
import { PNG_MAX_HEIGHT, drawSvg, headingOf, layoutFlow, pngPlan, type FlowLayout } from './svg';
import type { ExportModel } from './types';

export type Rendered =
  | { kind: 'text'; format: Exclude<ExportFormat, 'png'>; text: string }
  | {
      kind: 'png';
      svg: string;
      width: number;
      height: number;
      shownTurns: number;
      hiddenTurns: number;
    };

export function flowPicture(model: ExportModel): { svg: string; layout: FlowLayout } {
  const layout = layoutFlow(model, { chrome: true, maxHeight: PNG_MAX_HEIGHT });
  const svg = drawSvg(model, layout, {
    theme: 'light',
    background: true,
    idPrefix: 'cx',
    heading: headingOf(model),
  });
  return { svg, layout };
}

export function renderExport(model: ExportModel, format: ExportFormat): Rendered {
  if (format === 'mmd') return { kind: 'text', format, text: toMermaid(model) };
  if (format === 'md') return { kind: 'text', format, text: toMarkdown(model) };
  if (format === 'html') return { kind: 'text', format, text: toHtml(model) };
  const { svg, layout } = flowPicture(model);
  const plan = pngPlan(layout);
  return {
    kind: 'png',
    svg,
    width: plan.width,
    height: plan.height,
    shownTurns: layout.shownTurns,
    hiddenTurns: layout.hiddenTurns,
  };
}

export const copyTextOf = (model: ExportModel, format: ExportFormat): string =>
  format === 'mmd' ? toMermaid(model) : toMarkdown(model);
