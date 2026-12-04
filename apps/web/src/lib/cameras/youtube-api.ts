/** The slice of the YouTube IFrame Player API the camera viewer uses. */
export type YouTubePlayer = { destroy(): void };

type PlayerOptions = {
  videoId: string;
  width?: string;
  height?: string;
  host?: string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: () => void;
    onError?: (event: { data: number }) => void;
  };
};

export type YouTubeApi = {
  Player: new (element: HTMLElement, options: PlayerOptions) => YouTubePlayer;
};

declare global {
  interface Window {
    YT?: YouTubeApi & { loaded?: number };
    onYouTubeIframeAPIReady?: () => void;
  }
}

export const YOUTUBE_API_URL = "https://www.youtube.com/iframe_api";

let pending: Promise<YouTubeApi> | null = null;

/** Loads the IFrame Player API once per page. Rejects, and lets the next call retry, when the script can't load. */
export function loadYouTubeApi(): Promise<YouTubeApi> {
  if (window.YT?.Player && window.YT.loaded) return Promise.resolve(window.YT);
  pending ??= new Promise<YouTubeApi>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (window.YT) resolve(window.YT);
    };
    const script = document.createElement("script");
    script.src = YOUTUBE_API_URL;
    script.async = true;
    script.onerror = () => {
      script.remove();
      pending = null;
      reject(new Error("YouTube IFrame API failed to load"));
    };
    document.head.append(script);
  });
  return pending;
}
