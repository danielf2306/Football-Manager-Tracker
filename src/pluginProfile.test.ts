import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { gunzipSync } from 'zlib';
import { filterScreenLines, parseBindingLines, parseScreen } from './pluginScreens';
import { longPositions, parsePlayerProfile, planProfile, type ProfilePlayerRow } from './pluginProfile';

// The same dump the plugin's own C# parser is tested on (ProfileInjuryTests.cs).
const dump = (name: string) =>
  filterScreenLines(parseBindingLines(gunzipSync(readFileSync(join(__dirname, '..', 'plugin/FMMatchData.Tests/fixtures', `${name}.txt.gz`))).toString('utf8')));

const blank: ProfilePlayerRow = { name: 'Eli Dasa', fmId: null, fullName: null, birthDate: null, nation: null, position: null, secondaryPositions: null, shirtNumber: null };

describe('parsePlayerProfile', () => {
  it('reads FM27\'s profile header through the plugin\'s line filter', () => {
    const p = parsePlayerProfile(dump('fm27-player-profile-dasa'))!;
    expect(p).toMatchObject({
      kind: 'player_profile', fmId: 42017841, name: 'Eli Dasa', fullName: 'Elazar Dasa',
      nation: 'Israel', shirtNumber: 2, positions: ['RB', 'RWB'], club: 'Maccabi Haifa',
    });
    expect(p.birthDate).toMatch(/^1992-\d\d-\d\d$/);
  });

  it('rides beside the squad list FM keeps bound underneath, and no other screen is a profile', () => {
    // The dump was taken from Squad → a player: the squad's rows are still there.
    expect(parseScreen(dump('fm27-player-profile-dasa')).map((s) => s.kind)).toEqual(['squad']);
    expect(parsePlayerProfile(dump('fm27-medical-centre'))).toBeNull();
  });
});

describe('longPositions', () => {
  it.each([
    ['Defender/Wing-Back (Right)', ['RB', 'RWB']],
    ['Defender (Right, Centre), Defensive Midfielder', ['RB', 'CB', 'CDM']],
    ['Goalkeeper', ['GK']],
    ['Attacking Midfielder (Left), Striker', ['LW', 'ST']],
    ['', []],
  ])('%s', (text, codes) => expect(longPositions(text)).toEqual(codes));
});

describe('planProfile', () => {
  const p = parsePlayerProfile(dump('fm27-player-profile-dasa'))!;

  it('fills an empty card', () => {
    const plan = planProfile(p, blank);
    expect(plan.set).toEqual({
      fm_id: 42017841, full_name: 'Elazar Dasa', birth_date: p.birthDate, nation: 'Israel', shirt_number: 2,
      position: 'RB', secondary_positions: 'RWB',
    });
    expect(plan.changes).toEqual([`born ${p.birthDate}`, 'Israel', '#2', 'RB, RWB']);
  });

  it('FM wins over what was typed, but the app\'s primary position stays when FM lists it', () => {
    const plan = planProfile(p, { ...blank, fmId: 42017841, fullName: 'Elazar Dasa', birthDate: '1992-01-01', nation: 'Israel', position: 'RWB', secondaryPositions: null, shirtNumber: 2 });
    expect(plan.set).toEqual({ birth_date: p.birthDate, secondary_positions: 'RB' });
    expect(plan.changes).toEqual([`born ${p.birthDate}`, 'RWB, RB']);
  });

  it('changes nothing on a card that already agrees', () => {
    const plan = planProfile(p, { name: 'Eli Dasa', fmId: 42017841, fullName: 'Elazar Dasa', birthDate: p.birthDate, nation: 'Israel', position: 'RB', secondaryPositions: 'RWB', shirtNumber: 2 });
    expect(plan).toEqual({ set: {}, changes: [] });
  });
});
