import { describe, it, expect } from 'vitest';
import { applySummerQualifierRule } from './competitionRules';

describe('applySummerQualifierRule', () => {
  it('maps Champions League in-window to CL Qualifiers', () => {
    expect(applySummerQualifierRule('Champions League', '2026-07-28')).toBe('CL Qualifiers');
    expect(applySummerQualifierRule('Champions League', '2026-06-15')).toBe('CL Qualifiers');
    expect(applySummerQualifierRule('Champions League', '2026-09-01')).toBe('CL Qualifiers');
  });

  it('maps Europa League and Conference League in-window', () => {
    expect(applySummerQualifierRule('Europa League', '2026-08-10')).toBe('EL Qualifiers');
    expect(applySummerQualifierRule('Conference League', '2026-07-04')).toBe('ECL Qualifiers');
  });

  it('leaves European main-stage alone outside the window', () => {
    // One day before the window
    expect(applySummerQualifierRule('Champions League', '2026-06-14')).toBe('Champions League');
    // One day after the window
    expect(applySummerQualifierRule('Champions League', '2026-09-02')).toBe('Champions League');
    // Winter knockouts
    expect(applySummerQualifierRule('Champions League', '2026-02-20')).toBe('Champions League');
  });

  it('passes non-European competitions through unchanged, regardless of date', () => {
    expect(applySummerQualifierRule("Ligat Ha'Al", '2026-07-28')).toBe("Ligat Ha'Al");
    expect(applySummerQualifierRule('State Cup', '2026-08-10')).toBe('State Cup');
    expect(applySummerQualifierRule('Toto Cup', '2026-07-01')).toBe('Toto Cup');
  });

  it('passes qualifier labels through unchanged (already correct)', () => {
    expect(applySummerQualifierRule('CL Qualifiers', '2026-07-28')).toBe('CL Qualifiers');
    expect(applySummerQualifierRule('EL Qualifiers', '2026-08-10')).toBe('EL Qualifiers');
  });

  it('leaves the competition alone when the date is missing or unparseable', () => {
    expect(applySummerQualifierRule('Champions League', null)).toBe('Champions League');
    expect(applySummerQualifierRule('Champions League', '')).toBe('Champions League');
    expect(applySummerQualifierRule('Champions League', 'not-a-date')).toBe('Champions League');
  });

  it('does NOT touch UEFA Super Cup (no "qualifier" version exists)', () => {
    // The UEFA Super Cup is a one-match final in mid-August — right in the
    // window — but it has no qualifying stage. The rule should pass it
    // through so it stays correctly labelled.
    expect(applySummerQualifierRule('UEFA Super Cup', '2026-08-14')).toBe('UEFA Super Cup');
    expect(applySummerQualifierRule('UEFA Super Cup', '2026-07-30')).toBe('UEFA Super Cup');
  });
});
