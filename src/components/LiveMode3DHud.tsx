import React, { useCallback, useEffect, useRef } from 'react';
import { LiveMode3DScene, LiveOrbMode, OrbAnchors } from './LiveMode3DScene';
import { CvDetectedObject, JarvisSettings, Persona, ScreenDecisionResult } from '../types';
import { UserProfile } from '../types/auth';
import { StarkAlarm, alarmManager } from '../utils/alarms';
import { audioManager } from '../utils/audio';
import { authenticateGmail } from '../utils/gmailClient';
import { StoredVoiceProfile, verifyBackupPin } from '../utils/voiceBiometrics';
import {
  Bell,
  Camera,
  ChevronRight,
  Cloud,
  CloudRain,
  ExternalLink,
  FlipHorizontal,
  Hand,
  Image as ImageIcon,
  KeyRound,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  MonitorOff,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
  Trash2,
  Video,
  X,
  ZoomIn,
} from 'lucide-react';

export interface LiveSearchIntelEntry {
  id: string;
  query: string;
  answer?: string;
  sources: Array<{ title: string; uri: string }>;
  results: Array<{ title: string; uri: string; snippet: string; imageUrl?: string }>;
  images: Array<{ url: string; description?: string; sourceUrl?: string }>;
  timestamp: number;
}

export interface LiveMode3DHudProps {
  persona: Persona;
  settings: JarvisSettings;
  onUpdateSettings: (newSettings: Partial<JarvisSettings>) => void;
  currentUser?: UserProfile | null;
  status: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';
  errorMessage: string;
  alarmNotice: string | null;
  setAlarmNotice: (v: string | null) => void;
  isMicMuted: boolean;
  setIsMicMuted: React.Dispatch<React.SetStateAction<boolean>>;
  isJarvisSpeaking: boolean;
  isUserSpeaking: boolean;
  liveAudioRms: number;
  liveSearchingQuery: string | null;
  isFetchingLocalIntel: boolean;
  liveGroundingSources: {
    query: string;
    answer?: string;
    sources: Array<{ title: string; uri: string }>;
    results?: Array<{ title: string; uri: string; snippet: string; imageUrl?: string }>;
    images?: Array<{ url: string; description?: string; sourceUrl?: string }>;
    timestamp?: number;
  } | null;
  setLiveGroundingSources: (v: any) => void;
  searchIntelHistory: LiveSearchIntelEntry[];
  transcripts: Array<{ id: string; role: 'user' | 'model'; text: string }>;
  transcriptEndRef: React.RefObject<HTMLDivElement | null>;
  liveTextInput: string;
  setLiveTextInput: (v: string) => void;
  handleSendLiveText: (e?: React.FormEvent) => void;
  rightCalloutTab: 'chat' | 'search';
  setRightCalloutTab: (t: 'chat' | 'search') => void;
  leftCalloutTab: 'weather' | 'pics';
  setLeftCalloutTab: (t: 'weather' | 'pics') => void;
  selectedPreviewImage: { url: string; description?: string; sourceUrl?: string; query?: string } | null;
  setSelectedPreviewImage: (v: { url: string; description?: string; sourceUrl?: string; query?: string } | null) => void;
  localWeather: { tempC: number; conditionLabel: string; isDay: boolean; humidity?: number; windKmh?: number } | null;
  hudStats: { cpu: number; mem: number; netMbps: number };
  isLaptopConnected: boolean;
  onOpenLaptopControl?: () => void;
  onOpenDiagnostics?: () => void;
  onOpenDefense?: () => void;
  onOpenAdmin?: () => void;
  onOpenVoiceProfile?: () => void;
  onMinimize: () => void;
  onClose: () => void;
  onReconnect: () => void;
  onRecalibrate: () => void;
  // Vision & Screen
  isCameraOn: boolean;
  isCameraReady?: boolean;
  isScreenSharing: boolean;
  cameraFacingMode: 'environment' | 'user';
  setCameraFacingMode: (m: 'environment' | 'user') => void;
  cameraError: string;
  setCameraError: (v: string) => void;
  onOpenHandGestures?: () => void;
  screenError: string;
  setScreenError: (v: string) => void;
  cameraVideoRef: React.RefObject<HTMLVideoElement | null>;
  screenVideoRef: React.RefObject<HTMLVideoElement | null>;
  screenFileInputRef: React.RefObject<HTMLInputElement | null>;
  handleUploadedScreenshotInLive: (file: File) => void;
  startCameraVision: (facing?: 'environment' | 'user') => void;
  stopCameraVision: () => void;
  startScreenVision: (triggeredAutomatically?: boolean) => void;
  stopScreenVision: () => void;
  scanCurrentLiveFrame: () => void;
  analyzeCurrentScreenAndDecide: () => void;
  isScanningCv: boolean;
  isAnalyzingScreen: boolean;
  cvDetections: CvDetectedObject[];
  screenDecision: ScreenDecisionResult | null;
  setScreenDecision: (v: ScreenDecisionResult | null) => void;
  // Alarms
  alarms: StarkAlarm[];
  ringingAlarm: StarkAlarm | null;
  showAlarmsPanel: boolean;
  setShowAlarmsPanel: React.Dispatch<React.SetStateAction<boolean>>;
  customMinutes: string;
  setCustomMinutes: (v: string) => void;
  customLabel: string;
  setCustomLabel: (v: string) => void;
  // Settings / Auth / Voice Lock
  showSettingsDrawer: boolean;
  setShowSettingsDrawer: React.Dispatch<React.SetStateAction<boolean>>;
  isGmailConnected: boolean;
  setIsGmailConnected: (v: boolean) => void;
  wsRef: React.RefObject<WebSocket | null>;
  useSearchRef: React.MutableRefObject<boolean>;
  enrolledVoiceProfile: StoredVoiceProfile | null;
  unauthorizedAlert: { scorePct: number; thresholdPct: number; timestamp: number } | null;
  setUnauthorizedAlert: (v: any) => void;
  backupPinUnlocked: boolean;
  setBackupPinUnlocked: (v: boolean) => void;
  showBackupPinEntry: boolean;
  setShowBackupPinEntry: (v: boolean) => void;
  backupPinInput: string;
  setBackupPinInput: (v: string) => void;
  backupPinError: string | null;
  setBackupPinError: (v: string | null) => void;
}

export const LiveMode3DHud: React.FC<LiveMode3DHudProps> = (p) => {
  const sceneContainerRef = useRef<HTMLDivElement | null>(null);
  const leaderSvgRef = useRef<SVGSVGElement | null>(null);
  const tlLineRef = useRef<SVGPolylineElement | null>(null);
  const tlDotRef = useRef<SVGCircleElement | null>(null);
  const trLineRef = useRef<SVGPolylineElement | null>(null);
  const trDotRef = useRef<SVGCircleElement | null>(null);
  const blLineRef = useRef<SVGPolylineElement | null>(null);
  const blDotRef = useRef<SVGCircleElement | null>(null);
  const brLineRef = useRef<SVGPolylineElement | null>(null);
  const brDotRef = useRef<SVGCircleElement | null>(null);
  const tlCardRef = useRef<HTMLDivElement | null>(null);
  const trCardRef = useRef<HTMLDivElement | null>(null);
  const blCardRef = useRef<HTMLDivElement | null>(null);
  const brCardRef = useRef<HTMLDivElement | null>(null);

  // Escape key closes lightbox / drawers / modal cleanly
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (p.selectedPreviewImage) {
        p.setSelectedPreviewImage(null);
      } else if (p.showSettingsDrawer) {
        p.setShowSettingsDrawer(false);
      } else if (p.showAlarmsPanel) {
        p.setShowAlarmsPanel(false);
      } else {
        p.onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [p]);

  // Direct DOM updater for crisp 3D angled leader lines locked to rotating orb
  const handleOrbAnchorsUpdate = useCallback((anchors: OrbAnchors) => {
    const container = sceneContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const w = rect.width || window.innerWidth;
    const h = rect.height || window.innerHeight;
    if (leaderSvgRef.current) {
      leaderSvgRef.current.setAttribute('viewBox', `0 0 ${w} ${h}`);
    }

    const updateLine = (
      lineEl: SVGPolylineElement | null,
      dotEl: SVGCircleElement | null,
      cardEl: HTMLDivElement | null,
      anchor: { x: number; y: number; visible: boolean },
      corner: 'tl' | 'tr' | 'bl' | 'br'
    ) => {
      if (!lineEl || !dotEl || !cardEl || !anchor.visible || w < 900) {
        if (lineEl) lineEl.style.opacity = '0';
        if (dotEl) dotEl.style.opacity = '0';
        return;
      }
      const cRect = cardEl.getBoundingClientRect();
      const startX =
        corner === 'tl' || corner === 'bl'
          ? cRect.right - rect.left + 8
          : cRect.left - rect.left - 8;
      const startY = cRect.top - rect.top + Math.min(28, cRect.height * 0.35);
      const kneeX =
        corner === 'tl' || corner === 'bl'
          ? startX + (anchor.x - startX) * 0.5
          : startX - (startX - anchor.x) * 0.5;

      lineEl.setAttribute(
        'points',
        `${startX.toFixed(1)},${startY.toFixed(1)} ${kneeX.toFixed(1)},${startY.toFixed(1)} ${anchor.x.toFixed(1)},${anchor.y.toFixed(1)}`
      );
      dotEl.setAttribute('cx', anchor.x.toFixed(1));
      dotEl.setAttribute('cy', anchor.y.toFixed(1));
      lineEl.style.opacity = '0.72';
      dotEl.style.opacity = '1';
    };

    updateLine(tlLineRef.current, tlDotRef.current, tlCardRef.current, anchors.topLeft, 'tl');
    updateLine(trLineRef.current, trDotRef.current, trCardRef.current, anchors.topRight, 'tr');
    updateLine(blLineRef.current, blDotRef.current, blCardRef.current, anchors.bottomLeft, 'bl');
    updateLine(brLineRef.current, brDotRef.current, brCardRef.current, anchors.bottomRight, 'br');
  }, []);

  const orbMode: LiveOrbMode =
    p.status === 'error'
      ? 'error'
      : p.isMicMuted
      ? 'muted'
      : p.liveSearchingQuery || p.isFetchingLocalIntel
      ? 'searching'
      : p.isJarvisSpeaking
      ? 'speaking'
      : p.status === 'connecting' || p.status === 'reconnecting'
      ? 'connecting'
      : 'listening';

  const statusRibbonText =
    p.status === 'error'
      ? 'SYS.STATUS // LINK INTERRUPTED'
      : p.isMicMuted
      ? 'SYS.STATUS // MIC MUTED'
      : p.liveSearchingQuery || p.isFetchingLocalIntel
      ? 'SYS.STATUS // SEARCHING WEB'
      : p.isJarvisSpeaking
      ? `SYS.STATUS // ${p.persona.name.toUpperCase()} SPEAKING`
      : p.status === 'connecting' || p.status === 'reconnecting'
      ? 'SYS.STATUS // CONNECTING UPLINK'
      : 'SYS.STATUS // ACTIVE LISTENING';

  const liveBadgeText =
    p.status === 'error'
      ? 'LIVE VOICE: OFFLINE'
      : p.isMicMuted
      ? 'LIVE VOICE: MUTED'
      : p.liveSearchingQuery || p.isFetchingLocalIntel
      ? 'LIVE VOICE: SEARCHING'
      : p.isJarvisSpeaking
      ? 'LIVE VOICE: SPEAKING'
      : p.status === 'connecting' || p.status === 'reconnecting'
      ? 'LIVE VOICE: SYNCING'
      : 'LIVE VOICE: ACTIVE';

  const audioEnergy = Math.min(
    1,
    Math.max(p.isJarvisSpeaking ? 0.58 : 0, p.isUserSpeaking ? 0.45 : 0, (p.liveAudioRms || 0) * 3.8)
  );

  const activeAlarms = p.alarms.filter((a) => !a.isDismissed);
  const recentTranscripts = p.transcripts.slice(-6);
  const currentSearchImages = p.liveGroundingSources?.images || [];
  const currentSearchResults = p.liveGroundingSources?.results || [];
  const currentSearchSources = p.liveGroundingSources?.sources || [];
  const showScreenPane = p.isScreenSharing || Boolean(p.screenError);
  const showCameraPane = p.isCameraOn || Boolean(p.cameraError);
  const hasVisionActive = showScreenPane || showCameraPane || Boolean(p.screenDecision) || p.isAnalyzingScreen;

  const renderWeatherIcon = () => {
    const label = (p.localWeather?.conditionLabel || '').toLowerCase();
    if (label.includes('rain') || label.includes('shower') || label.includes('drizzle') || label.includes('storm')) {
      return <CloudRain className="w-7 h-7 text-[#F5F2EB]/90 stroke-[1.4]" />;
    }
    if (label.includes('clear') || label.includes('sunny')) {
      return <Sun className="w-7 h-7 text-[#FFD54F] stroke-[1.4]" />;
    }
    return <Cloud className="w-7 h-7 text-[#F5F2EB]/90 stroke-[1.4]" />;
  };

  const getDomain = (url: string) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return url;
    }
  };

  return (
    <div
      ref={sceneContainerRef}
      className="fixed inset-0 z-50 w-screen h-screen overflow-hidden bg-[#040406] text-[#F5F2EB] select-none font-mono-hud animate-in fade-in duration-200"
    >
      <input
        ref={p.screenFileInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) p.handleUploadedScreenshotInLive(f);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* LAYER 0: Full-Viewport Interactive 3D Three.js Chamber & Plasma Core */}
      <LiveMode3DScene
        orbMode={orbMode}
        audioEnergy={audioEnergy}
        statusRibbonText={statusRibbonText}
        onAnchorsUpdate={handleOrbAnchorsUpdate}
      />

      {/* LAYER 1: Live Angled 3D Leader Lines */}
      <svg
        ref={leaderSvgRef}
        className="absolute inset-0 w-full h-full pointer-events-none z-10 hidden lg:block"
        preserveAspectRatio="none"
      >
        <polyline ref={tlLineRef} fill="none" stroke="rgba(255, 200, 75, 0.58)" strokeWidth="1" className="transition-opacity duration-200" />
        <circle ref={tlDotRef} r="3.5" fill="#FFD54F" className="transition-opacity duration-200" />

        <polyline ref={trLineRef} fill="none" stroke="rgba(245, 242, 235, 0.36)" strokeWidth="1" className="transition-opacity duration-200" />
        <circle ref={trDotRef} r="3" fill="#E5DEC9" className="transition-opacity duration-200" />

        <polyline ref={blLineRef} fill="none" stroke="rgba(245, 242, 235, 0.36)" strokeWidth="1" className="transition-opacity duration-200" />
        <circle ref={blDotRef} r="3" fill="#E5DEC9" className="transition-opacity duration-200" />

        <polyline ref={brLineRef} fill="none" stroke="rgba(245, 242, 235, 0.36)" strokeWidth="1" className="transition-opacity duration-200" />
        <circle ref={brDotRef} r="3" fill="#E5DEC9" className="transition-opacity duration-200" />
      </svg>

      {/* Ringing Alarm Top Banner */}
      {p.ringingAlarm && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 w-[92vw] max-w-2xl rounded-2xl bg-[#2A0909]/95 border border-[#FF3B30] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs shadow-[0_0_28px_rgba(255,59,48,0.45)]">
          <div className="flex items-center space-x-2.5">
            <Bell className="w-4 h-4 text-[#FFD54F] shrink-0" />
            <div>
              <span className="font-bold text-[#F5F2EB]">Alarm Ringing: </span>
              <span className="text-[#FFD54F] font-bold">{p.ringingAlarm.label}</span>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={() => {
                alarmManager.snoozeAlarm();
                audioManager.playHudChirp('engage');
              }}
              className="px-3 py-1 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold text-[11px] cursor-pointer"
            >
              Snooze +5m
            </button>
            <button
              type="button"
              onClick={() => {
                alarmManager.dismissAlarm();
                audioManager.playHudChirp('response');
              }}
              className="px-3 py-1 rounded-lg bg-[#FF3B30] hover:brightness-110 text-[#F5F2EB] font-bold text-[11px] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Unauthorized Voice Lock Alert */}
      {p.unauthorizedAlert && !p.backupPinUnlocked && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-40 w-[92vw] max-w-xl rounded-xl bg-[#210909]/95 border border-[#FF3B30] px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[#FF6B63]">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span className="font-bold">
              Unauthorized Voice ({p.unauthorizedAlert.scorePct}% / {p.unauthorizedAlert.thresholdPct}%)
            </span>
          </div>
          {!p.showBackupPinEntry ? (
            <button
              type="button"
              onClick={() => {
                p.setShowBackupPinEntry(true);
                p.setBackupPinError(null);
              }}
              className="px-2.5 py-1 rounded-lg bg-[#FF3B30] text-[#F5F2EB] font-bold text-[11px] flex items-center gap-1 cursor-pointer"
            >
              <KeyRound className="w-3 h-3" />
              <span>Backup PIN</span>
            </button>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await verifyBackupPin(p.backupPinInput, p.enrolledVoiceProfile);
                if (ok) {
                  p.setBackupPinUnlocked(true);
                  p.setUnauthorizedAlert(null);
                  p.setShowBackupPinEntry(false);
                  p.setBackupPinInput('');
                  p.setBackupPinError(null);
                  audioManager.playHudChirp('engage');
                } else {
                  p.setBackupPinError('Invalid PIN');
                  audioManager.playHudChirp('reject');
                }
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="password"
                autoComplete="off"
                value={p.backupPinInput}
                onChange={(e) => {
                  p.setBackupPinInput(e.target.value);
                  p.setBackupPinError(null);
                }}
                placeholder="PIN"
                className="w-24 px-2 py-1 rounded bg-[#07080A] border border-[#FF3B30]/70 text-[#F5F2EB] text-xs focus:outline-none"
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded bg-[#FFB000] text-[#07080A] font-bold text-[11px] cursor-pointer"
              >
                Unlock
              </button>
              {p.backupPinError && <span className="text-[10px] text-[#FFD54F]">{p.backupPinError}</span>}
            </form>
          )}
        </div>
      )}

      {/* Minimal Top-Right Window Chrome */}
      <div className="absolute top-3 right-3 sm:top-4 sm:right-5 z-30 flex items-center gap-1.5">
        {p.status === 'error' && (
          <button
            type="button"
            onClick={p.onReconnect}
            className="px-2.5 py-1.5 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Reconnect</span>
          </button>
        )}
        <button
          type="button"
          onClick={p.onMinimize}
          className="p-2 rounded-lg bg-[#101216]/85 hover:bg-[#1A1D24] border border-white/15 text-[#E5DEC9]/80 hover:text-[#FFD54F] transition-colors cursor-pointer"
          title="Dock Live Mode"
          aria-label="Dock Live Mode"
        >
          <Minimize2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={p.onClose}
          className="p-2 rounded-lg bg-[#101216]/85 hover:bg-[#FF3B30]/25 border border-white/15 hover:border-[#FF3B30]/60 text-[#E5DEC9]/80 hover:text-[#FF6B63] transition-colors cursor-pointer"
          title="Exit Live Mode"
          aria-label="Exit Live Mode"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Transient Status Notice */}
      {(p.alarmNotice || (p.errorMessage && p.status === 'error')) && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 max-w-md px-3.5 py-1.5 rounded-lg bg-[#101216]/92 border border-[#FFB000]/45 text-[11px] text-[#FFD54F] shadow-[0_6px_24px_rgba(0,0,0,0.65)] pointer-events-none text-center">
          {p.errorMessage && p.status === 'error' ? p.errorMessage : p.alarmNotice}
        </div>
      )}

      {/* KEY POINT 1 (TOP-LEFT): Live Voice Status + CPU / MEM / NET */}
      <div
        ref={tlCardRef}
        className="absolute top-[12%] sm:top-[16%] left-3 sm:left-[7%] lg:left-[11%] z-20 flex flex-col items-start gap-2 max-w-[250px]"
      >
        <div
          className={`px-3.5 py-1.5 rounded-full border text-[11px] sm:text-xs font-semibold tracking-wider flex items-center gap-2 whitespace-nowrap ${
            p.status === 'error'
              ? 'bg-[#210A0A]/88 border-[#FF3B30]/75 text-[#FF7A73]'
              : 'bg-[#121418]/86 border-[#FFD54F]/55 text-[#FFD54F] shadow-[0_0_20px_rgba(255,176,0,0.18)]'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              p.status === 'error' ? 'bg-[#FF3B30]' : p.isMicMuted ? 'bg-[#9CA3AF]' : 'bg-[#FFD54F]'
            }`}
          />
          <span>[{liveBadgeText}]</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
          <button
            type="button"
            onClick={() => p.onOpenDiagnostics?.()}
            className="px-2.5 py-1 rounded-full bg-[#121418]/86 border border-white/15 hover:border-[#FFD54F]/50 text-[#E5DEC9] cursor-pointer transition-colors"
            title="Open System Diagnostics"
          >
            CPU: {p.hudStats.cpu}%
          </button>
          <button
            type="button"
            onClick={() => p.onOpenDiagnostics?.()}
            className="px-2.5 py-1 rounded-full bg-[#121418]/86 border border-white/15 hover:border-[#FFD54F]/50 text-[#E5DEC9] cursor-pointer transition-colors"
            title="Open System Diagnostics"
          >
            MEM: {p.hudStats.mem}%
          </button>
          <span className="px-2.5 py-1 rounded-full bg-[#121418]/86 border border-white/15 text-[#E5DEC9]">
            NET: {p.hudStats.netMbps} Mbps
          </span>
        </div>

        {p.liveSearchingQuery && (
          <div className="mt-0.5 px-2.5 py-1 rounded-lg bg-[#1A160B]/92 border border-[#FFB000]/55 text-[10px] text-[#FFD54F] flex items-center gap-1.5 max-w-[235px]">
            <Search className="w-3 h-3 shrink-0" />
            <span className="truncate">Searching: {p.liveSearchingQuery}</span>
          </div>
        )}
      </div>

      {/* KEY POINT 2 (TOP-RIGHT): Actionable HUD Quick Controls */}
      <div
        ref={trCardRef}
        className="hidden sm:flex absolute top-[14%] sm:top-[16%] right-3 sm:right-[6%] lg:right-[10%] z-20 flex-col items-start gap-2 max-w-[260px]"
      >
        <button
          type="button"
          onClick={() => {
            audioManager.playHudChirp('click');
            p.onOpenLaptopControl?.();
          }}
          className="px-3 py-1.5 rounded-full bg-[#121418]/86 hover:bg-[#1E2128] border border-white/15 hover:border-[#FFD54F]/60 text-[11px] font-medium tracking-wider text-[#F5F2EB] hover:text-[#FFD54F] cursor-pointer transition-colors whitespace-nowrap"
        >
          [DEVICES{p.isLaptopConnected ? ' · ON' : ''}]
        </button>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              audioManager.playHudChirp('click');
              p.onOpenDiagnostics?.();
            }}
            className="px-3 py-1.5 rounded-full bg-[#121418]/86 hover:bg-[#1E2128] border border-white/15 hover:border-[#FFD54F]/60 text-[11px] font-medium tracking-wider text-[#F5F2EB] hover:text-[#FFD54F] cursor-pointer transition-colors whitespace-nowrap"
          >
            [DIAGNOSTICS]
          </button>
          <button
            type="button"
            onClick={() => {
              audioManager.playHudChirp('click');
              p.onOpenDefense?.();
            }}
            className="px-3 py-1.5 rounded-full bg-[#121418]/86 hover:bg-[#1E2128] border border-white/15 hover:border-[#FFD54F]/60 text-[11px] font-medium tracking-wider text-[#F5F2EB] hover:text-[#FFD54F] cursor-pointer transition-colors whitespace-nowrap"
          >
            [DEFENSE]
          </button>
        </div>

        {p.currentUser?.isAdmin && p.onOpenAdmin && (
          <button
            type="button"
            onClick={() => {
              audioManager.playHudChirp('click');
              p.onOpenAdmin?.();
            }}
            className="px-3 py-1.5 rounded-full bg-[#121418]/86 hover:bg-[#231C0D] border border-[#FFB000]/45 hover:border-[#FFD54F] text-[11px] font-medium tracking-wider text-[#FFD54F] cursor-pointer transition-colors whitespace-nowrap"
          >
            [ADMIN · USERS &amp; ACTIVITY]
          </button>
        )}
      </div>

      {/* KEY POINT 3 (BOTTOM-LEFT): Live Weather + Search Pictures Gallery */}
      <div
        ref={blCardRef}
        className="hidden md:flex absolute bottom-[17%] left-[4%] lg:left-[8%] z-20 flex-col items-start gap-2 w-[250px] lg:w-[272px]"
      >
        {currentSearchImages.length > 0 && (
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#101216]/88 border border-white/15 text-[10px]">
            <button
              type="button"
              onClick={() => p.setLeftCalloutTab('weather')}
              className={`px-2 py-0.5 rounded-md font-semibold cursor-pointer transition-colors ${
                p.leftCalloutTab === 'weather'
                  ? 'bg-[#FFB000] text-[#07080A]'
                  : 'text-[#9CA3AF] hover:text-[#F5F2EB]'
              }`}
            >
              Weather
            </button>
            <button
              type="button"
              onClick={() => p.setLeftCalloutTab('pics')}
              className={`px-2 py-0.5 rounded-md font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                p.leftCalloutTab === 'pics'
                  ? 'bg-[#FFB000] text-[#07080A]'
                  : 'text-[#9CA3AF] hover:text-[#F5F2EB]'
              }`}
            >
              <ImageIcon className="w-3 h-3" />
              <span>Pics ({currentSearchImages.length})</span>
            </button>
          </div>
        )}

        {p.leftCalloutTab === 'pics' && currentSearchImages.length > 0 ? (
          <div className="w-full rounded-xl bg-[#101216]/90 border border-[#FFB000]/35 p-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.68)] space-y-2">
            <div className="text-[10px] text-[#FFD54F] font-semibold truncate">
              Visual Results · {p.liveGroundingSources?.query}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {currentSearchImages.slice(0, 4).map((img, idx) => (
                <button
                  key={`${img.url}-${idx}`}
                  type="button"
                  onClick={() =>
                    p.setSelectedPreviewImage({
                      ...img,
                      query: p.liveGroundingSources?.query,
                    })
                  }
                  className="group relative aspect-[4/3] rounded-lg overflow-hidden bg-[#181A20] border border-white/10 hover:border-[#FFD54F]/70 cursor-pointer text-left"
                  title={img.description || 'Inspect image'}
                >
                  <img
                    src={img.url}
                    alt={img.description || p.liveGroundingSources?.query || 'Search result'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.opacity = '0';
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent flex items-end p-1">
                    <span className="text-[9px] leading-tight text-[#F5F2EB] line-clamp-1">
                      {img.description || 'View'}
                    </span>
                  </div>
                  <span className="absolute top-1 right-1 p-0.5 rounded bg-black/65 text-[#FFD54F] opacity-0 group-hover:opacity-100 transition-opacity">
                    <ZoomIn className="w-2.5 h-2.5" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-start pl-1">
            <div className="flex items-center gap-3">
              <span className="text-4xl font-light tracking-tight text-[#F5F2EB] tabular-nums">
                {p.localWeather ? `${p.localWeather.tempC}°C` : '—°C'}
              </span>
              {renderWeatherIcon()}
            </div>
            <div className="mt-1 text-[11px] tracking-wider text-[#C8C2B4] uppercase">
              {p.localWeather ? `${p.localWeather.conditionLabel} · LOCAL` : 'SYNCING WEATHER · LOCAL'}
            </div>
            {p.localWeather && typeof p.localWeather.humidity === 'number' && (
              <div className="text-[10px] text-[#9CA3AF] tabular-nums">
                Humidity {p.localWeather.humidity}% · Wind {p.localWeather.windKmh || 0} km/h
              </div>
            )}
          </div>
        )}
      </div>

      {/* KEY POINT 4 (BOTTOM-RIGHT): Activity & Chat + Live Search Written Info */}
      <div
        ref={brCardRef}
        className="absolute bottom-[98px] sm:bottom-[16%] right-3 sm:right-[4%] lg:right-[7%] z-20 w-[calc(100vw-24px)] max-w-[345px] lg:max-w-[380px] rounded-xl bg-[#101216]/90 border border-white/15 shadow-[0_14px_40px_rgba(0,0,0,0.75)] overflow-hidden flex flex-col"
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/10">
          <span className="text-[11px] font-semibold tracking-wider text-[#E5DEC9]">
            {p.rightCalloutTab === 'search' ? 'LIVE SEARCH & INTEL' : 'ACTIVITY & CHAT'}
          </span>
          <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#090A0D] border border-white/10 text-[10px]">
            <button
              type="button"
              onClick={() => p.setRightCalloutTab('chat')}
              className={`px-2 py-0.5 rounded font-semibold cursor-pointer transition-colors ${
                p.rightCalloutTab === 'chat'
                  ? 'bg-[#FFB000] text-[#07080A]'
                  : 'text-[#9CA3AF] hover:text-[#F5F2EB]'
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => p.setRightCalloutTab('search')}
              className={`px-2 py-0.5 rounded font-semibold cursor-pointer transition-colors flex items-center gap-1 ${
                p.rightCalloutTab === 'search'
                  ? 'bg-[#FFB000] text-[#07080A]'
                  : 'text-[#9CA3AF] hover:text-[#F5F2EB]'
              }`}
            >
              <span>Search</span>
              {(currentSearchResults.length > 0 || currentSearchSources.length > 0) && (
                <span className="tabular-nums">
                  ({currentSearchResults.length || currentSearchSources.length})
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="max-h-[210px] sm:max-h-[245px] overflow-y-auto px-3 py-2.5 space-y-2.5 text-xs leading-relaxed">
          {p.rightCalloutTab === 'chat' ? (
            <>
              {recentTranscripts.length === 0 ? (
                <div className="space-y-1.5 text-[#D8D3C7]">
                  <p>
                    <strong className="text-[#FFD54F]">{p.persona.name}:</strong> Welcome back, Sir. What shall we tackle?
                  </p>
                  <p className="text-[11px] text-[#9CA3AF]">
                    Speak naturally or type below to search the web with live pictures and written briefings.
                  </p>
                </div>
              ) : (
                recentTranscripts.map((t) => (
                  <p key={t.id} className="text-[#E5DEC9] break-words">
                    <strong className={t.role === 'model' ? 'text-[#FFD54F]' : 'text-[#F5F2EB]'}>
                      {t.role === 'model' ? `${p.persona.name}: ` : 'You: '}
                    </strong>
                    <span className={t.role === 'model' ? 'text-[#DCD6C8]' : 'text-[#F5F2EB]/90'}>
                      {t.text}
                    </span>
                  </p>
                ))
              )}

              {p.liveGroundingSources && (
                <button
                  type="button"
                  onClick={() => p.setRightCalloutTab('search')}
                  className="w-full mt-1 px-2.5 py-1.5 rounded-lg bg-[#1A160B]/90 border border-[#FFB000]/45 hover:border-[#FFD54F] text-left flex items-center justify-between gap-2 text-[11px] text-[#FFD54F] cursor-pointer"
                >
                  <span className="truncate">
                    View search info &amp; pics: {p.liveGroundingSources.query}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              )}
              <div ref={p.transcriptEndRef} />
            </>
          ) : (
            <>
              {p.isFetchingLocalIntel || p.liveSearchingQuery ? (
                <div className="py-5 text-center space-y-2 text-[#FFD54F]">
                  <RefreshCw className="w-4 h-4 animate-spin mx-auto" />
                  <p className="text-[11px]">
                    Scanning web for &ldquo;{p.liveSearchingQuery}&rdquo;...
                  </p>
                </div>
              ) : !p.liveGroundingSources ? (
                <div className="py-4 text-center text-[#9CA3AF] text-[11px] space-y-1">
                  <Search className="w-5 h-5 mx-auto opacity-50 text-[#FFB000]" />
                  <p>No live searches yet.</p>
                  <p className="text-[10px]">
                    Ask {p.persona.name} to search anything to display pictures, written summaries, and sources here.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="text-[11px] text-[#FFD54F] font-semibold truncate">
                    {p.liveGroundingSources.query}
                  </div>

                  {p.liveGroundingSources.answer && (
                    <p className="text-[11px] text-[#E5DEC9] leading-relaxed bg-[#16181F] rounded-lg p-2.5 border border-white/10">
                      {p.liveGroundingSources.answer.slice(0, 380)}
                    </p>
                  )}

                  {currentSearchImages.length > 0 && (
                    <div className="grid grid-cols-3 gap-1.5">
                      {currentSearchImages.slice(0, 3).map((img, idx) => (
                        <button
                          key={`inline-img-${idx}`}
                          type="button"
                          onClick={() =>
                            p.setSelectedPreviewImage({
                              ...img,
                              query: p.liveGroundingSources?.query,
                            })
                          }
                          className="aspect-[4/3] rounded-lg overflow-hidden bg-[#181A20] border border-white/10 hover:border-[#FFD54F]/70 cursor-pointer"
                          title={img.description || 'View full image'}
                        >
                          <img
                            src={img.url}
                            alt={img.description || p.liveGroundingSources?.query || 'Search image'}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                          />
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    {(currentSearchResults.length > 0
                      ? currentSearchResults
                      : currentSearchSources.map((s) => ({ ...s, snippet: '' }))
                    )
                      .slice(0, 4)
                      .map((src, idx) => (
                        <a
                          key={`${src.uri}-${idx}`}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block rounded-lg bg-[#16181F]/95 hover:bg-[#1E2129] border border-white/10 hover:border-[#FFB000]/50 p-2 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[11px] font-semibold text-[#FFD54F] line-clamp-1">
                              {src.title}
                            </span>
                            <ExternalLink className="w-3 h-3 text-[#9CA3AF] shrink-0 mt-0.5" />
                          </div>
                          <div className="text-[9px] text-[#9CA3AF] truncate">{getDomain(src.uri)}</div>
                          {src.snippet && (
                            <p className="text-[10px] text-[#D8D3C7] mt-1 line-clamp-2 leading-snug">
                              {src.snippet}
                            </p>
                          )}
                        </a>
                      ))}
                  </div>

                  {p.searchIntelHistory.length > 1 && (
                    <div className="pt-1 border-t border-white/10 flex flex-wrap gap-1">
                      {p.searchIntelHistory.slice(1, 4).map((hist) => (
                        <button
                          key={hist.id}
                          type="button"
                          onClick={() => {
                            p.setLiveGroundingSources(hist);
                            if (hist.images.length > 0) p.setLeftCalloutTab('pics');
                          }}
                          className="px-2 py-0.5 rounded bg-[#181A20] border border-white/10 hover:border-[#FFB000]/50 text-[9px] text-[#C8C2B4] truncate max-w-[140px] cursor-pointer"
                        >
                          {hist.query}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Active Vision / Screen Share Floating Panel */}
      {hasVisionActive && (
        <div className="absolute top-[31%] left-3 sm:left-[4%] z-30 w-[290px] sm:w-[340px] rounded-xl bg-[#0C0E12]/94 border border-[#FFB000]/45 shadow-[0_16px_44px_rgba(0,0,0,0.8)] overflow-hidden text-xs">
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/10 text-[10px] font-bold text-[#FFD54F]">
            <span>{showScreenPane ? 'SCREEN VISION ACTIVE' : 'CAMERA VISION ACTIVE'}</span>
            <div className="flex items-center gap-1">
              {showScreenPane && (
                <button
                  type="button"
                  onClick={p.analyzeCurrentScreenAndDecide}
                  disabled={p.isAnalyzingScreen}
                  className="px-2 py-0.5 rounded bg-[#FFB000] text-[#07080A] font-bold cursor-pointer disabled:opacity-50"
                >
                  {p.isAnalyzingScreen ? 'Analyzing...' : 'Decide'}
                </button>
              )}
              {showCameraPane && (
                <>
                  {p.onOpenHandGestures && (
                    <button
                      type="button"
                      onClick={() => {
                        p.stopCameraVision();
                        p.onOpenHandGestures?.();
                      }}
                      className="px-2 py-0.5 rounded bg-[#181A20] border border-[#FFD54F]/50 text-[#FFD54F] hover:bg-[#FFD54F]/15 font-bold flex items-center gap-1 cursor-pointer"
                      title="Open 3D Hand Gesture Laptop Control"
                    >
                      <Hand className="w-3 h-3" />
                      <span>Gestures</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={p.scanCurrentLiveFrame}
                    disabled={p.isScanningCv}
                    className="px-2 py-0.5 rounded bg-[#FFB000] text-[#07080A] font-bold cursor-pointer disabled:opacity-50"
                  >
                    {p.isScanningCv ? 'Scanning...' : 'Scan'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextFacing = p.cameraFacingMode === 'environment' ? 'user' : 'environment';
                      p.setCameraFacingMode(nextFacing);
                      p.startCameraVision(nextFacing);
                    }}
                    className="p-1 rounded bg-[#181A20] border border-white/15 text-[#FFB000] cursor-pointer"
                    title="Flip Camera"
                  >
                    <FlipHorizontal className="w-3 h-3" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  if (p.isScreenSharing) p.stopScreenVision();
                  if (p.isCameraOn) p.stopCameraVision();
                  p.setScreenError('');
                  p.setCameraError('');
                  p.setScreenDecision(null);
                }}
                className="p-1 rounded text-[#FF6B63] hover:bg-[#FF3B30]/20 cursor-pointer"
                title="Close Vision Feed"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>

          {showScreenPane && (
            <div className="relative bg-black aspect-video">
              {p.screenError ? (
                <div className="p-3 text-center text-[11px] text-[#E5DEC9] space-y-2">
                  <p>{p.screenError}</p>
                  <button
                    type="button"
                    onClick={() => p.screenFileInputRef.current?.click()}
                    className="px-2.5 py-1 rounded bg-[#FFB000] text-[#07080A] font-bold text-[10px] cursor-pointer"
                  >
                    Upload Screenshot
                  </button>
                </div>
              ) : (
                <video ref={p.screenVideoRef} autoPlay playsInline muted className="w-full h-full object-contain" />
              )}
            </div>
          )}

          {showCameraPane && (
            <div className="relative bg-black aspect-video">
              {p.cameraError ? (
                <div className="p-3 text-center text-[11px] text-[#E5DEC9] space-y-2">
                  <p>{p.cameraError}</p>
                  <button
                    type="button"
                    onClick={() => p.startCameraVision(p.cameraFacingMode)}
                    className="px-2.5 py-1 rounded bg-[#FFB000] text-[#07080A] font-bold text-[10px] cursor-pointer"
                  >
                    Retry Camera
                  </button>
                </div>
              ) : (
                <>
                  <video
                    ref={p.cameraVideoRef}
                    autoPlay
                    playsInline
                    muted
                    onLoadedMetadata={(e) => {
                      e.currentTarget.play().catch(() => {});
                    }}
                    className={`w-full h-full object-cover ${
                      p.cameraFacingMode === 'user' ? 'scale-x-[-1]' : ''
                    }`}
                  />
                  {!p.isCameraReady && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#07080A]/80 text-[#FFD54F] text-[10px] font-mono-hud gap-2 pointer-events-none">
                      <span className="w-5 h-5 rounded-full border-2 border-[#FFD54F]/30 border-t-[#FFD54F] animate-spin" />
                      <span>Initializing camera sensor...</span>
                    </div>
                  )}
                  {p.cvDetections.slice(0, 5).map((obj) => {
                    const [ymin, xmin, ymax, xmax] = obj.box2d;
                    const leftPct =
                      p.cameraFacingMode === 'user'
                        ? Math.max(0, Math.min(100, (1000 - xmax) / 10))
                        : Math.max(0, Math.min(100, xmin / 10));
                    return (
                      <div
                        key={obj.id}
                        style={{
                          left: `${leftPct}%`,
                          top: `${Math.max(0, Math.min(100, ymin / 10))}%`,
                          width: `${Math.max(2, Math.min(100, (xmax - xmin) / 10))}%`,
                          height: `${Math.max(2, Math.min(100, (ymax - ymin) / 10))}%`,
                        }}
                        className="absolute border border-[#FFD54F] pointer-events-none"
                      >
                        <span className="absolute -top-4 left-0 text-[9px] bg-[#07080A]/90 text-[#FFD54F] px-1 whitespace-nowrap">
                          {obj.label}
                        </span>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          )}

          {p.screenDecision && (
            <div className="p-2.5 space-y-1 text-[11px] border-t border-white/10 max-h-36 overflow-y-auto">
              <div className="font-bold text-[#FFD54F]">{p.screenDecision.detectedContext}</div>
              <p className="text-[#E5DEC9]">{p.screenDecision.recommendedDecision}</p>
            </div>
          )}
        </div>
      )}

      {/* Alarms Drawer */}
      {p.showAlarmsPanel && (
        <div className="absolute bottom-[88px] left-1/2 -translate-x-1/2 z-40 w-[92vw] max-w-md rounded-2xl bg-[#101216]/96 border border-[#FFB000]/40 p-4 shadow-[0_20px_60px_rgba(0,0,0,0.85)] space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[#FFD54F] flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5" />
              Alarms &amp; Timers ({activeAlarms.length})
            </span>
            <button
              type="button"
              onClick={() => p.setShowAlarmsPanel(false)}
              className="text-[#9CA3AF] hover:text-[#F5F2EB] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min="1"
              max="1440"
              value={p.customMinutes}
              onChange={(e) => p.setCustomMinutes(e.target.value)}
              className="w-16 px-2 py-1.5 rounded-lg bg-[#08090C] border border-white/15 text-[#F5F2EB] text-xs"
            />
            <input
              type="text"
              value={p.customLabel}
              onChange={(e) => p.setCustomLabel(e.target.value)}
              placeholder="Label (min)..."
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#08090C] border border-white/15 text-[#F5F2EB] text-xs"
            />
            <button
              type="button"
              onClick={() => {
                const mins = Math.max(1, Number(p.customMinutes) || 5);
                alarmManager.createAlarm(mins, p.customLabel.trim() || `${mins}m Timer`);
                p.setCustomLabel('');
                audioManager.playHudChirp('engage');
              }}
              className="px-3 py-1.5 rounded-lg bg-[#FFB000] text-[#07080A] font-bold text-xs cursor-pointer"
            >
              Set
            </button>
          </div>
          {p.alarms.length > 0 && (
            <div className="max-h-36 overflow-y-auto space-y-1.5">
              {p.alarms.slice(0, 6).map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#16181F] border border-white/10"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#F5F2EB] truncate">{a.label}</div>
                    <div className="text-[10px] text-[#9CA3AF]">
                      {a.isDismissed ? 'Completed' : new Date(a.targetTime).toLocaleTimeString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => alarmManager.deleteAlarm(a.id)}
                    className="text-[#9CA3AF] hover:text-[#FF6B63] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Compact Settings Drawer */}
      {p.showSettingsDrawer && (
        <div className="absolute bottom-[88px] left-1/2 -translate-x-1/2 z-40 w-[92vw] max-w-xl rounded-2xl bg-[#101216]/96 border border-[#FFB000]/35 p-4 shadow-[0_20px_60px_rgba(0,0,0,0.85)] space-y-3 text-xs">
          <div className="flex items-center justify-between border-b border-white/10 pb-2">
            <span className="font-bold text-[#FFD54F]">Live Audio &amp; Controls</span>
            <button
              type="button"
              onClick={() => p.setShowSettingsDrawer(false)}
              className="text-[#9CA3AF] hover:text-[#F5F2EB] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-[#9CA3AF]">Voice:</span>
              {(['Puck', 'Fenrir', 'Zephyr', 'Charon'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => p.onUpdateSettings({ selectedVoice: v })}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                    p.settings.selectedVoice === v
                      ? 'bg-[#FFB000] text-[#07080A]'
                      : 'bg-[#181A20] border border-white/10 text-[#E5DEC9] hover:border-[#FFB000]/50'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[#9CA3AF]">Pitch {p.settings.voicePitch.toFixed(2)}x</span>
              <input
                type="range"
                min="0.7"
                max="1.35"
                step="0.05"
                value={p.settings.voicePitch}
                onChange={(e) => p.onUpdateSettings({ voicePitch: parseFloat(e.target.value) })}
                className="w-24 accent-[#FFB000] cursor-pointer"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                const nextSearch = !(p.settings.useSearch === true);
                p.useSearchRef.current = nextSearch;
                p.onUpdateSettings({ useSearch: nextSearch });
                if (p.wsRef.current && p.wsRef.current.readyState === WebSocket.OPEN) {
                  p.wsRef.current.send(JSON.stringify({ type: 'update_config', useSearch: nextSearch, silent: !nextSearch }));
                }
              }}
              className={`px-3 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                p.settings.useSearch === true
                  ? 'bg-[#FFB000]/20 border-[#FFD54F] text-[#FFD54F]'
                  : 'bg-[#181A20] border-white/15 text-[#E5DEC9]'
              }`}
            >
              Auto Search: {p.settings.useSearch === true ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() => {
                if (!p.enrolledVoiceProfile) {
                  p.onOpenVoiceProfile?.();
                  return;
                }
                p.onUpdateSettings({ voiceLockEnabled: !p.settings.voiceLockEnabled });
              }}
              className={`px-3 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                p.settings.voiceLockEnabled && p.enrolledVoiceProfile
                  ? 'bg-[#FFB000]/20 border-[#FFD54F] text-[#FFD54F]'
                  : 'bg-[#181A20] border-white/15 text-[#E5DEC9]'
              }`}
            >
              Voice Lock: {p.settings.voiceLockEnabled && p.enrolledVoiceProfile ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={async () => {
                try {
                  const token = await authenticateGmail();
                  if (token) {
                    p.setIsGmailConnected(true);
                    audioManager.playHudChirp('engage');
                  }
                } catch (e: any) {
                  p.setAlarmNotice(e?.message || 'Gmail auth failed.');
                  setTimeout(() => p.setAlarmNotice(null), 3500);
                }
              }}
              className="px-3 py-1.5 rounded-lg bg-[#181A20] border border-white/15 hover:border-[#FFB000]/60 text-[11px] text-[#E5DEC9] cursor-pointer"
            >
              {p.isGmailConnected ? 'Gmail Connected' : 'Connect Gmail'}
            </button>

            <button
              type="button"
              onClick={p.onRecalibrate}
              className="px-3 py-1.5 rounded-lg bg-[#181A20] border border-white/15 hover:border-[#FFB000]/60 text-[11px] text-[#FFB000] cursor-pointer"
            >
              Recalibrate Mic
            </button>

            <button
              type="button"
              onClick={() => p.screenFileInputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg bg-[#181A20] border border-white/15 hover:border-[#FFB000]/60 text-[11px] text-[#E5DEC9] cursor-pointer"
            >
              Upload Screenshot
            </button>
          </div>
        </div>
      )}

      {/* BOTTOM FLOATING COMMAND BAR (Matches Reference Silhouette) */}
      <form
        onSubmit={p.handleSendLiveText}
        className="absolute bottom-5 sm:bottom-7 left-1/2 -translate-x-1/2 z-30 flex items-center w-[94vw] max-w-[680px]"
      >
        <button
          type="button"
          onClick={() => {
            p.setIsMicMuted((m) => !m);
            audioManager.playHudChirp('click');
          }}
          className={`relative -mr-6 z-10 w-16 h-16 sm:w-[70px] sm:h-[70px] rounded-full flex items-center justify-center border-2 transition-transform active:scale-95 cursor-pointer shrink-0 ${
            p.isMicMuted
              ? 'bg-gradient-to-br from-[#3A1616] to-[#1A0909] border-[#FF5B4D] text-[#FF6B63] shadow-[0_0_24px_rgba(255,59,48,0.45)]'
              : 'bg-gradient-to-br from-[#FFE27A] via-[#FFB81C] to-[#C98500] border-[#FFF3BF] text-[#1A1200] shadow-[0_0_32px_rgba(255,184,28,0.75),0_0_64px_rgba(255,176,0,0.3)]'
          }`}
          title={p.isMicMuted ? 'Unmute Microphone' : 'Mute Microphone'}
          aria-label={p.isMicMuted ? 'Unmute Microphone' : 'Mute Microphone'}
        >
          <span
            className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border flex items-center justify-center ${
              p.isMicMuted ? 'border-[#FF6B63]/40' : 'border-white/55 bg-white/10'
            }`}
          >
            {p.isMicMuted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6 stroke-[2.2]" />}
          </span>
        </button>

        <div className="flex-1 h-13 sm:h-14 pl-9 pr-3 rounded-full bg-[#181A1F]/88 border border-white/18 shadow-[0_14px_40px_rgba(0,0,0,0.72)] flex items-center gap-1.5 sm:gap-2">
          <input
            type="text"
            value={p.liveTextInput}
            onChange={(e) => p.setLiveTextInput(e.target.value)}
            placeholder="Enter command or ask J.A.R.V.I.S..."
            className="flex-1 min-w-0 bg-transparent text-sm text-[#F5F2EB] placeholder-[#9CA3AF] focus:outline-none font-sans tracking-wide"
          />

          <button
            type="submit"
            disabled={!p.liveTextInput.trim()}
            className="p-2 rounded-full text-[#C8C2B4] hover:text-[#FFD54F] disabled:opacity-35 transition-colors cursor-pointer shrink-0"
            title="Send command or search"
            aria-label="Send command"
          >
            <Send className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => (p.isCameraOn ? p.stopCameraVision() : p.startCameraVision(p.cameraFacingMode))}
            className={`p-2 rounded-full transition-colors cursor-pointer shrink-0 ${
              p.isCameraOn ? 'text-[#FFD54F] bg-[#FFB000]/15' : 'text-[#C8C2B4] hover:text-[#FFD54F]'
            }`}
            title="Toggle Camera Vision"
            aria-label="Toggle Camera Vision"
          >
            {p.isCameraOn ? <Video className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => (p.isScreenSharing ? p.stopScreenVision() : p.startScreenVision(false))}
            className={`hidden sm:inline-flex p-2 rounded-full transition-colors cursor-pointer shrink-0 ${
              p.isScreenSharing ? 'text-[#FFD54F] bg-[#FFB000]/15' : 'text-[#C8C2B4] hover:text-[#FFD54F]'
            }`}
            title="Share Screen"
            aria-label="Share Screen"
          >
            {p.isScreenSharing ? <MonitorOff className="w-4 h-4" /> : <Monitor className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => {
              p.setShowSettingsDrawer(false);
              p.setShowAlarmsPanel((v) => !v);
            }}
            className={`relative hidden sm:inline-flex p-2 rounded-full transition-colors cursor-pointer shrink-0 ${
              p.showAlarmsPanel ? 'text-[#FFD54F] bg-[#FFB000]/15' : 'text-[#C8C2B4] hover:text-[#FFD54F]'
            }`}
            title="Alarms & Timers"
            aria-label="Alarms and Timers"
          >
            <Bell className="w-4 h-4" />
            {activeAlarms.length > 0 && (
              <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#FFD54F]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              p.setShowAlarmsPanel(false);
              p.setShowSettingsDrawer((v) => !v);
            }}
            className={`p-2 rounded-full transition-colors cursor-pointer shrink-0 ${
              p.showSettingsDrawer ? 'text-[#FFD54F] bg-[#FFB000]/15' : 'text-[#C8C2B4] hover:text-[#FFD54F]'
            }`}
            title="Audio & Live Settings"
            aria-label="Audio and Live Settings"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>
      </form>

      {/* Full-Resolution Search Picture Lightbox */}
      {p.selectedPreviewImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/88"
          onClick={() => p.setSelectedPreviewImage(null)}
        >
          <div
            className="relative max-w-3xl w-full rounded-2xl bg-[#101216] border border-[#FFB000]/45 overflow-hidden shadow-[0_24px_70px_rgba(0,0,0,0.9)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-white/10">
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#FFD54F] truncate">
                  {p.selectedPreviewImage.description || p.selectedPreviewImage.query || 'Search Image'}
                </div>
                {p.selectedPreviewImage.query && (
                  <div className="text-[10px] text-[#9CA3AF] truncate">
                    Search: {p.selectedPreviewImage.query}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {p.selectedPreviewImage.sourceUrl && (
                  <a
                    href={p.selectedPreviewImage.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded-lg bg-[#FFB000]/15 border border-[#FFB000]/45 text-[11px] text-[#FFD54F] flex items-center gap-1"
                  >
                    <span>Source</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => p.setSelectedPreviewImage(null)}
                  className="p-1.5 rounded-lg bg-[#181A20] text-[#E5DEC9] hover:text-[#FFD54F] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[72vh] overflow-hidden">
              <img
                src={p.selectedPreviewImage.url}
                alt={p.selectedPreviewImage.description || 'Search preview'}
                referrerPolicy="no-referrer"
                className="max-h-[72vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
