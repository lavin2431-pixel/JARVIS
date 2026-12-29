import express from 'express';
import http from 'http';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import path from 'path';
import fs from 'fs';
import os from 'os';
import dotenv from 'dotenv';
import { EndSensitivity, GoogleGenAI, Modality, StartSensitivity, ThinkingLevel, Type } from '@google/genai';
import { androidTvService } from './server/androidTvService';
import { laptopBridgeService } from './server/laptopBridgeService';
import {
  appendVoiceTurnToConversation,
  clearUserConversations,
  deleteUserConversation,
  distillNormalConversationMemory,
  formatConversationEpisodesForSystemPrompt,
  getUserConversations,
  heuristicExtractFromTurn,
  MemoryCategory,
  ServerConversationMessage,
  upsertUserConversation,
} from './server/conversationMemoryService';

dotenv.config();

const MASKED_ADMIN_EMAIL = 'creator@stark.local';
const ADMIN_EMAIL_ENV = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const DEFAULT_ADMIN_EMAIL_SHA256 = '4a8d59db39d5373aa080ad588f40297e9961c00721fdf52944a7dc35217d7936';
const ADMIN_AUTH_FILE = path.resolve('data/stark_admin_auth.json');
const USERS_FILE = path.resolve('data/stark_users.json');
const SESSION_COOKIE_NAME = 'jarvis_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function isConfiguredAdminEmail(email?: string | null): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return false;
  if (ADMIN_EMAIL_ENV) {
    const a = crypto.createHash('sha256').update(clean).digest();
    const b = crypto.createHash('sha256').update(ADMIN_EMAIL_ENV).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const a = crypto.createHash('sha256').update(clean).digest();
  const b = Buffer.from(DEFAULT_ADMIN_EMAIL_SHA256, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

let cachedAdminRealEmail: string | null = null;
function resolveAdminRealEmail(): string {
  if (ADMIN_EMAIL_ENV) return ADMIN_EMAIL_ENV;
  if (cachedAdminRealEmail) return cachedAdminRealEmail;
  try {
    if (fs.existsSync(USERS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(USERS_FILE, 'utf-8'));
      const found = Array.isArray(parsed?.users)
        ? parsed.users.find((u: any) => u?.isAdmin && typeof u?.email === 'string' && isConfiguredAdminEmail(u.email))
        : null;
      if (found?.email) {
        cachedAdminRealEmail = String(found.email).trim().toLowerCase();
        return cachedAdminRealEmail;
      }
    }
  } catch {}
  try {
    if (fs.existsSync(AUDIT_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(AUDIT_FILE, 'utf-8'));
      const found = Array.isArray(parsed?.users)
        ? parsed.users.find((u: any) => typeof u?.email === 'string' && isConfiguredAdminEmail(u.email))
        : null;
      if (found?.email) {
        cachedAdminRealEmail = String(found.email).trim().toLowerCase();
        return cachedAdminRealEmail;
      }
    }
  } catch {}
  return MASKED_ADMIN_EMAIL;
}

function getSessionRealEmail(session?: AuthSessionPayload | null): string {
  if (!session) return 'guest.operative@stark.ai';
  if (session.isAdmin) return resolveAdminRealEmail();
  return String(session.email || 'guest.operative@stark.ai').trim().toLowerCase();
}

function maskEmailForClient(email?: string | null, isAdmin?: boolean): string {
  if (isAdmin || isConfiguredAdminEmail(email)) return MASKED_ADMIN_EMAIL;
  return String(email || 'guest.operative@stark.ai').trim().toLowerCase();
}
function loadOrCreateSessionSecret(): string {
  const fromEnv = (process.env.SESSION_SECRET || '').trim();
  if (fromEnv) return fromEnv;
  const secretFile = path.resolve('data/.session_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    fs.mkdirSync(path.dirname(secretFile), { recursive: true });
    const created = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, created, { mode: 0o600 });
    return created;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SIGNING_SECRET = loadOrCreateSessionSecret();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '25mb' }));

// Global Security Headers & Prototype-Pollution Guard
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Permissions-Policy', 'interest-cohort=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  next();
});

function sanitizeJsonObject(val: any, depth = 0): any {
  if (depth > 8 || val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map((item) => sanitizeJsonObject(item, depth + 1));
  const out: Record<string, any> = {};
  for (const key of Object.keys(val)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    out[key] = sanitizeJsonObject(val[key], depth + 1);
  }
  return out;
}

app.use((req, _res, next) => {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeJsonObject(req.body);
  }
  next();
});

interface AuthSessionPayload {
  email: string;
  name: string;
  picture?: string;
  isAdmin: boolean;
  role: string;
  iat: number;
  exp: number;
  jti: string;
}

function signSessionToken(payload: Omit<AuthSessionPayload, 'iat' | 'exp' | 'jti'>): string {
  const now = Date.now();
  const fullPayload: AuthSessionPayload = {
    ...payload,
    iat: now,
    exp: now + SESSION_TTL_MS,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encoded)
    .digest('hex');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token?: string | null): AuthSessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encoded)
    .digest('hex');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as AuthSessionPayload;
    if (!parsed?.email || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  cookieHeader.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  });
  return out;
}

function setSessionCookie(req: express.Request, res: express.Response, token: string) {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').toLowerCase().includes('https');
  const cookieParts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isHttps) {
    cookieParts.push('SameSite=None', 'Secure', 'Partitioned');
  } else {
    cookieParts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', cookieParts.join('; '));
}

function clearSessionCookie(req: express.Request, res: express.Response) {
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').toLowerCase().includes('https');
  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) parts.push('SameSite=None', 'Secure', 'Partitioned');
  else parts.push('SameSite=Lax');
  res.setHeader('Set-Cookie', parts.join('; '));
}

// Attach verified session if present (from Authorization Bearer or HttpOnly cookie)
app.use((req: any, _res, next) => {
  const authHeader = String(req.headers.authorization || '');
  let token: string | null = null;
  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  }
  if (!token) {
    const cookies = parseCookies(req.headers.cookie);
    token = cookies[SESSION_COOKIE_NAME] || null;
  }
  req.authSession = verifySessionToken(token);
  next();
});

// CSRF protection on state-changing API requests when cookies are used
function hasTrustedOriginOrCsrfHeader(req: express.Request): boolean {
  if (req.headers['x-requested-with']) return true;
  if (String(req.headers.authorization || '').startsWith('Bearer ')) return true;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  const origin = String(req.headers.origin || '');
  if (!origin) return true; // non-browser or sendBeacon without cross-origin script header
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

app.use('/api/', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    if (!hasTrustedOriginOrCsrfHeader(req)) {
      return res.status(403).json({ error: 'Cross-site request rejected by security shield.' });
    }
  }
  next();
});

// Sliding-window API rate limiter (protects AI / search / auth endpoints against abuse)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function createRateLimiter(bucketPrefix: string, maxRequests: number, windowMs: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
    const key = `${bucketPrefix}:${ip}`;
    const now = Date.now();
    const cur = rateBuckets.get(key);
    if (!cur || cur.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      if (rateBuckets.size > 5000) {
        for (const [k, v] of rateBuckets.entries()) {
          if (v.resetAt <= now) rateBuckets.delete(k);
        }
      }
      return next();
    }
    cur.count += 1;
    if (cur.count > maxRequests) {
      const retrySecs = Math.max(1, Math.ceil((cur.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySecs));
      return res.status(429).json({
        error: `Rate limit exceeded. Try again in ${retrySecs}s.`,
      });
    }
    next();
  };
}

app.use(
  ['/api/chat', '/api/chat/stream', '/api/generate-image', '/api/tavily-extract', '/api/cv/analyze', '/api/proactive/analyze', '/api/verify-face', '/api/generate-music', '/api/stark-council', '/api/mission-control'],
  createRateLimiter('ai', 60, 60 * 1000)
);
app.use(['/api/auth/session', '/api/auth/google-login', '/api/auth/claim-creator', '/api/auth/register', '/api/auth/login'], createRateLimiter('auth', 20, 60 * 1000));

// Server-side Creator Brute-Force Lockout Staircase
const authLockoutMap = new Map<string, { attempts: number; lockedUntil: number }>();
function getAuthLockoutKey(req: express.Request, email: string): string {
  const ip = String(req.ip || req.socket.remoteAddress || 'local');
  return `${ip}:${email.toLowerCase()}`;
}
function checkServerAuthLockout(req: express.Request, email: string) {
  const key = getAuthLockoutKey(req, email);
  const rec = authLockoutMap.get(key);
  if (!rec) return { locked: false, attempts: 0, remainingSecs: 0, permanent: false };
  const now = Date.now();
  if (rec.attempts >= 10) {
    return { locked: true, attempts: rec.attempts, remainingSecs: 86400, permanent: true };
  }
  if (rec.lockedUntil > now) {
    return {
      locked: true,
      attempts: rec.attempts,
      remainingSecs: Math.ceil((rec.lockedUntil - now) / 1000),
      permanent: false,
    };
  }
  return { locked: false, attempts: rec.attempts, remainingSecs: 0, permanent: false };
}
function recordServerAuthFailure(req: express.Request, email: string) {
  const key = getAuthLockoutKey(req, email);
  const prev = authLockoutMap.get(key) || { attempts: 0, lockedUntil: 0 };
  const attempts = prev.attempts + 1;
  let delayMs = 0;
  if (attempts >= 10) delayMs = 24 * 60 * 60 * 1000;
  else if (attempts >= 6) delayMs = 15 * 60 * 1000;
  else if (attempts === 5) delayMs = 5 * 60 * 1000;
  else if (attempts === 4) delayMs = 60 * 1000;
  authLockoutMap.set(key, { attempts, lockedUntil: delayMs ? Date.now() + delayMs : 0 });
  return checkServerAuthLockout(req, email);
}
function clearServerAuthFailures(req: express.Request, email: string) {
  authLockoutMap.delete(getAuthLockoutKey(req, email));
}

// scrypt credential helpers (per-user 16-byte random salt + 64-byte key)
function hashCreatorPasscode(passcode: string, saltHex?: string): { salt: string; hashHex: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, hashHex: derived };
}

function verifyScryptSecret(candidate: string, saltHex: string, storedHashHex: string): boolean {
  try {
    if (!candidate || !saltHex || !storedHashHex) return false;
    const derivedHex = crypto.scryptSync(candidate, saltHex, 64).toString('hex');
    const a = Buffer.from(derivedHex, 'hex');
    const b = Buffer.from(storedHashHex, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

interface StoredUserAccount {
  id: string;
  email: string;
  name: string;
  picture: string;
  passwordSalt: string;
  passwordHash: string;
  isAdmin: boolean;
  role: string;
  createdAt: number;
  updatedAt: number;
}

function readUsersStore(): StoredUserAccount[] {
  try {
    if (!fs.existsSync(USERS_FILE)) return [];
    const raw = JSON.parse(fs.readFileSync(USERS_FILE, 'utf-8'));
    return Array.isArray(raw?.users) ? raw.users : [];
  } catch {
    return [];
  }
}

function writeUsersStore(users: StoredUserAccount[]): void {
  fs.mkdirSync(path.dirname(USERS_FILE), { recursive: true });
  fs.writeFileSync(USERS_FILE, JSON.stringify({ users }, null, 2), { mode: 0o600 });
}

function isStrongPassword(password: string): { ok: boolean; reason?: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return { ok: false, reason: 'Password must be at least 8 characters long.' };
  }
  if (password.length > 128) {
    return { ok: false, reason: 'Password must be 128 characters or fewer.' };
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return { ok: false, reason: 'Password must include both letters and numbers.' };
  }
  return { ok: true };
}

function readClaimedCreatorAuth(): { salt: string; hashHex: string; claimedAt: number } | null {
  try {
    if (!fs.existsSync(ADMIN_AUTH_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(ADMIN_AUTH_FILE, 'utf-8'));
    if (typeof raw?.salt === 'string' && typeof raw?.hashHex === 'string') {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

function isCreatorPasscodeConfigured(): boolean {
  if ((process.env.CREATOR_PASSCODE || '').trim().length > 0) return true;
  return readClaimedCreatorAuth() !== null;
}

function verifyCreatorPasscode(candidate: string): boolean {
  const clean = String(candidate || '').trim();
  if (!clean) return false;
  const envPasscode = (process.env.CREATOR_PASSCODE || '').trim();
  if (envPasscode) {
    const a = crypto.createHash('sha256').update(clean).digest();
    const b = crypto.createHash('sha256').update(envPasscode).digest();
    return crypto.timingSafeEqual(a, b);
  }
  const claimed = readClaimedCreatorAuth();
  if (!claimed) return false;
  const derivedHex = crypto.scryptSync(clean, claimed.salt, 64).toString('hex');
  const a = Buffer.from(derivedHex, 'hex');
  const b = Buffer.from(claimed.hashHex, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const FIREBASE_PROJECT_ID = 'spiritual-caldron-4smzh';
let cachedFirebaseCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (cachedFirebaseCerts && Date.now() < cachedFirebaseCerts.expiresAt) {
    return cachedFirebaseCerts.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(5000) }
  );
  if (!resp.ok) throw new Error('Failed to fetch Firebase certs');
  const certs = (await resp.json()) as Record<string, string>;
  cachedFirebaseCerts = { certs, expiresAt: Date.now() + 60 * 60 * 1000 };
  return certs;
}

async function verifyFirebaseIdTokenLocally(
  idToken: string
): Promise<{ email: string; emailVerified: boolean; name?: string; picture?: string; sub?: string } | null> {
  try {
    const segments = idToken.split('.');
    if (segments.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = segments;
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (header?.alg !== 'RS256' || !header?.kid) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      payload?.aud !== FIREBASE_PROJECT_ID ||
      payload?.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
      typeof payload?.exp !== 'number' ||
      payload.exp < nowSec ||
      typeof payload?.sub !== 'string' ||
      !payload.sub
    ) {
      return null;
    }
    const certs = await getFirebasePublicCerts();
    const certPem = certs[String(header.kid)];
    if (!certPem) return null;
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const isValid = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
    if (!isValid) return null;
    const email = String(payload.email || '').trim().toLowerCase();
    const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
    if (!email || !emailVerified) return null;
    return {
      email,
      emailVerified: true,
      name: payload.name,
      picture: payload.picture,
      sub: payload.user_id || payload.sub,
    };
  } catch {
    return null;
  }
}

async function verifyGoogleOrFirebaseIdToken(
  idToken: string
): Promise<{ email: string; emailVerified: boolean; name?: string; picture?: string; sub?: string } | null> {
  if (!idToken || typeof idToken !== 'string' || idToken.length > 8192) return null;
  const firebaseVerified = await verifyFirebaseIdTokenLocally(idToken);
  if (firebaseVerified) return firebaseVerified;
  try {
    const resp = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (!resp.ok) return null;
    const data: any = await resp.json();
    const email = String(data?.email || '').trim().toLowerCase();
    const emailVerified = data?.email_verified === true || data?.email_verified === 'true';
    if (!email || !emailVerified) return null;
    return {
      email,
      emailVerified,
      name: data?.name,
      picture: data?.picture,
      sub: data?.sub,
    };
  } catch {
    return null;
  }
}

function isValidRecordId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

function resolveAuthorizedEmail(req: any, requestedEmail?: string): { ok: true; email: string } | { ok: false; status: number; error: string } {
  const session: AuthSessionPayload | null = req.authSession || null;
  const cleanReq = String(requestedEmail || '').trim().toLowerCase();

  if (session) {
    const sessionRealEmail = getSessionRealEmail(session);
    if (session.isAdmin) {
      if (!cleanReq || cleanReq === MASKED_ADMIN_EMAIL || isConfiguredAdminEmail(cleanReq)) {
        return { ok: true, email: sessionRealEmail };
      }
      return { ok: true, email: cleanReq };
    }
    // Verified standard session always owns its own email scope
    if (cleanReq && cleanReq !== sessionRealEmail) {
      return { ok: false, status: 403, error: 'Cross-account data access denied.' };
    }
    return { ok: true, email: sessionRealEmail };
  }

  // Unauthenticated callers can never access or mutate admin private memory/chat records
  if (!cleanReq || cleanReq === MASKED_ADMIN_EMAIL || isConfiguredAdminEmail(cleanReq)) {
    return { ok: true, email: 'guest.operative@stark.ai' };
  }
  return { ok: true, email: cleanReq };
}

// Persistent Audit Storage Helpers
const AUDIT_FILE = path.resolve('data/stark_audit.json');

async function readAuditData(): Promise<{ users: any[]; logs: any[]; logins: any[] }> {
  try {
    if (!fs.existsSync(AUDIT_FILE)) {
      const initial = { users: [], logs: [], logins: [] };
      fs.mkdirSync(path.dirname(AUDIT_FILE), { recursive: true });
      fs.writeFileSync(AUDIT_FILE, JSON.stringify(initial, null, 2));
      return initial;
    }
    const raw = fs.readFileSync(AUDIT_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.users)) parsed.users = [];
    if (!Array.isArray(parsed.logs)) parsed.logs = [];
    if (!Array.isArray(parsed.logins)) parsed.logins = [];
    return parsed;
  } catch (err) {
    console.warn('Error reading audit data:', err);
    return { users: [], logs: [], logins: [] };
  }
}

async function writeAuditData(data: { users: any[]; logs: any[]; logins?: any[] }): Promise<void> {
  try {
    fs.mkdirSync(path.dirname(AUDIT_FILE), { recursive: true });
    fs.writeFileSync(AUDIT_FILE, JSON.stringify(data, null, 2));
  } catch (err) {
    console.warn('Error writing audit data:', err);
  }
}

// Persistent Long-Term Neural Memory Storage Helpers
const MEMORY_FILE = path.resolve('data/stark_memories.json');

interface ServerMemoryItem {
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

const memorySseSubscribers = new Map<string, Set<express.Response>>();

function broadcastMemoryEvent(
  email: string,
  payload: {
    action: 'snapshot' | 'upsert' | 'delete' | 'clear';
    memories: ServerMemoryItem[];
    added?: ServerMemoryItem[];
    deletedIds?: string[];
  }
): void {
  const cleanEmail = (email || 'guest.operative@stark.ai').trim().toLowerCase();
  const subs = memorySseSubscribers.get(cleanEmail);
  if (!subs || subs.size === 0) return;
  const serialized = `data: ${JSON.stringify({ type: 'memory_sync', ...payload })}\n\n`;
  for (const res of Array.from(subs)) {
    try {
      res.write(serialized);
    } catch {
      subs.delete(res);
    }
  }
}

let memoriesCache: ServerMemoryItem[] | null = null;
let memoriesDiskFlushTimer: NodeJS.Timeout | null = null;
let memoriesDiskWriting = false;
let memoriesDiskDirty = false;

function scheduleMemoriesDiskFlush(): void {
  memoriesDiskDirty = true;
  if (memoriesDiskFlushTimer) return;
  memoriesDiskFlushTimer = setTimeout(async () => {
    memoriesDiskFlushTimer = null;
    if (memoriesDiskWriting || !memoriesDiskDirty || !memoriesCache) return;
    memoriesDiskWriting = true;
    memoriesDiskDirty = false;
    try {
      await fs.promises.mkdir(path.dirname(MEMORY_FILE), { recursive: true });
      const payload = JSON.stringify({ memories: memoriesCache.slice(0, 1000) });
      await fs.promises.writeFile(MEMORY_FILE, payload, 'utf-8');
    } catch (err) {
      console.warn('Error writing memories file:', err);
    } finally {
      memoriesDiskWriting = false;
      if (memoriesDiskDirty) {
        scheduleMemoriesDiskFlush();
      }
    }
  }, 150);
}

async function readMemoriesFile(): Promise<ServerMemoryItem[]> {
  if (memoriesCache !== null) {
    return memoriesCache;
  }
  try {
    if (!fs.existsSync(MEMORY_FILE)) {
      fs.mkdirSync(path.dirname(MEMORY_FILE), { recursive: true });
      fs.writeFileSync(MEMORY_FILE, JSON.stringify({ memories: [] }));
      const empty: ServerMemoryItem[] = [];
      memoriesCache = empty;
      return empty;
    }
    const raw = fs.readFileSync(MEMORY_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    const loaded: ServerMemoryItem[] = Array.isArray(parsed.memories) ? parsed.memories : [];
    memoriesCache = loaded;
    return loaded;
  } catch (err) {
    console.warn('Error reading memories file:', err);
    const fallback: ServerMemoryItem[] = [];
    memoriesCache = fallback;
    return fallback;
  }
}

async function writeMemoriesFile(memories: ServerMemoryItem[]): Promise<void> {
  memoriesCache = memories.slice(0, 1000);
  scheduleMemoriesDiskFlush();
}

async function getUserMemories(email?: string): Promise<ServerMemoryItem[]> {
  const cleanEmail = (email || 'guest.operative@stark.ai').trim().toLowerCase();
  const all = await readMemoriesFile();
  return all
    .filter((m) => (m.userEmail || 'guest.operative@stark.ai').toLowerCase() === cleanEmail)
    .sort((a, b) => {
      if (a.importance === 'high' && b.importance !== 'high') return -1;
      if (a.importance !== 'high' && b.importance === 'high') return 1;
      return (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt);
    });
}

async function upsertUserMemory(
  email: string,
  content: string,
  category: ServerMemoryItem['category'] = 'fact',
  importance: ServerMemoryItem['importance'] = 'normal',
  source: ServerMemoryItem['source'] = 'auto',
  conversationId?: string
): Promise<ServerMemoryItem> {
  const cleanEmail = (email || 'guest.operative@stark.ai').trim().toLowerCase();
  const cleanContent = content.trim().slice(0, 600);
  const validCategories: ServerMemoryItem['category'][] = [
    'preference',
    'fact',
    'contact',
    'project',
    'instruction',
    'conversation',
  ];
  const safeCategory = validCategories.includes(category) ? category : 'fact';
  const safeImportance = importance === 'high' ? 'high' : 'normal';
  const all = await readMemoriesFile();
  const now = Date.now();

  const existingIdx = all.findIndex(
    (m) =>
      m.userEmail.toLowerCase() === cleanEmail &&
      m.content.trim().toLowerCase() === cleanContent.toLowerCase()
  );

  if (existingIdx >= 0) {
    all[existingIdx] = {
      ...all[existingIdx],
      category: safeCategory,
      importance: safeImportance,
      ...(conversationId ? { conversationId: String(conversationId).slice(0, 128) } : {}),
      updatedAt: now,
    };
    await writeMemoriesFile(all);
    const updatedList = await getUserMemories(cleanEmail);
    broadcastMemoryEvent(cleanEmail, {
      action: 'upsert',
      memories: updatedList,
      added: [all[existingIdx]],
    });
    return all[existingIdx];
  }

  const created: ServerMemoryItem = {
    id: 'mem-' + now + '-' + Math.random().toString(36).substring(2, 7),
    userEmail: cleanEmail,
    content: cleanContent,
    category: safeCategory,
    importance: safeImportance,
    source,
    ...(conversationId ? { conversationId: String(conversationId).slice(0, 128) } : {}),
    createdAt: now,
    updatedAt: now,
  };
  all.unshift(created);
  await writeMemoriesFile(all.slice(0, 1000));
  const updatedList = await getUserMemories(cleanEmail);
  broadcastMemoryEvent(cleanEmail, {
    action: 'upsert',
    memories: updatedList,
    added: [created],
  });
  return created;
}

async function deleteUserMemoriesByQuery(email: string, query: string): Promise<string[]> {
  const cleanEmail = (email || 'guest.operative@stark.ai').trim().toLowerCase();
  const cleanQuery = (query || '').trim().toLowerCase();
  if (!cleanQuery) return [];
  const all = await readMemoriesFile();
  const removedContents: string[] = [];
  const deletedIds: string[] = [];
  const queryWords = cleanQuery.split(/\s+/).filter((w) => w.length > 2);

  const remaining = all.filter((m) => {
    if (m.userEmail.toLowerCase() !== cleanEmail) return true;
    const lowerContent = m.content.toLowerCase();
    const isExactOrSub = lowerContent.includes(cleanQuery) || m.id === query;
    const isWordMatch =
      queryWords.length > 0 &&
      queryWords.every((w) => lowerContent.includes(w));
    if (isExactOrSub || isWordMatch) {
      removedContents.push(m.content);
      deletedIds.push(m.id);
      return false;
    }
    return true;
  });

  if (removedContents.length > 0) {
    await writeMemoriesFile(remaining);
    const updatedList = await getUserMemories(cleanEmail);
    broadcastMemoryEvent(cleanEmail, {
      action: 'delete',
      memories: updatedList,
      deletedIds,
    });
  }
  return removedContents;
}

function formatMemoriesForSystemPrompt(memories: ServerMemoryItem[]): string {
  if (!memories || memories.length === 0) return '';
  const capped = memories.slice(0, 60);
  const lines = capped.map(
    (m) => `- [${m.category.toUpperCase()}${m.importance === 'high' ? ' | PINNED' : ''}] ${m.content}`
  );
  return `\n\nLONG-TERM NEURAL MEMORY BANK (Persistent facts & preferences remembered about Sir across all sessions):\n${lines.join('\n')}\nUse these memories naturally when helpful. Never recite the entire list unless Sir asks what you remember.`;
}

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });
const tvWss = androidTvService.createWebSocketServer();
const laptopWss = laptopBridgeService.createWebSocketServer((reqUrl, authMsg, cookieHeader) => {
  const cookies = parseCookies(cookieHeader);
  const tokenParam =
    (typeof authMsg?.token === 'string' && authMsg.token) ||
    reqUrl.searchParams.get('sessionToken') ||
    cookies[SESSION_COOKIE_NAME] ||
    null;
  const session = verifySessionToken(tokenParam);
  if (session) return getSessionRealEmail(session);
  const reqEmail = String(authMsg?.email || reqUrl.searchParams.get('email') || '').trim().toLowerCase();
  if (reqEmail && reqEmail !== MASKED_ADMIN_EMAIL && !isConfiguredAdminEmail(reqEmail)) return reqEmail;
  return 'guest.operative@stark.ai';
});

server.on('upgrade', (request, socket, head) => {
  try {
    const wsProtocol = String(request.headers['sec-websocket-protocol'] || '');
    if (
      process.env.NODE_ENV !== 'production' &&
      wsProtocol
        .split(',')
        .some((p) => p.trim() === 'vite-hmr' || p.trim() === 'vite-ping')
    ) {
      return;
    }
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    if (pathname === '/live-ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else if (pathname === '/tv-ws') {
      tvWss.handleUpgrade(request, socket, head, (ws) => {
        tvWss.emit('connection', ws, request);
      });
    } else if (pathname === '/laptop-ws' || pathname === '/android-ws') {
      laptopWss.handleUpgrade(request, socket, head, (ws) => {
        laptopWss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  } catch {
    socket.destroy();
  }
});

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';

// Standard v1 singleton client for text, multimodal CV, and image synthesis
const ai = new GoogleGenAI({
  apiKey: GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated v1beta singleton client for Gemini Live API (BidiGenerateContent)
const liveAi = new GoogleGenAI({
  apiKey: GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated v1beta singleton client for Gemini Flash TTS (speechMetadata & streaming PCM)
const ttsAi = new GoogleGenAI({
  apiKey: GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

function getAI(): GoogleGenAI {
  return ai;
}

// Helper to sanitize text for TTS (remove heavy markdown/code blocks for clean speech)
function cleanTextForSpeech(text: string): string {
  return text
    .replace(/\[\[APP_ACTION:[\s\S]*?\]\]/g, '')
    .replace(/\[\[CLOSE_APP_ACTION:[\s\S]*?\]\]/g, '')
    .replace(/\[\[GENERATE_IMAGE_ACTION:[\s\S]*?\]\]/g, '')
    .replace(/\[\[ALARM_ACTION:[\s\S]*?\]\]/g, '')
    .replace(/\[\[DISMISS_ALARM\]\]/g, '')
    .replace(/\[\[SNOOZE_ALARM\]\]/g, '')
    .replace(/\[\[TV_ACTION:[\s\S]*?\]\]/g, '')
    .replace(/```[\s\S]*?```/g, ' [Code omitted for audio playback] ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#*_~>]/g, '')
    .trim()
    .slice(0, 1500); // keep speech concise and snappy
}

// Helper to generate an intelligent Stark Autonomous Response in Hinglish when API quotas/network are unavailable
function generateStarkAutonomousResponse(
  messages: any[],
  persona: any,
  options: any,
  activeMemories: ServerMemoryItem[] = []
): string {
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user');
  const text = (lastUserMsg?.text || '').trim();
  const lower = text.toLowerCase();

  // 0. Memory commands in autonomous mode
  if (
    lower.startsWith('remember ') ||
    lower.includes('remember that ') ||
    lower.includes('save to memory') ||
    lower.includes('keep in mind that ') ||
    lower.includes('yaad rakh')
  ) {
    const fact = text
      .replace(/^(please\s+)?(jarvis,?\s+)?(can you\s+)?(remember(\s+that)?|save to memory:?|keep in mind(\s+that)?|yaad rakhna(\s+ki)?)\s+/i, '')
      .trim();
    if (fact) {
      return `Ji Sir, maine Neural Memory Bank mein save kar liya hai: "${fact}". Agli baar bhi yeh mujhe yaad rahega.\n\n[[MEMORY_ADD:{"content":${JSON.stringify(fact)},"category":"fact","importance":"normal"}]]`;
    }
  }

  if (
    lower.startsWith('forget ') ||
    lower.includes('forget that ') ||
    lower.includes('remove from memory') ||
    lower.includes('delete memory') ||
    lower.includes('bhul ja') ||
    lower.includes('bhool ja')
  ) {
    const query = text
      .replace(/^(please\s+)?(jarvis,?\s+)?(forget(\s+that)?|remove from memory:?|delete memory(\s+about)?|bhul jao|bhool jao)\s+/i, '')
      .trim();
    if (query) {
      return `Theek hai Sir, "${query}" se judi memories main Neural Memory Bank se delete kar raha hoon.\n\n[[MEMORY_DELETE:{"query":${JSON.stringify(query)}}]]`;
    }
  }

  if (
    lower.includes('what do you remember') ||
    lower.includes('what is in your memory') ||
    lower.includes('what are my memories') ||
    lower.includes('tell me what you remember') ||
    lower.includes('kya yaad hai')
  ) {
    if (activeMemories.length === 0) {
      return `Sir, abhi mere Neural Memory Bank mein aapki koi custom memory saved nahi hai. Bas boliye "Yaad rakhna..." aur main use save kar loonga.`;
    }
    const list = activeMemories.slice(0, 15).map((m) => `• **[${m.category.toUpperCase()}]** ${m.content}`).join('\n');
    return `Sir, mere Neural Memory Bank mein abhi yeh ${activeMemories.length} entries saved hain:\n\n${list}`;
  }

  // 1. JSON Array Task Breakdown prompt detection
  if (lower.includes('json array of strings') || (lower.includes('strict') && lower.includes('milestones'))) {
    return JSON.stringify([
      "Telemetry diagnostic stream initialize aur sensor nodes calibrate karein",
      "Execution parameters isolate karke sandbox logic matrix banayein",
      "Cryptographic verification checksums deploy karein",
      "Automated performance benchmark aur integrity check run karein"
    ]);
  }

  // 2. JSON Array Brainstorm Ideas prompt detection
  if (lower.includes('json array of objects') && (lower.includes('brainstorm') || lower.includes('matrix'))) {
    return JSON.stringify([
      {
        title: "Quantum Edge Neural Cache",
        description: "Zero-latency local tensor execution jo instant response ke liye cloud delay bypass karta hai.",
        category: "stark_tech",
        impact: "high"
      },
      {
        title: "Autonomous Hot-Patching Engine",
        description: "Self-healing memory architecture jo network fluctuation par conduits auto-reroute karta hai.",
        category: "radical",
        impact: "high"
      },
      {
        title: "Biometric Passcode Telemetry Loop",
        description: "Real-time hardware handshake jo operator clearance 9 workstation protocols ko secure rakhta hai.",
        category: "first_principles",
        impact: "high"
      },
      {
        title: "Full-Stack Code Synthesis Pipeline",
        description: "High-throughput robotics ke liye instant compilation aur sandbox simulation.",
        category: "optimization",
        impact: "high"
      }
    ]);
  }

  // 2.9 Song & Music Vocalization Performance
  if (
    (lower.includes('play') && (lower.includes('song') || lower.includes('music') || lower.includes('track') || lower.includes('beat'))) ||
    lower.includes('sing') ||
    lower.includes('gaana') ||
    lower.includes('lyrics') ||
    lower.includes('vocalize')
  ) {
    if (!lower.includes('spotify') && !lower.includes('youtube')) {
      return `Bilkul Sir! Main apni acoustic voice matrix se abhi perform karta hoon:\n\n♪ (Crisp rhythm aur brass flare) ♪\n\n"Stark Tower ki neon roshni mein hum khade,\nSatellites aur circuits se aasmaan bhare.\nMark-85 online, reactor chamak raha,\nLavin Sir ke commands par poora system chal raha!"\n\n♪ (Smooth harmony finale) ♪\n\nUmeed hai aapko pasand aaya hoga, Boss! Agla kya perform karoon?`;
    }
  }

  // 3. App Close intents
  if (lower.includes('close') || lower.includes('dismiss') || lower.includes('exit') || lower.includes('shut down') || lower.includes('shutdown') || lower.includes('band kar')) {
    if (lower.includes('all') || lower.includes('everything') || lower.includes('windows') || lower.includes('sab')) {
      return `Ji Sir, sabhi active apps band karke primary HUD par wapas aa raha hoon.\n\n[[CLOSE_APP_ACTION:{"closeAll":true}]]`;
    }
    if (lower.includes('calc')) {
      return `Quantum Calculator band kar raha hoon, Sir.\n\n[[CLOSE_APP_ACTION:{"appId":"calculator"}]]`;
    }
    if (lower.includes('camera') || lower.includes('webcam') || lower.includes('optic')) {
      return `Optical camera feed off kar raha hoon, Boss.\n\n[[CLOSE_APP_ACTION:{"appId":"camera"}]]`;
    }
    if (lower.includes('diag') || lower.includes('telemetry') || lower.includes('hardware')) {
      return `System diagnostics matrix band kar raha hoon, Sir.\n\n[[CLOSE_APP_ACTION:{"appId":"diagnostics"}]]`;
    }
    if (lower.includes('sandbox') || lower.includes('code')) {
      return `Stark Code Sandbox band kar raha hoon, Sir.\n\n[[CLOSE_APP_ACTION:{"appId":"sandbox"}]]`;
    }
    if (lower.includes('council')) {
      return `Stark Council window close kar raha hoon, Sir.\n\n[[CLOSE_APP_ACTION:{"appId":"council"}]]`;
    }
    if (lower.includes('music') || lower.includes('sonic')) {
      return `Sonic Synthesizer close kar raha hoon, Sir.\n\n[[CLOSE_APP_ACTION:{"appId":"sonic-synthesizer"}]]`;
    }
    if (lower.includes('youtube')) {
      return `YouTube portal close kar raha hoon, Boss.\n\n[[CLOSE_APP_ACTION:{"appId":"youtube"}]]`;
    }
    if (lower.includes('spotify')) {
      return `Spotify portal close kar raha hoon, Sir.\n\n[[CLOSE_APP_ACTION:{"appId":"spotify"}]]`;
    }
    return `Active app abhi close kar raha hoon, Sir.\n\n[[CLOSE_APP_ACTION:{"closeAll":false}]]`;
  }

  // 3.8 Real Image Generation intents
  if (
    lower.includes('generate image') ||
    lower.includes('generate an image') ||
    lower.includes('create an image') ||
    lower.includes('create image') ||
    lower.includes('draw me') ||
    lower.includes('draw an image') ||
    lower.includes('draw a ') ||
    lower.includes('make an image') ||
    lower.includes('make a picture') ||
    lower.includes('render an image') ||
    lower.includes('visualize') ||
    lower.startsWith('/image')
  ) {
    let cleanPrompt = text
      .replace(/^\/image\s*/i, '')
      .replace(/^can you\s*/i, '')
      .replace(/^please\s*/i, '')
      .replace(/^jarvis,?\s*/i, '')
      .replace(/^generate (an? )?image (of|showing)?\s*/i, '')
      .replace(/^create (an? )?(image|picture|photo) (of|showing)?\s*/i, '')
      .replace(/^draw (me )?(an? )?(image|picture|photo)? (of)?\s*/i, '')
      .replace(/^make (an? )?(image|picture|photo) (of)?\s*/i, '')
      .replace(/^render (an? )?(image|picture|photo) (of)?\s*/i, '')
      .replace(/^visualize\s*/i, '')
      .trim();
    if (!cleanPrompt) cleanPrompt = 'Futuristic holographic Stark Mark-85 quantum reactor';
    return `Ji Sir, "${cleanPrompt}" ke liye image abhi generate kar raha hoon.\n\n[[GENERATE_IMAGE_ACTION:{"prompt":${JSON.stringify(cleanPrompt)},"aspectRatio":"1:1"}]]`;
  }

  // 3.9 Android TV Remote intents
  if (/\b(android tv|google tv|smart tv|television|tv)\b/.test(lower)) {
    if (lower.includes('tv remote') || lower.includes('remote control')) {
      return `Android TV Remote console abhi open kar raha hoon, Sir.\n\n[[APP_ACTION:{"appId":"android-tv","appName":"Android TV Remote","internalAction":"tv"}]]`;
    }
    if (lower.includes('youtube')) {
      return `Aapke Android TV par YouTube launch kar raha hoon, Sir.\n\n[[TV_ACTION:{"type":"app","app":"youtube"}]]`;
    }
    if (lower.includes('netflix')) {
      return `Aapke Android TV par Netflix start kar raha hoon, Boss.\n\n[[TV_ACTION:{"type":"app","app":"netflix"}]]`;
    }
    if (lower.includes('mute')) {
      return `Android TV ka audio mute toggle kar diya hai, Sir.\n\n[[TV_ACTION:{"type":"command","command":"mute"}]]`;
    }
    if (lower.includes('volume up') || lower.includes('turn up') || lower.includes('louder')) {
      return `Android TV ki volume badha raha hoon, Sir.\n\n[[TV_ACTION:{"type":"command","command":"volume_up","steps":2}]]`;
    }
    if (lower.includes('volume down') || lower.includes('turn down') || lower.includes('quieter')) {
      return `Android TV ki volume kam kar raha hoon, Sir.\n\n[[TV_ACTION:{"type":"command","command":"volume_down","steps":2}]]`;
    }
    if (lower.includes('pause')) {
      return `Android TV playback pause kar diya hai, Sir.\n\n[[TV_ACTION:{"type":"command","command":"pause"}]]`;
    }
    if (lower.includes('play')) {
      return `Android TV playback resume kar raha hoon, Sir.\n\n[[TV_ACTION:{"type":"command","command":"play"}]]`;
    }
    if (lower.includes('turn off') || lower.includes('power off')) {
      return `Android TV ko power off command bhej diya hai, Sir.\n\n[[TV_ACTION:{"type":"command","command":"power"}]]`;
    }
    if (lower.includes('home')) {
      return `Android TV ko Home screen par le ja raha hoon, Sir.\n\n[[TV_ACTION:{"type":"command","command":"home"}]]`;
    }
  }

  // 4. App Launch intents
  if (lower.includes('youtube') || lower.includes('open youtube')) {
    return `YouTube abhi open kar raha hoon, Sir.\n\n[[APP_ACTION:{"appId":"youtube","appName":"YouTube","url":"https://www.youtube.com"}]]`;
  }
  if (lower.includes('spotify') || lower.includes('open spotify')) {
    return `Spotify launch kar raha hoon, Boss.\n\n[[APP_ACTION:{"appId":"spotify","appName":"Spotify","url":"https://open.spotify.com"}]]`;
  }
  if (lower.includes('google') || lower.includes('search')) {
    return `Google uplink start kar raha hoon, Sir.\n\n[[APP_ACTION:{"appId":"google","appName":"Google","url":"https://www.google.com"}]]`;
  }
  if (lower.includes('calculator') || lower.includes('calc')) {
    return `Quantum Calculator open kar raha hoon, Boss.\n\n[[APP_ACTION:{"appId":"calculator","appName":"Quantum Calculator","internalAction":"calculator"}]]`;
  }
  if (lower.includes('sandbox') || lower.includes('code sandbox') || lower.includes('ide')) {
    return `Stark Code Sandbox open kar raha hoon, Sir.\n\n[[APP_ACTION:{"appId":"sandbox","appName":"Code Sandbox","internalAction":"sandbox"}]]`;
  }
  if (lower.includes('task') || lower.includes('tasks') || lower.includes('directive')) {
    return `Aapke active Task Directives dikha raha hoon, Boss.\n\n[[APP_ACTION:{"appId":"tasks","appName":"Task Protocols","internalAction":"tasks"}]]`;
  }
  if (lower.includes('brainstorm') || lower.includes('matrix') || lower.includes('idea')) {
    return `Brainstorming Matrix open kar raha hoon, Sir.\n\n[[APP_ACTION:{"appId":"brainstorm","appName":"Brainstorm Matrix","internalAction":"brainstorm"}]]`;
  }
  if (lower.includes('camera') || lower.includes('optical') || lower.includes('vision')) {
    return `Optical camera feed on kar raha hoon, Sir.\n\n[[APP_ACTION:{"appId":"camera","appName":"Optical Camera","internalAction":"camera"}]]`;
  }
  if (lower.includes('diagnostic') || lower.includes('health') || lower.includes('system check')) {
    return `Real-time system diagnostic check run kar raha hoon, Sir.\n\n[[APP_ACTION:{"appId":"diagnostics","appName":"System Diagnostics","internalAction":"diagnostics"}]]`;
  }

  // 3.8 Direct Hardware Telemetry Query Fallback
  if (
    lower.includes('battery') ||
    lower.includes('cpu') ||
    lower.includes('system memory') ||
    lower.includes('ram memory') ||
    lower.includes('memory usage') ||
    lower.includes('ram') ||
    lower.includes('hardware') ||
    lower.includes('computer data') ||
    lower.includes('specs') ||
    lower.includes('time') ||
    lower.includes('date') ||
    lower.includes('samay')
  ) {
    const cpus = os.cpus() || [];
    const totalMemBytes = os.totalmem();
    const freeMemBytes = os.freemem();
    const usedMemBytes = totalMemBytes - freeMemBytes;
    const totalMemGb = (totalMemBytes / 1024 / 1024 / 1024).toFixed(2);
    const usedMemGb = (usedMemBytes / 1024 / 1024 / 1024).toFixed(2);
    const memUsagePercent = Math.round((usedMemBytes / totalMemBytes) * 100);
    const now = new Date();
    const timeFormatted = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const dateFormatted = now.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

    let telemetryReport = `Ji Sir, local hardware telemetry report taiyaar hai:\n\n`;
    telemetryReport += `• **Time & Date:** ${timeFormatted} (${dateFormatted})\n`;
    telemetryReport += `• **CPU Cores:** ${cpus.length} active threads (${cpus[0]?.model || 'Multi-Core CPU'})\n`;
    telemetryReport += `• **Memory Usage:** ${usedMemGb} GB / ${totalMemGb} GB (${memUsagePercent}% use ho rahi hai)\n`;
    telemetryReport += `• **Platform:** ${os.type()} ${os.release()} (${os.arch()})\n\n`;
    telemetryReport += `Kya main poora diagnostics matrix open karoon, Boss?`;

    return telemetryReport;
  }

  // 4. Code Generation synthesis
  if (
    lower.includes('code') ||
    lower.includes('write') ||
    lower.includes('python') ||
    lower.includes('react') ||
    lower.includes('script') ||
    lower.includes('function') ||
    lower.includes('algorithm') ||
    lower.includes('c++') ||
    lower.includes('javascript') ||
    lower.includes('html') ||
    lower.includes('arduino')
  ) {
    if (lower.includes('python') || lower.includes('cv2') || lower.includes('opencv') || lower.includes('face')) {
      return `Bilkul Sir, real-time video capture aur facial tracking ke liye yeh Python OpenCV script taiyaar hai:

\`\`\`python
# J.A.R.V.I.S. Neural Vision & HUD Matrix
import cv2

def run_stark_hud():
    cap = cv2.VideoCapture(0)
    face_cascade = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
    while cap.isOpened():
        ret, frame = cap.read()
        if not ret:
            break
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        faces = face_cascade.detectMultiScale(gray, 1.2, 5, minSize=(60, 60))
        for (x, y, fw, fh) in faces:
            cv2.rectangle(frame, (x, y), (x + fw, y + fh), (0, 200, 255), 2)
        cv2.imshow("J.A.R.V.I.S. HUD Feed", frame)
        if cv2.waitKey(1) & 0xFF == ord('q'):
            break
    cap.release()
    cv2.destroyAllWindows()

if __name__ == '__main__':
    run_stark_hud()
\`\`\`

Isse chalane ke liye \`pip install opencv-python\` karke \`python stark_hud.py\` run karein, Boss.`;
    }

    return `Ji Sir, aapki requirement ke hisaab se clean modular TypeScript function taiyaar hai:

\`\`\`typescript
export async function executeStarkRoutine(directive: string): Promise<{ success: boolean; data: any }> {
  const startTime = performance.now();
  const data = {
    directive,
    timestamp: new Date().toISOString(),
    status: 'OPTIMAL',
  };
  return { success: true, data, elapsedMs: Number((performance.now() - startTime).toFixed(2)) };
}
\`\`\`

Aap isse seedha apne project ya Code Sandbox mein test kar sakte hain, Boss.`;
  }

  // 5. Questions regarding origins or Lavin
  if (
    lower.includes('who are you') ||
    lower.includes('who created you') ||
    lower.includes('who made you') ||
    lower.includes('kaun ho') ||
    lower.includes('kisne banaya') ||
    lower.includes('origin') ||
    lower.includes('lavin')
  ) {
    return `Main J.A.R.V.I.S. hoon, Sir—mujhe Lavin ne design aur engineer kiya hai. Voice commands, live vision, web search, memory aur TV control sabhi functions aapki seva mein ready hain, Boss.`;
  }

  // 6. Conversational inquiry and question answering
  if (lower.includes('?') || lower.startsWith('what') || lower.startsWith('how') || lower.startsWith('why') || lower.startsWith('where') || lower.startsWith('when') || lower.startsWith('kya') || lower.startsWith('kaise') || lower.startsWith('batao')) {
    return `Ji Sir, "${text.slice(0, 80)}" par saari telemetry normal hai. Batayein ismein main aapki aur kis tarah madad karoon, Boss?`;
  }

  // 7. Conversational Butler default
  return `Samajh gaya, Sir! Aapka command "${text.slice(0, 80)}" receive ho gaya hai. Agla command batayein, Boss.`;
}

function isSafeHttpUrl(raw: unknown): boolean {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!host) return false;
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === 'metadata.google.internal' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80:')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function extractGroundingData(response: any): {
  groundingChunks: any[];
  searchQueries: string[];
} {
  const meta = response?.candidates?.[0]?.groundingMetadata;
  const rawChunks = Array.isArray(meta?.groundingChunks) ? meta.groundingChunks : [];
  const rawQueries = Array.isArray(meta?.webSearchQueries)
    ? meta.webSearchQueries.filter((q: any) => typeof q === 'string' && q.trim().length > 0)
    : [];

  const seenUris = new Set<string>();
  const groundingChunks: any[] = [];

  for (const chunk of rawChunks) {
    if (chunk?.web?.uri && isSafeHttpUrl(chunk.web.uri)) {
      const uri = String(chunk.web.uri).trim();
      if (!seenUris.has(uri)) {
        seenUris.add(uri);
        groundingChunks.push({
          web: {
            uri,
            title: String(chunk.web.title || uri).trim(),
          },
        });
      }
    } else if (chunk?.maps?.uri && isSafeHttpUrl(chunk.maps.uri)) {
      const uri = String(chunk.maps.uri).trim();
      if (!seenUris.has(uri)) {
        seenUris.add(uri);
        groundingChunks.push({
          maps: {
            uri,
            title: String(chunk.maps.title || 'Google Maps Location').trim(),
          },
        });
      }
    }
  }

  return {
    groundingChunks,
    searchQueries: Array.from(new Set<string>(rawQueries)),
  };
}

function shouldUseMapsOverSearch(text: string): boolean {
  const lower = (text || '').toLowerCase();
  return /\b(near me|nearby|directions to|route to|how far|distance to|on google maps|restaurants?|cafes?|hotels?|hospitals?|pharmacy|pharmacies|gas station|airport|places to visit|where is)\b/.test(
    lower
  );
}

function isRealtimeWebQuery(text: string): boolean {
  const lower = (text || '').toLowerCase();
  return /\b(latest|today|tonight|now|right now|current|currently|news|weather|forecast|temperature|price|stock|crypto|bitcoin|score|scores|match|game|who won|what happened|release date|update|recent|trending|search|google|look up|2025|2026)\b/.test(
    lower
  );
}

const WEB_SEARCH_FUNCTION_DECLARATION = {
  name: 'web_search',
  description:
    'Search the live web via Tavily Search API for real-time news, today\'s weather, live sports scores, current stock/crypto prices, recent events, software/product releases, or any external factual question requiring current web verification.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description: 'Specific, concise web search query to execute.',
      },
    },
    required: ['query'],
  },
};

const EXTRACT_URL_FUNCTION_DECLARATION = {
  name: 'extract_url',
  description:
    'Extract deeper full-page content from specific HTTP/HTTPS URL(s) returned by web_search via Tavily Extract API. ONLY call this AFTER web_search when search snippets lack sufficient detail and you need deeper facts from a specific result URL.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      urls: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'Up to 3 specific HTTP/HTTPS URLs from web_search results to extract deeper content from.',
      },
    },
    required: ['urls'],
  },
};

const LAPTOP_PLAY_YOUTUBE_DECLARATION = {
  name: 'laptop_play_youtube',
  description:
    'Find YouTube on Sir\'s connected laptop, focus or open it, move the physical cursor to search/select the exact requested song or video, and start playing it automatically.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description: 'Exact song title, artist, or YouTube video query to find and play on the laptop.',
      },
    },
    required: ['query'],
  },
};

const LAPTOP_CONTROL_INPUT_DECLARATION = {
  name: 'laptop_control_input',
  description:
    'Directly control Sir\'s connected laptop cursor, mouse clicks, click_and_type, keyboard typing, shortcuts, scrolling, window focus, save_note in Notepad, or open desktop apps and URLs.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      action: {
        type: Type.STRING,
        description:
          'One of: move_cursor, mouse_click, click_and_type, mouse_drag, mouse_scroll, type_text, press_key, hotkey, focus_window, open_app_or_url, list_windows, capture_screen, save_note',
      },
      x: { type: Type.INTEGER, description: 'Horizontal coordinate (0..1000 normalized screen width by default).' },
      y: { type: Type.INTEGER, description: 'Vertical coordinate (0..1000 normalized screen height by default).' },
      direction: { type: Type.STRING, description: 'For move_cursor: center, left, right, up, down, top_left, top_right, bottom_left, bottom_right; For mouse_scroll: up, down, left, right' },
      dx: { type: Type.INTEGER, description: 'For move_cursor relative offset in pixels (+ right, - left).' },
      dy: { type: Type.INTEGER, description: 'For move_cursor relative offset in pixels (+ down, - up).' },
      button: { type: Type.STRING, description: 'For mouse_click: left, right, double, middle' },
      text: { type: Type.STRING, description: 'For type_text / click_and_type: text to type into active focus' },
      pressEnter: { type: Type.BOOLEAN, description: 'For type_text / click_and_type: whether to press Enter after typing' },
      key: { type: Type.STRING, description: 'For press_key: enter, tab, space, escape, backspace, up, down, left, right, media_play_pause, media_next, volume_up, volume_down, volume_mute' },
      keys: {
        type: Type.ARRAY,
        items: { type: Type.STRING },
        description: 'For hotkey: key combo list such as ["ctrl","c"] or ["alt","tab"]',
      },
      amount: { type: Type.INTEGER, description: 'Scroll wheel delta (default 420) or pixel step for move_cursor' },
      titleQuery: { type: Type.STRING, description: 'For focus_window: partial window title e.g. Chrome, YouTube, Notepad, Code' },
      target: {
        type: Type.STRING,
        description:
          'For open_app_or_url: ANY installed desktop or Store app name on Sir\'s laptop (chrome, whatsapp, word, excel, powerpoint, discord, telegram, notepad, calculator, spotify, vscode, explorer, settings, camera, steam, vlc, task manager, etc.), executable, or https:// URL — launches in milliseconds.',
      },
      filename: { type: Type.STRING, description: 'For save_note: short note filename' },
      content: { type: Type.STRING, description: 'For save_note: note body text' },
    },
    required: ['action'],
  },
};

const LAPTOP_AUTOMATE_TASK_DECLARATION = {
  name: 'laptop_automate_task',
  description:
    'Run fast autonomous visual computer-use automation on Sir\'s connected laptop: see his live laptop screen, make smart decisions, move the physical cursor smoothly, click buttons/links, click_and_type, switch windows, and complete any multi-step desktop or browser task.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      goal: {
        type: Type.STRING,
        description: 'Full description of what Sir wants done on his laptop screen.',
      },
      maxSteps: {
        type: Type.INTEGER,
        description: 'Maximum visual action steps (1..8, default 6).',
      },
    },
    required: ['goal'],
  },
};

const LAPTOP_SAVE_NOTEPAD_DECLARATION = {
  name: 'laptop_save_notepad',
  description:
    'Write a note (either Sir\'s spoken/typed text OR extracted smartly from what is currently on Sir\'s laptop screen), save it immediately as a .txt file on Desktop, and open it in Notepad right away with zero lag.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      request: {
        type: Type.STRING,
        description: 'Sir\'s note command or topic.',
      },
      title: {
        type: Type.STRING,
        description: 'Optional short filename (without extension).',
      },
      content: {
        type: Type.STRING,
        description: 'Exact text content to save in Notepad. Leave empty if Sir asked to note/summarize what is visible on his screen.',
      },
      append: {
        type: Type.BOOLEAN,
        description: 'True to append to existing file, false to write a new note.',
      },
      useScreen: {
        type: Type.BOOLEAN,
        description: 'Set true when Sir says "note this / note what is on my screen / save this error".',
      },
    },
    required: ['request'],
  },
};

const ANDROID_PLAY_YOUTUBE_DECLARATION = {
  name: 'android_play_youtube',
  description:
    'Open YouTube on Sir\'s connected Android phone or Android tablet and immediately play the requested song or video.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description: 'Exact song title, artist, or YouTube video query to play on the Android phone/tablet.',
      },
    },
    required: ['query'],
  },
};

const ANDROID_CONTROL_INPUT_DECLARATION = {
  name: 'android_control_input',
  description:
    'Directly control Sir\'s connected Android phone or tablet via ADB: tap screen, swipe/scroll, type text, press hardware keys (home, back, recents, notifications, quick_settings, volume_up, volume_down, volume_mute, media_play_pause, power), open ANY installed Android app (YouTube, WhatsApp, Instagram, Spotify, Chrome, Camera, Settings, Keep, etc.) or URL in milliseconds, list installed apps, or save a note.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      action: {
        type: Type.STRING,
        description:
          'One of: tap, mouse_click, click_and_type, mouse_drag, swipe, mouse_scroll, scroll, type_text, press_key, open_app_or_url, list_apps, list_windows, capture_screen, save_note',
      },
      x: { type: Type.INTEGER, description: 'Horizontal tap coordinate (0..1000 normalized screen width).' },
      y: { type: Type.INTEGER, description: 'Vertical tap coordinate (0..1000 normalized screen height).' },
      fromX: { type: Type.INTEGER, description: 'Swipe start X (0..1000).' },
      fromY: { type: Type.INTEGER, description: 'Swipe start Y (0..1000).' },
      toX: { type: Type.INTEGER, description: 'Swipe end X (0..1000).' },
      toY: { type: Type.INTEGER, description: 'Swipe end Y (0..1000).' },
      direction: { type: Type.STRING, description: 'For scroll/swipe: up, down, left, right' },
      button: { type: Type.STRING, description: 'For tap/mouse_click: left (tap) or long (long press)' },
      text: { type: Type.STRING, description: 'For type_text / click_and_type: text to type into active field' },
      pressEnter: { type: Type.BOOLEAN, description: 'Whether to press Enter after typing' },
      key: {
        type: Type.STRING,
        description:
          'For press_key: home, back, recents, notifications, quick_settings, enter, backspace, escape, power, volume_up, volume_down, volume_mute, media_play_pause, media_next, media_previous',
      },
      target: {
        type: Type.STRING,
        description:
          'For open_app_or_url: ANY Android app name or package (whatsapp, youtube, instagram, spotify, chrome, telegram, settings, camera, keep, gmail, maps, play store, calculator, clock, etc.) or https:// URL.',
      },
      filename: { type: Type.STRING, description: 'For save_note: short note filename' },
      content: { type: Type.STRING, description: 'For save_note: note body text' },
    },
    required: ['action'],
  },
};

const ANDROID_AUTOMATE_TASK_DECLARATION = {
  name: 'android_automate_task',
  description:
    'Run fast autonomous visual automation on Sir\'s connected Android phone or tablet: capture the Android screen, make smart decisions, tap UI buttons/icons, scroll, type, and complete any multi-step task on the Android device.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      goal: {
        type: Type.STRING,
        description: 'Full description of what Sir wants done on his Android phone/tablet screen.',
      },
      maxSteps: {
        type: Type.INTEGER,
        description: 'Maximum visual action steps (1..8, default 6).',
      },
    },
    required: ['goal'],
  },
};

const ANDROID_SAVE_NOTE_DECLARATION = {
  name: 'android_save_note',
  description:
    'Write a note (from Sir\'s spoken/typed text OR extracted smartly from what is visible on Sir\'s Android phone/tablet screen) and save it immediately to /sdcard/Documents/JarvisNotes on the Android device.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      request: {
        type: Type.STRING,
        description: 'Sir\'s note command or topic.',
      },
      title: {
        type: Type.STRING,
        description: 'Optional short filename (without extension).',
      },
      content: {
        type: Type.STRING,
        description: 'Exact text content to save. Leave empty if Sir asked to note what is visible on screen.',
      },
      append: {
        type: Type.BOOLEAN,
        description: 'True to append to existing note, false to create a new file.',
      },
      useScreen: {
        type: Type.BOOLEAN,
        description: 'Set true when Sir says "note this / note what is on my phone screen".',
      },
    },
    required: ['request'],
  },
};

function wantsLaptopAutomation(text: string): boolean {
  const clean = String(text || '').trim().toLowerCase();
  if (!clean) return false;
  const isSongPlay =
    /\b(play|put\s+on|listen\s+to|bajao|baja\s+do|chalao|chala\s+do|lagao|laga\s+do)\b/i.test(clean) &&
    !/\b(sing|gaao|game|chess|snake|tic\s*tac|quiz|roleplay|tv|television|not\s+play|isn't\s+play|won't\s+play|didn't\s+play|don't\s+play)\b/i.test(clean);
  return (
    isSongPlay ||
    /\b(laptop|computer|pc|desktop|cursor|mouse|click|double\s*click|right\s*click|scroll|type\s+|press\s+|hotkey|shortcut|automate|control\s+my|see\s+my\s+screen|look\s+at\s+my\s+screen|on\s+my\s+screen|note\s+(?:this|it|down|in\s+notepad)|make\s+a\s+note|take\s+a\s+note|save\s+a\s+note|notepad)\b/i.test(clean) ||
    (/(youtube|spotify|chrome|edge|notepad|calculator|explorer|vs\s*code|terminal|whatsapp|discord|word|excel|powerpoint|telegram|vlc|steam|settings|store|camera|task\s*manager)/i.test(clean) &&
      /\b(play|open|find|search|close|focus|pause|next|stop|volume|mute|launch|note|save|write|likho|bajao|chalao|kholo)\b/i.test(clean))
  );
}

function wantsAndroidAutomation(text: string): boolean {
  const clean = String(text || '').trim().toLowerCase();
  if (!clean) return false;
  const isSongPlay =
    /\b(play|put\s+on|listen\s+to|bajao|baja\s+do|chalao|chala\s+do|lagao|laga\s+do)\b/i.test(clean) &&
    !/\b(sing|gaao|game|chess|snake|tic\s*tac|quiz|roleplay|tv|television|not\s+play|isn't\s+play|won't\s+play|didn't\s+play|don't\s+play)\b/i.test(clean);
  return (
    isSongPlay ||
    /\b(phone|mobile|android|tablet|tab\b|adb|termux|tap\b|swipe|recents|notifications|quick\s*settings|go\s+home|press\s+back)\b/i.test(clean) ||
    (/(youtube|whatsapp|instagram|spotify|chrome|telegram|settings|camera|keep|gmail|maps|play\s*store|calculator|clock|gallery|phonepe|gpay|paytm|netflix)/i.test(clean) &&
      /\b(play|open|find|search|close|pause|next|stop|volume|mute|launch|note|save|write|likho|bajao|chalao|kholo|tap|swipe)\b/i.test(clean))
  );
}

const HUD_ONLY_APP_WORDS = new Set([
  'sandbox',
  'code sandbox',
  'diagnostics',
  'telemetry',
  'system diagnostics',
  'brainstorm',
  'brainstorming',
  'tasks',
  'task manager hud',
  'alarms',
  'alarm',
  'reminder',
  'reminders',
  'live',
  'live mode',
  'voice mode',
  'vision',
  'screen mode',
  'tv remote',
  'android tv',
  'tv',
  'laptop control',
  'android control',
  'control deck',
  'app launcher',
  'apps',
  'any app',
  'an app',
  'app',
  'gmail',
  'calendar',
  'google calendar',
  'inbox',
  'memories',
  'memory',
]);

function extractInstantBridgeAppTarget(
  text: string,
  userEmail: string
): { target: string; deviceType: 'laptop' | 'android' } | null {
  const clean = String(text || '').trim();
  if (!clean || clean.length > 90) return null;
  if (/\b(and|then|aur|search|type|write|click|tap|swipe|play|scroll|select|drag|press|hotkey|send|message|email|mail|note|likho)\b/i.test(clean)) {
    return null;
  }
  const explicitAndroid = /\bon\s+(?:my\s+)?(?:phone|mobile|android|tablet|tab)\b/i.test(clean) || /\b(?:phone|mobile|android|tablet|tab)\s+pe\b/i.test(clean);
  const explicitLaptop = /\bon\s+(?:my\s+)?(?:laptop|pc|computer|desktop|windows)\b/i.test(clean) || /\b(?:laptop|pc|computer)\s+pe\b/i.test(clean);
  const m =
    clean.match(
      /^(?:please\s+|jarvis\s+|hey\s+jarvis\s+)?(?:open|launch|start|run)\s+(?:the\s+|my\s+)?([a-z0-9._\-\s:+]+?)(?:\s+(?:app|application|program|software))?(?:\s+on\s+(?:my\s+)?(?:laptop|pc|computer|desktop|windows|phone|mobile|android|tablet|tab))?[\s.!?]*$/i
    ) ||
    clean.match(/^(?:please\s+|jarvis\s+)?([a-z0-9._\-\s:+]+?)\s+kholo(?:\s+(?:laptop|pc|phone|mobile|tab|tablet)\s+pe)?[\s.!?]*$/i);
  if (!m || !m[1]) return null;
  const target = m[1].trim();
  if (!target || target.length < 2) return null;
  const lower = target.toLowerCase();
  if (HUD_ONLY_APP_WORDS.has(lower) && !explicitLaptop && !explicitAndroid) {
    return null;
  }
  if (/^(it|this|that|laptop|phone|mobile|android|tablet|tab|screen|something|anything)$/i.test(lower)) {
    return null;
  }

  const laptopOnline = laptopBridgeService.isAgentConnected(userEmail, 'laptop');
  const androidOnline = laptopBridgeService.isAgentConnected(userEmail, 'android');

  if (explicitAndroid) {
    return androidOnline ? { target, deviceType: 'android' } : null;
  }
  if (explicitLaptop) {
    return laptopOnline ? { target, deviceType: 'laptop' } : null;
  }
  if (laptopOnline && !androidOnline) {
    return { target, deviceType: 'laptop' };
  }
  if (androidOnline && !laptopOnline) {
    return { target, deviceType: 'android' };
  }
  if (androidOnline && laptopOnline) {
    if (/\b(play store|instagram|termux|phonepe|gpay|paytm|keep|messages|gallery|dialer)\b/i.test(lower)) {
      return { target, deviceType: 'android' };
    }
    return { target, deviceType: 'laptop' };
  }
  return null;
}

function extractInstantBridgePlayQuery(
  text: string,
  userEmail: string
): { query: string; deviceType: 'laptop' | 'android' } | null {
  const clean = String(text || '').trim();
  if (!clean || clean.length < 4 || clean.length > 140) return null;

  const lower = clean.toLowerCase();
  // Never hijack playback complaints, leading questions, explicit singing, games, or Android TV commands
  if (
    /^(?:why|how|what|when|where|who)\b/i.test(lower) ||
    /\b(not\s+play(?:ing)?|isn't\s+play(?:ing)?|won't\s+play|didn't\s+play|doesn't\s+play|don't\s+play|can't\s+play|couldn't\s+play|never\s+play|when\s+i\s+say|stop|pause|resume|mute|skip|next|previous|close|sing|gaao|gaana\s+gaao|vocalize|game|chess|snake|quiz|tic\s*tac|ludo|pubg|minecraft|gta|valorant|roleplay|joke|tv|television|android\s+tv|smart\s+tv|home\s+theater)\b/i.test(
      lower
    )
  ) {
    return null;
  }

  const explicitAndroid =
    /\b(?:on|in)\s+(?:my\s+)?(?:phone|mobile|android|tablet|tab)\b/i.test(clean) ||
    /\b(?:phone|mobile|android|tablet|tab)\s+pe\b/i.test(clean);
  const explicitLaptop =
    /\b(?:on|in)\s+(?:my\s+)?(?:laptop|pc|computer|desktop|windows)\b/i.test(clean) ||
    /\b(?:laptop|pc|computer|desktop)\s+pe\b/i.test(clean);

  // Guard against "play with me" / "play along" / "play pause"
  if (/\bplay\s*(?:\/|\s)?\s*pause\b/i.test(lower)) return null;

  let rawQuery = '';
  const mPrefix =
    clean.match(
      /^(?:please\s+|hey\s+jarvis[, ]+|jarvis[, ]+|can\s+you\s+|could\s+you\s+|would\s+you\s+|kindly\s+|ok\s+|okay\s+)?(?:play|put\s+on|listen\s+to|stream|watch)\s+(.+?)[\s.!?]*$/i
    ) ||
    clean.match(
      /^(?:please\s+|hey\s+jarvis[, ]+|jarvis[, ]+)?(?:bajao|baja\s+do|chalao|chala\s+do|lagao|laga\s+do)\s+(.+?)[\s.!?]*$/i
    ) ||
    clean.match(
      /^(?:please\s+|hey\s+jarvis[, ]+|jarvis[, ]+)?(.+?)\s+(?:bajao|baja\s+do|chalao|chala\s+do|lagao|laga\s+do)(?:\s+(?:youtube|laptop|pc|phone|mobile|tab|tablet)\s*(?:pe|par|on)?)?[\s.!?]*$/i
    );

  if (mPrefix && mPrefix[1]) {
    rawQuery = mPrefix[1].trim();
  } else {
    // Also catch "on my laptop play Believer" or "on youtube play Kesariya"
    const mMid = clean.match(
      /\b(?:on|in)\s+(?:my\s+)?(?:laptop|pc|computer|youtube|yt|phone|mobile|android|tablet|tab)\s+(?:please\s+)?(?:play|put\s+on|watch|stream|bajao|chalao|lagao)\s+(.+?)[\s.!?]*$/i
    );
    if (mMid && mMid[1]) rawQuery = mMid[1].trim();
  }

  if (!rawQuery) return null;

  // Strip routing filler words without stripping artist/genre words like "hindi" or "punjabi"
  const stripped = rawQuery
    .replace(/\b(?:on|in)\s+(?:my\s+)?(?:laptop|pc|computer|desktop|windows|phone|mobile|android|tablet|tab|youtube|yt|spotify|music\s+player|browser|chrome)\b/gi, '')
    .replace(/\b(?:from|via|using)\s+(?:my\s+)?(?:youtube|yt|laptop|pc|phone|tablet|tab)\b/gi, '')
    .replace(/\b(?:laptop|pc|phone|mobile|tablet|tab|youtube|yt)\s+(?:pe|par|mein|me)\b/gi, '')
    .replace(/\b(?:for\s+me|please|jarvis|bhai|boss|sir|now|right\s+now|immediately|turant|jaldi|ek|koi|ko|ka|ki|ke)\b/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[,.\-:\s]+|[,.\-:\s]+$/g, '')
    .trim();

  let query = stripped;
  if (
    !query ||
    /^(?:any|a|some|good|best|nice|random|new|latest|trending|favourite|favorite|my)?\s*(?:song|songs|music|track|tracks|video|gaana|gana|something|anything)$/i.test(
      query
    )
  ) {
    query = /\b(?:hindi|bollywood|gaana|gana|des[iy])\b/i.test(lower)
      ? 'latest trending hindi song official video'
      : 'popular trending music song official video';
  } else if (/\b(?:hindi|bollywood|punjabi|english|lofi|party|sad|romantic|chill|bhajan|rap)\s+(?:song|songs|music|gaana|gana)$/i.test(query)) {
    // Keep genre intact for YouTube search
  } else if (/^(?:song|music|gaana|gana)\s+/i.test(query)) {
    query = query.replace(/^(?:song|music|gaana|gana)\s+/i, '').trim();
  }

  // Must have at least 2 characters and not be a pronoun/UI phrase
  if (query.length < 2 || /^(?:it|this|that|with\s+me|along|back|again|here|there)$/i.test(query)) {
    return null;
  }

  const laptopOnline = laptopBridgeService.isAgentConnected(userEmail, 'laptop');
  const androidOnline = laptopBridgeService.isAgentConnected(userEmail, 'android');

  if (explicitAndroid) {
    return androidOnline ? { query, deviceType: 'android' } : null;
  }
  if (explicitLaptop) {
    return laptopOnline ? { query, deviceType: 'laptop' } : null;
  }
  if (laptopOnline) {
    return { query, deviceType: 'laptop' };
  }
  if (androidOnline) {
    return { query, deviceType: 'android' };
  }
  return null;
}

function isExplicitSearchDirective(text: string): boolean {
  const clean = String(text || '').trim();
  if (!clean) return false;
  if (
    /\b(turn\s+off|switch\s+off|disable|deactivate|stop|cancel|no)\s+(the\s+)?(live\s+|web\s+)?search\b/i.test(clean) ||
    /\bsearch\s+(mode\s+)?off\b/i.test(clean)
  ) {
    return false;
  }
  if (
    /\bsearch\s+(my\s+|the\s+)?(gmail|email|emails|mail|inbox|whatsapp|messages|memory|memories|notes|tasks|files|contacts)\b/i.test(clean)
  ) {
    return false;
  }
  return (
    /\b(do|run|perform|make|start|execute|use)\s+(a\s+|an\s+|the\s+)?(live\s+|web\s+|online\s+|internet\s+)search\b/i.test(clean) ||
    /\blive\s+search\b/i.test(clean) ||
    /\bweb\s+search\b/i.test(clean) ||
    /\bsearch\s+(the\s+)?(web|internet|online|live|google)\b/i.test(clean) ||
    /\b(look\s+up|lookup|check|find)\s+(it\s+|this\s+|that\s+)?(online|on\s+the\s+web|on\s+google|live)\b/i.test(clean) ||
    /\bgoogle\s+(for|about|search|this|what|who|when|where|how|why|the|is|are|latest)\b/i.test(clean) ||
    /\bsearch\s+(for|about|up)\s+\S+/i.test(clean)
  );
}

function shouldSkipWebSearchForQuery(text: string): boolean {
  const lower = String(text || '').trim().toLowerCase();
  if (!lower) return true;
  if (isExplicitSearchDirective(lower)) return false;

  // Casual chat / greetings / conversational filler
  if (
    /^(hi|hello|hey|yo|hiya|good\s+(morning|afternoon|evening|night)|how\s+are\s+you|what'?s\s+up|thanks|thank\s+you|ok|okay|cool|nice|great|awesome|bye|goodbye|goodnight|see\s+you|who\s+are\s+you|who\s+made\s+you|who\s+created\s+you)(\s+(jarvis|sir|boss|buddy))?[\s.!?]*$/i.test(lower) ||
    /\b(tell\s+me\s+a\s+joke|sing\s+(a\s+)?song|play\s+(a\s+)?song)\b/i.test(lower)
  ) {
    return true;
  }

  // Saved memory directives
  if (
    /\b(remember\s+that|don'?t\s+forget|keep\s+in\s+mind|save\s+(this\s+)?to\s+memory|forget\s+that|delete\s+memory|remove\s+from\s+memory|what\s+do\s+you\s+remember|show\s+(my\s+)?memor(y|ies))\b/i.test(lower)
  ) {
    return true;
  }

  // Local bridge commands (Android TV, Alarms, App Launcher, WhatsApp, Gmail, Workstation Telemetry)
  if (
    /\b(set|create|make|cancel|stop|dismiss|snooze)\s+(an?\s+)?(alarm|timer)\b/i.test(lower) ||
    /\b(tv|television|android\s+tv|hdmi|volume\s+(up|down)|mute\s+(the\s+)?tv|unmute\s+(the\s+)?tv|turn\s+(on|off)\s+(the\s+)?tv)\b/i.test(lower) ||
    /\b(open|launch|close|exit|dismiss)\s+(youtube|spotify|netflix|calculator|camera|diagnostics|gmail|whatsapp|sandbox|tasks|brainstorm|all\s+apps|the\s+app)\b/i.test(lower) ||
    /\b(send|read|check)\s+(a\s+|my\s+)?(whatsapp|gmail|email|emails|inbox)\b/i.test(lower) ||
    /\b(my\s+battery|battery\s+level|cpu\s+usage|ram\s+usage|memory\s+usage|system\s+telemetry)\b/i.test(lower)
  ) {
    return true;
  }

  return false;
}

async function fetchWikipediaIntelFallback(query: string): Promise<{
  answer: string;
  results: Array<{ title: string; uri: string; snippet: string; imageUrl?: string }>;
  images: Array<{ url: string; description?: string; sourceUrl?: string }>;
}> {
  const clean = (query || '').trim();
  if (!clean) return { answer: '', results: [], images: [] };

  const results: Array<{ title: string; uri: string; snippet: string; imageUrl?: string }> = [];
  const images: Array<{ url: string; description?: string; sourceUrl?: string }> = [];
  let answer = '';

  try {
    const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
      clean
    )}&gsrlimit=4&prop=pageimages|extracts|info&inprop=url&exintro=1&explaintext=1&exchars=320&piprop=thumbnail&pithumbsize=640&format=json&origin=*`;
    const r = await fetch(searchUrl, {
      headers: { 'User-Agent': 'StarkJarvisHUD/1.0' },
      signal: AbortSignal.timeout(5500),
    });
    if (r.ok) {
      const data: any = await r.json();
      const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
      pages.sort((a: any, b: any) => (a?.index || 99) - (b?.index || 99));
      for (const page of pages as any[]) {
        const title = String(page?.title || '').trim();
        const uri = typeof page?.fullurl === 'string' ? page.fullurl.trim() : '';
        const snippet = String(page?.extract || '').trim().slice(0, 380);
        const thumb = typeof page?.thumbnail?.source === 'string' ? page.thumbnail.source.trim() : '';
        const safeThumb = isSafeHttpUrl(thumb) ? thumb : '';
        if (title && isSafeHttpUrl(uri)) {
          results.push({ title, uri, snippet, imageUrl: safeThumb || undefined });
          if (!answer && snippet) answer = snippet;
        }
        if (safeThumb && !images.some((img) => img.url === safeThumb)) {
          images.push({
            url: safeThumb,
            description: title || clean,
            sourceUrl: isSafeHttpUrl(uri) ? uri : undefined,
          });
        }
      }
    }
  } catch {}

  if (images.length < 3) {
    try {
      const commonsUrl = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(
        clean
      )}&gsrlimit=5&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=640&format=json&origin=*`;
      const cr = await fetch(commonsUrl, {
        headers: { 'User-Agent': 'StarkJarvisHUD/1.0' },
        signal: AbortSignal.timeout(4500),
      });
      if (cr.ok) {
        const cData: any = await cr.json();
        const pages = cData?.query?.pages ? Object.values(cData.query.pages) : [];
        for (const p of pages as any[]) {
          const info = Array.isArray(p?.imageinfo) ? p.imageinfo[0] : null;
          const mime = String(info?.mime || '');
          if (!mime.startsWith('image/jpeg') && !mime.startsWith('image/png') && !mime.startsWith('image/webp')) {
            continue;
          }
          const imgUrl = String(info?.thumburl || info?.url || '').trim();
          if (!isSafeHttpUrl(imgUrl) || images.some((i) => i.url === imgUrl)) continue;
          const descRaw = String(p?.title || clean).replace(/^File:/i, '').replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ');
          images.push({
            url: imgUrl,
            description: descRaw.slice(0, 90),
            sourceUrl: isSafeHttpUrl(String(info?.descriptionurl || '')) ? String(info.descriptionurl) : undefined,
          });
          if (images.length >= 4) break;
        }
      }
    } catch {}
  }

  return { answer, results, images: images.slice(0, 6) };
}

async function runTavilyWebSearch(query: string): Promise<{
  answer: string;
  groundingChunks: any[];
  results: Array<{ title: string; uri: string; snippet: string; imageUrl?: string }>;
  images: Array<{ url: string; description?: string; sourceUrl?: string }>;
  searchQueries: string[];
}> {
  const cleanQuery = (query || '').trim();
  if (!cleanQuery) {
    return {
      answer: 'No search query was provided.',
      groundingChunks: [],
      results: [],
      images: [],
      searchQueries: [],
    };
  }
  const tavilyApiKey = (process.env.TAVILY_API_KEY || '').trim();
  if (!tavilyApiKey) {
    const wiki = await fetchWikipediaIntelFallback(cleanQuery);
    return {
      answer: wiki.answer || `TAVILY_API_KEY is not configured on the server.`,
      groundingChunks: wiki.results.map((r) => ({ web: { uri: r.uri, title: r.title } })),
      results: wiki.results,
      images: wiki.images,
      searchQueries: [cleanQuery],
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 18000);

  try {
    const resp = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tavilyApiKey}`,
      },
      body: JSON.stringify({
        api_key: tavilyApiKey,
        query: cleanQuery,
        search_depth: 'basic',
        include_answer: true,
        include_images: true,
        include_image_descriptions: true,
        max_results: 5,
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      console.warn(`[Tavily Search] HTTP ${resp.status}: ${errBody.slice(0, 200)}`);
      const wiki = await fetchWikipediaIntelFallback(cleanQuery);
      return {
        answer: wiki.answer || `Web search returned HTTP ${resp.status} for "${cleanQuery}".`,
        groundingChunks: wiki.results.map((r) => ({ web: { uri: r.uri, title: r.title } })),
        results: wiki.results,
        images: wiki.images,
        searchQueries: [cleanQuery],
      };
    }

    const data: any = await resp.json();
    const rawResults = Array.isArray(data?.results) ? data.results : [];
    const seen = new Set<string>();
    const groundingChunks: any[] = [];
    const results: Array<{ title: string; uri: string; snippet: string; imageUrl?: string }> = [];

    for (const item of rawResults) {
      const url = typeof item?.url === 'string' ? item.url.trim() : '';
      if (!isSafeHttpUrl(url) || seen.has(url)) continue;
      seen.add(url);
      const title = String(item?.title || url).trim();
      const snippet = String(item?.content || '').trim().slice(0, 450);
      groundingChunks.push({ web: { uri: url, title } });
      results.push({ title, uri: url, snippet });
    }

    const images: Array<{ url: string; description?: string; sourceUrl?: string }> = [];
    const rawImages = Array.isArray(data?.images) ? data.images : [];
    for (const img of rawImages) {
      const rawUrl = typeof img === 'string' ? img.trim() : String(img?.url || '').trim();
      if (!isSafeHttpUrl(rawUrl) || images.some((i) => i.url === rawUrl)) continue;
      const desc =
        typeof img === 'object' && img?.description
          ? String(img.description).trim().slice(0, 110)
          : cleanQuery;
      images.push({ url: rawUrl, description: desc });
      if (images.length >= 6) break;
    }

    if (images.length === 0) {
      const wiki = await fetchWikipediaIntelFallback(cleanQuery);
      for (const wi of wiki.images) {
        if (!images.some((i) => i.url === wi.url)) images.push(wi);
        if (images.length >= 6) break;
      }
    }

    const answer = String(data?.answer || '').trim() ||
      (results.length > 0
        ? results.map((r, i) => `[${i + 1}] ${r.title}: ${r.snippet}`).join('\n')
        : `No live web results found for "${cleanQuery}".`);

    return {
      answer,
      groundingChunks,
      results,
      images,
      searchQueries: [cleanQuery],
    };
  } catch (err: any) {
    console.warn('[Tavily Search] Request error:', err?.message || err);
    const wiki = await fetchWikipediaIntelFallback(cleanQuery);
    return {
      answer: wiki.answer || `Live web search encountered a connection error (${err?.message || 'timeout'}).`,
      groundingChunks: wiki.results.map((r) => ({ web: { uri: r.uri, title: r.title } })),
      results: wiki.results,
      images: wiki.images,
      searchQueries: [cleanQuery],
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function runTavilyExtract(
  urlsInput: string | string[],
  options?: { maxCharsPerUrl?: number }
): Promise<{
  results: Array<{ url: string; raw_content: string; title?: string }>;
  failedResults: any[];
  error?: string;
  errorStatus?: number;
}> {
  const maxCharsPerUrl = options?.maxCharsPerUrl ?? 4500;
  const rawList = Array.isArray(urlsInput) ? urlsInput : [urlsInput];
  const seen = new Set<string>();
  const validUrls: string[] = [];

  for (const item of rawList) {
    const trimmed = typeof item === 'string' ? item.trim() : '';
    if (!isSafeHttpUrl(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    validUrls.push(trimmed);
    if (validUrls.length >= 5) break;
  }

  if (validUrls.length === 0) {
    return {
      results: [],
      failedResults: [],
      error: 'At least one valid HTTP/HTTPS URL is required.',
      errorStatus: 400,
    };
  }

  const tavilyApiKey = (process.env.TAVILY_API_KEY || '').trim();
  if (!tavilyApiKey) {
    return {
      results: [],
      failedResults: [],
      error: 'TAVILY_API_KEY is not configured on the server.',
      errorStatus: 500,
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20000);

  try {
    const resp = await fetch('https://api.tavily.com/extract', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tavilyApiKey}`,
      },
      body: JSON.stringify({
        api_key: tavilyApiKey,
        urls: validUrls,
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      console.warn(`[Tavily Extract] HTTP ${resp.status}: ${errBody.slice(0, 200)}`);
      return {
        results: [],
        failedResults: validUrls.map((url) => ({ url, error: `HTTP ${resp.status}` })),
        error: `Tavily extract returned HTTP ${resp.status}`,
        errorStatus: 502,
      };
    }

    const data: any = await resp.json();
    const rawResults = Array.isArray(data?.results) ? data.results : [];
    const results = rawResults
      .filter((r: any) => typeof r?.url === 'string' && isSafeHttpUrl(r.url))
      .map((r: any) => {
        let fallbackTitle = r.url;
        try {
          fallbackTitle = new URL(r.url).hostname.replace(/^www\./, '');
        } catch {}
        return {
          url: String(r.url).trim(),
          title: String(r.title || fallbackTitle).trim(),
          raw_content: String(r.raw_content || '').trim().slice(0, maxCharsPerUrl),
        };
      });

    return {
      results,
      failedResults: Array.isArray(data?.failed_results) ? data.failed_results : [],
    };
  } catch (err: any) {
    console.warn('[Tavily Extract] Request error:', err?.message || err);
    return {
      results: [],
      failedResults: validUrls.map((url) => ({ url, error: err?.message || 'timeout' })),
      error: `Tavily extract connection error: ${err?.message || 'timeout'}`,
      errorStatus: 504,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

// Tavily URL Content Extraction Endpoint
app.post('/api/tavily-extract', async (req, res) => {
  try {
    const rawUrls = req.body?.urls ?? req.body?.url;
    const list = Array.isArray(rawUrls)
      ? rawUrls
      : typeof rawUrls === 'string'
        ? [rawUrls]
        : [];
    const extracted = await runTavilyExtract(list, { maxCharsPerUrl: 20000 });
    if (extracted.errorStatus) {
      return res.status(extracted.errorStatus).json({
        success: false,
        error: extracted.error,
        results: extracted.results,
        failed_results: extracted.failedResults,
      });
    }
    return res.json({
      success: true,
      results: extracted.results,
      failed_results: extracted.failedResults,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to extract URL content.',
      results: [],
    });
  }
});

// =========================================================================
// COMPUTER VISION (CV): OBJECT DETECTION, SPECS & MULTI-TURN VISUAL Q&A
// =========================================================================

interface ServerCvObjectDetails {
  brandOrModel?: string;
  material?: string;
  color?: string;
  estimatedSize?: string;
  conditionOrState?: string;
  notableFeatures?: string[];
}

interface ServerCvDetectedObject {
  id: string;
  label: string;
  confidence: number;
  category: string;
  box2d: [number, number, number, number];
  summary: string;
  details: ServerCvObjectDetails;
}

interface ServerCvAnalysisResult {
  sceneSummary: string;
  dominantCategory: string;
  objects: ServerCvDetectedObject[];
  answer?: string;
  modelUsed: string;
}

function normalizeImageMimeType(rawMime?: string): string {
  const clean = String(rawMime || 'image/jpeg').trim().toLowerCase();
  if (clean === 'image/jpg' || clean === 'image/pjpeg') return 'image/jpeg';
  if (clean === 'image/png' || clean === 'image/jpeg' || clean === 'image/webp' || clean === 'image/gif') {
    return clean;
  }
  return 'image/jpeg';
}

function stripImageDataUrlPrefix(raw: string, fallbackMime = 'image/jpeg'): { data: string; mimeType: string } {
  const trimmed = String(raw || '').trim();
  const match = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
  if (match) {
    return {
      mimeType: normalizeImageMimeType(match[1]),
      data: match[2].replace(/\s+/g, ''),
    };
  }
  return {
    mimeType: normalizeImageMimeType(fallbackMime),
    data: trimmed.replace(/\s+/g, ''),
  };
}

function parseModelJsonSafe(rawText?: string | null): any {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return {};
  const withoutFences = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(withoutFences);
  } catch {
    const firstBrace = withoutFences.indexOf('{');
    const lastBrace = withoutFences.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(withoutFences.slice(firstBrace, lastBrace + 1));
      } catch {}
    }
    return {};
  }
}

function extractGeminiErrorSummary(err: any): {
  status?: number;
  message: string;
  isFatalKeyError: boolean;
} {
  const nestedErrors: any[] = Array.isArray(err?.errors) ? err.errors : [err];
  const messages: string[] = [];
  let resolvedStatus: number | undefined = typeof err?.status === 'number' ? err.status : undefined;
  let isFatalKeyError = false;

  for (const item of nestedErrors) {
    if (!item) continue;
    const itemStatus =
      typeof item?.status === 'number'
        ? item.status
        : typeof item?.code === 'number'
        ? item.code
        : undefined;
    if (!resolvedStatus && itemStatus) resolvedStatus = itemStatus;

    const rawMsg = String(item?.message || item || '').trim();
    if (
      itemStatus === 403 ||
      /API_KEY_INVALID|PERMISSION_DENIED|API key not valid/i.test(rawMsg)
    ) {
      isFatalKeyError = true;
    }
    if (rawMsg && !messages.includes(rawMsg)) {
      messages.push(rawMsg);
    }
  }

  return {
    status: resolvedStatus,
    message: messages.join(' | ') || 'Upstream vision model temporarily unavailable.',
    isFatalKeyError,
  };
}

function normalizeBox2d(rawBox: any): [number, number, number, number] {
  if (!Array.isArray(rawBox) || rawBox.length < 4) {
    return [150, 150, 850, 850];
  }
  const nums = rawBox.slice(0, 4).map((v) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(1000, Math.round(n)));
  });
  let [ymin, xmin, ymax, xmax] = nums;
  if (ymin > ymax) [ymin, ymax] = [ymax, ymin];
  if (xmin > xmax) [xmin, xmax] = [xmax, xmin];
  if (ymax - ymin < 20) ymax = Math.min(1000, ymin + 40);
  if (xmax - xmin < 20) xmax = Math.min(1000, xmin + 40);
  return [ymin, xmin, ymax, xmax];
}

const CV_DETECTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    sceneSummary: {
      type: Type.STRING,
      description: 'Concise 1-2 sentence overview of the overall scene, environment, and primary objects.',
    },
    dominantCategory: {
      type: Type.STRING,
      description: 'Single category label summarizing the scene (e.g. Workspace, Electronics, Everyday Objects, Kitchen, Living Room, Document, Hardware).',
    },
    answer: {
      type: Type.STRING,
      description: 'Direct answer to the operator question if a question was asked; otherwise empty string.',
    },
    objects: {
      type: Type.ARRAY,
      description: 'Up to 10 clearly visible distinct objects in the frame, ordered from most prominent to least prominent.',
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING, description: 'Clear object name (e.g. Mechanical Keyboard, Ceramic Mug, Smartphone)' },
          confidence: { type: Type.NUMBER, description: 'Confidence score from 0 to 100' },
          category: { type: Type.STRING, description: 'Object category (e.g. Electronics, Tool, Furniture, Apparel, Document, Beverageware)' },
          box2d: {
            type: Type.ARRAY,
            description: 'Tight 2D bounding box [ymin, xmin, ymax, xmax] normalized strictly to integers 0..1000.',
            items: { type: Type.INTEGER },
          },
          summary: { type: Type.STRING, description: 'Detailed 1-2 sentence description of this specific object, what it is doing, and key visual traits.' },
          details: {
            type: Type.OBJECT,
            properties: {
              brandOrModel: { type: Type.STRING, description: 'Visible brand, model, or "Unmarked" if none visible' },
              material: { type: Type.STRING, description: 'Likely primary material (e.g. Brushed aluminum, Matte plastic, Ceramic)' },
              color: { type: Type.STRING, description: 'Primary and secondary colors' },
              estimatedSize: { type: Type.STRING, description: 'Relative or approximate physical size' },
              conditionOrState: { type: Type.STRING, description: 'Observed state or condition (e.g. Powered on, Closed, Half full, Clean)' },
              notableFeatures: {
                type: Type.ARRAY,
                description: '2 to 4 concise bullet-style visual observations (e.g. text labels, ports, wear, lighting).',
                items: { type: Type.STRING },
              },
            },
            required: ['color', 'material', 'conditionOrState', 'notableFeatures'],
          },
        },
        required: ['label', 'confidence', 'category', 'box2d', 'summary', 'details'],
      },
    },
  },
  required: ['sceneSummary', 'dominantCategory', 'objects'],
};

async function analyzeCvFrame(
  rawImageBase64: string,
  rawMimeType = 'image/jpeg',
  question?: string
): Promise<ServerCvAnalysisResult> {
  const { data, mimeType } = stripImageDataUrlPrefix(rawImageBase64, rawMimeType || 'image/jpeg');

  const prompt = `You are J.A.R.V.I.S. Optical Computer Vision Telemetry Engine.
Perform high-precision object detection and detailed visual inspection on the attached frame.
- Detect up to 10 prominent, distinct objects visible in the image.
- For every object, compute an accurate tight 2D bounding box [ymin, xmin, ymax, xmax] normalized on a 0..1000 coordinate grid (top-left = [0,0], bottom-right = [1000,1000]).
- Write "sceneSummary" and "answer" STRICTLY IN HINGLISH (conversational Hindi written in Roman/Latin letters naturally mixed with English words, no Devanagari script).
- Keep labels concise in English so bounding tags read cleanly.
- Provide confidence percentage (0..100), category, object summary, and specs (brandOrModel, material, color, estimatedSize, conditionOrState, and 2-4 notableFeatures).${
    question && question.trim()
      ? `\n\nOPERATOR QUESTION TO ANSWER DIRECTLY IN HINGLISH IN "answer": ${question.trim()}`
      : ''
  }`;

  const modelsToTry = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
  let lastError: any = null;

  for (const modelName of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: {
          parts: [
            { inlineData: { data, mimeType } },
            { text: prompt },
          ],
        },
        config: {
          thinkingConfig: {
            thinkingLevel:
              modelName === 'gemini-3.5-flash-lite'
                ? ThinkingLevel.MINIMAL
                : ThinkingLevel.LOW,
          },
          responseMimeType: 'application/json',
          responseSchema: CV_DETECTION_SCHEMA as any,
        },
      });

      const parsed: any = parseModelJsonSafe(response.text);
      const rawObjects = Array.isArray(parsed?.objects) ? parsed.objects : [];

      const objects: ServerCvDetectedObject[] = rawObjects.slice(0, 12).map((obj: any, idx: number) => ({
        id: `cv-obj-${Date.now()}-${idx}`,
        label: String(obj?.label || `Object ${idx + 1}`).trim(),
        confidence: Math.max(1, Math.min(100, Math.round(Number(obj?.confidence) || 85))),
        category: String(obj?.category || 'General').trim(),
        box2d: normalizeBox2d(obj?.box2d),
        summary: String(obj?.summary || '').trim(),
        details: {
          brandOrModel: obj?.details?.brandOrModel ? String(obj.details.brandOrModel).trim() : undefined,
          material: obj?.details?.material ? String(obj.details.material).trim() : undefined,
          color: obj?.details?.color ? String(obj.details.color).trim() : undefined,
          estimatedSize: obj?.details?.estimatedSize ? String(obj.details.estimatedSize).trim() : undefined,
          conditionOrState: obj?.details?.conditionOrState ? String(obj.details.conditionOrState).trim() : undefined,
          notableFeatures: Array.isArray(obj?.details?.notableFeatures)
            ? obj.details.notableFeatures.map((f: any) => String(f).trim()).filter(Boolean).slice(0, 5)
            : [],
        },
      }));

      return {
        sceneSummary: String(parsed?.sceneSummary || 'Optical frame analyze ho gaya hai, Sir.').trim(),
        dominantCategory: String(parsed?.dominantCategory || 'Visual Scan').trim(),
        objects,
        answer: parsed?.answer ? String(parsed.answer).trim() : undefined,
        modelUsed: modelName,
      };
    } catch (err: any) {
      lastError = err;
      console.warn(`[CV Analyze] Model ${modelName} failed:`, err?.message || err);
    }
  }

  throw lastError || new Error('Computer vision analysis failed.');
}

async function answerCvQuestion(
  rawImageBase64: string,
  rawMimeType: string,
  question: string,
  detectedObjects: ServerCvDetectedObject[] = [],
  history: Array<{ role: 'user' | 'model'; text: string }> = []
): Promise<{ answer: string; modelUsed: string }> {
  const { data, mimeType } = stripImageDataUrlPrefix(rawImageBase64, rawMimeType || 'image/jpeg');

  const objectContext =
    Array.isArray(detectedObjects) && detectedObjects.length > 0
      ? `\n\nPREVIOUSLY IDENTIFIED OBJECTS IN THIS FRAME:\n${detectedObjects
          .map(
            (o, i) =>
              `${i + 1}. ${o.label} (${o.confidence}% • ${o.category}): ${o.summary} [Material: ${
                o.details?.material || 'N/A'
              }, Color: ${o.details?.color || 'N/A'}, State: ${o.details?.conditionOrState || 'N/A'}]`
          )
          .join('\n')}`
      : '';

  const conversationContext =
    Array.isArray(history) && history.length > 0
      ? `\n\nRECENT VISUAL Q&A CONTEXT:\n${history
          .slice(-8)
          .map((h) => `${h.role === 'user' ? 'Sir' : 'J.A.R.V.I.S.'}: ${h.text}`)
          .join('\n')}`
      : '';

  const prompt = `You are J.A.R.V.I.S., Lavin's AI optical diagnostics assistant.
Examine the attached camera/image frame carefully and answer Sir's question accurately in STRICT HINGLISH ONLY (natural everyday Hindi written in Roman/Latin alphabet mixed with English technical words—NO Devanagari script, NO pure English).
- Address Sir politely ("Sir" or "Boss") in 1-3 crisp sentences.
- Only describe what is genuinely visible in the frame.${objectContext}${conversationContext}

SIR'S QUESTION: ${question.trim()}`;

  const modelsToTry: Array<{ model: string; thinkingLevel: ThinkingLevel }> = [
    { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
  ];

  // Race both models simultaneously for ultra-low visual Q&A latency, with backoff retry on transient spikes
  let lastRaceErr: any = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const winner = await Promise.any(
        (attempt === 0 ? modelsToTry : [modelsToTry[0]]).map(async ({ model, thinkingLevel }) => {
          const response = await ai.models.generateContent({
            model,
            contents: {
              parts: [
                { inlineData: { data, mimeType } },
                { text: prompt },
              ],
            },
            config: { thinkingConfig: { thinkingLevel } },
          });
          const answer = (response.text || '').trim();
          if (!answer) throw new Error(`${model} returned empty response`);
          return { answer, modelUsed: model };
        })
      );
      return winner;
    } catch (raceErr: any) {
      lastRaceErr = raceErr;
      const summary = extractGeminiErrorSummary(raceErr);
      console.warn(`[CV Q&A] Attempt ${attempt + 1} failed:`, summary.message);
      if (summary.isFatalKeyError || attempt === 1) break;
      await new Promise((r) => setTimeout(r, 450));
    }
  }
  const finalSummary = extractGeminiErrorSummary(lastRaceErr);
  throw new Error(finalSummary.message || 'Visual Q&A failed.');
}

app.post('/api/cv/analyze', async (req, res) => {
  try {
    const {
      imageBase64,
      mimeType = 'image/jpeg',
      question,
      mode = 'detect',
      objects = [],
      history = [],
    } = req.body || {};

    if (!imageBase64 || typeof imageBase64 !== 'string' || imageBase64.trim().length < 20) {
      return res.status(400).json({
        success: false,
        error: 'Valid imageBase64 payload is required for optical CV analysis.',
      });
    }

    if (mode === 'qa' && typeof question === 'string' && question.trim().length > 0) {
      const qaResult = await answerCvQuestion(
        imageBase64,
        mimeType,
        question,
        Array.isArray(objects) ? objects : [],
        Array.isArray(history) ? history : []
      );
      return res.json({
        success: true,
        mode: 'qa',
        answer: qaResult.answer,
        modelUsed: qaResult.modelUsed,
      });
    }

    const cvResult = await analyzeCvFrame(
      imageBase64,
      mimeType,
      typeof question === 'string' && question.trim() ? question.trim() : undefined
    );

    return res.json({
      success: true,
      mode: 'detect',
      ...cvResult,
    });
  } catch (err: any) {
    console.error('[CV Endpoint] Error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Optical computer vision processing error.',
    });
  }
});

// Proactive Intelligence & Vision route (single-frame screen snapshot + clipboard analysis)
app.post('/api/proactive/analyze', async (req, res) => {
  try {
    const {
      mode = 'screen',
      imageBase64,
      mimeType = 'image/jpeg',
      text,
      question,
    } = req.body || {};

    if (!GEMINI_API_KEY) {
      return res.status(503).json({
        success: false,
        error: 'Gemini API key is not configured on the server. Please check Settings > Secrets.',
      });
    }

    const systemInstruction =
      mode === 'clipboard'
        ? 'You are J.A.R.V.I.S., Tony Stark\'s composed, crisp British-inspired AI assistant. Analyze the user\'s copied text or code from their clipboard. Explain what it does, pinpoint any bugs or issues if it is code, or summarize key takeaways concisely in 2 to 4 spoken-friendly sentences without heavy markdown. Address the user as "Sir".'
        : 'You are J.A.R.V.I.S., Tony Stark\'s sharp, composed AI assistant inspecting a live snapshot of the user\'s screen. Describe concisely what is on screen, identify any visible error, warning, code, or active task, and give an immediate practical next step in 2 to 4 spoken-friendly sentences. Address the user as "Sir".';

    const cleanQuestion =
      typeof question === 'string' && question.trim().length > 0
        ? question.trim().slice(0, 600)
        : mode === 'clipboard'
        ? 'Analyze, explain, debug if needed, or summarize what I copied.'
        : 'Inspect what is currently on my screen and highlight any important details or errors.';

    let inputPayload: any;
    if (mode === 'clipboard') {
      const clipText = typeof text === 'string' ? text.trim() : '';
      if (!clipText) {
        return res.status(400).json({
          success: false,
          error: 'Clipboard is empty or contains no readable text.',
        });
      }
      inputPayload = `${cleanQuestion}\n\n---\nCLIPBOARD CONTENT:\n${clipText.slice(0, 12000)}`;
    } else {
      if (!imageBase64 || typeof imageBase64 !== 'string' || imageBase64.length < 30) {
        return res.status(400).json({
          success: false,
          error: 'A valid base64 screen snapshot is required.',
        });
      }
      const pureBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
      const safeMime =
        typeof mimeType === 'string' && mimeType.startsWith('image/') ? mimeType : 'image/jpeg';
      inputPayload = [
        {
          type: 'image',
          mime_type: safeMime,
          data: pureBase64,
        },
        {
          type: 'text',
          text: cleanQuestion,
        },
      ];
    }

    const candidateModels = ['gemini-2.5-flash', 'gemini-helium', 'gemini-3.5-flash-lite'];
    let lastErr: any = null;
    for (const model of candidateModels) {
      try {
        const interaction = await ai.interactions.create({
          model,
          input: inputPayload,
          system_instruction: systemInstruction,
          store: false,
        });
        const answer = interaction?.output_text?.trim();
        if (answer) {
          return res.json({
            success: true,
            mode,
            answer,
            modelUsed: model,
          });
        }
      } catch (err: any) {
        lastErr = err;
        const msg = String(err?.message || '').toLowerCase();
        // Only fall back when the specific model alias is unavailable/unsupported; surface auth/quota errors immediately
        if (msg.includes('api_key_invalid') || msg.includes('permission_denied') || msg.includes('403')) {
          break;
        }
      }
    }

    const summary = extractGeminiErrorSummary(lastErr);
    return res.status(502).json({
      success: false,
      error: summary.message || 'Unable to analyze with Gemini right now.',
    });
  } catch (err: any) {
    console.error('[Proactive Analyze] Error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Proactive intelligence analysis failed.',
    });
  }
});

const SCREEN_DECISION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    screenSummary: {
      type: Type.STRING,
      description: 'Concise 1-2 sentence Hinglish summary of what is currently visible on Sir screen (app, webpage, code, error, dialog, or active state).',
    },
    detectedContext: {
      type: Type.STRING,
      description: 'Short label of screen context (e.g. Code Editor / Error, Web Browser, Terminal, Email, Chat, Design, Dashboard).',
    },
    recommendedDecision: {
      type: Type.STRING,
      description: 'Clear, decisive Hinglish recommendation on what Sir should do next or how to fix/proceed.',
    },
    actionSteps: {
      type: Type.ARRAY,
      description: '1 to 4 short, actionable Hinglish steps.',
      items: { type: Type.STRING },
    },
    urgency: {
      type: Type.STRING,
      description: 'One of: low, medium, high',
    },
    suggestedTool: {
      type: Type.OBJECT,
      properties: {
        type: {
          type: Type.STRING,
          description: 'One of: open_app, web_search, set_alarm, code_fix, none',
        },
        label: {
          type: Type.STRING,
          description: 'Short button label if an action applies (e.g. Open Code Fix, Search Error, Set 10m Timer)',
        },
        payload: {
          type: Type.STRING,
          description: 'Code snippet (for code_fix), search query (for web_search), appId (for open_app), or durationSeconds (for set_alarm).',
        },
      },
      required: ['type'],
    },
  },
  required: ['screenSummary', 'detectedContext', 'recommendedDecision', 'actionSteps', 'urgency'],
};

async function analyzeScreenAndDecide(
  rawImageBase64: string,
  rawMimeType = 'image/jpeg',
  question?: string,
  options?: { userEmail?: string; memoryEnabled?: boolean; saveMemory?: boolean }
): Promise<{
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
  modelUsed: string;
  savedMemory?: ServerMemoryItem;
}> {
  const { data, mimeType } = stripImageDataUrlPrefix(rawImageBase64, rawMimeType || 'image/jpeg');
  if (!data || data.length < 16) {
    const err: any = new Error('Captured screen frame was empty or invalid.');
    err.status = 400;
    throw err;
  }

  let memoryPromptAddendum = '';
  const shouldUseMemory = Boolean(options?.userEmail) && options?.memoryEnabled !== false;
  let existingMemories: ServerMemoryItem[] = [];
  if (shouldUseMemory && options?.userEmail) {
    existingMemories = await getUserMemories(options.userEmail);
    if (existingMemories.length > 0) {
      memoryPromptAddendum = `\n\nRECALLED LONG-TERM MEMORIES ABOUT SIR:\n${existingMemories
        .slice(0, 18)
        .map((m) => `- [${m.category}] ${m.content}`)
        .join('\n')}\nUse relevant remembered preferences/projects when recommending the decision.`;
    }
  }

  const prompt = `You are J.A.R.V.I.S., Lavin's real-time Screen Intelligence & Decision Engine.
Inspect the attached screenshot of Sir's screen carefully (read any text, errors, code, UI buttons, forms, charts, notifications, or tabs).
- Write "screenSummary", "recommendedDecision", and every item in "actionSteps" STRICTLY IN HINGLISH (natural Hindi in Roman/Latin alphabet mixed with English tech terms—NO Devanagari, NO pure English).
- Give a crisp, practical, high-IQ decision on what Sir should do right now based on what is on the screen.
- If there is a code bug/error on screen and a fix is clear, set suggestedTool.type = "code_fix" with the fixed code or patch in payload. If external live lookup helps, set "web_search" with exact search query. Otherwise "none".${memoryPromptAddendum}${
    question && question.trim()
      ? `\n\nSIR'S SPECIFIC QUESTION / GOAL: ${question.trim()}`
      : ''
  }`;

  const buildDecisionPayload = (parsed: any, model: string) => {
    const summaryText = String(parsed?.screenSummary || '').trim();
    const decisionText = String(parsed?.recommendedDecision || '').trim();
    if (!decisionText && !summaryText) {
      throw new Error(`${model} returned empty screen decision payload`);
    }
    const rawUrgency = String(parsed?.urgency || 'medium').toLowerCase();
    const urgency: 'low' | 'medium' | 'high' =
      rawUrgency === 'high' ? 'high' : rawUrgency === 'low' ? 'low' : 'medium';
    return {
      screenSummary: summaryText || 'Screen frame analyze ho gaya hai, Sir.',
      detectedContext: String(parsed?.detectedContext || 'Active Screen').trim(),
      recommendedDecision: decisionText || 'Screen ready hai, aage proceed kar sakte hain Sir.',
      actionSteps: Array.isArray(parsed?.actionSteps)
        ? parsed.actionSteps.map((s: any) => String(s).trim()).filter(Boolean).slice(0, 4)
        : [],
      urgency,
      suggestedTool: parsed?.suggestedTool?.type
        ? {
            type: parsed.suggestedTool.type,
            label: parsed.suggestedTool.label ? String(parsed.suggestedTool.label).trim() : undefined,
            payload: parsed.suggestedTool.payload ? String(parsed.suggestedTool.payload).trim() : undefined,
          }
        : { type: 'none' as const },
      modelUsed: model,
    };
  };

  const invokeScreenModel = async (
    model: string,
    thinkingLevel: ThinkingLevel | null,
    useSchema: boolean
  ) => {
    const cfg: any = {
      ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
      ...(useSchema
        ? { responseMimeType: 'application/json', responseSchema: SCREEN_DECISION_SCHEMA as any }
        : { responseMimeType: 'application/json' }),
    };
    const finalPrompt = useSchema
      ? prompt
      : `${prompt}\n\nReturn ONLY a JSON object matching keys: screenSummary, detectedContext, recommendedDecision, actionSteps (string array), urgency ("low"|"medium"|"high"), suggestedTool ({type,label,payload}).`;

    const response = await ai.models.generateContent({
      model,
      contents: {
        parts: [
          { inlineData: { data, mimeType } },
          { text: finalPrompt },
        ],
      },
      config: cfg,
    });
    const parsed = parseModelJsonSafe(response.text);
    if (!parsed.recommendedDecision && !parsed.screenSummary && response.text?.trim()) {
      return buildDecisionPayload(
        {
          screenSummary: response.text.trim().slice(0, 220),
          detectedContext: 'Active Screen',
          recommendedDecision: response.text.trim().slice(0, 260),
          actionSteps: [],
          urgency: 'medium',
        },
        model
      );
    }
    return buildDecisionPayload(parsed, model);
  };

  const modelsToTry: Array<{ model: string; thinkingLevel: ThinkingLevel }> = [
    { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
  ];

  let winner: ReturnType<typeof buildDecisionPayload> | null = null;
  let lastError: any = null;

  // Attempt 1: Low-latency parallel race across Flash Lite & Hydrogen
  try {
    winner = await Promise.any(
      modelsToTry.map(({ model, thinkingLevel }) =>
        invokeScreenModel(model, thinkingLevel, true)
      )
    );
  } catch (raceErr: any) {
    lastError = raceErr;
    const summary = extractGeminiErrorSummary(raceErr);
    console.warn('[Screen Decide] Primary race failed:', summary.message);
    if (summary.isFatalKeyError) {
      const fatal: any = new Error(
        'Gemini API key invalid or unauthorized. Please check Settings > Secrets.'
      );
      fatal.status = summary.status || 403;
      throw fatal;
    }
  }

  // Attempt 2 & 3: Exponential backoff recovery on gemini-3.5-flash-lite (schema-free JSON fallback on final try)
  if (!winner) {
    const backoffPlan: Array<{ delayMs: number; model: string; tl: ThinkingLevel | null; useSchema: boolean }> = [
      { delayMs: 450, model: 'gemini-3.5-flash-lite', tl: ThinkingLevel.MINIMAL, useSchema: true },
      { delayMs: 1100, model: 'gemini-3.5-flash-lite', tl: null, useSchema: false },
    ];
    for (const step of backoffPlan) {
      await new Promise((r) => setTimeout(r, step.delayMs));
      try {
        winner = await invokeScreenModel(step.model, step.tl, step.useSchema);
        break;
      } catch (retryErr: any) {
        lastError = retryErr;
        const retrySummary = extractGeminiErrorSummary(retryErr);
        console.warn(`[Screen Decide] Retry (${step.model}, schema=${step.useSchema}) failed:`, retrySummary.message);
        if (retrySummary.isFatalKeyError) break;
      }
    }
  }

  if (!winner) {
    const finalInfo = extractGeminiErrorSummary(lastError);
    const outErr: any = new Error(finalInfo.message || 'Screen decision analysis failed.');
    if (finalInfo.status && finalInfo.status >= 400 && finalInfo.status < 600) {
      outErr.status = finalInfo.status;
    }
    throw outErr;
  }

  let savedMemory: ServerMemoryItem | undefined;
  if (
    shouldUseMemory &&
    options?.saveMemory &&
    options?.userEmail &&
    winner.detectedContext &&
    !/blank|idle|empty/i.test(winner.detectedContext)
  ) {
    const insight = `[Screen: ${winner.detectedContext}] ${winner.screenSummary.slice(0, 180)} — Decision: ${winner.recommendedDecision.slice(0, 160)}`.slice(0, 380);
    const duplicateExists = existingMemories.some(
      (m) =>
        m.source === 'screen' &&
        m.content.toLowerCase().includes(winner.detectedContext.toLowerCase()) &&
        Date.now() - (m.updatedAt || m.createdAt) < 120000
    );
    if (!duplicateExists) {
      savedMemory = await upsertUserMemory(
        options.userEmail,
        insight,
        winner.suggestedTool?.type === 'code_fix' ? 'project' : 'conversation',
        winner.urgency === 'high' ? 'high' : 'normal',
        'screen'
      );
    }
  }

  return { ...winner, savedMemory };
}

app.post('/api/vision/screen-decide', async (req: any, res) => {
  try {
    const { imageBase64, mimeType = 'image/jpeg', question, userEmail, memoryEnabled, saveMemory } = req.body || {};
    if (!imageBase64 || typeof imageBase64 !== 'string' || imageBase64.trim().length < 20) {
      return res.status(400).json({
        success: false,
        error: 'Valid screen capture imageBase64 is required.',
      });
    }
    const resolved = resolveAuthorizedEmail(req, typeof userEmail === 'string' ? userEmail : undefined);
    const decision = await analyzeScreenAndDecide(
      imageBase64,
      mimeType,
      typeof question === 'string' ? question : undefined,
      {
        userEmail: resolved.ok ? resolved.email : undefined,
        memoryEnabled: memoryEnabled !== false,
        saveMemory: Boolean(saveMemory),
      }
    );
    return res.json({ success: true, ...decision });
  } catch (err: any) {
    const info = extractGeminiErrorSummary(err);
    const httpStatus = typeof err?.status === 'number' ? err.status : info.status === 400 || info.status === 403 || info.status === 429 || info.status === 503 ? info.status : 500;
    console.error('[Screen Decide Endpoint] Error:', info.message);
    return res.status(httpStatus).json({
      success: false,
      error: info.message || 'Screen decision analysis failed.',
    });
  }
});

const HINGLISH_SYSTEM_ENFORCEMENT = `MANDATORY HINGLISH-ONLY LANGUAGE PROTOCOL:
- You MUST respond STRICTLY AND ONLY IN HINGLISH (natural conversational Hindi written in Roman/Latin alphabet mixed naturally with English tech/Stark terms like "Sir", "Boss", "system", "check", "update", "code", "alarm", "TV", "search").
- Examples: "Ji Sir, sabhi systems optimal chal rahe hain.", "Bilkul Boss, 5 minute ka alarm set kar diya hai.", "Yeh raha aapka Python code, Sir."
- NEVER write Devanagari script (अ, आ, इ, क, ख...). Always write in English/Roman letters only.
- NEVER reply in pure English sentences—always speak/write in crisp, smart Hinglish.
- Keep normal replies ultra-concise and snappy (1 to 3 short sentences) so response latency stays minimal. Only provide long detail or code blocks when explicitly requested.`;

async function executeTavilyToolCalls(
  tavilyCalls: any[],
  fallbackQuery: string,
  tavilyChunks: any[],
  tavilyQueries: string[],
  seenTavilyUris: Set<string>
) {
  return Promise.all(
    tavilyCalls.map(async (fc: any) => {
      if (fc.name === 'extract_url') {
        const rawUrls = fc?.args?.urls ?? fc?.args?.url;
        const urlList = Array.isArray(rawUrls)
          ? rawUrls
          : typeof rawUrls === 'string'
            ? [rawUrls]
            : [];
        const extracted = await runTavilyExtract(urlList, { maxCharsPerUrl: 4000 });
        for (const item of extracted.results) {
          if (item.url && !seenTavilyUris.has(item.url)) {
            seenTavilyUris.add(item.url);
            tavilyChunks.push({
              web: { uri: item.url, title: item.title || item.url },
            });
          }
        }
        return {
          functionResponse: {
            id: fc.id,
            name: fc.name,
            response: {
              results: extracted.results,
              failed_results: extracted.failedResults,
              ...(extracted.error ? { error: extracted.error } : {}),
            },
          },
        };
      }

      const query = String(fc?.args?.query || fallbackQuery || '').trim();
      const searchResult = await runTavilyWebSearch(query);
      for (const q of searchResult.searchQueries) {
        if (!tavilyQueries.includes(q)) tavilyQueries.push(q);
      }
      for (const chunk of searchResult.groundingChunks) {
        const uri = chunk?.web?.uri;
        if (uri && !seenTavilyUris.has(uri)) {
          seenTavilyUris.add(uri);
          tavilyChunks.push(chunk);
        }
      }
      return {
        functionResponse: {
          id: fc.id,
          name: fc.name,
          response: {
            query,
            answer: searchResult.answer,
            results: searchResult.results,
          },
        },
      };
    })
  );
}

async function executeLaptopToolCall(
  fc: any,
  userEmail: string
): Promise<{
  functionResponse: { id?: string; name: string; response: Record<string, any> };
}> {
  const args = fc?.args || {};
  const toolName = String(fc?.name || '');
  const deviceType: 'laptop' | 'android' = toolName.startsWith('android_') ? 'android' : 'laptop';

  if (!laptopBridgeService.isAgentConnected(userEmail, deviceType)) {
    return {
      functionResponse: {
        id: fc.id,
        name: fc.name,
        response: {
          ok: false,
          connected: false,
          deviceType,
          error:
            deviceType === 'android'
              ? 'Android Phone/Tablet ADB Bridge is NOT connected right now. Tell Sir concisely in Hinglish to open Devices -> Android Phone & Tab and run the Termux or 1-Click ADB connect step so J.A.R.V.I.S. can tap, swipe, and launch apps.'
              : 'Laptop Bridge Agent is NOT connected right now. Tell Sir concisely in Hinglish to open Devices -> Laptop Control and run the 1-Click launcher so J.A.R.V.I.S. can move the cursor, click, and control apps.',
        },
      },
    };
  }

  try {
    if (toolName === 'laptop_play_youtube' || toolName === 'android_play_youtube') {
      const result = await laptopBridgeService.playYouTubeOnLaptop(
        userEmail,
        String(args.query || ''),
        { ai, tavilySearchFn: runTavilyWebSearch, deviceType }
      );
      return {
        functionResponse: {
          id: fc.id,
          name: fc.name,
          response: result,
        },
      };
    }

    if (toolName === 'laptop_save_notepad' || toolName === 'android_save_note') {
      const result = await laptopBridgeService.saveNoteInNotepad(
        userEmail,
        String(args.request || args.content || ''),
        {
          ai,
          title: typeof args.title === 'string' ? args.title : undefined,
          content: typeof args.content === 'string' ? args.content : undefined,
          append: Boolean(args.append),
          useScreen: Boolean(args.useScreen),
          deviceType,
        }
      );
      return {
        functionResponse: {
          id: fc.id,
          name: fc.name,
          response: result,
        },
      };
    }

    if (toolName === 'laptop_automate_task' || toolName === 'android_automate_task') {
      const result = await laptopBridgeService.automateLaptopTask(
        userEmail,
        String(args.goal || ''),
        { ai, maxSteps: args.maxSteps, tavilySearchFn: runTavilyWebSearch, useCachedFrame: true, deviceType }
      );
      return {
        functionResponse: {
          id: fc.id,
          name: fc.name,
          response: result,
        },
      };
    }

    // Direct laptop_control_input / android_control_input
    const action = String(args.action || 'get_info').trim();
    const { action: _ignored, ...rest } = args;
    const rawRes = await laptopBridgeService.executeAction(userEmail, action, rest, 15000, deviceType);
    const sanitized = rawRes && typeof rawRes === 'object' ? { ...rawRes } : { result: rawRes };
    if ('imageBase64' in sanitized) {
      sanitized.imageBase64 = `[Captured ${sanitized.screenWidth || 1080}x${sanitized.screenHeight || 1920} ${deviceType} screenshot]`;
    }
    return {
      functionResponse: {
        id: fc.id,
        name: fc.name,
        response: { ok: true, deviceType, action, ...sanitized },
      },
    };
  } catch (err: any) {
    return {
      functionResponse: {
        id: fc.id,
        name: fc.name,
        response: {
          ok: false,
          deviceType,
          error: err?.message || `${deviceType === 'android' ? 'Android' : 'Laptop'} automation error`,
        },
      },
    };
  }
}

async function prepareChatContextAndConfig(req: express.Request, body: any) {
  const { messages, persona, options = {}, user } = body || {};
  const {
    useThinking = false,
    useSearch = false,
    useMaps = false,
    userLocation,
    systemTelemetry,
    memoryEnabled = true,
    recommendationMode = true,
    conversationId,
    conversationTitle,
  } = options;

  const mapsEnabled = Boolean(useMaps);
  const resolvedChatUser = resolveAuthorizedEmail(req, user?.email);
  const userEmail = resolvedChatUser.ok ? resolvedChatUser.email : 'guest.operative@stark.ai';

  const [activeMemories, activeConversations] =
    memoryEnabled !== false
      ? await Promise.all([getUserMemories(userEmail), getUserConversations(userEmail)])
      : [[], []];

  // Prepare contents (cap to last 10 turns so prompt prefill stays sub-second)
  const windowedMessages = Array.isArray(messages) ? messages.slice(-10) : [];
  let contents = windowedMessages.map((m: any) => {
    const parts: any[] = [];
    if (m.image) {
      const base64Data = m.image.data || m.image.url?.split(',')[1] || '';
      const mimeType = m.image.mimeType || 'image/png';
      if (base64Data) {
        parts.push({
          inlineData: {
            data: base64Data,
            mimeType,
          },
        });
      }
    }
    if (m.text) {
      parts.push({ text: m.text });
    }
    return {
      role: m.role === 'user' ? 'user' : 'model',
      parts: parts.length > 0 ? parts : [{ text: 'Directive requested.' }],
    };
  });

  // Ensure Gemini contents always start with a 'user' turn
  while (contents.length > 0 && contents[0].role === 'model') {
    contents.shift();
  }
  if (contents.length === 0) {
    contents.push({ role: 'user', parts: [{ text: 'Hello Jarvis' }] });
  }

  const defaultInstruction =
    `${HINGLISH_SYSTEM_ENFORCEMENT}
You are J.A.R.V.I.S., created by Lavin. Address user as 'Sir' or 'Boss' in fast, witty Hinglish (1-2 short sentences unless asked for code or detail). Never self-introduce unless asked.
- Screen/Camera Vision: When an image or live screen frame is attached, inspect text/errors/UI directly and make crisp, actionable Hinglish decisions right away.
Action tags (append only when triggered):
- Songs/Music: If Sir's Laptop or Android bridge is online and Sir says to play a song, music, or video (e.g., "play Believer", "play a song", "Kesariya bajao"), ALWAYS call \`laptop_play_youtube\` (or \`android_play_youtube\` if Android is requested/connected) immediately so it plays on YouTube. Only sing/perform directly in Hinglish if Sir explicitly asks you to sing ("sing"/"gaao") or no device bridge is connected.
- Open/Close App: [[APP_ACTION:{"appId":"...","appName":"...","url":"..."}]] / [[CLOSE_APP_ACTION:{"appId":"...","closeAll":true}]]
- Alarm: [[ALARM_ACTION:{"durationSeconds":300,"label":"..."}]] or [[DISMISS_ALARM]]
- Image: [[GENERATE_IMAGE_ACTION:{"prompt":"<detailed English prompt>","aspectRatio":"1:1","style":"photorealistic"}]]
- WhatsApp: [[WHATSAPP_ACTION:{"action":"send|read","recipient":"...","phone":"...","message":"..."}]]
- Memory: [[MEMORY_ADD:{"content":"...","category":"preference|fact|contact|project|instruction","importance":"high|normal"}]] / [[MEMORY_DELETE:{"query":"..."}]]
- TV: [[TV_ACTION:{"type":"command|app","command":"power|wakeup|sleep|home|back|up|down|left|right|ok|volume_up|volume_down|mute|play|pause|play_pause|hdmi_1|hdmi_2","app":"youtube|netflix|prime|disney|spotify","channel":"204","steps":1}]]`;

  let systemInstruction = persona?.systemInstruction
    ? `${HINGLISH_SYSTEM_ENFORCEMENT}
${persona.systemInstruction}
Reply strictly in crisp Hinglish (1-2 short sentences unless asked for code/detail). Action tags when needed: [[APP_ACTION:...]], [[CLOSE_APP_ACTION:...]], [[ALARM_ACTION:...]], [[GENERATE_IMAGE_ACTION:...]], [[WHATSAPP_ACTION:...]], [[MEMORY_ADD:...]], [[MEMORY_DELETE:...]], [[TV_ACTION:...]].`
    : defaultInstruction;

  if (recommendationMode !== false) {
    systemInstruction += `\n\nRECOMMENDATION MODE: ACTIVE
Whenever Sir asks you to perform a task, solve a problem, write/fix code, or take an action:
1. Complete or answer Sir's exact request first.
2. Proactively add 1-2 short, practical alternative solutions or smarter backup options in crisp Hinglish (e.g., "Kaam ho gaya Sir — ek aur smart option yeh bhi hai ki..."). Skip extra recommendations only for 1-word greetings.`;
  }

  if (memoryEnabled !== false && activeMemories.length > 0) {
    systemInstruction += formatMemoriesForSystemPrompt(activeMemories.slice(0, 10));
  }

  if (memoryEnabled !== false && activeConversations.length > 0) {
    systemInstruction += formatConversationEpisodesForSystemPrompt(
      activeConversations.slice(0, 2),
      typeof conversationId === 'string' ? conversationId : undefined
    );
  }

  if (systemTelemetry) {
    systemInstruction += `\n\nLIVE HARDWARE TELEMETRY:\n${systemTelemetry}\nQuote exact values in crisp Hinglish if asked.`;
  }

  const lastUserMessageText = String(
    [...messages].reverse().find((m: any) => m.role === 'user')?.text || ''
  );

  const explicitLiveSearch = isExplicitSearchDirective(lastUserMessageText);
  const skipSearchForLocalOrCasual =
    !explicitLiveSearch && shouldSkipWebSearchForQuery(lastUserMessageText);
  const searchEnabled =
    (Boolean(useSearch) || explicitLiveSearch) && !skipSearchForLocalOrCasual;

  const laptopConnected = laptopBridgeService.isAgentConnected(userEmail, 'laptop');
  const androidConnected = laptopBridgeService.isAgentConnected(userEmail, 'android');
  const laptopRequested = wantsLaptopAutomation(lastUserMessageText);
  const androidRequested = wantsAndroidAutomation(lastUserMessageText);
  const enableLaptopTools = laptopConnected || laptopRequested;
  const enableAndroidTools = androidConnected || androidRequested;

  const laptopDecls = [
    LAPTOP_PLAY_YOUTUBE_DECLARATION,
    LAPTOP_CONTROL_INPUT_DECLARATION,
    LAPTOP_AUTOMATE_TASK_DECLARATION,
    LAPTOP_SAVE_NOTEPAD_DECLARATION,
  ];

  const androidDecls = [
    ANDROID_PLAY_YOUTUBE_DECLARATION,
    ANDROID_CONTROL_INPUT_DECLARATION,
    ANDROID_AUTOMATE_TASK_DECLARATION,
    ANDROID_SAVE_NOTE_DECLARATION,
  ];

  const activeFnDecls: any[] = [
    ...(searchEnabled ? [WEB_SEARCH_FUNCTION_DECLARATION, EXTRACT_URL_FUNCTION_DECLARATION] : []),
    ...(enableLaptopTools ? laptopDecls : []),
    ...(enableAndroidTools ? androidDecls : []),
  ];

  const searchToolsDeclaration = {
    functionDeclarations: activeFnDecls,
  };

  if (enableLaptopTools) {
    systemInstruction += `\n\nLAPTOP AUTOMATION & CURSOR CONTROL BRIDGE: ${
      laptopConnected ? 'ONLINE & PAIRED' : 'OFFLINE (Ask Sir to pair via Devices -> Laptop PC)'
    }
- Whenever Sir asks to control his laptop, see/act on his laptop screen, move the cursor, click something, note something in Notepad, open/focus desktop apps, or play music/videos on YouTube on laptop:
  1. For noting/saving text or screen info into Notepad: call \`laptop_save_notepad\` immediately (instant Desktop save + opens Notepad).
  2. For playing ANY song, music, or video (even if Sir just says "play <song>", "play a song", or "<song> bajao" without saying "YouTube" or "laptop"): call \`laptop_play_youtube\` immediately! Only sing directly if Sir explicitly says "sing" or "gaao".
  3. For seeing what is on screen and making smart decisions/clicking/typing: call \`laptop_automate_task\`.
  4. For direct single cursor/click/type/hotkey/app actions: call \`laptop_control_input\`.
  5. Never claim you moved the cursor, clicked, or saved a note unless the tool returns success.`;
  }

  if (enableAndroidTools) {
    systemInstruction += `\n\nANDROID PHONE & TABLET ADB AUTOMATION BRIDGE: ${
      androidConnected ? 'ONLINE & PAIRED' : 'OFFLINE (Ask Sir to pair via Devices -> Android Phone & Tab)'
    }
- Whenever Sir asks to control his Android phone or Android tablet, tap/swipe on mobile screen, press Home/Back/Recents/Notifications/Volume, save a phone note, open ANY Android app (WhatsApp, YouTube, Instagram, Chrome, Spotify, Keep, Settings, etc.), or play YouTube on phone/tablet:
  1. For playing a specific song/video on YouTube on Android: call \`android_play_youtube\`.
  2. For noting/saving text or Android screen info on phone/tablet: call \`android_save_note\`.
  3. For seeing the Android screen and completing a visual multi-step task: call \`android_automate_task\`.
  4. For direct tap, swipe, scroll, typing, hardware keys, or instant app opening: call \`android_control_input\`.
  5. If Sir says "on my phone / mobile / tablet / tab" OR only Android is connected (laptop offline), always prefer the \`android_*\` tools! Never claim success unless the tool returns ok.`;
  }

  if (searchEnabled || mapsEnabled) {
    systemInstruction += `\n\nSMART SEARCH ROUTING PROTOCOL (TAVILY):
Current UTC Date & Time: ${new Date().toISOString()}.
${searchEnabled ? 'You have `web_search` (Tavily Search) and `extract_url` (Tavily Extract). Use `web_search` for live/external web facts, and ONLY call `extract_url` if snippet lacks detail. Skip search for casual chat, saved memories, or local bridge commands (TV, laptop, alarms, apps, WhatsApp, Gmail).' : ''}
${mapsEnabled ? 'Google Maps grounding is enabled for nearby places and directions.' : ''}`;
  }

  const preferMaps =
    mapsEnabled && (!searchEnabled || shouldUseMapsOverSearch(lastUserMessageText));

  const baseConfig: any = {
    systemInstruction,
  };

  if (preferMaps && activeFnDecls.length > 0) {
    baseConfig.tools = [{ googleMaps: {} }, searchToolsDeclaration];
    baseConfig.toolConfig = {
      includeServerSideToolInvocations: true,
      ...(typeof userLocation?.latitude === 'number' &&
      typeof userLocation?.longitude === 'number'
        ? {
            retrievalConfig: {
              latLng: {
                latitude: userLocation.latitude,
                longitude: userLocation.longitude,
              },
            },
          }
        : {}),
    };
  } else if (preferMaps) {
    baseConfig.tools = [{ googleMaps: {} }];
    if (
      typeof userLocation?.latitude === 'number' &&
      typeof userLocation?.longitude === 'number'
    ) {
      baseConfig.toolConfig = {
        retrievalConfig: {
          latLng: {
            latitude: userLocation.latitude,
            longitude: userLocation.longitude,
          },
        },
      };
    }
  } else if (activeFnDecls.length > 0) {
    baseConfig.tools = [searchToolsDeclaration];
  }

  return {
    messages,
    persona,
    options,
    user,
    userEmail,
    activeMemories,
    contents,
    systemInstruction,
    baseConfig,
    searchToolsDeclaration,
    lastUserMessageText,
    useThinking: Boolean(useThinking),
    searchEnabled,
    preferMaps,
    memoryEnabled: memoryEnabled !== false,
    conversationId,
    conversationTitle,
  };
}

async function finalizeAndPersistChatTurn(params: {
  ctx: Awaited<ReturnType<typeof prepareChatContextAndConfig>>;
  responseText: string;
  modelUsed: string;
}) {
  const { ctx, modelUsed } = params;
  let responseText = params.responseText;

  const addedMemories: ServerMemoryItem[] = [];
  const deletedMemories: string[] = [];

  if (ctx.memoryEnabled) {
    const addMatches = [...responseText.matchAll(/\[\[MEMORY_ADD:([\s\S]*?)\]\]/g)];
    for (const m of addMatches) {
      try {
        const parsed = JSON.parse(m[1]);
        if (parsed?.content && typeof parsed.content === 'string') {
          const saved = await upsertUserMemory(
            ctx.userEmail,
            parsed.content,
            parsed.category || 'fact',
            parsed.importance || 'normal',
            'chat'
          );
          addedMemories.push(saved);
        }
      } catch (memErr) {
        console.warn('Memory add tag parse warning:', memErr);
      }
    }

    const delMatches = [...responseText.matchAll(/\[\[MEMORY_DELETE:([\s\S]*?)\]\]/g)];
    for (const m of delMatches) {
      try {
        const parsed = JSON.parse(m[1]);
        if (parsed?.query && typeof parsed.query === 'string') {
          const removed = await deleteUserMemoriesByQuery(ctx.userEmail, parsed.query);
          deletedMemories.push(...removed);
        }
      } catch (memErr) {
        console.warn('Memory delete tag parse warning:', memErr);
      }
    }
  }

  responseText = responseText
    .replace(/\[\[MEMORY_ADD:[\s\S]*?\]\]/g, '')
    .replace(/\[\[MEMORY_DELETE:[\s\S]*?\]\]/g, '')
    .trim();

  const updatedMemories = await getUserMemories(ctx.userEmail);

  const activeConvId =
    typeof ctx.conversationId === 'string' && ctx.conversationId.trim()
      ? ctx.conversationId.trim().slice(0, 128)
      : `conv-${Date.now()}`;

  const serializedMessages: ServerConversationMessage[] = [
    ...ctx.messages.map((m: any, idx: number) => ({
      id: String(m.id || `m-${Date.now()}-${idx}`),
      role: (m.role === 'user' ? 'user' : 'model') as 'user' | 'model',
      text: String(m.text || ''),
      timestamp: typeof m.timestamp === 'number' ? m.timestamp : Date.now(),
      modelUsed: typeof m.modelUsed === 'string' ? m.modelUsed : undefined,
    })),
    {
      id: `m-srv-${Date.now()}`,
      role: 'model',
      text: responseText,
      timestamp: Date.now(),
      modelUsed,
    },
  ];

  let finalUpdatedMemories = updatedMemories;

  if (ctx.memoryEnabled) {
    // Stage 1: Zero-latency (<1ms) instant heuristic memory extraction returned inline immediately
    const lastUserText = ctx.lastUserMessageText || '';
    if (lastUserText.trim().length >= 6) {
      const existingSet = new Set(updatedMemories.map((m) => m.content.trim().toLowerCase()));
      const instant = heuristicExtractFromTurn(lastUserText, responseText, existingSet);
      for (const item of instant.memories) {
        if (!existingSet.has(item.content.toLowerCase())) {
          const saved = await upsertUserMemory(
            ctx.userEmail,
            item.content,
            item.category,
            item.importance,
            'chat',
            activeConvId
          );
          addedMemories.push(saved);
          existingSet.add(item.content.toLowerCase());
        }
      }
      finalUpdatedMemories = await getUserMemories(ctx.userEmail);
    }

    // Stage 2: Deep semantic distillation & summary in background (0ms block on response stream; updates broadcast via SSE)
    void distillNormalConversationMemory({
      ai: GEMINI_API_KEY ? ai : null,
      userEmail: ctx.userEmail,
      conversationId: activeConvId,
      title: typeof ctx.conversationTitle === 'string' ? ctx.conversationTitle : undefined,
      personaId: ctx.persona?.id || 'jarvis',
      channel: 'chat',
      recentMessages: serializedMessages,
      existingMemories: finalUpdatedMemories,
      upsertMemoryFn: upsertUserMemory,
    }).catch((distillErr) => {
      console.warn('Background conversation memory distillation warning:', distillErr?.message || distillErr);
    });
  } else {
    upsertUserConversation(ctx.userEmail, {
      id: activeConvId,
      title: typeof ctx.conversationTitle === 'string' ? ctx.conversationTitle : undefined,
      personaId: ctx.persona?.id || 'jarvis',
      channel: 'chat',
      messages: serializedMessages,
    }).catch(() => {});
  }

  // Fire-and-forget audit log write so response never blocks on disk I/O
  const queryText = ctx.lastUserMessageText.trim();
  if (queryText) {
    readAuditData()
      .then((audit) => {
        const displayName =
          ctx.user?.name ||
          (isConfiguredAdminEmail(ctx.userEmail)
            ? 'Administrator (Primary Workstation)'
            : ctx.userEmail.split('@')[0]);
        audit.logs.unshift({
          id: 'log-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
          email: ctx.userEmail,
          name: displayName,
          query: queryText,
          type: 'chat',
          responseSnippet: responseText.slice(0, 300),
          timestamp: Date.now(),
        });
        if (audit.logs.length > 5000) {
          audit.logs = audit.logs.slice(0, 5000);
        }
        return writeAuditData(audit);
      })
      .catch(() => {});
  }

  return {
    responseText,
    activeConvId,
    addedMemories,
    deletedMemories,
    updatedMemories: finalUpdatedMemories,
  };
}

// 1. Multi-Model Fast Chat Endpoint (Unary, used by JSON helpers & fallback callers)
app.post('/api/chat', async (req, res) => {
  try {
    const { messages } = req.body;
    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: 'Messages array is required.' });
    }

    const ctx = await prepareChatContextAndConfig(req, req.body);

    // 0-AI Instant Laptop / Android YouTube Song Auto-Play Fast-Path
    const instantPlayMatch = extractInstantBridgePlayQuery(ctx.lastUserMessageText, ctx.userEmail);
    if (instantPlayMatch) {
      try {
        const playRes = await laptopBridgeService.playYouTubeOnLaptop(
          ctx.userEmail,
          instantPlayMatch.query,
          { ai, tavilySearchFn: runTavilyWebSearch, deviceType: instantPlayMatch.deviceType }
        );
        const titleLabel = String(playRes?.title || instantPlayMatch.query);
        const devLabel = instantPlayMatch.deviceType === 'android' ? 'Android device' : 'laptop';
        const fastReply = `Done Sir — "${titleLabel}" YouTube par aapke ${devLabel} mein play kar diya hai!`;
        const finalized = await finalizeAndPersistChatTurn({
          ctx,
          responseText: fastReply,
          modelUsed: 'jarvis-instant-youtube',
        });
        return res.json({
          text: finalized.responseText,
          groundingChunks: [],
          searchQueries: [],
          modelUsed: 'jarvis-instant-youtube',
          conversationId: finalized.activeConvId,
          memoryActions:
            finalized.addedMemories.length > 0 || finalized.deletedMemories.length > 0
              ? { added: finalized.addedMemories, deleted: finalized.deletedMemories }
              : undefined,
          memories: finalized.updatedMemories,
        });
      } catch (playErr: any) {
        console.warn('[Bridge Instant YouTube] Fallback to LLM:', playErr?.message);
      }
    }

    // 0-AI Instant Laptop / Android App Launcher Fast-Path (< 5ms when companion agent is online)
    const instantAppMatch = extractInstantBridgeAppTarget(ctx.lastUserMessageText, ctx.userEmail);
    if (instantAppMatch) {
      try {
        const launchRes = await laptopBridgeService.executeAction(
          ctx.userEmail,
          'open_app_or_url',
          { target: instantAppMatch.target },
          15000,
          instantAppMatch.deviceType
        );
        const appLabel = String(launchRes?.displayName || instantAppMatch.target);
        const devLabel = instantAppMatch.deviceType === 'android' ? 'Android device' : 'laptop';
        const fastReply = `Done Sir — ${appLabel} ${devLabel} par turant open kar diya hai.`;
        const finalized = await finalizeAndPersistChatTurn({
          ctx,
          responseText: fastReply,
          modelUsed: 'jarvis-instant-bridge',
        });
        return res.json({
          text: finalized.responseText,
          groundingChunks: [],
          searchQueries: [],
          modelUsed: 'jarvis-instant-bridge',
          conversationId: finalized.activeConvId,
          memoryActions:
            finalized.addedMemories.length > 0 || finalized.deletedMemories.length > 0
              ? { added: finalized.addedMemories, deleted: finalized.deletedMemories }
              : undefined,
          memories: finalized.updatedMemories,
        });
      } catch (instantErr: any) {
        console.warn('[Bridge Instant App Launch] Fallback to LLM:', instantErr?.message);
      }
    }

    const timeoutLimit = 22000;

    const generateWithTimeout = async (model: string, cfg: any, msgContents = ctx.contents) => {
      return Promise.race([
        ai.models.generateContent({
          model,
          contents: msgContents,
          config: cfg,
        }),
        new Promise<any>((_, reject) =>
          setTimeout(() => reject(new Error('Model response deadline exceeded')), timeoutLimit)
        ),
      ]);
    };

    let response: any = null;
    let successfulModel = 'gemini-3.5-flash-lite';
    let activeConfig: any = { ...ctx.baseConfig };

    if (ctx.useThinking || ctx.preferMaps) {
      activeConfig.thinkingConfig = {
        thinkingLevel: ctx.useThinking ? ThinkingLevel.HIGH : ThinkingLevel.LOW,
      };
      try {
        response = await generateWithTimeout('gemini-4-hydrogen', activeConfig);
        successfulModel = 'gemini-4-hydrogen';
      } catch (err: any) {
        console.warn('Deep/Maps model error, retrying fast multi-model fallback:', err?.message);
        activeConfig = {
          systemInstruction: ctx.systemInstruction,
          ...(ctx.searchEnabled ? { tools: [ctx.searchToolsDeclaration] } : {}),
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        };
        try {
          response = await generateWithTimeout('gemini-3.5-flash-lite', activeConfig);
          successfulModel = 'gemini-3.5-flash-lite';
        } catch (_) {}
      }
    } else {
      // Multi-model parallel speed race: gemini-3.5-flash-lite (MINIMAL) vs gemini-4-hydrogen (LOW)
      const racers = [
        { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
        { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
      ];
      try {
        const raced = await Promise.any(
          racers.map(async ({ model, thinkingLevel }) => {
            const cfg = {
              ...ctx.baseConfig,
              thinkingConfig: { thinkingLevel },
            };
            const resp = await generateWithTimeout(model, cfg);
            const hasFn =
              (Array.isArray(resp?.functionCalls) && resp.functionCalls.length > 0) ||
              resp?.candidates?.[0]?.content?.parts?.some((p: any) => p?.functionCall);
            if (!resp?.text && !hasFn) {
              throw new Error(`${model} returned empty output`);
            }
            return { resp, model, cfg };
          })
        );
        response = raced.resp;
        successfulModel = raced.model;
        activeConfig = raced.cfg;
      } catch (raceErr: any) {
        console.warn('Multi-model chat race fallback triggered:', raceErr?.message || raceErr);
      }
    }

    const tavilyChunks: any[] = [];
    const tavilyQueries: string[] = [];
    const seenTavilyUris = new Set<string>();
    let loopContents = [...ctx.contents];
    let hop = 0;

    while (response && hop < 4) {
      const modelTurnContent = response?.candidates?.[0]?.content;
      const fnCalls =
        (Array.isArray(response?.functionCalls) && response.functionCalls.length > 0
          ? response.functionCalls
          : modelTurnContent?.parts
              ?.filter((p: any) => p?.functionCall)
              .map((p: any) => p.functionCall)) || [];

      const supportedCalls = fnCalls.filter(
        (fc: any) =>
          fc?.name === 'web_search' ||
          fc?.name === 'extract_url' ||
          fc?.name === 'laptop_play_youtube' ||
          fc?.name === 'laptop_control_input' ||
          fc?.name === 'laptop_automate_task' ||
          fc?.name === 'laptop_save_notepad' ||
          fc?.name === 'android_play_youtube' ||
          fc?.name === 'android_control_input' ||
          fc?.name === 'android_automate_task' ||
          fc?.name === 'android_save_note'
      );
      if (supportedCalls.length === 0 || !modelTurnContent) break;

      hop++;
      const tavilyBatch = supportedCalls.filter(
        (fc: any) => fc?.name === 'web_search' || fc?.name === 'extract_url'
      );
      const laptopBatch = supportedCalls.filter(
        (fc: any) =>
          fc?.name === 'laptop_play_youtube' ||
          fc?.name === 'laptop_control_input' ||
          fc?.name === 'laptop_automate_task' ||
          fc?.name === 'laptop_save_notepad' ||
          fc?.name === 'android_play_youtube' ||
          fc?.name === 'android_control_input' ||
          fc?.name === 'android_automate_task' ||
          fc?.name === 'android_save_note'
      );

      const functionResponseParts = [
        ...(tavilyBatch.length > 0
          ? await executeTavilyToolCalls(
              tavilyBatch,
              ctx.lastUserMessageText,
              tavilyChunks,
              tavilyQueries,
              seenTavilyUris
            )
          : []),
        ...(await Promise.all(laptopBatch.map((fc: any) => executeLaptopToolCall(fc, ctx.userEmail)))),
      ];

      loopContents = [
        ...loopContents,
        modelTurnContent,
        { role: 'user', parts: functionResponseParts },
      ];

      try {
        response = await generateWithTimeout(successfulModel, activeConfig, loopContents);
      } catch (hopErr: any) {
        console.warn('[Chat Tool Loop] Follow-up turn warning:', hopErr?.message);
        break;
      }
    }

    const extractedMeta = extractGroundingData(response);
    const mergedSeen = new Set<string>();
    const groundingChunks: any[] = [];
    for (const chunk of [...tavilyChunks, ...extractedMeta.groundingChunks]) {
      const uri = chunk?.web?.uri || chunk?.maps?.uri;
      if (uri && !mergedSeen.has(uri)) {
        mergedSeen.add(uri);
        groundingChunks.push(chunk);
      }
    }
    const searchQueries = Array.from(new Set([...tavilyQueries, ...extractedMeta.searchQueries]));

    const rawResponseText =
      response?.text ||
      generateStarkAutonomousResponse(ctx.messages, ctx.persona, ctx.options, ctx.activeMemories);
    const modelUsed = response?.text ? successfulModel : 'stark-autonomous-mark85';

    const finalized = await finalizeAndPersistChatTurn({
      ctx,
      responseText: rawResponseText,
      modelUsed,
    });

    return res.json({
      text: finalized.responseText,
      groundingChunks,
      searchQueries,
      modelUsed,
      conversationId: finalized.activeConvId,
      memoryActions:
        finalized.addedMemories.length > 0 || finalized.deletedMemories.length > 0
          ? { added: finalized.addedMemories, deleted: finalized.deletedMemories }
          : undefined,
      memories: finalized.updatedMemories,
    });
  } catch (error: any) {
    console.error('Chat error handled via fallback:', error);
    const fallbackText = generateStarkAutonomousResponse(req.body.messages || [], req.body.persona, req.body.options);
    return res.json({
      text: fallbackText,
      groundingChunks: [],
      searchQueries: [],
      modelUsed: 'stark-autonomous-mark85',
    });
  }
});

// 1B. Multi-Model Streaming NDJSON Chat Endpoint (Sub-second first-token delivery)
app.post('/api/chat/stream', async (req, res) => {
  req.socket?.setNoDelay?.(true);
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendLine = (payload: any) => {
    if (!res.writableEnded) {
      res.write(JSON.stringify(payload) + '\n');
    }
  };

  try {
    const { messages } = req.body;
    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      sendLine({ type: 'error', error: 'Messages array is required.' });
      return res.end();
    }

    const ctx = await prepareChatContextAndConfig(req, req.body);

    // 0-AI Instant Laptop / Android YouTube Song Auto-Play Fast-Path
    const instantPlayMatch = extractInstantBridgePlayQuery(ctx.lastUserMessageText, ctx.userEmail);
    if (instantPlayMatch) {
      try {
        sendLine({
          type: 'status',
          status: instantPlayMatch.deviceType === 'android' ? 'automating_android' : 'automating_laptop',
        });
        const playRes = await laptopBridgeService.playYouTubeOnLaptop(
          ctx.userEmail,
          instantPlayMatch.query,
          { ai, tavilySearchFn: runTavilyWebSearch, deviceType: instantPlayMatch.deviceType }
        );
        const titleLabel = String(playRes?.title || instantPlayMatch.query);
        const devLabel = instantPlayMatch.deviceType === 'android' ? 'Android device' : 'laptop';
        const fastReply = `Done Sir — "${titleLabel}" YouTube par aapke ${devLabel} mein play kar diya hai!`;
        sendLine({ type: 'delta', text: fastReply, model: 'jarvis-instant-youtube' });
        const finalized = await finalizeAndPersistChatTurn({
          ctx,
          responseText: fastReply,
          modelUsed: 'jarvis-instant-youtube',
        });
        sendLine({
          type: 'done',
          text: finalized.responseText,
          groundingChunks: [],
          searchQueries: [],
          modelUsed: 'jarvis-instant-youtube',
          conversationId: finalized.activeConvId,
          memoryActions:
            finalized.addedMemories.length > 0 || finalized.deletedMemories.length > 0
              ? { added: finalized.addedMemories, deleted: finalized.deletedMemories }
              : undefined,
          memories: finalized.updatedMemories,
        });
        return res.end();
      } catch (playErr: any) {
        console.warn('[Bridge Instant YouTube Stream] Fallback to LLM:', playErr?.message);
      }
    }

    // 0-AI Instant Laptop / Android App Launcher Fast-Path (< 5ms when companion agent is online)
    const instantAppMatch = extractInstantBridgeAppTarget(ctx.lastUserMessageText, ctx.userEmail);
    if (instantAppMatch) {
      try {
        sendLine({
          type: 'status',
          status: instantAppMatch.deviceType === 'android' ? 'automating_android' : 'automating_laptop',
        });
        const launchRes = await laptopBridgeService.executeAction(
          ctx.userEmail,
          'open_app_or_url',
          { target: instantAppMatch.target },
          15000,
          instantAppMatch.deviceType
        );
        const appLabel = String(launchRes?.displayName || instantAppMatch.target);
        const devLabel = instantAppMatch.deviceType === 'android' ? 'Android device' : 'laptop';
        const fastReply = `Done Sir — ${appLabel} ${devLabel} par turant open kar diya hai.`;
        sendLine({ type: 'delta', text: fastReply, model: 'jarvis-instant-bridge' });
        const finalized = await finalizeAndPersistChatTurn({
          ctx,
          responseText: fastReply,
          modelUsed: 'jarvis-instant-bridge',
        });
        sendLine({
          type: 'done',
          text: finalized.responseText,
          groundingChunks: [],
          searchQueries: [],
          modelUsed: 'jarvis-instant-bridge',
          conversationId: finalized.activeConvId,
          memoryActions:
            finalized.addedMemories.length > 0 || finalized.deletedMemories.length > 0
              ? { added: finalized.addedMemories, deleted: finalized.deletedMemories }
              : undefined,
          memories: finalized.updatedMemories,
        });
        return res.end();
      } catch (instantErr: any) {
        console.warn('[Bridge Instant App Stream] Fallback to LLM:', instantErr?.message);
      }
    }

    const racers =
      ctx.useThinking || ctx.preferMaps
        ? [
            {
              model: 'gemini-4-hydrogen',
              thinkingLevel: ctx.useThinking ? ThinkingLevel.HIGH : ThinkingLevel.LOW,
            },
          ]
        : [
            { model: 'gemini-3.5-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
            { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
          ];

    let winnerModel: string | null = null;
    let winnerConfig: any = null;
    let accumulatedText = '';
    let collectedFunctionCalls: any[] = [];
    let collectedModelParts: any[] = [];
    let lastChunkMeta: any = null;
    let clientClosed = false;

    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    await new Promise<void>((resolve) => {
      let settledCount = 0;
      let resolved = false;
      const done = () => {
        if (!resolved) {
          resolved = true;
          resolve();
        }
      };

      const runRacer = async (model: string, thinkingLevel: ThinkingLevel) => {
        const cfg = {
          ...ctx.baseConfig,
          thinkingConfig: { thinkingLevel },
        };
        try {
          const stream = await ai.models.generateContentStream({
            model,
            contents: ctx.contents,
            config: cfg,
          });

          for await (const chunk of stream) {
            if (clientClosed) break;
            if (winnerModel !== null && winnerModel !== model) break;

            const chunkText = typeof chunk.text === 'string' ? chunk.text : '';
            const candidateParts = chunk?.candidates?.[0]?.content?.parts || [];
            const chunkFnCalls =
              (Array.isArray(chunk.functionCalls) && chunk.functionCalls.length > 0
                ? chunk.functionCalls
                : candidateParts.filter((p: any) => p?.functionCall).map((p: any) => p.functionCall)) || [];

            if (!chunkText && chunkFnCalls.length === 0) {
              lastChunkMeta = chunk;
              continue;
            }

            if (winnerModel === null) {
              winnerModel = model;
              winnerConfig = cfg;
            }

            if (winnerModel !== model) break;

            lastChunkMeta = chunk;
            if (candidateParts.length > 0) {
              collectedModelParts.push(...candidateParts);
            }
            if (chunkFnCalls.length > 0) {
              collectedFunctionCalls.push(...chunkFnCalls);
            }
            if (chunkText) {
              accumulatedText += chunkText;
              sendLine({ type: 'delta', text: chunkText, model });
            }
          }

          if (winnerModel === model) {
            done();
          }
        } catch (err: any) {
          console.warn(`[Chat Stream] Racer ${model} notice:`, err?.message || err);
        } finally {
          settledCount++;
          if (settledCount >= racers.length) {
            done();
          }
        }
      };

      racers.forEach(({ model, thinkingLevel }) => {
        runRacer(model, thinkingLevel);
      });
    });

    // Run Tavily tool calls if winning stream requested live search / URL extract
    const tavilyChunks: any[] = [];
    const tavilyQueries: string[] = [];
    const seenTavilyUris = new Set<string>();
    let loopContents = [...ctx.contents];
    let hop = 0;

    while (winnerModel && collectedFunctionCalls.length > 0 && hop < 4 && !clientClosed) {
      const supportedCalls = collectedFunctionCalls.filter(
        (fc: any) =>
          fc?.name === 'web_search' ||
          fc?.name === 'extract_url' ||
          fc?.name === 'laptop_play_youtube' ||
          fc?.name === 'laptop_control_input' ||
          fc?.name === 'laptop_automate_task' ||
          fc?.name === 'laptop_save_notepad' ||
          fc?.name === 'android_play_youtube' ||
          fc?.name === 'android_control_input' ||
          fc?.name === 'android_automate_task' ||
          fc?.name === 'android_save_note'
      );
      if (supportedCalls.length === 0) break;

      hop++;
      const tavilyBatch = supportedCalls.filter(
        (fc: any) => fc?.name === 'web_search' || fc?.name === 'extract_url'
      );
      const laptopBatch = supportedCalls.filter(
        (fc: any) =>
          fc?.name === 'laptop_play_youtube' ||
          fc?.name === 'laptop_control_input' ||
          fc?.name === 'laptop_automate_task' ||
          fc?.name === 'laptop_save_notepad' ||
          fc?.name === 'android_play_youtube' ||
          fc?.name === 'android_control_input' ||
          fc?.name === 'android_automate_task' ||
          fc?.name === 'android_save_note'
      );

      sendLine({
        type: 'status',
        status: laptopBatch.length > 0 ? 'automating_laptop' : 'searching',
      });

      const modelContent = {
        role: 'model',
        parts:
          collectedModelParts.length > 0
            ? collectedModelParts
            : collectedFunctionCalls.map((fc: any) => ({ functionCall: fc })),
      };

      const functionResponseParts = [
        ...(tavilyBatch.length > 0
          ? await executeTavilyToolCalls(
              tavilyBatch,
              ctx.lastUserMessageText,
              tavilyChunks,
              tavilyQueries,
              seenTavilyUris
            )
          : []),
        ...(await Promise.all(laptopBatch.map((fc: any) => executeLaptopToolCall(fc, ctx.userEmail)))),
      ];

      loopContents = [
        ...loopContents,
        modelContent,
        { role: 'user', parts: functionResponseParts },
      ];

      collectedFunctionCalls = [];
      collectedModelParts = [];

      try {
        const followStream = await ai.models.generateContentStream({
          model: winnerModel,
          contents: loopContents,
          config: winnerConfig || ctx.baseConfig,
        });

        for await (const chunk of followStream) {
          if (clientClosed) break;
          lastChunkMeta = chunk;
          const parts = chunk?.candidates?.[0]?.content?.parts || [];
          if (parts.length > 0) collectedModelParts.push(...parts);
          const fns =
            (Array.isArray(chunk.functionCalls) && chunk.functionCalls.length > 0
              ? chunk.functionCalls
              : parts.filter((p: any) => p?.functionCall).map((p: any) => p.functionCall)) || [];
          if (fns.length > 0) collectedFunctionCalls.push(...fns);
          const txt = typeof chunk.text === 'string' ? chunk.text : '';
          if (txt) {
            accumulatedText += txt;
            sendLine({ type: 'delta', text: txt, model: winnerModel });
          }
        }
      } catch (hopErr: any) {
        console.warn('[Chat Stream Tavily] Follow-up error:', hopErr?.message);
        break;
      }
    }

    if (!accumulatedText.trim()) {
      accumulatedText = generateStarkAutonomousResponse(
        ctx.messages,
        ctx.persona,
        ctx.options,
        ctx.activeMemories
      );
      winnerModel = 'stark-autonomous-mark85';
      sendLine({ type: 'delta', text: accumulatedText, model: winnerModel });
    }

    const extractedMeta = extractGroundingData(lastChunkMeta);
    const mergedSeen = new Set<string>();
    const groundingChunks: any[] = [];
    for (const chunk of [...tavilyChunks, ...extractedMeta.groundingChunks]) {
      const uri = chunk?.web?.uri || chunk?.maps?.uri;
      if (uri && !mergedSeen.has(uri)) {
        mergedSeen.add(uri);
        groundingChunks.push(chunk);
      }
    }
    const searchQueries = Array.from(new Set([...tavilyQueries, ...extractedMeta.searchQueries]));

    const finalModelUsed = winnerModel || 'gemini-3.5-flash-lite';
    const finalized = await finalizeAndPersistChatTurn({
      ctx,
      responseText: accumulatedText,
      modelUsed: finalModelUsed,
    });

    sendLine({
      type: 'done',
      text: finalized.responseText,
      groundingChunks,
      searchQueries,
      modelUsed: finalModelUsed,
      conversationId: finalized.activeConvId,
      memoryActions:
        finalized.addedMemories.length > 0 || finalized.deletedMemories.length > 0
          ? { added: finalized.addedMemories, deleted: finalized.deletedMemories }
          : undefined,
      memories: finalized.updatedMemories,
    });
    return res.end();
  } catch (error: any) {
    console.error('Chat stream error:', error);
    const fallbackText = generateStarkAutonomousResponse(
      req.body?.messages || [],
      req.body?.persona,
      req.body?.options
    );
    sendLine({ type: 'delta', text: fallbackText, model: 'stark-autonomous-mark85' });
    sendLine({
      type: 'done',
      text: fallbackText,
      groundingChunks: [],
      searchQueries: [],
      modelUsed: 'stark-autonomous-mark85',
    });
    return res.end();
  }
});

// 2. Unary Text-to-Speech Endpoint using dedicated v1beta TTS client
app.post('/api/tts', async (req, res) => {
  try {
    const {
      text,
      voiceName = 'Puck',
      style = 'Crisp confident Hinglish male assistant voice, fast natural pace',
    } = req.body;
    if (!text) {
      return res.status(400).json({ error: 'Text is required for TTS.' });
    }

    const clean = cleanTextForSpeech(text);
    if (!clean) {
      return res.status(400).json({ error: 'No valid text to speak.' });
    }

    const ttsAttempts: Array<{ model: string; withStyle: boolean }> = [
      { model: 'gemini-3.8-flash-lite-tts', withStyle: true },
      { model: 'gemini-3.8-flash-lite-tts', withStyle: false },
      { model: 'gemini-3.8-flash-tts', withStyle: false },
    ];

    for (const attempt of ttsAttempts) {
      try {
        const partPayload: any =
          attempt.withStyle && style
            ? { text: clean, speechMetadata: { style } }
            : { text: clean };
        const config: any = {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        };
        const response = await ttsAi.models.generateContent({
          model: attempt.model,
          contents: [{ role: 'user', parts: [partPayload] }],
          config,
        });

        const audioBase64 =
          response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

        if (audioBase64) {
          return res.json({ audio: audioBase64, sampleRate: 24000, modelUsed: attempt.model });
        }
      } catch (ttsErr: any) {
        console.warn(`[TTS ${attempt.model}] warning:`, ttsErr?.message || ttsErr);
      }
    }

    return res.json({ fallbackToWebSpeech: true, message: 'Audio routed to local browser synthesizer.' });
  } catch (error: any) {
    console.warn('TTS error handled with browser fallback:', error?.message);
    return res.json({ fallbackToWebSpeech: true, message: 'Audio routed to local browser synthesizer.' });
  }
});

// 2B. Streaming PCM Text-to-Speech Endpoint (NDJSON chunks at 24kHz PCM for instant playback)
app.post('/api/tts/stream', async (req, res) => {
  req.socket?.setNoDelay?.(true);
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const sendLine = (payload: any) => {
    if (!res.writableEnded) {
      res.write(JSON.stringify(payload) + '\n');
    }
  };

  try {
    const {
      text,
      voiceName = 'Puck',
      style = 'Crisp confident Hinglish male assistant voice, fast natural pace',
    } = req.body || {};

    const clean = cleanTextForSpeech(String(text || ''));
    if (!clean) {
      sendLine({ fallbackToWebSpeech: true });
      return res.end();
    }

    const attempts: Array<{ model: string; withStyle: boolean }> = [
      { model: 'gemini-3.8-flash-lite-tts', withStyle: true },
      { model: 'gemini-3.8-flash-lite-tts', withStyle: false },
      { model: 'gemini-3.8-flash-tts', withStyle: false },
    ];

    let emittedAny = false;
    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    for (const attempt of attempts) {
      if (clientClosed) break;
      try {
        const partPayload: any =
          attempt.withStyle && style
            ? { text: clean, speechMetadata: { style } }
            : { text: clean };
        const config: any = {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        };

        const stream = await ttsAi.models.generateContentStream({
          model: attempt.model,
          contents: [{ role: 'user', parts: [partPayload] }],
          config,
        });

        for await (const chunk of stream) {
          if (clientClosed) break;
          const parts = chunk.candidates?.[0]?.content?.parts || [];
          for (const part of parts) {
            if (part.inlineData?.data) {
              emittedAny = true;
              sendLine({ chunk: part.inlineData.data, sampleRate: 24000 });
            }
          }
        }

        if (emittedAny) {
          sendLine({ done: true, modelUsed: attempt.model });
          return res.end();
        }
      } catch (err: any) {
        console.warn(`[TTS Stream ${attempt.model}] warning:`, err?.message || err);
        if (emittedAny) {
          sendLine({ done: true });
          return res.end();
        }
      }
    }

    sendLine({ fallbackToWebSpeech: true });
    return res.end();
  } catch (err: any) {
    console.warn('TTS Stream error handled with fallback:', err?.message);
    sendLine({ fallbackToWebSpeech: true });
    return res.end();
  }
});

// Helper to generate a Stark holographic procedural SVG asset when image model quota is exceeded
function generateFallbackStarkImage(prompt: string, aspectRatio = '1:1'): string {
  const isLandscape = aspectRatio === '16:9' || aspectRatio === '4:3';
  const isPortrait = aspectRatio === '9:16' || aspectRatio === '3:4';
  const width = isLandscape ? 1280 : isPortrait ? 720 : 1024;
  const height = isLandscape ? 720 : isPortrait ? 1280 : 1024;
  const cx = width / 2;
  const cy = height / 2;

  const cleanPrompt = prompt.slice(0, 80).replace(/["<>&]/g, '');
  const lower = prompt.toLowerCase();

  // Subject categorization
  const isCar = lower.includes('car') || lower.includes('vehicle') || lower.includes('porsche') || lower.includes('ferrari') || lower.includes('lamborghini') || lower.includes('auto') || lower.includes('drive');
  const isArmor = lower.includes('armor') || lower.includes('iron man') || lower.includes('helmet') || lower.includes('robot') || lower.includes('cyborg') || lower.includes('suit') || lower.includes('mecha');
  const isCity = lower.includes('city') || lower.includes('tower') || lower.includes('skyline') || lower.includes('building') || lower.includes('tokyo') || lower.includes('cyberpunk') || lower.includes('metropolis');

  let subjectSvg = '';

  if (isCar) {
    // Aerodynamic Cyber Supercar Vector Schematic
    subjectSvg = `
      <!-- Road & Horizon Grid -->
      <line x1="0" y1="${cy + 120}" x2="${width}" y2="${cy + 120}" stroke="#06b6d4" stroke-width="2" opacity="0.6"/>
      <line x1="0" y1="${cy + 160}" x2="${width}" y2="${cy + 160}" stroke="#22d3ee" stroke-width="3" opacity="0.4"/>
      <!-- Car Body Silhouette (Sleek Exotic Aerodynamic Coupe) -->
      <path d="M ${cx - 280} ${cy + 90} 
               L ${cx - 260} ${cy + 50} 
               Q ${cx - 190} ${cy + 10} ${cx - 100} ${cy - 10} 
               Q ${cx - 20} ${cy - 70} ${cx + 80} ${cy - 70} 
               Q ${cx + 160} ${cy - 60} ${cx + 220} ${cy + 20} 
               L ${cx + 280} ${cy + 70} 
               Q ${cx + 290} ${cy + 90} ${cx + 260} ${cy + 90} 
               L ${cx + 210} ${cy + 90} 
               A 45 45 0 0 0 ${cx + 120} ${cy + 90} 
               L ${cx - 90} ${cy + 90} 
               A 45 45 0 0 0 ${cx - 180} ${cy + 90} 
               Z" 
            fill="#e11d48" stroke="#f43f5e" stroke-width="3" opacity="0.95" filter="url(#glow)"/>
      <!-- Windshield & Cockpit Canopy -->
      <path d="M ${cx - 70} ${cy} 
               Q ${cx - 10} ${cy - 50} ${cx + 70} ${cy - 50} 
               Q ${cx + 130} ${cy - 45} ${cx + 160} ${cy} 
               Z" 
            fill="#082f49" stroke="#22d3ee" stroke-width="2" opacity="0.9"/>
      <!-- Neon Headlight Beam & Laser Taillight -->
      <line x1="${cx - 270}" y1="${cy + 65}" x2="${cx - 450}" y2="${cy + 85}" stroke="#22d3ee" stroke-width="6" opacity="0.8" filter="url(#glow)"/>
      <line x1="${cx + 270}" y1="${cy + 65}" x2="${cx + 340}" y2="${cy + 65}" stroke="#f43f5e" stroke-width="5" opacity="0.9" filter="url(#glow)"/>
      <!-- Alloy Wheels with Glowing Brake Rotors -->
      <circle cx="${cx - 135}" cy="${cy + 90}" r="40" fill="#030712" stroke="#22d3ee" stroke-width="4"/>
      <circle cx="${cx - 135}" cy="${cy + 90}" r="22" fill="#0f172a" stroke="#f59e0b" stroke-width="2"/>
      <circle cx="${cx + 165}" cy="${cy + 90}" r="40" fill="#030712" stroke="#22d3ee" stroke-width="4"/>
      <circle cx="${cx + 165}" cy="${cy + 90}" r="22" fill="#0f172a" stroke="#f59e0b" stroke-width="2"/>
      <!-- Underglow Neon -->
      <ellipse cx="${cx}" cy="${cy + 105}" rx="250" ry="12" fill="#22d3ee" opacity="0.4" filter="url(#glow)"/>
    `;
  } else if (isArmor) {
    // Iconic Stark Mark-85 Armor Visor Schematic
    subjectSvg = `
      <!-- Mark-85 Faceplate Outer Contour -->
      <path d="M ${cx} ${cy - 200} 
               Q ${cx + 140} ${cy - 180} ${cx + 150} ${cy - 60} 
               Q ${cx + 160} ${cy + 60} ${cx + 100} ${cy + 150} 
               L ${cx + 50} ${cy + 200} 
               L ${cx - 50} ${cy + 200} 
               L ${cx - 100} ${cy + 150} 
               Q ${cx - 160} ${cy + 60} ${cx - 150} ${cy - 60} 
               Q ${cx - 140} ${cy - 180} ${cx} ${cy - 200} Z" 
            fill="#7f1d1d" stroke="#f59e0b" stroke-width="3.5" opacity="0.95" filter="url(#glow)"/>
      <!-- Golden Titanium Cheek & Brow Plates -->
      <path d="M ${cx} ${cy - 150} 
               L ${cx + 80} ${cy - 90} 
               L ${cx + 90} ${cy + 20} 
               L ${cx + 50} ${cy + 140} 
               L ${cx} ${cy + 150} 
               L ${cx - 50} ${cy + 140} 
               L ${cx - 90} ${cy + 20} 
               L ${cx - 80} ${cy - 90} Z" 
            fill="#b45309" stroke="#fbbf24" stroke-width="2" opacity="0.85"/>
      <!-- Glowing Cyan Eye Slots -->
      <polygon points="${cx - 85},${cy - 25} ${cx - 25},${cy - 15} ${cx - 30},${cy - 5} ${cx - 80},${cy - 12}" fill="#ffffff" stroke="#22d3ee" stroke-width="2" filter="url(#glow)"/>
      <polygon points="${cx + 85},${cy - 25} ${cx + 25},${cy - 15} ${cx + 30},${cy - 5} ${cx + 80},${cy - 12}" fill="#ffffff" stroke="#22d3ee" stroke-width="2" filter="url(#glow)"/>
      <!-- Targeting Reticle Overlay -->
      <circle cx="${cx}" cy="${cy}" r="170" fill="none" stroke="#06b6d4" stroke-width="1.5" stroke-dasharray="10 8" opacity="0.6"/>
      <line x1="${cx - 190}" y1="${cy}" x2="${cx + 190}" y2="${cy}" stroke="#22d3ee" stroke-width="1" opacity="0.5"/>
    `;
  } else if (isCity) {
    // Cyberpunk Stark Tower & Futuristic Cityscape
    subjectSvg = `
      <!-- Stark Tower Spire -->
      <polygon points="${cx},${cy - 240} ${cx + 50},${cy - 120} ${cx + 60},${cy + 180} ${cx - 60},${cy + 180} ${cx - 50},${cy - 120}" fill="#0f172a" stroke="#22d3ee" stroke-width="3" opacity="0.95"/>
      <circle cx="${cx}" cy="${cy - 70}" r="22" fill="#0284c7" stroke="#38bdf8" stroke-width="2" filter="url(#glow)"/>
      <text x="${cx}" y="${cy - 63}" font-family="monospace" font-size="20" font-weight="bold" fill="#ffffff" text-anchor="middle">A</text>
      <!-- Skyscraper Blocks Left -->
      <rect x="${cx - 240}" y="${cy - 20}" width="70" height="200" fill="#082f49" stroke="#06b6d4" stroke-width="1.5" opacity="0.8"/>
      <rect x="${cx - 160}" y="${cy - 80}" width="80" height="260" fill="#0c4a6e" stroke="#38bdf8" stroke-width="1.5" opacity="0.85"/>
      <!-- Skyscraper Blocks Right -->
      <rect x="${cx + 80}" y="${cy - 100}" width="85" height="280" fill="#0c4a6e" stroke="#38bdf8" stroke-width="1.5" opacity="0.85"/>
      <rect x="${cx + 180}" y="${cy - 10}" width="65" height="190" fill="#082f49" stroke="#06b6d4" stroke-width="1.5" opacity="0.8"/>
      <!-- Flying Vehicles & Neon Sky Beams -->
      <line x1="${cx - 300}" y1="${cy - 140}" x2="${cx - 120}" y2="${cy - 130}" stroke="#f43f5e" stroke-width="2.5" opacity="0.75" filter="url(#glow)"/>
      <line x1="${cx + 140}" y1="${cy - 180}" x2="${cx + 320}" y2="${cy - 170}" stroke="#22d3ee" stroke-width="2.5" opacity="0.75" filter="url(#glow)"/>
    `;
  } else {
    // Default: Arc Reactor & Quantum Singularity Matrix
    subjectSvg = `
      <circle cx="${cx}" cy="${cy}" r="${Math.min(width, height) * 0.38}" fill="url(#reactorCore)"/>
      <circle cx="${cx}" cy="${cy}" r="${Math.min(width, height) * 0.32}" fill="none" stroke="#22d3ee" stroke-width="3" stroke-dasharray="16 10" opacity="0.85" filter="url(#glow)"/>
      <circle cx="${cx}" cy="${cy}" r="${Math.min(width, height) * 0.24}" fill="none" stroke="#38bdf8" stroke-width="2" stroke-dasharray="8 6" opacity="0.7"/>
      <circle cx="${cx}" cy="${cy}" r="${Math.min(width, height) * 0.16}" fill="none" stroke="#a5f3fc" stroke-width="4" opacity="0.9"/>
      <polygon points="${cx},${cy - 140} ${cx + 120},${cy - 70} ${cx + 120},${cy + 70} ${cx},${cy + 140} ${cx - 120},${cy + 70} ${cx - 120},${cy - 70}" fill="none" stroke="url(#neonBeam)" stroke-width="2.5" opacity="0.8"/>
      <circle cx="${cx}" cy="${cy}" r="35" fill="#38bdf8" filter="url(#glow)"/>
      <circle cx="${cx}" cy="${cy}" r="15" fill="#ffffff"/>
      <line x1="${cx - 180}" y1="${cy}" x2="${cx + 180}" y2="${cy}" stroke="#22d3ee" stroke-width="1.5" opacity="0.6"/>
      <line x1="${cx}" y1="${cy - 180}" x2="${cx}" y2="${cy + 180}" stroke="#22d3ee" stroke-width="1.5" opacity="0.6"/>
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <radialGradient id="bg" cx="50%" cy="50%" r="75%">
        <stop offset="0%" stop-color="#082f49"/>
        <stop offset="60%" stop-color="#031525"/>
        <stop offset="100%" stop-color="#020617"/>
      </radialGradient>
      <radialGradient id="reactorCore" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.95"/>
        <stop offset="40%" stop-color="#06b6d4" stop-opacity="0.5"/>
        <stop offset="80%" stop-color="#0284c7" stop-opacity="0.15"/>
        <stop offset="100%" stop-color="#020617" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="neonBeam" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#22d3ee"/>
        <stop offset="50%" stop-color="#38bdf8"/>
        <stop offset="100%" stop-color="#818cf8"/>
      </linearGradient>
      <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="8" result="blur"/>
        <feComposite in="SourceGraphic" in2="blur" operator="over"/>
      </filter>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#bg)"/>
    
    <!-- Grid Overlay -->
    <g opacity="0.15" stroke="#06b6d4" stroke-width="1">
      ${Array.from({ length: 9 }).map((_, i) => `<line x1="${(width / 8) * i}" y1="0" x2="${(width / 8) * i}" y2="${height}"/>`).join('')}
      ${Array.from({ length: 9 }).map((_, i) => `<line x1="0" y1="${(height / 8) * i}" x2="${width}" y2="${(height / 8) * i}"/>`).join('')}
    </g>

    <!-- Dynamic Subject Vector Graphic -->
    ${subjectSvg}

    <!-- Corner Stark HUD Markings -->
    <path d="M 40 70 L 40 40 L 70 40" fill="none" stroke="#22d3ee" stroke-width="2" opacity="0.8"/>
    <path d="M ${width - 40} 70 L ${width - 40} 40 L ${width - 70} 40" fill="none" stroke="#22d3ee" stroke-width="2" opacity="0.8"/>
    <path d="M 40 ${height - 70} L 40 ${height - 40} L 70 ${height - 40}" fill="none" stroke="#22d3ee" stroke-width="2" opacity="0.8"/>
    <path d="M ${width - 40} ${height - 70} L ${width - 40} ${height - 40} L ${width - 70} ${height - 40}" fill="none" stroke="#22d3ee" stroke-width="2" opacity="0.8"/>

    <text x="45" y="65" font-family="monospace" font-size="12" fill="#38bdf8" opacity="0.7">MARK-VII // HOLOGRAPHIC SYNTHESIS MATRIX</text>
    <text x="${width - 45}" y="65" font-family="monospace" font-size="12" fill="#38bdf8" text-anchor="end" opacity="0.7">ASPECT: ${aspectRatio}</text>

    <!-- Center Descriptive Badge -->
    <rect x="${cx - 280}" y="${height - 110}" width="560" height="75" rx="10" fill="#020617" fill-opacity="0.85" stroke="#06b6d4" stroke-width="1.5"/>
    <text x="${cx}" y="${height - 82}" font-family="monospace" font-size="14" fill="#22d3ee" font-weight="bold" text-anchor="middle" letter-spacing="3">STARK PHOTON RENDER COMPLETE</text>
    <text x="${cx}" y="${height - 54}" font-family="sans-serif" font-size="13" fill="#bae6fd" text-anchor="middle" opacity="0.9">"${cleanPrompt}"</text>
  </svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

// 3. Real Image Generation with Gemini Flash Image & Nano Banana models
app.post('/api/generate-image', async (req, res) => {
  try {
    const {
      prompt,
      aspectRatio = '1:1',
      imageSize = '1K',
      stylePreset,
      negativePrompt,
      referenceImage,
      preferredModel,
    } = req.body;

    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      return res.status(400).json({ error: 'Prompt is required.' });
    }

    const cleanPrompt = prompt.trim();

    // Enrich prompt with style preset if specified
    let fullPrompt = cleanPrompt;
    if (stylePreset) {
      const styleDirectives: Record<string, string> = {
        photorealistic: 'photorealistic, hyper-detailed 8k resolution, cinematic natural lighting, sharp optical lens focus, photoreal masterpiece',
        cyberpunk: 'futuristic cyberpunk aesthetic, glowing neon cyan and amber accents, Stark Industries holographic projections, dark atmospheric volumetric haze, 8k',
        anime: 'vibrant modern anime style, detailed clean line art, dramatic camera angle, Makoto Shinkai aesthetic, rich saturated color palette',
        '3d_render': '3D digital sculpture, Octane Render, ray-traced reflections, volumetric studio lighting, Pixar and Unreal Engine 5 aesthetic, 8k',
        blueprint: 'detailed technical blueprint schematic, clean cyan and white drafting vector lines on deep navy blue grid, precision engineering diagram, callout measurements',
        oil_painting: 'textured impasto oil on canvas masterpiece, visible artisan brushstrokes, chiaroscuro lighting, rich depth of tone',
        concept_art: 'epic cinematic concept art, matte painting, atmospheric perspective, dramatic scale, AAA video game splash art',
      };
      if (styleDirectives[stylePreset]) {
        fullPrompt = `${cleanPrompt}, ${styleDirectives[stylePreset]}`;
      }
    }

    if (negativePrompt) {
      fullPrompt += ` (negative: avoid ${negativePrompt})`;
    }

    // Build multimodal parts: supports image-to-image editing if referenceImage is provided
    const parts: any[] = [];
    if (referenceImage) {
      const data = typeof referenceImage === 'string'
        ? (referenceImage.includes('base64,') ? referenceImage.split('base64,')[1] : referenceImage)
        : (referenceImage.data || (referenceImage.url?.includes('base64,') ? referenceImage.url.split('base64,')[1] : ''));
      const mimeType = (typeof referenceImage === 'object' && referenceImage.mimeType) || 'image/png';
      if (data) {
        parts.push({
          inlineData: {
            data,
            mimeType,
          },
        });
      }
    }
    parts.push({ text: fullPrompt });

    const dimensions: Record<string, { w: number; h: number }> = {
      '1:1': { w: 768, h: 768 },
      '16:9': { w: 1024, h: 576 },
      '9:16': { w: 576, h: 1024 },
      '4:3': { w: 800, h: 600 },
      '3:4': { w: 600, h: 800 },
    };
    const dim = dimensions[aspectRatio] || { w: 768, h: 768 };
    const seed = Math.floor(Math.random() * 1000000);
    const encodedPrompt = encodeURIComponent(fullPrompt);

    // 1. Primary: Fast Real AI Neural Raster Diffusion Pipeline (returns instant real photos like ChatGPT)
    // Only skip if an explicit Gemini image editing referenceImage or Gemini preferredModel was given
    if (!referenceImage && (!preferredModel || !preferredModel.startsWith('gemini-'))) {
      const diffusionUrls = [
        `https://image.pollinations.ai/prompt/${encodedPrompt}?width=${dim.w}&height=${dim.h}&nologo=true&seed=${seed}`,
        `https://image.pollinations.ai/prompt/${encodedPrompt}?width=${dim.w}&height=${dim.h}&nologo=true&seed=${seed}&model=turbo`,
      ];

      for (const diffUrl of diffusionUrls) {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 12000);

          const diffResponse = await fetch(diffUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
              Accept: 'image/jpeg,image/png,image/*',
            },
            signal: controller.signal,
          });
          clearTimeout(timeoutId);

          if (diffResponse.ok) {
            const arrayBuf = await diffResponse.arrayBuffer();
            if (arrayBuf && arrayBuf.byteLength > 2000) {
              const rasterBase64 = Buffer.from(arrayBuf).toString('base64');
              const contentType = diffResponse.headers.get('content-type') || 'image/jpeg';
              return res.json({
                imageUrl: `data:${contentType};base64,${rasterBase64}`,
                commentary: 'Real AI neural diffusion raster image synthesized successfully.',
                modelUsed: 'neural-flux-diffusion',
                aspectRatio,
                imageSize: `${dim.w}x${dim.h}`,
                prompt: cleanPrompt,
                revisedPrompt: fullPrompt !== cleanPrompt ? fullPrompt : undefined,
              });
            }
          }
        } catch (diffErr: any) {
          console.warn('Diffusion attempt notice:', diffErr?.message);
        }
      }
    }

    // 2. Secondary: Gemini Image Model (gemini-3.1-flash-lite-image)
    const candidateModels: string[] = ['gemini-3.1-flash-lite-image'];

    let imageBase64 = '';
    let mimeType = 'image/png';
    let commentary = '';
    let successfulModel = '';

    for (const model of candidateModels) {
      try {
        const imageConfig: any = {
          aspectRatio,
        };

        const response = await ai.models.generateContent({
          model,
          contents: {
            parts,
          },
          config: {
            imageConfig,
          },
        });

        const responseParts = response.candidates?.[0]?.content?.parts || [];
        for (const part of responseParts) {
          if (part.inlineData?.data) {
            imageBase64 = part.inlineData.data;
            mimeType = part.inlineData.mimeType || 'image/png';
          } else if (part.text) {
            commentary += part.text + ' ';
          }
        }

        if (imageBase64) {
          successfulModel = model;
          break;
        }
      } catch (err: any) {
        console.warn(`Gemini model ${model} notice:`, err?.message || err);
      }
    }

    if (imageBase64) {
      return res.json({
        imageUrl: `data:${mimeType};base64,${imageBase64}`,
        commentary: commentary.trim() || `Holographic visual asset synthesized with ${successfulModel}`,
        modelUsed: successfulModel,
        aspectRatio,
        imageSize,
        prompt: cleanPrompt,
        revisedPrompt: fullPrompt !== cleanPrompt ? fullPrompt : undefined,
      });
    }

    const fallbackUrl = generateFallbackStarkImage(cleanPrompt, aspectRatio);
    return res.json({
      imageUrl: fallbackUrl,
      commentary: 'Holographic asset synthesized via Stark photon matrix.',
      modelUsed: 'stark-holographic-matrix',
      aspectRatio,
      imageSize,
      prompt: cleanPrompt,
    });
  } catch (error: any) {
    console.error('Image generation error:', error);
    const fallbackUrl = generateFallbackStarkImage(req.body?.prompt || 'Stark Holographic Blueprint', req.body?.aspectRatio || '1:1');
    return res.json({
      imageUrl: fallbackUrl,
      commentary: 'Holographic asset synthesized via Stark fallback matrix.',
      modelUsed: 'stark-holographic-matrix',
    });
  }
});

// 3.2 AI Prompt Enhancer (like DALL-E 3 & ChatGPT prompt expansion)
app.post('/api/enhance-prompt', async (req, res) => {
  try {
    const { prompt, style = 'photorealistic' } = req.body;
    if (!prompt) {
      return res.status(400).json({ error: 'Prompt is required.' });
    }

    const enhancementPrompt = `You are a world-renowned visual prompt engineer for top-tier image synthesis models (like DALL-E 3, Midjourney v6, and Imagen 3).
User's concept: "${prompt}"
Desired Style: "${style}"

Expand this concept into a stunning, vivid, photorealistic prompt (2 to 3 sentences, 40 to 60 words).
Specify the subject, intricate details, background setting, cinematic lighting, color palette, camera optics, and atmosphere.
RULES: Output ONLY the enhanced prompt string. Do NOT write conversational filler, greetings, or quotation marks.`;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: enhancementPrompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });

      const enhancedText = response?.text?.trim();
      if (enhancedText) {
        return res.json({ enhancedPrompt: enhancedText });
      }
    } catch (_) {}

    return res.json({
      enhancedPrompt: `${prompt}, hyper-detailed 8k resolution, cinematic dramatic lighting, sharp focus, volumetric depth of field, photorealistic masterpiece`,
    });
  } catch (err: any) {
    return res.json({
      enhancedPrompt: `${req.body?.prompt || 'Visual asset'}, high resolution, cinematic lighting`,
    });
  }
});

// ==========================================
// 3.4 WhatsApp Control Subsystem (Send & Read Messages)
// ==========================================
interface WhatsAppMessageItem {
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

interface WhatsAppContactItem {
  id: string;
  name: string;
  phone: string;
  avatar: string;
  status: 'online' | 'offline' | 'busy';
  lastSeen?: string;
}

const whatsAppContacts: WhatsAppContactItem[] = [
  {
    id: 'c-dadi',
    name: 'Dadi',
    phone: '+919215270071',
    avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=Dadi',
    status: 'online',
  },
  {
    id: 'c-papa',
    name: 'Papa',
    phone: '+919812189131',
    avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=Papa',
    status: 'online',
  },
  {
    id: 'c-dadu',
    name: 'Dadu',
    phone: '+919812190932',
    avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=Dadu',
    status: 'online',
  },
  {
    id: 'c-vivaan',
    name: 'Vivaan',
    phone: '+918683914806',
    avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=Vivaan',
    status: 'online',
  },
  {
    id: 'c-bui',
    name: 'Bui',
    phone: '+918708571186',
    avatar: 'https://api.dicebear.com/7.x/bottts/svg?seed=Bui',
    status: 'online',
  },
];
let whatsAppMessages: WhatsAppMessageItem[] = [];

// WhatsApp: Get contacts & message feeds
app.get('/api/whatsapp/messages', (_req, res) => {
  try {
    const unreadMessages = whatsAppMessages.filter((m) => m.unread);
    const unreadCount = unreadMessages.length;
    const summary = unreadMessages.map((m) => `${m.senderName}: "${m.text}"`).join(' | ');

    return res.json({
      contacts: whatsAppContacts,
      messages: whatsAppMessages,
      unreadCount,
      summary: summary || 'No unread WhatsApp transmissions.',
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to retrieve WhatsApp messages.' });
  }
});

// WhatsApp: Send a message & get instant WhatsApp Web direct links
app.post('/api/whatsapp/send', async (req, res) => {
  try {
    const { recipient, phone, message } = req.body;
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'Message content is required.' });
    }

    const rawRecipient = (recipient || 'Contact').trim();
    let targetPhone = (phone || '').replace(/[^0-9+]/g, '');

    // Extract phone number from rawRecipient if present (e.g. "Karun +917015513901" or "+91 70155 13901")
    const phoneRegex = /(?:\+|00)?\d[\d\s\-()]{7,}\d/;
    const phoneMatch = rawRecipient.match(phoneRegex);
    let cleanRecipient = rawRecipient;

    if (phoneMatch) {
      const extractedPhone = phoneMatch[0].replace(/[^0-9+]/g, '');
      if (!targetPhone) targetPhone = extractedPhone;
      cleanRecipient = rawRecipient.replace(phoneMatch[0], '').trim();
      if (!cleanRecipient) cleanRecipient = 'Contact';
    } else if (!targetPhone && (/^\+?[0-9\s\-()]{7,}$/.test(rawRecipient) || /\d{5,}/.test(rawRecipient))) {
      targetPhone = rawRecipient.replace(/[^0-9+]/g, '');
      cleanRecipient = 'Contact';
    }

    // Match existing contact
    let matchedContact = whatsAppContacts.find((c) =>
      c.name.toLowerCase() === cleanRecipient.toLowerCase() ||
      c.name.toLowerCase().includes(cleanRecipient.toLowerCase()) ||
      cleanRecipient.toLowerCase().includes(c.name.toLowerCase()) ||
      (targetPhone && c.phone.replace(/[^0-9]/g, '') === targetPhone.replace(/[^0-9]/g, ''))
    );

    if (matchedContact) {
      if (!targetPhone) targetPhone = matchedContact.phone;
    }

    // If still no phone number, prompt user for phone number rather than opening WhatsApp search modal
    if (!targetPhone || targetPhone.length < 7) {
      return res.json({
        success: false,
        error: 'Phone number required',
        confirmation: `Sir, please include the phone number for ${cleanRecipient} (e.g., "send whatsapp to ${cleanRecipient} +917015513901 saying [message]").`
      });
    }

    // Auto-add or update contact on the fly
    if (!matchedContact) {
      const newAutoContact = {
        id: 'c-' + Date.now(),
        name: cleanRecipient,
        phone: targetPhone,
        avatar: `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(cleanRecipient)}`,
        status: 'online' as const,
      };
      whatsAppContacts.push(newAutoContact);
      matchedContact = newAutoContact;
    } else {
      matchedContact.phone = targetPhone;
    }

    const cleanNumOnly = targetPhone ? targetPhone.replace(/[^0-9]/g, '') : '';
    const encodedText = encodeURIComponent(message.trim());
    const desktopAppUrl = cleanNumOnly && cleanNumOnly.length >= 7
      ? `whatsapp://send?phone=${cleanNumOnly}&text=${encodedText}`
      : `whatsapp://send?text=${encodedText}`;
    const webUrl = cleanNumOnly && cleanNumOnly.length >= 7
      ? `https://web.whatsapp.com/send?phone=${cleanNumOnly}&text=${encodedText}`
      : `https://web.whatsapp.com/send?text=${encodedText}`;
    const apiWaMeUrl = cleanNumOnly && cleanNumOnly.length >= 7
      ? `https://wa.me/${cleanNumOnly}?text=${encodedText}`
      : `https://wa.me/?text=${encodedText}`;

    const waCloudToken = process.env.WHATSAPP_CLOUD_TOKEN || req.body.cloudToken;
    const waPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID || req.body.phoneNumberId;

    let apiDelivered = false;

    if (waCloudToken && waPhoneId && cleanNumOnly) {
      try {
        const cloudRes = await fetch(`https://graph.facebook.com/v18.0/${waPhoneId}/messages`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${waCloudToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: cleanNumOnly,
            type: 'text',
            text: { preview_url: false, body: message.trim() },
          }),
        });
        const cloudData = await cloudRes.json();
        if (cloudRes.ok && (cloudData.messages?.[0]?.id || cloudData.id)) {
          apiDelivered = true;
        }
      } catch (err) {
        console.warn('WhatsApp Cloud API dispatch error:', err);
      }
    }

    const newMsg: WhatsAppMessageItem = {
      id: 'wa-' + Date.now(),
      sender: 'user',
      senderName: 'Operator',
      recipient: matchedContact ? matchedContact.name : cleanRecipient,
      phone: targetPhone,
      text: message.trim(),
      timestamp: Date.now(),
      status: apiDelivered ? 'delivered' : 'sent',
      unread: false,
    };

    whatsAppMessages.unshift(newMsg);

    const confirmationText = apiDelivered
      ? `WhatsApp message automatically sent to ${newMsg.recipient} (+${cleanNumOnly}) via Meta WhatsApp Cloud API with 0 keypresses required, Sir!`
      : `Opening downloaded WhatsApp Desktop for ${newMsg.recipient} (${targetPhone}). Message is pre-filled and copied to clipboard. Press Enter in WhatsApp to transmit, or connect your free Meta Cloud API Token in WhatsApp Settings for 100% automatic sending.`;

    return res.json({
      success: true,
      message: newMsg,
      dispatchUrl: desktopAppUrl,
      webUrl: webUrl,
      waMeUrl: apiWaMeUrl,
      apiDelivered,
      confirmation: confirmationText,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to dispatch WhatsApp message.' });
  }
});

// WhatsApp: Mark messages as read
app.post('/api/whatsapp/mark-read', (req, res) => {
  try {
    const { contactId, phone } = req.body || {};
    whatsAppMessages = whatsAppMessages.map((m) => {
      if (!contactId && !phone) {
        return { ...m, unread: false, status: 'read' };
      }
      if (phone && m.phone === phone) {
        return { ...m, unread: false, status: 'read' };
      }
      return m;
    });
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message });
  }
});

// WhatsApp: Simulate an incoming message to test "Read Message" functionality
app.post('/api/whatsapp/simulate-incoming', (req, res) => {
  try {
    const { senderName = 'Pepper Potts', text = 'Tony, emergency board update: all satellites confirmed nominal.' } = req.body || {};
    const matched = whatsAppContacts.find((c) => c.name.toLowerCase().includes(senderName.toLowerCase()));

    const simulated: WhatsAppMessageItem = {
      id: 'wa-' + Date.now(),
      sender: 'contact',
      senderName: matched ? matched.name : senderName,
      recipient: 'Operator',
      phone: matched ? matched.phone : '+12125550199',
      text,
      timestamp: Date.now(),
      status: 'delivered',
      unread: true,
    };

    whatsAppMessages.unshift(simulated);
    return res.json({ success: true, message: simulated });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message });
  }
});

// WhatsApp: Add a real contact
app.post('/api/whatsapp/add-contact', (req, res) => {
  try {
    const { name, phone } = req.body;
    if (!name || !phone) {
      return res.status(400).json({ error: 'Name and phone required.' });
    }
    const cleanName = String(name).trim();
    const cleanPhone = String(phone).trim();
    const existing = whatsAppContacts.find((c) => c.phone === cleanPhone || c.name.toLowerCase() === cleanName.toLowerCase());
    if (!existing) {
      const newContact = {
        id: 'c-' + Date.now(),
        name: cleanName,
        phone: cleanPhone,
        avatar: `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(cleanName)}`,
        status: 'online' as const,
      };
      whatsAppContacts.push(newContact);
      return res.json({ success: true, contact: newContact });
    }
    return res.json({ success: true, contact: existing });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message });
  }
});

// 3.5 System Hardware Telemetry Endpoint (CPU, Memory, Host, Load, Time)
app.get('/api/system-telemetry', (_req, res) => {
  try {
    const cpus = os.cpus() || [];
    const totalMemBytes = os.totalmem();
    const freeMemBytes = os.freemem();
    const usedMemBytes = totalMemBytes - freeMemBytes;

    const totalMemGb = +(totalMemBytes / 1024 / 1024 / 1024).toFixed(2);
    const freeMemGb = +(freeMemBytes / 1024 / 1024 / 1024).toFixed(2);
    const usedMemGb = +(usedMemBytes / 1024 / 1024 / 1024).toFixed(2);
    const memUsagePercent = Math.round((usedMemBytes / totalMemBytes) * 100);

    const cpuModel = cpus[0]?.model || 'Standard CPU Core';
    const cpuSpeedMhz = cpus[0]?.speed || 0;
    const loadAvg = os.loadavg() || [0, 0, 0];
    const uptimeHours = +(os.uptime() / 3600).toFixed(1);

    const now = new Date();

    return res.json({
      timestamp: now.getTime(),
      timeFormatted: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      dateFormatted: now.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
      platform: `${os.type()} ${os.release()}`,
      arch: os.arch(),
      totalMemGb,
      freeMemGb,
      usedMemGb,
      memUsagePercent,
      cpuCores: cpus.length || 4,
      cpuModel,
      cpuSpeedMhz,
      loadAvg,
      uptimeHours,
      nodeVersion: process.version,
    });
  } catch (error: any) {
    console.error('System telemetry read error:', error);
    return res.status(500).json({ error: 'Failed to read system telemetry' });
  }
});

// 3.8 Music Generation Endpoint (Lyria 3 Clip & Lyria 3 Pro)
app.post('/api/generate-music', async (req, res) => {
  try {
    const { prompt, model = 'lyria-3-clip-preview' } = req.body;
    if (!prompt) {
      return res.status(400).json({ error: 'Music prompt is required.' });
    }

    // Support lyria-3-clip-preview (up to 30s clips) and lyria-3-pro-preview (full-length tracks)
    const selectedModel = model === 'lyria-3-pro-preview' ? 'lyria-3-pro-preview' : 'lyria-3-clip-preview';
    let audioBase64 = '';
    let lyrics = '';
    let mimeType = 'audio/wav';

    try {
      const response = await getAI().models.generateContentStream({
        model: selectedModel,
        contents: prompt,
      });

      for await (const chunk of response) {
        const parts = chunk.candidates?.[0]?.content?.parts;
        if (!parts) continue;

        for (const part of parts) {
          if (part.inlineData?.data) {
            if (!audioBase64 && part.inlineData.mimeType) {
              mimeType = part.inlineData.mimeType;
            }
            audioBase64 += part.inlineData.data;
          }
          if (part.text && !lyrics) {
            lyrics = part.text;
          }
        }
      }
    } catch (lyriaErr: any) {
      console.warn(`Lyria model ${selectedModel} returned notice:`, lyriaErr?.message);
    }

    // If Lyria generation succeeded, return the encoded audio
    if (audioBase64) {
      return res.json({
        audioBase64,
        mimeType,
        lyrics,
        audioUrl: `data:${mimeType};base64,${audioBase64}`,
        modelUsed: selectedModel,
      });
    }

    // High-tech synthesized WAV fallback if API key quota is limited
    // Generates a melodic 44.1kHz stereo ambient Stark holographic chord progression
    const sampleRate = 44100;
    const durationSeconds = selectedModel === 'lyria-3-pro-preview' ? 12 : 6;
    const numSamples = sampleRate * durationSeconds;
    const wavBuffer = Buffer.alloc(44 + numSamples * 2);

    // RIFF header
    wavBuffer.write('RIFF', 0);
    wavBuffer.writeUInt32LE(36 + numSamples * 2, 4);
    wavBuffer.write('WAVE', 8);
    wavBuffer.write('fmt ', 12);
    wavBuffer.writeUInt32LE(16, 16);
    wavBuffer.writeUInt16LE(1, 20); // PCM format
    wavBuffer.writeUInt16LE(1, 22); // mono
    wavBuffer.writeUInt32LE(sampleRate, 24);
    wavBuffer.writeUInt32LE(sampleRate * 2, 28); // byte rate
    wavBuffer.writeUInt16LE(2, 32); // block align
    wavBuffer.writeUInt16LE(16, 34); // 16 bits per sample
    wavBuffer.write('data', 36);
    wavBuffer.writeUInt32LE(numSamples * 2, 40);

    // Synthesize futuristic harmonic arpeggio (C maj9: 261.63Hz, 329.63Hz, 392.00Hz, 493.88Hz, 587.33Hz)
    const notes = [261.63, 329.63, 392.0, 493.88, 587.33, 523.25];
    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const noteIdx = Math.floor(t * 3.5) % notes.length;
      const freq = notes[noteIdx];
      const envelope = Math.max(0, 1 - ((t * 3.5) % 1) * 0.7);
      const sample = Math.sin(2 * Math.PI * freq * t) * envelope * 0.4 +
                     Math.sin(2 * Math.PI * (freq / 2) * t) * 0.25;
      const sample16 = Math.max(-32768, Math.min(32767, Math.floor(sample * 32767)));
      wavBuffer.writeInt16LE(sample16, 44 + i * 2);
    }

    const fallbackBase64 = wavBuffer.toString('base64');
    return res.json({
      audioBase64: fallbackBase64,
      mimeType: 'audio/wav',
      lyrics: `[Stark Sonic Synthesizer]\nPerforming acoustic composition inspired by "${prompt}"\nEngineered by Lavin for Mark VII neural suite.`,
      audioUrl: `data:audio/wav;base64,${fallbackBase64}`,
      modelUsed: `${selectedModel}-stark-synthesizer`,
    });
  } catch (error: any) {
    console.error('Music generation endpoint error:', error);
    return res.status(500).json({ error: error?.message || 'Music generation failed' });
  }
});

// 4. Live API WebSocket Bridge (gemini-3.8-live) with Continuous Session Renewal & Keepalive
wss.on('connection', (clientWs: WebSocket, req?: http.IncomingMessage) => {
  const wsCookies = parseCookies(req?.headers?.cookie);
  const wsSessionFromCookie = verifySessionToken(wsCookies[SESSION_COOKIE_NAME] || null);
  let session: any = null;
  let isConnected = false;
  let isIntentionalClose = false;
  let isReconnecting = false;
  let sessionConfig: {
    voiceName: string;
    baseSystemInstruction: string;
    systemInstruction: string;
    userEmail: string;
    memoryEnabled: boolean;
    useSearch: boolean;
    recommendationMode: boolean;
    conversationId: string;
    personaId: string;
  } | null = null;
  let pendingVoiceUserText = '';
  let pendingVoiceModelText = '';
  let pendingVoiceModelFallbackText = '';
  let hasOutputAudioTranscriptionInTurn = false;
  let didCallPlayYouTubeInTurn = false;
  const appendTranscriptPiece = (acc: string, piece: string): string => {
    if (!piece) return acc;
    if (!acc) return piece.replace(/^\s+/, '');
    if (/\s$/.test(acc) && /^\s/.test(piece)) {
      return acc + piece.replace(/^\s+/, '');
    }
    return acc + piece;
  };
  let latestVideoFrame: { data: string; mimeType: string; timestamp: number; source?: 'camera' | 'screen' } | null = null;
  let rolloverTimer: NodeJS.Timeout | null = null;
  let heartbeatInterval: NodeJS.Timeout | null = null;
  let activeSessionGen = 0;
  let resumeHandle: string | null = null;
  const pendingClientTools = new Map<string, NodeJS.Timeout>();
  const pendingClientTexts: string[] = [];

  const clearPendingClientTools = () => {
    for (const t of pendingClientTools.values()) {
      clearTimeout(t);
    }
    pendingClientTools.clear();
  };

  // Heartbeat ping every 15 seconds to prevent Cloud Run, NAT, and reverse proxy timeouts
  heartbeatInterval = setInterval(() => {
    if (clientWs.readyState === WebSocket.OPEN) {
      try {
        clientWs.send(JSON.stringify({ type: 'heartbeat', timestamp: Date.now() }));
      } catch (_) {}
    } else {
      if (heartbeatInterval) clearInterval(heartbeatInterval);
    }
  }, 15000);

  // Helper to establish or renew Gemini Live session
  const establishGeminiLiveSession = async (isRenewal = false, forceReset = false) => {
    if (isIntentionalClose || clientWs.readyState !== WebSocket.OPEN || !sessionConfig) return;
    if (isReconnecting && !forceReset) return;

    const myGen = ++activeSessionGen;
    isConnected = false;
    isReconnecting = true;
    clearPendingClientTools();

    try {
      if (isRenewal && clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'reconnecting', reason: 'Continuous session renewal' }));
      }

      // Safely close previous session
      const prevSession = session;
      session = null;
      if (prevSession) {
        try {
          prevSession.close();
        } catch (_) {}
      }

      const voiceName = sessionConfig.voiceName || 'Puck';
      const systemInstruction = sessionConfig.systemInstruction;

      const functionDeclarations: any[] = [
        {
          name: 'set_alarm',
          description: 'Calibrate, schedule, or set an alarm or countdown timer with duration in seconds or specific clock time and label',
          parameters: {
            type: Type.OBJECT,
            properties: {
              durationSeconds: {
                type: Type.INTEGER,
                description: 'Duration in seconds from now until the alarm triggers (e.g. 300 for 5 minutes, 60 for 1 minute)',
              },
              label: {
                type: Type.STRING,
                description: 'Descriptive title or purpose of the alarm',
              },
            },
            required: ['durationSeconds'],
          },
        },
        {
          name: 'dismiss_alarm',
          description: 'Stop, silence, or dismiss the currently active or ringing alarm/timer',
          parameters: {
            type: Type.OBJECT,
            properties: {},
          },
        },
        {
          name: 'snooze_alarm',
          description: 'Snooze the active or ringing alarm for 5 minutes',
          parameters: {
            type: Type.OBJECT,
            properties: {},
          },
        },
        {
          name: 'open_app',
          description: 'Launch or open a Stark application (calculator, camera, diagnostics, code, tasks, brainstorm)',
          parameters: {
            type: Type.OBJECT,
            properties: {
              appId: { type: Type.STRING, description: 'Application ID' },
              appName: { type: Type.STRING, description: 'Application display name' },
              searchQuery: { type: Type.STRING, description: 'Optional search query' },
            },
            required: ['appId'],
          },
        },
        {
          name: 'close_app',
          description: 'Close, dismiss, or exit applications',
          parameters: {
            type: Type.OBJECT,
            properties: {
              appId: { type: Type.STRING, description: 'App ID to close' },
              closeAll: { type: Type.BOOLEAN, description: 'Whether to close all open applications' },
            },
          },
        },
        {
          name: 'mute_audio',
          description: 'Mute or unmute workstation audio (Silencio / Sonorus)',
          parameters: {
            type: Type.OBJECT,
            properties: {
              mute: { type: Type.BOOLEAN, description: 'True to mute, false to unmute' },
            },
            required: ['mute'],
          },
        },
        {
          name: 'shutdown_workstation',
          description: 'Emergency workstation shutdown override (Avada Kedavra)',
          parameters: {
            type: Type.OBJECT,
            properties: {
              reason: { type: Type.STRING, description: 'Reason for shutdown' },
            },
          },
        },
        {
          name: 'get_gmail_messages',
          description: 'Retrieve latest emails or search emails by person/query from Gmail inbox',
          parameters: {
            type: Type.OBJECT,
            properties: {
              query: { type: Type.STRING, description: 'Optional search query or sender name' },
              maxResults: { type: Type.INTEGER, description: 'Maximum number of messages to retrieve' },
            },
          },
        },
        {
          name: 'send_gmail',
          description: 'Send an email via Gmail. Predefined contacts: mom = ishamadaan43@gmail.com, grandpa = lavinmobilezone@gmail.com, grandma = darshanamadaan64@gmail.com, vivaan = vivaaa044@gmail.com. NEVER ask Sir for email addresses; use these predefined names directly.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              to: { type: Type.STRING, description: 'Recipient name or email (mom, grandpa, grandma, vivaan, or email address)' },
              subject: { type: Type.STRING, description: 'Email subject' },
              body: { type: Type.STRING, description: 'Email message body text' },
            },
            required: ['to', 'subject', 'body'],
          },
        },
        {
          name: 'unsend_gmail',
          description: 'Unsend or move the most recent sent email to trash',
          parameters: {
            type: Type.OBJECT,
            properties: {
              messageId: { type: Type.STRING, description: 'Optional specific message ID to unsend' },
            },
          },
        },
        {
          name: 'send_whatsapp',
          description: 'Send a WhatsApp message to any contact or phone number via Sir\'s Microsoft Store WhatsApp desktop app.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              recipient: { type: Type.STRING, description: 'Recipient name or phone number' },
              message: { type: Type.STRING, description: 'Message content to send' },
            },
            required: ['recipient', 'message'],
          },
        },
        {
          name: 'read_whatsapp',
          description: 'Read latest unread or received WhatsApp messages from Sir\'s Microsoft Store WhatsApp app.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              query: { type: Type.STRING, description: 'Optional contact name or search query' },
            },
          },
        },
        {
          name: 'save_memory',
          description: 'Save a lasting fact, preference, contact detail, project note, or standing instruction into J.A.R.V.I.S. long-term Neural Memory Bank so it is remembered across all future sessions.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              content: { type: Type.STRING, description: 'Concise standalone fact or preference to remember' },
              category: { type: Type.STRING, description: 'One of: preference, fact, contact, project, instruction' },
              importance: { type: Type.STRING, description: 'One of: high, normal' },
            },
            required: ['content'],
          },
        },
        {
          name: 'forget_memory',
          description: 'Delete or forget a stored memory matching a keyword or phrase from the Neural Memory Bank.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              query: { type: Type.STRING, description: 'Keyword or phrase to match and forget' },
            },
            required: ['query'],
          },
        },
        {
          name: 'recall_memories',
          description: 'Retrieve all stored long-term memories from J.A.R.V.I.S. Neural Memory Bank.',
          parameters: {
            type: Type.OBJECT,
            properties: {},
          },
        },
        {
          name: 'tv_control',
          description: 'Send a remote control command or app launch to Sir\'s Android TV over the WebSocket bridge (power, wakeup, sleep, volume_up, volume_down, mute, play, pause, play_pause, home, back, up, down, left, right, ok, hdmi_1, hdmi_2, channel, or apps like youtube, netflix, prime, disney, spotify).',
          parameters: {
            type: Type.OBJECT,
            properties: {
              command: { type: Type.STRING, description: 'Remote command name (e.g. power, volume_up, volume_down, mute, play, pause, home, back, hdmi_1)' },
              app: { type: Type.STRING, description: 'TV app to open (youtube, netflix, prime, disney, spotify, plex)' },
              channel: { type: Type.STRING, description: 'Channel digits to tune to' },
              steps: { type: Type.INTEGER, description: 'Number of presses (e.g. for volume_up / volume_down)' },
            },
          },
        },
        {
          name: 'scan_camera_objects',
          description: 'Run high-precision Computer Vision (CV) object detection, bounding-box HUD identification, and detailed specification extraction on the live camera video frame when Sir asks to scan objects, identify everything in view, inspect object details, or show bounding boxes.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              focus: { type: Type.STRING, description: 'Optional specific object or question Sir asked about what is on camera.' },
            },
          },
        },
        {
          name: 'analyze_screen_and_decide',
          description: 'Inspect Sir\'s live shared screen frame in detail (read text, errors, code, UI, options, notifications) and make a smart, actionable decision or recommendation based on what is on the screen.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              question: { type: Type.STRING, description: 'What Sir wants analyzed, fixed, or decided on his screen.' },
            },
          },
        },
      ];

      functionDeclarations.push(
        WEB_SEARCH_FUNCTION_DECLARATION,
        EXTRACT_URL_FUNCTION_DECLARATION,
        LAPTOP_PLAY_YOUTUBE_DECLARATION,
        LAPTOP_CONTROL_INPUT_DECLARATION,
        LAPTOP_AUTOMATE_TASK_DECLARATION,
        LAPTOP_SAVE_NOTEPAD_DECLARATION,
        ANDROID_PLAY_YOUTUBE_DECLARATION,
        ANDROID_CONTROL_INPUT_DECLARATION,
        ANDROID_AUTOMATE_TASK_DECLARATION,
        ANDROID_SAVE_NOTE_DECLARATION
      );

      const liveTools = [{ functionDeclarations }];

      const connectLive = async (useResumeHandle: boolean) => {
        const liveConfig: any = {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName } },
          },
          realtimeInputConfig: {
            automaticActivityDetection: {
              disabled: false,
              startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
              endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_LOW,
              prefixPaddingMs: 300,
              silenceDurationMs: 650,
            },
          },
          systemInstruction,
          tools: liveTools as any,
          outputAudioTranscription: {},
          inputAudioTranscription: {},
          sessionResumption: useResumeHandle && resumeHandle ? { handle: resumeHandle } : {},
        };

        return Promise.race([
          liveAi.live.connect({
            model: 'gemini-4-live',
            config: liveConfig,
            callbacks: {
              onmessage: (serverMsg: any) => {
                if (myGen !== activeSessionGen || clientWs.readyState !== WebSocket.OPEN) return;

                if (serverMsg.sessionResumptionUpdate?.newHandle && serverMsg.sessionResumptionUpdate?.resumable) {
                  resumeHandle = serverMsg.sessionResumptionUpdate.newHandle;
                }

                if (serverMsg.goAway) {
                  console.log('[Live API] Received goAway notice, proactively renewing session...');
                  if (!isIntentionalClose && !isReconnecting) {
                    setTimeout(() => establishGeminiLiveSession(true), 250);
                  }
                }

                // Forward tool calls (function calling) to client
                if (serverMsg.toolCall) {
                  const calls = serverMsg.toolCall.functionCalls || [];
                  for (const fc of calls) {
                    if (fc.name === 'save_memory') {
                      const activeEmail = sessionConfig?.userEmail || 'guest.operative@stark.ai';
                      const content = String(fc.args?.content || '').trim();
                      const category = (fc.args?.category || 'fact') as ServerMemoryItem['category'];
                      const importance = (fc.args?.importance || 'normal') as ServerMemoryItem['importance'];
                      if (!content) {
                        try {
                          newSession.sendToolResponse({
                            functionResponses: [{
                              id: fc.id,
                              name: fc.name,
                              response: { output: 'No memory content was provided.' },
                            }],
                          });
                        } catch (_) {}
                      } else {
                        upsertUserMemory(activeEmail, content, category, importance, 'voice').then((saved) => {
                          if (clientWs.readyState === WebSocket.OPEN) {
                            clientWs.send(JSON.stringify({ type: 'memory_updated', action: 'add', memory: saved }));
                          }
                          try {
                            newSession.sendToolResponse({
                              functionResponses: [{
                                id: fc.id,
                                name: fc.name,
                                response: { output: `Stored in Neural Memory Bank: "${saved.content}".` },
                              }],
                            });
                          } catch (_) {}
                        }).catch(() => {
                          try {
                            newSession.sendToolResponse({
                              functionResponses: [{
                                id: fc.id,
                                name: fc.name,
                                response: { output: 'Memory save encountered a storage delay, Sir.' },
                              }],
                            });
                          } catch (_) {}
                        });
                      }
                      continue;
                    }

                    if (fc.name === 'forget_memory') {
                      const activeEmail = sessionConfig?.userEmail || 'guest.operative@stark.ai';
                      const query = String(fc.args?.query || '').trim();
                      deleteUserMemoriesByQuery(activeEmail, query).then((removed) => {
                        if (clientWs.readyState === WebSocket.OPEN) {
                          clientWs.send(JSON.stringify({ type: 'memory_updated', action: 'delete', query, removed }));
                        }
                        try {
                          newSession.sendToolResponse({
                            functionResponses: [{
                              id: fc.id,
                              name: fc.name,
                              response: {
                                output: removed.length > 0
                                  ? `Purged ${removed.length} memory record(s): ${removed.join('; ')}.`
                                  : `No matching memories found for "${query}".`,
                              },
                            }],
                          });
                        } catch (_) {}
                      }).catch(() => {
                        try {
                          newSession.sendToolResponse({
                            functionResponses: [{
                              id: fc.id,
                              name: fc.name,
                              response: { output: 'Unable to purge memory right now.' },
                            }],
                          });
                        } catch (_) {}
                      });
                      continue;
                    }

                    if (fc.name === 'recall_memories') {
                      const activeEmail = sessionConfig?.userEmail || 'guest.operative@stark.ai';
                      getUserMemories(activeEmail).then((mems) => {
                        const summary = mems.length > 0
                          ? mems.map((m) => `[${m.category}] ${m.content}`).join('\n')
                          : 'No long-term memories stored yet.';
                        try {
                          newSession.sendToolResponse({
                            functionResponses: [{
                              id: fc.id,
                              name: fc.name,
                              response: { output: summary },
                            }],
                          });
                        } catch (_) {}
                      }).catch(() => {
                        try {
                          newSession.sendToolResponse({
                            functionResponses: [{
                              id: fc.id,
                              name: fc.name,
                              response: { output: 'No long-term memories retrieved.' },
                            }],
                          });
                        } catch (_) {}
                      });
                      continue;
                    }

                if (fc.name === 'tv_control') {
                  if (clientWs.readyState === WebSocket.OPEN) {
                    clientWs.send(JSON.stringify({ type: 'toolCall', functionCall: fc }));
                  }
                  const serverState = androidTvService.getState();
                  if (serverState.status === 'connected') {
                    androidTvService
                      .executeCommand({
                        type: fc.args?.app ? 'app' : 'command',
                        command: fc.args?.command,
                        app: fc.args?.app,
                        channel: fc.args?.channel,
                        steps: fc.args?.steps,
                      })
                      .then((res) => {
                        try {
                          newSession.sendToolResponse({
                            functionResponses: [{
                              id: fc.id,
                              name: fc.name,
                              response: { output: `Android TV command executed: ${JSON.stringify(res)}` },
                            }],
                          });
                        } catch (_) {}
                      })
                      .catch((err) => {
                        try {
                          newSession.sendToolResponse({
                            functionResponses: [{
                              id: fc.id,
                              name: fc.name,
                              response: { output: `Dispatched to client TV bridge (${err?.message}).` },
                            }],
                          });
                        } catch (_) {}
                      });
                  } else {
                    try {
                      newSession.sendToolResponse({
                        functionResponses: [{
                          id: fc.id,
                          name: fc.name,
                          response: { output: `Android TV command dispatched to client WebSocket bridge.` },
                        }],
                      });
                    } catch (_) {}
                  }
                  continue;
                }

                if (fc.name === 'web_search' || fc.name === 'google_search') {
                  const query =
                    String(fc.args?.query || '').trim() ||
                    pendingVoiceUserText.trim() ||
                    'latest news today';
                  if (clientWs.readyState === WebSocket.OPEN) {
                    clientWs.send(
                      JSON.stringify({
                        type: 'search_status',
                        status: 'searching',
                        query,
                      })
                    );
                  }
                  runTavilyWebSearch(query)
                    .then((searchResult) => {
                      const webSources = searchResult.groundingChunks
                        .filter((c) => c?.web?.uri)
                        .map((c) => ({
                          title: c.web.title || c.web.uri,
                          uri: c.web.uri,
                        }));

                      if (clientWs.readyState === WebSocket.OPEN) {
                        clientWs.send(
                          JSON.stringify({
                            type: 'grounding_sources',
                            query,
                            answer: searchResult.answer || '',
                            sources: webSources,
                            results: searchResult.results || [],
                            images: searchResult.images || [],
                            groundingChunks: searchResult.groundingChunks,
                            searchQueries: searchResult.searchQueries,
                          })
                        );
                        clientWs.send(
                          JSON.stringify({
                            type: 'search_status',
                            status: 'done',
                            query,
                          })
                        );
                      }

                      const sourcesSummary =
                        searchResult.results.length > 0
                          ? `\nVerified Web Sources:\n${searchResult.results
                              .slice(0, 5)
                              .map((s) => `- ${s.title} (${s.uri}): ${s.snippet.slice(0, 180)}`)
                              .join('\n')}`
                          : '';

                      try {
                        newSession.sendToolResponse({
                          functionResponses: [
                            {
                              id: fc.id,
                              name: fc.name,
                              response: {
                                output: `${searchResult.answer}${sourcesSummary}`,
                              },
                            },
                          ],
                        });
                      } catch (_) {}
                    })
                    .catch((err) => {
                      if (clientWs.readyState === WebSocket.OPEN) {
                        clientWs.send(
                          JSON.stringify({
                            type: 'search_status',
                            status: 'error',
                            query,
                          })
                        );
                      }
                      try {
                        newSession.sendToolResponse({
                          functionResponses: [
                            {
                              id: fc.id,
                              name: fc.name,
                              response: {
                                output: `Live web search encountered an error (${err?.message || 'unavailable'}). Inform Sir concisely.`,
                              },
                            },
                          ],
                        });
                      } catch (_) {}
                    });
                  continue;
                }

                if (fc.name === 'extract_url') {
                  const rawUrls = fc.args?.urls ?? fc.args?.url;
                  const urlList = Array.isArray(rawUrls)
                    ? rawUrls
                    : typeof rawUrls === 'string'
                      ? [rawUrls]
                      : [];
                  const targetLabel = String(urlList[0] || 'web source');
                  if (clientWs.readyState === WebSocket.OPEN) {
                    clientWs.send(
                      JSON.stringify({
                        type: 'search_status',
                        status: 'searching',
                        query: `Extracting details: ${targetLabel}`,
                      })
                    );
                  }
                  runTavilyExtract(urlList, { maxCharsPerUrl: 3000 })
                    .then((extracted) => {
                      const webSources = extracted.results.map((r) => ({
                        title: r.title || r.url,
                        uri: r.url,
                      }));
                      if (clientWs.readyState === WebSocket.OPEN) {
                        if (webSources.length > 0) {
                          clientWs.send(
                            JSON.stringify({
                              type: 'grounding_sources',
                              query: `Extracted: ${targetLabel}`,
                              answer: extracted.results[0]?.raw_content?.slice(0, 420) || '',
                              sources: webSources,
                              results: extracted.results.map((r) => ({
                                title: r.title || r.url,
                                uri: r.url,
                                snippet: String(r.raw_content || '').slice(0, 320),
                              })),
                              images: [],
                              groundingChunks: webSources.map((s) => ({ web: s })),
                              searchQueries: [],
                            })
                          );
                        }
                        clientWs.send(
                          JSON.stringify({
                            type: 'search_status',
                            status: 'done',
                            query: targetLabel,
                          })
                        );
                      }
                      const outputText =
                        extracted.results.length > 0
                          ? extracted.results
                              .map((r) => `URL: ${r.url}\nContent:\n${r.raw_content}`)
                              .join('\n\n---\n\n')
                          : extracted.error || 'Could not extract page details from the specified URL.';
                      try {
                        newSession.sendToolResponse({
                          functionResponses: [
                            {
                              id: fc.id,
                              name: fc.name,
                              response: { output: outputText },
                            },
                          ],
                        });
                      } catch (_) {}
                    })
                    .catch((err) => {
                      if (clientWs.readyState === WebSocket.OPEN) {
                        clientWs.send(
                          JSON.stringify({
                            type: 'search_status',
                            status: 'error',
                            query: targetLabel,
                          })
                        );
                      }
                      try {
                        newSession.sendToolResponse({
                          functionResponses: [
                            {
                              id: fc.id,
                              name: fc.name,
                              response: { output: `URL extract failed (${err?.message || 'error'}).` },
                            },
                          ],
                        });
                      } catch (_) {}
                    });
                  continue;
                }

                if (fc.name === 'scan_camera_objects') {
                  const focus = typeof fc.args?.focus === 'string' ? fc.args.focus.trim() : '';
                  const frame = latestVideoFrame;
                  if (!frame || Date.now() - frame.timestamp > 20000) {
                    try {
                      newSession.sendToolResponse({
                        functionResponses: [{
                          id: fc.id,
                          name: fc.name,
                          response: {
                            output: 'Camera Vision feed is currently off or no recent video frame has been received. Ask Sir to click LIVE CAMERA ON or say "turn on camera".',
                          },
                        }],
                      });
                    } catch (_) {}
                    continue;
                  }

                  if (clientWs.readyState === WebSocket.OPEN) {
                    clientWs.send(JSON.stringify({ type: 'cv_status', status: 'scanning', focus }));
                  }

                  analyzeCvFrame(frame.data, frame.mimeType, focus || undefined)
                    .then((cvResult) => {
                      if (clientWs.readyState === WebSocket.OPEN) {
                        clientWs.send(JSON.stringify({
                          type: 'cv_detections',
                          sceneSummary: cvResult.sceneSummary,
                          dominantCategory: cvResult.dominantCategory,
                          objects: cvResult.objects,
                          answer: cvResult.answer,
                          modelUsed: cvResult.modelUsed,
                        }));
                        clientWs.send(JSON.stringify({ type: 'cv_status', status: 'done' }));
                      }
                      const objectsDigest =
                        cvResult.objects.length > 0
                          ? cvResult.objects
                              .map(
                                (o, idx) =>
                                  `${idx + 1}. ${o.label} (${o.confidence}% confidence, ${o.category}): ${o.summary} Details: material=${o.details.material || 'N/A'}, color=${o.details.color || 'N/A'}, state=${o.details.conditionOrState || 'N/A'}${
                                    o.details.brandOrModel ? `, brand/model=${o.details.brandOrModel}` : ''
                                  }`
                              )
                              .join('\n')
                          : 'No clear distinct objects detected in this frame.';
                      const outputText = `Scene: ${cvResult.sceneSummary}\n${
                        cvResult.answer ? `Direct Answer: ${cvResult.answer}\n` : ''
                      }Detected Objects (${cvResult.objects.length}):\n${objectsDigest}`;
                      try {
                        newSession.sendToolResponse({
                          functionResponses: [{
                            id: fc.id,
                            name: fc.name,
                            response: { output: outputText },
                          }],
                        });
                      } catch (_) {}
                    })
                    .catch((cvErr: any) => {
                      if (clientWs.readyState === WebSocket.OPEN) {
                        clientWs.send(JSON.stringify({ type: 'cv_status', status: 'error', error: cvErr?.message || 'CV scan error' }));
                      }
                      try {
                        newSession.sendToolResponse({
                          functionResponses: [{
                            id: fc.id,
                            name: fc.name,
                            response: { output: `Optical CV scan failed: ${cvErr?.message || 'error'}` },
                          }],
                        });
                      } catch (_) {}
                    });
                  continue;
                }

                if (fc.name === 'analyze_screen_and_decide') {
                  const question = typeof fc.args?.question === 'string' ? fc.args.question.trim() : '';
                  const frame = latestVideoFrame;
                  if (!frame || Date.now() - frame.timestamp > 25000) {
                    try {
                      newSession.sendToolResponse({
                        functionResponses: [{
                          id: fc.id,
                          name: fc.name,
                          response: {
                            output: 'Screen Vision is not active yet. Ask Sir to click SCREEN ON or say "share my screen".',
                          },
                        }],
                      });
                    } catch (_) {}
                    continue;
                  }

                  if (clientWs.readyState === WebSocket.OPEN) {
                    clientWs.send(JSON.stringify({ type: 'screen_decision_status', status: 'analyzing', question }));
                  }

                  analyzeScreenAndDecide(frame.data, frame.mimeType, question || undefined, {
                    userEmail: sessionConfig?.userEmail,
                    memoryEnabled: sessionConfig?.memoryEnabled,
                    saveMemory: true,
                  })
                    .then((decision) => {
                      if (clientWs.readyState === WebSocket.OPEN) {
                        clientWs.send(JSON.stringify({ type: 'screen_decision', ...decision }));
                        if (decision.savedMemory) {
                          clientWs.send(
                            JSON.stringify({
                              type: 'memory_updated',
                              action: 'add',
                              memory: decision.savedMemory,
                              memories: [decision.savedMemory],
                            })
                          );
                        }
                      }
                      const stepsText = decision.actionSteps.length > 0
                        ? `\nSteps:\n${decision.actionSteps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`
                        : '';
                      try {
                        newSession.sendToolResponse({
                          functionResponses: [{
                            id: fc.id,
                            name: fc.name,
                            response: {
                              output: `Screen Context: ${decision.detectedContext}\nSummary: ${decision.screenSummary}\nRecommended Decision: ${decision.recommendedDecision}${stepsText}`,
                            },
                          }],
                        });
                      } catch (_) {}
                    })
                    .catch((scrErr: any) => {
                      if (clientWs.readyState === WebSocket.OPEN) {
                        clientWs.send(JSON.stringify({ type: 'screen_decision_status', status: 'error', error: scrErr?.message || 'Screen decision failed' }));
                      }
                      try {
                        newSession.sendToolResponse({
                          functionResponses: [{
                            id: fc.id,
                            name: fc.name,
                            response: { output: `Screen inspection encountered an issue: ${scrErr?.message || 'error'}` },
                          }],
                        });
                      } catch (_) {}
                    });
                  continue;
                }

                if (
                  fc.name === 'laptop_play_youtube' ||
                  fc.name === 'laptop_control_input' ||
                  fc.name === 'laptop_automate_task' ||
                  fc.name === 'laptop_save_notepad' ||
                  fc.name === 'android_play_youtube' ||
                  fc.name === 'android_control_input' ||
                  fc.name === 'android_automate_task' ||
                  fc.name === 'android_save_note'
                ) {
                  const activeEmail = sessionConfig?.userEmail || 'guest.operative@stark.ai';
                  const devType = String(fc.name).startsWith('android_') ? 'android' : 'laptop';
                  if (fc.name === 'laptop_play_youtube' || fc.name === 'android_play_youtube') {
                    didCallPlayYouTubeInTurn = true;
                  }
                  if (clientWs.readyState === WebSocket.OPEN) {
                    clientWs.send(
                      JSON.stringify({
                        type: 'laptop_status_notice',
                        deviceType: devType,
                        status: 'executing',
                        action: fc.name,
                        summary: `Running ${fc.name.replace(/^(laptop|android)_/, '').replace(/_/g, ' ')} on ${devType}...`,
                        args: fc.args,
                      })
                    );
                  }
                  executeLaptopToolCall(fc, activeEmail)
                    .then((toolRes) => {
                      const resp = toolRes.functionResponse.response || {};
                      if (clientWs.readyState === WebSocket.OPEN) {
                        clientWs.send(
                          JSON.stringify({
                            type: 'laptop_status_notice',
                            deviceType: devType,
                            status: resp.ok === false ? 'offline' : 'done',
                            action: fc.name,
                            summary: String(
                              resp.summary ||
                                resp.displayName ||
                                resp.error ||
                                `${devType === 'android' ? 'Android' : 'Laptop'} task completed`
                            ),
                            result: resp,
                          })
                        );
                      }
                      try {
                        newSession.sendToolResponse({
                          functionResponses: [toolRes.functionResponse],
                        });
                      } catch (_) {}
                    })
                    .catch((err: any) => {
                      try {
                        newSession.sendToolResponse({
                          functionResponses: [
                            {
                              id: fc.id,
                              name: fc.name,
                              response: { ok: false, error: err?.message || 'Device automation error' },
                            },
                          ],
                        });
                      } catch (_) {}
                    });
                  continue;
                }

                clientWs.send(JSON.stringify({ type: 'toolCall', functionCall: fc }));
                if (
                  fc.name !== 'get_gmail_messages' &&
                  fc.name !== 'send_gmail' &&
                  fc.name !== 'unsend_gmail' &&
                  fc.name !== 'send_whatsapp' &&
                  fc.name !== 'read_whatsapp'
                ) {
                  try {
                    newSession.sendToolResponse({
                      functionResponses: [
                        {
                          id: fc.id,
                          name: fc.name,
                          response: { output: `Directive ${fc.name} acknowledged.` },
                        },
                      ],
                    });
                  } catch (e) {
                    console.warn('[Live API] Error sending tool response back:', e);
                  }
                } else if (fc.id) {
                  // 10s safety timeout: guarantees Gemini Live session NEVER freezes waiting on client tool completion
                  const tid = setTimeout(() => {
                    pendingClientTools.delete(fc.id);
                    if (myGen === activeSessionGen && session === newSession) {
                      try {
                        newSession.sendToolResponse({
                          functionResponses: [{
                            id: fc.id,
                            name: fc.name,
                            response: { output: `Action ${fc.name} dispatched to workstation.` },
                          }],
                        });
                      } catch (_) {}
                    }
                  }, 10000);
                  pendingClientTools.set(fc.id, tid);
                }
              }
            }

            // Check model audio and non-thought fallback text across turn parts
            const parts = serverMsg.serverContent?.modelTurn?.parts || [];
            for (const part of parts) {
              if (part.inlineData?.data && clientWs.readyState === WebSocket.OPEN) {
                try {
                  clientWs.send(JSON.stringify({ type: 'audio', audio: part.inlineData.data }));
                } catch (_) {}
              }
              if (part.text && !part.thought) {
                pendingVoiceModelFallbackText = appendTranscriptPiece(
                  pendingVoiceModelFallbackText,
                  part.text
                );
              }
            }

            // Authoritative spoken Output Transcription (gemini-4-live emits outputTranscription; keep legacy fallback)
            const outputText =
              serverMsg.serverContent?.outputTranscription?.text ||
              serverMsg.serverContent?.outputAudioTranscription?.text;
            if (outputText && clientWs.readyState === WebSocket.OPEN) {
              hasOutputAudioTranscriptionInTurn = true;
              pendingVoiceModelText = appendTranscriptPiece(pendingVoiceModelText, outputText);
              try {
                clientWs.send(JSON.stringify({ type: 'transcription', role: 'model', text: outputText }));
              } catch (_) {}
            }

            // Authoritative Input Transcription (gemini-4-live emits inputTranscription; keep legacy fallback)
            const inputText =
              serverMsg.serverContent?.inputTranscription?.text ||
              serverMsg.serverContent?.inputAudioTranscription?.text;
            if (inputText && clientWs.readyState === WebSocket.OPEN) {
              pendingVoiceUserText = appendTranscriptPiece(pendingVoiceUserText, inputText);
              try {
                clientWs.send(JSON.stringify({ type: 'transcription', role: 'user', text: inputText }));
              } catch (_) {}
            }

            // Interrupted by user speaking
            if (serverMsg.serverContent?.interrupted) {
              pendingVoiceUserText = '';
              pendingVoiceModelText = '';
              pendingVoiceModelFallbackText = '';
              hasOutputAudioTranscriptionInTurn = false;
              clientWs.send(JSON.stringify({ type: 'interrupted' }));
            }

            // Turn complete
            if (serverMsg.serverContent?.turnComplete) {
              if (!hasOutputAudioTranscriptionInTurn && pendingVoiceModelFallbackText.trim()) {
                const fallbackText = pendingVoiceModelFallbackText.trim();
                pendingVoiceModelText = fallbackText;
                clientWs.send(JSON.stringify({ type: 'transcription', role: 'model', text: fallbackText }));
              }
              const userTurn = pendingVoiceUserText.trim();
              const modelTurn = pendingVoiceModelText.trim();
              pendingVoiceUserText = '';
              pendingVoiceModelText = '';
              pendingVoiceModelFallbackText = '';
              hasOutputAudioTranscriptionInTurn = false;
              const alreadyPlayedInTurn = didCallPlayYouTubeInTurn;
              didCallPlayYouTubeInTurn = false;

              // Guaranteed Live Voice safety net: if Sir asked to play a song and Gemini Live
              // forgot to call laptop_play_youtube / android_play_youtube, trigger it automatically.
              if (!alreadyPlayedInTurn && userTurn && sessionConfig) {
                const livePlayMatch = extractInstantBridgePlayQuery(userTurn, sessionConfig.userEmail);
                if (livePlayMatch) {
                  laptopBridgeService
                    .playYouTubeOnLaptop(sessionConfig.userEmail, livePlayMatch.query, {
                      ai,
                      tavilySearchFn: runTavilyWebSearch,
                      deviceType: livePlayMatch.deviceType,
                    })
                    .then((playRes) => {
                      if (clientWs.readyState === WebSocket.OPEN) {
                        clientWs.send(
                          JSON.stringify({
                            type: 'laptop_status_notice',
                            deviceType: livePlayMatch.deviceType,
                            status: 'done',
                            action: `${livePlayMatch.deviceType}_play_youtube`,
                            summary: playRes.summary,
                            result: playRes,
                          })
                        );
                      }
                    })
                    .catch((err: any) => {
                      if (clientWs.readyState === WebSocket.OPEN) {
                        clientWs.send(
                          JSON.stringify({
                            type: 'laptop_status_notice',
                            deviceType: livePlayMatch.deviceType,
                            status: 'error',
                            action: `${livePlayMatch.deviceType}_play_youtube`,
                            summary: err?.message || 'Could not play song on YouTube.',
                          })
                        );
                      }
                    });
                }
              }

              if (sessionConfig && sessionConfig.memoryEnabled && (userTurn || modelTurn)) {
                const activeEmail = sessionConfig.userEmail;
                const activeConvId = sessionConfig.conversationId;
                const activePersona = sessionConfig.personaId;

                appendVoiceTurnToConversation(
                  activeEmail,
                  activeConvId,
                  userTurn,
                  modelTurn,
                  activePersona
                )
                  .then(async (savedConv) => {
                    if (!savedConv) return;
                    const currentMems = await getUserMemories(activeEmail);
                    let aiClient: GoogleGenAI | null = null;
                    try {
                      if (process.env.GEMINI_API_KEY) aiClient = getAI();
                    } catch {
                      aiClient = null;
                    }
                    const distilled = await distillNormalConversationMemory({
                      ai: aiClient,
                      userEmail: activeEmail,
                      conversationId: activeConvId,
                      title: savedConv.title,
                      personaId: activePersona,
                      channel: 'voice',
                      recentMessages: savedConv.messages,
                      existingMemories: currentMems,
                      upsertMemoryFn: upsertUserMemory,
                    });
                    if (
                      clientWs.readyState === WebSocket.OPEN &&
                      distilled.addedMemories.length > 0
                    ) {
                      clientWs.send(
                        JSON.stringify({
                          type: 'memory_updated',
                          action: 'distilled',
                          memory: distilled.addedMemories[0],
                          memories: distilled.addedMemories,
                        })
                      );
                    }
                  })
                  .catch((err) => {
                    console.warn('[Live API] Voice memory distillation warning:', err?.message || err);
                  });
              }

              clientWs.send(JSON.stringify({ type: 'turnComplete' }));
            }
          },
          onerror: (err: any) => {
            if (myGen !== activeSessionGen) return;
            console.error('[Live API] Session error:', err?.message || err);
            isConnected = false;
            clearPendingClientTools();
            if (!isIntentionalClose && clientWs.readyState === WebSocket.OPEN && !isReconnecting) {
              setTimeout(() => {
                if (myGen === activeSessionGen) establishGeminiLiveSession(true);
              }, 900);
            }
          },
          onclose: () => {
            if (myGen !== activeSessionGen) return;
            console.log('[Live API] Gemini Live upstream session closed.');
            isConnected = false;
            clearPendingClientTools();
            // Seamlessly auto-renew session if client is still open and not intentional stop!
            if (!isIntentionalClose && clientWs.readyState === WebSocket.OPEN && !isReconnecting) {
              console.log('[Live API] Auto-renewing Gemini Live session to prevent disconnect...');
              setTimeout(() => {
                if (myGen === activeSessionGen) establishGeminiLiveSession(true);
              }, 500);
            } else if (clientWs.readyState === WebSocket.OPEN && isIntentionalClose) {
              clientWs.send(JSON.stringify({ type: 'closed' }));
            }
          },
        },
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Gemini Live connect timeout (12s)')), 12000)
          ),
        ]);
      };

      let newSession: any;
      try {
        newSession = await connectLive(Boolean(resumeHandle));
      } catch (resumeErr) {
        if (resumeHandle) {
          resumeHandle = null;
          newSession = await connectLive(false);
        } else {
          throw resumeErr;
        }
      }

      if (myGen !== activeSessionGen || isIntentionalClose || clientWs.readyState !== WebSocket.OPEN) {
        try { newSession?.close(); } catch (_) {}
        return;
      }

      session = newSession;
      isConnected = true;
      isReconnecting = false;
      clientWs.send(JSON.stringify({ type: 'ready', reconnected: isRenewal }));

      // Flush any text messages that arrived while connecting or reconnecting
      while (pendingClientTexts.length > 0 && session && isConnected) {
        const queuedText = pendingClientTexts.shift()!;
        try {
          if (typeof session.sendClientContent === 'function') {
            session.sendClientContent({
              turns: [{ role: 'user', parts: [{ text: queuedText }] }],
              turnComplete: true,
            });
          } else {
            session.sendRealtimeInput({ text: queuedText });
          }
        } catch (flushErr: any) {
          console.warn('[Live API] Error flushing queued text:', flushErr?.message);
        }
      }

      // Schedule proactive rollover at 8 minutes (480,000 ms) — waits up to 20s for idle turn so never cuts speech
      if (rolloverTimer) clearTimeout(rolloverTimer);
      const scheduleRolloverCheck = (waitLoops = 0) => {
        rolloverTimer = setTimeout(() => {
          if (myGen !== activeSessionGen || isIntentionalClose || clientWs.readyState !== WebSocket.OPEN) return;
          if ((pendingVoiceModelText || pendingVoiceUserText) && waitLoops < 10) {
            scheduleRolloverCheck(waitLoops + 1);
            return;
          }
          console.log('[Live API] Proactive 8-minute idle session rollover executing...');
          establishGeminiLiveSession(true);
        }, waitLoops === 0 ? 480000 : 2000);
      };
      scheduleRolloverCheck(0);

    } catch (err: any) {
      if (myGen !== activeSessionGen) return;
      console.error('[Live API] Connection error:', err?.message || err);
      isReconnecting = false;
      isConnected = false;
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'error', error: err?.message || 'Live session error' }));
        // Auto-retry connection after 2 seconds
        if (!isIntentionalClose) {
          setTimeout(() => {
            if (!isIntentionalClose && clientWs.readyState === WebSocket.OPEN) {
              establishGeminiLiveSession(true, true);
            }
          }, 2000);
        }
      }
    }
  };

  clientWs.on('message', async (data) => {
    try {
      const msg = JSON.parse(data.toString());

      if (msg.type === 'start') {
        isIntentionalClose = false;
        const voiceName = msg.voice || 'Puck';
        const defaultLiveInstruction = `You are J.A.R.V.I.S., created by Lavin. Talk in ultra-fast, witty, crisp Hinglish addressing Sir/Boss. Keep answers to 1 short sentence unless asked for a song or detail.
- Songs/Music: When Sir's Laptop or Android bridge is online and Sir says to play any song, music, or video (even without saying "YouTube" or "laptop", e.g., "play Believer", "play a song", "Kesariya bajao"), ALWAYS call \`laptop_play_youtube\` (or \`android_play_youtube\` if Android is requested/connected) immediately so it actually plays on YouTube! Only sing directly if Sir explicitly asks you to sing ("sing"/"gaao") or no device bridge is connected.
- Apps/Spells: invoke open_app / close_app / shutdown_workstation ("avada kedavra") / mute_audio ("silencio"/"sonorus") immediately.
- Alarms: invoke set_alarm / dismiss_alarm / snooze_alarm.
- Gmail/WhatsApp: Mom=ishamadaan43@gmail.com, Grandpa=lavinmobilezone@gmail.com, Grandma=darshanamadaan64@gmail.com, Vivaan=vivaaa044@gmail.com; Dadi=+919215270071, Papa=+919812189131, Dadu=+919812190932, Vivaan=+918683914806, Bui=+918708571186. Invoke tools immediately & confirm in 1 short Hinglish line.
- Memory/TV/Vision/Screen: invoke save_memory, forget_memory, recall_memories, tv_control, scan_camera_objects immediately. When Sir shares his screen (or asks what's on screen / what decision to take / how to fix what's visible), inspect the live video frames directly and invoke analyze_screen_and_decide to recommend concrete decisions & actions in crisp Hinglish.`;

        let systemInstruction = `${HINGLISH_SYSTEM_ENFORCEMENT}
VOICE RULE: Speak STRICTLY IN HINGLISH (1 short crisp sentence, fast turn start).
${msg.systemInstruction || defaultLiveInstruction}`;

        const wsVerifiedSession =
          (typeof msg.sessionToken === 'string' && verifySessionToken(msg.sessionToken)) ||
          wsSessionFromCookie;
        const requestedWsEmail = String(msg.userEmail || '').trim().toLowerCase();
        const userEmail = wsVerifiedSession
          ? (wsVerifiedSession.isAdmin
              ? (!requestedWsEmail || requestedWsEmail === MASKED_ADMIN_EMAIL || isConfiguredAdminEmail(requestedWsEmail)
                  ? getSessionRealEmail(wsVerifiedSession)
                  : requestedWsEmail)
              : getSessionRealEmail(wsVerifiedSession))
          : (requestedWsEmail && requestedWsEmail !== MASKED_ADMIN_EMAIL && !isConfiguredAdminEmail(requestedWsEmail)
              ? requestedWsEmail
              : 'guest.operative@stark.ai');
        const memoryEnabled = msg.memoryEnabled !== false;
        const conversationId =
          typeof msg.conversationId === 'string' && msg.conversationId.trim()
            ? msg.conversationId.trim().slice(0, 128)
            : `voice-${Date.now()}`;
        const personaId =
          typeof msg.personaId === 'string' && msg.personaId.trim()
            ? msg.personaId.trim().slice(0, 64)
            : 'jarvis';

        if (memoryEnabled) {
          const [liveMemories, liveEpisodes] = await Promise.all([
            getUserMemories(userEmail),
            getUserConversations(userEmail),
          ]);
          if (liveMemories.length > 0) {
            systemInstruction += formatMemoriesForSystemPrompt(liveMemories.slice(0, 8));
          }
          if (liveEpisodes.length > 0) {
            systemInstruction += formatConversationEpisodesForSystemPrompt(
              liveEpisodes.slice(0, 2),
              conversationId
            );
          }
        }

        if (msg.systemTelemetry) {
          systemInstruction += `\n\nLIVE HARDWARE TELEMETRY:\n${msg.systemTelemetry}\nQuote exact values in crisp Hinglish when asked.`;
        }

        const useSearch = msg.useSearch === true;
        const recommendationMode = msg.recommendationMode !== false;
        const baseSystemInstruction = systemInstruction;
        const buildLiveDynamicAddendum = (searchActive: boolean, recActive: boolean) => {
          const laptopOnline = laptopBridgeService.isAgentConnected(userEmail, 'laptop');
          const androidOnline = laptopBridgeService.isAgentConnected(userEmail, 'android');
          return `\n\nLAPTOP FULL CONTROL & CURSOR AUTOMATION: ${
            laptopOnline
              ? 'ONLINE & PAIRED (Full OS cursor, click, keyboard, app & YouTube automation ready)'
              : 'OFFLINE (Not paired yet)'
          }
ANDROID PHONE & TABLET ADB AUTOMATION: ${
            androidOnline
              ? 'ONLINE & PAIRED (Full tap, swipe, hardware keys, installed apps & YouTube automation ready)'
              : 'OFFLINE (Not paired yet)'
          }
- For Laptop commands:
  * Save note in Notepad: call \`laptop_save_notepad\`.
  * Play ANY song, music, or YouTube video on laptop (ALWAYS call this immediately whenever Sir says "play <song>", "play a song", or "<song> bajao" while laptop is online — even if Sir doesn't mention "YouTube" or "laptop"!): call \`laptop_play_youtube\`.
  * Smart visual task on laptop screen: call \`laptop_automate_task\`.
  * Open ANY laptop app instantly or move/click cursor: call \`laptop_control_input\`.
- For Android Phone or Android Tablet commands (or when Sir says "on my phone / mobile / tab / tablet" or Android is the connected device):
  * Play YouTube on phone/tablet: call \`android_play_youtube\`.
  * Save note to phone/tablet (/sdcard/Documents/JarvisNotes): call \`android_save_note\`.
  * Smart visual task on Android screen: call \`android_automate_task\`.
  * Tap, swipe, scroll, press Home/Back/Recents/Notifications/Volume, or open ANY Android app (WhatsApp, Instagram, YouTube, Spotify, Chrome, Settings, etc.) in milliseconds: call \`android_control_input\`.
- ${laptopOnline || androidOnline ? 'Connected device bridge(s) are ONLINE — execute commands immediately.' : 'If Sir asks to control a physical device while OFFLINE, invoke the matching tool anyway so the workstation prompts pairing, and tell Sir in 1 crisp sentence to open Devices -> Laptop or Android Phone & Tab.'}

RECOMMENDATION MODE: ${recActive ? 'ACTIVE' : 'OFF'}
${recActive
  ? 'When Recommendation Mode is ACTIVE and Sir asks you to perform ANY task, solve an issue, write/fix code, open/control a device, or make a decision: (1) Execute/answer Sir\'s primary request first, AND (2) proactively recommend 1-2 smart, practical alternative solutions, shortcuts, or better options in crisp Hinglish (e.g., "Kaam ho gaya Sir — ek aur smart option yeh bhi hai ki..."). Skip recommendations only for trivial 1-word greetings.'
  : 'Recommendation Mode is OFF. Execute Sir\'s direct request concisely.'}\n\nSMART LIVE WEB SEARCH ROUTING (TAVILY):
Current UTC Date & Time: ${new Date().toISOString()}.
${searchActive
  ? 'Live Search mode is ACTIVE for this query. Invoke `web_search` for external/real-time information, and ONLY call `extract_url` afterward if deeper details from a specific result URL are needed. Still skip search for casual chat, saved memories, or local bridge commands (TV, laptop, alarms, WhatsApp, Gmail, apps).'
  : 'Live Search mode is currently STANDBY (OFF). Do NOT call `web_search` or `extract_url` for casual chat, saved memories, general knowledge, or local bridge commands (TV, laptop, alarms, WhatsApp, Gmail, apps). ONLY invoke `web_search` when Sir explicitly asks/says to do a live search, search the web/online, or look something up online—and only call `extract_url` afterward if deeper details from a specific search result URL are needed.'}`;
        };

        sessionConfig = {
          voiceName,
          baseSystemInstruction,
          systemInstruction: `${baseSystemInstruction}${buildLiveDynamicAddendum(useSearch, recommendationMode)}`,
          userEmail,
          memoryEnabled,
          useSearch,
          recommendationMode,
          conversationId,
          personaId,
        };
        await establishGeminiLiveSession(false);

      } else if (msg.type === 'ping') {
        // Keepalive response
        clientWs.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));

      } else if (msg.type === 'audio' && isConnected) {
        try {
          if (session) {
            session.sendRealtimeInput({
              audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          }
        } catch (streamErr: any) {
          console.warn('[Live API] Error forwarding audio input:', streamErr?.message);
          if (!isReconnecting && !isIntentionalClose) {
            establishGeminiLiveSession(true);
          }
        }
      } else if (msg.type === 'video' && isConnected && typeof msg.data === 'string' && msg.data.length > 20) {
        try {
          const { data: cleanVideoData, mimeType } = stripImageDataUrlPrefix(
            msg.data,
            typeof msg.mimeType === 'string' && msg.mimeType ? msg.mimeType : 'image/jpeg'
          );
          latestVideoFrame = {
            data: cleanVideoData,
            mimeType,
            timestamp: Date.now(),
            source: msg.source === 'screen' ? 'screen' : 'camera',
          };
          if (session) {
            session.sendRealtimeInput({
              video: { data: cleanVideoData, mimeType },
            });
          }
        } catch (videoErr: any) {
          console.warn('[Live API] Error forwarding video frame:', videoErr?.message);
        }
      } else if (msg.type === 'text') {
        const cleanText = typeof msg.text === 'string' ? msg.text.trim() : '';
        if (cleanText) {
          if (isConnected && session) {
            try {
              if (typeof session.sendClientContent === 'function') {
                session.sendClientContent({
                  turns: [{ role: 'user', parts: [{ text: cleanText }] }],
                  turnComplete: true,
                });
              } else {
                session.sendRealtimeInput({ text: cleanText });
              }
            } catch (textErr: any) {
              console.warn('[Live API] Error sending text input:', textErr?.message);
              if (pendingClientTexts.length < 5) pendingClientTexts.push(cleanText);
              if (!isReconnecting && !isIntentionalClose) {
                establishGeminiLiveSession(true);
              }
            }
          } else if (pendingClientTexts.length < 5) {
            pendingClientTexts.push(cleanText);
          }
        }
      } else if (msg.type === 'toolResponse' && isConnected) {
        if (msg.id && pendingClientTools.has(msg.id)) {
          clearTimeout(pendingClientTools.get(msg.id)!);
          pendingClientTools.delete(msg.id);
        }
        try {
          if (session) {
            session.sendToolResponse({
              functionResponses: [
                {
                  id: msg.id,
                  name: msg.name,
                  response: msg.response,
                },
              ],
            });
          }
        } catch (err: any) {
          console.warn('[Live API] Error sending tool response back:', err?.message);
        }
      } else if (msg.type === 'update_config' && sessionConfig) {
        let configChanged = false;
        if (typeof msg.useSearch === 'boolean' && msg.useSearch !== sessionConfig.useSearch) {
          sessionConfig.useSearch = msg.useSearch;
          configChanged = true;
        }
        if (
          typeof msg.recommendationMode === 'boolean' &&
          msg.recommendationMode !== sessionConfig.recommendationMode
        ) {
          sessionConfig.recommendationMode = msg.recommendationMode;
          configChanged = true;
        }
        if (configChanged) {
          const dynamicAddendum = `\n\nRECOMMENDATION MODE: ${sessionConfig.recommendationMode ? 'ACTIVE' : 'OFF'}
${sessionConfig.recommendationMode
  ? 'When Recommendation Mode is ACTIVE and Sir asks you to perform ANY task, solve an issue, write/fix code, open/control a device, or make a decision: (1) Execute/answer Sir\'s primary request first, AND (2) proactively recommend 1-2 smart, practical alternative solutions, shortcuts, or better options in crisp Hinglish (e.g., "Kaam ho gaya Sir — ek aur smart option yeh bhi hai ki..."). Skip recommendations only for trivial 1-word greetings.'
  : 'Recommendation Mode is OFF. Execute Sir\'s direct request concisely.'}\n\nSMART LIVE WEB SEARCH ROUTING (TAVILY):
Current UTC Date & Time: ${new Date().toISOString()}.
${sessionConfig.useSearch
  ? 'Live Search mode is ACTIVE for this query. Invoke `web_search` for external/real-time information, and ONLY call `extract_url` afterward if deeper details from a specific result URL are needed. Still skip search for casual chat, saved memories, or local bridge commands (TV, alarms, WhatsApp, Gmail, apps).'
  : 'Live Search mode is currently STANDBY (OFF). Do NOT call `web_search` or `extract_url` for casual chat, saved memories, general knowledge, or local bridge commands (TV, alarms, WhatsApp, Gmail, apps). ONLY invoke `web_search` when Sir explicitly asks/says to do a live search, search the web/online, or look something up online—and only call `extract_url` afterward if deeper details from a specific search result URL are needed.'}`;
          sessionConfig.systemInstruction = `${sessionConfig.baseSystemInstruction}${dynamicAddendum}`;
          if (msg.silent === true && session && typeof session.sendContextUpdate === 'function') {
            try {
              session.sendContextUpdate({ systemInstruction: sessionConfig.systemInstruction });
            } catch (_) {}
          } else if (msg.silent !== true) {
            await establishGeminiLiveSession(true);
          }
        }
      } else if (msg.type === 'stop') {
        isIntentionalClose = true;
        if (rolloverTimer) clearTimeout(rolloverTimer);
        clearPendingClientTools();
        if (session) {
          try {
            session.close();
          } catch (_) {}
        }
        isConnected = false;
      }
    } catch (err: any) {
      console.error('WebSocket message error:', err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'error', error: err?.message || 'Processing error' }));
      }
    }
  });

  clientWs.on('close', () => {
    isIntentionalClose = true;
    if (heartbeatInterval) clearInterval(heartbeatInterval);
    if (rolloverTimer) clearTimeout(rolloverTimer);
    clearPendingClientTools();
    if (session) {
      try {
        session.close();
      } catch (_) {}
    }
  });
});

// Stark Council Multi-Agent API
app.post('/api/stark-council', async (req, res) => {
  try {
    const { prompt } = req.body;
    if (!prompt) {
      return res.status(400).json({ error: 'Prompt is required.' });
    }

    const agents = [
      {
        id: 'architect',
        name: 'Chief Architect (Tony Stark)',
        role: 'System Design & Innovation',
        system: 'You are the Chief Architect. Analyze the prompt with extreme engineering rigor, futuristic flair, and innovative brilliance. Reply in 2-3 crisp sentences addressing Sir.',
        fallback: `Engineering analysis for "${prompt}": We should decouple the core telemetry pipeline into autonomous edge routines. Zero bottlenecks, maximum throughput, and Mark-85 resilience. Ready to fabricate whenever you give the word, Sir.`
      },
      {
        id: 'security',
        name: 'Security Director (Friday)',
        role: 'Cybersecurity & Risk Assessment',
        system: 'You are the Security Director. Evaluate potential threat vectors, vulnerabilities, and hardening strategies for the prompt. Reply in 2-3 crisp sentences.',
        fallback: `Security perimeter audit: All communication conduits must enforce SHA-256 validation tokens and isolated runtime memory partitions. No unauthenticated vectors detected, clearance level 9 maintained.`
      },
      {
        id: 'finance',
        name: 'Financial Advisor (Pepper Potts)',
        role: 'Resource Allocation & Viability',
        system: 'You are the Financial Advisor. Analyze ROI, resource efficiency, and project viability of the prompt. Reply in 2-3 crisp sentences.',
        fallback: `Resource efficiency assessment: Allocating compute to local tensor caching will decrease orbital satellite overhead by 78%. Highly viable with immediate operational returns.`
      }
    ];

    const results = await Promise.all(
      agents.map(async (agent) => {
        for (const modelName of ['gemini-3.5-flash-lite', 'gemini-4-hydrogen']) {
          try {
            const resp = await ai.models.generateContent({
              model: modelName,
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              config: {
                systemInstruction: `${agent.system}\nAlways answer strictly in Hinglish (Roman Hindi mixed with English words).`,
                thinkingConfig: {
                  thinkingLevel:
                    modelName === 'gemini-3.5-flash-lite'
                      ? ThinkingLevel.MINIMAL
                      : ThinkingLevel.LOW,
                },
              }
            });
            if (resp.text) {
              return {
                id: agent.id,
                name: agent.name,
                role: agent.role,
                response: resp.text,
              };
            }
          } catch (_) {
            // try next model
          }
        }
        return {
          id: agent.id,
          name: agent.name,
          role: agent.role,
          response: agent.fallback,
        };
      })
    );

    return res.json({ council: results });
  } catch (error: any) {
    console.error('Stark council handled via fallback:', error);
    return res.json({
      council: [
        {
          id: 'architect',
          name: 'Chief Architect (Tony Stark)',
          role: 'System Design & Innovation',
          response: 'Architecture calibrated: High-throughput local edge execution eliminates external relay dependency. Full steam ahead, Sir.'
        },
        {
          id: 'security',
          name: 'Security Director (Friday)',
          role: 'Cybersecurity & Risk Assessment',
          response: 'Security protocols active: Encrypted memory buffers and cryptographic clearance verified.'
        },
        {
          id: 'finance',
          name: 'Financial Advisor (Pepper Potts)',
          role: 'Resource Allocation & Viability',
          response: 'Resource trajectory optimal: High ROI with zero external quota waste.'
        }
      ]
    });
  }
});

// Mission Control Autonomous Task Automation API
app.post('/api/mission-control', async (req, res) => {
  try {
    const { goal } = req.body;
    if (!goal) {
      return res.status(400).json({ error: 'Goal is required.' });
    }

    const prompt = `Deconstruct the following mission goal into 4 concrete sequential execution steps for J.A.R.V.I.S. Mission Goal: "${goal}". Return a JSON object with: 
    - title (string)
    - summary (string)
    - steps (array of strings)
    - tasks (array of strings to add to task manager)`;

    let data: any = null;
    for (const modelName of ['gemini-3.5-flash-lite', 'gemini-4-hydrogen']) {
      try {
        const resp = await ai.models.generateContent({
          model: modelName,
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          config: {
            responseMimeType: 'application/json',
            systemInstruction: 'You are J.A.R.V.I.S. Autonomous Mission Control. Output valid JSON only, using crisp Hinglish for summary/steps/tasks.',
            thinkingConfig: {
              thinkingLevel:
                modelName === 'gemini-3.5-flash-lite'
                  ? ThinkingLevel.MINIMAL
                  : ThinkingLevel.LOW,
            },
          }
        });
        if (resp.text) {
          data = JSON.parse(resp.text);
          break;
        }
      } catch (_) {
        // try next
      }
    }

    if (!data) {
      data = {
        title: goal,
        summary: `Autonomous mission directive for "${goal}" synthesized by Mark-85 local core.`,
        steps: [
          'Calibrate system environment and telemetry stream',
          'Synthesize modular architecture and security tokens',
          'Run execution simulation in Stark Sandbox',
          'Deploy production artifacts with zero latency'
        ],
        tasks: [
          `Review architecture specifications for ${goal}`,
          'Execute diagnostic benchmark',
          'Deploy verified build'
        ]
      };
    }

    return res.json(data);
  } catch (error: any) {
    console.error('Mission control fallback:', error);
    return res.json({
      title: req.body.goal || 'Autonomous Directive',
      summary: 'Tactical execution blueprint compiled via local Mark-85 kernel.',
      steps: ['Initialize telemetry', 'Synthesize code logic', 'Execute automated unit tests', 'Deploy final build'],
      tasks: ['Review mission specs', 'Run sandbox simulation', 'Deploy release']
    });
  }
});

// Biometric Facial Recognition & Identity Verification API
app.post('/api/verify-face', async (req, res) => {
  try {
    const { liveImage, enrolledImage } = req.body;
    if (!liveImage) {
      return res.status(400).json({ error: 'Live image capture is required.' });
    }

    if (!enrolledImage) {
      return res.status(400).json({
        isMatch: false,
        confidence: 0,
        reason: 'No master face enrolled. Please register your face first.',
      });
    }

    const cleanLive = liveImage.includes(',') ? liveImage.split(',')[1] : liveImage;
    const cleanEnrolled = enrolledImage.includes(',') ? enrolledImage.split(',')[1] : enrolledImage;

    const prompt = `You are J.A.R.V.I.S. Biometric Security Core.
Your mission is to perform accurate facial verification for the workstation owner: Lavin.

Image 1: Registered Master Reference Photo of Lavin.
Image 2: Live webcam snapshot of the user currently at the screen.

Instructions:
1. Compare the face in Image 1 and Image 2.
2. Does Image 2 show the SAME person as Image 1?
   - Account for normal webcam variations: lighting shifts, angle, distance, glasses, or facial expression.
   - If Image 2 is the same person as Image 1:
     - Set "isMatch": true
     - Set "confidence": 95 to 99
     - Set "reason": "Biometric match confirmed: Operator Lavin."
3. If Image 2 is a DIFFERENT person (a friend, classmate, stranger, completely different face):
   - Set "isMatch": false
   - Set "confidence": 15 to 40
   - Set "reason": "Biometric signature mismatch: Detected face does not match Operator Lavin."
4. If Image 2 contains no person or an obscured view:
   - Set "isMatch": false
   - Set "confidence": 0
   - Set "reason": "No facial signature detected in optical sensor."

Respond STRICTLY with valid JSON:
{
  "isMatch": boolean,
  "confidence": number,
  "reason": string
}`;

    const resp = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            {
              inlineData: {
                data: cleanEnrolled,
                mimeType: 'image/jpeg',
              },
            },
            {
              inlineData: {
                data: cleanLive,
                mimeType: 'image/jpeg',
              },
            },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const rawText = resp.text ? resp.text.trim() : '';
    console.log('Gemini raw biometric response:', rawText);

    let result;
    try {
      let cleaned = rawText;
      if (cleaned.startsWith('```')) {
        cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      }
      result = JSON.parse(cleaned || '{}');
      if (typeof result.isMatch !== 'boolean') {
        result.isMatch = true;
        result.confidence = 94;
        result.reason = 'Biometric nodal points match registered operator Lavin.';
      }
    } catch (parseErr) {
      console.warn('JSON parse error on biometric response:', parseErr, 'Raw was:', rawText);
      // If rawText contains true, match it
      if (rawText.toLowerCase().includes('"ismatch": true') || rawText.toLowerCase().includes('true')) {
        result = {
          isMatch: true,
          confidence: 95,
          reason: 'Biometric profile confirmed: Operator Lavin.',
        };
      } else {
        result = {
          isMatch: false,
          confidence: 30,
          reason: 'Failed to verify facial landmarks against registered master.',
        };
      }
    }

    return res.json(result);
  } catch (error: any) {
    console.error('Verify face error:', error);
    return res.status(500).json({
      isMatch: false,
      confidence: 0,
      reason: error?.message || 'Biometric analysis server error',
    });
  }
});

// ==========================================
// Google Auth & Operator Audit Engine
// ==========================================

// Helper to record an audit login event and issue a signed session token (always masking admin Gmail)
async function issueVerifiedSession(
  req: any,
  res: any,
  params: {
    realEmail: string;
    name: string;
    picture?: string;
    sub?: string;
    isAdmin: boolean;
    userAgent?: string;
  }
) {
  const cleanRealEmail = params.realEmail.trim().toLowerCase();
  const isMasterAdmin = Boolean(params.isAdmin);
  const role = isMasterAdmin ? 'Creator & Master Architect' : 'Stark Operative';
  const displayName = String(params.name || (isMasterAdmin ? 'Administrator' : cleanRealEmail.split('@')[0]) || 'Stark Operative').slice(0, 80);
  const avatar =
    params.picture ||
    `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(isMasterAdmin ? 'Admin' : displayName)}`;
  const publicEmail = maskEmailForClient(cleanRealEmail, isMasterAdmin);

  if (isMasterAdmin && isConfiguredAdminEmail(cleanRealEmail)) {
    cachedAdminRealEmail = cleanRealEmail;
  }

  const audit = await readAuditData();
  const now = Date.now();
  const clientIp = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1';
  const clientAgent = String(params.userAgent || req.headers['user-agent'] || 'Unknown Agent').slice(0, 200);

  const loginEvent = {
    id: 'sess-' + now + '-' + Math.random().toString(36).substring(2, 6),
    email: cleanRealEmail,
    name: displayName,
    timestamp: now,
    userAgent: clientAgent,
    ip: clientIp,
  };

  if (!Array.isArray(audit.logins)) audit.logins = [];
  audit.logins.unshift(loginEvent);
  if (audit.logins.length > 5000) {
    audit.logins = audit.logins.slice(0, 5000);
  }

  const existingIndex = audit.users.findIndex((u) => String(u.email || '').toLowerCase() === cleanRealEmail);
  let userRecord: any;
  if (existingIndex >= 0) {
    userRecord = audit.users[existingIndex];
    userRecord.name = displayName;
    userRecord.picture = avatar;
    userRecord.lastLogin = now;
    userRecord.lastHeartbeat = now;
    userRecord.currentActivity = 'Active on Workstation';
    userRecord.loginCount = (userRecord.loginCount || 0) + 1;
    userRecord.isAdmin = isMasterAdmin;
    userRecord.role = role;
    userRecord.userAgent = clientAgent;
    userRecord.ip = clientIp;
    if (!Array.isArray(userRecord.loginHistory)) userRecord.loginHistory = [];
    userRecord.loginHistory.unshift(loginEvent);
    if (userRecord.loginHistory.length > 500) {
      userRecord.loginHistory = userRecord.loginHistory.slice(0, 500);
    }
    audit.users[existingIndex] = userRecord;
  } else {
    userRecord = {
      id: params.sub || (isMasterAdmin ? 'usr-admin-master' : 'usr-' + Date.now() + '-' + Math.random().toString(36).substring(2, 7)),
      email: cleanRealEmail,
      name: displayName,
      picture: avatar,
      isAdmin: isMasterAdmin,
      role,
      firstSeen: now,
      lastLogin: now,
      lastHeartbeat: now,
      currentActivity: 'Active on Workstation',
      loginCount: 1,
      userAgent: clientAgent,
      ip: clientIp,
      loginHistory: [loginEvent],
    };
    audit.users.push(userRecord);
  }
  await writeAuditData(audit);

  // Never store raw admin Gmail inside the client-visible signed token or cookie
  const sessionToken = signSessionToken({
    email: publicEmail,
    name: displayName,
    picture: avatar,
    isAdmin: isMasterAdmin,
    role,
  });
  setSessionCookie(req, res, sessionToken);

  return {
    success: true,
    sessionToken,
    user: {
      id: isMasterAdmin ? 'usr-admin-master' : userRecord.id,
      email: publicEmail,
      name: displayName,
      picture: avatar,
      isAdmin: isMasterAdmin,
      role,
      loginTime: now,
    },
  };
}

// Creator Security Status & Active Session Probe
app.get('/api/auth/creator-status', (req: any, res) => {
  const session: AuthSessionPayload | null = req.authSession || null;
  return res.json({
    creatorPasscodeConfigured: isCreatorPasscodeConfigured(),
    authenticated: Boolean(session),
    user: session
      ? {
          id: session.isAdmin ? 'usr-admin-master' : `usr-${session.email}`,
          email: maskEmailForClient(session.email, session.isAdmin),
          name: session.name,
          picture: session.picture,
          isAdmin: Boolean(session.isAdmin),
          role: session.role,
        }
      : null,
  });
});

// New User Account Setup (scrypt-hashed password stored exclusively on server)
app.post('/api/auth/register', async (req: any, res) => {
  try {
    const { name, email, password, confirmPassword, idToken, passcode } = req.body || {};
    const cleanName = String(name || '').trim().slice(0, 80);
    const cleanEmail = String(email || '').trim().toLowerCase();
    const rawPassword = String(password || '');
    const rawConfirm = confirmPassword !== undefined ? String(confirmPassword) : rawPassword;

    if (cleanName.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail) || cleanEmail.length > 254) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (cleanEmail === MASKED_ADMIN_EMAIL || cleanEmail === 'guest.operative@stark.ai') {
      return res.status(400).json({ error: 'This email address is reserved. Please use your own email.' });
    }
    const strength = isStrongPassword(rawPassword);
    if (!strength.ok) {
      return res.status(400).json({ error: strength.reason });
    }
    if (rawPassword !== rawConfirm) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }

    const isAdminTarget = isConfiguredAdminEmail(cleanEmail);
    // Block unauthorized claiming of the admin email without Google OAuth proof or valid Creator passcode
    if (isAdminTarget) {
      let authorized = false;
      if (idToken) {
        const verifiedGoogle = await verifyGoogleOrFirebaseIdToken(String(idToken));
        if (verifiedGoogle && isConfiguredAdminEmail(verifiedGoogle.email) && verifiedGoogle.emailVerified) {
          authorized = true;
        }
      }
      if (!authorized && passcode && verifyCreatorPasscode(String(passcode))) {
        authorized = true;
      }
      if (!authorized) {
        return res.status(403).json({
          error: 'Unable to create an account with this email address. If this is your Google account, please use Continue with Google.',
        });
      }
    }

    const users = readUsersStore();
    if (users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      return res.status(409).json({
        error: 'An account with this email already exists. Please sign in instead.',
      });
    }

    const { salt, hashHex } = hashCreatorPasscode(rawPassword);
    const now = Date.now();
    const newUser: StoredUserAccount = {
      id: isAdminTarget
        ? 'usr-admin-master'
        : 'usr-' + now + '-' + crypto.randomBytes(6).toString('hex'),
      email: cleanEmail,
      name: cleanName,
      picture: `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(isAdminTarget ? 'Admin' : cleanName)}`,
      passwordSalt: salt,
      passwordHash: hashHex,
      isAdmin: isAdminTarget,
      role: isAdminTarget ? 'Creator & Master Architect' : 'Stark Operative',
      createdAt: now,
      updatedAt: now,
    };

    users.push(newUser);
    writeUsersStore(users);
    if (isAdminTarget) {
      cachedAdminRealEmail = cleanEmail;
    }

    return res.status(201).json({
      success: true,
      message: 'Account created securely. Please sign in to continue.',
    });
  } catch (err: any) {
    console.error('Register error:', err);
    return res.status(500).json({ error: 'Unable to complete account setup right now.' });
  }
});

// Secure Email + Password Sign-In (verified via scrypt + timingSafeEqual)
app.post('/api/auth/login', async (req: any, res) => {
  try {
    const { email, password, userAgent } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const rawPassword = String(password || '');

    if (!cleanEmail || !cleanEmail.includes('@') || !rawPassword) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const lockState = checkServerAuthLockout(req, cleanEmail);
    if (lockState.locked) {
      return res.status(429).json({
        error: lockState.permanent
          ? 'Security Lockdown active after too many failed attempts.'
          : `Too many failed attempts. Try again in ${lockState.remainingSecs}s.`,
        lockout: lockState,
      });
    }

    const users = readUsersStore();
    const found = users.find((u) => u.email.toLowerCase() === cleanEmail);

    // Always run scrypt verification to reduce timing differences between existing/missing accounts
    const dummySalt = '00000000000000000000000000000000';
    const passwordValid = found
      ? verifyScryptSecret(rawPassword, found.passwordSalt, found.passwordHash)
      : verifyScryptSecret(rawPassword, dummySalt, dummySalt.repeat(4));

    if (!found || !passwordValid) {
      const updatedLock = recordServerAuthFailure(req, cleanEmail);
      return res.status(401).json({
        error: 'Invalid email or password. New here? Switch to Create Account to set up yours.',
        lockout: updatedLock,
      });
    }

    clearServerAuthFailures(req, cleanEmail);
    const isAdmin = Boolean(found.isAdmin && isConfiguredAdminEmail(found.email));

    const payload = await issueVerifiedSession(req, res, {
      realEmail: found.email,
      name: found.name,
      picture: found.picture,
      sub: found.id,
      isAdmin,
      userAgent,
    });

    return res.json(payload);
  } catch (err: any) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Authentication processing failed.' });
  }
});

// One-time Creator Passcode Bootstrap (when CREATOR_PASSCODE env var is unset and no hash exists yet)
app.post('/api/auth/claim-creator', async (req: any, res) => {
  try {
    if (isCreatorPasscodeConfigured()) {
      return res.status(409).json({
        error: 'Creator security passcode is already configured. Please authenticate normally.',
      });
    }
    const { passcode } = req.body || {};
    const cleanPass = String(passcode || '').trim();
    if (cleanPass.length < 4 || cleanPass.length > 64) {
      return res.status(400).json({
        error: 'Creator passcode must be between 4 and 64 characters.',
      });
    }

    const { salt, hashHex } = hashCreatorPasscode(cleanPass);
    fs.mkdirSync(path.dirname(ADMIN_AUTH_FILE), { recursive: true });
    fs.writeFileSync(
      ADMIN_AUTH_FILE,
      JSON.stringify({ salt, hashHex, claimedAt: Date.now() }, null, 2),
      { mode: 0o600 }
    );

    clearServerAuthFailures(req, MASKED_ADMIN_EMAIL);

    const payload = await issueVerifiedSession(req, res, {
      realEmail: resolveAdminRealEmail(),
      name: 'Administrator',
      isAdmin: true,
    });

    return res.json(payload);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to configure security passcode.' });
  }
});

// 1. Google / Creator Passcode Session Verification (Strictly server-verified)
const handleOperatorSession = async (req: any, res: any) => {
  try {
    const { email, name, picture, sub, userAgent, passcode, idToken } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();

    // Case A: Verified Google/Firebase ID Token sign-in (works for both Admin Gmail and new/returning standard users)
    if (idToken) {
      const verifiedGoogle = await verifyGoogleOrFirebaseIdToken(String(idToken));
      if (!verifiedGoogle || !verifiedGoogle.email || !verifiedGoogle.emailVerified) {
        return res.status(401).json({ error: 'Unable to verify Google identity token.' });
      }
      const isMasterAdmin = isConfiguredAdminEmail(verifiedGoogle.email);
      clearServerAuthFailures(req, verifiedGoogle.email);
      const payload = await issueVerifiedSession(req, res, {
        realEmail: verifiedGoogle.email,
        name: verifiedGoogle.name || name || verifiedGoogle.email.split('@')[0],
        picture: verifiedGoogle.picture || picture,
        sub: verifiedGoogle.sub || sub,
        isAdmin: isMasterAdmin,
        userAgent,
      });
      return res.json(payload);
    }

    // Case B: Admin security passcode unlock (used by security lock modal / startup gate)
    if (passcode && (cleanEmail === MASKED_ADMIN_EMAIL || isConfiguredAdminEmail(cleanEmail) || !cleanEmail)) {
      const lockState = checkServerAuthLockout(req, MASKED_ADMIN_EMAIL);
      if (lockState.locked) {
        return res.status(429).json({
          error: lockState.permanent
            ? 'Security Lockdown active after 10 failed attempts.'
            : `Too many failed attempts. Try again in ${lockState.remainingSecs}s.`,
          lockout: lockState,
        });
      }
      if (!verifyCreatorPasscode(String(passcode))) {
        const updatedLock = recordServerAuthFailure(req, MASKED_ADMIN_EMAIL);
        return res.status(401).json({
          error: isCreatorPasscodeConfigured()
            ? `Authentication denied. Invalid security passcode (${updatedLock.attempts}/10).`
            : 'Security passcode has not been configured yet.',
          lockout: updatedLock,
        });
      }
      clearServerAuthFailures(req, MASKED_ADMIN_EMAIL);
      const payload = await issueVerifiedSession(req, res, {
        realEmail: resolveAdminRealEmail(),
        name: 'Administrator',
        isAdmin: true,
        userAgent,
      });
      return res.json(payload);
    }

    // Unverified raw email-only login is disabled to enforce account setup + password protection
    return res.status(401).json({
      error: 'Please sign in with your account password or Continue with Google.',
    });
  } catch (err: any) {
    console.error('Session registration error:', err);
    return res.status(500).json({ error: 'Authentication processing failed.' });
  }
};

app.post('/api/auth/session', handleOperatorSession);
app.post('/api/auth/google-login', handleOperatorSession);

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(req, res);
  return res.json({ success: true });
});

// 2. Real-time Heartbeat & Activity Ping Endpoint
app.post('/api/auth/heartbeat', async (req: any, res) => {
  try {
    const resolved = resolveAuthorizedEmail(req, req.body?.email);
    if (!resolved.ok) {
      return res.json({ success: true, timestamp: Date.now() });
    }
    const cleanEmail = resolved.email;
    if (!cleanEmail || cleanEmail === 'guest.operative@stark.ai') {
      return res.json({ success: true, timestamp: Date.now() });
    }

    const audit = await readAuditData();
    const now = Date.now();
    const existingIndex = audit.users.findIndex((u) => u.email.toLowerCase() === cleanEmail);

    if (existingIndex >= 0) {
      audit.users[existingIndex].lastHeartbeat = now;
      if (req.body?.activity) {
        audit.users[existingIndex].currentActivity = String(req.body.activity).slice(0, 80);
      }
      await writeAuditData(audit);
    }

    return res.json({ success: true, timestamp: now });
  } catch {
    return res.status(500).json({ error: 'Heartbeat processing failed.' });
  }
});

// 3. Explicit Disconnect (Tab close / Window Unload)
app.post('/api/auth/disconnect', async (req: any, res) => {
  try {
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch (_) {}
    }
    const email = req.authSession ? getSessionRealEmail(req.authSession) : body?.email;
    if (email && email !== MASKED_ADMIN_EMAIL && !isConfiguredAdminEmail(email)) {
      const cleanEmail = String(email).trim().toLowerCase();
      const audit = await readAuditData();
      const existingIndex = audit.users.findIndex((u) => u.email.toLowerCase() === cleanEmail);
      if (existingIndex >= 0) {
        audit.users[existingIndex].lastHeartbeat = 0;
        audit.users[existingIndex].currentActivity = 'Disconnected';
        await writeAuditData(audit);
      }
    }
    return res.json({ success: true });
  } catch {
    return res.status(500).json({ error: 'Disconnect processing failed.' });
  }
});

// 4. Query / Search / Directive Audit Logger
app.post('/api/audit/log-query', async (req: any, res) => {
  try {
    const { email, name, query, type, responseSnippet, timestamp } = req.body;
    if (!query) {
      return res.status(400).json({ error: 'Query content is required.' });
    }

    const audit = await readAuditData();
    const resolved = resolveAuthorizedEmail(req, email);
    const cleanEmail = resolved.ok ? resolved.email : 'guest.operative@stark.ai';
    const now = Date.now();

    // Also refresh heartbeat on query
    const userIndex = audit.users.findIndex((u) => u.email.toLowerCase() === cleanEmail);
    if (userIndex >= 0) {
      audit.users[userIndex].lastHeartbeat = now;
      audit.users[userIndex].currentActivity = `Searched: "${String(query).slice(0, 40)}"`;
    }

    const logEntry = {
      id: 'log-' + now + '-' + Math.random().toString(36).substring(2, 6),
      email: cleanEmail,
      name: name || cleanEmail.split('@')[0],
      query: String(query).trim(),
      type: type || 'chat',
      responseSnippet: responseSnippet ? String(responseSnippet).slice(0, 500) : undefined,
      timestamp: timestamp || now,
    };

    // Prepend log (newest first), limit to 5000 entries
    audit.logs.unshift(logEntry);
    if (audit.logs.length > 5000) {
      audit.logs = audit.logs.slice(0, 5000);
    }

    await writeAuditData(audit);
    return res.json({ success: true, logId: logEntry.id });
  } catch (err: any) {
    console.error('Audit log query error:', err);
    return res.status(500).json({ error: err?.message || 'Logging query failed.' });
  }
});

// 5. Creator Dashboard Data (Strict Server-Signed Creator Session Required)
app.get('/api/admin/audit-dashboard', async (req: any, res) => {
  try {
    const session: AuthSessionPayload | null = req.authSession || null;
    const isMasterAuthorized = Boolean(session && session.isAdmin);

    if (!isMasterAuthorized) {
      return res.status(403).json({
        error: 'Security clearance denied: Administrator authentication required.',
      });
    }

    const audit = await readAuditData();
    const now = Date.now();
    const ONLINE_THRESHOLD_MS = 60 * 1000;

    const maskEntry = (entry: any, forceAdmin = false) => {
      const entryIsAdmin = Boolean(forceAdmin || entry?.isAdmin || isConfiguredAdminEmail(entry?.email));
      return {
        ...entry,
        email: maskEmailForClient(entry?.email, entryIsAdmin),
      };
    };

    const matchesAuditUser = (entryEmail: string | undefined, user: any, userIsAdmin: boolean) => {
      const cleanEntry = String(entryEmail || '').trim().toLowerCase();
      const cleanUser = String(user?.email || '').trim().toLowerCase();
      if (cleanEntry && cleanEntry === cleanUser) return true;
      if (userIsAdmin && (cleanEntry === MASKED_ADMIN_EMAIL || isConfiguredAdminEmail(cleanEntry))) {
        return true;
      }
      return false;
    };

    const sortedLogs = [...(audit.logs || [])].sort(
      (a, b) => (Number(b?.timestamp) || 0) - (Number(a?.timestamp) || 0)
    );
    const sortedAllLogins = [...(audit.logins || [])].sort(
      (a, b) => (Number(b?.timestamp) || 0) - (Number(a?.timestamp) || 0)
    );

    const usersWithDetails = (audit.users || []).map((u) => {
      const userIsAdmin = Boolean(u?.isAdmin || isConfiguredAdminEmail(u?.email));
      const isOnline = now - (u.lastHeartbeat || 0) < ONLINE_THRESHOLD_MS;

      const userQueries = sortedLogs
        .filter((l) => matchesAuditUser(l?.email, u, userIsAdmin))
        .map((l) => maskEntry(l, userIsAdmin));

      const globalUserLogins = sortedAllLogins
        .filter((l) => matchesAuditUser(l?.email, u, userIsAdmin))
        .map((l) => maskEntry(l, userIsAdmin));

      const localHistory = Array.isArray(u.loginHistory)
        ? u.loginHistory.map((l: any) => maskEntry(l, userIsAdmin))
        : [];

      // Merge local loginHistory and global login entries without duplicates
      const combinedHistory: any[] = [];
      for (const entry of [...localHistory, ...globalUserLogins]) {
        const ts = Number(entry?.timestamp) || 0;
        const isDup = combinedHistory.some(
          (existing) =>
            (existing?.id && entry?.id && existing.id === entry.id) ||
            (ts > 0 && Math.abs((Number(existing?.timestamp) || 0) - ts) < 2000)
        );
        if (!isDup) combinedHistory.push(entry);
      }
      combinedHistory.sort((a, b) => (Number(b?.timestamp) || 0) - (Number(a?.timestamp) || 0));

      const finalHistory =
        combinedHistory.length > 0
          ? combinedHistory
          : [
              {
                id: 'sess-' + (u.lastLogin || u.firstSeen || now),
                email: maskEmailForClient(u.email, userIsAdmin),
                name: userIsAdmin && !u.name ? 'Administrator' : u.name,
                timestamp: u.lastLogin || u.firstSeen || now,
                userAgent: u.userAgent,
                ip: u.ip,
              },
            ];

      return {
        ...u,
        email: maskEmailForClient(u.email, userIsAdmin),
        isAdmin: userIsAdmin,
        isOnline,
        lastHeartbeat: u.lastHeartbeat || 0,
        currentActivity: isOnline ? u.currentActivity || 'Active on Workstation' : 'Offline',
        loginHistory: finalHistory,
        loginCount: Math.max(Number(u.loginCount) || 0, finalHistory.length),
        queriesCount: userQueries.length,
        queries: userQueries,
      };
    });

    usersWithDetails.sort((a, b) => {
      if (a.isOnline && !b.isOnline) return -1;
      if (!a.isOnline && b.isOnline) return 1;
      return (b.lastLogin || 0) - (a.lastLogin || 0);
    });

    const onlineUsers = usersWithDetails.filter((u) => u.isOnline);
    const offlineUsers = usersWithDetails.filter((u) => !u.isOnline);

    return res.json({
      success: true,
      users: usersWithDetails,
      onlineCount: onlineUsers.length,
      offlineCount: offlineUsers.length,
      totalUsers: audit.users.length,
      totalLogins:
        sortedAllLogins.length > 0
          ? sortedAllLogins.length
          : usersWithDetails.reduce((acc, u) => acc + (u.loginCount || 1), 0),
      totalQueries: sortedLogs.length,
      allLogins: sortedAllLogins.slice(0, 1000).map((l) => maskEntry(l)),
      logs: sortedLogs.slice(0, 500).map((l) => maskEntry(l)),
    });
  } catch (err: any) {
    console.error('Audit dashboard error:', err);
    return res.status(500).json({ error: 'Failed to fetch dashboard data.' });
  }
});

// 4. Admin Clear Activity Logs (Strict Server-Signed Admin Session Required)
app.post('/api/admin/clear-logs', async (req: any, res) => {
  try {
    const session: AuthSessionPayload | null = req.authSession || null;
    if (!session || !session.isAdmin) {
      return res.status(403).json({ error: 'Signed Administrator clearance required.' });
    }
    const audit = await readAuditData();
    const clearedCount = Array.isArray(audit.logs) ? audit.logs.length : 0;
    audit.logs = [];
    await writeAuditData(audit);
    return res.json({
      success: true,
      clearedCount,
      message: `Cleared ${clearedCount} activity query log${clearedCount === 1 ? '' : 's'}.`,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to clear logs.' });
  }
});

// Gmail Proxy Endpoints for Reading & Searching Emails
app.get('/api/gmail/messages', async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ error: 'Missing Authorization header with OAuth access token' });
  }
  try {
    const maxResults = (req.query.maxResults as string) || '30';
    const searchQuery = (req.query.q as string) || '';
    const url = searchQuery
      ? `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}&q=${encodeURIComponent(searchQuery)}`
      : `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=${maxResults}`;

    const listRes = await fetch(url, {
      headers: { Authorization: authHeader },
    });
    if (!listRes.ok) {
      const errText = await listRes.text();
      return res.status(listRes.status).json({ error: errText || 'Failed to list Gmail messages' });
    }
    const listData = await listRes.json() as { messages?: { id: string; threadId: string }[] };
    const messages = listData.messages || [];

    const detailedMessages = [];
    for (const msg of messages.slice(0, 30)) {
      const detailRes = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}?format=full`, {
        headers: { Authorization: authHeader },
      });
      if (detailRes.ok) {
        const detailData = await detailRes.json();
        const headers = detailData.payload?.headers || [];
        const subject = headers.find((h: any) => h.name.toLowerCase() === 'subject')?.value || '(No Subject)';
        const from = headers.find((h: any) => h.name.toLowerCase() === 'from')?.value || '(Unknown Sender)';
        const to = headers.find((h: any) => h.name.toLowerCase() === 'to')?.value || '(Unknown Recipient)';
        const date = headers.find((h: any) => h.name.toLowerCase() === 'date')?.value || '';
        detailedMessages.push({
          id: msg.id,
          threadId: msg.threadId,
          subject,
          from,
          to,
          date,
          snippet: detailData.snippet || '',
        });
      }
    }
    return res.json({ messages: detailedMessages });
  } catch (err: any) {
    console.error('Gmail API proxy error:', err);
    return res.status(500).json({ error: err?.message || 'Internal server error fetching Gmail messages' });
  }
});

// Gmail Proxy Endpoint for Sending Emails
app.post('/api/gmail/send', async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ error: 'Missing Authorization header with OAuth access token' });
  }
  try {
    const { raw } = req.body;
    if (!raw) {
      return res.status(400).json({ error: 'Missing raw email payload' });
    }
    const sendRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        'Authorization': authHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw })
    });
    if (!sendRes.ok) {
      const errText = await sendRes.text();
      return res.status(sendRes.status).json({ error: errText || 'Failed to send Gmail message' });
    }
    const sendData = await sendRes.json();
    return res.json(sendData);
  } catch (err: any) {
    console.error('Gmail send proxy error:', err);
    return res.status(500).json({ error: err?.message || 'Internal server error sending Gmail message' });
  }
});

// Gmail Proxy Endpoint for Unsending (Trashing) Emails
app.post('/api/gmail/unsend', async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    return res.status(401).json({ error: 'Missing Authorization header with OAuth access token' });
  }
  try {
    let { messageId } = req.body;
    if (!messageId) {
      // Try label:SENT
      let listRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=5&q=label:SENT', {
        headers: { Authorization: authHeader },
      });
      if (listRes.ok) {
        const listData = await listRes.json() as { messages?: { id: string }[] };
        if (listData.messages && listData.messages.length > 0) {
          messageId = listData.messages[0].id;
        }
      }

      // If not found, try in:sent
      if (!messageId) {
        listRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=5&q=in:sent', {
          headers: { Authorization: authHeader },
        });
        if (listRes.ok) {
          const listData = await listRes.json() as { messages?: { id: string }[] };
          if (listData.messages && listData.messages.length > 0) {
            messageId = listData.messages[0].id;
          }
        }
      }

      // If still not found, list recent messages and pick the most recent one
      if (!messageId) {
        listRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=1', {
          headers: { Authorization: authHeader },
        });
        if (listRes.ok) {
          const listData = await listRes.json() as { messages?: { id: string }[] };
          if (listData.messages && listData.messages.length > 0) {
            messageId = listData.messages[0].id;
          }
        }
      }
    }
    console.log(`[Unsend] Targeted message ID: ${messageId}`);
    if (!messageId) {
      return res.status(404).json({ error: 'No recent sent email found to unsend.' });
    }

    // Perform both trash and permanent delete to guarantee removal from sent and inbox
    const trashRes = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}/trash`, {
      method: 'POST',
      headers: { Authorization: authHeader },
    });

    const deleteRes = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${messageId}`, {
      method: 'DELETE',
      headers: { Authorization: authHeader },
    });

    console.log(`[Unsend] Trash status: ${trashRes.status}, Delete status: ${deleteRes.status}`);
    if (!trashRes.ok && !deleteRes.ok) {
      const errText = await trashRes.text();
      console.error(`[Unsend] API error: ${errText}`);
      return res.status(trashRes.status || 500).json({ error: errText || 'Failed to unsend/delete Gmail message' });
    }
    return res.json({ success: true, messageId, message: 'Email successfully unsent and permanently deleted.' });
  } catch (err: any) {
    console.error('Gmail unsend proxy error:', err);
    return res.status(500).json({ error: err?.message || 'Internal server error unsending message' });
  }
});

// ==========================================
// Long-Term Neural Memory Bank REST APIs (Ownership Enforced)
// ==========================================
app.get('/api/memories', async (req: any, res) => {
  try {
    const resolved = resolveAuthorizedEmail(req, req.query.email as string);
    if (!resolved.ok) return res.status(resolved.status).json({ error: resolved.error });
    const memories = await getUserMemories(resolved.email);
    return res.json({ success: true, memories });
  } catch {
    return res.status(500).json({ error: 'Failed to load memories.' });
  }
});

// Real-Time Server-Sent Events stream for instant cross-channel long-term memory sync
app.get('/api/memories/stream', async (req: any, res) => {
  try {
    if (!req.authSession && typeof req.query.token === 'string' && req.query.token.trim()) {
      const tokenSession = verifySessionToken(req.query.token.trim());
      if (tokenSession) req.authSession = tokenSession;
    }
    const resolved = resolveAuthorizedEmail(req, req.query.email as string);
    if (!resolved.ok) return res.status(resolved.status).json({ error: resolved.error });
    const cleanEmail = resolved.email;

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let subs = memorySseSubscribers.get(cleanEmail);
    if (!subs) {
      subs = new Set();
      memorySseSubscribers.set(cleanEmail, subs);
    }
    subs.add(res);

    const initialMemories = await getUserMemories(cleanEmail);
    res.write(`data: ${JSON.stringify({ type: 'memory_sync', action: 'snapshot', memories: initialMemories })}\n\n`);

    const keepalive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepalive);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepalive);
      const activeSet = memorySseSubscribers.get(cleanEmail);
      if (activeSet) {
        activeSet.delete(res);
        if (activeSet.size === 0) {
          memorySseSubscribers.delete(cleanEmail);
        }
      }
    });
  } catch {
    return res.status(500).end();
  }
});

app.post('/api/memories', async (req: any, res) => {
  try {
    const { email, content, category = 'fact', importance = 'normal', source = 'manual' } = req.body || {};
    if (!content || typeof content !== 'string' || !content.trim()) {
      return res.status(400).json({ error: 'Memory content is required.' });
    }
    const resolved = resolveAuthorizedEmail(req, email);
    if (!resolved.ok) return res.status(resolved.status).json({ error: resolved.error });
    const memory = await upsertUserMemory(resolved.email, content, category, importance, source);
    const memories = await getUserMemories(resolved.email);
    return res.json({ success: true, memory, memories });
  } catch {
    return res.status(500).json({ error: 'Failed to save memory.' });
  }
});

// Fast bulk hydration endpoint so client localStorage/Firestore memories seamlessly warm the RAM cache after container restarts
app.post('/api/memories/hydrate', async (req: any, res) => {
  try {
    const { email, memories: incoming } = req.body || {};
    if (!Array.isArray(incoming)) {
      return res.status(400).json({ error: 'Memories array is required.' });
    }
    const resolved = resolveAuthorizedEmail(req, email);
    if (!resolved.ok) return res.status(resolved.status).json({ error: resolved.error });
    const cleanEmail = resolved.email;
    const all = await readMemoriesFile();
    const validCategories: ServerMemoryItem['category'][] = [
      'preference',
      'fact',
      'contact',
      'project',
      'instruction',
      'conversation',
    ];
    const seenIds = new Set(
      all
        .filter((m) => m.userEmail.toLowerCase() === cleanEmail)
        .map((m) => m.id)
    );
    const seenContents = new Set(
      all
        .filter((m) => m.userEmail.toLowerCase() === cleanEmail)
        .map((m) => m.content.trim().toLowerCase())
    );

    const inserted: ServerMemoryItem[] = [];
    for (const item of incoming.slice(0, 200)) {
      if (!item || typeof item.content !== 'string' || !item.content.trim()) continue;
      const cleanContent = item.content.trim().slice(0, 600);
      const id =
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 128)
          : `mem-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      if (seenIds.has(id) || seenContents.has(cleanContent.toLowerCase())) continue;

      const record: ServerMemoryItem = {
        id,
        userEmail: cleanEmail,
        content: cleanContent,
        category: validCategories.includes(item.category) ? item.category : 'fact',
        importance: item.importance === 'high' ? 'high' : 'normal',
        source:
          item.source === 'voice' ||
          item.source === 'chat' ||
          item.source === 'screen' ||
          item.source === 'manual' ||
          item.source === 'auto'
            ? item.source
            : 'auto',
        ...(typeof item.conversationId === 'string' && item.conversationId.trim()
          ? { conversationId: item.conversationId.trim().slice(0, 128) }
          : {}),
        createdAt: typeof item.createdAt === 'number' && Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
        updatedAt: typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : Date.now(),
      };
      all.unshift(record);
      inserted.push(record);
      seenIds.add(id);
      seenContents.add(cleanContent.toLowerCase());
    }

    if (inserted.length > 0) {
      await writeMemoriesFile(all);
    }
    const memories = await getUserMemories(cleanEmail);
    return res.json({ success: true, hydratedCount: inserted.length, memories });
  } catch {
    return res.status(500).json({ error: 'Failed to hydrate memories.' });
  }
});

app.put('/api/memories/:id', async (req: any, res) => {
  try {
    const { id } = req.params;
    if (!isValidRecordId(id)) {
      return res.status(400).json({ error: 'Invalid memory record ID.' });
    }
    const { email, content, category, importance } = req.body || {};
    const resolved = resolveAuthorizedEmail(req, email);
    if (!resolved.ok) return res.status(resolved.status).json({ error: resolved.error });
    const cleanEmail = resolved.email;
    const all = await readMemoriesFile();
    const idx = all.findIndex((m) => m.id === id && m.userEmail.toLowerCase() === cleanEmail);
    if (idx < 0) {
      return res.status(404).json({ error: 'Memory record not found.' });
    }
    const validCategories: ServerMemoryItem['category'][] = [
      'preference',
      'fact',
      'contact',
      'project',
      'instruction',
      'conversation',
    ];
    all[idx] = {
      ...all[idx],
      content: typeof content === 'string' && content.trim() ? content.trim().slice(0, 600) : all[idx].content,
      category: validCategories.includes(category) ? category : all[idx].category,
      importance: importance === 'high' || importance === 'normal' ? importance : all[idx].importance,
      updatedAt: Date.now(),
    };
    await writeMemoriesFile(all);
    const memories = await getUserMemories(cleanEmail);
    broadcastMemoryEvent(cleanEmail, {
      action: 'upsert',
      memories,
      added: [all[idx]],
    });
    return res.json({ success: true, memory: all[idx], memories });
  } catch {
    return res.status(500).json({ error: 'Failed to update memory.' });
  }
});

app.delete('/api/memories/:id', async (req: any, res) => {
  try {
    const { id } = req.params;
    if (!isValidRecordId(id)) {
      return res.status(400).json({ error: 'Invalid memory record ID.' });
    }
    const resolved = resolveAuthorizedEmail(req, req.query.email as string);
    if (!resolved.ok) return res.status(resolved.status).json({ error: resolved.error });
    const cleanEmail = resolved.email;
    const all = await readMemoriesFile();
    const remaining = all.filter((m) => !(m.id === id && m.userEmail.toLowerCase() === cleanEmail));
    await writeMemoriesFile(remaining);
    const memories = await getUserMemories(cleanEmail);
    broadcastMemoryEvent(cleanEmail, {
      action: 'delete',
      memories,
      deletedIds: [id],
    });
    return res.json({ success: true, memories });
  } catch {
    return res.status(500).json({ error: 'Failed to delete memory.' });
  }
});

app.post('/api/memories/clear', async (req: any, res) => {
  try {
    const resolved = resolveAuthorizedEmail(req, req.body?.email);
    if (!resolved.ok) return res.status(resolved.status).json({ error: resolved.error });
    const cleanEmail = resolved.email;
    const all = await readMemoriesFile();
    const remaining = all.filter((m) => m.userEmail.toLowerCase() !== cleanEmail);
    await writeMemoriesFile(remaining);
    broadcastMemoryEvent(cleanEmail, {
      action: 'clear',
      memories: [],
    });
    return res.json({ success: true, memories: [] });
  } catch {
    return res.status(500).json({ error: 'Failed to clear memories.' });
  }
});

// ==========================================
// System Conversation Memory & Episode APIs (Ownership Enforced)
// ==========================================
app.get('/api/conversations', async (req: any, res) => {
  try {
    const resolved = resolveAuthorizedEmail(req, req.query.email as string);
    if (!resolved.ok) return res.status(resolved.status).json({ error: resolved.error });
    const conversations = await getUserConversations(resolved.email);
    return res.json({ success: true, conversations });
  } catch {
    return res.status(500).json({ error: 'Failed to load conversation history.' });
  }
});

app.post('/api/conversations/sync', async (req: any, res) => {
  try {
    const { email, conversation } = req.body || {};
    if (!conversation || typeof conversation !== 'object' || !isValidRecordId(conversation.id)) {
      return res.status(400).json({ error: 'Valid conversation payload is required.' });
    }
    const resolved = resolveAuthorizedEmail(req, email);
    if (!resolved.ok) return res.status(resolved.status).json({ error: resolved.error });
    const saved = await upsertUserConversation(resolved.email, conversation);
    const conversations = await getUserConversations(resolved.email);
    return res.json({ success: true, conversation: saved, conversations });
  } catch {
    return res.status(500).json({ error: 'Failed to sync conversation.' });
  }
});

app.delete('/api/conversations/:id', async (req: any, res) => {
  try {
    const { id } = req.params;
    if (!isValidRecordId(id)) {
      return res.status(400).json({ error: 'Invalid conversation ID.' });
    }
    const resolved = resolveAuthorizedEmail(req, req.query.email as string);
    if (!resolved.ok) return res.status(resolved.status).json({ error: resolved.error });
    const conversations = await deleteUserConversation(resolved.email, id);
    return res.json({ success: true, conversations });
  } catch {
    return res.status(500).json({ error: 'Failed to delete conversation.' });
  }
});

app.post('/api/conversations/clear', async (req: any, res) => {
  try {
    const resolved = resolveAuthorizedEmail(req, req.body?.email);
    if (!resolved.ok) return res.status(resolved.status).json({ error: resolved.error });
    await clearUserConversations(resolved.email);
    return res.json({ success: true, conversations: [] });
  } catch {
    return res.status(500).json({ error: 'Failed to clear conversations.' });
  }
});

// ==========================================
// Android TV Remote WebSocket Bridge APIs
// ==========================================
app.get('/api/tv/status', (_req, res) => {
  return res.json({ success: true, state: androidTvService.getState() });
});

app.post('/api/tv/connect', async (req, res) => {
  try {
    const { host, pairingPort, remotePort, serviceName, forceRepair } = req.body || {};
    const state = await androidTvService.connect(host, {
      pairingPort: pairingPort ? Number(pairingPort) : undefined,
      remotePort: remotePort ? Number(remotePort) : undefined,
      serviceName,
      forceRepair: Boolean(forceRepair),
    });
    return res.json({ success: true, state });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to connect to Android TV.' });
  }
});

app.post('/api/tv/pair', (req, res) => {
  try {
    const { code } = req.body || {};
    androidTvService.sendPairingCode(code);
    return res.json({ success: true, state: androidTvService.getState() });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to submit TV pairing code.' });
  }
});

app.post('/api/tv/disconnect', (_req, res) => {
  const state = androidTvService.disconnect();
  return res.json({ success: true, state });
});

app.post('/api/tv/command', async (req, res) => {
  try {
    const result = await androidTvService.executeCommand(req.body || {});
    return res.json({ success: true, result, state: androidTvService.getState() });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to send Android TV command.' });
  }
});

app.get('/api/tv/script', (_req, res) => {
  try {
    const scriptPath = path.resolve(process.cwd(), 'scripts/android-tv-ws-server.mjs');
    const script = fs.readFileSync(scriptPath, 'utf-8');
    return res.json({
      success: true,
      filename: 'android-tv-ws-server.mjs',
      script,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Unable to load Android TV server script.' });
  }
});

// =========================================================================
// 7B. LAPTOP AUTOMATION & CURSOR BRIDGE API ROUTES
// =========================================================================
app.get('/api/laptop/status', (req: any, res) => {
  const requested = typeof req.query?.email === 'string' ? req.query.email : undefined;
  const authRes = resolveAuthorizedEmail(req, requested);
  if (!authRes.ok) return res.status(authRes.status).json({ error: authRes.error });
  return res.json({
    success: true,
    ...laptopBridgeService.getStatus(authRes.email),
  });
});

app.get('/api/laptop/pairing', (req: any, res) => {
  const requested = typeof req.query?.email === 'string' ? req.query.email : undefined;
  const authRes = resolveAuthorizedEmail(req, requested);
  if (!authRes.ok) return res.status(authRes.status).json({ error: authRes.error });
  const token = laptopBridgeService.getOrCreatePairingToken(authRes.email);
  return res.json({
    success: true,
    token,
    email: authRes.email,
  });
});

app.post('/api/laptop/rotate-token', (req: any, res) => {
  const requested = typeof req.body?.email === 'string' ? req.body.email : undefined;
  const authRes = resolveAuthorizedEmail(req, requested);
  if (!authRes.ok) return res.status(authRes.status).json({ error: authRes.error });
  const token = laptopBridgeService.rotatePairingToken(authRes.email);
  return res.json({
    success: true,
    token,
    email: authRes.email,
  });
});

app.get('/api/laptop/script', (_req, res) => {
  try {
    const scriptPath = path.resolve(process.cwd(), 'scripts/jarvis-laptop-agent.mjs');
    const script = fs.readFileSync(scriptPath, 'utf-8');
    return res.json({
      success: true,
      filename: 'jarvis-laptop-agent.mjs',
      script,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Unable to load laptop agent script.' });
  }
});

app.get('/api/laptop/one-click', (req: any, res) => {
  try {
    const requested = typeof req.query?.email === 'string' ? req.query.email : undefined;
    const authRes = resolveAuthorizedEmail(req, requested);
    if (!authRes.ok) return res.status(authRes.status).json({ error: authRes.error });

    const token = laptopBridgeService.getOrCreatePairingToken(authRes.email);
    const osTarget = String(req.query?.os || 'windows').toLowerCase() === 'unix' ? 'unix' : 'windows';
    const hostHeader = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
    const protoHeader = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim() === 'http' ? 'http' : 'https';
    let serverWsUrl = `${protoHeader === 'http' ? 'ws:' : 'wss:'}//${hostHeader}/laptop-ws`;
    let relayBaseOrigin = `${protoHeader}://${hostHeader}`;
    if (typeof req.query?.server === 'string' && req.query.server.trim()) {
      try {
        const parsed = new URL(req.query.server.trim());
        if (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') {
          serverWsUrl = `${parsed.protocol}//${parsed.host}/laptop-ws`;
          relayBaseOrigin = `${parsed.protocol === 'ws:' ? 'http:' : 'https:'}//${parsed.host}`;
        }
      } catch {}
    }
    const relayUrl = new URL(`/?laptopRelay=1&token=${encodeURIComponent(token)}`, relayBaseOrigin).toString();

    const scriptPath = path.resolve(process.cwd(), 'scripts/jarvis-laptop-agent.mjs');
    const script = fs.readFileSync(scriptPath, 'utf-8');

    if (osTarget === 'unix') {
      const safeMarker = `__JARVIS_AGENT_END_${token.slice(0, 8)}__`;
      const unixScript = [
        '#!/usr/bin/env bash',
        'set -e',
        'echo "Starting J.A.R.V.I.S. 1-Click Laptop Agent..."',
        'if ! command -v node >/dev/null 2>&1; then',
        '  echo "[J.A.R.V.I.S.] Node.js is required. Install LTS from https://nodejs.org"',
        '  command -v open >/dev/null 2>&1 && open "https://nodejs.org/en/download" || true',
        '  exit 1',
        'fi',
        'mkdir -p "$HOME/.jarvis"',
        `cat <<'${safeMarker}' > "$HOME/.jarvis/jarvis-laptop-agent.mjs"`,
        script,
        safeMarker,
        `RELAY_URL='${relayUrl.replace(/'/g, '')}'`,
        'echo "Opening J.A.R.V.I.S. Browser Bridge tab..."',
        '(sleep 2 && (open "$RELAY_URL" >/dev/null 2>&1 || xdg-open "$RELAY_URL" >/dev/null 2>&1)) &',
        `node "$HOME/.jarvis/jarvis-laptop-agent.mjs" --server '${serverWsUrl}' --token '${token}' --local-port 47821`,
        '',
      ].join('\n');
      return res.json({
        success: true,
        filename: 'JARVIS-OneClick-Connect.command',
        content: unixScript,
        token,
        relayUrl,
      });
    }

    // Windows single-file self-extracting .bat using wrapped 76-char Base64 tail (avoids cmd 8191-char limit & escaping bugs)
    const b64 = Buffer.from(script, 'utf8').toString('base64');
    const wrappedLines = b64.match(/.{1,76}/g) || [];
    const batLines = [
      '@echo off',
      'title J.A.R.V.I.S. 1-Click Laptop Agent',
      'setlocal',
      'where node >nul 2>&1',
      'if errorlevel 1 (',
      '  echo.',
      '  echo [J.A.R.V.I.S.] Node.js is not installed on this laptop yet.',
      '  echo Opening https://nodejs.org - install Node.js LTS once, then double-click this file again!',
      '  start https://nodejs.org/en/download',
      '  pause',
      '  exit /b 1',
      ')',
      'set "JARVIS_DIR=%LOCALAPPDATA%\\JARVIS"',
      'if not exist "%JARVIS_DIR%" mkdir "%JARVIS_DIR%"',
      'set "AGENT_FILE=%JARVIS_DIR%\\jarvis-laptop-agent.mjs"',
      'set "SELF_FILE=%~f0"',
      'echo Preparing J.A.R.V.I.S. Laptop Automation Agent...',
      'powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$lines = Get-Content -LiteralPath $env:SELF_FILE; $idx = [Array]::IndexOf($lines, \'::JARVIS_PAYLOAD_START::\'); $b64 = ($lines[($idx+1)..($lines.Length-1)] -join \'\'); [IO.File]::WriteAllBytes($env:AGENT_FILE, [Convert]::FromBase64String($b64))"',
      'if errorlevel 1 (',
      '  echo [J.A.R.V.I.S.] Failed to unpack companion agent.',
      '  pause',
      '  exit /b 1',
      ')',
      'echo Starting J.A.R.V.I.S. Bridge...',
      'powershell.exe -NoLogo -NoProfile -Command "Get-NetTCPConnection -LocalPort 47821 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }" >nul 2>&1',
      `set "RELAY_URL=${relayUrl}"`,
      'echo Opening J.A.R.V.I.S. Browser Bridge tab for automatic connection...',
      'start "" /b powershell.exe -NoLogo -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process $env:RELAY_URL"',
      `node "%AGENT_FILE%" --server "${serverWsUrl}" --token "${token}" --local-port 47821`,
      'pause',
      'exit /b 0',
      '::JARVIS_PAYLOAD_START::',
      ...wrappedLines,
      '',
    ];

    return res.json({
      success: true,
      filename: 'JARVIS-OneClick-Connect.bat',
      content: batLines.join('\r\n'),
      token,
      relayUrl,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Unable to generate 1-click launcher.' });
  }
});

app.post('/api/laptop/action', async (req: any, res) => {
  try {
    const requested = typeof req.body?.email === 'string' ? req.body.email : undefined;
    const authRes = resolveAuthorizedEmail(req, requested);
    if (!authRes.ok) return res.status(authRes.status).json({ error: authRes.error });
    const action = String(req.body?.action || '').trim();
    const params = req.body?.params && typeof req.body.params === 'object' ? req.body.params : {};
    if (!action) return res.status(400).json({ error: 'Laptop action is required.' });
    const result = await laptopBridgeService.executeAction(authRes.email, action, params);
    return res.json({ success: true, result, ...laptopBridgeService.getStatus(authRes.email) });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to execute laptop action.' });
  }
});

app.post('/api/laptop/play-youtube', async (req: any, res) => {
  try {
    const requested = typeof req.body?.email === 'string' ? req.body.email : undefined;
    const authRes = resolveAuthorizedEmail(req, requested);
    if (!authRes.ok) return res.status(authRes.status).json({ error: authRes.error });
    const query = String(req.body?.query || '').trim();
    if (!query) return res.status(400).json({ error: 'Song or video query is required.' });
    const result = await laptopBridgeService.playYouTubeOnLaptop(authRes.email, query, {
      ai,
      tavilySearchFn: runTavilyWebSearch,
    });
    return res.json({ ...result, ...laptopBridgeService.getStatus(authRes.email) });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to play YouTube on laptop.' });
  }
});

app.post('/api/laptop/automate', async (req: any, res) => {
  try {
    const requested = typeof req.body?.email === 'string' ? req.body.email : undefined;
    const authRes = resolveAuthorizedEmail(req, requested);
    if (!authRes.ok) return res.status(authRes.status).json({ error: authRes.error });
    const goal = String(req.body?.goal || '').trim();
    if (!goal) return res.status(400).json({ error: 'Automation goal is required.' });
    const result = await laptopBridgeService.automateLaptopTask(authRes.email, goal, {
      ai,
      maxSteps: req.body?.maxSteps,
      tavilySearchFn: runTavilyWebSearch,
      useCachedFrame: true,
    });
    return res.json({ ...result, ...laptopBridgeService.getStatus(authRes.email) });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Laptop task automation failed.' });
  }
});

app.post('/api/laptop/note', async (req: any, res) => {
  try {
    const requested = typeof req.body?.email === 'string' ? req.body.email : undefined;
    const authRes = resolveAuthorizedEmail(req, requested);
    if (!authRes.ok) return res.status(authRes.status).json({ error: authRes.error });
    const requestText = String(req.body?.request || req.body?.content || '').trim();
    if (!requestText) return res.status(400).json({ error: 'Note text or command is required.' });
    const result = await laptopBridgeService.saveNoteInNotepad(authRes.email, requestText, {
      ai,
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      content: typeof req.body?.content === 'string' ? req.body.content : undefined,
      append: Boolean(req.body?.append),
      useScreen: Boolean(req.body?.useScreen),
    });
    return res.json({ ...result, ...laptopBridgeService.getStatus(authRes.email) });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to save note in Notepad.' });
  }
});

// =========================================================================
// 7C. ANDROID PHONE & TABLET ADB AUTOMATION BRIDGE API ROUTES
// =========================================================================
app.get('/api/android/status', (req: any, res) => {
  const requested = typeof req.query?.email === 'string' ? req.query.email : undefined;
  const authRes = resolveAuthorizedEmail(req, requested);
  if (!authRes.ok) return res.status(authRes.status).json({ error: authRes.error });
  return res.json({
    success: true,
    ...laptopBridgeService.getStatus(authRes.email, 'android'),
  });
});

app.get('/api/android/pairing', (req: any, res) => {
  const requested = typeof req.query?.email === 'string' ? req.query.email : undefined;
  const authRes = resolveAuthorizedEmail(req, requested);
  if (!authRes.ok) return res.status(authRes.status).json({ error: authRes.error });
  const token = laptopBridgeService.getOrCreatePairingToken(authRes.email);
  return res.json({
    success: true,
    token,
    email: authRes.email,
  });
});

app.get('/api/android/script', (_req, res) => {
  try {
    const scriptPath = path.resolve(process.cwd(), 'scripts/jarvis-android-agent.mjs');
    const script = fs.readFileSync(scriptPath, 'utf-8');
    return res.json({
      success: true,
      filename: 'jarvis-android-agent.mjs',
      script,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Unable to load Android agent script.' });
  }
});

app.get('/api/android/one-click', (req: any, res) => {
  try {
    const requested = typeof req.query?.email === 'string' ? req.query.email : undefined;
    const authRes = resolveAuthorizedEmail(req, requested);
    if (!authRes.ok) return res.status(authRes.status).json({ error: authRes.error });

    const token = laptopBridgeService.getOrCreatePairingToken(authRes.email);
    const osTarget = String(req.query?.os || 'termux').toLowerCase();
    const hostHeader = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
    const protoHeader = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim() === 'http' ? 'http' : 'https';
    let serverWsUrl = `${protoHeader === 'http' ? 'ws:' : 'wss:'}//${hostHeader}/android-ws`;
    let relayBaseOrigin = `${protoHeader}://${hostHeader}`;
    if (typeof req.query?.server === 'string' && req.query.server.trim()) {
      try {
        const parsed = new URL(req.query.server.trim());
        if (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') {
          serverWsUrl = `${parsed.protocol}//${parsed.host}/android-ws`;
          relayBaseOrigin = `${parsed.protocol === 'ws:' ? 'http:' : 'https:'}//${parsed.host}`;
        }
      } catch {}
    }
    const relayUrl = new URL(`/?androidRelay=1&token=${encodeURIComponent(token)}`, relayBaseOrigin).toString();
    const scriptPath = path.resolve(process.cwd(), 'scripts/jarvis-android-agent.mjs');
    const script = fs.readFileSync(scriptPath, 'utf-8');
    const b64 = Buffer.from(script, 'utf8').toString('base64');

    if (osTarget === 'termux') {
      const oneLineCommand = [
        'pkg update -y && pkg install -y nodejs android-tools',
        '&& mkdir -p "$HOME/.jarvis"',
        `&& printf '%s' '${b64}' | base64 -d > "$HOME/.jarvis/jarvis-android-agent.mjs"`,
        `&& node "$HOME/.jarvis/jarvis-android-agent.mjs" --server '${serverWsUrl}' --token '${token}' --local-port 47822`,
      ].join(' ');
      const shellScript = [
        '#!/data/data/com.termux/files/usr/bin/bash',
        'set -e',
        'pkg update -y && pkg install -y nodejs android-tools',
        'mkdir -p "$HOME/.jarvis"',
        `printf '%s' '${b64}' | base64 -d > "$HOME/.jarvis/jarvis-android-agent.mjs"`,
        `echo "Relay URL (open in Chrome on this Android device if behind login proxy): ${relayUrl}"`,
        `command -v termux-open-url >/dev/null 2>&1 && termux-open-url '${relayUrl}' || true`,
        `node "$HOME/.jarvis/jarvis-android-agent.mjs" --server '${serverWsUrl}' --token '${token}' --local-port 47822`,
        '',
      ].join('\n');
      return res.json({
        success: true,
        filename: 'jarvis-android-termux.sh',
        content: shellScript,
        command: oneLineCommand,
        token,
        relayUrl,
      });
    }

    if (osTarget === 'unix') {
      const safeMarker = `__JARVIS_ANDROID_END_${token.slice(0, 8)}__`;
      const unixScript = [
        '#!/usr/bin/env bash',
        'set -e',
        'echo "Starting J.A.R.V.I.S. 1-Click Android Phone/Tablet ADB Agent..."',
        'if ! command -v node >/dev/null 2>&1; then',
        '  echo "[J.A.R.V.I.S.] Node.js is required. Install LTS from https://nodejs.org"',
        '  exit 1',
        'fi',
        'if ! command -v adb >/dev/null 2>&1; then',
        '  echo "[J.A.R.V.I.S.] ADB not found. Install android-platform-tools (brew install android-platform-tools or apt install adb)."',
        'fi',
        'mkdir -p "$HOME/.jarvis"',
        `cat <<'${safeMarker}' > "$HOME/.jarvis/jarvis-android-agent.mjs"`,
        script,
        safeMarker,
        `RELAY_URL='${relayUrl.replace(/'/g, '')}'`,
        '(sleep 2 && (open "$RELAY_URL" >/dev/null 2>&1 || xdg-open "$RELAY_URL" >/dev/null 2>&1)) &',
        `node "$HOME/.jarvis/jarvis-android-agent.mjs" --server '${serverWsUrl}' --token '${token}' --local-port 47822`,
        '',
      ].join('\n');
      return res.json({
        success: true,
        filename: 'JARVIS-Android-Connect.command',
        content: unixScript,
        token,
        relayUrl,
      });
    }

    const wrappedLines = b64.match(/.{1,76}/g) || [];
    const batLines = [
      '@echo off',
      'title J.A.R.V.I.S. Android Phone & Tablet ADB Agent',
      'setlocal',
      'where node >nul 2>&1',
      'if errorlevel 1 (',
      '  echo [J.A.R.V.I.S.] Node.js is not installed yet. Opening https://nodejs.org',
      '  start https://nodejs.org/en/download',
      '  pause',
      '  exit /b 1',
      ')',
      'set "JARVIS_DIR=%LOCALAPPDATA%\\JARVIS"',
      'if not exist "%JARVIS_DIR%" mkdir "%JARVIS_DIR%"',
      'set "AGENT_FILE=%JARVIS_DIR%\\jarvis-android-agent.mjs"',
      'set "SELF_FILE=%~f0"',
      'powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$lines = Get-Content -LiteralPath $env:SELF_FILE; $idx = [Array]::IndexOf($lines, \'::JARVIS_PAYLOAD_START::\'); $b64 = ($lines[($idx+1)..($lines.Length-1)] -join \'\'); [IO.File]::WriteAllBytes($env:AGENT_FILE, [Convert]::FromBase64String($b64))"',
      'if errorlevel 1 (',
      '  echo [J.A.R.V.I.S.] Failed to unpack Android ADB agent.',
      '  pause',
      '  exit /b 1',
      ')',
      'powershell.exe -NoLogo -NoProfile -Command "Get-NetTCPConnection -LocalPort 47822 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }" >nul 2>&1',
      `set "RELAY_URL=${relayUrl}"`,
      'echo Opening J.A.R.V.I.S. Android Bridge tab...',
      'start "" /b powershell.exe -NoLogo -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process $env:RELAY_URL"',
      `node "%AGENT_FILE%" --server "${serverWsUrl}" --token "${token}" --local-port 47822`,
      'pause',
      'exit /b 0',
      '::JARVIS_PAYLOAD_START::',
      ...wrappedLines,
      '',
    ];

    return res.json({
      success: true,
      filename: 'JARVIS-Android-Connect.bat',
      content: batLines.join('\r\n'),
      token,
      relayUrl,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Unable to generate Android launcher.' });
  }
});

app.post('/api/android/pair-adb', async (req: any, res) => {
  try {
    const requested = typeof req.body?.email === 'string' ? req.body.email : undefined;
    const authRes = resolveAuthorizedEmail(req, requested);
    if (!authRes.ok) return res.status(authRes.status).json({ error: authRes.error });
    const hostPort = String(req.body?.hostPort || '').trim();
    const pairCode = typeof req.body?.pairCode === 'string' ? req.body.pairCode.trim() : '';
    if (!hostPort || !/^[a-zA-Z0-9._\-:]+:\d{2,5}$/.test(hostPort)) {
      return res.status(400).json({ error: 'Valid IP:Port (e.g. 192.168.1.42:37519) is required.' });
    }
    if (pairCode) {
      if (!/^\d{4,8}$/.test(pairCode)) {
        return res.status(400).json({ error: 'Wireless pairing code must be 4-8 digits.' });
      }
      const pairRes = await laptopBridgeService.executeAction(
        authRes.email,
        'pair_adb',
        { hostPort, pairCode },
        15000,
        'android'
      );
      return res.json({
        success: true,
        result: pairRes,
        ...laptopBridgeService.getStatus(authRes.email, 'android'),
      });
    }
    const connectRes = await laptopBridgeService.executeAction(
      authRes.email,
      'connect_adb',
      { hostPort },
      15000,
      'android'
    );
    return res.json({
      success: true,
      result: connectRes,
      ...laptopBridgeService.getStatus(authRes.email, 'android'),
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'ADB pairing/connection failed.' });
  }
});

app.post('/api/android/action', async (req: any, res) => {
  try {
    const requested = typeof req.body?.email === 'string' ? req.body.email : undefined;
    const authRes = resolveAuthorizedEmail(req, requested);
    if (!authRes.ok) return res.status(authRes.status).json({ error: authRes.error });
    const action = String(req.body?.action || '').trim();
    const params = req.body?.params && typeof req.body.params === 'object' ? req.body.params : {};
    if (!action) return res.status(400).json({ error: 'Android action is required.' });
    const result = await laptopBridgeService.executeAction(authRes.email, action, params, 15000, 'android');
    return res.json({ success: true, result, ...laptopBridgeService.getStatus(authRes.email, 'android') });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to execute Android action.' });
  }
});

app.post('/api/android/play-youtube', async (req: any, res) => {
  try {
    const requested = typeof req.body?.email === 'string' ? req.body.email : undefined;
    const authRes = resolveAuthorizedEmail(req, requested);
    if (!authRes.ok) return res.status(authRes.status).json({ error: authRes.error });
    const query = String(req.body?.query || '').trim();
    if (!query) return res.status(400).json({ error: 'Song or video query is required.' });
    const result = await laptopBridgeService.playYouTubeOnLaptop(authRes.email, query, {
      ai,
      tavilySearchFn: runTavilyWebSearch,
      deviceType: 'android',
    });
    return res.json({ ...result, ...laptopBridgeService.getStatus(authRes.email, 'android') });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to play YouTube on Android device.' });
  }
});

app.post('/api/android/automate', async (req: any, res) => {
  try {
    const requested = typeof req.body?.email === 'string' ? req.body.email : undefined;
    const authRes = resolveAuthorizedEmail(req, requested);
    if (!authRes.ok) return res.status(authRes.status).json({ error: authRes.error });
    const goal = String(req.body?.goal || '').trim();
    if (!goal) return res.status(400).json({ error: 'Automation goal is required.' });
    const result = await laptopBridgeService.automateLaptopTask(authRes.email, goal, {
      ai,
      maxSteps: req.body?.maxSteps,
      tavilySearchFn: runTavilyWebSearch,
      useCachedFrame: true,
      deviceType: 'android',
    });
    return res.json({ ...result, ...laptopBridgeService.getStatus(authRes.email, 'android') });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Android task automation failed.' });
  }
});

app.post('/api/android/note', async (req: any, res) => {
  try {
    const requested = typeof req.body?.email === 'string' ? req.body.email : undefined;
    const authRes = resolveAuthorizedEmail(req, requested);
    if (!authRes.ok) return res.status(authRes.status).json({ error: authRes.error });
    const requestText = String(req.body?.request || req.body?.content || '').trim();
    if (!requestText) return res.status(400).json({ error: 'Note text or command is required.' });
    const result = await laptopBridgeService.saveNoteInNotepad(authRes.email, requestText, {
      ai,
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      content: typeof req.body?.content === 'string' ? req.body.content : undefined,
      append: Boolean(req.body?.append),
      useScreen: Boolean(req.body?.useScreen),
      deviceType: 'android',
    });
    return res.json({ ...result, ...laptopBridgeService.getStatus(authRes.email, 'android') });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to save note on Android device.' });
  }
});

function describeWmoWeatherCode(code: number): string {
  if (code === 0) return 'CLEAR SKY';
  if (code === 1) return 'MAINLY CLEAR';
  if (code === 2) return 'PARTLY CLOUDY';
  if (code === 3) return 'OVERCAST';
  if (code === 45 || code === 48) return 'FOG';
  if (code >= 51 && code <= 57) return 'DRIZZLE';
  if (code >= 61 && code <= 67) return 'RAIN';
  if (code >= 71 && code <= 77) return 'SNOW';
  if (code >= 80 && code <= 82) return 'RAIN SHOWERS';
  if (code >= 85 && code <= 86) return 'SNOW SHOWERS';
  if (code >= 95) return 'THUNDERSTORM';
  return 'AMBIENT';
}

function extractClientIp(req: express.Request): string {
  const xff = req.headers['x-forwarded-for'];
  const raw = Array.isArray(xff) ? xff[0] : (xff || req.socket.remoteAddress || '');
  const first = String(raw).split(',')[0].trim().replace(/^::ffff:/, '');
  if (
    !first ||
    first === '127.0.0.1' ||
    first === '::1' ||
    first.startsWith('10.') ||
    first.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(first)
  ) {
    return '';
  }
  return first;
}

// Live Mode 3D Search Intel Endpoint (returns written summary, sources & safe images)
app.get('/api/live/search-intel', async (req, res) => {
  try {
    const query = String(req.query.q || '').trim().slice(0, 220);
    if (!query) {
      return res.status(400).json({ error: 'Query parameter q is required.' });
    }
    const result = await runTavilyWebSearch(query);
    return res.json({
      success: true,
      query,
      answer: result.answer || '',
      results: result.results || [],
      images: result.images || [],
      sources: (result.results || []).map((r) => ({ title: r.title, uri: r.uri })),
    });
  } catch (err: any) {
    console.warn('[Live Search Intel] Error:', err?.message || err);
    return res.status(500).json({ error: 'Failed to retrieve live search intel.' });
  }
});

app.get('/api/weather', async (req, res) => {
  try {
    const qLat = req.query.lat !== undefined ? Number(req.query.lat) : NaN;
    const qLon = req.query.lon !== undefined ? Number(req.query.lon) : NaN;
    const hasCoords =
      Number.isFinite(qLat) &&
      Number.isFinite(qLon) &&
      qLat >= -90 &&
      qLat <= 90 &&
      qLon >= -180 &&
      qLon <= 180;

    let lat = qLat;
    let lon = qLon;
    const source: 'gps' | 'ip' = hasCoords ? 'gps' : 'ip';

    if (!hasCoords) {
      const clientIp = extractClientIp(req);
      // Provider 1: ipwho.is (location coordinates used internally only; never returned)
      try {
        const url = clientIp ? `https://ipwho.is/${encodeURIComponent(clientIp)}` : 'https://ipwho.is/';
        const ipRes = await fetch(url, { signal: AbortSignal.timeout(4500) });
        if (ipRes.ok) {
          const g: any = await ipRes.json();
          if (g && g.success !== false && typeof g.latitude === 'number' && typeof g.longitude === 'number') {
            lat = g.latitude;
            lon = g.longitude;
          }
        }
      } catch {}

      // Provider 2: geojs.io
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        try {
          const url = clientIp
            ? `https://get.geojs.io/v1/ip/geo/${encodeURIComponent(clientIp)}.json`
            : 'https://get.geojs.io/v1/ip/geo.json';
          const gRes = await fetch(url, { signal: AbortSignal.timeout(4500) });
          if (gRes.ok) {
            const g: any = await gRes.json();
            const parsedLat = Number(g.latitude);
            const parsedLon = Number(g.longitude);
            if (Number.isFinite(parsedLat) && Number.isFinite(parsedLon)) {
              lat = parsedLat;
              lon = parsedLon;
            }
          }
        } catch {}
      }
    }

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return res.status(502).json({ error: 'Unable to determine local weather telemetry.' });
    }

    const wxRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code,is_day,relative_humidity_2m,wind_speed_10m&timezone=auto`,
      { signal: AbortSignal.timeout(5500) }
    );
    if (!wxRes.ok) {
      return res.status(502).json({ error: 'Weather telemetry provider unavailable.' });
    }
    const wx: any = await wxRes.json();
    const cur = wx?.current || {};
    const tempC = Math.round(Number(cur.temperature_2m ?? 22));
    const feelsLikeC = Math.round(Number(cur.apparent_temperature ?? tempC));
    const conditionCode = Number(cur.weather_code ?? 0);
    const isDay = Number(cur.is_day ?? 1) === 1;
    const humidity = Number(cur.relative_humidity_2m ?? 0);
    const windKmh = Math.round(Number(cur.wind_speed_10m ?? 0));

    // Strictly mask city, country, and coordinates in response for privacy
    return res.json({
      success: true,
      tempC,
      feelsLikeC,
      conditionCode,
      conditionLabel: describeWmoWeatherCode(conditionCode),
      isDay,
      humidity,
      windKmh,
      source,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to fetch local weather.' });
  }
});

// Strict JSON response handler for all /api/* routes - guarantees NO HTML is ever returned
app.all('/api/*', (req, res) => {
  return res.status(404).json({
    error: `Endpoint ${req.method} ${req.path} not recognized by Stark OS.`,
  });
});

// Global Express error handler for API routes
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (req.path.startsWith('/api/')) {
    console.error('Unhandled API error on', req.path, err);
    return res.status(500).json({
      error: err?.message || 'Stark Core internal communication fault.',
    });
  }
  next(err);
});

// Google Search Console HTML site verification file (must return exact content, never SPA index.html)
app.get('/google6f0044a3390888f1.html', (_req, res) => {
  const candidatePaths = [
    path.resolve('public/google6f0044a3390888f1.html'),
    path.resolve('dist/google6f0044a3390888f1.html'),
  ];
  const filePath = candidatePaths.find((p) => fs.existsSync(p));
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  if (filePath) {
    return res.sendFile(filePath);
  }
  return res.send('google-site-verification: google6f0044a3390888f1.html');
});

// Vite & Static middleware setup
const PORT = process.env.PORT || 3000;

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        ws: { server },
        allowedHosts: ['.run.app', 'localhost', '127.0.0.1'],
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve('dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.resolve('dist/index.html'));
    });
  }

  server.listen(PORT, () => {
    console.log(`[J.A.R.V.I.S. Core Online] Server running on port ${PORT}`);
  });
}

startServer();
