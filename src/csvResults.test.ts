import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { initDb, type Db } from './db';
import { importCsvResults, parseScoreCell, readCsvResults, MAX_SCORE } from './csvResults';

describe('parseScoreCell', () => {
  it.each([['0', 0], ['3', 3], [' 2 ', 2], ['\t10', 10], ['07', 7], [String(MAX_SCORE), MAX_SCORE]])('%j is %d', (raw, value) => {
    expect(parseScoreCell(raw)).toEqual({ ok: true, value });
  });
  it.each([
    [undefined, 'is missing'], [null, 'is missing'],
    ['', 'is blank'], ['   ', 'is blank'],
    ['abc', 'is not a whole number'], ['2x', 'is not a whole number'], ['x2', 'is not a whole number'], ['1 2', 'is not a whole number'],
    ['2-1', 'is not a whole number'], ['+2', 'is not a whole number'], ['1e3', 'is not a whole number'], ['0x10', 'is not a whole number'],
    ['NaN', 'is not a whole number'], ['Infinity', 'is not a whole number'], ['-', 'is not a whole number'],
    ['-1', 'is negative'], ['-0', 'is negative'], ['-1.5', 'is negative'],
    ['1.5', 'is a fraction'], ['2.0', 'is a fraction'], ['.5', 'is a fraction'], ['2.', 'is a fraction'],
    [String(MAX_SCORE + 1), 'is out of range'], ['99999999999999999999', 'is out of range'],
  ])('%j %s', (raw, reason) => {
    expect(parseScoreCell(raw as any)).toEqual({ ok: false, reason });
  });
});

describe('readCsvResults', () => {
  it('needs the three required columns', () => {
    expect(readCsvResults('opponent,goals_for\nA,1')).toEqual({ ok: false, error: 'CSV must include opponent, goals_for and goals_against columns' });
    expect(readCsvResults('opponent,goals_for,goals_against\n')).toEqual({ ok: false, error: 'CSV has no data rows' });
  });

  it('numbers rows as a spreadsheet does, past blank lines, skipped rows and quoted line breaks', () => {
    const csv = [
      'opponent,goals_for,goals_against,stadium',  // row 1
      'A,1,0,"Two',                                 // row 2 …
      'Line Park"',                                 // … still row 2
      '',                                           // row 3, blank
      ',5,5,',                                      // row 4, no opponent → skipped, scores not judged
      'B,,2,',                                      // row 5
      'C,1',                                        // row 6: ends before goals_against
    ].join('\n');
    const read = readCsvResults(csv);
    expect(read.ok === false && read.errors).toEqual([
      { row: 5, field: 'goals_for', value: null, reason: 'is blank' },
      { row: 6, field: 'goals_against', value: null, reason: 'is missing' },
    ]);
  });
});

// The import itself, against a throwaway SQLite file with the app's schema.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fm-csv-test-'));
let db: Db;
let seasonId: number;
let n = 0;
const deps = { normalizeCompetition: (c: string) => c, normalizeStadium: (s: string | null) => s };
const HEADER = 'id,match_date,opponent,competition,venue,goals_for,goals_against,possession';
const saved = () => db.all('SELECT opponent, goals_for, goals_against, venue, possession FROM matches WHERE season_id = ? ORDER BY id', seasonId);

beforeEach(async () => {
  delete process.env.DATABASE_URL;
  process.env.DB_PATH = path.join(dir, `db-${++n}.sqlite`);
  db = await initDb();
  const save = Number((await db.run("INSERT INTO saves (name) VALUES ('CSV')")).lastInsertRowid);
  const tenure = Number((await db.run("INSERT INTO tenures (save_id, team_name) VALUES (?, 'Us')", save)).lastInsertRowid);
  seasonId = Number((await db.run("INSERT INTO seasons (name, tenure_id) VALUES ('2026/27', ?)", tenure)).lastInsertRowid);
  await db.run("INSERT INTO matches (season_id, opponent, competition, goals_for, goals_against) VALUES (?, 'Already There', 'League', 4, 4)", seasonId);
  return () => db.close();
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('importCsvResults', () => {
  it('saves a 0-0 as two zeroes and a normal score as written', async () => {
    const csv = `${HEADER}\n9,2026-08-22,Goalless FC,League,away,0,0,51\n10,2026-08-29,Scoring FC,League,home, 3 ,1,\n`;
    expect(await importCsvResults(db, seasonId, csv, deps)).toEqual({ ok: true, inserted: 2, skipped: 0, competitions: ['League'] });
    expect(await saved()).toEqual([
      { opponent: 'Already There', goals_for: 4, goals_against: 4, venue: 'home', possession: 0 },
      { opponent: 'Goalless FC', goals_for: 0, goals_against: 0, venue: 'away', possession: 51 },
      { opponent: 'Scoring FC', goals_for: 3, goals_against: 1, venue: 'home', possession: 0 },
    ]);
    // Zero, not NULL.
    expect(await db.get("SELECT COUNT(*) AS n FROM matches WHERE opponent = 'Goalless FC' AND goals_for = 0 AND goals_against = 0")).toEqual({ n: 1 });
  });

  it.each([
    ['blank goals_for', 'X,League,home,,1', 'goals_for', null, 'is blank'],
    ['blank goals_against', 'X,League,home,1,', 'goals_against', null, 'is blank'],
    ['spaces only', 'X,League,home,1,   ', 'goals_against', null, 'is blank'],
    ['missing cell', 'X,League,home,1', 'goals_against', null, 'is missing'],
    ['text', 'X,League,home,two,1', 'goals_for', 'two', 'is not a whole number'],
    ['partly numeric', 'X,League,home,2,1 (aet)', 'goals_against', '1 (aet)', 'is not a whole number'],
    ['negative', 'X,League,home,-1,1', 'goals_for', '-1', 'is negative'],
    ['fraction', 'X,League,home,1,1.5', 'goals_against', '1.5', 'is a fraction'],
    ['out of range', 'X,League,home,99999999999,1', 'goals_for', '99999999999', 'is out of range'],
  ])('turns down a file with a %s score and saves nothing', async (_what, cells, field, value, reason) => {
    const before = await saved();
    const out = await importCsvResults(db, seasonId, `${HEADER}\n1,2026-08-22,${cells}\n`, deps);
    expect(out.ok === false && out.errors).toEqual([{ row: 2, field, value, reason }]);
    expect(await saved()).toEqual(before);
  });

  it('a mixed file: names every bad row and field, and saves none of its rows — the good ones included', async () => {
    const csv = [
      HEADER,
      '1,2026-08-01,Good One,League,home,2,1,55',     // row 2
      '2,2026-08-08,Blank Both,League,away,,,',        // row 3
      '3,2026-08-15,Good Nil,League,home,0,0,',        // row 4
      '4,2026-08-22,Half Score,League,home,3,x,',      // row 5
    ].join('\n');
    const before = await saved();
    const out = await importCsvResults(db, seasonId, csv, deps);
    expect(out).toEqual({
      ok: false,
      error: 'Nothing was imported — 2 rows have an invalid score. row 3: goals_for is blank; row 3: goals_against is blank; '
        + 'row 5: goals_against "x" is not a whole number. Fix the file and import it again.',
      errors: [
        { row: 3, field: 'goals_for', value: null, reason: 'is blank' },
        { row: 3, field: 'goals_against', value: null, reason: 'is blank' },
        { row: 5, field: 'goals_against', value: 'x', reason: 'is not a whole number' },
      ],
    });
    expect(await saved()).toEqual(before);
    expect(await db.get('SELECT COUNT(*) AS n FROM matches')).toEqual({ n: 1 });

    // Fixed and sent again, the whole file goes in once.
    const fixed = csv.replace('Blank Both,League,away,,,', 'Blank Both,League,away,1,1,').replace('3,x,', '3,2,');
    expect(await importCsvResults(db, seasonId, fixed, deps)).toMatchObject({ ok: true, inserted: 4 });
    expect((await saved()).map((m) => [m.opponent, m.goals_for, m.goals_against])).toEqual([
      ['Already There', 4, 4], ['Good One', 2, 1], ['Blank Both', 1, 1], ['Good Nil', 0, 0], ['Half Score', 3, 2],
    ]);
  });
});
