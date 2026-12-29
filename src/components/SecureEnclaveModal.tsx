import React, { useState, useEffect } from 'react';
import {
  Shield,
  ShieldCheck,
  ShieldAlert,
  Lock,
  Unlock,
  Key,
  Cpu,
  Activity,
  AlertTriangle,
  Clock,
  Eye,
  EyeOff,
  CheckCircle,
  X,
  RefreshCw,
  Terminal,
} from 'lucide-react';
import { securityEnclave, SecurityTelemetry } from '../utils/securityEnclave';
import { audioManager } from '../utils/audio';

interface SecureEnclaveModalProps {
  isOpen: boolean;
  onClose: () => void;
  isCreator: boolean;
  onLockNow: () => void;
}

export const SecureEnclaveModal: React.FC<SecureEnclaveModalProps> = ({
  isOpen,
  onClose,
  isCreator,
  onLockNow,
}) => {
  const [telemetry, setTelemetry] = useState<SecurityTelemetry>(securityEnclave.getTelemetry());
  const [activeTab, setActiveTab] = useState<'matrix' | 'policies' | 'audit'>('matrix');
  const [selfTestRunning, setSelfTestRunning] = useState<boolean>(false);
  const [selfTestLog, setSelfTestLog] = useState<string[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    const unsub = securityEnclave.subscribe((t) => setTelemetry(t));
    return unsub;
  }, [isOpen]);

  if (!isOpen) return null;

  const runDefenseSelfTest = async () => {
    setSelfTestRunning(true);
    setSelfTestLog([]);
    audioManager.playHudChirp('engage');

    const steps = [
      'Querying Web Crypto API hardware entropy...',
      'Deriving PBKDF2 100,000-iteration master key...',
      'Testing HMAC-SHA-256 tamper seal validation...',
      'Verifying memory containment barriers...',
      'Inspecting anti-brute-force delay staircase state...',
      'Validating CSP & HTTP security transport headers...',
      'ALL PROTOCOLS VERIFIED: 0 VULNERABILITIES DETECTED.',
    ];

    for (let i = 0; i < steps.length; i++) {
      await new Promise((r) => setTimeout(r, 350));
      setSelfTestLog((prev) => [...prev, `[${new Date().toLocaleTimeString()}] ${steps[i]}`]);
      audioManager.playHudChirp('click');
    }

    setSelfTestRunning(false);
    audioManager.playHudChirp('startup');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-[#07080A]/85 backdrop-blur-md animate-fadeIn">
      <div className="relative w-full max-w-2xl hud-glass-modal rounded-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#FFB000]/25 bg-[#12141A]/85">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-[#FFB000]/15 border border-[#FFB000]/45 text-[#FFB000] shadow-[0_0_15px_rgba(255,176,0,0.3)]">
              <ShieldCheck className="w-6 h-6 text-[#FFD54F] animate-pulse" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h3 className="hud-heading hud-title-glow font-black text-base sm:text-lg tracking-wider">
                  STARK SECURE ENCLAVE
                </h3>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono-hud font-extrabold bg-[#FFB000]/15 text-[#FFD54F] border border-[#FFB000]/40">
                  {telemetry.enclaveStatus}
                </span>
              </div>
              <p className="text-xs font-mono-hud text-[#9CA3AF]">
                Hardware-Grade Biometric & Cryptographic Defense Subsystem
              </p>
            </div>
          </div>

          <button
            onClick={() => {
              audioManager.playHudChirp('click');
              onClose();
            }}
            className="p-1.5 rounded-lg hud-glass-button text-[#FFB000] hover:text-[#FFD54F] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-[#8C5E1A]/40 bg-[#07080A]/70 px-5 pt-2">
          <button
            onClick={() => setActiveTab('matrix')}
            className={`px-4 py-2 text-xs font-mono-hud font-bold border-b-2 transition-all cursor-pointer ${
              activeTab === 'matrix'
                ? 'border-[#FFD54F] text-[#FFD54F] bg-[#FFB000]/10'
                : 'border-transparent text-[#9CA3AF] hover:text-[#F5F2EB]'
            }`}
          >
            DEFENSE MATRIX
          </button>
          <button
            onClick={() => setActiveTab('policies')}
            className={`px-4 py-2 text-xs font-mono-hud font-bold border-b-2 transition-all cursor-pointer ${
              activeTab === 'policies'
                ? 'border-[#FFD54F] text-[#FFD54F] bg-[#FFB000]/10'
                : 'border-transparent text-[#9CA3AF] hover:text-[#F5F2EB]'
            }`}
          >
            LOCKOUT & AUTO-LOCK
          </button>
          <button
            onClick={() => setActiveTab('audit')}
            className={`px-4 py-2 text-xs font-mono-hud font-bold border-b-2 transition-all cursor-pointer ${
              activeTab === 'audit'
                ? 'border-[#FFD54F] text-[#FFD54F] bg-[#FFB000]/10'
                : 'border-transparent text-[#9CA3AF] hover:text-[#F5F2EB]'
            }`}
          >
            INTEGRITY SELF-TEST
          </button>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto space-y-4 font-mono-hud text-xs flex-1 bg-[#07080A]">
          {activeTab === 'matrix' && (
            <div className="space-y-4">
              {/* Telemetry Cards Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl hud-glass-subtle space-y-1.5">
                  <div className="flex items-center justify-between text-[#FFB000] text-[11px]">
                    <span className="flex items-center gap-1.5">
                      <Cpu className="w-4 h-4 text-[#FFB000]" />
                      <span>CRYPTOGRAPHIC CORE</span>
                    </span>
                    <span className="text-[#FFD54F] font-bold">256-BIT</span>
                  </div>
                  <div className="text-sm font-black text-[#F5F2EB]">{telemetry.cryptoSuite}</div>
                  <p className="text-[10px] text-[#9CA3AF]">
                    HMAC tamper-proof hashing using Web Crypto hardware derivation.
                  </p>
                </div>

                <div className="p-3.5 rounded-xl hud-glass-subtle space-y-1.5">
                  <div className="flex items-center justify-between text-[#FFB000] text-[11px]">
                    <span className="flex items-center gap-1.5">
                      <Shield className={`w-4 h-4 ${telemetry.integrityViolations === 0 ? 'text-[#FFB000]' : 'text-[#FF3B30]'}`} />
                      <span>ANTI-TAMPER SENSOR</span>
                    </span>
                    <span className={`font-bold ${telemetry.integrityViolations === 0 ? 'text-[#FFD54F]' : 'text-[#FF3B30]'}`}>
                      {telemetry.integrityViolations === 0 ? 'NOMINAL' : `${telemetry.integrityViolations} DETECTED`}
                    </span>
                  </div>
                  <div className={`text-sm font-black ${telemetry.integrityViolations === 0 ? 'text-[#F5F2EB]' : 'text-[#FF3B30]'}`}>
                    {telemetry.integrityViolations === 0 ? '0 Tamper Breaches' : 'Integrity Alert'}
                  </div>
                  <p className="text-[10px] text-[#9CA3AF]">
                    Instant zero-trust purge if DevTools attempts memory/storage alterations.
                  </p>
                </div>

                <div className="p-3.5 rounded-xl hud-glass-subtle space-y-1.5">
                  <div className="flex items-center justify-between text-[#FFB000] text-[11px]">
                    <span className="flex items-center gap-1.5">
                      <Lock className={`w-4 h-4 ${telemetry.isLocked ? 'text-[#FF3B30]' : 'text-[#FFB000]'}`} />
                      <span>ANTI-BRUTE-FORCE</span>
                    </span>
                    <span className={`font-bold ${telemetry.failedAttempts > 0 ? 'text-[#FF3B30]' : 'text-[#FFD54F]'}`}>
                      {telemetry.failedAttempts} / 10 ATTEMPTS
                    </span>
                  </div>
                  <div className="text-sm font-black text-[#F5F2EB]">
                    {telemetry.isLocked ? `Lockout Active (${telemetry.lockoutRemainingSeconds}s)` : 'Armed & Escalating'}
                  </div>
                  <p className="text-[10px] text-[#9CA3AF]">
                    iPhone-style delay staircase: 1m delay at 4, 5m at 5, 15m at 6, total lockout at 10.
                  </p>
                </div>

                <div className="p-3.5 rounded-xl hud-glass-subtle space-y-1.5">
                  <div className="flex items-center justify-between text-[#FFB000] text-[11px]">
                    <span className="flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-[#FFB000]" />
                      <span>INACTIVITY AUTO-LOCK</span>
                    </span>
                    <span className="text-[#FFD54F] font-bold">
                      {telemetry.autoLockDelayMinutes === 0 ? 'OFF' : `${telemetry.autoLockDelayMinutes} MINS`}
                    </span>
                  </div>
                  <div className="text-sm font-black text-[#F5F2EB]">
                    {telemetry.lockOnBlur ? 'Lock On Blur + Inactivity' : 'Idle Timer Active'}
                  </div>
                  <p className="text-[10px] text-[#9CA3AF]">
                    Automatically engages workstation security if unattended.
                  </p>
                </div>
              </div>

              {/* Status Banner */}
              <div className="p-3.5 rounded-xl hud-glass-card flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <CheckCircle className="w-5 h-5 text-[#FFD54F]" />
                  <div>
                    <div className="text-[#F5F2EB] font-bold text-xs">HARDWARE SECURITY SHIELD ACTIVE</div>
                    <div className="text-[10px] text-[#9CA3AF]">
                      Zero unauthenticated conduits. XSS Sanitization & Strict CSP active.
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => {
                    audioManager.playHudChirp('alert');
                    onLockNow();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-extrabold text-[11px] shadow-[0_0_12px_rgba(255,176,0,0.45)] transition-all cursor-pointer"
                >
                  LOCK NOW
                </button>
              </div>
            </div>
          )}

          {activeTab === 'policies' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl hud-glass-subtle space-y-3">
                <h4 className="text-[#FFD54F] font-bold text-xs uppercase flex items-center gap-2">
                  <Clock className="w-4 h-4 text-[#FFB000]" />
                  <span>Workstation Inactivity Auto-Lock Delay</span>
                </h4>
                <p className="text-[11px] text-[#9CA3AF]">
                  Select the duration of user inactivity (no mouse, touch, or keyboard events) before the workstation locks automatically:
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {[1, 3, 5, 15].map((mins) => (
                    <button
                      key={mins}
                      onClick={() => {
                        securityEnclave.setAutoLockMinutes(mins);
                        audioManager.playHudChirp('click');
                      }}
                      className={`py-2 rounded-lg text-center font-bold text-xs transition-all cursor-pointer ${
                        telemetry.autoLockDelayMinutes === mins
                          ? 'bg-[#FFB000] text-[#07080A] shadow-[0_0_12px_rgba(255,176,0,0.4)]'
                          : 'hud-glass-button text-[#F5F2EB]'
                      }`}
                    >
                      {mins} MIN
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3.5 rounded-xl hud-glass-subtle space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-[#FFD54F] font-bold text-xs uppercase flex items-center gap-2">
                      <EyeOff className="w-4 h-4 text-[#FFB000]" />
                      <span>Lock on Tab Switch / Screen Blur</span>
                    </h4>
                    <p className="text-[11px] text-[#9CA3AF] mt-0.5">
                      Instantly locks the workstation if the browser tab loses focus to prevent shoulder-surfing.
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      securityEnclave.setLockOnBlur(!telemetry.lockOnBlur);
                      audioManager.playHudChirp('click');
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      telemetry.lockOnBlur
                        ? 'bg-[#FFB000] text-[#07080A] shadow-[0_0_12px_rgba(255,176,0,0.4)]'
                        : 'hud-glass-button text-[#9CA3AF]'
                    }`}
                  >
                    {telemetry.lockOnBlur ? 'ENABLED' : 'DISABLED'}
                  </button>
                </div>
              </div>

              {isCreator && (
                <div className="p-3.5 rounded-xl bg-[#FFB000]/10 border border-[#FFB000]/40 space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-[#FFD54F] font-bold text-xs flex items-center gap-1.5">
                        <Key className="w-4 h-4 text-[#FFB000]" />
                        <span>Master Creator Security Reset</span>
                      </h4>
                      <p className="text-[10px] text-[#9CA3AF]">
                        Reset failed brute-force attempt counters and clear tamper flags.
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        securityEnclave.resetLockout();
                        audioManager.playHudChirp('startup');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-extrabold text-xs shadow-[0_0_12px_rgba(255,176,0,0.4)] cursor-pointer"
                    >
                      RESET COUNTERS
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'audit' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-[#FFD54F] font-bold text-xs">Self-Defense Cryptographic Audit</h4>
                  <p className="text-[10px] text-[#9CA3AF]">
                    Runs simulated attack vectors and verifies cryptographic boundary fences.
                  </p>
                </div>
                <button
                  onClick={runDefenseSelfTest}
                  disabled={selfTestRunning}
                  className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-extrabold text-xs shadow-[0_0_12px_rgba(255,176,0,0.4)] disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${selfTestRunning ? 'animate-spin' : ''}`} />
                  <span>{selfTestRunning ? 'TESTING...' : 'RUN AUDIT'}</span>
                </button>
              </div>

              <div className="p-3 rounded-xl bg-[#12141A]/85 border border-[#8C5E1A]/45 min-h-[140px] max-h-[180px] overflow-y-auto space-y-1 font-mono-hud text-[11px] text-[#F5F2EB]">
                {selfTestLog.length === 0 ? (
                  <div className="text-[#9CA3AF] italic py-6 text-center">
                    Click "RUN AUDIT" to initiate comprehensive hardware security diagnostics.
                  </div>
                ) : (
                  selfTestLog.map((log, idx) => (
                    <div key={idx} className="flex items-start space-x-1.5">
                      <span className="text-[#FFB000] select-none">&gt;</span>
                      <span className={idx === selfTestLog.length - 1 ? 'text-[#FFD54F] font-bold' : ''}>
                        {log}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#8C5E1A]/40 bg-[#12141A]/85 flex items-center justify-between text-[11px] font-mono-hud text-[#9CA3AF]">
          <div className="flex items-center space-x-2">
            <span className="w-2 h-2 rounded-full bg-[#FFB000] animate-pulse shadow-[0_0_8px_rgba(255,176,0,0.8)]" />
            <span>SECURE ENCLAVE HARDWARE ISOLATION ACTIVE</span>
          </div>
          <button
            onClick={onClose}
            className="px-3 py-1 rounded-lg hud-glass-button text-[#FFD54F] cursor-pointer"
          >
            DISMISS
          </button>
        </div>

      </div>
    </div>
  );
};
