import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';

export type BridgeDeviceType = 'laptop' | 'android';

export interface LaptopAgentInfo {
  connected: boolean;
  deviceType?: BridgeDeviceType;
  hostname: string | null;
  platform: string | null;
  screenWidth: number;
  screenHeight: number;
  cursorX: number;
  cursorY: number;
  activeWindow: string;
  openWindows: string[];
  connectedAt: number | null;
  lastSeenAt: number | null;
  adbConnected?: boolean;
  adbSerial?: string;
  deviceModel?: string;
  androidVersion?: string;
  installedAppCount?: number;
}

export interface LaptopActionLog {
  id: string;
  timestamp: number;
  action: string;
  detail: string;
  ok: boolean;
  cursorX?: number;
  cursorY?: number;
  screenshotDataUrl?: string;
}

interface ConnectedAgentSession {
  ws: WebSocket;
  userEmail: string;
  transport: 'direct' | 'browser_relay';
  info: LaptopAgentInfo;
  pendingRequests: Map<
    string,
    {
      resolve: (data: any) => void;
      reject: (err: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >;
  logs: LaptopActionLog[];
  lastScreenshotDataUrl: string | null;
  lastScreenshotBase64: string | null;
  lastScreenshotMimeType: string | null;
  lastScreenshotAt: number;
}

interface UiSubscriber {
  ws: WebSocket;
  userEmail: string;
}

const TOKENS_FILE = path.resolve('data/laptop_tokens.json');
const DEFAULT_INFO: LaptopAgentInfo = {
  connected: false,
  hostname: null,
  platform: null,
  screenWidth: 1920,
  screenHeight: 1080,
  cursorX: 0,
  cursorY: 0,
  activeWindow: '',
  openWindows: [],
  connectedAt: null,
  lastSeenAt: null,
};

function readTokenStore(): Record<string, { token: string; createdAt: number }> {
  try {
    if (!fs.existsSync(TOKENS_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(TOKENS_FILE, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeTokenStore(store: Record<string, { token: string; createdAt: number }>) {
  try {
    fs.mkdirSync(path.dirname(TOKENS_FILE), { recursive: true });
    fs.writeFileSync(TOKENS_FILE, JSON.stringify(store, null, 2));
  } catch (err: any) {
    console.warn('[Laptop Bridge] Could not persist pairing tokens:', err?.message);
  }
}

function normalizeEmail(email?: string): string {
  return String(email || 'guest.operative@stark.ai').trim().toLowerCase() || 'guest.operative@stark.ai';
}

function sessionKey(email?: string, deviceType: BridgeDeviceType = 'laptop'): string {
  return `${normalizeEmail(email)}::${deviceType === 'android' ? 'android' : 'laptop'}`;
}

class LaptopBridgeService {
  private agentsByEmail = new Map<string, ConnectedAgentSession>();
  private uiSubscribers = new Set<UiSubscriber>();

  getOrCreatePairingToken(email: string): string {
    const cleanEmail = normalizeEmail(email);
    const store = readTokenStore();
    if (store[cleanEmail]?.token && typeof store[cleanEmail].token === 'string') {
      return store[cleanEmail].token;
    }
    const token = crypto.randomBytes(24).toString('hex');
    store[cleanEmail] = { token, createdAt: Date.now() };
    writeTokenStore(store);
    return token;
  }

  rotatePairingToken(email: string): string {
    const cleanEmail = normalizeEmail(email);
    const store = readTokenStore();
    const token = crypto.randomBytes(24).toString('hex');
    store[cleanEmail] = { token, createdAt: Date.now() };
    writeTokenStore(store);

    for (const devType of ['laptop', 'android'] as const) {
      const existing = this.agentsByEmail.get(sessionKey(cleanEmail, devType));
      if (existing) {
        try {
          existing.ws.send(JSON.stringify({ type: 'auth_error', error: 'Pairing token rotated by operator.' }));
          existing.ws.close();
        } catch {}
        this.agentsByEmail.delete(sessionKey(cleanEmail, devType));
        this.broadcastStatus(cleanEmail, false, devType);
      }
    }
    return token;
  }

  resolveEmailByToken(candidateToken: string): string | null {
    const clean = String(candidateToken || '').trim();
    if (!clean || clean.length < 16) return null;
    const candDigest = crypto.createHash('sha256').update(clean).digest();
    const store = readTokenStore();
    for (const [email, rec] of Object.entries(store)) {
      if (!rec?.token) continue;
      const expectedDigest = crypto.createHash('sha256').update(rec.token).digest();
      if (crypto.timingSafeEqual(candDigest, expectedDigest)) {
        return email;
      }
    }
    return null;
  }

  verifyTokenForEmail(email: string, candidateToken?: string): boolean {
    const cleanEmail = normalizeEmail(email);
    const cleanToken = String(candidateToken || '').trim();
    if (!cleanToken || cleanToken.length < 16) return false;
    const expected = this.getOrCreatePairingToken(cleanEmail);
    const candDigest = crypto.createHash('sha256').update(cleanToken).digest();
    const expDigest = crypto.createHash('sha256').update(expected).digest();
    return crypto.timingSafeEqual(candDigest, expDigest);
  }

  getStatus(
    email: string,
    deviceType: BridgeDeviceType = 'laptop'
  ): {
    info: LaptopAgentInfo;
    logs: LaptopActionLog[];
    lastScreenshotDataUrl: string | null;
  } {
    const session = this.agentsByEmail.get(sessionKey(email, deviceType));
    if (!session) {
      return {
        info: {
          ...DEFAULT_INFO,
          deviceType,
          ...(deviceType === 'android'
            ? { platform: 'android', screenWidth: 1080, screenHeight: 2400 }
            : {}),
        },
        logs: [],
        lastScreenshotDataUrl: null,
      };
    }
    return {
      info: { ...session.info, deviceType },
      logs: [...session.logs],
      lastScreenshotDataUrl: session.lastScreenshotDataUrl,
    };
  }

  isAgentConnected(email: string, deviceType: BridgeDeviceType = 'laptop'): boolean {
    const session = this.agentsByEmail.get(sessionKey(email, deviceType));
    if (!session || session.ws.readyState !== WebSocket.OPEN || !session.info.connected) {
      return false;
    }
    if (deviceType === 'android' && session.info.adbConnected === false) {
      return false;
    }
    return true;
  }

  private pushLog(
    email: string,
    entry: Omit<LaptopActionLog, 'id' | 'timestamp'>,
    deviceType: BridgeDeviceType = 'laptop'
  ): LaptopActionLog {
    const cleanEmail = normalizeEmail(email);
    const { screenshotDataUrl: _dropScreenshot, ...cleanEntry } = entry;
    const logItem: LaptopActionLog = {
      id: `${deviceType === 'android' ? 'and' : 'lap'}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      ...cleanEntry,
    };
    const session = this.agentsByEmail.get(sessionKey(cleanEmail, deviceType));
    if (session) {
      session.logs.unshift(logItem);
      if (session.logs.length > 30) session.logs.length = 30;
    }
    this.broadcastToEmail(cleanEmail, {
      type: deviceType === 'android' ? 'android_action_log' : 'laptop_action_log',
      log: logItem,
    });
    return logItem;
  }

  private broadcastToEmail(email: string, payload: Record<string, any>) {
    const cleanEmail = normalizeEmail(email);
    const raw = JSON.stringify(payload);
    for (const sub of this.uiSubscribers) {
      if (sub.userEmail === cleanEmail && sub.ws.readyState === WebSocket.OPEN) {
        try {
          sub.ws.send(raw);
        } catch {}
      }
    }
  }

  private broadcastStatus(
    email: string,
    includeScreenshot = false,
    deviceType: BridgeDeviceType = 'laptop'
  ) {
    const cleanEmail = normalizeEmail(email);
    const session = this.agentsByEmail.get(sessionKey(cleanEmail, deviceType));
    const eventType = deviceType === 'android' ? 'android_status' : 'laptop_status';
    const payload: Record<string, any> = session
      ? {
          type: eventType,
          info: { ...session.info, deviceType },
          logs: session.logs.slice(0, 20),
          ...(includeScreenshot && session.lastScreenshotDataUrl
            ? { lastScreenshotDataUrl: session.lastScreenshotDataUrl }
            : {}),
        }
      : {
          type: eventType,
          info: {
            ...DEFAULT_INFO,
            deviceType,
            ...(deviceType === 'android'
              ? { platform: 'android', screenWidth: 1080, screenHeight: 2400 }
              : {}),
          },
          logs: [],
        };
    this.broadcastToEmail(cleanEmail, payload);
  }

  createWebSocketServer(resolveWsEmail: (reqUrl: URL, authMsg?: any, cookieHeader?: string) => string) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 12 * 1024 * 1024 });

    wss.on('connection', (ws, request) => {
      const cookieHeader = String(request.headers?.cookie || '');
      let parsedUrl: URL;
      try {
        parsedUrl = new URL(request.url || '/', 'http://localhost');
      } catch {
        parsedUrl = new URL('http://localhost/');
      }
      const role = parsedUrl.searchParams.get('role') || 'ui';
      const defaultDeviceType: BridgeDeviceType =
        parsedUrl.pathname === '/android-ws' || parsedUrl.searchParams.get('device') === 'android'
          ? 'android'
          : 'laptop';

      if (role === 'agent' || role === 'relay') {
        const token = parsedUrl.searchParams.get('token') || '';
        const matchedEmail = this.resolveEmailByToken(token);
        if (!matchedEmail) {
          try {
            ws.send(JSON.stringify({ type: 'auth_error', error: 'Invalid or expired device pairing token.' }));
          } catch {}
          ws.close(4001, 'Unauthorized pairing token');
          return;
        }

        const key = sessionKey(matchedEmail, defaultDeviceType);
        const prev = this.agentsByEmail.get(key);
        if (prev && prev.ws !== ws) {
          for (const reqEntry of prev.pendingRequests.values()) {
            clearTimeout(reqEntry.timer);
            reqEntry.reject(new Error(`Replaced by a newer ${defaultDeviceType} agent connection.`));
          }
          try { prev.ws.close(); } catch {}
        }

        const session: ConnectedAgentSession = {
          ws,
          userEmail: matchedEmail,
          transport: 'direct',
          info: {
            ...DEFAULT_INFO,
            deviceType: defaultDeviceType,
            ...(defaultDeviceType === 'android' ? { platform: 'android', screenWidth: 1080, screenHeight: 2400 } : {}),
            connected: true,
            connectedAt: Date.now(),
            lastSeenAt: Date.now(),
          },
          pendingRequests: new Map(),
          logs: prev?.logs || [],
          lastScreenshotDataUrl: prev?.lastScreenshotDataUrl || null,
          lastScreenshotBase64: prev?.lastScreenshotBase64 || null,
          lastScreenshotMimeType: prev?.lastScreenshotMimeType || null,
          lastScreenshotAt: prev?.lastScreenshotAt || 0,
        };
        this.agentsByEmail.set(key, session);
        this.pushLog(
          matchedEmail,
          {
            action: 'agent_connected',
            detail: `${defaultDeviceType === 'android' ? 'Android Phone/Tablet' : 'Laptop'} agent paired & online.`,
            ok: true,
          },
          defaultDeviceType
        );
        this.broadcastStatus(matchedEmail, false, defaultDeviceType);

        ws.on('message', (raw) => {
          let msg: any;
          try {
            msg = JSON.parse(raw.toString('utf8'));
          } catch {
            return;
          }
          session.info.lastSeenAt = Date.now();

          if (msg.type === 'agent_hello') {
            session.info = {
              ...session.info,
              deviceType: defaultDeviceType,
              connected: true,
              hostname: msg.hostname || msg.deviceModel || session.info.hostname,
              platform: msg.platform || session.info.platform,
              screenWidth: Number(msg.screenWidth) || session.info.screenWidth,
              screenHeight: Number(msg.screenHeight) || session.info.screenHeight,
              cursorX: Number(msg.cursorX) || 0,
              cursorY: Number(msg.cursorY) || 0,
              activeWindow: String(msg.activeWindow || ''),
              openWindows: Array.isArray(msg.openWindows) ? msg.openWindows.slice(0, 25) : [],
              ...(typeof msg.adbConnected === 'boolean' ? { adbConnected: msg.adbConnected } : {}),
              ...(typeof msg.adbSerial === 'string' ? { adbSerial: msg.adbSerial } : {}),
              ...(typeof msg.deviceModel === 'string' ? { deviceModel: msg.deviceModel } : {}),
              ...(typeof msg.androidVersion === 'string' ? { androidVersion: msg.androidVersion } : {}),
              ...(typeof msg.installedAppCount === 'number' ? { installedAppCount: msg.installedAppCount } : {}),
            };
            this.broadcastStatus(matchedEmail, false, defaultDeviceType);
          } else if (msg.type === 'execute_result' && msg.requestId) {
            const pending = session.pendingRequests.get(msg.requestId);
            if (pending) {
              clearTimeout(pending.timer);
              session.pendingRequests.delete(msg.requestId);
              if (msg.ok) {
                const info = msg.result?.info || msg.result;
                if (info && typeof info === 'object') {
                  if (typeof info.screenWidth === 'number') session.info.screenWidth = info.screenWidth;
                  if (typeof info.screenHeight === 'number') session.info.screenHeight = info.screenHeight;
                  if (typeof info.cursorX === 'number') session.info.cursorX = info.cursorX;
                  if (typeof info.cursorY === 'number') session.info.cursorY = info.cursorY;
                  if (typeof info.activeWindow === 'string') session.info.activeWindow = info.activeWindow;
                  if (Array.isArray(info.openWindows)) session.info.openWindows = info.openWindows.slice(0, 25);
                  if (typeof info.adbConnected === 'boolean') session.info.adbConnected = info.adbConnected;
                  if (typeof info.adbSerial === 'string') session.info.adbSerial = info.adbSerial;
                  if (typeof info.deviceModel === 'string') session.info.deviceModel = info.deviceModel;
                  if (typeof info.androidVersion === 'string') session.info.androidVersion = info.androidVersion;
                  if (typeof info.installedAppCount === 'number') session.info.installedAppCount = info.installedAppCount;
                }
                pending.resolve(msg.result);
              } else {
                pending.reject(new Error(msg.error || 'Agent command failed'));
              }
            }
          } else if (msg.type === 'ping') {
            try { ws.send(JSON.stringify({ type: 'pong', ts: Date.now() })); } catch {}
          }
        });

        ws.on('close', () => {
          const cur = this.agentsByEmail.get(key);
          if (cur && cur.ws === ws) {
            for (const reqEntry of cur.pendingRequests.values()) {
              clearTimeout(reqEntry.timer);
              reqEntry.reject(new Error(`${defaultDeviceType} agent disconnected mid-action.`));
            }
            cur.info.connected = false;
            this.agentsByEmail.delete(key);
            this.broadcastStatus(matchedEmail, false, defaultDeviceType);
          }
        });
        return;
      }

      // UI subscriber role
      const sub: UiSubscriber = {
        ws,
        userEmail: normalizeEmail(resolveWsEmail(parsedUrl, undefined, cookieHeader)),
      };
      this.uiSubscribers.add(sub);
      try {
        ws.send(JSON.stringify({ type: 'laptop_status', ...this.getStatus(sub.userEmail, 'laptop') }));
        ws.send(JSON.stringify({ type: 'android_status', ...this.getStatus(sub.userEmail, 'android') }));
      } catch {}

      ws.on('message', (raw) => {
        let msg: any;
        try {
          msg = JSON.parse(raw.toString('utf8'));
        } catch {
          return;
        }
        const msgDeviceType: BridgeDeviceType =
          msg.deviceType === 'android' || defaultDeviceType === 'android' ? 'android' : 'laptop';

        if (msg.type === 'auth') {
          sub.userEmail = normalizeEmail(resolveWsEmail(parsedUrl, msg, cookieHeader));
          try {
            ws.send(JSON.stringify({ type: 'laptop_status', ...this.getStatus(sub.userEmail, 'laptop') }));
            ws.send(JSON.stringify({ type: 'android_status', ...this.getStatus(sub.userEmail, 'android') }));
          } catch {}
        } else if (msg.type === 'get_status') {
          try {
            ws.send(JSON.stringify({ type: 'laptop_status', ...this.getStatus(sub.userEmail, 'laptop') }));
            ws.send(JSON.stringify({ type: 'android_status', ...this.getStatus(sub.userEmail, 'android') }));
          } catch {}
        } else if (msg.type === 'relay_agent_hello') {
          if (!this.verifyTokenForEmail(sub.userEmail, msg.pairingToken)) {
            try {
              ws.send(JSON.stringify({ type: 'relay_error', error: 'Invalid pairing token for browser relay.' }));
            } catch {}
            return;
          }
          const key = sessionKey(sub.userEmail, msgDeviceType);
          const existing = this.agentsByEmail.get(key);
          if (existing && existing.transport === 'direct' && existing.ws.readyState === WebSocket.OPEN) {
            return;
          }
          const incomingInfo = msg.info && typeof msg.info === 'object' ? msg.info : msg;
          const relaySession: ConnectedAgentSession = existing && existing.ws === ws
            ? existing
            : {
                ws,
                userEmail: sub.userEmail,
                transport: 'browser_relay',
                info: {
                  ...DEFAULT_INFO,
                  deviceType: msgDeviceType,
                  ...(msgDeviceType === 'android' ? { platform: 'android', screenWidth: 1080, screenHeight: 2400 } : {}),
                  connected: true,
                  connectedAt: Date.now(),
                  lastSeenAt: Date.now(),
                },
                pendingRequests: new Map(),
                logs: existing?.logs || [],
                lastScreenshotDataUrl: existing?.lastScreenshotDataUrl || null,
                lastScreenshotBase64: existing?.lastScreenshotBase64 || null,
                lastScreenshotMimeType: existing?.lastScreenshotMimeType || null,
                lastScreenshotAt: existing?.lastScreenshotAt || 0,
              };
          relaySession.transport = 'browser_relay';
          relaySession.info = {
            ...relaySession.info,
            deviceType: msgDeviceType,
            connected: true,
            hostname: incomingInfo.hostname || incomingInfo.deviceModel || relaySession.info.hostname || (msgDeviceType === 'android' ? 'Android' : 'Laptop'),
            platform: incomingInfo.platform || relaySession.info.platform || (msgDeviceType === 'android' ? 'android' : 'win32'),
            screenWidth: Number(incomingInfo.screenWidth) || relaySession.info.screenWidth,
            screenHeight: Number(incomingInfo.screenHeight) || relaySession.info.screenHeight,
            cursorX: Number(incomingInfo.cursorX) || 0,
            cursorY: Number(incomingInfo.cursorY) || 0,
            activeWindow: String(incomingInfo.activeWindow || ''),
            openWindows: Array.isArray(incomingInfo.openWindows) ? incomingInfo.openWindows.slice(0, 25) : [],
            ...(typeof incomingInfo.adbConnected === 'boolean' ? { adbConnected: incomingInfo.adbConnected } : {}),
            ...(typeof incomingInfo.adbSerial === 'string' ? { adbSerial: incomingInfo.adbSerial } : {}),
            ...(typeof incomingInfo.deviceModel === 'string' ? { deviceModel: incomingInfo.deviceModel } : {}),
            ...(typeof incomingInfo.androidVersion === 'string' ? { androidVersion: incomingInfo.androidVersion } : {}),
            ...(typeof incomingInfo.installedAppCount === 'number' ? { installedAppCount: incomingInfo.installedAppCount } : {}),
            lastSeenAt: Date.now(),
          };
          const wasNewlyAttached = !existing || existing.ws !== ws || !existing.info.connected;
          this.agentsByEmail.set(key, relaySession);
          if (wasNewlyAttached) {
            this.pushLog(
              sub.userEmail,
              {
                action: 'agent_connected',
                detail: `${msgDeviceType === 'android' ? 'Android' : 'Laptop'} "${relaySession.info.hostname}" connected via Browser Relay.`,
                ok: true,
              },
              msgDeviceType
            );
          }
          this.broadcastStatus(sub.userEmail, false, msgDeviceType);
        } else if (msg.type === 'relay_execute_result' && msg.requestId) {
          const devGuess: BridgeDeviceType =
            msg.deviceType === 'android' || defaultDeviceType === 'android'
              ? 'android'
              : 'laptop';
          const session =
            this.agentsByEmail.get(sessionKey(sub.userEmail, devGuess)) ||
            this.agentsByEmail.get(sessionKey(sub.userEmail, devGuess === 'android' ? 'laptop' : 'android'));
          if (!session || session.ws !== ws) return;
          session.info.lastSeenAt = Date.now();
          const pending = session.pendingRequests.get(msg.requestId);
          if (pending) {
            clearTimeout(pending.timer);
            session.pendingRequests.delete(msg.requestId);
            if (msg.ok) {
              const info = msg.result?.info || msg.result;
              if (info && typeof info === 'object') {
                if (typeof info.screenWidth === 'number') session.info.screenWidth = info.screenWidth;
                if (typeof info.screenHeight === 'number') session.info.screenHeight = info.screenHeight;
                if (typeof info.cursorX === 'number') session.info.cursorX = info.cursorX;
                if (typeof info.cursorY === 'number') session.info.cursorY = info.cursorY;
                if (typeof info.activeWindow === 'string') session.info.activeWindow = info.activeWindow;
                if (Array.isArray(info.openWindows)) session.info.openWindows = info.openWindows.slice(0, 25);
                if (typeof info.adbConnected === 'boolean') session.info.adbConnected = info.adbConnected;
                if (typeof info.adbSerial === 'string') session.info.adbSerial = info.adbSerial;
                if (typeof info.deviceModel === 'string') session.info.deviceModel = info.deviceModel;
                if (typeof info.androidVersion === 'string') session.info.androidVersion = info.androidVersion;
                if (typeof info.installedAppCount === 'number') session.info.installedAppCount = info.installedAppCount;
              }
              pending.resolve(msg.result);
            } else {
              pending.reject(new Error(msg.error || 'Agent command failed'));
            }
          }
        } else if (msg.type === 'relay_agent_disconnected') {
          const key = sessionKey(sub.userEmail, msgDeviceType);
          const cur = this.agentsByEmail.get(key);
          if (cur && cur.transport === 'browser_relay' && cur.ws === ws) {
            for (const reqEntry of cur.pendingRequests.values()) {
              clearTimeout(reqEntry.timer);
              reqEntry.reject(new Error(`Local ${msgDeviceType} agent disconnected.`));
            }
            cur.info.connected = false;
            this.agentsByEmail.delete(key);
            this.broadcastStatus(sub.userEmail, false, msgDeviceType);
          }
        } else if (msg.type === 'ping') {
          try { ws.send(JSON.stringify({ type: 'pong', ts: Date.now() })); } catch {}
        }
      });

      ws.on('close', () => {
        this.uiSubscribers.delete(sub);
        for (const devType of ['laptop', 'android'] as const) {
          const key = sessionKey(sub.userEmail, devType);
          const cur = this.agentsByEmail.get(key);
          if (cur && cur.transport === 'browser_relay' && cur.ws === ws) {
            for (const reqEntry of cur.pendingRequests.values()) {
              clearTimeout(reqEntry.timer);
              reqEntry.reject(new Error('Browser relay closed mid-action.'));
            }
            cur.info.connected = false;
            this.agentsByEmail.delete(key);
            this.broadcastStatus(sub.userEmail, false, devType);
          }
        }
      });
    });

    return wss;
  }

  async executeAction(
    email: string,
    action: string,
    params: Record<string, any> = {},
    timeoutMs = 15000,
    deviceType: BridgeDeviceType = 'laptop'
  ): Promise<any> {
    const cleanEmail = normalizeEmail(email);
    const session = this.agentsByEmail.get(sessionKey(cleanEmail, deviceType));
    if (!session || session.ws.readyState !== WebSocket.OPEN) {
      throw new Error(
        deviceType === 'android'
          ? 'Android device agent is offline. Open Devices -> Android Phone/Tab in J.A.R.V.I.S. and connect ADB/Termux first.'
          : 'Laptop agent is offline. Open Laptop Control in J.A.R.V.I.S. and run the pairing command on your laptop first.'
      );
    }

    const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const result = await new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => {
        session.pendingRequests.delete(requestId);
        reject(new Error(`${deviceType === 'android' ? 'Android' : 'Laptop'} action "${action}" timed out.`));
      }, timeoutMs);

      session.pendingRequests.set(requestId, { resolve, reject, timer });
      try {
        const msgType = session.transport === 'browser_relay' ? 'relay_execute' : 'execute';
        session.ws.send(JSON.stringify({ type: msgType, deviceType, requestId, action, params }));
      } catch (err: any) {
        clearTimeout(timer);
        session.pendingRequests.delete(requestId);
        reject(new Error(err?.message || `Failed to dispatch action to ${deviceType} agent.`));
      }
    });

    const hasNewScreenshot = Boolean(result?.imageBase64 && result?.mimeType);
    if (hasNewScreenshot) {
      session.lastScreenshotDataUrl = `data:${result.mimeType};base64,${result.imageBase64}`;
      session.lastScreenshotBase64 = result.imageBase64;
      session.lastScreenshotMimeType = result.mimeType;
      session.lastScreenshotAt = Date.now();
    }

    const isQuietCapture = action === 'capture_screen' && Boolean(params?.quiet);

    if (action !== 'get_info' && action !== 'get_fast_info' && action !== 'list_windows' && !isQuietCapture) {
      const detailText =
        action === 'mouse_click' || action === 'tap'
          ? `${deviceType === 'android' ? 'Tapped' : 'Clicked'} ${params.button || 'left'} at (${result?.info?.cursorX ?? params.x ?? '?'}, ${result?.info?.cursorY ?? params.y ?? '?'})`
          : action === 'move_cursor'
          ? `Moved cursor to (${result?.info?.cursorX ?? params.x ?? '?'}, ${result?.info?.cursorY ?? params.y ?? '?'})`
          : action === 'click_and_type'
          ? `${deviceType === 'android' ? 'Tapped' : 'Clicked'} (${params.x ?? '?'}, ${params.y ?? '?'}) & typed "${String(params.text || '').slice(0, 45)}"`
          : action === 'type_text'
          ? `Typed "${String(params.text || '').slice(0, 60)}"${params.pressEnter ? ' + Enter' : ''}`
          : action === 'press_key'
          ? `Pressed ${params.key}`
          : action === 'hotkey'
          ? `Pressed ${(params.keys || []).join('+')}`
          : action === 'open_app_or_url'
          ? `Opened ${result?.displayName || params.target}`
          : action === 'focus_window'
          ? `Focused window: ${result?.title || params.titleQuery}`
          : action === 'save_note'
          ? `Saved "${result?.fileName || 'note.txt'}"`
          : action === 'capture_screen'
          ? `Captured ${result?.screenWidth || 1920}x${result?.screenHeight || 1080} screen`
          : action;

      this.pushLog(
        cleanEmail,
        {
          action,
          detail: detailText,
          ok: true,
          cursorX: result?.info?.cursorX,
          cursorY: result?.info?.cursorY,
        },
        deviceType
      );
    }

    if (!isQuietCapture) {
      this.broadcastStatus(cleanEmail, hasNewScreenshot, deviceType);
    }
    return result;
  }

  private async getFastScreenFrame(
    cleanEmail: string,
    preferCachedMs = 1500,
    deviceType: BridgeDeviceType = 'laptop'
  ): Promise<{
    imageBase64: string;
    mimeType: string;
    screenWidth: number;
    screenHeight: number;
    platform: string;
    activeWindow: string;
    openWindows: string[];
  }> {
    const session = this.agentsByEmail.get(sessionKey(cleanEmail, deviceType));
    if (
      session &&
      preferCachedMs > 0 &&
      session.lastScreenshotBase64 &&
      Date.now() - session.lastScreenshotAt <= preferCachedMs
    ) {
      return {
        imageBase64: session.lastScreenshotBase64,
        mimeType: session.lastScreenshotMimeType || (deviceType === 'android' ? 'image/png' : 'image/jpeg'),
        screenWidth: session.info.screenWidth || (deviceType === 'android' ? 1080 : 1920),
        screenHeight: session.info.screenHeight || (deviceType === 'android' ? 2400 : 1080),
        platform: session.info.platform || (deviceType === 'android' ? 'android' : 'win32'),
        activeWindow: session.info.activeWindow || '',
        openWindows: session.info.openWindows || [],
      };
    }

    const screen = await this.executeAction(cleanEmail, 'capture_screen', { fast: true, quiet: true }, 15000, deviceType);
    return {
      imageBase64: screen.imageBase64,
      mimeType: screen.mimeType || (deviceType === 'android' ? 'image/png' : 'image/jpeg'),
      screenWidth: screen.screenWidth || (deviceType === 'android' ? 1080 : 1920),
      screenHeight: screen.screenHeight || (deviceType === 'android' ? 2400 : 1080),
      platform: screen.platform || (deviceType === 'android' ? 'android' : 'win32'),
      activeWindow: screen.activeWindow || '',
      openWindows: Array.isArray(screen.openWindows) ? screen.openWindows : [],
    };
  }

  private async runVisionJson(
    ai: any,
    imageBase64: string,
    mimeType: string,
    prompt: string,
    schema?: Record<string, any>,
    timeoutMs = 9500
  ): Promise<any> {
    if (!ai || !imageBase64) return null;

    const callModel = async (model: string, thinkingLevel: 'minimal' | 'low') => {
      if (ai.interactions && typeof ai.interactions.create === 'function') {
        const interaction = await ai.interactions.create({
          model,
          input: [
            { type: 'image', mime_type: mimeType || 'image/jpeg', data: imageBase64 },
            { type: 'text', text: prompt },
          ],
          generation_config: { thinking_level: thinkingLevel },
          response_format: schema
            ? { type: 'text', mime_type: 'application/json', schema }
            : { type: 'text', mime_type: 'application/json' },
          store: false,
        });
        const outputsText = Array.isArray(interaction?.outputs)
          ? interaction.outputs.map((o: any) => (typeof o?.text === 'string' ? o.text : '')).join('')
          : '';
        return String(interaction?.output_text || outputsText || '').trim();
      }
      const resp = await ai.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { data: imageBase64, mimeType: mimeType || 'image/jpeg' } },
              { text: prompt },
            ],
          },
        ],
        config: { responseMimeType: 'application/json' },
      });
      return String(resp?.text || '').trim();
    };

    try {
      const raw = await Promise.race([
        callModel('gemini-3.5-flash-lite', 'minimal').catch(() =>
          callModel('gemini-4-hydrogen', 'low')
        ),
        new Promise<string>((_, reject) =>
          setTimeout(() => reject(new Error('Vision planner timeout')), timeoutMs)
        ),
      ]);
      const match = raw.match(/\{[\s\S]*\}/);
      return match ? JSON.parse(match[0]) : null;
    } catch {
      return null;
    }
  }

  async saveNoteInNotepad(
    email: string,
    requestText: string,
    deps: {
      ai?: any;
      title?: string;
      content?: string;
      append?: boolean;
      useScreen?: boolean;
      deviceType?: BridgeDeviceType;
    } = {}
  ): Promise<{
    success: boolean;
    summary: string;
    fileName: string;
    filePath: string;
    content: string;
  }> {
    const cleanEmail = normalizeEmail(email);
    const deviceType: BridgeDeviceType = deps.deviceType === 'android' ? 'android' : 'laptop';
    const cleanReq = String(requestText || '').trim();
    let finalTitle = String(deps.title || '').trim();
    let finalContent = String(deps.content || '').trim();

    const asksFromScreen =
      Boolean(deps.useScreen) ||
      /\b(screen|this|error|page|visible|on\s+my\s+screen|jo\s+screen\s+pe|screenshot|summary|summarize|transcript)\b/i.test(cleanReq) ||
      (!finalContent && /^(note\s+(?:it|this)|save\s+(?:it|this)|write\s+(?:it|this))\b/i.test(cleanReq));

    if (!finalContent && asksFromScreen && deps.ai) {
      const frame = await this.getFastScreenFrame(cleanEmail, 2500, deviceType);
      const extracted = await this.runVisionJson(
        deps.ai,
        frame.imageBase64,
        frame.mimeType,
        `Extract a clear, useful, structured plain-text note from Sir's ${deviceType} screen based on request: "${cleanReq || 'Note important details from screen'}".
Return STRICT JSON: {"title":"short_safe_filename_no_ext","content":"clean plain text note with line breaks"}`,
        {
          type: 'object',
          properties: {
            title: { type: 'string' },
            content: { type: 'string' },
          },
          required: ['title', 'content'],
        },
        9000
      );
      if (extracted?.content) {
        finalContent = String(extracted.content).trim();
        if (!finalTitle && extracted.title) finalTitle = String(extracted.title).trim();
      }
    }

    if (!finalContent) {
      finalContent = cleanReq
        .replace(/^(?:please\s+|jarvis\s+)?(?:make\s+a\s+note\s+(?:of|that|in\s+notepad)?|note\s+(?:this\s+|down\s+|in\s+notepad\s+)?|write\s+(?:a\s+note\s+|in\s+notepad\s+)?|save\s+(?:a\s+note\s+|in\s+notepad\s+)?|notepad\s+(?:me|mein)\s+(?:likho|note\s+karo|save\s+karo)\s*)[:\-]?\s*/i, '')
        .replace(/\s+(?:and\s+save\s+it|in\s+notepad|on\s+notepad|on\s+phone|on\s+tablet|on\s+android)$/i, '')
        .trim();
    }

    if (!finalContent) {
      throw new Error(`Tell me what you want me to note and save${deviceType === 'android' ? ' on your Android device' : ' in Notepad'}.`);
    }

    if (!finalTitle) {
      const words = finalContent
        .replace(/[^a-zA-Z0-9\s]/g, ' ')
        .trim()
        .split(/\s+/)
        .slice(0, 4)
        .join('_');
      finalTitle = words ? `Note_${words}` : `Jarvis_Note`;
    }

    const saved = await this.executeAction(
      cleanEmail,
      'save_note',
      {
        filename: finalTitle,
        content: finalContent,
        append: Boolean(deps.append),
        openInNotepad: true,
      },
      15000,
      deviceType
    );

    return {
      success: true,
      summary:
        deviceType === 'android'
          ? `Saved "${saved?.fileName || finalTitle}" to /sdcard/Documents/JarvisNotes on your Android device.`
          : `Saved "${saved?.fileName || finalTitle}" on Desktop and opened in Notepad.`,
      fileName: saved?.fileName || `${finalTitle}.txt`,
      filePath: saved?.filePath || '',
      content: finalContent,
    };
  }

  async resolveYouTubeVideo(
    query: string,
    tavilySearchFn?: (q: string) => Promise<{ results?: Array<{ title?: string; uri?: string }> }>
  ): Promise<{ videoId: string; url: string; title: string } | null> {
    let cleanQuery = String(query || '').trim();
    if (!cleanQuery) return null;
    if (/^(?:any|a|some|random|best|good|nice|latest)?\s*(?:song|music|track|video|gaana|gana)$/i.test(cleanQuery)) {
      cleanQuery = 'popular trending music song official video';
    }

    // 1. Direct YouTube search page scrape for exact top video ID + title
    try {
      const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQuery)}`;
      const resp = await fetch(searchUrl, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
          Cookie: 'CONSENT=YES+1; SOCS=CAI',
        },
        signal: AbortSignal.timeout(5500),
      });
      if (resp.ok) {
        const html = await resp.text();
        const vidMatch =
          html.match(/"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"/) ||
          html.match(/"videoId":"([a-zA-Z0-9_-]{11})","thumbnail"/) ||
          html.match(/watch\?v=([a-zA-Z0-9_-]{11})/);
        if (vidMatch && vidMatch[1]) {
          const videoId = vidMatch[1];
          const idx = vidMatch.index || 0;
          const snippetAfter = html.slice(idx, idx + 1100);
          const titleMatch =
            snippetAfter.match(/"title":\{"runs":\[\{"text":"([^"]+)"\}/) ||
            snippetAfter.match(/"title":\{"simpleText":"([^"]+)"\}/);
          const title = titleMatch?.[1] || cleanQuery;
          return {
            videoId,
            title,
            url: `https://www.youtube.com/watch?v=${videoId}&autoplay=1`,
          };
        }
      }
    } catch {}

    // 2. Fallback to Tavily web search if available
    if (tavilySearchFn) {
      try {
        const sr = await tavilySearchFn(`site:youtube.com/watch ${cleanQuery}`);
        for (const r of sr?.results || []) {
          const uri = r?.uri || '';
          const m = uri.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
          if (m && m[1]) {
            return {
              videoId: m[1],
              title: r.title || cleanQuery,
              url: `https://www.youtube.com/watch?v=${m[1]}&autoplay=1`,
            };
          }
        }
      } catch {}
    }

    return null;
  }

  async playYouTubeOnLaptop(
    email: string,
    rawQuery: string,
    deps: {
      ai: any;
      tavilySearchFn?: (q: string) => Promise<any>;
      deviceType?: BridgeDeviceType;
    }
  ): Promise<{
    success: boolean;
    summary: string;
    videoId?: string;
    title?: string;
    videoUrl: string;
    steps: string[];
  }> {
    const cleanEmail = normalizeEmail(email);
    const deviceType: BridgeDeviceType = deps.deviceType === 'android' ? 'android' : 'laptop';
    const query = String(rawQuery || '').trim();
    if (!query) {
      throw new Error('Specify a song, artist, or video name to play on YouTube.');
    }

    const steps: string[] = [];
    const resolved = await this.resolveYouTubeVideo(query, deps.tavilySearchFn);
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    const targetUrl = resolved?.url || searchUrl;
    const displayTitle = resolved?.title || query;

    if (deviceType === 'android') {
      await this.executeAction(cleanEmail, 'open_app_or_url', { target: targetUrl }, 15000, 'android');
      steps.push(`Opened YouTube on Android for "${displayTitle}"`);
      // Only run Vision tap if we fell back to a search results page instead of a direct watch URL
      if (!resolved?.videoId) {
        await new Promise((r) => setTimeout(r, 1400));
        try {
          const cap = await this.executeAction(cleanEmail, 'capture_screen', { fast: true }, 15000, 'android');
          const targetBtn = await this.findElementOnScreen(
            deps.ai,
            cap,
            `Look at the Android YouTube screen for "${query}". Return the coordinates of the top matching video thumbnail/title to tap. If none, return found: false.`
          );
          if (targetBtn) {
            await this.executeAction(
              cleanEmail,
              'tap',
              { x: targetBtn.x, y: targetBtn.y, normalized: true },
              15000,
              'android'
            );
            steps.push(`Tapped ${targetBtn.label || 'video'} (${targetBtn.x}, ${targetBtn.y})`);
          }
        } catch {}
      }
      return {
        success: true,
        summary: `Playing "${displayTitle}" on YouTube on your Android device.`,
        videoId: resolved?.videoId,
        title: displayTitle,
        videoUrl: targetUrl,
        steps,
      };
    }

    // Direct fast launch of resolved watch?v=...&autoplay=1 URL (reliable and instant, zero slow double Vision loop)
    await this.executeAction(cleanEmail, 'open_app_or_url', { target: targetUrl });
    steps.push(`Launched YouTube directly for "${displayTitle}"`);

    // If we could not resolve a direct video ID, use Vision to click the top search result automatically
    if (!resolved?.videoId) {
      await new Promise((r) => setTimeout(r, 1650));
      try {
        const cap = await this.executeAction(cleanEmail, 'capture_screen', { fast: true });
        const targetBtn = await this.findElementOnScreen(
          deps.ai,
          cap,
          `Look at YouTube search results on screen for "${query}". Return the coordinates of the top matching clickable video thumbnail or title (skip sponsored ads). If already playing, return found: false.`
        );
        if (targetBtn) {
          await this.executeAction(cleanEmail, 'mouse_click', {
            x: targetBtn.x,
            y: targetBtn.y,
            button: 'left',
            normalized: true,
          });
          steps.push(`Clicked "${targetBtn.label || 'top video'}" (${targetBtn.x}, ${targetBtn.y}) to play`);
        }
      } catch {}
    }

    return {
      success: true,
      summary: `Playing "${displayTitle}" on YouTube on your laptop.`,
      videoId: resolved?.videoId,
      title: displayTitle,
      videoUrl: targetUrl,
      steps,
    };
  }

  private async findElementOnScreen(
    ai: any,
    screenshotData: any,
    instruction: string
  ): Promise<{ x: number; y: number; label: string } | null> {
    if (!ai || !screenshotData?.imageBase64) return null;
    const prompt = `Precision desktop UI locator. Screen: ${screenshotData.screenWidth}x${screenshotData.screenHeight}.
Find: ${instruction}
Return STRICT JSON: {"found": true|false, "x": <0..1000>, "y": <0..1000>, "label": "<short element>"}`;

    const parsed = await this.runVisionJson(
      ai,
      screenshotData.imageBase64,
      screenshotData.mimeType || 'image/jpeg',
      prompt,
      {
        type: 'object',
        properties: {
          found: { type: 'boolean' },
          x: { type: 'integer' },
          y: { type: 'integer' },
          label: { type: 'string' },
        },
        required: ['found', 'x', 'y', 'label'],
      },
      9000
    );

    if (
      parsed?.found &&
      typeof parsed.x === 'number' &&
      typeof parsed.y === 'number' &&
      parsed.x >= 0 &&
      parsed.x <= 1000 &&
      parsed.y >= 0 &&
      parsed.y <= 1000
    ) {
      return {
        x: Math.round(parsed.x),
        y: Math.round(parsed.y),
        label: String(parsed.label || 'target'),
      };
    }
    return null;
  }

  async automateLaptopTask(
    email: string,
    goal: string,
    deps: {
      ai: any;
      maxSteps?: number;
      tavilySearchFn?: (q: string) => Promise<any>;
      useCachedFrame?: boolean;
      deviceType?: BridgeDeviceType;
    }
  ): Promise<{
    success: boolean;
    summary: string;
    steps: string[];
  }> {
    const cleanEmail = normalizeEmail(email);
    const deviceType: BridgeDeviceType = deps.deviceType === 'android' ? 'android' : 'laptop';
    const cleanGoal = String(goal || '').trim();
    if (!cleanGoal) {
      throw new Error(`Provide a ${deviceType} automation goal.`);
    }

    // 1. Instant 0-AI fast-path for cursor/hardware keys, clicks/taps, scroll/swipe
    if (deviceType === 'android') {
      if (/^(?:please\s+|jarvis\s+)?(?:go\s+)?(home|back|recents|notifications|volume\s*up|volume\s*down|mute|play|pause)$/i.test(cleanGoal)) {
        const lower = cleanGoal.toLowerCase();
        const keyMap: Record<string, string> = {
          home: 'home',
          back: 'back',
          recents: 'recents',
          notifications: 'notifications',
          play: 'media_play_pause',
          pause: 'media_play_pause',
          mute: 'volume_mute',
        };
        const key = lower.includes('volume up')
          ? 'volume_up'
          : lower.includes('volume down')
          ? 'volume_down'
          : keyMap[lower.replace(/^(?:please\s+|jarvis\s+|go\s+)/, '').trim()] || 'home';
        await this.executeAction(cleanEmail, 'press_key', { key }, 15000, 'android');
        return { success: true, summary: `Pressed ${key} on Android.`, steps: [`Pressed ${key}`] };
      }
      if (/^(?:please\s+|jarvis\s+)?(?:swipe|scroll)\s+(up|down|left|right)$/i.test(cleanGoal)) {
        const dir = cleanGoal.match(/(up|down|left|right)/i)?.[1]?.toLowerCase() || 'down';
        await this.executeAction(cleanEmail, 'mouse_scroll', { direction: dir }, 15000, 'android');
        return { success: true, summary: `Swiped ${dir} on Android.`, steps: [`Swiped ${dir}`] };
      }
    } else {
      const dirCursorMatch = cleanGoal.match(
        /^(?:please\s+|jarvis\s+)?move\s+(?:the\s+)?(?:cursor|mouse|pointer)\s+(?:to\s+(?:the\s+)?)?(center|middle|left|right|up|down|top\s*left|top\s*right|bottom\s*left|bottom\s*right)$/i
      );
      if (dirCursorMatch) {
        const rawDir = dirCursorMatch[1].toLowerCase().replace(/\s+/g, '_');
        const normDir = rawDir === 'middle' ? 'center' : rawDir;
        await this.executeAction(cleanEmail, 'move_cursor', { direction: normDir });
        return {
          success: true,
          summary: `Moved cursor ${normDir.replace('_', ' ')}.`,
          steps: [`Moved cursor ${normDir}`],
        };
      }

      if (/^(?:please\s+|jarvis\s+)?(left\s+click|right\s+click|double\s+click|click)$/i.test(cleanGoal)) {
        const btn = /right/i.test(cleanGoal) ? 'right' : /double/i.test(cleanGoal) ? 'double' : 'left';
        await this.executeAction(cleanEmail, 'mouse_click', { button: btn });
        return {
          success: true,
          summary: `Performed ${btn} click.`,
          steps: [`Clicked ${btn}`],
        };
      }

      if (/^(?:please\s+|jarvis\s+)?scroll\s+(up|down|left|right)$/i.test(cleanGoal)) {
        const dir = cleanGoal.match(/(up|down|left|right)/i)?.[1]?.toLowerCase() || 'down';
        await this.executeAction(cleanEmail, 'mouse_scroll', { direction: dir, amount: 450 });
        return {
          success: true,
          summary: `Scrolled ${dir}.`,
          steps: [`Scrolled ${dir}`],
        };
      }
    }

    // 2. Instant Note & Save path
    if (
      /\b(notepad|make\s+a\s+note|take\s+a\s+note|note\s+it|note\s+this|note\s+down|save\s+a\s+note)\b/i.test(cleanGoal) ||
      (/^(?:note|likho)\b/i.test(cleanGoal) && !/\b(youtube|chrome|spotify)\b/i.test(cleanGoal))
    ) {
      const noteRes = await this.saveNoteInNotepad(cleanEmail, cleanGoal, { ai: deps.ai, deviceType });
      return {
        success: true,
        summary: noteRes.summary,
        steps: [`Saved note to ${noteRes.fileName}`],
      };
    }

    // 3. Fast YouTube Auto-Player path (handles both "play X on youtube" and direct "play X" / "X bajao")
    const isNonSongPlay = /\b(sing|gaao|game|chess|snake|quiz|tv|television)\b/i.test(cleanGoal);
    const ytPlayMatch =
      cleanGoal.match(/(?:play|put on|stream|watch|open|bajao|chalao)\s+(.+?)\s+(?:on|in)\s+youtube\b/i) ||
      cleanGoal.match(/youtube.*?(?:play|bajao|chalao|search)\s+(.+)$/i) ||
      (!isNonSongPlay
        ? cleanGoal.match(/^(?:please\s+|jarvis\s+)?(?:play|put on|listen to|bajao|chalao|lagao)\s+(.+?)(?:\s+on\s+(?:my\s+)?(?:laptop|pc|computer|phone|mobile|android|tablet|tab))?[\s.!?]*$/i) ||
          cleanGoal.match(/^(?:please\s+|jarvis\s+)?(.+?)\s+(?:bajao|chalao|lagao)(?:\s+(?:laptop|pc|phone|tab|tablet)\s+pe)?[\s.!?]*$/i)
        : null);
    if (ytPlayMatch && ytPlayMatch[1]) {
      const songQuery =
        ytPlayMatch[1]
          .replace(/\b(please|jarvis|for me|on my laptop|on laptop|on my pc|on my phone|on android|on tablet|on tab|on youtube)\b/gi, '')
          .trim() || ytPlayMatch[1].trim();
      const res = await this.playYouTubeOnLaptop(cleanEmail, songQuery, { ...deps, deviceType });
      return { success: res.success, summary: res.summary, steps: res.steps };
    }

    // 4. Instant 0-AI launch of ANY installed app or URL (sub-5ms, skips Vision loop)
    const isMultiStep = /\b(and|then|after|search|type|write|click|tap|play|scroll|swipe|select|drag|press|hotkey|send|message)\b/i.test(cleanGoal);
    const openAppMatch =
      !isMultiStep &&
      (cleanGoal.match(
        /^(?:please\s+|jarvis\s+)?(?:open|launch|start|run)\s+(?:the\s+|my\s+)?([a-z0-9._\-\s:+/\\]+?)(?:\s+(?:app|application|program|software))?(?:\s+on\s+(?:my\s+)?(?:laptop|pc|computer|desktop|windows|phone|mobile|android|tablet|tab))?[\s.!?]*$/i
      ) ||
        cleanGoal.match(/^(?:please\s+|jarvis\s+)?([a-z0-9._\-\s:+]+?)\s+kholo(?:\s+(?:laptop|phone|tab|tablet|mobile)\s+pe)?[\s.!?]*$/i));
    if (openAppMatch && openAppMatch[1]) {
      const appTarget = openAppMatch[1].trim();
      if (appTarget && !/^(my\s+)?(laptop|phone|mobile|tablet|tab|android|screen|it|this|that|anything|something|any\s+app)$/i.test(appTarget)) {
        const res = await this.executeAction(cleanEmail, 'open_app_or_url', { target: appTarget }, 15000, deviceType);
        const shownName = String(res?.displayName || appTarget);
        return {
          success: true,
          summary: `Opened ${shownName} on your ${deviceType === 'android' ? 'Android device' : 'laptop'} instantly.`,
          steps: [`Launched ${shownName} (${res?.method || 'instant'})`],
        };
      }
    }

    const stepBudget = Math.max(1, Math.min(8, Number(deps.maxSteps) || 6));
    const history: string[] = [];

    for (let step = 1; step <= stepBudget; step++) {
      const screen = await this.getFastScreenFrame(
        cleanEmail,
        step === 1 && deps.useCachedFrame !== false ? 1800 : 0,
        deviceType
      );
      const windowsDigest =
        Array.isArray(screen.openWindows) && screen.openWindows.length > 0
          ? screen.openWindows.slice(0, 12).join(' | ')
          : 'none detected';

      const plannerPrompt =
        deviceType === 'android'
          ? `You are J.A.R.V.I.S. ultra-fast screen vision agent controlling Sir's Android Phone / Tablet (${screen.screenWidth}x${screen.screenHeight}).
Current App/Window: "${screen.activeWindow || 'unknown'}"
User Goal: "${cleanGoal}"
Done so far: ${history.length > 0 ? history.join(' -> ') : 'none'}

Inspect the Android touchscreen screenshot and pick the SINGLE smartest action using 0..1000 normalized coordinates.
Return STRICT JSON:
- {"action":"tap","x":500,"y":300,"button":"left|double|long","reason":"..."}
- {"action":"click_and_type","x":500,"y":120,"text":"...","pressEnter":true,"reason":"..."}
- {"action":"type_text","text":"...","pressEnter":true,"reason":"..."}
- {"action":"press_key","key":"home|back|recents|notifications|enter|backspace|media_play_pause|volume_up|volume_down|volume_mute","reason":"..."}
- {"action":"scroll","direction":"up|down|left|right","reason":"..."}
- {"action":"open_app_or_url","target":"whatsapp or youtube or chrome or https://...","reason":"..."}
- {"action":"save_note","filename":"note_title","content":"full text to save","reason":"..."}
- {"action":"wait","ms":800,"reason":"..."}
- {"action":"done","summary":"Short Hinglish/English summary of what was completed on Android"}`
          : `You are J.A.R.V.I.S. ultra-fast screen vision agent controlling Sir's ${screen.platform} laptop (${screen.screenWidth}x${screen.screenHeight}).
Active window: "${screen.activeWindow || 'unknown'}" | Open windows: ${windowsDigest}
User Goal: "${cleanGoal}"
Done so far: ${history.length > 0 ? history.join(' -> ') : 'none'}

Inspect the screenshot and pick the SINGLE smartest action using 0..1000 normalized coordinates.
Prefer "click_and_type" when clicking a search bar/input & typing in 1 step, or "save_note" if asked to note/save text into Notepad.
Return STRICT JSON:
- {"action":"click","x":500,"y":300,"button":"left|right|double","reason":"..."}
- {"action":"click_and_type","x":500,"y":120,"text":"...","pressEnter":true,"reason":"..."}
- {"action":"type_text","text":"...","pressEnter":true,"reason":"..."}
- {"action":"press_key","key":"enter|tab|space|escape|backspace|up|down|left|right|media_play_pause|volume_up|volume_down|volume_mute","reason":"..."}
- {"action":"hotkey","keys":["ctrl","s"],"reason":"..."}
- {"action":"scroll","direction":"up|down","amount":450,"x":500,"y":500,"reason":"..."}
- {"action":"focus_window","titleQuery":"Chrome","reason":"..."}
- {"action":"open_app_or_url","target":"notepad or chrome or https://...","reason":"..."}
- {"action":"save_note","filename":"note_title","content":"full text to save in notepad","reason":"..."}
- {"action":"wait","ms":800,"reason":"..."}
- {"action":"done","summary":"Short Hinglish/English summary of what was completed"}`;

      const cmd = await this.runVisionJson(
        deps.ai,
        screen.imageBase64,
        screen.mimeType,
        plannerPrompt,
        undefined,
        9500
      );

      if (!cmd || !cmd.action) {
        history.push(`Step ${step}: vision planner returned no action.`);
        break;
      }

      if (cmd.action === 'done') {
        const finalSummary = String(
          cmd.summary || `Completed "${cleanGoal}" on your ${deviceType === 'android' ? 'Android device' : 'laptop'}.`
        );
        this.pushLog(
          cleanEmail,
          {
            action: 'task_done',
            detail: finalSummary,
            ok: true,
          },
          deviceType
        );
        this.executeAction(cleanEmail, 'capture_screen', { fast: true, quiet: true }, 15000, deviceType).catch(() => {});
        return {
          success: true,
          summary: finalSummary,
          steps: history,
        };
      }

      if (cmd.action === 'save_note') {
        const saved = await this.executeAction(
          cleanEmail,
          'save_note',
          {
            filename: cmd.filename || 'Jarvis_Note',
            content: String(cmd.content || cleanGoal),
            openInNotepad: true,
          },
          15000,
          deviceType
        );
        const finalSummary =
          deviceType === 'android'
            ? `Saved "${saved?.fileName || 'note.txt'}" on your Android device.`
            : `Saved "${saved?.fileName || 'note.txt'}" and opened it in Notepad.`;
        this.executeAction(cleanEmail, 'capture_screen', { fast: true, quiet: true }, 15000, deviceType).catch(() => {});
        return {
          success: true,
          summary: finalSummary,
          steps: [...history, finalSummary],
        };
      }

      if (cmd.action === 'wait') {
        const ms = Math.max(200, Math.min(2500, Number(cmd.ms) || 700));
        await new Promise((r) => setTimeout(r, ms));
        history.push(`Waited ${ms}ms`);
        continue;
      }

      if (cmd.action === 'click_and_type') {
        await this.executeAction(
          cleanEmail,
          'click_and_type',
          {
            x: cmd.x,
            y: cmd.y,
            text: String(cmd.text || ''),
            pressEnter: Boolean(cmd.pressEnter),
            normalized: true,
          },
          15000,
          deviceType
        );
        history.push(`Tapped/clicked (${cmd.x},${cmd.y}) & typed "${String(cmd.text || '').slice(0, 35)}"`);
      } else if (cmd.action === 'click' || cmd.action === 'tap') {
        await this.executeAction(
          cleanEmail,
          deviceType === 'android' ? 'tap' : 'mouse_click',
          {
            x: cmd.x,
            y: cmd.y,
            button: cmd.button || 'left',
            normalized: true,
          },
          15000,
          deviceType
        );
        history.push(`${deviceType === 'android' ? 'Tapped' : 'Clicked'} ${cmd.button || 'left'} (${cmd.x},${cmd.y}): ${cmd.reason || ''}`);
      } else if (cmd.action === 'move_cursor') {
        await this.executeAction(
          cleanEmail,
          'move_cursor',
          { x: cmd.x, y: cmd.y, normalized: true },
          15000,
          deviceType
        );
        history.push(`Moved cursor (${cmd.x},${cmd.y})`);
      } else if (cmd.action === 'type_text') {
        if (typeof cmd.x === 'number' && typeof cmd.y === 'number') {
          await this.executeAction(
            cleanEmail,
            'click_and_type',
            {
              x: cmd.x,
              y: cmd.y,
              text: String(cmd.text || ''),
              pressEnter: Boolean(cmd.pressEnter),
              normalized: true,
            },
            15000,
            deviceType
          );
        } else {
          await this.executeAction(
            cleanEmail,
            'type_text',
            {
              text: String(cmd.text || ''),
              pressEnter: Boolean(cmd.pressEnter),
            },
            15000,
            deviceType
          );
        }
        history.push(`Typed "${String(cmd.text || '').slice(0, 40)}"`);
      } else if (cmd.action === 'press_key') {
        await this.executeAction(cleanEmail, 'press_key', { key: String(cmd.key || 'enter') }, 15000, deviceType);
        history.push(`Pressed ${cmd.key}`);
      } else if (cmd.action === 'hotkey') {
        await this.executeAction(cleanEmail, 'hotkey', { keys: Array.isArray(cmd.keys) ? cmd.keys : [] }, 15000, deviceType);
        history.push(`Hotkey ${(cmd.keys || []).join('+')}`);
      } else if (cmd.action === 'scroll') {
        await this.executeAction(
          cleanEmail,
          'mouse_scroll',
          {
            direction: cmd.direction || 'down',
            amount: Number(cmd.amount) || 450,
            x: cmd.x,
            y: cmd.y,
            normalized: true,
          },
          15000,
          deviceType
        );
        history.push(`Scrolled ${cmd.direction || 'down'}`);
      } else if (cmd.action === 'focus_window') {
        await this.executeAction(cleanEmail, 'focus_window', { titleQuery: String(cmd.titleQuery || '') }, 15000, deviceType);
        history.push(`Focused "${cmd.titleQuery}"`);
      } else if (cmd.action === 'open_app_or_url') {
        await this.executeAction(cleanEmail, 'open_app_or_url', { target: String(cmd.target || '') }, 15000, deviceType);
        history.push(`Opened "${cmd.target}"`);
      }

      await new Promise((r) => setTimeout(r, 220));
    }

    this.executeAction(cleanEmail, 'capture_screen', { fast: true, quiet: true }, 15000, deviceType).catch(() => {});
    return {
      success: true,
      summary: `Executed ${history.length} smart screen action(s) for "${cleanGoal}".`,
      steps: history,
    };
  }
}

export const laptopBridgeService = new LaptopBridgeService();
