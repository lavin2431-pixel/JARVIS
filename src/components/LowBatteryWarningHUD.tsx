import React, { useEffect, useState } from 'react';
import { batteryMonitor, BatteryState } from '../utils/batteryMonitor';
import { audioManager } from '../utils/audio';
import {
  BatteryWarning,
  BatteryCharging,
  Zap,
  Volume2,
  VolumeX,
  X,
  Play,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';

interface LowBatteryWarningHUDProps {
  onOpenDiagnostics?: () => void;
}

export const LowBatteryWarningHUD: React.FC<LowBatteryWarningHUDProps> = ({ onOpenDiagnostics }) => {
  const [batteryState, setBatteryState] = useState<BatteryState>(batteryMonitor.getBatteryState());
  const [alertMessage, setAlertMessage] = useState<string>('');
  const [isBannerVisible, setIsBannerVisible] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isTestMode, setIsTestMode] = useState<boolean>(false);

  useEffect(() => {
    // Subscribe to battery status changes
    const unsubState = batteryMonitor.onStateChange((state) => {
      setBatteryState(state);
      if (state.level <= 20 && !state.charging) {
        setIsBannerVisible(true);
      } else if (state.charging) {
        // Auto-dismiss banner after 4 seconds when charging begins
        setTimeout(() => {
          setIsBannerVisible(false);
          setIsTestMode(false);
        }, 4000);
      }
    });

    // Subscribe to voice alert events
    const unsubAlert = batteryMonitor.subscribe((state, message) => {
      setBatteryState(state);
      setAlertMessage(message);
      setIsBannerVisible(true);
    });

    // Initial check
    const initial = batteryMonitor.getBatteryState();
    if (initial.level <= 20 && !initial.charging) {
      setIsBannerVisible(true);
      setAlertMessage(
        `Warning, Sir. Primary power reserves are at ${initial.level}%. Please connect power conduit to maintain workstation telemetry.`
      );
    }

    return () => {
      unsubState();
      unsubAlert();
    };
  }, []);

  const handleTestAlert = () => {
    setIsTestMode(true);
    setIsBannerVisible(true);
    batteryMonitor.simulateLowBatteryTest(18);
  };

  const handleSimulateCharge = () => {
    batteryMonitor.speakPowerConnectedAlert();
    setTimeout(() => {
      batteryMonitor.resetSimulatedState();
      setIsTestMode(false);
      setIsBannerVisible(false);
    }, 3500);
  };

  const handleDismiss = () => {
    setIsBannerVisible(false);
    audioManager.playHudChirp('click');
  };

  const handleToggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    batteryMonitor.setMuted(next);
    audioManager.playHudChirp('click');
  };

  if (!isBannerVisible) return null;

  return (
    <aside
      aria-label="Critical power telemetry banner"
      className="fixed top-16 left-1/2 -translate-x-1/2 z-40 w-[94%] max-w-xl animate-in slide-in-from-top-4 duration-300 pointer-events-auto"
    >
      <div className="relative rounded-2xl bg-[#12141A]/90 backdrop-blur-[14px] border-2 border-[#FF3B30]/80 shadow-[0_0_40px_rgba(255,59,48,0.4)] p-4 sm:p-5 text-[#F5F2EB] font-mono-hud overflow-hidden">
        {/* Animated Scanline overlay */}
        <div className="absolute inset-0 bg-gradient-to-b from-[#FF3B30]/10 via-transparent to-[#07080A]/60 pointer-events-none" />

        {/* Top telemetry bar */}
        <div className="flex items-center justify-between gap-2 border-b border-[#FF3B30]/35 pb-2.5 mb-3">
          <div className="flex items-center space-x-2">
            <div className="w-8 h-8 rounded-lg bg-[#FF3B30]/15 border border-[#FF3B30]/60 flex items-center justify-center animate-pulse">
              <BatteryWarning className="w-5 h-5 text-[#FF3B30]" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="text-xs font-bold text-[#F5F2EB] tracking-wider">
                  JARVIS POWER DIRECTIVE
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#FF3B30]/25 border border-[#FF3B30]/60 text-[#FF3B30] font-bold animate-pulse">
                  CRITICAL &lt; 20%
                </span>
                {isTestMode && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#FFB000]/20 border border-[#FFB000]/50 text-[#FFD54F]">
                    SIMULATION MODE
                  </span>
                )}
              </div>
              <p className="text-[10px] text-[#9CA3AF]">
                MONITORING SYSTEM BATTERY VIA PROACTIVE VOICE PROTOCOL
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-1">
            <button
              onClick={handleToggleMute}
              className="p-1.5 rounded-lg bg-[#07080A]/70 hover:bg-[#FF3B30]/15 border border-[#FF3B30]/40 text-[#FF3B30] transition-colors cursor-pointer"
              title={isMuted ? 'Unmute Jarvis Voice Alerts' : 'Mute Voice Alerts'}
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-[#FF3B30]" />}
            </button>
            <button
              onClick={handleDismiss}
              className="p-1.5 rounded-lg bg-[#07080A]/70 hover:bg-[#FF3B30]/15 border border-[#FF3B30]/40 text-[#FF3B30] transition-colors cursor-pointer"
              title="Acknowledge Alert"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Battery Level Visual Gauge */}
        <div className="space-y-1.5 mb-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#FF3B30] flex items-center space-x-1.5 font-bold">
              <Zap className="w-3.5 h-3.5 text-[#FF3B30] animate-bounce" />
              <span>CURRENT CELL LEVEL:</span>
            </span>
            <span className="text-sm font-bold text-[#F5F2EB] font-mono-hud tracking-widest">
              {batteryState.level}% {batteryState.charging ? '(CHARGING)' : '(DISCHARGING)'}
            </span>
          </div>

          <div className="h-3 w-full rounded-full bg-[#07080A] border border-[#FF3B30]/45 p-0.5 overflow-hidden flex items-center">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#FF3B30] to-[#FFB000] transition-all duration-500 shadow-[0_0_12px_rgba(255,59,48,0.75)]"
              style={{ width: `${Math.max(5, Math.min(100, batteryState.level))}%` }}
            />
          </div>
        </div>

        {/* Alert Speech Transcript */}
        <div className="p-3 rounded-xl bg-[#07080A]/80 border border-[#FF3B30]/35 text-xs text-[#F5F2EB]/90 leading-relaxed mb-3">
          <div className="flex items-center space-x-2 text-[#FF3B30] font-bold mb-1">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>JARVIS VOCAL TRANSMISSION:</span>
          </div>
          <p className="italic">
            "{alertMessage || `Warning, Sir. Primary power reserves have dropped to ${batteryState.level} percent. Please connect your power conduit immediately.`}"
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center space-x-2">
            <button
              onClick={handleTestAlert}
              className="px-3 py-1.5 rounded-lg bg-[#FF3B30] hover:bg-[#FF3B30]/90 text-[#F5F2EB] font-bold text-xs flex items-center space-x-1.5 transition-all shadow-[0_0_12px_rgba(255,59,48,0.45)] cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>REPLAY VOICE ALERT</span>
            </button>

            {isTestMode && (
              <button
                onClick={handleSimulateCharge}
                className="px-3 py-1.5 rounded-lg bg-[#FFB000]/15 hover:bg-[#FFB000]/25 border border-[#FFB000]/45 text-[#FFD54F] text-xs flex items-center space-x-1.5 transition-colors cursor-pointer"
              >
                <BatteryCharging className="w-3.5 h-3.5 text-[#FFB000]" />
                <span>CONNECT CONDUIT (SIMULATE)</span>
              </button>
            )}
          </div>

          <div className="flex items-center space-x-2">
            {onOpenDiagnostics && (
              <button
                onClick={() => {
                  onOpenDiagnostics();
                  setIsBannerVisible(false);
                }}
                className="text-xs text-[#FFD54F] hover:text-[#F5F2EB] underline decoration-[#FFB000]/50 cursor-pointer"
              >
                Open Full Diagnostics
              </button>
            )}
            <button
              onClick={handleDismiss}
              className="px-3 py-1.5 rounded-lg bg-[#07080A] hover:bg-[#FF3B30]/15 border border-[#FF3B30]/45 text-[#F5F2EB] text-xs transition-colors cursor-pointer"
            >
              ACKNOWLEDGE
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};
