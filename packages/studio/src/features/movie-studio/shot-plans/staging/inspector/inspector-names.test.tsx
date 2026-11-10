// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fictionalResolved } from '../staging-fixtures';
import { createStagingEvaluator } from '../scene/staging-evaluation';
import { CameraIdentity } from './camera-identity';
import { EditInspector } from './edit-inspector';
import type { InspectorContext } from './inspector-parts';

afterEach(cleanup);

describe.each(['cut', 'camera'] as const)('%s name draft', (kind) => {
  function renderName() {
    const live = fictionalResolved();
    const edit = vi.fn();
    const context: InspectorContext = {
      live, state: createStagingEvaluator(live).evaluate(0), frame: 0,
      edit, checkpoint: vi.fn(), seek: vi.fn(), select: vi.fn(),
    };
    const panel = () => kind === 'cut'
      ? <EditInspector context={context} />
      : <CameraIdentity context={context} camera={context.live.staging.cameras[0]!} />;
    const result = render(panel());
    const update = (label: string) => {
      const staging = context.live.staging;
      context.live = { ...context.live, staging: kind === 'cut'
        ? { ...staging, cuts: staging.cuts.map((cut, index) => index === 0 ? { ...cut, label } : cut) }
        : { ...staging, cameras: staging.cameras.map((camera, index) => index === 0 ? { ...camera, label } : camera) } };
      result.rerender(panel());
    };
    return { edit, update, input: screen.getByRole('textbox', { name: kind === 'cut' ? 'Cut name' : 'Camera name' }) as HTMLInputElement };
  }

  it('follows committed label changes without writing stale text on blur', () => {
    const { input, update, edit } = renderName();
    update('New name');
    expect(input.value).toBe('New name');
    fireEvent.focus(input);
    fireEvent.blur(input);
    expect(edit).not.toHaveBeenCalled();
    update('Restored name');
    expect(input.value).toBe('Restored name');
  });

  it('preserves active typing across external updates and follows committed labels after saving', () => {
    const { input, update, edit } = renderName();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'My name' } });
    update('External name');
    expect(input.value).toBe('My name');
    fireEvent.blur(input);
    const staging = edit.mock.calls[0]![0];
    expect(kind === 'cut' ? staging.cuts[0].label : staging.cameras[0].label).toBe('My name');
    update('My name');
    update('Later name');
    expect(input.value).toBe('Later name');
  });

  it('discards a draft on Escape using the latest committed label', () => {
    const { input, update, edit } = renderName();
    fireEvent.change(input, { target: { value: 'Draft name' } });
    update('Latest name');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input.value).toBe('Latest name');
    fireEvent.blur(input);
    expect(edit).not.toHaveBeenCalled();
  });
});
