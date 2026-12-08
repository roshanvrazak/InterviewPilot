import { expect, type Page } from '@playwright/test';

declare global {
  interface Window {
    observedMedia: { streams: MediaStream[]; contexts: AudioContext[] };
    holdMedia: boolean;
    releaseMedia: Array<() => void>;
  }
}

// Observe actual browser media resources, never substitute streams, analysers,
// worklets or recorders. This is the browser API boundary, not React internals.
export async function observeMedia(page: Page) {
  await page.addInitScript(() => {
    const streams: MediaStream[] = [];
    const contexts: AudioContext[] = [];
    window.observedMedia = { streams, contexts };
    window.holdMedia = false;
    window.releaseMedia = [];
    const acquire = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = await acquire(constraints);
      streams.push(stream);
      if (window.holdMedia) await new Promise<void>(resolve => window.releaseMedia.push(resolve));
      return stream;
    };
    const NativeContext = window.AudioContext;
    window.AudioContext = class extends NativeContext {
      constructor(options?: AudioContextOptions) { super(options); contexts.push(this); }
    };
  });
}

export async function expectReleased(page: Page) {
  await expect.poll(() => page.evaluate(() => ({
    tracks: window.observedMedia.streams.flatMap(stream => stream.getTracks()).filter(track => track.readyState === 'live').length,
    contexts: window.observedMedia.contexts.filter(context => context.state !== 'closed').length,
  }))).toEqual({ tracks: 0, contexts: 0 });
}
