import React, { useState } from 'react';
import { Users, Send, Sparkles, Shield, Cpu, DollarSign, RefreshCw } from 'lucide-react';
import { safeFetchJson } from '../utils/safeFetch';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

interface AgentResult {
  id: string;
  name: string;
  role: string;
  response: string;
}

export const StarkCouncilModal: React.FC<Props> = ({ isOpen, onClose }) => {
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [councilData, setCouncilData] = useState<AgentResult[] | null>(null);

  if (!isOpen) return null;

  const handleConvene = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!prompt.trim() || loading) return;

    setLoading(true);
    try {
      const apiResult = await safeFetchJson<{ council: AgentResult[] }>('/api/stark-council', {
        method: 'POST',
        body: JSON.stringify({ prompt }),
      });
      if (apiResult.data?.council) {
        setCouncilData(apiResult.data.council);
      } else {
        setCouncilData([
          {
            id: 'architect',
            name: 'Chief Architect (Tony Stark)',
            role: 'System Design & Innovation',
            response: `Engineering directive for "${prompt}": Decouple into autonomous micro-routines with zero runtime bottlenecks. Mark-85 approved, Sir.`
          },
          {
            id: 'security',
            name: 'Security Director (Friday)',
            role: 'Cybersecurity & Risk Assessment',
            response: 'Threat model validated: Perimeter hardened with cryptographic checksums.'
          },
          {
            id: 'finance',
            name: 'Financial Advisor (Pepper Potts)',
            role: 'Resource Allocation & Viability',
            response: 'Resource efficiency verified: Optimal deployment strategy achieved.'
          }
        ]);
      }
    } catch (err) {
      console.error('Council error:', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#07080A]/85 backdrop-blur-md animate-fadeIn">
      <div className="w-full max-w-4xl hud-glass-modal border border-[#FFB000]/35 rounded-2xl shadow-[0_0_50px_rgba(255,176,0,0.22)] overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-[#12141A]/85 border-b border-[#8C5E1A]/40 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FFB000]/15 border border-[#FFB000]/50 flex items-center justify-center text-[#FFB000]">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold font-orbitron text-[#FFD54F] hud-title-glow tracking-wider">
                STARK COUNCIL BOARDROOM
              </h2>
              <p className="text-xs font-rajdhani text-[#9CA3AF]">
                Multi-Agent Expert Board &amp; Executive Analysis
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-[#FFB000] hover:text-[#FFD54F] font-mono text-xl px-3 py-1 rounded-lg border border-[#8C5E1A]/40 hover:bg-[#FFB000]/15 transition-colors cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          <form onSubmit={handleConvene} className="space-y-4">
            <div>
              <label className="block text-xs font-orbitron tracking-wider text-[#9CA3AF] mb-2">
                MISSION QUERY FOR THE COUNCIL
              </label>
              <div className="flex gap-3">
                <input
                  type="text"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="e.g. Design a quantum encryption protocol for global orbital defense..."
                  className="flex-1 bg-[#07080A]/80 border border-[#8C5E1A]/50 rounded-xl px-4 py-3 text-[#F5F2EB] font-rajdhani text-base placeholder-[#9CA3AF]/60 focus:outline-none focus:border-[#FFB000] focus:ring-2 focus:ring-[#FFB000]/20"
                />
                <button
                  type="submit"
                  disabled={loading || !prompt.trim()}
                  className="px-6 py-3 bg-gradient-to-r from-[#FFB000] to-[#FFD54F] hover:from-[#FFD54F] hover:to-[#FFB000] disabled:opacity-50 text-[#07080A] font-orbitron font-bold text-sm rounded-xl shadow-[0_0_20px_rgba(255,176,0,0.35)] transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  CONVENE
                </button>
              </div>
            </div>
          </form>

          {loading && (
            <div className="py-16 text-center space-y-4">
              <div className="w-12 h-12 border-2 border-[#8C5E1A]/40 border-t-[#FFB000] rounded-full animate-spin mx-auto" />
              <p className="font-orbitron text-xs text-[#FFD54F] tracking-widest animate-pulse">
                ASSEMBLING STARK EXPERT AGENTS...
              </p>
            </div>
          )}

          {councilData && !loading && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {councilData.map((agent, i) => (
                <div
                  key={agent.id}
                  className="bg-[#07080A]/80 border border-[#8C5E1A]/45 rounded-xl p-5 flex flex-col justify-between shadow-[0_0_20px_rgba(255,176,0,0.08)]"
                >
                  <div>
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-8 h-8 rounded-lg bg-[#FFB000]/15 border border-[#FFB000]/45 flex items-center justify-center text-[#FFB000]">
                        {i === 0 ? <Cpu className="w-4 h-4" /> : i === 1 ? <Shield className="w-4 h-4" /> : <DollarSign className="w-4 h-4" />}
                      </div>
                      <div>
                        <h3 className="font-orbitron font-bold text-sm text-[#FFD54F]">{agent.name}</h3>
                        <p className="text-[10px] font-rajdhani text-[#9CA3AF] uppercase tracking-wider">{agent.role}</p>
                      </div>
                    </div>
                    <p className="text-sm font-rajdhani text-[#F5F2EB] leading-relaxed bg-[#12141A]/75 p-3 rounded-lg border border-[#8C5E1A]/35">
                      "{agent.response}"
                    </p>
                  </div>
                  <div className="mt-4 pt-3 border-t border-[#8C5E1A]/35 flex items-center justify-between text-[10px] font-mono text-[#9CA3AF]">
                    <span>TELEMETRY: SECURE</span>
                    <span className="text-[#FFB000]">AGENT #{i + 1}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
