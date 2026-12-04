"use client";

import Hls from "hls.js";
import { useEffect, useRef } from "react";

/** An HLS stream through hls.js, or the browser's own player where it has one and Media Source Extensions are missing. */
export default function HlsPlayer({
  src,
  title,
  onReady,
  onFail,
}: {
  src: string;
  title: string;
  onReady: () => void;
  onFail: (reason: "error" | "unsupported") => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (Hls.isSupported()) {
      const hls = new Hls({ lowLatencyMode: true });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) onFail("error");
      });
      hls.loadSource(src);
      hls.attachMedia(video);
      return () => hls.destroy();
    }
    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      const fail = () => onFail("error");
      video.addEventListener("error", fail);
      video.src = src;
      return () => {
        video.removeEventListener("error", fail);
        video.removeAttribute("src");
        video.load();
      };
    }
    onFail("unsupported");
  }, [src, onFail]);

  return (
    <video
      ref={ref}
      title={title}
      data-testid="camera-video"
      className="size-full bg-black object-contain"
      muted
      autoPlay
      playsInline
      controls
      onLoadedData={onReady}
    />
  );
}
