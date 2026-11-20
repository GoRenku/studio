import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The Worker's port in Wrangler's local runtime; never Studio's own development port. */
export const CLOUD_E2E_PORT = Number(process.env.RENKU_CLOUD_E2E_PORT ?? '8797');

/** The local Worker the suite starts; signed links, the recorder link and `studio current` point here too. */
export const CLOUD_E2E_ORIGIN = `http://127.0.0.1:${CLOUD_E2E_PORT}`;

/** The fictional person the suite signs in as, through the Worker's development sign-in. */
export const CLOUD_E2E_PERSON = { workosUserId: 'user_cloud_e2e', email: 'director@example.test' };

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');

/** Where this run's local Durable Objects, R2 and fictional secrets live, outside the repository. */
export function cloudE2eStateFolder(): string {
  return path.join(os.tmpdir(), `renku-cloud-e2e-${CLOUD_E2E_PORT}`);
}

/**
 * What the suite needs that this computer may not have, or null when it has
 * everything: the Worker bundles the Skills committed in the studio-skills
 * repository, which is RENKU_SKILLS_REPOSITORY or ../studio-skills beside
 * this repository. Every case is skipped without it.
 */
export function readMissingCloudE2eRequirement(): string | null {
  const skillsRepository = cloudE2eSkillsRepository();
  if (fs.existsSync(path.join(skillsRepository, 'skills'))) return null;
  return `Renku Cloud end-to-end cases run the Worker, which bundles the Skills of the studio-skills repository, and none was found at ${skillsRepository}. Set RENKU_SKILLS_REPOSITORY to its folder to run them; every case is skipped without it.`;
}

/** The studio-skills repository whose committed Skills the Worker bundles. */
export function cloudE2eSkillsRepository(): string {
  return process.env.RENKU_SKILLS_REPOSITORY ?? path.resolve(repositoryRoot, '..', 'studio-skills');
}

/** The operator token of this run, which the configuration made and gave the Worker. */
export function requireOperatorToken(): string {
  const token = process.env.RENKU_CLOUD_E2E_OPERATOR_TOKEN;
  if (!token) {
    throw new Error('RENKU_CLOUD_E2E_OPERATOR_TOKEN is not set: run the suite with pnpm test:e2e:cloud, whose configuration starts the Worker with it.');
  }
  return token;
}
