import { createHash } from 'node:crypto';

/**
 * One Final Draft Scene: its production number, heading, one action line and
 * one line of dialogue. A Scene takes durable media, such as a recorded
 * staging, only once it has a production number.
 */
export interface FinalDraftScene {
  number: string;
  heading: string;
  action: string;
  character: string;
  line: string;
}

export const ROOM_SCENE: FinalDraftScene = { number: '1', heading: 'INT. ROOM - DAY', action: 'Mara waits by the window.', character: 'MARA', line: 'Wait.' };
export const GARDEN_SCENE: FinalDraftScene = { number: '2', heading: 'EXT. GARDEN - DUSK', action: 'The gate stands open.', character: 'BEN', line: 'Come in.' };
export const TOWER_SCENE: FinalDraftScene = { number: '3', heading: 'INT. TOWER - NIGHT', action: 'The lamp turns over the water.', character: 'MARA', line: 'Keep going.' };

/** A Final Draft screenplay holding these Scenes, as Final Draft writes one. */
export function finalDraftScreenplay(scenes: readonly FinalDraftScene[]): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="no" ?>',
    '<FinalDraft DocumentType="Script" Template="No" Version="3">',
    '  <Content>',
    ...scenes.map(finalDraftSceneParagraphs),
    '  </Content>',
    '</FinalDraft>',
    '',
  ].join('\n');
}

/** Adds a Scene at the end of a screenplay, as the person does in Final Draft. */
export function appendFinalDraftScene(screenplay: string, scene: FinalDraftScene): string {
  return screenplay.replace('  </Content>', `${finalDraftSceneParagraphs(scene)}\n  </Content>`);
}

function finalDraftSceneParagraphs(scene: FinalDraftScene): string {
  return [
    `    <Paragraph Type="Scene Heading" Number="${scene.number}"><Text>${scene.heading}</Text></Paragraph>`,
    `    <Paragraph Type="Action"><Text>${scene.action}</Text></Paragraph>`,
    `    <Paragraph Type="Character"><Text>${scene.character}</Text></Paragraph>`,
    `    <Paragraph Type="Dialogue"><Text>${scene.line}</Text></Paragraph>`,
  ].join('\n');
}

/** A one-pixel PNG, as a small still made on the AI app's computer. */
export function stillPng(): Buffer {
  return Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=', 'base64');
}

/** A generation review document for the fictional `acme` provider, with the paths of its receipt and jobs documents. */
export interface GenerationReviewFile {
  path: string;
  receiptPath: string;
  jobsPath: string;
  prompt: string;
  text: string;
  sha256: string;
}

const REVIEWS = 'tmp/operations/media-generation';

export function generationReview(name: string, prompt: string): GenerationReviewFile {
  const text = `${JSON.stringify({ provider: 'acme', model: 'image-basic', mediaKind: 'image', prompt, request: { prompt } }, null, 2)}\n`;
  return {
    path: `${REVIEWS}/${name}.json`,
    receiptPath: `${REVIEWS}/${name}-receipt.json`,
    jobsPath: `${REVIEWS}/${name}-jobs.json`,
    prompt,
    text,
    sha256: createHash('sha256').update(text).digest('hex'),
  };
}

/** The generationJobs document that records one provider job for a review. */
export function generationJobsDocument(review: GenerationReviewFile, providerJobId: string): string {
  return JSON.stringify({ jobs: [{ review: review.path, expectedRequestSha256: review.sha256, providerJobId }] });
}

/** A two-second staging with one fixed camera on an empty stage: the smallest a recording needs. */
export function previsStaging(): Record<string, unknown> {
  return {
    frameRate: { numerator: 24, denominator: 1 },
    frameCount: 48,
    output: { width: 640, height: 360 },
    locationId: null,
    cast: [],
    extras: [],
    props: [],
    dressing: [],
    cameras: [{ key: 'wide', label: 'Wide', lens: 32, placement: { kind: 'fixed', position: [0, 2, 6], aim: [0, 1, 0] }, marks: [] }],
    cuts: [{ id: 'open', frame: 0, camera: 'wide' }],
    dialogue: [],
    description: 'A wide hold on the room.\n',
  };
}
