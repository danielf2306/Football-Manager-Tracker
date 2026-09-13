import { describe, it, expect } from 'vitest';
import { commonsFileName, filePathUrl, isAllowedUrl, buildCredit } from './stadiumImageImport';

describe('commonsFileName', () => {
  it('reads a direct upload.wikimedia.org file URL', () => {
    expect(commonsFileName('https://upload.wikimedia.org/wikipedia/commons/a/ab/Old_Trafford.jpg'))
      .toBe('Old_Trafford.jpg');
  });

  it('reads the original file out of a thumbnail URL', () => {
    expect(commonsFileName('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Anfield.jpg/800px-Anfield.jpg'))
      .toBe('Anfield.jpg');
  });

  it('reads a Commons File: page', () => {
    expect(commonsFileName('https://commons.wikimedia.org/wiki/File:Camp_Nou.jpg')).toBe('Camp_Nou.jpg');
  });

  it('reads a Special:FilePath link', () => {
    expect(commonsFileName('https://commons.wikimedia.org/wiki/Special:FilePath/San_Siro.jpg'))
      .toBe('San_Siro.jpg');
  });

  it('reads a Wikipedia-hosted File: page', () => {
    expect(commonsFileName('https://en.wikipedia.org/wiki/File:Emirates_Stadium.jpg'))
      .toBe('Emirates_Stadium.jpg');
  });

  it('accepts a bare file name and normalises spaces', () => {
    expect(commonsFileName('File:Sammy Ofer Stadium.jpg')).toBe('Sammy_Ofer_Stadium.jpg');
    expect(commonsFileName('Teddy Stadium.png')).toBe('Teddy_Stadium.png');
  });

  it('percent-decodes an encoded name', () => {
    expect(commonsFileName('https://upload.wikimedia.org/wikipedia/commons/1/12/Est%C3%A1dio.jpg'))
      .toBe('Estádio.jpg');
  });

  // ── The security-relevant half: anything not Wikimedia must be refused ──

  it.each([
    'https://evil.example.com/photo.jpg',
    'http://169.254.169.254/latest/meta-data/',
    'http://localhost:3000/api/saves',
    'https://wikimedia.org.evil.com/a.jpg',
    'file:///etc/passwd',
    'ftp://upload.wikimedia.org/a.jpg',
    'javascript:alert(1)',
  ])('refuses %s', (bad) => {
    expect(commonsFileName(bad)).toBeNull();
  });

  it('refuses a Wikimedia URL that does not point at an image', () => {
    expect(commonsFileName('https://commons.wikimedia.org/wiki/Main_Page')).toBeNull();
  });

  it('refuses empty and nonsense input', () => {
    expect(commonsFileName('')).toBeNull();
    expect(commonsFileName('   ')).toBeNull();
    expect(commonsFileName('not a url at all')).toBeNull();
  });
});

describe('filePathUrl', () => {
  it('always rebuilds against commons.wikimedia.org', () => {
    expect(filePathUrl('Old_Trafford.jpg', 1280))
      .toBe('https://commons.wikimedia.org/wiki/Special:FilePath/Old_Trafford.jpg?width=1280');
  });

  it('encodes a name so it cannot break out of the path', () => {
    const url = filePathUrl('a/../../evil?x=1.jpg', 800);
    expect(url.startsWith('https://commons.wikimedia.org/wiki/Special:FilePath/')).toBe(true);
    expect(url).not.toContain('/../');
    expect(new URL(url).hostname).toBe('commons.wikimedia.org');
  });
});

describe('isAllowedUrl', () => {
  it('allows the two Wikimedia hosts over https', () => {
    expect(isAllowedUrl('https://commons.wikimedia.org/x')).toBe(true);
    expect(isAllowedUrl('https://upload.wikimedia.org/x')).toBe(true);
  });

  it('rejects other hosts, plain http, and look-alike domains', () => {
    expect(isAllowedUrl('http://upload.wikimedia.org/x')).toBe(false);
    expect(isAllowedUrl('https://upload.wikimedia.org.evil.com/x')).toBe(false);
    expect(isAllowedUrl('https://evil.com/x')).toBe(false);
    expect(isAllowedUrl('nonsense')).toBe(false);
  });
});

describe('buildCredit', () => {
  it('prefers an explicit credit', () => {
    expect(buildCredit({ credit: 'My caption', attribution: 'A', license: 'B' })).toBe('My caption');
  });

  it('joins attribution and licence when there is no explicit credit', () => {
    expect(buildCredit({ attribution: 'Jane Doe', license: 'CC BY-SA 4.0' })).toBe('Jane Doe · CC BY-SA 4.0');
  });

  it('copes with only one of the two', () => {
    expect(buildCredit({ license: 'Public domain' })).toBe('Public domain');
    expect(buildCredit({ attribution: 'Jane Doe' })).toBe('Jane Doe');
  });

  it('returns null when there is nothing to say', () => {
    expect(buildCredit({})).toBeNull();
    expect(buildCredit({ credit: '  ' })).toBeNull();
  });

  it('caps the length', () => {
    expect(buildCredit({ credit: 'x'.repeat(500) })!.length).toBe(300);
  });
});
