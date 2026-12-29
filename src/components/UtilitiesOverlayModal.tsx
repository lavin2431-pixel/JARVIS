import React, { useState, useEffect } from 'react';
import {
  X,
  Shield,
  Wrench,
  Code,
  CheckSquare,
  Sparkles,
  Users,
  Grid,
  Tv,
  Laptop,
  Camera,
  Monitor,
  Radio,
  Mail,
  MessageCircle,
  Music,
  Cpu,
  Calculator,
  Atom,
  Brain,
  Bell,
  Volume2,
  VolumeX,
  Lock,
  Power,
  Plus,
  Trash2,
  Timer,
  Sliders,
  Search,
  MapPin,
  ShieldCheck,
  Orbit,
  Activity,
  KeyRound,
  CheckCircle2,
  Smartphone,
  ScanEye,
  ClipboardList,
  Sun,
} from 'lucide-react';
import { JarvisSettings, Persona } from '../types';
import { UserProfile } from '../types/auth';
import { audioManager } from '../utils/audio';
import { alarmManager, StarkAlarm } from '../utils/alarms';
import { loadStoredVoiceProfile } from '../utils/voiceBiometrics';
import { PWAInstallButton } from './PWAInstallButton';

export type OverlayMode = 'utilities' | 'defense' | 'protocols';

interface UtilitiesOverlayModalProps {
  isOpen: boolean;
  mode: OverlayMode;
  onClose: () => void;
  settings: JarvisSettings;
  onUpdateSettings: (newSettings: Partial<JarvisSettings>) => void;
  currentPersona: Persona;
  currentUser?: UserProfile | null;
  isTvConnected: boolean;
  isLaptopConnected?: boolean;
  isAndroidConnected?: boolean;
  isMuted: boolean;
  memoryCount: number;
  onToggleMute: (mute: boolean) => void;
  onOpenSubsystem: (
    target:
      | 'live'
      | 'camera-orb'
      | 'screen-orb'
      | 'camera-modal'
      | 'sandbox'
      | 'tasks'
      | 'brainstorm'
      | 'personas'
      | 'apps'
      | 'tv'
      | 'laptop'
      | 'android'
      | 'gmail'
      | 'whatsapp'
      | 'music'
      | 'council'
      | 'mission'
      | 'calculator'
      | 'reactor'
      | 'diagnostics'
      | 'memory'
      | 'biometric'
      | 'lock'
      | 'creator'
      | 'shutdown'
      | 'voice-profile'
      | 'scan-screen'
      | 'read-clipboard'
      | 'system-briefing'
  ) => void;
  onQuickImagePrompt: () => void;
  voiceProfileVersion?: number;
}

export const UtilitiesOverlayModal: React.FC<UtilitiesOverlayModalProps> = ({
  isOpen,
  mode,
  onClose,
  settings,
  onUpdateSettings,
  currentPersona,
  currentUser,
  isTvConnected,
  isLaptopConnected = false,
  isAndroidConnected = false,
  isMuted,
  memoryCount,
  onToggleMute,
  onOpenSubsystem,
  onQuickImagePrompt,
  voiceProfileVersion = 0,
}) => {
  const [alarms, setAlarms] = useState<StarkAlarm[]>(alarmManager.getAlarms());
  const [alarmMins, setAlarmMins] = useState('5');
  const [alarmLabel, setAlarmLabel] = useState('');
  const [enrolledVoiceProfile, setEnrolledVoiceProfile] = useState(() => loadStoredVoiceProfile());

  useEffect(() => {
    setEnrolledVoiceProfile(loadStoredVoiceProfile());
  }, [isOpen, voiceProfileVersion]);

  useEffect(() => {
    if (!isOpen) return;
    return alarmManager.subscribe((list) => setAlarms([...list]));
  }, [isOpen]);

  if (!isOpen) return null;

  const isCreatorLavin = Boolean(currentUser?.isAdmin);

  const title =
    mode === 'defense'
      ? 'Privacy, Security & Alarms'
      : mode === 'protocols'
      ? 'System Tools & Personas'
      : 'Utilities & Settings';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#07080A]/65 backdrop-blur-2xl animate-in fade-in duration-150">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col hud-glass-modal glass-sheen rounded-3xl overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-white/10 hud-glass-subtle">
          <div className="flex items-center gap-2.5">
            {mode === 'defense' ? (
              <Shield className="w-5 h-5 text-[#FFB000]" />
            ) : (
              <Wrench className="w-5 h-5 text-[#FFB000]" />
            )}
            <h2 className="text-sm sm:text-base font-bold text-[#FFD54F]">
              {title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="hud-glass-button p-2 rounded-xl text-[#FFB000] hover:text-[#FFD54F] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {/* DEFENSE & ALARMS SECTION */}
          {mode === 'defense' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => onToggleMute(!isMuted)}
                  className={`p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                    isMuted
                      ? 'bg-[#FF3B30]/15 backdrop-blur-md border-[#FF3B30] text-[#FF3B30]'
                      : 'hud-glass-tile hover:border-[#FFD54F] text-[#F5F2EB]'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    {isMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5 text-[#FFB000]" />}
                    <span className="text-[11px] font-bold">{isMuted ? 'Muted' : 'Active'}</span>
                  </div>
                  <div className="font-bold text-sm">{isMuted ? 'Unmute Audio' : 'Privacy Mute'}</div>
                  <div className="text-[11px] text-[#9CA3AF] mt-0.5">
                    Quickly silence all JARVIS voice output
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSubsystem('biometric');
                  }}
                  className="p-4 rounded-2xl hud-glass-tile hover:border-[#FFD54F] text-left transition-all cursor-pointer"
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <ShieldCheck className="w-5 h-5 text-[#FFB000]" />
                    <span className="text-[11px] text-[#FFD54F] font-semibold">Scan</span>
                  </div>
                  <div className="font-bold text-sm text-[#F5F2EB]">Biometric Check</div>
                  <div className="text-[11px] text-[#9CA3AF] mt-0.5">Identity &amp; clearance check</div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSubsystem('lock');
                  }}
                  className="p-4 rounded-2xl hud-glass-tile hover:border-[#FFD54F] text-left transition-all cursor-pointer"
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <Lock className="w-5 h-5 text-[#FFB000]" />
                    <span className="text-[11px] text-[#FFD54F] font-semibold">Lock</span>
                  </div>
                  <div className="font-bold text-sm text-[#F5F2EB]">Lock Screen</div>
                  <div className="text-[11px] text-[#9CA3AF] mt-0.5">Require Google sign-in gate</div>
                </button>
              </div>

              {/* Alarms & Timers Manager */}
              <div className="p-4 rounded-2xl hud-glass-tile space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[#FFD54F] font-bold text-sm">
                    <Bell className="w-4 h-4 text-[#FFB000]" />
                    <span>Alarms &amp; Timers</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {[
                      { label: '+1m', secs: 60 },
                      { label: '+5m', secs: 300 },
                      { label: '+15m', secs: 900 },
                      { label: '+30m', secs: 1800 },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => {
                          alarmManager.createAlarm(p.secs, `Quick ${p.label} Timer`);
                          audioManager.playHudChirp('engage');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#12141A] border border-[#FFB000]/35 hover:border-[#FFD54F] text-[#FFD54F] font-bold cursor-pointer"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const mins = parseFloat(alarmMins) || 5;
                    alarmManager.createAlarm(mins * 60, alarmLabel.trim() || 'Tactical Directive');
                    setAlarmLabel('');
                    audioManager.playHudChirp('engage');
                  }}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="number"
                    min="1"
                    max="1440"
                    value={alarmMins}
                    onChange={(e) => setAlarmMins(e.target.value)}
                    className="w-16 px-2.5 py-1.5 rounded-lg bg-[#12141A] border border-[#FFB000]/40 text-[#F5F2EB] text-center"
                  />
                  <span className="text-[#9CA3AF]">min</span>
                  <input
                    type="text"
                    value={alarmLabel}
                    onChange={(e) => setAlarmLabel(e.target.value)}
                    placeholder="Alarm label (e.g., Reactor Check)"
                    className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg bg-[#12141A] border border-[#FFB000]/40 text-[#F5F2EB]"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>SET ALARM</span>
                  </button>
                </form>

                {alarms.length === 0 ? (
                  <div className="text-center text-[#9CA3AF] py-2">No active timers scheduled.</div>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {alarms.map((a) => (
                      <div
                        key={a.id}
                        className="px-3 py-2 rounded-xl bg-[#12141A]/85 border border-[#FFB000]/25 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Timer className="w-3.5 h-3.5 text-[#FFB000] shrink-0" />
                          <span className="truncate font-bold text-[#F5F2EB]">{a.label}</span>
                          <span className="text-[10px] text-[#9CA3AF]">
                            {a.isDismissed ? 'Done' : new Date(a.targetTime).toLocaleTimeString()}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {!a.isDismissed && (
                            <button
                              type="button"
                              onClick={() => alarmManager.dismissAlarm(a.id)}
                              className="px-2 py-0.5 rounded bg-[#FFB000]/20 text-[#FFD54F] text-[10px] font-bold cursor-pointer"
                            >
                              STOP
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => alarmManager.deleteAlarm(a.id)}
                            className="text-[#9CA3AF] hover:text-[#FF3B30] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSubsystem('shutdown');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-[#FF3B30]/15 border border-[#FF3B30]/55 text-[#FF3B30] hover:bg-[#FF3B30]/25 font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Power className="w-4 h-4" />
                  <span>EMERGENCY SHUTDOWN TEST</span>
                </button>
              </div>
            </>
          )}

          {/* UTILITIES / PROTOCOLS SECTION */}
          {mode !== 'defense' && (
            <>
              <div>
                <div className="text-[#9CA3AF] mb-2.5 font-semibold text-xs">Apps &amp; Tools</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                  {[
                    { id: 'scan-screen', label: 'SCAN SCREEN', icon: ScanEye, sub: 'Single-Frame AI Vision' },
                    { id: 'read-clipboard', label: 'READ CLIPBOARD', icon: ClipboardList, sub: 'Explain or Debug Copy' },
                    { id: 'system-briefing', label: 'SYSTEM BRIEFING', icon: Sun, sub: 'Kaithal Time & Status' },
                    { id: 'live', label: 'Live Voice HUD', icon: Radio, sub: 'Voice & Vision Call' },
                    { id: 'camera-orb', label: 'Orb Live Vision', icon: Camera, sub: 'Camera inside Orb' },
                    { id: 'screen-orb', label: 'Screen Vision AI', icon: Monitor, sub: 'See Screen & Decide' },
                    { id: 'camera-modal', label: 'Camera Inspector', icon: Atom, sub: 'Detect Objects' },
                    { id: 'sandbox', label: 'Code Sandbox', icon: Code, sub: 'Live Code Editor' },
                    { id: 'laptop', label: 'Laptop Control', icon: Laptop, sub: isLaptopConnected ? 'Online · Ready' : 'Cursor & YouTube' },
                    { id: 'android', label: 'Android Phone & Tab', icon: Smartphone, sub: isAndroidConnected ? 'ADB Online' : 'Touch & Apps' },
                    { id: 'tv', label: 'Android TV Remote', icon: Tv, sub: isTvConnected ? 'Connected' : 'TV Control' },
                    { id: 'memory', label: 'Memory Vault', icon: Brain, sub: `${memoryCount} Saved` },
                    { id: 'tasks', label: 'Task List', icon: CheckSquare, sub: 'To-Dos & Reminders' },
                    { id: 'brainstorm', label: 'Idea Board', icon: Sparkles, sub: 'Brainstorm Ideas' },
                    { id: 'personas', label: 'AI Personas', icon: Users, sub: currentPersona.name },
                    { id: 'apps', label: 'App Launcher', icon: Grid, sub: 'Web & System Apps' },
                    { id: 'gmail', label: 'Gmail Inbox', icon: Mail, sub: 'Read & Send Mail' },
                    { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle, sub: 'Send Messages' },
                    { id: 'music', label: 'Music Generator', icon: Music, sub: 'Create Audio' },
                    { id: 'council', label: 'AI Council', icon: Users, sub: 'Multi-AI Debate' },
                    { id: 'mission', label: 'Mission Control', icon: Orbit, sub: 'Task Automation' },
                    { id: 'calculator', label: 'Calculator', icon: Calculator, sub: 'Math & Science' },
                    { id: 'diagnostics', label: 'System Health', icon: Cpu, sub: 'Device Info' },
                    { id: 'reactor', label: 'Core Theme', icon: Atom, sub: 'Customize Orb' },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          audioManager.playHudChirp('engage');
                          onClose();
                          onOpenSubsystem(item.id as any);
                        }}
                        className="p-3 rounded-xl hud-glass-tile hover:bg-white/10 hover:border-[#FFD54F] text-left transition-all cursor-pointer group"
                      >
                        <Icon className="w-4 h-4 text-[#FFB000] group-hover:text-[#FFD54F] mb-1.5" />
                        <div className="font-semibold text-[#F5F2EB] group-hover:text-[#FFD54F] text-xs truncate">
                          {item.label}
                        </div>
                        <div className="text-[11px] text-[#9CA3AF] truncate">{item.sub}</div>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => {
                      audioManager.playHudChirp('engage');
                      onClose();
                      onQuickImagePrompt();
                    }}
                    className="p-3 rounded-xl hud-glass-active hover:brightness-110 text-left transition-all cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-[#FFD54F] mb-1.5" />
                    <div className="font-semibold text-[#FFD54F] text-xs">Generate Image</div>
                    <div className="text-[11px] text-[#9CA3AF]">Create AI Art</div>
                  </button>

                  {isCreatorLavin && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSubsystem('creator');
                      }}
                      className="p-3 rounded-xl bg-gradient-to-br from-[#FFB000]/20 to-[#FFD54F]/10 backdrop-blur-md border border-[#FFD54F]/60 text-left transition-all cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4 text-[#FFD54F] mb-1.5" />
                      <div className="font-semibold text-[#FFD54F] text-xs">Creator Dashboard</div>
                      <div className="text-[11px] text-[#9CA3AF]">Audit &amp; Logs</div>
                    </button>
                  )}
                </div>
              </div>

              {/* VOICE, SEARCH & SYSTEM SETTINGS */}
              <div className="p-4 rounded-2xl hud-glass-tile space-y-4">
                <div className="flex items-center gap-2 text-[#FFD54F] font-bold text-sm">
                  <Sliders className="w-4 h-4 text-[#FFB000]" />
                  <span>Voice &amp; Display Settings</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="flex justify-between mb-1">
                      <span className="text-[#9CA3AF]">VOICE PITCH</span>
                      <span className="text-[#FFD54F] font-bold">{settings.voicePitch.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      min="0.7"
                      max="1.35"
                      step="0.05"
                      value={settings.voicePitch}
                      onChange={(e) => onUpdateSettings({ voicePitch: parseFloat(e.target.value) })}
                      className="w-full accent-[#FFB000] cursor-pointer"
                    />
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {(['Puck', 'Fenrir', 'Zephyr', 'Charon'] as const).map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => onUpdateSettings({ selectedVoice: v })}
                          className={`px-2.5 py-1 rounded text-[11px] cursor-pointer ${
                            settings.selectedVoice === v
                              ? 'bg-[#FFB000] text-[#07080A] font-bold'
                              : 'bg-[#12141A] border border-[#8C5E1A]/45 text-[#9CA3AF] hover:text-[#FFD54F]'
                          }`}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ useSearch: !settings.useSearch })}
                      className={`px-3 py-2 rounded-xl border flex items-center gap-1.5 cursor-pointer ${
                        settings.useSearch
                          ? 'bg-[#FFB000]/20 border-[#FFD54F] text-[#FFD54F]'
                          : 'bg-[#12141A] border-[#8C5E1A]/45 text-[#9CA3AF]'
                      }`}
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>Search {settings.useSearch ? 'ON' : 'OFF'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ useMaps: !settings.useMaps })}
                      className={`px-3 py-2 rounded-xl border flex items-center gap-1.5 cursor-pointer ${
                        settings.useMaps
                          ? 'bg-[#FFB000]/20 border-[#FFD54F] text-[#FFD54F]'
                          : 'bg-[#12141A] border-[#8C5E1A]/45 text-[#9CA3AF]'
                      }`}
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>Maps {settings.useMaps ? 'ON' : 'OFF'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ voiceOutputEnabled: !settings.voiceOutputEnabled })}
                      className={`px-3 py-2 rounded-xl border flex items-center gap-1.5 cursor-pointer ${
                        settings.voiceOutputEnabled
                          ? 'bg-[#FFB000]/20 border-[#FFD54F] text-[#FFD54F]'
                          : 'bg-[#12141A] border-[#8C5E1A]/45 text-[#9CA3AF]'
                      }`}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>TTS {settings.voiceOutputEnabled ? 'ON' : 'OFF'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ scanlinesEnabled: !settings.scanlinesEnabled })}
                      className={`px-3 py-2 rounded-xl border flex items-center gap-1.5 cursor-pointer ${
                        settings.scanlinesEnabled
                          ? 'bg-[#FFB000]/20 border-[#FFD54F] text-[#FFD54F]'
                          : 'bg-[#12141A] border-[#8C5E1A]/45 text-[#9CA3AF]'
                      }`}
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      <span>Scanlines {settings.scanlinesEnabled ? 'ON' : 'OFF'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({
                          recommendationMode: !(settings.recommendationMode !== false),
                        })
                      }
                      className={`col-span-2 px-3 py-2 rounded-xl border flex items-center justify-between gap-1.5 cursor-pointer ${
                        settings.recommendationMode !== false
                          ? 'bg-[#FFB000]/20 border-[#FFD54F] text-[#FFD54F]'
                          : 'bg-[#12141A] border-[#8C5E1A]/45 text-[#9CA3AF]'
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Live Recommendations</span>
                      </span>
                      <span className="font-bold">
                        {settings.recommendationMode !== false ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* VOICE PROFILE & SPEAKER LOCK SETTINGS */}
                <div className="pt-3 border-t border-[#8C5E1A]/35 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-[#FFB000]" />
                      <span className="font-bold text-[#FFD54F]">
                        SPEAKER VERIFICATION (VOICE LOCK)
                      </span>
                      {enrolledVoiceProfile ? (
                        <span className="px-2 py-0.5 rounded bg-[#FFB000]/20 border border-[#FFD54F]/60 text-[#FFD54F] text-[10px] font-bold flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Voiceprint Enrolled</span>
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-[#12141A] border border-[#8C5E1A]/45 text-[#9CA3AF] text-[10px]">
                          Not Enrolled
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        audioManager.playHudChirp('engage');
                        onClose();
                        onOpenSubsystem('voice-profile');
                      }}
                      className="px-3.5 py-1.5 rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-[0_0_12px_rgba(255,176,0,0.3)]"
                    >
                      <Activity className="w-3.5 h-3.5" />
                      <span>Voice Profile</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                    <button
                      type="button"
                      onClick={() => {
                        if (!enrolledVoiceProfile) {
                          onClose();
                          onOpenSubsystem('voice-profile');
                          return;
                        }
                        onUpdateSettings({ voiceLockEnabled: !settings.voiceLockEnabled });
                        audioManager.playHudChirp('click');
                      }}
                      className={`px-3 py-2 rounded-xl border font-bold text-[11px] flex items-center justify-between cursor-pointer ${
                        settings.voiceLockEnabled && enrolledVoiceProfile
                          ? 'bg-[#FFB000]/20 border-[#FFD54F] text-[#FFD54F]'
                          : 'bg-[#12141A] border-[#8C5E1A]/45 text-[#9CA3AF]'
                      }`}
                    >
                      <span>VOICE LOCK</span>
                      <span>{settings.voiceLockEnabled && enrolledVoiceProfile ? 'ON' : 'OFF'}</span>
                    </button>

                    <div className="flex items-center gap-1 bg-[#12141A] p-1 rounded-xl border border-[#8C5E1A]/40">
                      {(['strict', 'balanced', 'relaxed'] as const).map((lvl) => {
                        const active = (settings.voiceLockStrictness || 'balanced') === lvl;
                        return (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => {
                              onUpdateSettings({ voiceLockStrictness: lvl });
                              audioManager.playHudChirp('click');
                            }}
                            className={`flex-1 py-1 rounded-lg text-[10px] font-bold capitalize cursor-pointer ${
                              active
                                ? 'bg-[#FFB000] text-[#07080A]'
                                : 'text-[#9CA3AF] hover:text-[#FFD54F]'
                            }`}
                          >
                            {lvl}
                          </button>
                        );
                      })}
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px]">
                        <span className="text-[#9CA3AF]">RMS NOISE GATE</span>
                        <span className="text-[#FFD54F] font-bold tabular-nums">
                          {(settings.voiceNoiseGateFloor ?? 0.012).toFixed(3)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0.004"
                        max="0.060"
                        step="0.002"
                        value={settings.voiceNoiseGateFloor ?? 0.012}
                        onChange={(e) =>
                          onUpdateSettings({ voiceNoiseGateFloor: parseFloat(e.target.value) })
                        }
                        className="w-full accent-[#FFB000] cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              </div>
              {/* INSTALL ANDROID / DESKTOP PWA CARD */}
              <div className="p-4 rounded-2xl hud-glass-tile flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-bold text-[#FFD54F] text-sm">
                    Install J.A.R.V.I.S. App on Phone / Tablet / Laptop
                  </div>
                  <div className="text-[11px] text-[#9CA3AF] mt-0.5">
                    Add directly to your Android home screen for full-screen standalone HUD launch &amp; quick offline startup.
                  </div>
                </div>
                <PWAInstallButton />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
