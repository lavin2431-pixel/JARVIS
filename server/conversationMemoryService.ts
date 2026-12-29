import fs from 'fs';
import path from 'path';
import type { GoogleGenAI } from '@google/genai';

export type MemoryCategory =
  | 'preference'
  | 'fact'
  | 'contact'
  | 'project'
  | 'instruction'
  | 'conversation';

export interface ServerMemoryRecord {
  id: string;
  userEmail: string;
  content: string;
  category: MemoryCategory;
  importance: 'high' | 'normal';
  source: 'auto' | 'manual' | 'voice' | 'chat' | 'screen';
  conversationId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ServerConversationMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  modelUsed?: string;
}

export interface ServerConversationRecord {
  id: string;
  userEmail: string;
  title: string;
  personaId: string;
  channel: 'chat' | 'voice';
  summary: string;
  topics: string[];
  messageCount: number;
  messages: ServerConversationMessage[];
  createdAt: number;
  updatedAt: number;
}

const CONVERSATIONS_FILE = path.resolve('data/stark_conversations.json');
const MAX_STORED_CONVERSATIONS = 200;
const MAX_MESSAGES_PER_CONVERSATION = 200;

let conversationsCache: ServerConversationRecord[] | null = null;
let conversationsDiskFlushTimer: NodeJS.Timeout | null = null;
let conversationsDiskWriting = false;
let conversationsDiskDirty = false;

function normalizeEmail(email?: string): string {
  return (email || 'guest.operative@stark.ai').trim().toLowerCase();
}

function scheduleConversationsDiskFlush(): void {
  conversationsDiskDirty = true;
  if (conversationsDiskFlushTimer) return;
  conversationsDiskFlushTimer = setTimeout(async () => {
    conversationsDiskFlushTimer = null;
    if (conversationsDiskWriting || !conversationsDiskDirty || !conversationsCache) return;
    conversationsDiskWriting = true;
    conversationsDiskDirty = false;
    try {
      await fs.promises.mkdir(path.dirname(CONVERSATIONS_FILE), { recursive: true });
      const payload = JSON.stringify({
        conversations: conversationsCache.slice(0, MAX_STORED_CONVERSATIONS),
      });
      await fs.promises.writeFile(CONVERSATIONS_FILE, payload, 'utf-8');
    } catch (err) {
      console.warn('Error writing conversations store:', err);
    } finally {
      conversationsDiskWriting = false;
      if (conversationsDiskDirty) {
        scheduleConversationsDiskFlush();
      }
    }
  }, 150);
}

function readConversationsFile(): ServerConversationRecord[] {
  if (conversationsCache !== null) {
    return conversationsCache;
  }
  try {
    if (!fs.existsSync(CONVERSATIONS_FILE)) {
      fs.mkdirSync(path.dirname(CONVERSATIONS_FILE), { recursive: true });
      fs.writeFileSync(CONVERSATIONS_FILE, JSON.stringify({ conversations: [] }));
      const empty: ServerConversationRecord[] = [];
      conversationsCache = empty;
      return empty;
    }
    const raw = fs.readFileSync(CONVERSATIONS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    const loaded: ServerConversationRecord[] = Array.isArray(parsed.conversations)
      ? parsed.conversations
      : [];
    conversationsCache = loaded;
    return loaded;
  } catch (err) {
    console.warn('Error reading conversations store:', err);
    const fallback: ServerConversationRecord[] = [];
    conversationsCache = fallback;
    return fallback;
  }
}

function writeConversationsFile(conversations: ServerConversationRecord[]): void {
  conversationsCache = conversations.slice(0, MAX_STORED_CONVERSATIONS);
  scheduleConversationsDiskFlush();
}

function sanitizeMessages(messages: any[]): ServerConversationMessage[] {
  if (!Array.isArray(messages)) return [];
  const seen = new Set<string>();
  const clean: ServerConversationMessage[] = [];
  for (const m of messages) {
    if (!m || typeof m !== 'object') continue;
    const text = String(m.text || '').trim();
    if (!text) continue;
    const role = m.role === 'user' ? 'user' : 'model';
    const id = String(m.id || `msg-${m.timestamp || Date.now()}-${clean.length}`).slice(0, 128);
    if (seen.has(id)) continue;
    seen.add(id);
    clean.push({
      id,
      role,
      text: text.slice(0, 20000),
      timestamp: typeof m.timestamp === 'number' && Number.isFinite(m.timestamp) ? m.timestamp : Date.now(),
      modelUsed: typeof m.modelUsed === 'string' ? m.modelUsed.slice(0, 100) : undefined,
    });
  }
  return clean.slice(-MAX_MESSAGES_PER_CONVERSATION);
}

export async function getUserConversations(
  email?: string
): Promise<ServerConversationRecord[]> {
  const cleanEmail = normalizeEmail(email);
  const all = readConversationsFile();
  return all
    .filter((c) => normalizeEmail(c.userEmail) === cleanEmail)
    .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
}

export async function upsertUserConversation(
  email: string,
  input: {
    id: string;
    title?: string;
    personaId?: string;
    channel?: 'chat' | 'voice';
    summary?: string;
    topics?: string[];
    messages?: any[];
    createdAt?: number;
    updatedAt?: number;
  }
): Promise<ServerConversationRecord> {
  const cleanEmail = normalizeEmail(email);
  const cleanId = String(input.id || `conv-${Date.now()}`).trim().slice(0, 128);
  const now = Date.now();
  const all = readConversationsFile();

  const existingIdx = all.findIndex(
    (c) => c.id === cleanId && normalizeEmail(c.userEmail) === cleanEmail
  );
  const existing = existingIdx >= 0 ? all[existingIdx] : null;

  const incomingMessages = input.messages ? sanitizeMessages(input.messages) : null;
  const mergedMessages = incomingMessages !== null
    ? incomingMessages
    : existing?.messages || [];

  const firstUserText = mergedMessages.find((m) => m.role === 'user')?.text || '';
  const defaultTitle = firstUserText
    ? firstUserText.slice(0, 48).trim()
    : input.channel === 'voice'
    ? 'Live Voice Conversation'
    : 'Normal Conversation';

  const nextTitle =
    typeof input.title === 'string' &&
    input.title.trim() &&
    input.title.trim() !== 'New Tactical Thread' &&
    input.title.trim() !== 'Initial Tactical Briefing'
      ? input.title.trim().slice(0, 200)
      : existing?.title &&
        existing.title !== 'New Tactical Thread' &&
        existing.title !== 'Initial Tactical Briefing'
      ? existing.title
      : defaultTitle;

  const record: ServerConversationRecord = {
    id: cleanId,
    userEmail: cleanEmail,
    title: nextTitle,
    personaId: (input.personaId || existing?.personaId || 'jarvis').slice(0, 64),
    channel: input.channel || existing?.channel || 'chat',
    summary:
      typeof input.summary === 'string' && input.summary.trim()
        ? input.summary.trim().slice(0, 1000)
        : existing?.summary || '',
    topics: Array.isArray(input.topics) && input.topics.length > 0
      ? input.topics.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim().slice(0, 60)).slice(0, 8)
      : existing?.topics || [],
    messageCount: Math.max(mergedMessages.length, existing?.messageCount || 0),
    messages: mergedMessages,
    createdAt: existing?.createdAt || input.createdAt || now,
    updatedAt: Math.max(now, input.updatedAt || now),
  };

  if (existingIdx >= 0) {
    all[existingIdx] = record;
  } else {
    all.unshift(record);
  }

  all.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
  writeConversationsFile(all);
  return record;
}

export async function appendVoiceTurnToConversation(
  email: string,
  conversationId: string,
  userText: string,
  modelText: string,
  personaId = 'jarvis'
): Promise<ServerConversationRecord | null> {
  const cleanUser = String(userText || '').trim();
  const cleanModel = String(modelText || '').trim();
  if (!cleanUser && !cleanModel) return null;

  const cleanEmail = normalizeEmail(email);
  const all = readConversationsFile();
  const existing = all.find(
    (c) => c.id === conversationId && normalizeEmail(c.userEmail) === cleanEmail
  );

  const now = Date.now();
  const prevMessages = existing?.messages ? [...existing.messages] : [];
  if (cleanUser) {
    prevMessages.push({
      id: `vmsg-u-${now}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: cleanUser,
      timestamp: now,
    });
  }
  if (cleanModel) {
    prevMessages.push({
      id: `vmsg-m-${now + 1}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'model',
      text: cleanModel,
      timestamp: now + 1,
      modelUsed: 'gemini-4-live',
    });
  }

  return upsertUserConversation(cleanEmail, {
    id: conversationId,
    title: existing?.title || (cleanUser ? `Voice: ${cleanUser.slice(0, 38)}` : 'Live Voice Session'),
    personaId,
    channel: 'voice',
    messages: prevMessages,
    updatedAt: now,
  });
}

export async function deleteUserConversation(
  email: string,
  id: string
): Promise<ServerConversationRecord[]> {
  const cleanEmail = normalizeEmail(email);
  const all = readConversationsFile();
  const remaining = all.filter(
    (c) => !(c.id === id && normalizeEmail(c.userEmail) === cleanEmail)
  );
  writeConversationsFile(remaining);
  return getUserConversations(cleanEmail);
}

export async function clearUserConversations(email: string): Promise<void> {
  const cleanEmail = normalizeEmail(email);
  const all = readConversationsFile();
  const remaining = all.filter((c) => normalizeEmail(c.userEmail) !== cleanEmail);
  writeConversationsFile(remaining);
}

export function formatConversationEpisodesForSystemPrompt(
  episodes: ServerConversationRecord[],
  excludeConversationId?: string
): string {
  if (!episodes || episodes.length === 0) return '';
  const relevant = episodes
    .filter((ep) => ep.id !== excludeConversationId && (ep.messages?.length > 0 || ep.summary))
    .slice(0, 12);
  if (relevant.length === 0) return '';

  const lines = relevant.map((ep) => {
    const when = new Date(ep.updatedAt || ep.createdAt).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    const mode = ep.channel === 'voice' ? 'Voice' : 'Chat';
    const topicsStr = ep.topics?.length ? ` | Topics: ${ep.topics.join(', ')}` : '';
    const lastMsgs = (ep.messages || []).slice(-2);
    const snippet = ep.summary
      ? ep.summary
      : lastMsgs
          .map((m) => `${m.role === 'user' ? 'Sir' : 'J.A.R.V.I.S.'}: "${m.text.slice(0, 140)}"`)
          .join(' / ');
    return `- [${when} · ${mode}] "${ep.title}"${topicsStr}: ${snippet}`;
  });

  return `\n\nCROSS-SESSION CONVERSATION HISTORY (Normal chat & voice conversations you previously had with Sir):\n${lines.join('\n')}\nReference this episodic memory naturally whenever Sir asks about past conversations, continues an earlier topic, or expects continuity across sessions.`;
}

export function heuristicExtractFromTurn(
  userText: string,
  modelText: string,
  existingContents: Set<string>
): {
  memories: Array<{
    content: string;
    category: MemoryCategory;
    importance: 'high' | 'normal';
  }>;
  summary: string;
  topics: string[];
} {
  const memories: Array<{
    content: string;
    category: MemoryCategory;
    importance: 'high' | 'normal';
  }> = [];

  const cleanUser = userText.replace(/\s+/g, ' ').trim();
  const lower = cleanUser.toLowerCase();

  const patterns: Array<{
    regex: RegExp;
    category: MemoryCategory;
    importance: 'high' | 'normal';
    prefix?: string;
  }> = [
    { regex: /\b(?:my name is|call me|i am called|mera naam|mujhe .* bulao)\s+([a-z0-9 .'-]{2,50})/i, category: 'fact', importance: 'high', prefix: 'Name / preferred address: ' },
    { regex: /\b(?:i live in|i am from|i stay in|my city is|main .* rehta hoon|main .* se hoon)\s+([a-z0-9 ,'-]{2,60})/i, category: 'fact', importance: 'normal', prefix: 'Location: ' },
    { regex: /\b(?:i work as|i am a|i study|my job is|my major is|main .* padhta hoon|main .* karta hoon)\s+([a-z0-9 ,&'-]{3,80})/i, category: 'fact', importance: 'normal', prefix: 'Background: ' },
    { regex: /\b(?:i'm working on|i am working on|i'm building|i am building|my project is|mera project|main .* bana raha hoon|hum .* bana rahe)\s+([^.?!]{4,140})/i, category: 'project', importance: 'high', prefix: 'Working on: ' },
    { regex: /\b(?:remember that|yaad rakhna|yaad rakh|note kar lo|save this in memory|is baat ko yaad)\s+([^.?!]{4,180})/i, category: 'instruction', importance: 'high' },
    { regex: /\b(?:i prefer|i always want|please always|my favorite|i really like|i love|i dislike|i hate|mujhe .* pasand hai|hamesha .* rakhna)\s+([^.?!]{3,140})/i, category: 'preference', importance: 'normal' },
    { regex: /\b(?:tomorrow|next week|kal subah|kal shaam|kal ko|on monday|on tuesday|on wednesday|on thursday|on friday|on saturday|on sunday|my exam|my meeting|my deadline|mera exam|meri meeting)\s+([^.?!]{4,140})/i, category: 'conversation', importance: 'normal' },
  ];

  for (const p of patterns) {
    const match = cleanUser.match(p.regex);
    if (match) {
      const captured = (match[1] || match[0] || '').trim();
      const snippet = (p.prefix ? `${p.prefix}${captured}` : match[0]).trim().slice(0, 300);
      if (snippet.length >= 6 && !existingContents.has(snippet.toLowerCase())) {
        memories.push({
          content: snippet.charAt(0).toUpperCase() + snippet.slice(1),
          category: p.category,
          importance: p.importance,
        });
      }
    }
  }

  const summary = cleanUser
    ? `Discussed: ${cleanUser.slice(0, 180)}${modelText ? ` — Assistant answered regarding ${modelText.slice(0, 120)}` : ''}`.slice(0, 500)
    : modelText.slice(0, 300);

  const stopWords = new Set(['about', 'there', 'their', 'would', 'could', 'should', 'which', 'where', 'these', 'those', 'hello', 'jarvis', 'please', 'thanks', 'thank']);
  const words = cleanUser
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 5 && !stopWords.has(w));
  const topics = Array.from(new Set(words)).slice(0, 5);

  return { memories: memories.slice(0, 3), summary, topics };
}

export async function distillNormalConversationMemory(params: {
  ai: GoogleGenAI | null;
  userEmail: string;
  conversationId: string;
  title?: string;
  personaId?: string;
  channel: 'chat' | 'voice';
  recentMessages: ServerConversationMessage[];
  existingMemories: ServerMemoryRecord[];
  upsertMemoryFn: (
    email: string,
    content: string,
    category: MemoryCategory,
    importance: 'high' | 'normal',
    source: ServerMemoryRecord['source'],
    conversationId?: string
  ) => Promise<ServerMemoryRecord>;
}): Promise<{
  addedMemories: ServerMemoryRecord[];
  conversation: ServerConversationRecord;
}> {
  const {
    ai,
    userEmail,
    conversationId,
    title,
    personaId = 'jarvis',
    channel,
    recentMessages,
    existingMemories,
    upsertMemoryFn,
  } = params;

  const cleanEmail = normalizeEmail(userEmail);
  const windowMsgs = recentMessages.slice(-8);
  const lastUser = [...windowMsgs].reverse().find((m) => m.role === 'user')?.text || '';
  const lastModel = [...windowMsgs].reverse().find((m) => m.role === 'model')?.text || '';

  // Persist raw conversation messages right away so history is never lost even if distillation takes several seconds
  await upsertUserConversation(cleanEmail, {
    id: conversationId,
    title,
    personaId,
    channel,
    messages: recentMessages,
  });

  const existingSet = new Set(
    existingMemories.map((m) => m.content.trim().toLowerCase())
  );

  let extractedMemories: Array<{
    content: string;
    category: MemoryCategory;
    importance: 'high' | 'normal';
  }> = [];
  let distilledSummary = '';
  let distilledTopics: string[] = [];

  const addedMemories: ServerMemoryRecord[] = [];
  const memorySource: ServerMemoryRecord['source'] = channel === 'voice' ? 'voice' : 'chat';

  // Stage 1: Instant (<1ms) heuristic extraction saved & broadcast immediately in real time
  if (lastUser.trim().length >= 6) {
    const instant = heuristicExtractFromTurn(lastUser, lastModel, existingSet);
    distilledSummary = instant.summary;
    distilledTopics = instant.topics;
    for (const item of instant.memories) {
      if (!existingSet.has(item.content.toLowerCase())) {
        const saved = await upsertMemoryFn(
          cleanEmail,
          item.content,
          item.category,
          item.importance,
          memorySource,
          conversationId
        );
        addedMemories.push(saved);
        existingSet.add(item.content.toLowerCase());
      }
    }
  }

  // Stage 2: Deep semantic memory extraction via Gemini Flash Lite
  if (ai && windowMsgs.length > 0 && lastUser.trim().length >= 3) {
    try {
      const convoText = windowMsgs
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text.slice(0, 800)}`)
        .join('\n');
      const existingList = existingMemories
        .slice(0, 40)
        .map((m) => `- [${m.category}] ${m.content}`)
        .join('\n');

      const prompt = `Analyze this normal conversation exchange (may be English or Hinglish) and perform two tasks:
1. Extract 0 to 3 durable or conversationally useful memories about the user (even if the user did NOT say "remember") — such as personal facts, hobbies, interests, ongoing projects, tech stack, daily plans/schedule, contacts, preferences, or significant topics discussed in normal conversation ("conversation" category). Do NOT repeat facts already listed in EXISTING MEMORIES or obvious duplicates. Ignore pure one-word greetings ("hi", "ok", "thanks"). Write each memory concisely in factual form (max 220 chars).
2. Write a 1-2 sentence rolling summary of what this conversation is about and up to 5 short topic tags.

EXISTING MEMORIES:
${existingList || '(none yet)'}

CONVERSATION TRANSCRIPT:
${convoText}

Respond strictly in valid JSON matching:
{
  "memories": [{"content": string, "category": "fact" | "preference" | "project" | "contact" | "instruction" | "conversation", "importance": "high" | "normal"}],
  "summary": string,
  "topics": [string]
}`;

      const result = await Promise.race([
        ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          config: {
            responseMimeType: 'application/json',
          },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Distiller timeout')), 8000)
        ),
      ]);

      const rawText = (result as any)?.text;
      if (rawText) {
        const parsed = JSON.parse(rawText);
        if (Array.isArray(parsed.memories)) {
          extractedMemories = parsed.memories
            .filter((item: any) => item && typeof item.content === 'string' && item.content.trim().length >= 4)
            .slice(0, 3)
            .map((item: any) => ({
              content: item.content.trim().slice(0, 500),
              category: ['preference', 'fact', 'contact', 'project', 'instruction', 'conversation'].includes(item.category)
                ? item.category
                : 'conversation',
              importance: item.importance === 'high' ? 'high' : 'normal',
            }));
        }
        if (typeof parsed.summary === 'string' && parsed.summary.trim()) {
          distilledSummary = parsed.summary.trim().slice(0, 1000);
        }
        if (Array.isArray(parsed.topics) && parsed.topics.length > 0) {
          distilledTopics = parsed.topics
            .filter((t: any) => typeof t === 'string' && t.trim())
            .map((t: string) => t.trim().slice(0, 60))
            .slice(0, 8);
        }
      }
    } catch {
      // Heuristic memories + summary already saved above
    }
  }

  for (const item of extractedMemories) {
    if (!existingSet.has(item.content.toLowerCase())) {
      const saved = await upsertMemoryFn(
        cleanEmail,
        item.content,
        item.category,
        item.importance,
        memorySource,
        conversationId
      );
      addedMemories.push(saved);
      existingSet.add(item.content.toLowerCase());
    }
  }

  const updatedConversation = await upsertUserConversation(cleanEmail, {
    id: conversationId,
    title,
    personaId,
    channel,
    summary: distilledSummary || undefined,
    topics: distilledTopics.length > 0 ? distilledTopics : undefined,
    messages: recentMessages,
  });

  return {
    addedMemories,
    conversation: updatedConversation,
  };
}
