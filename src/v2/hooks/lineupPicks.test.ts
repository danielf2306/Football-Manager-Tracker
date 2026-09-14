import { describe, it, expect } from 'vitest';
import { buildLineup, seatPlayer, type LineupPick } from './useLineup';
import { pickXI, slotsFor, type XIPlayer } from '../lib/bestXI';

/* ──────────────────────────────────────────────────────────────────────────
   Manual Best XI picks used to be session state, so every squad refetch —
   not just a page refresh — re-ran the auto-pick and threw them away. They
   are stored as intent now and replayed over a fresh auto-pick.

   These pin the replay: the same picks must always produce the same eleven,
   whatever the auto-pick underneath them did.
   ────────────────────────────────────────────────────────────────────── */

let seq = 0;
const P = (over: Partial<XIPlayer> & { name: string }): XIPlayer => ({
  pos: null, pos2: [], apps: 20, rating: 7, shirt: ++seq,
  goals: 0, assists: 0, youth: false, ...over,
});

/** 4-3-3's roles, with an extra midfielder on the bench to swap in. */
const ROLES = ['GK', 'LB', 'CB', 'CB', 'RB', 'CDM', 'CM', 'CAM', 'LW', 'ST', 'RW'];
const squad: XIPlayer[] = [
  ...ROLES.map((r, i) => P({ name: `Starter ${i}`, pos: r, rating: 8 })),
  P({ name: 'Omri', pos: 'CM', rating: 6.2 }),
  P({ name: 'Benchie', pos: 'CM', rating: 6.1 }),
];
const at = (slots: ReturnType<typeof pickXI>, idx: number) => slots.find((s) => s.idx === idx)?.player?.name ?? null;
const cmSlot = slotsFor('4-3-3').find((s) => s.role === 'CM')!.idx;

describe('seatPlayer', () => {
  it('puts the player in the slot', () => {
    const out = seatPlayer(pickXI('4-3-3', squad), cmSlot, squad.find((p) => p.name === 'Omri')!);
    expect(at(out, cmSlot)).toBe('Omri');
  });

  it('sends the displaced player to the seat the new one came from', () => {
    const base = pickXI('4-3-3', squad);
    const displaced = at(base, cmSlot);
    // seat a player who IS already on the pitch — that's a swap, not a sub
    const onPitch = base.find((s) => s.player && s.idx !== cmSlot)!;
    const out = seatPlayer(base, cmSlot, onPitch.player!);
    expect(at(out, cmSlot)).toBe(onPitch.player!.name);
    expect(at(out, onPitch.idx)).toBe(displaced);
  });

  it('leaves the input untouched', () => {
    const base = pickXI('4-3-3', squad);
    const before = base.map((s) => s.player?.name ?? null);
    seatPlayer(base, cmSlot, squad.find((p) => p.name === 'Omri')!);
    expect(base.map((s) => s.player?.name ?? null)).toEqual(before);
  });

  it('ignores a slot that does not exist', () => {
    const base = pickXI('4-3-3', squad);
    expect(seatPlayer(base, 999, squad[0])).toBe(base);
  });
});

describe('buildLineup replays picks over the auto-pick', () => {
  const picks: LineupPick[] = [{ slot: cmSlot, name: 'Omri' }];

  it('with no picks, is exactly the auto-pick', () => {
    expect(buildLineup('4-3-3', squad, []).map((s) => s.player?.name ?? null))
      .toEqual(pickXI('4-3-3', squad).map((s) => s.player?.name ?? null));
  });

  it('seats a picked player the auto-pick would have left out', () => {
    // Omri is the worst CM — the auto-pick drops him, the pick puts him in.
    expect(at(pickXI('4-3-3', squad), cmSlot)).not.toBe('Omri');
    expect(at(buildLineup('4-3-3', squad, picks), cmSlot)).toBe('Omri');
  });

  it('is stable — the same inputs give the same eleven every time', () => {
    // This is the actual bug: a refetch rebuilt the lineup and lost the pick.
    const once = buildLineup('4-3-3', squad, picks).map((s) => s.player?.name ?? null);
    const twice = buildLineup('4-3-3', squad, picks).map((s) => s.player?.name ?? null);
    expect(twice).toEqual(once);
  });

  it('survives the squad reloading with fresh objects', () => {
    const reloaded = squad.map((p) => ({ ...p }));
    expect(at(buildLineup('4-3-3', reloaded, picks), cmSlot)).toBe('Omri');
  });

  it('survives a new player joining the squad', () => {
    const grown = [...squad, P({ name: 'Newboy', pos: 'CM', rating: 9.9 })];
    expect(at(buildLineup('4-3-3', grown, picks), cmSlot)).toBe('Omri');
  });

  it('applies several picks, each to its own slot', () => {
    const gk = slotsFor('4-3-3').find((s) => s.role === 'GK')!.idx;
    const out = buildLineup('4-3-3', squad, [
      { slot: cmSlot, name: 'Omri' },
      { slot: gk, name: 'Benchie' },
    ]);
    expect(at(out, cmSlot)).toBe('Omri');
    expect(at(out, gk)).toBe('Benchie');
  });

  it('replays in order, so the last pick for a slot is the one that sticks', () => {
    const out = buildLineup('4-3-3', squad, [
      { slot: cmSlot, name: 'Omri' },
      { slot: cmSlot, name: 'Benchie' },
    ]);
    expect(at(out, cmSlot)).toBe('Benchie');
  });

  it('skips a pick for someone no longer in the squad', () => {
    // Sold, renamed or merged away — the rest of the eleven must still build.
    const out = buildLineup('4-3-3', squad, [{ slot: cmSlot, name: 'Ghost' }]);
    expect(out.filter((s) => s.player)).toHaveLength(11);
    expect(at(out, cmSlot)).toBe(at(pickXI('4-3-3', squad), cmSlot));
  });

  it('never seats the same player twice', () => {
    const out = buildLineup('4-3-3', squad, [
      { slot: cmSlot, name: 'Omri' },
      { slot: slotsFor('4-3-3').find((s) => s.role === 'ST')!.idx, name: 'Omri' },
    ]);
    const seated = out.filter((s) => s.player).map((s) => s.player!.name);
    expect(new Set(seated).size).toBe(seated.length);
  });
});
