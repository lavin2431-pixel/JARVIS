import React, { useState, useEffect } from 'react';
import { X, Mail, Send, Trash2, RefreshCw, ShieldCheck, Search, AlertCircle, CheckCircle2 } from 'lucide-react';
import { fetchUserGmailMessages, sendUserGmailMessage, unsendUserGmailMessage, authenticateGmail, getGmailAccessToken, GmailMessageItem } from '../utils/gmailClient';
import { audioManager } from '../utils/audio';

interface StarkGmailModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const StarkGmailModal: React.FC<StarkGmailModalProps> = ({ isOpen, onClose }) => {
  const [messages, setMessages] = useState<GmailMessageItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'inbox' | 'compose'>('inbox');

  // Compose state
  const [toInput, setToInput] = useState('');
  const [subjectInput, setSubjectInput] = useState('');
  const [bodyInput, setBodyInput] = useState('');
  const [sending, setSending] = useState(false);

  const loadMessages = async (q?: string) => {
    setLoading(true);
    setError(null);
    try {
      audioManager.playHudChirp('click');
      const msgs = await fetchUserGmailMessages(q, 30);
      setMessages(msgs);
    } catch (err: any) {
      setError(err?.message || 'Failed to load Gmail messages.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadMessages();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!toInput || !bodyInput) {
      setError('Please specify recipient and body.');
      return;
    }
    setSending(true);
    setError(null);
    setSuccessMsg(null);
    try {
      audioManager.playHudChirp('engage');
      await sendUserGmailMessage(toInput, subjectInput || 'J.A.R.V.I.S. Secure Transmission', bodyInput);
      audioManager.playHudChirp('response');
      setSuccessMsg(`Email successfully dispatched to ${toInput}!`);
      setToInput('');
      setSubjectInput('');
      setBodyInput('');
      setActiveTab('inbox');
      loadMessages();
    } catch (err: any) {
      audioManager.playHudChirp('alert');
      setError(err?.message || 'Failed to send email.');
    } finally {
      setSending(false);
    }
  };

  const handleUnsend = async (msgId: string) => {
    try {
      audioManager.playHudChirp('click');
      const res = await unsendUserGmailMessage(msgId);
      audioManager.playHudChirp('response');
      setSuccessMsg(res.message || 'Email unsent and deleted successfully.');
      loadMessages();
    } catch (err: any) {
      audioManager.playHudChirp('alert');
      setError(err?.message || 'Failed to unsend/delete email.');
    }
  };

  const handleConnect = async () => {
    try {
      audioManager.playHudChirp('engage');
      await authenticateGmail();
      setSuccessMsg('Google Gmail authenticated successfully!');
      loadMessages();
    } catch (err: any) {
      setError(err?.message || 'Authentication failed.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-[#07080A]/85 backdrop-blur-xl animate-in fade-in duration-200">
      <div className="w-full h-[88vh] max-w-4xl hud-glass-modal glass-sheen rounded-3xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4.5 border-b border-[#FFB000]/25 bg-[#12141A]/75">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-xl bg-[#FFB000]/15 border border-[#FFB000]/45 flex items-center justify-center text-[#FFB000] shadow-[0_0_12px_rgba(255,176,0,0.3)]">
              <Mail className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="hud-heading hud-title-glow text-sm sm:text-base font-bold tracking-wider">
                  STARK SECURE GMAIL CONSOLE
                </span>
                <span className="px-2 py-0.5 rounded-md text-[10px] font-mono-hud hud-glass-subtle border border-[#FFB000]/35 text-[#FFD54F]">
                  ENCRYPTED 256-BIT
                </span>
              </div>
              <p className="text-[11px] text-[#9CA3AF] font-mono-hud">
                Manage inbox, dispatch dispatches, and unsend messages instantly without browser tabs.
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={handleConnect}
              className="hud-glass-button px-3.5 py-1.5 rounded-xl text-[#FFD54F] font-mono-hud text-xs font-bold cursor-pointer"
            >
              AUTH GMAIL
            </button>
            <button
              onClick={() => {
                audioManager.playHudChirp('click');
                onClose();
              }}
              className="hud-glass-button p-2 text-[#FFB000] hover:text-[#FFD54F] rounded-xl cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Subheader / Tabs & Search */}
        <div className="px-6 py-3 border-b border-[#8C5E1A]/40 flex flex-wrap items-center justify-between gap-3 bg-[#12141A]/60">
          <div className="flex items-center space-x-2">
            <button
              onClick={() => { setActiveTab('inbox'); loadMessages(); }}
              className={`px-4 py-1.5 rounded-xl font-mono-hud text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'inbox'
                  ? 'bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] shadow-[0_0_16px_rgba(255,176,0,0.4)]'
                  : 'hud-glass-subtle text-[#9CA3AF] hover:text-[#FFD54F]'
              }`}
            >
              INBOX / SENT ({messages.length})
            </button>
            <button
              onClick={() => setActiveTab('compose')}
              className={`px-4 py-1.5 rounded-xl font-mono-hud text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'compose'
                  ? 'bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] shadow-[0_0_16px_rgba(255,176,0,0.4)]'
                  : 'hud-glass-subtle text-[#9CA3AF] hover:text-[#FFD54F]'
              }`}
            >
              COMPOSE TRANSMISSION
            </button>
          </div>

          {activeTab === 'inbox' && (
            <div className="flex items-center space-x-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#FFB000]/75 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  placeholder="Filter messages..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') loadMessages(searchQuery); }}
                  className="hud-glass-input pl-8 pr-3 py-1.5 rounded-xl text-[#F5F2EB] text-xs font-mono-hud w-48 sm:w-64 placeholder:text-[#9CA3AF]/60 focus:outline-none"
                />
              </div>
              <button
                onClick={() => loadMessages(searchQuery)}
                className="hud-glass-button p-2 rounded-xl text-[#FFB000] hover:text-[#FFD54F] cursor-pointer"
                title="Refresh Messages"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          )}
        </div>

        {/* Notifications */}
        {(error || successMsg) && (
          <div className={`px-5 py-2.5 text-xs font-mono-hud flex items-center space-x-2 border-b ${
            error
              ? 'bg-[#FF3B30]/15 border-[#FF3B30]/40 text-[#FF3B30]'
              : 'bg-[#FFB000]/15 border-[#FFB000]/35 text-[#FFD54F]'
          }`}>
            {error ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
            <span className="flex-1">{error || successMsg}</span>
          </div>
        )}

        {/* Content Body */}
        <div className="flex-1 bg-[#07080A] overflow-y-auto p-4 sm:p-6">
          {activeTab === 'compose' ? (
            <form onSubmit={handleSend} className="max-w-2xl mx-auto space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-mono-hud text-[#FFD54F] block">RECIPIENT (Name or Email / Quick Contact e.g. Mom, Grandpa, Grandma, Vivaan):</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Mom, ishamadaan43@gmail.com, Grandpa"
                  value={toInput}
                  onChange={(e) => setToInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg hud-glass-input text-[#F5F2EB] text-xs font-mono-hud focus:outline-none placeholder:text-[#9CA3AF]/50"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-mono-hud text-[#FFD54F] block">SUBJECT:</label>
                <input
                  type="text"
                  placeholder="Transmission Subject..."
                  value={subjectInput}
                  onChange={(e) => setSubjectInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg hud-glass-input text-[#F5F2EB] text-xs font-mono-hud focus:outline-none placeholder:text-[#9CA3AF]/50"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-mono-hud text-[#FFD54F] block">MESSAGE BODY:</label>
                <textarea
                  required
                  rows={6}
                  placeholder="Type your secure transmission here..."
                  value={bodyInput}
                  onChange={(e) => setBodyInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg hud-glass-input text-[#F5F2EB] text-xs font-mono-hud focus:outline-none resize-none placeholder:text-[#9CA3AF]/50"
                />
              </div>

              <div className="flex justify-end space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('inbox')}
                  className="px-4 py-2 rounded-lg border border-[#8C5E1A]/60 text-[#9CA3AF] hover:text-[#FFD54F] hover:border-[#FFD54F]/60 font-mono-hud text-xs transition-colors cursor-pointer"
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  disabled={sending}
                  className="px-6 py-2 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-mono-hud text-xs font-bold flex items-center space-x-2 shadow-[0_0_20px_rgba(255,176,0,0.4)] hover:scale-105 transition-all disabled:opacity-50 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sending ? 'DISPATCHING...' : 'DISPATCH TRANSMISSION'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div>
              {loading ? (
                <div className="flex flex-col items-center justify-center py-20 space-y-4">
                  <div className="w-10 h-10 border-2 border-[#FFB000] border-t-transparent rounded-full animate-spin" />
                  <p className="text-xs font-mono-hud text-[#FFB000]">Accessing secure Gmail channels...</p>
                </div>
              ) : messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 space-y-4 text-center">
                  <Mail className="w-12 h-12 text-[#8C5E1A]" />
                  <p className="text-xs font-mono-hud text-[#9CA3AF]">No emails found or Google authorization required.</p>
                  <button
                    onClick={handleConnect}
                    className="px-4 py-2 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-mono-hud text-xs font-bold shadow-[0_0_16px_rgba(255,176,0,0.35)] cursor-pointer"
                  >
                    CONNECT & AUTHORIZE GMAIL
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {messages.map((msg) => (
                    <div
                      key={msg.id}
                      className="p-4 rounded-xl hud-glass-card flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-1 flex-1 min-w-0">
                        <div className="flex items-center space-x-2">
                          <span className="text-xs font-mono-hud font-bold text-[#FFD54F] truncate">
                            {msg.subject || '(No Subject)'}
                          </span>
                          <span className="text-[10px] font-mono-hud px-2 py-0.5 rounded bg-[#FFB000]/10 text-[#FFB000] border border-[#FFB000]/25">
                            {msg.date || 'Recent'}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono-hud text-[#9CA3AF] truncate">
                          <span className="text-[#F5F2EB] font-bold">From:</span> {msg.from} &nbsp;|&nbsp; <span className="text-[#F5F2EB] font-bold">To:</span> {msg.to}
                        </div>
                        <p className="text-xs font-mono-hud text-[#9CA3AF]/85 line-clamp-2">
                          {msg.snippet}
                        </p>
                      </div>

                      <div className="flex items-center space-x-2 shrink-0 self-end sm:self-center">
                        <button
                          onClick={() => handleUnsend(msg.id)}
                          className="px-3 py-1.5 rounded-lg bg-[#FF3B30]/15 hover:bg-[#FF3B30]/25 border border-[#FF3B30]/40 text-[#FF3B30] font-mono-hud text-xs flex items-center space-x-1.5 transition-colors cursor-pointer"
                          title="Unsend and Permanently Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>UNSEND / DELETE</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[#8C5E1A]/40 bg-[#12141A]/85 flex items-center justify-between text-[11px] font-mono-hud text-[#9CA3AF]">
          <span className="flex items-center space-x-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#FFB000]" />
            <span>STARK SECURE GMAIL INTEGRATION // ZERO TABS NEEDED</span>
          </span>
          <span className="text-[10px] text-[#9CA3AF]/70">
            PRESS ESC OR X TO EXIT
          </span>
        </div>
      </div>
    </div>
  );
};
