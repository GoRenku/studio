import { expect, type Locator, type Page } from '@playwright/test';
import { CLOUD_E2E_ORIGIN, type CloudE2eAccount } from './cloud-e2e-environment';
import { openStudio } from './cloud-studio-pages';

/** Email, password and consent, with room for AuthKit to show a step again. */
const AUTHKIT_STEP_LIMIT = 6;
const AUTHKIT_STEP_TIMEOUT_MS = 60_000;

/**
 * Signs the browser in to Renku Cloud through the real AuthKit page, then
 * waits for Studio's Project Library, which also wakes the test user's sandbox.
 */
export async function signInToRenkuCloud(page: Page, account: CloudE2eAccount): Promise<void> {
  await page.goto('/cloud/sign-in');
  await completeAuthKitSignIn(page, account, (url) => url.origin === CLOUD_E2E_ORIGIN && url.pathname !== '/cloud/sign-in');
  const problem = page.getByRole('heading', { name: 'Renku Cloud sign-in' });
  if (await problem.isVisible()) {
    throw new Error(`Renku Cloud refused the sign-in: ${await page.locator('main').innerText()}`);
  }
  await openStudio(page, '/');
  await expect(page.getByRole('heading', { name: 'Project Library' })).toBeVisible();
}

/**
 * Works through AuthKit's hosted pages until the browser reaches `finished`:
 * the email step, the password step and, for an AI app, the consent screen.
 * AuthKit skips the steps a browser that is already signed in to it does
 * not need. Each step is submitted with Enter, as a person submits a form.
 */
export async function completeAuthKitSignIn(page: Page, account: CloudE2eAccount, finished: (url: URL) => boolean): Promise<void> {
  const email = page.locator('input[type="email"], input[name="email"]');
  const password = page.locator('input[type="password"]');
  const consent = page.getByRole('button', { name: /^(allow|accept|approve|authorize)/i });
  const isFinished = () => finished(new URL(page.url()));
  for (let step = 0; step < AUTHKIT_STEP_LIMIT; step += 1) {
    await Promise.race([
      page.waitForURL(finished, { timeout: AUTHKIT_STEP_TIMEOUT_MS }).catch(() => undefined),
      email.or(password).or(consent).first().waitFor({ state: 'visible', timeout: AUTHKIT_STEP_TIMEOUT_MS }).catch(() => undefined),
    ]);
    if (isFinished()) {
      return;
    }
    if (await password.isVisible()) {
      if ((await email.isVisible()) && (await email.isEditable())) {
        await email.fill(account.email);
      }
      await password.fill(account.password);
      await password.press('Enter');
      await untilNextStep(page, { gone: password }, finished);
    } else if (await email.isVisible()) {
      await email.fill(account.email);
      await email.press('Enter');
      await untilNextStep(page, { gone: email, shown: password }, finished);
    } else if (await consent.first().isVisible()) {
      await consent.first().click();
      await untilNextStep(page, { gone: consent.first() }, finished);
    }
  }
  if (!isFinished()) {
    throw new Error(`AuthKit sign-in did not finish; the browser is at ${new URL(page.url()).origin}${new URL(page.url()).pathname}.`);
  }
}

/**
 * Waits until a submitted step has gone, the next step shows, or the browser
 * has finished, so a step is never submitted twice. AuthKit may keep showing
 * the email on the password step.
 */
async function untilNextStep(page: Page, step: { gone: Locator; shown?: Locator }, finished: (url: URL) => boolean): Promise<void> {
  await Promise.race([
    step.gone.waitFor({ state: 'hidden', timeout: AUTHKIT_STEP_TIMEOUT_MS }).catch(() => undefined),
    ...(step.shown ? [step.shown.waitFor({ state: 'visible', timeout: AUTHKIT_STEP_TIMEOUT_MS }).catch(() => undefined)] : []),
    page.waitForURL(finished, { timeout: AUTHKIT_STEP_TIMEOUT_MS }).catch(() => undefined),
  ]);
}
