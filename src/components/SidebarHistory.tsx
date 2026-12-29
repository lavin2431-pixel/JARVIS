import React, { useState } from 'react';
import { Conversation, Persona } from '../types';
import { UserProfile } from '../types/auth';
import { audioManager } from '../utils/audio';
import {
  MessageSquare,
  Plus,
  Trash2,
  Search,
  Cpu,
  CheckSquare,
  Lightbulb,
  Bot,
  Shield,
  Grid,
  Code,
  ShieldCheck,
  Lock,
  X,
} from 'lucide-react';

interface SidebarHistoryProps {
  conversations: Conversation[];
  activeConversationId: string;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  onDeleteConversation: (id: string) => void;
  onClearAllHistory: () => void;
  isOpen: boolean;
  onClose: () => void;
  activeTab: 'chat' | 'sandbox' | 'tasks' | 'brainstorm' | 'personas';
  onChangeTab: (tab: 'chat' | 'sandbox' | 'tasks' | 'brainstorm' | 'personas') => void;
  onOpenAppLauncher: () => void;
  personas: Persona[];
  currentUser?: UserProfile | null;
  onOpenCreatorDashboard?: () => void;
  onLockWorkstation?: () => void;
  onOpenMemoryVault?: () => void;
  memoryCount?: number;
}

export const SidebarHistory: React.FC<SidebarHistoryProps> = ({
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  onClearAllHistory,
  isOpen,
  onClose,
  activeTab,
  onChangeTab,
  onOpenAppLauncher,
  personas,
  currentUser,
  onOpenCreatorDashboard,
  onLockWorkstation,
  onOpenMemoryVault,
  memoryCount = 0,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const filtered = conversations.filter((c) =>
    (c.title || '').toLowerCase().includes((searchQuery || '').toLowerCase())
  );

  return (
    <>
      {/* Backdrop */}
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 bg-[#07080A]/75 backdrop-blur-sm z-30 hud-modal-backdrop"
        />
      )}

      {/* Sidebar Panel */}
      <aside
        className={`fixed top-0 bottom-0 left-0 z-40 w-72 sm:w-80 hud-glass-modal [animation:none] border-r border-[#FFB000]/28 flex flex-col transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isOpen
            ? 'translate-x-0 opacity-100 pointer-events-auto visible'
            : '-translate-x-full opacity-0 pointer-events-none invisible'
        }`}
      >
        {/* Top Header */}
        <div className="p-4 border-b border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center space-x-2">
            <Shield className="w-5 h-5 text-[#FFB000]" />
            <h2 className="hud-heading hud-title-glow text-sm font-bold">
              JARVIS Menu
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                onNewConversation();
                audioManager.playHudChirp('click');
              }}
              className="flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold text-xs transition-colors shadow-[0_0_12px_rgba(255,176,0,0.45)] cursor-pointer"
              title="Start a New Conversation"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#FFD54F] cursor-pointer"
              title="Close Menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Subsystem Quick Links */}
        <div className="p-2.5 border-b border-white/10 space-y-1 text-xs">
          {[
            { id: 'sandbox', label: 'Code Sandbox', icon: Code },
            { id: 'chat', label: 'Conversations', icon: MessageSquare },
            { id: 'tasks', label: 'Task List', icon: CheckSquare },
            { id: 'brainstorm', label: 'Idea Board', icon: Lightbulb },
            { id: 'personas', label: 'AI Personas', icon: Bot },
          ].map((tab) => {
            const Icon = tab.icon;
            const isSel = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => {
                  onChangeTab(tab.id as any);
                  onClose();
                  audioManager.playHudChirp('click');
                }}
                className={`w-full flex items-center space-x-2.5 px-3 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                  isSel
                    ? 'hud-glass-active text-[#FFD54F] font-semibold'
                    : 'text-[#F5F2EB] hover:bg-white/5 hover:text-[#FFD54F]'
                }`}
              >
                <Icon className="w-4 h-4 text-[#FFB000]" />
                <span>{tab.label}</span>
              </button>
            );
          })}

          <button
            onClick={() => {
              onOpenAppLauncher();
              onClose();
              audioManager.playHudChirp('engage');
            }}
            className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-lg text-left text-[#FFD54F] hud-glass-subtle hover:border-[#FFD54F]/60 transition-colors cursor-pointer"
          >
            <Grid className="w-4 h-4 text-[#FFB000]" />
            <span>App Launcher</span>
          </button>

          {currentUser?.isAdmin && onOpenCreatorDashboard && (
            <button
              onClick={() => {
                onOpenCreatorDashboard();
                onClose();
                audioManager.playHudChirp('engage');
              }}
              className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-lg text-left bg-gradient-to-r from-[#FFB000]/25 to-[#FFD54F]/20 border border-[#FFD54F] text-[#FFD54F] font-bold transition-all shadow-[0_0_14px_rgba(255,176,0,0.35)] cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-[#FFD54F]" />
              <span>Creator Dashboard</span>
            </button>
          )}
        </div>

        {/* Search Threads */}
        <div className="p-3 border-b border-white/10">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-2.5" />
            <input
              type="text"
              placeholder="Search past chats..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="hud-glass-input w-full pl-8 pr-2.5 py-1.5 rounded-lg text-[#F5F2EB] text-xs focus:outline-none placeholder:text-[#9CA3AF]/60"
            />
          </div>
        </div>

        {/* Conversation List */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          <div className="px-2 py-1 text-[11px] font-medium text-[#9CA3AF]">
            Saved Chats ({conversations.length})
          </div>

          {filtered.length === 0 ? (
            <div className="p-4 text-center text-xs font-mono-hud text-[#9CA3AF]">
              No matching protocol threads found.
            </div>
          ) : (
            filtered.map((conv) => {
              const isSelected = conv.id === activeConversationId;
              const persona = personas.find((p) => p.id === conv.personaId);

              return (
                <div
                  key={conv.id}
                  onClick={() => {
                    onSelectConversation(conv.id);
                    onChangeTab('chat');
                    audioManager.playHudChirp('click');
                  }}
                  className={`p-2.5 rounded-lg border cursor-pointer group transition-all flex items-center justify-between ${
                    isSelected
                      ? 'bg-[#FFB000]/18 border-[#FFD54F] text-[#FFD54F] shadow-[0_0_14px_rgba(255,176,0,0.28)]'
                      : 'border-[#8C5E1A]/30 hover:border-[#FFB000]/50 hover:bg-[#FFB000]/8 text-[#F5F2EB]'
                  }`}
                >
                  <div className="flex items-center space-x-2.5 min-w-0 flex-1">
                    <MessageSquare className="w-4 h-4 shrink-0 text-[#FFB000]" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-mono-hud truncate font-semibold">
                        {conv.title}
                      </p>
                      <p className="text-[10px] text-[#9CA3AF] font-mono-hud truncate">
                        {persona?.name || 'J.A.R.V.I.S.'} • {new Date(conv.updatedAt).toLocaleDateString()}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteConversation(conv.id);
                      audioManager.playHudChirp('click');
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 text-[#9CA3AF] hover:text-[#FF3B30] transition-opacity ml-1 cursor-pointer"
                    title="Purge Protocol"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Bottom Actions */}
        <div className="p-3 border-t border-white/10 hud-glass-subtle flex items-center justify-between text-xs text-[#9CA3AF]">
          <button
            type="button"
            onClick={() => {
              if (onOpenMemoryVault) {
                audioManager.playHudChirp('click');
                onClose();
                onOpenMemoryVault();
              }
            }}
            className="flex items-center space-x-2 text-[#F5F2EB] hover:text-[#FFD54F] transition-colors cursor-pointer tabular-nums"
            title="Open Memory Vault"
          >
            <Cpu className="w-4 h-4 text-[#FFB000]" />
            <span>Memory ({memoryCount})</span>
          </button>

          <div className="flex items-center space-x-2">
            {onLockWorkstation && (
              <button
                onClick={() => {
                  audioManager.playHudChirp('alert');
                  onClose();
                  onLockWorkstation();
                }}
                className="flex items-center space-x-1 px-2.5 py-1 rounded-md hud-glass-subtle border border-[#FFB000]/45 text-[#FFD54F] text-[11px] font-semibold transition-colors cursor-pointer"
                title="Lock Workstation & Open Google Authentication"
              >
                <Lock className="w-3 h-3 text-[#FFB000]" />
                <span>{currentUser?.isAdmin ? 'Lock' : 'Unlock'}</span>
              </button>
            )}

            <button
              onClick={() => {
                if (window.confirm('Delete all saved chat history?')) {
                  onClearAllHistory();
                  audioManager.playHudChirp('alert');
                }
              }}
              className="text-xs text-[#9CA3AF] hover:text-[#FF3B30] transition-colors cursor-pointer"
            >
              Clear All
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
