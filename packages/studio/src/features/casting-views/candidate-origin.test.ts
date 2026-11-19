import { describe, expect, it } from 'vitest';
import { candidateOriginLabel } from './candidate-origin';

describe('candidateOriginLabel', () => {
  it('names the route model, or says the image was edited or added', () => {
    expect(candidateOriginLabel({ model: { name: 'Lumen Image' }, isEdit: false })).toBe('Lumen Image');
    expect(candidateOriginLabel({ model: null, isEdit: true })).toBe('Edited');
    expect(candidateOriginLabel({ model: null, isEdit: false })).toBe('Added');
  });
});
