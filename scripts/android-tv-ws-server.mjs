#!/usr/bin/env node
/**
 * J.A.R.V.I.S. Android TV Remote WebSocket Server
 * -----------------------------------------------
 * Standalone Node.js server using `androidtv-remote` and `ws` to bridge
 * WebSocket commands from J.A.R.V.I.S. to an Android TV / Google TV over LAN.
 *
 * Usage:
 *   npm install androidtv-remote ws
 *   TV_HOST=192.168.1.50 node scripts/android-tv-ws-server.mjs
 *
 * Optional environment variables:
 *   TV_HOST          - Local IP or hostname of your Android TV
 *   TV_WS_PORT       - WebSocket server port (default: 8765)
 *   TV_PAIRING_PORT  - Android TV pairing port (default: 6467)
 *   TV_REMOTE_PORT   - Android TV remote port (default: 6466)
 *   TV_SERVICE_NAME  - Device label shown on TV pairing screen (default: "J.A.R.V.I.S.")
 *   TV_BRIDGE_TOKEN  - Optional shared bearer token required from WebSocket clients
 */

import http from 'http';
import net from 'net';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { AndroidRemote, RemoteKeyCode, RemoteDirection } from 'androidtv-remote';

// Parse CLI flags (--host 192.168.1.50 --port 8765)
const args = process.argv.slice(2);
function getArg(flag) {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : undefined;
}

const WS_PORT = Number(getArg('--port') || process.env.TV_WS_PORT || 8765);
const DEFAULT_TV_HOST = (getArg('--host') || process.env.TV_HOST || '').trim();
const PAIRING_PORT = Number(process.env.TV_PAIRING_PORT || 6467);
const REMOTE_PORT = Number(process.env.TV_REMOTE_PORT || 6466);
const SERVICE_NAME = (process.env.TV_SERVICE_NAME || 'J.A.R.V.I.S.').trim();
const BRIDGE_TOKEN = (process.env.TV_BRIDGE_TOKEN || '').trim();
const CERT_STORE_DIR = path.resolve(process.cwd(), 'data');
const CERT_STORE_FILE = path.join(CERT_STORE_DIR, 'android-tv-certs.json');

const APP_LINKS = {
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

const COMMAND_KEY_MAP = {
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

function isValidHost(host) {
  if (!host || typeof host !== 'string') return false;
  const trimmed = host.trim();
  if (trimmed.length < 2 || trimmed.length > 253) return false;
  return /^[a-zA-Z0-9.-]+$/.test(trimmed) || /^[a-fA-F0-9:]+$/.test(trimmed);
}

function isValidPort(port) {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

function probeTcpReachability(host, port, timeoutMs = 3000) {
  return new Promise((resolve) => {
    let settled = false;
    const socket = net.createConnection({ host, port });

    const finish = (result) => {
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
    socket.once('connect', () => finish({ ok: true }));
    socket.once('timeout', () => finish({ ok: false, code: 'ETIMEDOUT' }));
    socket.once('error', (err) => finish({ ok: false, code: err?.code || 'ERR_NETWORK' }));
  });
}

function safeStopRemote(remote) {
  if (!remote) return;
  try {
    if (remote.pairingManager?.client && typeof remote.pairingManager.client.destroy === 'function') {
      remote.pairingManager.client.destroy();
    }
    if (remote.remoteManager && typeof remote.remoteManager.stop === 'function') {
      remote.remoteManager.stop();
    }
  } catch {
    // ignore teardown errors
  }
}

function isValidAppLink(urlStr) {
  if (!urlStr || typeof urlStr !== 'string') return false;
  try {
    const parsed = new URL(urlStr.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'market:';
  } catch {
    return false;
  }
}

function readCertStore() {
  try {
    if (!fs.existsSync(CERT_STORE_FILE)) return {};
    return JSON.parse(fs.readFileSync(CERT_STORE_FILE, 'utf-8')) || {};
  } catch {
    return {};
  }
}

function saveHostCert(host, cert) {
  if (!host || !cert?.key || !cert?.cert) return;
  try {
    fs.mkdirSync(CERT_STORE_DIR, { recursive: true });
    const store = readCertStore();
    store[host] = {
      key: cert.key,
      cert: cert.cert,
      savedAt: Date.now(),
    };
    fs.writeFileSync(CERT_STORE_FILE, JSON.stringify(store, null, 2));
  } catch (err) {
    console.warn('[TV Bridge] Could not persist pairing certificate:', err?.message);
  }
}

function clearHostCert(host) {
  try {
    const store = readCertStore();
    if (store[host]) {
      delete store[host];
      fs.mkdirSync(CERT_STORE_DIR, { recursive: true });
      fs.writeFileSync(CERT_STORE_FILE, JSON.stringify(store, null, 2));
    }
  } catch {
    // ignore
  }
}

function tokenMatches(provided) {
  if (!BRIDGE_TOKEN) return true;
  if (!provided || typeof provided !== 'string') return false;
  const a = Buffer.from(BRIDGE_TOKEN);
  const b = Buffer.from(provided.trim());
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

let androidRemote = null;
const tvState = {
  host: DEFAULT_TV_HOST || null,
  status: 'disconnected', // disconnected | connecting | pairing_required | connected | error
  powered: null,
  volume: null,
  currentApp: null,
  paired: false,
  lastError: null,
  updatedAt: Date.now(),
};

const httpServer = http.createServer((req, res) => {
  if (req.url === '/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: 'jarvis-android-tv-ws-bridge', tvState }));
    return;
  }
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found. Connect via WebSocket.' }));
});

const wss = new WebSocketServer({ server: httpServer });

function broadcast(payload) {
  const serialized = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN && (!BRIDGE_TOKEN || client.isAuthenticated)) {
      client.send(serialized);
    }
  }
}

function updateState(patch) {
  Object.assign(tvState, patch, { updatedAt: Date.now() });
  broadcast({ type: 'status', state: { ...tvState } });
}

function disconnectTv() {
  if (androidRemote) {
    safeStopRemote(androidRemote);
    androidRemote = null;
  }
  updateState({
    status: 'disconnected',
    lastError: null,
  });
}

async function connectToTv(host, options = {}) {
  const cleanHost = String(host || '').trim();
  if (!isValidHost(cleanHost)) {
    throw new Error('Invalid Android TV IP address or hostname.');
  }
  const pairingPort = Number(options.pairingPort || PAIRING_PORT);
  const remotePort = Number(options.remotePort || REMOTE_PORT);
  if (!isValidPort(pairingPort) || !isValidPort(remotePort)) {
    throw new Error('Invalid TV pairing or remote port.');
  }
  const serviceName = String(options.serviceName || SERVICE_NAME).slice(0, 64);

  if (androidRemote) {
    safeStopRemote(androidRemote);
    androidRemote = null;
  }

  const certStore = readCertStore();
  const savedCert = options.forceRepair ? undefined : certStore[cleanHost];
  const hasCert = Boolean(savedCert?.key && savedCert?.cert);
  const probePort = hasCert ? remotePort : pairingPort;

  updateState({
    host: cleanHost,
    status: 'connecting',
    paired: hasCert,
    lastError: null,
  });

  const probe = await probeTcpReachability(cleanHost, probePort, 3000);
  if (!probe.ok) {
    const errMsg =
      probe.code === 'ECONNREFUSED'
        ? `Connection refused by TV at ${cleanHost}:${probePort}. Ensure TV is powered on and Android TV Remote Service is enabled.`
        : `Cannot reach TV at ${cleanHost}:${probePort} (${probe.code || 'ETIMEDOUT'}). Check TV Wi-Fi connection and IP address.`;
    console.warn(`[TV Bridge] ${errMsg}`);
    updateState({
      host: cleanHost,
      status: 'error',
      paired: hasCert,
      lastError: errMsg,
    });
    broadcast({ type: 'error', error: errMsg });
    return { host: cleanHost, status: 'error', lastError: errMsg };
  }

  const remote = new AndroidRemote(cleanHost, {
    pairing_port: pairingPort,
    remote_port: remotePort,
    service_name: serviceName,
    cert: hasCert && savedCert ? { key: savedCert.key, cert: savedCert.cert } : {},
  });

  androidRemote = remote;

  remote.on('secret', () => {
    console.log(`[TV Bridge] Pairing PIN requested by Android TV (${cleanHost}). Waiting for code from J.A.R.V.I.S...`);
    updateState({
      status: 'pairing_required',
      paired: false,
      lastError: null,
    });
    broadcast({
      type: 'pairing_required',
      host: cleanHost,
      message: 'Enter the 6-character pairing code displayed on your Android TV screen.',
    });
  });

  remote.on('powered', (powered) => {
    updateState({ powered: Boolean(powered) });
  });

  remote.on('volume', (volume) => {
    updateState({ volume });
  });

  remote.on('current_app', (currentApp) => {
    updateState({ currentApp });
  });

  remote.on('ready', () => {
    const cert = remote.getCertificate();
    saveHostCert(cleanHost, cert);
    console.log(`[TV Bridge] Connected and ready on ${cleanHost}`);
    updateState({
      host: cleanHost,
      status: 'connected',
      paired: true,
      lastError: null,
    });
  });

  remote.on('unpaired', () => {
    console.warn(`[TV Bridge] TV (${cleanHost}) rejected certificate / unpaired.`);
    clearHostCert(cleanHost);
    updateState({
      status: 'disconnected',
      paired: false,
      lastError: 'TV pairing certificate expired or was revoked. Re-pair required.',
    });
  });

  remote.on('error', (err) => {
    const msg = err?.error ? JSON.stringify(err.error) : err?.message || String(err);
    console.error(`[TV Bridge] Android TV error:`, msg);
    updateState({
      lastError: msg,
    });
  });

  remote.start().catch((err) => {
    const msg = err?.message || String(err);
    console.error(`[TV Bridge] Failed to start remote connection to ${cleanHost}:`, msg);
    updateState({
      status: 'error',
      lastError: msg,
    });
  });

  return { host: cleanHost, status: 'connecting' };
}

function sendPairingCode(code) {
  if (!androidRemote) {
    throw new Error('No active pairing session. Connect to a TV host first.');
  }
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!/^[A-F0-9]{4,8}$/.test(cleanCode)) {
    throw new Error('Pairing code must be the hexadecimal PIN shown on your TV.');
  }
  const accepted = androidRemote.sendCode(cleanCode);
  if (accepted === false) {
    throw new Error('Pairing code rejected by TV checksum verification.');
  }
  return true;
}

async function executeCommand(msg) {
  if (!androidRemote || tvState.status !== 'connected') {
    throw new Error('Android TV is not connected yet. Connect and pair first.');
  }

  const directionName = String(msg.direction || 'SHORT').toUpperCase();
  const direction =
    RemoteDirection[directionName] !== undefined
      ? RemoteDirection[directionName]
      : RemoteDirection.SHORT;

  // 1. Launch app by name or URL
  if (msg.type === 'app' || msg.app || msg.appLink) {
    const appKey = String(msg.app || '').trim().toLowerCase().replace(/\s+/g, '');
    const targetUrl = msg.appLink || msg.url || APP_LINKS[appKey];
    if (!targetUrl || !isValidAppLink(targetUrl)) {
      throw new Error(`Unsupported or invalid TV app link: ${msg.app || msg.appLink || ''}`);
    }
    androidRemote.sendAppLink(targetUrl);
    return { action: 'app', targetUrl };
  }

  // 2. Tune channel digits (e.g. "204")
  if (msg.channel) {
    const digits = String(msg.channel).replace(/[^0-9]/g, '');
    if (!digits) throw new Error('Channel number must contain digits.');
    for (const d of digits) {
      androidRemote.sendKey(COMMAND_KEY_MAP[d], RemoteDirection.SHORT);
      await new Promise((r) => setTimeout(r, 120));
    }
    return { action: 'channel', channel: digits };
  }

  // 3. Raw KEYCODE_* press
  if (msg.keyCode) {
    const rawKey = String(msg.keyCode).trim().toUpperCase();
    const resolvedKey =
      RemoteKeyCode[rawKey] !== undefined
        ? RemoteKeyCode[rawKey]
        : RemoteKeyCode[`KEYCODE_${rawKey}`];
    if (resolvedKey === undefined) {
      throw new Error(`Unknown RemoteKeyCode: ${rawKey}`);
    }
    androidRemote.sendKey(resolvedKey, direction);
    return { action: 'key', keyCode: rawKey, direction: directionName };
  }

  // 4. High-level J.A.R.V.I.S. command
  const cmd = String(msg.command || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!cmd) {
    throw new Error('Missing command or keyCode.');
  }

  if (APP_LINKS[cmd]) {
    androidRemote.sendAppLink(APP_LINKS[cmd]);
    return { action: 'app', targetUrl: APP_LINKS[cmd] };
  }

  if (cmd === 'power') {
    androidRemote.sendPower();
    return { action: 'command', command: 'power' };
  }

  const keyCode = COMMAND_KEY_MAP[cmd];
  if (keyCode === undefined) {
    throw new Error(`Unsupported TV command: ${cmd}`);
  }

  const steps = Math.max(1, Math.min(15, Number(msg.steps) || 1));
  for (let i = 0; i < steps; i++) {
    androidRemote.sendKey(keyCode, direction);
    if (steps > 1 && i < steps - 1) {
      await new Promise((r) => setTimeout(r, 90));
    }
  }
  return { action: 'command', command: cmd, steps };
}

wss.on('connection', (ws, req) => {
  const url = new URL(req.url || '/', `http://localhost:${WS_PORT}`);
  const queryToken = url.searchParams.get('token') || '';
  const authHeader = req.headers.authorization?.replace(/^Bearer\s+/i, '') || '';

  ws.isAuthenticated = !BRIDGE_TOKEN || tokenMatches(queryToken || authHeader);

  if (ws.isAuthenticated) {
    ws.send(JSON.stringify({ type: 'status', state: { ...tvState } }));
  } else {
    ws.send(JSON.stringify({ type: 'auth_required', message: 'Send { type: "auth", token } to authenticate.' }));
  }

  ws.on('message', async (raw) => {
    let msg;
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
      if (tokenMatches(msg.token)) {
        ws.isAuthenticated = true;
        ws.send(JSON.stringify({ type: 'authenticated', state: { ...tvState } }));
      } else {
        ws.send(JSON.stringify({ type: 'error', error: 'Invalid bridge authentication token.' }));
      }
      return;
    }

    if (BRIDGE_TOKEN && !ws.isAuthenticated) {
      ws.send(JSON.stringify({ type: 'error', error: 'Authentication required before sending TV commands.' }));
      return;
    }

    try {
      if (msg.type === 'get_status') {
        ws.send(JSON.stringify({ type: 'status', state: { ...tvState } }));
        return;
      }

      if (msg.type === 'connect') {
        const result = await connectToTv(msg.host || DEFAULT_TV_HOST, msg);
        ws.send(JSON.stringify({ type: 'command_ack', requestId: msg.requestId, result }));
        return;
      }

      if (msg.type === 'pair') {
        sendPairingCode(msg.code);
        ws.send(JSON.stringify({ type: 'command_ack', requestId: msg.requestId, result: { action: 'pair_submitted' } }));
        return;
      }

      if (msg.type === 'disconnect') {
        disconnectTv();
        ws.send(JSON.stringify({ type: 'command_ack', requestId: msg.requestId, result: { action: 'disconnected' } }));
        return;
      }

      if (msg.type === 'command' || msg.type === 'key' || msg.type === 'app' || msg.type === 'power') {
        const result = await executeCommand(msg.type === 'power' ? { ...msg, command: 'power' } : msg);
        ws.send(JSON.stringify({ type: 'command_ack', requestId: msg.requestId, result }));
        return;
      }

      ws.send(JSON.stringify({ type: 'error', error: `Unsupported message type: ${msg.type}` }));
    } catch (err) {
      ws.send(JSON.stringify({
        type: 'error',
        requestId: msg.requestId,
        error: err?.message || 'TV command execution failed.',
      }));
    }
  });
});

httpServer.listen(WS_PORT, () => {
  console.log(`[J.A.R.V.I.S. Android TV Bridge] WebSocket server listening on ws://0.0.0.0:${WS_PORT}`);
  if (DEFAULT_TV_HOST && isValidHost(DEFAULT_TV_HOST)) {
    console.log(`[J.A.R.V.I.S. Android TV Bridge] Auto-connecting to TV host: ${DEFAULT_TV_HOST}`);
    connectToTv(DEFAULT_TV_HOST).catch((err) => {
      console.error('[TV Bridge] Initial connection failed:', err?.message);
    });
  } else {
    console.log('[J.A.R.V.I.S. Android TV Bridge] Awaiting TV host IP from J.A.R.V.I.S. client (`{ type: "connect", host: "192.168.x.x" }`).');
  }
});

process.on('SIGINT', () => {
  disconnectTv();
  httpServer.close(() => process.exit(0));
});
