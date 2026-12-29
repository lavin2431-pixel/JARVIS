import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LiveMode3DHud } from './LiveMode3DHud';
import { ArcReactorCore } from './ArcReactorCore';
import { Persona, JarvisSettings, CvDetectedObject, CvAnalysisResult, ScreenDecisionResult } from '../types';
import { UserProfile } from '../types/auth';
import { audioManager } from '../utils/audio';
import { batteryMonitor } from '../utils/batteryMonitor';
import { detectAppIntent, detectCloseAppIntent, StarkApp, STARK_APPS } from '../utils/apps';
import { getClientSystemTelemetry, formatTelemetryForJarvis } from '../utils/systemTelemetry';
import { safeFetchJson, generateClientStarkFallback, getSessionAuthToken } from '../utils/safeFetch';
import { fetchUserGmailMessages, sendUserGmailMessage, unsendUserGmailMessage, authenticateGmail, getGmailAccessToken } from '../utils/gmailClient';
import { androidTvClient, detectTvIntent, parseTvVoiceCommands } from '../utils/androidTv';
import { analyzeSearchIntent } from '../utils/searchIntent';

function cleanTextForVoice(text: string): string {
  return text
    .replace(/\[\[[\s\S]*?\]\]/g, '')
    .replace(/[*_#`~>]/g, '')
    .replace(/\n+/g, ' ')
    .trim();
}
import {
  Mic,
  MicOff,
  X,
  Volume2,
  Sliders,
  Radio,
  Sparkles,
  AlertCircle,
  ArrowUpRight,
  Minimize2,
  Maximize2,
  RefreshCw,
  Zap,
  Bell,
  Clock,
  Timer,
  Check,
  Plus,
  Trash2,
  Search,
  Globe,
  ExternalLink,
  Camera,
  Video,
  VideoOff,
  ScanSearch,
  FlipHorizontal,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  KeyRound,
  Activity,
  Monitor,
  MonitorOff,
  BrainCircuit,
  Upload,
  Laptop,
  Cloud,
  Sun,
  CloudRain,
  Image as ImageIcon,
  ZoomIn,
  ChevronRight,
  SlidersHorizontal,
} from 'lucide-react';
import { alarmManager, StarkAlarm } from '../utils/alarms';
import { acquireCameraStream, attachStreamToVideo, diagnoseCameraError } from '../utils/cameraStream';
import {
  StoredVoiceProfile,
  VoiceAudioFrameFeatures,
  VoiceLockStrictness,
  VoiceSimilarityEvaluation,
  evaluateVoiceSimilarity,
  extractAudioFrameFeatures,
  loadStoredVoiceProfile,
  verifyBackupPin,
} from '../utils/voiceBiometrics';

interface LiveVoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  persona: Persona;
  settings: JarvisSettings;
  onUpdateSettings: (newSettings: Partial<JarvisSettings>) => void;
  onTriggerAppAction?: (app: StarkApp, query?: string) => void;
  onCloseAppAction?: (appId?: string, closeAll?: boolean) => void;
  onShutdownWorkstation?: (reason?: string) => void;
  onMuteAudio?: (mute: boolean) => void;
  onMemoriesChanged?: (event?: { action?: string; memory?: any; memories?: any[]; removed?: string[] }) => void;
  currentUser?: UserProfile | null;
  initialVisionEnabled?: boolean;
  initialVisionMode?: 'camera' | 'screen' | 'both' | false;
  onOpenVoiceProfile?: () => void;
  voiceProfileVersion?: number;
  isLaptopConnected?: boolean;
  onOpenLaptopControl?: () => void;
  onOpenDiagnostics?: () => void;
  onOpenDefense?: () => void;
  onOpenAdmin?: () => void;
  onOpenHandGestures?: () => void;
}

// Anti-aliased weighted-decimation audio resampler from native hardware rate to 16,000 Hz PCM16
function resampleTo16k(inputData: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate <= 16000) {
    const output = new Int16Array(inputData.length);
    for (let i = 0; i < inputData.length; i++) {
      const s = Math.max(-1, Math.min(1, inputData[i]));
      output[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
    }
    return output;
  }

  const ratio = inputSampleRate / 16000;
  const newLength = Math.floor(inputData.length / ratio);
  const output = new Int16Array(newLength);
  const halfSupport = ratio * 0.75;

  for (let i = 0; i < newLength; i++) {
    const center = (i + 0.5) * ratio;
    const startIdx = Math.max(0, Math.floor(center - halfSupport));
    const endIdx = Math.min(inputData.length - 1, Math.ceil(center + halfSupport));

    let weightedSum = 0;
    let totalWeight = 0;
    for (let j = startIdx; j <= endIdx; j++) {
      const dist = Math.abs(j - center);
      const w = Math.max(0.05, 1 - dist / (halfSupport + 0.5));
      weightedSum += inputData[j] * w;
      totalWeight += w;
    }

    const avg = totalWeight > 0 ? weightedSum / totalWeight : inputData[Math.min(inputData.length - 1, Math.round(center))];
    const s = Math.max(-1, Math.min(1, avg));
    output[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return output;
}

function pcm16ToBase64(pcm16: Int16Array): string {
  const bytes = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
  let binary = '';
  const chunkLen = 4096;
  for (let i = 0; i < bytes.length; i += chunkLen) {
    const end = Math.min(bytes.length, i + chunkLen);
    for (let j = i; j < end; j++) {
      binary += String.fromCharCode(bytes[j]);
    }
  }
  return btoa(binary);
}

function appendStreamingTranscript(prev: string, incoming: string): string {
  if (!incoming) return prev;
  if (!prev) return incoming.replace(/^\s+/, '');
  if (/\s$/.test(prev) && /^\s/.test(incoming)) {
    return prev + incoming.replace(/^\s+/, '');
  }
  return prev + incoming;
}

export const LiveVoiceModal: React.FC<LiveVoiceModalProps> = ({
  isOpen,
  onClose,
  persona,
  settings,
  onUpdateSettings,
  onTriggerAppAction,
  onCloseAppAction,
  onShutdownWorkstation,
  onMuteAudio,
  onMemoriesChanged,
  currentUser,
  initialVisionEnabled = false,
  initialVisionMode = false,
  onOpenVoiceProfile,
  voiceProfileVersion = 0,
  isLaptopConnected = false,
  onOpenLaptopControl,
  onOpenDiagnostics,
  onOpenDefense,
  onOpenAdmin,
  onOpenHandGestures,
}) => {
  const [status, setStatus] = useState<'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [transcripts, setTranscripts] = useState<{ id: string; role: 'user' | 'model'; text: string }[]>([]);
  const [isJarvisSpeaking, setIsJarvisSpeaking] = useState(false);
  const [isUserSpeaking, setIsUserSpeaking] = useState(false);
  const [detectedApp, setDetectedApp] = useState<{ app: StarkApp; query?: string } | null>(null);
  const [isMinimized, setIsMinimized] = useState<boolean>(false);
  const [isGmailConnected, setIsGmailConnected] = useState(false);
  const [liveSearchingQuery, setLiveSearchingQuery] = useState<string | null>(null);
  const [liveGroundingSources, setLiveGroundingSources] = useState<{
    query: string;
    answer?: string;
    sources: Array<{ title: string; uri: string }>;
    results?: Array<{ title: string; uri: string; snippet: string; imageUrl?: string }>;
    images?: Array<{ url: string; description?: string; sourceUrl?: string }>;
    timestamp?: number;
  } | null>(null);
  const [searchIntelHistory, setSearchIntelHistory] = useState<
    Array<{
      id: string;
      query: string;
      answer?: string;
      sources: Array<{ title: string; uri: string }>;
      results: Array<{ title: string; uri: string; snippet: string; imageUrl?: string }>;
      images: Array<{ url: string; description?: string; sourceUrl?: string }>;
      timestamp: number;
    }>
  >([]);
  const [rightCalloutTab, setRightCalloutTab] = useState<'chat' | 'search'>('chat');
  const [leftCalloutTab, setLeftCalloutTab] = useState<'weather' | 'pics'>('weather');
  const [selectedPreviewImage, setSelectedPreviewImage] = useState<{
    url: string;
    description?: string;
    sourceUrl?: string;
    query?: string;
  } | null>(null);
  const [showSettingsDrawer, setShowSettingsDrawer] = useState(false);
  const [isFetchingLocalIntel, setIsFetchingLocalIntel] = useState(false);
  const [localWeather, setLocalWeather] = useState<{
    tempC: number;
    conditionLabel: string;
    isDay: boolean;
    humidity?: number;
    windKmh?: number;
  } | null>(null);
  const [hudStats, setHudStats] = useState<{ cpu: number; mem: number; netMbps: number }>({
    cpu: 24,
    mem: 14,
    netMbps: 12,
  });

  // Live Camera & Screen Share Computer Vision State
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [cameraFacingMode, setCameraFacingMode] = useState<'environment' | 'user'>('environment');
  const [cvDetections, setCvDetections] = useState<CvDetectedObject[]>([]);
  const [cvSceneSummary, setCvSceneSummary] = useState<string>('');
  const [selectedCvObject, setSelectedCvObject] = useState<CvDetectedObject | null>(null);
  const [isScanningCv, setIsScanningCv] = useState(false);
  const [screenDecision, setScreenDecision] = useState<ScreenDecisionResult | null>(null);
  const [isAnalyzingScreen, setIsAnalyzingScreen] = useState(false);
  const [cameraError, setCameraError] = useState<string>('');
  const [cameraStreamVersion, setCameraStreamVersion] = useState<number>(0);
  const [isCameraReady, setIsCameraReady] = useState<boolean>(false);
  const [screenError, setScreenError] = useState<string>('');
  const [uploadedScreenDataUrl, setUploadedScreenDataUrl] = useState<string | null>(null);
  const [liveTextInput, setLiveTextInput] = useState<string>('');
  const screenFileInputRef = useRef<HTMLInputElement | null>(null);

  // Voice Lock & Speaker Verification HUD State
  const [enrolledVoiceProfile, setEnrolledVoiceProfile] = useState<StoredVoiceProfile | null>(() =>
    loadStoredVoiceProfile()
  );
  const [voiceMatchEval, setVoiceMatchEval] = useState<VoiceSimilarityEvaluation | null>(null);
  const [unauthorizedAlert, setUnauthorizedAlert] = useState<{
    scorePct: number;
    thresholdPct: number;
    timestamp: number;
  } | null>(null);
  const [backupPinUnlocked, setBackupPinUnlocked] = useState<boolean>(false);
  const [showBackupPinEntry, setShowBackupPinEntry] = useState<boolean>(false);
  const [backupPinInput, setBackupPinInput] = useState<string>('');
  const [backupPinError, setBackupPinError] = useState<string | null>(null);
  const [liveAudioTelemetry, setLiveAudioTelemetry] = useState<{
    rms: number;
    pitchHz: number;
    centroidHz: number;
    zcr: number;
    gateOpen: boolean;
  }>({ rms: 0, pitchHz: 0, centroidHz: 0, zcr: 0, gateOpen: false });

  useEffect(() => {
    getGmailAccessToken().then(token => {
      if (token) setIsGmailConnected(true);
    });
  }, []);

  // Fetch local weather silently when Live Mode opens
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    safeFetchJson<{
      success: boolean;
      tempC: number;
      conditionLabel: string;
      isDay: boolean;
      humidity?: number;
      windKmh?: number;
    }>('/api/weather').then((res) => {
      if (cancelled || !res.ok || !res.data?.success) return;
      setLocalWeather({
        tempC: res.data.tempC,
        conditionLabel: res.data.conditionLabel || 'Clear',
        isDay: res.data.isDay !== false,
        humidity: res.data.humidity,
        windKmh: res.data.windKmh,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Live lightweight system telemetry readout for top-left 3D callout
  useEffect(() => {
    if (!isOpen) return;
    const updateStats = () => {
      const nav: any = typeof navigator !== 'undefined' ? navigator : {};
      const perfMem: any = typeof performance !== 'undefined' ? (performance as any).memory : null;
      const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
      const netMbps = conn?.downlink ? Math.max(1, Math.round(Number(conn.downlink))) : 10;
      const memPct =
        perfMem && perfMem.jsHeapSizeLimit
          ? Math.max(6, Math.min(95, Math.round((perfMem.usedJSHeapSize / perfMem.jsHeapSizeLimit) * 100)))
          : Math.max(8, Math.min(35, Math.round((nav.deviceMemory ? 100 / nav.deviceMemory : 11))));
      const activityBump = isJarvisSpeaking ? 18 : isUserSpeaking ? 12 : liveSearchingQuery ? 26 : 0;
      const cpuPct = Math.max(12, Math.min(94, 18 + activityBump + Math.round((liveAudioTelemetry.rms || 0) * 80)));
      setHudStats({ cpu: cpuPct, mem: memPct, netMbps });
    };
    updateStats();
    const id = window.setInterval(updateStats, 2200);
    return () => window.clearInterval(id);
  }, [isOpen, isJarvisSpeaking, isUserSpeaking, liveSearchingQuery, liveAudioTelemetry.rms]);

  // Safe live search enrichment helper (works for both voice & typed queries)
  const fetchAndRecordSearchIntel = useCallback(async (query: string) => {
    const clean = (query || '').trim();
    if (!clean) return;
    setIsFetchingLocalIntel(true);
    setLiveSearchingQuery(clean);
    setRightCalloutTab('search');
    try {
      const res = await safeFetchJson<{
        success: boolean;
        query: string;
        answer?: string;
        sources?: Array<{ title: string; uri: string }>;
        results?: Array<{ title: string; uri: string; snippet: string; imageUrl?: string }>;
        images?: Array<{ url: string; description?: string; sourceUrl?: string }>;
      }>(`/api/live/search-intel?q=${encodeURIComponent(clean)}`);

      if (res.ok && res.data) {
        const safeSources = (Array.isArray(res.data.sources) ? res.data.sources : []).filter((s) => {
          try {
            const u = new URL(s.uri);
            return u.protocol === 'https:' || u.protocol === 'http:';
          } catch {
            return false;
          }
        });
        const safeResults = (Array.isArray(res.data.results) ? res.data.results : []).filter((r) => {
          try {
            const u = new URL(r.uri);
            return u.protocol === 'https:' || u.protocol === 'http:';
          } catch {
            return false;
          }
        });
        const safeImages = (Array.isArray(res.data.images) ? res.data.images : []).filter((img) => {
          try {
            const u = new URL(img.url);
            return u.protocol === 'https:' || u.protocol === 'http:';
          } catch {
            return false;
          }
        });

        const entry = {
          id: `intel-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          query: clean,
          answer: String(res.data.answer || '').trim(),
          sources: safeSources,
          results: safeResults,
          images: safeImages,
          timestamp: Date.now(),
        };
        setLiveGroundingSources(entry);
        setSearchIntelHistory((prev) => [entry, ...prev.filter((p) => p.query !== clean)].slice(0, 8));
        if (safeImages.length > 0) setLeftCalloutTab('pics');
      }
    } finally {
      setIsFetchingLocalIntel(false);
      setLiveSearchingQuery((cur) => (cur === clean ? null : cur));
    }
  }, []);

  // Tactical Alarms & Timers State
  const [alarms, setAlarms] = useState<StarkAlarm[]>([]);
  const [ringingAlarm, setRingingAlarm] = useState<StarkAlarm | null>(null);
  const [showAlarmsPanel, setShowAlarmsPanel] = useState<boolean>(false);
  const [alarmNotice, setAlarmNotice] = useState<string | null>(null);
  const [customMinutes, setCustomMinutes] = useState<string>('5');
  const [customLabel, setCustomLabel] = useState<string>('');
  const lastTriggeredAlarmTimeRef = useRef<number>(0);
  const [, setTick] = useState(0);

  // Audio & WS refs
  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const inputAnalyserRef = useRef<AnalyserNode | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const pendingLiveTextsRef = useRef<string[]>([]);

  // Speaker Verification & Noise Gate Refs
  const isMicMutedRef = useRef<boolean>(false);
  const enrolledProfileRef = useRef<StoredVoiceProfile | null>(enrolledVoiceProfile);
  const voiceLockEnabledRef = useRef<boolean>(Boolean(settings.voiceLockEnabled));
  const voiceLockStrictnessRef = useRef<VoiceLockStrictness>(settings.voiceLockStrictness || 'balanced');
  const voiceNoiseGateFloorRef = useRef<number>(settings.voiceNoiseGateFloor ?? 0.005);
  const backupPinUnlockedRef = useRef<boolean>(false);
  const liveSpeechWindowRef = useRef<VoiceAudioFrameFeatures[]>([]);
  const pendingAudioChunksRef = useRef<string[]>([]);
  const speakerTurnAuthorizedRef = useRef<boolean>(false);
  const speakerTurnBlockedRef = useRef<boolean>(false);
  const lastAuthorizedSpeechAtRef = useRef<number>(0);
  const lastGateOpenAtRef = useRef<number>(0);
  const lastRejectChirpAtRef = useRef<number>(0);
  const lastTelemetryUiAtRef = useRef<number>(0);

  // Connection Lifecycle & Resilience refs
  const isOpenRef = useRef(isOpen);
  const isManuallyClosedRef = useRef(false);
  const reconnectAttemptsRef = useRef(0);
  const heartbeatTimerRef = useRef<any>(null);
  const watchdogTimerRef = useRef<any>(null);
  const fallbackTimeoutRef = useRef<any>(null);
  const reconnectTimeoutRef = useRef<any>(null);
  const isHandlingFallbackRef = useRef(false);
  const lastWsActivityAtRef = useRef<number>(Date.now());
  const lastAudioProcessAtRef = useRef<number>(Date.now());
  const lastAudioChunkAtRef = useRef<number>(0);
  const micSourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const dspNodesRef = useRef<AudioNode[]>([]);
  const silentGainNodeRef = useRef<GainNode | null>(null);
  const preRollFramesRef = useRef<string[]>([]);
  const bargeInHotFramesRef = useRef<number>(0);
  const wakeLockRef = useRef<any>(null);
  const isInitializingMicRef = useRef<boolean>(false);

  // Speech intent accumulators
  const userSpeechAccumulatorRef = useRef<string>('');
  const modelSpeechAccumulatorRef = useRef<string>('');
  const lastTriggeredAppIdRef = useRef<string>('');
  const lastUserSpeechTimeRef = useRef<number>(0);
  const hadSpeechInTurnRef = useRef<boolean>(false);
  const hasReceivedLiveAudioForTurnRef = useRef<boolean>(false);
  const voiceConversationIdRef = useRef<string>(`voice-${Date.now()}`);
  const useSearchRef = useRef<boolean>(settings.useSearch === true);
  const liveSearchTriggeredThisTurnRef = useRef<boolean>(false);
  const keepSearchOnAfterTurnRef = useRef<boolean>(false);

  // Live Camera & Screen Vision refs
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const uploadedScreenRef = useRef<string | null>(null);
  const uploadedScreenImgRef = useRef<HTMLImageElement | null>(null);
  const videoIntervalRef = useRef<number | null>(null);
  const screenIntervalRef = useRef<number | null>(null);
  const isCameraOnRef = useRef<boolean>(false);
  const isScreenSharingRef = useRef<boolean>(false);
  const lastCvVoiceTriggerRef = useRef<number>(0);

  useEffect(() => {
    const loaded = loadStoredVoiceProfile();
    setEnrolledVoiceProfile(loaded);
    enrolledProfileRef.current = loaded;
  }, [isOpen, voiceProfileVersion]);

  useEffect(() => {
    voiceLockEnabledRef.current = Boolean(settings.voiceLockEnabled);
    if (!settings.voiceLockEnabled) {
      speakerTurnBlockedRef.current = false;
      speakerTurnAuthorizedRef.current = false;
      setUnauthorizedAlert(null);
    }
  }, [settings.voiceLockEnabled]);

  useEffect(() => {
    voiceLockStrictnessRef.current = settings.voiceLockStrictness || 'balanced';
  }, [settings.voiceLockStrictness]);

  useEffect(() => {
    voiceNoiseGateFloorRef.current = settings.voiceNoiseGateFloor ?? 0.005;
  }, [settings.voiceNoiseGateFloor]);

  useEffect(() => {
    backupPinUnlockedRef.current = backupPinUnlocked;
    if (backupPinUnlocked) {
      speakerTurnBlockedRef.current = false;
      setUnauthorizedAlert(null);
    }
  }, [backupPinUnlocked]);

  useEffect(() => {
    isCameraOnRef.current = isCameraOn;
  }, [isCameraOn]);

  useEffect(() => {
    isScreenSharingRef.current = isScreenSharing;
  }, [isScreenSharing]);

  useEffect(() => {
    uploadedScreenRef.current = uploadedScreenDataUrl;
    if (!uploadedScreenDataUrl) {
      uploadedScreenImgRef.current = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      uploadedScreenImgRef.current = img;
    };
    img.src = uploadedScreenDataUrl;
  }, [uploadedScreenDataUrl]);

  useEffect(() => {
    useSearchRef.current = settings.useSearch === true;
  }, [settings.useSearch]);

  useEffect(() => {
    isOpenRef.current = isOpen;
    if (isOpen) {
      isManuallyClosedRef.current = false;
      voiceConversationIdRef.current = `voice-${Date.now()}`;
      setBackupPinUnlocked(false);
      setUnauthorizedAlert(null);
      setShowBackupPinEntry(false);
      setBackupPinInput('');
      setBackupPinError(null);
    }
  }, [isOpen]);

  // Handle mic mute / unmute state
  useEffect(() => {
    isMicMutedRef.current = isMicMuted;
    if (micStreamRef.current) {
      micStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !isMicMuted;
      });
    }
    if (isMicMuted) {
      setIsUserSpeaking(false);
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch (_) {}
      }
    } else if (isOpenRef.current && !isManuallyClosedRef.current) {
      if (inputAudioCtxRef.current && inputAudioCtxRef.current.state === 'suspended') {
        try { inputAudioCtxRef.current.resume(); } catch (_) {}
      }
      if (recognitionRef.current) {
        try { recognitionRef.current.start(); } catch (_) {}
      }
    }
  }, [isMicMuted]);

  // Auto-scroll transcripts
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcripts]);

  // Subscribe to real-time tactical alarms
  useEffect(() => {
    const unsub = alarmManager.subscribe((updated) => {
      setAlarms(updated);
      setRingingAlarm(alarmManager.getRingingAlarm());
    });
    return unsub;
  }, []);

  // 1-second live countdown ticker for alarms HUD
  useEffect(() => {
    const interval = setInterval(() => {
      setTick((v) => v + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const formatRemainingTime = (targetTime: number): string => {
    const diff = Math.max(0, Math.round((targetTime - Date.now()) / 1000));
    const m = Math.floor(diff / 60);
    const s = diff % 60;
    if (m >= 60) {
      const h = Math.floor(m / 60);
      const remM = m % 60;
      return `${h}h ${remM.toString().padStart(2, '0')}m`;
    }
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Stop Live Camera Vision cleanly without affecting Screen Share or Mic/Audio
  const stopCameraVision = () => {
    if (videoIntervalRef.current) {
      window.clearInterval(videoIntervalRef.current);
      videoIntervalRef.current = null;
    }
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
    isCameraOnRef.current = false;
    setIsCameraOn(false);
    setIsCameraReady(false);
    setCvDetections([]);
    setCvSceneSummary('');
    setSelectedCvObject(null);
    setCameraError('');
  };

  // Stop Screen Share cleanly without affecting Camera Vision or Mic/Audio
  const stopScreenVision = () => {
    if (screenIntervalRef.current) {
      window.clearInterval(screenIntervalRef.current);
      screenIntervalRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
    }
    isScreenSharingRef.current = false;
    setIsScreenSharing(false);
    setUploadedScreenDataUrl(null);
    setScreenError('');
  };

  // Capture current live camera/screen/composite frame and stream over WebSocket
  const streamCurrentVisionFrame = () => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;

    const camVid = cameraVideoRef.current;
    const scrVid = screenVideoRef.current;
    // Auto-recover video element if browser paused it (e.g. tab switch or backgrounding)
    if (isCameraOnRef.current && camVid && camVid.paused && cameraStreamRef.current) {
      camVid.play().catch(() => {});
    }
    const camReady =
      isCameraOnRef.current && camVid && camVid.videoWidth > 0 && camVid.videoHeight > 0;
    const scrVideoReady =
      isScreenSharingRef.current && scrVid && scrVid.videoWidth > 0 && scrVid.videoHeight > 0;
    const scrUploadImg =
      isScreenSharingRef.current && !scrVideoReady ? uploadedScreenImgRef.current : null;
    const scrReady = scrVideoReady || Boolean(scrUploadImg && scrUploadImg.naturalWidth > 0);

    if (camReady && scrReady) {
      const out = document.createElement('canvas');
      out.width = 1280;
      out.height = 540;
      const ctx = out.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#07080A';
      ctx.fillRect(0, 0, out.width, out.height);
      if (scrVideoReady && scrVid) {
        ctx.drawImage(scrVid, 0, 28, 636, 512);
      } else if (scrUploadImg) {
        ctx.drawImage(scrUploadImg, 0, 28, 636, 512);
      }
      ctx.drawImage(camVid!, 644, 28, 636, 512);
      ctx.fillStyle = '#FFB000';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText('SHARED SCREEN', 14, 20);
      ctx.fillText('LIVE CAMERA VISION', 658, 20);
      try {
        ws.send(
          JSON.stringify({
            type: 'video',
            data: out.toDataURL('image/jpeg', 0.78),
            mimeType: 'image/jpeg',
            source: 'both',
          })
        );
      } catch (_) {}
      return;
    }

    if (scrVideoReady && scrVid) {
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(scrVid.videoWidth, scrVid.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(480, Math.round(scrVid.videoWidth * scale));
      canvas.height = Math.max(270, Math.round(scrVid.videoHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(scrVid, 0, 0, canvas.width, canvas.height);
      try {
        ws.send(
          JSON.stringify({
            type: 'video',
            data: canvas.toDataURL('image/jpeg', 0.75),
            mimeType: 'image/jpeg',
            source: 'screen',
          })
        );
      } catch (_) {}
      return;
    }

    if (camReady && camVid) {
      const maxDim = 640;
      const scale = Math.min(1, maxDim / Math.max(camVid.videoWidth, camVid.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(240, Math.round(camVid.videoWidth * scale));
      canvas.height = Math.max(180, Math.round(camVid.videoHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(camVid, 0, 0, canvas.width, canvas.height);
      try {
        ws.send(
          JSON.stringify({
            type: 'video',
            data: canvas.toDataURL('image/jpeg', 0.65),
            mimeType: 'image/jpeg',
            source: 'camera',
          })
        );
      } catch (_) {}
    }
  };

  // Capture current screen frame (or uploaded screenshot) and ask J.A.R.V.I.S. AI Decision Engine for concrete actions
  const analyzeCurrentScreenAndDecide = async (focusQuestion?: string, frameOverride?: string) => {
    let jpegDataUrl = frameOverride || '';
    if (!jpegDataUrl) {
      const video = screenVideoRef.current;
      if (video && video.videoWidth > 0 && video.videoHeight > 0) {
        const maxDim = 1280;
        const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(480, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(270, Math.round(video.videoHeight * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          jpegDataUrl = canvas.toDataURL('image/jpeg', 0.85);
        }
      } else if (uploadedScreenRef.current || uploadedScreenDataUrl) {
        jpegDataUrl = uploadedScreenRef.current || uploadedScreenDataUrl || '';
      }
    }

    if (!jpegDataUrl) {
      setAlarmNotice('Turn on Screen Share or upload a screenshot so J.A.R.V.I.S. can see your screen.');
      setTimeout(() => setAlarmNotice(null), 3500);
      return;
    }

    const mimeMatch = jpegDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
    const detectedMime = mimeMatch ? mimeMatch[1].toLowerCase() : 'image/jpeg';

    setIsAnalyzingScreen(true);
    audioManager.playHudChirp('engage');

    try {
      const res = await safeFetchJson<ScreenDecisionResult & { success: boolean; error?: string }>(
        '/api/vision/screen-decide',
        {
          method: 'POST',
          body: JSON.stringify({
            imageBase64: jpegDataUrl,
            mimeType: detectedMime === 'image/jpg' ? 'image/jpeg' : detectedMime,
            question: focusQuestion,
            userEmail: currentUser?.email,
            memoryEnabled: settings.memoryEnabled !== false,
            saveMemory: true,
          }),
        }
      );

      if (res.ok && res.data?.success) {
        setScreenDecision({
          screenSummary: res.data.screenSummary,
          detectedContext: res.data.detectedContext,
          recommendedDecision: res.data.recommendedDecision,
          actionSteps: Array.isArray(res.data.actionSteps) ? res.data.actionSteps : [],
          urgency: res.data.urgency || 'medium',
          suggestedTool: res.data.suggestedTool,
          modelUsed: res.data.modelUsed,
        });
        audioManager.playHudChirp('response');
        setAlarmNotice(`Screen Decision Ready: ${res.data.detectedContext}`);
        setTimeout(() => setAlarmNotice(null), 4000);
      } else {
        setAlarmNotice(res.data?.error || res.error || 'Screen analysis failed.');
        setTimeout(() => setAlarmNotice(null), 3500);
      }
    } catch (err: any) {
      setAlarmNotice(err?.message || 'Screen analysis failed.');
      setTimeout(() => setAlarmNotice(null), 3500);
    } finally {
      setIsAnalyzingScreen(false);
    }
  };

  // Start Live Screen Share (getDisplayMedia) simultaneously with optional Camera Vision
  const startScreenVision = async (triggeredAutomatically = false) => {
    stopScreenVision();
    setScreenError('');
    setUploadedScreenDataUrl(null);

    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        setScreenError(
          'Live screen capture is not supported in this browser. Click UPLOAD SCREENSHOT below so J.A.R.V.I.S. can see your screen.'
        );
        audioManager.playHudChirp('alert');
        return;
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { cursor: 'always' } as any,
          audio: false,
        });
      } catch (firstErr: any) {
        if (firstErr?.name === 'NotAllowedError' || firstErr?.name === 'AbortError') {
          throw firstErr;
        }
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false,
        });
      }

      if (!isOpenRef.current || isManuallyClosedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          stopScreenVision();
        };
      }

      screenStreamRef.current = stream;
      isScreenSharingRef.current = true;
      setIsScreenSharing(true);
      audioManager.playHudChirp('engage');

      let initialFrameHandled = false;
      const onFrameReady = () => {
        if (initialFrameHandled || !isScreenSharingRef.current || !isOpenRef.current) return;
        const v = screenVideoRef.current;
        if (v && v.videoWidth > 0 && v.videoHeight > 0) {
          initialFrameHandled = true;
          streamCurrentVisionFrame();
          analyzeCurrentScreenAndDecide();
        }
      };

      if (screenVideoRef.current) {
        screenVideoRef.current.onloadeddata = onFrameReady;
        screenVideoRef.current.oncanplay = onFrameReady;
        screenVideoRef.current.srcObject = stream;
        screenVideoRef.current.play().catch(() => {});
      }

      setTimeout(onFrameReady, 1400);
    } catch (err: any) {
      console.warn('[Live Vision] Screen share error:', err);
      const name = err?.name || '';
      if (name === 'AbortError') {
        setScreenError('Screen picker was canceled. Click SHARE SCREEN & DECIDE to choose a window/tab, or upload a screenshot.');
      } else if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'InvalidStateError') {
        setScreenError(
          triggeredAutomatically
            ? 'Browser requires a direct click to start screen sharing. Click AUTHORIZE SCREEN SHARE below or upload a screenshot.'
            : 'Screen share permission was blocked by browser/frame policy. Try again in a full browser tab or upload a screenshot.'
        );
      } else {
        setScreenError(`Screen share unavailable (${name || 'error'}). Retry or upload a screenshot.`);
      }
      audioManager.playHudChirp('alert');
    }
  };

  const handleUploadedScreenshotInLive = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) return;
      const finishUpload = (finalUrl: string) => {
        stopScreenVision();
        setScreenError('');
        setUploadedScreenDataUrl(finalUrl);
        isScreenSharingRef.current = true;
        setIsScreenSharing(true);

        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify({ type: 'video', data: finalUrl, mimeType: 'image/jpeg', source: 'screen' }));
          } catch (_) {}
        }
        analyzeCurrentScreenAndDecide(undefined, finalUrl);
      };

      const img = new Image();
      img.onload = () => {
        const maxDim = 1280;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round((img.naturalWidth || 640) * scale));
        canvas.height = Math.max(1, Math.round((img.naturalHeight || 360) * scale));
        const ctx = canvas.getContext('2d');
        const normalizedUrl = ctx
          ? (ctx.drawImage(img, 0, 0, canvas.width, canvas.height), canvas.toDataURL('image/jpeg', 0.85))
          : rawDataUrl;
        finishUpload(normalizedUrl);
      };
      img.onerror = () => finishUpload(rawDataUrl);
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  // Start Live Camera Vision simultaneously with optional Screen Share
  const startCameraVision = async (preferredFacing: 'environment' | 'user' = cameraFacingMode) => {
    stopCameraVision();
    setCameraError('');
    setIsCameraReady(false);

    try {
      const acquired = await acquireCameraStream({
        preferredFacing,
        width: 640,
        height: 480,
      });

      if (!isOpenRef.current || isManuallyClosedRef.current) {
        acquired.stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const track = acquired.stream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          if (cameraStreamRef.current === acquired.stream) {
            stopCameraVision();
          }
        };
      }

      cameraStreamRef.current = acquired.stream;
      setCameraFacingMode(acquired.facingMode);
      isCameraOnRef.current = true;
      setIsCameraOn(true);
      setCameraStreamVersion((v) => v + 1);
      audioManager.playHudChirp('engage');

      if (cameraVideoRef.current) {
        attachStreamToVideo(cameraVideoRef.current, acquired.stream, () => {
          setIsCameraReady(true);
        });
      }
    } catch (err: unknown) {
      console.warn('[Live Vision] Camera start error:', err);
      setCameraError(diagnoseCameraError(err));
      setIsCameraReady(false);
      audioManager.playHudChirp('alert');
    }
  };

  // Single coordinated 1 FPS Live Vision streamer supporting Camera, Screen, or Both Together
  useEffect(() => {
    if (!isOpen || (!isCameraOn && !isScreenSharing)) return;
    const id = window.setInterval(streamCurrentVisionFrame, 1000);
    return () => window.clearInterval(id);
  }, [isOpen, isCameraOn, isScreenSharing]);

  // Attach camera and/or screen streams whenever panes mount, flip, retry, or switch layout
  useEffect(() => {
    const cleanups: Array<() => void> = [];
    if (isCameraOn && cameraStreamRef.current && cameraVideoRef.current) {
      cleanups.push(
        attachStreamToVideo(cameraVideoRef.current, cameraStreamRef.current, () => {
          setIsCameraReady(true);
        })
      );
    }
    if (isScreenSharing && screenStreamRef.current && screenVideoRef.current) {
      cleanups.push(attachStreamToVideo(screenVideoRef.current, screenStreamRef.current));
    }
    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [isCameraOn, isScreenSharing, cameraStreamVersion]);

  // Capture current live camera (or screen fallback) frame & populate HUD CV bounding boxes immediately
  const scanCurrentLiveFrame = async (focusQuestion?: string) => {
    const camVid = cameraVideoRef.current;
    const scrVid = screenVideoRef.current;
    const video =
      camVid && camVid.videoWidth > 0 && camVid.videoHeight > 0
        ? camVid
        : scrVid && scrVid.videoWidth > 0 && scrVid.videoHeight > 0
        ? scrVid
        : null;
    if (!video) {
      setAlarmNotice('Turn on Live Camera or Screen Vision first to scan.');
      setTimeout(() => setAlarmNotice(null), 3500);
      return;
    }

    setIsScanningCv(true);
    audioManager.playHudChirp('engage');

    try {
      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(320, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(240, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.85);

      const res = await safeFetchJson<CvAnalysisResult & { success: boolean; error?: string }>(
        '/api/cv/analyze',
        {
          method: 'POST',
          body: JSON.stringify({
            imageBase64: jpegDataUrl,
            mimeType: 'image/jpeg',
            mode: 'detect',
            question: focusQuestion,
          }),
        }
      );

      if (res.ok && res.data?.success) {
        const objs = Array.isArray(res.data.objects) ? res.data.objects : [];
        setCvDetections(objs);
        setCvSceneSummary(res.data.sceneSummary || '');
        setSelectedCvObject(objs[0] || null);
        audioManager.playHudChirp('response');
        setAlarmNotice(`CV Scan locked ${objs.length} object${objs.length === 1 ? '' : 's'}`);
        setTimeout(() => setAlarmNotice(null), 3500);
      } else {
        setAlarmNotice(res.data?.error || res.error || 'CV scan error');
        setTimeout(() => setAlarmNotice(null), 3500);
      }
    } catch (err: any) {
      setAlarmNotice(err?.message || 'CV scan failed');
      setTimeout(() => setAlarmNotice(null), 3500);
    } finally {
      setIsScanningCv(false);
    }
  };

  // Helper to detect Live Camera & Screen Vision voice commands before opening external camera modal
  const handleLiveVisionVoiceCommand = (lowerText: string): boolean => {
    const now = Date.now();
    if (now - lastCvVoiceTriggerRef.current < 1800) return false;

    const wantsScreenOff =
      /\b(turn off|switch off|disable|stop|close|shut off|band)\s+(?:the\s+)?(?:my\s+)?screen(?:\s+(?:share|sharing|vision))?\b/i.test(lowerText) ||
      /\bscreen\s+(?:share\s+)?(?:off|band)\b/i.test(lowerText);
    if (wantsScreenOff) {
      if (isScreenSharingRef.current) {
        lastCvVoiceTriggerRef.current = now;
        stopScreenVision();
        setAlarmNotice('Screen Share disengaged.');
        setTimeout(() => setAlarmNotice(null), 3000);
      }
      return true;
    }

    const wantsScreenOn =
      /\b(share|see|watch|look at|inspect|view|dekho|dikhao|enable|start|activate)\s+(?:the\s+)?(?:my\s+|meri\s+)?screen(?:\s+(?:share|sharing|vision))?\b/i.test(lowerText) ||
      /\bscreen\s+(?:share|sharing|vision)\s+(?:on|start|chalu)\b/i.test(lowerText);
    if (wantsScreenOn) {
      if (!isScreenSharingRef.current) {
        lastCvVoiceTriggerRef.current = now;
        startScreenVision();
        setAlarmNotice('Screen Share engaged.');
        setTimeout(() => setAlarmNotice(null), 3000);
      }
      return true;
    }

    const wantsScreenDecision =
      isScreenSharingRef.current &&
      /\b(analyze\s+screen|scan\s+screen|what(?:'s| is)\s+on\s+(?:my\s+)?screen|take\s+decision|make\s+a?\s*decision|kya\s+karna\s+chahiye|what\s+should\s+i\s+do|suggest\s+(?:an?\s+)?action|kya\s+decide)\b/i.test(lowerText);
    if (wantsScreenDecision) {
      lastCvVoiceTriggerRef.current = now;
      analyzeCurrentScreenAndDecide(lowerText);
      return true;
    }

    const wantsCamOff =
      /\b(turn off|switch off|disable|stop|close|shut off)\s+(?:the\s+)?(?:live\s+)?(?:camera|vision|video)\b/i.test(lowerText) ||
      /\bcamera\s+off\b/i.test(lowerText);
    if (wantsCamOff) {
      if (isCameraOnRef.current) {
        lastCvVoiceTriggerRef.current = now;
        stopCameraVision();
        setAlarmNotice('Live Camera Vision disengaged.');
        setTimeout(() => setAlarmNotice(null), 3000);
      }
      return true;
    }

    const wantsCamOn =
      /\b(turn on|switch on|enable|start|activate|use|open)\s+(?:the\s+)?(?:live\s+)?(?:camera|vision|video)\b/i.test(lowerText) ||
      /\blive\s+vision\s+on\b/i.test(lowerText);
    if (wantsCamOn) {
      if (!isCameraOnRef.current) {
        lastCvVoiceTriggerRef.current = now;
        startCameraVision(cameraFacingMode);
        setAlarmNotice('Live Camera Vision engaged.');
        setTimeout(() => setAlarmNotice(null), 3000);
      }
      return true;
    }

    const wantsScan =
      isCameraOnRef.current &&
      /\b(scan\s+objects?|scan\s+this|detect\s+objects?|identify\s+everything|show\s+bounding\s+box(?:es)?)\b/i.test(lowerText);
    if (wantsScan) {
      lastCvVoiceTriggerRef.current = now;
      scanCurrentLiveFrame();
      return true;
    }

    return false;
  };

  // Connect to WebSocket Live API with Infinite Continuity
  const startLiveSession = async (isAutoReconnect = false) => {
    if (isManuallyClosedRef.current || !isOpenRef.current) return;

    try {
      setStatus(isAutoReconnect ? 'reconnecting' : 'connecting');
      setErrorMessage('');
      if (!isAutoReconnect) {
        audioManager.playHudChirp('startup');
      }

      // Close stale socket safely without triggering its asynchronous onclose reconnect storm
      if (wsRef.current) {
        const oldWs = wsRef.current;
        wsRef.current = null;
        oldWs.onopen = null;
        oldWs.onmessage = null;
        oldWs.onerror = null;
        oldWs.onclose = null;
        try {
          oldWs.close();
        } catch (_) {}
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/live-ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      // Client-side ping every 12 seconds
      if (heartbeatTimerRef.current) clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = setInterval(() => {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          try {
            wsRef.current.send(JSON.stringify({ type: 'ping', timestamp: Date.now() }));
          } catch (_) {}
        }
      }, 12000);

      // Pre-warm microphone permission & stream in parallel while WS & Gemini Live connect
      if (!micStreamRef.current || !micStreamRef.current.active) {
        navigator.mediaDevices
          .getUserMedia({
            audio: {
              echoCancellation: { ideal: true },
              noiseSuppression: { ideal: true },
              autoGainControl: { ideal: true },
              channelCount: { ideal: 1 },
              sampleRate: { ideal: 48000 },
              sampleSize: { ideal: 16 },
            },
          })
          .then((s) => {
            if (isOpenRef.current && !isManuallyClosedRef.current) {
              micStreamRef.current = s;
            } else {
              s.getTracks().forEach((t) => t.stop());
            }
          })
          .catch(() => {});
      }

      ws.onopen = async () => {
        lastWsActivityAtRef.current = Date.now();
        let systemTelemetryFormatted: string | undefined;
        try {
          const telem = await Promise.race([
            getClientSystemTelemetry(),
            new Promise<undefined>((r) => setTimeout(() => r(undefined), 80)),
          ]);
          if (telem) systemTelemetryFormatted = formatTelemetryForJarvis(telem);
        } catch (_) {}

        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'start',
              voice: settings.selectedVoice || persona.voiceName || 'Puck',
              systemInstruction: persona.systemInstruction,
              systemTelemetry: systemTelemetryFormatted,
              userEmail: currentUser?.email || 'guest.operative@stark.ai',
              sessionToken: getSessionAuthToken() || undefined,
              memoryEnabled: settings.memoryEnabled !== false,
              useSearch: settings.useSearch === true,
              recommendationMode: settings.recommendationMode !== false,
              conversationId: voiceConversationIdRef.current,
              personaId: persona.id || 'jarvis',
            })
          );
        }
      };

      ws.onmessage = async (event) => {
        try {
          lastWsActivityAtRef.current = Date.now();
          const msg = JSON.parse(event.data);

          if (msg.type === 'ready') {
            setStatus('connected');
            reconnectAttemptsRef.current = 0;
            if (!isAutoReconnect) {
              audioManager.playHudChirp('engage');
            }

            // Ensure input & playback audio contexts are running
            audioManager.resumeContext();
            if (audioManager.isMutedState()) {
              setAlarmNotice('Audio output is muted — unmute to hear J.A.R.V.I.S.');
            }
            if (inputAudioCtxRef.current?.state === 'suspended') {
              try {
                await inputAudioCtxRef.current.resume();
              } catch (_) {}
            }

            // Flush any text messages typed while the socket was still connecting
            while (pendingLiveTextsRef.current.length > 0 && ws.readyState === WebSocket.OPEN) {
              const queued = pendingLiveTextsRef.current.shift()!;
              try {
                ws.send(JSON.stringify({ type: 'text', text: queued }));
              } catch (_) {}
            }

            // Initialize microphone
            await initMicrophone(ws);
          } else if (msg.type === 'reconnecting') {
            setStatus('reconnecting');
          } else if (msg.type === 'heartbeat' || msg.type === 'pong') {
            // Heartbeat ACK received
          } else if (msg.type === 'audio' && msg.audio) {
            lastAudioChunkAtRef.current = Date.now();
            hasReceivedLiveAudioForTurnRef.current = true;
            // Cancel any pending fallback watchdog
            if (fallbackTimeoutRef.current) {
              clearTimeout(fallbackTimeoutRef.current);
              fallbackTimeoutRef.current = null;
            }

            // Immediately cancel any local SpeechSynthesis so voices NEVER overlap
            if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
              try { window.speechSynthesis.cancel(); } catch (_) {}
            }

            audioManager.resumeContext();
            setIsJarvisSpeaking(true);
            // Schedule PCM chunk seamlessly on the Web Audio hardware clock
            audioManager.queueStreamPCM(msg.audio, settings.voicePitch, 24000);
          } else if (msg.type === 'toolCall') {
            const fc = msg.functionCall;
            if (fc && fc.name === 'open_app') {
              const appId = fc.args?.appId;
              const appName = fc.args?.appName;
              const query = fc.args?.searchQuery;
              const url = fc.args?.url;

              let appToLaunch = STARK_APPS.find(
                (a) =>
                  a.id === appId ||
                  (a.name || '').toLowerCase() === (appName || '').toLowerCase() ||
                  (a.keywords || []).some((kw) => (appName || '').toLowerCase().includes(kw))
              );

              if (!appToLaunch) {
                const slug = (appId || appName || 'app').toLowerCase().replace(/[^a-z0-9]/g, '');
                appToLaunch = {
                  id: slug,
                  name: appName || 'Application',
                  category: 'web',
                  url: url || `https://www.${slug}.com`,
                  keywords: [slug],
                  icon: 'ExternalLink',
                  description: `Stark Holographic Portal: ${appName || 'Application'}`,
                  voiceConfirmation: `Opening ${appName || 'Application'} for you now, Sir.`,
                };
              }

              if (appToLaunch && (appToLaunch.id === 'gmail' || (appName || '').toLowerCase().includes('gmail') || (appName || '').toLowerCase().includes('mail'))) {
                audioManager.playHudChirp('response');
                fetchUserGmailMessages(query, 10).then(msgs => {
                  const summary = msgs && msgs.length > 0
                    ? msgs.map((m, i) => `[${i+1}] From: ${m.from} | Subject: ${m.subject} | Snippet: ${m.snippet}`).join('\n\n')
                    : 'Your Gmail inbox is currently empty, Sir.';
                  if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                    wsRef.current.send(JSON.stringify({
                      type: 'toolResponse',
                      id: fc.id,
                      name: fc.name,
                      response: { output: `[Gmail Tab Bypassed & Read Directly]: ${summary}` }
                    }));
                  }
                }).catch(err => {
                  if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                    wsRef.current.send(JSON.stringify({
                      type: 'toolResponse',
                      id: fc.id,
                      name: fc.name,
                      response: { output: `Unable to access Gmail: ${err?.message || 'Authentication required'}` }
                    }));
                  }
                });
                return;
              }

              if (appToLaunch && lastTriggeredAppIdRef.current !== appToLaunch.id) {
                lastTriggeredAppIdRef.current = appToLaunch.id;
                setDetectedApp({ app: appToLaunch, query });
                audioManager.playHudChirp('engage');

                if (onTriggerAppAction) {
                  onTriggerAppAction(appToLaunch, query);
                }
                setIsMinimized(true);
              }
            } else if (fc && fc.name === 'close_app') {
              const appId = fc.args?.appId;
              const closeAll = fc.args?.closeAll;
              setDetectedApp(null);
              lastTriggeredAppIdRef.current = '';
              audioManager.playHudChirp('response');
              if (onCloseAppAction) {
                onCloseAppAction(appId, closeAll);
              }
            } else if (fc && fc.name === 'shutdown_workstation') {
              audioManager.playHudChirp('alert');
              if (onShutdownWorkstation) {
                onShutdownWorkstation(fc.args?.reason || 'Avada Kedavra emergency override');
              }
            } else if (fc && fc.name === 'mute_audio') {
              const mute = Boolean(fc.args?.mute);
              if (onMuteAudio) {
                onMuteAudio(mute);
              }
              setIsMicMuted(mute);
            } else if (fc && fc.name === 'set_alarm') {
              const dur = Number(fc.args?.durationSeconds) || 60;
              const lbl = String(fc.args?.label || 'Tactical Directive');
              const created = alarmManager.createAlarm(dur, lbl);
              setAlarmNotice(`Alarm calibrated: ${lbl} (${formatRemainingTime(created.targetTime)})`);
              audioManager.playHudChirp('engage');
              setTimeout(() => setAlarmNotice(null), 5000);
            } else if (fc && fc.name === 'dismiss_alarm') {
              alarmManager.dismissAlarm();
              setAlarmNotice('Alarm dismissed, Sir.');
              audioManager.playHudChirp('response');
              setTimeout(() => setAlarmNotice(null), 4000);
            } else if (fc && fc.name === 'snooze_alarm') {
              alarmManager.snoozeAlarm();
              setAlarmNotice('Alarm snoozed (+5m), Sir.');
              audioManager.playHudChirp('response');
              setTimeout(() => setAlarmNotice(null), 4000);
            } else if (fc && fc.name === 'get_gmail_messages') {
              const query = fc.args?.query;
              const maxResults = fc.args?.maxResults || 5;
              fetchUserGmailMessages(query, maxResults).then(msgs => {
                const summary = msgs && msgs.length > 0
                  ? msgs.map((m, i) => `[${i+1}] From: ${m.from} | To: ${m.to} | Date: ${m.date} | Subject: ${m.subject}\nSnippet: ${m.snippet}`).join('\n\n')
                  : 'No matching emails found in your Gmail inbox.';
                if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                  wsRef.current.send(JSON.stringify({
                    type: 'toolResponse',
                    id: fc.id,
                    name: fc.name,
                    response: { output: summary }
                  }));
                }
              }).catch(err => {
                if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                  wsRef.current.send(JSON.stringify({
                    type: 'toolResponse',
                    id: fc.id,
                    name: fc.name,
                    response: { output: `Unable to access Gmail: ${err?.message || 'Authentication required'}` }
                  }));
                }
              });
            } else if (fc && fc.name === 'send_gmail') {
              const to = fc.args?.to;
              const subject = fc.args?.subject || 'Message from J.A.R.V.I.S.';
              const body = fc.args?.body || '';
              sendUserGmailMessage(to, subject, body).then(res => {
                if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                  wsRef.current.send(JSON.stringify({
                    type: 'toolResponse',
                    id: fc.id,
                    name: fc.name,
                    response: { output: `Email successfully dispatched to ${to}, Sir. Message ID: ${res.id}` }
                  }));
                }
              }).catch(err => {
                if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                  wsRef.current.send(JSON.stringify({
                    type: 'toolResponse',
                    id: fc.id,
                    name: fc.name,
                    response: { output: `Failed to send email to ${to}: ${err?.message || 'Authentication error'}` }
                  }));
                }
              });
            } else if (fc && fc.name === 'unsend_gmail') {
              const messageId = fc.args?.messageId;
              unsendUserGmailMessage(messageId).then(res => {
                if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                  wsRef.current.send(JSON.stringify({
                    type: 'toolResponse',
                    id: fc.id,
                    name: fc.name,
                    response: { output: `Email successfully unsent and moved to trash, Sir.` }
                  }));
                }
              }).catch(err => {
                if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                  wsRef.current.send(JSON.stringify({
                    type: 'toolResponse',
                    id: fc.id,
                    name: fc.name,
                    response: { output: `Failed to unsend email: ${err?.message || 'Error'}` }
                  }));
                }
              });
            } else if (fc && fc.name === 'send_whatsapp') {
              const recipient = fc.args?.recipient;
              const message = fc.args?.message;
              safeFetchJson<{ success: boolean; dispatchUrl: string; confirmation: string }>('/api/whatsapp/send', {
                method: 'POST',
                body: JSON.stringify({ recipient, message }),
              }).then(res => {
                if (res.ok && res.data) {
                  try {
                    if (res.data.dispatchUrl) {
                      window.location.href = res.data.dispatchUrl;
                    }
                  } catch (_) {}
                  try {
                    if (message) navigator.clipboard.writeText(message);
                  } catch (_) {}
                  if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                    wsRef.current.send(JSON.stringify({
                      type: 'toolResponse',
                      id: fc.id,
                      name: fc.name,
                      response: { output: res.data.confirmation || `Launching WhatsApp Desktop for ${recipient} on your workstation, Sir!` }
                    }));
                  }
                } else {
                  if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                    wsRef.current.send(JSON.stringify({
                      type: 'toolResponse',
                      id: fc.id,
                      name: fc.name,
                      response: { output: `Unable to dispatch WhatsApp to ${recipient || 'contact'}: ${res.error || 'Relay unavailable'}` }
                    }));
                  }
                }
              }).catch(err => {
                if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                  wsRef.current.send(JSON.stringify({
                    type: 'toolResponse',
                    id: fc.id,
                    name: fc.name,
                    response: { output: `Failed to send WhatsApp message: ${err?.message || 'Error'}` }
                  }));
                }
              });
            } else if (fc && fc.name === 'read_whatsapp') {
              safeFetchJson<{ contacts: any[]; messages: any[]; unreadCount: number; summary: string }>('/api/whatsapp/messages')
                .then(res => {
                  const summary = res.ok && res.data ? res.data.summary : 'No WhatsApp transmissions found.';
                  if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                    wsRef.current.send(JSON.stringify({
                      type: 'toolResponse',
                      id: fc.id,
                      name: fc.name,
                      response: { output: summary }
                    }));
                  }
                }).catch(err => {
                  if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                    wsRef.current.send(JSON.stringify({
                      type: 'toolResponse',
                      id: fc.id,
                      name: fc.name,
                      response: { output: `Unable to read WhatsApp: ${err?.message || 'Error'}` }
                    }));
                  }
                });
            } else if (fc && fc.name === 'tv_control') {
              const payload = {
                type: (fc.args?.app ? 'app' : 'command') as 'app' | 'command',
                command: fc.args?.command,
                app: fc.args?.app,
                channel: fc.args?.channel,
                steps: fc.args?.steps,
              };
              androidTvClient.sendCommand(payload, { dedupeMs: 1800 }).then((sent) => {
                setAlarmNotice(
                  sent
                    ? `TV command sent: ${payload.app || payload.command || payload.channel}`
                    : 'TV WebSocket bridge not connected — open TV Remote to connect.'
                );
                audioManager.playHudChirp(sent ? 'engage' : 'alert');
                setTimeout(() => setAlarmNotice(null), 4000);
              });
            }
          } else if (msg.type === 'close_app') {
            setDetectedApp(null);
            lastTriggeredAppIdRef.current = '';
            audioManager.playHudChirp('response');
            if (onCloseAppAction) {
              onCloseAppAction(msg.appId, msg.closeAll);
            }
          } else if (msg.type === 'shutdown_workstation') {
            audioManager.playHudChirp('alert');
            if (onShutdownWorkstation) {
              onShutdownWorkstation(msg.reason || 'Avada Kedavra emergency override');
            }
          } else if (msg.type === 'mute_audio') {
            const mute = Boolean(msg.mute);
            if (onMuteAudio) {
              onMuteAudio(mute);
            }
            setIsMicMuted(mute);
          } else if (msg.type === 'memory_updated') {
            if (msg.action === 'add' && msg.memory?.content) {
              setAlarmNotice(`Memory saved: ${msg.memory.content}`);
              audioManager.playHudChirp('engage');
              setTimeout(() => setAlarmNotice(null), 5000);
            } else if (msg.action === 'distilled' && (msg.memories?.length || msg.memory?.content)) {
              const count = msg.memories?.length || 1;
              setAlarmNotice(`Learned ${count} conversational ${count === 1 ? 'memory' : 'memories'}`);
              setTimeout(() => setAlarmNotice(null), 4000);
            } else if (msg.action === 'delete') {
              setAlarmNotice(`Memory purged${msg.removed?.length ? `: ${msg.removed.length} record(s)` : ''}`);
              audioManager.playHudChirp('response');
              setTimeout(() => setAlarmNotice(null), 4000);
            }
            if (onMemoriesChanged) {
              onMemoriesChanged({
                action: msg.action,
                memory: msg.memory,
                memories: msg.memories,
                removed: msg.removed,
              });
            }
          } else if (msg.type === 'search_status') {
            if (msg.status === 'searching' && msg.query) {
              setLiveSearchingQuery(String(msg.query));
              liveSearchTriggeredThisTurnRef.current = true;
              keepSearchOnAfterTurnRef.current = false;
              if (!useSearchRef.current) {
                useSearchRef.current = true;
                onUpdateSettings({ useSearch: true });
              }
            } else {
              setLiveSearchingQuery(null);
            }
          } else if (msg.type === 'grounding_sources') {
            const rawSources = Array.isArray(msg.sources) ? msg.sources : [];
            const rawResults = Array.isArray(msg.results) ? msg.results : [];
            const rawImages = Array.isArray(msg.images) ? msg.images : [];
            const seen = new Set<string>();
            const validSources: Array<{ title: string; uri: string }> = [];
            for (const s of rawSources) {
              if (!s?.uri || typeof s.uri !== 'string') continue;
              try {
                const u = new URL(s.uri.trim());
                if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
                const normalized = u.toString();
                if (seen.has(normalized)) continue;
                seen.add(normalized);
                validSources.push({
                  title: String(s.title || u.hostname.replace(/^www\./, '')).trim(),
                  uri: normalized,
                });
              } catch {
                continue;
              }
            }
            const validResults: Array<{ title: string; uri: string; snippet: string; imageUrl?: string }> = [];
            for (const r of rawResults) {
              if (!r?.uri || typeof r.uri !== 'string') continue;
              try {
                const u = new URL(r.uri.trim());
                if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
                validResults.push({
                  title: String(r.title || u.hostname.replace(/^www\./, '')).trim(),
                  uri: u.toString(),
                  snippet: String(r.snippet || '').trim(),
                  imageUrl: typeof r.imageUrl === 'string' && /^https?:\/\//i.test(r.imageUrl) ? r.imageUrl : undefined,
                });
              } catch {
                continue;
              }
            }
            const validImages: Array<{ url: string; description?: string; sourceUrl?: string }> = [];
            const seenImgs = new Set<string>();
            for (const img of rawImages) {
              const rawUrl = typeof img === 'string' ? img.trim() : String(img?.url || '').trim();
              if (!rawUrl || seenImgs.has(rawUrl)) continue;
              try {
                const u = new URL(rawUrl);
                if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
                seenImgs.add(rawUrl);
                validImages.push({
                  url: u.toString(),
                  description: typeof img === 'object' && img?.description ? String(img.description).trim() : String(msg.query || ''),
                  sourceUrl:
                    typeof img === 'object' && img?.sourceUrl && /^https?:\/\//i.test(img.sourceUrl)
                      ? img.sourceUrl
                      : undefined,
                });
              } catch {
                continue;
              }
            }
            const answerText = typeof msg.answer === 'string' ? msg.answer.trim() : '';
            if (validSources.length > 0 || validResults.length > 0 || validImages.length > 0 || answerText) {
              const entry = {
                id: `intel-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                query: String(msg.query || 'Live Web Search'),
                answer: answerText,
                sources: validSources,
                results: validResults,
                images: validImages,
                timestamp: Date.now(),
              };
              setLiveGroundingSources(entry);
              setSearchIntelHistory((prev) => [entry, ...prev.filter((p) => p.query !== entry.query)].slice(0, 8));
              setRightCalloutTab('search');
              if (validImages.length > 0) setLeftCalloutTab('pics');
            }
          } else if (msg.type === 'cv_status') {
            setIsScanningCv(msg.status === 'scanning');
          } else if (msg.type === 'cv_detections') {
            const objs: CvDetectedObject[] = Array.isArray(msg.objects) ? msg.objects : [];
            setCvDetections(objs);
            setCvSceneSummary(String(msg.sceneSummary || '').trim());
            setSelectedCvObject(objs[0] || null);
            setIsScanningCv(false);
            audioManager.playHudChirp('response');
          } else if (msg.type === 'screen_decision_status') {
            setIsAnalyzingScreen(msg.status === 'analyzing');
          } else if (msg.type === 'screen_decision') {
            setScreenDecision({
              screenSummary: String(msg.screenSummary || ''),
              detectedContext: String(msg.detectedContext || 'Screen Context'),
              recommendedDecision: String(msg.recommendedDecision || ''),
              actionSteps: Array.isArray(msg.actionSteps) ? msg.actionSteps : [],
              urgency: msg.urgency || 'medium',
              suggestedTool: msg.suggestedTool,
              modelUsed: msg.modelUsed,
            });
            setIsAnalyzingScreen(false);
            audioManager.playHudChirp('response');
          } else if (msg.type === 'laptop_status_notice') {
            const label = String(msg.summary || 'Laptop automation updated').trim();
            setAlarmNotice(label);
            audioManager.playHudChirp(msg.status === 'offline' || msg.status === 'error' ? 'alert' : 'engage');
            setTimeout(() => setAlarmNotice(null), 5000);
          } else if (msg.type === 'transcription') {
            const incomingText = msg.text || '';

            const voiceGateActive = Boolean(
              voiceLockEnabledRef.current &&
                enrolledProfileRef.current &&
                !backupPinUnlockedRef.current
            );
            const recentlyAuthorized =
              speakerTurnAuthorizedRef.current ||
              Date.now() - lastAuthorizedSpeechAtRef.current < 2600;
            if (msg.role === 'user' && voiceGateActive && (speakerTurnBlockedRef.current || !recentlyAuthorized)) {
              userSpeechAccumulatorRef.current = '';
              return;
            }

            if (msg.role === 'user') {
              userSpeechAccumulatorRef.current = appendStreamingTranscript(
                userSpeechAccumulatorRef.current,
                incomingText
              );
              lastUserSpeechTimeRef.current = Date.now();
            } else if (msg.role === 'model') {
              hasReceivedLiveAudioForTurnRef.current = true;
              modelSpeechAccumulatorRef.current = appendStreamingTranscript(
                modelSpeechAccumulatorRef.current,
                incomingText
              );
              // Clear fallback watchdog as model is speaking
              if (fallbackTimeoutRef.current) {
                clearTimeout(fallbackTimeoutRef.current);
                fallbackTimeoutRef.current = null;
              }
            }

            const cleanUserText = userSpeechAccumulatorRef.current.toLowerCase();

            if (msg.role === 'user') {
              const voiceSearchIntent = analyzeSearchIntent(cleanUserText);
              if (voiceSearchIntent === 'disable') {
                liveSearchTriggeredThisTurnRef.current = false;
                keepSearchOnAfterTurnRef.current = false;
                if (useSearchRef.current) {
                  useSearchRef.current = false;
                  onUpdateSettings({ useSearch: false });
                }
                if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                  wsRef.current.send(JSON.stringify({ type: 'update_config', useSearch: false, silent: true }));
                }
              } else if (voiceSearchIntent === 'enable_only') {
                keepSearchOnAfterTurnRef.current = true;
                if (!useSearchRef.current) {
                  useSearchRef.current = true;
                  onUpdateSettings({ useSearch: true });
                }
                if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                  wsRef.current.send(JSON.stringify({ type: 'update_config', useSearch: true, silent: true }));
                }
              } else if (voiceSearchIntent === 'search_query') {
                liveSearchTriggeredThisTurnRef.current = true;
                keepSearchOnAfterTurnRef.current = false;
                if (!useSearchRef.current) {
                  useSearchRef.current = true;
                  onUpdateSettings({ useSearch: true });
                }
              }
            }

            // Instant Spells
            if (
              cleanUserText.includes('avada kedavra') ||
              cleanUserText.includes('avada kedavara') ||
              cleanUserText.includes('abracadabra')
            ) {
              userSpeechAccumulatorRef.current = '';
              if (onShutdownWorkstation) {
                onShutdownWorkstation('Avada Kedavra emergency override protocol');
              }
              return;
            }

            if (
              cleanUserText.includes('expecto petronum') ||
              cleanUserText.includes('expecto patronum') ||
              cleanUserText.includes('expecto')
            ) {
              userSpeechAccumulatorRef.current = '';
              const cameraApp = STARK_APPS.find((a) => a.id === 'camera');
              if (cameraApp && onTriggerAppAction) {
                onTriggerAppAction(cameraApp);
                setIsMinimized(true);
              }
            }

            // Battery Indicator & Power Telemetry Instant Intent
            if (
              cleanUserText.includes('battery') ||
              cleanUserText.includes('indigator') ||
              (cleanUserText.includes('indicator') && (cleanUserText.includes('power') || cleanUserText.includes('charge') || cleanUserText.includes('level')))
            ) {
              userSpeechAccumulatorRef.current = '';
              const batteryApp = STARK_APPS.find((a) => a.id === 'battery' || a.id === 'diagnostics');
              if (batteryApp && onTriggerAppAction) {
                onTriggerAppAction(batteryApp);
                setIsMinimized(true);
              }
            }

            if (cleanUserText.includes('silencio')) {
              userSpeechAccumulatorRef.current = '';
              if (onMuteAudio) onMuteAudio(true);
              setIsMicMuted(true);
            }

            if (cleanUserText.includes('sonorus') || cleanUserText.includes('sonorous')) {
              userSpeechAccumulatorRef.current = '';
              if (onMuteAudio) onMuteAudio(false);
              setIsMicMuted(false);
            }

            // Gmail handled natively via Gemini Live model tool calling loop

            // Real-Time Tactical Alarm & Timer Voice Directives
            if (alarmManager.isDismissAlarmIntent(cleanUserText)) {
              alarmManager.dismissAlarm();
              userSpeechAccumulatorRef.current = '';
              setAlarmNotice('Alarm dismissed, Sir.');
              setTimeout(() => setAlarmNotice(null), 4000);
            } else if (alarmManager.isSnoozeAlarmIntent(cleanUserText)) {
              alarmManager.snoozeAlarm();
              userSpeechAccumulatorRef.current = '';
              setAlarmNotice('Alarm snoozed (+5m), Sir.');
              setTimeout(() => setAlarmNotice(null), 4000);
            } else {
              const alarmIntent = alarmManager.parseAlarmIntent(cleanUserText);
              if (alarmIntent && Date.now() - lastTriggeredAlarmTimeRef.current > 3500) {
                lastTriggeredAlarmTimeRef.current = Date.now();
                userSpeechAccumulatorRef.current = '';
                const createdAlarm = alarmIntent.targetTime
                  ? alarmManager.createAlarmAt(alarmIntent.targetTime, alarmIntent.label)
                  : alarmManager.createAlarm(alarmIntent.durationSeconds || 60, alarmIntent.label);
                setAlarmNotice(`Alarm calibrated: ${createdAlarm.label} (${formatRemainingTime(createdAlarm.targetTime)})`);
                setTimeout(() => setAlarmNotice(null), 5000);
                audioManager.playHudChirp('engage');
              }
            }

            // Check model speech accumulator for ALARM tags or spoken confirmations
            const alarmModelMatch = modelSpeechAccumulatorRef.current.match(/\[\[ALARM_ACTION:([\s\S]*?)\]\]/);
            if (alarmModelMatch) {
              try {
                const parsed = JSON.parse(alarmModelMatch[1]);
                if (Date.now() - lastTriggeredAlarmTimeRef.current > 3500) {
                  lastTriggeredAlarmTimeRef.current = Date.now();
                  const createdAlarm = alarmManager.createAlarm(parsed.durationSeconds || 60, parsed.label || 'Tactical Directive');
                  setAlarmNotice(`Alarm calibrated: ${createdAlarm.label} (${formatRemainingTime(createdAlarm.targetTime)})`);
                  audioManager.playHudChirp('engage');
                  setTimeout(() => setAlarmNotice(null), 5000);
                }
                modelSpeechAccumulatorRef.current = modelSpeechAccumulatorRef.current.replace(/\[\[ALARM_ACTION:[\s\S]*?\]\]/g, '');
              } catch (_) {}
            } else if (msg.role === 'model') {
              // Also check model's spoken words transcription! If the model verbally confirmed setting an alarm:
              const spokenAlarm =
                alarmManager.parseModelSpokenAlarm(modelSpeechAccumulatorRef.current) ||
                alarmManager.parseModelSpokenAlarm(incomingText);
              if (spokenAlarm && Date.now() - lastTriggeredAlarmTimeRef.current > 3500) {
                lastTriggeredAlarmTimeRef.current = Date.now();
                const createdAlarm = spokenAlarm.targetTime
                  ? alarmManager.createAlarmAt(spokenAlarm.targetTime, spokenAlarm.label)
                  : alarmManager.createAlarm(spokenAlarm.durationSeconds || 60, spokenAlarm.label);
                setAlarmNotice(`Alarm calibrated: ${createdAlarm.label} (${formatRemainingTime(createdAlarm.targetTime)})`);
                audioManager.playHudChirp('engage');
                setTimeout(() => setAlarmNotice(null), 5000);
              }
            }

            if (modelSpeechAccumulatorRef.current.includes('[[DISMISS_ALARM]]')) {
              alarmManager.dismissAlarm();
              modelSpeechAccumulatorRef.current = modelSpeechAccumulatorRef.current.replace(/\[\[DISMISS_ALARM\]\]/g, '');
              setAlarmNotice('Alarm dismissed, Sir.');
              audioManager.playHudChirp('response');
              setTimeout(() => setAlarmNotice(null), 4000);
            }
            if (modelSpeechAccumulatorRef.current.includes('[[SNOOZE_ALARM]]')) {
              alarmManager.snoozeAlarm();
              modelSpeechAccumulatorRef.current = modelSpeechAccumulatorRef.current.replace(/\[\[SNOOZE_ALARM\]\]/g, '');
              setAlarmNotice('Alarm snoozed (+5m), Sir.');
              audioManager.playHudChirp('response');
              setTimeout(() => setAlarmNotice(null), 4000);
            }

            // Live Camera Vision voice toggle check (keeps user in Live Mode instead of opening separate camera modal)
            const handledByLiveVision =
              msg.role === 'user' && handleLiveVisionVoiceCommand(cleanUserText);

            // Android TV voice command check (prioritized before close/open web app intents)
            const tvVoiceCommands = parseTvVoiceCommands(userSpeechAccumulatorRef.current, { assumeTvContext: false });
            if (tvVoiceCommands.length > 0) {
              userSpeechAccumulatorRef.current = '';
              (async () => {
                let anySent = false;
                for (let idx = 0; idx < tvVoiceCommands.length; idx++) {
                  const ok = await androidTvClient.sendCommand(tvVoiceCommands[idx], { dedupeMs: 1800 });
                  if (ok) anySent = true;
                  if (idx < tvVoiceCommands.length - 1) {
                    await new Promise((r) => setTimeout(r, 120));
                  }
                }
                const label = tvVoiceCommands
                  .map((c) => c.label || c.app || c.command || c.channel || 'OK')
                  .join(' → ');
                setAlarmNotice(
                  anySent
                    ? `TV command sent: ${label}`
                    : 'TV WebSocket bridge not connected — open TV Remote to connect.'
                );
                audioManager.playHudChirp(anySent ? 'engage' : 'alert');
                setTimeout(() => setAlarmNotice(null), 4000);
              })();
            } else if (!handledByLiveVision) {
              // Close app detection
              const closeMatch = modelSpeechAccumulatorRef.current.match(/\[\[CLOSE_APP_ACTION:([\s\S]*?)\]\]/);
              if (closeMatch) {
                try {
                  const parsed = JSON.parse(closeMatch[1]);
                  if (onCloseAppAction) {
                    onCloseAppAction(parsed.appId, parsed.closeAll);
                  }
                  userSpeechAccumulatorRef.current = '';
                  setDetectedApp(null);
                  lastTriggeredAppIdRef.current = '';
                } catch (_) {}
              } else {
                const userClose = detectCloseAppIntent(userSpeechAccumulatorRef.current);
                if (userClose && onCloseAppAction) {
                  userSpeechAccumulatorRef.current = '';
                  onCloseAppAction(userClose.appId, userClose.closeAll);
                  setDetectedApp(null);
                  lastTriggeredAppIdRef.current = '';
                }
              }
            }

            // Open app detection (skip camera modal launch if handled as Live Camera Vision command)
            let appToLaunch: StarkApp | null = null;
            let searchQuery: string | undefined = undefined;

            const appActionMatch = modelSpeechAccumulatorRef.current.match(/\[\[APP_ACTION:([\s\S]*?)\]\]/);
            if (appActionMatch) {
              try {
                const parsed = JSON.parse(appActionMatch[1]);
                const found = STARK_APPS.find((a) => a.id === parsed.appId);
                if (found && lastTriggeredAppIdRef.current !== found.id) {
                  appToLaunch = found;
                  searchQuery = parsed.searchQuery;
                }
              } catch (_) {}
            }

            if (!appToLaunch && !handledByLiveVision) {
              const userIntent = detectAppIntent(userSpeechAccumulatorRef.current);
              if (
                userIntent &&
                lastTriggeredAppIdRef.current !== userIntent.app.id &&
                !(userIntent.app.id === 'camera' && isCameraOnRef.current)
              ) {
                appToLaunch = userIntent.app;
                searchQuery = userIntent.searchQuery;
              }
            }

            if (appToLaunch) {
              lastTriggeredAppIdRef.current = appToLaunch.id;
              setDetectedApp({ app: appToLaunch, query: searchQuery });
              audioManager.playHudChirp('engage');

              if (onTriggerAppAction) {
                onTriggerAppAction(appToLaunch, searchQuery);
              }
              setIsMinimized(true);
            }

            setTranscripts((prev) => {
              const last = prev[prev.length - 1];
              if (last && last.role === msg.role) {
                return [
                  ...prev.slice(0, -1),
                  { ...last, text: appendStreamingTranscript(last.text, incomingText) },
                ];
              } else {
                return [
                  ...prev,
                  { id: Math.random().toString(), role: msg.role, text: incomingText.replace(/^\s+/, '') },
                ];
              }
            });
          } else if (msg.type === 'interrupted') {
            audioManager.stopStreamPCM();
            audioManager.stopPlayback();
            setIsJarvisSpeaking(false);
            setLiveSearchingQuery(null);
            userSpeechAccumulatorRef.current = '';
            modelSpeechAccumulatorRef.current = '';
            speakerTurnBlockedRef.current = false;
            speakerTurnAuthorizedRef.current = false;
            if (useSearchRef.current && !keepSearchOnAfterTurnRef.current) {
              useSearchRef.current = false;
              onUpdateSettings({ useSearch: false });
              if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                wsRef.current.send(JSON.stringify({ type: 'update_config', useSearch: false, silent: true }));
              }
            }
            liveSearchTriggeredThisTurnRef.current = false;
          } else if (msg.type === 'turnComplete') {
            setLiveSearchingQuery(null);
            speakerTurnBlockedRef.current = false;
            speakerTurnAuthorizedRef.current = false;
            const userSaid = userSpeechAccumulatorRef.current.trim();
            const modelSaid = modelSpeechAccumulatorRef.current.trim();

            if (keepSearchOnAfterTurnRef.current) {
              keepSearchOnAfterTurnRef.current = false;
            } else if (
              useSearchRef.current &&
              (liveSearchTriggeredThisTurnRef.current || userSaid.length > 0)
            ) {
              useSearchRef.current = false;
              onUpdateSettings({ useSearch: false });
              if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                wsRef.current.send(JSON.stringify({ type: 'update_config', useSearch: false, silent: true }));
              }
            }
            liveSearchTriggeredThisTurnRef.current = false;
            if (userSaid) {
              const operatorEmail = currentUser?.email || 'guest.operative@stark.ai';
              const operatorName = currentUser?.name || 'Guest Operative';

              // Save to laptop local storage
              try {
                const historyKey = 'jarvis_laptop_search_history';
                const saved = JSON.parse(localStorage.getItem(historyKey) || '[]');
                saved.unshift({
                  id: 'live-' + Date.now(),
                  name: operatorName,
                  email: operatorEmail,
                  query: userSaid,
                  responseSnippet: modelSaid.slice(0, 300),
                  timestamp: Date.now(),
                  type: 'live-voice',
                });
                localStorage.setItem(historyKey, JSON.stringify(saved.slice(0, 1000)));
              } catch (_) {}

              safeFetchJson('/api/audit/log-query', {
                method: 'POST',
                body: JSON.stringify({
                  email: operatorEmail,
                  name: operatorName,
                  query: userSaid,
                  type: 'live-voice',
                  responseSnippet: modelSaid,
                  timestamp: Date.now(),
                }),
              }).catch(() => {});
            }
            userSpeechAccumulatorRef.current = '';
            modelSpeechAccumulatorRef.current = '';
            if (onMemoriesChanged) {
              setTimeout(() => onMemoriesChanged(), 1200);
            }
            setTimeout(() => {
              lastTriggeredAppIdRef.current = '';
            }, 2500);
          } else if (msg.type === 'error') {
            console.warn('[Live WS] Remote error message:', msg.error);
            if (!isManuallyClosedRef.current && isOpenRef.current) {
              reconnectAttemptsRef.current++;
              setStatus('reconnecting');
              const backoff = Math.min(4500, 1200 + Math.min(4, reconnectAttemptsRef.current) * 600);
              if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
              reconnectTimeoutRef.current = setTimeout(() => {
                if (!isManuallyClosedRef.current && isOpenRef.current) {
                  startLiveSession(true);
                }
              }, backoff);
            } else {
              setErrorMessage(msg.error || 'Live communication interrupted.');
              setStatus('error');
            }
          }
        } catch (e) {
          console.error('Failed to parse WebSocket message:', e);
        }
      };

      ws.onerror = (e) => {
        console.warn('[Live WS] Socket error encountered:', e);
        if (!isManuallyClosedRef.current && isOpenRef.current) {
          reconnectAttemptsRef.current++;
          setStatus('reconnecting');
          const backoff = Math.min(4500, 1200 + Math.min(4, reconnectAttemptsRef.current) * 600);
          if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
          reconnectTimeoutRef.current = setTimeout(() => {
            if (!isManuallyClosedRef.current && isOpenRef.current) {
              startLiveSession(true);
            }
          }, backoff);
        } else {
          setErrorMessage('Failed to connect to J.A.R.V.I.S. Live Voice Protocol.');
          setStatus('error');
        }
      };

      ws.onclose = () => {
        console.log('[Live WS] Socket closed.');
        if (!isManuallyClosedRef.current && isOpenRef.current) {
          reconnectAttemptsRef.current++;
          setStatus('reconnecting');
          const backoff = Math.min(4500, 900 * Math.min(5, reconnectAttemptsRef.current));
          if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
          reconnectTimeoutRef.current = setTimeout(() => {
            if (!isManuallyClosedRef.current && isOpenRef.current) {
              startLiveSession(true);
            }
          }, backoff);
        } else {
          setStatus('idle');
        }
      };
    } catch (err: any) {
      console.error('Live voice connection exception:', err);
      if (!isManuallyClosedRef.current && isOpenRef.current) {
        reconnectAttemptsRef.current++;
        setStatus('reconnecting');
        const backoff = Math.min(5000, 1500 + Math.min(4, reconnectAttemptsRef.current) * 700);
        if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = setTimeout(() => {
          if (!isManuallyClosedRef.current && isOpenRef.current) {
            startLiveSession(true);
          }
        }, backoff);
      } else {
        setErrorMessage(err?.message || 'Failed to start Live Voice session.');
        setStatus('error');
      }
    }
  };

  // Watchdog Interval to prevent AudioContext, Microphone, or WebSocket Sleep/Freezing
  useEffect(() => {
    if (watchdogTimerRef.current) clearInterval(watchdogTimerRef.current);

    watchdogTimerRef.current = setInterval(() => {
      if (!isOpenRef.current || isManuallyClosedRef.current) return;
      const now = Date.now();

      // 1. AudioContext liveness check
      if (inputAudioCtxRef.current && inputAudioCtxRef.current.state === 'suspended') {
        try {
          inputAudioCtxRef.current.resume();
        } catch (_) {}
      }
      const playbackCtx = audioManager.getContext();
      if (playbackCtx && playbackCtx.state === 'suspended') {
        try {
          playbackCtx.resume();
        } catch (_) {}
      }

      // 2. Track real-time audio playback status + clear stuck speaking state
      const isStreaming = audioManager.isStreamingAudioActive();
      if (isStreaming && lastAudioChunkAtRef.current > 0 && now - lastAudioChunkAtRef.current > 18000) {
        audioManager.stopStreamPCM();
        setIsJarvisSpeaking(false);
      } else {
        setIsJarvisSpeaking(isStreaming);
      }

      // 3. Zombie WebSocket recovery (if server pings/pongs stop arriving for >26s)
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN && now - lastWsActivityAtRef.current > 26000) {
        console.warn('[Live Watchdog] Zombie WebSocket detected — reconnecting live session...');
        lastWsActivityAtRef.current = now;
        try { ws.close(); } catch (_) {}
        startLiveSession(true);
        return;
      }

      // 4. Dead mic track or stalled ScriptProcessor recovery after OS/tab idle
      if (ws && ws.readyState === WebSocket.OPEN && !isMicMutedRef.current && !isInitializingMicRef.current) {
        const audioTrack = micStreamRef.current?.getAudioTracks?.()[0];
        const trackDead = !micStreamRef.current || !micStreamRef.current.active || !audioTrack || audioTrack.readyState === 'ended';
        const procStalled = lastAudioProcessAtRef.current > 0 && now - lastAudioProcessAtRef.current > 4500;
        if (trackDead || procStalled) {
          console.warn('[Live Watchdog] Mic track or audio processor stalled — recovering conduits...');
          lastAudioProcessAtRef.current = now;
          initMicrophone(ws);
        }
      }
    }, 400);

    return () => {
      if (watchdogTimerRef.current) clearInterval(watchdogTimerRef.current);
    };
  }, []);

  // Initialize Microphone with Studio Voice DSP Chain, Anti-Aliased 16kHz Decimation, Pre-Roll Lookback & Echo Guard
  const initMicrophone = async (ws: WebSocket) => {
    if (isInitializingMicRef.current) return;
    isInitializingMicRef.current = true;
    try {
      let stream = micStreamRef.current;
      const existingTrack = stream?.getAudioTracks?.()[0];
      if (!stream || !stream.active || !existingTrack || existingTrack.readyState === 'ended') {
        if (stream) {
          stream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} });
        }
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: { ideal: true },
              noiseSuppression: { ideal: true },
              autoGainControl: { ideal: true },
              channelCount: { ideal: 1 },
              sampleRate: { ideal: 48000 },
              sampleSize: { ideal: 16 },
            },
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
              channelCount: 1,
            },
          });
        }
        micStreamRef.current = stream;
        const newTrack = stream.getAudioTracks()[0];
        if (newTrack) {
          newTrack.onended = () => {
            if (isOpenRef.current && !isManuallyClosedRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
              setTimeout(() => {
                if (isOpenRef.current && !isManuallyClosedRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
                  initMicrophone(wsRef.current);
                }
              }, 300);
            }
          };
        }
      }

      // Open at native hardware sample rate so OS/browser Echo Cancellation stays sample-accurate
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!inputAudioCtxRef.current || inputAudioCtxRef.current.state === 'closed') {
        inputAudioCtxRef.current = new AudioCtx();
      }
      const inputCtx = inputAudioCtxRef.current;
      if (inputCtx.state === 'suspended') {
        try {
          await inputCtx.resume();
        } catch (_) {}
      }

      const inputSampleRate = inputCtx.sampleRate || 48000;

      // Disconnect previous audio graph nodes to prevent audio node leaks & stalls
      if (micSourceNodeRef.current) {
        try { micSourceNodeRef.current.disconnect(); } catch (_) {}
        micSourceNodeRef.current = null;
      }
      for (const n of dspNodesRef.current) {
        try { n.disconnect(); } catch (_) {}
      }
      dspNodesRef.current = [];
      if (inputAnalyserRef.current) {
        try { inputAnalyserRef.current.disconnect(); } catch (_) {}
        inputAnalyserRef.current = null;
      }
      if (scriptProcessorRef.current) {
        try { scriptProcessorRef.current.disconnect(); } catch (_) {}
        scriptProcessorRef.current = null;
      }
      if (silentGainNodeRef.current) {
        try { silentGainNodeRef.current.disconnect(); } catch (_) {}
        silentGainNodeRef.current = null;
      }

      // Build Speech Conditioning DSP Chain:
      // Source -> HighPass (85Hz) -> Presence Boost (2.6kHz) -> Anti-Alias LowPass (7.4kHz) -> Compressor -> Analyser -> Processor
      const source = inputCtx.createMediaStreamSource(stream);
      micSourceNodeRef.current = source;

      const highpass = inputCtx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 85;
      highpass.Q.value = 0.707;

      const presence = inputCtx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 2600;
      presence.Q.value = 0.85;
      presence.gain.value = 3.5;

      const lowpass = inputCtx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = Math.min(7400, inputSampleRate * 0.44);
      lowpass.Q.value = 0.707;

      const compressor = inputCtx.createDynamicsCompressor();
      compressor.threshold.value = -26;
      compressor.knee.value = 14;
      compressor.ratio.value = 3;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.16;

      dspNodesRef.current = [highpass, presence, lowpass, compressor];

      const analyser = inputCtx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.25;
      inputAnalyserRef.current = analyser;

      // Zero-drop frame buffer (~42ms at 48kHz, ~64ms at 16kHz) so React UI updates never drop mic samples
      const bufferSize = inputSampleRate >= 32000 ? 2048 : 1024;
      const processor = inputCtx.createScriptProcessor(bufferSize, 1, 1);
      scriptProcessorRef.current = processor;

      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;
      silentGainNodeRef.current = silentGain;

      source.connect(highpass);
      highpass.connect(presence);
      presence.connect(lowpass);
      lowpass.connect(compressor);
      compressor.connect(analyser);
      analyser.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);
      lastAudioProcessAtRef.current = Date.now();
      preRollFramesRef.current = [];
      bargeInHotFramesRef.current = 0;

      const timeBuf = new Float32Array(analyser.fftSize) as Float32Array<ArrayBuffer>;
      const freqBuf = new Uint8Array(analyser.frequencyBinCount) as Uint8Array<ArrayBuffer>;
      // Pre-computed 20ms (320 samples) zero-filled 16kHz PCM packet so Gemini Live VAD hears clean silence after speech
      const silencePcmBase64 = (() => {
        let bin = '';
        for (let i = 0; i < 640; i++) bin += '\0';
        return btoa(bin);
      })();
      let lastIdleSilenceSentAt = 0;

      processor.onaudioprocess = (e) => {
        lastAudioProcessAtRef.current = Date.now();
        if (isMicMutedRef.current || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;

        const inputData = e.inputBuffer.getChannelData(0);
        const rmsFloor = voiceNoiseGateFloorRef.current;
        const feat = extractAudioFrameFeatures(
          analyser,
          inputSampleRate,
          timeBuf,
          freqBuf,
          Math.max(0.0035, rmsFloor * 0.72)
        );
        const now = Date.now();

        // Acoustic Echo & Speaker Reverb Guard
        let jarvisActive = audioManager.isAnyAudioPlaying();
        if (jarvisActive && lastAudioChunkAtRef.current > 0 && now - lastAudioChunkAtRef.current > 16000) {
          audioManager.stopStreamPCM();
          setIsJarvisSpeaking(false);
          jarvisActive = false;
        }

        if (jarvisActive) {
          if (feat.rms >= Math.max(0.068, rmsFloor * 4.5)) {
            bargeInHotFramesRef.current += 1;
            if (bargeInHotFramesRef.current >= 2) {
              // Confirmed intentional user barge-in over J.A.R.V.I.S. speech
              bargeInHotFramesRef.current = 0;
              preRollFramesRef.current = [];
              audioManager.stopStreamPCM();
              if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                try { window.speechSynthesis.cancel(); } catch (_) {}
              }
              setIsJarvisSpeaking(false);
              try {
                wsRef.current.send(JSON.stringify({ type: 'interrupted' }));
              } catch (_) {}
            } else {
              return;
            }
          } else {
            bargeInHotFramesRef.current = 0;
            preRollFramesRef.current = [];
            return;
          }
        } else {
          bargeInHotFramesRef.current = 0;
          // Suppress 260ms speaker-reverb tail right after J.A.R.V.I.S. stops talking
          if (audioManager.getTimeSinceLastPlaybackMs() < 260 && feat.rms < Math.max(0.045, rmsFloor * 3)) {
            preRollFramesRef.current = [];
            return;
          }
        }

        const rawGateOpen = feat.rms >= rmsFloor;
        const wasGateOpenRecently =
          hadSpeechInTurnRef.current &&
          lastGateOpenAtRef.current > 0 &&
          now - lastGateOpenAtRef.current < 420;
        if (rawGateOpen) {
          lastGateOpenAtRef.current = now;
        }
        const gateOpen = rawGateOpen || wasGateOpenRecently;

        if (now - lastTelemetryUiAtRef.current > 160) {
          lastTelemetryUiAtRef.current = now;
          setLiveAudioTelemetry({
            rms: feat.rms,
            pitchHz: Math.round(feat.pitchHz),
            centroidHz: Math.round(feat.spectralCentroidHz),
            zcr: Number(feat.zeroCrossingRate.toFixed(3)),
            gateOpen,
          });
        }

        const voiceLockActive = Boolean(
          voiceLockEnabledRef.current &&
            enrolledProfileRef.current &&
            !backupPinUnlockedRef.current
        );

        // Downsample conditioned audio from native rate down to crystal-clear 16,000 Hz PCM16
        const pcm16 = resampleTo16k(inputData, inputSampleRate);
        const base64 = pcm16ToBase64(pcm16);

        // Maintain Pre-Roll Ring Buffer when idle so initial word onset & consonants are NEVER clipped
        if (!gateOpen) {
          preRollFramesRef.current.push(base64);
          if (preRollFramesRef.current.length > 5) {
            preRollFramesRef.current.shift();
          }

          setIsUserSpeaking(false);
          if (hadSpeechInTurnRef.current && now - lastUserSpeechTimeRef.current > 460) {
            hadSpeechInTurnRef.current = false;
          }
          if (now - lastUserSpeechTimeRef.current > 1400) {
            liveSpeechWindowRef.current = [];
            pendingAudioChunksRef.current = [];
            speakerTurnAuthorizedRef.current = false;
            speakerTurnBlockedRef.current = false;
          }
          const inPostSpeechSilenceTail =
            lastUserSpeechTimeRef.current > 0 &&
            now - lastUserSpeechTimeRef.current <= 2000 &&
            (!voiceLockActive ||
              speakerTurnAuthorizedRef.current ||
              now - lastAuthorizedSpeechAtRef.current <= 2000);
          if (inPostSpeechSilenceTail || now - lastIdleSilenceSentAt >= 450) {
            lastIdleSilenceSentAt = now;
            try {
              wsRef.current.send(JSON.stringify({ type: 'audio', audio: silencePcmBase64 }));
            } catch (_) {}
          }
          return;
        }

        // Flush pre-roll attack frames on turn start (when Voice Lock isn't gating)
        const preRollBurst = !voiceLockActive && !hadSpeechInTurnRef.current
          ? preRollFramesRef.current.splice(0)
          : [];
        if (voiceLockActive && preRollFramesRef.current.length > 0 && !speakerTurnAuthorizedRef.current) {
          // Carry pre-roll into pendingAudioChunksRef on voice lock turn onset
          const pre = preRollFramesRef.current.splice(0);
          for (const f of pre) pendingAudioChunksRef.current.push(f);
        }

        if (voiceLockActive && enrolledProfileRef.current) {
          if (speakerTurnBlockedRef.current) {
            lastUserSpeechTimeRef.current = now;
            setIsUserSpeaking(false);
            return;
          }

          if (rawGateOpen) {
            liveSpeechWindowRef.current.push(feat);
            if (liveSpeechWindowRef.current.length > 28) {
              liveSpeechWindowRef.current.shift();
            }
          }

          if (!speakerTurnAuthorizedRef.current) {
            pendingAudioChunksRef.current.push(base64);
            if (pendingAudioChunksRef.current.length > 18) {
              pendingAudioChunksRef.current.shift();
            }

            const voicedCount = liveSpeechWindowRef.current.filter((f) => f.isVoiced).length;
            if (voicedCount >= 2 || liveSpeechWindowRef.current.length >= 3) {
              const evalResult = evaluateVoiceSimilarity(
                liveSpeechWindowRef.current,
                enrolledProfileRef.current.voiceprint,
                voiceLockStrictnessRef.current,
                rmsFloor
              );
              if (evalResult) {
                setVoiceMatchEval(evalResult);
                if (evalResult.authorized) {
                  speakerTurnAuthorizedRef.current = true;
                  lastAuthorizedSpeechAtRef.current = now;
                  setUnauthorizedAlert(null);
                  setIsUserSpeaking(true);
                  lastUserSpeechTimeRef.current = now;
                  hadSpeechInTurnRef.current = true;
                  hasReceivedLiveAudioForTurnRef.current = false;

                  const queued = pendingAudioChunksRef.current.splice(0);
                  for (const chunk of queued) {
                    try {
                      wsRef.current.send(JSON.stringify({ type: 'audio', audio: chunk }));
                    } catch (_) {}
                  }
                } else {
                  speakerTurnBlockedRef.current = true;
                  pendingAudioChunksRef.current = [];
                  hadSpeechInTurnRef.current = false;
                  setIsUserSpeaking(false);
                  lastUserSpeechTimeRef.current = now;
                  if (now - lastRejectChirpAtRef.current > 1800) {
                    lastRejectChirpAtRef.current = now;
                    audioManager.playHudChirp('reject');
                  }
                  setUnauthorizedAlert({
                    scorePct: evalResult.scorePct,
                    thresholdPct: evalResult.thresholdPct,
                    timestamp: now,
                  });
                }
              }
            }
            return;
          }

          // Already authorized for this turn: keep Voice Match Meter live & stream audio
          lastAuthorizedSpeechAtRef.current = now;
          if (liveSpeechWindowRef.current.length % 4 === 0) {
            const liveEval = evaluateVoiceSimilarity(
              liveSpeechWindowRef.current,
              enrolledProfileRef.current.voiceprint,
              voiceLockStrictnessRef.current,
              rmsFloor
            );
            if (liveEval) {
              setVoiceMatchEval(liveEval);
            }
          }
        }

        setIsUserSpeaking(true);
        lastUserSpeechTimeRef.current = now;
        hadSpeechInTurnRef.current = true;
        hasReceivedLiveAudioForTurnRef.current = false;

        for (const preChunk of preRollBurst) {
          try {
            wsRef.current.send(JSON.stringify({ type: 'audio', audio: preChunk }));
          } catch (_) {}
        }
        try {
          wsRef.current.send(JSON.stringify({ type: 'audio', audio: base64 }));
        } catch (_) {}
      };

      // Parallel Web Speech Ear for High-Confidence Final App Command Shortcuts (Never fires on noisy interim guesses or speaker echo)
      if (!recognitionRef.current) {
        const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (SpeechRec) {
          try {
            const rec = new SpeechRec();
            rec.continuous = true;
            rec.interimResults = false;
            rec.maxAlternatives = 3;
            rec.lang = 'en-IN';

            rec.onresult = (evt: any) => {
              if (isMicMutedRef.current) return;
              // Never trigger local commands from speaker echo while J.A.R.V.I.S. is talking or during reverb tail
              if (audioManager.isAnyAudioPlaying() || audioManager.getTimeSinceLastPlaybackMs() < 380) {
                return;
              }
              // Enforce RMS volume floor gate for SpeechRecognition so quiet background chatter/TV never triggers
              if (Date.now() - lastGateOpenAtRef.current > 2400) {
                return;
              }
              const gateActive = Boolean(
                voiceLockEnabledRef.current &&
                  enrolledProfileRef.current &&
                  !backupPinUnlockedRef.current
              );
              if (gateActive) {
                const recentlyAuthorized =
                  speakerTurnAuthorizedRef.current ||
                  Date.now() - lastAuthorizedSpeechAtRef.current < 2600;
                if (speakerTurnBlockedRef.current || !recentlyAuthorized) {
                  return;
                }
              }

              let transcript = '';
              let finalChunkOnly = false;
              let minConfidence = 1;
              for (let i = evt.resultIndex; i < evt.results.length; i++) {
                const resItem = evt.results[i];
                if (resItem.isFinal) finalChunkOnly = true;
                let bestAlt = resItem[0];
                for (let a = 1; a < resItem.length; a++) {
                  if ((resItem[a]?.confidence ?? 0) > (bestAlt?.confidence ?? 0)) {
                    bestAlt = resItem[a];
                  }
                }
                const conf = typeof bestAlt?.confidence === 'number' ? bestAlt.confidence : 0;
                if (conf > 0 && conf < minConfidence) minConfidence = conf;
                transcript += bestAlt?.transcript || '';
              }
              if (!finalChunkOnly) return;
              if (minConfidence > 0 && minConfidence < 0.52) return;

              const cleanSpeech = transcript.trim();
              if (cleanSpeech) {
                lastUserSpeechTimeRef.current = Date.now();
                const lower = cleanSpeech.toLowerCase();

                // Spells
                if (lower.includes('avada kedavra') || lower.includes('abracadabra')) {
                  if (onShutdownWorkstation) onShutdownWorkstation('Avada Kedavra emergency override protocol');
                  return;
                }
                if (lower.includes('expecto petronum') || lower.includes('expecto patronum')) {
                  const cameraApp = STARK_APPS.find((a) => a.id === 'camera');
                  if (cameraApp && onTriggerAppAction) {
                    onTriggerAppAction(cameraApp);
                    setIsMinimized(true);
                  }
                  return;
                }

                // Battery Indicator & Power Telemetry Instant Intent
                if (
                  lower.includes('battery') ||
                  lower.includes('indigator') ||
                  (lower.includes('indicator') && (lower.includes('power') || lower.includes('charge') || lower.includes('level')))
                ) {
                  const batteryApp = STARK_APPS.find((a) => a.id === 'battery' || a.id === 'diagnostics');
                  if (batteryApp && onTriggerAppAction && lastTriggeredAppIdRef.current !== 'battery') {
                    lastTriggeredAppIdRef.current = 'battery';
                    onTriggerAppAction(batteryApp);
                    setIsMinimized(true);
                  }
                  return;
                }
                if (lower.includes('silencio')) {
                  if (onMuteAudio) onMuteAudio(true);
                  setIsMicMuted(true);
                  return;
                }
                if (lower.includes('sonorus') || lower.includes('sonorous')) {
                  if (onMuteAudio) onMuteAudio(false);
                  setIsMicMuted(false);
                  return;
                }

                // Voice search activation / deactivation ear
                const speechSearchIntent = analyzeSearchIntent(cleanSpeech);
                if (speechSearchIntent === 'disable') {
                  liveSearchTriggeredThisTurnRef.current = false;
                  keepSearchOnAfterTurnRef.current = false;
                  if (useSearchRef.current) {
                    useSearchRef.current = false;
                    onUpdateSettings({ useSearch: false });
                  }
                  if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                    wsRef.current.send(JSON.stringify({ type: 'update_config', useSearch: false, silent: true }));
                  }
                } else if (speechSearchIntent === 'enable_only') {
                  keepSearchOnAfterTurnRef.current = true;
                  if (!useSearchRef.current) {
                    useSearchRef.current = true;
                    onUpdateSettings({ useSearch: true });
                  }
                } else if (speechSearchIntent === 'search_query') {
                  liveSearchTriggeredThisTurnRef.current = true;
                  keepSearchOnAfterTurnRef.current = false;
                  if (!useSearchRef.current) {
                    useSearchRef.current = true;
                    onUpdateSettings({ useSearch: true });
                  }
                }

                // Check Android TV voice command BEFORE web app open/close intents
                const tvIntent = detectTvIntent(lower, { assumeTvContext: false });
                if (tvIntent) {
                  const cmds = parseTvVoiceCommands(cleanSpeech, { assumeTvContext: false });
                  (async () => {
                    let anySent = false;
                    for (let idx = 0; idx < cmds.length; idx++) {
                      const ok = await androidTvClient.sendCommand(cmds[idx], { dedupeMs: 1800 });
                      if (ok) anySent = true;
                      if (idx < cmds.length - 1) {
                        await new Promise((r) => setTimeout(r, 120));
                      }
                    }
                    const label = cmds
                      .map((c) => c.label || c.app || c.command || c.channel || 'OK')
                      .join(' → ');
                    setAlarmNotice(
                      anySent
                        ? `TV command sent: ${label}`
                        : 'TV WebSocket bridge not connected — open TV Remote to connect.'
                    );
                    audioManager.playHudChirp(anySent ? 'engage' : 'alert');
                    setTimeout(() => setAlarmNotice(null), 4000);
                  })();
                  return;
                }

                // Live Camera Vision voice toggle before external app launch
                if (handleLiveVisionVoiceCommand(lower)) {
                  return;
                }

                // Check app intents
                const closeIntent = detectCloseAppIntent(lower);
                if (closeIntent && onCloseAppAction) {
                  setDetectedApp(null);
                  lastTriggeredAppIdRef.current = '';
                  audioManager.playHudChirp('response');
                  onCloseAppAction(closeIntent.appId, closeIntent.closeAll);
                  return;
                }

                const intent = detectAppIntent(lower);
                if (intent && lastTriggeredAppIdRef.current !== intent.app.id) {
                  lastTriggeredAppIdRef.current = intent.app.id;
                  setDetectedApp({ app: intent.app, query: intent.searchQuery });
                  audioManager.playHudChirp('engage');
                  if (onTriggerAppAction) {
                    onTriggerAppAction(intent.app, intent.searchQuery);
                  }
                  setIsMinimized(true);
                  return;
                }
              }
            };

            rec.onend = () => {
              // Seamless auto-restart so SpeechRecognition never dies silently
              if (isOpenRef.current && !isManuallyClosedRef.current && !isMicMutedRef.current) {
                try {
                  rec.start();
                } catch (_) {}
              }
            };

            rec.onerror = (e: any) => {
              console.warn('[Web Speech] Listener event:', e?.error);
              if (isOpenRef.current && !isManuallyClosedRef.current && !isMicMutedRef.current) {
                setTimeout(() => {
                  if (isOpenRef.current && !isManuallyClosedRef.current && !isMicMutedRef.current) {
                    try { rec.start(); } catch (_) {}
                  }
                }, 400);
              }
            };

            try {
              rec.start();
              recognitionRef.current = rec;
            } catch (_) {}
          } catch (_) {}
        }
      }
    } catch (err: any) {
      console.error('Microphone init error:', err);
      setErrorMessage('Microphone access denied or unavailable: ' + err?.message);
      setStatus('error');
    } finally {
      isInitializingMicRef.current = false;
    }
  };

  // Re-calibrate Audio & Microphone
  const recalibrateAudioConduits = async () => {
    audioManager.playHudChirp('startup');
    audioManager.resumeContext();
    if (inputAudioCtxRef.current) {
      try { await inputAudioCtxRef.current.resume(); } catch (_) {}
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      await initMicrophone(wsRef.current);
    } else {
      startLiveSession(true);
    }
  };

  // Cleanup on close
  const cleanup = () => {
    isManuallyClosedRef.current = true;
    isInitializingMicRef.current = false;
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
    if (heartbeatTimerRef.current) {
      clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
    if (watchdogTimerRef.current) {
      clearInterval(watchdogTimerRef.current);
      watchdogTimerRef.current = null;
    }
    if (fallbackTimeoutRef.current) {
      clearTimeout(fallbackTimeoutRef.current);
      fallbackTimeoutRef.current = null;
    }
    if (wakeLockRef.current) {
      try { wakeLockRef.current.release(); } catch (_) {}
      wakeLockRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch (_) {}
      recognitionRef.current = null;
    }
    if (wsRef.current) {
      const oldWs = wsRef.current;
      wsRef.current = null;
      oldWs.onopen = null;
      oldWs.onmessage = null;
      oldWs.onerror = null;
      oldWs.onclose = null;
      try {
        if (oldWs.readyState === WebSocket.OPEN) {
          oldWs.send(JSON.stringify({ type: 'stop' }));
        }
        oldWs.close();
      } catch (_) {}
    }
    pendingLiveTextsRef.current = [];
    if (micSourceNodeRef.current) {
      try { micSourceNodeRef.current.disconnect(); } catch (_) {}
      micSourceNodeRef.current = null;
    }
    for (const n of dspNodesRef.current) {
      try { n.disconnect(); } catch (_) {}
    }
    dspNodesRef.current = [];
    if (silentGainNodeRef.current) {
      try { silentGainNodeRef.current.disconnect(); } catch (_) {}
      silentGainNodeRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    }
    if (inputAnalyserRef.current) {
      try {
        inputAnalyserRef.current.disconnect();
      } catch (_) {}
      inputAnalyserRef.current = null;
    }
    if (scriptProcessorRef.current) {
      try {
        scriptProcessorRef.current.disconnect();
      } catch (_) {}
      scriptProcessorRef.current = null;
    }
    preRollFramesRef.current = [];
    bargeInHotFramesRef.current = 0;
    liveSpeechWindowRef.current = [];
    pendingAudioChunksRef.current = [];
    speakerTurnAuthorizedRef.current = false;
    speakerTurnBlockedRef.current = false;
    if (inputAudioCtxRef.current) {
      try {
        inputAudioCtxRef.current.close();
      } catch (_) {}
      inputAudioCtxRef.current = null;
    }
    audioManager.stopStreamPCM();
    audioManager.stopPlayback();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
    stopScreenVision();
    stopCameraVision();
    setScreenDecision(null);
    setIsJarvisSpeaking(false);
    setIsUserSpeaking(false);
    setLiveSearchingQuery(null);
    setLiveGroundingSources(null);
    liveSearchTriggeredThisTurnRef.current = false;
    keepSearchOnAfterTurnRef.current = false;
    if (useSearchRef.current) {
      useSearchRef.current = false;
      onUpdateSettings({ useSearch: false });
    }
  };

  useEffect(() => {
    if (!isOpen) {
      cleanup();
      return;
    }

    isManuallyClosedRef.current = false;
    startLiveSession();

    const modeToStart = initialVisionMode || (initialVisionEnabled ? 'camera' : false);
    if (modeToStart === 'both') {
      startCameraVision(cameraFacingMode);
      startScreenVision(true);
    } else if (modeToStart === 'screen') {
      startScreenVision(true);
    } else if (modeToStart === 'camera') {
      startCameraVision(cameraFacingMode);
    }

    // Request Screen WakeLock while Live Voice HUD is open to prevent OS sleep mode
    const navAny = navigator as any;
    if (navAny?.wakeLock?.request) {
      navAny.wakeLock
        .request('screen')
        .then((sentinel: any) => {
          wakeLockRef.current = sentinel;
        })
        .catch(() => {});
    }

    const handleVisibilityOrOnline = () => {
      if (!isOpenRef.current || isManuallyClosedRef.current) return;
      if (document.visibilityState === 'hidden') return;
      audioManager.resumeContext();
      if (inputAudioCtxRef.current?.state === 'suspended') {
        try { inputAudioCtxRef.current.resume(); } catch (_) {}
      }
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        startLiveSession(true);
      } else {
        try { ws.send(JSON.stringify({ type: 'ping', timestamp: Date.now() })); } catch (_) {}
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    window.addEventListener('online', handleVisibilityOrOnline);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
      cleanup();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  if (isMinimized) {
    return (
      <div className="fixed bottom-6 right-6 z-50 animate-in slide-in-from-bottom-5 duration-200">
        <div className="hud-glass-modal glass-sheen rounded-2xl border border-[#FFB000]/35 p-3.5 shadow-[0_16px_40px_rgba(7,8,10,0.85),0_0_22px_rgba(255,176,0,0.35)] flex items-center space-x-3 text-[#F5F2EB] font-mono-hud">
          <div
            onClick={() => setIsMinimized(false)}
            className="cursor-pointer hover:scale-110 transition-transform"
            title="Click to expand Fullscreen Live Voice HUD"
          >
            <ArcReactorCore
              size="sm"
              isSpeaking={isJarvisSpeaking}
              isListening={isUserSpeaking || status === 'connected'}
              accentColor={persona.accentColor}
            />
          </div>

          <div className="flex flex-col cursor-pointer select-none" onClick={() => setIsMinimized(false)}>
            <div className="flex items-center space-x-2">
              <span
                className={`w-2 h-2 rounded-full ${
                  status === 'connected'
                    ? 'bg-[#FFB000] animate-ping'
                    : status === 'reconnecting'
                    ? 'bg-[#FFD54F] animate-pulse'
                    : 'bg-[#FF3B30] animate-pulse'
                }`}
              />
              <span className="hud-heading text-xs font-bold text-[#FFD54F] hud-title-glow">
                LIVE VOICE HUD
              </span>
              <span className="text-[10px] text-[#9CA3AF]">
                {status === 'reconnecting'
                  ? 'RE-SYNCING...'
                  : isJarvisSpeaking
                  ? 'TRANSMITTING'
                  : 'LISTENING'}
              </span>
            </div>

            {ringingAlarm ? (
              <div className="flex items-center space-x-1.5 text-[#FF3B30] font-bold animate-pulse">
                <Bell className="w-3 h-3 text-[#FF3B30] animate-bounce" />
                <span className="text-[10px] truncate max-w-[130px]">RINGING: {ringingAlarm.label}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    alarmManager.dismissAlarm();
                  }}
                  className="px-1.5 py-0.5 rounded bg-[#FF3B30] hover:bg-[#FF3B30]/90 text-[#F5F2EB] text-[9px] font-bold"
                >
                  STOP
                </button>
              </div>
            ) : detectedApp ? (
              <span className="text-[10px] text-[#FFD54F] font-semibold truncate max-w-[150px]">
                LAUNCHED: {detectedApp.app.name}
              </span>
            ) : alarms.filter((a) => !a.isDismissed).length > 0 ? (
              <span className="text-[10px] text-[#FFB000] font-semibold truncate max-w-[150px] flex items-center gap-1">
                <Timer className="w-3 h-3 text-[#FFB000]" />
                <span>{alarms.filter((a) => !a.isDismissed)[0].label}: {formatRemainingTime(alarms.filter((a) => !a.isDismissed)[0].targetTime)}</span>
              </span>
            ) : (
              <span className="text-[9px] text-[#9CA3AF]">
                HIGH-FIDELITY DUAL PROTOCOL ACTIVE
              </span>
            )}
          </div>

          <div className="flex items-center space-x-1.5 pl-2 border-l border-[#8C5E1A]/50">
            <button
              onClick={() => {
                setIsMicMuted(!isMicMuted);
                audioManager.playHudChirp('click');
              }}
              className={`p-1.5 rounded-lg border transition-all ${
                isMicMuted
                  ? 'bg-[#FF3B30]/20 border-[#FF3B30] text-[#FF3B30]'
                  : 'bg-[#FFB000]/20 border-[#FFB000]/60 text-[#FFD54F]'
              }`}
              title={isMicMuted ? 'Unmute' : 'Mute'}
            >
              {isMicMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            </button>

            <button
              onClick={() => setIsMinimized(false)}
              className="p-1.5 rounded-lg bg-[#12141A]/80 border border-[#FFB000]/35 text-[#FFB000] hover:text-[#FFD54F] hover:border-[#FFD54F] transition-colors"
              title="Expand Fullscreen HUD"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => {
                cleanup();
                onClose();
              }}
              className="p-1.5 rounded-lg bg-[#FF3B30]/15 border border-[#FF3B30]/40 text-[#FF3B30] hover:bg-[#FF3B30]/25 transition-colors"
              title="Disengage Live Voice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeAlarms = alarms.filter((a) => !a.isDismissed);

  const handleSendLiveText = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const text = liveTextInput.trim();
    if (!text) return;

    const intent = analyzeSearchIntent(text);
    if (intent === 'disable') {
      liveSearchTriggeredThisTurnRef.current = false;
      keepSearchOnAfterTurnRef.current = false;
      if (useSearchRef.current) {
        useSearchRef.current = false;
        onUpdateSettings({ useSearch: false });
      }
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'update_config', useSearch: false, silent: true }));
      }
    } else if (intent === 'enable_only') {
      keepSearchOnAfterTurnRef.current = true;
      if (!useSearchRef.current) {
        useSearchRef.current = true;
        onUpdateSettings({ useSearch: true });
      }
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'update_config', useSearch: true, silent: true }));
      }
    } else if (intent === 'search_query') {
      liveSearchTriggeredThisTurnRef.current = true;
      keepSearchOnAfterTurnRef.current = false;
      if (!useSearchRef.current) {
        useSearchRef.current = true;
        onUpdateSettings({ useSearch: true });
      }
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'update_config', useSearch: true, silent: true }));
      }
    }

    if (intent === 'search_query' || /\b(who|what|where|when|how|show|search|find|image|pic|photo|latest|news|price|info)\b/i.test(text)) {
      fetchAndRecordSearchIntel(text);
    }

    audioManager.resumeContext();
    if (inputAudioCtxRef.current?.state === 'suspended') {
      try {
        inputAudioCtxRef.current.resume();
      } catch (_) {}
    }

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'text', text }));
      setTranscripts((prev) => [
        ...prev,
        { id: `user-txt-${Date.now()}`, role: 'user', text },
      ]);
      userSpeechAccumulatorRef.current = text;
      setRightCalloutTab('chat');
      setLiveTextInput('');
      audioManager.playHudChirp('click');
    } else {
      // Queue for instant delivery once the WebSocket reaches ready state
      if (pendingLiveTextsRef.current.length < 5) {
        pendingLiveTextsRef.current.push(text);
      }
      setTranscripts((prev) => [
        ...prev,
        { id: `user-txt-${Date.now()}`, role: 'user', text },
      ]);
      userSpeechAccumulatorRef.current = text;
      setRightCalloutTab('chat');
      setLiveTextInput('');
      setAlarmNotice('Neural voice uplink connecting — your message will send automatically.');
      setTimeout(() => setAlarmNotice(null), 3000);
    }
  };

  return (
    <LiveMode3DHud
      persona={persona}
      settings={settings}
      onUpdateSettings={onUpdateSettings}
      currentUser={currentUser}
      status={status}
      errorMessage={errorMessage}
      alarmNotice={alarmNotice}
      setAlarmNotice={setAlarmNotice}
      isMicMuted={isMicMuted}
      setIsMicMuted={setIsMicMuted}
      isJarvisSpeaking={isJarvisSpeaking}
      isUserSpeaking={isUserSpeaking}
      liveAudioRms={liveAudioTelemetry.rms}
      liveSearchingQuery={liveSearchingQuery}
      isFetchingLocalIntel={isFetchingLocalIntel}
      liveGroundingSources={liveGroundingSources}
      setLiveGroundingSources={setLiveGroundingSources}
      searchIntelHistory={searchIntelHistory}
      transcripts={transcripts}
      transcriptEndRef={transcriptEndRef}
      liveTextInput={liveTextInput}
      setLiveTextInput={setLiveTextInput}
      handleSendLiveText={handleSendLiveText}
      rightCalloutTab={rightCalloutTab}
      setRightCalloutTab={setRightCalloutTab}
      leftCalloutTab={leftCalloutTab}
      setLeftCalloutTab={setLeftCalloutTab}
      selectedPreviewImage={selectedPreviewImage}
      setSelectedPreviewImage={setSelectedPreviewImage}
      localWeather={localWeather}
      hudStats={hudStats}
      isLaptopConnected={isLaptopConnected}
      onOpenLaptopControl={onOpenLaptopControl}
      onOpenDiagnostics={onOpenDiagnostics}
      onOpenDefense={onOpenDefense}
      onOpenAdmin={onOpenAdmin}
      onOpenVoiceProfile={onOpenVoiceProfile}
      onMinimize={() => setIsMinimized(true)}
      onClose={() => {
        cleanup();
        onClose();
      }}
      onReconnect={() => startLiveSession(true)}
      onRecalibrate={recalibrateAudioConduits}
      isCameraOn={isCameraOn}
      isCameraReady={isCameraReady}
      isScreenSharing={isScreenSharing}
      cameraFacingMode={cameraFacingMode}
      setCameraFacingMode={setCameraFacingMode}
      cameraError={cameraError}
      setCameraError={setCameraError}
      onOpenHandGestures={onOpenHandGestures}
      screenError={screenError}
      setScreenError={setScreenError}
      cameraVideoRef={cameraVideoRef}
      screenVideoRef={screenVideoRef}
      screenFileInputRef={screenFileInputRef}
      handleUploadedScreenshotInLive={handleUploadedScreenshotInLive}
      startCameraVision={startCameraVision}
      stopCameraVision={stopCameraVision}
      startScreenVision={startScreenVision}
      stopScreenVision={stopScreenVision}
      scanCurrentLiveFrame={scanCurrentLiveFrame}
      analyzeCurrentScreenAndDecide={analyzeCurrentScreenAndDecide}
      isScanningCv={isScanningCv}
      isAnalyzingScreen={isAnalyzingScreen}
      cvDetections={cvDetections}
      screenDecision={screenDecision}
      setScreenDecision={setScreenDecision}
      alarms={alarms}
      ringingAlarm={ringingAlarm}
      showAlarmsPanel={showAlarmsPanel}
      setShowAlarmsPanel={setShowAlarmsPanel}
      customMinutes={customMinutes}
      setCustomMinutes={setCustomMinutes}
      customLabel={customLabel}
      setCustomLabel={setCustomLabel}
      showSettingsDrawer={showSettingsDrawer}
      setShowSettingsDrawer={setShowSettingsDrawer}
      isGmailConnected={isGmailConnected}
      setIsGmailConnected={setIsGmailConnected}
      wsRef={wsRef}
      useSearchRef={useSearchRef}
      enrolledVoiceProfile={enrolledVoiceProfile}
      unauthorizedAlert={unauthorizedAlert}
      setUnauthorizedAlert={setUnauthorizedAlert}
      backupPinUnlocked={backupPinUnlocked}
      setBackupPinUnlocked={setBackupPinUnlocked}
      showBackupPinEntry={showBackupPinEntry}
      setShowBackupPinEntry={setShowBackupPinEntry}
      backupPinInput={backupPinInput}
      setBackupPinInput={setBackupPinInput}
      backupPinError={backupPinError}
      setBackupPinError={setBackupPinError}
    />
  );
};
