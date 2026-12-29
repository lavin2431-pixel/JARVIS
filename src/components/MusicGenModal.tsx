import React, { useState, useRef, useEffect } from 'react';
import { audioManager } from '../utils/audio';
import { safeFetchJson } from '../utils/safeFetch';
import {
  Music,
  X,
  Play,
  Pause,
  Download,
  Sparkles,
  Volume2,
  Disc,
  Radio,
  FileText,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';

interface MusicGenModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const MusicGenModal: React.FC<MusicGenModalProps> = ({ isOpen, onClose }) => {
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState<'lyria-3-clip-preview' | 'lyria-3-pro-preview'>('lyria-3-clip-preview');
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedAudioUrl, setGeneratedAudioUrl] = useState<string | null>(null);
  const [lyrics, setLyrics] = useState<string>('');
  const [modelUsed, setModelUsed] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  if (!isOpen) return null;

  const presets = [
    { title: 'Stark Anthem', prompt: 'Cinematic orchestral superhero theme with pounding war drums and soaring brass' },
    { title: 'Cyberpunk Synth', prompt: 'Futuristic cyberpunk synthwave with analog basslines and neon arpeggios' },
    { title: 'Coding Chillhop', prompt: 'Smooth lo-fi chillhop beats with vinyl crackle and mellow electric piano for coding' },
    { title: 'Iron Overdrive', prompt: 'Electrifying heavy rock guitar riffs with high-energy arena drum grooves' },
  ];

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isGenerating) return;

    if (audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
    }

    try {
      setIsGenerating(true);
      setError('');
      audioManager.playHudChirp('engage');

      const apiResult = await safeFetchJson<{
        audioUrl?: string;
        audioBase64?: string;
        mimeType?: string;
        lyrics?: string;
        modelUsed?: string;
        error?: string;
      }>('/api/generate-music', {
        method: 'POST',
        body: JSON.stringify({
          prompt: prompt.trim(),
          model,
        }),
      });

      if (!apiResult.ok || !apiResult.data?.audioUrl) {
        throw new Error(apiResult.error || apiResult.data?.error || 'Failed to synthesize musical audio.');
      }

      setGeneratedAudioUrl(apiResult.data.audioUrl);
      setLyrics(apiResult.data.lyrics || '');
      setModelUsed(apiResult.data.modelUsed || model);
      audioManager.playHudChirp('response');
    } catch (err: any) {
      console.error('Music gen error:', err);
      setError(err?.message || 'Music synthesis failure.');
      audioManager.playHudChirp('alert');
    } finally {
      setIsGenerating(false);
    }
  };

  const togglePlayback = () => {
    if (!generatedAudioUrl) return;

    if (!audioRef.current) {
      const audio = new Audio(generatedAudioUrl);
      audioRef.current = audio;

      audio.ontimeupdate = () => {
        setCurrentTime(audio.currentTime);
      };
      audio.onloadedmetadata = () => {
        setDuration(audio.duration);
      };
      audio.onended = () => {
        setIsPlaying(false);
        setCurrentTime(0);
      };
    }

    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current.play().catch(console.error);
      setIsPlaying(true);
    }
  };

  const formatTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = Math.floor(secs % 60);
    return `${mins}:${rem < 10 ? '0' : ''}${rem}`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#07080A]/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-2xl hud-glass-modal rounded-2xl border border-[#FFB000]/35 overflow-hidden shadow-[0_0_40px_rgba(255,176,0,0.3)] flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#8C5E1A]/40 bg-[#12141A]/75">
          <div className="flex items-center space-x-2.5">
            <Music className="w-5 h-5 text-[#FFB000]" />
            <div>
              <span className="hud-heading text-sm font-bold text-[#FFD54F] hud-title-glow tracking-wider">
                STARK SONIC SYNTHESIZER &amp; MUSIC MATRIX
              </span>
              <p className="text-[10px] text-[#9CA3AF] font-mono-hud">
                POWERED BY LYRIA 3 PREVIEW • ACOUSTIC GENERATION ENGINE
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              if (audioRef.current) audioRef.current.pause();
              onClose();
            }}
            className="p-1.5 rounded-md text-[#FFB000] hover:text-[#FFD54F] hover:bg-[#FFB000]/15"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div className="p-3 rounded-lg bg-[#FF3B30]/15 border border-[#FF3B30]/50 flex items-center space-x-2 text-[#FF3B30] text-xs font-mono-hud">
              <AlertCircle className="w-4 h-4 text-[#FF3B30] shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Model Toggle: Lyria Clip vs Lyria Pro */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-[#07080A]/75 border border-[#8C5E1A]/40 text-xs font-mono-hud">
            <div className="flex items-center space-x-2 text-[#FFD54F]">
              <Radio className="w-4 h-4 text-[#FFB000]" />
              <span className="font-bold">LYRIA ARCHITECTURE:</span>
            </div>
            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={() => setModel('lyria-3-clip-preview')}
                className={`px-3 py-1.5 rounded-lg border transition-all ${
                  model === 'lyria-3-clip-preview'
                    ? 'bg-[#FFB000] text-[#07080A] font-bold border-[#FFD54F] shadow-[0_0_10px_rgba(255,176,0,0.4)]'
                    : 'bg-[#12141A]/75 text-[#9CA3AF] border-[#8C5E1A]/40 hover:text-[#F5F2EB]'
                }`}
              >
                Lyria Clip (30s)
              </button>
              <button
                type="button"
                onClick={() => setModel('lyria-3-pro-preview')}
                className={`px-3 py-1.5 rounded-lg border transition-all ${
                  model === 'lyria-3-pro-preview'
                    ? 'bg-gradient-to-r from-[#FFB000] to-[#FFD54F] text-[#07080A] font-bold border-[#FFD54F] shadow-[0_0_10px_rgba(255,176,0,0.45)]'
                    : 'bg-[#12141A]/75 text-[#9CA3AF] border-[#8C5E1A]/40 hover:text-[#F5F2EB]'
                }`}
              >
                Lyria Pro (Full Track)
              </button>
            </div>
          </div>

          {/* Prompt Form */}
          <form onSubmit={handleGenerate} className="space-y-3">
            <div>
              <label className="block text-xs font-mono-hud text-[#9CA3AF] mb-1.5">
                SONIC PROMPT &amp; MUSICAL PARAMETERS:
              </label>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Describe your desired musical piece, genre, instruments, tempo, and emotion..."
                rows={3}
                disabled={isGenerating}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#07080A]/80 border border-[#8C5E1A]/50 focus:border-[#FFB000] focus:ring-1 focus:ring-[#FFB000] text-[#F5F2EB] placeholder-[#9CA3AF]/55 text-xs font-mono-hud resize-none focus:outline-none"
              />
            </div>

            {/* Quick Preset Buttons */}
            <div className="flex flex-wrap gap-1.5">
              <span className="text-[10px] text-[#9CA3AF] font-mono-hud self-center mr-1">
                PRESETS:
              </span>
              {presets.map((p, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setPrompt(p.prompt)}
                  className="px-2.5 py-1 rounded-md bg-[#12141A]/75 hover:bg-[#FFB000]/15 border border-[#8C5E1A]/40 text-[#FFB000] hover:text-[#FFD54F] text-[11px] font-mono-hud transition-colors"
                >
                  {p.title}
                </button>
              ))}
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={isGenerating || !prompt.trim()}
                className={`px-5 py-2 rounded-xl text-xs font-mono-hud font-bold flex items-center space-x-2 transition-all ${
                  isGenerating || !prompt.trim()
                    ? 'bg-[#12141A]/60 border border-[#8C5E1A]/35 text-[#9CA3AF]/50 cursor-not-allowed'
                    : 'bg-gradient-to-r from-[#FFB000] to-[#FFD54F] hover:from-[#FFD54F] hover:to-[#FFB000] text-[#07080A] shadow-[0_0_15px_rgba(255,176,0,0.45)]'
                }`}
              >
                {isGenerating ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>SYNTHESIZING SOUNDWAVES...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>GENERATE ACOUSTIC TRACK</span>
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Generated Audio Player */}
          {generatedAudioUrl && (
            <div className="p-4 rounded-xl bg-[#07080A]/80 border border-[#FFB000]/35 space-y-3 font-mono-hud">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center space-x-2 text-[#FFD54F]">
                  <Disc className={`w-4 h-4 text-[#FFB000] ${isPlaying ? 'animate-spin' : ''}`} />
                  <span className="font-bold">SYNTHESIS COMPLETE ({modelUsed})</span>
                </div>
                <span className="text-[10px] text-[#9CA3AF]">
                  {formatTime(currentTime)} / {formatTime(duration || 30)}
                </span>
              </div>

              {/* Holographic Waveform Bars */}
              <div className="flex items-center justify-between gap-1 h-12 bg-[#12141A]/80 p-2 rounded-lg border border-[#8C5E1A]/40 overflow-hidden">
                {Array.from({ length: 36 }).map((_, i) => {
                  const active = (currentTime / (duration || 30)) * 36 > i;
                  const height = isPlaying
                    ? Math.max(15, Math.floor(Math.sin(i * 0.5 + currentTime * 5) * 40 + 50))
                    : ((i * 7) % 70) + 20;

                  return (
                    <div
                      key={i}
                      className={`flex-1 rounded-full transition-all duration-75 ${
                        active
                          ? 'bg-gradient-to-t from-[#FFB000] to-[#FFD54F] shadow-[0_0_6px_rgba(255,176,0,0.8)]'
                          : 'bg-[#8C5E1A]/40'
                      }`}
                      style={{ height: `${height}%` }}
                    />
                  );
                })}
              </div>

              {/* Controls */}
              <div className="flex items-center justify-between pt-1">
                <button
                  onClick={togglePlayback}
                  className="px-4 py-2 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold text-xs flex items-center space-x-2 shadow-[0_0_12px_rgba(255,176,0,0.45)] transition-all"
                >
                  {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 fill-current" />}
                  <span>{isPlaying ? 'PAUSE TRACK' : 'PLAY TRACK'}</span>
                </button>

                <a
                  href={generatedAudioUrl}
                  download={`stark-track-${Date.now()}.wav`}
                  className="px-3 py-2 rounded-lg bg-[#12141A]/80 hover:bg-[#FFB000]/15 border border-[#8C5E1A]/50 text-[#FFD54F] text-xs flex items-center space-x-1.5 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>DOWNLOAD WAV</span>
                </a>
              </div>

              {/* Lyrics / Metadata */}
              {lyrics && (
                <div className="pt-2 border-t border-[#8C5E1A]/35 text-xs text-[#9CA3AF]">
                  <div className="flex items-center space-x-1.5 text-[#FFB000] font-bold mb-1">
                    <FileText className="w-3.5 h-3.5" />
                    <span>SYNTHESIZED LYRICS &amp; NOTES:</span>
                  </div>
                  <pre className="whitespace-pre-wrap font-mono-hud text-[11px] bg-[#07080A]/75 p-2.5 rounded-lg border border-[#8C5E1A]/30 text-[#F5F2EB]">
                    {lyrics}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
