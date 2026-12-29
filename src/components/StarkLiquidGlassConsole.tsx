import React, { useState } from 'react';
import { 
  Code, MessageSquare, CheckSquare, Sparkles, Shield, Grid, Lock, 
  Camera, Terminal, Play, Square, SkipForward, Cpu, Battery, Settings, Volume2, Radio,
  Layers, Zap, Flame, Compass, RefreshCw, Activity, Search
} from 'lucide-react';
import { audioManager } from '../utils/audio';
import { JarvisSettings, Persona, TaskItem, IdeaCard } from '../types';
import { UserProfile } from '../types/auth';

interface StarkLiquidGlassConsoleProps {
  activeTab: 'chat' | 'sandbox' | 'tasks' | 'brainstorm' | 'personas';
  onChangeTab: (tab: 'chat' | 'sandbox' | 'tasks' | 'brainstorm' | 'personas') => void;
  onOpenAppLauncher: () => void;
  onOpenDiagnostics: () => void;
  onOpenCamera: () => void;
  onLockWorkstation: () => void;
  onOpenCreatorDashboard: () => void;
  onOpenImageGen: () => void;
  onOpenMusicGen: () => void;
  currentUser?: UserProfile | null;
  children?: React.ReactNode;
}

export const StarkLiquidGlassConsole: React.FC<StarkLiquidGlassConsoleProps> = ({
  activeTab,
  onChangeTab,
  onOpenAppLauncher,
  onOpenDiagnostics,
  onOpenCamera,
  onLockWorkstation,
  onOpenCreatorDashboard,
  onOpenImageGen,
  onOpenMusicGen,
  currentUser,
  children
}) => {
  const [queryText, setQueryText] = useState('Write a Python script for real-time facial feature tracking...');
  const [activeSubTemplate, setActiveSubTemplate] = useState<'templates' | 'ranplates' | 'dilange'>('templates');
  const [sandboxActionState, setSandboxActionState] = useState<string>('READY');

  const handleButtonClick = (actionName: string) => {
    audioManager.playHudChirp('engage');
    setSandboxActionState(`EXECUTING: ${actionName}`);
    setTimeout(() => setSandboxActionState('READY'), 2500);
  };

  return (
    <div className="relative min-h-screen bg-[#07080A] text-[#F5F2EB] flex flex-col items-center justify-center p-2 sm:p-4 select-none overflow-x-hidden font-rajdhani">
      {/* Background Circuit Board & Neural Matrix Pattern */}
      <div className="absolute inset-0 pointer-events-none opacity-30 bg-[radial-gradient(#8C5E1A_1px,transparent_1px)] [background-size:32px_32px]" />
      <div className="absolute inset-0 pointer-events-none opacity-15 bg-[linear-gradient(to_right,rgba(140,94,26,0.35)_1px,transparent_1px),linear-gradient(to_bottom,rgba(140,94,26,0.35)_1px,transparent_1px)] [background-size:64px_64px]" />

      {/* Liquid Glass Outer Window Frame */}
      <div className="relative z-20 w-full max-w-[1400px] hud-glass-modal rounded-[2.5rem] p-4 sm:p-6 flex flex-col gap-5">
        
        {/* Top Header Bar */}
        <div className="flex items-center justify-between gap-4">
          {/* Dashboard Pill */}
          <button
            onClick={() => {
              audioManager.playHudChirp('engage');
              onOpenCreatorDashboard();
            }}
            className="px-6 py-2 rounded-full hud-glass-button text-[#FFD54F] font-mono-hud font-bold text-xs tracking-wider cursor-pointer"
          >
            DASHBOARD
          </button>

          {/* MK VII Pill */}
          <button
            onClick={() => {
              audioManager.playHudChirp('click');
              onOpenDiagnostics();
            }}
            className="px-6 py-2 rounded-full hud-glass-button text-[#F5F2EB] font-mono-hud font-bold text-xs tracking-wider cursor-pointer"
          >
            MK VII
          </button>

          {/* Center J.A.R.V.I.S. Title Badge */}
          <div className="px-8 py-2.5 rounded-full bg-[#12141A]/90 border-2 border-[#FFB000]/45 shadow-[0_0_24px_rgba(255,176,0,0.35)] flex items-center space-x-2">
            <span className="w-2 h-2 rounded-full bg-[#FFB000] animate-pulse" />
            <span className="font-orbitron font-black text-lg sm:text-2xl tracking-[0.2em] hud-title-glow">
              J.A.R.V.I.S.
            </span>
          </div>

          {/* Lavin User Pill */}
          <button
            onClick={() => {
              audioManager.playHudChirp('engage');
              onOpenCreatorDashboard();
            }}
            className="px-6 py-2 rounded-full hud-glass-button text-[#FFD54F] font-mono-hud font-bold text-xs tracking-wider cursor-pointer flex items-center space-x-2"
          >
            <Shield className="w-3.5 h-3.5 text-[#FFB000]" />
            <span>{currentUser?.name || 'LAVIN'}</span>
          </button>
        </div>

        {/* Secondary Sub-Navigation Bar */}
        <div className="flex flex-wrap items-center justify-center gap-3 px-6 py-2 rounded-2xl bg-[#07080A]/85 border border-[#8C5E1A]/40 font-mono-hud text-xs shadow-inner">
          <button
            onClick={() => {
              audioManager.playHudChirp('click');
              onChangeTab('sandbox');
            }}
            className={`px-5 py-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'sandbox'
                ? 'bg-[#FFB000] text-[#07080A] font-bold shadow-[0_0_15px_rgba(255,176,0,0.45)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
            }`}
          >
            CODE SANDBOX
          </button>

          <button
            onClick={() => {
              audioManager.playHudChirp('click');
              onChangeTab('chat');
            }}
            className={`px-5 py-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'chat'
                ? 'bg-[#FFB000] text-[#07080A] font-bold shadow-[0_0_15px_rgba(255,176,0,0.45)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
            }`}
          >
            Communications
          </button>

          <button
            onClick={() => {
              audioManager.playHudChirp('click');
              onChangeTab('tasks');
            }}
            className={`px-5 py-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'tasks'
                ? 'bg-[#FFB000] text-[#07080A] font-bold shadow-[0_0_15px_rgba(255,176,0,0.45)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
            }`}
          >
            Task Directives
          </button>

          <button
            onClick={() => {
              audioManager.playHudChirp('click');
              onChangeTab('brainstorm');
            }}
            className={`px-5 py-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'brainstorm'
                ? 'bg-[#FFD54F] text-[#07080A] font-bold shadow-[0_0_15px_rgba(255,213,79,0.45)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
            }`}
          >
            Brainstorm Matrix
          </button>

          <button
            onClick={() => {
              audioManager.playHudChirp('click');
              onChangeTab('personas');
            }}
            className={`px-5 py-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'personas'
                ? 'bg-[#FFB000] text-[#07080A] font-bold shadow-[0_0_15px_rgba(255,176,0,0.45)]'
                : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
            }`}
          >
            Persona Vault
          </button>
        </div>

        {/* Main Workspace Body */}
        <div className="flex gap-4 items-stretch">
          
          {/* Left Vertical Button Deck */}
          <div className="hidden lg:flex flex-col space-y-3 w-48 shrink-0 font-mono-hud text-xs">
            <button
              onClick={() => {
                audioManager.playHudChirp('engage');
                onOpenCreatorDashboard();
              }}
              className="px-5 py-3 rounded-2xl hud-glass-button text-[#F5F2EB] font-bold text-left cursor-pointer"
            >
              DASHBOARD
            </button>

            <button
              onClick={() => {
                audioManager.playHudChirp('engage');
                onOpenAppLauncher();
              }}
              className="px-5 py-3 rounded-2xl hud-glass-button text-[#F5F2EB] font-bold text-left cursor-pointer"
            >
              APPS DECK
            </button>

            <button
              onClick={() => {
                audioManager.playHudChirp('engage');
                onOpenImageGen();
              }}
              className="px-5 py-3 rounded-2xl hud-glass-button text-[#F5F2EB] font-bold text-left cursor-pointer"
            >
              TEMPLATES
            </button>

            <button
              onClick={() => {
                audioManager.playHudChirp('startup');
                handleButtonClick('STEPHUUS');
              }}
              className="px-5 py-3 rounded-2xl hud-glass-button text-[#F5F2EB] font-bold text-left cursor-pointer flex items-center justify-between"
            >
              <span>STEPHUUS</span>
              <span className="w-2 h-2 rounded-full bg-[#FFB000] animate-ping" />
            </button>

            <button
              onClick={() => {
                audioManager.playHudChirp('engage');
                handleButtonClick('PRIMENTY');
              }}
              className="px-5 py-3 rounded-2xl hud-glass-button text-[#F5F2EB] font-bold text-left cursor-pointer"
            >
              PRIMENTY
            </button>

            <button
              onClick={() => {
                audioManager.playHudChirp('click');
                onOpenMusicGen();
              }}
              className="px-5 py-3 rounded-2xl bg-[#07080A] hover:bg-[#12141A] border border-[#8C5E1A]/40 text-[#FFB000] font-bold tracking-widest text-center cursor-pointer"
            >
              ...
            </button>
          </div>

          {/* Center Content Panel */}
          <div className="flex-1 hud-glass-card rounded-3xl p-4 sm:p-6 relative flex flex-col min-h-[520px]">
            
            {activeTab === 'sandbox' ? (
              <div className="flex-1 flex flex-col space-y-4">
                {/* Sandbox Header & Sub-buttons */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#8C5E1A]/40 pb-4">
                  <div>
                    <h2 className="font-orbitron font-bold text-base sm:text-lg hud-title-glow">
                      STARK NEURAL CODE SANDBOX
                    </h2>
                    <p className="text-xs text-[#9CA3AF] font-mono-hud">
                      AI Full-Stack Code Generation & Optical Vision Matrix...
                    </p>
                  </div>

                  <div className="flex items-center space-x-2 font-mono-hud text-xs">
                    <button
                      onClick={() => {
                        audioManager.playHudChirp('click');
                        setActiveSubTemplate('templates');
                      }}
                      className={`px-4 py-1.5 rounded-full border transition-all cursor-pointer ${
                        activeSubTemplate === 'templates'
                          ? 'bg-[#FFB000] text-[#07080A] font-bold border-[#FFD54F]'
                          : 'bg-[#12141A] border-[#8C5E1A]/50 text-[#9CA3AF] hover:text-[#FFD54F]'
                      }`}
                    >
                      TEMPLATES
                    </button>
                    <button
                      onClick={() => {
                        audioManager.playHudChirp('click');
                        setActiveSubTemplate('ranplates');
                      }}
                      className={`px-4 py-1.5 rounded-full border transition-all cursor-pointer ${
                        activeSubTemplate === 'ranplates'
                          ? 'bg-[#FFB000] text-[#07080A] font-bold border-[#FFD54F]'
                          : 'bg-[#12141A] border-[#8C5E1A]/50 text-[#9CA3AF] hover:text-[#FFD54F]'
                      }`}
                    >
                      RANPLATES
                    </button>
                    <button
                      onClick={() => {
                        audioManager.playHudChirp('click');
                        setActiveSubTemplate('dilange');
                      }}
                      className={`px-4 py-1.5 rounded-full border transition-all cursor-pointer ${
                        activeSubTemplate === 'dilange'
                          ? 'bg-[#FFB000] text-[#07080A] font-bold border-[#FFD54F]'
                          : 'bg-[#12141A] border-[#8C5E1A]/50 text-[#9CA3AF] hover:text-[#FFD54F]'
                      }`}
                    >
                      DILANGE
                    </button>
                  </div>
                </div>

                {/* Query Input Bar */}
                <div className="relative">
                  <input
                    type="text"
                    value={queryText}
                    onChange={(e) => setQueryText(e.target.value)}
                    className="w-full px-5 py-3.5 rounded-2xl hud-glass-input text-[#F5F2EB] font-mono-hud text-sm focus:outline-none placeholder:text-[#9CA3AF]/50"
                    placeholder="Enter code generation directive..."
                  />
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono-hud text-[#FFD54F] bg-[#12141A] px-2.5 py-1 rounded-lg border border-[#FFB000]/40">
                    {sandboxActionState}
                  </div>
                </div>

                {/* Code Workspace Grid */}
                <div className="flex-1 grid grid-cols-1 lg:grid-cols-4 gap-4 items-stretch">
                  {/* Code Editor Viewport */}
                  <div className="lg:col-span-3 bg-[#07080A] border border-[#8C5E1A]/45 rounded-2xl p-4 font-mono-hud text-xs sm:text-sm text-[#F5F2EB] overflow-y-auto max-h-[360px] shadow-inner">
                    <div className="text-[#9CA3AF] mb-2"># J.A.R.V.I.S. Neural Vision &amp; HUD Matrix</div>
                    <div className="text-[#FFB000]">import <span className="text-[#F5F2EB]">cv2</span></div>
                    <div className="text-[#FFB000]">import <span className="text-[#F5F2EB]">numpy</span> as <span className="text-[#F5F2EB]">np</span></div>
                    <br />
                    <div className="text-[#FFD54F]">def <span className="text-[#F5F2EB]">run_stark_optical_feed</span>():</div>
                    <div className="pl-4 text-[#FFB000]">print(<span className="text-[#FFD54F]">"[JARVIS] Initializing optical neural matrix..."</span>)</div>
                    <div className="pl-4 text-[#F5F2EB]">cap = cv2.VideoCapture(<span className="text-[#FFD54F]">0</span>)</div>
                    <br />
                    <div className="pl-4 text-[#FFB000]">while cap.isOpened():</div>
                    <div className="pl-8 text-[#F5F2EB]">ret, frame = cap.read()</div>
                    <div className="pl-8 text-[#FFB000]">if not ret:</div>
                    <div className="pl-12 text-[#FF3B30]">break</div>
                    <br />
                    <div className="text-[#9CA3AF]"># Stark Mark-85 HUD Overlay</div>
                    <div className="text-[#F5F2EB]">h, w = frame.shape[:2]</div>
                    <div className="text-[#9CA3AF]"># Rest of code text as readable, luminous text</div>
                  </div>

                  {/* Right Card Action Buttons */}
                  <div className="flex flex-col justify-center space-y-3">
                    <button
                      onClick={() => handleButtonClick('WRITE CODE')}
                      className="w-full py-3 px-4 rounded-full hud-glass-button text-[#FFD54F] font-mono-hud font-bold text-xs tracking-wider cursor-pointer text-center"
                    >
                      WRITE CODE
                    </button>
                    <button
                      onClick={() => handleButtonClick('CODE EDITOR')}
                      className="w-full py-3 px-4 rounded-full hud-glass-button text-[#FFD54F] font-mono-hud font-bold text-xs tracking-wider cursor-pointer text-center"
                    >
                      CODE EDITOR
                    </button>
                    <button
                      onClick={() => handleButtonClick('CODE SORON')}
                      className="w-full py-3 px-4 rounded-full hud-glass-button text-[#FFD54F] font-mono-hud font-bold text-xs tracking-wider cursor-pointer text-center"
                    >
                      CODE SORON
                    </button>
                  </div>
                </div>

                {/* Bottom Card Playback Controls */}
                <div className="flex items-center justify-end space-x-3 pt-2">
                  <button
                    onClick={() => handleButtonClick('STOP')}
                    className="p-3 rounded-full hud-glass-button text-[#FFB000] cursor-pointer"
                    title="Stop Execution"
                  >
                    <Square className="w-4 h-4 fill-current" />
                  </button>
                  <button
                    onClick={() => handleButtonClick('FAST FORWARD')}
                    className="p-3 rounded-full hud-glass-button text-[#FFB000] cursor-pointer"
                    title="Fast Forward Matrix"
                  >
                    <SkipForward className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => handleButtonClick('NEXT STEP')}
                    className="p-3 rounded-full hud-glass-button text-[#FFB000] cursor-pointer"
                    title="Next Instruction"
                  >
                    <Play className="w-4 h-4 fill-current" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col overflow-y-auto">
                {children}
              </div>
            )}
          </div>

          {/* Right Vertical Action Deck */}
          <div className="hidden lg:flex flex-col space-y-3 w-36 shrink-0 font-mono-hud text-xs items-center">
            {/* Battery / System Load Pill */}
            <div className="w-full py-3 rounded-2xl hud-glass-card text-center font-bold text-[#FFD54F]">
              [95%]
            </div>

            {/* Lock Workstation Pill */}
            <button
              onClick={() => {
                audioManager.playHudChirp('alert');
                onLockWorkstation();
              }}
              className="w-full py-3 px-3 rounded-2xl bg-[#FFB000]/20 hover:bg-[#FFB000]/30 border border-[#FFD54F]/60 text-[#FFD54F] font-bold shadow-[0_0_15px_rgba(255,176,0,0.3)] transition-all cursor-pointer flex items-center justify-center space-x-1"
              title="Lock Workstation"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>LOCK</span>
            </button>

            {/* Camera Pill Button */}
            <button
              onClick={() => {
                audioManager.playHudChirp('engage');
                onOpenCamera();
              }}
              className="w-full py-3 rounded-2xl hud-glass-button text-[#FFB000] cursor-pointer flex items-center justify-center"
              title="Optical Camera"
            >
              <Camera className="w-5 h-5" />
            </button>

            {/* Security Padlock Button */}
            <button
              onClick={() => {
                audioManager.playHudChirp('alert');
                onLockWorkstation();
              }}
              className="w-full py-4 rounded-2xl hud-glass-button text-[#FFB000] cursor-pointer flex items-center justify-center group"
              title="Biometric Security Gate"
            >
              <Lock className="w-5 h-5 group-hover:scale-110 transition-transform" />
            </button>
          </div>

        </div>

      </div>
    </div>
  );
};
