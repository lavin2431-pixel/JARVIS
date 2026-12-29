import React, { useState, useEffect } from 'react';
import { Message, Persona, JarvisSettings } from '../types';
import { ArcReactorCore } from './ArcReactorCore';
import { audioManager } from '../utils/audio';
import { StarkAlarm, alarmManager } from '../utils/alarms';
import {
  Volume2,
  VolumeX,
  Copy,
  Check,
  RotateCcw,
  Sparkles,
  ExternalLink,
  MapPin,
  Search,
  Cpu,
  Brain,
  Download,
  AlertCircle,
  PlaySquare,
  Calculator,
  Activity,
  Camera,
  Radio,
  Globe,
  Music,
  ArrowUpRight,
  Code,
  Clock,
  Timer,
  Bell,
  X,
  Maximize2,
  Wand2,
} from 'lucide-react';

interface ChatThreadProps {
  messages: Message[];
  persona: Persona;
  settings: JarvisSettings;
  onPlayTTS: (messageId: string, text: string) => Promise<void>;
  onRegenerate: () => void;
  isLoading?: boolean;
  onLaunchAppAction?: (action: NonNullable<Message['appAction']>) => void;
  onOpenCodeSandbox?: (codeSnippet?: string) => void;
  onSendMessage?: (text: string) => void;
  onOpenMemoryVault?: () => void;
}

export const ChatThread: React.FC<ChatThreadProps> = ({
  messages,
  persona,
  settings,
  onPlayTTS,
  onRegenerate,
  isLoading = false,
  onLaunchAppAction,
  onOpenCodeSandbox,
  onSendMessage,
  onOpenMemoryVault,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [copiedImageId, setCopiedImageId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; prompt: string } | null>(null);
  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null);
  const [activeAlarms, setActiveAlarms] = useState<StarkAlarm[]>([]);
  const [ringingAlarm, setRingingAlarm] = useState<StarkAlarm | null>(null);
  const [, setTimerTick] = useState<number>(0);

  useEffect(() => {
    const unsub = alarmManager.subscribe((list) => {
      setActiveAlarms(list.filter((a) => !a.isDismissed));
      setRingingAlarm(list.find((a) => a.isRinging) || null);
    });
    const interval = setInterval(() => {
      setTimerTick((t) => t + 1);
    }, 1000);
    return () => {
      unsub();
      clearInterval(interval);
    };
  }, []);

  const formatRemaining = (targetTime: number) => {
    const diff = Math.max(0, Math.floor((targetTime - Date.now()) / 1000));
    const m = Math.floor(diff / 60);
    const s = diff % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const cleanMessageText = (text: string): string => {
    return text
      .replace(/\[\[ALARM_ACTION:[\s\S]*?\]\]/g, '')
      .replace(/\[\[DISMISS_ALARM\]\]/g, '')
      .replace(/\[\[SNOOZE_ALARM\]\]/g, '')
      .replace(/\[\[APP_ACTION:[\s\S]*?\]\]/g, '')
      .replace(/\[\[CLOSE_APP_ACTION:[\s\S]*?\]\]/g, '')
      .replace(/\[\[GENERATE_IMAGE_ACTION:[\s\S]*?\]\]/g, '')
      .replace(/\[\[WHATSAPP_ACTION:[\s\S]*?\]\]/g, '')
      .replace(/\[\[MEMORY_ADD:[\s\S]*?\]\]/g, '')
      .replace(/\[\[MEMORY_DELETE:[\s\S]*?\]\]/g, '')
      .replace(/\[\[TV_ACTION:[\s\S]*?\]\]/g, '')
      .trim();
  };

  const renderFormattedText = (text: string, msgId: string) => {
    // Detect markdown code blocks: ```lang\n...code...\n```
    const parts = text.split(/(```[\w-]*\n[\s\S]*?```)/g);

    return parts.map((part, index) => {
      if (part.startsWith('```') && part.endsWith('```')) {
        const firstLineEnd = part.indexOf('\n');
        const lang = part.slice(3, firstLineEnd).trim() || 'CODE';
        const codeContent = part.slice(firstLineEnd + 1, -3);
        const blockId = `${msgId}-code-${index}`;
        const isCopied = copiedCodeId === blockId;

        return (
          <div
            key={index}
            className="my-3 rounded-xl overflow-hidden border border-[#FFB000]/35 bg-[#07080A] shadow-[0_0_18px_rgba(255,176,0,0.2)]"
          >
            {/* Terminal Header Bar */}
            <div className="px-3.5 py-2 bg-[#12141A] border-b border-[#8C5E1A]/45 flex items-center justify-between font-mono text-[11px]">
              <div className="flex items-center gap-2">
                <span className="flex gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#FF3B30]/75" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#FFB000]/75" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#FFD54F]/75" />
                </span>
                <span className="text-[#FFD54F] font-bold uppercase tracking-wider ml-1">
                  {lang}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(codeContent);
                    setCopiedCodeId(blockId);
                    audioManager.playHudChirp('click');
                    setTimeout(() => setCopiedCodeId(null), 2000);
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#07080A]/80 hover:bg-[#1d1f28] border border-[#FFB000]/30 hover:border-[#FFD54F] text-[#F5F2EB] hover:text-[#FFD54F] transition-all cursor-pointer text-[10px]"
                >
                  {isCopied ? <Check className="w-3 h-3 text-[#FFD54F]" /> : <Copy className="w-3 h-3 text-[#FFB000]" />}
                  <span>{isCopied ? 'COPIED' : 'COPY'}</span>
                </button>

                {onOpenCodeSandbox && (
                  <button
                    type="button"
                    onClick={() => onOpenCodeSandbox(codeContent)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold transition-all cursor-pointer text-[10px]"
                  >
                    <Code className="w-3 h-3" />
                    <span>RUN IN SANDBOX</span>
                  </button>
                )}
              </div>
            </div>

            {/* Code Content */}
            <pre className="p-3.5 overflow-x-auto text-xs font-mono text-[#F5F2EB] leading-relaxed bg-[#07080A] selection:bg-[#FFB000] selection:text-[#07080A]">
              <code>{codeContent}</code>
            </pre>
          </div>
        );
      }

      return (
        <span key={index} className="whitespace-pre-wrap">
          {part}
        </span>
      );
    });
  };

  const copyToClipboard = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    audioManager.playHudChirp('click');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleSpeak = async (msg: Message) => {
    if (playingMessageId === msg.id) {
      audioManager.stopPlayback();
      setPlayingMessageId(null);
      return;
    }

    if (msg.audioBase64) {
      setPlayingMessageId(msg.id);
      audioManager.playPCM(msg.audioBase64, settings.voicePitch, 24000, () => {
        setPlayingMessageId(null);
      });
    } else {
      setPlayingMessageId(msg.id);
      try {
        await onPlayTTS(msg.id, msg.text);
      } finally {
        setPlayingMessageId(null);
      }
    }
  };

  return (
    <div className="space-y-4 pb-4">
      {/* Ringing Alarm Alert Banner */}
      {ringingAlarm && (
        <div className="w-full bg-[#12141A]/90 border-2 border-[#FF3B30] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 shadow-[0_0_24px_rgba(255,59,48,0.45)] animate-pulse font-mono-hud text-xs">
          <div className="flex items-center space-x-2.5">
            <Bell className="w-4 h-4 text-[#FF3B30] animate-bounce" />
            <div>
              <span className="font-black text-[#FF3B30] tracking-wider">ALERT: TACTICAL ALARM RINGING NOW</span>
              <div className="text-[11px] text-[#F5F2EB] font-bold">{ringingAlarm.label}</div>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={() => {
                alarmManager.snoozeAlarm();
                audioManager.playHudChirp('engage');
              }}
              className="px-2.5 py-1.5 rounded-lg bg-[#FFB000]/20 hover:bg-[#FFB000]/30 border border-[#FFB000] text-[#FFD54F] font-bold text-xs transition-colors cursor-pointer"
            >
              +5M SNOOZE
            </button>
            <button
              type="button"
              onClick={() => {
                alarmManager.dismissAlarm();
                audioManager.playHudChirp('response');
              }}
              className="px-3 py-1.5 rounded-lg bg-[#FF3B30] hover:bg-[#FF3B30]/90 text-[#F5F2EB] font-black text-xs transition-colors shadow-[0_0_15px_rgba(255,59,48,0.5)] cursor-pointer"
            >
              DISMISS ALARM
            </button>
          </div>
        </div>
      )}

      {/* Active Mission Alarms & Timers HUD Ribbon */}
      {activeAlarms.length > 0 && !ringingAlarm && (
        <div className="p-2.5 rounded-xl hud-glass-card flex flex-wrap items-center justify-between gap-2 text-xs font-mono-hud">
          <div className="flex items-center space-x-2">
            <Clock className="w-4 h-4 text-[#FFB000] animate-pulse" />
            <span className="text-[11px] font-bold text-[#FFD54F] tracking-wider uppercase">
              ACTIVE ALARMS &amp; TIMERS ({activeAlarms.length}):
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeAlarms.map((a) => (
              <div
                key={a.id}
                className="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-[#07080A]/80 border border-[#FFB000]/35 text-[#F5F2EB] text-[11px]"
              >
                <span className="font-bold text-[#F5F2EB]">{a.label}:</span>
                <span className="text-[#FFD54F] font-mono font-bold tracking-wider">
                  {formatRemaining(a.targetTime)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    alarmManager.dismissAlarm(a.id);
                    audioManager.playHudChirp('click');
                  }}
                  className="ml-1 text-[#9CA3AF] hover:text-[#FF3B30] transition-colors cursor-pointer"
                  title="Dismiss timer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {messages.length === 0 ? (
        <div className="py-12 px-4 text-center hud-glass-card rounded-2xl max-w-xl mx-auto my-6">
          <div className="flex justify-center mb-4">
            <ArcReactorCore size="lg" accentColor={persona.accentColor} interactive={false} />
          </div>
          <h3 className="hud-heading hud-title-glow text-lg font-bold">
            {persona.name} MARK VII ONLINE
          </h3>
          <p className="text-xs text-[#9CA3AF] font-mono-hud mt-1">
            {persona.subtitle}
          </p>
          <div className="mt-4 p-3 rounded-xl bg-[#07080A]/75 border border-[#8C5E1A]/45 text-xs text-[#F5F2EB] leading-relaxed font-mono-hud text-left">
            "All telemetry parameters nominal, Sir. Systems standing by for operational directives."
          </div>

          {/* Interactive Tactical Directive Quick Launch Chips */}
          <div className="mt-4 text-left space-y-2 font-mono-hud">
            <span className="text-[10px] uppercase font-bold text-[#FFB000] tracking-wider block">
              TACTICAL DIRECTIVES (CLICK TO TRANSMIT):
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {[
                { title: '🎨 Synthesize Mark-85 Armor', prompt: 'Generate a photorealistic 8k image of Tony Stark Mark-85 armor with glowing amber Arc Reactor and HUD telemetry.' },
                { title: '🏙️ Obsidian Stark Tower', prompt: 'Generate an image of Stark Tower in cyberpunk Tokyo at twilight with golden holographic billboards.' },
                { title: '⚡ System Diagnostics', prompt: 'Display comprehensive hardware telemetry and diagnostics status.' },
                { title: '⏰ Set 5-Min Alarm', prompt: 'Set an alarm for 5 minutes for tactical directive.' },
                { title: '💻 Python OpenCV Vision', prompt: 'Synthesize a Python script with OpenCV for real-time video facial tracking.' },
                { title: '🧠 Deep Neural Reasoning', prompt: 'Execute deep first-principles analysis of the Mark VII architecture.' },
              ].map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    audioManager.playHudChirp('click');
                    if (onSendMessage) onSendMessage(item.prompt);
                  }}
                  className="p-2.5 rounded-xl bg-[#12141A]/85 hover:bg-[#1c1f29] border border-[#FFB000]/28 hover:border-[#FFD54F] text-[#F5F2EB] text-left transition-all flex items-center justify-between group shadow-[0_0_12px_rgba(255,176,0,0.12)] cursor-pointer"
                >
                  <span className="font-bold group-hover:text-[#FFD54F]">{item.title}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#FFB000] opacity-70 group-hover:opacity-100 group-hover:text-[#FFD54F] transition-opacity" />
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        messages.map((msg) => {
          const isUser = msg.role === 'user';
          const isCurrentlyPlaying = playingMessageId === msg.id;
          const cleanText = cleanMessageText(msg.text);
          const alarmMatch = msg.text.match(/\[\[ALARM_ACTION:([\s\S]*?)\]\]/);
          let parsedAlarm: { durationSeconds?: number; label?: string } | null = null;
          if (alarmMatch) {
            try {
              parsedAlarm = JSON.parse(alarmMatch[1]);
            } catch (_) {}
          }

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} group`}
            >
              {/* Sender Name & Meta Header */}
              <div className="flex items-center space-x-2 text-[10px] font-mono-hud text-[#9CA3AF] mb-1 px-1">
                <span className={isUser ? 'text-[#FFD54F]' : 'text-[#FFB000]'}>{isUser ? 'OPERATOR' : persona.name}</span>
                <span>•</span>
                <span>{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                {msg.modelUsed && (
                  <span className="text-[#9CA3AF] px-1 py-0.2 rounded bg-[#12141A]/80 border border-[#8C5E1A]/45">
                    {msg.modelUsed}
                  </span>
                )}
                {msg.thinking && (
                  <span className="flex items-center space-x-1 text-[#FFD54F] px-1 py-0.2 rounded bg-[#FFB000]/15 border border-[#FFB000]/35">
                    <Brain className="w-2.5 h-2.5" />
                    <span>DEEP THINKING</span>
                  </span>
                )}
              </div>

              {/* Message Bubble */}
              <div
                className={`max-w-[92%] sm:max-w-[80%] rounded-2xl p-4 transition-all relative ${
                  isUser
                    ? 'bg-[#12141A]/85 border border-[#FFD54F]/45 text-[#F5F2EB] shadow-[0_0_18px_rgba(255,176,0,0.22)] rounded-tr-sm'
                    : 'hud-glass-card text-[#F5F2EB] rounded-tl-sm'
                }`}
              >
                {/* Attached Image if present */}
                {msg.image?.url && (
                  <div className="mb-3 rounded-lg overflow-hidden border border-[#FFB000]/35 bg-[#07080A] max-w-sm">
                    <img
                      src={msg.image.url}
                      alt="Uploaded telemetry or generated asset"
                      className="w-full max-h-72 object-contain"
                    />
                    <div className="p-1.5 flex items-center justify-between text-[10px] font-mono-hud text-[#9CA3AF] bg-[#07080A]">
                      <span>{msg.image.name || 'HOLOGRAPHIC ASSET'}</span>
                      <a
                        href={msg.image.url}
                        download={`stark-asset-${Date.now()}.png`}
                        className="flex items-center space-x-1 text-[#FFB000] hover:text-[#FFD54F]"
                        title="Download Asset"
                      >
                        <Download className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                )}

                {/* Real Synthesized Holographic Image Card */}
                {msg.generatedImage?.url && (
                  <div className="mb-3.5 rounded-xl overflow-hidden border border-[#FFB000]/45 bg-[#07080A] shadow-[0_0_24px_rgba(255,176,0,0.28)] max-w-lg">
                    {/* Visual Card Header */}
                    <div className="px-3.5 py-2 bg-[#12141A] border-b border-[#8C5E1A]/45 flex items-center justify-between font-mono-hud text-[11px]">
                      <div className="flex items-center space-x-1.5 text-[#FFD54F] font-bold">
                        <Sparkles className="w-3.5 h-3.5 text-[#FFB000] animate-pulse" />
                        <span>HOLOGRAPHIC IMAGE SYNTHESIS</span>
                      </div>
                      <div className="flex items-center space-x-1.5">
                        {msg.generatedImage.aspectRatio && (
                          <span className="px-1.5 py-0.5 rounded bg-[#07080A] text-[#FFD54F] border border-[#8C5E1A]/50 text-[10px]">
                            {msg.generatedImage.aspectRatio}
                          </span>
                        )}
                        {msg.generatedImage.modelUsed && (
                          <span className="px-1.5 py-0.5 rounded bg-[#FFB000]/15 text-[#FFD54F] border border-[#FFB000]/35 text-[10px]">
                            {msg.generatedImage.modelUsed.includes('stark') ? 'STARK RENDER' : msg.generatedImage.modelUsed}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Image Viewport Frame with Zoom */}
                    <div className="relative group/canvas bg-[#07080A] flex items-center justify-center overflow-hidden min-h-[200px] max-h-[420px]">
                      <img
                        src={msg.generatedImage.url}
                        alt={msg.generatedImage.prompt}
                        className="w-full max-h-[400px] object-contain cursor-zoom-in group-hover/canvas:scale-[1.015] transition-transform duration-200"
                        onClick={() => setLightboxImage({ url: msg.generatedImage!.url, prompt: msg.generatedImage!.prompt })}
                      />
                      <button
                        type="button"
                        onClick={() => setLightboxImage({ url: msg.generatedImage!.url, prompt: msg.generatedImage!.prompt })}
                        className="absolute top-2.5 right-2.5 p-2 rounded-lg bg-[#07080A]/85 hover:bg-[#12141A] text-[#FFB000] hover:text-[#FFD54F] border border-[#FFB000]/40 opacity-0 group-hover/canvas:opacity-100 transition-opacity shadow-lg cursor-pointer"
                        title="View Fullscreen Lightbox"
                      >
                        <Maximize2 className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Metadata, Prompt, & Studio Actions */}
                    <div className="p-3 bg-[#12141A]/90 border-t border-[#8C5E1A]/35 font-mono-hud text-xs space-y-2">
                      <p className="text-[11px] text-[#F5F2EB] leading-relaxed font-sans">
                        <span className="text-[#FFB000] font-mono font-bold">PROMPT: </span>
                        "{msg.generatedImage.prompt}"
                      </p>

                      <div className="flex items-center justify-between pt-1 border-t border-[#8C5E1A]/25">
                        <div className="flex items-center space-x-1.5">
                          <a
                            href={msg.generatedImage.url}
                            download={`stark-hologram-${Date.now()}.png`}
                            className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-[#07080A]/80 hover:bg-[#1c1f29] border border-[#FFB000]/30 text-[#F5F2EB] hover:text-[#FFD54F] text-[11px] transition-colors"
                            title="Download High-Res Asset"
                          >
                            <Download className="w-3.5 h-3.5 text-[#FFB000]" />
                            <span>DOWNLOAD</span>
                          </a>

                          {onSendMessage && (
                            <button
                              type="button"
                              onClick={() => {
                                audioManager.playHudChirp('engage');
                                onSendMessage(`Create a photorealistic variation of: ${msg.generatedImage?.prompt}`);
                              }}
                              className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-[#FFB000]/18 hover:bg-[#FFB000]/30 border border-[#FFB000]/45 text-[#FFD54F] text-[11px] font-bold transition-colors cursor-pointer shadow-[0_0_10px_rgba(255,176,0,0.2)]"
                              title="Generate an in-chat variation of this image"
                            >
                              <Wand2 className="w-3.5 h-3.5 text-[#FFB000]" />
                              <span>VARIATION</span>
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            if (msg.generatedImage?.url) {
                              navigator.clipboard.writeText(msg.generatedImage.url);
                              setCopiedImageId(msg.id);
                              audioManager.playHudChirp('click');
                              setTimeout(() => setCopiedImageId(null), 2000);
                            }
                          }}
                          className="text-[#9CA3AF] hover:text-[#FFD54F] p-1 transition-colors cursor-pointer"
                          title="Copy Image Data / URL"
                        >
                          {copiedImageId === msg.id ? (
                            <span className="text-[10px] text-[#FFD54F] font-bold flex items-center gap-1">
                              <Check className="w-3.5 h-3.5" /> COPIED
                            </span>
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Message Text */}
                <div className="text-sm leading-relaxed font-sans space-y-2 text-[#F5F2EB]">
                  {renderFormattedText(cleanText || msg.text, msg.id)}
                </div>

                {/* Neural Memory Update Indicator */}
                {msg.memoryActions && ((msg.memoryActions.added && msg.memoryActions.added.length > 0) || (msg.memoryActions.deleted && msg.memoryActions.deleted.length > 0)) && (
                  <div className="mt-2.5 pt-2 border-t border-[#8C5E1A]/35 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-hud text-[#F5F2EB]">
                    <div className="flex items-center space-x-2 min-w-0">
                      <Brain className="w-3.5 h-3.5 text-[#FFB000] shrink-0" />
                      <span className="truncate">
                        {msg.memoryActions.added && msg.memoryActions.added.length > 0
                          ? `Memory saved: "${msg.memoryActions.added.map((m) => m.content).join('; ')}"`
                          : `Memory removed: "${msg.memoryActions.deleted?.join('; ')}"`}
                      </span>
                    </div>
                    {onOpenMemoryVault && (
                      <button
                        type="button"
                        onClick={() => {
                          audioManager.playHudChirp('click');
                          onOpenMemoryVault();
                        }}
                        className="text-[10px] text-[#FFB000] hover:text-[#FFD54F] underline shrink-0 cursor-pointer"
                      >
                        Manage Memory
                      </button>
                    )}
                  </div>
                )}

                {/* Holographic Tactical Alarm Directive Card */}
                {parsedAlarm && (
                  <div className="mt-3 p-3 rounded-xl bg-[#07080A]/80 border border-[#FFB000]/45 shadow-[0_0_18px_rgba(255,176,0,0.22)] font-mono-hud space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <Clock className="w-4 h-4 text-[#FFB000] animate-pulse" />
                        <span className="text-[11px] font-bold text-[#FFD54F] tracking-wider">
                          TACTICAL ALARM DIRECTIVE: {parsedAlarm.label ? parsedAlarm.label.toUpperCase() : 'CALIBRATED'}
                        </span>
                      </div>
                      <span className="text-[9px] px-2 py-0.5 rounded bg-[#FFB000]/20 text-[#FFD54F] font-bold border border-[#FFB000]/35">
                        ACTIVATED
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs pt-1">
                      <span className="text-[#9CA3AF]">
                        Duration: {Math.max(1, Math.round((parsedAlarm.durationSeconds || 60) / 60))} minute(s)
                      </span>
                      <div className="flex items-center space-x-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            alarmManager.snoozeAlarm();
                            audioManager.playHudChirp('engage');
                          }}
                          className="px-2 py-1 rounded bg-[#12141A] border border-[#FFB000]/40 text-[#FFD54F] hover:bg-[#FFB000]/15 text-[10px] font-bold transition-colors cursor-pointer"
                        >
                          +5M SNOOZE
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            alarmManager.dismissAlarm();
                            audioManager.playHudChirp('response');
                          }}
                          className="px-2.5 py-1 rounded bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] text-[10px] font-bold transition-colors cursor-pointer"
                        >
                          DISMISS
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Holographic App Action Launcher Card */}
                {msg.appAction && (
                  <div className="mt-3 p-3 rounded-xl bg-[#07080A]/80 border border-[#FFB000]/35 shadow-[0_0_16px_rgba(255,176,0,0.2)] font-mono-hud space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <span className="w-2 h-2 rounded-full bg-[#FFB000] animate-ping" />
                        <span className="text-[11px] font-bold text-[#FFD54F] tracking-wider">
                          STARK APP LAUNCH PROTOCOL: {msg.appAction.appName.toUpperCase()}
                        </span>
                      </div>
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#FFB000]/20 text-[#FFD54F] border border-[#FFB000]/35">
                        READY
                      </span>
                    </div>

                    {msg.appAction.description && (
                      <p className="text-[11px] text-[#9CA3AF] leading-relaxed font-sans">
                        {msg.appAction.description}
                      </p>
                    )}

                    <div className="flex items-center justify-between pt-1">
                      {msg.appAction.url ? (
                        <a
                          href={msg.appAction.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold text-xs transition-colors shadow-[0_0_14px_rgba(255,176,0,0.4)]"
                        >
                          <span>LAUNCH {msg.appAction.appName.toUpperCase()}</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onLaunchAppAction && onLaunchAppAction(msg.appAction!)}
                          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold text-xs transition-colors shadow-[0_0_14px_rgba(255,176,0,0.4)] cursor-pointer"
                        >
                          <span>ENGAGE SUBSYSTEM</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <span className="text-[10px] text-[#9CA3AF]">
                        Voice command executed
                      </span>
                    </div>
                  </div>
                )}

                {/* Grounding Sources (Search & Maps) */}
                {(() => {
                  const rawChunks = Array.isArray(msg.groundingChunks) ? msg.groundingChunks : [];
                  const seen = new Set<string>();
                  const validChunks: Array<{ kind: 'web' | 'maps'; uri: string; title: string; host?: string }> = [];
                  for (const chunk of rawChunks) {
                    const uri = chunk?.web?.uri || chunk?.maps?.uri;
                    if (typeof uri !== 'string' || !uri.trim()) continue;
                    try {
                      const parsedUrl = new URL(uri.trim());
                      if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') continue;
                      const normalized = parsedUrl.toString();
                      if (seen.has(normalized)) continue;
                      seen.add(normalized);
                      if (chunk?.web?.uri) {
                        validChunks.push({
                          kind: 'web',
                          uri: normalized,
                          title: String(chunk.web.title || parsedUrl.hostname.replace(/^www\./, '')).trim(),
                          host: parsedUrl.hostname.replace(/^www\./, ''),
                        });
                      } else {
                        validChunks.push({
                          kind: 'maps',
                          uri: normalized,
                          title: String(chunk.maps?.title || 'Google Maps Location').trim(),
                        });
                      }
                    } catch {
                      continue;
                    }
                  }

                  if (validChunks.length === 0) return null;

                  return (
                    <div className="mt-3 pt-3 border-t border-[#8C5E1A]/35 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono-hud text-[#FFB000] tracking-wider">
                        <div className="flex items-center space-x-1.5">
                          <Globe className="w-3 h-3" />
                          <span>GROUNDED WEB SOURCES ({validChunks.length})</span>
                        </div>
                        {msg.searchQueries && msg.searchQueries.length > 0 && (
                          <span className="text-[#9CA3AF] truncate max-w-xs">
                            Query: {msg.searchQueries[0]}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {validChunks.map((item, idx) =>
                          item.kind === 'web' ? (
                            <a
                              key={item.uri + idx}
                              href={item.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-md bg-[#07080A]/80 hover:bg-[#1a1d26] border border-[#FFB000]/30 hover:border-[#FFD54F] text-[11px] text-[#F5F2EB] hover:text-[#FFD54F] font-mono-hud transition-colors max-w-[260px]"
                              title={`${item.title} — ${item.uri}`}
                            >
                              <ExternalLink className="w-3 h-3 shrink-0 text-[#FFB000]" />
                              <span className="truncate">{item.title}</span>
                              {item.host && item.title.toLowerCase() !== item.host.toLowerCase() && (
                                <span className="text-[9px] text-[#9CA3AF] shrink-0">({item.host})</span>
                              )}
                            </a>
                          ) : (
                            <a
                              key={item.uri + idx}
                              href={item.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-md bg-[#07080A]/80 hover:bg-[#1a1d26] border border-[#FFB000]/35 hover:border-[#FFD54F] text-[11px] text-[#FFD54F] font-mono-hud transition-colors max-w-[260px]"
                              title={item.uri}
                            >
                              <MapPin className="w-3 h-3 shrink-0 text-[#FFB000]" />
                              <span className="truncate">{item.title}</span>
                            </a>
                          )
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Audio Wave Bar if playing */}
                {isCurrentlyPlaying && (
                  <div className="mt-2 pt-2 border-t border-[#8C5E1A]/35 flex items-center space-x-2">
                    <span className="text-[10px] font-mono-hud text-[#FFD54F] animate-pulse">
                      SPEAKING WITH SYNTHESIZED PITCH ({settings.voicePitch.toFixed(2)}x)...
                    </span>
                    <div className="flex items-center space-x-1">
                      {[12, 18, 8, 22, 14, 20].map((h, i) => (
                        <div
                          key={i}
                          className="w-1 bg-[#FFB000] rounded-full animate-bounce"
                          style={{ height: `${h}px`, animationDelay: `${i * 80}ms` }}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* Message Actions Toolbar */}
                <div className="flex items-center justify-end space-x-2 mt-2 pt-2 border-t border-[#8C5E1A]/25 text-xs font-mono-hud text-[#9CA3AF]">
                  {!isUser && (
                    <button
                      onClick={() => handleSpeak(msg)}
                      className={`flex items-center space-x-1 px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                        isCurrentlyPlaying
                          ? 'bg-[#FFB000]/25 text-[#FFD54F] border border-[#FFD54F]'
                          : 'hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
                      }`}
                      title={isCurrentlyPlaying ? 'Halt Speech' : 'Play Synthetic Voice'}
                    >
                      {isCurrentlyPlaying ? (
                        <VolumeX className="w-3.5 h-3.5 text-[#FFD54F]" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5 text-[#FFB000]" />
                      )}
                      <span className="text-[10px]">
                        {isCurrentlyPlaying ? 'STOP' : 'SPEAK'}
                      </span>
                    </button>
                  )}

                  {!isUser && onRegenerate && (
                    <button
                      type="button"
                      onClick={() => {
                        audioManager.playHudChirp('click');
                        onRegenerate();
                      }}
                      className="hover:text-[#FFD54F] transition-colors p-1 cursor-pointer"
                      title="Regenerate transmission"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}

                  <button
                    onClick={() => copyToClipboard(msg.id, cleanText || msg.text)}
                    className="hover:text-[#FFD54F] transition-colors p-1 cursor-pointer"
                    title="Copy to clipboard"
                  >
                    {copiedId === msg.id ? (
                      <Check className="w-3.5 h-3.5 text-[#FFD54F]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          );
        })
      )}

      {/* Loading Indicator */}
      {isLoading && (
        <div className="flex items-center space-x-3 hud-glass p-3 rounded-xl max-w-sm animate-pulse">
          <ArcReactorCore size="sm" isListening={true} accentColor={persona.accentColor} interactive={false} />
          <div>
            <div className="text-xs font-mono-hud text-[#FFD54F] font-bold">
              {persona.name} NEURAL CORE PROCESSING...
            </div>
            <div className="text-[10px] font-mono-hud text-[#9CA3AF]">
              Synthesizing response & telemetry data
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Lightbox Modal */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-60 bg-[#07080A]/95 flex items-center justify-center p-4 backdrop-blur-xl animate-in fade-in"
          onClick={() => setLightboxImage(null)}
        >
          <div className="relative max-w-5xl max-h-[92vh] flex flex-col items-center">
            <button
              onClick={() => setLightboxImage(null)}
              className="absolute -top-10 right-0 text-[#FFB000] hover:text-[#FFD54F] p-1 cursor-pointer"
            >
              <X className="w-6 h-6" />
            </button>
            <img
              src={lightboxImage.url}
              alt="Fullscreen render"
              className="max-h-[85vh] w-auto object-contain rounded-xl border border-[#FFB000] shadow-[0_0_50px_rgba(255,176,0,0.4)]"
            />
            <p className="mt-3 text-xs font-mono-hud text-[#FFD54F] text-center max-w-xl">
              "{lightboxImage.prompt}"
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
