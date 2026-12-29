#!/usr/bin/env node
/**
 * J.A.R.V.I.S. Android Phone & Tablet Automation Agent
 * ----------------------------------------------------
 * Controls any Android Phone or Android Tablet via ADB (USB or Wi-Fi Wireless Debugging,
 * or directly on-device via Termux `pkg install -y nodejs android-tools`).
 *
 * Features:
 * - Dual Transport:
 *     1) Direct Cloud WebSocket (/android-ws?role=agent&token=...)
 *     2) Built-in Local Browser Relay Server on 127.0.0.1:47822 (WS + HTTP + Bridge page)
 * - Instant Millisecond App Launcher (pre-indexed `pm list packages` + curated Android map)
 * - Touchscreen Tap, Double Tap, Long Press, Swipe/Scroll, Hardware Keys & Unicode Text Input
 * - Live Screen Capture (`adb exec-out screencap -p`) & Note Saving (`/sdcard/Documents/JarvisNotes`)
 *
 * Usage:
 *   node jarvis-android-agent.mjs --server wss://your-host/android-ws --token YOUR_TOKEN
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

function loadWebSocket() {
  try {
    const wsPkg = require('ws');
    return {
      WebSocket: wsPkg.WebSocket || wsPkg.default || wsPkg,
      WebSocketServer: wsPkg.WebSocketServer,
    };
  } catch {
    return {
      WebSocket: typeof globalThis.WebSocket !== 'undefined' ? globalThis.WebSocket : null,
      WebSocketServer: null,
    };
  }
}

const { WebSocket: WS, WebSocketServer } = loadWebSocket();

const args = process.argv.slice(2);
const argMap = new Map();
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--') && i + 1 < args.length) {
    argMap.set(args[i].slice(2), args[i + 1]);
    i++;
  }
}

const SERVER_URL = argMap.get('server') || process.env.JARVIS_SERVER_URL || '';
const PAIR_TOKEN = argMap.get('token') || process.env.JARVIS_PAIR_TOKEN || '';
const LOCAL_PORT = Number(argMap.get('local-port') || process.env.JARVIS_ANDROID_LOCAL_PORT || 47822);
const PINNED_SERIAL = String(argMap.get('serial') || process.env.JARVIS_ADB_SERIAL || '').trim();

if (!SERVER_URL || !PAIR_TOKEN) {
  console.error('Usage: node jarvis-android-agent.mjs --server <wss://.../android-ws> --token <TOKEN>');
  process.exit(1);
}

// =========================================================================
// SAFE EXECUTOR & ADB HELPERS (strictly arg arrays — zero shell injection)
// =========================================================================
let detectedSerial = PINNED_SERIAL;
let deviceInfo = {
  hostname: os.hostname(),
  platform: 'android',
  adbConnected: false,
  adbSerial: '',
  deviceModel: 'Android Phone / Tablet',
  androidVersion: '',
  screenWidth: 1080,
  screenHeight: 2400,
  cursorX: 540,
  cursorY: 1200,
  activeWindow: '',
  openWindows: [],
  installedAppCount: 0,
};

function sanitizeSerial(val) {
  const clean = String(val || '').trim();
  if (!clean) return '';
  if (!/^[a-zA-Z0-9._:-]+$/.test(clean)) return '';
  return clean;
}

async function runAdb(adbArgs, opts = {}) {
  const timeout = opts.timeout || 10000;
  const serial = sanitizeSerial(opts.serial ?? detectedSerial);
  const fullArgs = serial && adbArgs[0] !== 'devices' && adbArgs[0] !== 'pair' && adbArgs[0] !== 'connect' && adbArgs[0] !== 'disconnect'
    ? ['-s', serial, ...adbArgs]
    : adbArgs;
  return execFileAsync('adb', fullArgs, {
    timeout,
    maxBuffer: opts.maxBuffer || 18 * 1024 * 1024,
    encoding: opts.encoding || 'utf8',
    windowsHide: true,
  });
}

async function ensureAdbDevice() {
  try {
    const { stdout } = await execFileAsync('adb', ['devices'], { timeout: 4500, windowsHide: true });
    const lines = String(stdout || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('List of devices'));
    const online = [];
    for (const line of lines) {
      const parts = line.split(/\s+/);
      if (parts.length >= 2 && parts[1] === 'device' && sanitizeSerial(parts[0])) {
        online.push(parts[0]);
      }
    }
    if (PINNED_SERIAL && online.includes(PINNED_SERIAL)) {
      detectedSerial = PINNED_SERIAL;
    } else if (detectedSerial && online.includes(detectedSerial)) {
      // Keep active
    } else {
      detectedSerial = online[0] || '';
    }
    deviceInfo.adbSerial = detectedSerial;
    deviceInfo.adbConnected = Boolean(detectedSerial);
    return online;
  } catch {
    deviceInfo.adbConnected = false;
    deviceInfo.adbSerial = '';
    return [];
  }
}

// =========================================================================
// INSTANT MILLISECOND ANDROID PACKAGE INDEXER
// =========================================================================
const CURATED_ANDROID_PACKAGES = {
  youtube: 'com.google.android.youtube',
  yt: 'com.google.android.youtube',
  ytmusic: 'com.google.android.apps.youtube.music',
  youtubemusic: 'com.google.android.apps.youtube.music',
  whatsapp: 'com.whatsapp',
  whatsappbusiness: 'com.whatsapp.w4b',
  instagram: 'com.instagram.android',
  insta: 'com.instagram.android',
  facebook: 'com.facebook.katana',
  fb: 'com.facebook.katana',
  messenger: 'com.facebook.orca',
  telegram: 'org.telegram.messenger',
  discord: 'com.discord',
  snapchat: 'com.snapchat.android',
  spotify: 'com.spotify.music',
  chrome: 'com.android.chrome',
  browser: 'com.android.chrome',
  gmail: 'com.google.android.gm',
  email: 'com.google.android.gm',
  maps: 'com.google.android.apps.maps',
  googlemaps: 'com.google.android.apps.maps',
  drive: 'com.google.android.apps.docs',
  googledrive: 'com.google.android.apps.docs',
  docs: 'com.google.android.apps.docs.editors.docs',
  sheets: 'com.google.android.apps.docs.editors.sheets',
  keep: 'com.google.android.keep',
  notes: 'com.google.android.keep',
  settings: 'com.android.settings',
  playstore: 'com.android.vending',
  play: 'com.android.vending',
  photos: 'com.google.android.apps.photos',
  gallery: 'com.google.android.apps.photos',
  camera: 'com.android.camera2',
  clock: 'com.google.android.deskclock',
  alarm: 'com.google.android.deskclock',
  calculator: 'com.google.android.calculator',
  calc: 'com.google.android.calculator',
  calendar: 'com.google.android.calendar',
  phone: 'com.google.android.dialer',
  dialer: 'com.google.android.dialer',
  messages: 'com.google.android.apps.messaging',
  sms: 'com.google.android.apps.messaging',
  files: 'com.google.android.apps.nbu.files',
  netflix: 'com.netflix.mediaclient',
  primevideo: 'com.amazon.avod.thirdpartyclient',
  amazon: 'in.amazon.mShop.android.shopping',
  hotstar: 'in.startv.hotstar',
  jiohotstar: 'in.startv.hotstar',
  chatgpt: 'com.openai.chatgpt',
  gemini: 'com.google.android.apps.bard',
  zoom: 'us.zoom.videomeetings',
  teams: 'com.microsoft.teams',
  word: 'com.microsoft.office.word',
  excel: 'com.microsoft.office.excel',
  powerpoint: 'com.microsoft.office.powerpoint',
  termux: 'com.termux',
  twitter: 'com.twitter.android',
  x: 'com.twitter.android',
  reddit: 'com.reddit.frontpage',
  linkedin: 'com.linkedin.android',
  uber: 'com.ubercab',
  zomato: 'com.application.zomato',
  swiggy: 'in.swiggy.android',
  paytm: 'net.one97.paytm',
  phonepe: 'com.phonepe.app',
  gpay: 'com.google.android.apps.nbu.paisa.user',
  googlepay: 'com.google.android.apps.nbu.paisa.user',
};

let installedPackageSet = new Set();
let packageAliasIndex = new Map();
let lastIndexedAt = 0;

function normalizeAppKey(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

async function refreshInstalledPackageIndex() {
  if (!detectedSerial) return 0;
  try {
    const { stdout } = await runAdb(['shell', 'pm', 'list', 'packages'], { timeout: 6000 });
    const nextSet = new Set();
    const nextMap = new Map();

    // Seed curated aliases if installed (or fall back later)
    for (const line of String(stdout || '').split(/\r?\n/)) {
      const m = line.trim().match(/^package:([a-zA-Z0-9._-]+)$/);
      if (!m) continue;
      const pkg = m[1];
      nextSet.add(pkg);

      const cleanFull = normalizeAppKey(pkg);
      if (cleanFull) nextMap.set(cleanFull, pkg);

      const segs = pkg.split('.').filter((seg) => !['com', 'org', 'net', 'io', 'in', 'app', 'apps', 'android', 'google', 'sec', 'miui', 'xiaomi', 'oneplus', 'oppo', 'vivo', 'motorola', 'lenovo'].includes(seg.toLowerCase()));
      for (const seg of segs) {
        const k = normalizeAppKey(seg);
        if (k && k.length >= 2 && !nextMap.has(k)) {
          nextMap.set(k, pkg);
        }
      }
      if (segs.length >= 2) {
        const joined = normalizeAppKey(segs.join(''));
        if (joined && !nextMap.has(joined)) nextMap.set(joined, pkg);
      }
    }

    // Override curated defaults only if the curated pkg is actually installed
    for (const [alias, curatedPkg] of Object.entries(CURATED_ANDROID_PACKAGES)) {
      if (nextSet.has(curatedPkg)) {
        nextMap.set(alias, curatedPkg);
      }
    }

    installedPackageSet = nextSet;
    packageAliasIndex = nextMap;
    lastIndexedAt = Date.now();
    deviceInfo.installedAppCount = nextSet.size;
    return nextSet.size;
  } catch {
    return installedPackageSet.size;
  }
}

async function refreshDeviceTelemetry() {
  const devices = await ensureAdbDevice();
  if (devices.length === 0) return deviceInfo;

  try {
    const [modelOut, verOut, sizeOut, winOut] = await Promise.allSettled([
      runAdb(['shell', 'getprop', 'ro.product.model'], { timeout: 2500 }),
      runAdb(['shell', 'getprop', 'ro.build.version.release'], { timeout: 2500 }),
      runAdb(['shell', 'wm', 'size'], { timeout: 2500 }),
      runAdb(['shell', 'dumpsys', 'window', 'windows'], { timeout: 3500 }),
    ]);

    if (modelOut.status === 'fulfilled' && modelOut.value.stdout.trim()) {
      deviceInfo.deviceModel = modelOut.value.stdout.trim();
      deviceInfo.hostname = deviceInfo.deviceModel;
    }
    if (verOut.status === 'fulfilled' && verOut.value.stdout.trim()) {
      deviceInfo.androidVersion = `Android ${verOut.value.stdout.trim()}`;
    }
    if (sizeOut.status === 'fulfilled') {
      const m = String(sizeOut.value.stdout || '').match(/(\d{3,4})x(\d{3,4})/);
      if (m) {
        deviceInfo.screenWidth = Number(m[1]);
        deviceInfo.screenHeight = Number(m[2]);
      }
    }
    if (winOut.status === 'fulfilled') {
      const winText = String(winOut.value.stdout || '');
      const focusMatch = winText.match(/mCurrentFocus=Window\{[^\s]+\s+[^\s]+\s+([^}\s]+)/);
      if (focusMatch?.[1]) {
        deviceInfo.activeWindow = focusMatch[1];
      }
    }
    if (Date.now() - lastIndexedAt > 120000 || installedPackageSet.size === 0) {
      await refreshInstalledPackageIndex();
    }
  } catch {}
  return deviceInfo;
}

function resolveAndroidCoords(params = {}) {
  const w = deviceInfo.screenWidth || 1080;
  const h = deviceInfo.screenHeight || 2400;
  let px = Number(params.x);
  let py = Number(params.y);
  if (!Number.isFinite(px)) px = deviceInfo.cursorX || Math.round(w / 2);
  else if (params.normalized || (px >= 0 && px <= 1000 && params.normalized !== false)) {
    // Allow explicit pixel when normalized === false; otherwise scale 0..1000
    if (params.normalized === true || (px <= 1000 && py <= 1000 && params.pixels !== true)) {
      px = Math.round((px / 1000) * w);
    }
  }
  if (!Number.isFinite(py)) py = deviceInfo.cursorY || Math.round(h / 2);
  else if (params.normalized === true || (py <= 1000 && Number(params.x) <= 1000 && params.pixels !== true)) {
    py = Math.round((py / 1000) * h);
  }
  px = Math.max(0, Math.min(w - 1, Math.round(px)));
  py = Math.max(0, Math.min(h - 1, Math.round(py)));
  return { px, py };
}

const KEYCODE_MAP = {
  home: '3',
  back: '4',
  call: '5',
  endcall: '6',
  up: '19',
  down: '20',
  left: '21',
  right: '22',
  volume_up: '24',
  vol_up: '24',
  volume_down: '25',
  vol_down: '25',
  power: '26',
  camera: '27',
  tab: '61',
  space: '62',
  enter: '66',
  backspace: '67',
  delete: '67',
  menu: '82',
  media_play_pause: '85',
  play_pause: '85',
  media_stop: '86',
  media_next: '87',
  next: '87',
  media_prev: '88',
  prev: '88',
  escape: '111',
  esc: '111',
  volume_mute: '164',
  mute: '164',
  recents: '187',
  app_switch: '187',
  wake: '224',
  sleep: '223',
};

let lastScreenCapAt = 0;
let lastScreenCapResult = null;

async function handleAction(action, params = {}) {
  await ensureAdbDevice();

  if (action === 'pair_adb' || action === 'connect_adb') {
    const hostPort = String(params.hostPort || '').trim();
    if (!/^[a-zA-Z0-9.-]+:\d{1,5}$/.test(hostPort)) {
      throw new Error('Provide a valid IP:Port from Android Wireless Debugging (e.g., 192.168.1.25:41234).');
    }
    if (action === 'pair_adb') {
      const code = String(params.pairCode || '').trim();
      if (!/^\d{4,8}$/.test(code)) {
        throw new Error('Provide the 6-digit Wireless Debugging pairing code.');
      }
      const { stdout, stderr } = await execFileAsync('adb', ['pair', hostPort, code], {
        timeout: 12000,
        windowsHide: true,
      });
      await refreshDeviceTelemetry();
      return {
        paired: true,
        output: String(stdout || stderr || 'Paired').trim(),
        info: { ...deviceInfo },
      };
    } else {
      const { stdout, stderr } = await execFileAsync('adb', ['connect', hostPort], {
        timeout: 10000,
        windowsHide: true,
      });
      detectedSerial = hostPort;
      await refreshDeviceTelemetry();
      return {
        connected: deviceInfo.adbConnected,
        output: String(stdout || stderr || 'Connected').trim(),
        info: { ...deviceInfo },
      };
    }
  }

  if (action === 'get_fast_info' || action === 'get_info' || action === 'list_windows') {
    await refreshDeviceTelemetry();
    return {
      ...deviceInfo,
      info: { ...deviceInfo },
    };
  }

  if (!detectedSerial) {
    throw new Error(
      'No Android phone/tablet detected over ADB yet. Enable USB Debugging or Wireless Debugging and pair in the Android Control tab.'
    );
  }

  if (action === 'list_apps') {
    if (installedPackageSet.size === 0) await refreshInstalledPackageIndex();
    return {
      count: installedPackageSet.size,
      packages: Array.from(installedPackageSet).slice(0, 150),
      aliases: Object.keys(CURATED_ANDROID_PACKAGES),
      info: { ...deviceInfo },
    };
  }

  if (action === 'capture_screen') {
    const now = Date.now();
    if (params.fast && lastScreenCapResult && now - lastScreenCapAt < 180) {
      return { ...lastScreenCapResult, cached: true, info: { ...deviceInfo } };
    }
    const { stdout } = await runAdb(['exec-out', 'screencap', '-p'], {
      encoding: 'buffer',
      timeout: 8000,
      maxBuffer: 18 * 1024 * 1024,
    });
    const buf = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout || '');
    if (buf.length < 256) {
      throw new Error('Could not capture Android screen frame (check screen is unlocked).');
    }
    const payload = {
      imageBase64: buf.toString('base64'),
      mimeType: 'image/png',
      screenWidth: deviceInfo.screenWidth || 1080,
      screenHeight: deviceInfo.screenHeight || 2400,
      platform: 'android',
      activeWindow: deviceInfo.activeWindow || '',
      openWindows: deviceInfo.openWindows || [],
      info: { ...deviceInfo },
    };
    lastScreenCapAt = now;
    lastScreenCapResult = payload;
    return payload;
  }

  if (action === 'move_cursor') {
    const w = deviceInfo.screenWidth || 1080;
    const h = deviceInfo.screenHeight || 2400;
    if (params.direction) {
      const d = String(params.direction).toLowerCase();
      if (d === 'center') {
        deviceInfo.cursorX = Math.round(w / 2);
        deviceInfo.cursorY = Math.round(h / 2);
      } else if (d === 'left') deviceInfo.cursorX = Math.max(0, deviceInfo.cursorX - 180);
      else if (d === 'right') deviceInfo.cursorX = Math.min(w - 1, deviceInfo.cursorX + 180);
      else if (d === 'up') deviceInfo.cursorY = Math.max(0, deviceInfo.cursorY - 220);
      else if (d === 'down') deviceInfo.cursorY = Math.min(h - 1, deviceInfo.cursorY + 220);
    } else if (typeof params.dx === 'number' || typeof params.dy === 'number') {
      deviceInfo.cursorX = Math.max(0, Math.min(w - 1, deviceInfo.cursorX + Number(params.dx || 0)));
      deviceInfo.cursorY = Math.max(0, Math.min(h - 1, deviceInfo.cursorY + Number(params.dy || 0)));
    } else {
      const { px, py } = resolveAndroidCoords(params);
      deviceInfo.cursorX = px;
      deviceInfo.cursorY = py;
    }
    return { info: { ...deviceInfo } };
  }

  if (action === 'mouse_click' || action === 'tap') {
    const { px, py } = resolveAndroidCoords(params);
    deviceInfo.cursorX = px;
    deviceInfo.cursorY = py;
    const button = String(params.button || 'left').toLowerCase();
    if (button === 'double') {
      await runAdb(['shell', 'input', 'tap', String(px), String(py)]);
      await new Promise((r) => setTimeout(r, 65));
      await runAdb(['shell', 'input', 'tap', String(px), String(py)]);
    } else if (button === 'long' || button === 'right') {
      await runAdb(['shell', 'input', 'swipe', String(px), String(py), String(px), String(py), '650']);
    } else {
      await runAdb(['shell', 'input', 'tap', String(px), String(py)]);
    }
    return { tapped: true, x: px, y: py, info: { ...deviceInfo } };
  }

  if (action === 'click_and_type') {
    const { px, py } = resolveAndroidCoords(params);
    deviceInfo.cursorX = px;
    deviceInfo.cursorY = py;
    await runAdb(['shell', 'input', 'tap', String(px), String(py)]);
    await new Promise((r) => setTimeout(r, 220));
    await injectAndroidText(String(params.text || ''), Boolean(params.pressEnter));
    return { clickedAndTyped: true, x: px, y: py, info: { ...deviceInfo } };
  }

  if (action === 'type_text') {
    await injectAndroidText(String(params.text || ''), Boolean(params.pressEnter));
    return { typed: true, info: { ...deviceInfo } };
  }

  if (action === 'mouse_drag' || action === 'swipe') {
    const w = deviceInfo.screenWidth || 1080;
    const h = deviceInfo.screenHeight || 2400;
    const x1 = Math.round(((Number(params.fromX ?? params.x1 ?? 500)) / 1000) * w);
    const y1 = Math.round(((Number(params.fromY ?? params.y1 ?? 700)) / 1000) * h);
    const x2 = Math.round(((Number(params.toX ?? params.x2 ?? 500)) / 1000) * w);
    const y2 = Math.round(((Number(params.toY ?? params.y2 ?? 300)) / 1000) * h);
    const dur = Math.max(120, Math.min(2000, Number(params.durationMs) || 320));
    await runAdb(['shell', 'input', 'swipe', String(x1), String(y1), String(x2), String(y2), String(dur)]);
    return { swiped: true, info: { ...deviceInfo } };
  }

  if (action === 'mouse_scroll' || action === 'scroll') {
    const w = deviceInfo.screenWidth || 1080;
    const h = deviceInfo.screenHeight || 2400;
    const cx = Math.round(w * 0.5);
    const cy = Math.round(h * 0.52);
    const dir = String(params.direction || 'down').toLowerCase();
    let x1 = cx;
    let y1 = cy;
    let x2 = cx;
    let y2 = cy;
    if (dir === 'down') {
      y1 = Math.round(h * 0.72);
      y2 = Math.round(h * 0.28);
    } else if (dir === 'up') {
      y1 = Math.round(h * 0.30);
      y2 = Math.round(h * 0.74);
    } else if (dir === 'left') {
      x1 = Math.round(w * 0.2);
      x2 = Math.round(w * 0.85);
    } else if (dir === 'right') {
      x1 = Math.round(w * 0.85);
      x2 = Math.round(w * 0.15);
    }
    await runAdb(['shell', 'input', 'swipe', String(x1), String(y1), String(x2), String(y2), '280']);
    return { scrolled: dir, info: { ...deviceInfo } };
  }

  if (action === 'press_key') {
    const rawKey = String(params.key || '').trim().toLowerCase();
    if (rawKey === 'notifications' || rawKey === 'notification') {
      await runAdb(['shell', 'cmd', 'statusbar', 'expand-notifications']);
      return { key: rawKey, info: { ...deviceInfo } };
    }
    if (rawKey === 'quick_settings') {
      await runAdb(['shell', 'cmd', 'statusbar', 'expand-settings']);
      return { key: rawKey, info: { ...deviceInfo } };
    }
    const keyCode = KEYCODE_MAP[rawKey] || (/^\d+$/.test(rawKey) ? rawKey : null);
    if (!keyCode) {
      throw new Error(`Unsupported Android key "${rawKey}".`);
    }
    await runAdb(['shell', 'input', 'keyevent', keyCode]);
    return { key: rawKey, keyCode, info: { ...deviceInfo } };
  }

  if (action === 'open_app_or_url' || action === 'focus_window') {
    const targetRaw = String(params.target || params.titleQuery || '').trim();
    if (!targetRaw) throw new Error('Specify an Android app name, package ID, or URL.');

    // Direct http/https URL or YouTube deep link
    if (/^https?:\/\//i.test(targetRaw)) {
      let parsed;
      try {
        parsed = new URL(targetRaw);
      } catch {
        throw new Error('Invalid URL provided.');
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Only http/https URLs are permitted.');
      }
      await runAdb(['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', parsed.toString()]);
      return {
        opened: true,
        displayName: parsed.hostname,
        method: 'intent_view',
        info: { ...deviceInfo },
      };
    }

    if (installedPackageSet.size === 0) {
      await refreshInstalledPackageIndex();
    }

    // 1. Direct reverse-domain package ID check (e.g. com.whatsapp)
    let resolvedPkg = null;
    if (/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+){1,}$/.test(targetRaw)) {
      resolvedPkg = targetRaw;
    } else {
      const key = normalizeAppKey(targetRaw);
      resolvedPkg = packageAliasIndex.get(key) || null;
      if (!resolvedPkg && CURATED_ANDROID_PACKAGES[key]) {
        resolvedPkg = CURATED_ANDROID_PACKAGES[key];
      }
      if (!resolvedPkg) {
        // Fuzzy token scan across pre-indexed installed packages
        for (const [aliasKey, pkg] of packageAliasIndex.entries()) {
          if (aliasKey.includes(key) || key.includes(aliasKey)) {
            resolvedPkg = pkg;
            break;
          }
        }
      }
    }

    if (!resolvedPkg) {
      throw new Error(`Could not find installed Android app matching "${targetRaw}".`);
    }

    await runAdb([
      'shell',
      'monkey',
      '-p',
      resolvedPkg,
      '-c',
      'android.intent.category.LAUNCHER',
      '1',
    ]);
    return {
      opened: true,
      packageName: resolvedPkg,
      displayName: targetRaw,
      method: 'monkey_launcher',
      info: { ...deviceInfo },
    };
  }

  if (action === 'save_note') {
    const rawName = String(params.filename || 'Jarvis_Note').replace(/[^a-zA-Z0-9._ -]/g, '_').trim() || 'Jarvis_Note';
    const fileName = rawName.endsWith('.txt') ? rawName : `${rawName}.txt`;
    const body = String(params.content || '').trim();
    if (!body) throw new Error('Note content is empty.');

    const tmpLocal = path.join(os.tmpdir(), `jarvis-android-${Date.now()}.txt`);
    const remoteDir = '/sdcard/Documents/JarvisNotes';
    const remotePath = `${remoteDir}/${fileName}`;
    fs.writeFileSync(tmpLocal, body, 'utf8');
    try {
      await runAdb(['shell', 'mkdir', '-p', remoteDir]);
      await runAdb(['push', tmpLocal, remotePath]);
    } finally {
      try {
        fs.unlinkSync(tmpLocal);
      } catch {}
    }

    // Try opening in Android viewer/Notes app best-effort
    runAdb([
      'shell',
      'am',
      'start',
      '-a',
      'android.intent.action.VIEW',
      '-t',
      'text/plain',
      '-d',
      `file://${remotePath}`,
    ]).catch(() => {});

    return {
      saved: true,
      fileName,
      filePath: remotePath,
      info: { ...deviceInfo },
    };
  }

  throw new Error(`Unsupported Android action "${action}".`);
}

async function injectAndroidText(text, pressEnter) {
  const clean = String(text || '');
  if (clean) {
    const lines = clean.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.length > 0) {
        // Android `input text` handles spaces via %s cleanly inside argv when stripped of control chars
        const chunks = line.match(/.{1,60}/g) || [line];
        for (const chunk of chunks) {
          const safeChunk = chunk
            .replace(/[\r\n\t\x00-\x1f]/g, ' ')
            .replace(/([\\"'`$;&|<>()\[\]{}*?!~])/g, '\\$1')
            .replace(/ /g, '%s');
          await runAdb(['shell', 'input', 'text', safeChunk], { timeout: 6000 });
        }
      }
      if (i < lines.length - 1) {
        await runAdb(['shell', 'input', 'keyevent', '66']);
      }
    }
  }
  if (pressEnter) {
    await runAdb(['shell', 'input', 'keyevent', '66']);
  }
}

// =========================================================================
// LOCAL BROWSER RELAY SERVER (127.0.0.1:47822) + DIRECT CLOUD WS
// =========================================================================
function setCorsHeaders(res, origin) {
  res.setHeader('Access-Control-Allow-Origin', origin || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Cache-Control', 'no-store');
}

function getAllowedBridgeOrigin(originCandidate) {
  try {
    const u = new URL(originCandidate || '');
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.origin;
  } catch {}
  try {
    const su = new URL(SERVER_URL);
    return `${su.protocol === 'ws:' ? 'http:' : 'https:'}//${su.host}`;
  } catch {}
  return '*';
}

function buildBridgeHtml(targetOrigin) {
  const safeOrigin = JSON.stringify(getAllowedBridgeOrigin(targetOrigin));
  const safeToken = JSON.stringify(PAIR_TOKEN);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>J.A.R.V.I.S. Local Android Bridge</title>
  <style>
    body { background:#07080A; color:#F5F2EB; font-family:system-ui,sans-serif; display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0; padding:16px; }
    .card { max-width:440px; width:100%; background:#12141A; border:1px solid rgba(255,176,0,0.35); border-radius:20px; padding:22px; }
    h1 { color:#FFD54F; font-size:17px; margin:0 0 8px 0; }
    p { color:#9CA3AF; font-size:13px; line-height:1.5; margin:0; }
    .status { margin-top:14px; padding:10px 12px; border-radius:12px; background:rgba(16,185,129,0.14); border:1px solid rgba(16,185,129,0.4); color:#6EE7B7; font-size:13px; font-weight:600; }
  </style>
</head>
<body>
  <div class="card">
    <h1>J.A.R.V.I.S. Android Phone / Tablet Bridge Active</h1>
    <p>Keep this tab open in the background if prompted by Chrome. It streams ADB screen & touch commands securely over localhost.</p>
    <div id="status" class="status">Linking to J.A.R.V.I.S. controller...</div>
  </div>
  <script>
    const TOKEN = ${safeToken};
    const TARGET_ORIGIN = ${safeOrigin};
    const statusEl = document.getElementById('status');

    function postUp(msg) {
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(msg, TARGET_ORIGIN);
        }
      } catch {}
    }

    async function sendHello() {
      try {
        const res = await fetch('/health?token=' + encodeURIComponent(TOKEN));
        const data = await res.json();
        if (data && data.ok && data.authorized) {
          statusEl.textContent = 'Connected: ' + (data.info?.deviceModel || data.hostname || 'Android');
          postUp({ type: 'jarvis_android_bridge_hello', token: TOKEN, info: data.info });
        }
      } catch {}
    }

    window.addEventListener('message', async (evt) => {
      if (TARGET_ORIGIN !== '*' && evt.origin !== TARGET_ORIGIN) return;
      const msg = evt.data;
      if (!msg || msg.type !== 'jarvis_android_bridge_execute' || !msg.requestId) return;
      try {
        const res = await fetch('/execute?token=' + encodeURIComponent(TOKEN), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: msg.action, params: msg.params || {} })
        });
        const data = await res.json();
        postUp({
          type: 'jarvis_android_bridge_result',
          requestId: msg.requestId,
          ok: Boolean(data && data.ok),
          result: data ? data.result : undefined,
          error: data ? data.error : 'Local error'
        });
      } catch (e) {
        postUp({
          type: 'jarvis_android_bridge_result',
          requestId: msg.requestId,
          ok: false,
          error: e?.message || 'Android Bridge error'
        });
      }
    });

    sendHello();
    setInterval(sendHello, 3000);
  </script>
</body>
</html>`;
}

function timingSafeMatchToken(cand) {
  const a = crypto.createHash('sha256').update(String(cand || '')).digest();
  const b = crypto.createHash('sha256').update(String(PAIR_TOKEN)).digest();
  return crypto.timingSafeEqual(a, b);
}

function startLocalRelayServer() {
  const httpServer = http.createServer(async (req, res) => {
    setCorsHeaders(res, req.headers.origin);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${LOCAL_PORT}`);
    const candToken = reqUrl.searchParams.get('token') || '';

    if (reqUrl.pathname === '/bridge') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(buildBridgeHtml(reqUrl.searchParams.get('origin') || ''));
      return;
    }

    if (reqUrl.pathname === '/health') {
      if (!timingSafeMatchToken(candToken)) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, authorized: false }));
        return;
      }
      await ensureAdbDevice();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          authorized: true,
          hostname: deviceInfo.deviceModel || deviceInfo.hostname,
          platform: 'android',
          info: deviceInfo,
        })
      );
      return;
    }

    if (reqUrl.pathname === '/execute' && req.method === 'POST') {
      if (!timingSafeMatchToken(candToken)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Unauthorized local bridge token.' }));
        return;
      }
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk.toString('utf8');
        if (raw.length > 2 * 1024 * 1024) req.destroy();
      });
      req.on('end', async () => {
        try {
          const body = JSON.parse(raw || '{}');
          const result = await handleAction(body.action, body.params || {});
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, result }));
        } catch (err) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: err?.message || 'Android action failed' }));
        }
      });
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  if (WebSocketServer) {
    const localWss = new WebSocketServer({ noServer: true, maxPayload: 12 * 1024 * 1024 });
    httpServer.on('upgrade', (request, socket, head) => {
      try {
        const reqUrl = new URL(request.url || '/', `http://127.0.0.1:${LOCAL_PORT}`);
        const candToken = reqUrl.searchParams.get('token') || '';
        if (!timingSafeMatchToken(candToken)) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        localWss.handleUpgrade(request, socket, head, (ws) => {
          localWss.emit('connection', ws, request);
        });
      } catch {
        socket.destroy();
      }
    });

    localWss.on('connection', async (ws) => {
      await refreshDeviceTelemetry();
      try {
        ws.send(JSON.stringify({ type: 'agent_hello', ...deviceInfo }));
      } catch {}
      ws.on('message', async (raw) => {
        let msg;
        try {
          msg = JSON.parse(raw.toString('utf8'));
        } catch {
          return;
        }
        if (msg.type === 'ping') {
          try {
            ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          } catch {}
        } else if (msg.type === 'execute' && msg.requestId) {
          try {
            const result = await handleAction(msg.action, msg.params || {});
            ws.send(JSON.stringify({ type: 'execute_result', requestId: msg.requestId, ok: true, result }));
          } catch (err) {
            ws.send(
              JSON.stringify({
                type: 'execute_result',
                requestId: msg.requestId,
                ok: false,
                error: err?.message || 'Android action failed',
              })
            );
          }
        }
      });
    });
  }

  httpServer.listen(LOCAL_PORT, '127.0.0.1', () => {
    console.log(` Local Android Relay : ws://127.0.0.1:${LOCAL_PORT} (Browser & Termux Auto-Connect Ready)`);
  });
}

// =========================================================================
// DIRECT CLOUD WEBSOCKET CONNECTION
// =========================================================================
let cloudWs = null;
let cloudDelayMs = 2000;
let suppress302Spam = false;

function connectCloudWs() {
  if (!WS) return;
  const fullUrl = `${SERVER_URL}${SERVER_URL.includes('?') ? '&' : '?'}role=agent&token=${encodeURIComponent(PAIR_TOKEN)}`;
  try {
    const ws = new WS(fullUrl);
    cloudWs = ws;

    ws.onopen = async () => {
      cloudDelayMs = 2000;
      suppress302Spam = false;
      console.log('[J.A.R.V.I.S. Android] Cloud WebSocket connected.');
      await refreshDeviceTelemetry();
      try {
        ws.send(JSON.stringify({ type: 'agent_hello', ...deviceInfo }));
      } catch {}
    };

    ws.onmessage = async (evt) => {
      let msg;
      try {
        msg = JSON.parse(typeof evt.data === 'string' ? evt.data : evt.data.toString('utf8'));
      } catch {
        return;
      }
      if (msg.type === 'execute' && msg.requestId) {
        try {
          const result = await handleAction(msg.action, msg.params || {});
          ws.send(JSON.stringify({ type: 'execute_result', requestId: msg.requestId, ok: true, result }));
        } catch (err) {
          ws.send(
            JSON.stringify({
              type: 'execute_result',
              requestId: msg.requestId,
              ok: false,
              error: err?.message || 'Android action failed',
            })
          );
        }
      }
    };

    ws.onerror = (err) => {
      const m = String(err?.message || '');
      if (m.includes('302') && !suppress302Spam) {
        suppress302Spam = true;
        console.log(
          `[J.A.R.V.I.S. Android] Cloud proxy uses browser login (302). Using Local Browser Relay on ws://127.0.0.1:${LOCAL_PORT} instead — keep J.A.R.V.I.S. open in your browser!`
        );
      }
    };

    ws.onclose = () => {
      if (cloudWs === ws) cloudWs = null;
      cloudDelayMs = Math.min(10000, Math.round(cloudDelayMs * 1.4));
      setTimeout(connectCloudWs, cloudDelayMs);
    };
  } catch {
    setTimeout(connectCloudWs, 5000);
  }
}

async function main() {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(' J.A.R.V.I.S. ANDROID PHONE & TABLET AUTOMATION AGENT');
  await refreshDeviceTelemetry();
  console.log(
    ` Device: ${deviceInfo.deviceModel} (${deviceInfo.adbConnected ? `ADB Online: ${deviceInfo.adbSerial}` : 'ADB Not Paired Yet — Pair via UI or Termux'})`
  );
  console.log(` Screen: ${deviceInfo.screenWidth}x${deviceInfo.screenHeight} · Indexed Apps: ${deviceInfo.installedAppCount}`);
  console.log(` Cloud Server: ${SERVER_URL}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  startLocalRelayServer();
  connectCloudWs();

  setInterval(async () => {
    await refreshDeviceTelemetry();
    if (cloudWs?.readyState === 1) {
      try {
        cloudWs.send(JSON.stringify({ type: 'agent_hello', ...deviceInfo }));
      } catch {}
    }
  }, 5000);
}

main().catch((err) => {
  console.error('[J.A.R.V.I.S. Android] Fatal startup error:', err);
  process.exit(1);
});
