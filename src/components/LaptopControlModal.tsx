import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Laptop,
  Play,
  MousePointer2,
  Keyboard,
  Camera,
  Sparkles,
  Copy,
  Check,
  Download,
  RefreshCw,
  Volume2,
  VolumeX,
  Volume1,
  PlayCircle,
  ArrowUp,
  ArrowDown,
  Terminal,
  ShieldCheck,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  ExternalLink,
  Link2,
  Mic,
  MicOff,
  FileText,
  Radio,
  Smartphone,
} from 'lucide-react';
import {
  laptopBridgeClient,
  LaptopBridgeSnapshot,
  getLaptopWsBaseUrl,
  getLocalWindowBridgeUrl,
} from '../utils/laptopBridge';
import { androidBridgeClient } from '../utils/androidBridge';
import { AndroidControlView } from './AndroidControlView';
import { audioManager } from '../utils/audio';

interface LaptopControlModalProps {
  isOpen: boolean;
  onClose: () => void;
  userEmail?: string;
  initialDevice?: 'laptop' | 'android';
}

export const LaptopControlModal: React.FC<LaptopControlModalProps> = ({
  isOpen,
  onClose,
  userEmail,
  initialDevice = 'laptop',
}) => {
  const [deviceMode, setDeviceMode] = useState<'laptop' | 'android'>(initialDevice);
  const [androidTab, setAndroidTab] = useState<'control' | 'setup'>('control');
  const [isAndroidConnected, setIsAndroidConnected] = useState(false);
  const [snapshot, setSnapshot] = useState<LaptopBridgeSnapshot>(() =>
    laptopBridgeClient.getSnapshot()
  );
  const [activeTab, setActiveTab] = useState<'control' | 'setup'>('control');
  const [pairingToken, setPairingToken] = useState<string>('');
  const [showToken, setShowToken] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [ytQuery, setYtQuery] = useState('');
  const [taskGoal, setTaskGoal] = useState('');
  const [screenCmd, setScreenCmd] = useState('');
  const [typeInput, setTypeInput] = useState('');
  const [anyAppInput, setAnyAppInput] = useState('');
  const [liveWatch, setLiveWatch] = useState(true);
  const [isListeningMic, setIsListeningMic] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [cursorTargetMarker, setCursorTargetMarker] = useState<{ xPct: number; yPct: number } | null>(null);

  const busyRef = useRef(false);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    busyRef.current = Boolean(busyLabel);
  }, [busyLabel]);

  useEffect(() => {
    const unsubLaptop = laptopBridgeClient.subscribe(setSnapshot);
    const unsubAndroid = androidBridgeClient.subscribe((snap) => {
      setIsAndroidConnected(Boolean(snap.info.connected && snap.info.adbConnected !== false));
    });
    return () => {
      unsubLaptop();
      unsubAndroid();
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      setDeviceMode(initialDevice);
    }
  }, [isOpen, initialDevice]);

  useEffect(() => {
    if (!isOpen) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {}
      }
      setIsListeningMic(false);
      return;
    }
    laptopBridgeClient.connect(userEmail);
    laptopBridgeClient.refreshStatus(userEmail);
    laptopBridgeClient.getPairingToken(userEmail).then((res) => {
      if (res.ok && res.data?.token) {
        setPairingToken(res.data.token);
      }
    });
  }, [isOpen, userEmail]);

  const isConnected = snapshot.info.connected;

  // Lightweight sequential Live Screen streaming loop (pauses cleanly while commands execute)
  useEffect(() => {
    if (!isOpen || !isConnected || !liveWatch || activeTab !== 'control') return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      if (cancelled) return;
      if (!busyRef.current) {
        await laptopBridgeClient.captureScreenFast(true, userEmail).catch(() => {});
      }
      if (!cancelled) {
        const intervalMs = laptopBridgeClient.hasDirectLocalLink() ? 350 : 1500;
        timer = setTimeout(tick, intervalMs);
      }
    };

    tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [isOpen, isConnected, liveWatch, activeTab, userEmail]);

  if (!isOpen) return null;

  const wsBaseUrl = getLaptopWsBaseUrl();
  const relayBridgeUrl = pairingToken
    ? `/?laptopRelay=1&token=${encodeURIComponent(pairingToken)}`
    : '/?laptopRelay=1';
  const localWindowBridgeUrl = pairingToken ? getLocalWindowBridgeUrl(pairingToken) : '';
  const maskedToken = pairingToken
    ? `${pairingToken.slice(0, 6)}••••••••••••••••${pairingToken.slice(-4)}`
    : 'Loading token...';

  const runCommandCmd = `node jarvis-laptop-agent.mjs --server ${wsBaseUrl} --token ${pairingToken || 'YOUR_TOKEN'}`;

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      audioManager.playHudChirp('click');
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {}
  };

  const handleDownloadOneClick = async (osTarget: 'windows' | 'unix') => {
    setBusyLabel(
      osTarget === 'windows'
        ? 'Generating 1-Click Windows Launcher (.bat)...'
        : 'Generating 1-Click macOS/Linux Launcher (.command)...'
    );
    try {
      const res = await laptopBridgeClient.getOneClickLauncher(osTarget, wsBaseUrl, userEmail);
      if (!res.ok || !res.data?.content) {
        throw new Error(res.data?.error || res.error || 'Could not generate 1-click launcher.');
      }
      if (res.data.token) {
        setPairingToken(res.data.token);
      }
      const blob = new Blob([res.data.content], {
        type: osTarget === 'windows' ? 'application/x-msdos-program' : 'text/x-shellscript;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.data.filename || (osTarget === 'windows' ? 'JARVIS-OneClick-Connect.bat' : 'JARVIS-OneClick-Connect.command');
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      laptopBridgeClient.startRapidLocalScan(180000);
      audioManager.playHudChirp('engage');
      setStatusMsg({
        ok: true,
        text:
          osTarget === 'windows'
            ? 'Downloaded JARVIS-OneClick-Connect.bat! Double-click it once — J.A.R.V.I.S. will auto-connect in ~2 seconds.'
            : 'Downloaded JARVIS-OneClick-Connect.command! Run it once in Terminal — J.A.R.V.I.S. will auto-connect immediately.',
      });
    } catch (err: any) {
      setStatusMsg({ ok: false, text: err?.message || '1-Click download failed.' });
      audioManager.playHudChirp('alert');
    } finally {
      setBusyLabel(null);
    }
  };

  const handleScanLocalNow = async () => {
    setBusyLabel('Scanning localhost for J.A.R.V.I.S. Laptop Agent...');
    laptopBridgeClient.startRapidLocalScan(120000);
    const ok = await laptopBridgeClient.connectLocalAgent(true);
    const latestSnap = laptopBridgeClient.getSnapshot();
    setBusyLabel(null);
    if (ok) {
      setStatusMsg({ ok: true, text: 'Local Laptop Agent detected and connected via Browser Relay!' });
      audioManager.playHudChirp('response');
    } else if (latestSnap.tokenMismatch || latestSnap.relayError) {
      setStatusMsg({
        ok: false,
        text: latestSnap.relayError || 'Pairing token mismatch — download & double-click "1-Click Windows (.bat)" once to refresh.',
      });
      audioManager.playHudChirp('alert');
    } else {
      const inIframe = typeof window !== 'undefined' && window.self !== window.top;
      setStatusMsg({
        ok: false,
        text: inIframe
          ? 'If PowerShell script is running, download the updated 1-Click Windows (.bat) OR click "Open Bridge Tab" -> "Connect via Local Window Bridge".'
          : 'Agent not detected yet — download & double-click the updated 1-Click Launcher file.',
      });
      audioManager.playHudChirp('alert');
    }
  };

  const handleDownloadAgent = async () => {
    setBusyLabel('Downloading agent...');
    try {
      const res = await laptopBridgeClient.getAgentScript();
      if (!res.ok || !res.data?.script) {
        throw new Error(res.data?.error || res.error || 'Could not download agent script.');
      }
      const blob = new Blob([res.data.script], { type: 'text/javascript;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.data.filename || 'jarvis-laptop-agent.mjs';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      laptopBridgeClient.startRapidLocalScan(120000);
      audioManager.playHudChirp('engage');
      setStatusMsg({
        ok: true,
        text: 'Downloaded jarvis-laptop-agent.mjs. Run it and J.A.R.V.I.S. will auto-pair.',
      });
    } catch (err: any) {
      setStatusMsg({ ok: false, text: err?.message || 'Download failed.' });
      audioManager.playHudChirp('alert');
    } finally {
      setBusyLabel(null);
    }
  };

  const handleRotateToken = async () => {
    setBusyLabel('Rotating pairing key...');
    const res = await laptopBridgeClient.rotatePairingToken(userEmail);
    setBusyLabel(null);
    if (res.ok && res.data?.token) {
      setPairingToken(res.data.token);
      setStatusMsg({ ok: true, text: 'Generated a fresh pairing token. Reconnect your laptop agent with the new command.' });
      audioManager.playHudChirp('engage');
    } else {
      setStatusMsg({ ok: false, text: res.data?.error || res.error || 'Failed to rotate token.' });
    }
  };

  const handlePlayYouTube = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!ytQuery.trim()) return;
    setBusyLabel(`Finding & playing "${ytQuery.trim()}" on YouTube...`);
    setStatusMsg(null);
    audioManager.playHudChirp('engage');
    const res = await laptopBridgeClient.playYouTube(ytQuery.trim(), userEmail);
    setBusyLabel(null);
    if (res.ok && res.data?.success) {
      setStatusMsg({ ok: true, text: res.data.summary });
      audioManager.playHudChirp('response');
    } else {
      setStatusMsg({ ok: false, text: res.data?.error || res.error || 'Could not play YouTube on laptop.' });
      audioManager.playHudChirp('alert');
    }
  };

  const runSmartScreenDirective = async (rawCommand: string, forceNote = false) => {
    const cmd = String(rawCommand || '').trim();
    if (!cmd || !isConnected) return;

    const isNoteIntent =
      forceNote ||
      /\b(notepad|make\s+a\s+note|take\s+a\s+note|note\s+(?:this|it|down|in\s+notepad)|save\s+a\s+note)\b/i.test(cmd) ||
      (/^(?:note|likho)\b/i.test(cmd) && !/\b(youtube|chrome|spotify)\b/i.test(cmd));

    const ytMatch =
      !isNoteIntent &&
      (cmd.match(/(?:play|put on|stream|watch|bajao|chalao)\s+(.+?)\s+(?:on|in)\s+youtube\b/i) ||
        cmd.match(/^play\s+(.+?)\s+on\s+youtube/i));

    setStatusMsg(null);
    audioManager.playHudChirp('engage');

    if (isNoteIntent) {
      setBusyLabel('Saving note & opening Notepad...');
      const res = await laptopBridgeClient.saveNote(cmd, {}, userEmail);
      setBusyLabel(null);
      if (res.ok && res.data?.success) {
        setStatusMsg({ ok: true, text: res.data.summary });
        audioManager.playHudChirp('response');
        setTimeout(() => laptopBridgeClient.captureScreenFast(true, userEmail), 250);
      } else {
        setStatusMsg({ ok: false, text: res.data?.error || res.error || 'Could not save note in Notepad.' });
        audioManager.playHudChirp('alert');
      }
      return;
    }

    if (ytMatch && ytMatch[1]) {
      setBusyLabel(`Playing "${ytMatch[1].trim()}" on YouTube...`);
      const res = await laptopBridgeClient.playYouTube(ytMatch[1].trim(), userEmail);
      setBusyLabel(null);
      if (res.ok && res.data?.success) {
        setStatusMsg({ ok: true, text: res.data.summary });
        audioManager.playHudChirp('response');
      } else {
        setStatusMsg({ ok: false, text: res.data?.error || res.error || 'Could not play YouTube.' });
        audioManager.playHudChirp('alert');
      }
      return;
    }

    const isMultiStep = /\b(and|then|after|search|type|write|click|play|scroll|select|drag|press|hotkey|send|message)\b/i.test(cmd);
    const openAppMatch =
      !isMultiStep &&
      (cmd.match(
        /^(?:please\s+|jarvis\s+)?(?:open|launch|start|run)\s+(?:the\s+|my\s+)?([a-z0-9._\-\s:+/\\]+?)(?:\s+(?:app|application|program|software))?(?:\s+on\s+(?:my\s+)?(?:laptop|pc|computer|desktop|windows))?[\s.!?]*$/i
      ) ||
        cmd.match(/^(?:please\s+|jarvis\s+)?([a-z0-9._\-\s:+]+?)\s+kholo(?:\s+laptop\s+pe)?[\s.!?]*$/i));
    if (openAppMatch && openAppMatch[1]) {
      const appTarget = openAppMatch[1].trim();
      if (appTarget && !/^(my\s+)?(laptop|screen|it|this|that|anything|something|any\s+app)$/i.test(appTarget)) {
        const res = await laptopBridgeClient.executeAction('open_app_or_url', { target: appTarget }, userEmail);
        if (res.ok && res.data?.success) {
          const shown = res.data?.result?.displayName || appTarget;
          setStatusMsg({ ok: true, text: `Opened ${shown} instantly.` });
          audioManager.playHudChirp('response');
        } else {
          setStatusMsg({ ok: false, text: res.data?.error || res.error || `Could not open ${appTarget}.` });
          audioManager.playHudChirp('alert');
        }
        return;
      }
    }

    setBusyLabel(`Seeing screen & executing: ${cmd}...`);
    const res = await laptopBridgeClient.automateTask(cmd, 6, userEmail);
    setBusyLabel(null);
    if (res.ok && res.data?.success) {
      setStatusMsg({ ok: true, text: res.data.summary });
      audioManager.playHudChirp('response');
      setTimeout(() => laptopBridgeClient.captureScreenFast(true, userEmail), 200);
    } else {
      setStatusMsg({ ok: false, text: res.data?.error || res.error || 'Screen task failed.' });
      audioManager.playHudChirp('alert');
    }
  };

  const handleToggleScreenMic = () => {
    if (!isConnected) return;
    if (isListeningMic && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      setIsListeningMic(false);
      return;
    }

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setStatusMsg({ ok: false, text: 'Browser voice recognition not supported here — type your command below.' });
      return;
    }

    try {
      const rec = new SpeechRec();
      recognitionRef.current = rec;
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.continuous = false;

      rec.onstart = () => {
        setIsListeningMic(true);
        audioManager.playHudChirp('engage');
      };

      rec.onresult = (evt: any) => {
        const transcript = String(evt?.results?.[0]?.[0]?.transcript || '').trim();
        setIsListeningMic(false);
        if (transcript) {
          setScreenCmd(transcript);
          runSmartScreenDirective(transcript);
        }
      };

      rec.onerror = (evt: any) => {
        setIsListeningMic(false);
        if (evt?.error !== 'aborted') {
          setStatusMsg({ ok: false, text: `Mic error: ${evt?.error || 'Could not hear cleanly'}` });
        }
      };

      rec.onend = () => {
        setIsListeningMic(false);
      };

      rec.start();
    } catch {
      setIsListeningMic(false);
    }
  };

  const handleAutomateTask = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!taskGoal.trim()) return;
    await runSmartScreenDirective(taskGoal.trim());
  };

  const handleQuickAction = async (action: string, params: Record<string, any> = {}, label?: string) => {
    busyRef.current = true;
    if (label) setBusyLabel(label);
    const res =
      action === 'capture_screen'
        ? await laptopBridgeClient.captureScreenFast(false, userEmail)
        : await laptopBridgeClient.executeAction(action, params, userEmail);
    busyRef.current = false;
    if (label) setBusyLabel(null);
    if (res.ok && res.data?.success) {
      audioManager.playHudChirp('click');
      if (action === 'capture_screen') {
        setStatusMsg({ ok: true, text: 'Screen captured. Click anywhere on the preview to move cursor & click.' });
      }
    } else {
      setStatusMsg({ ok: false, text: res.data?.error || res.error || 'Laptop action failed.' });
      audioManager.playHudChirp('alert');
    }
  };

  const handlePreviewClick = async (e: React.MouseEvent<HTMLDivElement>, button: 'left' | 'right' = 'left') => {
    if (!isConnected) return;
    if (button === 'right') e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const yPct = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const normX = Math.round(xPct * 1000);
    const normY = Math.round(yPct * 1000);
    setCursorTargetMarker({ xPct: xPct * 100, yPct: yPct * 100 });
    await handleQuickAction(
      'mouse_click',
      { x: normX, y: normY, button, normalized: true },
      `${button === 'right' ? 'Right-clicking' : 'Clicking'} (${normX}, ${normY})...`
    );
    setTimeout(() => laptopBridgeClient.captureScreenFast(true, userEmail), 220);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#07080A]/75 backdrop-blur-2xl animate-in fade-in duration-150">
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col hud-glass-modal glass-sheen rounded-3xl overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-white/10 hud-glass-subtle">
          <div className="flex items-center gap-3 min-w-0">
            {deviceMode === 'android' ? (
              <Smartphone className="w-5 h-5 text-[#FFB000] shrink-0" />
            ) : (
              <Laptop className="w-5 h-5 text-[#FFB000] shrink-0" />
            )}
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[#FFD54F] truncate">
                {deviceMode === 'android'
                  ? 'Android Phone & Tablet Automation'
                  : 'Laptop Automation & Cursor Control'}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#9CA3AF] tabular-nums">
                {deviceMode === 'android' ? (
                  <span className={isAndroidConnected ? 'text-emerald-400 font-semibold' : 'text-[#FFB000] font-semibold'}>
                    {isAndroidConnected ? 'ADB Connected · Ready' : 'ADB Standby · Tap Connect'}
                  </span>
                ) : (
                  <>
                    <span className={isConnected ? 'text-emerald-400 font-semibold' : 'text-[#FFB000] font-semibold'}>
                      {isConnected ? 'Connected' : 'Not Connected'}
                    </span>
                    {isConnected && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{snapshot.info.hostname || 'Laptop'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{snapshot.info.screenWidth}x{snapshot.info.screenHeight}</span>
                        {snapshot.info.activeWindow && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[200px]">{snapshot.info.activeWindow}</span>
                          </>
                        )}
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Device Target Switcher: Laptop PC vs Android Phone & Tab */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0B0D12]/90 border border-[#FFB000]/25">
              <button
                type="button"
                onClick={() => setDeviceMode('laptop')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                  deviceMode === 'laptop'
                    ? 'bg-[#FFB000] text-[#07080A]'
                    : 'text-[#9CA3AF] hover:text-[#F5F2EB]'
                }`}
              >
                <Laptop className="w-3.5 h-3.5" />
                <span>Laptop PC</span>
                {isConnected && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
              </button>
              <button
                type="button"
                onClick={() => setDeviceMode('android')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                  deviceMode === 'android'
                    ? 'bg-[#FFB000] text-[#07080A]'
                    : 'text-[#9CA3AF] hover:text-[#F5F2EB]'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Android Phone &amp; Tab</span>
                {isAndroidConnected && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
              </button>
            </div>

            {deviceMode === 'laptop' && (
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0B0D12]/80 border border-white/10">
                <button
                  type="button"
                  onClick={() => setActiveTab('control')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === 'control'
                      ? 'bg-[#FFB000] text-[#07080A]'
                      : 'text-[#9CA3AF] hover:text-[#F5F2EB]'
                  }`}
                >
                  Control Deck
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('setup')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    activeTab === 'setup'
                      ? 'bg-[#FFB000] text-[#07080A]'
                      : 'text-[#9CA3AF] hover:text-[#F5F2EB]'
                  }`}
                >
                  Connect Laptop
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="hud-glass-button p-2 rounded-xl text-[#FFB000] hover:text-[#FFD54F] cursor-pointer"
              aria-label="Close Device Automation"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 text-xs">
          {deviceMode === 'android' ? (
            <AndroidControlView
              isOpen={isOpen && deviceMode === 'android'}
              userEmail={userEmail}
              activeTab={androidTab}
              onChangeTab={setAndroidTab}
            />
          ) : (
            <>
          {/* Notice Banner */}
          {(busyLabel || statusMsg) && (
            <div
              className={`px-4 py-2.5 rounded-xl border flex items-center gap-2.5 ${
                busyLabel
                  ? 'bg-[#FFB000]/15 border-[#FFB000]/50 text-[#FFD54F]'
                  : statusMsg?.ok
                  ? 'bg-emerald-500/10 border-emerald-400/40 text-emerald-300'
                  : 'bg-[#FF3B30]/15 border-[#FF3B30]/45 text-[#FF8A80]'
              }`}
            >
              {busyLabel ? (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              ) : statusMsg?.ok ? (
                <ShieldCheck className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span className="flex-1">{busyLabel || statusMsg?.text}</span>
              {!busyLabel && statusMsg && (
                <button
                  type="button"
                  onClick={() => setStatusMsg(null)}
                  className="text-current/70 hover:text-current cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {activeTab === 'control' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left Column: YouTube Player, Autonomous Task Runner & Live Screen Canvas */}
              <div className="lg:col-span-7 space-y-4">
                {!isConnected && (
                  <div className="p-4 rounded-2xl hud-glass-tile space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="text-sm font-semibold text-[#FFD54F]">
                          1-Click Connect Your Laptop
                        </div>
                        <p className="text-xs text-[#9CA3AF] mt-0.5">
                          Download &amp; double-click ONE self-contained file — no terminal commands, no token copy-paste, zero 302 login errors.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleScanLocalNow}
                        className="px-3 py-1.5 rounded-xl hud-glass-button text-[#FFD54F] font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Auto-Detect
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={relayBridgeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => laptopBridgeClient.startRapidLocalScan(180000)}
                        className="px-4 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer"
                      >
                        <ExternalLink className="w-4 h-4 text-emerald-400" />
                        Open Bridge Tab
                      </a>
                      {localWindowBridgeUrl && (
                        <a
                          href={localWindowBridgeUrl}
                          target="jarvis_local_bridge"
                          rel="opener"
                          onClick={() => laptopBridgeClient.startRapidLocalScan(180000)}
                          className="px-3.5 py-2 rounded-xl hud-glass-button text-emerald-300 border border-emerald-400/35 hover:border-emerald-400 font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <Link2 className="w-4 h-4 text-emerald-400" />
                          Local Window Bridge
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDownloadOneClick('windows')}
                        disabled={Boolean(busyLabel)}
                        className="px-4 py-2 rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-50 text-[#07080A] font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                        1-Click Windows (.bat)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadOneClick('unix')}
                        disabled={Boolean(busyLabel)}
                        className="px-3.5 py-2 rounded-xl hud-glass-button disabled:opacity-50 text-[#F5F2EB] hover:text-[#FFD54F] font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Download className="w-4 h-4 text-[#FFB000]" />
                        macOS / Linux (.command)
                      </button>
                    </div>
                  </div>
                )}

                {/* YouTube Music Auto-Player */}
                <form onSubmit={handlePlayYouTube} className="p-4 rounded-2xl hud-glass-tile space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[#F5F2EB] flex items-center gap-2">
                      <PlayCircle className="w-4 h-4 text-[#FFB000]" />
                      YouTube Auto-Player
                    </span>
                    <span className="text-[11px] text-[#9CA3AF]">Finds YouTube · Moves Cursor · Plays Track</span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={ytQuery}
                      onChange={(e) => setYtQuery(e.target.value)}
                      placeholder="Enter song or video name (e.g., Believer Imagine Dragons)..."
                      className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#0B0D12]/80 border border-white/10 text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#FFB000]"
                    />
                    <button
                      type="submit"
                      disabled={!isConnected || !ytQuery.trim() || Boolean(busyLabel)}
                      className="px-4 py-2 rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-40 text-[#07080A] font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Play on Laptop
                    </button>
                  </div>
                </form>

                {/* Autonomous Multi-Step Task Runner */}
                <form onSubmit={handleAutomateTask} className="p-4 rounded-2xl hud-glass-tile space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[#F5F2EB] flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#FFB000]" />
                      Autonomous Screen Task
                    </span>
                    <span className="text-[11px] text-[#9CA3AF]">Vision-guided click, type &amp; workflow agent</span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={taskGoal}
                      onChange={(e) => setTaskGoal(e.target.value)}
                      placeholder="Describe any task (e.g., Open Notepad and write my schedule)..."
                      className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#0B0D12]/80 border border-white/10 text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#FFB000]"
                    />
                    <button
                      type="submit"
                      disabled={!isConnected || !taskGoal.trim() || Boolean(busyLabel)}
                      className="px-4 py-2 rounded-xl hud-glass-button text-[#FFD54F] hover:border-[#FFD54F] disabled:opacity-40 font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Run Task
                    </button>
                  </div>
                </form>

                {/* Interactive Live Laptop Screen Preview */}
                <div className="p-4 rounded-2xl hud-glass-tile space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-[#F5F2EB] flex items-center gap-2">
                      <MousePointer2 className="w-4 h-4 text-[#FFB000]" />
                      Interactive Screen View
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!isConnected}
                        onClick={() => setLiveWatch((v) => !v)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                          liveWatch && isConnected
                            ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                            : 'hud-glass-button text-[#9CA3AF]'
                        }`}
                      >
                        <Radio className={`w-3.5 h-3.5 ${liveWatch && isConnected ? 'animate-pulse text-emerald-400' : ''}`} />
                        {liveWatch ? 'Live Watch: ON' : 'Live Watch: OFF'}
                      </button>
                      <button
                        type="button"
                        disabled={!isConnected || Boolean(busyLabel)}
                        onClick={() => handleQuickAction('capture_screen', {}, 'Capturing laptop screen...')}
                        className="px-2.5 py-1.5 rounded-lg hud-glass-button text-[#FFD54F] disabled:opacity-40 flex items-center gap-1.5 whitespace-nowrap cursor-pointer text-[11px]"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        Snap
                      </button>
                    </div>
                  </div>

                  <div
                    onClick={(e) => handlePreviewClick(e, 'left')}
                    onContextMenu={(e) => handlePreviewClick(e, 'right')}
                    className={`relative w-full aspect-video rounded-xl overflow-hidden bg-[#07080A] border border-white/10 flex items-center justify-center ${
                      isConnected ? 'cursor-crosshair' : ''
                    }`}
                  >
                    {snapshot.lastScreenshotDataUrl ? (
                      <>
                        <img
                          src={snapshot.lastScreenshotDataUrl}
                          alt="Live Laptop Desktop"
                          className="w-full h-full object-contain select-none"
                          draggable={false}
                        />
                        {cursorTargetMarker && (
                          <svg
                            viewBox="0 0 100 100"
                            preserveAspectRatio="none"
                            className="absolute inset-0 w-full h-full pointer-events-none"
                          >
                            <circle
                              cx={cursorTargetMarker.xPct}
                              cy={cursorTargetMarker.yPct}
                              r="2.2"
                              fill="rgba(255, 176, 0, 0.28)"
                              stroke="#FFD54F"
                              strokeWidth="0.6"
                            />
                          </svg>
                        )}
                      </>
                    ) : (
                      <div className="text-center px-6 text-[#9CA3AF]">
                        <p className="text-xs">
                          {isConnected
                            ? 'Live Watch streaming laptop screen...'
                            : 'Connect your laptop agent to preview your screen and control it live.'}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Direct Voice & Smart Decision Bar inside Interactive Screen View */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!screenCmd.trim()) return;
                      runSmartScreenDirective(screenCmd);
                      setScreenCmd('');
                    }}
                    className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-0.5"
                  >
                    <button
                      type="button"
                      disabled={!isConnected || Boolean(busyLabel)}
                      onClick={handleToggleScreenMic}
                      title="Speak screen command or note"
                      className={`px-3 py-2 rounded-xl font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                        isListeningMic
                          ? 'bg-[#FF3B30] text-white animate-pulse'
                          : 'hud-glass-button text-[#FFD54F] hover:border-[#FFD54F]'
                      }`}
                    >
                      {isListeningMic ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                      <span className="text-[11px]">{isListeningMic ? 'Listening...' : 'Speak'}</span>
                    </button>
                    <input
                      type="text"
                      value={screenCmd}
                      onChange={(e) => setScreenCmd(e.target.value)}
                      placeholder='Say or type: "click X on screen" or "note meeting at 5pm in notepad"...'
                      className="flex-1 min-w-[160px] px-3 py-2 rounded-xl bg-[#0B0D12]/80 border border-white/10 text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#FFB000]"
                    />
                    <button
                      type="submit"
                      disabled={!isConnected || !screenCmd.trim() || Boolean(busyLabel)}
                      className="px-3.5 py-2 rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-40 text-[#07080A] font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      Do on Screen
                    </button>
                    <button
                      type="button"
                      disabled={!isConnected || !screenCmd.trim() || Boolean(busyLabel)}
                      onClick={() => {
                        const txt = screenCmd.trim();
                        if (!txt) return;
                        runSmartScreenDirective(txt, true);
                        setScreenCmd('');
                      }}
                      title="Save directly as a Notepad file on Desktop"
                      className="px-3 py-2 rounded-xl hud-glass-button text-emerald-300 border border-emerald-400/30 hover:border-emerald-400 disabled:opacity-40 font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Note &amp; Save
                    </button>
                  </form>

                  <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] tabular-nums">
                    <span>Left/Right-click preview directly · Speak or type to automate or save to Notepad</span>
                    <span>
                      Cursor ({snapshot.info.cursorX}, {snapshot.info.cursorY})
                    </span>
                  </div>
                </div>
              </div>

              {/* Right Column: Direct Controls, App Launchers & Live Action Feed */}
              <div className="lg:col-span-5 space-y-4">
                {/* Direct Cursor, Media & Keyboard Controls */}
                <div className="p-4 rounded-2xl hud-glass-tile space-y-3">
                  <div className="text-sm font-semibold text-[#F5F2EB]">Quick Input &amp; Media Controls</div>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      disabled={!isConnected}
                      onClick={() => handleQuickAction('move_cursor', { x: 500, y: 500, normalized: true })}
                      className="px-2.5 py-2 rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] cursor-pointer"
                    >
                      Center Cursor
                    </button>
                    <button
                      type="button"
                      disabled={!isConnected}
                      onClick={() => handleQuickAction('mouse_click', { button: 'left' })}
                      className="px-2.5 py-2 rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] cursor-pointer"
                    >
                      Left Click
                    </button>
                    <button
                      type="button"
                      disabled={!isConnected}
                      onClick={() => handleQuickAction('mouse_click', { button: 'right' })}
                      className="px-2.5 py-2 rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] cursor-pointer"
                    >
                      Right Click
                    </button>
                    <button
                      type="button"
                      disabled={!isConnected}
                      onClick={() => handleQuickAction('mouse_scroll', { direction: 'up', amount: 450 })}
                      className="px-2.5 py-2 rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5 text-[#FFB000]" />
                      Scroll Up
                    </button>
                    <button
                      type="button"
                      disabled={!isConnected}
                      onClick={() => handleQuickAction('mouse_scroll', { direction: 'down', amount: 450 })}
                      className="px-2.5 py-2 rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5 text-[#FFB000]" />
                      Scroll Down
                    </button>
                    <button
                      type="button"
                      disabled={!isConnected}
                      onClick={() => handleQuickAction('press_key', { key: 'media_play_pause' })}
                      className="px-2.5 py-2 rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 text-[#FFB000]" />
                      Play/Pause
                    </button>
                    <button
                      type="button"
                      disabled={!isConnected}
                      onClick={() => handleQuickAction('press_key', { key: 'volume_down' })}
                      className="px-2.5 py-2 rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Volume1 className="w-3.5 h-3.5 text-[#FFB000]" />
                      Vol -
                    </button>
                    <button
                      type="button"
                      disabled={!isConnected}
                      onClick={() => handleQuickAction('press_key', { key: 'volume_up' })}
                      className="px-2.5 py-2 rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-[#FFB000]" />
                      Vol +
                    </button>
                    <button
                      type="button"
                      disabled={!isConnected}
                      onClick={() => handleQuickAction('press_key', { key: 'volume_mute' })}
                      className="px-2.5 py-2 rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <VolumeX className="w-3.5 h-3.5 text-[#FFB000]" />
                      Mute
                    </button>
                  </div>

                  {/* Type Text */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!typeInput.trim()) return;
                      handleQuickAction('type_text', { text: typeInput, pressEnter: true });
                      setTypeInput('');
                    }}
                    className="flex gap-2 pt-1"
                  >
                    <input
                      type="text"
                      value={typeInput}
                      onChange={(e) => setTypeInput(e.target.value)}
                      placeholder="Type text onto laptop + Enter..."
                      className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-[#0B0D12]/80 border border-white/10 text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#FFB000]"
                    />
                    <button
                      type="submit"
                      disabled={!isConnected || !typeInput.trim()}
                      className="px-3 py-1.5 rounded-xl hud-glass-button disabled:opacity-40 text-[#FFD54F] flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <Keyboard className="w-3.5 h-3.5" />
                      Type
                    </button>
                  </form>

                  {/* Open Any Laptop App */}
                  <div className="pt-1 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-[#9CA3AF]">Open Any App (Instant 1ms Launch)</span>
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const target = anyAppInput.trim();
                        if (!target) return;
                        handleQuickAction('open_app_or_url', { target });
                        setAnyAppInput('');
                      }}
                      className="flex gap-2"
                    >
                      <input
                        type="text"
                        value={anyAppInput}
                        onChange={(e) => setAnyAppInput(e.target.value)}
                        placeholder="Any app name (WhatsApp, Word, Discord, Settings)..."
                        className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-[#0B0D12]/80 border border-white/10 text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#FFB000]"
                      />
                      <button
                        type="submit"
                        disabled={!isConnected || !anyAppInput.trim()}
                        className="px-3 py-1.5 rounded-xl bg-[#FFB000]/20 border border-[#FFB000]/50 hover:bg-[#FFB000] hover:text-[#07080A] disabled:opacity-40 text-[#FFD54F] font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open
                      </button>
                    </form>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: 'YouTube', target: 'https://www.youtube.com' },
                        { label: 'Chrome', target: 'chrome' },
                        { label: 'WhatsApp', target: 'whatsapp' },
                        { label: 'Notepad', target: 'notepad' },
                        { label: 'Calculator', target: 'calculator' },
                        { label: 'VS Code', target: 'vscode' },
                        { label: 'Settings', target: 'settings' },
                        { label: 'Files', target: 'explorer' },
                        { label: 'Spotify', target: 'spotify' },
                      ].map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          disabled={!isConnected}
                          onClick={() => handleQuickAction('open_app_or_url', { target: item.target })}
                          className="px-2.5 py-1 rounded-lg bg-[#0B0D12]/80 border border-white/10 hover:border-[#FFB000]/60 disabled:opacity-40 text-[#F5F2EB] text-[11px] cursor-pointer"
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Live Execution Log */}
                <div className="p-4 rounded-2xl hud-glass-tile space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[#F5F2EB]">Action History</span>
                    <span className="text-[11px] text-[#9CA3AF] tabular-nums">
                      {snapshot.logs.length} events
                    </span>
                  </div>
                  <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                    {snapshot.logs.length === 0 ? (
                      <p className="text-[#9CA3AF] py-4 text-center">
                        No laptop automation actions recorded in this session yet.
                      </p>
                    ) : (
                      snapshot.logs.map((log) => (
                        <div
                          key={log.id}
                          className="px-3 py-2 rounded-xl bg-[#0B0D12]/75 border border-white/5 flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-[#F5F2EB] font-medium truncate">{log.detail}</div>
                            <div className="text-[10px] text-[#9CA3AF] tabular-nums">
                              {log.action} · {new Date(log.timestamp).toLocaleTimeString()}
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* SETUP / 1-CLICK PAIRING TAB */
            <div className="space-y-4 max-w-3xl mx-auto">
              <div className="p-5 rounded-2xl hud-glass-tile space-y-4">
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-[#FFD54F] flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-[#FFB000]" />
                    1-Click Laptop Connection (Browser Relay + Native Control)
                  </h3>
                  <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">
                    Works even behind AI Studio/Cloud authentication proxies with zero 302 errors. Just download the single self-contained launcher and double-click it — your browser tab automatically pairs with your laptop over encrypted localhost relay (<code className="text-[#FFD54F]">127.0.0.1:47821</code>).
                  </p>
                </div>

                {/* Primary 1-Click Launchers */}
                <div className="space-y-2.5 pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#F5F2EB]">
                      Single-File 1-Click Launcher (Recommended)
                    </span>
                    <button
                      type="button"
                      onClick={handleScanLocalNow}
                      className="px-3 py-1 rounded-lg hud-glass-button text-[#FFD54F] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Scan Localhost
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={relayBridgeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => laptopBridgeClient.startRapidLocalScan(180000)}
                      className="px-4 py-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 font-semibold flex items-center gap-2 cursor-pointer"
                    >
                      <ExternalLink className="w-4 h-4 text-emerald-400" />
                      Open Bridge Tab
                    </a>
                    {localWindowBridgeUrl && (
                      <a
                        href={localWindowBridgeUrl}
                        target="jarvis_local_bridge"
                        rel="opener"
                        onClick={() => laptopBridgeClient.startRapidLocalScan(180000)}
                        className="px-4 py-2.5 rounded-xl hud-glass-button text-emerald-300 border border-emerald-400/35 hover:border-emerald-400 font-semibold flex items-center gap-2 cursor-pointer"
                      >
                        <Link2 className="w-4 h-4 text-emerald-400" />
                        Local Window Bridge
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDownloadOneClick('windows')}
                      disabled={Boolean(busyLabel)}
                      className="px-4 py-2.5 rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-50 text-[#07080A] font-semibold flex items-center gap-2 cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      Download 1-Click Windows (.bat)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadOneClick('unix')}
                      disabled={Boolean(busyLabel)}
                      className="px-4 py-2.5 rounded-xl hud-glass-button disabled:opacity-50 text-[#FFD54F] font-semibold flex items-center gap-2 cursor-pointer"
                    >
                      <Download className="w-4 h-4" />
                      Download macOS / Linux (.command)
                    </button>
                  </div>
                  <p className="text-[11px] text-[#9CA3AF]">
                    Requires only Node.js LTS (auto-prompted if missing). The launcher auto-opens the Bridge Tab in Chrome so your preview iframe connects immediately without Local Network Access blocks.
                  </p>
                </div>

                {/* Advanced Manual Terminal / Script Option */}
                <div className="space-y-2.5 pt-3 border-t border-white/10">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#9CA3AF]">
                      Manual Script &amp; Pairing Token
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleDownloadAgent}
                        className="px-2.5 py-1 rounded-lg hud-glass-button text-[#FFD54F] flex items-center gap-1 text-[11px] cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        .mjs Only
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowToken((v) => !v)}
                        className="px-2.5 py-1 rounded-lg hud-glass-button text-[#9CA3AF] hover:text-[#F5F2EB] flex items-center gap-1 text-[11px] cursor-pointer"
                      >
                        {showToken ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        {showToken ? 'Hide Token' : 'Show Token'}
                      </button>
                      <button
                        type="button"
                        onClick={handleRotateToken}
                        className="px-2.5 py-1 rounded-lg hud-glass-button text-[#9CA3AF] hover:text-[#FFD54F] flex items-center gap-1 text-[11px] cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Rotate Key
                      </button>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-[#07080A] border border-white/10 font-mono text-[11px] text-[#FFD54F] break-all flex items-center justify-between gap-3">
                    <span>
                      node jarvis-laptop-agent.mjs --server {wsBaseUrl} --token{' '}
                      {showToken ? pairingToken : maskedToken}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy('cmd', runCommandCmd)}
                      className="px-3 py-1.5 rounded-lg bg-[#FFB000] text-[#07080A] font-sans font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      {copiedKey === 'cmd' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedKey === 'cmd' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>

                {/* Step 3: Voice Examples */}
                <div className="space-y-1.5 pt-2 border-t border-white/10">
                  <div className="text-xs font-semibold text-[#F5F2EB]">
                    Step 3 · Talk or Type Naturally in Live Voice or Chat
                  </div>
                  <div className="text-xs text-[#9CA3AF] space-y-1">
                    <div>· "Play Believer by Imagine Dragons on my YouTube"</div>
                    <div>· "Find YouTube on my laptop and play Kesariya"</div>
                    <div>· "Open Notepad and write my project checklist"</div>
                    <div>· "Move cursor to the top right and click" · "Scroll down" · "Mute laptop volume"</div>
                  </div>
                </div>
              </div>
            </div>
          )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
