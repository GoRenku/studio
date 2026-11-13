// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProviderCredentialsFields } from './provider-credentials-fields';

describe('ProviderCredentialsFields', () => {
  afterEach(cleanup);

  it('uses the field itself to distinguish configured and missing keys', () => {
    renderFields();

    expect(screen.getByText('Acme')).toBeTruthy();
    expect(screen.getByText('Initech')).toBeTruthy();
    expect(screen.getByText('Globex')).toBeTruthy();
    expect(screen.getByLabelText('Acme')).toHaveProperty(
      'placeholder',
      '••••••••••••••••'
    );
    expect(screen.getByLabelText('Initech')).toHaveProperty(
      'placeholder',
      'Enter API key'
    );
    expect(screen.getByLabelText('Globex')).toHaveProperty('disabled', false);
    expect(
      screen.getByRole('button', { name: 'Replace Acme API key' })
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Replace Initech API key' })
    ).toBeNull();
    expect(screen.queryByText('Saved')).toBeNull();
    expect(screen.queryByText('Remove saved key')).toBeNull();
  });

  it('makes configured-key replacement an explicit field action', () => {
    renderFields();

    const input = screen.getByLabelText('Globex');
    fireEvent.click(
      screen.getByRole('button', { name: 'Replace Globex API key' })
    );
    expect(document.activeElement).toBe(input);
  });

  it('reports typed values and reveals only the current draft', () => {
    const onValueChange = vi.fn();
    renderFields({
      draftValues: { 'acme': 'new-test-secret' },
      onValueChange,
    });

    const input = screen.getByLabelText('Acme') as HTMLInputElement;
    expect(input.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Show API key' }));
    expect(input.type).toBe('text');
    expect(input.value).toBe('new-test-secret');
    fireEvent.change(input, { target: { value: 'replacement' } });
    expect(onValueChange).toHaveBeenCalledWith('acme', 'replacement');
  });

  it('renders independently from Dialog chrome for onboarding reuse', () => {
    renderFields();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });
});

function renderFields(
  overrides: Partial<React.ComponentProps<typeof ProviderCredentialsFields>> = {}
) {
  return render(
    <ProviderCredentialsFields {...defaultProps()} {...overrides} />
  );
}

function defaultProps(): React.ComponentProps<typeof ProviderCredentialsFields> {
  return {
    providers: [
      {
        provider: 'acme',
        label: 'Acme',
        configured: true,
      },
      {
        provider: 'initech',
        label: 'Initech',
        configured: false,
      },
      {
        provider: 'globex',
        label: 'Globex',
        configured: true,
      },
    ],
    draftValues: {},
    onValueChange: vi.fn(),
  };
}
