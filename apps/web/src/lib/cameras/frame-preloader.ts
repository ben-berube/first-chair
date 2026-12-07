export type FrameLoader = (url: string) => Promise<void>;

/** Fetches and decodes an image, so swapping it into an `img` paints at once. */
export const decodeImage: FrameLoader = (url) => {
  const image = new Image();
  image.src = url;
  return image.decode();
};

/**
 * Remembers the last `capacity` frames it loaded, newest use last, so playback back and forth over the same stretch
 * doesn't fetch them again, and a failed load is retried on the next ask.
 */
export function createFramePreloader(load: FrameLoader = decodeImage, capacity = 48) {
  const loads = new Map<string, Promise<void>>();
  return {
    load(url: string): Promise<void> {
      let pending = loads.get(url);
      if (pending) {
        loads.delete(url);
      } else {
        pending = load(url);
        pending.catch(() => {
          if (loads.get(url) === pending) loads.delete(url);
        });
      }
      loads.set(url, pending);
      while (loads.size > capacity) loads.delete(loads.keys().next().value!);
      return pending;
    },
    has: (url: string) => loads.has(url),
  };
}

export type FramePreloader = ReturnType<typeof createFramePreloader>;
