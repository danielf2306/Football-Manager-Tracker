import { describe, expect, it } from 'vitest';
import { facepackFileId } from './facepackFileId';

describe('facepackFileId', () => {
  it('reads a classic facepack name', () => {
    expect(facepackFileId('12093350.png')).toBe(12093350);
    expect(facepackFileId('face_12093350.jpg')).toBe(12093350);
    expect(facepackFileId('player_42.webp')).toBe(42);
  });

  it('reads a club pack name with a prefix', () => {
    expect(facepackFileId('mhfc_face_12093350.png')).toBe(12093350);
    expect(facepackFileId('mhfc_face_2000315129.png')).toBe(2000315129);
    expect(facepackFileId('HBS_FACE_83261936.PNG')).toBe(83261936);
  });

  it('reads a Windows copy as the original', () => {
    expect(facepackFileId('2000350338 (1).png')).toBe(2000350338);
    expect(facepackFileId('mhfc_face_2000347640 (2).png')).toBe(2000347640);
  });

  it('ignores anything else', () => {
    expect(facepackFileId('config.xml')).toBeNull();
    expect(facepackFileId('mhfc_logo_123.png')).toBeNull();
    expect(facepackFileId('face_12a.png')).toBeNull();
    expect(facepackFileId('0.png')).toBeNull();
  });
});
