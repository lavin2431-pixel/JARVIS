export interface GeneratedImagePayload {
  url: string;
  prompt: string;
  revisedPrompt?: string;
  aspectRatio?: string;
  imageSize?: string;
  modelUsed?: string;
  commentary?: string;
  id?: string;
  referenceImageUrl?: string;
  stylePreset?: string;
}

export type MemoryCategory = 'preference' | 'fact' | 'contact' | 'project' | 'instruction' | 'conversation';

export interface MemoryItem {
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

export interface MemoryActionsSummary {
  added?: MemoryItem[];
  deleted?: string[];
}

export interface Message {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  image?: {
    data?: string;
    url?: string;
    mimeType?: string;
    name?: string;
  };
  generatedImage?: GeneratedImagePayload;
  audioBase64?: string;
  groundingChunks?: any[];
  searchQueries?: string[];
  modelUsed?: string;
  thinking?: boolean;
  isStreaming?: boolean;
  error?: boolean;
  memoryActions?: MemoryActionsSummary;
  appAction?: {
    appId: string;
    appName: string;
    url?: string;
    internalAction?: string;
    icon?: string;
    description?: string;
    searchQuery?: string;
  };
}

export interface Conversation {
  id: string;
  title: string;
  personaId: string;
  channel?: 'chat' | 'voice';
  summary?: string;
  topics?: string[];
  messageCount?: number;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
}

export interface Persona {
  id: string;
  name: string;
  callsign: string;
  subtitle: string;
  voiceName: 'Puck' | 'Fenrir' | 'Zephyr' | 'Charon' | 'Kore';
  speakerName: string;
  stylePrompt: string;
  defaultPitch: number; // 0.7 to 1.4
  systemInstruction: string;
  temperature: number;
  badge: string;
  accentColor: string; // cyan, amber, emerald, violet, rose
  isCustom?: boolean;
}

export interface TaskItem {
  id: string;
  title: string;
  description: string;
  priority: 'critical' | 'high' | 'normal' | 'low';
  status: 'pending' | 'in_progress' | 'completed';
  category: 'engineering' | 'creative' | 'operations' | 'personal';
  dueDate?: string;
  steps?: { id: string; text: string; completed: boolean }[];
  createdAt: number;
}

export interface IdeaCard {
  id: string;
  title: string;
  description: string;
  category: 'radical' | 'first_principles' | 'stark_tech' | 'optimization';
  impact: 'low' | 'medium' | 'high';
  starred?: boolean;
  createdAt: number;
}

export interface JarvisSettings {
  voiceOutputEnabled: boolean;
  voicePitch: number; // 0.7 to 1.4
  voiceSpeed: number; // 0.8 to 1.3
  selectedVoice: 'Puck' | 'Fenrir' | 'Zephyr' | 'Charon' | 'Kore';
  soundFxEnabled: boolean;
  theme: 'arc-blue' | 'stark-gold' | 'stealth-dark';
  scanlinesEnabled: boolean;
  useThinking: boolean;
  useSearch: boolean;
  useMaps: boolean;
  memoryEnabled?: boolean;
  tvBridgeUrl?: string;
  tvHost?: string;
  tvBridgeToken?: string;
  voiceLockEnabled?: boolean;
  voiceLockStrictness?: 'strict' | 'balanced' | 'relaxed';
  voiceNoiseGateFloor?: number;
  recommendationMode?: boolean;
}

export interface CvObjectDetails {
  brandOrModel?: string;
  material?: string;
  color?: string;
  estimatedSize?: string;
  conditionOrState?: string;
  notableFeatures?: string[];
}

export interface CvDetectedObject {
  id: string;
  label: string;
  confidence: number;
  category: string;
  box2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0..1000
  summary: string;
  details: CvObjectDetails;
}

export interface CvAnalysisResult {
  sceneSummary: string;
  dominantCategory: string;
  objects: CvDetectedObject[];
  answer?: string;
  modelUsed?: string;
}

export interface ScreenDecisionResult {
  screenSummary: string;
  detectedContext: string;
  recommendedDecision: string;
  actionSteps: string[];
  urgency: 'low' | 'medium' | 'high';
  suggestedTool?: {
    type: 'open_app' | 'web_search' | 'set_alarm' | 'code_fix' | 'none';
    label?: string;
    payload?: string;
  };
  modelUsed?: string;
}
