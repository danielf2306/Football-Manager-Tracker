import { describe, it, expect } from 'vitest';
import {
  renderDuplicatesPage,
  esc,
  escJsonForAttr,
  type PageData,
  type PageMember,
} from './stadiumDuplicatesPage';

const M = (name: string, over: Partial<PageMember> = {}): PageMember => ({
  name,
  matches: 9,
  homeMatches: 9,
  clubs: ['Maccabi Haifa'],
  firstVisit: '2025-08-01',
  lastVisit: '2026-05-01',
  city: 'Haifa',
  country: 'Israel',
  ...over,
});

const DATA = (over: Partial<PageData> = {}): PageData => ({
  scanned: 8,
  groupCount: 1,
  dismissed: 0,
  reasonLabels: { 'same-home-club': 'One club played home matches at both' },
  groups: [
    {
      suggested: 'Sammy Ofer Stadium',
      confidence: 'medium',
      members: [M('Sammy Ofer Stadium'), M('Haifa International Stadium', { matches: 4, homeMatches: 4 })],
      reasons: ['same-home-club'],
      pairs: [
        {
          a: 'Sammy Ofer Stadium',
          b: 'Haifa International Stadium',
          sharedHomeClubs: ['Maccabi Haifa'],
          homeSpellsOverlap: true,
        },
      ],
    },
  ],
  ...over,
});

describe('esc', () => {
  it('neutralises every HTML special', () => {
    expect(esc(`<script>&"'`)).toBe('&lt;script&gt;&amp;&quot;&#39;');
  });

  it('renders null and undefined as empty', () => {
    expect(esc(null)).toBe('');
    expect(esc(undefined)).toBe('');
  });
});

describe('escJsonForAttr', () => {
  it('produces markup-inert JSON', () => {
    const out = escJsonForAttr(['</script><img src=x onerror=alert(1)>']);
    expect(out).not.toContain('<');
    expect(out).not.toContain('"');
  });

  it('round-trips back to the original value once unescaped', () => {
    const value = [['a"b', "c'd"], ['</script>', '&']];
    const attr = escJsonForAttr(value);
    // What the browser hands back to JSON.parse after attribute decoding.
    const decoded = attr
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&gt;/g, '>')
      .replace(/&lt;/g, '<')
      .replace(/&amp;/g, '&');
    expect(JSON.parse(decoded)).toEqual(value);
  });
});

describe('renderDuplicatesPage', () => {
  it('renders a complete HTML document', () => {
    const html = renderDuplicatesPage(DATA());
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('</html>');
    expect(html).toContain('<title>Duplicate grounds');
  });

  it('lists every member of a group', () => {
    const html = renderDuplicatesPage(DATA());
    expect(html).toContain('Sammy Ofer Stadium');
    expect(html).toContain('Haifa International Stadium');
  });

  it('spells out the reason in words, not the raw key', () => {
    const html = renderDuplicatesPage(DATA());
    expect(html).toContain('One club played home matches at both');
  });

  it('flags overlapping home spells as the stronger evidence', () => {
    expect(renderDuplicatesPage(DATA())).toContain('overlap in time');
  });

  it('says so when the spells do not overlap, rather than implying a duplicate', () => {
    const data = DATA();
    data.groups[0].pairs[0].homeSpellsOverlap = false;
    const html = renderDuplicatesPage(data);
    expect(html).toContain('do not overlap');
    expect(html).toContain('real move');
  });

  it('renders an empty state with the scan count', () => {
    const html = renderDuplicatesPage(DATA({ groups: [], groupCount: 0, scanned: 12 }));
    expect(html).toContain('No duplicate grounds found');
    expect(html).toContain('12 grounds scanned');
  });

  it('mentions previously dismissed pairs in the empty state', () => {
    const html = renderDuplicatesPage(DATA({ groups: [], groupCount: 0, dismissed: 3 }));
    expect(html).toContain('3 pairs previously marked as different');
  });

  // Stadium names are free OCR text, so they are the injection surface.
  it('escapes a stadium name carrying markup', () => {
    const data = DATA();
    data.groups[0].members[0].name = '<img src=x onerror=alert(1)>';
    data.groups[0].suggested = '<img src=x onerror=alert(1)>';
    const html = renderDuplicatesPage(data);
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });

  it('escapes a club name carrying markup', () => {
    const data = DATA();
    data.groups[0].pairs[0].sharedHomeClubs = ['</b><script>alert(1)</script>'];
    const html = renderDuplicatesPage(data);
    expect(html).not.toContain('<script>alert(1)</script>');
  });

  it('escapes a city carrying a quote so it cannot break an attribute', () => {
    const data = DATA();
    data.groups[0].members[0].city = 'Ha"ifa';
    const html = renderDuplicatesPage(data);
    expect(html).not.toContain('Ha"ifa');
    expect(html).toContain('Ha&quot;ifa');
  });

  it('escapes a name inside the dismiss button payload', () => {
    const data = DATA();
    data.groups[0].pairs[0].a = '"><script>alert(1)</script>';
    const html = renderDuplicatesPage(data);
    expect(html).not.toContain('"><script>');
  });
});
