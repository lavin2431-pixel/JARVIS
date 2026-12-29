import fs from 'fs';
import net from 'net';
import path from 'path';
import crypto from 'crypto';
import type http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { AndroidRemote, RemoteKeyCode, RemoteDirection } from 'androidtv-remote';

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

const DATA_DIR = path.resolve(process.cwd(), 'data');
const CERT_STORE_FILE = path.join(DATA_DIR, 'android-tv-certs.json');

export const TV_APP_LINKS: Record<string, string> = {
  youtube: 'https://www.youtube.com',
  netflix: 'https://www.netflix.com',
  prime: 'https://app.primevideo.com',
  primevideo: 'https://app.primevideo.com',
  disney: 'https://www.disneyplus.com',
  disneyplus: 'https://www.disneyplus.com',
  spotify: 'https://open.spotify.com',
  plex: 'https://app.plex.tv',
  twitch: 'https://www.twitch.tv',
  hulu: 'https://www.hulu.com',
  max: 'https://play.max.com',
  appletv: 'https://tv.apple.com',
};

const COMMAND_KEY_MAP: Record<string, number> = {
  power: RemoteKeyCode.KEYCODE_POWER,
  sleep: RemoteKeyCode.KEYCODE_SLEEP,
  wakeup: RemoteKeyCode.KEYCODE_WAKEUP,
  wake: RemoteKeyCode.KEYCODE_WAKEUP,
  home: RemoteKeyCode.KEYCODE_HOME,
  back: RemoteKeyCode.KEYCODE_BACK,
  up: RemoteKeyCode.KEYCODE_DPAD_UP,
  down: RemoteKeyCode.KEYCODE_DPAD_DOWN,
  left: RemoteKeyCode.KEYCODE_DPAD_LEFT,
  right: RemoteKeyCode.KEYCODE_DPAD_RIGHT,
  ok: RemoteKeyCode.KEYCODE_DPAD_CENTER,
  select: RemoteKeyCode.KEYCODE_DPAD_CENTER,
  enter: RemoteKeyCode.KEYCODE_DPAD_CENTER,
  center: RemoteKeyCode.KEYCODE_DPAD_CENTER,
  volume_up: RemoteKeyCode.KEYCODE_VOLUME_UP,
  vol_up: RemoteKeyCode.KEYCODE_VOLUME_UP,
  volume_down: RemoteKeyCode.KEYCODE_VOLUME_DOWN,
  vol_down: RemoteKeyCode.KEYCODE_VOLUME_DOWN,
  mute: RemoteKeyCode.KEYCODE_MUTE,
  unmute: RemoteKeyCode.KEYCODE_MUTE,
  play_pause: RemoteKeyCode.KEYCODE_MEDIA_PLAY_PAUSE,
  playpause: RemoteKeyCode.KEYCODE_MEDIA_PLAY_PAUSE,
  play: RemoteKeyCode.KEYCODE_MEDIA_PLAY,
  pause: RemoteKeyCode.KEYCODE_MEDIA_PAUSE,
  stop: RemoteKeyCode.KEYCODE_MEDIA_STOP,
  next: RemoteKeyCode.KEYCODE_MEDIA_NEXT,
  previous: RemoteKeyCode.KEYCODE_MEDIA_PREVIOUS,
  prev: RemoteKeyCode.KEYCODE_MEDIA_PREVIOUS,
  rewind: RemoteKeyCode.KEYCODE_MEDIA_REWIND,
  fast_forward: RemoteKeyCode.KEYCODE_MEDIA_FAST_FORWARD,
  forward: RemoteKeyCode.KEYCODE_MEDIA_FAST_FORWARD,
  channel_up: RemoteKeyCode.KEYCODE_CHANNEL_UP,
  channel_down: RemoteKeyCode.KEYCODE_CHANNEL_DOWN,
  menu: RemoteKeyCode.KEYCODE_MENU,
  settings: RemoteKeyCode.KEYCODE_SETTINGS,
  search: RemoteKeyCode.KEYCODE_SEARCH,
  input: RemoteKeyCode.KEYCODE_TV_INPUT,
  hdmi_1: RemoteKeyCode.KEYCODE_TV_INPUT_HDMI_1,
  hdmi_2: RemoteKeyCode.KEYCODE_TV_INPUT_HDMI_2,
  hdmi_3: RemoteKeyCode.KEYCODE_TV_INPUT_HDMI_3,
  hdmi_4: RemoteKeyCode.KEYCODE_TV_INPUT_HDMI_4,
  apps: RemoteKeyCode.KEYCODE_ALL_APPS,
  all_apps: RemoteKeyCode.KEYCODE_ALL_APPS,
  info: RemoteKeyCode.KEYCODE_INFO,
  captions: RemoteKeyCode.KEYCODE_CAPTIONS,
  subtitles: RemoteKeyCode.KEYCODE_CAPTIONS,
  '0': RemoteKeyCode.KEYCODE_0,
  '1': RemoteKeyCode.KEYCODE_1,
  '2': RemoteKeyCode.KEYCODE_2,
  '3': RemoteKeyCode.KEYCODE_3,
  '4': RemoteKeyCode.KEYCODE_4,
  '5': RemoteKeyCode.KEYCODE_5,
  '6': RemoteKeyCode.KEYCODE_6,
  '7': RemoteKeyCode.KEYCODE_7,
  '8': RemoteKeyCode.KEYCODE_8,
  '9': RemoteKeyCode.KEYCODE_9,
};

function isValidHost(host: string): boolean {
  if (!host || typeof host !== 'string') return false;
  const trimmed = host.trim();
  if (trimmed.length < 2 || trimmed.length > 253) return false;
  return /^[a-zA-Z0-9.-]+$/.test(trimmed) || /^[a-fA-F0-9:]+$/.test(trimmed);
}

function isValidPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

function isPrivateLanHost(host: string): boolean {
  const h = String(host || '').trim().toLowerCase();
  if (!h) return false;
  if (h === 'localhost' || h.endsWith('.local')) return true;
  if (/^10\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  if (/^127\./.test(h)) return true;
  if (/^169\.254\./.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function probeTcpReachability(
  host: string,
  port: number,
  timeoutMs = 2800
): Promise<{ ok: boolean; code?: string; message?: string }> {
  return new Promise((resolve) => {
    let settled = false;
    const socket = net.createConnection({ host, port });

    const finish = (result: { ok: boolean; code?: string; message?: string }) => {
      if (settled) return;
      settled = true;
      try {
        socket.removeAllListeners();
        socket.destroy();
      } catch {
        // ignore
      }
      resolve(result);
    };

    socket.setTimeout(timeoutMs);

    socket.once('connect', () => {
      finish({ ok: true });
    });

    socket.once('timeout', () => {
      finish({
        ok: false,
        code: 'ETIMEDOUT',
        message: `Connection timed out reaching ${host}:${port}`,
      });
    });

    socket.once('error', (err: NodeJS.ErrnoException) => {
      finish({
        ok: false,
        code: err?.code || 'ERR_NETWORK',
        message: err?.message || `Unable to connect to ${host}:${port}`,
      });
    });
  });
}

function isValidAppLink(urlStr: string): boolean {
  if (!urlStr || typeof urlStr !== 'string') return false;
  try {
    const parsed = new URL(urlStr.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'market:';
  } catch {
    return false;
  }
}

function readCertStore(): Record<string, { key: string; cert: string; savedAt: number }> {
  try {
    if (!fs.existsSync(CERT_STORE_FILE)) return {};
    return JSON.parse(fs.readFileSync(CERT_STORE_FILE, 'utf-8')) || {};
  } catch {
    return {};
  }
}

function saveHostCert(host: string, cert: { key?: string; cert?: string }): void {
  if (!host || !cert?.key || !cert?.cert) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const store = readCertStore();
    store[host] = { key: cert.key, cert: cert.cert, savedAt: Date.now() };
    fs.writeFileSync(CERT_STORE_FILE, JSON.stringify(store, null, 2));
  } catch (err: any) {
    console.warn('[TV Service] Could not persist cert:', err?.message);
  }
}

function clearHostCert(host: string): void {
  try {
    const store = readCertStore();
    if (store[host]) {
      delete store[host];
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(CERT_STORE_FILE, JSON.stringify(store, null, 2));
    }
  } catch {
    // ignore
  }
}

interface AuthenticatedWebSocket extends WebSocket {
  isAuthenticated?: boolean;
}

class AndroidTvBridgeService {
  private androidRemote: AndroidRemote | null = null;
  private wss: WebSocketServer | null = null;
  private connectAttemptId = 0;
  private handshakeTimer: ReturnType<typeof setTimeout> | null = null;
  private tvState: TvBridgeState = {
    host: process.env.TV_HOST?.trim() || null,
    status: 'disconnected',
    powered: null,
    volume: null,
    currentApp: null,
    paired: false,
    lastError: null,
    updatedAt: Date.now(),
  };

  private getBridgeToken(): string {
    return (process.env.TV_BRIDGE_TOKEN || '').trim();
  }

  private tokenMatches(provided?: string): boolean {
    const expected = this.getBridgeToken();
    if (!expected) return true;
    if (!provided || typeof provided !== 'string') return false;
    const a = Buffer.from(expected);
    const b = Buffer.from(provided.trim());
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  getState(): TvBridgeState {
    return { ...this.tvState };
  }

  private broadcast(payload: any): void {
    if (!this.wss) return;
    const bridgeToken = this.getBridgeToken();
    const serialized = JSON.stringify(payload);
    for (const client of this.wss.clients as Set<AuthenticatedWebSocket>) {
      if (client.readyState === WebSocket.OPEN && (!bridgeToken || client.isAuthenticated)) {
        client.send(serialized);
      }
    }
  }

  private updateState(patch: Partial<TvBridgeState>): void {
    Object.assign(this.tvState, patch, { updatedAt: Date.now() });
    this.broadcast({ type: 'status', state: this.getState() });
  }

  private clearHandshakeTimer(): void {
    if (this.handshakeTimer) {
      clearTimeout(this.handshakeTimer);
      this.handshakeTimer = null;
    }
  }

  private safeStopRemote(remote: AndroidRemote | null): void {
    if (!remote) return;
    try {
      const r = remote as any;
      if (r.pairingManager?.client && typeof r.pairingManager.client.destroy === 'function') {
        r.pairingManager.client.destroy();
      }
      if (r.remoteManager && typeof r.remoteManager.stop === 'function') {
        r.remoteManager.stop();
      }
    } catch {
      // ignore teardown issues during aborted pairing
    }
  }

  private formatUnreachableError(host: string, port: number, code?: string): string {
    if (code === 'ECONNREFUSED') {
      return `Connection refused by ${host}:${port} (ECONNREFUSED). Ensure your Android TV is powered on and Android TV Remote Service is active.`;
    }
    if (isPrivateLanHost(host)) {
      return `Cannot reach local Wi-Fi IP ${host}:${port} from the cloud server (${code || 'ETIMEDOUT'}). Switch Bridge Mode to "Local Bridge URL" and run scripts/android-tv-ws-server.mjs on your home Wi-Fi.`;
    }
    return `Unable to connect to Android TV at ${host}:${port} (${code || 'ETIMEDOUT'}). Verify the TV IP address and firewall ports 6466/6467.`;
  }

  disconnect(): TvBridgeState {
    this.connectAttemptId++;
    this.clearHandshakeTimer();
    if (this.androidRemote) {
      this.safeStopRemote(this.androidRemote);
      this.androidRemote = null;
    }
    this.updateState({
      status: 'disconnected',
      lastError: null,
    });
    return this.getState();
  }

  async connect(
    host: string,
    options: { pairingPort?: number; remotePort?: number; serviceName?: string; forceRepair?: boolean } = {}
  ): Promise<TvBridgeState> {
    const cleanHost = String(host || '').trim();
    if (!isValidHost(cleanHost)) {
      throw new Error('Invalid Android TV IP address or hostname.');
    }

    const pairingPort = Number(options.pairingPort || process.env.TV_PAIRING_PORT || 6467);
    const remotePort = Number(options.remotePort || process.env.TV_REMOTE_PORT || 6466);
    if (!isValidPort(pairingPort) || !isValidPort(remotePort)) {
      throw new Error('Invalid TV pairing or remote port.');
    }

    const serviceName = String(options.serviceName || process.env.TV_SERVICE_NAME || 'J.A.R.V.I.S.').slice(0, 64);
    const attemptId = ++this.connectAttemptId;
    this.clearHandshakeTimer();

    if (this.androidRemote) {
      this.safeStopRemote(this.androidRemote);
      this.androidRemote = null;
    }

    const certStore = readCertStore();
    const savedCert = options.forceRepair ? undefined : certStore[cleanHost];
    const hasCert = Boolean(savedCert?.key && savedCert?.cert);
    const probePort = hasCert ? remotePort : pairingPort;

    this.updateState({
      host: cleanHost,
      status: 'connecting',
      paired: hasCert,
      lastError: null,
    });

    // Fast pre-flight TCP reachability probe prevents 127s OS ETIMEDOUT hangs & unhandled library stderr traces
    const probe = await probeTcpReachability(cleanHost, probePort, 2800);
    if (attemptId !== this.connectAttemptId) {
      return this.getState();
    }

    if (!probe.ok) {
      const friendlyError = this.formatUnreachableError(cleanHost, probePort, probe.code);
      this.updateState({
        host: cleanHost,
        status: 'error',
        paired: hasCert,
        lastError: friendlyError,
      });
      this.broadcast({ type: 'error', error: friendlyError });
      return this.getState();
    }

    const remote = new AndroidRemote(cleanHost, {
      pairing_port: pairingPort,
      remote_port: remotePort,
      service_name: serviceName,
      cert: hasCert && savedCert ? { key: savedCert.key, cert: savedCert.cert } : {},
    });

    this.androidRemote = remote;

    this.handshakeTimer = setTimeout(() => {
      if (attemptId !== this.connectAttemptId) return;
      if (this.tvState.status === 'connecting') {
        this.safeStopRemote(remote);
        if (this.androidRemote === remote) this.androidRemote = null;
        const msg = this.formatUnreachableError(cleanHost, probePort, 'ETIMEDOUT');
        this.updateState({ status: 'error', lastError: msg });
        this.broadcast({ type: 'error', error: msg });
      }
    }, 15000);

    remote.on('secret', () => {
      if (attemptId !== this.connectAttemptId) return;
      this.clearHandshakeTimer();
      this.updateState({
        status: 'pairing_required',
        paired: false,
        lastError: null,
      });
      this.broadcast({
        type: 'pairing_required',
        host: cleanHost,
        message: 'Enter the 6-character pairing PIN displayed on your Android TV screen.',
      });
    });

    remote.on('powered', (powered: boolean) => {
      if (attemptId !== this.connectAttemptId) return;
      this.updateState({ powered: Boolean(powered) });
    });

    remote.on('volume', (volume: TvVolumeState) => {
      if (attemptId !== this.connectAttemptId) return;
      this.updateState({ volume });
    });

    remote.on('current_app', (currentApp: string) => {
      if (attemptId !== this.connectAttemptId) return;
      this.updateState({ currentApp });
    });

    remote.on('ready', () => {
      if (attemptId !== this.connectAttemptId) return;
      this.clearHandshakeTimer();
      const cert = remote.getCertificate();
      saveHostCert(cleanHost, cert);
      this.updateState({
        host: cleanHost,
        status: 'connected',
        paired: true,
        lastError: null,
      });
    });

    remote.on('unpaired', () => {
      if (attemptId !== this.connectAttemptId) return;
      this.clearHandshakeTimer();
      clearHostCert(cleanHost);
      this.updateState({
        status: 'disconnected',
        paired: false,
        lastError: 'TV pairing certificate revoked or expired. Re-pair required.',
      });
    });

    remote.on('error', (err: any) => {
      if (attemptId !== this.connectAttemptId) return;
      this.clearHandshakeTimer();
      const rawMsg = err?.error ? JSON.stringify(err.error) : err?.message || String(err);
      const friendly = rawMsg.includes('ETIMEDOUT') || rawMsg.includes('EHOSTUNREACH')
        ? this.formatUnreachableError(cleanHost, probePort, 'ETIMEDOUT')
        : rawMsg;
      this.updateState({ status: 'error', lastError: friendly });
    });

    remote.start().catch((err: any) => {
      if (attemptId !== this.connectAttemptId) return;
      this.clearHandshakeTimer();
      const rawMsg = err?.message || String(err);
      const friendly = rawMsg.includes('ETIMEDOUT') || rawMsg.includes('EHOSTUNREACH')
        ? this.formatUnreachableError(cleanHost, probePort, 'ETIMEDOUT')
        : rawMsg;
      this.updateState({
        status: 'error',
        lastError: friendly,
      });
    });

    return this.getState();
  }

  sendPairingCode(code: string): boolean {
    if (!this.androidRemote) {
      throw new Error('No active pairing session. Connect to a TV host first.');
    }
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!/^[A-F0-9]{4,8}$/.test(cleanCode)) {
      throw new Error('Pairing code must be the hexadecimal PIN shown on your TV.');
    }
    const accepted = this.androidRemote.sendCode(cleanCode);
    if (accepted === false) {
      throw new Error('Pairing code rejected by TV checksum verification.');
    }
    return true;
  }

  async executeCommand(msg: {
    type?: string;
    command?: string;
    keyCode?: string;
    direction?: string;
    app?: string;
    appLink?: string;
    url?: string;
    channel?: string;
    steps?: number;
  }): Promise<{ action: string; [key: string]: any }> {
    if (!this.androidRemote || this.tvState.status !== 'connected') {
      throw new Error(
        'Built-in server has no connected Android TV. Connect your TV IP in the Android TV Remote console (or run scripts/android-tv-ws-server.mjs on your local Wi-Fi).'
      );
    }

    const directionName = String(msg.direction || 'SHORT').toUpperCase();
    const direction =
      RemoteDirection[directionName] !== undefined
        ? RemoteDirection[directionName]
        : RemoteDirection.SHORT;

    if (msg.type === 'app' || msg.app || msg.appLink || msg.url) {
      const appKey = String(msg.app || '').trim().toLowerCase().replace(/\s+/g, '');
      const targetUrl = msg.appLink || msg.url || TV_APP_LINKS[appKey];
      if (!targetUrl || !isValidAppLink(targetUrl)) {
        throw new Error(`Unsupported or invalid TV app link: ${msg.app || msg.appLink || ''}`);
      }
      this.androidRemote.sendAppLink(targetUrl);
      return { action: 'app', targetUrl };
    }

    if (msg.channel) {
      const digits = String(msg.channel).replace(/[^0-9]/g, '');
      if (!digits) throw new Error('Channel number must contain digits.');
      for (const d of digits) {
        this.androidRemote.sendKey(COMMAND_KEY_MAP[d], RemoteDirection.SHORT);
        await new Promise((r) => setTimeout(r, 120));
      }
      return { action: 'channel', channel: digits };
    }

    if (msg.keyCode) {
      const rawKey = String(msg.keyCode).trim().toUpperCase();
      const resolvedKey =
        RemoteKeyCode[rawKey] !== undefined
          ? RemoteKeyCode[rawKey]
          : RemoteKeyCode[`KEYCODE_${rawKey}`];
      if (resolvedKey === undefined) {
        throw new Error(`Unknown RemoteKeyCode: ${rawKey}`);
      }
      this.androidRemote.sendKey(resolvedKey, direction);
      return { action: 'key', keyCode: rawKey, direction: directionName };
    }

    const cmd = String(msg.command || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (!cmd) {
      throw new Error('Missing command or keyCode.');
    }

    if (TV_APP_LINKS[cmd]) {
      this.androidRemote.sendAppLink(TV_APP_LINKS[cmd]);
      return { action: 'app', targetUrl: TV_APP_LINKS[cmd] };
    }

    if (cmd === 'power') {
      this.androidRemote.sendPower();
      return { action: 'command', command: 'power' };
    }

    const keyCode = COMMAND_KEY_MAP[cmd];
    if (keyCode === undefined) {
      throw new Error(`Unsupported TV command: ${cmd}`);
    }

    const steps = Math.max(1, Math.min(15, Number(msg.steps) || 1));
    for (let i = 0; i < steps; i++) {
      this.androidRemote.sendKey(keyCode, direction);
      if (steps > 1 && i < steps - 1) {
        await new Promise((r) => setTimeout(r, 90));
      }
    }
    return { action: 'command', command: cmd, steps };
  }

  createWebSocketServer(): WebSocketServer {
    const wss = new WebSocketServer({ noServer: true });
    this.wss = wss;

    wss.on('connection', (ws: AuthenticatedWebSocket, req: http.IncomingMessage) => {
      const bridgeToken = this.getBridgeToken();
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      const queryToken = reqUrl.searchParams.get('token') || '';
      const authHeader = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');

      ws.isAuthenticated = !bridgeToken || this.tokenMatches(queryToken || authHeader);

      if (ws.isAuthenticated) {
        ws.send(JSON.stringify({ type: 'status', state: this.getState() }));
      } else {
        ws.send(JSON.stringify({ type: 'auth_required', message: 'Authentication required.' }));
      }

      ws.on('message', async (raw) => {
        let msg: any;
        try {
          msg = JSON.parse(raw.toString());
        } catch {
          ws.send(JSON.stringify({ type: 'error', error: 'Invalid JSON payload.' }));
          return;
        }

        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
          return;
        }

        if (msg.type === 'auth') {
          if (this.tokenMatches(msg.token)) {
            ws.isAuthenticated = true;
            ws.send(JSON.stringify({ type: 'authenticated', state: this.getState() }));
          } else {
            ws.send(JSON.stringify({ type: 'error', error: 'Invalid bridge authentication token.' }));
          }
          return;
        }

        if (bridgeToken && !ws.isAuthenticated) {
          ws.send(JSON.stringify({ type: 'error', error: 'Authentication required.' }));
          return;
        }

        try {
          if (msg.type === 'get_status') {
            ws.send(JSON.stringify({ type: 'status', state: this.getState() }));
            return;
          }

          if (msg.type === 'connect') {
            const state = await this.connect(msg.host || this.tvState.host || '', msg);
            ws.send(JSON.stringify({ type: 'command_ack', requestId: msg.requestId, result: state }));
            return;
          }

          if (msg.type === 'pair') {
            this.sendPairingCode(msg.code);
            ws.send(
              JSON.stringify({ type: 'command_ack', requestId: msg.requestId, result: { action: 'pair_submitted' } })
            );
            return;
          }

          if (msg.type === 'disconnect') {
            const state = this.disconnect();
            ws.send(JSON.stringify({ type: 'command_ack', requestId: msg.requestId, result: state }));
            return;
          }

          if (msg.type === 'command' || msg.type === 'key' || msg.type === 'app' || msg.type === 'power') {
            const result = await this.executeCommand(msg.type === 'power' ? { ...msg, command: 'power' } : msg);
            ws.send(JSON.stringify({ type: 'command_ack', requestId: msg.requestId, result }));
            return;
          }

          ws.send(JSON.stringify({ type: 'error', error: `Unsupported message type: ${msg.type}` }));
        } catch (err: any) {
          ws.send(
            JSON.stringify({
              type: 'error',
              requestId: msg.requestId,
              error: err?.message || 'TV command execution failed.',
            })
          );
        }
      });
    });

    if (this.tvState.host && isValidHost(this.tvState.host)) {
      this.connect(this.tvState.host).catch((err) => {
        console.warn('[TV Service] Auto-connect notice:', err?.message);
      });
    }

    return wss;
  }
}

export const androidTvService = new AndroidTvBridgeService();
