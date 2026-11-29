import { describe, expect, it } from 'vitest';
import {
  STUDIO_CONNECTION_CLOSE_CODES,
  STUDIO_CONNECTION_MAX_MESSAGE_BYTES,
  STUDIO_CONNECTION_MAX_MESSAGES_PER_MINUTE,
} from '../../client/index.js';
import type { StudioBrowserSession } from './browser-sessions.js';
import {
  handleStudioConnectionClose,
  handleStudioConnectionMessage,
  initialStudioConnectionState,
  type StudioConnectionHost,
  type StudioConnectionState,
} from './connection-handler.js';
import { parseStudioConnectionClientMessage, type StudioConnectionServerMessage } from './connection-protocol.js';
import type { AppendStudioEventInput, StudioEvent, StudioEventReadResult } from './events.js';
import type { StudioCoordinationService } from './service.js';

const now = new Date('2026-11-17T09:00:00.000Z');
const urbanBasilica = { name: 'urban-basilica', id: 'project_urban', storageRoot: '/projects' };
const storyArc = { screen: 'movieStudio', selection: { type: 'storyArc' } } as const;

class HostDouble implements StudioConnectionHost {
  readonly browserSessionId = 'studio_browser_one';
  state: StudioConnectionState = initialStudioConnectionState(now);
  presence: StudioBrowserSession | null = null;
  readonly sent: StudioConnectionServerMessage[] = [];
  closedWith: { code: number; reason: string } | null = null;
  otherOpen = false;

  readState() { return this.state; }
  writeState(state: StudioConnectionState) { this.state = state; }
  send(message: StudioConnectionServerMessage) { this.sent.push(message); }
  close(code: number, reason: string) { this.closedWith = { code, reason }; }
  async readPresence() { return this.presence; }
  async savePresence(session: StudioBrowserSession) { this.presence = session; }
  hasOtherOpenConnection() { return this.otherOpen; }
}

function coordinationDouble(read: StudioEventReadResult = { events: [], nextCursor: '42', warnings: [], resetCursor: false }) {
  const appended: AppendStudioEventInput[] = [];
  const reads: (string | undefined)[] = [];
  const coordination = {
    readStudioEvents: async (input: { after?: string } = {}) => {
      reads.push(input.after);
      return read;
    },
    appendStudioEvent: async (input: AppendStudioEventInput) => {
      appended.push(input);
      return input as unknown as StudioEvent;
    },
  } as unknown as StudioCoordinationService;
  return { coordination, appended, reads };
}

async function send(host: HostDouble, coordination: StudioCoordinationService, message: unknown, at = now) {
  await handleStudioConnectionMessage({ host, coordination, message: typeof message === 'string' ? message : JSON.stringify(message), now: at });
}

const open = (overrides: Record<string, unknown> = {}) => ({
  type: 'studio.connection.open',
  after: '7',
  engaged: false,
  presence: { projectRef: urbanBasilica, focus: storyArc, engagement: 'visible' },
  ...overrides,
});

describe('Studio connection handling', () => {
  it('opens with a catch-up from the tab cursor and records the tab as open', async () => {
    const host = new HostDouble();
    const { coordination, reads } = coordinationDouble();

    await send(host, coordination, open());

    expect(reads).toEqual(['7']);
    expect(host.sent).toEqual([{ type: 'studio.connection.events', events: [], nextCursor: '42', warnings: [], resetCursor: false }]);
    expect(host.state.opened).toBe(true);
    expect(host.presence).toMatchObject({ browserSessionId: 'studio_browser_one', connection: 'open', engagedAt: null, engagement: 'visible', projectRef: urbanBasilica });
  });

  it('starts a tab without a cursor from the end of the log, without its history', async () => {
    const host = new HostDouble();
    const history = { events: [{ id: 'old' } as StudioEvent], nextCursor: '99', warnings: [], resetCursor: false };
    const { coordination } = coordinationDouble(history);

    await send(host, coordination, open({ after: undefined }));

    expect(host.sent).toEqual([{ type: 'studio.connection.events', events: [], nextCursor: '99', warnings: [], resetCursor: true }]);
  });

  it('keeps when the tab was last used across a reconnect, and moves it only when the tab says it was used', async () => {
    const host = new HostDouble();
    const { coordination } = coordinationDouble();
    host.presence = { browserSessionId: 'studio_browser_one', projectRef: urbanBasilica, focus: storyArc, engagement: 'focused', engagedAt: '2026-11-17T08:00:00.000Z', lastActivityAt: '2026-11-17T08:30:00.000Z', connection: 'lost', closedAt: '2026-11-17T08:59:00.000Z' };

    await send(host, coordination, open({ engaged: false }));
    expect(host.presence).toMatchObject({ connection: 'open', closedAt: null, engagedAt: '2026-11-17T08:00:00.000Z' });

    await send(host, coordination, { type: 'studio.connection.presence', engaged: true, presence: { focus: { screen: 'projectLibrary' }, engagement: 'focused' } });
    expect(host.presence).toMatchObject({ engagedAt: now.toISOString(), focus: { screen: 'projectLibrary' } });
  });

  it('records an applied focus request as an event', async () => {
    const host = new HostDouble();
    const { coordination, appended } = coordinationDouble();
    await send(host, coordination, open());

    await send(host, coordination, { type: 'studio.connection.presence', engaged: true, presence: { projectRef: urbanBasilica, focus: storyArc, engagement: 'focused' }, appliedRequestId: 'studio_event_request' });

    expect(appended).toEqual([{
      type: 'studio.focusRequestApplied',
      requestEventId: 'studio_event_request',
      browserSessionId: 'studio_browser_one',
      projectRef: urbanBasilica,
      focus: storyArc,
      source: { kind: 'studio', browserSessionId: 'studio_browser_one' },
    }]);
  });

  it('ends a tab that says goodbye at once, and keeps a lost one live through the grace window', async () => {
    const goodbye = new HostDouble();
    const { coordination } = coordinationDouble();
    await send(goodbye, coordination, open());
    await send(goodbye, coordination, { type: 'studio.connection.close' });
    expect(goodbye.presence).toMatchObject({ connection: 'ended', closedAt: now.toISOString() });
    expect(goodbye.closedWith?.code).toBe(STUDIO_CONNECTION_CLOSE_CODES.normal);

    const lost = new HostDouble();
    await send(lost, coordination, open());
    await handleStudioConnectionClose({ host: lost, now });
    expect(lost.presence).toMatchObject({ connection: 'lost', closedAt: now.toISOString() });
  });

  it('leaves a duplicated tab open when one of its two connections goes away', async () => {
    const host = new HostDouble();
    const { coordination } = coordinationDouble();
    await send(host, coordination, open());
    host.otherOpen = true;

    await handleStudioConnectionClose({ host, now });

    expect(host.presence?.connection).toBe('open');
  });

  it('closes a connection that breaks the protocol or the limits, with 1008', async () => {
    const { coordination } = coordinationDouble();
    const cases: [string, unknown][] = [
      ['binary', new ArrayBuffer(4)],
      ['too large', JSON.stringify({ ...open(), padding: 'x'.repeat(STUDIO_CONNECTION_MAX_MESSAGE_BYTES) })],
      ['not JSON', '{'],
      ['unknown type', { type: 'studio.connection.dance' }],
      ['presence before open', { type: 'studio.connection.presence', engaged: false, presence: { focus: storyArc, engagement: 'visible' } }],
    ];
    for (const [name, message] of cases) {
      const host = new HostDouble();
      await handleStudioConnectionMessage({ host, coordination, message: message instanceof ArrayBuffer ? message : typeof message === 'string' ? message : JSON.stringify(message), now });
      expect(host.closedWith?.code, name).toBe(STUDIO_CONNECTION_CLOSE_CODES.policyViolation);
      expect(new TextEncoder().encode(host.closedWith?.reason).length, name).toBeLessThanOrEqual(123);
    }
  });

  it('refuses a second open on the same connection', async () => {
    const host = new HostDouble();
    const { coordination } = coordinationDouble();
    await send(host, coordination, open());
    await send(host, coordination, open());
    expect(host.closedWith?.reason).toMatch(/STUDIO_CONNECTION003/);
  });

  it(`closes a connection after ${STUDIO_CONNECTION_MAX_MESSAGES_PER_MINUTE} messages in a minute, and counts afresh the next minute`, async () => {
    const { coordination } = coordinationDouble();
    const host = new HostDouble();
    await send(host, coordination, open());
    const report = { type: 'studio.connection.presence', engaged: false, presence: { focus: storyArc, engagement: 'visible' } };
    for (let index = 1; index < STUDIO_CONNECTION_MAX_MESSAGES_PER_MINUTE; index += 1) {
      await send(host, coordination, report, new Date(now.getTime() + 30_000));
    }
    expect(host.closedWith).toBeNull();
    await send(host, coordination, report, new Date(now.getTime() + 61_000));
    expect(host.closedWith).toBeNull();
    for (let index = 1; index <= STUDIO_CONNECTION_MAX_MESSAGES_PER_MINUTE; index += 1) {
      await send(host, coordination, report, new Date(now.getTime() + 62_000));
    }
    expect(host.closedWith?.code).toBe(STUDIO_CONNECTION_CLOSE_CODES.policyViolation);
  });

  it('names every issue of a malformed message', () => {
    expect(() => parseStudioConnectionClientMessage(JSON.stringify({ type: 'studio.connection.open', engaged: 'yes', presence: { engagement: 'staring', focus: { screen: 'nowhere' } } })))
      .toThrow(expect.objectContaining({
        code: 'STUDIO_CONNECTION001',
        issues: expect.arrayContaining([
          expect.objectContaining({ location: expect.objectContaining({ path: ['engaged'] }) }),
          expect.objectContaining({ location: expect.objectContaining({ path: ['presence', 'engagement'] }) }),
        ]),
      }));
  });
});
