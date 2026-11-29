import { describe, expect, it } from 'vitest';
import { forwardStudioApiRequest } from './object-forwarding.js';

const account = { accountId: 'acct-focus', workosUserId: 'user_focus', email: 'focus@example.test' };
const mismatch = () => Response.json({ error: { code: 'CLOUD_PROJECT_OBJECT_MISMATCH', message: 'This Project object holds nave, not apse.' } }, { status: 500 });

/** An account whose Studio focus answers each name of `focus` in turn, and Project objects that answer as `answers` says. */
function focusEnv(focus: string[], answers: Record<string, () => Response>) {
  const reads: string[] = [];
  const ok = <T>(value: T) => ({ ok: true as const, value });
  const env = {
    RENKU_BUCKET: {},
    ACCOUNT_OBJECT: {
      getByName: () => ({
        focusedProjectName: async () => {
          const name = focus.shift() ?? null;
          reads.push(String(name));
          return ok(name);
        },
        resolveProject: async (projectName: string) => ok({ projectId: `id-${projectName}` }),
      }),
    },
    PROJECT_OBJECT: {
      getByName: (name: string) => ({ fetch: async () => answers[name.split('/id-')[1]!]!() }),
    },
  } as unknown as Env;
  return { env, reads };
}

function currentFocus(env: Env): Promise<Response> {
  return forwardStudioApiRequest({ request: new Request('https://renku-cloud.test/studio-api/studio/events/current'), env, account });
}

describe('Studio\'s current focus through the front door', () => {
  it('reads the focus again and sends the request once more when it moved to another Project on the way', async () => {
    const { env, reads } = focusEnv(['nave', 'apse'], { nave: mismatch, apse: () => Response.json({ project: { name: 'apse' } }) });
    const response = await currentFocus(env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ project: { name: 'apse' } });
    expect(reads).toEqual(['nave', 'apse']);
  });

  it('answers 409, never 500, when the focus keeps moving', async () => {
    const { env } = focusEnv(['nave', 'apse'], { nave: mismatch, apse: mismatch });
    const response = await currentFocus(env);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: 'CLOUD_STUDIO_FOCUS_CHANGED' } });
  });

  it('passes any other failure of the Project object through unchanged', async () => {
    const { env } = focusEnv(['nave'], { nave: () => Response.json({ error: { code: 'PROJECT_DATA020' } }, { status: 500 }) });
    expect((await currentFocus(env)).status).toBe(500);
  });
});
