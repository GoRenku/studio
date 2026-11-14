import { StructuredError } from '@gorenku/studio-diagnostics';

/**
 * Bundled in place of playwright-core and sharp (see the `alias` in
 * wrangler.jsonc). The CLI's staging recording in background Chrome and the
 * local edition's sharp reference thumbnails ship in the Worker bundle with
 * the code around them, but they run only on a person's own computer: Renku
 * Cloud records staging in the person's browser, and its Codex panels make
 * reference thumbnails with Cloudflare Images.
 */
function refuseLocalTool(tool: string): never {
  throw new StructuredError({
    code: 'CLOUD_LOCAL_TOOL_REFUSED',
    message: `Renku Cloud does not run ${tool}; it runs only on a person's own computer.`,
    suggestion: 'Use the cloud way of this step that the skill\'s cloud note describes.',
  });
}

/** Stands for sharp's default export. */
export default function refusedSharp(): never {
  refuseLocalTool('sharp image processing');
}

/** Stands for playwright-core's `chromium`. */
export const chromium = {
  launch(): never {
    refuseLocalTool('a background Chrome');
  },
};
