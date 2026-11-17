import { describe, expect, it } from 'vitest';
import type { StudioBrowserEngagement } from '../../client/index.js';
import { findLiveMovieStudioFocus, type StudioBrowserSession } from './browser-sessions.js';
import {
  handleStudioConnectionClose,
  handleStudioConnectionMessage,
  initialStudioConnectionState,
  type StudioConnectionHost,
  type StudioConnectionState,
} from './connection-handler.js';
import type { StudioConnectionClientMessage, StudioConnectionServerMessage } from './connection-protocol.js';
import type { AppendStudioEventInput, StudioEvent, StudioProjectRef } from './events.js';
import type { StudioCoordinationService } from './service.js';

const urbanBasilica: StudioProjectRef = { name: 'urban-basilica', id: 'project_urban', storageRoot: '/projects' };
const harborFilm: StudioProjectRef = { name: 'harbor-film', id: 'project_harbor', storageRoot: '/projects' };

type Tab = 'A' | 'B';

/** What the person does, and what happens to the tabs' connections, in the order it happens. */
type ScenarioStep =
  | { open: Tab; project: StudioProjectRef; focused: boolean }
  | { switchTo: Tab }
  | { leaveBrowser: true }
  | { wait: number }
  | { networkDrop: Tab; seconds: number }
  | { reconnectAll: Tab[] }
  | { close: Tab }
  | { reloadInBackground: Tab }
  | { focusRequest: StudioProjectRef }
  | { expect: StudioProjectRef | null };

interface Scenario {
  name: string;
  steps: ScenarioStep[];
}

/**
 * Which tab is current as a person uses Studio, written first against the
 * event replay that came before tab presence (plan 0264) and kept as the
 * rule's behaviour. Closing a tab and a background reload answer differently
 * from that replay on purpose: a closed tab no longer stays current for two
 * minutes, and a tab loading in the background no longer claims current.
 */
const scenarios: Scenario[] = [
  {
    name: 'two tabs in one window: the tab switched to is current',
    steps: [
      { open: 'A', project: urbanBasilica, focused: true },
      { wait: 60 },
      { open: 'B', project: harborFilm, focused: true },
      { switchTo: 'A' },
      { wait: 30 },
      { switchTo: 'B' },
      { expect: harborFilm },
    ],
  },
  {
    name: 'the tab used last stays current after the person moves to another app',
    steps: [
      { open: 'A', project: urbanBasilica, focused: true },
      { open: 'B', project: harborFilm, focused: true },
      { switchTo: 'A' },
      { leaveBrowser: true },
      { wait: 600 },
      { expect: urbanBasilica },
    ],
  },
  {
    name: 'reconnecting after a deploy, B first, does not move current',
    steps: [
      { open: 'B', project: harborFilm, focused: true },
      { open: 'A', project: urbanBasilica, focused: true },
      { leaveBrowser: true },
      { wait: 120 },
      { reconnectAll: ['B', 'A'] },
      { wait: 30 },
      { expect: urbanBasilica },
    ],
  },
  {
    name: 'a 40-second network drop on the current tab does not move current',
    steps: [
      { open: 'B', project: harborFilm, focused: true },
      { open: 'A', project: urbanBasilica, focused: true },
      { leaveBrowser: true },
      { networkDrop: 'A', seconds: 40 },
      { expect: urbanBasilica },
      { reconnectAll: ['A'] },
      { wait: 30 },
      { expect: urbanBasilica },
    ],
  },
  {
    name: 'a 3-minute network drop hands current to the other tab after 2 minutes, and back on reconnect',
    steps: [
      { open: 'B', project: harborFilm, focused: true },
      { open: 'A', project: urbanBasilica, focused: true },
      { leaveBrowser: true },
      { networkDrop: 'A', seconds: 180 },
      { expect: harborFilm },
      { reconnectAll: ['A'] },
      { wait: 60 },
      { expect: urbanBasilica },
    ],
  },
  {
    name: 'closing the current tab hands current to the other tab',
    steps: [
      { open: 'B', project: harborFilm, focused: true },
      { open: 'A', project: urbanBasilica, focused: true },
      { close: 'A' },
      { wait: 30 },
      { expect: harborFilm },
      { wait: 120 },
      { expect: harborFilm },
    ],
  },
  {
    name: 'a tab reloading in the background does not become current',
    steps: [
      { open: 'A', project: urbanBasilica, focused: true },
      { open: 'B', project: harborFilm, focused: true },
      { switchTo: 'A' },
      { reloadInBackground: 'B' },
      { wait: 30 },
      { expect: urbanBasilica },
    ],
  },
  {
    name: 'an agent focus request moves every tab, so its Project is current',
    steps: [
      { open: 'A', project: urbanBasilica, focused: true },
      { open: 'B', project: urbanBasilica, focused: true },
      { switchTo: 'A' },
      { focusRequest: harborFilm },
      { expect: harborFilm },
    ],
  },
];

/** The coordination service as far as connections use it: an event log that is empty and records appends. */
function coordinationDouble(appended: StudioEvent[]): StudioCoordinationService {
  return {
    readStudioEvents: async () => ({ events: [], nextCursor: '0', warnings: [], resetCursor: false }),
    appendStudioEvent: async (input: AppendStudioEventInput) => {
      const event = { ...input, id: `studio_event_${appended.length + 1}`, version: '0.1.0', createdAt: new Date().toISOString() } as StudioEvent;
      appended.push(event);
      return event;
    },
  } as unknown as StudioCoordinationService;
}

/** One WebSocket of a tab, held by a server that stores presence in memory. */
class ConnectionDouble implements StudioConnectionHost {
  closed = false;
  readonly sent: StudioConnectionServerMessage[] = [];
  #state: StudioConnectionState;

  constructor(
    readonly browserSessionId: string,
    private readonly server: ServerDouble,
    now: Date
  ) {
    this.#state = initialStudioConnectionState(now);
  }

  readState(): StudioConnectionState { return this.#state; }
  writeState(state: StudioConnectionState): void { this.#state = state; }
  send(message: StudioConnectionServerMessage): void { this.sent.push(message); }
  close(): void { this.closed = true; }
  async readPresence(): Promise<StudioBrowserSession | null> { return this.server.presence.get(this.browserSessionId) ?? null; }
  async savePresence(session: StudioBrowserSession): Promise<void> { this.server.presence.set(session.browserSessionId, session); }
  hasOtherOpenConnection(): boolean {
    return this.server.connections.some((other) => other !== this && !other.closed && other.browserSessionId === this.browserSessionId);
  }
}

class ServerDouble {
  readonly presence = new Map<string, StudioBrowserSession>();
  readonly connections: ConnectionDouble[] = [];
  readonly coordination = coordinationDouble([]);
}

/**
 * Plays a scenario the way Studio tabs report it over their connections: a
 * page load opens a connection that counts as engagement only in a focused
 * window, a reconnect never does, and a tab reports when it gains or loses
 * focus, is hidden, applies a focus request or says goodbye.
 */
class TabsOverConnections {
  readonly server = new ServerDouble();
  now = Date.parse('2026-11-17T09:00:00.000Z');
  readonly #tabs = new Map<Tab, { project: StudioProjectRef; engagement: StudioBrowserEngagement; connection: ConnectionDouble | null }>();

  async run(step: ScenarioStep): Promise<void> {
    // A person's actions are at least a second apart.
    if (!('wait' in step) && !('networkDrop' in step)) {
      this.now += 1_000;
    }
    if ('open' in step) {
      for (const [, other] of this.#tabs) {
        if (step.focused && other.engagement === 'focused') {
          await this.#report(other, 'hidden', false);
        }
      }
      this.#tabs.set(step.open, { project: step.project, engagement: step.focused ? 'focused' : 'hidden', connection: null });
      await this.#connect(step.open, step.focused);
    } else if ('switchTo' in step) {
      for (const [tab, state] of this.#tabs) {
        if (tab !== step.switchTo) {
          await this.#report(state, 'hidden', false);
        }
      }
      await this.#report(this.#tab(step.switchTo), 'focused', true);
    } else if ('leaveBrowser' in step) {
      for (const [, state] of this.#tabs) {
        if (state.engagement === 'focused') {
          await this.#report(state, 'visible', false);
        }
      }
    } else if ('wait' in step) {
      this.now += step.wait * 1_000;
    } else if ('networkDrop' in step) {
      await this.#lose(this.#tab(step.networkDrop));
      this.now += step.seconds * 1_000;
    } else if ('reconnectAll' in step) {
      for (const tab of step.reconnectAll) {
        await this.#lose(this.#tab(tab));
        await this.#connect(tab, false);
      }
    } else if ('close' in step) {
      await this.#goodbye(this.#tab(step.close));
      this.#tabs.delete(step.close);
    } else if ('reloadInBackground' in step) {
      const state = this.#tab(step.reloadInBackground);
      await this.#goodbye(state);
      state.engagement = 'hidden';
      await this.#connect(step.reloadInBackground, false);
    } else if ('focusRequest' in step) {
      for (const [, state] of this.#tabs) {
        state.project = step.focusRequest;
        await this.#send(state, { type: 'studio.connection.presence', engaged: true, presence: this.#presence(state), appliedRequestId: 'studio_event_request' });
      }
    }
  }

  current(): StudioProjectRef | null {
    return findLiveMovieStudioFocus([...this.server.presence.values()], new Date(this.now))?.projectRef ?? null;
  }

  #tab(tab: Tab) {
    const state = this.#tabs.get(tab);
    if (!state) {
      throw new Error(`Tab ${tab} is not open.`);
    }
    return state;
  }

  #presence(state: { project: StudioProjectRef; engagement: StudioBrowserEngagement }) {
    return { projectRef: state.project, focus: { screen: 'movieStudio' as const, selection: { type: 'storyArc' as const } }, engagement: state.engagement };
  }

  async #connect(tab: Tab, engaged: boolean): Promise<void> {
    const state = this.#tab(tab);
    const connection = new ConnectionDouble(`studio_browser_${tab}`, this.server, new Date(this.now));
    this.server.connections.push(connection);
    state.connection = connection;
    await this.#send(state, { type: 'studio.connection.open', after: '0', engaged, presence: this.#presence(state) });
  }

  async #report(state: { project: StudioProjectRef; engagement: StudioBrowserEngagement; connection: ConnectionDouble | null }, engagement: StudioBrowserEngagement, engaged: boolean): Promise<void> {
    state.engagement = engagement;
    await this.#send(state, { type: 'studio.connection.presence', engaged, presence: this.#presence(state) });
  }

  async #lose(state: { connection: ConnectionDouble | null }): Promise<void> {
    if (!state.connection || state.connection.closed) {
      return;
    }
    state.connection.closed = true;
    await handleStudioConnectionClose({ host: state.connection, now: new Date(this.now) });
  }

  async #goodbye(state: { project: StudioProjectRef; engagement: StudioBrowserEngagement; connection: ConnectionDouble | null }): Promise<void> {
    await this.#send(state, { type: 'studio.connection.close' });
    await this.#lose(state);
  }

  async #send(state: { connection: ConnectionDouble | null }, message: StudioConnectionClientMessage): Promise<void> {
    if (!state.connection || state.connection.closed) {
      return;
    }
    await handleStudioConnectionMessage({
      host: state.connection,
      coordination: this.server.coordination,
      message: JSON.stringify(message),
      now: new Date(this.now),
    });
  }
}

describe('which Studio tab is current', () => {
  for (const scenario of scenarios) {
    it(scenario.name, async () => {
      const tabs = new TabsOverConnections();
      for (const step of scenario.steps) {
        if ('expect' in step) {
          expect(tabs.current()).toEqual(step.expect);
        } else {
          await tabs.run(step);
        }
      }
    });
  }
});
