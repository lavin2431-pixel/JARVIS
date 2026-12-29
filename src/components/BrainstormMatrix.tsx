import React, { useState } from 'react';
import { IdeaCard, Persona } from '../types';
import { audioManager } from '../utils/audio';
import {
  Lightbulb,
  Sparkles,
  Rocket,
  Atom,
  RotateCcw,
  Zap,
  Plus,
  Star,
  ArrowRight,
  Send,
  CheckCircle2,
  Trash2,
} from 'lucide-react';

interface BrainstormMatrixProps {
  ideas: IdeaCard[];
  onGenerateIdeas: (topic: string, mode: string) => Promise<void>;
  onAddCustomIdea: (idea: Omit<IdeaCard, 'id' | 'createdAt'>) => void;
  onConvertIdeaToTask: (idea: IdeaCard) => void;
  onSendToChat: (idea: IdeaCard) => void;
  onDeleteIdea: (id: string) => void;
  onToggleStar: (id: string) => void;
  persona: Persona;
  isGenerating?: boolean;
}

export const BrainstormMatrix: React.FC<BrainstormMatrixProps> = ({
  ideas,
  onGenerateIdeas,
  onAddCustomIdea,
  onConvertIdeaToTask,
  onSendToChat,
  onDeleteIdea,
  onToggleStar,
  persona,
  isGenerating = false,
}) => {
  const [topic, setTopic] = useState('');
  const [selectedMode, setSelectedMode] = useState<string>('moonshot');

  const modes = [
    {
      id: 'moonshot',
      label: '10x Moonshot',
      icon: Rocket,
      desc: 'Radical 10x ambition and unconventional paradigms',
    },
    {
      id: 'first_principles',
      label: 'First Principles',
      icon: Atom,
      desc: 'Boil down to fundamental physics and axiomatic truths',
    },
    {
      id: 'scamper',
      label: 'SCAMPER Matrix',
      icon: Zap,
      desc: 'Substitute, combine, adapt, invert, and reverse logic',
    },
    {
      id: 'stark_tech',
      label: 'Stark Tech 2050',
      icon: Sparkles,
      desc: 'Futuristic cyberpunk and high-tech Tony Stark engineering twists',
    },
  ];

  const handleTriggerBrainstorm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || isGenerating) return;
    audioManager.playHudChirp('engage');
    await onGenerateIdeas(topic.trim(), selectedMode);
  };

  return (
    <div className="space-y-4">
      {/* Brainstorming Console Header */}
      <div className="hud-glass-card glass-sheen rounded-2xl p-5 border border-[#FFB000]/30 shadow-[0_16px_40px_rgba(0,0,0,0.6),0_0_18px_rgba(255,176,0,0.2)]">
        <div className="flex items-center space-x-2.5 pb-3.5 border-b border-[#8C5E1A]/40">
          <Lightbulb className="w-5 h-5 text-[#FFB000]" />
          <div>
            <h3 className="hud-heading text-base font-bold text-[#FFD54F] hud-title-glow">
              STARK NEURAL BRAINSTORMING MATRIX
            </h3>
            <p className="text-xs text-[#9CA3AF] font-mono-hud">
              DIVERGENT THINKING &amp; CONCEPT SYNTHESIS • POWERED BY {persona.name}
            </p>
          </div>
        </div>

        {/* Brainstorm Form */}
        <form onSubmit={handleTriggerBrainstorm} className="mt-4 space-y-3">
          <div>
            <label className="block text-xs font-mono-hud text-[#9CA3AF] mb-1.5">
              TARGET OBJECTIVE / INNOVATION CHALLENGE
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Autonomous clean energy micro-grid, futuristic spatial HUD app, viral SaaS concept..."
                className="hud-glass-input flex-1 px-3.5 py-2 rounded-xl text-[#F5F2EB] text-xs font-mono-hud placeholder:text-[#9CA3AF]/60"
              />
              <button
                type="submit"
                disabled={isGenerating || !topic.trim()}
                className="hud-glass-button px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#FFB000] to-[#FFD54F] hover:from-[#FFD54F] hover:to-[#FFB000] text-[#07080A] font-bold text-xs font-mono-hud flex items-center justify-center space-x-2 disabled:opacity-50 shadow-[0_0_18px_rgba(255,176,0,0.4)]"
              >
                <Sparkles className="w-4 h-4" />
                <span>{isGenerating ? 'SYNTHESIZING CONCEPTS...' : 'IGNITE BRAINSTORM'}</span>
              </button>
            </div>
          </div>

          {/* Mode Selector Chips */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
            {modes.map((m) => {
              const Icon = m.icon;
              const isSelected = selectedMode === m.id;
              return (
                <div
                  key={m.id}
                  onClick={() => {
                    setSelectedMode(m.id);
                    audioManager.playHudChirp('click');
                  }}
                  className={`p-3 rounded-xl cursor-pointer transition-all ${
                    isSelected
                      ? 'hud-glass-active border-[#FFD54F] text-[#FFD54F] shadow-[0_0_15px_rgba(255,176,0,0.35)]'
                      : 'hud-glass-subtle border-[#8C5E1A]/40 hover:border-[#FFB000]/50'
                  }`}
                >
                  <div className="flex items-center space-x-1.5 text-xs font-mono-hud font-bold">
                    <Icon
                      className={`w-3.5 h-3.5 ${
                        isSelected ? 'text-[#FFD54F]' : 'text-[#FFB000]'
                      }`}
                    />
                    <span className={isSelected ? 'text-[#FFD54F]' : 'text-[#F5F2EB]'}>
                      {m.label}
                    </span>
                  </div>
                  <p className="text-[10px] text-[#9CA3AF] mt-1 line-clamp-1">
                    {m.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </form>
      </div>

      {/* Ideas Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {ideas.length === 0 ? (
          <div className="sm:col-span-2 lg:col-span-3 hud-glass-card glass-sheen rounded-2xl p-8 text-center border border-[#8C5E1A]/40">
            <Atom className="w-8 h-8 text-[#FFB000]/60 mx-auto mb-2 animate-spin-slow" />
            <p className="text-[#FFD54F] font-mono-hud text-sm">
              NEURAL MATRIX READY FOR SYNTHESIS
            </p>
            <p className="text-xs text-[#9CA3AF] font-mono-hud mt-1">
              Enter a challenge or creative goal above to generate radical concept sparks.
            </p>
          </div>
        ) : (
          ideas.map((idea) => {
            const impactColor = {
              high: 'text-[#FFD54F] border-[#FFD54F]/50 bg-[#FFB000]/15',
              medium: 'text-[#FFB000] border-[#FFB000]/40 bg-[#FFB000]/10',
              low: 'text-[#9CA3AF] border-[#8C5E1A]/50 bg-[#12141A]/70',
            }[idea.impact];

            return (
              <div
                key={idea.id}
                className="hud-glass-card glass-sheen rounded-2xl p-4.5 border border-[#8C5E1A]/40 flex flex-col justify-between hover:border-[#FFD54F]/60 transition-all group shadow-[0_8px_25px_rgba(0,0,0,0.45)]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center space-x-1.5">
                      <span className="text-[9px] px-2 py-0.5 rounded font-mono-hud uppercase border border-[#8C5E1A]/50 text-[#FFB000] bg-[#07080A]/70">
                        {idea.category.replace('_', ' ')}
                      </span>
                      <span
                        className={`text-[9px] px-2 py-0.5 rounded font-mono-hud uppercase border ${impactColor}`}
                      >
                        {idea.impact} IMPACT
                      </span>
                    </div>

                    <button
                      onClick={() => onToggleStar(idea.id)}
                      className="text-[#FFB000] hover:text-[#FFD54F] transition-colors"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          idea.starred ? 'fill-[#FFD54F] text-[#FFD54F]' : 'text-[#8C5E1A]'
                        }`}
                      />
                    </button>
                  </div>

                  <h4 className="font-bold text-sm text-[#F5F2EB] font-mono-hud mt-2.5 leading-snug">
                    {idea.title}
                  </h4>
                  <p className="text-xs text-[#9CA3AF] mt-1.5 leading-relaxed">
                    {idea.description}
                  </p>
                </div>

                {/* Card Action Footers */}
                <div className="flex items-center justify-between pt-3 mt-3 border-t border-[#8C5E1A]/30 text-xs font-mono-hud">
                  <div className="flex items-center space-x-1">
                    <button
                      onClick={() => onConvertIdeaToTask(idea)}
                      className="px-2 py-1 rounded bg-[#12141A]/80 hover:bg-[#FFB000]/20 border border-[#FFB000]/35 text-[11px] text-[#FFD54F] flex items-center space-x-1 transition-colors"
                      title="Convert this concept into an active Task Directive"
                    >
                      <CheckCircle2 className="w-3 h-3 text-[#FFB000]" />
                      <span>TO TASK</span>
                    </button>

                    <button
                      onClick={() => onSendToChat(idea)}
                      className="px-2 py-1 rounded bg-[#12141A]/80 hover:bg-[#FFB000]/15 border border-[#8C5E1A]/40 text-[11px] text-[#FFB000] hover:text-[#FFD54F] flex items-center space-x-1 transition-colors"
                      title="Deep dive in chat thread"
                    >
                      <Send className="w-3 h-3 text-[#FFB000]" />
                      <span>DISCUSS</span>
                    </button>
                  </div>

                  <button
                    onClick={() => onDeleteIdea(idea.id)}
                    className="p-1 text-[#9CA3AF] hover:text-[#FF3B30] transition-colors"
                    title="Dismiss idea"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
