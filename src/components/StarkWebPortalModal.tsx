import React, { useEffect, useState } from 'react';
import { StarkApp } from '../utils/apps';
import { audioManager } from '../utils/audio';
import {
  X,
  ExternalLink,
  Globe,
  RefreshCw,
  Search,
  Maximize2,
  Minimize2,
  ShieldCheck,
  Play,
  Music,
  Tv,
  Radio,
} from 'lucide-react';

interface StarkWebPortalModalProps {
  app: StarkApp | null;
  targetUrl?: string;
  searchQuery?: string;
  onClose: () => void;
}

function extractYouTubeVideoId(url?: string): string | null {
  if (!url) return null;
  const m = url.match(
    /(?:youtube\.com\/(?:watch\?.*?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return m?.[1] || null;
}

export const StarkWebPortalModal: React.FC<StarkWebPortalModalProps> = ({
  app,
  targetUrl,
  searchQuery,
  onClose,
}) => {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [iframeError, setIframeError] = useState(false);
  const [resolvedVideoId, setResolvedVideoId] = useState<string | null>(null);
  const [resolvedTitle, setResolvedTitle] = useState<string | null>(null);
  const [isResolvingVideo, setIsResolvingVideo] = useState(false);

  const directVideoId = app?.id === 'youtube' ? extractYouTubeVideoId(targetUrl) : null;

  useEffect(() => {
    setIframeError(false);
    setResolvedTitle(null);
    if (!app || app.id !== 'youtube') {
      setResolvedVideoId(null);
      setIsResolvingVideo(false);
      return;
    }
    if (directVideoId) {
      setResolvedVideoId(directVideoId);
      setIsResolvingVideo(false);
      return;
    }
    const q = (searchQuery || '').trim();
    if (!q) {
      setResolvedVideoId(null);
      setIsResolvingVideo(false);
      return;
    }
    let cancelled = false;
    setIsResolvingVideo(true);
    fetch(`/api/youtube/resolve?q=${encodeURIComponent(q)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data?.videoId) {
          setResolvedVideoId(String(data.videoId));
          if (data?.title) setResolvedTitle(String(data.title));
        } else {
          setResolvedVideoId(null);
        }
      })
      .catch(() => {
        if (!cancelled) setResolvedVideoId(null);
      })
      .finally(() => {
        if (!cancelled) setIsResolvingVideo(false);
      });
    return () => {
      cancelled = true;
    };
  }, [app?.id, directVideoId, searchQuery, targetUrl]);

  if (!app) return null;

  const activeVideoId = directVideoId || resolvedVideoId;
  const finalUrl =
    app.id === 'youtube' && activeVideoId
      ? `https://www.youtube.com/watch?v=${activeVideoId}&autoplay=1`
      : targetUrl || app.url || 'https://www.google.com';

  const handleOpenExternal = () => {
    audioManager.playHudChirp('engage');
    window.open(finalUrl, '_blank', 'noopener,noreferrer');
  };

  // Determine if URL can reliably be embedded in an iframe with autoplay
  let embedUrl: string | null = null;
  if (app.id === 'youtube') {
    if (activeVideoId) {
      embedUrl = `https://www.youtube.com/embed/${activeVideoId}?autoplay=1&rel=0&modestbranding=1`;
    } else if (!searchQuery) {
      embedUrl = 'https://www.youtube.com/embed/jfKfPfyJRdk?autoplay=1&rel=0';
    }
  } else if (app.id === 'spotify') {
    embedUrl = 'https://open.spotify.com/embed/playlist/37i9dQZF1DXdLEN7aqioXM';
  } else if (app.id === 'wikipedia' && !searchQuery) {
    embedUrl = 'https://en.wikipedia.org/wiki/Special:Random';
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-[#07080A]/85 backdrop-blur-md animate-in fade-in duration-200">
      <div
        className={`w-full hud-glass-modal rounded-2xl overflow-hidden flex flex-col transition-all duration-200 ${
          isFullscreen ? 'h-[95vh] max-w-[98vw]' : 'h-[85vh] max-w-4xl'
        }`}
      >
        {/* Holographic Header Bar */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#FFB000]/25 bg-[#12141A]/85 select-none">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-lg bg-[#FFB000]/15 border border-[#FFB000]/45 flex items-center justify-center text-[#FFB000]">
              <Globe className="w-4 h-4 animate-spin-slow" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="hud-heading hud-title-glow text-xs sm:text-sm font-bold tracking-wider">
                  STARK HOLOGRAPHIC WEB UPLINK // {app.name.toUpperCase()}
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono-hud bg-[#FFB000]/15 border border-[#FFB000]/40 text-[#FFD54F]">
                  {isResolvingVideo ? 'FINDING VIDEO...' : 'ONLINE'}
                </span>
              </div>
              <p className="text-[10px] text-[#9CA3AF] font-mono-hud truncate max-w-md">
                {resolvedTitle ? `${resolvedTitle} — ${finalUrl}` : finalUrl}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => setIsFullscreen(!isFullscreen)}
              className="p-1.5 text-[#FFB000]/80 hover:text-[#FFD54F] rounded border border-[#8C5E1A]/40 hover:border-[#FFD54F]/50 bg-[#12141A] transition-colors cursor-pointer"
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              onClick={handleOpenExternal}
              className="px-3 py-1.5 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold text-xs font-mono-hud flex items-center space-x-1.5 transition-all shadow-[0_0_15px_rgba(255,176,0,0.4)] cursor-pointer"
            >
              <span>LAUNCH TAB</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                audioManager.playHudChirp('click');
                onClose();
              }}
              className="p-1.5 text-[#9CA3AF] hover:text-[#FFD54F] rounded-lg hover:bg-[#FFB000]/10 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body Area */}
        <div className="flex-1 bg-[#07080A] relative overflow-hidden flex flex-col">
          {isResolvingVideo ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
              <div className="w-16 h-16 rounded-2xl bg-[#12141A] border border-[#FFB000]/45 flex items-center justify-center">
                <RefreshCw className="w-7 h-7 text-[#FFB000] animate-spin" />
              </div>
              <p className="text-xs text-[#FFD54F] font-mono-hud tracking-wider">
                Finding top YouTube track for &ldquo;{searchQuery}&rdquo;...
              </p>
            </div>
          ) : embedUrl && !iframeError ? (
            <div className="relative w-full h-full flex flex-col">
              <iframe
                key={embedUrl}
                src={embedUrl}
                title={resolvedTitle || app.name}
                className="w-full h-full border-0 bg-[#07080A]"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                onError={() => setIframeError(true)}
              />
              <div className="absolute top-2 right-2 flex items-center space-x-2 pointer-events-none">
                <span className="px-2 py-0.5 rounded bg-[#12141A]/85 backdrop-blur border border-[#FFB000]/35 text-[10px] text-[#FFD54F] font-mono-hud">
                  {activeVideoId ? 'NOW PLAYING' : 'LIVE EMBEDDED FEED'}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-6">
              <div className="w-20 h-20 rounded-2xl bg-[#12141A] border border-[#FFB000]/40 flex items-center justify-center shadow-[0_0_30px_rgba(255,176,0,0.28)]">
                {app.id === 'youtube' ? (
                  <Tv className="w-10 h-10 text-[#FFB000]" />
                ) : app.id === 'spotify' ? (
                  <Music className="w-10 h-10 text-[#FFD54F]" />
                ) : (
                  <Globe className="w-10 h-10 text-[#FFB000]" />
                )}
              </div>

              <div className="max-w-md space-y-2">
                <h3 className="hud-heading hud-title-glow text-lg font-bold">
                  {app.name} Uplink Ready
                </h3>
                <p className="text-xs text-[#9CA3AF] font-mono-hud leading-relaxed">
                  {searchQuery
                    ? `Synthesized targeted query: "${searchQuery}". Due to modern browser cross-origin security rules, web services open seamlessly in a dedicated high-speed tab.`
                    : `${app.description} Click below to open in your browser or continue controlling J.A.R.V.I.S. in live voice.`}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-3">
                <button
                  onClick={handleOpenExternal}
                  className="px-6 py-3 rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold text-sm font-mono-hud flex items-center space-x-2 shadow-[0_0_25px_rgba(255,176,0,0.45)] transition-all hover:scale-105 cursor-pointer"
                >
                  <span>OPEN {app.name.toUpperCase()} NOW</span>
                  <ExternalLink className="w-4 h-4" />
                </button>

                <button
                  onClick={onClose}
                  className="px-4 py-3 rounded-xl border border-[#8C5E1A]/50 hover:border-[#FFD54F]/60 bg-[#12141A] text-[#9CA3AF] hover:text-[#FFD54F] text-xs font-mono-hud transition-colors cursor-pointer"
                >
                  DISMISS PORTAL
                </button>
              </div>

              {/* Quick links for YouTube / Media */}
              {app.id === 'youtube' && (
                <div className="pt-4 border-t border-[#8C5E1A]/40 max-w-lg w-full">
                  <span className="text-[10px] text-[#9CA3AF] font-mono-hud uppercase tracking-wider block mb-2">
                    QUICK FREQUENCIES:
                  </span>
                  <div className="flex flex-wrap justify-center gap-2">
                    {[
                      { label: 'Technology', q: 'latest technology' },
                      { label: 'Lofi Music', q: 'lofi hip hop radio' },
                      { label: 'Iron Man HUD', q: 'iron man jarvis hud ui' },
                      { label: 'Coding Stream', q: 'live coding programming' },
                    ].map((item) => (
                      <button
                        key={item.label}
                        onClick={() => {
                          window.open(
                            `https://www.youtube.com/results?search_query=${encodeURIComponent(item.q)}`,
                            '_blank',
                            'noopener,noreferrer'
                          );
                        }}
                        className="px-2.5 py-1 rounded bg-[#12141A] border border-[#FFB000]/30 hover:border-[#FFD54F] text-[#F5F2EB] hover:text-[#FFD54F] text-[11px] font-mono-hud transition-colors flex items-center space-x-1 cursor-pointer"
                      >
                        <Play className="w-2.5 h-2.5 text-[#FFB000]" />
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-2.5 border-t border-[#8C5E1A]/40 bg-[#12141A]/85 flex items-center justify-between text-[11px] font-mono-hud text-[#9CA3AF]">
          <span className="flex items-center space-x-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#FFB000]" />
            <span>ENCRYPTED STARK CONDUIT // OPERATOR: LAVIN</span>
          </span>
          <span className="text-[10px] text-[#9CA3AF]/70">
            PRESS ESC OR CLICK X TO CLOSE
          </span>
        </div>
      </div>
    </div>
  );
};
