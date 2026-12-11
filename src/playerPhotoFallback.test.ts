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
    const effects: string[] = src.match(/React\.useEffect\([\s\S]*?\n\s*\}, \[[^\]]*\]\);/g) ?? [];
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

  /** The route body, bounded by the next route rather than a magic length —
   *  a slice that stops short silently passes tests it should fail. */
  const route = (() => {
    const at = server.indexOf("app.get('/api/players/photos/missing',");
    const end = server.indexOf("app.get('/api/players/:id/photo'", at);
    expect(at).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(at);
    return server.slice(at, end);
  })();

  it('only counts players who actually appeared', () => {
    // A plain SELECT over players would list every name the OCR has ever
    // read, which buries the ones worth filling in.
    expect(route).toContain('JOIN match_player_stats mps ON mps.player_id = p.id');
  });

  it('serves HTML to a browser and JSON to fetch', () => {
    expect(route).toContain("req.accepts(['json', 'html'])");
    expect(route).toContain('renderMissingPhotosPage');
  });

  it('scopes the JSON to ?saveId= but hands the page every save', () => {
    // The page filters in the browser so a chip click is instant; the API
    // keeps returning exactly the scope it was asked for.
    expect(route).toContain('r.saveIds.includes(saveId)');
    expect(route).toContain("scope: 'all'");
  });

  it('renders the page from its own module', () => {
    // The page moved out of server.ts so it can be unit-tested and so its
    // script can be served separately — see playerPhotosPage.test.ts.
    expect(server).toContain("from './src/playerPhotosPage.ts'");
    expect(server).toContain("app.get('/api/players/photos/missing.js'");
  });
});
