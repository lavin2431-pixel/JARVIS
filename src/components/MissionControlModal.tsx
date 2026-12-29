import React, { useState } from 'react';
import { Target, Play, CheckCircle2, Sparkles, RefreshCw, Layers } from 'lucide-react';
import { safeFetchJson } from '../utils/safeFetch';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onAddTask: (taskText: string) => void;
}

interface MissionData {
  title: string;
  summary: string;
  steps: string[];
  tasks: string[];
}

export const MissionControlModal: React.FC<Props> = ({ isOpen, onClose, onAddTask }) => {
  const [goal, setGoal] = useState('Develop and deploy autonomous Stark security drone network');
  const [loading, setLoading] = useState(false);
  const [mission, setMission] = useState<MissionData | null>(null);
  const [executed, setExecuted] = useState(false);

  if (!isOpen) return null;

  const handleRunMission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goal.trim() || loading) return;

    setLoading(true);
    setExecuted(false);
    try {
      const apiResult = await safeFetchJson<MissionData>('/api/mission-control', {
        method: 'POST',
        body: JSON.stringify({ goal }),
      });
      if (apiResult.data) {
        setMission(apiResult.data);
      } else {
        setMission({
          title: goal,
          summary: `Tactical directive blueprint compiled for: ${goal}`,
          steps: [
            'Initialize telemetry sensors and calibrate frequency',
            'Synthesize security perimeter and operational logic',
            'Simulate edge routines in Stark virtual sandbox',
            'Deploy production package with zero-latency failover'
          ],
          tasks: [
            `Review technical specs for ${goal}`,
            'Run diagnostic stress test',
            'Authorize final deployment'
          ]
        });
      }
    } catch (err) {
      console.error('Mission error:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleDeployTasks = () => {
    if (mission && mission.tasks) {
      mission.tasks.forEach((t) => onAddTask(t));
      setExecuted(true);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#07080A]/85 backdrop-blur-md animate-fadeIn">
      <div className="w-full max-w-3xl hud-glass-modal rounded-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-[#12141A]/85 border-b border-[#FFB000]/25 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FFB000]/15 border border-[#FFB000]/45 flex items-center justify-center text-[#FFB000]">
              <Target className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold font-orbitron hud-title-glow tracking-wider">
                STARK MISSION CONTROL (RPA AGENT)
              </h2>
              <p className="text-xs font-rajdhani text-[#9CA3AF]">
                Autonomous Workflow Deconstruction & Protocol Automation
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-[#FFB000] hover:text-[#FFD54F] font-mono text-xl px-3 py-1 rounded-lg border border-[#FFB000]/30 hover:bg-[#FFB000]/10 transition-colors cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 bg-[#07080A]">
          <form onSubmit={handleRunMission} className="space-y-4">
            <div>
              <label className="block text-xs font-orbitron tracking-wider text-[#FFD54F] mb-2">
                ENTER MISSION GOAL OR OBJECTIVE
              </label>
              <div className="flex gap-3">
                <input
                  type="text"
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  placeholder="e.g. Prepare quarterly AI research report and deploy security protocols..."
                  className="flex-1 hud-glass-input rounded-xl px-4 py-3 text-[#F5F2EB] font-rajdhani text-base focus:outline-none placeholder:text-[#9CA3AF]/50"
                />
                <button
                  type="submit"
                  disabled={loading || !goal.trim()}
                  className="px-6 py-3 bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-50 text-[#07080A] font-orbitron font-bold text-sm rounded-xl shadow-[0_0_20px_rgba(255,176,0,0.35)] transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                  INITIALIZE
                </button>
              </div>
            </div>
          </form>

          {loading && (
            <div className="py-12 text-center space-y-4">
              <div className="w-12 h-12 border-2 border-[#8C5E1A]/40 border-t-[#FFB000] rounded-full animate-spin mx-auto" />
              <p className="font-orbitron text-xs text-[#FFD54F] tracking-widest animate-pulse">
                DECONSTRUCTING MISSION GOALS & WORKFLOWS...
              </p>
            </div>
          )}

          {mission && !loading && (
            <div className="space-y-6 animate-fadeIn">
              <div className="hud-glass-card rounded-xl p-5 space-y-3">
                <div className="flex items-center gap-2 text-[#FFB000] font-orbitron font-bold text-sm">
                  <Sparkles className="w-4 h-4" />
                  <span>MISSION DECONSTRUCTION: {mission.title}</span>
                </div>
                <p className="text-sm font-rajdhani text-[#F5F2EB]/90 leading-relaxed">
                  {mission.summary}
                </p>
              </div>

              <div className="space-y-3">
                <h3 className="text-xs font-orbitron tracking-wider text-[#FFD54F]">SEQUENTIAL EXECUTION PIPELINE</h3>
                <div className="space-y-2">
                  {mission.steps.map((step, i) => (
                    <div key={i} className="flex items-center gap-3 hud-glass-subtle rounded-xl p-3">
                      <div className="w-6 h-6 rounded-full bg-[#FFB000]/15 border border-[#FFB000]/45 flex items-center justify-center text-xs font-mono text-[#FFD54F]">
                        {i + 1}
                      </div>
                      <span className="text-sm font-rajdhani text-[#F5F2EB]">{step}</span>
                    </div>
                  ))}
                </div>
              </div>

              {mission.tasks && mission.tasks.length > 0 && (
                <div className="space-y-3 pt-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-orbitron tracking-wider text-[#FFD54F]">AUTOMATED PROTOCOL TASKS</h3>
                    <button
                      onClick={handleDeployTasks}
                      disabled={executed}
                      className="px-4 py-2 bg-[#FFB000]/20 hover:bg-[#FFB000]/30 border border-[#FFB000]/50 text-[#FFD54F] font-orbitron text-xs rounded-lg transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {executed ? <CheckCircle2 className="w-4 h-4 text-[#FFD54F]" /> : <Layers className="w-4 h-4" />}
                      {executed ? 'DEPLOYED TO TASK MANAGER' : 'DEPLOY TASKS TO MANAGER'}
                    </button>
                  </div>
                  <div className="space-y-2">
                    {mission.tasks.map((t, i) => (
                      <div key={i} className="bg-[#12141A]/75 border border-[#8C5E1A]/40 rounded-lg p-3 text-xs font-rajdhani text-[#F5F2EB] flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#FFB000] flex-shrink-0" />
                        <span>{t}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
