// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StagingDialogueLine } from '@gorenku/studio-core/client';
import { useStagingTransport } from './use-staging-transport';

describe('staging dialogue playback', () => {
  const elements: Array<{ url: string; currentTime: number; play: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn> }> = [];
  let tick: FrameRequestCallback;
  const dialogue: StagingDialogueLine[] = [
    { id: 'A', speaker: { kind: 'extra', key: 'first' }, startFrame: 0, endFrame: 48, text: 'First', audio: { assetFileId: 'audio-a' } },
    { id: 'B', speaker: { kind: 'extra', key: 'second' }, startFrame: 24, endFrame: 72, text: 'Second', audio: { assetFileId: 'audio-b', offsetSeconds: 0.5 } },
  ];
  const input = { frameCount: 120, rate: { numerator: 24, denominator: 1 }, dialogue, audioUrls: new Map([['audio-a', '/a.wav'], ['audio-b', '/b.wav']]) };

  beforeEach(() => {
    elements.length = 0;
    vi.spyOn(performance, 'now').mockReturnValue(0);
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => { tick = callback; return 1; }));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('Audio', class {
      currentTime = 0;
      play = vi.fn().mockResolvedValue(undefined);
      pause = vi.fn();
      constructor(public url: string) { elements.push(this); }
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('starts an overlapping line at its own beginning and keeps both recordings active', () => {
    const { result, unmount } = renderHook(() => useStagingTransport(input));
    act(() => result.current.play());
    expect(elements).toHaveLength(1);
    act(() => tick(1000));
    expect(result.current.frame).toBe(24);
    expect(elements.map((element) => [element.url, element.currentTime])).toEqual([['/a.wav', 1], ['/b.wav', 0.5]]);
    expect(elements[0]!.pause).not.toHaveBeenCalled();
    expect(elements[1]!.play).toHaveBeenCalledOnce();
    act(() => tick(2000));
    expect(elements[0]!.pause).toHaveBeenCalledOnce();
    expect(elements[1]!.pause).not.toHaveBeenCalled();
    expect(elements[1]!.currentTime).toBe(1.5);
    act(() => tick(3000));
    expect(elements[1]!.pause).toHaveBeenCalledOnce();
    unmount();
  });

  it('seeks into every active recording, pauses them together, and cleans up on unmount', () => {
    const { result, unmount } = renderHook(() => useStagingTransport(input));
    act(() => result.current.seek(36));
    expect(elements).toHaveLength(0);
    act(() => result.current.play());
    expect(elements.map((element) => element.currentTime)).toEqual([1.5, 1]);
    act(() => result.current.pause());
    expect(elements.every((element) => element.pause.mock.calls.length === 1)).toBe(true);
    act(() => result.current.play());
    expect(elements).toHaveLength(4);
    unmount();
    expect(elements.every((element) => element.pause.mock.calls.length === 1)).toBe(true);
  });

  it('synchronizes separate lines even when they use the same recording', () => {
    const overlapping = dialogue.map((line) => ({ ...line, audio: { assetFileId: 'audio-a' } }));
    const { result } = renderHook(() => useStagingTransport({ ...input, dialogue: overlapping }));
    act(() => result.current.seek(36));
    act(() => result.current.play());
    expect(elements.map((element) => [element.url, element.currentTime])).toEqual([['/a.wav', 1.5], ['/a.wav', 0.5]]);
  });
});
