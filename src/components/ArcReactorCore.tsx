import React, { useEffect, useRef, useState } from 'react';
import { audioManager } from '../utils/audio';

interface ArcReactorCoreProps {
  size?: 'sm' | 'md' | 'lg' | 'hero';
  isSpeaking?: boolean;
  isListening?: boolean;
  onClick?: () => void;
  interactive?: boolean;
  accentColor?: string; // 'cyan' | 'amber' | 'emerald' | 'rose' | 'violet'
}

export const ArcReactorCore: React.FC<ArcReactorCoreProps> = ({
  size = 'md',
  isSpeaking = false,
  isListening = false,
  onClick,
  interactive = true,
  accentColor = 'amber',
}) => {
  const [audioLevel, setAudioLevel] = useState(0);
  const animFrameRef = useRef<number | null>(null);
  const freqDataRef = useRef(new Uint8Array(32));

  // Determine dimensions based on size
  const sizeMap = {
    sm: { width: 56, height: 56, ringWidth: 2 },
    md: { width: 120, height: 120, ringWidth: 3 },
    lg: { width: 190, height: 190, ringWidth: 4 },
    hero: { width: 280, height: 280, ringWidth: 5 },
  };

  const currentSize = sizeMap[size];

  // Visualizer loop when speaking or listening
  useEffect(() => {
    const updateFreq = () => {
      if (isSpeaking || isListening) {
        audioManager.getFrequencyData(freqDataRef.current);
        let sum = 0;
        for (let i = 0; i < 16; i++) {
          sum += freqDataRef.current[i];
        }
        const avg = sum / 16;
        setAudioLevel(avg / 255);
      } else {
        setAudioLevel(0);
      }
      animFrameRef.current = requestAnimationFrame(updateFreq);
    };

    animFrameRef.current = requestAnimationFrame(updateFreq);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [isSpeaking, isListening]);

  // Obsidian Amber/Gold Reactor Color Schemes
  const amberScheme = {
    primary: '#FFB000',
    glow: 'rgba(255, 176, 0, 0.72)',
    core: '#FFD54F',
    accent: '#8C5E1A',
    bgGlow: 'rgba(255, 176, 0, 0.14)',
  };

  const colorStyles = {
    amber: amberScheme,
    cyan: amberScheme,
    gold: {
      primary: '#FFD54F',
      glow: 'rgba(255, 213, 79, 0.75)',
      core: '#F5F2EB',
      accent: '#FFB000',
      bgGlow: 'rgba(255, 213, 79, 0.16)',
    },
    emerald: {
      primary: '#FFB000',
      glow: 'rgba(255, 176, 0, 0.65)',
      core: '#FFD54F',
      accent: '#8C5E1A',
      bgGlow: 'rgba(255, 176, 0, 0.14)',
    },
    rose: {
      primary: '#FF3B30',
      glow: 'rgba(255, 59, 48, 0.7)',
      core: '#FFD54F',
      accent: '#8C5E1A',
      bgGlow: 'rgba(255, 59, 48, 0.15)',
    },
    violet: {
      primary: '#FFD54F',
      glow: 'rgba(255, 176, 0, 0.7)',
      core: '#F5F2EB',
      accent: '#8C5E1A',
      bgGlow: 'rgba(255, 176, 0, 0.14)',
    },
  }[accentColor] || amberScheme;

  const scaleBoost = 1 + audioLevel * 0.22;
  const glowBoost = 15 + audioLevel * 45;

  return (
    <div
      onClick={interactive ? onClick : undefined}
      className={`relative inline-flex items-center justify-center select-none transition-transform duration-200 ${
        interactive ? 'cursor-pointer hover:scale-105 active:scale-95' : ''
      }`}
      style={{
        width: currentSize.width,
        height: currentSize.height,
      }}
      title={interactive ? 'Arc Reactor Core: Click for Status Diagnostics' : undefined}
    >
      {/* Background Radial Glow */}
      <div
        className="absolute inset-0 rounded-full blur-xl transition-all duration-300 pointer-events-none"
        style={{
          background: `radial-gradient(circle, ${colorStyles.glow} 0%, ${colorStyles.bgGlow} 65%, transparent 75%)`,
          transform: `scale(${scaleBoost * 1.15})`,
          opacity: isSpeaking || isListening ? 0.95 : 0.7,
        }}
      />

      {/* Smooth 2D Orbital Containment Rings */}
      <div
        className="gyro-ring-glass-a pointer-events-none"
        style={{
          width: currentSize.width * 1.08,
          height: currentSize.height * 1.08,
          borderColor: colorStyles.primary,
          opacity: isSpeaking || isListening ? 0.85 : 0.45,
        }}
      />
      <div
        className="gyro-ring-glass-b pointer-events-none"
        style={{
          width: currentSize.width * 1.18,
          height: currentSize.height * 1.18,
          borderColor: colorStyles.core,
          opacity: isSpeaking || isListening ? 0.72 : 0.35,
        }}
      />

      {/* SVG Arc Reactor Structure */}
      <svg
        viewBox="0 0 200 200"
        className="w-full h-full relative z-10 overflow-visible"
      >
        {/* Outer Tech Dial Ring with ticks */}
        <circle
          cx="100"
          cy="100"
          r="92"
          fill="none"
          stroke={colorStyles.accent}
          strokeWidth="1.5"
          strokeDasharray="4 6"
          opacity="0.65"
        />

        {/* Rotating Segmented Outer Ring */}
        <g
          className={isSpeaking || isListening ? 'animate-spin-fast' : 'animate-spin-slow'}
          style={{ transformOrigin: '100px 100px' }}
        >
          <circle
            cx="100"
            cy="100"
            r="82"
            fill="none"
            stroke={colorStyles.primary}
            strokeWidth="3"
            strokeDasharray="28 14 8 14"
            style={{
              filter: `drop-shadow(0 0 ${glowBoost / 3}px ${colorStyles.primary})`,
            }}
          />
          {/* Outer Ring Tick Accents */}
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <line
              key={deg}
              x1="100"
              y1="12"
              x2="100"
              y2="19"
              stroke={colorStyles.core}
              strokeWidth="2.5"
              transform={`rotate(${deg} 100 100)`}
            />
          ))}
        </g>

        {/* Reverse Rotating Mid Ring with Coils */}
        <g
          className={isSpeaking ? 'animate-spin-fast' : 'animate-spin-reverse'}
          style={{ transformOrigin: '100px 100px' }}
        >
          <circle
            cx="100"
            cy="100"
            r="68"
            fill="none"
            stroke={colorStyles.accent}
            strokeWidth="2"
            strokeDasharray="16 8 32 8"
            opacity="0.85"
          />

          {/* 10 Arc Reactor Inductor Coils */}
          {Array.from({ length: 10 }).map((_, i) => {
            const rot = i * 36;
            return (
              <g key={i} transform={`rotate(${rot} 100 100)`}>
                <rect
                  x="96.5"
                  y="36"
                  width="7"
                  height="12"
                  rx="1.5"
                  fill="rgba(7, 8, 10, 0.94)"
                  stroke={colorStyles.primary}
                  strokeWidth="1.2"
                />
                <line
                  x1="97"
                  y1="42"
                  x2="103"
                  y2="42"
                  stroke={colorStyles.core}
                  strokeWidth="1"
                />
              </g>
            );
          })}
        </g>

        {/* Inner Stabilizer Ring */}
        <circle
          cx="100"
          cy="100"
          r="48"
          fill="none"
          stroke={colorStyles.primary}
          strokeWidth="2.5"
          strokeDasharray="8 6"
          opacity="0.85"
        />

        {/* Dynamic Wave Ring that expands with audio level */}
        <circle
          cx="100"
          cy="100"
          r={38 + audioLevel * 14}
          fill="none"
          stroke={colorStyles.core}
          strokeWidth="1.5"
          opacity={0.45 + audioLevel * 0.55}
          style={{
            filter: `drop-shadow(0 0 ${glowBoost / 2}px ${colorStyles.core})`,
          }}
        />

        {/* Core Center Vessel */}
        <circle
          cx="100"
          cy="100"
          r="30"
          fill="rgba(7, 8, 10, 0.95)"
          stroke={colorStyles.primary}
          strokeWidth="3"
          style={{
            filter: `drop-shadow(0 0 ${glowBoost}px ${colorStyles.primary})`,
          }}
        />

        {/* Stark Iconic Inner Inverted Triangle / Hex Core */}
        <polygon
          points="100,78 120,112 80,112"
          fill="none"
          stroke={colorStyles.core}
          strokeWidth="2.2"
          strokeLinejoin="round"
          className={isSpeaking || isListening ? 'animate-pulse' : ''}
          style={{
            filter: `drop-shadow(0 0 ${glowBoost}px ${colorStyles.core})`,
          }}
        />

        {/* Center Photon Singularity */}
        <circle
          cx="100"
          cy="101"
          r={7 + audioLevel * 5}
          fill={colorStyles.core}
          style={{
            filter: `drop-shadow(0 0 16px ${colorStyles.core})`,
          }}
        />
      </svg>

      {/* Pulse Status Rings if Active */}
      {(isSpeaking || isListening) && (
        <div
          className="absolute inset-0 rounded-full border border-[#FFB000]/45 animate-ping pointer-events-none"
          style={{
            borderColor: colorStyles.primary,
            animationDuration: isListening ? '1.4s' : '1.8s',
          }}
        />
      )}
    </div>
  );
};
