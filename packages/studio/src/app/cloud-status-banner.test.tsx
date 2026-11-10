// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CloudStatusBanner } from './cloud-status-banner';

afterEach(cleanup);

describe('CloudStatusBanner', () => {
  it('stays quiet without a cloud status or while the sandbox is awake and saving', () => {
    const { container, rerender } = render(<CloudStatusBanner status={null} />);
    expect(container.innerHTML).toBe('');
    rerender(<CloudStatusBanner status={{ phase: 'ready', lastSavedAt: '2026-11-10T22:00:00.000Z', saveFailing: null }} />);
    expect(container.innerHTML).toBe('');
  });

  it('offers to wake an asleep sandbox', () => {
    render(<CloudStatusBanner status={{ phase: 'asleep', lastSavedAt: null, saveFailing: null }} />);
    expect(screen.getByText('Studio is asleep. Your work is saved.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Wake Studio' })).toBeTruthy();
  });

  it('says when work has not been saved', () => {
    render(<CloudStatusBanner status={{ phase: 'ready', lastSavedAt: null, saveFailing: { code: 'SANDBOX_STORAGE_UNREACHABLE', message: 'Storage is unreachable.' } }} />);
    expect(screen.getByRole('alert').textContent).toContain('Not saved yet. Storage is unreachable.');
  });
});
