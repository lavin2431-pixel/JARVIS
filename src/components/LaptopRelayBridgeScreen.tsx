import React, { useEffect, useState } from 'react';
import {
  Laptop,
  Smartphone,
  RefreshCw,
  ShieldCheck,
  AlertCircle,
  Loader2,
  ExternalLink,
  Radio,
  Link2,
} from 'lucide-react';
import {
  laptopBridgeClient,
  LaptopBridgeSnapshot,
  getLocalWindowBridgeUrl,
} from '../utils/laptopBridge';
import {
  androidBridgeClient,
  getAndroidLocalWindowBridgeUrl,
} from '../utils/androidBridge';

interface LaptopRelayBridgeScreenProps {
  tokenFromUrl: string;
  mode?: 'laptop' | 'android';
}

export const LaptopRelayBridgeScreen: React.FC<LaptopRelayBridgeScreenProps> = ({
  tokenFromUrl,
  mode = 'laptop',
}) => {
  const isAndroid = mode === 'android';
  const activeClient = isAndroid ? androidBridgeClient : laptopBridgeClient;

  const [snapshot, setSnapshot] = useState<LaptopBridgeSnapshot>(() =>
    activeClient.getSnapshot()
  );
  const [retrying, setRetrying] = useState(false);
  const [showBypassHint, setShowBypassHint] = useState(false);

  useEffect(() => {
    const unsub = activeClient.subscribe(setSnapshot);
    activeClient.startDedicatedRelayMode(tokenFromUrl);
    const hintTimer = setTimeout(() => setShowBypassHint(true), 2200);
    return () => {
      clearTimeout(hintTimer);
      unsub();
      activeClient.stopDedicatedRelayMode();
    };
  }, [tokenFromUrl, activeClient]);

  const isLocalOk = snapshot.localRelayStatus === 'connected';
  const isCloudOk = snapshot.wsStatus === 'connected';
  const isFullyOnline = isLocalOk && isCloudOk;
  const localWindowBridgeUrl = tokenFromUrl
    ? isAndroid
      ? getAndroidLocalWindowBridgeUrl(tokenFromUrl)
      : getLocalWindowBridgeUrl(tokenFromUrl)
    : '';
  const portLabel = isAndroid ? '47822' : '47821';
  const deviceDisplayName = isAndroid
    ? snapshot.info.deviceModel || snapshot.info.hostname || 'Your Android Device'
    : snapshot.info.hostname || 'Your Laptop';

  const handleRetry = async () => {
    setRetrying(true);
    await activeClient.startDedicatedRelayMode(tokenFromUrl);
    setRetrying(false);
  };

  return (
    <div className="min-h-screen w-full bg-[#07080A] text-[#F5F2EB] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg hud-glass-modal glass-sheen rounded-3xl p-6 sm:p-7 space-y-5 border border-[#FFB000]/25">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#FFB000]/15 border border-[#FFB000]/40 flex items-center justify-center shrink-0">
            {isAndroid ? (
              <Smartphone className="w-6 h-6 text-[#FFB000]" />
            ) : (
              <Laptop className="w-6 h-6 text-[#FFB000]" />
            )}
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold text-[#FFD54F] truncate">
              {isAndroid
                ? 'J.A.R.V.I.S. Android Phone & Tab Bridge'
                : 'J.A.R.V.I.S. Laptop Bridge Tab'}
            </h1>
            <p className="text-xs text-[#9CA3AF]">
              {isAndroid
                ? 'Links your Android ADB / Termux automation script securely to J.A.R.V.I.S.'
                : 'Links your Windows/macOS automation script cleanly to J.A.R.V.I.S.'}
            </p>
          </div>
        </div>

        {/* Status Card */}
        <div
          className={`p-4 rounded-2xl border flex items-start gap-3 ${
            isFullyOnline
              ? 'bg-emerald-500/10 border-emerald-400/40 text-emerald-200'
              : snapshot.relayError || snapshot.tokenMismatch
              ? 'bg-[#FF3B30]/15 border-[#FF3B30]/45 text-[#FF8A80]'
              : 'bg-[#FFB000]/10 border-[#FFB000]/35 text-[#FFD54F]'
          }`}
        >
          {isFullyOnline ? (
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          ) : snapshot.relayError || snapshot.tokenMismatch ? (
            <AlertCircle className="w-5 h-5 text-[#FF8A80] shrink-0 mt-0.5" />
          ) : (
            <Loader2 className="w-5 h-5 text-[#FFB000] animate-spin shrink-0 mt-0.5" />
          )}

          <div className="space-y-1 min-w-0 flex-1 text-xs">
            <div className="font-bold text-sm">
              {isFullyOnline
                ? `Connected to ${deviceDisplayName}`
                : snapshot.tokenMismatch
                ? 'Pairing Token Mismatch Detected'
                : isLocalOk
                ? `Local ${isAndroid ? 'Android ADB' : 'Laptop'} Agent Found — Linking to Cloud...`
                : `Waiting for Local ${isAndroid ? 'Android ADB' : 'Laptop'} Agent (127.0.0.1:${portLabel})...`}
            </div>
            <div className="text-current/85 leading-relaxed">
              {isFullyOnline
                ? isAndroid
                  ? 'Touch tap, swipe, hardware keys, app launcher & YouTube auto-player are live across all J.A.R.V.I.S. tabs.'
                  : 'Cursor control, YouTube auto-player, and voice automation are live across all your J.A.R.V.I.S. tabs.'
                : snapshot.relayError
                ? snapshot.relayError
                : showBypassHint
                ? `If your ${isAndroid ? 'Termux / ADB' : 'PowerShell / Terminal'} script is running and Chrome blocks localhost, click "Connect via Local Window Bridge" below!`
                : 'Checking WebSocket & HTTP loopback channels...'}
            </div>
          </div>
        </div>

        {/* Live Telemetry Rows */}
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-[#0B0D12]/80 border border-white/10 space-y-1">
            <div className="text-[11px] text-[#9CA3AF]">
              {isAndroid ? 'Local Android Link' : 'Local Laptop Link'}
            </div>
            <div
              className={`font-semibold flex items-center gap-1.5 ${
                isLocalOk ? 'text-emerald-400' : 'text-[#FFB000]'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              {isLocalOk
                ? `Online (${snapshot.localTransport.toUpperCase()})`
                : snapshot.localRelayStatus === 'connecting'
                ? 'Scanning...'
                : 'Blocked / Offline'}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#0B0D12]/80 border border-white/10 space-y-1">
            <div className="text-[11px] text-[#9CA3AF]">Cloud Neural Sync</div>
            <div
              className={`font-semibold flex items-center gap-1.5 ${
                isCloudOk ? 'text-emerald-400' : 'text-[#FFB000]'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              {isCloudOk
                ? 'Synchronized'
                : snapshot.wsStatus === 'connecting'
                ? 'Connecting...'
                : 'Standby'}
            </div>
          </div>
        </div>

        {isLocalOk && (
          <div className="px-3.5 py-2.5 rounded-xl bg-[#0B0D12]/60 border border-white/10 text-xs text-[#9CA3AF] flex flex-wrap items-center justify-between gap-2 tabular-nums">
            <span>
              Device:{' '}
              <strong className="text-[#F5F2EB]">{deviceDisplayName}</strong>
            </span>
            <span>
              Screen:{' '}
              <strong className="text-[#F5F2EB]">
                {snapshot.info.screenWidth}x{snapshot.info.screenHeight}
              </strong>
            </span>
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          {!isLocalOk && localWindowBridgeUrl && (
            <a
              href={localWindowBridgeUrl}
              target={isAndroid ? 'jarvis_android_bridge' : 'jarvis_local_bridge'}
              rel="opener"
              className="px-4 py-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 text-xs font-bold flex items-center gap-2 cursor-pointer"
            >
              <Link2 className="w-4 h-4 text-emerald-400" />
              Connect via Local Window Bridge
            </a>
          )}

          <button
            type="button"
            onClick={handleRetry}
            disabled={retrying}
            className="px-4 py-2.5 rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-60 text-[#07080A] text-xs font-bold flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${retrying ? 'animate-spin' : ''}`} />
            {isFullyOnline ? 'Refresh Bridge' : 'Retry Scan'}
          </button>

          <a
            href="/"
            className="px-4 py-2.5 rounded-xl hud-glass-button text-[#FFD54F] text-xs font-semibold flex items-center gap-2"
          >
            <ExternalLink className="w-4 h-4" />
            Open Full J.A.R.V.I.S. Here
          </a>
        </div>

        {/* Live Diagnostics */}
        {snapshot.diagnosticLog.length > 0 && (
          <div className="p-3 rounded-xl bg-[#0B0D12]/80 border border-white/10 space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Bridge Diagnostics
            </div>
            <div className="max-h-24 overflow-y-auto space-y-0.5 font-mono text-[11px] text-[#9CA3AF]">
              {snapshot.diagnosticLog.slice(0, 6).map((line, i) => (
                <div key={i} className="truncate">
                  {line}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
