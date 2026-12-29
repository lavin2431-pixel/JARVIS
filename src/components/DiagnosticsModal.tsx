import React, { useState, useEffect } from 'react';
import { ArcReactorCore } from './ArcReactorCore';
import { audioManager } from '../utils/audio';
import { getClientSystemTelemetry, SystemTelemetryData } from '../utils/systemTelemetry';
import { batteryMonitor, BatteryState } from '../utils/batteryMonitor';
import {
  X,
  Activity,
  Cpu,
  ShieldCheck,
  Battery,
  BatteryCharging,
  BatteryWarning,
  Clock,
  Calendar,
  HardDrive,
  Wifi,
  Monitor,
  RefreshCw,
  Volume2,
  Play,
  Zap,
} from 'lucide-react';

interface DiagnosticsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DiagnosticsModal: React.FC<DiagnosticsModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [telemetry, setTelemetry] = useState<SystemTelemetryData | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [coreOutput, setCoreOutput] = useState(3.42);
  const [fluxStability, setFluxStability] = useState(99.4);
  const [neuralLatency, setNeuralLatency] = useState(24);

  const fetchTelemetry = async () => {
    setIsRefreshing(true);
    try {
      const data = await getClientSystemTelemetry();
      setTelemetry(data);
    } catch (err) {
      console.error('Failed to update telemetry:', err);
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    fetchTelemetry();

    // Pulse core telemetry & time
    const interval = setInterval(() => {
      setCoreOutput(+(3.4 + Math.random() * 0.15).toFixed(2));
      setFluxStability(+(98.8 + Math.random() * 1.1).toFixed(1));
      setNeuralLatency(Math.floor(18 + Math.random() * 12));
    }, 1200);

    // Refresh system metrics periodically
    const telemetryInterval = setInterval(() => {
      fetchTelemetry();
    }, 5000);

    return () => {
      clearInterval(interval);
      clearInterval(telemetryInterval);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#07080A]/85 backdrop-blur-xl animate-in fade-in duration-200">
      <div className="w-full max-w-2xl hud-glass-modal glass-sheen rounded-3xl border border-[#FFB000]/30 overflow-hidden shadow-[0_25px_60px_rgba(0,0,0,0.85),0_0_30px_rgba(255,176,0,0.3)] flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4.5 border-b border-[#8C5E1A]/40 bg-[#12141A]/60">
          <div className="flex items-center space-x-2.5">
            <Activity className="w-5 h-5 text-[#FFB000]" />
            <div>
              <span className="hud-heading text-sm font-bold text-[#FFD54F] hud-title-glow tracking-wider">
                STARK LIVE COMPUTER TELEMETRY &amp; HARDWARE MATRIX
              </span>
              <p className="text-[10px] text-[#9CA3AF] font-mono-hud">
                LIVE HARDWARE SENSORS • OPERATOR: LAVIN • CLEARANCE LEVEL 9
              </p>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            <button
              onClick={() => {
                audioManager.playHudChirp('click');
                fetchTelemetry();
              }}
              disabled={isRefreshing}
              className="hud-glass-button p-2 rounded-xl text-[#FFB000] hover:text-[#FFD54F]"
              title="Refresh Live Hardware Sensors"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={onClose}
              className="hud-glass-button p-2 rounded-xl text-[#FFB000] hover:text-[#FFD54F]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Top Arc Core Telemetry */}
          <div className="flex items-center justify-between p-4 rounded-2xl hud-glass-card glass-sheen border border-[#FFB000]/25">
            <div className="flex items-center space-x-4">
              <ArcReactorCore size="sm" interactive={false} />
              <div>
                <div className="text-xs font-mono-hud text-[#9CA3AF]">ARC REACTOR CORE OUTPUT</div>
                <div className="text-2xl font-bold font-mono-hud text-[#F5F2EB]">
                  {coreOutput} <span className="text-sm font-normal text-[#FFB000]">GJ/s</span>
                </div>
                <div className="text-[10px] text-[#FFB000] font-mono-hud flex items-center space-x-1 mt-0.5">
                  <ShieldCheck className="w-3 h-3" />
                  <span>CONTAINMENT FIELD: 100% STABLE</span>
                </div>
              </div>
            </div>

            <div className="text-right font-mono-hud">
              <div className="text-xs text-[#9CA3AF]">HARMONIC FLUX</div>
              <div className="text-lg font-bold text-[#FFD54F]">{fluxStability}%</div>
              <div className="text-[10px] text-[#9CA3AF]">{neuralLatency}ms NEURAL PING</div>
            </div>
          </div>

          {/* Real Live Computer Sensor Readings (CPU, Memory, Battery, Time, Date) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono-hud">
            {/* 1. Real Chronometer Time & Date */}
            <div className="p-3.5 rounded-xl hud-glass-subtle border border-[#8C5E1A]/40 hover:border-[#FFB000]/60 transition-colors">
              <div className="flex items-center space-x-1.5 text-[#9CA3AF] text-[11px] mb-1">
                <Clock className="w-3.5 h-3.5 text-[#FFB000]" />
                <span>CHRONOMETER</span>
              </div>
              <div className="text-sm font-bold text-[#F5F2EB]">
                {telemetry?.timeFormatted || 'Scanning...'}
              </div>
              <div className="text-[10px] text-[#9CA3AF] mt-1 truncate">
                {telemetry?.timeZone || 'UTC'}
              </div>
            </div>

            {/* 2. Date */}
            <div className="p-3.5 rounded-xl hud-glass-subtle border border-[#8C5E1A]/40 hover:border-[#FFB000]/60 transition-colors">
              <div className="flex items-center space-x-1.5 text-[#9CA3AF] text-[11px] mb-1">
                <Calendar className="w-3.5 h-3.5 text-[#FFD54F]" />
                <span>SYSTEM DATE</span>
              </div>
              <div className="text-sm font-bold text-[#F5F2EB] truncate">
                {telemetry ? new Date().toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : 'Scanning...'}
              </div>
              <div className="text-[10px] text-[#9CA3AF] mt-1 truncate">
                {telemetry ? new Date().toLocaleDateString([], { weekday: 'long' }) : 'Temporal Link'}
              </div>
            </div>

            {/* 3. Real CPU Cores & Threading */}
            <div className="p-3.5 rounded-xl hud-glass-subtle border border-[#8C5E1A]/40 hover:border-[#FFB000]/60 transition-colors">
              <div className="flex items-center space-x-1.5 text-[#9CA3AF] text-[11px] mb-1">
                <Cpu className="w-3.5 h-3.5 text-[#FFB000]" />
                <span>LOGICAL CPU</span>
              </div>
              <div className="text-sm font-bold text-[#F5F2EB]">
                {telemetry ? `${telemetry.logicalCpuCores} THREADS` : 'Scanning...'}
              </div>
              <div className="text-[10px] text-[#FFB000] mt-1 truncate">
                {telemetry?.serverHost?.cpuCores ? `${telemetry.serverHost.cpuCores} CORE HOST` : 'ACTIVE CORES'}
              </div>
            </div>

            {/* 4. Real Battery Status */}
            <div className="p-3.5 rounded-xl hud-glass-subtle border border-[#8C5E1A]/40 hover:border-[#FFB000]/60 transition-colors">
              <div className="flex items-center space-x-1.5 text-[#9CA3AF] text-[11px] mb-1">
                {telemetry?.batteryCharging ? (
                  <BatteryCharging className="w-3.5 h-3.5 text-[#FFD54F] animate-pulse" />
                ) : (
                  <Battery className="w-3.5 h-3.5 text-[#FFB000]" />
                )}
                <span>BATTERY POWER</span>
              </div>
              <div className="text-sm font-bold text-[#F5F2EB]">
                {telemetry?.batteryLevel !== undefined
                  ? `${telemetry.batteryLevel}%`
                  : 'A/C MAINS'}
              </div>
              <div className="text-[10px] text-[#9CA3AF] mt-1">
                {telemetry?.batteryCharging ? 'CHARGING' : telemetry?.batteryLevel !== undefined ? 'DISCHARGING' : 'CONSTANT POWER'}
              </div>
            </div>
          </div>

          {/* Secondary Hardware Conduits (Memory, Platform, Network, Host Server) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs font-mono-hud">
            {/* Memory Matrix */}
            <div className="p-4 rounded-2xl hud-glass-card glass-sheen border border-[#8C5E1A]/40 space-y-2">
              <div className="flex items-center justify-between text-[#FFD54F]">
                <span className="flex items-center space-x-1.5 font-bold">
                  <HardDrive className="w-3.5 h-3.5 text-[#FFB000]" />
                  <span>HARDWARE MEMORY MATRIX</span>
                </span>
                <span className="text-[10px] text-[#9CA3AF]">
                  {telemetry?.deviceMemoryGb ? `~${telemetry.deviceMemoryGb} GB RAM` : 'DYNAMIC ALLOCATION'}
                </span>
              </div>

              {telemetry?.serverHost && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-[#F5F2EB]">
                    <span>Host Server RAM:</span>
                    <span>{telemetry.serverHost.usedMemGb} GB / {telemetry.serverHost.totalMemGb} GB ({telemetry.serverHost.memUsagePercent}%)</span>
                  </div>
                  <div className="w-full bg-[#07080A]/80 h-1.5 rounded-full overflow-hidden border border-[#8C5E1A]/50">
                    <div
                      className="h-full bg-gradient-to-r from-[#8C5E1A] via-[#FFB000] to-[#FFD54F] rounded-full"
                      style={{ width: `${telemetry.serverHost.memUsagePercent}%` }}
                    />
                  </div>
                </div>
              )}

              {telemetry?.jsHeapUsedMb && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-[#F5F2EB]">
                    <span>Browser JS Heap:</span>
                    <span>{telemetry.jsHeapUsedMb} MB / {telemetry.jsHeapLimitMb} MB</span>
                  </div>
                  <div className="w-full bg-[#07080A]/80 h-1.5 rounded-full overflow-hidden border border-[#8C5E1A]/50">
                    <div
                      className="h-full bg-gradient-to-r from-[#8C5E1A] via-[#FFB000] to-[#FFD54F] rounded-full"
                      style={{ width: `${Math.min(100, Math.round((telemetry.jsHeapUsedMb / (telemetry.jsHeapLimitMb || 2048)) * 100))}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Operating Environment & Network */}
            <div className="p-4 rounded-2xl hud-glass-card glass-sheen border border-[#8C5E1A]/40 space-y-2">
              <div className="flex items-center justify-between text-[#FFD54F]">
                <span className="flex items-center space-x-1.5 font-bold">
                  <Monitor className="w-3.5 h-3.5 text-[#FFB000]" />
                  <span>ENVIRONMENT TELEMETRY</span>
                </span>
                <span className={`text-[10px] flex items-center space-x-1 ${telemetry?.online ? 'text-[#FFB000]' : 'text-[#FF3B30]'}`}>
                  <Wifi className="w-3 h-3" />
                  <span>{telemetry?.online ? 'LINK NOMINAL' : 'OFFLINE'}</span>
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] text-[#9CA3AF]">
                <div>
                  <span className="text-[10px] text-[#9CA3AF]/70 block">PLATFORM:</span>
                  <span className="font-semibold text-[#F5F2EB] truncate block">
                    {telemetry?.platform || 'Standard Workstation'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-[#9CA3AF]/70 block">RESOLUTION:</span>
                  <span className="font-semibold text-[#F5F2EB] truncate block">
                    {telemetry?.screenResolution || '1920x1080'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-[#9CA3AF]/70 block">NETWORK TYPE:</span>
                  <span className="font-semibold text-[#F5F2EB] uppercase block">
                    {telemetry?.networkEffectiveType || 'Broadband'} ({telemetry?.networkDownlinkMb || 10} Mbps)
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-[#9CA3AF]/70 block">UPTIME:</span>
                  <span className="font-semibold text-[#F5F2EB] block">
                    {telemetry?.serverHost?.uptimeHours ? `${telemetry.serverHost.uptimeHours} Hours` : 'Online'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Low Battery Voice Alert Protocol Card */}
          <div className="p-3.5 rounded-xl bg-gradient-to-r from-[#FF3B30]/15 via-[#12141A]/85 to-[#07080A]/90 border border-[#FF3B30]/45 font-mono-hud text-xs space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center space-x-2">
                <div className="p-1.5 rounded-lg bg-[#FF3B30]/20 border border-[#FF3B30]/50 text-[#FF3B30]">
                  <BatteryWarning className="w-4 h-4 animate-pulse" />
                </div>
                <div>
                  <span className="font-bold text-[#F5F2EB] tracking-wider">
                    LOW BATTERY PROACTIVE VOICE MONITOR
                  </span>
                  <div className="text-[10px] text-[#9CA3AF]">
                    THRESHOLD: &le; 20% DISCHARGING • JARVIS VOCAL NOTIFICATION ACTIVE
                  </div>
                </div>
              </div>

              <button
                onClick={() => {
                  batteryMonitor.simulateLowBatteryTest(18);
                }}
                className="px-3 py-1.5 rounded-lg bg-[#FF3B30] hover:bg-[#FF3B30]/85 text-[#F5F2EB] font-bold text-xs flex items-center justify-center space-x-1.5 shadow-[0_0_12px_rgba(255,59,48,0.45)] transition-all self-start sm:self-auto"
                title="Test Jarvis Voice Warning Alert"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>TEST JARVIS VOICE ALERT</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] bg-[#07080A]/75 p-2.5 rounded-lg border border-[#FF3B30]/25">
              <div>
                <span className="text-[10px] text-[#9CA3AF] block">CURRENT LEVEL:</span>
                <span className="font-bold text-[#F5F2EB]">
                  {telemetry?.batteryLevel !== undefined ? `${telemetry.batteryLevel}%` : '100%'}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-[#9CA3AF] block">CONDUIT STATE:</span>
                <span className="font-bold text-[#F5F2EB]">
                  {telemetry?.batteryCharging ? 'CHARGING (SECURE)' : 'DISCHARGING (MONITORED)'}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-[#9CA3AF] block">ALERT ACTION:</span>
                <span className="font-bold text-[#FFB000]">
                  VOCAL PUCK / JARVIS SYNTHESIS
                </span>
              </div>
            </div>
          </div>

          {/* Protocol Integrity Bar */}
          <div className="p-3 rounded-lg bg-[#07080A]/75 border border-[#8C5E1A]/40 font-mono-hud text-xs space-y-1.5">
            <div className="flex justify-between text-[#9CA3AF]">
              <span>TELEMETRY STREAM INTEGRITY:</span>
              <span className="font-bold text-[#FFD54F]">100% REAL-TIME SYNCHRONIZED</span>
            </div>
            <div className="w-full bg-[#07080A] h-2 rounded-full overflow-hidden border border-[#8C5E1A]/50">
              <div
                className="h-full bg-gradient-to-r from-[#8C5E1A] via-[#FFB000] to-[#FFD54F] rounded-full shadow-[0_0_10px_rgba(255,176,0,0.75)]"
                style={{ width: '100%' }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
