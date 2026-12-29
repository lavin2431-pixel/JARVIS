import React, { useState } from 'react';
import { Conversation, MemoryCategory, MemoryItem } from '../types';
import { audioManager } from '../utils/audio';
import {
  Brain,
  X,
  Plus,
  Search,
  Trash2,
  Edit3,
  Check,
  Pin,
  Download,
  Power,
  AlertTriangle,
  MessageSquare,
  Mic,
  Cloud,
  CloudOff,
  LogOut,
  ExternalLink,
} from 'lucide-react';

interface MemoryVaultModalProps {
  isOpen: boolean;
  onClose: () => void;
  memories: MemoryItem[];
  conversations: Conversation[];
  memoryEnabled: boolean;
  onToggleMemoryEnabled: (enabled: boolean) => void;
  onAddMemory: (content: string, category: MemoryCategory, importance: 'high' | 'normal') => Promise<void> | void;
  onUpdateMemory: (id: string, updates: { content?: string; category?: MemoryCategory; importance?: 'high' | 'normal' }) => Promise<void> | void;
  onDeleteMemory: (id: string) => Promise<void> | void;
  onClearAllMemories: () => Promise<void> | void;
  onSelectConversation?: (id: string) => void;
  onDeleteConversation?: (id: string) => Promise<void> | void;
  userEmail?: string;
  cloudUserEmail?: string | null;
  cloudSyncError?: string | null;
  onConnectCloudSync?: () => Promise<void> | void;
  onDisconnectCloudSync?: () => Promise<void> | void;
}

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  fact: 'Fact',
  preference: 'Preference',
  project: 'Project',
  contact: 'Contact',
  instruction: 'Instruction',
  conversation: 'Conv. Memory',
};

export const MemoryVaultModal: React.FC<MemoryVaultModalProps> = ({
  isOpen,
  onClose,
  memories,
  conversations,
  memoryEnabled,
  onToggleMemoryEnabled,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onClearAllMemories,
  onSelectConversation,
  onDeleteConversation,
  userEmail,
  cloudUserEmail,
  cloudSyncError,
  onConnectCloudSync,
  onDisconnectCloudSync,
}) => {
  const [activeVaultTab, setActiveVaultTab] = useState<'memories' | 'conversations'>('memories');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | MemoryCategory>('all');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('fact');
  const [newImportance, setNewImportance] = useState<'high' | 'normal'>('normal');
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncingAuth, setIsSyncingAuth] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('fact');
  const [confirmClear, setConfirmClear] = useState(false);

  if (!isOpen) return null;

  const filteredMemories = memories.filter((m) => {
    if (categoryFilter !== 'all' && m.category !== categoryFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        m.content.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const filteredConversations = conversations.filter((conv) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      conv.title.toLowerCase().includes(q) ||
      (conv.summary || '').toLowerCase().includes(q) ||
      (conv.topics || []).some((t) => t.toLowerCase().includes(q)) ||
      (conv.messages || []).some((m) => m.text.toLowerCase().includes(q))
    );
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newContent.trim();
    if (!trimmed || isSaving) return;
    setIsSaving(true);
    try {
      await onAddMemory(trimmed, newCategory, newImportance);
      setNewContent('');
      setNewImportance('normal');
      audioManager.playHudChirp('engage');
    } finally {
      setIsSaving(false);
    }
  };

  const handleStartEdit = (m: MemoryItem) => {
    setEditingId(m.id);
    setEditContent(m.content);
    setEditCategory(m.category);
    audioManager.playHudChirp('click');
  };

  const handleSaveEdit = async (id: string) => {
    if (!editContent.trim()) return;
    await onUpdateMemory(id, { content: editContent.trim(), category: editCategory });
    setEditingId(null);
    audioManager.playHudChirp('response');
  };

  const handleExport = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      operator: userEmail || 'Stark Operator',
      cloudSyncedAccount: cloudUserEmail || null,
      memoryCount: memories.length,
      conversationCount: conversations.length,
      memories,
      conversations: conversations.map((c) => ({
        id: c.id,
        title: c.title,
        channel: c.channel || 'chat',
        summary: c.summary || '',
        topics: c.topics || [],
        messageCount: c.messageCount ?? c.messages.length,
        updatedAt: c.updatedAt,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jarvis-system-memory-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    audioManager.playHudChirp('click');
  };

  const handleCloudAction = async () => {
    if (isSyncingAuth) return;
    setIsSyncingAuth(true);
    try {
      if (cloudUserEmail && onDisconnectCloudSync) {
        await onDisconnectCloudSync();
      } else if (onConnectCloudSync) {
        await onConnectCloudSync();
      }
    } finally {
      setIsSyncingAuth(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#07080A]/85 backdrop-blur-xl animate-in fade-in duration-150">
      <div className="w-full max-w-4xl hud-glass-modal glass-sheen rounded-3xl border border-[#FFB000]/30 overflow-hidden shadow-[0_25px_60px_rgba(7,8,10,0.9),0_0_32px_rgba(255,176,0,0.3)] flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-[#8C5E1A]/40 bg-[#12141A]/60">
          <div className="flex items-center space-x-3">
            <div className="p-2 rounded-xl bg-[#FFB000]/15 border border-[#FFB000]/45 text-[#FFB000]">
              <Brain className="w-5 h-5" />
            </div>
            <div>
              <h2 className="hud-heading text-sm sm:text-base font-bold text-[#FFD54F] hud-title-glow tracking-wider">
                NEURAL MEMORY VAULT
              </h2>
              <p className="text-[11px] text-[#9CA3AF] font-mono-hud tabular-nums">
                {cloudUserEmail || userEmail || 'Stark Operator'} · {memories.length} {memories.length === 1 ? 'Memory' : 'Memories'} · {conversations.length} {conversations.length === 1 ? 'Conversation' : 'Conversations'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(onConnectCloudSync || onDisconnectCloudSync) && (
              <button
                type="button"
                onClick={handleCloudAction}
                disabled={isSyncingAuth}
                className={`px-3 py-1.5 rounded-lg border text-xs font-mono-hud font-semibold flex items-center space-x-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  cloudUserEmail
                    ? 'bg-[#FFB000]/15 border-[#FFB000]/55 text-[#FFD54F] hover:bg-[#FFB000]/25'
                    : 'bg-[#07080A]/60 border-[#8C5E1A]/45 text-[#9CA3AF] hover:text-[#FFD54F] hover:border-[#FFB000]/55'
                }`}
                title={
                  cloudUserEmail
                    ? `Synced to Firestore (${cloudUserEmail}). Click to sign out of cloud sync.`
                    : 'Sign in with Google to sync memories & normal conversations to Firebase Firestore'
                }
              >
                {cloudUserEmail ? (
                  <>
                    <Cloud className="w-3.5 h-3.5 text-[#FFD54F]" />
                    <span>Firestore Synced</span>
                    <LogOut className="w-3 h-3 opacity-70" />
                  </>
                ) : (
                  <>
                    <CloudOff className="w-3.5 h-3.5 text-[#9CA3AF]" />
                    <span>{isSyncingAuth ? 'Connecting...' : 'Sync to Firestore'}</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onToggleMemoryEnabled(!memoryEnabled);
                audioManager.playHudChirp('click');
              }}
              className={`px-3 py-1.5 rounded-lg border text-xs font-mono-hud font-bold flex items-center space-x-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                memoryEnabled
                  ? 'bg-[#FFB000]/15 border-[#FFB000]/55 text-[#FFD54F] hover:bg-[#FFB000]/25'
                  : 'bg-[#FF3B30]/15 border-[#FF3B30]/60 text-[#FF3B30] hover:bg-[#FF3B30]/25'
              }`}
              title="Toggle automatic memory distillation & recall across normal chat and Live Voice"
            >
              <Power className="w-3.5 h-3.5" />
              <span>{memoryEnabled ? 'Auto-Memory Active' : 'Memory Paused'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="hud-glass-button p-2 rounded-lg text-[#FFB000] hover:text-[#FFD54F] cursor-pointer"
              title="Close Memory Vault"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {cloudSyncError && (
          <div className="px-6 py-2 bg-[#FF3B30]/15 border-b border-[#FF3B30]/40 text-xs font-mono-hud text-[#FF3B30] flex items-center justify-between gap-2">
            <span>Cloud Sync Notice: {cloudSyncError}</span>
          </div>
        )}

        {/* Vault Mode Tabs + Add Memory Form */}
        <div className="px-4 sm:px-6 pt-3 pb-3 border-b border-[#8C5E1A]/40 bg-[#07080A]/45 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#07080A]/75 border border-[#8C5E1A]/40 text-xs font-mono-hud">
              <button
                type="button"
                onClick={() => setActiveVaultTab('memories')}
                className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                  activeVaultTab === 'memories'
                    ? 'bg-[#FFB000] text-[#07080A] font-bold'
                    : 'text-[#9CA3AF] hover:text-[#FFD54F]'
                }`}
              >
                <Brain className="w-3.5 h-3.5" />
                <span>Facts &amp; Memories ({memories.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveVaultTab('conversations')}
                className={`px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                  activeVaultTab === 'conversations'
                    ? 'bg-[#FFB000] text-[#07080A] font-bold'
                    : 'text-[#9CA3AF] hover:text-[#FFD54F]'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Normal Conversations ({conversations.length})</span>
              </button>
            </div>

            <div className="relative flex-1 max-w-xs min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[#FFB000]/70 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  activeVaultTab === 'memories'
                    ? 'Search stored memories...'
                    : 'Search normal conversations...'
                }
                className="hud-glass-input w-full pl-9 pr-3 py-1.5 rounded-xl text-xs font-mono-hud text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none"
              />
            </div>
          </div>

          {activeVaultTab === 'memories' && (
            <>
              <form onSubmit={handleCreate} className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder='Add a memory manually (or just chat normally — J.A.R.V.I.S. remembers automatically)...'
                  maxLength={600}
                  className="hud-glass-input flex-1 px-3.5 py-2 rounded-xl text-sm text-[#F5F2EB] placeholder:text-[#9CA3AF]/60 focus:outline-none"
                />
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
                    className="hud-glass-input px-2.5 py-2 rounded-xl text-xs font-mono-hud text-[#F5F2EB] focus:outline-none cursor-pointer"
                  >
                    <option value="fact" className="bg-[#07080A]">Fact</option>
                    <option value="preference" className="bg-[#07080A]">Preference</option>
                    <option value="project" className="bg-[#07080A]">Project</option>
                    <option value="contact" className="bg-[#07080A]">Contact</option>
                    <option value="instruction" className="bg-[#07080A]">Instruction</option>
                    <option value="conversation" className="bg-[#07080A]">Conv. Memory</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => setNewImportance(newImportance === 'high' ? 'normal' : 'high')}
                    className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                      newImportance === 'high'
                        ? 'bg-[#FFB000]/20 border-[#FFD54F] text-[#FFD54F]'
                        : 'bg-[#07080A]/60 border-[#8C5E1A]/45 text-[#9CA3AF] hover:text-[#FFD54F]'
                    }`}
                    title={newImportance === 'high' ? 'Pinned Priority' : 'Pin as High Priority'}
                  >
                    <Pin className="w-4 h-4" />
                  </button>

                  <button
                    type="submit"
                    disabled={!newContent.trim() || isSaving}
                    className="px-4 py-2 rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-40 text-[#07080A] font-bold text-xs font-mono-hud flex items-center space-x-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-[0_0_12px_rgba(255,176,0,0.35)]"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Save Memory</span>
                  </button>
                </div>
              </form>

              <div className="flex flex-wrap items-center gap-1 bg-[#07080A]/60 p-1 rounded-xl border border-[#8C5E1A]/35 text-xs font-mono-hud">
                {(['all', 'fact', 'preference', 'project', 'contact', 'instruction', 'conversation'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      categoryFilter === cat
                        ? 'bg-[#FFB000] text-[#07080A] font-bold'
                        : 'text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#12141A]'
                    }`}
                  >
                    {cat === 'all' ? 'All' : CATEGORY_LABELS[cat]}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Records List */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-2.5">
          {activeVaultTab === 'memories' ? (
            filteredMemories.length === 0 ? (
              <div className="py-14 text-center space-y-3">
                <Brain className="w-9 h-9 text-[#8C5E1A] mx-auto" />
                <div className="text-sm font-medium text-[#F5F2EB]">
                  {memories.length === 0
                    ? 'No persistent memories stored yet'
                    : 'No memories match your current filter'}
                </div>
                <p className="text-xs text-[#9CA3AF] max-w-md mx-auto leading-relaxed">
                  Just chat or talk in Live Voice normally — J.A.R.V.I.S. automatically extracts key facts, preferences, projects, and conversational context in the background.
                </p>
              </div>
            ) : (
              filteredMemories.map((mem) => {
                const isEditing = editingId === mem.id;
                return (
                  <div
                    key={mem.id}
                    className="p-3.5 rounded-xl bg-[#12141A]/70 hover:bg-[#12141A]/90 border border-[#FFB000]/25 hover:border-[#FFB000]/45 transition-colors flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                  >
                    <div className="flex-1 min-w-0 space-y-1.5">
                      {isEditing ? (
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={editContent}
                            onChange={(e) => setEditContent(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveEdit(mem.id);
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            autoFocus
                            className="hud-glass-input flex-1 px-3 py-1.5 rounded-lg text-sm text-[#F5F2EB] focus:outline-none"
                          />
                          <select
                            value={editCategory}
                            onChange={(e) => setEditCategory(e.target.value as MemoryCategory)}
                            className="hud-glass-input px-2 py-1.5 rounded-lg text-xs font-mono-hud text-[#F5F2EB] focus:outline-none"
                          >
                            <option value="fact" className="bg-[#07080A]">Fact</option>
                            <option value="preference" className="bg-[#07080A]">Preference</option>
                            <option value="project" className="bg-[#07080A]">Project</option>
                            <option value="contact" className="bg-[#07080A]">Contact</option>
                            <option value="instruction" className="bg-[#07080A]">Instruction</option>
                            <option value="conversation" className="bg-[#07080A]">Conv. Memory</option>
                          </select>
                        </div>
                      ) : (
                        <p className="text-sm text-[#F5F2EB] leading-relaxed break-words">
                          {mem.content}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-hud text-[#9CA3AF] tabular-nums">
                        <span className="text-[#FFB000] font-semibold">
                          {CATEGORY_LABELS[mem.category] || 'Fact'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {mem.source === 'voice'
                            ? 'Live Voice'
                            : mem.source === 'chat'
                            ? 'Chat Auto-Memory'
                            : mem.source === 'screen'
                            ? 'Screen Vision AI'
                            : mem.source === 'auto'
                            ? 'System Auto-Memory'
                            : 'Manual Entry'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{new Date(mem.updatedAt || mem.createdAt).toLocaleDateString()}</span>
                        {mem.importance === 'high' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#FFD54F] font-semibold">Pinned</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center space-x-1 shrink-0 self-end sm:self-start">
                      {isEditing ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(mem.id)}
                            className="p-1.5 rounded-lg bg-[#FFB000]/20 border border-[#FFB000]/50 text-[#FFD54F] hover:bg-[#FFB000]/30 transition-colors cursor-pointer"
                            title="Save changes"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="p-1.5 rounded-lg bg-[#07080A]/60 border border-[#8C5E1A]/40 text-[#9CA3AF] hover:text-[#F5F2EB] transition-colors cursor-pointer"
                            title="Cancel edit"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateMemory(mem.id, {
                                importance: mem.importance === 'high' ? 'normal' : 'high',
                              });
                              audioManager.playHudChirp('click');
                            }}
                            className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                              mem.importance === 'high'
                                ? 'bg-[#FFB000]/20 border-[#FFD54F]/60 text-[#FFD54F]'
                                : 'border-transparent text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#07080A]/70'
                            }`}
                            title={mem.importance === 'high' ? 'Unpin memory' : 'Pin memory'}
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStartEdit(mem)}
                            className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#FFD54F] hover:bg-[#07080A]/70 transition-colors cursor-pointer"
                            title="Edit memory"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteMemory(mem.id);
                              audioManager.playHudChirp('click');
                            }}
                            className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#FF3B30] hover:bg-[#FF3B30]/15 transition-colors cursor-pointer"
                            title="Delete memory"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )
          ) : filteredConversations.length === 0 ? (
            <div className="py-14 text-center space-y-3">
              <MessageSquare className="w-9 h-9 text-[#8C5E1A] mx-auto" />
              <div className="text-sm font-medium text-[#F5F2EB]">
                No conversation episodes indexed yet
              </div>
              <p className="text-xs text-[#9CA3AF] max-w-md mx-auto leading-relaxed">
                Every normal text chat and Live Voice session is saved and summarized automatically so J.A.R.V.I.S. remembers earlier discussions across sessions.
              </p>
            </div>
          ) : (
            filteredConversations.map((conv) => (
              <div
                key={conv.id}
                className="p-3.5 rounded-xl bg-[#12141A]/70 hover:bg-[#12141A]/90 border border-[#FFB000]/25 hover:border-[#FFB000]/45 transition-colors flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {conv.channel === 'voice' ? (
                      <Mic className="w-3.5 h-3.5 text-[#FFD54F] shrink-0" />
                    ) : (
                      <MessageSquare className="w-3.5 h-3.5 text-[#FFB000] shrink-0" />
                    )}
                    <span className="text-sm font-semibold text-[#F5F2EB] truncate">
                      {conv.title}
                    </span>
                  </div>

                  {conv.summary ? (
                    <p className="text-xs text-[#F5F2EB]/80 leading-relaxed">
                      {conv.summary}
                    </p>
                  ) : conv.messages?.length > 0 ? (
                    <p className="text-xs text-[#9CA3AF] truncate">
                      {conv.messages[conv.messages.length - 1]?.text}
                    </p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-hud text-[#9CA3AF] tabular-nums">
                    <span>{conv.channel === 'voice' ? 'Live Voice' : 'Text Chat'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{conv.messageCount ?? conv.messages.length} msgs</span>
                    <span aria-hidden="true">·</span>
                    <span>{new Date(conv.updatedAt || conv.createdAt).toLocaleString()}</span>
                    {conv.topics && conv.topics.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#FFB000]">
                          {conv.topics.slice(0, 4).join(', ')}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center space-x-1.5 shrink-0 self-end sm:self-start">
                  {onSelectConversation && (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectConversation(conv.id);
                        onClose();
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#FFB000]/15 border border-[#FFB000]/45 text-[#FFD54F] hover:bg-[#FFB000]/25 text-xs font-mono-hud flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Open</span>
                    </button>
                  )}
                  {onDeleteConversation && (
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteConversation(conv.id);
                        audioManager.playHudChirp('click');
                      }}
                      className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#FF3B30] hover:bg-[#FF3B30]/15 transition-colors cursor-pointer"
                      title="Delete conversation from memory"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-[#8C5E1A]/40 bg-[#07080A]/75 flex flex-wrap items-center justify-between gap-3 text-xs font-mono-hud text-[#9CA3AF]">
          <span>
            Automatic system memory synced across Normal Chat, Live Voice &amp; {cloudUserEmail ? 'Firestore Cloud' : 'Server Storage'}
          </span>

          <div className="flex items-center space-x-3">
            {(memories.length > 0 || conversations.length > 0) && (
              <button
                type="button"
                onClick={handleExport}
                className="flex items-center space-x-1 text-[#FFB000] hover:text-[#FFD54F] transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export JSON</span>
              </button>
            )}

            {memories.length > 0 && (
              confirmClear ? (
                <div className="flex items-center space-x-2">
                  <span className="text-[#FF3B30] flex items-center space-x-1">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Clear all memories?</span>
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await onClearAllMemories();
                      setConfirmClear(false);
                      audioManager.playHudChirp('alert');
                    }}
                    className="px-2 py-0.5 rounded bg-[#FF3B30] text-[#F5F2EB] font-bold cursor-pointer"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-2 py-0.5 rounded bg-[#12141A] border border-[#8C5E1A]/50 text-[#F5F2EB] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="text-[#FF3B30]/85 hover:text-[#FF3B30] transition-colors cursor-pointer"
                >
                  Clear Memories
                </button>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
