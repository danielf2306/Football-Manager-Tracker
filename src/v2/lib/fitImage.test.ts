import { describe, it, expect } from 'vitest';
import { scaleToFit } from './fitImage';

describe('scaleToFit', () => {
  it('leaves an image that already fits alone', () => {
    expect(scaleToFit(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });

  it('scales a landscape image by its width', () => {
    expect(scaleToFit(3200, 1600, 1600)).toEqual({ width: 1600, height: 800 });
  });

  it('scales a portrait image by its height', () => {
    expect(scaleToFit(1600, 3200, 1600)).toEqual({ width: 800, height: 1600 });
  });

  it('scales a square image on both edges', () => {
    expect(scaleToFit(2000, 2000, 1000)).toEqual({ width: 1000, height: 1000 });
  });

  it('never scales up', () => {
    expect(scaleToFit(100, 50, 1600)).toEqual({ width: 100, height: 50 });
  });

  it('keeps at least one pixel on an extreme aspect ratio', () => {
    const out = scaleToFit(10000, 3, 100);
    expect(out.width).toBe(100);
    expect(out.height).toBe(1);
  });

  it('handles a degenerate size without dividing by zero', () => {
    expect(scaleToFit(0, 0, 800)).toEqual({ width: 0, height: 0 });
  });
});
