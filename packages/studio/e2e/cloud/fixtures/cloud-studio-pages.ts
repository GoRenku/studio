import { expect, type Locator, type Page, type Response } from '@playwright/test';
import { CLOUD_E2E_ORIGIN, SANDBOX_WAKE_TIMEOUT_MS } from './cloud-e2e-environment';

const WAKING_HEADING = /^Waking your Renku sandbox/;
/** Studio checks the FDX export every three seconds. */
const FDX_STATUS_TIMEOUT_MS = 30_000;

/**
 * Opens a Studio page through the front door, as the person does. A page
 * load wakes the sandbox; until it is ready the front door answers with its
 * waking page (503), which reloads itself every two seconds, so this waits
 * for the reload that Studio itself answers.
 */
export async function openStudio(page: Page, pathname: string): Promise<void> {
  const deadline = Date.now() + SANDBOX_WAKE_TIMEOUT_MS;
  let response = await page.goto(pathname);
  while (response?.status() === 503) {
    await assertWakingPage(page, pathname);
    response = await page.waitForEvent('response', {
      predicate: (candidate) => isMainFrameNavigation(page, candidate),
      timeout: Math.max(deadline - Date.now(), 1),
    });
  }
  if (new URL(page.url()).origin !== CLOUD_E2E_ORIGIN) {
    throw new Error(`Opening ${pathname} left Renku Cloud for ${new URL(page.url()).origin}: the browser is not signed in.`);
  }
  if (!response?.ok()) {
    throw new Error(`Opening ${pathname} answered ${response?.status() ?? 'nothing'}: ${await page.locator('body').innerText()}`);
  }
}

/**
 * Opens the External screenplay dialog from the Screenplay surface. It also
 * opens on its own when an FDX update is waiting and the tab has focus.
 */
export async function openExternalScreenplayDialog(page: Page): Promise<Locator> {
  const dialog = page.getByRole('dialog', { name: /^(Update screenplay\?|External screenplay)$/ });
  const opener = page.getByRole('button', { name: /^(Screenplay update available|External screenplay)$/ });
  await expect(dialog.or(opener).first()).toBeVisible({ timeout: FDX_STATUS_TIMEOUT_MS });
  if (!(await dialog.isVisible())) {
    await opener.click();
  }
  await expect(dialog).toBeVisible();
  return dialog;
}

/**
 * Deletes projects through Studio's own API from a signed-in Studio page,
 * as the Project Library's delete does, and names every one that could not be deleted.
 */
export async function deleteStudioProjects(page: Page, projectNames: readonly string[]): Promise<void> {
  const failures = await page.evaluate(async (names) => {
    const bootstrap = await fetch('/studio-api/bootstrap', { cache: 'no-store', headers: { 'X-Renku-Studio-Bootstrap': '1' } });
    const { studioApiToken } = (await bootstrap.json()) as { studioApiToken: string };
    const failed: string[] = [];
    for (const name of names) {
      const response = await fetch(`/studio-api/projects/${encodeURIComponent(name)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', 'X-Renku-Studio-Token': studioApiToken },
        body: JSON.stringify({ confirmationProjectName: name }),
      });
      if (!response.ok) {
        failed.push(`${name}: ${response.status} ${await response.text()}`);
      }
    }
    return failed;
  }, [...projectNames]);
  if (failures.length > 0) {
    throw new Error(`Studio could not delete the suite's projects:\n${failures.join('\n')}`);
  }
}

async function assertWakingPage(page: Page, pathname: string): Promise<void> {
  const heading = await page.locator('h1').first().textContent();
  if (!heading || !WAKING_HEADING.test(heading)) {
    throw new Error(`Opening ${pathname} did not wake Renku Cloud: ${await page.locator('body').innerText()}`);
  }
}

function isMainFrameNavigation(page: Page, response: Response): boolean {
  return response.request().isNavigationRequest() && response.frame() === page.mainFrame();
}
