// @vitest-environment jsdom
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readStoryArcResource } from '@/services/screenplay';
import { storyArcResource } from './story-arc-test-fixtures';
import { StoryArcPanel } from './story-arc-panel';

vi.mock('@/services/screenplay', () => ({
  readStoryArcResource: vi.fn(),
}));

describe('StoryArcPanel', () => {
  beforeEach(() => {
    vi.mocked(readStoryArcResource).mockReset();
  });

  it('asks for an analysis without Scene tag fallbacks when none exists', async () => {
    vi.mocked(readStoryArcResource).mockResolvedValue(storyArcResource(false));
    render(<StoryArcPanel projectName='basilica' />);

    expect(await screen.findByRole('heading', { name: 'See the shape of your story' })).toBeTruthy();
    expect(screen.getByText('Analyze my screenplay.')).toBeTruthy();
    expect(screen.queryByText('Hook')).toBeNull();
  });

  it('asks for a screenplay first when there are no scenes to analyze', async () => {
    vi.mocked(readStoryArcResource).mockResolvedValue({ ...storyArcResource(false), scenes: [] });
    render(<StoryArcPanel projectName='basilica' />);

    expect(await screen.findByRole('heading', { name: 'No screenplay to analyze yet' })).toBeTruthy();
  });

  it('refreshes the hierarchy-independent analysis resource', async () => {
    vi.mocked(readStoryArcResource)
      .mockResolvedValueOnce(storyArcResource())
      .mockResolvedValueOnce({
        ...storyArcResource(),
        project: { title: 'Basilica', logline: 'An updated logline.' },
      });
    render(<StoryArcPanel projectName='basilica' />);
    expect(await screen.findByText('A maker faces the cost of his invention.')).toBeTruthy();

    act(() => {
      window.dispatchEvent(
        new CustomEvent('renku:studio-resource-changed', {
          detail: {
            projectName: 'basilica',
            resourceKeys: ['screenplay-analysis'],
          },
        })
      );
    });

    await waitFor(() => expect(readStoryArcResource).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('An updated logline.')).toBeTruthy();
  });

  it('keeps a stale analysis visible and explains that it needs refresh', async () => {
    vi.mocked(readStoryArcResource).mockResolvedValue({
      ...storyArcResource(),
      activeAnalysisFreshness: 'needsRefresh',
      needsRefresh: true,
      freshnessHelp: 'Screenplay changed since this analysis.',
    });
    render(<StoryArcPanel projectName='basilica' />);

    const badge = await screen.findByText('Needs refresh');
    expect(badge).toBeTruthy();
    expect(screen.getByText('Places worth a look')).toBeTruthy();
  });

  it('draws the story line, notes and scenes, and opens a scene window with what changes', async () => {
    vi.mocked(readStoryArcResource).mockResolvedValue(storyArcResource());
    render(<StoryArcPanel projectName='basilica' />);

    expect(await screen.findByText('Places worth a look')).toBeTruthy();
    expect(screen.getByText('Never answered: “Will the walls fall?” (raised 0% in).')).toBeTruthy();
    expect(screen.getByText(/The lowest the story line goes is Bad, “in debt”/)).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Story line for Urban keeping his craft his own' })).toBeTruthy();
    expect(screen.queryByText('Scores')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Open analysis for scene: 1 - Bombardment' }));
    expect(await screen.findByText('What changes')).toBeTruthy();
    expect(screen.getByText('Independence goes from good to bad.')).toBeTruthy();
    expect(screen.getByText('Urban against his own pride.')).toBeTruthy();
    expect(screen.getByText('Main question: Will the walls fall?')).toBeTruthy();
  });

  it('shows a scene added after the analysis as not analysed', async () => {
    vi.mocked(readStoryArcResource).mockResolvedValue(storyArcResource());
    render(<StoryArcPanel projectName='basilica' />);

    const added = await screen.findByRole('button', { name: 'Open analysis for scene: 2' });
    expect(added.getAttribute('data-scene-state')).toBe('notAnalysed');
    fireEvent.click(added);
    expect(await screen.findByText('This scene was added after the analysis, so it has not been analysed yet.')).toBeTruthy();
  });

  it('opens the questions when a note about a question is picked', async () => {
    vi.mocked(readStoryArcResource).mockResolvedValue(storyArcResource());
    render(<StoryArcPanel projectName='basilica' />);

    expect(await screen.findByRole('button', { name: 'Show the 1 questions ▾' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Note 1' }));
    expect(screen.getByRole('button', { name: 'Hide the questions ▴' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Main question: Will the walls fall? (never answered)' })).toBeTruthy();
    expect(screen.getByText('never answered')).toBeTruthy();
  });
});
