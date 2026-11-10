import { createRequire } from 'node:module';
import type { CodexServerOptions } from '@gorenku/studio-codex';
import { StructuredError } from '@gorenku/studio-diagnostics';
import { createGenerationCostEstimator } from '../commands/generation/cost-estimator.js';

const require = createRequire(import.meta.url);

/** The Codex MCP server options every Renku runtime composes: packaged panel pages plus the shared cost estimator. */
export function createCodexServerOptions(options: { homeDir?: string } = {}): CodexServerOptions {
  const manifest = require('../../package.json') as { version: string };
  return {
    version: manifest.version,
    ...resolveCodexAppAssetFiles(),
    costEstimator: createGenerationCostEstimator(),
    homeDir: options.homeDir,
  };
}

function resolveCodexAppAssetFiles() {
  try {
    return {
      generationReviewHtml: require.resolve('@gorenku/studio/codex-apps/generation-review.html'),
      dialogueDirectionHtml: require.resolve('@gorenku/studio/codex-apps/dialogue-direction.html'),
      imageEditHtml: require.resolve('@gorenku/studio/codex-apps/image-edit.html'),
      imageEditTargetChooserHtml: require.resolve('@gorenku/studio/codex-apps/image-edit-target-chooser.html'),
      previsVideoChooserHtml: require.resolve('@gorenku/studio/codex-apps/previs-video-chooser.html'),
      routeChooserHtml: require.resolve('@gorenku/studio/codex-apps/route-chooser.html'),
      castingRoundHtml: require.resolve('@gorenku/studio/codex-apps/casting-round.html'),
      castingBoardHtml: require.resolve('@gorenku/studio/codex-apps/casting-board.html'),
      castingWardrobeHtml: require.resolve('@gorenku/studio/codex-apps/casting-wardrobe.html'),
    };
  } catch {
    throw new StructuredError({ code: 'CODEX_REVIEW_UNSUPPORTED', message: 'The packaged Codex app resources are unavailable.', suggestion: 'Build or reinstall the complete Renku Studio runtime before connecting its MCP server.' });
  }
}
