import { expect, type Browser, type BrowserContext } from '@playwright/test';
import { CLOUD_E2E_ORIGIN, CLOUD_E2E_PERSON, requireOperatorToken } from './cloud-e2e-environment';
import { openStudio } from './cloud-studio-pages';

type BrowserStorageState = Awaited<ReturnType<BrowserContext['storageState']>>;

/**
 * Signs the browser in to the local Worker with its development sign-in, the
 * operator route the local end-to-end check signs in with (no WorkOS), waits
 * for Studio's Project Library, and answers the browser's storage with its
 * session cookie.
 */
export async function signInToRenkuCloud(browser: Browser): Promise<BrowserStorageState> {
  const context = await browser.newContext({ baseURL: CLOUD_E2E_ORIGIN });
  try {
    // The context's own requests share its cookies, so the session cookie lands in the browser.
    const signedIn = await context.request.post('/operator/browser-sessions', {
      headers: { Authorization: `Bearer ${requireOperatorToken()}` },
      data: CLOUD_E2E_PERSON,
    });
    if (!signedIn.ok()) {
      throw new Error(`The Worker's development sign-in answered ${signedIn.status()}: ${await signedIn.text()}`);
    }
    const page = await context.newPage();
    await openStudio(page, '/');
    await expect(page.getByRole('heading', { name: 'Project Library' })).toBeVisible();
    return await context.storageState();
  } finally {
    await context.close();
  }
}

