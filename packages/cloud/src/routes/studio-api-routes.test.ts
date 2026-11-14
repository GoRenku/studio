import { describe, expect, it } from 'vitest';
import { studioApiTarget } from './studio-api-routes.js';

describe('which object answers a Studio API request', () => {
  it('sends a Project\'s own routes to its ProjectObject', () => {
    for (const [method, path] of [
      ['GET', '/studio-api/projects/the-nave'],
      ['GET', '/studio-api/projects/the-nave/asset-files/asset_1'],
      ['PATCH', '/studio-api/projects/the-nave/information'],
      ['POST', '/studio-api/projects/the-nave/supporting-files'],
      ['DELETE', '/studio-api/projects/the-nave/supporting-files/asset_1'],
      ['GET', '/studio-api/projects/the-nave/screenplay/scenes/scene_1/beats'],
    ]) {
      expect(studioApiTarget(method!, path!), `${method} ${path}`).toEqual({ kind: 'project', projectName: 'the-nave' });
    }
    expect(studioApiTarget('GET', '/studio-api/projects/the%20nave')).toEqual({ kind: 'project', projectName: 'the nave' });
  });

  it('creates and deletes Projects through the AccountObject', () => {
    expect(studioApiTarget('POST', '/studio-api/projects')).toEqual({ kind: 'projectCreation' });
    expect(studioApiTarget('DELETE', '/studio-api/projects/the-nave')).toEqual({ kind: 'projectDeletion', projectName: 'the-nave' });
  });

  it('sends account routes whose Core code opens a named Project to that Project', () => {
    expect(studioApiTarget('POST', '/studio-api/star-note')).toEqual({ kind: 'projectNamedInBody' });
    expect(studioApiTarget('POST', '/studio-api/studio/events/focus-requests/validate')).toEqual({ kind: 'projectNamedInBody' });
  });

  it('answers every other Studio route in the AccountObject', () => {
    for (const [method, path] of [
      ['GET', '/studio-api/projects'],
      ['GET', '/studio-api/health'],
      ['GET', '/studio-api/bootstrap'],
      ['GET', '/studio-api/setup'],
      ['POST', '/studio-api/setup'],
      ['GET', '/studio-api/sample-film'],
      ['GET', '/studio-api/provider-availability'],
      ['GET', '/studio-api/provider-credentials'],
      ['GET', '/studio-api/telemetry'],
      ['GET', '/studio-api/default-models'],
      ['GET', '/studio-api/studio/events'],
      ['GET', '/studio-api/studio/events/current'],
      ['POST', '/studio-api/studio/events/browser-sessions/active'],
      ['GET', '/studio-api/studio/events/generation-previews/waiting'],
      ['GET', '/studio-api/studio/update'],
      ['POST', '/studio-api/studio/shutdown'],
      ['GET', '/studio-api/star-note'],
      ['GET', '/studio-api'],
    ]) {
      expect(studioApiTarget(method!, path!), `${method} ${path}`).toEqual({ kind: 'account' });
    }
  });
});
