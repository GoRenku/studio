import { describe, expect, it } from 'vitest';
import { runWithCoreHost, currentCoreHost } from './core-host/core-host.js';
import { currentRenkuEdition } from './edition.js';

describe('currentRenkuEdition', () => {
  it('F1: is the edition the running work\'s host names: the local host\'s, or Renku Cloud\'s', () => {
    expect(currentRenkuEdition()).toBe('local');
    const cloudHost = { ...currentCoreHost(), edition: { kind: 'cloud' as const, publicOrigin: 'https://cloud.renku.example' } };
    expect(runWithCoreHost(cloudHost, () => currentRenkuEdition())).toBe('cloud');
  });
});
