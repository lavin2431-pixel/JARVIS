import React, { useState, useEffect, useRef } from 'react';
import {
  MessageSquare,
  Send,
  Phone,
  Search,
  Check,
  CheckCheck,
  Clock,
  Sparkles,
  Volume2,
  VolumeX,
  ExternalLink,
  Plus,
  X,
  Radio,
  User,
  RefreshCw,
  Bell,
  ArrowUpRight,
} from 'lucide-react';
import { audioManager } from '../utils/audio';
import { safeFetchJson } from '../utils/safeFetch';

export interface WhatsAppMessage {
  id: string;
  sender: 'user' | 'contact';
  senderName: string;
  recipient: string;
  phone: string;
  text: string;
  timestamp: number;
  status: 'sent' | 'delivered' | 'read';
  unread: boolean;
}

export interface WhatsAppContact {
  id: string;
  name: string;
  phone: string;
  avatar: string;
  status: 'online' | 'offline' | 'busy';
  lastSeen?: string;
}

interface WhatsAppModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialRecipient?: string;
  initialMessage?: string;
  onSpeakText?: (text: string) => void;
}

export const WhatsAppModal: React.FC<WhatsAppModalProps> = ({
  isOpen,
  onClose,
  initialRecipient,
  initialMessage,
  onSpeakText,
}) => {
  const [contacts, setContacts] = useState<WhatsAppContact[]>([]);
  const [messages, setMessages] = useState<WhatsAppMessage[]>([]);
  const [selectedContact, setSelectedContact] = useState<WhatsAppContact | null>(null);
  const [inputText, setInputText] = useState<string>(initialMessage || '');
  const [searchFilter, setSearchFilter] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isSending, setIsSending] = useState<boolean>(false);
  const [isReadingAloud, setIsReadingAloud] = useState<boolean>(false);
  const [lastDispatchedUrl, setLastDispatchedUrl] = useState<string | null>(null);
  const [showAddContact, setShowAddContact] = useState<boolean>(false);
  const [newContactName, setNewContactName] = useState<string>('');
  const [newContactPhone, setNewContactPhone] = useState<string>('');
  const [dispatchNotice, setDispatchNotice] = useState<string | null>(null);
  const [showApiSettings, setShowApiSettings] = useState<boolean>(false);
  const [cloudToken, setCloudToken] = useState<string>(() => localStorage.getItem('jarvis_wa_cloud_token') || '');
  const [phoneId, setPhoneId] = useState<string>(() => localStorage.getItem('jarvis_wa_phone_id') || '');

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContactName.trim() || !newContactPhone.trim()) return;
    try {
      const res = await safeFetchJson<{ success: boolean; contact: WhatsAppContact }>('/api/whatsapp/add-contact', {
        method: 'POST',
        body: JSON.stringify({ name: newContactName.trim(), phone: newContactPhone.trim() }),
      });
      if (res.ok && res.data?.contact) {
        setContacts((prev) => [...prev, res.data!.contact]);
        setSelectedContact(res.data!.contact);
        setNewContactName('');
        setNewContactPhone('');
        setShowAddContact(false);
        audioManager.playHudChirp('startup');
      }
    } catch (_) {}
  };

  const fetchMessagesAndContacts = async () => {
    setIsLoading(true);
    try {
      const res = await safeFetchJson<{
        contacts: WhatsAppContact[];
        messages: WhatsAppMessage[];
        unreadCount: number;
        summary: string;
      }>('/api/whatsapp/messages');

      if (res.ok && res.data) {
        setContacts(res.data.contacts || []);
        setMessages(res.data.messages || []);

        if (!selectedContact && res.data.contacts?.length > 0) {
          if (initialRecipient) {
            const matched = res.data.contacts.find((c) =>
              c.name.toLowerCase().includes(initialRecipient.toLowerCase())
            );
            setSelectedContact(matched || res.data.contacts[0]);
          } else {
            setSelectedContact(res.data.contacts[0]);
          }
        }
      }
    } catch (err) {
      console.warn('Failed to fetch WhatsApp telemetry:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchMessagesAndContacts();
      audioManager.playHudChirp('engage');
    }
  }, [isOpen]);

  useEffect(() => {
    if (initialRecipient && contacts.length > 0) {
      const matched = contacts.find((c) =>
        c.name.toLowerCase().includes(initialRecipient.toLowerCase())
      );
      if (matched) setSelectedContact(matched);
    }
  }, [initialRecipient, contacts]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, selectedContact]);

  if (!isOpen) return null;

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!inputText.trim() || !selectedContact || isSending) return;

    const textToSend = inputText.trim();
    setIsSending(true);
    audioManager.playHudChirp('engage');

    try {
      const res = await safeFetchJson<{
        success: boolean;
        message: WhatsAppMessage;
        dispatchUrl: string;
        waMeUrl: string;
        confirmation: string;
        apiDelivered?: boolean;
      }>('/api/whatsapp/send', {
        method: 'POST',
        body: JSON.stringify({
          recipient: selectedContact.name,
          phone: selectedContact.phone,
          message: textToSend,
          cloudToken,
          phoneNumberId: phoneId,
        }),
      });

      if (res.ok && res.data?.message) {
        setMessages((prev) => [res.data!.message, ...prev]);
        setInputText('');
        setLastDispatchedUrl(res.data.dispatchUrl);
        audioManager.playHudChirp('startup');

        if (res.data.apiDelivered) {
          setDispatchNotice('⚡ Message 100% automatically transmitted via Meta WhatsApp Cloud API (0 keypresses required)!');
        } else {
          try {
            navigator.clipboard.writeText(textToSend);
            setDispatchNotice('WhatsApp Desktop draft opened & text copied to clipboard! Press Enter in WhatsApp, or connect your Meta Cloud API Token in Settings above for 100% automatic hands-free sending.');
          } catch (_) {}

          try {
            if (res.data.dispatchUrl) {
              window.location.href = res.data.dispatchUrl;
            }
          } catch (_) {}
        }
      }
    } catch (err) {
      console.error('Error sending WhatsApp message:', err);
      audioManager.playHudChirp('alert');
    } finally {
      setIsSending(false);
    }
  };

  const handleReadAloudUnread = async () => {
    audioManager.playHudChirp('click');
    setIsReadingAloud(true);

    try {
      const unreadList = messages.filter((m) => m.unread);
      let textToRead = '';
      if (unreadList.length === 0) {
        textToRead = `You have no unread WhatsApp messages, Sir. All channels are up to date.`;
      } else {
        const items = unreadList
          .map((m) => `From ${m.senderName}: "${m.text}"`)
          .join('. Next message: ');
        textToRead = `You have ${unreadList.length} unread WhatsApp messages, Sir. ${items}.`;
      }

      if (onSpeakText) {
        onSpeakText(textToRead);
      } else {
        // Fallback Web Speech
        if ('speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(textToRead);
          utterance.rate = 1.05;
          window.speechSynthesis.speak(utterance);
        }
      }

      // Mark all as read
      await safeFetchJson('/api/whatsapp/mark-read', { method: 'POST' });
      setMessages((prev) => prev.map((m) => ({ ...m, unread: false })));
    } finally {
      setTimeout(() => setIsReadingAloud(false), 2000);
    }
  };

  const handleSimulateIncoming = async () => {
    audioManager.playHudChirp('engage');
    try {
      const res = await safeFetchJson<{ success: boolean; message: WhatsAppMessage }>(
        '/api/whatsapp/simulate-incoming',
        {
          method: 'POST',
          body: JSON.stringify({
            senderName: selectedContact?.name || 'Pepper Potts',
            text: 'Tony, telemetry update: all orbital defense parameters nominal.',
          }),
        }
      );
      if (res.ok && res.data?.message) {
        setMessages((prev) => [res.data!.message, ...prev]);
        audioManager.playHudChirp('response');
      }
    } catch (_) {}
  };

  const filteredContacts = contacts.filter((c) =>
    c.name.toLowerCase().includes(searchFilter.toLowerCase()) ||
    c.phone.includes(searchFilter)
  );

  const activeMessages = messages.filter(
    (m) =>
      selectedContact &&
      (m.senderName === selectedContact.name ||
        m.recipient === selectedContact.name ||
        m.phone === selectedContact.phone)
  ).sort((a, b) => a.timestamp - b.timestamp);

  const totalUnread = messages.filter((m) => m.unread).length;

  return (
    <div className="fixed inset-0 z-50 bg-[#07080A]/85 flex items-center justify-center p-3 sm:p-5 backdrop-blur-md animate-in fade-in">
      <div className="w-full max-w-5xl h-[88vh] hud-glass-modal rounded-2xl flex flex-col overflow-hidden font-sans">
        {/* Header HUD Bar */}
        <div className="px-5 py-3.5 bg-[#12141A]/85 border-b border-[#FFB000]/25 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-[#FFB000]/15 border border-[#FFB000]/45 flex items-center justify-center shadow-[0_0_15px_rgba(255,176,0,0.3)]">
              <MessageSquare className="w-5 h-5 text-[#FFB000]" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-base font-bold hud-title-glow tracking-wider font-mono">
                  STARK WHATSAPP PROTOCOL
                </h2>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#FFB000]/15 border border-[#FFB000]/40 text-[#FFD54F] font-mono font-bold">
                  DIRECT CONDUIT
                </span>
                {totalUnread > 0 && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#FF3B30]/20 border border-[#FF3B30] text-[#FF3B30] font-mono font-bold animate-pulse">
                    {totalUnread} UNREAD
                  </span>
                )}
              </div>
              <p className="text-xs text-[#9CA3AF] font-mono">
                Real-Time Encrypted Message Dispatch &amp; Voice Synthesis
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            {/* Read Messages Aloud */}
            <button
              type="button"
              onClick={handleReadAloudUnread}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono font-bold transition-all cursor-pointer ${
                isReadingAloud
                  ? 'bg-[#FFB000] text-[#07080A] border-[#FFD54F] shadow-[0_0_15px_rgba(255,176,0,0.5)]'
                  : 'hud-glass-button text-[#FFD54F]'
              }`}
              title="Voice synthesize unread messages"
            >
              <Volume2 className={`w-4 h-4 ${isReadingAloud ? 'text-[#07080A]' : 'text-[#FFB000]'}`} />
              <span>READ MESSAGES</span>
            </button>

            {/* Simulate Incoming Message Test */}
            <button
              type="button"
              onClick={handleSimulateIncoming}
              className="hidden sm:flex items-center space-x-1 px-3 py-1.5 rounded-lg hud-glass-subtle hover:border-[#FFD54F]/60 text-[#F5F2EB] hover:text-[#FFD54F] text-xs font-mono transition-colors cursor-pointer"
              title="Simulate incoming transmission from contact"
            >
              <Bell className="w-3.5 h-3.5 text-[#FFB000]" />
              <span>+ SIMULATE INCOMING</span>
            </button>

            {/* Cloud API Auto-Send Toggle */}
            <button
              type="button"
              onClick={() => setShowApiSettings(!showApiSettings)}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono font-bold transition-all cursor-pointer ${
                cloudToken && phoneId
                  ? 'bg-[#FFB000]/25 border-[#FFD54F] text-[#FFD54F]'
                  : 'hud-glass-subtle border-[#8C5E1A]/45 text-[#9CA3AF] hover:text-[#FFD54F]'
              }`}
              title="Configure Meta WhatsApp Cloud API for 100% automatic hands-free sending"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#FFB000]" />
              <span>{cloudToken && phoneId ? '⚡ CLOUD API ACTIVE' : '⚙️ AUTO-SEND SETUP'}</span>
            </button>

            <button
              type="button"
              onClick={fetchMessagesAndContacts}
              className="p-2 rounded-lg hud-glass-button text-[#FFB000] hover:text-[#FFD54F] transition-colors cursor-pointer"
              title="Sync Transmissions"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg hud-glass-subtle border-[#8C5E1A]/45 text-[#9CA3AF] hover:text-[#FF3B30] hover:border-[#FF3B30]/50 transition-colors cursor-pointer"
              title="Close WhatsApp Console"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Meta WhatsApp Cloud API Settings Drawer */}
        {showApiSettings && (
          <div className="p-4 bg-[#12141A]/90 border-b border-[#FFB000]/25 font-mono text-xs space-y-3 animate-in slide-in-from-top">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Sparkles className="w-4 h-4 text-[#FFB000]" />
                <h3 className="font-bold text-[#FFD54F] text-sm">META WHATSAPP CLOUD API (ZERO KEYPRESS AUTO-SEND)</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowApiSettings(false)}
                className="text-[#9CA3AF] hover:text-[#FFD54F] font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
            <p className="text-[#9CA3AF] text-[11px] leading-relaxed">
              Connect your free Meta WhatsApp Developer Cloud API token to send messages 100% automatically directly to real WhatsApp mobile phones over the cellular network without opening desktop popups or pressing Enter!
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] text-[#FFD54F] font-bold block mb-1">
                  WHATSAPP CLOUD ACCESS TOKEN:
                </label>
                <input
                  type="password"
                  placeholder="EAAG..."
                  value={cloudToken}
                  onChange={(e) => setCloudToken(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg hud-glass-input text-[#F5F2EB] text-xs focus:outline-none placeholder:text-[#9CA3AF]/50"
                />
              </div>
              <div>
                <label className="text-[10px] text-[#FFD54F] font-bold block mb-1">
                  PHONE NUMBER ID:
                </label>
                <input
                  type="text"
                  placeholder="100654321..."
                  value={phoneId}
                  onChange={(e) => setPhoneId(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg hud-glass-input text-[#F5F2EB] text-xs focus:outline-none placeholder:text-[#9CA3AF]/50"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="text-[10px] text-[#9CA3AF]">
                Get free credentials at <a href="https://developers.facebook.com" target="_blank" rel="noreferrer" className="underline text-[#FFD54F]">developers.facebook.com</a>
              </span>
              <button
                type="button"
                onClick={() => {
                  localStorage.setItem('jarvis_wa_cloud_token', cloudToken.trim());
                  localStorage.setItem('jarvis_wa_phone_id', phoneId.trim());
                  setShowApiSettings(false);
                  setDispatchNotice('⚡ Meta WhatsApp Cloud API credentials saved successfully! Messages will send 100% automatically hands-free.');
                  audioManager.playHudChirp('startup');
                }}
                className="px-4 py-1.5 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] font-bold text-xs transition-colors cursor-pointer"
              >
                SAVE CLOUD API CREDENTIALS
              </button>
            </div>
          </div>
        )}

        {/* Main Workspace: Left Sidebar Contacts + Right Active Chat */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left Contacts Sidebar */}
          <div className="w-72 sm:w-80 border-r border-[#8C5E1A]/40 bg-[#07080A] flex flex-col shrink-0">
            {/* Search Bar */}
            <div className="p-3 border-b border-[#8C5E1A]/30">
              <div className="relative">
                <Search className="w-4 h-4 text-[#FFB000]/70 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search contacts or numbers..."
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 rounded-xl hud-glass-input text-[#F5F2EB] text-xs font-mono focus:outline-none placeholder:text-[#9CA3AF]/50"
                />
              </div>
            </div>

            {/* Contacts Header & Add Contact Button */}
            <div className="p-3 border-b border-[#8C5E1A]/30 flex items-center justify-between">
              <span className="text-[10px] font-mono text-[#9CA3AF] tracking-wider">
                REAL CONTACTS ({contacts.length})
              </span>
              <button
                type="button"
                onClick={() => setShowAddContact(!showAddContact)}
                className="flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-[#FFB000]/15 hover:bg-[#FFB000]/25 border border-[#FFB000]/45 text-[#FFD54F] text-[11px] font-mono font-bold transition-all cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>ADD CONTACT</span>
              </button>
            </div>

            {showAddContact && (
              <form onSubmit={handleAddContact} className="p-3 bg-[#12141A]/75 border-b border-[#8C5E1A]/35 space-y-2">
                <input
                  type="text"
                  placeholder="Contact Name (e.g. Mom)"
                  value={newContactName}
                  onChange={(e) => setNewContactName(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg hud-glass-input text-[#F5F2EB] text-xs font-mono focus:outline-none placeholder:text-[#9CA3AF]/50"
                />
                <input
                  type="text"
                  placeholder="Phone Number (e.g. +1234567890)"
                  value={newContactPhone}
                  onChange={(e) => setNewContactPhone(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg hud-glass-input text-[#F5F2EB] text-xs font-mono focus:outline-none placeholder:text-[#9CA3AF]/50"
                />
                <div className="flex justify-end space-x-2">
                  <button
                    type="submit"
                    className="px-3 py-1 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] text-[#07080A] text-xs font-mono font-bold cursor-pointer"
                  >
                    Save Contact
                  </button>
                </div>
              </form>
            )}

            {/* Contacts Feed */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {filteredContacts.length === 0 ? (
                <div className="p-6 text-center text-[#9CA3AF] font-mono text-xs space-y-2">
                  <User className="w-8 h-8 mx-auto text-[#8C5E1A]" />
                  <p>No real WhatsApp contacts added yet.</p>
                  <p className="text-[10px] text-[#9CA3AF]/70">Click 'ADD CONTACT' above to link your real friends and family.</p>
                </div>
              ) : (
                filteredContacts.map((contact) => {
                const isSelected = selectedContact?.id === contact.id;
                const contactUnread = messages.filter(
                  (m) => m.senderName === contact.name && m.unread
                ).length;
                const lastMsg = messages.find(
                  (m) => m.senderName === contact.name || m.recipient === contact.name
                );

                return (
                  <div
                    key={contact.id}
                    onClick={() => {
                      setSelectedContact(contact);
                      audioManager.playHudChirp('click');
                    }}
                    className={`p-2.5 rounded-xl border cursor-pointer transition-all flex items-center justify-between ${
                      isSelected
                        ? 'hud-glass-active text-[#F5F2EB]'
                        : 'border-[#8C5E1A]/25 hover:border-[#FFB000]/45 hover:bg-[#12141A]/60 text-[#F5F2EB]'
                    }`}
                  >
                    <div className="flex items-center space-x-3 min-w-0 flex-1">
                      <div className="relative shrink-0">
                        <img
                          src={contact.avatar}
                          alt={contact.name}
                          className="w-10 h-10 rounded-full border border-[#FFB000]/40 bg-[#07080A]"
                        />
                        <span
                          className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border border-[#07080A] ${
                            contact.status === 'online'
                              ? 'bg-[#FFB000]'
                              : contact.status === 'busy'
                              ? 'bg-[#FFD54F]'
                              : 'bg-[#8C5E1A]'
                          }`}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold text-[#F5F2EB] truncate font-mono">
                            {contact.name}
                          </h4>
                        </div>
                        <p className="text-[11px] text-[#9CA3AF] truncate mt-0.5">
                          {lastMsg ? lastMsg.text : contact.phone}
                        </p>
                      </div>
                    </div>

                    {contactUnread > 0 && (
                      <span className="ml-2 px-1.5 py-0.5 rounded-full bg-[#FF3B30] text-[#F5F2EB] text-[10px] font-bold font-mono">
                        {contactUnread}
                      </span>
                    )}
                  </div>
                );
              })
            )}
            </div>
          </div>

          {/* Right Active Conversation Panel */}
          {selectedContact ? (
            <div className="flex-1 flex flex-col bg-[#07080A] overflow-hidden">
              {/* Contact Header */}
              <div className="px-5 py-3 bg-[#12141A]/85 border-b border-[#8C5E1A]/40 flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <img
                    src={selectedContact.avatar}
                    alt={selectedContact.name}
                    className="w-10 h-10 rounded-full border border-[#FFB000]/45"
                  />
                  <div>
                    <h3 className="text-sm font-bold text-[#FFD54F] font-mono flex items-center gap-2">
                      <span>{selectedContact.name}</span>
                      <span className="text-[10px] px-2 py-0.2 rounded bg-[#FFB000]/15 border border-[#FFB000]/30 text-[#FFB000] font-normal">
                        {selectedContact.phone}
                      </span>
                    </h3>
                    <div className="text-[10px] text-[#9CA3AF] font-mono flex items-center space-x-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#FFB000]" />
                      <span>{selectedContact.status.toUpperCase()}</span>
                      {selectedContact.lastSeen && <span>• {selectedContact.lastSeen}</span>}
                    </div>
                  </div>
                </div>

                <div className="flex items-center space-x-2">
                  <a
                    href={`whatsapp://send?phone=${selectedContact.phone.replace(/[^0-9]/g, '')}&text=${encodeURIComponent(inputText || 'J.A.R.V.I.S. secure uplink online')}`}
                    className="flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-[#FFB000] hover:bg-[#FFD54F] border border-[#FFD54F] text-[#07080A] text-xs font-mono font-bold transition-all cursor-pointer shadow-[0_0_15px_rgba(255,176,0,0.4)]"
                    title="Launch downloaded Microsoft Store WhatsApp Desktop app on your Windows laptop"
                  >
                    <span>LAUNCH DESKTOP APP</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>

                  <a
                    href={`https://wa.me/${selectedContact.phone.replace(/[^0-9]/g, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center space-x-1 px-3 py-1.5 rounded-lg hud-glass-button text-[#FFD54F] text-xs font-mono font-bold transition-colors cursor-pointer"
                    title="Open in WhatsApp Web"
                  >
                    <span>WEB</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>

              {/* Messages Scroll View */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3 bg-[#07080A]">
                {activeMessages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-8 space-y-3 font-mono text-xs text-[#9CA3AF]">
                    <MessageSquare className="w-8 h-8 text-[#8C5E1A]" />
                    <p>No active message transmissions with {selectedContact.name}.</p>
                    <p className="text-[11px] text-[#9CA3AF]/70">
                      Type below to send a WhatsApp transmission or command J.A.R.V.I.S. by voice.
                    </p>
                  </div>
                ) : (
                  activeMessages.map((msg) => {
                    const isOutgoing = msg.sender === 'user';
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isOutgoing ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[85%] sm:max-w-[70%] rounded-2xl p-3.5 text-xs leading-relaxed transition-all ${
                            isOutgoing
                              ? 'hud-glass-active text-[#F5F2EB] rounded-tr-sm'
                              : 'hud-glass-card text-[#F5F2EB] rounded-tl-sm'
                          }`}
                        >
                          <div className="text-[10px] font-mono text-[#FFB000] mb-1 flex items-center justify-between gap-4">
                            <span>{isOutgoing ? 'OPERATOR' : msg.senderName}</span>
                            <span className="text-[#9CA3AF]">{new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                          </div>
                          <p className="text-sm">{msg.text}</p>
                          <div className="flex items-center justify-end space-x-1 mt-1 text-[10px] text-[#FFD54F]">
                            {isOutgoing && (
                              <CheckCheck className="w-3.5 h-3.5 text-[#FFD54F]" />
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Message Input Dock */}
              <div className="flex flex-col">
                {dispatchNotice && (
                  <div className="px-4 py-2 bg-[#FFB000]/15 border-t border-[#FFB000]/35 text-[#FFD54F] text-xs font-mono flex items-center justify-between">
                    <span>{dispatchNotice}</span>
                    <button
                      type="button"
                      onClick={() => setDispatchNotice(null)}
                      className="text-[#FFB000] hover:text-[#FFD54F] text-xs font-bold px-1 cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                )}
                <form
                  onSubmit={handleSendMessage}
                  className="p-3 bg-[#12141A]/85 border-t border-[#8C5E1A]/40 flex items-center space-x-2"
                >
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={`Type WhatsApp transmission to ${selectedContact.name}...`}
                  className="flex-1 hud-glass-input rounded-xl px-4 py-2.5 text-[#F5F2EB] text-xs font-mono focus:outline-none placeholder:text-[#9CA3AF]/50"
                />

                <button
                  type="submit"
                  disabled={!inputText.trim() || isSending}
                  className="px-5 py-2.5 rounded-xl bg-[#FFB000] hover:bg-[#FFD54F] disabled:opacity-30 text-[#07080A] font-bold font-mono text-xs flex items-center space-x-1.5 shadow-[0_0_15px_rgba(255,176,0,0.4)] transition-all cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isSending ? 'SENDING...' : 'TRANSMIT'}</span>
                </button>
              </form>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-center p-8 font-mono text-xs text-[#9CA3AF] bg-[#07080A]">
              Select a contact to begin transmission.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
