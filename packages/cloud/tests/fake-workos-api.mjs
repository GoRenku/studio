// A stand-in for the WorkOS API on 127.0.0.1, for tests that run the front door without WorkOS.
// It answers only the organization membership lookup the front door's membership check makes;
// every other path is 404. The Worker reaches it through its WORKOS_API_ORIGIN.
//
// As a module: `startFakeWorkosApi({ apiKey, organizationId, members })`.
// From the command line (Playwright's webServer):
//   node tests/fake-workos-api.mjs --port 8798 --api-key K --organization-id org_X --member user_Y
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const MEMBERSHIPS_PATH = '/user_management/organization_memberships';

/**
 * Starts the fake on a free port, or on `port`. `members` are WorkOS user ids with an active
 * membership in `organizationId`. Answers `{ origin, setMembership(userId, status), failWith(status), close }`:
 * `setMembership` adds or changes a membership (`'active'`, `'inactive'` or `'pending'`), and
 * `failWith` makes every lookup answer that HTTP status until it is called with null.
 * `keepProcessAlive: false` lets a test process exit while the fake is still listening.
 */
export async function startFakeWorkosApi({ apiKey, organizationId, members = [], port = 0, keepProcessAlive = true }) {
  const memberships = new Map(members.map((userId) => [userId, 'active']));
  let failureStatus = null;
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (request.method !== 'GET' || url.pathname !== MEMBERSHIPS_PATH) return send(response, 404, { message: 'Not found' });
    if (request.headers.authorization !== `Bearer ${apiKey}`) return send(response, 401, { message: 'Unauthorized' });
    if (failureStatus !== null) return send(response, failureStatus, { message: 'Failing on purpose' });
    const userId = url.searchParams.get('user_id');
    const status = userId === null ? undefined : memberships.get(userId);
    const data = status !== undefined && url.searchParams.get('organization_id') === organizationId
      ? [{ object: 'organization_membership', id: `om_${userId}`, user_id: userId, organization_id: organizationId, status }]
      : [];
    return send(response, 200, { object: 'list', data, list_metadata: { before: null, after: null } });
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  if (!keepProcessAlive) server.unref();
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    setMembership(userId, status) {
      memberships.set(userId, status);
    },
    failWith(status) {
      failureStatus = status;
    },
    close: () => new Promise((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}

function send(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values } = parseArgs({
    options: {
      port: { type: 'string' },
      'api-key': { type: 'string' },
      'organization-id': { type: 'string' },
      member: { type: 'string', multiple: true },
    },
  });
  if (!values.port || !values['api-key'] || !values['organization-id']) {
    console.error('FAKE_WORKOS_API_ARGUMENTS_MISSING Pass --port, --api-key and --organization-id.');
    process.exit(1);
  }
  const fake = await startFakeWorkosApi({ apiKey: values['api-key'], organizationId: values['organization-id'], members: values.member ?? [], port: Number(values.port) });
  console.log(`Fake WorkOS API listening at ${fake.origin}`);
}
