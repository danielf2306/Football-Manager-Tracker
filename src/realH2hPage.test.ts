import { describe, it, expect } from 'vitest';
import { renderRealH2hPage, REAL_H2H_PAGE_SCRIPT, type EditorRecord } from './realH2hPage';
import { realWorldCard, type RealH2h } from './realH2h';

const row = (o: Partial<RealH2h> & { is_user_edited?: number }): EditorRecord['row'] => ({
  team_name: 'Maccabi Haifa', opponent: 'Maccabi Netanya', played: 146, wins: 75, draws: 30, losses: 41,
  goals_for: null, goals_against: null, scope: 'league only', as_of: '2026-11-06', source_url: 'https://sports.walla.co.il/item/3875156',
  source_note: 'Walla preview <b>before</b> the game', confidence: 'medium', is_user_edited: 0, ...o,
});
const rec = (r: EditorRecord['row'], seeded = true): EditorRecord => ({
  row: r, card: realWorldCard(r, { played: 1, wins: 1, draws: 0, losses: 0, goalsFor: 0, goalsAgainst: 0 }), fm: { played: 1, wins: 1, draws: 0, losses: 0 }, seeded,
});

describe('renderRealH2hPage', () => {
  const html = renderRealH2hPage({
    clubs: [{
      team: 'Maccabi Haifa',
      records: [
        rec(row({})),
        rec(row({ opponent: 'Hapoel Tel Aviv', is_user_edited: 1, confidence: null, source_url: null })),
        rec(row({ opponent: 'Own Club', source_url: null }), false),
      ],
      missing: [{ opponent: 'Bnei Sakhnin', played: 3 }, { opponent: 'Barcelona', played: 8, european: true }],
    }],
    suggestions: ['Bnei Sakhnin', 'Hapoel Haifa'],
  });

  it('lists each record with its numbers, note and FM meetings', () => {
    expect(html).toContain('Maccabi Netanya');
    expect(html).toContain('<b class="w">75</b> W');
    expect(html).toContain('51% · 21% · 28%');
    expect(html).toContain('league only · as of 6 Nov 2026'.replace('league', 'League'));
    expect(html).toContain('Your FM saves: 1 · W1 D0 L0 → together 147');
    expect(html).toContain('Medium confidence');
  });

  it('escapes what was typed', () => {
    expect(html).toContain('Walla preview &lt;b&gt;before&lt;/b&gt; the game');
    expect(html).not.toContain('<b>before</b>');
  });

  it('a Source button only where there is a link; reset vs delete by research', () => {
    expect(html.match(/>Source ↗</g)?.length).toBe(1);
    expect(html).toContain('href="https://sports.walla.co.il/item/3875156"');
    expect(html).toContain('Edited by you');
    expect(html).toContain('>Reset to research</button>');
    expect(html).toContain('>Delete</button>');
  });

  it('offers the clubs met in FM without a record, and loads its script from a file', () => {
    expect(html).toContain('data-fill="Bnei Sakhnin"');
    expect(html.indexOf('Met in FM, no real record yet')).toBeLessThan(html.indexOf('European opponents'));
    expect(html.indexOf('data-fill="Bnei Sakhnin"')).toBeLessThan(html.indexOf('European opponents'));
    expect(html.indexOf('data-fill="Barcelona"')).toBeGreaterThan(html.indexOf('European opponents'));
    expect(html).toContain('<script src="/api/real-h2h/editor.js"></script>');
    expect(html).not.toMatch(/<script>(?!<\/script>)/);
    expect(REAL_H2H_PAGE_SCRIPT).toContain("send('PUT', '/api/real-h2h'");
  });

  it('says so with no clubs', () => {
    expect(renderRealH2hPage({ clubs: [], suggestions: [] })).toContain('No clubs yet');
  });
});
