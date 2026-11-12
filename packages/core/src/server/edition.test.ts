import { describe, expect, it } from 'vitest';
import { readRenkuEdition } from './edition.js';

describe('readRenkuEdition', () => {
  it('F1: reads the cloud edition the sandbox sets, and the local edition when the variable is unset', () => {
    expect(readRenkuEdition('cloud')).toBe('cloud');
    expect(readRenkuEdition(undefined)).toBe('local');
  });

  it('fails clearly for any other value instead of guessing', () => {
    for (const value of ['', 'local', 'Cloud', 'hosted']) {
      expect(() => readRenkuEdition(value)).toThrowError(expect.objectContaining({ code: 'CORE_EDITION_INVALID' }));
    }
  });
});
