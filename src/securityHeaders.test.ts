import { describe, it, expect } from 'vitest';
import { buildCsp, storageImgSrc } from './securityHeaders';

describe('storageImgSrc', () => {
  it('returns the Supabase origin when SUPABASE_URL is set', () => {
    expect(storageImgSrc({ SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co' })).toBe(
      'https://abcdefghijklmnopqrst.supabase.co',
    );
  });

  it('derives the origin from a Supabase DATABASE_URL', () => {
    expect(
      storageImgSrc({
        DATABASE_URL: 'postgresql://postgres:secret@db.abcdefghijklmnopqrst.supabase.co:5432/postgres',
      }),
    ).toBe('https://abcdefghijklmnopqrst.supabase.co');
  });

  it('returns null when storage is not configured', () => {
    expect(storageImgSrc({})).toBeNull();
  });
});

describe('buildCsp img-src', () => {
  it('allows the Supabase Storage origin so redirected crests load', () => {
    const csp = buildCsp(true, { SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co' });
    expect(csp).toContain(
      "img-src 'self' data: blob: https://upload.wikimedia.org https://abcdefghijklmnopqrst.supabase.co",
    );
  });

  it('omits Supabase when storage is off (local/Electron)', () => {
    const csp = buildCsp(true, {});
    expect(csp).toContain("img-src 'self' data: blob: https://upload.wikimedia.org;");
    expect(csp).not.toContain('supabase');
  });
});
