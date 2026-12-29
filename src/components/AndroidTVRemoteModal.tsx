import React, { useState, useEffect, useRef } from 'react';
import {
  Tv,
  Power,
  Volume2,
  VolumeX,
  Volume1,
  Home,
  ArrowLeft,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Rewind,
  FastForward,
  Settings,
  Menu,
  X,
  Wifi,
  WifiOff,
  KeyRound,
  Copy,
  Check,
  Download,
  Terminal,
  ExternalLink,
  RefreshCw,
  Grid,
  Monitor,
  Mic,
  MicOff,
  Radio,
} from 'lucide-react';
import {
  androidTvClient,
  getDefaultTvWsUrl,
  parseTvVoiceCommands,
  TvClientSnapshot,
} from '../utils/androidTv';
import { audioManager } from '../utils/audio';
import { safeFetchJson } from '../utils/safeFetch';

interface AndroidTVRemoteModalProps {
  isOpen: boolean;
  onClose: () => void;
  tvHost?: string;
  tvBridgeUrl?: string;
  tvBridgeToken?: string;
  onSaveConnectionConfig: (cfg: {
    tvHost?: string;
    tvBridgeUrl?: string;
    tvBridgeToken?: string;
  }) => void;
  onOpenLiveVoice?: () => void;
}

const QUICK_APPS = [
  { id: 'youtube', label: 'YouTube' },
  { id: 'netflix', label: 'Netflix' },
  { id: 'prime', label: 'Prime Video' },
  { id: 'disney', label: 'Disney+' },
  { id: 'spotify', label: 'Spotify' },
  { id: 'plex', label: 'Plex' },
  { id: 'twitch', label: 'Twitch' },
  { id: 'max', label: 'Max' },
];

export const AndroidTVRemoteModal: React.FC<AndroidTVRemoteModalProps> = ({
  isOpen,
  onClose,
  tvHost = '',
  tvBridgeUrl = '',
  tvBridgeToken = '',
  onSaveConnectionConfig,
  onOpenLiveVoice,
}) => {
  const [snapshot, setSnapshot] = useState<TvClientSnapshot>(
    androidTvClient.getSnapshot()
  );
  const [activeTab, setActiveTab] = useState<'remote' | 'script'>('remote');
  const [hostInput, setHostInput] = useState<string>(tvHost || '192.168.1.50');
  const [bridgeMode, setBridgeMode] = useState<'builtin' | 'custom'>(
    tvBridgeUrl && tvBridgeUrl !== getDefaultTvWsUrl() ? 'custom' : 'builtin'
  );
  const [customBridgeUrl, setCustomBridgeUrl] = useState<string>(
    tvBridgeUrl && tvBridgeUrl !== getDefaultTvWsUrl()
      ? tvBridgeUrl
      : 'ws://localhost:8765'
  );
  const [tokenInput, setTokenInput] = useState<string>(tvBridgeToken || '');
  const [pairingCode, setPairingCode] = useState<string>('');
  const [customAppLink, setCustomAppLink] = useState<string>('');
  const [channelInput, setChannelInput] = useState<string>('');
  const [serverScript, setServerScript] = useState<string>('');
  const [copiedScript, setCopiedScript] = useState<boolean>(false);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);

  const [voiceMode, setVoiceMode] = useState<'off' | 'single' | 'handsfree'>('off');
  const [voiceFeedbackEnabled, setVoiceFeedbackEnabled] = useState<boolean>(true);
  const [voiceTranscript, setVoiceTranscript] = useState<string>('');
  const [voiceActionLabel, setVoiceActionLabel] = useState<string>('');
  const [voiceError, setVoiceError] = useState<string>('');

  const recognitionRef = useRef<any>(null);
  const voiceModeRef = useRef<'off' | 'single' | 'handsfree'>('off');
  const isOpenRef = useRef<boolean>(isOpen);
  const suppressSpeechUntilRef = useRef<number>(0);

  const stopVoiceRecognition = () => {
    voiceModeRef.current = 'off';
    setVoiceMode('off');
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
  };

  useEffect(() => {
    return androidTvClient.subscribe(setSnapshot);
  }, []);

  useEffect(() => {
    isOpenRef.current = isOpen;
    if (!isOpen) {
      stopVoiceRecognition();
    }
    return () => {
      if (!isOpen) {
        stopVoiceRecognition();
      }
    };
  }, [isOpen]);

  useEffect(() => {
    return () => {
      stopVoiceRecognition();
    };
  }, []);

  useEffect(() => {
    if (tvHost) setHostInput(tvHost);
  }, [tvHost]);

  useEffect(() => {
    if (isOpen && activeTab === 'script' && !serverScript) {
      safeFetchJson<{ success: boolean; script: string }>('/api/tv/script')
        .then((res) => {
          if (res.ok && res.data?.script) {
            setServerScript(res.data.script);
          }
        })
        .catch(() => {});
    }
  }, [isOpen, activeTab, serverScript]);

  if (!isOpen) return null;

  const activeBridgeUrl =
    bridgeMode === 'builtin' ? getDefaultTvWsUrl() : customBridgeUrl.trim();

  const speakVoiceConfirmation = (spokenText: string) => {
    if (
      !voiceFeedbackEnabled ||
      typeof window === 'undefined' ||
      !('speechSynthesis' in window)
    ) {
      return;
    }
    try {
      suppressSpeechUntilRef.current = Date.now() + 1400;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(spokenText);
      utterance.rate = 1.08;
      utterance.pitch = 1.0;
      utterance.volume = 0.85;
      utterance.onend = () => {
        suppressSpeechUntilRef.current = Date.now() + 300;
      };
      window.speechSynthesis.speak(utterance);
    } catch {
      // ignore synthesis errors
    }
  };

  const executeVoiceTranscript = async (spoken: string) => {
    const commands = parseTvVoiceCommands(spoken, { assumeTvContext: true });
    if (commands.length === 0) {
      setVoiceActionLabel(
        `No TV command matched "${spoken}". Try "Open Netflix", "Volume up 3", "Pause", or "Go home".`
      );
      audioManager.playHudChirp('click');
      return;
    }

    if (snapshot.wsStatus !== 'connected') {
      try {
        await androidTvClient.connectBridge(
          activeBridgeUrl,
          tokenInput.trim() || undefined
        );
      } catch {
        // sendCommand will surface error cleanly
      }
    }

    let allSent = true;
    for (let i = 0; i < commands.length; i++) {
      const sent = await androidTvClient.sendCommand(commands[i]);
      if (!sent) allSent = false;
      if (i < commands.length - 1) {
        await new Promise((r) => setTimeout(r, 120));
      }
    }

    const summary = commands
      .map((c) => c.label || c.app || c.command || c.channel || 'OK')
      .join(' → ');

    if (allSent) {
      audioManager.playHudChirp('engage');
      setVoiceActionLabel(`Executed: ${summary}`);
      speakVoiceConfirmation(summary);
    } else {
      audioManager.playHudChirp('alert');
      setVoiceActionLabel(
        `Bridge offline (${summary}). Connect the TV bridge above first.`
      );
    }
  };

  const toggleVoiceListening = (targetMode: 'single' | 'handsfree') => {
    if (voiceMode === targetMode) {
      audioManager.playHudChirp('click');
      stopVoiceRecognition();
      return;
    }

    stopVoiceRecognition();

    const SpeechRecognition =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceError(
        'Browser speech recognition is unavailable here. Use the J.A.R.V.I.S. Live Voice HUD button to control the TV over voice.'
      );
      return;
    }

    try {
      const rec = new SpeechRecognition();
      rec.continuous = targetMode === 'handsfree';
      rec.interimResults = true;
      rec.lang = 'en-US';

      voiceModeRef.current = targetMode;
      setVoiceMode(targetMode);
      setVoiceError('');
      setVoiceTranscript('');
      setVoiceActionLabel(
        targetMode === 'handsfree'
          ? 'Hands-free TV voice active — speak any command anytime.'
          : 'Listening for a TV command...'
      );
      audioManager.playHudChirp('mic');

      rec.onresult = (event: any) => {
        if (Date.now() < suppressSpeechUntilRef.current) return;

        let interim = '';
        let finalSeg = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const text = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalSeg += ' ' + text;
          } else {
            interim += ' ' + text;
          }
        }

        const display = (finalSeg || interim).trim();
        if (display) {
          setVoiceTranscript(display);
        }

        const cleanFinal = finalSeg.trim();
        if (cleanFinal) {
          executeVoiceTranscript(cleanFinal);
          if (voiceModeRef.current === 'single') {
            stopVoiceRecognition();
          }
        }
      };

      rec.onerror = (event: any) => {
        const errCode = event?.error;
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          setVoiceError('Microphone access was denied. Enable mic permissions to use TV voice control.');
          stopVoiceRecognition();
        } else if (errCode !== 'no-speech' && errCode !== 'aborted') {
          setVoiceError(`Voice listener error: ${errCode}`);
        }
      };

      rec.onend = () => {
        if (voiceModeRef.current === 'handsfree' && isOpenRef.current) {
          setTimeout(() => {
            if (voiceModeRef.current === 'handsfree' && isOpenRef.current) {
              try {
                rec.start();
              } catch {
                stopVoiceRecognition();
              }
            }
          }, 250);
        } else if (voiceModeRef.current !== 'off') {
          voiceModeRef.current = 'off';
          setVoiceMode('off');
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch (err: any) {
      setVoiceError(err?.message || 'Unable to start microphone voice control.');
      stopVoiceRecognition();
    }
  };

  const handleConnect = async (forceRepair = false) => {
    const cleanHost = hostInput.trim();
    if (!cleanHost) return;
    setIsConnecting(true);
    audioManager.playHudChirp('engage');

    onSaveConnectionConfig({
      tvHost: cleanHost,
      tvBridgeUrl: activeBridgeUrl,
      tvBridgeToken: tokenInput.trim(),
    });

    try {
      await androidTvClient.connectBridge(
        activeBridgeUrl,
        tokenInput.trim() || undefined
      );
      await androidTvClient.connectTv(cleanHost, { forceRepair });
    } catch {
      // Snapshot error updated by client
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = () => {
    audioManager.playHudChirp('click');
    androidTvClient.disconnectTv();
  };

  const handlePairSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pairingCode.trim()) return;
    audioManager.playHudChirp('engage');
    androidTvClient.submitPairingCode(pairingCode.trim());
    setPairingCode('');
  };

  const sendCmd = async (
    command: string,
    extra?: { steps?: number; app?: string; appLink?: string; channel?: string }
  ) => {
    audioManager.playHudChirp('click');
    if (extra?.app || extra?.appLink) {
      await androidTvClient.sendCommand({
        type: 'app',
        app: extra.app,
        appLink: extra.appLink,
      });
      return;
    }
    if (extra?.channel) {
      await androidTvClient.sendCommand({
        type: 'command',
        channel: extra.channel,
      });
      return;
    }
    await androidTvClient.sendCommand({
      type: 'command',
      command,
      steps: extra?.steps,
    });
  };

  const handleLaunchCustomLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customAppLink.trim()) return;
    sendCmd('app', { appLink: customAppLink.trim() });
    setCustomAppLink('');
  };

  const handleTuneChannel = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = channelInput.replace(/[^0-9]/g, '');
    if (!digits) return;
    sendCmd('channel', { channel: digits });
    setChannelInput('');
  };

  const handleCopyScript = () => {
    if (!serverScript) return;
    navigator.clipboard.writeText(serverScript);
    setCopiedScript(true);
    audioManager.playHudChirp('click');
    setTimeout(() => setCopiedScript(false), 2000);
  };

  const handleDownloadScript = () => {
    if (!serverScript) return;
    const blob = new Blob([serverScript], {
      type: 'text/javascript;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'android-tv-ws-server.mjs';
    a.click();
    URL.revokeObjectURL(url);
    audioManager.playHudChirp('click');
  };

  const isWsConnected = snapshot.wsStatus === 'connected';
  const isTvConnected = snapshot.tvState.status === 'connected';
  const isTvConnecting = snapshot.tvState.status === 'connecting';
  const isTvError = snapshot.tvState.status === 'error';
  const isPairingRequired = snapshot.tvState.status === 'pairing_required';
  const isCloudBrowserHost =
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1';
  const isPrivateHostInput = /^(10\.|192\.168\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(
    hostInput.trim()
  ) || hostInput.trim().toLowerCase().endsWith('.local');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#07080A]/85 backdrop-blur-xl animate-in fade-in duration-200">
      <div className="w-full max-w-4xl hud-glass-modal glass-sheen rounded-3xl border border-[#FFB000]/30 overflow-hidden shadow-[0_25px_60px_rgba(7,8,10,0.9),0_0_32px_rgba(255,176,0,0.3)] flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-[#8C5E1A]/40 bg-[#12141A]/60">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-[#FFB000]/15 border border-[#FFB000]/45 shrink-0">
              <Tv className="w-5 h-5 text-[#FFB000]" />
            </div>
            <div className="min-w-0">
              <h2 className="hud-heading text-sm sm:text-base font-bold text-[#FFD54F] hud-title-glow tracking-wide truncate">
                Android TV Remote WebSocket Bridge
              </h2>
              <div className="flex items-center gap-2 text-xs font-mono-hud text-[#9CA3AF] tabular-nums">
                <span className="flex items-center gap-1.5">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isTvConnected
                        ? 'bg-[#FFB000]'
                        : isPairingRequired
                        ? 'bg-[#FFD54F] animate-pulse'
                        : isTvError
                        ? 'bg-[#FF3B30]'
                        : isTvConnecting
                        ? 'bg-[#FFD54F] animate-ping'
                        : isWsConnected
                        ? 'bg-[#FFB000]'
                        : 'bg-[#8C5E1A]'
                    }`}
                  />
                  <span>
                    {isTvConnected
                      ? `TV Connected (${snapshot.tvState.host})`
                      : isPairingRequired
                      ? 'Pairing PIN Required'
                      : isTvError
                      ? 'TV Connection Failed'
                      : isTvConnecting
                      ? `Connecting to ${snapshot.tvState.host || 'TV'}...`
                      : isWsConnected
                      ? 'Bridge Ready'
                      : 'Bridge Offline'}
                  </span>
                </span>
                {snapshot.tvState.volume && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      Vol {snapshot.tvState.volume.level}/{snapshot.tvState.volume.maximum}
                      {snapshot.tvState.volume.muted ? ' (Muted)' : ''}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#07080A]/75 border border-[#8C5E1A]/40 text-xs font-mono-hud">
              <button
                type="button"
                onClick={() => setActiveTab('remote')}
                className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'remote'
                    ? 'bg-[#FFB000] text-[#07080A] font-bold'
                    : 'text-[#9CA3AF] hover:text-[#FFD54F]'
                }`}
              >
                Remote
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('script')}
                className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                  activeTab === 'script'
                    ? 'bg-[#FFB000] text-[#07080A] font-bold'
                    : 'text-[#9CA3AF] hover:text-[#FFD54F]'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>Node.js Script</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="hud-glass-button p-2 rounded-lg text-[#FFB000] hover:text-[#FFD54F] cursor-pointer"
              aria-label="Close Android TV Remote"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {activeTab === 'remote' ? (
            <>
              {/* WebSocket & TV Connection Setup */}
              <div className="p-4 rounded-2xl bg-[#12141A]/75 border border-[#FFB000]/28 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-mono-hud text-[#F5F2EB] font-semibold">
                    {isWsConnected ? (
                      <Wifi className="w-4 h-4 text-[#FFB000]" />
                    ) : (
                      <WifiOff className="w-4 h-4 text-[#8C5E1A]" />
                    )}
                    <span>Network &amp; WebSocket Bridge</span>
                  </div>

                  <div className="flex items-center gap-1 p-1 rounded-lg bg-[#07080A]/80 border border-[#8C5E1A]/40 text-xs font-mono-hud">
                    <button
                      type="button"
                      onClick={() => setBridgeMode('builtin')}
                      className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        bridgeMode === 'builtin'
                          ? 'bg-[#FFB000]/20 text-[#FFD54F] border border-[#FFB000]/55'
                          : 'text-[#9CA3AF] hover:text-[#FFD54F]'
                      }`}
                    >
                      Built-in (/tv-ws)
                    </button>
                    <button
                      type="button"
                      onClick={() => setBridgeMode('custom')}
                      className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        bridgeMode === 'custom'
                          ? 'bg-[#FFB000]/20 text-[#FFD54F] border border-[#FFB000]/55'
                          : 'text-[#9CA3AF] hover:text-[#FFD54F]'
                      }`}
                    >
                      Local Bridge URL
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-4">
                    <label className="block text-[11px] font-mono-hud text-[#9CA3AF] mb-1">
                      Android TV IP Address
                    </label>
                    <input
                      type="text"
                      value={hostInput}
                      onChange={(e) => setHostInput(e.target.value)}
                      placeholder="192.168.1.50"
                      className="hud-glass-input w-full px-3 py-2 rounded-xl text-xs font-mono-hud text-[#F5F2EB] placeholder:text-[#9CA3AF]/50"
                    />
                  </div>

                  {bridgeMode === 'custom' && (
                    <div className="md:col-span-4">
                      <label className="block text-[11px] font-mono-hud text-[#9CA3AF] mb-1">
                        WebSocket Server URL
                      </label>
                      <input
                        type="text"
                        value={customBridgeUrl}
                        onChange={(e) => setCustomBridgeUrl(e.target.value)}
                        placeholder="ws://localhost:8765"
                        className="hud-glass-input w-full px-3 py-2 rounded-xl text-xs font-mono-hud text-[#F5F2EB] placeholder:text-[#9CA3AF]/50"
                      />
                    </div>
                  )}

                  <div
                    className={
                      bridgeMode === 'custom' ? 'md:col-span-4' : 'md:col-span-4'
                    }
                  >
                    <label className="block text-[11px] font-mono-hud text-[#9CA3AF] mb-1">
                      Bridge Auth Token (Optional)
                    </label>
                    <input
                      type="password"
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      placeholder="Optional TV_BRIDGE_TOKEN"
                      className="hud-glass-input w-full px-3 py-2 rounded-xl text-xs font-mono-hud text-[#F5F2EB] placeholder:text-[#9CA3AF]/50"
                    />
                  </div>

                  <div
                    className={`${
                      bridgeMode === 'custom' ? 'md:col-span-12' : 'md:col-span-4'
                    } flex items-end gap-2`}
                  >
                    <button
                      type="button"
                      onClick={() => handleConnect(false)}
                      disabled={!hostInput.trim() || isConnecting}
                      className="flex-1 px-4 py-2 rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-40 text-[#07080A] font-bold text-xs font-mono-hud transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center justify-center gap-1.5 shadow-[0_0_12px_rgba(255,176,0,0.35)]"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${
                          isConnecting ? 'animate-spin' : ''
                        }`}
                      />
                      <span>{isTvConnected ? 'Reconnect' : 'Connect TV'}</span>
                    </button>

                    {isTvConnected && (
                      <button
                        type="button"
                        onClick={handleDisconnect}
                        className="px-3.5 py-2 rounded-xl bg-[#FF3B30]/20 hover:bg-[#FF3B30]/30 border border-[#FF3B30]/60 text-[#FF3B30] font-semibold text-xs font-mono-hud transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Disconnect
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleConnect(true)}
                      disabled={!hostInput.trim() || isConnecting}
                      className="px-3 py-2 rounded-xl hud-glass-subtle border border-[#8C5E1A]/50 hover:border-[#FFD54F] text-[#F5F2EB] hover:text-[#FFD54F] text-xs font-mono-hud transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      title="Clear saved certificate and force fresh PIN pairing"
                    >
                      Re-Pair
                    </button>
                  </div>
                </div>

                {/* Pairing PIN Prompt */}
                {isPairingRequired && (
                  <form
                    onSubmit={handlePairSubmit}
                    className="p-3.5 rounded-xl bg-[#12141A]/85 border border-[#FFD54F]/55 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
                  >
                    <div className="flex items-center gap-2 text-[#FFD54F] text-xs font-mono-hud flex-1">
                      <KeyRound className="w-4 h-4 text-[#FFB000] shrink-0" />
                      <span>
                        Enter the 6-character pairing PIN displayed on your Android TV screen:
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={pairingCode}
                        onChange={(e) => setPairingCode(e.target.value.toUpperCase())}
                        placeholder="e.g. A1B2C3"
                        maxLength={8}
                        className="hud-glass-input w-32 px-3 py-1.5 rounded-lg text-center font-mono-hud text-sm font-bold tracking-widest text-[#FFD54F] uppercase"
                      />
                      <button
                        type="submit"
                        disabled={!pairingCode.trim()}
                        className="px-4 py-1.5 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-40 text-[#07080A] font-bold text-xs font-mono-hud whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Pair TV
                      </button>
                    </div>
                  </form>
                )}

                {bridgeMode === 'builtin' && isCloudBrowserHost && isPrivateHostInput && (
                  <div className="px-3 py-2 rounded-xl bg-[#12141A]/85 border border-[#FFB000]/40 text-[11px] font-mono-hud text-[#FFD54F] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Note: Private Wi-Fi IPs like {hostInput.trim()} cannot be reached directly from the cloud server. Use Local Bridge URL with the Node.js script on your home network.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setBridgeMode('custom');
                        setActiveTab('script');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#FFB000]/20 hover:bg-[#FFB000]/30 border border-[#FFB000]/50 text-[#FFD54F] font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Setup Local Bridge
                    </button>
                  </div>
                )}

                {/* Status / Error Feedback */}
                {(snapshot.error || snapshot.tvState.lastError || snapshot.lastAck) && (
                  <div
                    className={`px-3 py-2.5 rounded-xl text-xs font-mono-hud flex flex-wrap items-center justify-between gap-2 ${
                      snapshot.error || snapshot.tvState.lastError
                        ? 'bg-[#FF3B30]/15 border border-[#FF3B30]/50 text-[#FF3B30]'
                        : 'bg-[#12141A]/80 border border-[#FFB000]/35 text-[#F5F2EB]'
                    }`}
                  >
                    <span className="break-words leading-relaxed flex-1 min-w-[200px]">
                      {snapshot.error ||
                        snapshot.tvState.lastError ||
                        snapshot.lastAck}
                    </span>
                    {(snapshot.error || snapshot.tvState.lastError)?.includes('Local Bridge URL') && (
                      <button
                        type="button"
                        onClick={() => {
                          setBridgeMode('custom');
                          setActiveTab('script');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#FF3B30]/20 hover:bg-[#FF3B30]/30 border border-[#FF3B30]/50 text-[#F5F2EB] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Switch to Local Bridge
                      </button>
                    )}
                    {snapshot.tvState.currentApp && (
                      <span className="text-[11px] text-[#FFB000] shrink-0">
                        App: {snapshot.tvState.currentApp}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Direct Voice Control Console */}
              <div className="p-4 rounded-2xl bg-gradient-to-r from-[#12141A]/85 via-[#07080A]/80 to-[#12141A]/85 border border-[#FFB000]/35 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 text-xs font-mono-hud text-[#F5F2EB] font-semibold">
                    {voiceMode !== 'off' ? (
                      <Mic className="w-4 h-4 text-[#FF3B30] animate-pulse" />
                    ) : (
                      <Mic className="w-4 h-4 text-[#FFB000]" />
                    )}
                    <span>TV Voice Control</span>
                    <span className="text-[11px] font-normal text-[#9CA3AF] hidden sm:inline">
                      No &ldquo;TV&rdquo; keyword needed here
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleVoiceListening('single')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-mono-hud font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        voiceMode === 'single'
                          ? 'bg-[#FF3B30] text-[#F5F2EB] shadow-[0_0_16px_rgba(255,59,48,0.45)]'
                          : 'bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A]'
                      }`}
                    >
                      {voiceMode === 'single' ? (
                        <MicOff className="w-3.5 h-3.5" />
                      ) : (
                        <Mic className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {voiceMode === 'single' ? 'Stop Mic' : 'Speak Command'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleVoiceListening('handsfree')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-mono-hud font-semibold flex items-center gap-1.5 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        voiceMode === 'handsfree'
                          ? 'bg-[#FFB000]/25 border-[#FFD54F] text-[#FFD54F] shadow-[0_0_14px_rgba(255,176,0,0.35)]'
                          : 'hud-glass-subtle border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#F5F2EB]'
                      }`}
                    >
                      <Radio
                        className={`w-3.5 h-3.5 ${
                          voiceMode === 'handsfree' ? 'animate-pulse text-[#FFD54F]' : 'text-[#FFB000]'
                        }`}
                      />
                      <span>
                        {voiceMode === 'handsfree' ? 'Hands-Free: ON' : 'Hands-Free Mode'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setVoiceFeedbackEnabled((v) => !v)}
                      className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                        voiceFeedbackEnabled
                          ? 'bg-[#FFB000]/15 border-[#FFB000]/45 text-[#FFD54F]'
                          : 'bg-[#07080A]/60 border-[#8C5E1A]/40 text-[#9CA3AF] hover:text-[#F5F2EB]'
                      }`}
                      title={
                        voiceFeedbackEnabled
                          ? 'Spoken voice confirmation ON'
                          : 'Spoken voice confirmation OFF'
                      }
                    >
                      {voiceFeedbackEnabled ? (
                        <Volume2 className="w-4 h-4" />
                      ) : (
                        <VolumeX className="w-4 h-4" />
                      )}
                    </button>

                    {onOpenLiveVoice && (
                      <button
                        type="button"
                        onClick={() => {
                          stopVoiceRecognition();
                          audioManager.playHudChirp('startup');
                          onOpenLiveVoice();
                        }}
                        className="px-3 py-1.5 rounded-xl hud-glass-subtle border border-[#FFB000]/45 hover:border-[#FFD54F] text-[#F5F2EB] hover:text-[#FFD54F] text-xs font-mono-hud flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                        title="Talk conversationally with J.A.R.V.I.S. over Gemini Live WebSocket"
                      >
                        <Radio className="w-3.5 h-3.5 text-[#FFB000]" />
                        <span>Live Voice HUD</span>
                      </button>
                    )}
                  </div>
                </div>

                {(voiceTranscript || voiceActionLabel || voiceError) ? (
                  <div
                    className={`px-3 py-2 rounded-xl text-xs font-mono-hud flex flex-wrap items-center justify-between gap-2 ${
                      voiceError
                        ? 'bg-[#FF3B30]/15 border border-[#FF3B30]/50 text-[#FF3B30]'
                        : 'bg-[#07080A]/75 border border-[#FFB000]/30 text-[#F5F2EB]'
                    }`}
                  >
                    <span className="truncate">
                      {voiceError
                        ? voiceError
                        : voiceTranscript
                        ? `Heard: "${voiceTranscript}"`
                        : voiceActionLabel}
                    </span>
                    {voiceActionLabel && voiceTranscript && !voiceError && (
                      <span className="text-[#FFD54F] shrink-0">
                        {voiceActionLabel}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="text-[11px] font-mono-hud text-[#9CA3AF] flex flex-wrap gap-x-3 gap-y-1">
                    <span>Try saying:</span>
                    <span className="text-[#FFD54F]">&ldquo;Open Netflix&rdquo;</span>
                    <span className="text-[#FFD54F]">&ldquo;Volume up 4&rdquo;</span>
                    <span className="text-[#FFD54F]">&ldquo;Pause&rdquo;</span>
                    <span className="text-[#FFD54F]">&ldquo;HDMI 2&rdquo;</span>
                    <span className="text-[#FFD54F]">&ldquo;Down&rdquo; / &ldquo;Select&rdquo;</span>
                    <span className="text-[#FFD54F]">&ldquo;Go home and mute&rdquo;</span>
                  </div>
                )}
              </div>

              {/* Remote Control Layout */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left Column: Power, D-Pad & Navigation */}
                <div className="lg:col-span-6 p-4 rounded-2xl bg-[#12141A]/75 border border-[#FFB000]/25 space-y-4">
                  {/* Top System Bar */}
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => sendCmd('power')}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FF3B30]/20 hover:bg-[#FF3B30]/35 border border-[#FF3B30]/60 text-[#FF3B30] text-xs font-mono-hud font-bold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Power className="w-4 h-4" />
                      <span>Power</span>
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => sendCmd('wakeup')}
                        className="px-3 py-2 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#F5F2EB] text-xs font-mono-hud whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Wake
                      </button>
                      <button
                        type="button"
                        onClick={() => sendCmd('input')}
                        className="px-3 py-2 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#F5F2EB] text-xs font-mono-hud whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Input
                      </button>
                      <button
                        type="button"
                        onClick={() => sendCmd('settings')}
                        className="p-2 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#F5F2EB] cursor-pointer"
                        title="TV Settings"
                      >
                        <Settings className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Circular D-Pad */}
                  <div className="flex items-center justify-center py-2">
                    <div className="grid grid-cols-3 gap-2.5 w-52">
                      <div />
                      <button
                        type="button"
                        onClick={() => sendCmd('up')}
                        className="h-14 rounded-2xl hud-glass-subtle border border-[#FFB000]/35 hover:bg-[#FFB000]/20 hover:border-[#FFD54F] flex items-center justify-center text-[#F5F2EB] hover:text-[#FFD54F] transition-colors cursor-pointer"
                        aria-label="Navigate Up"
                      >
                        <ChevronUp className="w-6 h-6" />
                      </button>
                      <div />

                      <button
                        type="button"
                        onClick={() => sendCmd('left')}
                        className="h-14 rounded-2xl hud-glass-subtle border border-[#FFB000]/35 hover:bg-[#FFB000]/20 hover:border-[#FFD54F] flex items-center justify-center text-[#F5F2EB] hover:text-[#FFD54F] transition-colors cursor-pointer"
                        aria-label="Navigate Left"
                      >
                        <ChevronLeft className="w-6 h-6" />
                      </button>
                      <button
                        type="button"
                        onClick={() => sendCmd('ok')}
                        className="h-14 rounded-2xl bg-[#FFB000]/25 hover:bg-[#FFB000]/40 border border-[#FFD54F]/75 text-[#FFD54F] font-bold text-xs font-mono-hud flex items-center justify-center transition-colors cursor-pointer shadow-[0_0_12px_rgba(255,176,0,0.3)]"
                      >
                        OK
                      </button>
                      <button
                        type="button"
                        onClick={() => sendCmd('right')}
                        className="h-14 rounded-2xl hud-glass-subtle border border-[#FFB000]/35 hover:bg-[#FFB000]/20 hover:border-[#FFD54F] flex items-center justify-center text-[#F5F2EB] hover:text-[#FFD54F] transition-colors cursor-pointer"
                        aria-label="Navigate Right"
                      >
                        <ChevronRight className="w-6 h-6" />
                      </button>

                      <div />
                      <button
                        type="button"
                        onClick={() => sendCmd('down')}
                        className="h-14 rounded-2xl hud-glass-subtle border border-[#FFB000]/35 hover:bg-[#FFB000]/20 hover:border-[#FFD54F] flex items-center justify-center text-[#F5F2EB] hover:text-[#FFD54F] transition-colors cursor-pointer"
                        aria-label="Navigate Down"
                      >
                        <ChevronDown className="w-6 h-6" />
                      </button>
                      <div />
                    </div>
                  </div>

                  {/* Primary Navigation Row */}
                  <div className="grid grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() => sendCmd('back')}
                      className="py-2.5 px-2 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#F5F2EB] text-xs font-mono-hud flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => sendCmd('home')}
                      className="py-2.5 px-2 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#F5F2EB] text-xs font-mono-hud flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Home className="w-3.5 h-3.5" />
                      <span>Home</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => sendCmd('menu')}
                      className="py-2.5 px-2 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#F5F2EB] text-xs font-mono-hud flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Menu className="w-3.5 h-3.5" />
                      <span>Menu</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => sendCmd('all_apps')}
                      className="py-2.5 px-2 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#F5F2EB] text-xs font-mono-hud flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Grid className="w-3.5 h-3.5" />
                      <span>Apps</span>
                    </button>
                  </div>

                  {/* HDMI Inputs */}
                  <div className="grid grid-cols-4 gap-2 pt-1">
                    {(['hdmi_1', 'hdmi_2', 'hdmi_3', 'hdmi_4'] as const).map(
                      (hdmi, idx) => (
                        <button
                          key={hdmi}
                          type="button"
                          onClick={() => sendCmd(hdmi)}
                          className="py-2 px-2 rounded-xl bg-[#07080A]/65 border border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#9CA3AF] hover:text-[#FFD54F] text-xs font-mono-hud flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer tabular-nums"
                        >
                          <Monitor className="w-3 h-3" />
                          <span>HDMI {idx + 1}</span>
                        </button>
                      )
                    )}
                  </div>
                </div>

                {/* Right Column: Volume, Media Playback, Apps & Channel */}
                <div className="lg:col-span-6 space-y-4">
                  {/* Volume & Channel Controls */}
                  <div className="p-4 rounded-2xl bg-[#12141A]/75 border border-[#FFB000]/25 space-y-3">
                    <div className="text-xs font-mono-hud text-[#FFD54F] font-semibold">
                      Audio &amp; Channels
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => sendCmd('volume_down')}
                        className="py-2.5 px-3 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#F5F2EB] text-xs font-mono-hud flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Volume1 className="w-4 h-4" />
                        <span>Vol -</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => sendCmd('mute')}
                        className="py-2.5 px-3 rounded-xl hud-glass-subtle border border-[#FFB000]/45 hover:border-[#FFD54F] text-[#FFD54F] text-xs font-mono-hud flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <VolumeX className="w-4 h-4" />
                        <span>Mute</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => sendCmd('volume_up')}
                        className="py-2.5 px-3 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#F5F2EB] text-xs font-mono-hud flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Volume2 className="w-4 h-4" />
                        <span>Vol +</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-12 gap-2">
                      <button
                        type="button"
                        onClick={() => sendCmd('channel_down')}
                        className="col-span-3 py-2 px-2 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#F5F2EB] text-xs font-mono-hud whitespace-nowrap cursor-pointer"
                      >
                        CH -
                      </button>
                      <button
                        type="button"
                        onClick={() => sendCmd('channel_up')}
                        className="col-span-3 py-2 px-2 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#F5F2EB] text-xs font-mono-hud whitespace-nowrap cursor-pointer"
                      >
                        CH +
                      </button>
                      <form
                        onSubmit={handleTuneChannel}
                        className="col-span-6 flex items-center gap-1.5"
                      >
                        <input
                          type="text"
                          value={channelInput}
                          onChange={(e) =>
                            setChannelInput(e.target.value.replace(/[^0-9]/g, ''))
                          }
                          placeholder="Ch #"
                          className="hud-glass-input w-full px-2.5 py-2 rounded-xl text-xs font-mono-hud text-[#F5F2EB] tabular-nums placeholder:text-[#9CA3AF]/50"
                        />
                        <button
                          type="submit"
                          disabled={!channelInput}
                          className="px-3 py-2 rounded-xl bg-[#FFB000]/25 hover:bg-[#FFB000]/40 disabled:opacity-40 border border-[#FFB000]/50 text-[#FFD54F] text-xs font-mono-hud whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Tune
                        </button>
                      </form>
                    </div>
                  </div>

                  {/* Media Transport */}
                  <div className="p-4 rounded-2xl bg-[#12141A]/75 border border-[#FFB000]/25 space-y-3">
                    <div className="text-xs font-mono-hud text-[#FFD54F] font-semibold">
                      Media Playback
                    </div>
                    <div className="grid grid-cols-6 gap-1.5">
                      <button
                        type="button"
                        onClick={() => sendCmd('previous')}
                        className="py-2.5 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#F5F2EB] flex items-center justify-center cursor-pointer"
                        title="Previous"
                      >
                        <SkipBack className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => sendCmd('rewind')}
                        className="py-2.5 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#F5F2EB] flex items-center justify-center cursor-pointer"
                        title="Rewind"
                      >
                        <Rewind className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => sendCmd('play')}
                        className="py-2.5 rounded-xl bg-[#FFB000]/20 border border-[#FFB000]/50 hover:bg-[#FFB000]/35 text-[#FFD54F] flex items-center justify-center cursor-pointer"
                        title="Play"
                      >
                        <Play className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => sendCmd('pause')}
                        className="py-2.5 rounded-xl bg-[#FFB000]/20 border border-[#FFB000]/50 hover:bg-[#FFB000]/35 text-[#FFD54F] flex items-center justify-center cursor-pointer"
                        title="Pause"
                      >
                        <Pause className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => sendCmd('fast_forward')}
                        className="py-2.5 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#F5F2EB] flex items-center justify-center cursor-pointer"
                        title="Fast Forward"
                      >
                        <FastForward className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => sendCmd('next')}
                        className="py-2.5 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFD54F] text-[#F5F2EB] flex items-center justify-center cursor-pointer"
                        title="Next"
                      >
                        <SkipForward className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* TV App Launcher */}
                  <div className="p-4 rounded-2xl bg-[#12141A]/75 border border-[#FFB000]/25 space-y-3">
                    <div className="text-xs font-mono-hud text-[#FFD54F] font-semibold">
                      Launch TV Apps
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {QUICK_APPS.map((app) => (
                        <button
                          key={app.id}
                          type="button"
                          onClick={() => sendCmd('app', { app: app.id })}
                          className="px-2.5 py-2 rounded-xl hud-glass-subtle border border-[#8C5E1A]/45 hover:border-[#FFD54F] hover:bg-[#FFB000]/15 text-[#F5F2EB] text-xs font-mono-hud transition-colors whitespace-nowrap truncate cursor-pointer"
                        >
                          {app.label}
                        </button>
                      ))}
                    </div>

                    <form
                      onSubmit={handleLaunchCustomLink}
                      className="flex items-center gap-2 pt-1"
                    >
                      <input
                        type="text"
                        value={customAppLink}
                        onChange={(e) => setCustomAppLink(e.target.value)}
                        placeholder="Custom deep link (https://...)"
                        className="hud-glass-input flex-1 px-3 py-2 rounded-xl text-xs font-mono-hud text-[#F5F2EB] placeholder:text-[#9CA3AF]/50"
                      />
                      <button
                        type="submit"
                        disabled={!customAppLink.trim()}
                        className="px-3.5 py-2 rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-40 text-[#07080A] font-bold text-xs font-mono-hud flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Launch</span>
                      </button>
                    </form>
                  </div>
                </div>
              </div>
            </>
          ) : (
            /* Standalone Node.js Server Script View */
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-[#12141A]/80 border border-[#FFB000]/30 space-y-2.5 text-xs font-mono-hud text-[#F5F2EB]">
                <div className="font-bold text-[#FFD54F]">
                  Run Standalone Node.js WebSocket Bridge on Your Local Wi-Fi
                </div>
                <p className="text-[#9CA3AF] leading-relaxed font-sans text-sm">
                  Because Android TVs only accept remote connections from devices on the same local Wi-Fi network (TCP ports 6466 and 6467), run this Node.js script on any computer on your home network and point J.A.R.V.I.S. to its WebSocket URL.
                </p>
                <div className="p-3 rounded-xl bg-[#07080A]/80 border border-[#8C5E1A]/40 text-[#FFB000] space-y-1">
                  <div>1. npm install androidtv-remote ws</div>
                  <div>2. TV_HOST=192.168.1.50 node android-tv-ws-server.mjs</div>
                  <div>3. Connect J.A.R.V.I.S. to ws://localhost:8765 (or your LAN/tunnel URL)</div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCopyScript}
                    disabled={!serverScript}
                    className="px-3.5 py-2 rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-40 text-[#07080A] font-bold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedScript ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedScript ? 'Copied' : 'Copy Script'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadScript}
                    disabled={!serverScript}
                    className="px-3.5 py-2 rounded-xl hud-glass-subtle border border-[#FFB000]/45 hover:border-[#FFD54F] text-[#F5F2EB] font-semibold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download .mjs</span>
                  </button>
                </div>
              </div>

              <div className="rounded-2xl overflow-hidden border border-[#8C5E1A]/40 bg-[#07080A]">
                <div className="px-4 py-2.5 border-b border-[#8C5E1A]/40 bg-[#12141A]/80 flex items-center justify-between text-xs font-mono-hud text-[#FFD54F]">
                  <span>scripts/android-tv-ws-server.mjs</span>
                  <span className="text-[#9CA3AF]">Node.js ESM · androidtv-remote + ws</span>
                </div>
                <pre className="p-4 overflow-x-auto max-h-[42vh] text-xs font-mono text-[#F5F2EB]/90 leading-relaxed">
                  <code>{serverScript || 'Loading server script...'}</code>
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
