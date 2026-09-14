import { describe, it, expect } from 'vitest';
import { stadiumNameFromFile, buildStadiumIndex, matchStadiumFile } from './stadiumNameMatch';

describe('stadiumNameFromFile', () => {
  it('drops the extension', () => {
    expect(stadiumNameFromFile('Old Trafford.jpg')).toBe('Old Trafford');
    expect(stadiumNameFromFile('Anfield.PNG')).toBe('Anfield');
    expect(stadiumNameFromFile('Camp Nou.webp')).toBe('Camp Nou');
  });

  it('drops a path the picker included', () => {
    expect(stadiumNameFromFile('stadiums/israel/Sammy Ofer Stadium.jpg')).toBe('Sammy Ofer Stadium');
  });

  it('drops a browser duplicate marker', () => {
    expect(stadiumNameFromFile('Old Trafford (1).jpg')).toBe('Old Trafford');
    expect(stadiumNameFromFile('Old Trafford copy.jpg')).toBe('Old Trafford');
    expect(stadiumNameFromFile('Old Trafford copy 2.jpg')).toBe('Old Trafford');
  });

  it('drops leading batch numbering', () => {
    expect(stadiumNameFromFile('01 - Old Trafford.jpg')).toBe('Old Trafford');
    expect(stadiumNameFromFile('7. Anfield.jpg')).toBe('Anfield');
  });

  it('leaves a name that needs no cleaning', () => {
    expect(stadiumNameFromFile('Estádio da Luz.jpg')).toBe('Estádio da Luz');
  });

  it('does not eat a number that is part of the name', () => {
    expect(stadiumNameFromFile('Stadium 974.jpg')).toBe('Stadium 974');
  });
});

describe('matchStadiumFile', () => {
  const index = buildStadiumIndex([
    'Old Trafford',
    'Anfield',
    "St James' Park",
    'Estádio da Luz',
    'Sammy Ofer Stadium',
  ]);

  it('matches an exact name', () => {
    expect(matchStadiumFile('Old Trafford.jpg', index)).toEqual({ status: 'matched', stadium: 'Old Trafford' });
  });

  it('matches regardless of case', () => {
    expect(matchStadiumFile('OLD TRAFFORD.jpg', index)).toEqual({ status: 'matched', stadium: 'Old Trafford' });
    expect(matchStadiumFile('anfield.png', index)).toEqual({ status: 'matched', stadium: 'Anfield' });
  });

  it('matches underscores written for spaces', () => {
    expect(matchStadiumFile('Sammy_Ofer_Stadium.jpg', index))
      .toEqual({ status: 'matched', stadium: 'Sammy Ofer Stadium' });
  });

  it('matches when an apostrophe was dropped', () => {
    expect(matchStadiumFile('St James Park.jpg', index)).toEqual({ status: 'matched', stadium: "St James' Park" });
  });

  it('matches when accents were lost in transit', () => {
    expect(matchStadiumFile('Estadio da Luz.jpg', index)).toEqual({ status: 'matched', stadium: 'Estádio da Luz' });
  });

  it('matches a file that also needed cleaning', () => {
    expect(matchStadiumFile('old_trafford (1).jpeg', index)).toEqual({ status: 'matched', stadium: 'Old Trafford' });
  });

  it('reports an unknown ground rather than guessing', () => {
    expect(matchStadiumFile('Some Other Ground.jpg', index)).toEqual({ status: 'unmatched' });
    expect(matchStadiumFile('12345.png', index)).toEqual({ status: 'unmatched' });
    expect(matchStadiumFile('.jpg', index)).toEqual({ status: 'unmatched' });
  });

  it('refuses to pick between two grounds that fold to the same key', () => {
    const clashing = buildStadiumIndex(['Municipal Stadium', 'municipal stadium ', 'Municipal-Stadium']);
    // "Municipal Stadium" and "Municipal-Stadium" are different rows that
    // normalise identically — a photo must not land on an arbitrary one.
    expect(matchStadiumFile('Municipal Stadium.jpg', clashing)).toEqual({ status: 'ambiguous' });
  });

  it('treats an identical duplicate name as one ground, not a clash', () => {
    const dupes = buildStadiumIndex(['Anfield', 'Anfield']);
    expect(matchStadiumFile('Anfield.jpg', dupes)).toEqual({ status: 'matched', stadium: 'Anfield' });
  });
});
