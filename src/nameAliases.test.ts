import { describe, it, expect } from 'vitest';
import { aliasPlan, USER_NAME_ALIASES } from './nameAliases';

describe('aliasPlan', () => {
  const bruno = { from: 'Bruno', to: 'Bruninho' };
  it('remembers the name and folds the stray row on the first boot', () => {
    expect(aliasPlan([bruno], new Set(['Bruno', 'Bruninho']), new Map())).toEqual({ remember: [bruno], merge: [bruno] });
  });
  it('has nothing to do once applied', () => {
    expect(aliasPlan([bruno], new Set(['Bruninho']), new Map([['Bruno', 'Bruninho']]))).toEqual({ remember: [], merge: [] });
  });
  it('rewrites a remembered name that points elsewhere, and never folds into a player that isn\'t there', () => {
    expect(aliasPlan([bruno], new Set(['Bruno']), new Map([['Bruno', 'Bruno Fernandes']]))).toEqual({ remember: [bruno], merge: [] });
  });
  it('carries Bruno → Bruninho', () => {
    expect(USER_NAME_ALIASES).toContainEqual(bruno);
  });
});
