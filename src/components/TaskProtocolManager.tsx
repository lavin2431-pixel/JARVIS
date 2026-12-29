import React, { useState } from 'react';
import { TaskItem, Persona } from '../types';
import { audioManager } from '../utils/audio';
import {
  CheckSquare,
  Square,
  Plus,
  Trash2,
  Cpu,
  Calendar,
  AlertCircle,
  Clock,
  Sparkles,
  MessageSquare,
  Filter,
  CheckCircle2,
  ChevronRight,
} from 'lucide-react';

interface TaskProtocolManagerProps {
  tasks: TaskItem[];
  onAddTask: (task: Omit<TaskItem, 'id' | 'createdAt'>) => void;
  onUpdateTask: (task: TaskItem) => void;
  onDeleteTask: (id: string) => void;
  onDeconstructWithJarvis: (task: TaskItem) => Promise<void>;
  onSendToChat: (task: TaskItem) => void;
  persona: Persona;
  isDeconstructing?: boolean;
}

export const TaskProtocolManager: React.FC<TaskProtocolManagerProps> = ({
  tasks,
  onAddTask,
  onUpdateTask,
  onDeleteTask,
  onDeconstructWithJarvis,
  onSendToChat,
  persona,
  isDeconstructing = false,
}) => {
  const [filter, setFilter] = useState<'all' | 'pending' | 'in_progress' | 'completed'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [isAdding, setIsAdding] = useState(false);

  // New task form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskItem['priority']>('high');
  const [category, setCategory] = useState<TaskItem['category']>('engineering');
  const [dueDate, setDueDate] = useState('');

  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  const progressPercent = tasks.length > 0 ? Math.round((completedCount / tasks.length) * 100) : 0;

  const handleSubmitNew = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    onAddTask({
      title: title.trim(),
      description: description.trim(),
      priority,
      category,
      status: 'pending',
      dueDate: dueDate || undefined,
      steps: [],
    });

    setTitle('');
    setDescription('');
    setDueDate('');
    setIsAdding(false);
    audioManager.playHudChirp('click');
  };

  const toggleTaskStatus = (task: TaskItem) => {
    const nextStatus: TaskItem['status'] =
      task.status === 'completed'
        ? 'pending'
        : task.status === 'pending'
        ? 'in_progress'
        : 'completed';

    onUpdateTask({ ...task, status: nextStatus });
    audioManager.playHudChirp(nextStatus === 'completed' ? 'response' : 'click');
  };

  const toggleSubStep = (task: TaskItem, stepId: string) => {
    const updatedSteps = (task.steps || []).map((s) =>
      s.id === stepId ? { ...s, completed: !s.completed } : s
    );
    onUpdateTask({ ...task, steps: updatedSteps });
    audioManager.playHudChirp('click');
  };

  const filteredTasks = tasks.filter((t) => {
    if (filter !== 'all' && t.status !== filter) return false;
    if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
    return true;
  });

  return (
    <div className="space-y-4">
      {/* Stark HUD Task Status Banner */}
      <div className="hud-glass-card glass-sheen rounded-2xl p-5 border border-[#FFB000]/30 shadow-[0_16px_40px_rgba(0,0,0,0.6),0_0_18px_rgba(255,176,0,0.2)]">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3.5 border-b border-[#8C5E1A]/40">
          <div>
            <div className="flex items-center space-x-2.5">
              <Cpu className="w-5 h-5 text-[#FFB000]" />
              <h3 className="hud-heading text-base font-bold text-[#FFD54F] hud-title-glow">
                STARK TASK DIRECTIVES &amp; PROTOCOLS
              </h3>
            </div>
            <p className="text-xs text-[#9CA3AF] font-mono-hud mt-0.5">
              ACTIVE OPERATIONS OVERVIEW • {persona.name} TASK OPTIMIZER
            </p>
          </div>

          <div className="flex items-center space-x-3 w-full sm:w-auto justify-between sm:justify-end">
            <div className="text-right">
              <div className="text-xs font-mono-hud text-[#9CA3AF]">
                EFFICIENCY: <span className="font-bold text-[#FFD54F]">{progressPercent}%</span>
              </div>
              <div className="text-[10px] text-[#9CA3AF] font-mono-hud">
                {completedCount} / {tasks.length} DIRECTIVES VERIFIED
              </div>
            </div>
            <button
              onClick={() => {
                setIsAdding(!isAdding);
                audioManager.playHudChirp('click');
              }}
              className="hud-glass-button flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold text-xs font-mono-hud shadow-[0_0_15px_rgba(255,176,0,0.4)]"
            >
              <Plus className="w-4 h-4" />
              <span>NEW DIRECTIVE</span>
            </button>
          </div>
        </div>

        {/* Energy Progress Meter */}
        <div className="mt-3 w-full bg-[#07080A]/80 h-2 rounded-full overflow-hidden border border-[#8C5E1A]/50">
          <div
            className="bg-gradient-to-r from-[#8C5E1A] via-[#FFB000] to-[#FFD54F] h-full transition-all duration-500 shadow-[0_0_10px_rgba(255,176,0,0.75)]"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-2 mt-4 pt-3 border-t border-[#8C5E1A]/30 text-xs font-mono-hud">
          <div className="flex items-center space-x-1.5">
            <Filter className="w-3.5 h-3.5 text-[#FFB000]" />
            <span className="text-[#9CA3AF]">STATUS:</span>
            {(['all', 'pending', 'in_progress', 'completed'] as const).map((st) => (
              <button
                key={st}
                onClick={() => setFilter(st)}
                className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                  filter === st
                    ? 'bg-[#FFB000]/20 border border-[#FFB000] text-[#FFD54F]'
                    : 'text-[#9CA3AF] hover:text-[#F5F2EB]'
                }`}
              >
                {st.replace('_', ' ').toUpperCase()}
              </button>
            ))}
          </div>

          <div className="flex items-center space-x-1.5">
            <span className="text-[#9CA3AF]">DOMAIN:</span>
            {(['all', 'engineering', 'creative', 'operations', 'personal'] as const).map((cat) => (
              <button
                key={cat}
                onClick={() => setCategoryFilter(cat)}
                className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                  categoryFilter === cat
                    ? 'bg-[#FFB000]/20 border border-[#FFB000] text-[#FFD54F]'
                    : 'text-[#9CA3AF] hover:text-[#F5F2EB]'
                }`}
              >
                {cat.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Add Directive Form */}
      {isAdding && (
        <form
          onSubmit={handleSubmitNew}
          className="hud-glass-card rounded-xl p-4 border border-[#FFB000]/45 space-y-3 animate-in fade-in duration-150"
        >
          <div className="flex items-center justify-between pb-2 border-b border-[#8C5E1A]/40">
            <h4 className="hud-heading text-xs font-bold text-[#FFD54F]">
              NEW MISSION DIRECTIVE SPECIFICATION
            </h4>
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="text-xs text-[#9CA3AF] hover:text-[#FFD54F]"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-mono-hud text-[#9CA3AF] mb-1">
                DIRECTIVE TITLE
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Design Mark 42 Propulsion Sub-System"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-[#07080A]/80 border border-[#8C5E1A]/50 text-[#F5F2EB] text-xs font-mono-hud focus:outline-none focus:border-[#FFB000]"
              />
            </div>

            <div>
              <label className="block text-xs font-mono-hud text-[#9CA3AF] mb-1">
                TARGET DEADLINE
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-[#07080A]/80 border border-[#8C5E1A]/50 text-[#F5F2EB] text-xs font-mono-hud focus:outline-none focus:border-[#FFB000]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-mono-hud text-[#9CA3AF] mb-1">
              MISSION DESCRIPTION / PARAMETERS
            </label>
            <textarea
              rows={2}
              placeholder="Outline technical requirements, constraints, and success criteria..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg bg-[#07080A]/80 border border-[#8C5E1A]/50 text-[#F5F2EB] text-xs font-mono-hud focus:outline-none focus:border-[#FFB000]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono-hud">
            <div>
              <label className="block text-[#9CA3AF] mb-1">TACTICAL PRIORITY</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as any)}
                className="w-full px-3 py-1.5 rounded bg-[#07080A]/80 border border-[#8C5E1A]/50 text-[#F5F2EB] focus:outline-none focus:border-[#FFB000]"
              >
                <option value="critical">Mark III Vanguard (Critical)</option>
                <option value="high">Mark II High Priority</option>
                <option value="normal">Mark I Standard Protocol</option>
                <option value="low">Sub-Routine (Low)</option>
              </select>
            </div>

            <div>
              <label className="block text-[#9CA3AF] mb-1">OPERATION DOMAIN</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as any)}
                className="w-full px-3 py-1.5 rounded bg-[#07080A]/80 border border-[#8C5E1A]/50 text-[#F5F2EB] focus:outline-none focus:border-[#FFB000]"
              >
                <option value="engineering">Engineering &amp; Code</option>
                <option value="creative">Creative &amp; Design</option>
                <option value="operations">Operations &amp; Strategy</option>
                <option value="personal">Personal / Protocol</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end space-x-2 pt-2">
            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="px-3 py-1.5 rounded bg-transparent border border-[#8C5E1A]/40 text-xs text-[#9CA3AF] hover:text-[#F5F2EB] font-mono-hud"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold text-xs font-mono-hud transition-colors"
            >
              LOG TO STARK MAINFRAME
            </button>
          </div>
        </form>
      )}

      {/* Tasks List */}
      <div className="space-y-2.5">
        {filteredTasks.length === 0 ? (
          <div className="hud-glass rounded-xl p-8 text-center border border-[#8C5E1A]/40">
            <AlertCircle className="w-8 h-8 text-[#FFB000]/50 mx-auto mb-2" />
            <p className="text-[#FFD54F] font-mono-hud text-sm">
              NO DIRECTIVES MATCHING CRITERIA
            </p>
            <p className="text-xs text-[#9CA3AF] font-mono-hud mt-1">
              Initialize a new task directive or adjust active telemetry filters.
            </p>
          </div>
        ) : (
          filteredTasks.map((task) => {
            const isDone = task.status === 'completed';
            const priorityBadge = {
              critical: { label: 'CRITICAL VANGUARD', color: 'border-[#FF3B30]/60 bg-[#FF3B30]/15 text-[#FF3B30]' },
              high: { label: 'HIGH PRIORITY', color: 'border-[#FFD54F]/60 bg-[#FFB000]/15 text-[#FFD54F]' },
              normal: { label: 'STANDARD', color: 'border-[#FFB000]/40 bg-[#FFB000]/10 text-[#FFB000]' },
              low: { label: 'ROUTINE', color: 'border-[#8C5E1A]/50 bg-[#12141A]/70 text-[#9CA3AF]' },
            }[task.priority];

            return (
              <div
                key={task.id}
                className={`hud-glass-card glass-sheen rounded-2xl p-4.5 border transition-all shadow-[0_8px_25px_rgba(0,0,0,0.45)] ${
                  isDone
                    ? 'border-[#8C5E1A]/40 bg-[#12141A]/50 opacity-75'
                    : 'border-[#FFB000]/25 hover:border-[#FFD54F]/60'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start space-x-3">
                    <button
                      onClick={() => toggleTaskStatus(task)}
                      className="mt-1 text-[#FFB000] hover:text-[#FFD54F] transition-colors"
                      title="Toggle Status (Pending -> In Progress -> Complete)"
                    >
                      {isDone ? (
                        <CheckSquare className="w-5 h-5 text-[#FFB000]" />
                      ) : task.status === 'in_progress' ? (
                        <div className="w-5 h-5 rounded border border-[#FFB000] flex items-center justify-center bg-[#12141A]">
                          <span className="w-2.5 h-2.5 rounded-full bg-[#FFD54F] animate-pulse" />
                        </div>
                      ) : (
                        <Square className="w-5 h-5 text-[#8C5E1A]" />
                      )}
                    </button>

                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-bold text-sm font-mono-hud ${
                            isDone ? 'line-through text-[#9CA3AF]' : 'text-[#F5F2EB]'
                          }`}
                        >
                          {task.title}
                        </span>
                        <span className={`text-[9px] px-2 py-0.5 rounded font-mono-hud border ${priorityBadge.color}`}>
                          {priorityBadge.label}
                        </span>
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#07080A]/70 border border-[#8C5E1A]/40 text-[#9CA3AF] font-mono-hud uppercase">
                          {task.category}
                        </span>
                      </div>

                      {task.description && (
                        <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">
                          {task.description}
                        </p>
                      )}

                      {task.dueDate && (
                        <div className="flex items-center space-x-1.5 text-[11px] text-[#9CA3AF] font-mono-hud mt-2">
                          <Calendar className="w-3 h-3 text-[#FFB000]" />
                          <span>TARGET: {task.dueDate}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center space-x-1 shrink-0">
                    {/* Jarvis AI Deconstruct */}
                    <button
                      disabled={isDeconstructing}
                      onClick={() => onDeconstructWithJarvis(task)}
                      className="p-1.5 rounded-lg bg-[#12141A]/80 hover:bg-[#FFB000]/20 border border-[#FFB000]/35 text-[#FFD54F] text-xs font-mono-hud flex items-center space-x-1 transition-colors"
                      title="AI Auto-Deconstruct: Generate strategic breakdown and action steps with J.A.R.V.I.S."
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#FFB000]" />
                      <span className="hidden sm:inline">AI DECONSTRUCT</span>
                    </button>

                    {/* Send to Chat */}
                    <button
                      onClick={() => onSendToChat(task)}
                      className="p-1.5 rounded-lg bg-[#12141A]/80 hover:bg-[#FFB000]/15 border border-[#8C5E1A]/40 text-[#FFB000] hover:text-[#FFD54F] transition-colors"
                      title="Discuss task with AI in chat"
                    >
                      <MessageSquare className="w-4 h-4" />
                    </button>

                    {/* Delete */}
                    <button
                      onClick={() => onDeleteTask(task.id)}
                      className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#FF3B30] transition-colors"
                      title="Delete directive"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Sub-steps / Atomic Milestones if deconstructed */}
                {task.steps && task.steps.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-[#8C5E1A]/30 space-y-1.5 pl-8">
                    <p className="text-[10px] font-mono-hud text-[#FFB000] tracking-wider">
                      J.A.R.V.I.S. EXECUTION MILESTONES:
                    </p>
                    {task.steps.map((st) => (
                      <div
                        key={st.id}
                        onClick={() => toggleSubStep(task, st.id)}
                        className="flex items-center space-x-2 text-xs font-mono-hud cursor-pointer group"
                      >
                        <span
                          className={`w-3.5 h-3.5 rounded-sm border flex items-center justify-center transition-colors ${
                            st.completed
                              ? 'bg-[#FFB000]/30 border-[#FFB000] text-[#FFD54F]'
                              : 'border-[#8C5E1A]/60 group-hover:border-[#FFB000]'
                          }`}
                        >
                          {st.completed && <CheckCircle2 className="w-3 h-3 text-[#FFD54F]" />}
                        </span>
                        <span
                          className={`${
                            st.completed
                              ? 'line-through text-[#9CA3AF]'
                              : 'text-[#F5F2EB] group-hover:text-[#FFD54F]'
                          }`}
                        >
                          {st.text}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
