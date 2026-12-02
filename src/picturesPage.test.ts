import { describe, it, expect } from 'vitest';
import { renderPicturesPage, picturesSrc } from './picturesPage';

describe('picturesPage', () => {
  it('links each picture to the app\'s own image route', () => {
    expect(picturesSrc({ kind: 'face', name: 'Glazer', playerId: 12, at: null })).toBe('/api/players/12/photo');
    expect(picturesSrc({ kind: 'crest', name: "Hapoel Be'er-Sheva", at: null })).toBe("/api/teams/Hapoel%20Be'er-Sheva/logo");
  });
  it('lists faces and crests with their names, escaped', () => {
    const html = renderPicturesPage([
      { kind: 'face', name: 'Glazer', playerId: 12, at: '2026-12-01T22:04:00Z' },
      { kind: 'crest', name: 'A & B', at: null },
    ], 7);
    expect(html).toContain('1 picture, 1 crest');
    expect(html).toContain('Glazer');
    expect(html).toContain('A &amp; B');
  });
});
