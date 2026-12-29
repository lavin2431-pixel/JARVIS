import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  Mic,
  MicOff,
  Paperclip,
  Search,
  Brain,
  MapPin,
  MoreHorizontal,
  Plus,
  Download,
  Trash2,
  Volume2,
  VolumeX,
  Copy,
  Check,
  ExternalLink,
  Code,
  Sparkles,
  Maximize2,
  Clock,
  Bell,
  X,
  ArrowUpRight,
  Globe,
  RotateCcw,
  Wand2,
} from 'lucide-react';
import { JarvisSettings, Message, Persona } from '../types';
import { audioManager } from '../utils/audio';
import { alarmManager, StarkAlarm } from '../utils/alarms';

export interface IntelLogEntry {
  id: string;
  timestamp: number;
  tag: string;
  message: string;
  tone?: 'amber' | 'gold' | 'alert' | 'muted';
}

interface IntelChatPanelProps {
  logs: IntelLogEntry[];
  messages: Message[];
  persona: Persona;
  settings: JarvisSettings;
  isLoading: boolean;
  onUpdateSettings: (newSettings: Partial<JarvisSettings>) => void;
  onSendMessage: (text: string, image?: { data: string; mimeType: string; name: string }) => void;
  onPlayTTS: (messageId: string, text: string) => Promise<void>;
  onRegenerate: () => void;
  onNewConversation: () => void;
  onExportConversation: () => void;
  onClearConversation: () => void;
  onLaunchAppAction?: (action: NonNullable<Message['appAction']>) => void;
  onOpenCodeSandbox?: (codeSnippet?: string) => void;
  onOpenMemoryVault?: () => void;
  onUploadFile?: (file: { name: string; mimeType: string; base64?: string; textContent?: string }) => void;
  stagedAttachment?: { data: string; url: string; mimeType: string; name: string } | null;
  onClearStagedAttachment?: () => void;
}

export const IntelChatPanel: React.FC<IntelChatPanelProps> = ({
  logs,
  messages,
  persona,
  settings,
  isLoading,
  onUpdateSettings,
  onSendMessage,
  onPlayTTS,
  onRegenerate,
  onNewConversation,
  onExportConversation,
  onClearConversation,
  onLaunchAppAction,
  onOpenCodeSandbox,
  onOpenMemoryVault,
  onUploadFile,
  stagedAttachment,
  onClearStagedAttachment,
}) => {
  const [inputText, setInputText] = useState('');
  const [localImage, setLocalImage] = useState<{
    data: string;
    url: string;
    mimeType: string;
    name: string;
  } | null>(null);
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ url: string; prompt: string } | null>(null);
  const [activeAlarms, setActiveAlarms] = useState<StarkAlarm[]>([]);
  const [ringingAlarm, setRingingAlarm] = useState<StarkAlarm | null>(null);
  const [, setTimerTick] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const logsEndRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const voiceBaseTextRef = useRef('');
  const textRef = useRef(inputText);
  const historyRef = useRef<string[]>([]);
  const historyIdxRef = useRef<number>(-1);

  const effectiveAttachment = localImage || stagedAttachment || null;

  useEffect(() => {
    textRef.current = inputText;
  }, [inputText]);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  useEffect(() => {
    const unsub = alarmManager.subscribe((list) => {
      setActiveAlarms(list.filter((a) => !a.isDismissed));
      setRingingAlarm(list.find((a) => a.isRinging) || null);
    });
    const timer = window.setInterval(() => setTimerTick((t) => t + 1), 1000);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;
    recognition.lang = 'en-IN';

    recognition.onstart = () => {
      voiceBaseTextRef.current = textRef.current.trim();
      setMicNotice(null);
      setIsRecognizing(true);
    };

    recognition.onresult = (event: any) => {
      let finalSeg = '';
      let interimSeg = '';
      for (let i = 0; i < event.results.length; i++) {
        const resItem = event.results[i];
        let bestAlt = resItem[0];
        for (let a = 1; a < resItem.length; a++) {
          if ((resItem[a]?.confidence ?? 0) > (bestAlt?.confidence ?? 0)) {
            bestAlt = resItem[a];
          }
        }
        const piece = bestAlt?.transcript || '';
        const conf = typeof bestAlt?.confidence === 'number' ? bestAlt.confidence : 0;
        if (resItem.isFinal) {
          if (conf === 0 || conf >= 0.42) finalSeg += piece;
        } else {
          interimSeg += piece;
        }
      }
      const spoken = `${finalSeg}${interimSeg}`.replace(/\s+/g, ' ').trim();
      if (spoken) {
        const base = voiceBaseTextRef.current;
        setInputText(base ? `${base} ${spoken}` : spoken);
      }
    };

    recognition.onerror = (e: any) => {
      setIsRecognizing(false);
      if (e?.error === 'not-allowed' || e?.error === 'service-not-allowed') {
        setMicNotice('Mic access denied. Enable permissions to use voice input.');
      }
    };

    recognition.onend = () => setIsRecognizing(false);
    recognitionRef.current = recognition;
  }, []);

  const toggleMic = () => {
    if (!recognitionRef.current) {
      setMicNotice('Speech recognition unavailable in this browser. Use Live HUD mic.');
      return;
    }
    setMicNotice(null);
    if (isRecognizing) {
      recognitionRef.current.stop();
    } else {
      audioManager.playHudChirp('mic');
      window.setTimeout(() => {
        try {
          recognitionRef.current?.start();
        } catch {
          // Ignore repeat start
        }
      }, 110);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const isImage = file.type.startsWith('image/');
    const reader = new FileReader();
    if (isImage) {
      reader.onload = () => {
        const url = reader.result as string;
        setLocalImage({
          data: url.split(',')[1],
          url,
          mimeType: file.type || 'image/png',
          name: file.name,
        });
        audioManager.playHudChirp('click');
      };
      reader.readAsDataURL(file);
    } else {
      reader.onload = () => {
        const content = typeof reader.result === 'string' ? reader.result : '';
        if (onUploadFile) {
          onUploadFile({
            name: file.name,
            mimeType: file.type || 'text/plain',
            textContent: content.slice(0, 18000),
          });
        } else {
          setInputText((prev) => `${prev ? prev + '\n' : ''}[File: ${file.name}]\n${content.slice(0, 4000)}`);
        }
        audioManager.playHudChirp('click');
      };
      reader.readAsText(file);
    }
    e.target.value = '';
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if ((!inputText.trim() && !effectiveAttachment) || isLoading) return;

    const trimmed = inputText.trim();
    if (trimmed) {
      historyRef.current = [trimmed, ...historyRef.current.filter((h) => h !== trimmed).slice(0, 40)];
      historyIdxRef.current = -1;
    }

    audioManager.playHudChirp('engage');
    onSendMessage(
      trimmed,
      effectiveAttachment
        ? {
            data: effectiveAttachment.data,
            mimeType: effectiveAttachment.mimeType,
            name: effectiveAttachment.name,
          }
        : undefined
    );

    setInputText('');
    setLocalImage(null);
    onClearStagedAttachment?.();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' && !inputText) {
      if (historyRef.current.length > 0) {
        e.preventDefault();
        const nextIdx = Math.min(historyIdxRef.current + 1, historyRef.current.length - 1);
        historyIdxRef.current = nextIdx;
        setInputText(historyRef.current[nextIdx] || '');
      }
    } else if (e.key === 'ArrowDown' && historyIdxRef.current >= 0) {
      e.preventDefault();
      const prevIdx = historyIdxRef.current - 1;
      historyIdxRef.current = prevIdx;
      setInputText(prevIdx >= 0 ? historyRef.current[prevIdx] || '' : '');
    }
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

  const renderMessageContent = (text: string, msgId: string) => {
    const parts = text.split(/(```[\w-]*\n[\s\S]*?```)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('```') && part.endsWith('```')) {
        const firstLineEnd = part.indexOf('\n');
        const lang = part.slice(3, firstLineEnd).trim() || 'CODE';
        const codeContent = part.slice(firstLineEnd + 1, -3);
        const blockId = `${msgId}-code-${idx}`;
        const isCopied = copiedCodeId === blockId;
        return (
          <div
            key={idx}
            className="my-2 rounded-xl overflow-hidden border border-[#FFB000]/35 bg-[#07080A]"
          >
            <div className="px-2.5 py-1.5 bg-[#12141A] border-b border-[#8C5E1A]/40 flex items-center justify-between text-[10px] font-mono-hud">
              <span className="text-[#FFD54F] font-bold uppercase">{lang}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(codeContent);
                    setCopiedCodeId(blockId);
                    audioManager.playHudChirp('click');
                    setTimeout(() => setCopiedCodeId(null), 1800);
                  }}
                  className="px-1.5 py-0.5 rounded bg-[#07080A] border border-[#FFB000]/30 text-[#F5F2EB] hover:text-[#FFD54F] cursor-pointer"
                >
                  {isCopied ? 'COPIED' : 'COPY'}
                </button>
                {onOpenCodeSandbox && (
                  <button
                    type="button"
                    onClick={() => onOpenCodeSandbox(codeContent)}
                    className="px-1.5 py-0.5 rounded bg-[#FFB000] text-[#07080A] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Code className="w-2.5 h-2.5" />
                    <span>SANDBOX</span>
                  </button>
                )}
              </div>
            </div>
            <pre className="p-2.5 overflow-x-auto text-[11px] font-mono text-[#F5F2EB] leading-relaxed">
              <code>{codeContent}</code>
            </pre>
          </div>
        );
      }
      return (
        <span key={idx} className="whitespace-pre-wrap">
          {part}
        </span>
      );
    });
  };

  const handleSpeak = async (msg: Message) => {
    if (playingMessageId === msg.id) {
      audioManager.stopPlayback();
      setPlayingMessageId(null);
      return;
    }
    setPlayingMessageId(msg.id);
    try {
      if (msg.audioBase64) {
        audioManager.playPCM(msg.audioBase64, settings.voicePitch, 24000, () => {
          setPlayingMessageId(null);
        });
      } else {
        await onPlayTTS(msg.id, msg.text);
        setPlayingMessageId(null);
      }
    } catch {
      setPlayingMessageId(null);
    }
  };

  const formatRemaining = (targetTime: number) => {
    const diff = Math.max(0, Math.floor((targetTime - Date.now()) / 1000));
    const m = Math.floor(diff / 60);
    const s = diff % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  return (
    <section className="hud-glass-card glass-sheen rounded-2xl p-2.5 sm:p-3 xl:p-4 flex flex-col flex-1 min-h-0 overflow-hidden relative">
      <div className="holo-scan-beam" />
      {/* Header */}
      <div className="shrink-0 flex items-center justify-between gap-2 pb-1.5 sm:pb-2 border-b border-white/10 relative z-10">
        <h2 className="text-xs sm:text-sm font-bold tracking-wide text-[#F5F2EB] truncate">
          Activity &amp; Chat
        </h2>

        <div className="flex items-center gap-1 relative shrink-0">
          <button
            type="button"
            onClick={() => {
              audioManager.playHudChirp('click');
              onUpdateSettings({ useSearch: !settings.useSearch });
            }}
            className={`px-2 py-0.5 sm:py-1 rounded-lg border text-[10px] sm:text-[11px] font-semibold flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
              settings.useSearch
                ? 'hud-glass-active text-[#FFD54F] shadow-[0_0_12px_rgba(255,176,0,0.3)]'
                : 'hud-glass-subtle text-[#9CA3AF] hover:text-[#FFD54F]'
            }`}
            title="Live Web Search via Tavily (auto-turns OFF after reply, or say 'do a live search')"
          >
            <Search className="w-3 h-3 text-[#FFB000]" />
            <span>Web {settings.useSearch ? 'On' : 'Off'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              audioManager.playHudChirp('click');
              onUpdateSettings({ useThinking: !settings.useThinking });
            }}
            className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
              settings.useThinking
                ? 'hud-glass-active text-[#FFD54F]'
                : 'hud-glass-subtle text-[#9CA3AF] hover:text-[#FFD54F]'
            }`}
            title={`Deep Thinking ${settings.useThinking ? 'On' : 'Off'}`}
          >
            <Brain className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              audioManager.playHudChirp('click');
              onUpdateSettings({ useMaps: !settings.useMaps });
            }}
            className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
              settings.useMaps
                ? 'hud-glass-active text-[#FFD54F]'
                : 'hud-glass-subtle text-[#9CA3AF] hover:text-[#FFD54F]'
            }`}
            title={`Google Maps Grounding ${settings.useMaps ? 'On' : 'Off'}`}
          >
            <MapPin className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              audioManager.playHudChirp('click');
              setShowHeaderMenu((v) => !v);
            }}
            className="text-[#9CA3AF] hover:text-[#FFD54F] p-1 rounded-lg hover:bg-[#FFB000]/10 cursor-pointer"
            title="Chat Stream Options"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {showHeaderMenu && (
            <div className="absolute right-0 top-8 z-40 w-44 p-1.5 rounded-xl hud-glass-modal text-[11px] font-mono-hud space-y-1">
              <button
                type="button"
                onClick={() => {
                  setShowHeaderMenu(false);
                  onNewConversation();
                }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[#FFB000]/15 text-left text-[#F5F2EB] hover:text-[#FFD54F] flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#FFB000]" />
                <span>New Chat Stream</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowHeaderMenu(false);
                  onExportConversation();
                }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[#FFB000]/15 text-left text-[#F5F2EB] hover:text-[#FFD54F] flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#FFB000]" />
                <span>Export Log (.md)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowHeaderMenu(false);
                  onClearConversation();
                }}
                className="w-full px-2.5 py-1.5 rounded-lg hover:bg-[#FF3B30]/15 text-left text-[#FF3B30] flex items-center gap-2 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear Stream</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* TOP HALF: Clean Activity Feed */}
      <div className="hud-short-hide h-[22%] min-h-[46px] max-h-[112px] overflow-y-auto py-1.5 pr-1 text-[11px] sm:text-xs leading-snug space-y-1 border-b border-white/10 shrink-0 relative z-10">
        {logs.map((entry) => {
          const timeStr = new Date(entry.timestamp).toLocaleTimeString([], {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          });
          const tagColor =
            entry.tone === 'alert'
              ? 'text-[#FF3B30]'
              : entry.tone === 'gold'
              ? 'text-[#FFD54F]'
              : 'text-[#FFB000]';
          const readableTag = entry.tag
            .toLowerCase()
            .replace(/_/g, ' ')
            .replace(/\b\w/g, (c) => c.toUpperCase());
          return (
            <div key={entry.id} className="flex items-start gap-2.5">
              <span className="text-[#9CA3AF]/75 tabular-nums text-[11px] shrink-0">{timeStr}</span>
              <div className="min-w-0 break-words">
                <span className={`font-semibold ${tagColor}`}>{readableTag}:</span>{' '}
                <span className="text-[#F5F2EB]/90">{entry.message}</span>
              </div>
            </div>
          );
        })}
        <div ref={logsEndRef} />
      </div>

      {/* Ringing Alarm / Active Timers Strip (Inline) */}
      {ringingAlarm && (
        <div className="shrink-0 mt-2 px-3 py-2 rounded-xl bg-[#2A0909]/85 backdrop-blur-md border border-[#FF3B30] flex items-center justify-between gap-2 text-xs animate-pulse relative z-10">
          <div className="flex items-center gap-2 min-w-0">
            <Bell className="w-3.5 h-3.5 text-[#FF3B30] shrink-0" />
            <span className="truncate font-bold text-[#F5F2EB]">Alarm: {ringingAlarm.label}</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => alarmManager.snoozeAlarm()}
              className="px-2 py-0.5 rounded bg-[#FFB000] text-[#07080A] font-bold text-[11px] cursor-pointer"
            >
              +5m
            </button>
            <button
              type="button"
              onClick={() => alarmManager.dismissAlarm()}
              className="px-2 py-0.5 rounded bg-[#FF3B30] text-[#F5F2EB] font-bold text-[11px] cursor-pointer"
            >
              Stop
            </button>
          </div>
        </div>
      )}

      {!ringingAlarm && activeAlarms.length > 0 && (
        <div className="shrink-0 mt-2 px-2.5 py-1.5 rounded-lg hud-glass-subtle flex flex-wrap items-center gap-2 text-xs relative z-10">
          <Clock className="w-3.5 h-3.5 text-[#FFB000]" />
          {activeAlarms.slice(0, 3).map((a) => (
            <span key={a.id} className="inline-flex items-center gap-1 text-[#F5F2EB]">
              <span>{a.label}:</span>
              <span className="text-[#FFD54F] font-bold tabular-nums">{formatRemaining(a.targetTime)}</span>
              <button
                type="button"
                onClick={() => alarmManager.dismissAlarm(a.id)}
                className="text-[#9CA3AF] hover:text-[#FF3B30] cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* BOTTOM HALF: Clean Chat Transcript */}
      <div className="flex-1 min-h-0 overflow-y-auto py-1.5 pr-1 space-y-2 text-xs sm:text-sm relative z-10">
        {messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-center text-[#9CA3AF] text-xs px-3">
            Ask anything below or tap the Arc Reactor to speak live.
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user';
            const cleanText = cleanMessageText(msg.text);
            const isPlaying = playingMessageId === msg.id;

            // Grounding sources
            const rawChunks = Array.isArray(msg.groundingChunks) ? msg.groundingChunks : [];
            const seen = new Set<string>();
            const validChunks: Array<{ kind: 'web' | 'maps'; uri: string; title: string; host?: string }> = [];
            for (const chunk of rawChunks) {
              const uri = chunk?.web?.uri || chunk?.maps?.uri;
              if (typeof uri !== 'string' || !uri.trim()) continue;
              try {
                const parsedUrl = new URL(uri.trim());
                if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') continue;
                const norm = parsedUrl.toString();
                if (seen.has(norm)) continue;
                seen.add(norm);
                validChunks.push({
                  kind: chunk?.web?.uri ? 'web' : 'maps',
                  uri: norm,
                  title: String(
                    chunk?.web?.title || chunk?.maps?.title || parsedUrl.hostname.replace(/^www\./, '')
                  ).trim(),
                  host: parsedUrl.hostname.replace(/^www\./, ''),
                });
              } catch {
                continue;
              }
            }

            return (
              <div
                key={msg.id}
                className={`rounded-xl px-3.5 py-2.5 transition-all duration-200 animate-in fade-in slide-in-from-bottom-1 hover:border-[#FFB000]/55 ${
                  isUser
                    ? 'hud-glass-subtle border-[#FFB000]/25'
                    : 'hud-glass-tile border-[#FFB000]/30'
                }`}
              >
                {/* Prefix + Message Line */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 leading-relaxed text-[#F5F2EB]">
                    <span
                      className={`font-bold text-xs mr-1.5 ${
                        isUser ? 'text-[#FFD54F]' : 'text-[#FFB000]'
                      }`}
                    >
                      {isUser ? 'You:' : `${persona.name}:`}
                    </span>
                    <span className="text-[13.5px] text-[#F5F2EB]/95">
                      {renderMessageContent(cleanText || msg.text, msg.id)}
                    </span>
                  </div>

                  {!isUser && (
                    <div className="flex items-center gap-0.5 shrink-0 text-[#9CA3AF]">
                      <button
                        type="button"
                        onClick={() => handleSpeak(msg)}
                        className={`p-1 rounded hover:text-[#FFD54F] cursor-pointer ${
                          isPlaying ? 'text-[#FFD54F]' : ''
                        }`}
                        title={isPlaying ? 'Stop Speech' : 'Speak Reply'}
                      >
                        {isPlaying ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(cleanText || msg.text);
                          setCopiedId(msg.id);
                          audioManager.playHudChirp('click');
                          setTimeout(() => setCopiedId(null), 1600);
                        }}
                        className="p-1 rounded hover:text-[#FFD54F] cursor-pointer"
                        title="Copy Reply"
                      >
                        {copiedId === msg.id ? (
                          <Check className="w-3.5 h-3.5 text-[#FFD54F]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={onRegenerate}
                        className="p-1 rounded hover:text-[#FFD54F] cursor-pointer"
                        title="Regenerate"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Uploaded Image Preview */}
                {msg.image?.url && (
                  <div className="mt-2 rounded-lg overflow-hidden border border-[#FFB000]/30 bg-[#07080A] max-w-[220px]">
                    <img
                      src={msg.image.url}
                      alt={msg.image.name || 'Uploaded asset'}
                      className="w-full max-h-36 object-contain"
                    />
                  </div>
                )}

                {/* Inline Generated Image */}
                {msg.generatedImage?.url && (
                  <div className="mt-2 rounded-xl overflow-hidden border border-[#FFB000]/45 bg-[#07080A]">
                    <div className="relative group/img">
                      <img
                        src={msg.generatedImage.url}
                        alt={msg.generatedImage.prompt}
                        onClick={() =>
                          setLightboxImage({
                            url: msg.generatedImage!.url,
                            prompt: msg.generatedImage!.prompt,
                          })
                        }
                        className="w-full max-h-48 object-contain cursor-zoom-in"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setLightboxImage({
                            url: msg.generatedImage!.url,
                            prompt: msg.generatedImage!.prompt,
                          })
                        }
                        className="absolute top-2 right-2 p-1.5 rounded-lg bg-[#07080A]/80 border border-[#FFB000]/40 text-[#FFD54F] opacity-0 group-hover/img:opacity-100 transition-opacity cursor-pointer"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="px-2.5 py-1.5 bg-[#12141A] border-t border-[#8C5E1A]/35 flex items-center justify-between gap-2 text-[10px] font-mono-hud">
                      <span className="truncate text-[#9CA3AF] flex items-center gap-1">
                        <Sparkles className="w-3 h-3 text-[#FFB000] shrink-0" />
                        <span className="truncate">{msg.generatedImage.prompt}</span>
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <a
                          href={msg.generatedImage.url}
                          download={`jarvis-render-${Date.now()}.png`}
                          className="text-[#FFB000] hover:text-[#FFD54F]"
                          title="Download"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() =>
                            onSendMessage(`Create a photorealistic variation of: ${msg.generatedImage?.prompt}`)
                          }
                          className="text-[#FFD54F] hover:underline flex items-center gap-0.5 cursor-pointer"
                        >
                          <Wand2 className="w-3 h-3" />
                          <span>VAR</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Memory Action Inline Note */}
                {msg.memoryActions &&
                  ((msg.memoryActions.added && msg.memoryActions.added.length > 0) ||
                    (msg.memoryActions.deleted && msg.memoryActions.deleted.length > 0)) && (
                    <div className="mt-1.5 pt-1.5 border-t border-[#8C5E1A]/30 flex items-center justify-between gap-2 text-[10px] font-mono-hud text-[#FFD54F]">
                      <span className="truncate">
                        {msg.memoryActions.added?.length
                          ? `Memory saved: ${msg.memoryActions.added.map((m) => m.content).join('; ')}`
                          : `Memory removed: ${msg.memoryActions.deleted?.join('; ')}`}
                      </span>
                      {onOpenMemoryVault && (
                        <button
                          type="button"
                          onClick={onOpenMemoryVault}
                          className="text-[#FFB000] hover:underline shrink-0 cursor-pointer"
                        >
                          Vault
                        </button>
                      )}
                    </div>
                  )}

                {/* App Action Launch Strip */}
                {msg.appAction && (
                  <div className="mt-1.5 pt-1.5 border-t border-[#8C5E1A]/30 flex items-center justify-between gap-2 text-[10px] font-mono-hud">
                    <span className="text-[#FFD54F] truncate">
                      SUBSYSTEM: {msg.appAction.appName.toUpperCase()}
                    </span>
                    {msg.appAction.url ? (
                      <a
                        href={msg.appAction.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2 py-0.5 rounded bg-[#FFB000] text-[#07080A] font-bold flex items-center gap-1 shrink-0"
                      >
                        <span>OPEN</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onLaunchAppAction?.(msg.appAction!)}
                        className="px-2 py-0.5 rounded bg-[#FFB000] text-[#07080A] font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <span>ENGAGE</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}

                {/* Grounded Web / Maps Sources */}
                {validChunks.length > 0 && (
                  <div className="mt-2 pt-1.5 border-t border-[#8C5E1A]/30 space-y-1">
                    <div className="flex items-center gap-1 text-[10px] font-mono-hud text-[#FFB000]">
                      <Globe className="w-3 h-3" />
                      <span>SOURCES ({validChunks.length})</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {validChunks.map((src, sIdx) => (
                        <a
                          key={src.uri + sIdx}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#07080A]/80 border border-[#FFB000]/30 hover:border-[#FFD54F] text-[10px] font-mono-hud text-[#F5F2EB] hover:text-[#FFD54F] max-w-[220px]"
                          title={`${src.title} — ${src.uri}`}
                        >
                          <ExternalLink className="w-2.5 h-2.5 text-[#FFB000] shrink-0" />
                          <span className="truncate">{src.title}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}

        {isLoading && (
          <div className="px-3.5 py-2.5 rounded-xl hud-glass-tile text-xs text-[#FFD54F] animate-pulse">
            JARVIS: Jawab taiyaar kar raha hoon{settings.useSearch ? ' & live web check...' : '...'}
          </div>
        )}
        <div ref={chatEndRef} />
      </div>

      {/* Staged Attachment or Mic Notice */}
      {effectiveAttachment && (
        <div className="shrink-0 mb-2 px-2.5 py-1.5 rounded-xl bg-[#07080A]/85 border border-[#FFB000]/40 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src={effectiveAttachment.url}
              alt={effectiveAttachment.name}
              className="w-8 h-8 rounded object-cover border border-[#FFB000]"
            />
            <span className="text-[11px] font-mono-hud text-[#FFD54F] truncate">
              {effectiveAttachment.name}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setLocalImage(null);
              onClearStagedAttachment?.();
            }}
            className="text-[#9CA3AF] hover:text-[#FF3B30] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {micNotice && (
        <div className="shrink-0 mb-2 px-2.5 py-1 rounded-lg bg-[#FF3B30]/15 border border-[#FF3B30]/50 text-[#FF3B30] text-[10px] font-mono-hud flex items-center justify-between">
          <span>{micNotice}</span>
          <button type="button" onClick={() => setMicNotice(null)} className="cursor-pointer">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Bottom Chat Message Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 mt-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl hud-glass-input"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,.txt,.md,.json,.csv,.js,.ts,.tsx,.py,.html,.css,.log"
          onChange={handleFileChange}
          className="hidden"
        />

        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Chat message..."
          className="flex-1 min-w-0 bg-transparent text-xs sm:text-sm text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none font-sans"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10 transition-colors cursor-pointer"
          title="Attach Image or File"
        >
          <Paperclip className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={toggleMic}
          className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
            isRecognizing
              ? 'bg-[#FF3B30]/20 text-[#FF3B30] animate-pulse'
              : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
          }`}
          title={isRecognizing ? 'Stop Dictation' : 'Voice Dictation'}
        >
          {isRecognizing ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        <button
          type="submit"
          disabled={isLoading || (!inputText.trim() && !effectiveAttachment)}
          className="p-1.5 rounded-lg text-[#FFB000] hover:text-[#FFD54F] disabled:opacity-35 transition-colors cursor-pointer"
          title="Send Message"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>

      {/* Lightbox Modal for Generated Images */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-[70] bg-[#07080A]/92 flex items-center justify-center p-4 backdrop-blur-xl hud-modal-backdrop"
          onClick={() => setLightboxImage(null)}
        >
          <div className="relative max-w-4xl max-h-[90vh] flex flex-col items-center animate-in zoom-in-95">
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="absolute -top-9 right-0 text-[#FFB000] hover:text-[#FFD54F] cursor-pointer"
            >
              <X className="w-6 h-6" />
            </button>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.prompt}
              className="max-h-[82vh] w-auto object-contain rounded-xl border border-[#FFB000]"
            />
            <p className="mt-2 text-xs font-mono-hud text-[#FFD54F] text-center max-w-lg">
              {lightboxImage.prompt}
            </p>
          </div>
        </div>
      )}
    </section>
  );
};
