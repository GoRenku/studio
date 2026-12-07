import { useLayoutEffect, useState, type RefObject } from 'react';
import { STORY_ARC_LABEL_WIDTH_PX } from './story-arc-scale';

/** The width of the Story Arc's plot column, kept current as the panel resizes. */
export function useStoryArcPlotWidth(container: RefObject<HTMLElement | null>): number {
  const [plotWidth, setPlotWidth] = useState(0);
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return undefined;
    const measure = () => setPlotWidth(Math.max(element.getBoundingClientRect().width - STORY_ARC_LABEL_WIDTH_PX, 0));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [container]);
  return plotWidth;
}
