import { describe, expect, it } from 'vitest';
import type { DefaultModelListEntry } from '@gorenku/studio-core/client';
import type { ProviderAvailability } from '@gorenku/studio-core/server';
import { castingRoundOptions, preselectCastingRoutes } from './options.js';

const detail = { lowest: { size: 'small' }, mid: { size: 'medium' }, highest: { size: 'large' } };

// Fictional providers: the round lists whatever the Skill's Default Model List names.
const entries: DefaultModelListEntry[] = [
  { model: 'acme-portrait', name: 'Acme Portrait', providers: [
    { provider: 'acme-desk', route: 'route/acme-portrait', detail },
    { provider: 'acme-mcp', route: 'route/acme-portrait', detail },
  ], recommendedFor: ['acme-desk'] },
  { model: 'acme-sketch', name: 'Acme Sketch', providers: [{ provider: 'acme-desk', route: 'route/acme-sketch', detail }], recommendedFor: [] },
  { model: 'acme-host-image', name: 'Acme Host Image', providers: [{ provider: 'codex', route: 'route/acme-host-image', detail }], recommendedFor: ['codex'] },
];

describe('casting round options', () => {
  it('F1: offers only the providers the edition can use, with their labels, and keeps the host built-in', () => {
    const cloud: ProviderAvailability[] = [
      { provider: 'acme-desk', label: 'Acme Desk', mediaKinds: ['image'], available: false, reason: 'not-in-cloud' },
      { provider: 'acme-mcp', label: 'Acme MCP', mediaKinds: ['image'], available: true, reason: 'through-ai-app' },
    ];

    expect(castingRoundOptions(entries, cloud, 'acme-desk').map((option) => [option.model.key, option.providers.map((record) => [record.provider, record.providerLabel])])).toEqual([
      ['acme-portrait', [['acme-mcp', 'Acme MCP']]],
      ['acme-host-image', [['codex', 'Codex (built-in)']]],
    ]);
  });

  it('fails clearly when the list names a provider the runtime does not know', () => {
    expect(() => castingRoundOptions(entries, [], 'acme-desk')).toThrowError(expect.objectContaining({ code: 'CODEX_CASTING_ROUND_INVALID' }));
  });

  it('preselects nothing when the image generation type has no provider chosen', () => {
    const local: ProviderAvailability[] = [
      { provider: 'acme-desk', label: 'Acme Desk', mediaKinds: ['image'], available: true, reason: 'key-saved' },
      { provider: 'acme-mcp', label: 'Acme MCP', mediaKinds: ['image'], available: true, reason: 'key-saved' },
    ];
    const generationType = { provider: null, model: null, chooseRouteBeforeGenerating: true, askBeforeGenerating: false, runGenerationsConcurrently: true, maxConcurrentGenerations: 5 };

    expect(preselectCastingRoutes(castingRoundOptions(entries, local, null), { saved: [], generationType, fallbackCount: 10 })).toEqual([]);
  });
});
