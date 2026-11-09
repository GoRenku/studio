// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { StudioPrevisRevision } from '@/services/shot-plan-previs/contracts';
import { rawClipFixture } from './clip-playback-fixtures';
import { PrevisVideoChips } from './video-chips';

afterEach(cleanup);
const revision: StudioPrevisRevision = {
  id: 'revision', number: 2, createdAt: '', description: null, warnings: [], render: null, clips: rawClipFixture([]),
  coverageVideos: [{ id: 'previs_coverage_close', cameraKey: 'loukas-close', cameraLabel: 'Loukas close', startFrame: 576, endFrame: 720, video: null }],
  playback: { frameRate: { numerator: 24, denominator: 1 }, frameCount: 720, cues: [], segments: [], subjects: [] },
};

it('offers the cut first, then each coverage video, and reports the choice', () => {
  const onChoose = vi.fn();
  render(<PrevisVideoChips revision={revision} coverageVideoId={null} onChoose={onChoose} />);
  const chips = screen.getAllByRole('radio');
  expect(chips.map((chip) => chip.textContent)).toEqual(['Edit · 30.0 s', 'Loukas close · 24.0–30.0 s']);
  expect(chips[0]!.getAttribute('aria-checked')).toBe('true');
  fireEvent.click(chips[1]!);
  expect(onChoose).toHaveBeenLastCalledWith('previs_coverage_close');
});

it('shows no chips for a revision with only its cut', () => {
  const { container } = render(<PrevisVideoChips revision={{ ...revision, coverageVideos: [] }} coverageVideoId={null} onChoose={vi.fn()} />);
  expect(container.childElementCount).toBe(0);
});
