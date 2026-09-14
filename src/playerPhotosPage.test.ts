import { describe, it, expect } from 'vitest';
import {
  renderMissingPhotosPage,
  MISSING_PHOTOS_PAGE_SCRIPT,
  type MissingPhotosData,
} from './playerPhotosPage';

const DATA = (over: Partial<MissingPhotosData> = {}): MissingPhotosData => ({
  scope: 'all',
  saveId: null,
  total: 10,
  withPhoto: 7,
  missingCount: 3,
  missing: [
    { id: 12, name: 'Mohammad Ghadir', position: 'LW', shirt_number: 17, is_youth: false, retired: false, apps: 11, goals: 0, assists: 3, last_match: '2026-10-24', saveIds: [1] },
    { id: 9, name: 'Taleb Tawatha', position: 'RB', shirt_number: 2, is_youth: true, retired: false, apps: 10, goals: 0, assists: 3, last_match: '2026-10-24', saveIds: [1, 2] },
    { id: 5, name: 'Old Timer', position: null, shirt_number: null, is_youth: false, retired: true, apps: 4, goals: 1, assists: 0, last_match: null, saveIds: [2] },
  ],
  saves: [
    { id: 1, name: 'Maccabi Haifa', archived: false, total: 6, withPhoto: 4, missingCount: 2 },
    { id: 2, name: 'Arsenal run', archived: true, total: 4, withPhoto: 2, missingCount: 2 },
  ],
  activeSaveId: null,
  ...over,
});

describe('the page renders the list', () => {
  const html = renderMissingPhotosPage(DATA());

  it('lists every missing player', () => {
    for (const m of DATA().missing) expect(html).toContain(m.name);
  });

  it('gives each row an Add photo button keyed on the player id', () => {
    expect(html).toContain('data-add="12"');
    expect(html).toContain('data-add="9"');
    expect(html).toContain('data-add="5"');
  });

  it('carries the total so the counters can be recomputed as photos land', () => {
    expect(html).toContain('data-total="10"');
  });

  it('marks youth and retired players', () => {
    expect(html).toMatch(/U21/);
    expect(html).toMatch(/retired/);
  });

  it('says so plainly when nothing is missing', () => {
    const done = renderMissingPhotosPage(DATA({ missingCount: 0, missing: [], withPhoto: 10 }));
    expect(done).toContain('Every player who has played a match has a photo.');
    expect(done).not.toContain('data-add=');
  });

  it('survives a save with no players at all', () => {
    const empty = renderMissingPhotosPage(DATA({ total: 0, withPhoto: 0, missingCount: 0, missing: [] }));
    expect(empty).toContain('0%'); // not NaN%
  });
});

describe('player names are escaped into the page', () => {
  // Names are free OCR text — they reach this page exactly as typed.
  const nasty = '<img src=x onerror=alert(1)>"\'&';
  const html = renderMissingPhotosPage(
    DATA({ missing: [{ ...DATA().missing[0], name: nasty }] }),
  );

  it('does not emit the raw tag', () => {
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });

  it('escapes quotes and ampersands too', () => {
    expect(html).toContain('&quot;');
    expect(html).toContain('&#39;');
    expect(html).toContain('&amp;');
  });

  it('cannot break out into markup', () => {
    // The payload survives as TEXT — `onerror=alert(1)` is still in the page,
    // but only inside an escaped &lt;img…&gt;, which renders as characters.
    // What must not exist is a real tag, so assert on the angle brackets.
    expect(html).not.toContain('"><script>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    // No unescaped `<` other than the page's own tags: the name contributes
    // none, so every `<` is immediately followed by a known tag character.
    expect(html).not.toMatch(/<img\s/);
  });
});

// The production CSP (src/securityHeaders.ts) is `script-src 'self'` with no
// 'unsafe-inline'. An inline <script> is blocked outright and every button on
// the page goes dead — invisibly, because the CSP is relaxed in development.
describe('CSP: the page must carry no inline script', () => {
  const html = renderMissingPhotosPage(DATA());

  it('has no inline <script> block', () => {
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
  });

  it('loads its behaviour from a same-origin file instead', () => {
    expect(html).toContain('<script src="/api/players/photos/missing.js"></script>');
  });

  it('uses no inline event handler attributes either', () => {
    expect(html).not.toMatch(/\son(?:click|change|error|load|input|submit)\s*=\s*"/i);
  });

  it('pulls no stylesheet or font from a third-party origin', () => {
    expect(html).not.toContain('fonts.googleapis.com');
    expect(html).not.toMatch(/<link[^>]+href="https?:/);
  });
});

describe('the upload behaviour', () => {
  it('is real script, and posts to the same endpoint the app uses', () => {
    expect(MISSING_PHOTOS_PAGE_SCRIPT).toContain('addEventListener');
    expect(MISSING_PHOTOS_PAGE_SCRIPT).toContain("'/api/players/' + encodeURIComponent(id) + '/photo'");
    expect(MISSING_PHOTOS_PAGE_SCRIPT).toContain("method: 'PUT'");
    expect(MISSING_PHOTOS_PAGE_SCRIPT).toContain('photo_data_url');
  });

  it('downsizes to the same 128 px the in-app uploader does', () => {
    // Diverging here would make a photo added from the report cost several
    // times more than the same photo added from Edit Player.
    expect(MISSING_PHOTOS_PAGE_SCRIPT).toContain('var MAX_DIM = 128;');
    expect(MISSING_PHOTOS_PAGE_SCRIPT).toContain("canvas.toDataURL('image/webp', 0.82)");
    expect(MISSING_PHOTOS_PAGE_SCRIPT).toContain("canvas.toDataURL('image/jpeg', 0.82)");
  });

  it('clears the picker so the same file can be chosen twice', () => {
    expect(MISSING_PHOTOS_PAGE_SCRIPT).toContain("picker.value = '';");
  });

  it('releases the object URL on both the success and the failure path', () => {
    expect((MISSING_PHOTOS_PAGE_SCRIPT.match(/URL\.revokeObjectURL/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it('re-enables the button after a failure, so a retry is possible', () => {
    const caught = MISSING_PHOTOS_PAGE_SCRIPT.slice(MISSING_PHOTOS_PAGE_SCRIPT.indexOf('.catch(function (e)'));
    expect(caught).toContain('btn.disabled = false');
  });

  it('carries no template-literal artefacts from being extracted', () => {
    expect(MISSING_PHOTOS_PAGE_SCRIPT).not.toContain('\\`');
    expect(MISSING_PHOTOS_PAGE_SCRIPT).not.toContain('\\${');
  });
});


describe('the save filter', () => {
  const html = renderMissingPhotosPage(DATA());

  it('renders a chip per save plus an All chip', () => {
    expect(html).toContain('data-save=""');
    expect(html).toContain('data-save="1"');
    expect(html).toContain('data-save="2"');
    expect(html).toContain('Maccabi Haifa');
    expect(html).toContain('Arsenal run');
  });

  it('marks an archived save so it is not mistaken for a live one', () => {
    expect(html).toMatch(/Arsenal run<em>archived<\/em>|Arsenal run <em>archived<\/em>/);
  });

  it('carries each chip\'s scope total, so the counters can follow the filter', () => {
    expect(html).toContain('data-total="6"');
    expect(html).toContain('data-total="4"');
  });

  it('tags every row with the saves it belongs to', () => {
    expect(html).toContain('data-saves="1"');
    expect(html).toContain('data-saves="1,2"');
    expect(html).toContain('data-saves="2"');
  });

  it('starts on All saves by default', () => {
    expect(html).toMatch(/data-save=""[^>]*data-total="10"[^>]*class="on"/);
  });

  it('starts on the save ?saveId= named', () => {
    const scoped = renderMissingPhotosPage(DATA({ activeSaveId: 2 }));
    expect(scoped).toMatch(/data-save="2"[^>]*class="on"/);
    expect(scoped).not.toMatch(/data-save=""[^>]*class="on"/);
  });

  it('hides the filter when there is only one save to pick', () => {
    // Every chip would say the same thing — it would be furniture, not a filter.
    const one = renderMissingPhotosPage(DATA({ saves: [{ id: 1, name: 'Only', archived: false, total: 10, withPhoto: 7, missingCount: 3 }] }));
    expect(one).not.toContain('data-chips');
    const none = renderMissingPhotosPage(DATA({ saves: [] }));
    expect(none).not.toContain('data-chips');
  });

  it('escapes save names, which are user-typed', () => {
    const nasty = renderMissingPhotosPage(
      DATA({ saves: [
        { id: 1, name: '<b>x</b>', archived: false, total: 1, withPhoto: 0, missingCount: 1 },
        { id: 2, name: 'ok', archived: false, total: 1, withPhoto: 0, missingCount: 1 },
      ] }),
    );
    expect(nasty).not.toContain('<b>x</b>');
    expect(nasty).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
});

describe('the filter behaviour', () => {
  it('filters on the row\'s saves rather than reloading', () => {
    expect(MISSING_PHOTOS_PAGE_SCRIPT).toContain("getAttribute('data-saves')");
    expect(MISSING_PHOTOS_PAGE_SCRIPT).toContain('classList.toggle');
    // A reload would throw away the photos just added on screen.
    expect(MISSING_PHOTOS_PAGE_SCRIPT).not.toContain('location.reload');
    expect(MISSING_PHOTOS_PAGE_SCRIPT).not.toContain('location.href =');
  });

  it('counts against the selected scope, not the career total', () => {
    expect(MISSING_PHOTOS_PAGE_SCRIPT).toContain('scopeTotal');
    expect(MISSING_PHOTOS_PAGE_SCRIPT).toContain("button.on");
  });

  it('keeps the URL in step so a refresh lands on the same filter', () => {
    expect(MISSING_PHOTOS_PAGE_SCRIPT).toContain('history.replaceState');
    expect(MISSING_PHOTOS_PAGE_SCRIPT).toContain("searchParams.delete('saveId')");
    expect(MISSING_PHOTOS_PAGE_SCRIPT).toContain("searchParams.set('saveId'");
  });
});
