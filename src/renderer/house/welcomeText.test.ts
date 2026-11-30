import { describe, expect, it } from 'vitest';
import { welcomeHomeText } from './welcomeText';

describe('the note after moving house', () => {
  it('says nothing about storage when everything has its place', () => {
    expect(welcomeHomeText({ carried: 0, stored: 0 })).not.toMatch(/storage/);
    expect(welcomeHomeText({ carried: 0 })).not.toMatch(/storage/);
  });
  it('says so when something had to go to storage', () => {
    expect(welcomeHomeText({ carried: 0, stored: 1 })).toContain('1 piece had no place left');
    expect(welcomeHomeText({ carried: 2, stored: 3 })).toMatch(
      /2 pieces you bought since came along\. 3 pieces had no place left here and wait in your storage\./,
    );
  });
});
