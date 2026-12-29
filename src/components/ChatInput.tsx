import React, { useState, useRef, useEffect } from 'react';
import { JarvisSettings } from '../types';
import { audioManager } from '../utils/audio';
import { alarmManager } from '../utils/alarms';
import {
  Send,
  Mic,
  MicOff,
  Image as ImageIcon,
  X,
  Sparkles,
  Search,
  MapPin,
  Brain,
  Radio,
  Sliders,
  Layers,
  Clock,
  Timer,
} from 'lucide-react';

interface ChatInputProps {
  onSendMessage: (text: string, image?: { data: string; mimeType: string; name: string }) => void;
  onOpenLiveVoice: () => void;
  settings: JarvisSettings;
  onUpdateSettings: (newSettings: Partial<JarvisSettings>) => void;
  disabled?: boolean;
  onOpenMemoryVault?: () => void;
  memoryCount?: number;
}

export const ChatInput: React.FC<ChatInputProps> = ({
  onSendMessage,
  onOpenLiveVoice,
  settings,
  onUpdateSettings,
  disabled = false,
  onOpenMemoryVault,
  memoryCount = 0,
}) => {
  const [text, setText] = useState('');
  const [attachedImage, setAttachedImage] = useState<{
    data: string;
    url: string;
    mimeType: string;
    name: string;
  } | null>(null);
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [showAlarmPopup, setShowAlarmPopup] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const voiceBaseTextRef = useRef<string>('');
  const textRef = useRef<string>(text);
  const historyRef = useRef<string[]>([]);
  const historyIndexRef = useRef<number>(-1);

  useEffect(() => {
    textRef.current = text;
  }, [text]);

  // Initialize SpeechRecognition if available
  useEffect(() => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = 'en-US';

      recognition.onstart = () => {
        voiceBaseTextRef.current = textRef.current.trim();
        setMicNotice(null);
        setIsRecognizing(true);
        audioManager.playHudChirp('mic');
      };

      recognition.onresult = (event: any) => {
        let finalSeg = '';
        let interimSeg = '';
        for (let i = 0; i < event.results.length; i++) {
          const piece = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalSeg += piece;
          } else {
            interimSeg += piece;
          }
        }
        const spoken = (finalSeg + interimSeg).trim();
        if (spoken) {
          const base = voiceBaseTextRef.current;
          setText(base ? `${base} ${spoken}` : spoken);
        }
      };

      recognition.onerror = (e: any) => {
        console.warn('Speech recognition error:', e);
        setIsRecognizing(false);
        if (e?.error === 'not-allowed' || e?.error === 'service-not-allowed') {
          setMicNotice('Microphone access denied. Enable mic permissions to use voice commands.');
        }
      };

      recognition.onend = () => {
        setIsRecognizing(false);
      };

      recognitionRef.current = recognition;
    }
  }, []);

  const toggleMic = () => {
    if (!recognitionRef.current) {
      setMicNotice('Browser speech recognition is unavailable here. Use LIVE HUD for full-duplex voice control.');
      return;
    }

    setMicNotice(null);
    if (isRecognizing) {
      recognitionRef.current.stop();
    } else {
      try {
        recognitionRef.current.start();
      } catch (e) {
        console.warn('Mic start failed:', e);
      }
    }
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result as string;
      const base64Data = url.split(',')[1];
      setAttachedImage({
        data: base64Data,
        url,
        mimeType: file.type || 'image/png',
        name: file.name,
      });
      audioManager.playHudChirp('click');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if ((!text.trim() && !attachedImage) || disabled) return;

    audioManager.playHudChirp('engage');
    if (text.trim()) {
      historyRef.current = [text.trim(), ...historyRef.current.filter((h) => h !== text.trim()).slice(0, 40)];
      historyIndexRef.current = -1;
    }
    onSendMessage(
      text.trim(),
      attachedImage
        ? {
            data: attachedImage.data,
            mimeType: attachedImage.mimeType,
            name: attachedImage.name,
          }
        : undefined
    );

    setText('');
    setAttachedImage(null);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
      return;
    }
    // Command History Recall (Up / Down)
    if (e.key === 'ArrowUp' && (textareaRef.current?.selectionStart === 0 || !text)) {
      if (historyRef.current.length > 0) {
        e.preventDefault();
        const nextIdx = Math.min(historyIndexRef.current + 1, historyRef.current.length - 1);
        historyIndexRef.current = nextIdx;
        const recalled = historyRef.current[nextIdx];
        if (recalled) {
          setText(recalled);
          if (textareaRef.current) {
            setTimeout(() => {
              if (textareaRef.current) {
                textareaRef.current.style.height = 'auto';
                textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 140)}px`;
              }
            }, 0);
          }
        }
      }
    } else if (e.key === 'ArrowDown' && historyIndexRef.current >= 0) {
      e.preventDefault();
      const prevIdx = historyIndexRef.current - 1;
      historyIndexRef.current = prevIdx;
      if (prevIdx >= 0) {
        const recalled = historyRef.current[prevIdx];
        setText(recalled || '');
      } else {
        setText('');
      }
    }
  };

  return (
    <div className="hud-glass-card rounded-2xl p-3 relative">
      {/* Attached Image Preview */}
      {attachedImage && (
        <div className="mb-2 p-2 rounded-lg bg-[#07080A]/85 border border-[#FFB000]/30 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <img
              src={attachedImage.url}
              alt="attachment"
              className="w-10 h-10 object-cover rounded border border-[#FFB000]"
            />
            <div className="text-xs font-mono-hud text-[#F5F2EB]">
              <span className="font-bold truncate block max-w-xs">{attachedImage.name}</span>
              <span className="text-[10px] text-[#9CA3AF]">IMAGE FOR MULTIMODAL DIAGNOSTICS</span>
            </div>
          </div>
          <button
            onClick={() => setAttachedImage(null)}
            className="p-1 text-[#9CA3AF] hover:text-[#FF3B30] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {micNotice && (
        <div className="mb-2 px-3 py-1.5 rounded-lg bg-[#FF3B30]/15 border border-[#FF3B30]/50 text-[#F5F2EB] text-xs font-mono-hud flex items-center justify-between gap-2">
          <span className="text-[#FF3B30] font-semibold">{micNotice}</span>
          <button
            type="button"
            onClick={() => setMicNotice(null)}
            className="text-[#9CA3AF] hover:text-[#F5F2EB] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Input Area */}
      <div className="flex items-end gap-2">
        <div className="flex-1 flex items-center relative">
          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(e.target.scrollHeight, 140)}px`;
            }}
            onKeyDown={handleKeyDown}
            placeholder="Speak or transmit tactical directives to J.A.R.V.I.S... (↑ for history)"
            className="w-full bg-transparent border-0 resize-none text-sm text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none p-1.5 font-sans leading-relaxed max-h-36 pr-7"
          />
          {text.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setText('');
                if (textareaRef.current) textareaRef.current.style.height = 'auto';
              }}
              className="absolute right-1 top-2 p-1 text-[#9CA3AF] hover:text-[#FFD54F] transition-colors cursor-pointer"
              title="Clear input"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex items-center space-x-1 shrink-0 pb-0.5">
          {/* File Picker */}
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleImageSelect}
            accept="image/*"
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="p-2 rounded-lg text-[#FFB000] hover:text-[#FFD54F] hover:bg-[#FFB000]/10 transition-colors cursor-pointer"
            title="Upload photo or screenshot for J.A.R.V.I.S. analysis"
          >
            <ImageIcon className="w-5 h-5" />
          </button>

          {/* Speech-to-Text Mic */}
          <button
            type="button"
            onClick={toggleMic}
            className={`p-2 rounded-lg transition-all cursor-pointer ${
              isRecognizing
                ? 'bg-[#FF3B30]/20 border border-[#FF3B30] text-[#FF3B30] animate-pulse'
                : 'text-[#FFB000] hover:text-[#FFD54F] hover:bg-[#FFB000]/10'
            }`}
            title={isRecognizing ? 'Stop Listening' : 'Voice Input (Quick Transcribe)'}
          >
            {isRecognizing ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          {/* Live Mode Launcher Button */}
          <button
            type="button"
            onClick={() => {
              audioManager.playHudChirp('startup');
              onOpenLiveVoice();
            }}
            className="p-2 rounded-lg bg-[#FFB000]/15 hover:bg-[#FFB000]/25 border border-[#FFB000]/45 hover:border-[#FFD54F] text-[#FFD54F] transition-all shadow-[0_0_14px_rgba(255,176,0,0.28)] flex items-center space-x-1 cursor-pointer"
            title="Open Full Duplex Live Voice Mode"
          >
            <Radio className="w-4 h-4 text-[#FFB000] animate-pulse" />
            <span className="text-[11px] font-mono-hud font-bold hidden sm:inline">LIVE HUD</span>
          </button>

          {/* Send Button */}
          <button
            type="button"
            disabled={disabled || (!text.trim() && !attachedImage)}
            onClick={() => handleSubmit()}
            className="p-2.5 rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-30 disabled:hover:bg-[#FFB000] text-[#07080A] font-bold transition-all shadow-[0_0_16px_rgba(255,176,0,0.45)] cursor-pointer"
            title="Transmit message"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Intelligence & Grounding Quick Toggles Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 mt-2 pt-2 border-t border-[#8C5E1A]/35 text-[11px] font-mono-hud">
        <div className="flex items-center flex-wrap gap-1.5">
          {/* Deep Thinking Mode */}
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ useThinking: !settings.useThinking })
            }
            className={`flex items-center space-x-1 px-2 py-0.5 rounded border transition-colors cursor-pointer ${
              settings.useThinking
                ? 'bg-[#FFB000]/20 border-[#FFD54F] text-[#FFD54F] shadow-[0_0_12px_rgba(255,176,0,0.35)]'
                : 'bg-[#07080A]/60 border-[#8C5E1A]/45 text-[#9CA3AF] hover:text-[#FFD54F]'
            }`}
            title="Enable Deep Thinking Mode (gemini-4-hydrogen with ThinkingLevel.HIGH)"
          >
            <Brain className="w-3 h-3 text-[#FFB000]" />
            <span>THINKING {settings.useThinking ? 'ON' : 'OFF'}</span>
          </button>

          {/* Live Web Search */}
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ useSearch: !settings.useSearch })
            }
            className={`flex items-center space-x-1 px-2 py-0.5 rounded border transition-colors cursor-pointer ${
              settings.useSearch
                ? 'bg-[#FFB000]/20 border-[#FFD54F] text-[#FFD54F] shadow-[0_0_12px_rgba(255,176,0,0.35)]'
                : 'bg-[#07080A]/60 border-[#8C5E1A]/45 text-[#9CA3AF] hover:text-[#FFD54F]'
            }`}
            title="On-Demand Live Web Search via Tavily (auto-turns OFF after reply, or say 'do a live search')"
          >
            <Search className="w-3 h-3 text-[#FFB000]" />
            <span>SEARCH {settings.useSearch ? 'ON' : 'OFF'}</span>
          </button>

          {/* Google Maps Grounding */}
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ useMaps: !settings.useMaps })
            }
            className={`flex items-center space-x-1 px-2 py-0.5 rounded border transition-colors cursor-pointer ${
              settings.useMaps
                ? 'bg-[#FFB000]/20 border-[#FFD54F] text-[#FFD54F] shadow-[0_0_12px_rgba(255,176,0,0.35)]'
                : 'bg-[#07080A]/60 border-[#8C5E1A]/45 text-[#9CA3AF] hover:text-[#FFD54F]'
            }`}
            title="Grounded Maps & Locations (gemini-4-hydrogen)"
          >
            <MapPin className="w-3 h-3 text-[#FFB000]" />
            <span>MAPS {settings.useMaps ? 'ON' : 'OFF'}</span>
          </button>

          {/* Neural Memory Vault */}
          {onOpenMemoryVault && (
            <button
              type="button"
              onClick={() => {
                audioManager.playHudChirp('click');
                onOpenMemoryVault();
              }}
              className={`flex items-center space-x-1 px-2 py-0.5 rounded border transition-colors cursor-pointer tabular-nums ${
                settings.memoryEnabled !== false
                  ? 'bg-[#FFB000]/15 border-[#FFB000]/45 text-[#F5F2EB] hover:border-[#FFD54F] hover:text-[#FFD54F]'
                  : 'bg-[#07080A]/60 border-[#8C5E1A]/45 text-[#9CA3AF] hover:text-[#FFD54F]'
              }`}
              title="Open Neural Memory Vault (persistent cross-session memory)"
            >
              <Layers className="w-3 h-3 text-[#FFB000]" />
              <span>MEMORY ({memoryCount})</span>
            </button>
          )}

          {/* Quick Alarm Trigger */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowAlarmPopup(!showAlarmPopup)}
              className={`flex items-center space-x-1 px-2 py-0.5 rounded border transition-colors cursor-pointer ${
                showAlarmPopup
                  ? 'bg-[#FFB000] text-[#07080A] font-bold border-[#FFD54F] shadow-[0_0_12px_rgba(255,176,0,0.45)]'
                  : 'bg-[#07080A]/60 border-[#8C5E1A]/45 text-[#9CA3AF] hover:text-[#FFD54F]'
              }`}
              title="Set Quick Mission Timer / Alarm"
            >
              <Timer className="w-3 h-3 text-[#FFB000]" />
              <span>ALARM</span>
            </button>

            {showAlarmPopup && (
              <div className="absolute bottom-7 left-0 z-40 p-2 rounded-xl hud-glass-modal flex flex-col space-y-1 w-44 font-mono-hud text-xs">
                <div className="text-[10px] text-[#FFD54F] font-bold px-1 pb-1 border-b border-[#8C5E1A]/40 flex items-center justify-between">
                  <span>QUICK ALARMS:</span>
                  <X
                    className="w-3 h-3 text-[#9CA3AF] hover:text-[#FFD54F] cursor-pointer"
                    onClick={() => setShowAlarmPopup(false)}
                  />
                </div>
                {[
                  { label: '1 Minute Timer', secs: 60 },
                  { label: '5 Minute Timer', secs: 300 },
                  { label: '10 Minute Timer', secs: 600 },
                  { label: '15 Minute Timer', secs: 900 },
                  { label: '30 Minute Timer', secs: 1800 },
                  { label: '1 Hour Timer', secs: 3600 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    onClick={() => {
                      alarmManager.createAlarm(preset.secs, preset.label);
                      setShowAlarmPopup(false);
                      audioManager.playHudChirp('engage');
                    }}
                    className="w-full text-left px-2 py-1 rounded hover:bg-[#FFB000]/15 text-[#F5F2EB] hover:text-[#FFD54F] text-[11px] transition-colors cursor-pointer flex items-center space-x-1.5"
                  >
                    <Clock className="w-3 h-3 text-[#FFB000]" />
                    <span>{preset.label}</span>
                  </button>
                ))}

                <div className="pt-1.5 border-t border-[#8C5E1A]/35">
                  <div className="text-[9px] text-[#9CA3AF] mb-1 font-bold">CUSTOM ALARM / TIME:</div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const form = e.currentTarget;
                      const input = (form.elements.namedItem('customAlarm') as HTMLInputElement)?.value;
                      if (input) {
                        const parsed = alarmManager.parseAlarmIntent(input);
                        if (parsed) {
                          if (parsed.targetTime) {
                            alarmManager.createAlarmAt(parsed.targetTime, parsed.label);
                          } else {
                            alarmManager.createAlarm(parsed.durationSeconds || 60, parsed.label);
                          }
                          setShowAlarmPopup(false);
                          audioManager.playHudChirp('engage');
                        }
                      }
                    }}
                    className="flex items-center space-x-1"
                  >
                    <input
                      name="customAlarm"
                      type="text"
                      placeholder="e.g. 7:30 am, 45m"
                      className="w-full px-2 py-1 bg-[#07080A]/80 border border-[#8C5E1A]/50 rounded text-[10px] text-[#F5F2EB] placeholder-[#9CA3AF]/60 focus:outline-none focus:border-[#FFD54F]"
                    />
                    <button
                      type="submit"
                      className="px-2 py-1 bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] text-[10px] font-bold rounded cursor-pointer"
                    >
                      SET
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center space-x-3">
          {text.length > 0 && (
            <span className="text-[10px] text-[#9CA3AF] font-mono-hud hidden sm:inline">
              {text.length} chars • ~{Math.ceil(text.length / 4)} tokens
            </span>
          )}

          {/* Quick In-Chat Image Generation Prompt Shortcut */}
          <button
            type="button"
            onClick={() => {
              setText((prev) => (prev ? prev : 'Generate a photorealistic image of '));
              textareaRef.current?.focus();
            }}
            className="flex items-center space-x-1 text-[#FFB000] hover:text-[#FFD54F] hover:underline cursor-pointer"
            title="Type prompt to generate photorealistic image in chat"
          >
            <Sparkles className="w-3 h-3 text-[#FFD54F]" />
            <span>GENERATE IMAGE</span>
          </button>
        </div>
      </div>
    </div>
  );
};
