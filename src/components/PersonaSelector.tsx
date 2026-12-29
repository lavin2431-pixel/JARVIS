import React, { useState } from 'react';
import { Persona, JarvisSettings } from '../types';
import { DEFAULT_PERSONAS } from '../utils/personas';
import { audioManager } from '../utils/audio';
import {
  Users,
  Plus,
  Sliders,
  Sparkles,
  Bot,
  Zap,
  Edit2,
  Check,
  RotateCcw,
  Volume2,
} from 'lucide-react';

interface PersonaSelectorProps {
  currentPersona: Persona;
  onSelectPersona: (persona: Persona) => void;
  personas: Persona[];
  onSaveCustomPersona: (persona: Persona) => void;
  settings: JarvisSettings;
  onUpdateSettings: (newSettings: Partial<JarvisSettings>) => void;
}

export const PersonaSelector: React.FC<PersonaSelectorProps> = ({
  currentPersona,
  onSelectPersona,
  personas,
  onSaveCustomPersona,
  settings,
  onUpdateSettings,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editingPersona, setEditingPersona] = useState<Persona>(currentPersona);

  const startEdit = (p: Persona) => {
    setEditingPersona({ ...p });
    setIsEditing(true);
    audioManager.playHudChirp('click');
  };

  const startCreate = () => {
    const newP: Persona = {
      id: 'custom-' + Date.now(),
      name: 'CUSTOM PROTOCOL',
      callsign: 'MK-USER',
      subtitle: 'Personalized Neural Assistant',
      voiceName: 'Puck',
      speakerName: 'Assistant',
      stylePrompt: 'Helpful, clean, responsive aesthetic voice',
      defaultPitch: 1.1,
      systemInstruction: 'You are an intelligent, customized AI assistant tuned for productivity and creativity.',
      temperature: 0.7,
      badge: 'CUSTOM MK',
      accentColor: 'amber',
      isCustom: true,
    };
    setEditingPersona(newP);
    setIsEditing(true);
    audioManager.playHudChirp('engage');
  };

  const handleSave = () => {
    onSaveCustomPersona(editingPersona);
    onSelectPersona(editingPersona);
    setIsEditing(false);
    audioManager.playHudChirp('engage');
  };

  return (
    <div className="hud-glass-card rounded-xl p-4 border border-[#FFB000]/30 space-y-4">
      <div className="flex items-center justify-between pb-3 border-b border-[#8C5E1A]/40">
        <div className="flex items-center space-x-2">
          <Bot className="w-5 h-5 text-[#FFB000]" />
          <h3 className="hud-heading text-sm font-bold text-[#FFD54F] hud-title-glow">
            NEURAL PERSONAS &amp; SYNTHESIS
          </h3>
        </div>
        <button
          onClick={startCreate}
          className="flex items-center space-x-1.5 px-2.5 py-1 rounded bg-[#FFB000]/15 hover:bg-[#FFB000]/25 border border-[#FFB000]/40 text-xs text-[#FFD54F] font-mono-hud transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>NEW PROTOCOL</span>
        </button>
      </div>

      {/* Persona Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {personas.map((p) => {
          const isSelected = p.id === currentPersona.id;
          return (
            <div
              key={p.id}
              onClick={() => {
                onSelectPersona(p);
                onUpdateSettings({
                  voicePitch: p.defaultPitch,
                  selectedVoice: p.voiceName,
                });
                audioManager.playHudChirp('click');
              }}
              className={`p-3 rounded-lg border cursor-pointer transition-all relative overflow-hidden group ${
                isSelected
                  ? 'hud-glass-active border-[#FFD54F] shadow-[0_0_15px_rgba(255,176,0,0.3)]'
                  : 'bg-[#07080A]/60 border-[#8C5E1A]/40 hover:border-[#FFB000]/60 hover:bg-[#12141A]/75'
              }`}
            >
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="font-bold text-sm text-[#F5F2EB] font-mono-hud">
                      {p.name}
                    </span>
                    {isSelected && (
                      <span className="w-2 h-2 rounded-full bg-[#FFB000] animate-pulse" />
                    )}
                  </div>
                  <p className="text-[11px] text-[#FFB000] font-mono-hud mt-0.5">
                    {p.callsign}
                  </p>
                </div>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#FFB000]/10 border border-[#FFB000]/35 text-[#FFD54F] font-mono-hud">
                  {p.badge}
                </span>
              </div>

              <p className="text-xs text-[#9CA3AF] mt-2 line-clamp-2 leading-relaxed">
                {p.subtitle}
              </p>

              <div className="flex items-center justify-between mt-3 pt-2 border-t border-[#8C5E1A]/30 text-[10px] text-[#9CA3AF] font-mono-hud">
                <span className="flex items-center space-x-1">
                  <Volume2 className="w-3 h-3 text-[#FFB000]" />
                  <span>
                    {p.voiceName} • {p.defaultPitch.toFixed(2)}x
                  </span>
                </span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    startEdit(p);
                  }}
                  className="opacity-0 group-hover:opacity-100 text-[#FFB000] hover:text-[#FFD54F] transition-opacity p-0.5"
                  title="Configure Persona"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Persona Customizer Modal / Drawer */}
      {isEditing && (
        <div className="p-4 rounded-xl hud-glass border border-[#FFB000]/45 mt-3 space-y-3 animate-in fade-in duration-150">
          <div className="flex items-center justify-between border-b border-[#8C5E1A]/40 pb-2">
            <h4 className="hud-heading text-xs font-bold text-[#FFD54F]">
              EDIT PROTOCOL: {editingPersona.name}
            </h4>
            <button
              onClick={() => setIsEditing(false)}
              className="text-xs text-[#9CA3AF] hover:text-[#FFD54F]"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-[#9CA3AF] mb-1 font-mono-hud">NAME</label>
              <input
                type="text"
                value={editingPersona.name}
                onChange={(e) =>
                  setEditingPersona({ ...editingPersona, name: e.target.value })
                }
                className="w-full px-2.5 py-1.5 rounded bg-[#07080A]/80 border border-[#8C5E1A]/50 text-[#F5F2EB] font-mono-hud focus:outline-none focus:border-[#FFB000]"
              />
            </div>
            <div>
              <label className="block text-[#9CA3AF] mb-1 font-mono-hud">CALLSIGN / BADGE</label>
              <input
                type="text"
                value={editingPersona.badge}
                onChange={(e) =>
                  setEditingPersona({ ...editingPersona, badge: e.target.value })
                }
                className="w-full px-2.5 py-1.5 rounded bg-[#07080A]/80 border border-[#8C5E1A]/50 text-[#F5F2EB] font-mono-hud focus:outline-none focus:border-[#FFB000]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[#9CA3AF] mb-1 font-mono-hud text-xs">
              SUBTITLE / DESCRIPTION
            </label>
            <input
              type="text"
              value={editingPersona.subtitle}
              onChange={(e) =>
                setEditingPersona({ ...editingPersona, subtitle: e.target.value })
              }
              className="w-full px-2.5 py-1.5 rounded bg-[#07080A]/80 border border-[#8C5E1A]/50 text-[#F5F2EB] text-xs font-mono-hud focus:outline-none focus:border-[#FFB000]"
            />
          </div>

          {/* Voice Engine & Pitch Slider */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3 rounded-lg bg-[#07080A]/75 border border-[#8C5E1A]/40">
            <div>
              <label className="block text-[#9CA3AF] mb-1.5 font-mono-hud text-xs">
                VOICE TIMBRE (TTS &amp; LIVE)
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {(['Puck', 'Fenrir', 'Zephyr', 'Charon'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() =>
                      setEditingPersona({ ...editingPersona, voiceName: v })
                    }
                    className={`px-2 py-1.5 rounded text-xs font-mono-hud transition-colors ${
                      editingPersona.voiceName === v
                        ? 'bg-[#FFB000] text-[#07080A] font-bold'
                        : 'bg-[#12141A]/80 border border-[#8C5E1A]/50 text-[#F5F2EB] hover:border-[#FFB000]/60'
                    }`}
                  >
                    {v} {v === 'Puck' ? '(Cute/Aesthetic)' : v === 'Fenrir' ? '(British)' : ''}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-mono-hud mb-1.5">
                <span className="text-[#9CA3AF]">DEFAULT PITCH:</span>
                <span className="text-[#FFD54F] font-bold">
                  {editingPersona.defaultPitch.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min="0.7"
                max="1.35"
                step="0.05"
                value={editingPersona.defaultPitch}
                onChange={(e) =>
                  setEditingPersona({
                    ...editingPersona,
                    defaultPitch: parseFloat(e.target.value),
                  })
                }
                className="w-full accent-[#FFB000] cursor-pointer mt-1"
              />
              <p className="text-[10px] text-[#9CA3AF] mt-1">
                Pitch &gt; 1.1x produces a clean cute aesthetic male tone; &lt; 0.95x produces deep British Jarvis.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-[#9CA3AF] mb-1 font-mono-hud text-xs">
              SYSTEM INSTRUCTION (NEURAL BEHAVIOR)
            </label>
            <textarea
              rows={3}
              value={editingPersona.systemInstruction}
              onChange={(e) =>
                setEditingPersona({
                  ...editingPersona,
                  systemInstruction: e.target.value,
                })
              }
              className="w-full px-2.5 py-1.5 rounded bg-[#07080A]/80 border border-[#8C5E1A]/50 text-[#F5F2EB] text-xs font-mono-hud focus:outline-none focus:border-[#FFB000] leading-relaxed"
            />
          </div>

          <div className="flex justify-end space-x-2 pt-2">
            <button
              onClick={() => setIsEditing(false)}
              className="px-3 py-1.5 rounded bg-transparent hover:bg-[#12141A] border border-[#8C5E1A]/40 text-xs text-[#9CA3AF] hover:text-[#F5F2EB] font-mono-hud"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              className="flex items-center space-x-1.5 px-4 py-1.5 rounded bg-[#FFB000] hover:bg-[#FFD54F] text-xs text-[#07080A] font-bold font-mono-hud"
            >
              <Check className="w-3.5 h-3.5" />
              <span>APPLY TO PROTOCOL</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
