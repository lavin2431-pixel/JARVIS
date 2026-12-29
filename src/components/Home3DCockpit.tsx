import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Home3DAnchors, Home3DScene, HomeOrbMode } from './Home3DScene';
import { JarvisSettings, Message, Persona } from '../types';
import { UserProfile } from '../types/auth';
import { getClientSystemTelemetry, SystemTelemetryData } from '../utils/systemTelemetry';
import { safeFetchJson } from '../utils/safeFetch';
import { audioManager } from '../utils/audio';
import {
  Camera,
  ClipboardList,
  Cloud,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSun,
  Cpu,
  ExternalLink,
  FileText,
  FileUp,
  Hand,
  History,
  Laptop,
  List,
  Lock,
  Mic,
  Monitor,
  MoreHorizontal,
  Moon,
  Palette,
  Radio,
  ScanEye,
  Send,
  Settings,
  Shield,
  ShieldCheck,
  Smartphone,
  Snowflake,
  Sun,
  Trash2,
  Wrench,
  X,
  Download,
  MessageSquare,
} from 'lucide-react';

export interface Home3DCockpitProps {
  messages: Message[];
  persona: Persona;
  settings: JarvisSettings;
  currentUser?: UserProfile | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isLiveVoiceOpen: boolean;
  isPrivacyMuted: boolean;
  isLaptopConnected: boolean;
  isAndroidConnected: boolean;
  statusPillText: string;
  latestTelemetry?: SystemTelemetryData | null;
  memoryCount: number;
  stagedAttachment: {
    data: string;
    url: string;
    mimeType: string;
    name: string;
  } | null;
  onClearStagedAttachment: () => void;
  onUploadFile: (file: {
    name: string;
    mimeType: string;
    base64?: string;
    textContent?: string;
  }) => void;
  onSendMessage: (text: string, image?: { data: string; mimeType: string; name: string }) => void;
  onOpenDevices: () => void;
  onOpenDiagnostics: () => void;
  onOpenDefense: () => void;
  onOpenAdmin: () => void;
  onOpenCamera: () => void;
  onOpenScreen: () => void;
  onOpenHandGestures?: () => void;
  onOpenLiveVoice: () => void;
  onOpenMemoryVault: () => void;
  onOpenProtocols: () => void;
  onOpenUtilities: () => void;
  onOpenSidebar: () => void;
  onOpenArcCustomizer: () => void;
  onNewConversation: () => void;
  onClearConversation: () => void;
  onExportConversation: () => void;
  onLockWorkstation: () => void;
  diagnosticsAlertFlash?: boolean;
  onScanScreen?: () => void;
  onReadClipboard?: () => void;
  onSystemBriefing?: () => void;
  isProactiveBusy?: boolean;
}

interface WeatherData {
  tempC: number | null;
  conditionCode: number;
  conditionLabel: string;
  isDay: boolean;
}

interface RealMetrics {
  cpuPct: number;
  memPct: number;
  netMbps: number;
  netDisplay: string;
  netUnit: string;
  pingMs: number;
  batteryPct: number | null;
  online: boolean;
  cpuHistory: number[];
  memHistory: number[];
}

function describeWmo(code: number): string {
  if (code === 0) return 'CLEAR SKY';
  if (code === 1) return 'MAINLY CLEAR';
  if (code === 2) return 'PARTLY CLOUDY';
  if (code === 3) return 'OVERCAST';
  if (code === 45 || code === 48) return 'FOG';
  if (code >= 51 && code <= 57) return 'DRIZZLE';
  if (code >= 61 && code <= 67) return 'RAIN';
  if (code >= 71 && code <= 77) return 'SNOW';
  if (code >= 80 && code <= 86) return 'SHOWERS';
  if (code >= 95) return 'STORM';
  return 'AMBIENT';
}

const WeatherIcon: React.FC<{ code: number; isDay: boolean; className?: string }> = ({
  code,
  isDay,
  className = 'w-5 h-5 text-[#FFD54F]',
}) => {
  if (code >= 95) return <CloudLightning className={className} />;
  if (code >= 71 && code <= 77) return <Snowflake className={className} />;
  if (code >= 51 && code <= 67) return <CloudRain className={className} />;
  if (code >= 80 && code <= 86) return <CloudRain className={className} />;
  if (code === 3 || code === 45 || code === 48) return <Cloud className={className} />;
  if (code === 1 || code === 2) return isDay ? <CloudSun className={className} /> : <CloudMoon className={className} />;
  return isDay ? <Sun className={className} /> : <Moon className={className} />;
};

function formatUtcClock(date: Date): string {
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss} UTC`;
}

export const Home3DCockpit: React.FC<Home3DCockpitProps> = ({
  messages,
  persona,
  settings,
  currentUser,
  isAuthenticated,
  isLoading,
  isLiveVoiceOpen,
  isPrivacyMuted,
  isLaptopConnected,
  isAndroidConnected,
  statusPillText,
  latestTelemetry,
  memoryCount,
  stagedAttachment,
  onClearStagedAttachment,
  onUploadFile,
  onSendMessage,
  onOpenDevices,
  onOpenDiagnostics,
  onOpenDefense,
  onOpenAdmin,
  onOpenCamera,
  onOpenScreen,
  onOpenHandGestures,
  onOpenLiveVoice,
  onOpenMemoryVault,
  onOpenProtocols,
  onOpenUtilities,
  onOpenSidebar,
  onOpenArcCustomizer,
  onNewConversation,
  onClearConversation,
  onExportConversation,
  onLockWorkstation,
  diagnosticsAlertFlash = false,
  onScanScreen,
  onReadClipboard,
  onSystemBriefing,
  isProactiveBusy = false,
}) => {
  const [utcTime, setUtcTime] = useState<string>(() => formatUtcClock(new Date()));
  const [commandInput, setCommandInput] = useState<string>('');
  const [micHovered, setMicHovered] = useState<boolean>(false);
  const [showMoreMenu, setShowMoreMenu] = useState<boolean>(false);
  const [mobileChatOpen, setMobileChatOpen] = useState<boolean>(false);

  const [weather, setWeather] = useState<WeatherData>({
    tempC: null,
    conditionCode: 3,
    conditionLabel: 'CALIBRATING',
    isDay: true,
  });

  const [metrics, setMetrics] = useState<RealMetrics>({
    cpuPct: 0,
    memPct: 0,
    netMbps: 0,
    netDisplay: '—',
    netUnit: 'Mbps',
    pingMs: 0,
    batteryPct: null,
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    cpuHistory: [16, 22, 18, 28, 24, 30, 22, 26, 20, 29, 24, 28],
    memHistory: [14, 15, 16, 15, 17, 16, 18, 17, 16, 17, 16, 16],
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  // Refs for zero-re-render 3D-projected SVG leader lines & floating anchors
  const leaderSvgRef = useRef<SVGSVGElement | null>(null);
  const trLineRef = useRef<SVGPolylineElement | null>(null);
  const trDotRef = useRef<SVGCircleElement | null>(null);
  const trLabelRef = useRef<HTMLDivElement | null>(null);
  const blLineRef = useRef<SVGPolylineElement | null>(null);
  const blDotRef = useRef<SVGCircleElement | null>(null);
  const blLabelRef = useRef<HTMLDivElement | null>(null);
  const micBtnRef = useRef<HTMLButtonElement | null>(null);
  const visor3DRef = useRef<HTMLDivElement | null>(null);
  const chat3DRef = useRef<HTMLElement | null>(null);
  const command3DRef = useRef<HTMLFormElement | null>(null);

  // Sync smooth WebGL orbit/pointer tilt directly to 3D DOM planes (zero React re-renders)
  const handleTiltUpdate = useCallback((yaw: number, pitch: number) => {
    const isDesktop = window.innerWidth >= 1024;
    if (visor3DRef.current && isDesktop) {
      visor3DRef.current.style.transform = `perspective(1450px) rotateX(${(6.5 - pitch * 14).toFixed(2)}deg) rotateY(${(yaw * 9).toFixed(2)}deg) translateZ(0px)`;
    }
    if (chat3DRef.current && isDesktop) {
      chat3DRef.current.style.transform = `perspective(1450px) rotateY(${(-5.5 + yaw * 8).toFixed(2)}deg) rotateX(${(-pitch * 6).toFixed(2)}deg) translateZ(10px)`;
    } else if (chat3DRef.current && !isDesktop) {
      chat3DRef.current.style.transform = '';
    }
    if (command3DRef.current && isDesktop) {
      command3DRef.current.style.transform = `perspective(1200px) rotateX(${(8.5 - pitch * 8).toFixed(2)}deg) rotateY(${(yaw * 6).toFixed(2)}deg)`;
    } else if (command3DRef.current && !isDesktop) {
      command3DRef.current.style.transform = '';
    }
  }, []);

  // Real ticking UTC clock
  useEffect(() => {
    const id = window.setInterval(() => setUtcTime(formatUtcClock(new Date())), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Close `...` menu on outside click
  useEffect(() => {
    if (!showMoreMenu) return;
    const onDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [showMoreMenu]);

  // Auto-scroll Activity & Chat on new message
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isLoading]);

  // Real Local Weather (privacy-masked via /api/weather)
  useEffect(() => {
    let active = true;
    const apply = (d: any) => {
      if (!active || typeof d?.tempC !== 'number') return;
      const code = Number(d.conditionCode ?? 3);
      setWeather({
        tempC: Math.round(d.tempC),
        conditionCode: code,
        conditionLabel: (d.conditionLabel || describeWmo(code)).toUpperCase(),
        isDay: d.isDay !== false,
      });
    };

    const loadWeather = async () => {
      try {
        if ('geolocation' in navigator) {
          const gotGps = await new Promise<boolean>((resolve) => {
            navigator.geolocation.getCurrentPosition(
              async (pos) => {
                const res = await safeFetchJson<any>(
                  `/api/weather?lat=${encodeURIComponent(pos.coords.latitude)}&lon=${encodeURIComponent(pos.coords.longitude)}`
                );
                if (res.ok && res.data?.success) {
                  apply(res.data);
                  resolve(true);
                } else {
                  resolve(false);
                }
              },
              () => resolve(false),
              { timeout: 3500, maximumAge: 600000 }
            );
          });
          if (gotGps) return;
        }
      } catch {}
      const ipRes = await safeFetchJson<any>('/api/weather');
      if (ipRes.ok && ipRes.data?.success) apply(ipRes.data);
    };

    loadWeather();
    const id = window.setInterval(loadWeather, 10 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  // Real System Telemetry (CPU / MEM / NET / Battery / Ping)
  useEffect(() => {
    let active = true;
    const sample = async () => {
      try {
        const startPing = performance.now();
        const data = latestTelemetry || (await getClientSystemTelemetry());
        const pingMs = Math.max(1, Math.round(performance.now() - startPing));
        if (!active) return;

        let cpuPct = 18;
        if (data.serverHost && data.serverHost.cpuCores > 0) {
          const load = data.serverHost.loadAvg?.[0] ?? 0.4;
          cpuPct = Math.max(6, Math.min(98, Math.round((load / data.serverHost.cpuCores) * 100)));
        } else {
          // Real main-thread + active task pressure estimate
          const loadBias = isLoading ? 34 : isLiveVoiceOpen ? 22 : 12;
          const memRatio = data.jsHeapUsedMb && data.jsHeapLimitMb ? (data.jsHeapUsedMb / data.jsHeapLimitMb) * 40 : 0;
          cpuPct = Math.max(8, Math.min(94, Math.round(loadBias + memRatio + (pingMs > 40 ? 12 : 4))));
        }

        let memPct = 18;
        if (typeof data.serverHost?.memUsagePercent === 'number' && data.serverHost.memUsagePercent > 0) {
          memPct = Math.max(6, Math.min(98, Math.round(data.serverHost.memUsagePercent)));
        } else if (data.jsHeapUsedMb && data.jsHeapLimitMb) {
          memPct = Math.max(8, Math.min(96, Math.round((data.jsHeapUsedMb / data.jsHeapLimitMb) * 100)));
        }

        const dl = data.networkDownlinkMb;
        let netMbps = 0;
        let netDisplay = '—';
        let netUnit = 'Mbps';
        if (typeof dl === 'number' && dl > 0) {
          netMbps = dl;
          if (dl >= 1000) {
            netDisplay = (dl / 1000).toFixed(1);
            netUnit = 'Gbps';
          } else {
            netDisplay = String(Math.round(dl));
            netUnit = 'Mbps';
          }
        } else if (data.online) {
          netMbps = 10;
          netDisplay = '10';
          netUnit = 'Mbps';
        } else {
          netDisplay = '0';
          netUnit = 'OFF';
        }

        const batt =
          typeof data.batteryLevel === 'number' && Number.isFinite(data.batteryLevel)
            ? Math.round(data.batteryLevel)
            : null;

        setMetrics((prev) => ({
          cpuPct,
          memPct,
          netMbps,
          netDisplay,
          netUnit,
          pingMs,
          batteryPct: batt,
          online: data.online !== false,
          cpuHistory: [...prev.cpuHistory.slice(-17), cpuPct],
          memHistory: [...prev.memHistory.slice(-17), memPct],
        }));
      } catch {}
    };

    sample();
    const id = window.setInterval(sample, 4000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [latestTelemetry, isLoading, isLiveVoiceOpen]);

  // Zero-re-render 3D anchor updates
  const handleAnchorsUpdate = useCallback((a: Home3DAnchors) => {
    if (leaderSvgRef.current) {
      leaderSvgRef.current.setAttribute('viewBox', `0 0 ${a.width} ${a.height}`);
    }
    const isNarrow = a.width < 900;
    const hideRightLabel = a.width < 1100;

    if (trLineRef.current && trDotRef.current && trLabelRef.current) {
      if (hideRightLabel) {
        trLineRef.current.style.opacity = '0';
        trDotRef.current.style.opacity = '0';
        trLabelRef.current.style.opacity = '0';
      } else {
        const elbowX = Math.min(a.width - 375, a.coreTopRight.dotX + 34);
        const endX = Math.min(a.width - 355, elbowX + 58);
        const topY = Math.max(205, a.coreTopRight.y);
        trLineRef.current.setAttribute('points', `${a.coreTopRight.dotX},${a.coreTopRight.dotY} ${elbowX},${topY} ${endX},${topY}`);
        trDotRef.current.setAttribute('cx', String(a.coreTopRight.dotX));
        trDotRef.current.setAttribute('cy', String(a.coreTopRight.dotY));
        trLineRef.current.style.opacity = '0.85';
        trDotRef.current.style.opacity = '1';
        trLabelRef.current.style.opacity = '1';
        trLabelRef.current.style.transform = `translate3d(${endX + 8}px, ${topY - 12}px, 0)`;
      }
    }

    if (blLineRef.current && blDotRef.current && blLabelRef.current) {
      if (isNarrow) {
        blLineRef.current.style.opacity = '0';
        blDotRef.current.style.opacity = '0';
        blLabelRef.current.style.opacity = '0';
      } else {
        const elbowX = Math.max(170, a.coreBottomLeft.dotX - 36);
        const endX = Math.max(115, elbowX - 52);
        const botY = Math.min(a.height - 135, a.coreBottomLeft.y);
        blLineRef.current.setAttribute('points', `${a.coreBottomLeft.dotX},${a.coreBottomLeft.dotY} ${elbowX},${botY} ${endX},${botY}`);
        blDotRef.current.setAttribute('cx', String(a.coreBottomLeft.dotX));
        blDotRef.current.setAttribute('cy', String(a.coreBottomLeft.dotY));
        blLineRef.current.style.opacity = '0.78';
        blDotRef.current.style.opacity = '1';
        blLabelRef.current.style.opacity = '1';
        blLabelRef.current.style.transform = `translate3d(${Math.max(24, endX - 102)}px, ${botY - 14}px, 0)`;
      }
    }

    if (micBtnRef.current) {
      const targetX = a.micPedestal.x;
      const targetY = Math.min(a.height - 96, a.micPedestal.y);
      micBtnRef.current.style.transform = `translate3d(${targetX - 28}px, ${targetY - 28}px, 0)`;
    }
  }, []);

  const orbMode: HomeOrbMode = isLiveVoiceOpen
    ? 'listening'
    : isLoading && settings.useSearch
    ? 'searching'
    : isLoading && settings.useThinking
    ? 'thinking'
    : isLoading
    ? 'speaking'
    : !metrics.online || isPrivacyMuted
    ? 'offline'
    : 'idle';

  const coreStateLabel = isLiveVoiceOpen
    ? '// LIVE VOICE'
    : isLoading && settings.useSearch
    ? '// SEARCHING'
    : isLoading && settings.useThinking
    ? '// THINKING'
    : isLoading
    ? '// PROCESSING'
    : isPrivacyMuted
    ? '// MUTED'
    : '// ACTIVE';

  const handleSubmitCommand = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = commandInput.trim();
    if (!trimmed && !stagedAttachment) return;
    audioManager.playHudChirp('click');
    onSendMessage(trimmed || `Analyze uploaded file: ${stagedAttachment?.name}`);
    setCommandInput('');
    if (window.innerWidth < 1024) {
      setMobileChatOpen(true);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    const isImage = file.type.startsWith('image/');
    const isText =
      file.type.startsWith('text/') ||
      /\.(txt|md|json|csv|js|ts|tsx|py|html|css|xml|log)$/i.test(file.name);

    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (isText) {
        onUploadFile({
          name: file.name,
          mimeType: file.type || 'text/plain',
          textContent: result.slice(0, 12000),
        });
      } else {
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        onUploadFile({
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          base64,
        });
      }
      audioManager.playHudChirp('response');
    };

    if (isText) reader.readAsText(file);
    else reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Net radial arc calculation (semi-arc gauge like image)
  const netPct = Math.max(8, Math.min(100, metrics.netUnit === 'Gbps' ? 92 : Math.round((metrics.netMbps / 50) * 100)));
  const netArcLen = 78.5;
  const netDashOffset = netArcLen - (netPct / 100) * netArcLen;

  // Show last 8 messages in the Activity & Chat drawer (with welcome message if empty)
  const visibleMessages = messages.slice(-14);
  const lastModelIdx = (() => {
    for (let i = visibleMessages.length - 1; i >= 0; i--) {
      if (visibleMessages[i].role === 'model') return i;
    }
    return -1;
  })();

  const isAdmin = isAuthenticated && Boolean(currentUser?.isAdmin);

  return (
    <div className="fixed inset-0 w-screen h-screen overflow-hidden bg-[#030406] text-[#F5F2EB] select-none">
      {/* Hidden File Upload Input */}
      <input
        ref={fileInputRef}
        type="file"
        onChange={handleFileChange}
        className="hidden"
        accept="image/*,.txt,.md,.json,.csv,.js,.ts,.tsx,.py,.html,.css,.pdf,.doc,.docx"
      />

      {/* Full-Viewport 3D WebGL Stage */}
      <Home3DScene
        mode={orbMode}
        micHovered={micHovered}
        onAnchorsUpdate={handleAnchorsUpdate}
        onTiltUpdate={handleTiltUpdate}
        onCoreClick={() => {
          audioManager.playHudChirp('startup');
          onOpenLiveVoice();
        }}
      />

      {/* Live 3D-Projected SVG Leader Lines */}
      <svg
        ref={leaderSvgRef}
        className="fixed inset-0 w-full h-full pointer-events-none z-10"
        preserveAspectRatio="none"
      >
        <polyline
          ref={trLineRef}
          fill="none"
          stroke="rgba(255, 213, 79, 0.72)"
          strokeWidth="1.2"
        />
        <circle ref={trDotRef} r="2.8" fill="#FFD54F" />
        <polyline
          ref={blLineRef}
          fill="none"
          stroke="rgba(255, 213, 79, 0.6)"
          strokeWidth="1.1"
        />
        <circle ref={blDotRef} r="2.5" fill="#FFB830" />
      </svg>

      {/* Top-Right 3D-Anchored Reactor Label */}
      <div
        ref={trLabelRef}
        className="fixed top-0 left-0 pointer-events-none z-10 transition-opacity duration-200 hidden lg:block"
        style={{ opacity: 0 }}
      >
        <div className="text-[15px] font-orbitron font-bold tracking-[0.14em] text-[#F5F2EB] leading-tight">
          J.A.R.V.I.S.
        </div>
        <div className="text-[10px] font-mono-hud tracking-[0.12em] text-[#D7CEB4] leading-snug">
          ARC REACTOR CORE
        </div>
        <div className="text-[10px] font-mono-hud tracking-[0.12em] text-[#FFD54F] leading-snug">
          {coreStateLabel}
        </div>
      </div>

      {/* Bottom-Left 3D-Anchored Micro-Telemetry Readout */}
      <div
        ref={blLabelRef}
        className="fixed top-0 left-0 pointer-events-none z-10 transition-opacity duration-200 hidden md:flex flex-col gap-1 items-end text-right"
        style={{ opacity: 0 }}
      >
        <div className="flex flex-col gap-[3px] w-20 items-end">
          <div className="h-[2px] w-16 bg-[#FFD54F]/80 rounded-full" />
          <div className="h-[2px] w-12 bg-[#FFB830]/60 rounded-full" />
          <div className="h-[2px] w-20 bg-[#FFD54F]/70 rounded-full" />
          <div className="h-[2px] w-9 bg-[#FFB830]/45 rounded-full" />
        </div>
        <div className="text-[9px] font-mono-hud text-[#D7CEB4]/85 tabular-nums tracking-wider">
          {metrics.pingMs}ms · {memoryCount} MEM
          {metrics.batteryPct !== null ? ` · ${metrics.batteryPct}%` : ''}
        </div>
      </div>

      {/* Interactive 3D Glowing Mic Button Floating Directly Over 3D Pedestal */}
      <button
        ref={micBtnRef}
        type="button"
        onMouseEnter={() => setMicHovered(true)}
        onMouseLeave={() => setMicHovered(false)}
        onClick={() => {
          audioManager.playHudChirp('startup');
          onOpenLiveVoice();
        }}
        title="Engage J.A.R.V.I.S. 3D Live Voice Mode"
        className="fixed top-0 left-0 z-20 w-14 h-14 rounded-full flex items-center justify-center cursor-pointer transition-shadow duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD54F]"
        style={{
          transform: 'translate3d(calc(48vw - 28px), calc(84vh - 28px), 0)',
          background:
            'radial-gradient(circle at 40% 35%, rgba(255,244,196,0.95) 0%, rgba(255,184,32,0.88) 48%, rgba(180,105,8,0.72) 100%)',
          boxShadow: micHovered
            ? '0 0 38px rgba(255,200,60,0.95), inset 0 0 12px rgba(255,255,240,0.85)'
            : '0 0 24px rgba(255,180,30,0.72), inset 0 0 8px rgba(255,255,240,0.6)',
        }}
      >
        <Mic className="w-6 h-6 text-[#1A1204]" strokeWidth={2.2} />
      </button>

      {/* ===================================================================== */}
      {/* CURVED PANORAMIC OVERHEAD VISOR BAR (Matches Reference Image!)         */}
      {/* ===================================================================== */}
      <header className="fixed top-0 inset-x-0 z-20 pointer-events-none hud-3d-stage">
        {/* Desktop & Wide Panoramic 3D Curved Visor */}
        <div
          ref={visor3DRef}
          className="hidden lg:block relative w-full h-[188px] hud-3d-plane origin-top"
          style={{ transform: 'perspective(1450px) rotateX(6.5deg)' }}
        >
          {/* Curved Golden Neon Visor Rim SVG with Animated Traveling Beam */}
          <svg
            viewBox="0 0 1440 194"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            <defs>
              <linearGradient id="visorGoldRim" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="rgba(255,184,32,0.25)" />
                <stop offset="20%" stopColor="rgba(255,215,96,0.95)" />
                <stop offset="50%" stopColor="rgba(255,244,180,1)" />
                <stop offset="80%" stopColor="rgba(255,215,96,0.95)" />
                <stop offset="100%" stopColor="rgba(255,184,32,0.25)" />
              </linearGradient>
              <linearGradient id="visorGlass" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="rgba(16,18,24,0.95)" />
                <stop offset="100%" stopColor="rgba(8,10,14,0.84)" />
              </linearGradient>
              <linearGradient id="wingGlass" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="rgba(28,28,34,0.88)" />
                <stop offset="55%" stopColor="rgba(12,14,19,0.9)" />
                <stop offset="100%" stopColor="rgba(7,8,12,0.94)" />
              </linearGradient>
              <filter id="goldSoftGlow" x="-20%" y="-40%" width="140%" height="180%">
                <feGaussianBlur stdDeviation="3.8" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Main Upper Curved Visor Band */}
            <path d="M 0,0 L 1440,0 L 1440,24 Q 720,108 0,24 Z" fill="url(#visorGlass)" />
            <path
              d="M 0,24 Q 720,108 1440,24"
              fill="none"
              stroke="url(#visorGoldRim)"
              strokeWidth="2.6"
              filter="url(#goldSoftGlow)"
            />
            {/* Animated Traveling Energy Pulse Along Curved Visor */}
            <path
              d="M 0,24 Q 720,108 1440,24"
              fill="none"
              stroke="#FFF6CE"
              strokeWidth="3.2"
              strokeLinecap="round"
              filter="url(#goldSoftGlow)"
              className="hud-visor-beam"
            />
            <path
              d="M 38,18 Q 720,94 1402,18"
              fill="none"
              stroke="rgba(255,213,95,0.34)"
              strokeWidth="1"
            />

            {/* Left Angled 3D Wing Backing */}
            <path
              d="M 40,42 L 420,76 L 444,164 Q 444,178 426,179 L 76,166 Q 60,164 56,150 L 32,60 Q 30,44 40,42 Z"
              fill="url(#wingGlass)"
              stroke="rgba(255,213,79,0.52)"
              strokeWidth="1.4"
              filter="url(#goldSoftGlow)"
            />
            {/* Inner specular top bevel */}
            <path
              d="M 52,48 L 414,80"
              fill="none"
              stroke="rgba(255,244,196,0.4)"
              strokeWidth="1"
            />

            {/* Center 3D Trapezoid Command Deck Backing */}
            <path
              d="M 432,76 L 1008,76 L 972,162 Q 964,176 946,176 L 494,176 Q 476,176 468,162 Z"
              fill="url(#wingGlass)"
              stroke="rgba(255,213,79,0.62)"
              strokeWidth="1.6"
              filter="url(#goldSoftGlow)"
            />
            <path
              d="M 444,80 L 996,80"
              fill="none"
              stroke="rgba(255,244,196,0.45)"
              strokeWidth="1"
            />

            {/* Right Symmetrical 3D Wing Backing */}
            <path
              d="M 1020,76 L 1400,42 Q 1410,44 1408,60 L 1384,150 Q 1380,164 1364,166 L 1014,179 Q 996,178 996,164 Z"
              fill="url(#wingGlass)"
              stroke="rgba(255,213,79,0.42)"
              strokeWidth="1.2"
            />
            <path
              d="M 1026,80 L 1388,48"
              fill="none"
              stroke="rgba(255,244,196,0.3)"
              strokeWidth="1"
            />
          </svg>

          {/* Upper Arch Animated Info Strip (True 3-column grid locks center text to exact 50%) */}
          <div className="absolute top-0 inset-x-0 px-7 pt-2 grid grid-cols-[1fr_auto_1fr] items-start gap-4 text-[11px] font-mono-hud">
            {/* Left Identity (angled subtly with visor curve) */}
            <div
              className="flex items-center gap-1.5 xl:gap-2 tracking-[0.1em] xl:tracking-[0.14em] text-[#FFD54F] whitespace-nowrap pt-1 origin-left justify-self-start min-w-0 truncate"
              style={{ transform: 'rotate(1.8deg) translateZ(12px)' }}
            >
              <span className="font-bold drop-shadow-[0_0_8px_rgba(255,190,40,0.6)]">
                J.A.R.V.I.S. MARK VII
              </span>
              <span className="text-[#FFD54F]/55 hidden xl:inline">//</span>
              <span className="text-[#F0E6C8] hidden xl:inline">STARK AI PROTOCOL</span>
              <span className="text-[#FFD54F]/55">//</span>
              <span className={metrics.online ? 'text-[#FFE285]' : 'text-[#FF8A80]'}>
                {metrics.online ? 'SYS ONLINE' : 'OFFLINE'}
              </span>
            </div>

            {/* Center Real System Status (always mathematically centered above trapezoid deck) */}
            <div
              className={`pt-8 text-[12px] font-semibold tracking-[0.06em] truncate max-w-[360px] text-center justify-self-center transition-colors ${
                diagnosticsAlertFlash
                  ? 'text-[#FF8A80] animate-pulse drop-shadow-[0_0_14px_rgba(255,59,48,0.85)]'
                  : 'text-[#FFF8DE] drop-shadow-[0_0_10px_rgba(255,190,40,0.45)]'
              }`}
              style={{ transform: 'translateZ(18px)' }}
            >
              {statusPillText}
            </div>

            {/* Right Animated Equalizer + Live Oscilloscope + Orbital UTC Clock + Drawer */}
            <div
              className="flex items-center gap-3 pt-1 pointer-events-auto origin-right justify-self-end"
              style={{ transform: 'rotate(-1.8deg) translateZ(12px)' }}
            >
              {/* Animated Audio Spectrum Bars */}
              <div className="hidden xl:flex items-end gap-[2px] h-4" aria-hidden="true">
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => (
                  <span
                    key={i}
                    className="hud-eq-bar w-[2px] h-full rounded-full bg-[#FFD54F]"
                    style={{
                      animationDelay: `${(i * 0.11).toFixed(2)}s`,
                      animationDuration: isLoading || isLiveVoiceOpen ? '0.68s' : '1.45s',
                    }}
                  />
                ))}
              </div>

              {/* Animated Amber Telemetry Sparkline */}
              <svg viewBox="0 0 68 18" className="hidden xl:block w-[68px] h-[18px] overflow-visible" aria-hidden="true">
                <path
                  d="M0,12 Q10,4 18,10 T36,6 T54,11 T68,5"
                  fill="none"
                  stroke="rgba(255,213,79,0.28)"
                  strokeWidth="1.2"
                />
                <path
                  d="M0,12 Q10,4 18,10 T36,6 T54,11 T68,5"
                  fill="none"
                  stroke="#FFE285"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  className="hud-spark-pulse"
                />
              </svg>

              {/* Live UTC Clock with Spinning Micro-Orbital Ring */}
              <div className="flex items-center gap-2 tabular-nums text-[12px] font-mono-hud font-bold tracking-[0.1em] text-[#FFD54F] whitespace-nowrap drop-shadow-[0_0_8px_rgba(255,190,40,0.55)]">
                <span className="relative flex items-center justify-center w-3.5 h-3.5">
                  <span
                    className="absolute inset-0 rounded-full border border-[#FFD54F]/60 border-t-[#FFF6CE]"
                    style={{ animation: 'hud-orb-ring-spin 3.2s linear infinite' }}
                  />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#FFD54F]" />
                </span>
                <span>{utcTime}</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  audioManager.playHudChirp('click');
                  onOpenSidebar();
                }}
                title="Open History & System Drawer"
                className="hud-3d-btn w-7 h-7 rounded-lg text-[#FFD54F] flex items-center justify-center cursor-pointer"
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Left 3D Angled Wing: Animated Real Telemetry + Local Weather */}
          <div
            className="absolute left-[4.8%] top-[58px] w-[24.2%] h-[104px] flex flex-col justify-between px-3.5 py-1.5 pointer-events-auto"
            style={{ transform: 'rotateY(11deg) rotateX(3deg) translateZ(16px)' }}
          >
            {/* Top Row: Animated CPU bars | Animated MEM sparkline | NET arc gauge */}
            <div className="grid grid-cols-3 gap-2.5 items-end">
              {/* CPU */}
              <div className="flex flex-col gap-0.5">
                <div className="flex items-end gap-[2px] h-7">
                  {metrics.cpuHistory.slice(-14).map((val, i) => (
                    <span
                      key={i}
                      className="flex-1 rounded-t-[1px] bg-gradient-to-t from-[#B07314] via-[#FFB830] to-[#FFF0B8] hud-eq-bar"
                      style={{
                        height: `${Math.max(18, Math.min(100, val))}%`,
                        animationDelay: `${(i * 0.09).toFixed(2)}s`,
                        animationDuration: '1.9s',
                      }}
                    />
                  ))}
                </div>
                <div className="text-[10px] font-mono-hud text-[#D7CEB4] tabular-nums">
                  CPU: <span className="text-[#FFF3C4] font-bold">{metrics.cpuPct}%</span>
                </div>
              </div>

              {/* MEM */}
              <div className="flex flex-col gap-0.5">
                <svg viewBox="0 0 80 28" className="w-full h-7 overflow-visible">
                  <path
                    d={metrics.memHistory
                      .slice(-12)
                      .map((v, i, arr) => {
                        const x = (i / Math.max(1, arr.length - 1)) * 80;
                        const y = 26 - (Math.max(4, Math.min(96, v)) / 100) * 22;
                        return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                      })
                      .join(' ')}
                    fill="none"
                    stroke="rgba(255,184,48,0.4)"
                    strokeWidth="1.4"
                  />
                  <path
                    d={metrics.memHistory
                      .slice(-12)
                      .map((v, i, arr) => {
                        const x = (i / Math.max(1, arr.length - 1)) * 80;
                        const y = 26 - (Math.max(4, Math.min(96, v)) / 100) * 22;
                        return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                      })
                      .join(' ')}
                    fill="none"
                    stroke="#FFE285"
                    strokeWidth="1.8"
                    className="hud-spark-pulse"
                  />
                  <line x1="0" y1="26" x2="80" y2="26" stroke="rgba(255,213,79,0.22)" strokeWidth="1" />
                </svg>
                <div className="text-[10px] font-mono-hud text-[#D7CEB4] tabular-nums">
                  MEM: <span className="text-[#FFF3C4] font-bold">{metrics.memPct}%</span>
                </div>
              </div>

              {/* NET Semi-Arc Gauge */}
              <div className="flex flex-col items-center gap-0.5">
                <svg viewBox="0 0 60 32" className="w-14 h-7 overflow-visible">
                  <path
                    d="M 5,29 A 25,25 0 0,1 55,29"
                    fill="none"
                    stroke="rgba(255,213,79,0.18)"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 5,29 A 25,25 0 0,1 55,29"
                    fill="none"
                    stroke="#FFD54F"
                    strokeWidth="4.5"
                    strokeLinecap="round"
                    strokeDasharray={netArcLen}
                    strokeDashoffset={netDashOffset}
                    style={{ transition: 'stroke-dashoffset 0.6s cubic-bezier(0.16, 1, 0.3, 1)' }}
                  />
                  <circle cx="30" cy="29" r="2.2" fill="#FFF3C4" />
                </svg>
                <div className="text-[10px] font-mono-hud text-[#D7CEB4] tabular-nums whitespace-nowrap">
                  NET: <span className="text-[#FFF3C4] font-bold">{metrics.netDisplay} {metrics.netUnit}</span>
                </div>
              </div>
            </div>

            {/* Bottom Row: Real Local Weather */}
            <div className="flex items-center gap-2.5 pt-1 border-t border-[#FFD54F]/20">
              <WeatherIcon code={weather.conditionCode} isDay={weather.isDay} className="w-5 h-5 text-[#FFD54F] shrink-0 drop-shadow-[0_0_8px_rgba(255,190,40,0.65)]" />
              <span className="text-[18px] font-bold font-mono-hud tabular-nums text-[#FFF8DE] leading-none">
                {weather.tempC !== null ? `${weather.tempC}°C` : '--°C'}
              </span>
              <span className="text-[9px] font-mono-hud tracking-[0.08em] text-[#D7CEB4] leading-tight truncate">
                LOCAL WEATHER // {weather.conditionLabel}
              </span>
            </div>
          </div>

          {/* Center 3D Trapezoid Command Deck (Mathematically centered — NO double translate!) */}
          <div
            className="absolute left-[31%] w-[38%] top-[74px] h-[96px] flex flex-col items-center justify-center gap-2 pointer-events-auto"
            style={{ transform: 'rotateX(6deg) translateZ(20px)' }}
          >
            {/* Row 1: Devices | Diagnostics | Defense | (Admin - ONLY for verified Admin) */}
            <div className="flex items-center justify-center gap-1.5 xl:gap-2.5 w-full">
              <button
                type="button"
                onClick={() => {
                  audioManager.playHudChirp('click');
                  onOpenDevices();
                }}
                className={`hud-3d-btn px-2.5 xl:px-3.5 py-1.5 rounded-lg text-[10.5px] xl:text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  isLaptopConnected || isAndroidConnected ? '!border-emerald-400/80 text-emerald-300' : 'text-[#F5F2EB]'
                }`}
              >
                {isAndroidConnected && !isLaptopConnected ? (
                  <Smartphone className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Laptop className="w-3.5 h-3.5 shrink-0 text-[#FFD54F]" />
                )}
                <span>Devices</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  audioManager.playHudChirp('click');
                  onOpenDiagnostics();
                }}
                className={`hud-3d-btn px-2.5 xl:px-3.5 py-1.5 rounded-lg text-[10.5px] xl:text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  diagnosticsAlertFlash
                    ? '!border-[#FF3B30] text-[#FF8A80] animate-pulse shadow-[0_0_18px_rgba(255,59,48,0.65)]'
                    : 'text-[#F5F2EB]'
                }`}
              >
                <Wrench className={`w-3.5 h-3.5 shrink-0 ${diagnosticsAlertFlash ? 'text-[#FF3B30]' : 'text-[#FFD54F]'}`} />
                <span>Diagnostics</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  audioManager.playHudChirp('click');
                  onOpenDefense();
                }}
                className={`hud-3d-btn px-2.5 xl:px-3.5 py-1.5 rounded-lg text-[10.5px] xl:text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  isPrivacyMuted ? '!border-[#FF3B30] text-[#FF8A80]' : 'text-[#F5F2EB]'
                }`}
              >
                <Shield className="w-3.5 h-3.5 shrink-0 text-[#FFD54F]" />
                <span>Defense</span>
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    audioManager.playHudChirp('engage');
                    onOpenAdmin();
                  }}
                  className="hud-3d-btn px-2.5 xl:px-3.5 py-1.5 rounded-lg text-[10.5px] xl:text-[11px] font-bold flex items-center justify-center gap-1.5 !border-[#FFD54F]/80 text-[#FFD54F] cursor-pointer whitespace-nowrap"
                  title="Open Admin Dashboard"
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Admin</span>
                </button>
              )}
            </div>

            {/* Row 2: Camera | Screen | Gestures | Live Voice */}
            <div className="flex items-center justify-center gap-1.5 xl:gap-2.5 w-full">
              <button
                type="button"
                onClick={() => {
                  audioManager.playHudChirp('click');
                  onOpenCamera();
                }}
                className="hud-3d-btn px-2.5 xl:px-3.5 py-1.5 rounded-lg text-[10.5px] xl:text-[11px] font-semibold flex items-center justify-center gap-1.5 text-[#F5F2EB] cursor-pointer whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5 shrink-0 text-[#FFD54F]" />
                <span>Camera</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  audioManager.playHudChirp('click');
                  onOpenScreen();
                }}
                className="hud-3d-btn px-2.5 xl:px-3.5 py-1.5 rounded-lg text-[10.5px] xl:text-[11px] font-semibold flex items-center justify-center gap-1.5 text-[#F5F2EB] cursor-pointer whitespace-nowrap"
              >
                <Monitor className="w-3.5 h-3.5 shrink-0 text-[#FFD54F]" />
                <span>Screen</span>
              </button>

              {onOpenHandGestures && (
                <button
                  type="button"
                  onClick={() => {
                    audioManager.playHudChirp('engage');
                    onOpenHandGestures();
                  }}
                  className="hud-3d-btn px-2.5 xl:px-3.5 py-1.5 rounded-lg text-[10.5px] xl:text-[11px] font-semibold flex items-center justify-center gap-1.5 text-[#F5F2EB] cursor-pointer whitespace-nowrap"
                  title="3D Hand Gesture Laptop Control"
                >
                  <Hand className="w-3.5 h-3.5 shrink-0 text-[#FFD54F]" />
                  <span>Gestures</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  audioManager.playHudChirp('startup');
                  onOpenLiveVoice();
                }}
                className={`hud-3d-btn px-2.5 xl:px-3.5 py-1.5 rounded-lg text-[10.5px] xl:text-[11px] font-bold flex items-center justify-center gap-1.5 !border-[#FFD54F]/75 cursor-pointer whitespace-nowrap ${
                  isLiveVoiceOpen ? 'text-[#FFF6CE]' : 'text-[#FFD54F]'
                }`}
              >
                <Radio className="w-3.5 h-3.5 shrink-0" />
                <span>Live Voice</span>
              </button>
            </div>
          </div>

          {/* Right 3D Angled Wing: Symmetrical Live Telemetry Scope */}
          <div
            className="absolute right-[4.8%] top-[58px] w-[24.2%] h-[90px] flex flex-col justify-between px-3.5 py-1.5 pointer-events-none"
            style={{ transform: 'rotateY(-11deg) rotateX(3deg) translateZ(14px)' }}
          >
            <div className="flex items-center justify-between text-[10px] font-mono-hud text-[#D7CEB4]">
              <span className="tracking-[0.1em] text-[#FFD54F]">NEURAL LINK</span>
              <span className="tabular-nums text-[#FFF3C4] font-semibold">
                {metrics.pingMs} ms
              </span>
            </div>
            <svg viewBox="0 0 180 28" className="w-full h-7 overflow-visible" aria-hidden="true">
              <path
                d="M0,14 C18,4 28,24 46,14 C64,4 74,24 92,14 C110,4 120,24 138,14 C156,4 166,24 180,14"
                fill="none"
                stroke="rgba(255,213,79,0.22)"
                strokeWidth="1.2"
              />
              <path
                d="M0,14 C18,4 28,24 46,14 C64,4 74,24 92,14 C110,4 120,24 138,14 C156,4 166,24 180,14"
                fill="none"
                stroke="#FFD54F"
                strokeWidth="1.7"
                className="hud-spark-pulse"
              />
            </svg>
            <div className="flex items-center justify-between text-[9px] font-mono-hud text-[#D7CEB4]/90 tabular-nums">
              <span>{memoryCount} MEMORIES</span>
              <span>{metrics.batteryPct !== null ? `PWR ${metrics.batteryPct}%` : isLaptopConnected || isAndroidConnected ? 'DEVICE LINKED' : 'STANDBY'}</span>
            </div>
          </div>
        </div>

        {/* Compact Mobile / Tablet Header */}
        <div className="lg:hidden px-3 pt-2.5 flex flex-col gap-2 pointer-events-auto">
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#0D0F14]/94 border border-[#FFD54F]/50 shadow-[0_8px_24px_rgba(0,0,0,0.8)]">
            <div className="min-w-0">
              <div className="text-[11px] font-mono-hud font-bold tracking-[0.1em] text-[#FFD54F] truncate">
                J.A.R.V.I.S. MARK VII
              </div>
              <div className="text-[10px] text-[#D7CEB4] truncate tabular-nums">
                {weather.tempC !== null ? `${weather.tempC}°C ${weather.conditionLabel}` : 'SYSTEMS READY'} · {utcTime}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setMobileChatOpen(true)}
                className="hud-3d-btn px-2.5 py-1.5 rounded-lg text-[#FFD54F] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Chat</span>
              </button>
              <button
                type="button"
                onClick={onOpenSidebar}
                className="hud-3d-btn w-8 h-8 rounded-lg text-[#FFD54F] flex items-center justify-center cursor-pointer"
                title="Menu"
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            <button onClick={onOpenDevices} className="hud-3d-btn shrink-0 px-2.5 py-1 rounded-lg text-[11px] text-[#F5F2EB] flex items-center gap-1">
              <Laptop className="w-3 h-3 text-[#FFD54F]" /> Devices
            </button>
            <button onClick={onOpenDiagnostics} className="hud-3d-btn shrink-0 px-2.5 py-1 rounded-lg text-[11px] text-[#F5F2EB] flex items-center gap-1">
              <Wrench className="w-3 h-3 text-[#FFD54F]" /> Diagnostics
            </button>
            <button onClick={onOpenDefense} className="hud-3d-btn shrink-0 px-2.5 py-1 rounded-lg text-[11px] text-[#F5F2EB] flex items-center gap-1">
              <Shield className="w-3 h-3 text-[#FFD54F]" /> Defense
            </button>
            {isAdmin && (
              <button onClick={onOpenAdmin} className="hud-3d-btn shrink-0 px-2.5 py-1 rounded-lg !border-[#FFD54F]/80 text-[11px] text-[#FFD54F] font-semibold flex items-center gap-1">
                <ShieldCheck className="w-3 h-3" /> Admin
              </button>
            )}
            <button onClick={onOpenCamera} className="hud-3d-btn shrink-0 px-2.5 py-1 rounded-lg text-[11px] text-[#F5F2EB] flex items-center gap-1">
              <Camera className="w-3 h-3 text-[#FFD54F]" /> Camera
            </button>
            <button onClick={onOpenScreen} className="hud-3d-btn shrink-0 px-2.5 py-1 rounded-lg text-[11px] text-[#F5F2EB] flex items-center gap-1">
              <Monitor className="w-3 h-3 text-[#FFD54F]" /> Screen
            </button>
            {onOpenHandGestures && (
              <button onClick={onOpenHandGestures} className="hud-3d-btn shrink-0 px-2.5 py-1 rounded-lg text-[11px] text-[#F5F2EB] flex items-center gap-1">
                <Hand className="w-3 h-3 text-[#FFD54F]" /> Gestures
              </button>
            )}
            <button onClick={onOpenLiveVoice} className="hud-3d-btn shrink-0 px-2.5 py-1 rounded-lg !border-[#FFD54F]/70 text-[11px] text-[#FFD54F] font-semibold flex items-center gap-1">
              <Radio className="w-3 h-3" /> Live
            </button>
          </div>
        </div>
      </header>

      {/* ===================================================================== */}
      {/* RIGHT FLOATING "ACTIVITY & CHAT" GLASS PANEL                           */}
      {/* ===================================================================== */}
      <aside
        ref={chat3DRef}
        className={`${
          mobileChatOpen ? 'fixed inset-x-3 bottom-20 top-24 z-40 flex' : 'hidden lg:flex fixed right-5 top-[158px] bottom-24 w-[294px] xl:w-[322px] z-30'
        } flex-col rounded-2xl bg-[#0C0E13]/92 border border-[#FFD54F]/42 shadow-[0_14px_0_-6px_rgba(4,5,8,0.85),0_28px_68px_rgba(0,0,0,0.9),0_0_24px_rgba(255,176,0,0.16),inset_0_1px_0_rgba(255,238,170,0.28)] overflow-hidden hud-3d-plane origin-right`}
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-4 py-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <h2 className="text-[14px] font-semibold text-[#F5F2EB] tracking-wide">
              Activity &amp; Chat
            </h2>
          </div>

          <div className="flex items-center gap-1 relative" ref={moreMenuRef}>
            <button
              type="button"
              onClick={() => setShowMoreMenu((v) => !v)}
              title="More options"
              className="w-7 h-7 rounded-lg hover:bg-white/10 text-[#D7CEB4] hover:text-[#FFD54F] flex items-center justify-center cursor-pointer transition-colors"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
            {mobileChatOpen && (
              <button
                type="button"
                onClick={() => setMobileChatOpen(false)}
                className="lg:hidden w-7 h-7 rounded-lg hover:bg-white/10 text-[#D7CEB4] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}

            {showMoreMenu && (
              <div className="absolute right-0 top-8 w-48 rounded-xl bg-[#11131A] border border-[#FFD54F]/40 shadow-[0_16px_40px_rgba(0,0,0,0.9)] py-1.5 z-50 text-xs">
                <button
                  type="button"
                  onClick={() => { setShowMoreMenu(false); onNewConversation(); }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#FFB000]/15 text-[#F5F2EB] flex items-center gap-2 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-[#FFD54F]" /> New Chat
                </button>
                <button
                  type="button"
                  onClick={() => { setShowMoreMenu(false); onOpenSidebar(); }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#FFB000]/15 text-[#F5F2EB] flex items-center gap-2 cursor-pointer"
                >
                  <History className="w-3.5 h-3.5 text-[#FFD54F]" /> Chat History
                </button>
                <button
                  type="button"
                  onClick={() => { setShowMoreMenu(false); onOpenUtilities(); }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#FFB000]/15 text-[#F5F2EB] flex items-center gap-2 cursor-pointer"
                >
                  <Settings className="w-3.5 h-3.5 text-[#FFD54F]" /> Utilities &amp; Settings
                </button>
                <button
                  type="button"
                  onClick={() => { setShowMoreMenu(false); onOpenArcCustomizer(); }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#FFB000]/15 text-[#F5F2EB] flex items-center gap-2 cursor-pointer"
                >
                  <Palette className="w-3.5 h-3.5 text-[#FFD54F]" /> Customize Reactor
                </button>
                <button
                  type="button"
                  onClick={() => { setShowMoreMenu(false); onExportConversation(); }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#FFB000]/15 text-[#F5F2EB] flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#FFD54F]" /> Export Transcript
                </button>
                <button
                  type="button"
                  onClick={() => { setShowMoreMenu(false); onClearConversation(); }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#FF3B30]/15 text-[#FF8A80] flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear Chat
                </button>
                <div className="my-1 border-t border-white/10" />
                <button
                  type="button"
                  onClick={() => { setShowMoreMenu(false); onLockWorkstation(); }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#FFB000]/15 text-[#FFD54F] flex items-center gap-2 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" /> Lock Workstation
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Real Scrolling Message Feed */}
        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5 text-[12px] leading-relaxed select-text">
          {visibleMessages.length === 0 ? (
            <div className="rounded-xl bg-[#161922]/80 border border-white/10 px-3 py-2.5 text-[#E5DEC9]">
              <span className="font-bold text-[#FFD54F]">J.A.R.V.I.S.: </span>
              Welcome back, {currentUser?.name || 'Sir'}. The system is fully operational and awaiting your next directive.
            </div>
          ) : (
            visibleMessages.map((msg, idx) => (
              <div
                key={msg.id}
                className={`rounded-xl px-3 py-2 border ${
                  msg.role === 'user'
                    ? 'bg-[#1D2029]/78 border-white/10 text-[#F5F2EB]'
                    : 'bg-[#14171F]/88 border-[#FFD54F]/20 text-[#E8E2D0]'
                }`}
              >
                <span className={`font-bold ${msg.role === 'user' ? 'text-[#F5F2EB]' : 'text-[#FFD54F]'}`}>
                  {msg.role === 'user' ? 'You: ' : `${persona.name === 'J.A.R.V.I.S.' ? 'J.A.R.V.I.S.' : persona.name}: `}
                </span>
                <span className="whitespace-pre-wrap break-words">{msg.text}</span>

                {/* Inline Uploaded or Generated Image */}
                {(msg.generatedImage?.url || msg.image?.url || msg.image?.data) && (
                  <img
                    src={
                      msg.generatedImage?.url ||
                      msg.image?.url ||
                      (msg.image?.data
                        ? `data:${msg.image?.mimeType || 'image/png'};base64,${msg.image.data}`
                        : '')
                    }
                    alt="Attachment"
                    referrerPolicy="no-referrer"
                    className="mt-2 w-full max-h-36 object-cover rounded-lg border border-[#FFD54F]/25"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                  />
                )}

                {/* Real Clickable Search Sources */}
                {msg.groundingChunks && msg.groundingChunks.length > 0 && (
                  <div className="mt-2 pt-1.5 border-t border-white/10 flex flex-col gap-1">
                    {msg.groundingChunks.slice(0, 3).map((chunk: any, sIdx: number) => {
                      const uri = chunk?.web?.uri || chunk?.uri || '';
                      const title = chunk?.web?.title || chunk?.title || uri;
                      if (!uri) return null;
                      return (
                        <a
                          key={`${uri}-${sIdx}`}
                          href={uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1.5 text-[10px] text-[#FFD54F]/90 hover:text-[#FFF2B2] truncate"
                        >
                          <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                          <span className="truncate">{title}</span>
                        </a>
                      );
                    })}
                  </div>
                )}

                {/* Decorative subtle gold acoustic waveform divider on latest AI reply */}
                {idx === lastModelIdx && (
                  <svg viewBox="0 0 220 20" className="w-full h-5 mt-2 opacity-70" aria-hidden="true">
                    <path
                      d="M0,10 C18,10 24,4 38,10 C52,16 58,2 74,10 C90,18 96,3 110,10 C124,17 132,3 148,10 C164,17 170,5 184,10 C198,15 204,10 220,10"
                      fill="none"
                      stroke="#FFD54F"
                      strokeWidth="1.2"
                    />
                    <path
                      d="M0,10 C22,10 28,15 44,10 C60,5 68,16 88,10 C108,4 114,17 132,10 C150,3 158,15 178,10 C194,6 206,10 220,10"
                      fill="none"
                      stroke="rgba(255,184,32,0.5)"
                      strokeWidth="0.9"
                    />
                  </svg>
                )}
              </div>
            ))
          )}

          {isLoading && (
            <div className="rounded-xl bg-[#14171F]/80 border border-[#FFD54F]/30 px-3 py-2 text-[11px] font-mono-hud text-[#FFD54F]">
              J.A.R.V.I.S. is processing directive…
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Bottom 3 Extruded 3D Action Buttons: Upload File | Memory Bank | Protocols */}
        <div className="shrink-0 grid grid-cols-3 gap-2 p-3 border-t border-white/10 bg-[#0A0C10]/92">
          <button
            type="button"
            onClick={() => {
              audioManager.playHudChirp('click');
              fileInputRef.current?.click();
            }}
            className="hud-3d-btn flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl text-[#E8DFC5] cursor-pointer"
            title="Upload file or screenshot"
          >
            <FileUp className="w-4 h-4 text-[#FFD54F]" />
            <span className="text-[10px] font-semibold whitespace-nowrap">Upload File</span>
          </button>

          <button
            type="button"
            onClick={() => {
              audioManager.playHudChirp('click');
              onOpenMemoryVault();
            }}
            className="hud-3d-btn flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl text-[#E8DFC5] cursor-pointer"
            title={`Open Memory Bank (${memoryCount} saved)`}
          >
            <Cpu className="w-4 h-4 text-[#FFD54F]" />
            <span className="text-[10px] font-semibold whitespace-nowrap">Memory Bank</span>
          </button>

          <button
            type="button"
            onClick={() => {
              audioManager.playHudChirp('click');
              onOpenProtocols();
            }}
            className="hud-3d-btn flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl text-[#E8DFC5] cursor-pointer"
            title="Open Automation Protocols & Tasks"
          >
            <FileText className="w-4 h-4 text-[#FFD54F]" />
            <span className="text-[10px] font-semibold whitespace-nowrap">Protocols</span>
          </button>
        </div>
      </aside>

      {/* ===================================================================== */}
      {/* BOTTOM CENTER FLOATING COMMAND INPUT BAR                               */}
      {/* ===================================================================== */}
      <form
        ref={command3DRef}
        onSubmit={handleSubmitCommand}
        className="fixed bottom-4 left-1/2 -translate-x-1/2 lg:left-[47%] z-30 w-[92vw] max-w-[440px] flex flex-col items-center gap-1.5 hud-3d-plane"
      >
        {stagedAttachment && (
          <div className="flex items-center gap-2 px-3 py-1 rounded-lg bg-[#14171F]/95 border border-[#FFD54F]/50 text-[11px] text-[#FFD54F] max-w-full">
            <FileUp className="w-3 h-3 shrink-0" />
            <span className="truncate">{stagedAttachment.name}</span>
            <button
              type="button"
              onClick={onClearStagedAttachment}
              className="text-[#9CA3AF] hover:text-[#F5F2EB] cursor-pointer"
              title="Remove attachment"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {(onScanScreen || onReadClipboard || onSystemBriefing) && (
          <div className="flex items-center justify-center gap-1.5 flex-wrap">
            {onScanScreen && (
              <button
                type="button"
                disabled={isProactiveBusy}
                onClick={() => {
                  onScanScreen();
                }}
                className="hud-3d-btn px-2.5 py-1 rounded-lg text-[10px] font-mono-hud font-bold text-[#FFD54F] flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                title="Capture single screen frame & analyze with Gemini"
              >
                <ScanEye className="w-3 h-3" />
                <span>SCAN SCREEN</span>
              </button>
            )}
            {onReadClipboard && (
              <button
                type="button"
                disabled={isProactiveBusy}
                onClick={() => {
                  onReadClipboard();
                }}
                className="hud-3d-btn px-2.5 py-1 rounded-lg text-[10px] font-mono-hud font-bold text-[#F5F2EB] flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                title="Read & analyze copied text or code"
              >
                <ClipboardList className="w-3 h-3 text-[#FFD54F]" />
                <span>READ CLIPBOARD</span>
              </button>
            )}
            {onSystemBriefing && (
              <button
                type="button"
                disabled={isProactiveBusy}
                onClick={() => {
                  onSystemBriefing();
                }}
                className="hud-3d-btn px-2.5 py-1 rounded-lg text-[10px] font-mono-hud font-bold text-[#F5F2EB] flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                title="Deliver spoken Kaithal arrival & status briefing"
              >
                <Sun className="w-3 h-3 text-[#FFD54F]" />
                <span>SYSTEM BRIEFING</span>
              </button>
            )}
          </div>
        )}

        <div className="w-full flex items-center gap-2 px-4 py-2 rounded-xl bg-[#101218]/94 border border-[#FFD54F]/35 focus-within:border-[#FFD54F]/85 shadow-[0_6px_0_rgba(4,5,8,0.9),0_14px_38px_rgba(0,0,0,0.9),0_0_20px_rgba(255,176,0,0.16),inset_0_1px_0_rgba(255,235,160,0.22)] transition-all">
          <input
            type="text"
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            placeholder="Enter command or ask J.A.R.V.I.S..."
            className="flex-1 bg-transparent outline-none text-[13px] text-[#F5F2EB] placeholder:text-[#9CA3AF]/85 text-center"
          />
          {(commandInput.trim() || stagedAttachment) && (
            <button
              type="submit"
              className="hud-3d-btn w-7 h-7 rounded-lg !border-[#FFD54F]/80 text-[#FFD54F] flex items-center justify-center cursor-pointer shrink-0"
              title="Send command"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </form>
    </div>
  );
};
