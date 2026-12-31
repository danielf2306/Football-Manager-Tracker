import { describe, it, expect } from 'vitest';
import { normalizeSavePlayers, planSavePlayer, type SavePlayer } from './savePlayers';
import { savePlayersMessage } from './pluginPushes';
import { summarizeInboxItem } from './pluginActivity';

const man = (over: Partial<SavePlayer> = {}): SavePlayer => ({ fmId: 1, name: 'A', birthDate: '2005-08-15', nation: 'Israel', secondNation: null, ...over });

describe('normalizeSavePlayers', () => {
  it('keeps players with an FM id and a detail, once each', () => {
    expect(normalizeSavePlayers([
      { fm_id: 42058059, name: 'Glazer', birth_date: '1996-03-11', nation: 'Israel', second_nation: null },
      { fm_id: 42058059, name: 'Glazer', birth_date: '1990-01-01' },
      { fm_id: 5, name: 'No details' },
      { fm_id: 'x', birth_date: '1996-03-11' },
      { fm_id: 6, birth_date: '11/03/1996', second_nation: 'Benin' },
      { fm_id: 7, nation: 'Israel', second_nation: 'Israel' },
    ])).toEqual([
      { fmId: 42058059, name: 'Glazer', birthDate: '1996-03-11', nation: 'Israel', secondNation: null },
      { fmId: 7, name: null, birthDate: null, nation: 'Israel', secondNation: null },
    ]);
    expect(normalizeSavePlayers([{ fm_id: 5 }])).toBeNull();
    expect(normalizeSavePlayers('x')).toBeNull();
  });
});

describe('planSavePlayer', () => {
  it('fills an empty card', () => {
    const plan = planSavePlayer(man({ secondNation: 'Benin' }), { birthDate: null, nation: '', secondNation: null });
    expect(plan.set).toEqual({ birth_date: '2005-08-15', nation: 'Israel', second_nation: 'Benin' });
    expect(plan.changes).toEqual(['born 2005-08-15', 'Israel', 'Benin']);
    expect(plan.differences).toEqual([]);
  });
  it('never changes what the card says, and names the difference', () => {
    const plan = planSavePlayer(man({ nation: 'France', secondNation: 'Benin' }), { birthDate: '2005-08-01', nation: 'Israel', secondNation: null });
    expect(plan.set).toEqual({});
    expect(plan.differences).toEqual(['born 2005-08-01 here, 2005-08-15 in the save', 'Israel here, France in the save']);
  });
  it('takes the two nations the other way round as the same', () => {
    const plan = planSavePlayer(man({ nation: 'Israel', secondNation: 'France' }), { birthDate: '2005-08-15', nation: 'france', secondNation: null });
    expect(plan.set).toEqual({ second_nation: 'Israel' });
    expect(plan.differences).toEqual([]);
  });
});

describe('what the app says about them', () => {
  const two = [{ name: 'Glazer', changes: ['born 1996-03-11'] }, { name: 'Ratnik', changes: ['Slovenia'] }];
  it('sends one push for the read', () => {
    expect(savePlayersMessage({ saveId: 3, players: [] }, null)).toBeNull();
    expect(savePlayersMessage({ saveId: 3, players: two }, null)?.body).toBe('From the save: Glazer, Ratnik.');
    expect(savePlayersMessage({ saveId: 3, players: two.slice(0, 1) }, null)?.data?.playerName).toBe('Glazer');
  });
  it('lists the fills and the differences on the plugin screen', () => {
    const item = summarizeInboxItem({ id: 1, kind: 'player_profile', status: 'done', payload: {}, result: { source: 'save', players: two, differences: ['Y. Levi: born 2005-08-01 here, 2005-08-15 in the save'] } } as any);
    expect(item.title).toBe('Player details from the save');
    expect(item.detail).toBe('Glazer: born 1996-03-11; Ratnik: Slovenia · the save says otherwise, nothing changed — Y. Levi: born 2005-08-01 here, 2005-08-15 in the save');
  });
});
