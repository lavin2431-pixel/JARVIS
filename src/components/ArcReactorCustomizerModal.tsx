import React, { useState, useEffect } from 'react';
import { Zap, RefreshCw } from 'lucide-react';
import { audioManager } from '../utils/audio';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

const STORAGE_KEY = 'jarvis_arc_reactor_config';

export const ArcReactorCustomizerModal: React.FC<Props> = ({ isOpen, onClose }) => {
  const [coreColor, setCoreColor] = useState<'cyan' | 'blue' | 'gold' | 'magenta'>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved).coreColor || 'cyan';
    } catch {}
    return 'cyan';
  });
  const [powerOutput, setPowerOutput] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return Number(JSON.parse(saved).powerOutput) || 180;
    } catch {}
    return 180;
  });
  const [shieldFrequency, setShieldFrequency] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return Number(JSON.parse(saved).shieldFrequency) || 450;
    } catch {}
    return 450;
  });
  const [rotationSpeed, setRotationSpeed] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return Number(JSON.parse(saved).rotationSpeed) || 3;
    } catch {}
    return 3;
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ coreColor, powerOutput, shieldFrequency, rotationSpeed })
      );
      window.dispatchEvent(new CustomEvent('jarvis-reactor-updated'));
    } catch {}
  }, [coreColor, powerOutput, shieldFrequency, rotationSpeed]);

  if (!isOpen) return null;

  const colorMap = {
    cyan: { ring: '#FFB000', core: '#FFF2B2', glow: 'rgba(255, 176, 0, 0.5)', bg: '#2A1B05' },
    blue: { ring: '#FFD54F', core: '#FFFBEB', glow: 'rgba(255, 213, 79, 0.55)', bg: '#332408' },
    gold: { ring: '#FFA000', core: '#FFE082', glow: 'rgba(255, 160, 0, 0.5)', bg: '#261704' },
    magenta: { ring: '#D97706', core: '#FDE68A', glow: 'rgba(217, 119, 6, 0.45)', bg: '#1B1308' },
  };

  const current = colorMap[coreColor];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#07080A]/85 backdrop-blur-md animate-fadeIn">
      <div className="w-full max-w-2xl hud-glass-modal rounded-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 bg-[#12141A]/85 border-b border-[#FFB000]/25 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FFB000]/15 border border-[#FFB000]/45 flex items-center justify-center text-[#FFB000]">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold font-orbitron hud-title-glow tracking-wider">
                ARC REACTOR &amp; HOLOGRAPHIC CORE CUSTOMIZER
              </h2>
              <p className="text-xs font-rajdhani text-[#9CA3AF]">
                Mark-85 Stator Coil Matrix &amp; Spatial Containment Calibrator
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[#FFB000] hover:text-[#FFD54F] font-mono text-xl px-3 py-1 rounded-lg border border-[#FFB000]/30 hover:bg-[#FFB000]/10 transition-colors cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
          {/* Precision Mark-85 Multi-Coil Arc Reactor Preview */}
          <div className="flex flex-col items-center justify-center p-6 bg-[#07080A] border border-[#FFB000]/30 rounded-2xl relative overflow-hidden">
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background: `radial-gradient(circle at center, ${current.glow} 0%, transparent 65%)`,
                opacity: 0.45,
              }}
            />

            <svg viewBox="0 0 240 240" className="w-52 h-52 relative z-10 overflow-visible">
              {/* Outer Degree Ring */}
              <g style={{ transformOrigin: '120px 120px', animation: `spin ${rotationSpeed * 3}s linear infinite` }}>
                <circle
                  cx="120"
                  cy="120"
                  r="108"
                  fill="none"
                  stroke={current.ring}
                  strokeWidth="1.2"
                  strokeDasharray="6 6"
                  opacity="0.65"
                />
                {Array.from({ length: 10 }).map((_, idx) => {
                  const deg = idx * 36;
                  return (
                    <g key={deg} transform={`rotate(${deg} 120 120)`}>
                      <rect
                        x="113"
                        y="17"
                        width="14"
                        height="18"
                        rx="2"
                        fill="#0B0D12"
                        stroke="#8C5E1A"
                        strokeWidth="1.2"
                      />
                      <line x1="115" y1="22" x2="125" y2="22" stroke={current.ring} strokeWidth="1.5" />
                      <line x1="115" y1="26" x2="125" y2="26" stroke={current.core} strokeWidth="1.5" />
                      <line x1="115" y1="30" x2="125" y2="30" stroke={current.ring} strokeWidth="1.5" />
                    </g>
                  );
                })}
              </g>

              {/* Counter-rotating Segmented Telemetry Ring */}
              <g style={{ transformOrigin: '120px 120px', animation: `spin ${Math.max(1.5, rotationSpeed * 2)}s linear infinite reverse` }}>
                <circle
                  cx="120"
                  cy="120"
                  r="78"
                  fill="none"
                  stroke={current.core}
                  strokeWidth="1.8"
                  strokeDasharray="32 14 10 18"
                  opacity="0.85"
                />
              </g>

              {/* Inner Containment Sphere */}
              <circle
                cx="120"
                cy="120"
                r="58"
                fill={current.bg}
                stroke={current.ring}
                strokeWidth="2.5"
                style={{ filter: `drop-shadow(0 0 18px ${current.glow})` }}
              />

              {/* Inverted Mark-85 Triangular Core Frame */}
              <polygon
                points="120,164 78,94 162,94"
                fill="none"
                stroke={current.core}
                strokeWidth="2.2"
                strokeLinejoin="round"
                style={{ filter: `drop-shadow(0 0 10px ${current.ring})` }}
              />
              <circle cx="120" cy="120" r="14" fill={current.core} style={{ filter: `drop-shadow(0 0 16px ${current.core})` }} />
            </svg>

            <div className="mt-4 text-center relative z-10">
              <p className="font-orbitron font-bold text-xs text-[#FFD54F]">
                MARK-85 CORE: STABLE ({shieldFrequency} MHz)
              </p>
              <p className="text-[10px] font-mono text-[#9CA3AF]">{powerOutput} GW / 500 GW</p>
            </div>
          </div>

          {/* Controls */}
          <div className="space-y-5">
            <div>
              <label className="block text-xs font-orbitron tracking-wider text-[#FFD54F] mb-2">
                CORE PLASMA SPECTRUM
              </label>
              <div className="grid grid-cols-4 gap-2">
                {(['cyan', 'blue', 'gold', 'magenta'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      audioManager.playHudChirp('click');
                      setCoreColor(c);
                    }}
                    className={`py-2 rounded-xl font-orbitron text-xs capitalize transition-all cursor-pointer border ${
                      coreColor === c
                        ? 'border-[#FFD54F] bg-[#FFB000]/20 text-[#FFD54F] shadow-[0_0_15px_rgba(255,176,0,0.3)]'
                        : 'border-[#8C5E1A]/40 bg-[#07080A] text-[#9CA3AF] hover:text-[#F5F2EB]'
                    }`}
                  >
                    {c === 'cyan' ? 'amber' : c === 'blue' ? 'solar' : c === 'gold' ? 'gold' : 'bronze'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-orbitron text-[#F5F2EB] mb-1">
                <span>POWER OUTPUT</span>
                <span className="font-mono text-[#FFB000]">{powerOutput} GW</span>
              </div>
              <input
                type="range"
                min="50"
                max="500"
                value={powerOutput}
                onChange={(e) => setPowerOutput(Number(e.target.value))}
                className="w-full accent-[#FFB000] cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-orbitron text-[#F5F2EB] mb-1">
                <span>SHIELD FREQUENCY</span>
                <span className="font-mono text-[#FFB000]">{shieldFrequency} MHz</span>
              </div>
              <input
                type="range"
                min="100"
                max="900"
                value={shieldFrequency}
                onChange={(e) => setShieldFrequency(Number(e.target.value))}
                className="w-full accent-[#FFB000] cursor-pointer"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs font-orbitron text-[#F5F2EB] mb-1">
                <span>ROTATION SPEED</span>
                <span className="font-mono text-[#FFB000]">{rotationSpeed}s / rev</span>
              </div>
              <input
                type="range"
                min="1"
                max="10"
                value={rotationSpeed}
                onChange={(e) => setRotationSpeed(Number(e.target.value))}
                className="w-full accent-[#FFB000] cursor-pointer"
              />
            </div>

            <div className="pt-1 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  audioManager.playHudChirp('engage');
                  setCoreColor('cyan');
                  setPowerOutput(180);
                  setShieldFrequency(450);
                  setRotationSpeed(3);
                }}
                className="px-3 py-1.5 rounded-xl bg-[#07080A] border border-[#FFB000]/35 hover:border-[#FFD54F] text-[#FFB000] hover:text-[#FFD54F] text-[11px] font-mono flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>RESET CALIBRATION</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
