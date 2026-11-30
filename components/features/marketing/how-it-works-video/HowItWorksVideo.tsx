"use client";

import { useEffect, useRef, useState } from "react";

const WIDE_VIDEO = "/videos/folhaagenda-como-funciona.mp4";
const WIDE_WEBM = "/videos/folhaagenda-como-funciona.webm";
const PORTRAIT_VIDEO = "/videos/folhaagenda-como-funciona-mobile.mp4";
const WIDE_POSTER = "/videos/folhaagenda-como-funciona-poster.webp";
const PORTRAIT_POSTER = "/videos/folhaagenda-como-funciona-mobile-poster.webp";

export function HowItWorksVideo() {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [isCompact, setIsCompact] = useState(false);
  const [userStarted, setUserStarted] = useState(false);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const compactQuery = window.matchMedia("(max-width: 767px)");
    const updatePreferences = () => {
      setPrefersReducedMotion(reducedQuery.matches);
      setIsCompact(compactQuery.matches);
    };
    updatePreferences();
    reducedQuery.addEventListener("change", updatePreferences);
    compactQuery.addEventListener("change", updatePreferences);
    return () => {
      reducedQuery.removeEventListener("change", updatePreferences);
      compactQuery.removeEventListener("change", updatePreferences);
    };
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setIsVisible(entry.isIntersecting && entry.intersectionRatio >= 0.2),
      { threshold: [0, 0.2, 0.5] },
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!isVisible || (prefersReducedMotion && !userStarted) || failed) {
      video.pause();
      return;
    }
    const expectedSource = isCompact
      ? PORTRAIT_VIDEO
      : video.canPlayType('video/webm; codecs="vp9"')
        ? WIDE_WEBM
        : WIDE_VIDEO;
    if (!video.currentSrc.endsWith(expectedSource)) video.load();
    const playback = video.play();
    if (playback) {
      void playback.then(() => setPlaybackBlocked(false)).catch(() => setPlaybackBlocked(true));
    }
  }, [failed, isCompact, isVisible, prefersReducedMotion, userStarted]);

  const startPlayback = () => {
    setUserStarted(true);
    setPlaybackBlocked(false);
    const video = videoRef.current;
    if (video) void video.play().catch(() => setPlaybackBlocked(true));
  };

  return (
    <div ref={containerRef} className="how-it-works-video-frame relative mx-auto w-full overflow-hidden rounded-[1.75rem] border border-black/5 bg-white shadow-[0_22px_60px_-42px_rgba(15,23,42,.35)]">
      {!failed ? (
        <video
          ref={videoRef}
          className="block h-full w-full object-contain"
          playsInline
          muted
          loop
          preload="none"
          poster={isCompact ? PORTRAIT_POSTER : WIDE_POSTER}
          controls={prefersReducedMotion || playbackBlocked}
          aria-label="Demonstração ilustrativa do agendamento e do painel FolhaAgenda"
          onError={() => setFailed(true)}
          onLoadedData={() => setFailed(false)}
          onPlay={() => setUserStarted(true)}
        >
          <source src={PORTRAIT_VIDEO} type="video/mp4" media="(max-width: 767px)" />
          <source src={WIDE_WEBM} type="video/webm" media="(min-width: 768px)" />
          <source src={WIDE_VIDEO} type="video/mp4" />
          <track kind="captions" src="/videos/folhaagenda-como-funciona.vtt" srcLang="pt-BR" label="Português" />
          Seu navegador não consegue reproduzir esta demonstração.
        </video>
      ) : (
        <div className="relative grid h-full w-full place-items-center bg-[#f7fbf9]">
          {/* Preserve a useful visual while media is unavailable. */}
          <img src={isCompact ? PORTRAIT_POSTER : WIDE_POSTER} alt="Prévia ilustrativa do fluxo de agendamento e da agenda FolhaAgenda" className="absolute inset-0 h-full w-full object-contain" />
          <div className="absolute inset-x-4 bottom-4 rounded-xl bg-white/95 px-4 py-3 text-center text-sm font-semibold text-[#315b53] shadow-sm">A prévia do vídeo está disponível como imagem.</div>
        </div>
      )}
      {((prefersReducedMotion && !userStarted) || playbackBlocked) && !failed && (
        <button
          type="button"
          onClick={startPlayback}
          className="absolute inset-x-0 bottom-4 mx-auto min-h-11 w-fit rounded-full bg-white px-5 text-sm font-bold text-[#075b49] shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087F66]"
        >
          Reproduzir demonstração
        </button>
      )}
      <span className="sr-only" aria-live="polite">{failed ? "O vídeo não carregou. A prévia estática está sendo exibida." : "Demonstração do FolhaAgenda."}</span>
    </div>
  );
}
