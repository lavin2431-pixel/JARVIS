import React, { useState, useEffect } from 'react';
import { ArcReactorCore } from './ArcReactorCore';
import { Persona, JarvisSettings } from '../types';
import { UserProfile } from '../types/auth';
import { audioManager } from '../utils/audio';
import { batteryMonitor, BatteryState } from '../utils/batteryMonitor';
import {
  Volume2,
  VolumeX,
  Sliders,
  Menu,
  X,
  Radio,
  Palette,
  Grid,
  Lock,
  Code,
  Cpu,
  Battery,
  BatteryCharging,
  BatteryWarning,
  ShieldCheck,
  Brain,
  Tv,
} from 'lucide-react';

interface HeaderHUDProps {
  currentPersona: Persona;
  settings: JarvisSettings;
  onUpdateSettings: (newSettings: Partial<JarvisSettings>) => void;
  onOpenLiveVoice: () => void;
  onOpenAppLauncher: () => void;
  onToggleSidebar: () => void;
  onLockWorkstation?: () => void;
  onOpenDiagnostics?: () => void;
  onOpenMemoryVault?: () => void;
  onOpenTvRemote?: () => void;
  isTvConnected?: boolean;
  memoryCount?: number;
  currentUser?: UserProfile | null;
  onOpenCreatorDashboard?: () => void;
  isSidebarOpen: boolean;
  activeTab: 'chat' | 'sandbox' | 'tasks' | 'brainstorm' | 'personas';
  onChangeTab: (tab: 'chat' | 'sandbox' | 'tasks' | 'brainstorm' | 'personas') => void;
}

export const HeaderHUD: React.FC<HeaderHUDProps> = ({
  currentPersona,
  settings,
  onUpdateSettings,
  onOpenLiveVoice,
  onOpenAppLauncher,
  onToggleSidebar,
  onLockWorkstation,
  onOpenDiagnostics,
  onOpenMemoryVault,
  onOpenTvRemote,
  isTvConnected = false,
  memoryCount = 0,
  currentUser,
  onOpenCreatorDashboard,
  isSidebarOpen,
  activeTab,
  onChangeTab,
}) => {
  const [showPitchMenu, setShowPitchMenu] = useState(false);
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [batteryState, setBatteryState] = useState<BatteryState>(batteryMonitor.getBatteryState());

  useEffect(() => {
    return batteryMonitor.onStateChange((state) => {
      setBatteryState(state);
    });
  }, []);

  const isCreatorLavin = Boolean(currentUser?.isAdmin);

  return (
    <header className="hud-glass border-b border-[#FFB000]/28 sticky top-0 z-30 px-3 sm:px-6 py-2.5 transition-all">
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
        {/* Left: Brand & Telemetry */}
        <div className="flex items-center space-x-3">
          <button
            onClick={() => {
              onToggleSidebar();
              audioManager.playHudChirp('click');
            }}
            className="p-1.5 rounded-lg bg-[#12141A]/80 hover:bg-[#1d1f28] border border-[#FFB000]/28 hover:border-[#FFD54F] text-[#FFB000] hover:text-[#FFD54F] transition-colors cursor-pointer"
            title="Toggle Command Sidebar"
          >
            {isSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          <div
            onClick={onOpenLiveVoice}
            className="cursor-pointer group flex items-center space-x-2.5"
            title="Engage Live Voice Protocol"
          >
            <ArcReactorCore
              size="sm"
              accentColor={currentPersona.accentColor}
              interactive={true}
            />
            <div>
              <div className="flex items-center space-x-2">
                <span className="hud-heading hud-title-glow text-sm sm:text-base font-bold tracking-wider">
                  J.A.R.V.I.S.
                </span>
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#FFB000]/15 border border-[#FFB000]/35 text-[#FFD54F] font-mono-hud hidden sm:inline">
                  MK VII
                </span>
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#8C5E1A]/25 border border-[#8C5E1A]/60 text-[#F5F2EB] font-mono-hud hidden lg:inline">
                  BY LAVIN
                </span>
              </div>
              <div className="flex items-center space-x-2 text-[10px] text-[#9CA3AF] font-mono-hud">
                <span className="flex items-center space-x-1 text-[#FFB000]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#FFB000] animate-pulse" />
                  <span>ONLINE</span>
                </span>
                <span className="hidden md:inline text-[#8C5E1A]">•</span>
                <span className="hidden md:inline text-[#9CA3AF]">
                  {currentPersona.name}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Center: Protocol Navigation Tabs */}
        <div className="hidden md:flex items-center space-x-1 bg-[#07080A]/80 p-1 rounded-xl border border-[#8C5E1A]/45 text-xs font-mono-hud">
          <button
            onClick={() => {
              onChangeTab('chat');
              audioManager.playHudChirp('click');
            }}
            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
              activeTab === 'chat'
                ? 'bg-[#FFB000] text-[#07080A] font-bold shadow-[0_0_16px_rgba(255,176,0,0.45)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
            }`}
          >
            COMMUNICATIONS
          </button>

          <button
            onClick={() => {
              onChangeTab('sandbox');
              audioManager.playHudChirp('click');
            }}
            className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'sandbox'
                ? 'bg-gradient-to-r from-[#FFB000] to-[#FFD54F] text-[#07080A] font-bold shadow-[0_0_16px_rgba(255,176,0,0.45)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
            }`}
          >
            <Code className="w-3.5 h-3.5" />
            <span>CODE SANDBOX</span>
          </button>

          <button
            onClick={() => {
              onChangeTab('tasks');
              audioManager.playHudChirp('click');
            }}
            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
              activeTab === 'tasks'
                ? 'bg-[#FFB000] text-[#07080A] font-bold shadow-[0_0_16px_rgba(255,176,0,0.45)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
            }`}
          >
            TASK DIRECTIVES
          </button>

          <button
            onClick={() => {
              onChangeTab('brainstorm');
              audioManager.playHudChirp('click');
            }}
            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
              activeTab === 'brainstorm'
                ? 'bg-[#FFD54F] text-[#07080A] font-bold shadow-[0_0_16px_rgba(255,213,79,0.45)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
            }`}
          >
            BRAINSTORM MATRIX
          </button>

          <button
            onClick={() => {
              onChangeTab('personas');
              audioManager.playHudChirp('click');
            }}
            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
              activeTab === 'personas'
                ? 'bg-[#FFB000] text-[#07080A] font-bold shadow-[0_0_16px_rgba(255,176,0,0.45)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
            }`}
          >
            PERSONA VAULT
          </button>
        </div>

        {/* Right: Quick Controls */}
        <div className="flex items-center space-x-1.5 sm:space-x-2">
          {/* Admin Dashboard Button (Exclusively for server-verified admin session) */}
          {isCreatorLavin && onOpenCreatorDashboard && (
            <button
              onClick={() => {
                audioManager.playHudChirp('engage');
                onOpenCreatorDashboard();
              }}
              className="flex items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#FFB000] to-[#FFD54F] hover:brightness-110 text-[#07080A] font-black text-xs font-mono-hud shadow-[0_0_18px_rgba(255,176,0,0.5)] transition-all cursor-pointer"
              title="Open Stark Creator Audit Matrix (Operator Logins & Searches)"
            >
              <ShieldCheck className="w-4 h-4 text-[#07080A]" />
              <span className="tracking-wider">DASHBOARD</span>
            </button>
          )}

          {/* Neural Memory Vault Trigger */}
          {onOpenMemoryVault && (
            <button
              onClick={() => {
                audioManager.playHudChirp('click');
                onOpenMemoryVault();
              }}
              className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg border font-bold text-xs font-mono-hud transition-all cursor-pointer tabular-nums ${
                settings.memoryEnabled !== false
                  ? 'bg-[#12141A]/80 hover:bg-[#1a1d26] border-[#FFB000]/35 hover:border-[#FFD54F] text-[#F5F2EB] hover:text-[#FFD54F]'
                  : 'bg-[#07080A]/70 border-[#8C5E1A]/40 text-[#9CA3AF]'
              }`}
              title="Open Neural Memory Vault"
            >
              <Brain className="w-3.5 h-3.5 text-[#FFB000]" />
              <span className="hidden lg:inline">MEMORY</span>
              <span className="text-[11px] text-[#FFD54F]">({memoryCount})</span>
            </button>
          )}

          {/* Android TV Remote Trigger */}
          {onOpenTvRemote && (
            <button
              onClick={() => {
                audioManager.playHudChirp('click');
                onOpenTvRemote();
              }}
              className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg border font-bold text-xs font-mono-hud transition-all cursor-pointer ${
                isTvConnected
                  ? 'bg-[#FFB000]/15 hover:bg-[#FFB000]/25 border-[#FFD54F]/70 text-[#FFD54F] shadow-[0_0_12px_rgba(255,176,0,0.3)]'
                  : 'bg-[#12141A]/80 hover:bg-[#1a1d26] border-[#FFB000]/28 hover:border-[#FFD54F] text-[#F5F2EB]'
              }`}
              title="Open Android TV Remote WebSocket Console"
            >
              <Tv className={`w-3.5 h-3.5 ${isTvConnected ? 'text-[#FFD54F]' : 'text-[#FFB000]'}`} />
              <span className="hidden xl:inline">TV</span>
            </button>
          )}

          {/* Apps Deck Trigger */}
          <button
            onClick={() => {
              audioManager.playHudChirp('engage');
              onOpenAppLauncher();
            }}
            className="flex items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#12141A]/80 hover:bg-[#1a1d26] border border-[#FFB000]/28 hover:border-[#FFD54F] text-[#F5F2EB] hover:text-[#FFD54F] font-bold text-xs font-mono-hud shadow-[0_0_12px_rgba(255,176,0,0.2)] transition-all cursor-pointer"
            title="Open Stark App Launch Deck"
          >
            <Grid className="w-3.5 h-3.5 text-[#FFB000]" />
            <span className="hidden sm:inline">APPS DECK</span>
          </button>

          {/* Real-time Battery Telemetry Badge */}
          <button
            onClick={() => {
              if (onOpenDiagnostics) {
                audioManager.playHudChirp('engage');
                onOpenDiagnostics();
              }
            }}
            className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-lg border font-bold text-xs font-mono-hud transition-all cursor-pointer tabular-nums ${
              batteryState.level <= 20 && !batteryState.charging
                ? 'bg-[#FF3B30]/20 hover:bg-[#FF3B30]/30 border-[#FF3B30] text-[#FF3B30] shadow-[0_0_14px_rgba(255,59,48,0.45)] animate-pulse'
                : batteryState.charging
                ? 'bg-[#12141A]/80 hover:bg-[#1a1d26] border-[#FFD54F]/60 text-[#FFD54F]'
                : 'bg-[#12141A]/80 hover:bg-[#1a1d26] border-[#FFB000]/28 text-[#F5F2EB]'
            }`}
            title={`System Battery: ${batteryState.level}% ${batteryState.charging ? '(Charging)' : '(Discharging)'} • Voice Alert Protocol Active (<20%)`}
          >
            {batteryState.charging ? (
              <BatteryCharging className="w-3.5 h-3.5 text-[#FFD54F]" />
            ) : batteryState.level <= 20 ? (
              <BatteryWarning className="w-3.5 h-3.5 text-[#FF3B30] animate-bounce" />
            ) : (
              <Battery className="w-3.5 h-3.5 text-[#FFB000]" />
            )}
            <span className="text-[11px] font-mono-hud">{batteryState.level}%</span>
          </button>

          {/* Live Computer Telemetry & Diagnostics HUD Trigger */}
          {onOpenDiagnostics && (
            <button
              onClick={() => {
                audioManager.playHudChirp('engage');
                onOpenDiagnostics();
              }}
              className="flex items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#12141A]/80 hover:bg-[#1a1d26] border border-[#FFB000]/28 hover:border-[#FFD54F] text-[#F5F2EB] hover:text-[#FFD54F] font-bold text-xs font-mono-hud shadow-[0_0_12px_rgba(255,176,0,0.2)] transition-all cursor-pointer"
              title="View Real-Time Computer Hardware Telemetry (CPU, RAM, Battery, Time, Date)"
            >
              <Cpu className="w-3.5 h-3.5 text-[#FFB000]" />
              <span className="hidden md:inline">SYSTEM TELEMETRY</span>
            </button>
          )}

          {/* Lock Workstation / Google Authentication Button */}
          {onLockWorkstation && (
            <button
              onClick={() => {
                audioManager.playHudChirp('alert');
                onLockWorkstation();
              }}
              className="flex items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#FFB000]/15 hover:bg-[#FFB000]/25 border border-[#FFB000]/45 hover:border-[#FFD54F] text-[#FFD54F] font-bold text-xs font-mono-hud shadow-[0_0_12px_rgba(255,176,0,0.25)] transition-all cursor-pointer group"
              title="Lock Workstation & Engage Google Authentication"
            >
              <Lock className="w-3.5 h-3.5 text-[#FFB000] group-hover:scale-110 transition-transform" />
              <span className="font-mono-hud font-extrabold text-[11px] sm:text-xs tracking-wider">LOCK</span>
            </button>
          )}

          {/* Live Voice HUD Button */}
          <button
            onClick={() => {
              audioManager.playHudChirp('startup');
              onOpenLiveVoice();
            }}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#FFB000] to-[#FFD54F] hover:brightness-110 text-[#07080A] font-bold text-xs font-mono-hud shadow-[0_0_18px_rgba(255,176,0,0.48)] transition-all cursor-pointer"
            title="Launch Full-Duplex Live Voice Protocol"
          >
            <Radio className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">LIVE VOICE</span>
          </button>

          {/* Voice Pitch Controls Trigger */}
          <div className="relative">
            <button
              onClick={() => {
                setShowPitchMenu(!showPitchMenu);
                setShowThemeMenu(false);
                audioManager.playHudChirp('click');
              }}
              className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                showPitchMenu
                  ? 'bg-[#FFB000] text-[#07080A] border-[#FFD54F]'
                  : 'bg-[#12141A]/80 border-[#FFB000]/28 text-[#FFB000] hover:text-[#FFD54F] hover:border-[#FFD54F]'
              }`}
              title="Voice Pitch & Modulation Settings"
            >
              <Sliders className="w-4 h-4" />
            </button>

            {/* Pitch Modulation Popover */}
            {showPitchMenu && (
              <div className="absolute right-0 mt-2 w-72 p-4 rounded-xl hud-glass-card z-50 text-xs font-mono-hud space-y-3 animate-in fade-in duration-150">
                <div className="flex items-center justify-between border-b border-[#8C5E1A]/40 pb-2">
                  <span className="font-bold text-[#FFD54F]">VOICE SYNTHESIS CALIBRATION</span>
                  <button
                    onClick={() => setShowPitchMenu(false)}
                    className="text-[#9CA3AF] hover:text-[#FFD54F] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[#F5F2EB] mb-1">
                    <span>PITCH MODULATION:</span>
                    <span className="text-[#FFD54F] font-bold">
                      {settings.voicePitch.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.7"
                    max="1.35"
                    step="0.05"
                    value={settings.voicePitch}
                    onChange={(e) =>
                      onUpdateSettings({ voicePitch: parseFloat(e.target.value) })
                    }
                    className="w-full accent-[#FFB000] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-[#9CA3AF] mt-1">
                    <span>Deep Jarvis (0.8x)</span>
                    <span>Cute Male (1.2x)</span>
                  </div>
                </div>

                <div className="pt-2 border-t border-[#8C5E1A]/30">
                  <label className="block text-[#9CA3AF] mb-1.5">TIMBRE / CHARACTER:</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['Puck', 'Fenrir', 'Zephyr', 'Charon'] as const).map((v) => (
                      <button
                        key={v}
                        onClick={() => onUpdateSettings({ selectedVoice: v })}
                        className={`px-2 py-1 rounded text-[11px] transition-colors cursor-pointer ${
                          settings.selectedVoice === v
                            ? 'bg-[#FFB000] text-[#07080A] font-bold'
                            : 'bg-[#07080A]/70 border border-[#8C5E1A]/50 text-[#F5F2EB] hover:border-[#FFD54F]'
                        }`}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-2 border-t border-[#8C5E1A]/30 flex items-center justify-between">
                  <span className="text-[#F5F2EB]">AUTO-SPEAK REPLIES</span>
                  <input
                    type="checkbox"
                    checked={settings.voiceOutputEnabled}
                    onChange={(e) =>
                      onUpdateSettings({ voiceOutputEnabled: e.target.checked })
                    }
                    className="accent-[#FFB000] cursor-pointer"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Theme & HUD Styles Trigger */}
          <div className="relative">
            <button
              onClick={() => {
                setShowThemeMenu(!showThemeMenu);
                setShowPitchMenu(false);
                audioManager.playHudChirp('click');
              }}
              className="p-2 rounded-lg bg-[#12141A]/80 border border-[#FFB000]/28 text-[#FFB000] hover:text-[#FFD54F] hover:border-[#FFD54F] transition-colors cursor-pointer"
              title="Theme & Holographic Display Options"
            >
              <Palette className="w-4 h-4" />
            </button>

            {/* Theme Popover */}
            {showThemeMenu && (
              <div className="absolute right-0 mt-2 w-64 p-3.5 rounded-xl hud-glass-card z-50 text-xs font-mono-hud space-y-3 animate-in fade-in duration-150">
                <div className="flex items-center justify-between border-b border-[#8C5E1A]/40 pb-2">
                  <span className="font-bold text-[#FFD54F]">HUD SPECTRAL THEME</span>
                  <button
                    onClick={() => setShowThemeMenu(false)}
                    className="text-[#9CA3AF] hover:text-[#FFD54F] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  {[
                    { id: 'stark-gold', name: 'Obsidian Solar Gold', color: 'bg-[#FFB000]' },
                    { id: 'arc-blue', name: 'Amber Reactor Core', color: 'bg-[#FFD54F]' },
                    { id: 'stealth-dark', name: 'Stealth Smoked Onyx', color: 'bg-[#8C5E1A]' },
                  ].map((t) => (
                    <button
                      key={t.id}
                      onClick={() => onUpdateSettings({ theme: t.id as any })}
                      className={`w-full flex items-center space-x-2 px-2.5 py-1.5 rounded transition-colors text-left cursor-pointer ${
                        settings.theme === t.id
                          ? 'bg-[#FFB000]/20 border border-[#FFD54F] text-[#FFD54F]'
                          : 'hover:bg-[#FFB000]/10 text-[#F5F2EB]'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full ${t.color}`} />
                      <span>{t.name}</span>
                    </button>
                  ))}
                </div>

                <div className="pt-2 border-t border-[#8C5E1A]/30 flex items-center justify-between">
                  <span className="text-[#F5F2EB]">SCANLINES OVERLAY</span>
                  <input
                    type="checkbox"
                    checked={settings.scanlinesEnabled}
                    onChange={(e) =>
                      onUpdateSettings({ scanlinesEnabled: e.target.checked })
                    }
                    className="accent-[#FFB000] cursor-pointer"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Sound FX Toggle */}
          <button
            onClick={() => {
              const next = !settings.soundFxEnabled;
              onUpdateSettings({ soundFxEnabled: next });
              audioManager.setSoundFxEnabled(next);
              if (next) audioManager.playHudChirp('engage');
            }}
            className={`p-2 rounded-lg border transition-colors cursor-pointer ${
              settings.soundFxEnabled
                ? 'bg-[#12141A]/80 border-[#FFB000]/28 text-[#FFB000] hover:text-[#FFD54F]'
                : 'bg-[#07080A]/70 border-[#8C5E1A]/40 text-[#8C5E1A]'
            }`}
            title={settings.soundFxEnabled ? 'Mute HUD Audio FX' : 'Enable HUD Audio FX'}
          >
            {settings.soundFxEnabled ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <VolumeX className="w-4 h-4" />
            )}
          </button>

          {/* Active Operator Profile Dropdown */}
          {currentUser && (
            <div className="relative">
              <button
                onClick={() => {
                  setShowUserMenu(!showUserMenu);
                  setShowPitchMenu(false);
                  setShowThemeMenu(false);
                  audioManager.playHudChirp('click');
                }}
                className="flex items-center space-x-2 px-2.5 py-1.5 rounded-lg border bg-[#12141A]/80 border-[#FFB000]/45 hover:border-[#FFD54F] text-[#F5F2EB] shadow-[0_0_14px_rgba(255,176,0,0.22)] transition-all cursor-pointer"
                title={`Active Operator: ${currentUser.name}`}
              >
                <img
                  src={currentUser.picture}
                  alt={currentUser.name}
                  className="w-5 h-5 rounded-full border border-[#FFB000]/70 object-cover bg-[#07080A]"
                  onError={(e) => {
                    (e.target as any).src = `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(
                      currentUser.name
                    )}`;
                  }}
                />
                <span className="hidden xl:inline text-xs font-mono-hud font-bold max-w-[110px] truncate text-[#FFD54F]">
                  {currentUser.name}
                </span>
              </button>

              {/* User Dropdown Menu */}
              {showUserMenu && (
                <div className="absolute right-0 top-full mt-2 w-64 p-3.5 rounded-xl hud-glass-modal z-50 text-xs font-mono-hud animate-in fade-in slide-in-from-top-2 duration-150">
                  <div className="flex items-center space-x-2.5 pb-2.5 border-b border-[#8C5E1A]/45 mb-2.5">
                    <img
                      src={currentUser.picture}
                      alt={currentUser.name}
                      className="w-10 h-10 rounded-full border-2 border-[#FFB000] object-cover"
                    />
                    <div className="overflow-hidden">
                      <div className="font-bold text-[#F5F2EB] truncate">{currentUser.name}</div>
                      <div className="text-[11px] text-[#9CA3AF] truncate">
                        {isCreatorLavin
                          ? 'creator@stark.ai • Verified'
                          : `${(currentUser?.name || 'operative').toLowerCase().replace(/[^a-z0-9]/g, '.')}@stark.ai • Protected`}
                      </div>
                      <div className="text-[10px] font-bold mt-0.5">
                        {isCreatorLavin ? (
                          <span className="text-[#FFD54F]">★ CREATOR CLEARANCE</span>
                        ) : (
                          <span className="text-[#FFB000]">OPERATIVE (NO DASHBOARD ACCESS)</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {isCreatorLavin && onOpenCreatorDashboard && (
                    <button
                      onClick={() => {
                        setShowUserMenu(false);
                        onOpenCreatorDashboard();
                      }}
                      className="w-full py-2 px-3 rounded-lg bg-[#FFB000]/18 hover:bg-[#FFB000]/28 border border-[#FFB000]/50 text-[#FFD54F] font-bold flex items-center justify-between transition-colors mb-2 cursor-pointer"
                    >
                      <span className="flex items-center space-x-1.5">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>CREATOR DASHBOARD</span>
                      </span>
                      <span className="text-[10px] bg-[#FFB000]/25 px-1.5 py-0.5 rounded text-[#FFD54F]">
                        AUDIT
                      </span>
                    </button>
                  )}

                  {onLockWorkstation && (
                    <button
                      onClick={() => {
                        setShowUserMenu(false);
                        onLockWorkstation();
                      }}
                      className="w-full py-2 px-3 rounded-lg bg-[#07080A]/80 hover:bg-[#1a1d26] border border-[#FFB000]/35 text-[#F5F2EB] font-bold flex items-center justify-between transition-colors text-xs cursor-pointer"
                    >
                      <span className="flex items-center space-x-1.5">
                        <Lock className="w-3.5 h-3.5 text-[#FFB000]" />
                        <span>LOCK / SWITCH USER</span>
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#FFB000]/15 text-[#FFD54F] font-bold">
                        GOOGLE AUTH
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
