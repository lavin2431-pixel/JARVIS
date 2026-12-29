import React, { useEffect, useState } from 'react';
import { audioManager } from '../utils/audio';
import { ShieldAlert, ZapOff, Power, RefreshCw, AlertTriangle, Terminal } from 'lucide-react';

interface WorkstationShutdownModalProps {
  isOpen: boolean;
  reason?: string;
  onReboot: () => void;
}

export const WorkstationShutdownModal: React.FC<WorkstationShutdownModalProps> = ({
  isOpen,
  reason = 'Avada Kedavra emergency override protocol',
  onReboot,
}) => {
  const [countdown, setCountdown] = useState<number>(3);
  const [isFullyPoweredDown, setIsFullyPoweredDown] = useState<boolean>(false);
  const [isRebooting, setIsRebooting] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) {
      setCountdown(3);
      setIsFullyPoweredDown(false);
      setIsRebooting(false);
      return;
    }

    // Play alert and shutdown FX
    audioManager.playHudChirp('alert');
    audioManager.playHudChirp('startup');

    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setIsFullyPoweredDown(true);
          return 0;
        }
        audioManager.playHudChirp('click');
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isOpen]);

  const handleRebootClick = () => {
    setIsRebooting(true);
    audioManager.playHudChirp('startup');
    setTimeout(() => {
      setIsRebooting(false);
      onReboot();
    }, 1400);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#07080A]/95 backdrop-blur-2xl animate-in fade-in duration-300 font-mono-hud text-[#F5F2EB] p-4 sm:p-8 select-none">
      {/* Background pulsating crimson grid */}
      <div className="absolute inset-0 bg-[radial-gradient(#FF3B30_1px,transparent_1px)] [background-size:20px_20px] opacity-20 pointer-events-none" />

      {/* Shutdown HUD Box */}
      <div className="relative max-w-xl w-full rounded-2xl bg-[#12141A]/90 backdrop-blur-[14px] border-2 border-[#FF3B30]/80 shadow-[0_0_70px_rgba(255,59,48,0.45)] p-6 sm:p-8 text-center overflow-hidden">
        {/* Animated Scanline Overlay */}
        <div className="absolute inset-0 bg-gradient-to-b from-[#FF3B30]/10 via-transparent to-[#07080A]/80 pointer-events-none" />

        {/* Header alert */}
        <div className="flex items-center justify-center space-x-2 text-[#FF3B30] mb-4 animate-pulse">
          <ShieldAlert className="w-8 h-8 text-[#FF3B30]" />
          <span className="text-sm font-bold tracking-widest uppercase">
            STARK WORKSTATION CRITICAL OVERRIDE
          </span>
          <AlertTriangle className="w-8 h-8 text-[#FF3B30]" />
        </div>

        {/* Spell title */}
        <h1 className="text-2xl sm:text-3xl font-black text-[#FF3B30] tracking-wider mb-2 font-mono-hud drop-shadow-[0_0_15px_rgba(255,59,48,0.7)]">
          AVADA KEDAVRA DETECTED
        </h1>

        <p className="text-xs sm:text-sm text-[#9CA3AF] mb-6 max-w-md mx-auto">
          {reason.toUpperCase()} • NEURAL MATRIX DISCONNECTING • CORE ARC REACTOR DISCHARGING
        </p>

        {/* Shutdown Countdown / State */}
        {!isFullyPoweredDown ? (
          <div className="my-8 flex flex-col items-center justify-center space-y-4">
            <div className="relative w-28 h-28 rounded-full border-4 border-[#FF3B30]/45 flex items-center justify-center animate-pulse shadow-[0_0_30px_rgba(255,59,48,0.4)]">
              <span className="text-5xl font-black text-[#FF3B30] animate-ping absolute">
                {countdown}
              </span>
              <span className="text-5xl font-black text-[#F5F2EB] relative z-10">
                {countdown}
              </span>
            </div>
            <div className="text-xs text-[#FF3B30] font-bold tracking-widest animate-pulse">
              POWERING OFF WORKSTATION HARDWARE...
            </div>
          </div>
        ) : (
          <div className="my-8 flex flex-col items-center justify-center space-y-4 animate-in fade-in duration-500">
            <div className="w-24 h-24 rounded-full bg-[#FF3B30]/15 border-2 border-[#FF3B30]/80 flex items-center justify-center text-[#FF3B30] shadow-[0_0_30px_rgba(255,59,48,0.45)]">
              <ZapOff className="w-12 h-12" />
            </div>
            <div className="text-base font-bold text-[#F5F2EB] tracking-widest">
              STARK OS WORKSTATION IS POWERED OFF
            </div>
            <p className="text-xs text-[#9CA3AF]">
              STANDBY VOLTAGE PRESERVED • CORE SUBSYSTEMS SLEEPING
            </p>
          </div>
        )}

        {/* Telemetry Log */}
        <div className="p-3 rounded-xl bg-[#07080A]/80 border border-[#FF3B30]/35 text-left text-[11px] text-[#9CA3AF] font-mono-hud mb-6 space-y-1">
          <div className="flex items-center space-x-1.5 text-[#FF3B30] font-bold">
            <Terminal className="w-3.5 h-3.5" />
            <span>DIAGNOSTIC TERMINATION TRACE:</span>
          </div>
          <div>&gt; SPELL COMMAND: AVADA KEDAVRA</div>
          <div>&gt; ALL AUDIO CONDUITS: MUTED &amp; SEALED</div>
          <div>&gt; ARC REACTOR: POWER FLUX AT 0.00%</div>
          <div>&gt; WORKSTATION STATUS: {isFullyPoweredDown ? 'OFFLINE' : 'POWERING DOWN'}</div>
        </div>

        {/* Action Button */}
        <div className="flex justify-center">
          <button
            onClick={handleRebootClick}
            disabled={isRebooting}
            className="px-6 py-3 rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-black text-sm tracking-wider flex items-center space-x-2 transition-all shadow-[0_0_25px_rgba(255,176,0,0.45)] disabled:opacity-50 cursor-pointer"
          >
            {isRebooting ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin text-[#07080A]" />
                <span>RE-ENERGIZING WORKSTATION...</span>
              </>
            ) : (
              <>
                <Power className="w-4 h-4 text-[#07080A]" />
                <span>REBOOT &amp; POWER ON STARK OS</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
