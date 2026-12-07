/** The parts of a Scene its name is made from. */
interface SceneNaming {
  productionNumber?: string;
  heading: string;
}

export const roundPercent = (percent: number): number => Math.round(percent);

function oneDecimal(value: number): string {
  return (Math.round(value * 10) / 10).toFixed(1).replace(/\.0$/, '');
}

/** "about 15 minutes", "0.7 minutes", "1 minute". */
export function formatMinutes(minutes: number): string {
  const text = minutes >= 10 ? String(Math.round(minutes)) : oneDecimal(minutes);
  return `${text} ${text === '1' ? 'minute' : 'minutes'}`;
}

export function formatShortMinutes(minutes: number): string {
  return `${minutes >= 10 ? String(Math.round(minutes)) : oneDecimal(minutes)} min`;
}

export function minuteAt(percent: number, estimatedMinutes: number): number {
  return Math.round((percent / 100) * estimatedMinutes);
}

/** "88% in (about minute 104)". */
export function formatPositionIn(percent: number, estimatedMinutes: number): string {
  return `${roundPercent(percent)}% in (about minute ${minuteAt(percent, estimatedMinutes)})`;
}

/** "scene 176", or the heading when the Scene has no number. */
export function sceneName(scene: SceneNaming | undefined): string {
  if (!scene) return 'a removed scene';
  return scene.productionNumber ? `scene ${scene.productionNumber}` : scene.heading;
}

/** "scenes 68–71", or "scene 68" for one. */
export function sceneRangeName(
  first: SceneNaming | undefined,
  last: SceneNaming | undefined,
): string {
  if (first === last || !last) return sceneName(first);
  if (first?.productionNumber && last.productionNumber) {
    return `scenes ${first.productionNumber}–${last.productionNumber}`;
  }
  return `${sceneName(first)} to ${sceneName(last)}`;
}
