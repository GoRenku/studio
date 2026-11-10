import { Box, ListVideo, Shapes } from 'lucide-react';
import type { AgentRequestChoice } from '@/ui/agent-request';
import {
  sceneBeatsThenBlenderPrevisRequest,
  sceneBeatsThenShotsRequest,
  sceneBeatsThenStagedPrevisRequest,
  sceneBlenderPrevisRequest,
  sceneShotsRequest,
  sceneStagedPrevisRequest,
} from '../agent-request-copy';

/** The ways to start a Shot Plan for a Scene; without Beats, each request asks for them first. */
export function shotPlanStartChoices(sceneHeading: string, hasBeats: boolean): AgentRequestChoice[] {
  return [
    {
      icon: ListVideo,
      title: 'Shot list',
      description: 'Your agent writes each shot and describes its camera move.',
      request: hasBeats
        ? sceneShotsRequest(sceneHeading)
        : sceneBeatsThenShotsRequest(sceneHeading),
    },
    {
      icon: Box,
      title: 'Previs in Studio',
      description:
        'Your agent stages the scene in 3D here. You can adjust it yourself in the Staging tab.',
      request: hasBeats
        ? sceneStagedPrevisRequest(sceneHeading)
        : sceneBeatsThenStagedPrevisRequest(sceneHeading),
    },
    {
      icon: Shapes,
      title: 'Previs in Blender',
      description:
        'Your agent blocks and renders the scene in Blender. Needs Blender on this computer.',
      request: hasBeats
        ? sceneBlenderPrevisRequest(sceneHeading)
        : sceneBeatsThenBlenderPrevisRequest(sceneHeading),
    },
  ];
}
