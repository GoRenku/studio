import { useCallback, useEffect, useRef, useState } from 'react';
import type { StagingDialogueLine } from '@gorenku/studio-core/client';
import { framesToSeconds } from '../scene/staging-entities';

export interface StagingTransport {
  frame: number;
  playing: boolean;
  play(): void;
  pause(): void;
  toggle(): void;
  seek(frame: number): void;
  step(frames: number): void;
}

/**
 * The playhead. Plays at the staging's frame rate and plays a line's recorded
 * audio for every line containing the playhead, including overlapping lines.
 */
export function useStagingTransport(input: {
  frameCount: number;
  rate: { numerator: number; denominator: number };
  dialogue: StagingDialogueLine[];
  audioUrls: ReadonlyMap<string, string>;
}): StagingTransport {
  const { frameCount, rate, dialogue, audioUrls } = input;
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const clock = useRef<{ startedAt: number; startFrame: number }>({ startedAt: 0, startFrame: 0 });
  const audio = useRef(new Map<string, { url: string; offset: number; element: HTMLAudioElement }>());
  const last = Math.max(0, frameCount - 1);

  const stopAudio = useCallback(() => {
    for (const { element } of audio.current.values()) element.pause();
    audio.current.clear();
  }, []);

  useEffect(() => {
    if (!playing) return;
    let handle = 0;
    const tick = (now: number) => {
      const elapsedFrames = Math.floor((now - clock.current.startedAt) / 1000 * rate.numerator / rate.denominator);
      const next = Math.min(last, clock.current.startFrame + elapsedFrames);
      setFrame(next);
      if (next >= last) {
        setPlaying(false);
        return;
      }
      handle = requestAnimationFrame(tick);
    };
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, [last, playing, rate.denominator, rate.numerator]);

  useEffect(() => {
    if (!playing) {
      stopAudio();
      return;
    }
    const active = new Set<string>();
    for (const line of dialogue) {
      if (!line.audio || frame < line.startFrame || frame >= line.endFrame) continue;
      const url = audioUrls.get(line.audio.assetFileId);
      if (!url) continue;
      active.add(line.id);
      const offset = line.audio.offsetSeconds ?? 0;
      const current = audio.current.get(line.id);
      const time = framesToSeconds(frame - line.startFrame, rate) + offset;
      if (current?.url === url && current.offset === offset) {
        if (Math.abs(current.element.currentTime - time) > 0.15) current.element.currentTime = time;
        continue;
      }
      current?.element.pause();
      const element = new Audio(url);
      element.currentTime = time;
      audio.current.set(line.id, { url, offset, element });
      void element.play().catch(() => undefined);
    }
    for (const [lineId, { element }] of audio.current) {
      if (active.has(lineId)) continue;
      element.pause();
      audio.current.delete(lineId);
    }
  }, [audioUrls, dialogue, frame, playing, rate, stopAudio]);

  useEffect(() => stopAudio, [stopAudio]);

  const seek = useCallback((target: number) => {
    const next = Math.max(0, Math.min(last, Math.round(target)));
    clock.current = { startedAt: performance.now(), startFrame: next };
    stopAudio();
    setFrame(next);
  }, [last, stopAudio]);

  const play = useCallback(() => {
    setFrame((current) => {
      const start = current >= last ? 0 : current;
      clock.current = { startedAt: performance.now(), startFrame: start };
      return start;
    });
    setPlaying(true);
  }, [last]);

  const pause = useCallback(() => setPlaying(false), []);

  return {
    frame,
    playing,
    play,
    pause,
    toggle: () => (playing ? pause() : play()),
    seek,
    step: (frames: number) => seek(frame + frames),
  };
}
