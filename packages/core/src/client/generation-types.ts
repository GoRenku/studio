import type { MediaPurpose } from './media-attachments.js';
import type { ProviderMediaKind } from './provider-availability.js';

/**
 * A generation type is one group of generation defaults in Project Settings.
 * The generation type boundary is generating new media versus editing existing media;
 * operation variants such as image-to-video do not get their own generation types.
 */
export type GenerationType = 'image' | 'imageEdit' | 'video' | 'audio';

export const GENERATION_TYPES = [
  'image',
  'imageEdit',
  'video',
  'audio',
] as const satisfies readonly GenerationType[];

export const GENERATION_TYPE_LABELS: Record<GenerationType, string> = {
  image: 'Image Generation',
  imageEdit: 'Image Editing',
  video: 'Video Generation',
  audio: 'Audio Generation',
};

/**
 * The built-in provider of the agent host, usable without an API key. It is
 * the one provider id Studio names directly (ADR 0103).
 */
export const HOST_GENERATION_PROVIDER = {
  provider: 'codex',
  label: 'Codex (built-in)',
} as const;

/** The kind of media each generation type makes; a provider is offered for a type when it makes that kind. */
export const GENERATION_TYPE_MEDIA_KINDS: Record<GenerationType, ProviderMediaKind> = {
  image: 'image',
  imageEdit: 'image',
  video: 'video',
  audio: 'audio',
};

/** Kebab-case generation type names used by CLI flags. */
export const GENERATION_TYPE_SLUGS: Record<GenerationType, string> = {
  image: 'image',
  imageEdit: 'image-edit',
  video: 'video',
  audio: 'audio',
};

/**
 * `video.edit` stays in the video generation type until a Video Editing generation type exists.
 */
export const MEDIA_PURPOSE_GENERATION_TYPES: Record<MediaPurpose, GenerationType> = {
  'image.create': 'image',
  'image.edit': 'imageEdit',
  'video.edit': 'video',
  'project.cover': 'image',
  'shot-plan.video-generation': 'video',
  'shot-plan.video-first-frame': 'image',
  'shot-plan.video-last-frame': 'image',
  'shot-plan.video-storyboard': 'image',
  'shot-plan.video-reference': 'image',
  'lookbook.image': 'image',
  'lookbook.video-sheet': 'image',
  'lookbook.storyboard-sheet': 'image',
  'cast.casting-candidate': 'image',
  'cast.character-sheet': 'image',
  'cast.profile': 'image',
  'cast.voice-sample': 'audio',
  'shot-plan.dialogue-audio': 'audio',
  'location.sheet': 'image',
  'location.hero': 'image',
  'prop.sheet': 'image',
  'prop.hero': 'image',
  'scene.storyboard-sheet': 'image',
  'shot.image': 'image',
};

export function isGenerationType(value: string): value is GenerationType {
  return (GENERATION_TYPES as readonly string[]).includes(value);
}
