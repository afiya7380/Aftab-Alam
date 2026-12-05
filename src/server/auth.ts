import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { isCustomAvatarDataUrl, isValidPresetAvatarId } from '../shared/avatar.ts';
import { db, getUserProfileById, type DbUserRow } from './db.ts';

const MAX_DECODED_AVATAR_BYTES = 135_000;

export function isSafeUploadedAvatarDataUrl(value: unknown): value is string {
  if (!isCustomAvatarDataUrl(value)) return false;
  const commaIdx = value.indexOf(',');
  if (commaIdx === -1) return false;
  const header = value.slice(0, commaIdx);
  const b64 = value.slice(commaIdx + 1);
  let buf: Buffer;
  try {
    buf = Buffer.from(b64, 'base64');
  } catch {
    return false;
  }
  if (buf.length < 12 || buf.length > MAX_DECODED_AVATAR_BYTES) return false;

  if (header === 'data:image/png;base64') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (header === 'data:image/jpeg;base64') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (header === 'data:image/webp;base64') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

export function isAcceptedAvatarId(value: unknown): value is string {
  return isValidPresetAvatarId(value) || isSafeUploadedAvatarDataUrl(value);
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days
const SESSION_TTL_SEC = Math.floor(SESSION_TTL_MS / 1000);
export const SESSION_COOKIE_NAME = 'du_session';

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string') {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return false;
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const secure = isHttpsRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${SESSION_TTL_SEC}`,
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    attrs.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isHttpsRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'Max-Age=0',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    attrs.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

export function getBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
}

export function getCookieSessionToken(cookieHeader: string | undefined): string | undefined {
  const cookies = parseCookies(cookieHeader);
  const val = cookies[SESSION_COOKIE_NAME];
  return val && val.length > 0 ? val : undefined;
}

export function verifySameOriginRequest(headers: Request['headers']): boolean {
  if (headers['x-requested-with']) return true;
  const rawHost = (headers['x-forwarded-host'] || headers.host || '').toString().split(',')[0].trim().toLowerCase();
  if (!rawHost) return false;
  const origin = headers.origin;
  if (origin) {
    try {
      return new URL(origin).host.toLowerCase() === rawHost;
    } catch {
      return false;
    }
  }
  const referer = headers.referer;
  if (referer) {
    try {
      return new URL(referer).host.toLowerCase() === rawHost;
    } catch {
      return false;
    }
  }
  return false;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function createSession(userId: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    token,
    userId,
    expiresAt
  );
  return token;
}

export function verifySessionToken(token: string | undefined | null): string | null {
  if (!token || typeof token !== 'string') return null;
  const row = db
    .prepare('SELECT user_id, expires_at FROM sessions WHERE token = ?')
    .get(token) as { user_id: string; expires_at: number } | undefined;
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return row.user_id;
}

export function deleteSession(token: string): void {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function sanitizeUsername(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_\-. ]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 20);
}

export interface AuthedRequest extends Request {
  userId?: string;
  authToken?: string;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const bearer = getBearerToken(req);
  const cookieTok = bearer ? undefined : getCookieSessionToken(req.headers.cookie);
  const token = bearer ?? cookieTok;

  const isMutating = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS';
  if (!bearer && cookieTok && isMutating && !verifySameOriginRequest(req.headers)) {
    res.status(403).json({ error: 'Cross-origin request blocked.' });
    return;
  }

  const userId = verifySessionToken(token);
  if (!userId) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  req.userId = userId;
  req.authToken = token;
  next();
}

export function createGuestUser(requestedName?: string, avatarId?: string): { token: string; userId: string } {
  const baseName = requestedName ? sanitizeUsername(requestedName) : '';
  const suffix = crypto.randomInt(1000, 9999);
  let username = baseName.length >= 2 ? baseName : `Player_${suffix}`;

  // Guarantee uniqueness
  const existing = db.prepare('SELECT 1 FROM users WHERE LOWER(username) = LOWER(?)').get(username);
  if (existing) {
    username = `${username.slice(0, 14)}_${crypto.randomInt(100, 999)}`;
  }

  const userId = `usr_${crypto.randomUUID()}`;
  const validAvatars = ['tactician', 'phoenix', 'cipher', 'emerald', 'prism', 'obsidian'];
  const chosenAvatar = isAcceptedAvatarId(avatarId)
    ? avatarId
    : validAvatars[crypto.randomInt(0, 4)];

  db.prepare(
    `INSERT INTO users (id, username, email, password_hash, is_guest, avatar_id, created_at)
     VALUES (?, ?, NULL, NULL, 1, ?, ?)`
  ).run(userId, username, chosenAvatar, Date.now());

  const token = createSession(userId);
  return { token, userId };
}

export function registerEmailUser(params: {
  username: string;
  email: string;
  password: string;
  avatarId?: string;
  upgradeGuestUserId?: string;
}): { ok: boolean; error?: string; token?: string; userId?: string } {
  const username = sanitizeUsername(params.username);
  const email = params.email.trim().toLowerCase();

  if (username.length < 3) {
    return { ok: false, error: 'Username must be at least 3 characters.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  if (params.password.length < 6) {
    return { ok: false, error: 'Password must be at least 6 characters.' };
  }

  const emailTaken = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: string } | undefined;
  if (emailTaken) {
    return { ok: false, error: 'An account with this email already exists.' };
  }

  const nameTaken = db
    .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ?')
    .get(username, params.upgradeGuestUserId ?? '') as { id: string } | undefined;
  if (nameTaken) {
    return { ok: false, error: 'That username is already taken.' };
  }

  const passwordHash = hashPassword(params.password);

  if (params.upgradeGuestUserId) {
    const guestRow = db
      .prepare('SELECT * FROM users WHERE id = ? AND is_guest = 1')
      .get(params.upgradeGuestUserId) as DbUserRow | undefined;
    if (guestRow) {
      const nextAvatar = isAcceptedAvatarId(params.avatarId) ? params.avatarId : guestRow.avatar_id;
      db.prepare(
        'UPDATE users SET username = ?, email = ?, password_hash = ?, avatar_id = ?, is_guest = 0 WHERE id = ?'
      ).run(username, email, passwordHash, nextAvatar, guestRow.id);
      const token = createSession(guestRow.id);
      return { ok: true, token, userId: guestRow.id };
    }
  }

  const userId = `usr_${crypto.randomUUID()}`;
  const chosenAvatar = isAcceptedAvatarId(params.avatarId) ? params.avatarId : 'tactician';

  db.prepare(
    `INSERT INTO users (id, username, email, password_hash, is_guest, avatar_id, created_at)
     VALUES (?, ?, ?, ?, 0, ?, ?)`
  ).run(userId, username, email, passwordHash, chosenAvatar, Date.now());

  const token = createSession(userId);
  return { ok: true, token, userId };
}

export function loginEmailUser(
  emailOrUsername: string,
  password: string
): { ok: boolean; error?: string; token?: string; userId?: string } {
  const identifier = emailOrUsername.trim();
  if (!identifier || !password) {
    return { ok: false, error: 'Email/username and password are required.' };
  }

  const row = db
    .prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?)')
    .get(identifier, identifier) as DbUserRow | undefined;

  if (!row || !row.password_hash || !verifyPassword(password, row.password_hash)) {
    return { ok: false, error: 'Invalid credentials.' };
  }

  const token = createSession(row.id);
  return { ok: true, token, userId: row.id };
}

export function buildUserPayload(userId: string, onlineUserIds?: Set<string>) {
  return getUserProfileById(userId, onlineUserIds);
}
