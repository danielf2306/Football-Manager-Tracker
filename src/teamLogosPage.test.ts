import { describe, it, expect } from 'vitest';
import { orderLogoClubs, renderTeamLogosPage, logoUrl } from './teamLogosPage';

describe('teamLogosPage', () => {
  const clubs = [
    { team: 'Maccabi Haifa', matches: 0, updatedAt: '2026-01-01' },
    { team: 'Riga FC', matches: 2, updatedAt: null },
    { team: 'PSV', matches: 0, updatedAt: null },
  ];
  it('puts clubs without a crest first, most matches first', () => {
    expect(orderLogoClubs(clubs).map((c) => c.team)).toEqual(['Riga FC', 'PSV', 'Maccabi Haifa']);
  });
  it('escapes names and loads its script from a file', () => {
    const html = renderTeamLogosPage([{ team: 'A <b>&', matches: 1, updatedAt: null }]);
    expect(html).toContain('A &lt;b&gt;&amp;');
    expect(html).toContain('<script src="/api/team-logos/manage.js"></script>');
    expect(html).not.toMatch(/<script>/);
  });
  it('links a crest by name and version', () => {
    expect(logoUrl("Hapoel Be'er-Sheva", 'v1')).toBe("/api/teams/Hapoel%20Be'er-Sheva/logo?v=v1");
  });
  it('marks clubs waiting for FM and offers the From FM buttons', () => {
    const html = renderTeamLogosPage([{ team: 'Riga FC', matches: 1, updatedAt: 'x', fromFm: true }, { team: 'PSV', matches: 0, updatedAt: null }]);
    expect(html).toContain('<span class="wait"> · waiting for FM</span>');
    expect(html).toContain('Cancel (1 waiting)');
    expect(html.match(/class="btn fm"/g)).toHaveLength(2);
  });
});
