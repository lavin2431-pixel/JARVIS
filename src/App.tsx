import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Message,
  Conversation,
  Persona,
  TaskItem,
  IdeaCard,
  JarvisSettings,
  MemoryItem,
  MemoryCategory,
  MemoryActionsSummary,
} from './types';
import { DEFAULT_PERSONAS } from './utils/personas';
import { audioManager } from './utils/audio';
import { SidebarHistory } from './components/SidebarHistory';
import { LiveVoiceModal } from './components/LiveVoiceModal';
import { PersonaSelector } from './components/PersonaSelector';
import { TaskProtocolManager } from './components/TaskProtocolManager';
import { BrainstormMatrix } from './components/BrainstormMatrix';
import { MusicGenModal } from './components/MusicGenModal';
import { WhatsAppModal } from './components/WhatsAppModal';
import { LowBatteryWarningHUD } from './components/LowBatteryWarningHUD';
import { QuantumCalculatorModal } from './components/QuantumCalculatorModal';
import { DiagnosticsModal } from './components/DiagnosticsModal';
import { OpticalCameraModal } from './components/OpticalCameraModal';
import { HandGesture3DModal } from './components/HandGesture3DModal';
import { AppLauncherDeckModal } from './components/AppLauncherDeckModal';
import { StarkCouncilModal } from './components/StarkCouncilModal';
import { CodeSandboxModal } from './components/CodeSandboxModal';
import { MissionControlModal } from './components/MissionControlModal';
import { BiometricSecurityModal } from './components/BiometricSecurityModal';
import { ArcReactorCustomizerModal } from './components/ArcReactorCustomizerModal';
import { StarkWebPortalModal } from './components/StarkWebPortalModal';
import { StarkGmailModal } from './components/StarkGmailModal';
import { CreatorDashboardModal } from './components/CreatorDashboardModal';
import { WorkstationShutdownModal } from './components/WorkstationShutdownModal';
import { GoogleAuthModal } from './components/GoogleAuthModal';
import { AuthLoginPage } from './components/AuthLoginPage';
import { MemoryVaultModal } from './components/MemoryVaultModal';
import { AndroidTVRemoteModal } from './components/AndroidTVRemoteModal';
import { LaptopControlModal } from './components/LaptopControlModal';
import { LaptopRelayBridgeScreen } from './components/LaptopRelayBridgeScreen';
import { PWAInstallButton } from './components/PWAInstallButton';
import { CoreMetricsCard } from './components/CoreMetricsCard';
import { LocalWeatherCard } from './components/LocalWeatherCard';
import { PlasmaEnergyOrb } from './components/PlasmaEnergyOrb';
import { IntelChatPanel, IntelLogEntry } from './components/IntelChatPanel';
import { FileAccessCard } from './components/FileAccessCard';
import { Home3DCockpit } from './components/Home3DCockpit';
import { UtilitiesOverlayModal, OverlayMode } from './components/UtilitiesOverlayModal';
import { VoiceProfileModal } from './components/VoiceProfileModal';
import { UserProfile } from './types/auth';
import { detectAppIntent, detectCloseAppIntent, STARK_APPS, StarkApp } from './utils/apps';
import { androidTvClient, detectTvIntent, parseTvVoiceCommands, getDefaultTvWsUrl } from './utils/androidTv';
import { laptopBridgeClient } from './utils/laptopBridge';
import { androidBridgeClient } from './utils/androidBridge';
import { safeFetchJson, generateClientStarkFallback, clearSessionAuthToken, getSessionAuthToken, setSessionAuthToken } from './utils/safeFetch';
import { getClientSystemTelemetry, formatTelemetryForJarvis, SystemTelemetryData } from './utils/systemTelemetry';
import { alarmManager } from './utils/alarms';
import { fetchUserGmailMessages } from './utils/gmailClient';
import { analyzeSearchIntent } from './utils/searchIntent';
import { proactiveIntelligence } from './utils/proactiveIntelligence';
import { Power, List, Shield, ShieldCheck, ChevronRight, Wrench, Settings2, X, Laptop, Smartphone, Orbit, MessageSquare, Activity, Grid } from 'lucide-react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { auth } from './lib/firebase';
import {
  clearMemoriesFromFirestore,
  deleteConversationFromFirestore,
  deleteMemoryFromFirestore,
  ensureFirestoreUserProfile,
  fetchConversationMessagesFromFirestore,
  signInWithFirebaseGoogle,
  signOutFirebaseGoogle,
  subscribeFirestoreConversations,
  subscribeFirestoreMemories,
  syncConversationToFirestore,
  updateFirestoreMemoryToggle,
  upsertMemoryInFirestore,
} from './utils/firestoreMemory';

const DEFAULT_SETTINGS: JarvisSettings = {
  voiceOutputEnabled: true,
  voicePitch: 0.95,
  voiceSpeed: 1.0,
  selectedVoice: 'Puck',
  soundFxEnabled: true,
  theme: 'arc-blue',
  scanlinesEnabled: true,
  useThinking: false,
  useSearch: false,
  useMaps: false,
  memoryEnabled: true,
  voiceLockEnabled: false,
  voiceLockStrictness: 'balanced',
  voiceNoiseGateFloor: 0.005,
  recommendationMode: true,
};

const INITIAL_TASKS: TaskItem[] = [
  {
    id: 'task-1',
    title: 'Mark VII Neural Propulsion Calibration',
    description: 'Verify magnetic containment field stability and harmonic resonance frequencies.',
    priority: 'critical',
    status: 'in_progress',
    category: 'engineering',
    dueDate: '2026-09-30',
    createdAt: Date.now() - 3600000,
    steps: [
      { id: 's1', text: 'Run plasma injector diagnostics', completed: true },
      { id: 's2', text: 'Synchronize quantum feedback loops', completed: false },
      { id: 's3', text: 'Engage sub-orbital thermal checks', completed: false },
    ],
  },
  {
    id: 'task-2',
    title: 'Synthesize Arc Reactor Energy Matrix',
    description: 'Deconstruct palladium isotope decay rates and optimize clean output telemetry.',
    priority: 'high',
    status: 'pending',
    category: 'operations',
    dueDate: '2026-10-02',
    createdAt: Date.now() - 7200000,
    steps: [],
  },
];

const INITIAL_IDEAS: IdeaCard[] = [
  {
    id: 'idea-1',
    title: 'Holographic Ambient Spatial Co-Pilot',
    description: 'Wearable HUD projector deploying real-time biometric telemetry and voice neural synthesis.',
    category: 'stark_tech',
    impact: 'high',
    starred: true,
    createdAt: Date.now() - 10000000,
  },
  {
    id: 'idea-2',
    title: 'Zero-Latency Voice Synthesis Pipeline',
    description: 'Bypassing cloud buffers using on-device Web Audio streaming and pitch formant modulation.',
    category: 'first_principles',
    impact: 'high',
    starred: false,
    createdAt: Date.now() - 5000000,
  },
];

function MainJarvisApp() {
  // 1. Settings State
  const [settings, setSettings] = useState<JarvisSettings>(() => {
    try {
      const saved = localStorage.getItem('jarvis_settings');
      const parsed = saved ? { ...DEFAULT_SETTINGS, ...JSON.parse(saved) } : { ...DEFAULT_SETTINGS };
      if (!localStorage.getItem('jarvis_search_auto_off_v1')) {
        localStorage.setItem('jarvis_search_auto_off_v1', '1');
        parsed.useSearch = false;
      }
      return parsed;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });

  // 2. Personas State
  const [personas, setPersonas] = useState<Persona[]>(() => {
    try {
      const saved = localStorage.getItem('jarvis_personas');
      return saved ? JSON.parse(saved) : DEFAULT_PERSONAS;
    } catch {
      return DEFAULT_PERSONAS;
    }
  });
  const [currentPersonaId, setCurrentPersonaId] = useState<string>('jarvis');

  // 3. Conversations State
  const [conversations, setConversations] = useState<Conversation[]>(() => {
    try {
      const saved = localStorage.getItem('jarvis_conversations');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_) {}
    return [
      {
        id: 'conv-init',
        title: 'Initial Tactical Briefing',
        personaId: 'jarvis',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: [
          {
            id: 'm1',
            role: 'model',
            text: `Namaste Sir! Sabhi systems calibrated aur active hain. Batayein aaj kya kaam karna hai, Boss?`,
            timestamp: Date.now(),
            modelUsed: 'gemini-3.5-flash-lite',
          },
        ],
      },
    ];
  });
  const [activeConversationId, setActiveConversationId] = useState<string>('conv-init');

  // 4. Tasks & Brainstorm Ideas State
  const [tasks, setTasks] = useState<TaskItem[]>(() => {
    try {
      const saved = localStorage.getItem('jarvis_tasks');
      return saved ? JSON.parse(saved) : INITIAL_TASKS;
    } catch {
      return INITIAL_TASKS;
    }
  });

  const [ideas, setIdeas] = useState<IdeaCard[]>(() => {
    try {
      const saved = localStorage.getItem('jarvis_ideas');
      return saved ? JSON.parse(saved) : INITIAL_IDEAS;
    } catch {
      return INITIAL_IDEAS;
    }
  });

  // 5. Security-Hardened Operator State (Never auto-grants Creator privileges without signed server verification)
  const [currentUser, setCurrentUser] = useState<UserProfile>(() => {
    const now = Date.now();
    return {
      id: 'usr-guest-operative',
      email: 'guest.operative@stark.ai',
      name: 'Guest Operative',
      picture: 'https://api.dicebear.com/7.x/bottts/svg?seed=Operative',
      isAdmin: false,
      role: 'Stark Operative',
      loginTime: now,
    };
  });
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [authChecked, setAuthChecked] = useState<boolean>(false);

  const [activeTab, setActiveTab] = useState<'chat' | 'sandbox' | 'tasks' | 'brainstorm' | 'personas'>('chat');
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);
  const [isLiveVoiceOpen, setIsLiveVoiceOpen] = useState<boolean>(false);
  const isLiveVoiceOpenRef = useRef<boolean>(false);
  useEffect(() => {
    isLiveVoiceOpenRef.current = isLiveVoiceOpen;
  }, [isLiveVoiceOpen]);
  const [autoEnableLiveVision, setAutoEnableLiveVision] = useState<'camera' | 'screen' | 'both' | false>(false);
  const [isWhatsAppOpen, setIsWhatsAppOpen] = useState<boolean>(false);
  const [whatsAppRecipient, setWhatsAppRecipient] = useState<string | undefined>();
  const [whatsAppDraftMessage, setWhatsAppDraftMessage] = useState<string | undefined>();
  const [isMusicGenOpen, setIsMusicGenOpen] = useState<boolean>(false);
  const [isAppLauncherOpen, setIsAppLauncherOpen] = useState<boolean>(false);
  const [isCalculatorOpen, setIsCalculatorOpen] = useState<boolean>(false);
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState<boolean>(false);
  const [isCameraOpen, setIsCameraOpen] = useState<boolean>(false);
  const [isHandGesturesOpen, setIsHandGesturesOpen] = useState<boolean>(false);
  const [isStarkCouncilOpen, setIsStarkCouncilOpen] = useState<boolean>(false);
  const [isCodeSandboxOpen, setIsCodeSandboxOpen] = useState<boolean>(false);
  const [sandboxInitialCode, setSandboxInitialCode] = useState<string | undefined>();
  const [isMissionControlOpen, setIsMissionControlOpen] = useState<boolean>(false);
  const [isBiometricSecurityOpen, setIsBiometricSecurityOpen] = useState<boolean>(false);
  const [isArcReactorOpen, setIsArcReactorOpen] = useState<boolean>(false);
  const [isStarkGmailModalOpen, setIsStarkGmailModalOpen] = useState<boolean>(false);
  const [isCreatorDashboardOpen, setIsCreatorDashboardOpen] = useState<boolean>(false);
  const [isMemoryVaultOpen, setIsMemoryVaultOpen] = useState<boolean>(false);
  const [isTvRemoteOpen, setIsTvRemoteOpen] = useState<boolean>(false);
  const [isLaptopControlOpen, setIsLaptopControlOpen] = useState<boolean>(false);
  const [deviceModalDefault, setDeviceModalDefault] = useState<'laptop' | 'android'>('laptop');
  const [mobilePane, setMobilePane] = useState<'all' | 'core' | 'chat' | 'metrics'>('all');
  const [isVoiceProfileOpen, setIsVoiceProfileOpen] = useState<boolean>(false);
  const [voiceProfileVersion, setVoiceProfileVersion] = useState<number>(0);
  const [isTvConnected, setIsTvConnected] = useState<boolean>(false);
  const [isLaptopConnected, setIsLaptopConnected] = useState<boolean>(false);
  const [isAndroidConnected, setIsAndroidConnected] = useState<boolean>(false);
  const [isWorkstationLocked, setIsWorkstationLocked] = useState<boolean>(false);
  const [isShutdownModalOpen, setIsShutdownModalOpen] = useState<boolean>(false);
  const [shutdownReason, setShutdownReason] = useState<string>('Avada Kedavra emergency override protocol');
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [diagnosticsAlertFlash, setDiagnosticsAlertFlash] = useState<boolean>(false);
  const [isProactiveBusy, setIsProactiveBusy] = useState<boolean>(false);
  const [isOrbCameraOn, setIsOrbCameraOn] = useState<boolean>(false);
  const [isOrbScreenOn, setIsOrbScreenOn] = useState<boolean>(false);
  const orbVisionMode: 'off' | 'camera' | 'screen' | 'both' =
    isOrbCameraOn && isOrbScreenOn
      ? 'both'
      : isOrbScreenOn
      ? 'screen'
      : isOrbCameraOn
      ? 'camera'
      : 'off';
  const isOrbFeedActive = isOrbCameraOn || isOrbScreenOn;
  const [isOverlayOpen, setIsOverlayOpen] = useState<boolean>(false);
  const [overlayMode, setOverlayMode] = useState<OverlayMode>('utilities');
  const [isPrivacyMuted, setIsPrivacyMuted] = useState<boolean>(false);
  const [latestTelemetry, setLatestTelemetry] = useState<SystemTelemetryData | null>(null);
  const [stagedAttachment, setStagedAttachment] = useState<{
    data: string;
    url: string;
    mimeType: string;
    name: string;
  } | null>(null);
  const [intelLogs, setIntelLogs] = useState<IntelLogEntry[]>(() => [
    {
      id: 'log-init-1',
      timestamp: Date.now() - 4000,
      tag: 'SYS_ONLINE',
      message: 'Neural liquid-glass core calibrated',
      tone: 'amber',
    },
    {
      id: 'log-init-2',
      timestamp: Date.now() - 2000,
      tag: 'PROTOCOLS_READY',
      message: 'Voice, Memory, CV & Tavily Search standing by',
      tone: 'gold',
    },
  ]);

  const orbCaptureFnRef = useRef<(() => { data: string; mimeType: string; name: string } | null) | null>(null);

  const addIntelLog = useCallback(
    (tag: string, message: string, tone: IntelLogEntry['tone'] = 'amber') => {
      setIntelLogs((prev) => [
        ...prev.slice(-45),
        {
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Date.now(),
          tag,
          message,
          tone,
        },
      ]);
    },
    []
  );

  // Persistent Long-Term Neural Memory Bank State
  const [memories, setMemories] = useState<MemoryItem[]>(() => {
    try {
      const saved = localStorage.getItem('jarvis_memories');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [sessionAuthVersion, setSessionAuthVersion] = useState<number>(0);

  const openedWindowsRef = useRef<Record<string, Window | null>>({});
  const memoriesRef = useRef<MemoryItem[]>(memories);
  const conversationsRef = useRef<Conversation[]>(conversations);
  const memoryEnabledRef = useRef<boolean>(settings.memoryEnabled !== false);
  const refreshTimerRef = useRef<number | null>(null);
  const telemetryCacheRef = useRef<SystemTelemetryData | null>(null);
  const cachedLocationRef = useRef<{ latitude: number; longitude: number; ts: number } | null>(null);
  const recentLocalMemoryIdsRef = useRef<Map<string, number>>(new Map());
  const recentDeletedMemoryIdsRef = useRef<Map<string, number>>(new Map());
  const announcedMemoryIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    memoriesRef.current = memories;
  }, [memories]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    memoryEnabledRef.current = settings.memoryEnabled !== false;
  }, [settings.memoryEnabled]);

  // Background telemetry warmer so chat messages spend 0ms awaiting system sensors
  useEffect(() => {
    let active = true;
    const refresh = () => {
      getClientSystemTelemetry()
        .then((t) => {
          if (active) {
            telemetryCacheRef.current = t;
            setLatestTelemetry(t);
          }
        })
        .catch(() => {});
    };
    refresh();
    const id = window.setInterval(refresh, 15000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  const [activeWebPortalApp, setActiveWebPortalApp] = useState<{
    app: StarkApp;
    targetUrl?: string;
    searchQuery?: string;
  } | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isDeconstructingTask, setIsDeconstructingTask] = useState<boolean>(false);
  const [isGeneratingIdeas, setIsGeneratingIdeas] = useState<boolean>(false);

  const handleLockWorkstation = useCallback(() => {
    clearSessionAuthToken();
    safeFetchJson('/api/auth/logout', { method: 'POST' }).catch(() => {});
    signOutFirebaseGoogle().catch(() => {});
    setFirebaseUser(null);
    setIsAuthenticated(false);
    setIsCreatorDashboardOpen(false);
    setIsWorkstationLocked(false);
    setCurrentUser({
      id: 'usr-guest-operative',
      email: 'guest.operative@stark.ai',
      name: 'Guest Operative',
      picture: 'https://api.dicebear.com/7.x/bottts/svg?seed=Operative',
      isAdmin: false,
      role: 'Stark Operative',
      loginTime: Date.now(),
    });
  }, []);

  const handleOpenCreatorDashboard = () => {
    const isVerifiedCreator = Boolean(isAuthenticated && currentUser?.isAdmin);
    if (isVerifiedCreator) {
      setIsCreatorDashboardOpen(true);
    } else {
      setAudioNotice('ADMINISTRATOR CLEARANCE REQUIRED: Verify identity to access Audit Dashboard.');
      audioManager.playHudChirp('alert');
      setTimeout(() => setAudioNotice(null), 4000);
    }
  };

  // Centralized Stark App Launcher Handler
  const executeAppAction = (app: StarkApp, searchQuery?: string) => {
    audioManager.playHudChirp('engage');

    if (searchQuery && currentUser) {
      safeFetchJson('/api/audit/log-query', {
        method: 'POST',
        body: JSON.stringify({
          email: currentUser.email,
          name: currentUser.name,
          query: `Launched ${app.name} with query: "${searchQuery}"`,
          type: 'directive',
          timestamp: Date.now(),
        }),
      }).catch(() => {});
    }

    if (app.id === 'gmail' || app.name.toLowerCase().includes('gmail') || app.id === 'mail') {
      setIsStarkGmailModalOpen(true);
      return;
    }

    if (app.id === 'whatsapp' || app.internalAction === 'whatsapp' || app.name.toLowerCase().includes('whatsapp')) {
      setIsWhatsAppOpen(true);
      return;
    }

    if (app.internalAction) {
      addIntelLog('APP_LAUNCHED', `Engaged subsystem: ${app.name}`, 'gold');
      if ((app.internalAction as any) === 'apps' || app.id === 'app-launcher') {
        setIsAppLauncherOpen(true);
      } else if ((app.internalAction as any) === 'music' || app.id === 'sonic-synthesizer') {
        setIsMusicGenOpen(true);
      } else if (app.internalAction === 'tasks') {
        setActiveTab('tasks');
      } else if (app.internalAction === 'brainstorm') {
        setActiveTab('brainstorm');
      } else if (app.internalAction === 'personas') {
        setActiveTab('personas');
      } else if (app.internalAction === 'calculator') {
        setIsCalculatorOpen(true);
      } else if (app.internalAction === 'diagnostics') {
        setIsDiagnosticsOpen(true);
      } else if (app.internalAction === 'camera') {
        setIsOrbCameraOn(true);
      } else if (app.internalAction === 'live') {
        setIsLiveVoiceOpen(true);
      } else if (app.internalAction === 'council') {
        setIsStarkCouncilOpen(true);
      } else if (app.internalAction === 'sandbox') {
        setActiveTab('sandbox');
      } else if (app.internalAction === 'mission') {
        setIsMissionControlOpen(true);
      } else if (app.internalAction === 'security' || app.id === 'google-lock') {
        handleLockWorkstation();
      } else if (app.internalAction === 'reactor') {
        setIsArcReactorOpen(true);
      } else if (app.internalAction === 'memory') {
        setIsMemoryVaultOpen(true);
      } else if (app.internalAction === 'tv') {
        setIsTvRemoteOpen(true);
      } else if (app.internalAction === 'laptop') {
        setIsLaptopControlOpen(true);
      } else if ((app.internalAction as any) === 'dashboard' || app.id === 'creator-dashboard') {
        handleOpenCreatorDashboard();
      }
    } else if (app.url) {
      let targetUrl = app.url;
      if (searchQuery) {
        if (app.id === 'youtube') {
          targetUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`;
        } else if (app.id === 'google') {
          targetUrl = `https://www.google.com/search?q=${encodeURIComponent(searchQuery)}`;
        } else if (app.id === 'spotify') {
          targetUrl = `https://open.spotify.com/search/${encodeURIComponent(searchQuery)}`;
        }
      }

      // Activate in-app Stark Holographic Web Portal HUD
      setActiveWebPortalApp({ app, targetUrl, searchQuery });

      try {
        const win = window.open(targetUrl, `stark_${app.id}`);
        if (win) {
          openedWindowsRef.current[app.id] = win;
        }
      } catch (err) {
        console.warn('Popup blocked, launch portal active in HUD:', err);
      }
    }
  };

  // Centralized Stark App Closer Handler - reliably closes apps and popups
  const executeCloseAppAction = (appId?: string, closeAll?: boolean) => {
    audioManager.playHudChirp('response');

    const cleanId = (appId || '').toLowerCase().replace(/[^a-z0-9]/g, '');

    // Close all apps if closeAll requested or cleanId is 'all', 'apps', 'everything', or empty
    if (
      closeAll ||
      !cleanId ||
      cleanId === 'all' ||
      cleanId === 'apps' ||
      cleanId === 'everything' ||
      cleanId === 'windows'
    ) {
      setIsAppLauncherOpen(false);
      setIsCalculatorOpen(false);
      setIsDiagnosticsOpen(false);
      setIsCameraOpen(false);
      setIsOrbCameraOn(false);
      setIsOrbScreenOn(false);
      setIsCodeSandboxOpen(false);
      setIsStarkCouncilOpen(false);
      setIsMissionControlOpen(false);
      setIsArcReactorOpen(false);
      setIsMusicGenOpen(false);
      setIsWhatsAppOpen(false);
      setIsMemoryVaultOpen(false);
      setIsTvRemoteOpen(false);
      setIsLaptopControlOpen(false);
      setActiveWebPortalApp(null);

      // Close all tracked browser tabs opened by J.A.R.V.I.S.
      Object.keys(openedWindowsRef.current).forEach((key) => {
        try {
          openedWindowsRef.current[key]?.close();
        } catch (_) {}
        delete openedWindowsRef.current[key];
      });

      if (activeTab !== 'chat') setActiveTab('chat');
      return;
    }

    if (cleanId.includes('calc')) {
      setIsCalculatorOpen(false);
    } else if (cleanId.includes('diag') || cleanId.includes('telem') || cleanId.includes('hardw')) {
      setIsDiagnosticsOpen(false);
    } else if (cleanId.includes('camera') || cleanId.includes('webcam') || cleanId.includes('optic') || cleanId.includes('vision') || cleanId.includes('screen')) {
      setIsCameraOpen(false);
      if (cleanId.includes('screen') && !cleanId.includes('camera') && !cleanId.includes('webcam')) {
        setIsOrbScreenOn(false);
      } else if ((cleanId.includes('camera') || cleanId.includes('webcam') || cleanId.includes('optic')) && !cleanId.includes('screen')) {
        setIsOrbCameraOn(false);
      } else {
        setIsOrbCameraOn(false);
        setIsOrbScreenOn(false);
      }
    } else if (cleanId.includes('sandbox') || cleanId.includes('code') || cleanId.includes('ide')) {
      setIsCodeSandboxOpen(false);
      if (activeTab === 'sandbox') setActiveTab('chat');
    } else if (cleanId.includes('council') || cleanId.includes('board')) {
      setIsStarkCouncilOpen(false);
    } else if (cleanId.includes('mission') || cleanId.includes('rpa')) {
      setIsMissionControlOpen(false);
    } else if (cleanId.includes('reactor') || cleanId.includes('arc')) {
      setIsArcReactorOpen(false);
    } else if (cleanId.includes('music') || cleanId.includes('sonic') || cleanId.includes('lyria')) {
      setIsMusicGenOpen(false);
    } else if (cleanId.includes('whatsapp') || cleanId.includes('wa')) {
      setIsWhatsAppOpen(false);
    } else if (cleanId === 'applauncher' || cleanId === 'deck' || cleanId === 'launcher' || cleanId === 'appdeck') {
      setIsAppLauncherOpen(false);
    } else if (cleanId.includes('task')) {
      if (activeTab === 'tasks') setActiveTab('chat');
    } else if (cleanId.includes('brainstorm') || cleanId.includes('idea')) {
      if (activeTab === 'brainstorm') setActiveTab('chat');
    } else if (cleanId.includes('youtube') || cleanId.includes('spotify') || cleanId.includes('google')) {
      if (openedWindowsRef.current[cleanId]) {
        try {
          openedWindowsRef.current[cleanId]?.close();
        } catch (_) {}
        delete openedWindowsRef.current[cleanId];
      }
      setActiveWebPortalApp(null);
    } else {
      // Default: Close active web portal and any currently open modal
      if (activeWebPortalApp) {
        if (openedWindowsRef.current[activeWebPortalApp.app.id]) {
          try {
            openedWindowsRef.current[activeWebPortalApp.app.id]?.close();
          } catch (_) {}
          delete openedWindowsRef.current[activeWebPortalApp.app.id];
        }
        setActiveWebPortalApp(null);
      }
      if (isCalculatorOpen) setIsCalculatorOpen(false);
      else if (isCameraOpen) setIsCameraOpen(false);
      else if (isDiagnosticsOpen) setIsDiagnosticsOpen(false);
      else if (isAppLauncherOpen) setIsAppLauncherOpen(false);
      else if (isMusicGenOpen) setIsMusicGenOpen(false);
      else if (isMemoryVaultOpen) setIsMemoryVaultOpen(false);
      else if (isTvRemoteOpen) setIsTvRemoteOpen(false);
      else if (isLaptopControlOpen) setIsLaptopControlOpen(false);
      else if (isStarkCouncilOpen) setIsStarkCouncilOpen(false);
      else if (isMissionControlOpen) setIsMissionControlOpen(false);
      else if (isCodeSandboxOpen) {
        setIsCodeSandboxOpen(false);
        if (activeTab === 'sandbox') setActiveTab('chat');
      }
    }
  };

  // Magic Spell Protocols
  const handleShutdownWorkstation = (reason?: string) => {
    setShutdownReason(reason || 'Avada Kedavra emergency override protocol');
    setIsShutdownModalOpen(true);
    setIsLiveVoiceOpen(false);
    audioManager.setMuted(true);
  };

  const handleMuteAudio = (mute: boolean) => {
    audioManager.setMuted(mute);
    setIsPrivacyMuted(mute);
    setSettings((prev) => ({
      ...prev,
      soundFxEnabled: !mute,
      voiceOutputEnabled: !mute,
    }));
    addIntelLog(
      mute ? 'PRIVACY_MUTE' : 'AUDIO_RESTORED',
      mute ? 'Silencio engaged — audio output muted' : 'Sonorus engaged — audio conduits live',
      mute ? 'alert' : 'gold'
    );
    setAudioNotice(
      mute
        ? 'SILENCIO PROTOCOL ENGAGED // AUDIO CONDUITS FULLY MUTED'
        : 'SONORUS PROTOCOL ENGAGED // AUDIO CONDUITS AMPLIFIED'
    );
    setTimeout(() => {
      setAudioNotice(null);
    }, 4500);
    if (!mute) {
      audioManager.playHudChirp('engage');
    }
  };

  // Auto-scroll anchor
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  // Hydrate operator identity exclusively from server-signed HttpOnly session cookie
  useEffect(() => {
    try {
      localStorage.removeItem('jarvis_user_profile');
      localStorage.removeItem('jarvis_google_user');
    } catch (_) {}

    safeFetchJson<{ authenticated?: boolean; user?: UserProfile | null }>('/api/auth/creator-status')
      .then((res) => {
        if (res.ok && res.data?.authenticated && res.data?.user) {
          setCurrentUser(res.data.user);
          setIsAuthenticated(true);
        } else {
          setIsAuthenticated(false);
        }
      })
      .catch(() => {
        setIsAuthenticated(false);
      })
      .finally(() => {
        setAuthChecked(true);
      });
  }, []);

  // Real-time heartbeat & presence ping for Creator Dashboard
  useEffect(() => {
    if (!currentUser?.email) return;

    const sendHeartbeat = (activity?: string) => {
      safeFetchJson('/api/auth/heartbeat', {
        method: 'POST',
        body: JSON.stringify({
          email: currentUser.email,
          activity: activity || `In ${activeTab.toUpperCase()} HUD`,
        }),
      }).catch(() => {});
    };

    sendHeartbeat();
    const interval = setInterval(() => {
      sendHeartbeat();
    }, 25000);

    const handleUnload = () => {
      try {
        navigator.sendBeacon(
          '/api/auth/disconnect',
          JSON.stringify({ email: currentUser.email })
        );
      } catch (_) {}
    };
    window.addEventListener('beforeunload', handleUnload);

    return () => {
      clearInterval(interval);
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, [currentUser?.email, activeTab]);

  // Persist State to LocalStorage with safe try/catch
  useEffect(() => {
    try {
      localStorage.setItem('jarvis_settings', JSON.stringify(settings));
      audioManager.setSoundFxEnabled(settings.soundFxEnabled);
    } catch (e) {
      console.warn('Failed to save settings:', e);
    }
  }, [settings]);

  useEffect(() => {
    try {
      // Keep max 30 conversations in localStorage to prevent storage bloat
      const trimmed = conversations.slice(0, 30);
      localStorage.setItem('jarvis_conversations', JSON.stringify(trimmed));
    } catch (e) {
      console.warn('Failed to save conversations:', e);
    }
  }, [conversations]);

  useEffect(() => {
    try {
      localStorage.setItem('jarvis_personas', JSON.stringify(personas));
    } catch (e) {
      console.warn('Failed to save personas:', e);
    }
  }, [personas]);

  useEffect(() => {
    try {
      localStorage.setItem('jarvis_tasks', JSON.stringify(tasks));
    } catch (e) {
      console.warn('Failed to save tasks:', e);
    }
  }, [tasks]);

  useEffect(() => {
    try {
      localStorage.setItem('jarvis_ideas', JSON.stringify(ideas));
    } catch (e) {
      console.warn('Failed to save ideas:', e);
    }
  }, [ideas]);

  useEffect(() => {
    try {
      localStorage.setItem('jarvis_memories', JSON.stringify(memories));
    } catch (e) {
      console.warn('Failed to save memories cache:', e);
    }
  }, [memories]);

  const recordRecentMemoryIds = useCallback((items: MemoryItem[]) => {
    const expiry = Date.now() + 30_000;
    items.forEach((item) => {
      if (item?.id) {
        recentLocalMemoryIdsRef.current.set(item.id, expiry);
        recentDeletedMemoryIdsRef.current.delete(item.id);
      }
    });
  }, []);

  const recordDeletedMemoryIds = useCallback((ids: string[]) => {
    const expiry = Date.now() + 30_000;
    ids.forEach((id) => {
      if (id) {
        recentDeletedMemoryIdsRef.current.set(id, expiry);
        recentLocalMemoryIdsRef.current.delete(id);
      }
    });
  }, []);

  const mergeMemoryLists = useCallback(
    (incoming: MemoryItem[], existing: MemoryItem[], replaceWithIncoming = false): MemoryItem[] => {
      const now = Date.now();
      for (const [id, exp] of recentLocalMemoryIdsRef.current.entries()) {
        if (exp <= now) recentLocalMemoryIdsRef.current.delete(id);
      }
      for (const [id, exp] of recentDeletedMemoryIdsRef.current.entries()) {
        if (exp <= now) recentDeletedMemoryIdsRef.current.delete(id);
      }

      const byId = new Map<string, MemoryItem>();
      if (replaceWithIncoming) {
        incoming.forEach((m) => {
          if (m?.id && !recentDeletedMemoryIdsRef.current.has(m.id)) {
            byId.set(m.id, m);
          }
        });
        existing.forEach((m) => {
          if (
            m?.id &&
            !recentDeletedMemoryIdsRef.current.has(m.id) &&
            recentLocalMemoryIdsRef.current.has(m.id) &&
            !byId.has(m.id)
          ) {
            byId.set(m.id, m);
          }
        });
      } else {
        existing.forEach((m) => {
          if (m?.id && !recentDeletedMemoryIdsRef.current.has(m.id)) {
            byId.set(m.id, m);
          }
        });
        incoming.forEach((m) => {
          if (!m?.id || recentDeletedMemoryIdsRef.current.has(m.id)) return;
          const cur = byId.get(m.id);
          if (!cur || (m.updatedAt || 0) >= (cur.updatedAt || 0)) {
            byId.set(m.id, m);
          }
        });
      }

      return Array.from(byId.values()).sort((a, b) => {
        if (a.importance === 'high' && b.importance !== 'high') return -1;
        if (a.importance !== 'high' && b.importance === 'high') return 1;
        return (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt);
      });
    },
    []
  );

  const fetchMemoriesFromServer = async (emailOverride?: string) => {
    const email = (emailOverride || currentUser?.email || 'guest.operative@stark.ai').trim().toLowerCase();
    const res = await safeFetchJson<{ success: boolean; memories: MemoryItem[] }>(
      `/api/memories?email=${encodeURIComponent(email)}`
    );
    if (res.ok && Array.isArray(res.data?.memories)) {
      const serverMemories = res.data.memories;
      const serverIds = new Set(serverMemories.map((m) => m.id));
      const serverContents = new Set(
        serverMemories.map((m) => m.content.trim().toLowerCase())
      );

      // Union merge (replaceWithIncoming = false) so permanent localStorage/Firestore memories are NEVER wiped on empty server boot
      setMemories((prev) => mergeMemoryLists(serverMemories, prev, false));

      // Re-hydrate any locally cached permanent memories missing from server RAM cache
      const missingOnServer = memoriesRef.current.filter(
        (m) =>
          m?.id &&
          m?.content?.trim() &&
          !recentDeletedMemoryIdsRef.current.has(m.id) &&
          !serverIds.has(m.id) &&
          !serverContents.has(m.content.trim().toLowerCase())
      );
      if (missingOnServer.length > 0) {
        safeFetchJson<{ success: boolean; memories?: MemoryItem[] }>('/api/memories/hydrate', {
          method: 'POST',
          body: JSON.stringify({ email, memories: missingOnServer.slice(0, 150) }),
        }).catch(() => {});
      }

      if (firebaseUser?.uid && firebaseUser.emailVerified) {
        serverMemories.slice(0, 15).forEach((mem) => {
          upsertMemoryInFirestore(firebaseUser.uid, mem).catch(() => {});
        });
      }
    }
  };

  const fetchConversationsFromServer = async (emailOverride?: string) => {
    const email = (emailOverride || currentUser?.email || 'guest.operative@stark.ai').trim().toLowerCase();
    const res = await safeFetchJson<{ success: boolean; conversations: Conversation[] }>(
      `/api/conversations?email=${encodeURIComponent(email)}`
    );
    if (res.ok && Array.isArray(res.data?.conversations)) {
      const serverConvs = res.data.conversations;
      setConversations((prev) => {
        const byId = new Map<string, Conversation>();
        prev.forEach((c) => byId.set(c.id, c));
        serverConvs.forEach((sc) => {
          const local = byId.get(sc.id);
          if (!local) {
            byId.set(sc.id, sc);
          } else {
            const useLocalMsgs = (local.messages?.length || 0) >= (sc.messages?.length || 0);
            byId.set(sc.id, {
              ...local,
              ...sc,
              title: sc.title || local.title,
              summary: sc.summary || local.summary,
              topics: (sc.topics && sc.topics.length > 0) ? sc.topics : local.topics,
              channel: sc.channel || local.channel,
              messageCount: Math.max(
                sc.messageCount ?? 0,
                sc.messages?.length ?? 0,
                local.messages?.length ?? 0
              ),
              messages: useLocalMsgs ? local.messages : sc.messages,
              updatedAt: Math.max(sc.updatedAt || 0, local.updatedAt || 0),
            });
          }
        });
        return Array.from(byId.values()).sort(
          (a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt)
        );
      });
      if (firebaseUser?.uid && firebaseUser.emailVerified) {
        serverConvs.slice(0, 8).forEach((conv) => {
          if ((conv.messages?.length || 0) > 0 || conv.summary) {
            syncConversationToFirestore(firebaseUser.uid, conv).catch(() => {});
          }
        });
      }
    }
  };

  const scheduleSystemMemoryRefresh = () => {
    if (refreshTimerRef.current) {
      window.clearTimeout(refreshTimerRef.current);
    }
    refreshTimerRef.current = window.setTimeout(() => {
      fetchMemoriesFromServer();
      fetchConversationsFromServer();
      refreshTimerRef.current = window.setTimeout(() => {
        fetchMemoriesFromServer();
        fetchConversationsFromServer();
        refreshTimerRef.current = null;
      }, 4000);
    }, 2500);
  };

  useEffect(() => {
    fetchMemoriesFromServer(currentUser?.email);
    fetchConversationsFromServer(currentUser?.email);
  }, [currentUser?.email, sessionAuthVersion]);

  useEffect(() => {
    const email = (currentUser?.email || 'guest.operative@stark.ai').trim().toLowerCase();
    const token = getSessionAuthToken() || '';
    const streamUrl = `/api/memories/stream?email=${encodeURIComponent(email)}${
      token ? `&token=${encodeURIComponent(token)}` : ''
    }`;

    let es: EventSource | null = null;
    try {
      es = new EventSource(streamUrl, { withCredentials: true } as any);
      es.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data || '{}');
          if (payload?.type !== 'memory_sync') return;

          if (payload.action === 'clear') {
            recordDeletedMemoryIds(memoriesRef.current.map((m) => m.id));
            setMemories([]);
            return;
          }

          if (payload.action === 'delete') {
            const removed: string[] = Array.isArray(payload.deletedIds) ? payload.deletedIds : [];
            if (removed.length > 0) recordDeletedMemoryIds(removed);
            if (Array.isArray(payload.memories)) {
              setMemories((prev) => mergeMemoryLists(payload.memories, prev, true));
            }
            return;
          }

          if (payload.action === 'snapshot' && Array.isArray(payload.memories)) {
            setMemories((prev) => mergeMemoryLists(payload.memories, prev, false));
            return;
          }

          if (payload.action === 'upsert') {
            const addedItems: MemoryItem[] = Array.isArray(payload.added) ? payload.added : [];
            const fullList: MemoryItem[] = Array.isArray(payload.memories) ? payload.memories : [];
            if (addedItems.length > 0) recordRecentMemoryIds(addedItems);
            setMemories((prev) => mergeMemoryLists([...addedItems, ...fullList], prev, false));

            const freshItems = addedItems.filter((item) => {
              if (!item?.id || announcedMemoryIdsRef.current.has(item.id)) return false;
              announcedMemoryIdsRef.current.add(item.id);
              return true;
            });

            if (freshItems.length > 0) {
              addIntelLog(
                'MEMORY_SAVED',
                freshItems.map((m) => m.content).join('; ').slice(0, 80),
                'gold'
              );
              if (firebaseUser?.uid && firebaseUser.emailVerified) {
                freshItems.forEach((mem) => {
                  upsertMemoryInFirestore(firebaseUser.uid, mem).catch(() => {});
                });
              }
            }
          }
        } catch (_) {}
      };
    } catch (_) {}

    return () => {
      try {
        es?.close();
      } catch (_) {}
    };
  }, [currentUser?.email, sessionAuthVersion, firebaseUser?.uid, firebaseUser?.emailVerified, mergeMemoryLists, recordRecentMemoryIds, recordDeletedMemoryIds, addIntelLog]);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUser(fbUser);
      setCloudSyncError(null);

      if (fbUser && fbUser.emailVerified && fbUser.email) {
        fbUser
          .getIdToken()
          .then((idToken) =>
            safeFetchJson<{ success: boolean; sessionToken?: string; user?: UserProfile }>('/api/auth/session', {
              method: 'POST',
              body: JSON.stringify({
                email: fbUser.email,
                name: fbUser.displayName || fbUser.email?.split('@')[0],
                picture: fbUser.photoURL || undefined,
                sub: fbUser.uid,
                idToken,
              }),
            })
          )
          .then((res) => {
            if (res.ok && res.data?.sessionToken) {
              setSessionAuthToken(res.data.sessionToken);
              setSessionAuthVersion((v) => v + 1);
              if (res.data.user) {
                setCurrentUser(res.data.user);
                setIsAuthenticated(true);
              }
            }
          })
          .catch(() => {});
      }
      setAuthChecked(true);
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    if (!firebaseUser?.uid || !firebaseUser.emailVerified) return;

    let cancelled = false;
    let initialMemoryPushDone = false;
    let initialConvPushDone = false;
    let unsubMemories: (() => void) | undefined;
    let unsubConvs: (() => void) | undefined;

    (async () => {
      try {
        await ensureFirestoreUserProfile(firebaseUser, memoryEnabledRef.current);
        if (cancelled) return;

        unsubMemories = subscribeFirestoreMemories(
          firebaseUser.uid,
          (cloudMemories) => {
            const cloudIds = new Set(cloudMemories.map((m) => m.id));
            setMemories((prev) => mergeMemoryLists(cloudMemories, prev, false));

            if (!initialMemoryPushDone) {
              initialMemoryPushDone = true;
              memoriesRef.current
                .filter((m) => !cloudIds.has(m.id) && !recentDeletedMemoryIdsRef.current.has(m.id))
                .slice(0, 40)
                .forEach((m) => {
                  upsertMemoryInFirestore(firebaseUser.uid, m).catch(() => {});
                });
            }
          },
          (err) => {
            setCloudSyncError(err.message);
          }
        );

        unsubConvs = subscribeFirestoreConversations(
          firebaseUser.uid,
          (cloudConvs) => {
            const cloudIds = new Set(cloudConvs.map((c) => c.id));
            setConversations((prev) => {
              const merged = new Map<string, Conversation>();
              prev.forEach((c) => merged.set(c.id, c));
              cloudConvs.forEach((cc) => {
                const existing = merged.get(cc.id);
                if (!existing) {
                  merged.set(cc.id, cc);
                } else {
                  merged.set(cc.id, {
                    ...existing,
                    title: cc.title || existing.title,
                    summary: cc.summary || existing.summary,
                    topics: cc.topics && cc.topics.length > 0 ? cc.topics : existing.topics,
                    channel: cc.channel || existing.channel,
                    messageCount: Math.max(
                      cc.messageCount ?? 0,
                      existing.messages?.length ?? 0
                    ),
                    updatedAt: Math.max(cc.updatedAt || 0, existing.updatedAt || 0),
                  });
                }
              });
              return Array.from(merged.values()).sort(
                (a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt)
              );
            });

            if (!initialConvPushDone) {
              initialConvPushDone = true;
              conversationsRef.current
                .filter((c) => !cloudIds.has(c.id) && (c.messages?.length || 0) > 0)
                .slice(0, 12)
                .forEach((c) => {
                  syncConversationToFirestore(firebaseUser.uid, c).catch(() => {});
                });
            }
          },
          (err) => {
            setCloudSyncError(err.message);
          }
        );
      } catch (err: any) {
        if (!cancelled) {
          setCloudSyncError(err?.message || 'Firestore synchronization error.');
        }
      }
    })();

    return () => {
      cancelled = true;
      if (unsubMemories) unsubMemories();
      if (unsubConvs) unsubConvs();
    };
  }, [firebaseUser?.uid, firebaseUser?.emailVerified]);

  const handleConnectCloudSync = async () => {
    try {
      setCloudSyncError(null);
      const user = await signInWithFirebaseGoogle();
      setFirebaseUser(user);
      audioManager.playHudChirp('engage');
    } catch (err: any) {
      setCloudSyncError(err?.message || 'Google Cloud sign-in canceled or unavailable.');
      audioManager.playHudChirp('alert');
    }
  };

  const handleDisconnectCloudSync = async () => {
    try {
      await signOutFirebaseGoogle();
      setFirebaseUser(null);
      setCloudSyncError(null);
      audioManager.playHudChirp('click');
    } catch (err: any) {
      setCloudSyncError(err?.message || 'Unable to sign out of cloud sync.');
    }
  };

  useEffect(() => {
    const unsub = androidTvClient.subscribe((snap) => {
      setIsTvConnected(snap.tvState.status === 'connected');
    });
    if (settings.tvBridgeUrl || settings.tvHost) {
      androidTvClient
        .connectBridge(settings.tvBridgeUrl || getDefaultTvWsUrl(), settings.tvBridgeToken)
        .catch(() => {});
    }
    return unsub;
  }, []);

  useEffect(() => {
    const unsubLaptop = laptopBridgeClient.subscribe((snap) => {
      setIsLaptopConnected(Boolean(snap.info.connected));
    });
    const unsubAndroid = androidBridgeClient.subscribe((snap) => {
      setIsAndroidConnected(Boolean(snap.info.connected && snap.info.adbConnected !== false));
    });
    laptopBridgeClient.connect(currentUser?.email);
    laptopBridgeClient.refreshStatus(currentUser?.email).catch(() => {});
    androidBridgeClient.connect(currentUser?.email);
    androidBridgeClient.refreshStatus(currentUser?.email).catch(() => {});
    return () => {
      unsubLaptop();
      unsubAndroid();
    };
  }, [currentUser?.email, isAuthenticated]);

  const handleAddMemory = async (
    content: string,
    category: MemoryCategory = 'fact',
    importance: 'high' | 'normal' = 'normal'
  ) => {
    const email = (currentUser?.email || 'guest.operative@stark.ai').trim().toLowerCase();
    const now = Date.now();
    const optimisticMem: MemoryItem = {
      id: `mem-local-${now}-${Math.random().toString(36).slice(2, 6)}`,
      userEmail: email,
      content: content.trim().slice(0, 600),
      category,
      importance,
      source: 'manual',
      createdAt: now,
      updatedAt: now,
    };
    if (optimisticMem.content) {
      announcedMemoryIdsRef.current.add(optimisticMem.id);
      recordRecentMemoryIds([optimisticMem]);
      setMemories((prev) => mergeMemoryLists([optimisticMem], prev, false));
    }

    const res = await safeFetchJson<{ success: boolean; memory: MemoryItem; memories: MemoryItem[] }>(
      '/api/memories',
      {
        method: 'POST',
        body: JSON.stringify({ email, content, category, importance, source: 'manual' }),
      }
    );
    if (res.ok && Array.isArray(res.data?.memories)) {
      if (res.data?.memory) {
        announcedMemoryIdsRef.current.add(res.data.memory.id);
        recordRecentMemoryIds([res.data.memory]);
      }
      setMemories((prev) => {
        const withoutOptimistic = prev.filter((m) => m.id !== optimisticMem.id);
        return mergeMemoryLists(res.data!.memories, withoutOptimistic, false);
      });
      if (firebaseUser?.uid && firebaseUser.emailVerified && res.data?.memory) {
        upsertMemoryInFirestore(firebaseUser.uid, res.data.memory).catch(() => {});
      }
    } else if (firebaseUser?.uid && firebaseUser.emailVerified && optimisticMem.content) {
      upsertMemoryInFirestore(firebaseUser.uid, optimisticMem).catch(() => {});
    }
  };

  const handleUpdateMemory = async (
    id: string,
    updates: { content?: string; category?: MemoryCategory; importance?: 'high' | 'normal' }
  ) => {
    const email = (currentUser?.email || 'guest.operative@stark.ai').trim().toLowerCase();
    const res = await safeFetchJson<{ success: boolean; memory?: MemoryItem; memories: MemoryItem[] }>(
      `/api/memories/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify({ email, ...updates }),
      }
    );
    if (res.ok && Array.isArray(res.data?.memories)) {
      if (res.data?.memory) recordRecentMemoryIds([res.data.memory]);
      setMemories((prev) => mergeMemoryLists(res.data!.memories, prev, true));
      if (firebaseUser?.uid && firebaseUser.emailVerified && res.data?.memory) {
        upsertMemoryInFirestore(firebaseUser.uid, res.data.memory).catch(() => {});
      }
    }
  };

  const handleDeleteMemory = async (id: string) => {
    const email = (currentUser?.email || 'guest.operative@stark.ai').trim().toLowerCase();
    recordDeletedMemoryIds([id]);
    setMemories((prev) => prev.filter((m) => m.id !== id));
    const res = await safeFetchJson<{ success: boolean; memories: MemoryItem[] }>(
      `/api/memories/${encodeURIComponent(id)}?email=${encodeURIComponent(email)}`,
      { method: 'DELETE' }
    );
    if (res.ok && Array.isArray(res.data?.memories)) {
      setMemories((prev) => mergeMemoryLists(res.data!.memories, prev, true));
    }
    if (firebaseUser?.uid && firebaseUser.emailVerified) {
      deleteMemoryFromFirestore(firebaseUser.uid, id).catch(() => {});
    }
  };

  const handleClearAllMemories = async () => {
    const email = (currentUser?.email || 'guest.operative@stark.ai').trim().toLowerCase();
    recordDeletedMemoryIds(memoriesRef.current.map((m) => m.id));
    setMemories([]);
    const res = await safeFetchJson<{ success: boolean; memories: MemoryItem[] }>(
      '/api/memories/clear',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      }
    );
    if (res.ok) {
      setMemories([]);
    }
    if (firebaseUser?.uid && firebaseUser.emailVerified) {
      clearMemoriesFromFirestore(firebaseUser.uid).catch(() => {});
    }
  };

  const currentPersona =
    personas.find((p) => p.id === currentPersonaId) || personas[0] || DEFAULT_PERSONAS[0];

  const activeConversation =
    conversations.find((c) => c.id === activeConversationId) || conversations[0];

  // Scroll to bottom on new messages
  useEffect(() => {
    if (activeTab === 'chat') {
      chatScrollRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeConversation?.messages, activeTab]);

  const updateSettings = (newSettings: Partial<JarvisSettings>) => {
    setSettings((prev) => ({ ...prev, ...newSettings }));
  };

  // Create new conversation
  const handleNewConversation = () => {
    const newId = 'conv-' + Date.now();
    const newConv: Conversation = {
      id: newId,
      title: `Protocol ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
      personaId: currentPersona.id,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
    };
    setConversations((prev) => [newConv, ...prev]);
    setActiveConversationId(newId);
    setActiveTab('chat');
  };

  const handleSelectConversation = async (id: string) => {
    setActiveConversationId(id);
    setActiveTab('chat');
    const selected = conversationsRef.current.find((c) => c.id === id);
    if (selected && (!selected.messages || selected.messages.length === 0) && firebaseUser?.uid && firebaseUser.emailVerified) {
      try {
        const msgs = await fetchConversationMessagesFromFirestore(firebaseUser.uid, id);
        if (msgs.length > 0) {
          setConversations((prev) =>
            prev.map((c) => (c.id === id ? { ...c, messages: msgs } : c))
          );
        }
      } catch (_) {}
    }
  };

  const handleDeleteConversation = (id: string) => {
    const email = (currentUser?.email || 'guest.operative@stark.ai').trim().toLowerCase();
    setConversations((prev) => {
      const filtered = prev.filter((c) => c.id !== id);
      if (filtered.length === 0) {
        return [
          {
            id: 'conv-' + Date.now(),
            title: 'New Protocol',
            personaId: currentPersona.id,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: [],
          },
        ];
      }
      return filtered;
    });
    if (activeConversationId === id) {
      const remaining = conversations.filter((c) => c.id !== id);
      if (remaining.length > 0) {
        setActiveConversationId(remaining[0].id);
      }
    }
    safeFetchJson(`/api/conversations/${encodeURIComponent(id)}?email=${encodeURIComponent(email)}`, {
      method: 'DELETE',
    }).catch(() => {});
    if (firebaseUser?.uid && firebaseUser.emailVerified) {
      deleteConversationFromFirestore(firebaseUser.uid, id).catch(() => {});
    }
  };

  const handleClearAllHistory = () => {
    const email = (currentUser?.email || 'guest.operative@stark.ai').trim().toLowerCase();
    const freshId = 'conv-' + Date.now();
    setConversations([
      {
        id: freshId,
        title: 'Tactical Workspace Clean Slate',
        personaId: currentPersona.id,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: [],
      },
    ]);
    setActiveConversationId(freshId);
    safeFetchJson('/api/conversations/clear', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }).catch(() => {});
  };

  const handleExportConversation = () => {
    if (!activeConversation) return;
    const lines = [
      `# J.A.R.V.I.S. PROTOCOL TRANSCRIPT: ${activeConversation.title}`,
      `Timestamp: ${new Date(activeConversation.createdAt).toLocaleString()}`,
      `Created by: Lavin • Neural System Mark VII`,
      `-----------------------------------------\n`,
    ];
    activeConversation.messages.forEach((m) => {
      const time = new Date(m.timestamp).toLocaleTimeString();
      const sender = m.role === 'user' ? 'OPERATOR' : 'J.A.R.V.I.S.';
      lines.push(`[${time}] ${sender}:`);
      lines.push(m.text);
      lines.push('');
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stark-transcript-${activeConversation.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
    audioManager.playHudChirp('click');
  };

  const ttsRunIdRef = useRef<number>(0);
  const ttsQueueChainRef = useRef<Promise<void>>(Promise.resolve());

  const stripActionTagsForDisplay = (raw: string, hideIncompleteTrailing = false): string => {
    let cleaned = raw
      .replace(/\[\[CLOSE_APP_ACTION:[\s\S]*?\]\]/g, '')
      .replace(/\[\[APP_ACTION:[\s\S]*?\]\]/g, '')
      .replace(/\[\[WHATSAPP_ACTION:[\s\S]*?\]\]/g, '')
      .replace(/\[\[TV_ACTION:[\s\S]*?\]\]/g, '')
      .replace(/\[\[ALARM_ACTION:[\s\S]*?\]\]/g, '')
      .replace(/\[\[GENERATE_IMAGE_ACTION:[\s\S]*?\]\]/g, '')
      .replace(/\[\[DISMISS_ALARM\]\]/g, '')
      .replace(/\[\[SNOOZE_ALARM\]\]/g, '');
    if (hideIncompleteTrailing) {
      const openIdx = cleaned.lastIndexOf('[[');
      if (openIdx >= 0 && cleaned.indexOf(']]', openIdx) === -1) {
        cleaned = cleaned.slice(0, openIdx);
      }
    }
    return cleaned.trim();
  };

  const cleanTextForBrowserSpeech = (raw: string): string => {
    return stripActionTagsForDisplay(raw, true)
      .replace(/```[\s\S]*?```/g, ' Code screen par ready hai. ')
      .replace(/[*_#`~>]/g, ' ')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const speakWithWebSpeechFallback = (text: string, pitch: number) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || audioManager.isMutedState()) {
      return;
    }
    const clean = cleanTextForBrowserSpeech(text).slice(0, 320);
    if (!clean) return;
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = 'en-IN';
    utterance.pitch = pitch;
    utterance.rate = 1.06;
    window.speechSynthesis.speak(utterance);
  };

  const streamTtsClause = async (clauseText: string, runId: number): Promise<boolean> => {
    if (runId !== ttsRunIdRef.current || audioManager.isMutedState()) return false;
    const clean = cleanTextForBrowserSpeech(clauseText);
    if (!clean) return false;

    await audioManager.resumeContext();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'Stark-HUD',
    };
    const token = getSessionAuthToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const abortCtrl = new AbortController();
    const timeoutId = window.setTimeout(() => abortCtrl.abort(), 20000);

    try {
      const res = await fetch('/api/tts/stream', {
        method: 'POST',
        credentials: 'include',
        headers,
        signal: abortCtrl.signal,
        body: JSON.stringify({
          text: clean,
          voiceName: settings.selectedVoice || currentPersona.voiceName || 'Puck',
          speaker: currentPersona.speakerName || 'Jarvis',
          style: currentPersona.stylePrompt,
        }),
      });

      if (!res.ok || !res.body) {
        return false;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let emittedAny = false;
      let shouldFallbackWebSpeech = false;

      while (true) {
        if (runId !== ttsRunIdRef.current || audioManager.isMutedState()) {
          try { await reader.cancel(); } catch (_) {}
          return emittedAny;
        }
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const parsed = JSON.parse(trimmed);
            if (parsed.chunk) {
              emittedAny = true;
              audioManager.queueStreamPCM(parsed.chunk, settings.voicePitch, parsed.sampleRate || 24000);
            } else if (parsed.fallbackToWebSpeech) {
              shouldFallbackWebSpeech = true;
            }
          } catch (_) {}
        }
      }

      if (buffer.trim()) {
        try {
          const parsed = JSON.parse(buffer.trim());
          if (parsed.chunk && runId === ttsRunIdRef.current) {
            emittedAny = true;
            audioManager.queueStreamPCM(parsed.chunk, settings.voicePitch, parsed.sampleRate || 24000);
          } else if (parsed.fallbackToWebSpeech) {
            shouldFallbackWebSpeech = true;
          }
        } catch (_) {}
      }

      if (!emittedAny && shouldFallbackWebSpeech && runId === ttsRunIdRef.current) {
        speakWithWebSpeechFallback(clean, settings.voicePitch);
        return true;
      }
      return emittedAny;
    } catch {
      return false;
    } finally {
      window.clearTimeout(timeoutId);
    }
  };

  const enqueueTtsClause = (clauseText: string, runId: number) => {
    const clean = cleanTextForBrowserSpeech(clauseText);
    if (!clean) return;
    ttsQueueChainRef.current = ttsQueueChainRef.current
      .catch(() => {})
      .then(async () => {
        if (runId !== ttsRunIdRef.current || audioManager.isMutedState()) return;
        const ok = await streamTtsClause(clean, runId);
        if (!ok && runId === ttsRunIdRef.current) {
          speakWithWebSpeechFallback(clean, settings.voicePitch);
        }
      })
      .catch(() => {});
  };

  // Send message to Gemini multi-model streaming chat endpoint
  const handleSendMessage = async (
    text: string,
    image?: { data: string; mimeType: string; name: string }
  ) => {
    if (!text && !image) return;

    // Auto-attach live Center Orb camera/screen frame when Vision or Screen Mode is active & no explicit image was attached
    let effectiveImage = image;
    if (!effectiveImage && isOrbFeedActive && orbCaptureFnRef.current) {
      const captured = orbCaptureFnRef.current();
      if (captured) {
        effectiveImage = captured;
        addIntelLog(
          orbVisionMode === 'both'
            ? 'DUAL_FRAME_LOCK'
            : orbVisionMode === 'screen'
            ? 'SCREEN_FRAME_LOCK'
            : 'CV_FRAME_LOCK',
          orbVisionMode === 'both'
            ? 'Captured combined screen & camera frames for multimodal query'
            : orbVisionMode === 'screen'
            ? 'Captured live shared screen frame for decision query'
            : 'Captured live camera frame for multimodal query',
          'gold'
        );
      }
    }

    // Detect voice/text request for Proactive Vision, Clipboard, or Briefing
    const lowerRaw = (text || '').toLowerCase();
    if (!image) {
      if (/\b(scan my screen|look at my screen|what'?s on my screen|check this error|inspect my screen)\b/i.test(lowerRaw)) {
        await handleScanScreen(text);
        return;
      }
      if (/\b(read my clipboard|analyze what i copied|check (my )?clipboard|explain (my )?clipboard)\b/i.test(lowerRaw)) {
        await handleReadClipboard(text);
        return;
      }
      if (/\b(system briefing|status briefing|arrival briefing|give me a briefing|morning briefing|evening briefing)\b/i.test(lowerRaw)) {
        await handleSystemBriefing(false);
        return;
      }
    }

    // Detect voice/text request to open or close Orb Camera / Screen Vision (independently, so both can stay on together)
    if (
      /\b(share|see|watch|look at|inspect|dekho|dikhao|enable|start|activate)\s+(the\s+)?(my\s+|meri\s+)?screen(?:\s+(?:share|sharing|vision))?\b/i.test(
        lowerRaw
      )
    ) {
      setIsOrbScreenOn(true);
      addIntelLog('SCREEN_ACTIVE', 'Screen Share Vision activated inside Center Orb', 'gold');
    } else if (
      /\b(close|stop|turn off|disable|exit|band)\s+(the\s+)?(my\s+)?screen(?:\s+(?:share|sharing|vision))?\b/i.test(
        lowerRaw
      )
    ) {
      setIsOrbScreenOn(false);
      addIntelLog('SCREEN_STANDBY', 'Screen Share Vision disengaged');
    }
    if (
      /\b(open|start|turn on|enable|activate|show)\s+(the\s+)?(camera|webcam|vision|cv|optical)\b/i.test(
        lowerRaw
      )
    ) {
      setIsOrbCameraOn(true);
      addIntelLog('VISION_ACTIVE', 'Optical camera vision activated inside Center Orb', 'gold');
    } else if (
      /\b(close|stop|turn off|disable|exit)\s+(the\s+)?(camera|webcam|vision|cv|optical)\b/i.test(
        lowerRaw
      )
    ) {
      setIsOrbCameraOn(false);
      addIntelLog('VISION_STANDBY', 'Optical camera vision disengaged');
    }

    // Detect if user asked to set an alarm in chat
    const userAlarmIntent = text ? alarmManager.parseAlarmIntent(text) : null;
    if (userAlarmIntent) {
      if (userAlarmIntent.targetTime) {
        alarmManager.createAlarmAt(userAlarmIntent.targetTime, userAlarmIntent.label);
      } else {
        alarmManager.createAlarm(userAlarmIntent.durationSeconds || 60, userAlarmIntent.label);
      }
      addIntelLog('ALARM_SET', `Scheduled "${userAlarmIntent.label}"`, 'gold');
    }
    if (text && alarmManager.isDismissAlarmIntent(text)) {
      alarmManager.dismissAlarm();
      addIntelLog('ALARM_DISMISSED', 'Silenced active alarm');
    }
    if (text && alarmManager.isSnoozeAlarmIntent(text)) {
      alarmManager.snoozeAlarm();
      addIntelLog('ALARM_SNOOZED', 'Snoozed active alarm (+5m)');
    }

    const userMessage: Message = {
      id: 'msg-' + Date.now(),
      role: 'user',
      text,
      timestamp: Date.now(),
      image: effectiveImage
        ? {
            data: effectiveImage.data,
            url: `data:${effectiveImage.mimeType};base64,${effectiveImage.data}`,
            name: effectiveImage.name,
            mimeType: effectiveImage.mimeType,
          }
        : undefined,
    };

    // Update conversation state with user message
    const targetConvId = activeConversation?.id || activeConversationId;
    const nextConvTitle =
      activeConversation?.messages.length === 0
        ? text.slice(0, 36) || 'Image Analysis'
        : activeConversation?.title;
    const updatedMessages = [...(activeConversation?.messages || []), userMessage];
    setConversations((prev) =>
      prev.map((c) =>
        c.id === targetConvId
          ? {
              ...c,
              title: c.messages.length === 0 ? text.slice(0, 36) || 'Image Analysis' : c.title,
              updatedAt: Date.now(),
              messages: updatedMessages,
            }
          : c
      )
    );

    setIsLoading(true);
    const activeTtsRunId = ++ttsRunIdRef.current;
    if (settings.voiceOutputEnabled) {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try { window.speechSynthesis.cancel(); } catch (_) {}
      }
      audioManager.stopPlayback();
      audioManager.stopStreamPCM();
      audioManager.resumeContext();
    }

    // Detect direct Android TV control commands first (supports chained commands like "go home and open netflix on tv")
    const userTvCommands = text ? parseTvVoiceCommands(text, { assumeTvContext: false }) : [];
    const userTvIntent = userTvCommands[0] || (text ? detectTvIntent(text, { assumeTvContext: false }) : null);
    if (userTvCommands.length > 0) {
      addIntelLog('TV_CMD_SENT', `Dispatching ${userTvCommands.length} Android TV command(s)`, 'gold');
      (async () => {
        for (let i = 0; i < userTvCommands.length; i++) {
          await androidTvClient.sendCommand(userTvCommands[i]).catch(() => {});
          if (i < userTvCommands.length - 1) {
            await new Promise((r) => setTimeout(r, 120));
          }
        }
      })();
    }

    // Detect if user spoke or typed an app launch command (only when not targeting Android TV)
    const userAppIntent = !userTvIntent && text ? detectAppIntent(text) : null;
    if (userAppIntent) {
      executeAppAction(userAppIntent.app, userAppIntent.searchQuery);
    }

    // Detect if user spoke or typed an app close command (only when not targeting Android TV)
    const userCloseIntent = !userTvIntent && text ? detectCloseAppIntent(text) : null;
    if (userCloseIntent) {
      executeCloseAppAction(userCloseIntent.appId, userCloseIntent.closeAll);
    }

    // Live Search is ON-DEMAND: activate when user explicitly says to do a live search or toggled SEARCH ON,
    // and automatically turn SEARCH OFF once the response completes.
    const searchIntent = text ? analyzeSearchIntent(text) : 'none';
    const keepSearchOnAfterReply = searchIntent === 'enable_only';
    const shouldUseSearchForTurn =
      searchIntent === 'disable'
        ? false
        : searchIntent === 'enable_only'
          ? false
          : Boolean(settings.useSearch) || searchIntent === 'search_query';

    if (searchIntent === 'disable' && settings.useSearch) {
      updateSettings({ useSearch: false });
      addIntelLog('SEARCH_OFF', 'Live web search deactivated');
    } else if ((searchIntent === 'enable_only' || searchIntent === 'search_query') && !settings.useSearch) {
      updateSettings({ useSearch: true });
    }

    if (shouldUseSearchForTurn) {
      addIntelLog('SEARCH_ACTIVE', `Querying live Tavily web for "${text.slice(0, 48)}"`, 'gold');
    }

    try {
      const cleanPromptLower = (text || '').trim().toLowerCase().replace(/[?!.,]+$/g, '').trim();
      let instantFastReply: { text: string; modelUsed: string; appAction?: Message['appAction'] } | null = null;

      if (!effectiveImage && !shouldUseSearchForTurn && !settings.useMaps && !settings.useThinking) {
        if (
          /^(hi|hello|hey|namaste|hello jarvis|hi jarvis|hey jarvis|namaste jarvis|kaise ho|kya haal hai|how are you|good morning|good afternoon|good evening|whats up|what's up)$/.test(
            cleanPromptLower
          )
        ) {
          instantFastReply = {
            text: cleanPromptLower.includes('kaise') || cleanPromptLower.includes('haal') || cleanPromptLower.includes('how are')
              ? 'Bilkul first-class Sir! Sabhi systems optimal chal rahe hain. Batayein aaj kya karna hai Boss?'
              : 'Namaste Sir! Sabhi systems online aur ready hain. Batayein kya command hai Boss?',
            modelUsed: 'jarvis-instant-core',
          };
        } else if (
          /^(what is the time|what time is it|time please|time|time kya hua|time kya hua hai|kya time hua|samay kya hai|abhi kya time hai)$/.test(
            cleanPromptLower
          )
        ) {
          const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          instantFastReply = {
            text: `Sir, abhi exact time ${nowTime} ho raha hai.`,
            modelUsed: 'jarvis-instant-core',
          };
        } else if (
          /^(what is the date|aaj ki date|aaj date kya hai|tarikh kya hai|today's date|aaj kaun sa din hai|what day is today)$/.test(
            cleanPromptLower
          )
        ) {
          const nowDate = new Date().toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
          instantFastReply = {
            text: `Sir, aaj ${nowDate} hai.`,
            modelUsed: 'jarvis-instant-core',
          };
        } else if (
          telemetryCacheRef.current &&
          /^(battery|battery status|battery kitni hai|cpu|ram|system status|system check)$/.test(cleanPromptLower)
        ) {
          const t = telemetryCacheRef.current;
          const batStr = t.batterySupported && typeof t.batteryLevel === 'number'
            ? `Battery ${t.batteryLevel}%${t.batteryCharging ? ' (charging)' : ''}`
            : 'Battery optimal';
          const memStr = t.serverHost?.memUsagePercent ? `RAM ${t.serverHost.memUsagePercent}%` : `${t.logicalCpuCores} CPU cores`;
          instantFastReply = {
            text: `Ji Sir, ${batStr}, ${memStr}, aur network ${t.online ? 'online' : 'offline'} hai.`,
            modelUsed: 'jarvis-instant-core',
          };
        } else if (userTvCommands.length > 0 && cleanPromptLower.split(/\s+/).length <= 8) {
          instantFastReply = {
            text: `Ji Boss, TV command "${userTvCommands.map((c) => c.label || c.app || c.command || c.channel).join(', ')}" bhej diya hai.`,
            modelUsed: 'jarvis-instant-core',
          };
        } else if (userAppIntent && cleanPromptLower.split(/\s+/).length <= 6) {
          instantFastReply = {
            text: `Bilkul Sir, ${userAppIntent.app.name} open kar raha hoon.`,
            modelUsed: 'jarvis-instant-core',
            appAction: {
              appId: userAppIntent.app.id,
              appName: userAppIntent.app.name,
              url: userAppIntent.app.url,
              internalAction: userAppIntent.app.internalAction,
              icon: userAppIntent.app.icon,
              description: userAppIntent.app.description,
              searchQuery: userAppIntent.searchQuery,
            },
          };
        } else if (userCloseIntent && cleanPromptLower.split(/\s+/).length <= 6) {
          instantFastReply = {
            text: 'Ho gaya Sir, active window band kar di hai.',
            modelUsed: 'jarvis-instant-core',
          };
        } else if (userAlarmIntent && cleanPromptLower.split(/\s+/).length <= 8) {
          instantFastReply = {
            text: `Ji Sir, "${userAlarmIntent.label}" ke liye alarm set kar diya hai.`,
            modelUsed: 'jarvis-instant-core',
          };
        } else if (alarmManager.isDismissAlarmIntent(cleanPromptLower) || alarmManager.isSnoozeAlarmIntent(cleanPromptLower)) {
          instantFastReply = {
            text: alarmManager.isSnoozeAlarmIntent(cleanPromptLower)
              ? 'Ji Boss, alarm 5 minute ke liye snooze kar diya hai.'
              : 'Ji Sir, alarm band kar diya hai.',
            modelUsed: 'jarvis-instant-core',
          };
        }
      }

      // Geolocation for Google Maps grounding if enabled (0ms when cached < 5m)
      let userLocation: { latitude: number; longitude: number } | undefined;
      if (!instantFastReply && settings.useMaps && navigator.geolocation) {
        if (cachedLocationRef.current && Date.now() - cachedLocationRef.current.ts < 300000) {
          userLocation = {
            latitude: cachedLocationRef.current.latitude,
            longitude: cachedLocationRef.current.longitude,
          };
        } else {
          try {
            const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
              navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 1500 });
            });
            userLocation = {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
            };
            cachedLocationRef.current = { ...userLocation, ts: Date.now() };
          } catch (_) {}
        }
      }

      // 0ms cached system telemetry (no async stall before calling LLM)
      let systemTelemetryFormatted: string | undefined;
      if (telemetryCacheRef.current) {
        try {
          systemTelemetryFormatted = formatTelemetryForJarvis(telemetryCacheRef.current);
        } catch (_) {}
      }

      // Deep Gmail Fetching if user mentions email, latest, or person's name
      let gmailContext = '';
      const lowerText = (text || '').toLowerCase();
      if (!instantFastReply && (lowerText.includes('gmail') || lowerText.includes('email') || lowerText.includes('latest email') || lowerText.includes('messages') || lowerText.includes('inbox') || lowerText.includes('info about') || lowerText.includes('from ') || lowerText.includes('emails'))) {
        try {
          let query = '';
          if (lowerText.includes('from ')) {
            const parts = text.split(/from\s+/i);
            if (parts[1]) {
              query = parts[1].trim().split(/\s+/)[0];
            }
          } else if (lowerText.includes('about ')) {
            const parts = text.split(/about\s+/i);
            if (parts[1]) {
              query = parts[1].trim().split(/\s+/)[0];
            }
          } else if (lowerText.includes('latest') || lowerText.includes('last')) {
            query = '';
          }
          const msgs = await fetchUserGmailMessages(query, 10);
          if (msgs && msgs.length > 0) {
            gmailContext = `[Fetched Gmail Messages & Deep Analysis]:\n` + msgs.map((m, idx) => `[${idx + 1}] From: ${m.from} | To: ${m.to} | Date: ${m.date} | Subject: ${m.subject}\nSnippet/Body: ${m.snippet}`).join('\n\n');
          } else {
            gmailContext = `[Fetched Gmail Messages]: No matching emails found.`;
          }
        } catch (err: any) {
          gmailContext = `[Gmail Access Notice]: ${err?.message || 'Authentication required to access Gmail.'}`;
        }
      }

      const enhancedTelemetry = (systemTelemetryFormatted || '') + (gmailContext ? `\n\n${gmailContext}` : '');

      const chatRequestBody = JSON.stringify({
        messages: updatedMessages,
        persona: currentPersona,
        options: {
          useThinking: settings.useThinking,
          useSearch: shouldUseSearchForTurn,
          useMaps: settings.useMaps,
          userLocation,
          systemTelemetry: enhancedTelemetry || undefined,
          memoryEnabled: settings.memoryEnabled !== false,
          recommendationMode: settings.recommendationMode !== false,
          conversationId: targetConvId,
          conversationTitle: nextConvTitle,
        },
        user: currentUser,
      });

      const streamMsgId = 'msg-' + (Date.now() + 1);
      const streamHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'Stark-HUD',
      };
      const authToken = getSessionAuthToken();
      if (authToken) {
        streamHeaders['Authorization'] = `Bearer ${authToken}`;
      }

      const upsertStreamingMessage = (
        displayTxt: string,
        streamModel: string,
        extra?: Partial<Message>
      ) => {
        const msgObj: Message = {
          id: streamMsgId,
          role: 'model',
          text: displayTxt,
          timestamp: Date.now(),
          modelUsed: streamModel,
          thinking: settings.useThinking,
          ...extra,
        };
        setConversations((prev) =>
          prev.map((c) => {
            if (c.id !== targetConvId) return c;
            const exists = c.messages.some((m) => m.id === streamMsgId);
            const nextMsgs = exists
              ? c.messages.map((m) => (m.id === streamMsgId ? { ...m, ...msgObj } : m))
              : [...c.messages, msgObj];
            return { ...c, updatedAt: Date.now(), messages: nextMsgs };
          })
        );
      };

      let rawStreamText = instantFastReply?.text || '';
      let winnerStreamModel = instantFastReply?.modelUsed || 'gemini-3.5-flash-lite';
      type ChatStreamDone = {
        text?: string;
        groundingChunks?: any[];
        searchQueries?: string[];
        modelUsed?: string;
        conversationId?: string;
        memoryActions?: MemoryActionsSummary;
        memories?: MemoryItem[];
      };
      let donePayload: ChatStreamDone | null = instantFastReply
        ? { text: instantFastReply.text, modelUsed: instantFastReply.modelUsed }
        : null;
      let loggedSearchStatus = false;
      let speakableBuffer = '';
      let streamedAnyTts = false;
      let inCodeFence = false;

      const flushSpeakableClauses = (forceFinal = false) => {
        if (!settings.voiceOutputEnabled || activeTtsRunId !== ttsRunIdRef.current) return;
        // Strip complete action tags before extracting speakable clauses
        let working = stripActionTagsForDisplay(speakableBuffer, true);
        // If there is an unclosed [[... tag at the end, hold it back until closed unless forceFinal
        const openTagIdx = working.lastIndexOf('[[');
        let heldTail = '';
        if (!forceFinal && openTagIdx >= 0 && working.indexOf(']]', openTagIdx) === -1) {
          heldTail = working.slice(openTagIdx);
          working = working.slice(0, openTagIdx);
        }

        // Track fenced code blocks so we don't speak raw code aloud
        const fenceCount = (working.match(/```/g) || []).length;
        if (fenceCount > 0) {
          working = working.replace(/```[\s\S]*?```/g, ' Code screen par ready hai. ');
          const danglingFenceIdx = working.lastIndexOf('```');
          if (danglingFenceIdx >= 0) {
            if (!forceFinal) {
              heldTail = working.slice(danglingFenceIdx) + heldTail;
              working = working.slice(0, danglingFenceIdx);
            } else {
              working = working.slice(0, danglingFenceIdx);
            }
            inCodeFence = true;
          } else {
            inCodeFence = false;
          }
        } else if (inCodeFence) {
          speakableBuffer = heldTail;
          return;
        }

        if (!forceFinal) {
          while (true) {
            const match = working.match(/^([\s\S]{8,}?[.!?\n]|[\s\S]{20,}?[,;:—])([\s\S]*)$/);
            if (!match) break;
            const clause = match[1].trim();
            working = match[2];
            if (clause) {
              streamedAnyTts = true;
              enqueueTtsClause(clause, activeTtsRunId);
            }
          }
          speakableBuffer = working + heldTail;
        } else {
          const remaining = working.trim();
          speakableBuffer = '';
          if (remaining) {
            streamedAnyTts = true;
            enqueueTtsClause(remaining, activeTtsRunId);
          }
        }
      };

      // Primary path: Sub-second Multi-Model NDJSON streaming (/api/chat/stream) unless instant fast-path already answered in <5ms
      if (!instantFastReply) {
      try {
        const streamRes = await fetch('/api/chat/stream', {
          method: 'POST',
          credentials: 'include',
          headers: streamHeaders,
          body: chatRequestBody,
        });

        if (streamRes.ok && streamRes.body) {
          const reader = streamRes.body.getReader();
          const decoder = new TextDecoder();
          let ndjsonBuffer = '';

          const processStreamObj = (obj: any) => {
            if (!obj || typeof obj !== 'object') return;
            if (obj.type === 'status' && obj.status === 'searching' && !loggedSearchStatus) {
              loggedSearchStatus = true;
              addIntelLog('SEARCH_ACTIVE', 'Tavily live web search running...', 'gold');
            } else if (obj.type === 'status' && obj.status === 'automating_laptop') {
              addIntelLog('LAPTOP_AGENT', 'Executing cursor & vision automation on your laptop...', 'gold');
            } else if (obj.type === 'delta' && typeof obj.text === 'string') {
              rawStreamText += obj.text;
              if (obj.model) winnerStreamModel = obj.model;
              const liveDisplay = stripActionTagsForDisplay(rawStreamText, true);
              if (liveDisplay) {
                upsertStreamingMessage(liveDisplay, winnerStreamModel);
              }
              if (settings.voiceOutputEnabled) {
                speakableBuffer += obj.text;
                flushSpeakableClauses(false);
              }
            } else if (obj.type === 'done') {
              donePayload = obj as ChatStreamDone;
            }
          };

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            ndjsonBuffer += decoder.decode(value, { stream: true });
            const lines = ndjsonBuffer.split('\n');
            ndjsonBuffer = lines.pop() || '';
            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed) continue;
              try {
                processStreamObj(JSON.parse(trimmed));
              } catch (_) {}
            }
          }
          if (ndjsonBuffer.trim()) {
            try {
              processStreamObj(JSON.parse(ndjsonBuffer.trim()));
            } catch (_) {}
          }
        }
      } catch (streamErr) {
        console.warn('[Chat Stream] Switching to unary fallback:', streamErr);
      }
      } // end !instantFastReply

      const resolvedDone = donePayload as ChatStreamDone | null;
      let responseText = resolvedDone?.text || rawStreamText || '';
      let modelUsed = resolvedDone?.modelUsed || winnerStreamModel || 'gemini-3.5-flash-lite';
      let groundingChunks: any[] = resolvedDone?.groundingChunks || [];
      let searchQueries: string[] = Array.isArray(resolvedDone?.searchQueries)
        ? resolvedDone.searchQueries
        : [];
      let parsedAppAction: Message['appAction'] = instantFastReply?.appAction;
      let memoryActions: MemoryActionsSummary | undefined = resolvedDone?.memoryActions;

      if (Array.isArray(resolvedDone?.memories)) {
        setMemories((prev) => mergeMemoryLists(resolvedDone.memories!, prev, true));
      }

      // Unary fallback only if /api/chat/stream did not produce a reply
      let usedFallbackPath = false;
      if (!responseText.trim()) {
        usedFallbackPath = true;
        const apiResult = await safeFetchJson<{
          text: string;
          groundingChunks?: any[];
          searchQueries?: string[];
          modelUsed?: string;
          conversationId?: string;
          memoryActions?: MemoryActionsSummary;
          memories?: MemoryItem[];
        }>('/api/chat', {
          method: 'POST',
          body: chatRequestBody,
        });

        if (apiResult.ok && apiResult.data?.text) {
          responseText = apiResult.data.text;
          modelUsed = apiResult.data.modelUsed || modelUsed;
          groundingChunks = apiResult.data.groundingChunks || [];
          searchQueries = Array.isArray(apiResult.data.searchQueries)
            ? apiResult.data.searchQueries
            : [];
          memoryActions = apiResult.data.memoryActions;
          if (Array.isArray(apiResult.data.memories)) {
            setMemories((prev) => mergeMemoryLists(apiResult.data!.memories!, prev, true));
          }
        } else {
          console.warn('API non-OK or HTML payload, deploying client Stark engine:', apiResult.error);
          const fallback = generateClientStarkFallback(text);
          responseText =
            fallback?.text ||
            `Samajh gaya Sir, "${text || 'request'}" par process kar raha hoon. Bataiye aage kya chahiye Boss?`;
          modelUsed = fallback?.modelUsed || 'stark-client-mark85';
          parsedAppAction = fallback?.appAction;
        }
      }

      if (groundingChunks.length > 0) {
        addIntelLog('SEARCH_COMPLETE', `Grounded ${groundingChunks.length} live web/maps source(s)`, 'gold');
      }
      if (memoryActions?.added && memoryActions.added.length > 0) {
        recordRecentMemoryIds(memoryActions.added);
        setMemories((prev) => mergeMemoryLists(memoryActions!.added!, prev, false));
        memoryActions.added.forEach((m) => {
          if (m?.id) announcedMemoryIdsRef.current.add(m.id);
          if (firebaseUser?.uid && firebaseUser.emailVerified) {
            upsertMemoryInFirestore(firebaseUser.uid, m).catch(() => {});
          }
        });
        addIntelLog(
          'MEMORY_SAVED',
          memoryActions.added.map((m) => m.content).join('; ').slice(0, 80),
          'gold'
        );
      }
      if (memoryActions?.deleted && memoryActions.deleted.length > 0) {
        addIntelLog('MEMORY_DELETED', memoryActions.deleted.join('; ').slice(0, 80));
      }

      // Check if model returned a [[CLOSE_APP_ACTION:...]] tag
      const closeActionMatch = responseText.match(/\[\[CLOSE_APP_ACTION:([\s\S]*?)\]\]/);
      if (closeActionMatch) {
        try {
          const parsed = JSON.parse(closeActionMatch[1]);
          executeCloseAppAction(parsed.appId, parsed.closeAll);
        } catch (_) {}
        responseText = responseText.replace(/\[\[CLOSE_APP_ACTION:[\s\S]*?\]\]/g, '').trim();
      }

      // Check if model returned an [[APP_ACTION:...]] tag
      const appActionMatch = responseText.match(/\[\[APP_ACTION:([\s\S]*?)\]\]/);
      if (appActionMatch) {
        try {
          const parsed = JSON.parse(appActionMatch[1]);
          parsedAppAction = parsed;
          if (!userAppIntent) {
            const matchingApp = STARK_APPS.find((a) => a.id === parsed.appId) || {
              id: parsed.appId || 'custom',
              name: parsed.appName || 'Application',
              category: (parsed.url ? 'web' : 'system') as any,
              url: parsed.url,
              internalAction: parsed.internalAction,
              keywords: [],
              icon: 'Grid',
              description: parsed.description || 'Stark Application',
              voiceConfirmation: `${parsed.appName || 'Application'} open kar raha hoon, Sir.`,
            };
            executeAppAction(matchingApp);
          }
        } catch (_) {}
        responseText = responseText.replace(/\[\[APP_ACTION:[\s\S]*?\]\]/g, '').trim();
      } else if (userAppIntent) {
        parsedAppAction = {
          appId: userAppIntent.app.id,
          appName: userAppIntent.app.name,
          url: userAppIntent.app.url,
          internalAction: userAppIntent.app.internalAction,
          icon: userAppIntent.app.icon,
          description: userAppIntent.app.description,
          searchQuery: userAppIntent.searchQuery,
        };
      }

      // Check if model returned a [[WHATSAPP_ACTION:...]] tag
      const waActionMatch = responseText.match(/\[\[WHATSAPP_ACTION:([\s\S]*?)\]\]/);
      if (waActionMatch) {
        try {
          const parsedWa = JSON.parse(waActionMatch[1]);
          if (parsedWa.action === 'send') {
            safeFetchJson<{ success: boolean; dispatchUrl?: string }>('/api/whatsapp/send', {
              method: 'POST',
              body: JSON.stringify({
                recipient: parsedWa.recipient,
                phone: parsedWa.phone,
                message: parsedWa.message,
              }),
            }).then((waRes) => {
              if (waRes.data?.dispatchUrl) {
                setWhatsAppRecipient(parsedWa.recipient);
                setWhatsAppDraftMessage(parsedWa.message);
              }
            }).catch(() => {});
          } else if (parsedWa.action === 'read' || parsedWa.action === 'open') {
            setIsWhatsAppOpen(true);
          }
        } catch (_) {}
        responseText = responseText.replace(/\[\[WHATSAPP_ACTION:[\s\S]*?\]\]/g, '').trim();
      }

      // Check if model returned a [[TV_ACTION:...]] tag
      const tvActionMatch = responseText.match(/\[\[TV_ACTION:([\s\S]*?)\]\]/);
      if (tvActionMatch) {
        if (!userTvIntent) {
          try {
            const parsedTv = JSON.parse(tvActionMatch[1]);
            androidTvClient.sendCommand(parsedTv).catch(() => {});
          } catch (_) {}
        }
        responseText = responseText.replace(/\[\[TV_ACTION:[\s\S]*?\]\]/g, '').trim();
      }

      // Check if model returned an [[ALARM_ACTION:...]] tag or confirmed an alarm in text
      const alarmActionMatch = responseText.match(/\[\[ALARM_ACTION:([\s\S]*?)\]\]/);
      if (alarmActionMatch) {
        try {
          const parsed = JSON.parse(alarmActionMatch[1]);
          alarmManager.createAlarm(parsed.durationSeconds || 60, parsed.label || 'Tactical Directive');
        } catch (_) {}
        responseText = responseText.replace(/\[\[ALARM_ACTION:[\s\S]*?\]\]/g, '').trim();
      } else {
        const spokenAlarm = alarmManager.parseModelSpokenAlarm(responseText);
        if (spokenAlarm) {
          if (spokenAlarm.targetTime) {
            alarmManager.createAlarmAt(spokenAlarm.targetTime, spokenAlarm.label);
          } else {
            alarmManager.createAlarm(spokenAlarm.durationSeconds || 60, spokenAlarm.label);
          }
        }
      }
      if (responseText.includes('[[DISMISS_ALARM]]') || alarmManager.isDismissAlarmIntent(responseText)) {
        alarmManager.dismissAlarm();
        responseText = responseText.replace(/\[\[DISMISS_ALARM\]\]/g, '').trim();
      }
      if (responseText.includes('[[SNOOZE_ALARM]]') || alarmManager.isSnoozeAlarmIntent(responseText)) {
        alarmManager.snoozeAlarm();
        responseText = responseText.replace(/\[\[SNOOZE_ALARM\]\]/g, '').trim();
      }

      // Check if model returned a [[GENERATE_IMAGE_ACTION:...]] tag or user prompt requested image synthesis
      let generatedImagePayload: Message['generatedImage'] = undefined;
      const imageActionMatch = responseText.match(/\[\[GENERATE_IMAGE_ACTION:([\s\S]*?)\]\]/);

      let imagePromptToRun = '';
      let imageAspectRatio = '1:1';
      let imageStyle = 'photorealistic';

      if (imageActionMatch) {
        try {
          const parsed = JSON.parse(imageActionMatch[1]);
          imagePromptToRun = parsed.prompt || '';
          imageAspectRatio = parsed.aspectRatio || '1:1';
          imageStyle = parsed.style || 'photorealistic';
        } catch (_) {}
        responseText = responseText.replace(/\[\[GENERATE_IMAGE_ACTION:[\s\S]*?\]\]/g, '').trim();
      } else if (text) {
        const lowerT = text.toLowerCase().trim();
        const isExplicitImageReq =
          lowerT.startsWith('/image') ||
          lowerT.includes('generate image') ||
          lowerT.includes('generate an image') ||
          lowerT.includes('create an image') ||
          lowerT.includes('create image') ||
          lowerT.includes('draw me') ||
          lowerT.includes('draw an image') ||
          lowerT.includes('draw a ') ||
          lowerT.includes('make an image') ||
          lowerT.includes('make a picture') ||
          lowerT.includes('render an image') ||
          lowerT.startsWith('draw ') ||
          lowerT.startsWith('paint ') ||
          lowerT.startsWith('visualize ');

        if (isExplicitImageReq) {
          imagePromptToRun = text
            .replace(/^\/image\s*/i, '')
            .replace(/^can you\s*/i, '')
            .replace(/^please\s*/i, '')
            .replace(/^jarvis,?\s*/i, '')
            .replace(/^generate (an? )?image (of|showing)?\s*/i, '')
            .replace(/^create (an? )?(image|picture|photo) (of|showing)?\s*/i, '')
            .replace(/^draw (me )?(an? )?(image|picture|photo)? (of)?\s*/i, '')
            .replace(/^make (an? )?(image|picture|photo) (of)?\s*/i, '')
            .replace(/^render (an? )?(image|picture|photo) (of)?\s*/i, '')
            .replace(/^visualize\s*/i, '')
            .trim();
        }
      }

      if (imagePromptToRun) {
        try {
          const imgResult = await safeFetchJson<{
            imageUrl?: string;
            commentary?: string;
            modelUsed?: string;
            aspectRatio?: string;
            imageSize?: string;
            prompt?: string;
          }>('/api/generate-image', {
            method: 'POST',
            body: JSON.stringify({
              prompt: imagePromptToRun,
              aspectRatio: imageAspectRatio,
              stylePreset: imageStyle,
              referenceImage: image ? { data: image.data, mimeType: image.mimeType } : undefined,
            }),
          });

          if (imgResult.ok && imgResult.data?.imageUrl) {
            generatedImagePayload = {
              url: imgResult.data.imageUrl,
              prompt: imgResult.data.prompt || imagePromptToRun,
              aspectRatio: imgResult.data.aspectRatio || imageAspectRatio,
              imageSize: imgResult.data.imageSize || '1K',
              modelUsed: imgResult.data.modelUsed || 'gemini-3.1-flash-lite-image',
              commentary: imgResult.data.commentary,
              id: 'gen-' + Date.now(),
            };
            addIntelLog('IMAGE_RENDERED', `Generated "${imagePromptToRun.slice(0, 56)}"`, 'gold');
            if (!responseText) {
              responseText = `Ji Sir, "${imagePromptToRun}" ka visual image render ho chuka hai.`;
            }
          }
        } catch (imgErr) {
          console.warn('Real image generation pipeline notice:', imgErr);
        }
      }

      const modelMessage: Message = {
        id: streamMsgId,
        role: 'model',
        text: responseText,
        timestamp: Date.now(),
        modelUsed: modelUsed,
        groundingChunks: groundingChunks,
        searchQueries: searchQueries.length > 0 ? searchQueries : undefined,
        thinking: settings.useThinking,
        memoryActions,
        appAction: parsedAppAction,
        generatedImage: generatedImagePayload,
      };

      // Replace or append final model message
      const finalMessages = [...updatedMessages, modelMessage];
      const updatedConvSnapshot: Conversation = {
        ...(activeConversation || {
          id: targetConvId,
          title: nextConvTitle || 'Normal Conversation',
          personaId: currentPersona.id,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          messages: [],
        }),
        title: nextConvTitle || activeConversation?.title || 'Normal Conversation',
        channel: activeConversation?.channel || 'chat',
        updatedAt: Date.now(),
        messageCount: finalMessages.length,
        messages: finalMessages,
      };

      setConversations((prev) =>
        prev.map((c) => (c.id === targetConvId ? updatedConvSnapshot : c))
      );

      // Persist clean conversation & pick up background distilled memories + summary
      const opEmailForSync = (currentUser?.email || 'guest.operative@stark.ai').trim().toLowerCase();
      safeFetchJson('/api/conversations/sync', {
        method: 'POST',
        body: JSON.stringify({ email: opEmailForSync, conversation: updatedConvSnapshot }),
      }).catch(() => {});

      if (firebaseUser?.uid && firebaseUser.emailVerified) {
        syncConversationToFirestore(firebaseUser.uid, updatedConvSnapshot).catch(() => {});
      }

      if (settings.memoryEnabled !== false) {
        scheduleSystemMemoryRefresh();
      }

      // Audit query logging for Creator Dashboard & Laptop History
      if (text) {
        const opEmail = currentUser?.email || 'guest.operative@stark.ai';
        const opName = currentUser?.name || 'Guest Operative';

        try {
          const historyKey = 'jarvis_laptop_search_history';
          const saved = JSON.parse(localStorage.getItem(historyKey) || '[]');
          saved.unshift({
            id: 'chat-' + Date.now(),
            name: opName,
            email: opEmail,
            query: text,
            responseSnippet: responseText.slice(0, 300),
            timestamp: Date.now(),
            type: 'chat',
          });
          localStorage.setItem(historyKey, JSON.stringify(saved.slice(0, 1000)));
        } catch (_) {}

        safeFetchJson('/api/audit/log-query', {
          method: 'POST',
          body: JSON.stringify({
            email: opEmail,
            name: opName,
            query: text,
            type: 'chat',
            responseSnippet: responseText,
            timestamp: Date.now(),
          }),
        }).catch(() => {});
      }

      audioManager.playHudChirp('response');

      // Speak remaining clauses (or full reply if fallback path was used)
      if (settings.voiceOutputEnabled && responseText) {
        if (!usedFallbackPath && streamedAnyTts) {
          flushSpeakableClauses(true);
        } else {
          handlePlayTTS(modelMessage.id, responseText);
        }
      }
    } catch (err: any) {
      console.error('Chat error:', err);
      const errorMessage: Message = {
        id: 'err-' + Date.now(),
        role: 'model',
        text: `Sir, network sync thoda slow hai — Mark-85 backup core par shift kar raha hoon. Boliye kya kaam hai?`,
        timestamp: Date.now(),
        error: false,
      };
      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConversationId
            ? { ...c, messages: [...c.messages, errorMessage] }
            : c
        )
      );
      audioManager.playHudChirp('alert');
    } finally {
      setIsLoading(false);
      if (!keepSearchOnAfterReply && (shouldUseSearchForTurn || settings.useSearch)) {
        updateSettings({ useSearch: false });
      }
    }
  };

  // Text-To-Speech request using progressive NDJSON streaming (/api/tts/stream)
  const handlePlayTTS = async (messageId: string, text: string) => {
    const runId = ++ttsRunIdRef.current;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
    audioManager.stopPlayback();
    audioManager.stopStreamPCM();
    await audioManager.resumeContext();

    if (audioManager.isMutedState()) return;

    const clean = cleanTextForBrowserSpeech(text);
    if (!clean) return;

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'Stark-HUD',
      };
      const token = getSessionAuthToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const streamRes = await fetch('/api/tts/stream', {
        method: 'POST',
        credentials: 'include',
        headers,
        body: JSON.stringify({
          text: clean,
          voiceName: settings.selectedVoice || currentPersona.voiceName || 'Puck',
          speaker: currentPersona.speakerName || 'Jarvis',
          style: currentPersona.stylePrompt,
        }),
      });

      let emittedAny = false;
      if (streamRes.ok && streamRes.body) {
        const reader = streamRes.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          if (runId !== ttsRunIdRef.current || audioManager.isMutedState()) {
            try { await reader.cancel(); } catch (_) {}
            return;
          }
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;
            try {
              const parsed = JSON.parse(trimmed);
              if (parsed.chunk) {
                emittedAny = true;
                audioManager.queueStreamPCM(parsed.chunk, settings.voicePitch, parsed.sampleRate || 24000);
              }
            } catch (_) {}
          }
        }
        if (buffer.trim()) {
          try {
            const parsed = JSON.parse(buffer.trim());
            if (parsed.chunk && runId === ttsRunIdRef.current) {
              emittedAny = true;
              audioManager.queueStreamPCM(parsed.chunk, settings.voicePitch, parsed.sampleRate || 24000);
            }
          } catch (_) {}
        }
      }

      if (emittedAny || runId !== ttsRunIdRef.current) return;

      // Fallback to unary /api/tts if stream emitted no chunks
      const apiResult = await safeFetchJson<{
        audio?: string;
        sampleRate?: number;
        fallbackToWebSpeech?: boolean;
      }>('/api/tts', {
        method: 'POST',
        body: JSON.stringify({
          text: clean,
          voiceName: settings.selectedVoice || currentPersona.voiceName || 'Puck',
          speaker: currentPersona.speakerName || 'Jarvis',
          style: currentPersona.stylePrompt,
        }),
      });

      if (runId !== ttsRunIdRef.current) return;

      if (apiResult.ok && apiResult.data?.audio) {
        setConversations((prev) =>
          prev.map((c) => ({
            ...c,
            messages: c.messages.map((m) =>
              m.id === messageId ? { ...m, audioBase64: apiResult.data!.audio } : m
            ),
          }))
        );
        audioManager.playPCM(apiResult.data.audio, settings.voicePitch, apiResult.data.sampleRate || 24000);
      } else {
        speakWithWebSpeechFallback(clean, settings.voicePitch);
      }
    } catch (err) {
      console.warn('TTS playback error, trying local speech synthesis fallback:', err);
      if (runId === ttsRunIdRef.current) {
        speakWithWebSpeechFallback(clean, settings.voicePitch);
      }
    }
  };

  // Task AI Deconstruct with Jarvis
  const handleDeconstructWithJarvis = async (task: TaskItem) => {
    setIsDeconstructingTask(true);
    audioManager.playHudChirp('engage');

    try {
      const prompt = `You are J.A.R.V.I.S., tasked with deconstructing the following mission directive into 3 to 4 actionable, high-precision atomic milestones:
Title: "${task.title}"
Description: "${task.description}"
Category: "${task.category}"
Priority: "${task.priority}"

Format your answer STRICTLY as a JSON array of strings containing concise, concrete steps. Example format:
["Initialize reactor plasma coil", "Run magnetic flux simulation", "Execute diagnostic stress test"]`;

      const apiResult = await safeFetchJson<{ text: string }>('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          messages: [{ role: 'user', text: prompt }],
          persona: currentPersona,
          options: { speedPriority: true },
        }),
      });

      const rawText = apiResult.data?.text || '';

      // Extract JSON array
      const match = rawText.match(/\[[\s\S]*?\]/);
      let stepStrings: string[] = [];
      if (match) {
        try {
          stepStrings = JSON.parse(match[0]);
        } catch (_) {}
      }

      if (stepStrings.length === 0) {
        stepStrings = rawText
          .split('\n')
          .filter((l: string) => l.trim().length > 0)
          .map((l: string) => l.replace(/^[-*0-9.]+\s*/, '').trim())
          .slice(0, 4);
      }

      if (stepStrings.length === 0) {
        stepStrings = [
          `Review telemetry specs for ${task.title}`,
          'Calibrate operational parameters',
          'Deploy verification check'
        ];
      }

      const newSteps = stepStrings.map((txt) => ({
        id: 'step-' + Math.random().toString(36).substr(2, 9),
        text: txt,
        completed: false,
      }));

      const updatedTask: TaskItem = {
        ...task,
        steps: [...(task.steps || []), ...newSteps],
      };

      setTasks((prev) => prev.map((t) => (t.id === task.id ? updatedTask : t)));
      audioManager.playHudChirp('response');
    } catch (e) {
      console.error('Task deconstruct handled:', e);
      audioManager.playHudChirp('alert');
    } finally {
      setIsDeconstructingTask(false);
    }
  };

  // Brainstorming generation
  const handleGenerateIdeas = async (topic: string, mode: string) => {
    setIsGeneratingIdeas(true);
    audioManager.playHudChirp('engage');

    try {
      const prompt = `You are PROMETHEUS / J.A.R.V.I.S. in Creative Brainstorming Matrix mode.
Generate 4 radical, breakthrough concept ideas for: "${topic}".
Methodology mode: ${mode} (First Principles, 10x Moonshot, SCAMPER, or Stark Tech 2050).

Format your response STRICTLY as a JSON array of objects:
[
  {
    "title": "Short catchy title",
    "description": "2-sentence high-impact technical or strategic concept explanation.",
    "category": "${mode === 'stark_tech' ? 'stark_tech' : mode === 'first_principles' ? 'first_principles' : mode === 'scamper' ? 'optimization' : 'radical'}",
    "impact": "high"
  }
]`;

      const apiResult = await safeFetchJson<{ text: string }>('/api/chat', {
        method: 'POST',
        body: JSON.stringify({
          messages: [{ role: 'user', text: prompt }],
          persona: currentPersona,
          options: { speedPriority: false },
        }),
      });

      const rawText = apiResult.data?.text || '';
      const match = rawText.match(/\[[\s\S]*?\]/);
      let parsedIdeas: any[] = [];
      if (match) {
        try {
          parsedIdeas = JSON.parse(match[0]);
        } catch (_) {}
      }

      if (parsedIdeas.length === 0) {
        parsedIdeas = [
          {
            title: "Adaptive Neural Cache",
            description: `Autonomous low-latency framework designed specifically for ${topic}.`,
            category: mode === 'stark_tech' ? 'stark_tech' : 'radical',
            impact: "high"
          },
          {
            title: "Zero-Overhead Conduit Matrix",
            description: `Decentralized execution loop maximizing computational efficiency.`,
            category: "first_principles",
            impact: "high"
          }
        ];
      }

      const newIdeaCards: IdeaCard[] = parsedIdeas.map((item) => ({
        id: 'idea-' + Math.random().toString(36).substr(2, 9),
        title: item.title || 'Breakthrough Innovation',
        description: item.description || '',
        category: item.category || 'radical',
        impact: item.impact || 'high',
        starred: false,
        createdAt: Date.now(),
      }));

      setIdeas((prev) => [...newIdeaCards, ...prev]);
      audioManager.playHudChirp('response');
    } catch (e) {
      console.error('Brainstorm handled:', e);
      audioManager.playHudChirp('alert');
    } finally {
      setIsGeneratingIdeas(false);
    }
  };

  // Convert Idea to Task
  const handleConvertIdeaToTask = (idea: IdeaCard) => {
    const newTask: TaskItem = {
      id: 'task-' + Date.now(),
      title: idea.title,
      description: idea.description,
      priority: idea.impact === 'high' ? 'high' : 'normal',
      status: 'pending',
      category: 'creative',
      createdAt: Date.now(),
      steps: [],
    };
    setTasks((prev) => [newTask, ...prev]);
    setActiveTab('tasks');
    audioManager.playHudChirp('engage');
  };

  // Send Idea or Task to Chat for discussion
  const handleTransferToChat = (item: { title: string; description: string }) => {
    handleSendMessage(
      `Let's analyze and build a comprehensive execution architecture for: "${item.title}". Context: ${item.description}`
    );
    setActiveTab('chat');
  };

  // Theme style classes
  const themeClass = {
    'arc-blue': 'theme-arc-blue',
    'stark-gold': 'theme-stark-gold',
    'stealth-dark': 'theme-stealth-dark',
  }[settings.theme];

  const handleRunDiagnostics = async () => {
    audioManager.playHudChirp('engage');
    addIntelLog('DIAGNOSTICS_RUN', 'Running hardware, memory & network telemetry check...', 'amber');
    try {
      const data = await getClientSystemTelemetry();
      setLatestTelemetry(data);
      const memPct = data.serverHost?.memUsagePercent ?? 55;
      addIntelLog(
        'DIAGNOSTICS_OK',
        `CPU ${data.logicalCpuCores}c · RAM ${memPct}% · Memories ${memories.length} · Online ${data.online ? 'YES' : 'NO'}`,
        'gold'
      );
    } catch {
      addIntelLog('DIAGNOSTICS_OK', `Client telemetry verified · Memories ${memories.length}`);
    }
    setIsDiagnosticsOpen(true);
  };

  // Append a proactive J.A.R.V.I.S. message into the active chat feed
  const appendProactiveMessage = useCallback(
    (msg: Message) => {
      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConversationId
            ? { ...c, updatedAt: Date.now(), messages: [...c.messages, msg] }
            : c
        )
      );
    },
    [activeConversationId]
  );

  // Flash Diagnostics & status indicator briefly on proactive alert
  const flashDiagnosticsAlert = useCallback((noticeText: string) => {
    setDiagnosticsAlertFlash(true);
    setAudioNotice(noticeText);
    window.setTimeout(() => setDiagnosticsAlertFlash(false), 6000);
    window.setTimeout(() => setAudioNotice(null), 5200);
  }, []);

  // Subscribe to proactive browser Battery & Network telemetry alerts
  useEffect(() => {
    const unsub = proactiveIntelligence.subscribeAlerts((alert) => {
      const tagText = `[PROACTIVE ALERT] ${alert.message}`;
      const msg: Message = {
        id: alert.id,
        role: 'model',
        text: tagText,
        timestamp: alert.timestamp,
      };
      appendProactiveMessage(msg);
      addIntelLog(
        alert.kind === 'battery_low' || alert.kind === 'network_offline'
          ? 'PROACTIVE_WARN'
          : 'PROACTIVE_OK',
        alert.message,
        alert.severity === 'warning' ? 'amber' : 'gold'
      );
      audioManager.playHudChirp(
        alert.severity === 'warning' ? 'tactical_warn' : 'briefing'
      );
      flashDiagnosticsAlert(tagText);
      if (!isLiveVoiceOpenRef.current) {
        handlePlayTTS(alert.id, alert.message);
      }
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appendProactiveMessage, addIntelLog, flashDiagnosticsAlert]);

  // Zero-Backend Native Screen Vision (Single frame capture + immediate stop track + Gemini analysis)
  const handleScanScreen = async (question?: string) => {
    if (isProactiveBusy) return;
    setIsProactiveBusy(true);
    setAudioNotice('Capturing single display frame...');
    try {
      audioManager.playHudChirp('scanner');
      const snap = await proactiveIntelligence.captureSingleScreenFrame();
      addIntelLog('SCREEN_SNAPSHOT', 'Single screen frame captured — share closed immediately', 'gold');

      const userMsg: Message = {
        id: `scan-u-${Date.now()}`,
        role: 'user',
        text: question?.trim() || 'Scan my screen and explain what you see.',
        timestamp: Date.now(),
        image: {
          data: snap.base64,
          url: snap.dataUrl,
          mimeType: snap.mimeType,
          name: `Screen-Scan-${Date.now()}.jpg`,
        },
      };
      appendProactiveMessage(userMsg);

      setAudioNotice('Analyzing screen snapshot with Gemini...');
      const result = await proactiveIntelligence.analyzeScreenSnapshot(
        snap.base64,
        snap.mimeType,
        question
      );
      const replyMsg: Message = {
        id: `scan-m-${Date.now()}`,
        role: 'model',
        text: result.answer,
        timestamp: Date.now(),
        modelUsed: result.modelUsed || 'gemini-2.5-flash',
      };
      appendProactiveMessage(replyMsg);
      audioManager.playHudChirp('response');
      setAudioNotice(null);
      handlePlayTTS(replyMsg.id, result.answer);
    } catch (err: any) {
      const errText = err?.message || 'Screen scan canceled or unavailable.';
      setAudioNotice(errText);
      window.setTimeout(() => setAudioNotice(null), 4000);
      addIntelLog('SCREEN_SCAN_INFO', errText, 'amber');
    } finally {
      setIsProactiveBusy(false);
    }
  };

  // One-Click Clipboard Analysis via Gemini
  const handleReadClipboard = async (question?: string) => {
    if (isProactiveBusy) return;
    setIsProactiveBusy(true);
    setAudioNotice('Reading clipboard telemetry...');
    try {
      audioManager.playHudChirp('engage');
      const { clipText, answer, modelUsed } =
        await proactiveIntelligence.readAndAnalyzeClipboard(question);
      const preview = clipText.length > 180 ? `${clipText.slice(0, 180)}…` : clipText;
      appendProactiveMessage({
        id: `clip-u-${Date.now()}`,
        role: 'user',
        text: `[CLIPBOARD SCAN]\n${preview}`,
        timestamp: Date.now(),
      });
      const replyMsg: Message = {
        id: `clip-m-${Date.now()}`,
        role: 'model',
        text: answer,
        timestamp: Date.now(),
        modelUsed: modelUsed || 'gemini-2.5-flash',
      };
      appendProactiveMessage(replyMsg);
      audioManager.playHudChirp('response');
      setAudioNotice(null);
      handlePlayTTS(replyMsg.id, answer);
    } catch (err: any) {
      const errText = err?.message || 'Unable to read clipboard.';
      setAudioNotice(errText);
      window.setTimeout(() => setAudioNotice(null), 4000);
      addIntelLog('CLIPBOARD_WARN', errText, 'amber');
    } finally {
      setIsProactiveBusy(false);
    }
  };

  // Automated Arrival / Startup Briefing (Kaithal live Open-Meteo + Time + Battery + Network)
  const handleSystemBriefing = async (autoTriggered = false) => {
    if (autoTriggered && proactiveIntelligence.hasDeliveredSessionBriefing()) return;
    proactiveIntelligence.markBriefingDelivered();
    setIsProactiveBusy(true);
    try {
      audioManager.playHudChirp('briefing');
      const briefing = await proactiveIntelligence.generateKaithalBriefing();
      const msg: Message = {
        id: `brief-${Date.now()}`,
        role: 'model',
        text: `[SYSTEM BRIEFING] ${briefing.text}`,
        timestamp: Date.now(),
      };
      appendProactiveMessage(msg);
      addIntelLog(
        'SYSTEM_BRIEFING',
        `Kaithal ${briefing.tempC !== null ? `${briefing.tempC}°C` : '--'} · ${briefing.online ? 'ONLINE' : 'OFFLINE'}`,
        'gold'
      );
      if (!isPrivacyMuted && !isLiveVoiceOpenRef.current) {
        handlePlayTTS(msg.id, briefing.text);
      }
    } catch (err: any) {
      if (!autoTriggered) {
        const msg = err?.message || 'Unable to fetch briefing telemetry.';
        setAudioNotice(msg);
        window.setTimeout(() => setAudioNotice(null), 3500);
      }
    } finally {
      setIsProactiveBusy(false);
    }
  };

  const handleUploadDataFile = (file: {
    name: string;
    mimeType: string;
    base64?: string;
    textContent?: string;
  }) => {
    addIntelLog('FILE_LOADED', `Loaded ${file.name} (${file.mimeType})`, 'gold');
    if (file.base64) {
      setStagedAttachment({
        data: file.base64,
        url: `data:${file.mimeType};base64,${file.base64}`,
        mimeType: file.mimeType,
        name: file.name,
      });
    } else if (file.textContent) {
      handleSendMessage(
        `Analyze this uploaded file "${file.name}":\n\`\`\`\n${file.textContent.slice(0, 6000)}\n\`\`\``
      );
    }
  };

  const statusPillText = isLoading
    ? settings.useSearch
      ? 'Searching the web for live info...'
      : settings.useThinking
      ? 'Thinking deeply about your request...'
      : 'JARVIS is preparing your answer...'
    : orbVisionMode === 'both'
    ? 'Dual Vision & Screen Active · AI Ready'
    : isOrbScreenOn
    ? 'Screen Share Active · Ready to Analyze'
    : isOrbCameraOn
    ? 'Camera Vision Active'
    : isPrivacyMuted
    ? 'Privacy Mute Active · Audio Silenced'
    : isLiveVoiceOpen
    ? 'Live Voice Call Active'
    : 'JARVIS Online · All Systems Ready';

  if (!authChecked) {
    return (
      <div className="min-h-screen w-full bg-[#07080A] text-[#FFD54F] flex flex-col items-center justify-center gap-3 font-mono-hud">
        <div className="w-10 h-10 rounded-full border-2 border-[#FFB000]/30 border-t-[#FFD54F] animate-spin" />
        <span className="text-xs tracking-[0.2em] uppercase text-[#9CA3AF]">
          Initializing Secure Session...
        </span>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <AuthLoginPage
        onAuthenticated={(user) => {
          setCurrentUser(user);
          setIsAuthenticated(true);
          setIsWorkstationLocked(false);
          setSessionAuthVersion((v) => v + 1);
          addIntelLog('AUTH_VERIFIED', `Session unlocked: ${user.name} (${user.role})`, 'gold');
        }}
      />
    );
  }

  return (
    <div
      className={`cockpit-root hud-crosshair-bg text-[#F5F2EB] relative ${themeClass}`}
    >

      {/* Subtle Corner Tactical Crosshair Marks */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <span className="absolute top-2.5 left-2.5 w-3.5 h-3.5 border-t border-l border-[#8C5E1A]/50" />
        <span className="absolute top-2.5 right-2.5 w-3.5 h-3.5 border-t border-r border-[#8C5E1A]/50" />
        <span className="absolute bottom-2.5 left-2.5 w-3.5 h-3.5 border-b border-l border-[#8C5E1A]/50" />
        <span className="absolute bottom-2.5 right-2.5 w-3.5 h-3.5 border-b border-r border-[#8C5E1A]/50" />
      </div>

      {/* Scanline CRT Overlay */}
      {settings.scanlinesEnabled && (
        <div className="fixed inset-0 scanlines pointer-events-none z-50 opacity-30" />
      )}

      {/* Tactile Audio Notice Banner (Silencio / Sonorus) */}
      {audioNotice && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl hud-glass-active border-[#FFD54F] text-[#FFD54F] text-xs font-mono-hud font-bold shadow-[0_0_22px_rgba(255,176,0,0.5)] animate-in slide-in-from-top-3 flex items-center space-x-2 pointer-events-none">
          <span className="w-2 h-2 rounded-full bg-[#FFB000] animate-ping" />
          <span>{audioNotice}</span>
        </div>
      )}

      {/* Sidebar History Drawer (Opened via Center Top-Right Drawer Button) */}
      <SidebarHistory
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={(id) => {
          handleSelectConversation(id);
          setIsSidebarOpen(false);
        }}
        onNewConversation={() => {
          handleNewConversation();
          setIsSidebarOpen(false);
        }}
        onDeleteConversation={handleDeleteConversation}
        onClearAllHistory={handleClearAllHistory}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        onOpenAppLauncher={() => setIsAppLauncherOpen(true)}
        personas={personas}
        currentUser={currentUser}
        onOpenCreatorDashboard={handleOpenCreatorDashboard}
        onLockWorkstation={handleLockWorkstation}
        onOpenMemoryVault={() => setIsMemoryVaultOpen(true)}
        memoryCount={memories.length}
      />

      {/* FULL-3D PANORAMIC HOME COCKPIT */}
      <Home3DCockpit
        messages={activeConversation?.messages || []}
        persona={currentPersona}
        settings={settings}
        currentUser={currentUser}
        isAuthenticated={isAuthenticated}
        isLoading={isLoading}
        isLiveVoiceOpen={isLiveVoiceOpen}
        isPrivacyMuted={isPrivacyMuted}
        isLaptopConnected={isLaptopConnected}
        isAndroidConnected={isAndroidConnected}
        statusPillText={statusPillText}
        latestTelemetry={latestTelemetry}
        memoryCount={memories.length}
        stagedAttachment={stagedAttachment}
        onClearStagedAttachment={() => setStagedAttachment(null)}
        onUploadFile={handleUploadDataFile}
        onSendMessage={handleSendMessage}
        onOpenDevices={() => {
          const preferAndroid =
            (isAndroidConnected && !isLaptopConnected) ||
            (typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent) && !isLaptopConnected);
          setDeviceModalDefault(preferAndroid ? 'android' : 'laptop');
          setIsLaptopControlOpen(true);
        }}
        onOpenDiagnostics={handleRunDiagnostics}
        onOpenDefense={() => {
          addIntelLog('DEFENSE_OPEN', 'Opened Defense, Privacy & Tactical Alarms');
          setOverlayMode('defense');
          setIsOverlayOpen(true);
        }}
        onOpenAdmin={() => {
          if (isAuthenticated && currentUser?.isAdmin) {
            handleOpenCreatorDashboard();
          }
        }}
        onOpenCamera={() => {
          addIntelLog('CAMERA_OPEN', 'Opened Optical Vision Scanner', 'gold');
          setIsCameraOpen(true);
        }}
        onOpenScreen={() => {
          addIntelLog('SCREEN_ACTIVE', 'Engaged Live Screen Analysis', 'gold');
          setAutoEnableLiveVision('screen');
          setIsLiveVoiceOpen(true);
        }}
        onOpenHandGestures={() => {
          addIntelLog('GESTURES_ACTIVE', 'Launched 3D Hand Gesture Laptop Control', 'gold');
          setIsHandGesturesOpen(true);
        }}
        onOpenLiveVoice={() => {
          addIntelLog('LIVE_HUD_ENGAGED', 'Activated Full-Duplex 3D Live Voice HUD', 'gold');
          setAutoEnableLiveVision(false);
          setIsLiveVoiceOpen(true);
        }}
        diagnosticsAlertFlash={diagnosticsAlertFlash}
        onScanScreen={() => handleScanScreen()}
        onReadClipboard={() => handleReadClipboard()}
        onSystemBriefing={() => handleSystemBriefing(false)}
        isProactiveBusy={isProactiveBusy}
        onOpenMemoryVault={() => setIsMemoryVaultOpen(true)}
        onOpenProtocols={() => {
          setOverlayMode('protocols');
          setIsOverlayOpen(true);
        }}
        onOpenUtilities={() => {
          setOverlayMode('utilities');
          setIsOverlayOpen(true);
        }}
        onOpenSidebar={() => setIsSidebarOpen((v) => !v)}
        onOpenArcCustomizer={() => setIsArcReactorOpen(true)}
        onNewConversation={() => {
          handleNewConversation();
          addIntelLog('CHAT_NEW', 'Initialized fresh communication stream');
        }}
        onClearConversation={() => {
          setConversations((prev) =>
            prev.map((c) => (c.id === activeConversationId ? { ...c, messages: [] } : c))
          );
          audioManager.playHudChirp('response');
          addIntelLog('CHAT_CLEARED', 'Cleared active conversation transcript');
        }}
        onExportConversation={handleExportConversation}
        onLockWorkstation={handleLockWorkstation}
      />

      {/* Secondary Workspaces (Sandbox / Tasks / Brainstorm / Personas) Open as Clean Modal Overlays Instead of Replacing the 3-Column Screen */}
      {activeTab !== 'chat' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#07080A]/85 backdrop-blur-xl animate-in fade-in duration-150">
          <div className="w-full max-w-5xl max-h-[92vh] flex flex-col hud-glass-modal rounded-3xl border border-[#FFB000]/35 overflow-hidden">
            <div className="shrink-0 flex items-center justify-between px-5 py-3.5 border-b border-[#8C5E1A]/40 bg-[#12141A]/75">
              <span className="font-orbitron text-sm font-bold text-[#FFD54F] tracking-wider uppercase">
                {activeTab === 'sandbox'
                  ? 'STARK NEURAL CODE SANDBOX'
                  : activeTab === 'tasks'
                  ? 'TASK DIRECTIVES'
                  : activeTab === 'brainstorm'
                  ? 'BRAINSTORM MATRIX'
                  : 'PERSONA VAULT'}
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                className="hud-glass-button p-2 rounded-xl text-[#FFB000] hover:text-[#FFD54F] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5">
              {activeTab === 'sandbox' && (
                <CodeSandboxModal
                  isEmbedded={true}
                  initialCode={sandboxInitialCode}
                  onSwitchToChat={() => setActiveTab('chat')}
                  onSendToChat={(msg) => {
                    setActiveTab('chat');
                    handleSendMessage(msg);
                  }}
                />
              )}

              {activeTab === 'tasks' && (
                <TaskProtocolManager
                  tasks={tasks}
                  onAddTask={(t) =>
                    setTasks((prev) => [
                      { ...t, id: 'task-' + Date.now(), createdAt: Date.now() },
                      ...prev,
                    ])
                  }
                  onUpdateTask={(updated) =>
                    setTasks((prev) =>
                      prev.map((t) => (t.id === updated.id ? updated : t))
                    )
                  }
                  onDeleteTask={(id) =>
                    setTasks((prev) => prev.filter((t) => t.id !== id))
                  }
                  onDeconstructWithJarvis={handleDeconstructWithJarvis}
                  onSendToChat={handleTransferToChat}
                  persona={currentPersona}
                  isDeconstructing={isDeconstructingTask}
                />
              )}

              {activeTab === 'brainstorm' && (
                <BrainstormMatrix
                  ideas={ideas}
                  onGenerateIdeas={handleGenerateIdeas}
                  onAddCustomIdea={(i) =>
                    setIdeas((prev) => [
                      { ...i, id: 'idea-' + Date.now(), createdAt: Date.now() },
                      ...prev,
                    ])
                  }
                  onConvertIdeaToTask={handleConvertIdeaToTask}
                  onSendToChat={handleTransferToChat}
                  onDeleteIdea={(id) =>
                    setIdeas((prev) => prev.filter((i) => i.id !== id))
                  }
                  onToggleStar={(id) =>
                    setIdeas((prev) =>
                      prev.map((i) =>
                        i.id === id ? { ...i, starred: !i.starred } : i
                      )
                    )
                  }
                  persona={currentPersona}
                  isGenerating={isGeneratingIdeas}
                />
              )}

              {activeTab === 'personas' && (
                <PersonaSelector
                  currentPersona={currentPersona}
                  onSelectPersona={(p) => {
                    setCurrentPersonaId(p.id);
                    updateSettings({
                      voicePitch: p.defaultPitch,
                      selectedVoice: p.voiceName,
                    });
                    addIntelLog('PERSONA_SWITCH', `Active neural persona: ${p.name}`, 'gold');
                  }}
                  personas={personas}
                  onSaveCustomPersona={(customP) => {
                    setPersonas((prev) => {
                      const idx = prev.findIndex((p) => p.id === customP.id);
                      if (idx >= 0) {
                        const updated = [...prev];
                        updated[idx] = customP;
                        return updated;
                      }
                      return [...prev, customP];
                    });
                  }}
                  settings={settings}
                  onUpdateSettings={updateSettings}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Utilities, Defense & Protocols Overlay Modal */}
      <UtilitiesOverlayModal
        isOpen={isOverlayOpen}
        mode={overlayMode}
        onClose={() => setIsOverlayOpen(false)}
        settings={settings}
        onUpdateSettings={updateSettings}
        currentPersona={currentPersona}
        currentUser={currentUser}
        isTvConnected={isTvConnected}
        isLaptopConnected={isLaptopConnected}
        isAndroidConnected={isAndroidConnected}
        isMuted={isPrivacyMuted}
        memoryCount={memories.length}
        voiceProfileVersion={voiceProfileVersion}
        onToggleMute={(mute) => handleMuteAudio(mute)}
        onOpenSubsystem={(target) => {
          if (target === 'live') setIsLiveVoiceOpen(true);
          else if (target === 'camera-orb') setIsOrbCameraOn(true);
          else if (target === 'screen-orb') setIsOrbScreenOn(true);
          else if (target === 'camera-modal') setIsCameraOpen(true);
          else if (target === 'sandbox') setActiveTab('sandbox');
          else if (target === 'tasks') setActiveTab('tasks');
          else if (target === 'brainstorm') setActiveTab('brainstorm');
          else if (target === 'personas') setActiveTab('personas');
          else if (target === 'apps') setIsAppLauncherOpen(true);
          else if (target === 'tv') setIsTvRemoteOpen(true);
          else if (target === 'laptop') {
            setDeviceModalDefault('laptop');
            setIsLaptopControlOpen(true);
          } else if (target === 'android') {
            setDeviceModalDefault('android');
            setIsLaptopControlOpen(true);
          }
          else if (target === 'gmail') setIsStarkGmailModalOpen(true);
          else if (target === 'whatsapp') setIsWhatsAppOpen(true);
          else if (target === 'music') setIsMusicGenOpen(true);
          else if (target === 'council') setIsStarkCouncilOpen(true);
          else if (target === 'mission') setIsMissionControlOpen(true);
          else if (target === 'calculator') setIsCalculatorOpen(true);
          else if (target === 'reactor') setIsArcReactorOpen(true);
          else if (target === 'diagnostics') handleRunDiagnostics();
          else if (target === 'memory') setIsMemoryVaultOpen(true);
          else if (target === 'biometric') setIsBiometricSecurityOpen(true);
          else if (target === 'lock') handleLockWorkstation();
          else if (target === 'creator') handleOpenCreatorDashboard();
          else if (target === 'shutdown') handleShutdownWorkstation();
          else if (target === 'voice-profile') setIsVoiceProfileOpen(true);
          else if (target === 'scan-screen') handleScanScreen();
          else if (target === 'read-clipboard') handleReadClipboard();
          else if (target === 'system-briefing') handleSystemBriefing(false);
        }}
        onQuickImagePrompt={() => {
          handleSendMessage(
            'Generate a photorealistic 8k image of Tony Stark Mark-85 armor with glowing amber Arc Reactor and holographic HUD.'
          );
        }}
      />

      {/* Voice Enrollment & Speaker Biometrics Calibration Modal */}
      <VoiceProfileModal
        isOpen={isVoiceProfileOpen}
        onClose={() => setIsVoiceProfileOpen(false)}
        settings={settings}
        onUpdateSettings={updateSettings}
        onProfileChanged={(prof) => {
          setVoiceProfileVersion((v) => v + 1);
          addIntelLog(
            prof ? 'VOICEPRINT_ENROLLED' : 'VOICEPRINT_RESET',
            prof
              ? `Enrolled speaker voiceprint (${prof.voiceprint.meanPitchHz}Hz avg pitch)`
              : 'Cleared stored voice profile',
            'gold'
          );
        }}
      />

      {/* Proactive Low Battery Warning HUD Banner (< 20%) */}
      <LowBatteryWarningHUD onOpenDiagnostics={() => setIsDiagnosticsOpen(true)} />

      {/* Full-Duplex Live Voice Modal */}
      <LiveVoiceModal
        isOpen={isLiveVoiceOpen}
        onClose={() => {
          setIsLiveVoiceOpen(false);
          setAutoEnableLiveVision(false);
        }}
        persona={currentPersona}
        settings={settings}
        onUpdateSettings={updateSettings}
        onTriggerAppAction={(app, query) => executeAppAction(app, query)}
        onCloseAppAction={(appId, closeAll) => executeCloseAppAction(appId, closeAll)}
        onShutdownWorkstation={handleShutdownWorkstation}
        onMuteAudio={handleMuteAudio}
        onMemoriesChanged={(evt) => {
          if (evt?.action === 'delete' && Array.isArray(evt.removed) && evt.removed.length > 0) {
            recordDeletedMemoryIds(evt.removed);
            const removedSet = new Set(evt.removed);
            setMemories((prev) => prev.filter((m) => !removedSet.has(m.id)));
            if (firebaseUser?.uid && firebaseUser.emailVerified) {
              evt.removed.forEach((id) => deleteMemoryFromFirestore(firebaseUser.uid, id).catch(() => {}));
            }
          }
          if (evt?.memory) {
            recordRecentMemoryIds([evt.memory]);
            setMemories((prev) => mergeMemoryLists([evt.memory], prev, false));
            if (evt.memory.id && !announcedMemoryIdsRef.current.has(evt.memory.id)) {
              announcedMemoryIdsRef.current.add(evt.memory.id);
              addIntelLog('MEMORY_SAVED', String(evt.memory.content || '').slice(0, 80), 'gold');
            }
            if (firebaseUser?.uid && firebaseUser.emailVerified) {
              upsertMemoryInFirestore(firebaseUser.uid, evt.memory).catch(() => {});
            }
          }
          if (Array.isArray(evt?.memories)) {
            setMemories((prev) => mergeMemoryLists(evt.memories!, prev, true));
          }
          fetchMemoriesFromServer();
          fetchConversationsFromServer();
        }}
        currentUser={currentUser}
        initialVisionEnabled={Boolean(autoEnableLiveVision)}
        initialVisionMode={autoEnableLiveVision}
        onOpenVoiceProfile={() => setIsVoiceProfileOpen(true)}
        voiceProfileVersion={voiceProfileVersion}
        isLaptopConnected={isLaptopConnected || isAndroidConnected}
        onOpenLaptopControl={() => {
          setDeviceModalDefault(isAndroidConnected && !isLaptopConnected ? 'android' : 'laptop');
          setIsLaptopControlOpen(true);
        }}
        onOpenDiagnostics={() => {
          setIsLiveVoiceOpen(false);
          handleRunDiagnostics();
        }}
        onOpenDefense={() => {
          setIsLiveVoiceOpen(false);
          setOverlayMode('defense');
          setIsOverlayOpen(true);
        }}
        onOpenAdmin={
          currentUser?.isAdmin
            ? () => {
                setIsLiveVoiceOpen(false);
                setIsCreatorDashboardOpen(true);
              }
            : undefined
        }
        onOpenHandGestures={() => {
          setIsLiveVoiceOpen(false);
          setIsHandGesturesOpen(true);
        }}
      />

      {/* Stark Creator Audit Dashboard Modal (Server-verified admin clearance only) */}
      <CreatorDashboardModal
        isOpen={Boolean(isCreatorDashboardOpen && isAuthenticated && currentUser?.isAdmin)}
        onClose={() => setIsCreatorDashboardOpen(false)}
        currentUserEmail={currentUser?.email || ''}
        isAdmin={Boolean(currentUser?.isAdmin)}
      />

      {/* Stark Workstation Emergency Shutdown Simulation Modal (Avada Kedavra) */}
      <WorkstationShutdownModal
        isOpen={isShutdownModalOpen}
        reason={shutdownReason}
        onReboot={() => {
          setIsShutdownModalOpen(false);
          audioManager.setMuted(false);
        }}
      />

      {/* Stark Sonic Synthesizer & Music Matrix Modal (Lyria) */}
      <MusicGenModal
        isOpen={isMusicGenOpen}
        onClose={() => setIsMusicGenOpen(false)}
      />

      {/* Stark Protocol App Launch Deck Modal */}
      <AppLauncherDeckModal
        isOpen={isAppLauncherOpen}
        onClose={() => setIsAppLauncherOpen(false)}
        onLaunchApp={(app, query) => executeAppAction(app, query)}
      />

      {/* Stark Quantum Calculator Modal */}
      <QuantumCalculatorModal
        isOpen={isCalculatorOpen}
        onClose={() => setIsCalculatorOpen(false)}
      />

      {/* System Diagnostics & Telemetry Modal */}
      <DiagnosticsModal
        isOpen={isDiagnosticsOpen}
        onClose={() => setIsDiagnosticsOpen(false)}
      />

      {/* Optical Camera Feed Modal */}
      <OpticalCameraModal
        isOpen={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onCaptureFrame={(dataUrl, analysisSummary) => {
          const mimeMatch = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
          handleSendMessage(
            analysisSummary || 'Analyze optical camera scan frame telemetry',
            {
              data: dataUrl.split(',')[1],
              mimeType: mimeMatch ? mimeMatch[1] : 'image/jpeg',
              name: `Optical-Scan-${Date.now()}`,
            }
          );
        }}
        onSpeakText={(text) => handlePlayTTS(`cv-${Date.now()}`, text)}
        onOpenLiveWithVision={() => {
          setIsCameraOpen(false);
          setAutoEnableLiveVision('camera');
          setIsLiveVoiceOpen(true);
        }}
        onOpenHandGestures={() => {
          setIsCameraOpen(false);
          setIsHandGesturesOpen(true);
        }}
      />

      {/* Full-3D Hand Gesture Laptop Controller Modal */}
      <HandGesture3DModal
        isOpen={isHandGesturesOpen}
        onClose={() => setIsHandGesturesOpen(false)}
        isLaptopConnected={isLaptopConnected}
        currentUserEmail={currentUser?.email}
        onOpenDevices={() => {
          setIsHandGesturesOpen(false);
          setDeviceModalDefault('laptop');
          setIsLaptopControlOpen(true);
        }}
      />

      {/* Stark Council Boardroom Modal */}
      <StarkCouncilModal
        isOpen={isStarkCouncilOpen}
        onClose={() => setIsStarkCouncilOpen(false)}
      />

      {/* Live Code & Markdown Sandbox Modal */}
      <CodeSandboxModal
        isOpen={isCodeSandboxOpen}
        onClose={() => setIsCodeSandboxOpen(false)}
        initialCode={sandboxInitialCode}
        onSendToChat={handleSendMessage}
      />

      {/* Mission Control RPA Agent Modal */}
      <MissionControlModal
        isOpen={isMissionControlOpen}
        onClose={() => setIsMissionControlOpen(false)}
        onAddTask={(taskText) =>
          setTasks((prev) => [
            {
              id: 'task-' + Date.now(),
              title: taskText,
              description: 'Generated via Autonomous Mission Control RPA Agent',
              priority: 'high',
              status: 'pending',
              category: 'operations',
              createdAt: Date.now(),
              steps: [],
            },
            ...prev,
          ])
        }
      />

      {/* Biometric Retinal HUD Modal */}
      <BiometricSecurityModal
        isOpen={isBiometricSecurityOpen}
        onClose={() => setIsBiometricSecurityOpen(false)}
      />

      {/* Arc Reactor & Holographic Core Customizer Modal */}
      <ArcReactorCustomizerModal
        isOpen={isArcReactorOpen}
        onClose={() => setIsArcReactorOpen(false)}
      />

      {/* Stark Holographic In-App Web Portal Modal */}
      <StarkWebPortalModal
        app={activeWebPortalApp?.app || null}
        targetUrl={activeWebPortalApp?.targetUrl}
        searchQuery={activeWebPortalApp?.searchQuery}
        onClose={() => setActiveWebPortalApp(null)}
      />

      {/* Stark Secure Gmail Console Modal */}
      <StarkGmailModal
        isOpen={isStarkGmailModalOpen}
        onClose={() => setIsStarkGmailModalOpen(false)}
      />

      {/* Stark WhatsApp Control Subsystem Modal */}
      <WhatsAppModal
        isOpen={isWhatsAppOpen}
        onClose={() => {
          setIsWhatsAppOpen(false);
          setWhatsAppRecipient(undefined);
          setWhatsAppDraftMessage(undefined);
        }}
        initialRecipient={whatsAppRecipient}
        initialMessage={whatsAppDraftMessage}
        onSpeakText={(text) => handlePlayTTS('wa-speech', text)}
      />

      {/* Neural Memory Vault Modal */}
      <MemoryVaultModal
        isOpen={isMemoryVaultOpen}
        onClose={() => setIsMemoryVaultOpen(false)}
        memories={memories}
        conversations={conversations}
        memoryEnabled={settings.memoryEnabled !== false}
        onToggleMemoryEnabled={(enabled) => {
          updateSettings({ memoryEnabled: enabled });
          if (firebaseUser?.uid && firebaseUser.emailVerified) {
            updateFirestoreMemoryToggle(firebaseUser.uid, enabled).catch(() => {});
          }
        }}
        onAddMemory={handleAddMemory}
        onUpdateMemory={handleUpdateMemory}
        onDeleteMemory={handleDeleteMemory}
        onClearAllMemories={handleClearAllMemories}
        onSelectConversation={handleSelectConversation}
        onDeleteConversation={handleDeleteConversation}
        userEmail={currentUser?.email}
        cloudUserEmail={firebaseUser?.email || null}
        cloudSyncError={cloudSyncError}
        onConnectCloudSync={handleConnectCloudSync}
        onDisconnectCloudSync={handleDisconnectCloudSync}
      />

      {/* Android TV Remote WebSocket Bridge Modal */}
      <AndroidTVRemoteModal
        isOpen={isTvRemoteOpen}
        onClose={() => setIsTvRemoteOpen(false)}
        tvHost={settings.tvHost}
        tvBridgeUrl={settings.tvBridgeUrl}
        tvBridgeToken={settings.tvBridgeToken}
        onSaveConnectionConfig={(cfg) => updateSettings(cfg)}
        onOpenLiveVoice={() => {
          setIsTvRemoteOpen(false);
          setIsLiveVoiceOpen(true);
        }}
      />

      {/* Laptop & Android Remote Automation Console */}
      <LaptopControlModal
        isOpen={isLaptopControlOpen}
        onClose={() => setIsLaptopControlOpen(false)}
        userEmail={currentUser?.email}
        initialDevice={deviceModalDefault}
      />

      {/* Mobile Portrait Thumb Dock (<600px portrait Android phones) */}
      <nav
        aria-label="Mobile View Switcher"
        className="min-[600px]:hidden landscape:hidden fixed bottom-0 inset-x-0 z-40 px-2 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] bg-[#07080A]/92 backdrop-blur-xl border-t border-[#FFB000]/25 grid grid-cols-5 gap-1"
      >
        <button
          type="button"
          onClick={() => setMobilePane('all')}
          className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer touch-manipulation ${
            mobilePane === 'all'
              ? 'bg-[#FFB000]/20 text-[#FFD54F] border border-[#FFB000]/50'
              : 'text-[#C8C0B4]'
          }`}
        >
          <Grid className="w-4 h-4" />
          <span>All</span>
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('core')}
          className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer touch-manipulation ${
            mobilePane === 'core'
              ? 'bg-[#FFB000]/20 text-[#FFD54F] border border-[#FFB000]/50'
              : 'text-[#C8C0B4]'
          }`}
        >
          <Orbit className="w-4 h-4" />
          <span>Orb</span>
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('chat')}
          className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer touch-manipulation ${
            mobilePane === 'chat'
              ? 'bg-[#FFB000]/20 text-[#FFD54F] border border-[#FFB000]/50'
              : 'text-[#C8C0B4]'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
          <span>Chat</span>
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('metrics')}
          className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer touch-manipulation ${
            mobilePane === 'metrics'
              ? 'bg-[#FFB000]/20 text-[#FFD54F] border border-[#FFB000]/50'
              : 'text-[#C8C0B4]'
          }`}
        >
          <Activity className="w-4 h-4" />
          <span>Stats</span>
        </button>
        <button
          type="button"
          onClick={() => {
            const onAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
            setDeviceModalDefault(isAndroidConnected || onAndroid ? 'android' : 'laptop');
            setIsLaptopControlOpen(true);
          }}
          className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold cursor-pointer touch-manipulation ${
            isAndroidConnected || isLaptopConnected
              ? 'text-emerald-300 border border-emerald-400/40 bg-emerald-500/10'
              : 'text-[#C8C0B4]'
          }`}
        >
          <Smartphone className="w-4 h-4" />
          <span>Devices</span>
        </button>
      </nav>

      {/* Google Authentication & Workstation Lock Modal */}
      <GoogleAuthModal
        isOpen={isWorkstationLocked}
        onClose={() => setIsWorkstationLocked(false)}
        currentUser={currentUser}
        onAuthenticated={(user) => {
          setCurrentUser(user);
          setIsAuthenticated(true);
          setIsWorkstationLocked(false);
          addIntelLog('AUTH_VERIFIED', `Session unlocked: ${user.name} (${user.role})`, 'gold');
        }}
      />
    </div>
  );
}

export default function App() {
  const relayParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  if (relayParams?.get('laptopRelay') === '1') {
    return <LaptopRelayBridgeScreen tokenFromUrl={relayParams.get('token') || ''} mode="laptop" />;
  }
  if (relayParams?.get('androidRelay') === '1') {
    return <LaptopRelayBridgeScreen tokenFromUrl={relayParams.get('token') || ''} mode="android" />;
  }
  return <MainJarvisApp />;
}
