export type SearchIntentType = 'none' | 'search_query' | 'enable_only' | 'disable';

const DISABLE_SEARCH_PATTERNS: RegExp[] = [
  /\b(turn\s+off|switch\s+off|disable|deactivate|stop|cancel|close|off)\s+(the\s+)?(live\s+|web\s+)?search(\s+button|\s+mode)?\b/i,
  /\bsearch\s+(mode\s+)?off\b/i,
  /\bno\s+(live\s+|web\s+)?search\b/i,
  /\bdon'?t\s+(do\s+(a\s+)?)?(live\s+|web\s+)?search\b/i,
];

const ENABLE_ONLY_PATTERNS: RegExp[] = [
  /^(please\s+)?(jarvis\s+)?(turn\s+on|switch\s+on|enable|activate|on)\s+(the\s+)?(live\s+|web\s+)?search(\s+button|\s+mode)?[\s.!?,]*$/i,
  /^(please\s+)?(jarvis\s+)?(live\s+|web\s+)?search\s+(mode\s+)?on[\s.!?,]*$/i,
];

const LOCAL_SCOPE_EXCLUSION =
  /\bsearch\s+(my\s+|the\s+)?(gmail|email|emails|mail|inbox|whatsapp|messages|memory|memories|notes|tasks|files|contacts)\b/i;

const EXPLICIT_SEARCH_PATTERNS: RegExp[] = [
  /\b(do|run|perform|make|start|execute|use)\s+(a\s+|an\s+|the\s+)?(live\s+|web\s+|online\s+|internet\s+)search\b/i,
  /\blive\s+search\b/i,
  /\bweb\s+search\b/i,
  /\bsearch\s+(the\s+)?(web|internet|online|live|google)\b/i,
  /\b(look\s+up|lookup|check|find)\s+(it\s+|this\s+|that\s+)?(online|on\s+the\s+web|on\s+google|live)\b/i,
  /\bgoogle\s+(for|about|search|this|what|who|when|where|how|why|the|is|are|latest)\b/i,
  /\bsearch\s+(for|about|up)\s+\S+/i,
  /\b(turn\s+on|switch\s+on|enable|activate)\s+(the\s+)?(live\s+|web\s+)?search\b/i,
];

export function analyzeSearchIntent(rawText: string): SearchIntentType {
  const text = String(rawText || '').trim();
  if (!text) return 'none';

  for (const pat of DISABLE_SEARCH_PATTERNS) {
    if (pat.test(text)) return 'disable';
  }

  for (const pat of ENABLE_ONLY_PATTERNS) {
    if (pat.test(text)) return 'enable_only';
  }

  if (LOCAL_SCOPE_EXCLUSION.test(text)) {
    return 'none';
  }

  for (const pat of EXPLICIT_SEARCH_PATTERNS) {
    if (pat.test(text)) return 'search_query';
  }

  return 'none';
}
