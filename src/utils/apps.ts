import { detectTvIntent } from './androidTv';

export interface StarkApp {
  id: string;
  name: string;
  category: 'web' | 'system' | 'utility';
  url?: string;
  internalAction?: 'tasks' | 'brainstorm' | 'personas' | 'live' | 'image' | 'calculator' | 'diagnostics' | 'camera' | 'council' | 'sandbox' | 'mission' | 'security' | 'reactor' | 'whatsapp' | 'memory' | 'tv' | 'laptop';
  keywords: string[];
  icon: string;
  description: string;
  voiceConfirmation: string;
}

export const STARK_APPS: StarkApp[] = [
  // Neural Memory Vault
  {
    id: 'memory-vault',
    name: 'Neural Memory Vault',
    category: 'system',
    internalAction: 'memory',
    keywords: ['memory vault', 'neural memory', 'open memory', 'show memories', 'manage memory', 'manage memories'],
    icon: 'Brain',
    description: 'Persistent cross-session long-term memory bank storing facts, preferences, contacts, and standing directives.',
    voiceConfirmation: 'Accessing your Neural Memory Vault, Sir.',
  },
  // Android TV Remote Control Bridge
  {
    id: 'android-tv',
    name: 'Android TV Remote',
    category: 'system',
    internalAction: 'tv',
    keywords: ['android tv', 'tv remote', 'android tv remote', 'smart tv', 'television', 'control tv'],
    icon: 'Tv',
    description: 'WebSocket bridge & remote console for controlling your Android TV over the network.',
    voiceConfirmation: 'Opening the Android TV Remote WebSocket console, Sir.',
  },
  // Laptop Remote Cursor & Vision Automation Bridge
  {
    id: 'laptop-control',
    name: 'Laptop Cursor & Automation',
    category: 'system',
    internalAction: 'laptop',
    keywords: ['laptop control', 'control laptop', 'laptop automation', 'connect laptop', 'pair laptop', 'laptop bridge', 'laptop mouse'],
    icon: 'Laptop',
    description: 'Authenticated remote mouse, keyboard, vision clicker, and autonomous YouTube/task controller for your laptop.',
    voiceConfirmation: 'Opening Laptop Cursor & Automation console, Sir.',
  },
  // Stark WhatsApp Control Subsystem
  {
    id: 'whatsapp',
    name: 'WhatsApp Control Subsystem',
    category: 'system',
    internalAction: 'whatsapp',
    keywords: ['whatsapp', 'send message', 'read message', 'messages', 'chat message', 'wa', 'text message', 'whatsapp web'],
    icon: 'MessageSquare',
    description: 'Encrypted communication relay for sending, reading, and dispatching WhatsApp transmissions.',
    voiceConfirmation: 'Accessing WhatsApp communication protocol, Sir.',
  },
  // App Launcher Deck
  {
    id: 'app-launcher',
    name: 'Stark App Launcher Deck',
    category: 'system',
    internalAction: 'apps' as any,
    keywords: ['apps', 'app', 'application', 'applications', 'launcher', 'deck', 'app launcher', 'all apps', 'subsystems'],
    icon: 'Grid',
    description: 'Centralized voice-activated application launcher and subsystem matrix.',
    voiceConfirmation: 'Opening Stark Protocol App Launcher Deck, Sir.',
  },
  // New College Project Winning Features
  {
    id: 'stark-council',
    name: 'Stark Council Boardroom',
    category: 'system',
    internalAction: 'council',
    keywords: ['council', 'boardroom', 'multi agent', 'experts', 'experts board', 'stark council'],
    icon: 'Users',
    description: 'Multi-agent expert board for simultaneous AI analysis and debate.',
    voiceConfirmation: 'Convening the Stark Council Boardroom, Sir.',
  },
  {
    id: 'code-sandbox',
    name: 'Live Code Sandbox',
    category: 'system',
    internalAction: 'sandbox',
    keywords: ['code', 'sandbox', 'editor', 'coding', 'script', 'python', 'javascript', 'terminal'],
    icon: 'Code',
    description: 'AI code synthesis and virtual machine execution simulator.',
    voiceConfirmation: 'Opening Stark Live Code Sandbox, Sir.',
  },
  {
    id: 'mission-control',
    name: 'Mission Control RPA Agent',
    category: 'system',
    internalAction: 'mission',
    keywords: ['mission control', 'rpa', 'automation', 'workflow', 'goals', 'mission'],
    icon: 'Target',
    description: 'Autonomous workflow deconstruction and multi-step task automation.',
    voiceConfirmation: 'Initializing Mission Control RPA Agent, Sir.',
  },
  {
    id: 'google-lock',
    name: 'Google Workstation Lock',
    category: 'system',
    internalAction: 'security',
    keywords: ['lock', 'lock workstation', 'lock screen', 'lock computer', 'google lock', 'google authentication', 'authenticate', 'security lock'],
    icon: 'Lock',
    description: 'Locks the workstation and requires Google account authentication to unlock.',
    voiceConfirmation: 'Engaging workstation lock and Google authentication matrix, Sir.',
  },
  {
    id: 'creator-dashboard',
    name: 'Stark Creator Audit Matrix',
    category: 'system',
    internalAction: 'dashboard' as any,
    keywords: ['creator dashboard', 'audit dashboard', 'operator audit', 'audit matrix', 'master dashboard', 'show dashboard', 'open dashboard', 'dashboard'],
    icon: 'ShieldCheck',
    description: 'Master Creator audit matrix for tracking online operators and prompt directives (Lavin clearance).',
    voiceConfirmation: 'Accessing Stark Creator Audit Matrix, Sir.',
  },
  {
    id: 'biometric-security',
    name: 'Biometric Retinal HUD',
    category: 'system',
    internalAction: 'security',
    keywords: ['biometric', 'face id', 'retinal', 'security', 'hud', 'wake word', 'hey jarvis'],
    icon: 'ShieldCheck',
    description: 'Biometric face scan authentication and wake-word voice simulator.',
    voiceConfirmation: 'Activating Biometric Retinal Security HUD, Sir.',
  },
  {
    id: 'arc-reactor',
    name: 'Arc Reactor Core Customizer',
    category: 'system',
    internalAction: 'reactor',
    keywords: ['arc reactor', 'core', 'plasma', 'reactor', 'customizer', 'shield frequency'],
    icon: 'Zap',
    description: 'Interactive plasma spectrum, power output, and holographic customizer.',
    voiceConfirmation: 'Engaging Arc Reactor Core Customizer, Sir.',
  },
  {
    id: 'calculator',
    name: 'Stark Quantum Calculator',
    category: 'system',
    internalAction: 'calculator',
    keywords: ['calculator', 'calc', 'calculate', 'math'],
    icon: 'Calculator',
    description: 'Quantum mathematical computation module with scientific functions.',
    voiceConfirmation: 'Opening the Stark Quantum Calculator now, Sir.',
  },
  {
    id: 'battery',
    name: 'Battery Indicator & Power Telemetry',
    category: 'system',
    internalAction: 'diagnostics',
    keywords: [
      'battery',
      'battery indicator',
      'battery indigator',
      'add battery indicator',
      'add battery indigator',
      'power indicator',
      'battery status',
      'battery level',
      'charge level',
      'charging status',
    ],
    icon: 'Battery',
    description: 'Real-time hardware battery indicator, charging telemetry, and power matrix.',
    voiceConfirmation: 'Displaying hardware battery indicator and power telemetry, Sir.',
  },
  {
    id: 'diagnostics',
    name: 'System Diagnostics & Telemetry',
    category: 'system',
    internalAction: 'diagnostics',
    keywords: [
      'diagnostics',
      'telemetry',
      'system status',
      'status',
      'hardware',
      'health',
      'battery',
      'cpu',
      'system memory',
      'ram memory',
      'memory usage',
      'ram',
      'specs',
      'computer data',
      'computer telemetry',
      'my computer',
    ],
    icon: 'Activity',
    description: 'Real-time telemetry of CPU, Memory, Battery, Time, Date, and Arc Reactor core.',
    voiceConfirmation: 'Displaying comprehensive system diagnostics and hardware telemetry, Sir.',
  },
  {
    id: 'tasks',
    name: 'Task Protocols Matrix',
    category: 'system',
    internalAction: 'tasks',
    keywords: ['tasks', 'task', 'todo', 'directives', 'protocol list', 'operations'],
    icon: 'CheckSquare',
    description: 'Mission directive orchestration with AI auto-deconstruction.',
    voiceConfirmation: 'Switching to Task Protocol Matrix, Sir.',
  },
  {
    id: 'brainstorm',
    name: 'Brainstorm Matrix',
    category: 'system',
    internalAction: 'brainstorm',
    keywords: ['brainstorm', 'brainstorming', 'ideas', 'innovation', 'matrix', 'concepts'],
    icon: 'Lightbulb',
    description: '10x Moonshot and First Principles divergence thinking matrix.',
    voiceConfirmation: 'Engaging the Creative Brainstorm Matrix, Sir.',
  },
  {
    id: 'live',
    name: 'Live Voice Protocol',
    category: 'system',
    internalAction: 'live',
    keywords: ['live voice', 'voice mode', 'live hud', 'speech mode', 'speak', 'live mode'],
    icon: 'Radio',
    description: 'Synchronized full-duplex voice stream powered by Gemini Live API.',
    voiceConfirmation: 'Initializing Live Voice Protocol, Sir.',
  },

  {
    id: 'camera',
    name: 'Tactical Optical Feed',
    category: 'system',
    internalAction: 'camera',
    keywords: ['camera', 'webcam', 'optical feed', 'face scan', 'vision'],
    icon: 'Camera',
    description: 'Optical visual feed with Stark facial scan telemetry HUD overlay.',
    voiceConfirmation: 'Activating tactical optical camera feed, Sir.',
  },

  // Popular External Web Apps
  {
    id: 'youtube',
    name: 'YouTube',
    category: 'web',
    url: 'https://www.youtube.com',
    keywords: ['youtube', 'yt', 'open youtube', 'launch youtube'],
    icon: 'PlaySquare',
    description: 'Global video streaming and broadcast platform.',
    voiceConfirmation: 'Launching YouTube for you now, Sir.',
  },
  {
    id: 'spotify',
    name: 'Spotify',
    category: 'web',
    url: 'https://open.spotify.com',
    keywords: ['spotify', 'open spotify', 'launch spotify', 'spotify player'],
    icon: 'Music',
    description: 'Digital audio and acoustic telemetry streaming service.',
    voiceConfirmation: 'Opening Spotify now, Sir. Selecting acoustic frequencies.',
  },
  {
    id: 'sonic-synthesizer',
    name: 'Stark Sonic Synthesizer',
    category: 'system',
    internalAction: 'music' as any,
    keywords: ['music generator', 'sonic synthesizer', 'lyria', 'generate music', 'compose track', 'sonic matrix'],
    icon: 'Music',
    description: 'Lyria-powered neural acoustic generator for 30s clips and full-length tracks.',
    voiceConfirmation: 'Activating Stark Sonic Synthesizer, Sir.',
  },
  {
    id: 'google',
    name: 'Google Search',
    category: 'web',
    url: 'https://www.google.com',
    keywords: ['google', 'search', 'web search'],
    icon: 'Globe',
    description: 'Planetary knowledge index and search network.',
    voiceConfirmation: 'Opening Google Search, Sir.',
  },
  {
    id: 'maps',
    name: 'Google Maps',
    category: 'web',
    url: 'https://maps.google.com',
    keywords: ['maps', 'google maps', 'navigation', 'location', 'gps', 'directions'],
    icon: 'MapPin',
    description: 'Planetary geospatial mapping and navigation telemetry.',
    voiceConfirmation: 'Initializing Google Maps navigation grid, Sir.',
  },
  {
    id: 'gmail',
    name: 'Gmail',
    category: 'web',
    url: 'https://mail.google.com',
    keywords: ['gmail', 'mail', 'email', 'inbox'],
    icon: 'Mail',
    description: 'Secured electronic communication dispatch and inbox.',
    voiceConfirmation: 'Accessing your mail console, Sir.',
  },
  {
    id: 'github',
    name: 'GitHub',
    category: 'web',
    url: 'https://github.com',
    keywords: ['github', 'git', 'repository', 'code repo'],
    icon: 'Code2',
    description: 'Centralized source code and repository mainframe.',
    voiceConfirmation: 'Opening GitHub repositories, Sir.',
  },
  {
    id: 'twitter',
    name: 'X (Twitter)',
    category: 'web',
    url: 'https://x.com',
    keywords: ['twitter', 'x', 'tweets', 'tweet'],
    icon: 'Share2',
    description: 'Global micro-transmission real-time intelligence feed.',
    voiceConfirmation: 'Connecting to X intelligence feed, Sir.',
  },
  {
    id: 'wikipedia',
    name: 'Wikipedia',
    category: 'web',
    url: 'https://www.wikipedia.org',
    keywords: ['wikipedia', 'wiki', 'encyclopedia'],
    icon: 'BookOpen',
    description: 'Comprehensive collective human knowledge archive.',
    voiceConfirmation: 'Opening Wikipedia archives, Sir.',
  },
  {
    id: 'reddit',
    name: 'Reddit',
    category: 'web',
    url: 'https://www.reddit.com',
    keywords: ['reddit', 'subreddits', 'forum'],
    icon: 'MessageCircle',
    description: 'Community bulletin board and collective network discussion.',
    voiceConfirmation: 'Launching Reddit terminal, Sir.',
  },
  {
    id: 'netflix',
    name: 'Netflix',
    category: 'web',
    url: 'https://www.netflix.com',
    keywords: ['netflix', 'movies', 'cinema'],
    icon: 'Film',
    description: 'Entertainment media broadcast and cinema stream.',
    voiceConfirmation: 'Opening Netflix entertainment matrix, Sir.',
  },
  {
    id: 'notion',
    name: 'Notion',
    category: 'web',
    url: 'https://www.notion.so',
    keywords: ['notion', 'workspace', 'wiki notes'],
    icon: 'FileText',
    description: 'Modular documentation and knowledge base.',
    voiceConfirmation: 'Opening your Notion workspace, Sir.',
  },
];

/**
 * Returns true when a command intends real physical laptop automation (cursor/click/type/automate)
 * or playing a specific video/song on YouTube on the user's laptop rather than opening an empty browser portal tab.
 */
export function wantsLaptopAutomationOrYouTubePlay(text: string): boolean {
  if (!text) return false;
  const clean = text.toLowerCase().trim();
  const explicitLaptopCue =
    /\b(laptop|my\s+pc|my\s+computer|cursor|mouse|right\s+click|double\s+click|left\s+click|type\s+on|scroll\s+(up|down)|press\s+(key|enter|space)|automate|volume\s+(up|down)|mute\s+laptop)\b/i.test(
      clean
    ) || /\bmove\b[\s\S]{0,25}\b(mouse|cursor|pointer)\b/i.test(clean);

  const youtubePlaySpecific =
    (/\b(youtube|yt)\b/i.test(clean) &&
      /\b(play|chalao|chala|baja|bajao|lagao|laga|sunao|watch|listen|skip|pause|resume|next|search)\b/i.test(clean)) ||
    (/\b(play|put\s+on|listen\s+to|bajao|chalao|lagao)\b/i.test(clean) &&
      /\b(song|songs|music|track|gaana|gana|youtube|yt|laptop|pc|phone|tab|tablet)\b/i.test(clean) &&
      !/\b(sing|gaao|game|chess|snake|tv|television)\b/i.test(clean));

  // If user literally just says "open laptop control" let STARK_APPS open the modal
  const wantsModalOnly =
    /\b(open|show|launch)\s+(the\s+)?(laptop\s+control|laptop\s+bridge|pair\s+laptop|connect\s+laptop)\b/i.test(
      clean
    );

  if (wantsModalOnly) return false;
  return explicitLaptopCue || youtubePlaySpecific;
}

/**
 * Detect if a user sentence or model response has an "open app" or "launch app" intent.
 * Matches phrases like "open youtube", "can you open spotify", "launch calculator", "open my tasks", "open camera", "open app", "open any app"
 * Explicitly protects against "play a song", "sing a song", or "play music" opening Spotify or YouTube.
 */
export function detectAppIntent(text: string): { app: StarkApp; searchQuery?: string } | null {
  if (!text) return null;
  const clean = text.toLowerCase().trim();

  // CRITICAL: Explicitly guard against playing/singing songs launching external apps!
  // "play any song", "play a song for me", "sing a song", "play music", "play Bohemian Rhapsody" should NEVER open Spotify or YouTube.
  if (
    (clean.includes('play') || clean.includes('sing') || clean.includes('vocalize')) &&
    (clean.includes('song') || clean.includes('music') || clean.includes('track') || clean.includes('melody') || clean.includes('tune') || clean.includes('lyrics'))
  ) {
    if (!clean.includes('spotify') && !clean.includes('youtube')) {
      return null; // Return null so J.A.R.V.I.S. vocalizes and sings it directly from his mouth in live mode!
    }
  }

  // Yield to Android TV control if user explicitly targets their TV (e.g. "open youtube on tv")
  if (detectTvIntent(text, { assumeTvContext: false })) {
    return null;
  }

  // Yield to autonomous Laptop Control / real cursor YouTube player
  if (wantsLaptopAutomationOrYouTubePlay(text)) {
    return null;
  }

  // Explicit battery indicator match (including common typos like "battery indigator")
  if (
    clean.includes('battery') ||
    clean.includes('indigator') ||
    (clean.includes('indicator') && (clean.includes('power') || clean.includes('charge') || clean.includes('level')))
  ) {
    const batteryApp = STARK_APPS.find((a) => a.id === 'battery' || a.id === 'diagnostics');
    if (batteryApp) {
      return { app: batteryApp };
    }
  }

  // Trigger keywords check
  const openTriggers = [
    'add',
    'open',
    'launch',
    'start',
    'bring up',
    'display',
    'show me',
    'show',
    'take me to',
    'go to',
    'run',
    'access',
    'switch to',
    'activate',
    'view',
    'enable',
    'turn on',
    'check',
    'what is',
    'give me',
  ];

  const hasTrigger = openTriggers.some((t) => clean.includes(t));

  // Prioritize App Launcher Deck if user asked to "open any app", "open an app", "open apps", "launch app", etc.
  if (
    clean.includes('open any app') ||
    clean.includes('open an app') ||
    clean.includes('open app') ||
    clean.includes('open apps') ||
    clean.includes('launch any app') ||
    clean.includes('launch an app') ||
    clean.includes('launch app') ||
    clean.includes('launch the app') ||
    clean.includes('show apps') ||
    clean.includes('app launcher') ||
    clean.includes('apps deck') ||
    clean === 'apps' ||
    clean === 'app'
  ) {
    const launcherApp = STARK_APPS.find((a) => a.id === 'app-launcher');
    if (launcherApp) {
      return { app: launcherApp };
    }
  }

  // Iterate over all apps and their keywords
  for (const app of STARK_APPS) {
    if (app.id === 'app-launcher') continue; // already checked above

    for (const kw of app.keywords) {
      // Check for exact word boundary match
      const regex = new RegExp(`\\b(${kw})\\b`, 'i');
      if (regex.test(clean)) {
        // If it has an action trigger OR the text is a concise query naming the app
        const isShortQuery = clean.split(' ').length <= 5;
        if (hasTrigger || isShortQuery) {
          // Optional search query extraction
          let searchQuery = '';
          const searchMatch = clean.match(/(?:search|find|for)\s+([^.,?!]+)/i);
          if (searchMatch && searchMatch[1]) {
            searchQuery = searchMatch[1].trim();
          }
          return { app, searchQuery };
        }
      }
    }
  }

  // Universal fallback for ANY app: e.g. "open instagram", "open discord", "open amazon", "open netflix", "open chatgpt"
  const matchOpen = clean.match(/(?:open|launch|bring up|start|go to)\s+(?:the\s+)?([a-z0-9\-_ ]+)/i);
  if (matchOpen && matchOpen[1]) {
    const rawTarget = matchOpen[1].trim();
    // Exclude generic phrases like "a song", "music", "live mode"
    const ignoredWords = ['a song', 'song', 'music', 'live mode', 'session', 'dialogue', 'chat', 'it'];
    if (rawTarget && !ignoredWords.includes(rawTarget) && rawTarget.length > 2) {
      const appSlug = rawTarget.replace(/[^a-z0-9]/g, '').toLowerCase();
      const appTitle = rawTarget
        .split(' ')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');

      const dynamicApp: StarkApp = {
        id: appSlug,
        name: appTitle,
        category: 'web',
        url: `https://www.${appSlug}.com`,
        keywords: [rawTarget, appSlug],
        icon: 'ExternalLink',
        description: `Stark Holographic Portal: ${appTitle}`,
        voiceConfirmation: `Opening ${appTitle} for you now, Sir.`,
      };
      return { app: dynamicApp };
    }
  }

  return null;
}

export interface CloseAppIntent {
  appId?: string;
  appName?: string;
  closeAll?: boolean;
}

/**
 * Detect if a user sentence or model response has a "close app", "dismiss app", "exit", or "shut down app" intent.
 * Matches phrases like "close calculator", "close the app", "close apps", "close all apps",
 * "dismiss camera", "close youtube", "close web portal", "exit diagnostics", etc.
 */
export function detectCloseAppIntent(text: string): CloseAppIntent | null {
  if (!text) return null;
  if (detectTvIntent(text, { assumeTvContext: false })) {
    return null;
  }
  if (wantsLaptopAutomationOrYouTubePlay(text)) {
    return null;
  }
  const clean = text.toLowerCase().trim();

  // Close triggers
  const closeTriggers = [
    'close',
    'dismiss',
    'exit',
    'shut down',
    'shutdown',
    'minimize',
    'hide',
    'turn off',
    'quit',
  ];

  const hasCloseTrigger = closeTriggers.some((t) => clean.includes(t));
  if (!hasCloseTrigger) return null;

  // 1. Check if closing all apps or all active windows
  if (
    clean.includes('close all apps') ||
    clean.includes('close all') ||
    clean.includes('close everything') ||
    clean.includes('dismiss all') ||
    clean.includes('exit all') ||
    clean.includes('shut down all') ||
    clean.includes('close the apps') ||
    clean.includes('close apps') ||
    clean.includes('closing the apps') ||
    clean.includes('closing apps') ||
    clean.includes('close all windows') ||
    clean.includes('shut down apps') ||
    clean.includes('quit apps')
  ) {
    return { closeAll: true };
  }

  // 2. Generic single app close (close active top window)
  if (
    clean === 'close app' ||
    clean === 'close the app' ||
    clean === 'dismiss app' ||
    clean === 'exit app' ||
    clean === 'close window' ||
    clean === 'close the window' ||
    clean === 'close this' ||
    clean === 'close this app' ||
    clean === 'close it' ||
    clean === 'dismiss' ||
    clean === 'exit' ||
    clean === 'shut down app' ||
    clean === 'quit' ||
    clean.startsWith('close app ') ||
    clean.startsWith('close the app ')
  ) {
    return { closeAll: false };
  }

  // 3. Specific known apps
  for (const app of STARK_APPS) {
    // Only check for app keywords if it is NOT the generic 'app-launcher'
    if (app.id === 'app-launcher') continue;

    for (const kw of app.keywords) {
      const regex = new RegExp(`\\b(${kw})\\b`, 'i');
      if (regex.test(clean)) {
        return { appId: app.id, appName: app.name, closeAll: false };
      }
    }
  }

  // 4. App launcher deck specifically
  if (clean.includes('deck') || clean.includes('launcher') || clean.includes('app launcher')) {
    return { appId: 'app-launcher', appName: 'App Launch Deck', closeAll: false };
  }

  // 5. Universal target extraction: e.g. "close instagram", "close web portal", "close portal", "close calculator"
  const matchClose = clean.match(/(?:close|dismiss|exit|shut down|quit)\s+(?:the\s+)?([a-z0-9\-_ ]+)/i);
  if (matchClose && matchClose[1]) {
    const rawTarget = matchClose[1].trim();
    if (rawTarget && rawTarget.length > 1) {
      const appSlug = rawTarget.replace(/[^a-z0-9]/g, '').toLowerCase();
      if (appSlug === 'apps' || appSlug === 'all') {
        return { closeAll: true };
      }
      if (appSlug === 'app' || appSlug === 'window' || appSlug === 'this') {
        return { closeAll: false };
      }
      return { appId: appSlug, appName: rawTarget, closeAll: false };
    }
  }

  return { closeAll: false };
}
