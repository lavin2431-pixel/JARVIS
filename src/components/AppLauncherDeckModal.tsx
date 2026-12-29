import React, { useState } from 'react';
import { STARK_APPS, StarkApp } from '../utils/apps';
import { audioManager } from '../utils/audio';
import {
  X,
  Search,
  ExternalLink,
  Grid,
  Calculator,
  Activity,
  CheckSquare,
  Lightbulb,
  Radio,
  Sparkles,
  Camera,
  PlaySquare,
  Music,
  Globe,
  MapPin,
  Mail,
  Code2,
  Share2,
  BookOpen,
  MessageCircle,
  Film,
  FileText,
  ChevronRight,
  Brain,
  Tv,
} from 'lucide-react';

interface AppLauncherDeckModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLaunchApp: (app: StarkApp, searchQuery?: string) => void;
}

export const AppLauncherDeckModal: React.FC<AppLauncherDeckModalProps> = ({
  isOpen,
  onClose,
  onLaunchApp,
}) => {
  const [query, setQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState<'all' | 'system' | 'web'>('all');

  if (!isOpen) return null;

  const filtered = STARK_APPS.filter((app) => {
    if (filterCategory !== 'all' && app.category !== filterCategory) return false;
    if (
      query.trim() &&
      !((app.name || '').toLowerCase().includes(query.toLowerCase())) &&
      !((app.description || '').toLowerCase().includes(query.toLowerCase())) &&
      !(app.keywords || []).some((k) => (k || '').toLowerCase().includes(query.toLowerCase()))
    ) {
      return false;
    }
    return true;
  });

  const getIcon = (iconName: string) => {
    switch (iconName) {
      case 'Tv': return <Tv className="w-5 h-5 text-[#FFB000]" />;
      case 'Brain': return <Brain className="w-5 h-5 text-[#FFD54F]" />;
      case 'Calculator': return <Calculator className="w-5 h-5 text-[#FFB000]" />;
      case 'Activity': return <Activity className="w-5 h-5 text-[#FFD54F]" />;
      case 'CheckSquare': return <CheckSquare className="w-5 h-5 text-[#FFB000]" />;
      case 'Lightbulb': return <Lightbulb className="w-5 h-5 text-[#FFD54F]" />;
      case 'Radio': return <Radio className="w-5 h-5 text-[#FFB000]" />;
      case 'Sparkles': return <Sparkles className="w-5 h-5 text-[#FFD54F]" />;
      case 'Camera': return <Camera className="w-5 h-5 text-[#FFB000]" />;
      case 'PlaySquare': return <PlaySquare className="w-5 h-5 text-[#FFD54F]" />;
      case 'Music': return <Music className="w-5 h-5 text-[#FFB000]" />;
      case 'Globe': return <Globe className="w-5 h-5 text-[#FFD54F]" />;
      case 'MapPin': return <MapPin className="w-5 h-5 text-[#FFB000]" />;
      case 'Mail': return <Mail className="w-5 h-5 text-[#FFD54F]" />;
      case 'Code2': return <Code2 className="w-5 h-5 text-[#FFB000]" />;
      case 'Share2': return <Share2 className="w-5 h-5 text-[#FFD54F]" />;
      case 'BookOpen': return <BookOpen className="w-5 h-5 text-[#F5F2EB]" />;
      case 'MessageCircle': return <MessageCircle className="w-5 h-5 text-[#FFB000]" />;
      case 'Film': return <Film className="w-5 h-5 text-[#FFD54F]" />;
      case 'FileText': return <FileText className="w-5 h-5 text-[#FFB000]" />;
      default: return <Grid className="w-5 h-5 text-[#FFB000]" />;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#07080A]/85 backdrop-blur-xl animate-in fade-in duration-200">
      <div className="w-full max-w-3xl hud-glass-modal glass-sheen rounded-3xl border border-[#FFB000]/30 overflow-hidden shadow-[0_25px_60px_rgba(0,0,0,0.85),0_0_30px_rgba(255,176,0,0.3)] flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4.5 border-b border-[#8C5E1A]/40 bg-[#12141A]/60">
          <div className="flex items-center space-x-2.5">
            <Grid className="w-5 h-5 text-[#FFB000]" />
            <div>
              <span className="hud-heading text-sm font-bold text-[#FFD54F] hud-title-glow tracking-wider">
                STARK PROTOCOL APP LAUNCH DECK
              </span>
              <p className="text-[10px] text-[#9CA3AF] font-mono-hud">
                VOICE-ACTIVATED APPLICATION &amp; SUBSYSTEM MATRIX
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="hud-glass-button p-1.5 rounded-lg text-[#FFB000] hover:text-[#FFD54F]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Categories */}
        <div className="p-4 border-b border-[#8C5E1A]/35 flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#FFB000] absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search apps or speak 'Open YouTube', 'Open Calculator'..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="hud-glass-input w-full pl-9 pr-3 py-1.5 rounded-xl text-[#F5F2EB] text-xs font-mono-hud placeholder:text-[#9CA3AF]/60"
            />
          </div>

          <div className="flex space-x-1.5 font-mono-hud text-xs">
            {(['all', 'system', 'web'] as const).map((cat) => (
              <button
                key={cat}
                onClick={() => setFilterCategory(cat)}
                className={`px-3 py-1.5 rounded-xl border transition-all ${
                  filterCategory === cat
                    ? 'hud-glass-active bg-[#FFB000] text-[#07080A] font-bold border-[#FFD54F] shadow-[0_0_12px_rgba(255,176,0,0.4)]'
                    : 'hud-glass-subtle border-[#8C5E1A]/40 text-[#9CA3AF] hover:text-[#FFD54F]'
                }`}
              >
                {cat.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        {/* Apps Grid */}
        <div className="p-4 overflow-y-auto flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map((app) => (
            <div
              key={app.id}
              onClick={() => {
                audioManager.playHudChirp('engage');
                onLaunchApp(app);
                onClose();
              }}
              className="p-3.5 rounded-2xl hud-glass-subtle border border-[#8C5E1A]/40 hover:border-[#FFD54F]/60 hover:bg-[#FFB000]/10 transition-all cursor-pointer group flex flex-col justify-between shadow-[0_4px_16px_rgba(0,0,0,0.35)]"
            >
              <div>
                <div className="flex items-start justify-between">
                  <div className="p-2 rounded-xl bg-[#07080A]/80 border border-[#8C5E1A]/50 group-hover:border-[#FFB000] transition-colors shadow-inner">
                    {getIcon(app.icon)}
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded-md font-mono-hud uppercase border border-[#8C5E1A]/40 text-[#FFB000] hud-glass-subtle">
                    {app.category}
                  </span>
                </div>

                <h4 className="font-bold text-xs text-[#F5F2EB] font-mono-hud mt-3 group-hover:text-[#FFD54F] transition-colors">
                  {app.name}
                </h4>
                <p className="text-[11px] text-[#9CA3AF] mt-1 line-clamp-2 leading-relaxed">
                  {app.description}
                </p>
              </div>

              <div className="mt-3 pt-2 border-t border-[#8C5E1A]/30 flex items-center justify-between text-[10px] font-mono-hud text-[#9CA3AF]">
                <span>Say: "Open {app.keywords[0]}"</span>
                <span className="flex items-center text-[#FFB000] group-hover:text-[#FFD54F] group-hover:translate-x-0.5 transition-transform font-bold">
                  LAUNCH <ChevronRight className="w-3 h-3 ml-0.5" />
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
