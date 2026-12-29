import React, { useState } from 'react';
import { 
  Code, MessageSquare, CheckSquare, Sparkles, Shield, Grid, Lock, 
  Camera, Terminal, Play, Square, SkipForward, Cpu, Battery, Settings, Volume2, Radio,
  Layers, Zap, Flame, Compass, RefreshCw, Activity
} from 'lucide-react';
import { audioManager } from '../utils/audio';

interface JarvisLiquidFrameProps {
  children: React.ReactNode;
  activeTab: 'chat' | 'sandbox' | 'tasks' | 'brainstorm' | 'personas';
  onChangeTab: (tab: 'chat' | 'sandbox' | 'tasks' | 'brainstorm' | 'personas') => void;
  onOpenAppLauncher: () => void;
  onOpenDiagnostics: () => void;
  onOpenCamera: () => void;
  onLockWorkstation: () => void;
  onOpenCreatorDashboard: () => void;
  onOpenImageGen: () => void;
  onOpenMusicGen: () => void;
  userName?: string;
}

export const JarvisLiquidFrame: React.FC<JarvisLiquidFrameProps> = ({
  children,
  activeTab,
  onChangeTab,
  onOpenAppLauncher,
  onOpenDiagnostics,
  onOpenCamera,
  onLockWorkstation,
  onOpenCreatorDashboard,
  onOpenImageGen,
  onOpenMusicGen,
  userName = 'Lavin'
}) => {
  const [stephuusActive, setStephuusActive] = useState(false);
  const [primentyActive, setPrimentyActive] = useState(false);

  const handleStephuusTrigger = () => {
    audioManager.playHudChirp('startup');
    setStephuusActive(true);
    setTimeout(() => setStephuusActive(false), 3000);
  };

  const handlePrimentyTrigger = () => {
    audioManager.playHudChirp('engage');
    setPrimentyActive(true);
    setTimeout(() => setPrimentyActive(false), 3000);
  };

  return (
    <div className="relative min-h-screen bg-[#07080A] text-[#F5F2EB] flex flex-col overflow-x-hidden p-2 sm:p-4 md:p-6">
      {/* Liquid Glass Immersive Outer Border Frame */}
      <div className="absolute inset-0 pointer-events-none z-40 border-[6px] sm:border-[10px] border-[#FFB000]/12 rounded-[2.5rem] shadow-[inset_0_0_50px_rgba(255,176,0,0.12),0_0_50px_rgba(255,176,0,0.08)] backdrop-blur-[2px]" />
      
      {/* Background Stark Neural Matrix Grid */}
      <div className="absolute inset-0 pointer-events-none opacity-20 bg-[radial-gradient(#8C5E1A_1px,transparent_1px)] [background-size:24px_24px]" />

      {/* Top Header Section */}
      <header className="relative z-30 flex flex-col gap-2 mb-4">
        {/* Topmost Row: DASHBOARD | MK VII | J.A.R.V.I.S. | LAVIN */}
        <div className="flex items-center justify-between gap-4 px-4 py-2 rounded-2xl hud-glass-card">
          <div className="flex items-center space-x-3">
            <button
              onClick={() => {
                audioManager.playHudChirp('engage');
                onOpenCreatorDashboard();
              }}
              className="px-4 py-1.5 rounded-full hud-glass-button text-[#FFD54F] font-mono-hud font-bold text-xs cursor-pointer"
            >
              DASHBOARD
            </button>
            <button
              onClick={() => {
                audioManager.playHudChirp('click');
                onOpenDiagnostics();
              }}
              className="px-4 py-1.5 rounded-full hud-glass-subtle hover:border-[#FFD54F]/60 text-[#F5F2EB] hover:text-[#FFD54F] font-mono-hud font-bold text-xs transition-all cursor-pointer"
            >
              MK VII
            </button>
          </div>

          <div className="flex items-center space-x-2">
            <div className="w-2.5 h-2.5 rounded-full bg-[#FFB000] animate-pulse shadow-[0_0_8px_#FFB000]" />
            <span className="font-orbitron font-black text-lg sm:text-xl tracking-widest hud-title-glow">
              J.A.R.V.I.S.
            </span>
          </div>

          <div className="flex items-center space-x-3">
            <div className="hidden sm:flex items-center space-x-1 text-[10px] font-mono-hud text-[#9CA3AF] bg-[#07080A]/80 px-3 py-1 rounded-full border border-[#8C5E1A]/40">
              <span className="w-2 h-2 rounded-full bg-[#FFB000] animate-ping" />
              <span>ONLINE // 95%</span>
            </div>
            <button
              onClick={() => {
                audioManager.playHudChirp('engage');
                onOpenCreatorDashboard();
              }}
              className="px-4 py-1.5 rounded-full bg-[#FFB000]/20 hover:bg-[#FFB000]/30 border border-[#FFD54F]/60 text-[#FFD54F] font-mono-hud font-bold text-xs shadow-[0_0_15px_rgba(255,176,0,0.3)] transition-all cursor-pointer flex items-center space-x-1.5"
            >
              <Shield className="w-3.5 h-3.5 text-[#FFB000]" />
              <span className="uppercase">{userName}</span>
            </button>
          </div>
        </div>

        {/* Secondary Navigation Row */}
        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-4 px-4 py-2 rounded-xl bg-[#12141A]/75 border border-[#8C5E1A]/40 font-mono-hud text-xs">
          <button
            onClick={() => {
              audioManager.playHudChirp('click');
              onChangeTab('sandbox');
            }}
            className={`px-3 py-1.5 rounded-lg transition-all flex items-center space-x-1.5 cursor-pointer ${
              activeTab === 'sandbox'
                ? 'bg-[#FFB000] text-[#07080A] font-bold shadow-[0_0_15px_rgba(255,176,0,0.45)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
            }`}
          >
            <Code className="w-3.5 h-3.5" />
            <span>CODE SANDBOX</span>
          </button>

          <button
            onClick={() => {
              audioManager.playHudChirp('click');
              onChangeTab('chat');
            }}
            className={`px-3 py-1.5 rounded-lg transition-all flex items-center space-x-1.5 cursor-pointer ${
              activeTab === 'chat'
                ? 'bg-[#FFB000] text-[#07080A] font-bold shadow-[0_0_15px_rgba(255,176,0,0.45)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Communications</span>
          </button>

          <button
            onClick={() => {
              audioManager.playHudChirp('click');
              onChangeTab('tasks');
            }}
            className={`px-3 py-1.5 rounded-lg transition-all flex items-center space-x-1.5 cursor-pointer ${
              activeTab === 'tasks'
                ? 'bg-[#FFB000] text-[#07080A] font-bold shadow-[0_0_15px_rgba(255,176,0,0.45)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
            }`}
          >
            <CheckSquare className="w-3.5 h-3.5" />
            <span>Task Directives</span>
          </button>

          <button
            onClick={() => {
              audioManager.playHudChirp('click');
              onChangeTab('brainstorm');
            }}
            className={`px-3 py-1.5 rounded-lg transition-all flex items-center space-x-1.5 cursor-pointer ${
              activeTab === 'brainstorm'
                ? 'bg-[#FFD54F] text-[#07080A] font-bold shadow-[0_0_15px_rgba(255,213,79,0.45)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Brainstorm Matrix</span>
          </button>

          <button
            onClick={() => {
              audioManager.playHudChirp('click');
              onChangeTab('personas');
            }}
            className={`px-3 py-1.5 rounded-lg transition-all flex items-center space-x-1.5 cursor-pointer ${
              activeTab === 'personas'
                ? 'bg-[#FFB000] text-[#07080A] font-bold shadow-[0_0_15px_rgba(255,176,0,0.45)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Persona Vault</span>
          </button>
        </div>
      </header>

      {/* Workspace Body Layout */}
      <div className="flex-1 flex gap-3 relative z-20">
        {/* Left Vertical Button Deck */}
        <aside className="hidden lg:flex flex-col space-y-2.5 w-44 shrink-0 font-mono-hud text-xs">
          <button
            onClick={() => {
              audioManager.playHudChirp('engage');
              onOpenCreatorDashboard();
            }}
            className="w-full px-4 py-2.5 rounded-xl hud-glass-button text-[#F5F2EB] font-bold flex items-center justify-between cursor-pointer"
          >
            <span>DASHBOARD</span>
            <Activity className="w-3.5 h-3.5 text-[#FFB000]" />
          </button>

          <button
            onClick={() => {
              audioManager.playHudChirp('engage');
              onOpenAppLauncher();
            }}
            className="w-full px-4 py-2.5 rounded-xl hud-glass-button text-[#F5F2EB] font-bold flex items-center justify-between cursor-pointer"
          >
            <span>APPS DECK</span>
            <Grid className="w-3.5 h-3.5 text-[#FFB000]" />
          </button>

          <button
            onClick={() => {
              audioManager.playHudChirp('engage');
              onOpenImageGen();
            }}
            className="w-full px-4 py-2.5 rounded-xl hud-glass-button text-[#F5F2EB] font-bold flex items-center justify-between cursor-pointer"
          >
            <span>TEMPLATES</span>
            <Layers className="w-3.5 h-3.5 text-[#FFB000]" />
          </button>

          <button
            onClick={handleStephuusTrigger}
            className={`w-full px-4 py-2.5 rounded-xl border font-bold flex items-center justify-between transition-all cursor-pointer ${
              stephuusActive
                ? 'bg-[#FFB000] text-[#07080A] border-[#FFD54F] shadow-[0_0_20px_rgba(255,176,0,0.55)]'
                : 'hud-glass-button text-[#F5F2EB]'
            }`}
          >
            <span>STEPHUUS</span>
            <Zap className={`w-3.5 h-3.5 ${stephuusActive ? 'text-[#07080A]' : 'text-[#FFD54F]'}`} />
          </button>

          <button
            onClick={handlePrimentyTrigger}
            className={`w-full px-4 py-2.5 rounded-xl border font-bold flex items-center justify-between transition-all cursor-pointer ${
              primentyActive
                ? 'bg-[#FFD54F] text-[#07080A] border-[#FFD54F] shadow-[0_0_20px_rgba(255,213,79,0.55)]'
                : 'hud-glass-button text-[#F5F2EB]'
            }`}
          >
            <span>PRIMENTY</span>
            <Flame className={`w-3.5 h-3.5 ${primentyActive ? 'text-[#07080A]' : 'text-[#FFB000]'}`} />
          </button>

          <button
            onClick={() => {
              audioManager.playHudChirp('click');
              onOpenMusicGen();
            }}
            className="w-full px-4 py-2.5 rounded-xl bg-[#07080A] hover:bg-[#12141A] border border-[#8C5E1A]/40 text-[#FFB000] font-bold flex items-center justify-center transition-all cursor-pointer tracking-widest"
          >
            ...
          </button>
        </aside>

        {/* Center Main Viewport Content */}
        <main className="flex-1 flex flex-col hud-glass-card rounded-2xl overflow-hidden relative">
          {children}
        </main>

        {/* Right Vertical Indicators & Action Deck */}
        <aside className="hidden lg:flex flex-col space-y-3 w-36 shrink-0 font-mono-hud text-xs">
          <div className="px-3 py-2 rounded-xl hud-glass-card text-center font-bold text-[#FFD54F]">
            [95%]
          </div>

          <button
            onClick={() => {
              audioManager.playHudChirp('alert');
              onLockWorkstation();
            }}
            className="w-full px-3 py-2.5 rounded-xl bg-[#FFB000]/20 hover:bg-[#FFB000]/30 border border-[#FFD54F]/60 text-[#FFD54F] font-bold flex items-center justify-center space-x-1.5 shadow-[0_0_15px_rgba(255,176,0,0.3)] transition-all cursor-pointer"
            title="Lock Workstation & Engage Google Auth"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>LOCK</span>
          </button>

          <button
            onClick={() => {
              audioManager.playHudChirp('engage');
              onOpenCamera();
            }}
            className="w-full p-3 rounded-xl hud-glass-button text-[#FFB000] flex items-center justify-center cursor-pointer"
            title="Open Optical Neural Camera"
          >
            <Camera className="w-5 h-5 text-[#FFB000]" />
          </button>

          <button
            onClick={() => {
              audioManager.playHudChirp('alert');
              onLockWorkstation();
            }}
            className="w-full p-3 rounded-xl hud-glass-button text-[#FFD54F] flex items-center justify-center cursor-pointer group"
            title="Biometric Security Gate"
          >
            <Lock className="w-5 h-5 text-[#FFB000] group-hover:scale-110 transition-transform" />
          </button>
        </aside>
      </div>
    </div>
  );
};
