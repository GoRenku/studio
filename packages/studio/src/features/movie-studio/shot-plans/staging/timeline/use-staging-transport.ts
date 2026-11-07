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
 * audio while the playhead is inside the line.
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
  const audio = useRef<{ lineId: string; element: HTMLAudioElement } | null>(null);
  const last = Math.max(0, frameCount - 1);

  const stopAudio = useCallback(() => {
    audio.current?.element.pause();
    audio.current = null;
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
    const line = dialogue.find((entry) => entry.audio && frame >= entry.startFrame && frame < entry.endFrame);
    if (!line) {
      stopAudio();
      return;
    }
    if (audio.current?.lineId === line.id) return;
    stopAudio();
    const url = audioUrls.get(line.audio!.assetFileId);
    if (!url) return;
    const element = new Audio(url);
    element.currentTime = framesToSeconds(frame - line.startFrame, rate) + (line.audio!.offsetSeconds ?? 0);
    audio.current = { lineId: line.id, element };
    void element.play().catch(() => undefined);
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
