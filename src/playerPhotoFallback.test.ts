import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* ──────────────────────────────────────────────────────────────────────────
   Three places draw a player headshot with a shirt-number fallback: the
   roster tile, the Best XI pitch token and the swap row. They share
   usePlayerPhotoSrc so the fallback behaves the same in all three.

   The bug that hook exists to prevent: tracking a broken image with a
   BOOLEAN. The boolean nulls the photo, the photo is what a reset effect
   watches, the effect clears the boolean, and the same broken image is
   retried forever — a render loop. Keyed on the src that failed, a replaced
   photo retries by itself and a broken one stays down.

   There is no DOM test environment in this project, so this is structural.
   ────────────────────────────────────────────────────────────────────── */

const root = join(__dirname, '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

const HOOK = 'src/v2/lib/playerPhotos.ts';
const CONSUMERS = [
  'src/v2/components/SquadBits.tsx',
  'src/v2/components/BestXIPitch.tsx',
];

describe('the headshot fallback is shared, not re-implemented', () => {
  it('exports the hook once', () => {
    expect(read(HOOK)).toContain('export function usePlayerPhotoSrc(');
  });

  it('remembers the failed src, not a boolean', () => {
    const src = read(HOOK);
    expect(src).toContain('const [failedSrc, setFailedSrc] = React.useState<string | null>(null);');
    expect(src).toContain('stored && stored !== failedSrc');
  });

  it('never pairs the failure state with an effect that could reset it', () => {
    // A useEffect in this file that touches setFailedSrc is the loop coming
    // back. The hook needs no effect at all: the src comparison is enough.
    const src = read(HOOK);
    const effects = src.match(/React\.useEffect\([\s\S]*?\n\s*\}, \[[^\]]*\]\);/g) ?? [];
    expect(effects.filter((e) => e.includes('setFailedSrc'))).toEqual([]);
  });

  for (const f of CONSUMERS) {
    it(`${f.split('/').pop()} uses the hook instead of its own flag`, () => {
      const src = read(f);
      expect(src).toContain('usePlayerPhotoSrc');
      expect(src, 'has its own failure state — should use the hook').not.toMatch(/useState[^\n]*failed/i);
    });

    it(`${f.split('/').pop()} keeps the shirt number when a photo shows`, () => {
      // Both render the number in the no-photo branch AND as a badge over
      // the photo. A file that mentions `shirt` once has lost one of them.
      const src = read(f);
      const shirtRefs = (src.match(/\bp?\.?shirt\b/g) ?? []).length;
      expect(shirtRefs).toBeGreaterThanOrEqual(3);
    });
  }
});

describe('the missing-photos report', () => {
  const server = read('server.ts');

  it('is exposed as a route', () => {
    expect(server).toContain("app.get('/api/players/photos/missing'");
  });

  it('only counts players who actually appeared', () => {
    // A plain SELECT over players would list every name the OCR has ever
    // read, which buries the ones worth filling in.
    const at = server.indexOf("app.get('/api/players/photos/missing'");
    const route = server.slice(at, at + 2600);
    expect(route).toContain('JOIN match_player_stats mps ON mps.player_id = p.id');
  });

  it('serves HTML to a browser and JSON to fetch', () => {
    const at = server.indexOf("app.get('/api/players/photos/missing'");
    const route = server.slice(at, at + 3200);
    expect(route).toContain("req.accepts(['json', 'html'])");
    expect(route).toContain('renderMissingPhotosPage');
  });

  it('escapes player names into the page', () => {
    // Names are free OCR text and land in HTML — they must not be raw.
    const at = server.indexOf('function renderMissingPhotosPage');
    const fn = server.slice(at, at + 1200);
    expect(fn).toContain("replace(/</g, '&lt;')");
    expect(server.slice(at, at + 8000)).toContain('${esc(m.name)}');
  });
});
