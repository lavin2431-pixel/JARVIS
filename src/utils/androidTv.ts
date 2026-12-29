export interface TvVolumeState {
  level: number;
  maximum: number;
  muted: boolean;
}

export interface TvBridgeState {
  host: string | null;
  status: 'disconnected' | 'connecting' | 'pairing_required' | 'connected' | 'error';
  powered: boolean | null;
  volume: TvVolumeState | null;
  currentApp: string | null;
  paired: boolean;
  lastError: string | null;
  updatedAt: number;
}

export interface TvClientSnapshot {
  wsStatus: 'disconnected' | 'connecting' | 'connected' | 'error';
  bridgeUrl: string;
  tvState: TvBridgeState;
  lastAck?: string | null;
  error?: string | null;
}

export interface TvCommandPayload {
  type?: 'command' | 'key' | 'app' | 'power';
  command?: string;
  keyCode?: string;
  direction?: 'SHORT' | 'START_LONG' | 'END_LONG';
  app?: string;
  appLink?: string;
  channel?: string;
  steps?: number;
  label?: string;
}

const DEFAULT_TV_STATE: TvBridgeState = {
  host: null,
  status: 'disconnected',
  powered: null,
  volume: null,
  currentApp: null,
  paired: false,
  lastError: null,
  updatedAt: Date.now(),
};

export function getDefaultTvWsUrl(): string {
  if (typeof window === 'undefined') return 'ws://localhost:3000/tv-ws';
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/tv-ws`;
}

class AndroidTvWebSocketClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<(snapshot: TvClientSnapshot) => void>();
  private snapshot: TvClientSnapshot = {
    wsStatus: 'disconnected',
    bridgeUrl: getDefaultTvWsUrl(),
    tvState: { ...DEFAULT_TV_STATE },
    lastAck: null,
    error: null,
  };
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pendingAuthToken: string | undefined;
  private lastVoiceSignature = '';
  private lastVoiceTimestamp = 0;

  subscribe(listener: (snapshot: TvClientSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): TvClientSnapshot {
    return {
      ...this.snapshot,
      tvState: { ...this.snapshot.tvState },
    };
  }

  private emit(patch: Partial<TvClientSnapshot>) {
    this.snapshot = {
      ...this.snapshot,
      ...patch,
    };
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  connectBridge(bridgeUrl?: string, authToken?: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const targetUrl = (bridgeUrl || this.snapshot.bridgeUrl || getDefaultTvWsUrl()).trim();
      this.pendingAuthToken = authToken?.trim() || undefined;

      if (this.ws) {
        try {
          this.ws.close();
        } catch {
          // ignore
        }
        this.ws = null;
      }
      if (this.pingTimer) {
        clearInterval(this.pingTimer);
        this.pingTimer = null;
      }

      this.emit({
        wsStatus: 'connecting',
        bridgeUrl: targetUrl,
        error: null,
      });

      let wsUrlWithToken = targetUrl;
      if (this.pendingAuthToken && !targetUrl.includes('token=')) {
        const sep = targetUrl.includes('?') ? '&' : '?';
        wsUrlWithToken = `${targetUrl}${sep}token=${encodeURIComponent(this.pendingAuthToken)}`;
      }

      let resolved = false;
      try {
        const ws = new WebSocket(wsUrlWithToken);
        this.ws = ws;

        ws.onopen = () => {
          this.emit({ wsStatus: 'connected', error: null });
          if (this.pendingAuthToken) {
            ws.send(JSON.stringify({ type: 'auth', token: this.pendingAuthToken }));
          } else {
            ws.send(JSON.stringify({ type: 'get_status' }));
          }

          this.pingTimer = setInterval(() => {
            if (this.ws && this.ws.readyState === WebSocket.OPEN) {
              try {
                this.ws.send(JSON.stringify({ type: 'ping' }));
              } catch {
                // ignore
              }
            }
          }, 15000);

          if (!resolved) {
            resolved = true;
            resolve();
          }
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data);
            if (msg.type === 'status' && msg.state) {
              this.emit({
                tvState: msg.state,
                error: msg.state.lastError || null,
              });
            } else if (msg.type === 'authenticated' && msg.state) {
              this.emit({
                tvState: msg.state,
                error: msg.state.lastError || null,
              });
            } else if (msg.type === 'pairing_required') {
              this.emit({
                tvState: {
                  ...this.snapshot.tvState,
                  host: msg.host || this.snapshot.tvState.host,
                  status: 'pairing_required',
                },
                lastAck: msg.message || 'Enter the pairing code shown on your Android TV.',
              });
            } else if (msg.type === 'command_ack') {
              this.emit({
                lastAck: msg.result?.command
                  ? `Command executed: ${msg.result.command}`
                  : msg.result?.targetUrl
                  ? `Launched: ${msg.result.targetUrl}`
                  : `Action complete: ${msg.result?.action || 'ok'}`,
                error: null,
              });
            } else if (msg.type === 'error') {
              this.emit({ error: msg.error || 'Android TV bridge error' });
            }
          } catch {
            // ignore non-json
          }
        };

        ws.onerror = () => {
          const errMsg = `Unable to reach WebSocket bridge at ${targetUrl}`;
          this.emit({ wsStatus: 'error', error: errMsg });
          if (!resolved) {
            resolved = true;
            reject(new Error(errMsg));
          }
        };

        ws.onclose = () => {
          if (this.pingTimer) {
            clearInterval(this.pingTimer);
            this.pingTimer = null;
          }
          if (this.snapshot.wsStatus !== 'error') {
            this.emit({ wsStatus: 'disconnected' });
          }
        };
      } catch (err: any) {
        const msg = err?.message || 'Invalid WebSocket URL';
        this.emit({ wsStatus: 'error', error: msg });
        if (!resolved) {
          resolved = true;
          reject(new Error(msg));
        }
      }
    });
  }

  disconnectBridge() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.emit({ wsStatus: 'disconnected' });
  }

  private sendPayload(payload: Record<string, any>): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.ws.send(
      JSON.stringify({
        ...payload,
        requestId: 'tv-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      })
    );
    return true;
  }

  async connectTv(host: string, options?: { pairingPort?: number; remotePort?: number; forceRepair?: boolean }) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      await this.connectBridge(this.snapshot.bridgeUrl, this.pendingAuthToken);
    }
    this.sendPayload({
      type: 'connect',
      host,
      pairingPort: options?.pairingPort,
      remotePort: options?.remotePort,
      forceRepair: options?.forceRepair,
    });
  }

  submitPairingCode(code: string) {
    return this.sendPayload({ type: 'pair', code });
  }

  disconnectTv() {
    return this.sendPayload({ type: 'disconnect' });
  }

  async sendCommand(
    payload: TvCommandPayload,
    options?: { dedupeMs?: number }
  ): Promise<boolean> {
    const dedupeMs = options?.dedupeMs ?? 0;
    const signature = JSON.stringify([
      payload.type || '',
      payload.command || '',
      payload.keyCode || '',
      payload.app || '',
      payload.appLink || '',
      payload.channel || '',
      payload.steps || '',
    ]);
    const now = Date.now();
    if (
      dedupeMs > 0 &&
      signature === this.lastVoiceSignature &&
      now - this.lastVoiceTimestamp < dedupeMs
    ) {
      return true;
    }
    if (dedupeMs > 0) {
      this.lastVoiceSignature = signature;
      this.lastVoiceTimestamp = now;
    }

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      try {
        await this.connectBridge(this.snapshot.bridgeUrl, this.pendingAuthToken);
      } catch {
        return false;
      }
    }
    const { label: _ignoredLabel, ...wirePayload } = payload;
    return this.sendPayload({
      type: wirePayload.type || (wirePayload.app || wirePayload.appLink ? 'app' : wirePayload.keyCode ? 'key' : 'command'),
      ...wirePayload,
    });
  }
}

export const androidTvClient = new AndroidTvWebSocketClient();

export interface DetectTvIntentOptions {
  assumeTvContext?: boolean;
}

const TV_CONTEXT_REGEX = /\b(android tv|google tv|smart tv|television|tv|telly)\b/;

/**
 * Parse natural language voice/chat commands aimed at controlling the Android TV.
 * When `assumeTvContext` is true (inside the TV Remote Voice Listener), commands work
 * directly without needing to repeat the word "TV".
 */
export function detectTvIntent(
  text: string,
  options: DetectTvIntentOptions = {}
): TvCommandPayload | null {
  if (!text) return null;
  const clean = text
    .toLowerCase()
    .replace(/[.,!?;:'"]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return null;

  const assumeTvContext = Boolean(options.assumeTvContext);
  const mentionsTv = TV_CONTEXT_REGEX.test(clean);

  if (!assumeTvContext && !mentionsTv) return null;

  // Do not hijack modal-opening requests like "open tv remote"
  if (
    !assumeTvContext &&
    (clean.includes('tv remote') ||
      clean.includes('android tv remote') ||
      clean.includes('remote control') ||
      clean.includes('show remote') ||
      clean.includes('open remote'))
  ) {
    return null;
  }

  // App Launches
  if (clean.includes('youtube')) return { type: 'app', app: 'youtube', label: 'Open YouTube' };
  if (clean.includes('netflix')) return { type: 'app', app: 'netflix', label: 'Open Netflix' };
  if (clean.includes('prime video') || clean.includes('amazon prime') || (assumeTvContext && /\bprime\b/.test(clean))) {
    return { type: 'app', app: 'prime', label: 'Open Prime Video' };
  }
  if (clean.includes('disney')) return { type: 'app', app: 'disney', label: 'Open Disney+' };
  if (clean.includes('spotify')) return { type: 'app', app: 'spotify', label: 'Open Spotify' };
  if (clean.includes('plex')) return { type: 'app', app: 'plex', label: 'Open Plex' };
  if (clean.includes('twitch')) return { type: 'app', app: 'twitch', label: 'Open Twitch' };
  if (clean.includes('hulu')) return { type: 'app', app: 'hulu', label: 'Open Hulu' };
  if (clean.includes('hbo max') || /\b(?:open|launch|start|switch to)\s+max\b/.test(clean)) {
    return { type: 'app', app: 'max', label: 'Open Max' };
  }
  if (clean.includes('apple tv')) return { type: 'app', app: 'appletv', label: 'Open Apple TV' };

  // Power / Wake / Sleep
  if (
    clean.includes('turn off') ||
    clean.includes('power off') ||
    clean.includes('switch off') ||
    clean.includes('shut down') ||
    (assumeTvContext && (clean === 'power' || clean === 'off'))
  ) {
    return { type: 'command', command: 'power', label: 'Power Toggle' };
  }
  if (clean.includes('turn on') || clean.includes('power on') || clean.includes('wake')) {
    return { type: 'command', command: 'wakeup', label: 'Wake TV' };
  }
  if (/\bsleep\b/.test(clean)) {
    return { type: 'command', command: 'sleep', label: 'Sleep TV' };
  }

  // Audio / Volume
  if (/\bunmute\b/.test(clean)) {
    return { type: 'command', command: 'mute', label: 'Unmute TV' };
  }
  if (/\b(mute|silence)\b/.test(clean)) {
    return { type: 'command', command: 'mute', label: 'Mute TV' };
  }
  if (
    clean.includes('volume up') ||
    clean.includes('vol up') ||
    clean.includes('volume plus') ||
    clean.includes('increase volume') ||
    clean.includes('raise volume') ||
    clean.includes('louder') ||
    clean.includes('turn up') ||
    (assumeTvContext && clean === 'volume +')
  ) {
    const stepMatch = clean.match(/\b(\d+)\b/);
    const steps = stepMatch ? Math.max(1, Math.min(10, Number(stepMatch[1]))) : 2;
    return { type: 'command', command: 'volume_up', steps, label: `Volume Up (+${steps})` };
  }
  if (
    clean.includes('volume down') ||
    clean.includes('vol down') ||
    clean.includes('volume minus') ||
    clean.includes('decrease volume') ||
    clean.includes('lower volume') ||
    clean.includes('quieter') ||
    clean.includes('softer') ||
    clean.includes('turn down') ||
    (assumeTvContext && clean === 'volume -')
  ) {
    const stepMatch = clean.match(/\b(\d+)\b/);
    const steps = stepMatch ? Math.max(1, Math.min(10, Number(stepMatch[1]))) : 2;
    return { type: 'command', command: 'volume_down', steps, label: `Volume Down (-${steps})` };
  }

  // Media Transport
  if (clean.includes('play pause') || clean.includes('play and pause') || clean.includes('toggle play')) {
    return { type: 'command', command: 'play_pause', label: 'Play / Pause' };
  }
  if (/\b(pause|freeze)\b/.test(clean)) {
    return { type: 'command', command: 'pause', label: 'Pause' };
  }
  if (/\b(play|resume|unpause)\b/.test(clean)) {
    return { type: 'command', command: 'play', label: 'Play' };
  }
  if (/\bstop\b/.test(clean)) {
    return { type: 'command', command: 'stop', label: 'Stop' };
  }
  if (clean.includes('rewind') || clean.includes('skip back')) {
    return { type: 'command', command: 'rewind', label: 'Rewind' };
  }
  if (clean.includes('fast forward') || clean.includes('skip forward') || (assumeTvContext && /\bforward\b/.test(clean))) {
    return { type: 'command', command: 'fast_forward', label: 'Fast Forward' };
  }
  if (/\bnext\b/.test(clean) && !clean.includes('channel')) {
    return { type: 'command', command: 'next', label: 'Next Track / Episode' };
  }
  if (/\b(previous|prev)\b/.test(clean) && !clean.includes('channel')) {
    return { type: 'command', command: 'previous', label: 'Previous Track / Episode' };
  }

  // HDMI Inputs & Channels
  if (clean.includes('hdmi 1') || clean.includes('hdmi1') || clean.includes('hdmi one')) {
    return { type: 'command', command: 'hdmi_1', label: 'Switch to HDMI 1' };
  }
  if (clean.includes('hdmi 2') || clean.includes('hdmi2') || clean.includes('hdmi two') || clean.includes('hdmi to')) {
    return { type: 'command', command: 'hdmi_2', label: 'Switch to HDMI 2' };
  }
  if (clean.includes('hdmi 3') || clean.includes('hdmi3') || clean.includes('hdmi three')) {
    return { type: 'command', command: 'hdmi_3', label: 'Switch to HDMI 3' };
  }
  if (clean.includes('hdmi 4') || clean.includes('hdmi4') || clean.includes('hdmi four') || clean.includes('hdmi for')) {
    return { type: 'command', command: 'hdmi_4', label: 'Switch to HDMI 4' };
  }
  if (/\b(input|source)\b/.test(clean)) {
    return { type: 'command', command: 'input', label: 'Cycle TV Input' };
  }
  if (clean.includes('channel up') || clean.includes('next channel')) {
    return { type: 'command', command: 'channel_up', label: 'Channel Up' };
  }
  if (clean.includes('channel down') || clean.includes('previous channel')) {
    return { type: 'command', command: 'channel_down', label: 'Channel Down' };
  }

  const chanMatch = clean.match(/channel\s+(\d{1,4})/);
  if (chanMatch) {
    return { type: 'command', channel: chanMatch[1], label: `Tune Channel ${chanMatch[1]}` };
  }

  // System Navigation & D-Pad
  if (/\bhome\b/.test(clean)) return { type: 'command', command: 'home', label: 'Go Home' };
  if (/\b(go back|back|return)\b/.test(clean)) return { type: 'command', command: 'back', label: 'Back' };
  if (clean.includes('all apps') || clean.includes('show apps') || (assumeTvContext && /\bapps\b/.test(clean))) {
    return { type: 'command', command: 'all_apps', label: 'All Apps' };
  }
  if (/\bmenu\b/.test(clean)) return { type: 'command', command: 'menu', label: 'Menu' };
  if (/\bsettings\b/.test(clean)) return { type: 'command', command: 'settings', label: 'Settings' };
  if (/\binfo\b/.test(clean)) return { type: 'command', command: 'info', label: 'Program Info' };
  if (/\b(captions|subtitles|subtitle|closed caption)\b/.test(clean)) {
    return { type: 'command', command: 'captions', label: 'Toggle Captions' };
  }
  if (/\bsearch\b/.test(clean)) return { type: 'command', command: 'search', label: 'TV Search' };
  if (/\b(ok|okay|select|enter|confirm|click)\b/.test(clean)) {
    return { type: 'command', command: 'ok', label: 'Select / OK' };
  }

  if (
    /\b(scroll up|move up|navigate up|go up|press up|swipe up)\b/.test(clean) ||
    (assumeTvContext && /\bup\b/.test(clean))
  ) {
    return { type: 'command', command: 'up', label: 'Navigate Up' };
  }
  if (
    /\b(scroll down|move down|navigate down|go down|press down|swipe down)\b/.test(clean) ||
    (assumeTvContext && /\bdown\b/.test(clean))
  ) {
    return { type: 'command', command: 'down', label: 'Navigate Down' };
  }
  if (
    /\b(scroll left|move left|navigate left|go left|press left|swipe left)\b/.test(clean) ||
    (assumeTvContext && /\bleft\b/.test(clean))
  ) {
    return { type: 'command', command: 'left', label: 'Navigate Left' };
  }
  if (
    /\b(scroll right|move right|navigate right|go right|press right|swipe right)\b/.test(clean) ||
    (assumeTvContext && /\bright\b/.test(clean))
  ) {
    return { type: 'command', command: 'right', label: 'Navigate Right' };
  }

  return null;
}

/**
 * Splits chained voice commands (e.g. "go home and open netflix" or "volume up 3 and mute the tv")
 * into an ordered sequence of Android TV commands.
 */
export function parseTvVoiceCommands(
  text: string,
  options: DetectTvIntentOptions = {}
): TvCommandPayload[] {
  if (!text) return [];
  const clean = text
    .toLowerCase()
    .replace(/[.,!?;:'"]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return [];

  const assumeTvContext = Boolean(options.assumeTvContext);
  const mentionsTv = TV_CONTEXT_REGEX.test(clean);
  if (!assumeTvContext && !mentionsTv) return [];

  // Keep "play and pause" intact as a single command
  if (/\band\s+then\b|\bthen\b|\band\b/.test(clean) && !clean.includes('play and pause')) {
    const parts = clean
      .split(/\b(?:and then|then|and)\b/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 1) {
      const resolved = parts
        .map((part) => detectTvIntent(part, { assumeTvContext: true }))
        .filter((cmd): cmd is TvCommandPayload => Boolean(cmd));
      if (resolved.length > 0) {
        return resolved;
      }
    }
  }

  const single = detectTvIntent(clean, options);
  return single ? [single] : [];
}
