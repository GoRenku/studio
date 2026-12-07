/**
 * Standard screenplay layout, measured in printed lines.
 *
 * One page holds about 55 lines and plays for about one minute. Widths are
 * the characters per line of each element in standard layout.
 */
export const SCREENPLAY_LINES_PER_MINUTE = 55;

export const SCREENPLAY_LINE_WIDTHS = {
  action: 61,
  lyrics: 35,
  speech: 35,
  parenthetical: 25,
  dualSpeech: 28,
  dualParenthetical: 20,
} as const;

/** Lines for one element's text, wrapped greedily on whitespace. */
export function wrappedLineCount(text: string, width: number): number {
  return text
    .split('\n')
    .reduce((lines, paragraph) => lines + paragraphLineCount(paragraph, width), 0);
}

function paragraphLineCount(paragraph: string, width: number): number {
  const words = paragraph.split(/\s+/).filter((word) => word.length > 0);
  let lines = 0;
  let used = 0;
  for (const word of words) {
    if (used > 0 && used + 1 + word.length <= width) {
      used += 1 + word.length;
      continue;
    }
    lines += Math.ceil(word.length / width);
    used = word.length % width === 0 ? width : word.length % width;
  }
  return lines;
}
