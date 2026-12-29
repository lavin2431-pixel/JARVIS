import React, { useEffect, useRef, useState } from 'react';
import {
  Smartphone,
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
  ArrowLeft,
  ArrowRight,
  Terminal,
  ShieldCheck,
  AlertCircle,
  Loader2,
  ExternalLink,
  Link2,
  Mic,
  MicOff,
  FileText,
  Radio,
  Home,
  ChevronLeft,
  LayoutGrid,
  Bell,
  Wifi,
} from 'lucide-react';
import {
  androidBridgeClient,
  AndroidBridgeSnapshot,
  getAndroidWsBaseUrl,
  getAndroidLocalWindowBridgeUrl,
} from '../utils/androidBridge';
import { audioManager } from '../utils/audio';

interface AndroidControlViewProps {
  isOpen: boolean;
  userEmail?: string;
  activeTab: 'control' | 'setup';
  onChangeTab: (tab: 'control' | 'setup') => void;
}

export const AndroidControlView: React.FC<AndroidControlViewProps> = ({
  isOpen,
  userEmail,
  activeTab,
  onChangeTab,
}) => {
  const [snapshot, setSnapshot] = useState<AndroidBridgeSnapshot>(() =>
    androidBridgeClient.getSnapshot()
  );
  const [pairingToken, setPairingToken] = useState<string>('');
  const [termuxCommand, setTermuxCommand] = useState<string>('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [hostPort, setHostPort] = useState('');
  const [pairCode, setPairCode] = useState('');
  const [ytQuery, setYtQuery] = useState('');
  const [taskGoal, setTaskGoal] = useState('');
  const [screenCmd, setScreenCmd] = useState('');
  const [typeInput, setTypeInput] = useState('');
  const [anyAppInput, setAnyAppInput] = useState('');
  const [liveWatch, setLiveWatch] = useState(true);
  const [isListeningMic, setIsListeningMic] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tapMarker, setTapMarker] = useState<{ xPct: number; yPct: number } | null>(null);

  const busyRef = useRef(false);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    busyRef.current = Boolean(busyLabel);
  }, [busyLabel]);

  useEffect(() => {
    const unsub = androidBridgeClient.subscribe(setSnapshot);
    return unsub;
  }, []);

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
    androidBridgeClient.connect(userEmail);
    androidBridgeClient.refreshStatus(userEmail);
    androidBridgeClient.getPairingToken(userEmail).then((res) => {
      if (res.ok && res.data?.token) {
        setPairingToken(res.data.token);
      }
    });
    const wsUrl = getAndroidWsBaseUrl();
    androidBridgeClient.getOneClickLauncher('termux', wsUrl, userEmail).then((res) => {
      if (res.ok && res.data?.command) {
        setTermuxCommand(res.data.command);
        if (res.data.token) setPairingToken(res.data.token);
      }
    });
  }, [isOpen, userEmail]);

  const isAdbConnected = Boolean(snapshot.info.connected && snapshot.info.adbConnected !== false);
  const isAgentOnline = Boolean(
    isAdbConnected ||
      snapshot.localRelayStatus === 'connected' ||
      androidBridgeClient.hasDirectLocalLink()
  );

  // Live sequential Android Screen streaming loop
  useEffect(() => {
    if (!isOpen || !isAdbConnected || !liveWatch || activeTab !== 'control') return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      if (cancelled) return;
      if (!busyRef.current) {
        await androidBridgeClient.captureScreenFast(true, userEmail).catch(() => {});
      }
      if (!cancelled) {
        const intervalMs = androidBridgeClient.hasDirectLocalLink() ? 550 : 1800;
        timer = setTimeout(tick, intervalMs);
      }
    };

    tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [isOpen, isAdbConnected, liveWatch, activeTab, userEmail]);

  const wsBaseUrl = getAndroidWsBaseUrl();
  const relayBridgeUrl = pairingToken
    ? `/?androidRelay=1&token=${encodeURIComponent(pairingToken)}`
    : '/?androidRelay=1';
  const localWindowBridgeUrl = pairingToken ? getAndroidLocalWindowBridgeUrl(pairingToken) : '';

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      audioManager.playHudChirp('click');
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {}
  };

  const handleDownloadOneClick = async (osTarget: 'windows' | 'unix' | 'termux') => {
    setBusyLabel(
      osTarget === 'termux'
        ? 'Generating Termux Android Setup Script...'
        : osTarget === 'windows'
        ? 'Generating 1-Click Windows ADB Launcher (.bat)...'
        : 'Generating 1-Click macOS/Linux ADB Launcher (.command)...'
    );
    try {
      const res = await androidBridgeClient.getOneClickLauncher(osTarget, wsBaseUrl, userEmail);
      if (!res.ok || !res.data?.content) {
        throw new Error(res.data?.error || res.error || 'Could not generate Android launcher.');
      }
      if (res.data.token) setPairingToken(res.data.token);
      if (res.data.command) setTermuxCommand(res.data.command);

      const blob = new Blob([res.data.content], {
        type:
          osTarget === 'windows'
            ? 'application/x-msdos-program'
            : 'text/x-shellscript;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        res.data.filename ||
        (osTarget === 'termux'
          ? 'jarvis-android-termux.sh'
          : osTarget === 'windows'
          ? 'JARVIS-Android-Connect.bat'
          : 'JARVIS-Android-Connect.command');
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      androidBridgeClient.startRapidLocalScan(180000);
      audioManager.playHudChirp('engage');
      setStatusMsg({
        ok: true,
        text:
          osTarget === 'termux'
            ? 'Downloaded jarvis-android-termux.sh! Run "bash ~/downloads/jarvis-android-termux.sh" in Termux.'
            : osTarget === 'windows'
            ? 'Downloaded JARVIS-Android-Connect.bat! Double-click it with USB Debugging or Wireless ADB enabled.'
            : 'Downloaded JARVIS-Android-Connect.command! Run it in Terminal to link your Android device.',
      });
    } catch (err: any) {
      setStatusMsg({ ok: false, text: err?.message || 'Download failed.' });
      audioManager.playHudChirp('alert');
    } finally {
      setBusyLabel(null);
    }
  };

  const handleScanLocalNow = async () => {
    setBusyLabel('Scanning localhost:47822 for Android ADB Agent...');
    androidBridgeClient.startRapidLocalScan(120000);
    const ok = await androidBridgeClient.connectLocalAgent(true);
    const snap = androidBridgeClient.getSnapshot();
    setBusyLabel(null);
    if (ok) {
      setStatusMsg({
        ok: true,
        text: snap.info.adbConnected
          ? `Connected to ${snap.info.deviceModel || 'Android Device'} via ADB!`
          : 'Local Android Agent found! Now pair/connect ADB below (USB or Wireless Debugging).',
      });
      audioManager.playHudChirp('response');
    } else {
      setStatusMsg({
        ok: false,
        text:
          snap.relayError ||
          'Android agent not detected yet on 127.0.0.1:47822 — start Termux or the 1-Click PC script first.',
      });
      audioManager.playHudChirp('alert');
    }
  };

  const handlePairAdb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hostPort.trim()) return;
    setBusyLabel(pairCode.trim() ? 'Pairing Wireless ADB...' : 'Connecting ADB over Wi-Fi...');
    setStatusMsg(null);
    audioManager.playHudChirp('engage');
    const res = await androidBridgeClient.pairAdb(hostPort.trim(), pairCode.trim() || undefined, userEmail);
    setBusyLabel(null);
    if (res.ok && res.data?.success) {
      setStatusMsg({
        ok: true,
        text: `Connected ADB to ${res.data?.info?.deviceModel || hostPort.trim()}!`,
      });
      setPairCode('');
      audioManager.playHudChirp('response');
    } else {
      setStatusMsg({
        ok: false,
        text: res.data?.error || res.error || 'Could not pair/connect ADB.',
      });
      audioManager.playHudChirp('alert');
    }
  };

  const handleQuickAction = async (action: string, params: Record<string, any> = {}, label?: string) => {
    busyRef.current = true;
    if (label) setBusyLabel(label);
    const res =
      action === 'capture_screen'
        ? await androidBridgeClient.captureScreenFast(false, userEmail)
        : await androidBridgeClient.executeAction(action, params, userEmail);
    busyRef.current = false;
    if (label) setBusyLabel(null);
    if (res.ok && res.data?.success) {
      audioManager.playHudChirp('click');
      if (action === 'capture_screen') {
        setStatusMsg({ ok: true, text: 'Android screen captured. Tap anywhere on preview to tap device.' });
      }
    } else {
      setStatusMsg({ ok: false, text: res.data?.error || res.error || 'Android action failed.' });
      audioManager.playHudChirp('alert');
    }
  };

  const handlePlayYouTube = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!ytQuery.trim()) return;
    setBusyLabel(`Opening YouTube & playing "${ytQuery.trim()}" on Android...`);
    setStatusMsg(null);
    audioManager.playHudChirp('engage');
    const res = await androidBridgeClient.playYouTube(ytQuery.trim(), userEmail);
    setBusyLabel(null);
    if (res.ok && res.data?.success) {
      setStatusMsg({ ok: true, text: res.data.summary });
      audioManager.playHudChirp('response');
    } else {
      setStatusMsg({ ok: false, text: res.data?.error || res.error || 'Could not play YouTube on Android.' });
      audioManager.playHudChirp('alert');
    }
  };

  const runSmartAndroidDirective = async (rawCommand: string, forceNote = false) => {
    const cmd = String(rawCommand || '').trim();
    if (!cmd || !isAdbConnected) return;

    const isNoteIntent =
      forceNote ||
      /\b(make\s+a\s+note|take\s+a\s+note|note\s+(?:this|it|down)|save\s+a\s+note|notepad)\b/i.test(cmd) ||
      (/^(?:note|likho)\b/i.test(cmd) && !/\b(youtube|chrome|spotify|whatsapp|instagram)\b/i.test(cmd));

    const ytMatch =
      !isNoteIntent &&
      (cmd.match(/(?:play|put on|stream|watch|bajao|chalao)\s+(.+?)\s+(?:on|in)\s+youtube\b/i) ||
        cmd.match(/^play\s+(.+?)\s+on\s+youtube/i));

    setStatusMsg(null);
    audioManager.playHudChirp('engage');

    if (isNoteIntent) {
      setBusyLabel('Saving note to Android (/sdcard/Documents/JarvisNotes)...');
      const res = await androidBridgeClient.saveNote(cmd, {}, userEmail);
      setBusyLabel(null);
      if (res.ok && res.data?.success) {
        setStatusMsg({ ok: true, text: res.data.summary });
        audioManager.playHudChirp('response');
      } else {
        setStatusMsg({ ok: false, text: res.data?.error || res.error || 'Could not save Android note.' });
        audioManager.playHudChirp('alert');
      }
      return;
    }

    if (ytMatch && ytMatch[1]) {
      setBusyLabel(`Playing "${ytMatch[1].trim()}" on Android YouTube...`);
      const res = await androidBridgeClient.playYouTube(ytMatch[1].trim(), userEmail);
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

    setBusyLabel(`Inspecting Android screen & executing: ${cmd}...`);
    const res = await androidBridgeClient.automateTask(cmd, 6, userEmail);
    setBusyLabel(null);
    if (res.ok && res.data?.success) {
      setStatusMsg({ ok: true, text: res.data.summary });
      audioManager.playHudChirp('response');
      setTimeout(() => androidBridgeClient.captureScreenFast(true, userEmail), 250);
    } else {
      setStatusMsg({ ok: false, text: res.data?.error || res.error || 'Android task failed.' });
      audioManager.playHudChirp('alert');
    }
  };

  const handleToggleMic = () => {
    if (!isAdbConnected) return;
    if (isListeningMic && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
      setIsListeningMic(false);
      return;
    }

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setStatusMsg({ ok: false, text: 'Speech recognition unavailable here — type command below.' });
      return;
    }

    try {
      const rec = new SpeechRec();
      recognitionRef.current = rec;
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onstart = () => {
        setIsListeningMic(true);
        audioManager.playHudChirp('engage');
      };
      rec.onresult = (evt: any) => {
        const transcript = String(evt?.results?.[0]?.[0]?.transcript || '').trim();
        setIsListeningMic(false);
        if (transcript) {
          setScreenCmd(transcript);
          runSmartAndroidDirective(transcript);
        }
      };
      rec.onerror = () => setIsListeningMic(false);
      rec.onend = () => setIsListeningMic(false);
      rec.start();
    } catch {
      setIsListeningMic(false);
    }
  };

  const handleScreenTap = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isAdbConnected) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const yPct = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const normX = Math.round(xPct * 1000);
    const normY = Math.round(yPct * 1000);
    setTapMarker({ xPct: xPct * 100, yPct: yPct * 100 });
    await handleQuickAction(
      'tap',
      { x: normX, y: normY, normalized: true },
      `Tapping Android screen (${normX}, ${normY})...`
    );
    setTimeout(() => androidBridgeClient.captureScreenFast(true, userEmail), 250);
  };

  return (
    <div className="space-y-4">
      {/* Android Device Sub-Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-2xl hud-glass-tile">
        <div className="flex items-center gap-2.5 min-w-0">
          <Smartphone className={`w-4 h-4 shrink-0 ${isAdbConnected ? 'text-emerald-400' : 'text-[#FFB000]'}`} />
          <div className="text-xs truncate">
            <span className={isAdbConnected ? 'text-emerald-400 font-bold' : isAgentOnline ? 'text-[#FFD54F] font-bold' : 'text-[#FFB000] font-semibold'}>
              {isAdbConnected
                ? `Connected: ${snapshot.info.deviceModel || 'Android Device'}`
                : isAgentOnline
                ? 'Agent Running — Connect ADB Device'
                : 'Android Not Connected'}
            </span>
            {isAdbConnected && (
              <span className="text-[#9CA3AF] ml-2 tabular-nums">
                Android {snapshot.info.androidVersion || '?'} · {snapshot.info.screenWidth}x{snapshot.info.screenHeight} · {snapshot.info.installedAppCount || 0} apps
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0B0D12]/80 border border-white/10">
          <button
            type="button"
            onClick={() => onChangeTab('control')}
            className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold cursor-pointer touch-manipulation ${
              activeTab === 'control' ? 'bg-[#FFB000] text-[#07080A]' : 'text-[#9CA3AF] hover:text-[#F5F2EB]'
            }`}
          >
            Touchscreen Deck
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('setup')}
            className={`px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold cursor-pointer touch-manipulation ${
              activeTab === 'setup' ? 'bg-[#FFB000] text-[#07080A]' : 'text-[#9CA3AF] hover:text-[#F5F2EB]'
            }`}
          >
            Connect Phone / Tab
          </button>
        </div>
      </div>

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
              ×
            </button>
          )}
        </div>
      )}

      {activeTab === 'control' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Column */}
          <div className="lg:col-span-7 space-y-4">
            {!isAdbConnected && (
              <div className="p-4 rounded-2xl hud-glass-tile space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[#FFD54F]">
                      Quick Connect Your Android Phone or Tablet
                    </div>
                    <p className="text-xs text-[#9CA3AF] mt-0.5">
                      Run via Termux directly on your phone/tablet (no PC needed), or USB / Wireless ADB from your laptop.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleScanLocalNow}
                    className="px-3 py-2 min-h-[40px] rounded-xl hud-glass-button text-[#FFD54F] font-semibold flex items-center gap-1.5 cursor-pointer touch-manipulation"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Auto-Detect
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onChangeTab('setup')}
                    className="px-4 py-2 min-h-[44px] rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-semibold flex items-center gap-2 cursor-pointer touch-manipulation"
                  >
                    <Terminal className="w-4 h-4" />
                    Termux &amp; Wireless ADB Setup
                  </button>
                  <a
                    href={relayBridgeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => androidBridgeClient.startRapidLocalScan(180000)}
                    className="px-4 py-2 min-h-[44px] rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 font-semibold flex items-center gap-2 cursor-pointer touch-manipulation"
                  >
                    <ExternalLink className="w-4 h-4 text-emerald-400" />
                    Open Android Bridge Tab
                  </a>
                </div>
              </div>
            )}

            {/* YouTube Auto-Player */}
            <form onSubmit={handlePlayYouTube} className="p-4 rounded-2xl hud-glass-tile space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[#F5F2EB] flex items-center gap-2">
                  <PlayCircle className="w-4 h-4 text-[#FFB000]" />
                  Android YouTube Player
                </span>
                <span className="text-[11px] text-[#9CA3AF]">Opens YouTube App Directly · Plays Video</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={ytQuery}
                  onChange={(e) => setYtQuery(e.target.value)}
                  placeholder="Enter song or video name..."
                  className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-[#0B0D12]/80 border border-white/10 text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#FFB000]"
                />
                <button
                  type="submit"
                  disabled={!isAdbConnected || !ytQuery.trim() || Boolean(busyLabel)}
                  className="px-4 py-2.5 min-h-[44px] rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-40 text-[#07080A] font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer touch-manipulation"
                >
                  <Play className="w-3.5 h-3.5" />
                  Play on Phone
                </button>
              </div>
            </form>

            {/* Autonomous Android Screen Task */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (taskGoal.trim()) runSmartAndroidDirective(taskGoal.trim());
              }}
              className="p-4 rounded-2xl hud-glass-tile space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[#F5F2EB] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#FFB000]" />
                  Autonomous Android Task
                </span>
                <span className="text-[11px] text-[#9CA3AF]">Vision-guided tap, swipe &amp; type</span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={taskGoal}
                  onChange={(e) => setTaskGoal(e.target.value)}
                  placeholder='e.g. "Open WhatsApp and search Mom"...'
                  className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-[#0B0D12]/80 border border-white/10 text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#FFB000]"
                />
                <button
                  type="submit"
                  disabled={!isAdbConnected || !taskGoal.trim() || Boolean(busyLabel)}
                  className="px-4 py-2.5 min-h-[44px] rounded-xl hud-glass-button text-[#FFD54F] disabled:opacity-40 font-semibold whitespace-nowrap cursor-pointer touch-manipulation"
                >
                  Run Task
                </button>
              </div>
            </form>

            {/* Live Interactive Touchscreen Canvas */}
            <div className="p-4 rounded-2xl hud-glass-tile space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[#F5F2EB] flex items-center gap-2">
                  <MousePointer2 className="w-4 h-4 text-[#FFB000]" />
                  Live Android Screen (Tap Anywhere)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!isAdbConnected}
                    onClick={() => setLiveWatch((v) => !v)}
                    className={`px-3 py-1.5 min-h-[36px] rounded-lg text-[11px] font-semibold border flex items-center gap-1.5 cursor-pointer disabled:opacity-40 touch-manipulation ${
                      liveWatch && isAdbConnected
                        ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                        : 'hud-glass-button text-[#9CA3AF]'
                    }`}
                  >
                    <Radio className={`w-3.5 h-3.5 ${liveWatch && isAdbConnected ? 'animate-pulse text-emerald-400' : ''}`} />
                    {liveWatch ? 'Live Watch: ON' : 'Live Watch: OFF'}
                  </button>
                  <button
                    type="button"
                    disabled={!isAdbConnected || Boolean(busyLabel)}
                    onClick={() => handleQuickAction('capture_screen', {}, 'Capturing Android screen...')}
                    className="px-3 py-1.5 min-h-[36px] rounded-lg hud-glass-button text-[#FFD54F] disabled:opacity-40 flex items-center gap-1.5 cursor-pointer text-[11px] touch-manipulation"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Snap
                  </button>
                </div>
              </div>

              <div
                onClick={handleScreenTap}
                className={`relative w-full h-[300px] sm:h-[340px] rounded-xl overflow-hidden bg-[#07080A] border border-white/10 flex items-center justify-center ${
                  isAdbConnected ? 'cursor-crosshair' : ''
                }`}
              >
                {snapshot.lastScreenshotDataUrl ? (
                  <>
                    <img
                      src={snapshot.lastScreenshotDataUrl}
                      alt="Live Android Screen"
                      className="w-full h-full object-contain select-none"
                      draggable={false}
                    />
                    {tapMarker && (
                      <svg
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                        className="absolute inset-0 w-full h-full pointer-events-none"
                      >
                        <circle
                          cx={tapMarker.xPct}
                          cy={tapMarker.yPct}
                          r="2.6"
                          fill="rgba(255, 176, 0, 0.32)"
                          stroke="#FFD54F"
                          strokeWidth="0.7"
                        />
                      </svg>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-[#9CA3AF] px-6 text-center">
                    {isAdbConnected
                      ? 'Streaming Android display...'
                      : 'Connect your Android phone or tablet via ADB / Termux to view & tap live.'}
                  </p>
                )}
              </div>

              {/* Voice + Note Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!screenCmd.trim()) return;
                  runSmartAndroidDirective(screenCmd);
                  setScreenCmd('');
                }}
                className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-0.5"
              >
                <button
                  type="button"
                  disabled={!isAdbConnected || Boolean(busyLabel)}
                  onClick={handleToggleMic}
                  className={`px-3 py-2 min-h-[44px] rounded-xl font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 touch-manipulation ${
                    isListeningMic
                      ? 'bg-[#FF3B30] text-white animate-pulse'
                      : 'hud-glass-button text-[#FFD54F]'
                  }`}
                >
                  {isListeningMic ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  <span className="text-[11px]">{isListeningMic ? 'Listening...' : 'Speak'}</span>
                </button>
                <input
                  type="text"
                  value={screenCmd}
                  onChange={(e) => setScreenCmd(e.target.value)}
                  placeholder='Say or type screen action or "note this on phone"...'
                  className="flex-1 min-w-[160px] px-3 py-2.5 rounded-xl bg-[#0B0D12]/80 border border-white/10 text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#FFB000]"
                />
                <button
                  type="submit"
                  disabled={!isAdbConnected || !screenCmd.trim() || Boolean(busyLabel)}
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-40 text-[#07080A] font-semibold flex items-center gap-1.5 cursor-pointer touch-manipulation"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Do on Screen
                </button>
                <button
                  type="button"
                  disabled={!isAdbConnected || !screenCmd.trim() || Boolean(busyLabel)}
                  onClick={() => {
                    const txt = screenCmd.trim();
                    if (!txt) return;
                    runSmartAndroidDirective(txt, true);
                    setScreenCmd('');
                  }}
                  className="px-3 py-2 min-h-[44px] rounded-xl hud-glass-button text-emerald-300 border border-emerald-400/30 disabled:opacity-40 font-semibold flex items-center gap-1.5 cursor-pointer touch-manipulation"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Save Note
                </button>
              </form>
            </div>
          </div>

          {/* Right Column */}
          <div className="lg:col-span-5 space-y-4">
            {/* Android Hardware Keys, Swipes & Media */}
            <div className="p-4 rounded-2xl hud-glass-tile space-y-3">
              <div className="text-sm font-semibold text-[#F5F2EB]">Touch, Navigation &amp; Media</div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={!isAdbConnected}
                  onClick={() => handleQuickAction('press_key', { key: 'back' })}
                  className="px-2.5 py-2.5 min-h-[44px] rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer touch-manipulation"
                >
                  <ChevronLeft className="w-4 h-4 text-[#FFB000]" />
                  Back
                </button>
                <button
                  type="button"
                  disabled={!isAdbConnected}
                  onClick={() => handleQuickAction('press_key', { key: 'home' })}
                  className="px-2.5 py-2.5 min-h-[44px] rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer touch-manipulation"
                >
                  <Home className="w-3.5 h-3.5 text-[#FFB000]" />
                  Home
                </button>
                <button
                  type="button"
                  disabled={!isAdbConnected}
                  onClick={() => handleQuickAction('press_key', { key: 'recents' })}
                  className="px-2.5 py-2.5 min-h-[44px] rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer touch-manipulation"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-[#FFB000]" />
                  Recents
                </button>

                <button
                  type="button"
                  disabled={!isAdbConnected}
                  onClick={() => handleQuickAction('swipe', { direction: 'up' })}
                  className="px-2.5 py-2.5 min-h-[44px] rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer touch-manipulation"
                >
                  <ArrowUp className="w-3.5 h-3.5 text-[#FFB000]" />
                  Scroll Up
                </button>
                <button
                  type="button"
                  disabled={!isAdbConnected}
                  onClick={() => handleQuickAction('swipe', { direction: 'down' })}
                  className="px-2.5 py-2.5 min-h-[44px] rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer touch-manipulation"
                >
                  <ArrowDown className="w-3.5 h-3.5 text-[#FFB000]" />
                  Scroll Down
                </button>
                <button
                  type="button"
                  disabled={!isAdbConnected}
                  onClick={() => handleQuickAction('press_key', { key: 'notifications' })}
                  className="px-2.5 py-2.5 min-h-[44px] rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer touch-manipulation"
                >
                  <Bell className="w-3.5 h-3.5 text-[#FFB000]" />
                  Shade
                </button>

                <button
                  type="button"
                  disabled={!isAdbConnected}
                  onClick={() => handleQuickAction('swipe', { direction: 'left' })}
                  className="px-2.5 py-2.5 min-h-[44px] rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer touch-manipulation"
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-[#FFB000]" />
                  Swipe L
                </button>
                <button
                  type="button"
                  disabled={!isAdbConnected}
                  onClick={() => handleQuickAction('swipe', { direction: 'right' })}
                  className="px-2.5 py-2.5 min-h-[44px] rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer touch-manipulation"
                >
                  <ArrowRight className="w-3.5 h-3.5 text-[#FFB000]" />
                  Swipe R
                </button>
                <button
                  type="button"
                  disabled={!isAdbConnected}
                  onClick={() => handleQuickAction('press_key', { key: 'media_play_pause' })}
                  className="px-2.5 py-2.5 min-h-[44px] rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer touch-manipulation"
                >
                  <Play className="w-3.5 h-3.5 text-[#FFB000]" />
                  Play/Pause
                </button>

                <button
                  type="button"
                  disabled={!isAdbConnected}
                  onClick={() => handleQuickAction('press_key', { key: 'volume_down' })}
                  className="px-2.5 py-2.5 min-h-[44px] rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer touch-manipulation"
                >
                  <Volume1 className="w-3.5 h-3.5 text-[#FFB000]" />
                  Vol -
                </button>
                <button
                  type="button"
                  disabled={!isAdbConnected}
                  onClick={() => handleQuickAction('press_key', { key: 'volume_up' })}
                  className="px-2.5 py-2.5 min-h-[44px] rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer touch-manipulation"
                >
                  <Volume2 className="w-3.5 h-3.5 text-[#FFB000]" />
                  Vol +
                </button>
                <button
                  type="button"
                  disabled={!isAdbConnected}
                  onClick={() => handleQuickAction('press_key', { key: 'volume_mute' })}
                  className="px-2.5 py-2.5 min-h-[44px] rounded-xl hud-glass-button disabled:opacity-40 text-[#F5F2EB] flex items-center justify-center gap-1 cursor-pointer touch-manipulation"
                >
                  <VolumeX className="w-3.5 h-3.5 text-[#FFB000]" />
                  Mute
                </button>
              </div>

              {/* Type Text onto Android */}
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
                  placeholder="Type text onto phone/tablet + Enter..."
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#0B0D12]/80 border border-white/10 text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#FFB000]"
                />
                <button
                  type="submit"
                  disabled={!isAdbConnected || !typeInput.trim()}
                  className="px-3.5 py-2 min-h-[40px] rounded-xl hud-glass-button disabled:opacity-40 text-[#FFD54F] flex items-center gap-1 cursor-pointer touch-manipulation"
                >
                  <Keyboard className="w-3.5 h-3.5" />
                  Type
                </button>
              </form>

              {/* Open Any Android App in 1ms */}
              <div className="pt-1 space-y-2">
                <span className="text-[11px] text-[#9CA3AF]">Open Any Android App (1ms ADB Launch)</span>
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
                    placeholder="App name or package (WhatsApp, Instagram, Keep)..."
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#0B0D12]/80 border border-white/10 text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#FFB000]"
                  />
                  <button
                    type="submit"
                    disabled={!isAdbConnected || !anyAppInput.trim()}
                    className="px-3.5 py-2 min-h-[40px] rounded-xl bg-[#FFB000]/20 border border-[#FFB000]/50 hover:bg-[#FFB000] hover:text-[#07080A] disabled:opacity-40 text-[#FFD54F] font-semibold flex items-center gap-1 cursor-pointer touch-manipulation"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open
                  </button>
                </form>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: 'YouTube', target: 'youtube' },
                    { label: 'WhatsApp', target: 'whatsapp' },
                    { label: 'Instagram', target: 'instagram' },
                    { label: 'Chrome', target: 'chrome' },
                    { label: 'Spotify', target: 'spotify' },
                    { label: 'Camera', target: 'camera' },
                    { label: 'Settings', target: 'settings' },
                    { label: 'Keep Notes', target: 'keep' },
                    { label: 'Play Store', target: 'play store' },
                    { label: 'Gmail', target: 'gmail' },
                  ].map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      disabled={!isAdbConnected}
                      onClick={() => handleQuickAction('open_app_or_url', { target: item.target })}
                      className="px-2.5 py-1.5 rounded-lg bg-[#0B0D12]/80 border border-white/10 hover:border-[#FFB000]/60 disabled:opacity-40 text-[#F5F2EB] text-[11px] cursor-pointer touch-manipulation"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Action Log */}
            <div className="p-4 rounded-2xl hud-glass-tile space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[#F5F2EB]">Android Action History</span>
                <span className="text-[11px] text-[#9CA3AF] tabular-nums">
                  {snapshot.logs.length} events
                </span>
              </div>
              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                {snapshot.logs.length === 0 ? (
                  <p className="text-[#9CA3AF] py-4 text-center">
                    No Android automation actions recorded yet.
                  </p>
                ) : (
                  snapshot.logs.map((log) => (
                    <div
                      key={log.id}
                      className="px-3 py-2 rounded-xl bg-[#0B0D12]/75 border border-white/5"
                    >
                      <div className="text-[#F5F2EB] font-medium truncate">{log.detail}</div>
                      <div className="text-[10px] text-[#9CA3AF] tabular-nums">
                        {log.action} · {new Date(log.timestamp).toLocaleTimeString()}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* CONNECT ANDROID PHONE / TABLET SETUP TAB */
        <div className="space-y-4 max-w-3xl mx-auto">
          {/* Method 1: On-Device Termux (Zero PC Required) */}
          <div className="p-5 rounded-2xl hud-glass-tile space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-[#FFD54F] flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-[#FFB000]" />
                  Method 1 · Directly on Android Phone / Tablet (Termux — No PC)
                </h3>
                <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">
                  1. Install Termux &amp; enable Developer Options → <strong className="text-[#F5F2EB]">Wireless debugging</strong> on your Android phone/tablet.
                  2. Copy &amp; paste this 1-line command into Termux, then pair your Wireless Debugging IP:Port below.
                </p>
              </div>
              <button
                type="button"
                onClick={handleScanLocalNow}
                className="px-3 py-2 rounded-xl hud-glass-button text-[#FFD54F] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Scan Port 47822
              </button>
            </div>

            <div className="p-3 rounded-xl bg-[#07080A] border border-white/10 font-mono text-[11px] text-[#FFD54F] break-all flex items-center justify-between gap-3">
              <span className="line-clamp-3">
                {termuxCommand || 'Loading Termux command...'}
              </span>
              <button
                type="button"
                disabled={!termuxCommand}
                onClick={() => handleCopy('termux', termuxCommand)}
                className="px-3 py-2 rounded-lg bg-[#FFB000] text-[#07080A] font-sans font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {copiedKey === 'termux' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === 'termux' ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleDownloadOneClick('termux')}
                disabled={Boolean(busyLabel)}
                className="px-4 py-2 min-h-[42px] rounded-xl hud-glass-button text-[#FFD54F] font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Download Termux (.sh)
              </button>
              <a
                href={relayBridgeUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => androidBridgeClient.startRapidLocalScan(180000)}
                className="px-4 py-2 min-h-[42px] rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 font-semibold flex items-center gap-2 cursor-pointer"
              >
                <ExternalLink className="w-4 h-4 text-emerald-400" />
                Open Android Bridge Tab
              </a>
              {localWindowBridgeUrl && (
                <a
                  href={localWindowBridgeUrl}
                  target="jarvis_android_bridge"
                  rel="opener"
                  onClick={() => androidBridgeClient.startRapidLocalScan(180000)}
                  className="px-4 py-2 min-h-[42px] rounded-xl hud-glass-button text-emerald-300 border border-emerald-400/35 font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Link2 className="w-4 h-4 text-emerald-400" />
                  Local Window Bridge
                </a>
              )}
            </div>
          </div>

          {/* Wireless Debugging Pair & Connect Box */}
          <form onSubmit={handlePairAdb} className="p-5 rounded-2xl hud-glass-tile space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-[#FFD54F]">
              <Wifi className="w-4 h-4 text-[#FFB000]" />
              <span>Wireless Debugging ADB Pair &amp; Connect</span>
            </div>
            <p className="text-xs text-[#9CA3AF]">
              First time? Tap <strong className="text-[#F5F2EB]">Pair device with pairing code</strong> on Android and enter IP:Port + 6-digit code. Already paired? Enter only the main Wireless debugging IP:Port and leave code blank.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={hostPort}
                onChange={(e) => setHostPort(e.target.value)}
                placeholder="IP:Port (e.g. 127.0.0.1:41235)"
                className="sm:col-span-2 px-3 py-2.5 rounded-xl bg-[#0B0D12]/80 border border-white/10 text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#FFB000]"
              />
              <input
                type="text"
                value={pairCode}
                onChange={(e) => setPairCode(e.target.value)}
                placeholder="6-digit code (optional)"
                className="px-3 py-2.5 rounded-xl bg-[#0B0D12]/80 border border-white/10 text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none focus:border-[#FFB000]"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-[#9CA3AF]">
                {isAgentOnline
                  ? 'Agent listener ready — submit to pair/connect ADB immediately.'
                  : 'Tip: Start Termux or PC launcher first so agent receives your ADB command.'}
              </span>
              <button
                type="submit"
                disabled={!hostPort.trim() || Boolean(busyLabel)}
                className="px-4 py-2 min-h-[42px] rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-40 text-[#07080A] font-semibold cursor-pointer"
              >
                {pairCode.trim() ? 'Pair & Connect ADB' : 'Connect ADB'}
              </button>
            </div>
          </form>

          {/* Method 2: From Windows / macOS / Linux PC via USB or Wi-Fi */}
          <div className="p-5 rounded-2xl hud-glass-tile space-y-3">
            <h3 className="text-sm sm:text-base font-bold text-[#FFD54F] flex items-center gap-2">
              <Terminal className="w-4 h-4 text-[#FFB000]" />
              Method 2 · Control Android via USB / Wi-Fi from Laptop PC
            </h3>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              Plug your Android phone/tablet into your laptop with USB Debugging ON, then double-click the 1-Click Android launcher (<code className="text-[#FFD54F]">127.0.0.1:47822</code>).
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleDownloadOneClick('windows')}
                disabled={Boolean(busyLabel)}
                className="px-4 py-2.5 min-h-[42px] rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-50 text-[#07080A] font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                Android USB/Wi-Fi Windows (.bat)
              </button>
              <button
                type="button"
                onClick={() => handleDownloadOneClick('unix')}
                disabled={Boolean(busyLabel)}
                className="px-4 py-2.5 min-h-[42px] rounded-xl hud-glass-button disabled:opacity-50 text-[#FFD54F] font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                macOS / Linux (.command)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
