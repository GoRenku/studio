import type { ProjectSummary } from '@gorenku/studio-core/server';
import { describe, expect, it } from 'vitest';
import { LibrarySummaryReporter } from './library-summary.js';

function summary(title: string): ProjectSummary {
  return { projectName: 'nave', title, folderPath: 'renku-cloud://acct-a/nave', coverImage: null, counts: null, validationError: null };
}

describe('the library summary a ProjectObject sends', () => {
  it('is sent when it changed, and not again while it stays the same', async () => {
    let current: ProjectSummary | null = null;
    const sent: string[] = [];
    const reporter = new LibrarySummaryReporter({ read: () => current, send: async (next) => void sent.push(next.title) });

    await reporter.reportIfChanged();
    current = summary('Nave');
    await reporter.reportIfChanged();
    await reporter.reportIfChanged();
    current = summary('The Nave');
    await reporter.reportIfChanged();

    expect(sent).toEqual(['Nave', 'The Nave']);
  });

  it('is sent again after a failed send', async () => {
    let fail = true;
    const sent: string[] = [];
    const reporter = new LibrarySummaryReporter({
      read: () => summary('Nave'),
      send: async (next) => {
        if (fail) throw new Error('account object unavailable');
        sent.push(next.title);
      },
    });
    await expect(reporter.reportIfChanged()).rejects.toThrow('account object unavailable');
    fail = false;
    await reporter.reportIfChanged();
    expect(sent).toEqual(['Nave']);
  });
});
