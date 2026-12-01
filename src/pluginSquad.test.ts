import { describe, it, expect } from 'vitest';
import { planSquad, matchPlayers, isKnownTransfer, feeToRewrite, squadLooksOurs, transfersLookOurs, playerTransferFields, misattributedTransfers, type KnownPlayer } from './pluginSquad';
import type { SquadPlayer, ScreenTransfer } from './pluginScreens';

const known = (o: Partial<KnownPlayer>): KnownPlayer => ({
  playerId: 1, name: 'Glazer', fullName: null, fmId: null, shirtNumber: null, position: null, secondaryPositions: null, ...o,
});
const sp = (o: Partial<SquadPlayer>): SquadPlayer => ({
  fmId: 42058059, name: 'Omri Glazer', fullName: 'Omri Glazer', shirtNumber: 55, positions: ['GK'], fmPositions: 'GK', ...o,
});

describe('planSquad', () => {
  it('fills FM id, full name, shirt and positions on the player a match created', () => {
    const plan = planSquad([sp({})], [known({})]);
    expect(plan.updates).toEqual([{ playerId: 1, name: 'Glazer', set: { fm_id: 42058059, full_name: 'Omri Glazer', shirt_number: 55, position: 'GK' } }]);
    expect(plan.shirtChanges).toEqual([{ name: 'Glazer', from: null, to: 55 }]);
    expect(plan.creates).toEqual([]);
  });
  it("keeps the app's primary position while FM still lists it", () => {
    const p = sp({ fmId: 85057862, name: 'Laurent Abergel', fullName: 'Laurent Abergel', shirtNumber: 19, positions: ['RB', 'RWB', 'CDM', 'CM'] });
    const plan = planSquad([p], [known({ playerId: 4, name: 'Abergel', fmId: 85057862, fullName: 'Laurent Abergel', shirtNumber: 19, position: 'CDM' })]);
    expect(plan.updates[0].set).toEqual({ secondary_positions: 'RB,RWB,CM' });
    expect(plan.shirtChanges).toEqual([]);
  });
  it('reports a changed number and adds unknown players', () => {
    const plan = planSquad(
      [sp({ fmId: 2000326671, name: 'Viktor Bjarki Daðason', shirtNumber: 9, positions: ['ST'] }), sp({ fmId: 2000218544, name: 'Rayan', shirtNumber: 24 })],
      [known({ playerId: 9, name: 'Daðason', fmId: 2000326671, shirtNumber: 19, position: 'ST' })],
    );
    expect(plan.shirtChanges).toEqual([{ name: 'Daðason', from: 19, to: 9 }]);
    expect(plan.creates.map((p) => p.name)).toEqual(['Rayan']);
  });
  it('changes nothing the second time', () => {
    const k = known({ fmId: 42058059, fullName: 'Omri Glazer', shirtNumber: 55, position: 'GK' });
    expect(planSquad([sp({})], [k]).updates).toEqual([]);
  });
});

describe('matchPlayers', () => {
  it('pairs by FM id, then name, surname, and the stored full name', () => {
    const rows = [known({ playerId: 1, name: 'Mora' }), known({ playerId: 2, name: 'Coulibaly', fullName: 'Abdoul Karim Coulibaly' }), known({ playerId: 3, name: 'Gabay', fmId: 2000526346 })];
    const m = matchPlayers([
      { name: 'Niv Gabay', fullName: 'Niv Michael Gabay', fmId: 2000526346 },
      { name: 'Gilberto Mora', fullName: 'Gilberto Rafael Mora Zambrano' },
      { name: 'Karim Coulibaly', fullName: 'Abdoul Karim Coulibaly' },
      { name: 'Jon Morcillo', fullName: 'Jon Morcillo Conesa' },
    ], rows);
    expect([...m.entries()].sort()).toEqual([[0, 3], [1, 1], [2, 2]]);
  });
});

describe('transfers', () => {
  const t: ScreenTransfer = { direction: 'in', date: '2026-08-27', name: 'Crysencio Summerville', fullName: null, club: 'Al-Hilal', fee: 4369499, loan: false, type: 'Bought' };
  it('recognises a transfer already in the ledger', () => {
    const e = { playerId: 5, transferType: 'Bought', club: 'al-hilal', seasonId: 3, seasonLabel: '2026/27' };
    expect(isKnownTransfer(t, 5, 3, '2026/27', [e])).toBe(true);
    expect(isKnownTransfer(t, 5, 4, '2027/28', [e])).toBe(false);
    expect(isKnownTransfer(t, 5, 3, '2026/27', [{ ...e, transferType: 'Loan' }])).toBe(false);
  });
  it('fills the player card', () => {
    expect(playerTransferFields(t, 3)).toEqual({ signed_from: 'Al-Hilal', transfer_type: 'Bought', transfer_fee: '€4.37M', signed_season_id: 3 });
    // An FM27 save: the fee is held in £ and written as FM shows it, in €.
    expect(playerTransferFields({ ...t, fee: 429516 }, 3, 1.1641).transfer_fee).toBe('€500K');
    expect(playerTransferFields({ ...t, direction: 'out', type: 'Loan Out', fee: null, club: 'CFR Cluj' }, 3)).toEqual({ left_to: 'CFR Cluj', departure_type: 'Loan Out', departure_fee: null });
  });
});

describe('feeToRewrite', () => {
  const row = { playerId: 5, transferType: 'Sold', club: 'Partizan', seasonId: 3, seasonLabel: '2026/27', id: 9, fee: '€730K', saveId: 2 };
  it('replaces a fee read earlier with what FM shows now', () => expect(feeToRewrite(row, 2, '€725K')).toBe('€725K'));
  it('leaves an equal fee, a hand-entered text, and another save\'s row', () => {
    expect(feeToRewrite({ ...row, fee: '€725K' }, 2, '€725K')).toBeNull();
    expect(feeToRewrite({ ...row, fee: 'undisclosed' }, 2, '€725K')).toBeNull();
    expect(feeToRewrite({ ...row, fee: null }, 2, '€725K')).toBeNull();
    expect(feeToRewrite({ ...row, saveId: null }, 2, '€725K')).toBeNull();
    expect(feeToRewrite(row, 2, null)).toBeNull();
  });
});

describe('squadLooksOurs', () => {
  const ours = new Set(Array.from({ length: 20 }, (_, i) => 100 + i));
  it('takes our list, with new signings and reserves in it', () => {
    expect(squadLooksOurs([100, 101, 102, 103, 104, 105, 106, 107, 900, 901, 902, 903, 904, 905, 906, 907, 908, 909, 910, 911], ours)).toBe(true);
  });
  it('refuses another club\'s list', () => {
    expect(squadLooksOurs(Array.from({ length: 28 }, (_, i) => 500 + i), ours)).toBe(false);
    expect(squadLooksOurs([100, ...Array.from({ length: 27 }, (_, i) => 500 + i)], ours)).toBe(false);
  });
  it('takes anything before the save has a team of its own', () => {
    expect(squadLooksOurs([500, 501], new Set([100, 101]))).toBe(true);
  });
});

describe('matchPlayers · one full name is one person in a save', () => {
  const k = (playerId: number, name: string, fullName: string | null, fmId: number | null): KnownPlayer => ({ playerId, name, fullName, fmId, shirtNumber: null, position: null, secondaryPositions: null });
  it('pairs a profile named by his short name with the row that carries another FM id', () => {
    // The row came with id 111 (an older save's); FM27's profile says 222 and names him "Duda".
    const pairs = matchPlayers([{ name: 'Duda', fullName: 'Ondrej Duda', fmId: 222 }], [k(1, 'Ondrej Duda', null, 111), k(2, 'Lavi', null, 3)]);
    expect([...pairs]).toEqual([[0, 1]]);
  });
  it('pairs by the stored full name too', () => {
    expect([...matchPlayers([{ name: 'Ondrej Duda', fullName: null, fmId: 222 }], [k(1, 'Duda', 'Ondrej Duda', 111)])]).toEqual([[0, 1]]);
  });
  it('leaves two namesakes alone', () => {
    expect(matchPlayers([{ name: 'Levi', fullName: 'Dan Levi', fmId: 9 }], [k(1, 'Dan Levi', null, 7), k(2, 'Levi', 'Dan Levi', 8)]).size).toBe(0);
  });
  it('never pairs a different full name on a different id', () => {
    expect(matchPlayers([{ name: 'Duda', fullName: 'Peter Duda', fmId: 222 }], [k(1, 'Ondrej Duda', null, 111)]).size).toBe(0);
  });
});

describe('transfersLookOurs', () => {
  const ours = (c: string) => c === 'Maccabi Haifa';
  const rows = (n: number, club = 'Elsewhere') => Array.from({ length: n }, () => ({ club }));
  it("drops another club's list: nobody known, or a move from / to our club", () => {
    expect(transfersLookOurs(rows(16), 0, 30, ours)).toBe(false);
    expect(transfersLookOurs(rows(16), 2, 30, ours)).toBe(false);
    expect(transfersLookOurs([...rows(3), { club: 'Maccabi Haifa' }], 4, 30, ours)).toBe(false);
  });
  it('keeps ours, and any list while the save knows too few players to tell', () => {
    expect(transfersLookOurs(rows(16), 4, 30, ours)).toBe(true);
    expect(transfersLookOurs(rows(16), 0, 5, ours)).toBe(true);
  });
});

describe('misattributedTransfers', () => {
  const row = (id: number, playerId: number, playerName: string, extra: Partial<Parameters<typeof misattributedTransfers>[1][number]> = {}) =>
    ({ id, playerId, playerName, playerFullName: null, type: 'Loan Out', club: 'Hapoel Afula', seasonLabel: '26/27 Season', saveId: 9, ...extra });
  const read = { saveId: 9, season: '26/27 Season', name: 'Dixon Mohamed', type: 'Loan Out', club: 'Hapoel Afula' };
  it("moves Dixon's loan off Ali", () => {
    expect(misattributedTransfers([read], [row(40, 3, 'Ali Mohamed')])).toEqual([{ transferId: 40, fromPlayerId: 3, toName: 'Dixon Mohamed' }]);
  });
  it('leaves a row that is his, or a namesake that may be him', () => {
    expect(misattributedTransfers([read], [row(40, 4, 'Dixon Mohamed')])).toEqual([]);
    expect(misattributedTransfers([read], [row(40, 4, 'Mohamed')])).toEqual([]);
    expect(misattributedTransfers([read], [row(40, 3, 'Ali Mohamed', { club: 'Bnei Yehuda' })])).toEqual([]);
    expect(misattributedTransfers([read], [row(40, 3, 'Ali Mohamed', { saveId: 1 })])).toEqual([]);
  });
});
