import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StateBadge } from './StateBadge';

const html = (visual: string): string =>
  renderToStaticMarkup(createElement(StateBadge, { visual }));

describe('the state badge', () => {
  it('draws a blocked agent as the red octagon', () => {
    expect(html('blocked')).toContain('data-state="error"');
  });

});
