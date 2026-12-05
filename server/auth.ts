import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { isMongoConnected } from './db/mongo.ts';
import { isEmailConfigured, sendPasswordResetOtpEmail } from './services/emailService.ts';
import {
  consumeActiveOtp,
  createUser,
  findUserByEmail,
  findUserById,
  getActiveOtp,
  getUserPreferences,
  incrementDailyOtpCounter,
  recordFailedOtpAttempt,
  updateUserPassword,
  upsertPasswordResetOtp,
} from './services/userStore.ts';

const BCRYPT_ROUNDS = 12;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const REMEMBER_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_COOKIE_NAME = 'chartbazaar_session';
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const DAILY_OTP_SEND_LIMIT = 90;
const DUMMY_BCRYPT_HASH = bcrypt.hashSync('kandel-chartbazaar-timing-guard', BCRYPT_ROUNDS);

const runtimeSessionSecret = crypto.randomBytes(32).toString('hex');

export interface AuthenticatedUser {
  id: string;
  email: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const ipRateBuckets = new Map<string, RateBucket>();
const emailCooldowns = new Map<string, number>();
const emailRateBuckets = new Map<string, RateBucket>();

function getSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  return envSecret && envSecret.length > 0 ? envSecret : runtimeSessionSecret;
}

function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  if (email.length < 5 || email.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function hashOtp(email: string, otp: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(`otp:${email}:${otp}`)
    .digest('hex');
}

function verifyOtpHash(email: string, otp: string, storedHash: string): boolean {
  const expected = hashOtp(email, otp);
  const bufA = Buffer.from(expected, 'hex');
  const bufB = Buffer.from(storedHash, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function checkBucket(
  store: Map<string, RateBucket>,
  key: string,
  maxAttempts: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const bucket = store.get(key);
  if (!bucket || bucket.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (bucket.count >= maxAttempts) {
    return { allowed: false, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) };
  }

  bucket.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function createSessionToken(
  user: {
    id: string;
    email: string;
    tokenVersion: number;
  },
  ttlMs: number = SESSION_TTL_MS
): string {
  const now = Date.now();
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      tv: user.tokenVersion,
      iat: now,
      exp: now + ttlMs,
    }),
    'utf8'
  ).toString('base64url');

  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');

  return `${payload}.${sig}`;
}

export function verifySessionTokenPayload(token: string): {
  sub: string;
  email: string;
  tv: number;
} | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, providedSig] = parts;
  if (!payload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');

  const bufA = Buffer.from(providedSig, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      email?: string;
      tv?: number;
      exp?: number;
    };
    if (
      typeof decoded.sub !== 'string' ||
      typeof decoded.email !== 'string' ||
      typeof decoded.tv !== 'number' ||
      typeof decoded.exp !== 'number'
    ) {
      return null;
    }
    if (decoded.exp <= Date.now()) return null;
    return { sub: decoded.sub, email: decoded.email, tv: decoded.tv };
  } catch {
    return null;
  }
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (typeof header !== 'string' || !header.trim()) return result;

  for (const part of header.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawValue);
    } catch {
      result[key] = rawValue;
    }
  }

  return result;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

function extractSessionCredentials(
  req: Request
): { token: string; source: 'bearer' | 'cookie' } | null {
  const bearer = extractBearerToken(req);
  if (bearer) {
    return { token: bearer, source: 'bearer' };
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return { token: cookieToken, source: 'cookie' };
  }
  return null;
}

export function isSafeCookieMutationRequest(req: Pick<Request, 'method' | 'headers'>): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const forwardedHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim().toLowerCase()
      : '';
  const hostHeader = typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : '';

  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  let originMatches = false;
  if (originHeader) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      originMatches =
        (Boolean(forwardedHost) && originHost === forwardedHost) ||
        (Boolean(hostHeader) && originHost === hostHeader);
      if (!originMatches) {
        return false;
      }
    } catch {
      return false;
    }
  }

  const hasCustomHeader =
    typeof req.headers['x-requested-with'] === 'string' &&
    req.headers['x-requested-with'].trim().length > 0;

  return originMatches || hasCustomHeader;
}

function setRememberSessionCookie(res: Response, token: string): void {
  const maxAgeSec = Math.floor(REMEMBER_SESSION_TTL_MS / 1000);
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function clearSessionCookie(res: Response): void {
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const creds = extractSessionCredentials(req);
  if (!creds) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  if (creds.source === 'cookie' && !isSafeCookieMutationRequest(req)) {
    res.status(403).json({ error: 'Cross-site request blocked.' });
    return;
  }

  const decoded = verifySessionTokenPayload(creds.token);
  if (!decoded) {
    if (creds.source === 'cookie') {
      clearSessionCookie(res);
    }
    res.status(401).json({ error: 'Session expired or invalid.' });
    return;
  }

  const user = await findUserById(decoded.sub);
  if (!user || user.tokenVersion !== decoded.tv) {
    if (creds.source === 'cookie') {
      clearSessionCookie(res);
    }
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }

  req.user = { id: user.id, email: user.email };
  next();
}

export async function handleAuthStatus(req: Request, res: Response): Promise<void> {
  const creds = extractSessionCredentials(req);
  const decoded = creds ? verifySessionTokenPayload(creds.token) : null;
  let user: AuthenticatedUser | null = null;

  if (decoded) {
    const found = await findUserById(decoded.sub);
    if (found && found.tokenVersion === decoded.tv) {
      user = { id: found.id, email: found.email };
    }
  }

  if (creds?.source === 'cookie' && user === null) {
    clearSessionCookie(res);
  }

  res.json({
    authenticated: user !== null,
    user,
    emailDeliveryConfigured: isEmailConfigured(),
    dbConnected: isMongoConnected(),
  });
}

export async function handleSignup(req: Request, res: Response): Promise<void> {
  const ip = getClientIp(req);
  const ipCheck = checkBucket(ipRateBuckets, `signup:${ip}`, 15, 15 * 60 * 1000);
  if (!ipCheck.allowed) {
    res.status(429).json({
      error: `Too many sign-up attempts. Try again in ${ipCheck.retryAfterSec}s.`,
    });
    return;
  }

  const email = normalizeEmail(req.body?.email);
  if (!email) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    return;
  }

  const existing = await findUserByEmail(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  try {
    const user = await createUser(email, passwordHash);
    const token = createSessionToken(user);
    clearSessionCookie(res);
    const preferences = await getUserPreferences(user.id);
    res.status(201).json({
      token,
      user: { id: user.id, email: user.email },
      preferences,
    });
  } catch (err) {
    const code = (err as { code?: number } | null)?.code;
    if (code === 11000) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    throw err;
  }
}

export async function handleLogin(req: Request, res: Response): Promise<void> {
  const ip = getClientIp(req);
  const ipCheck = checkBucket(ipRateBuckets, `login:${ip}`, 20, 15 * 60 * 1000);
  if (!ipCheck.allowed) {
    res.status(429).json({
      error: `Too many login attempts. Try again in ${ipCheck.retryAfterSec}s.`,
    });
    return;
  }

  const email = normalizeEmail(req.body?.email);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const emailCheck = checkBucket(emailRateBuckets, `login:${email}`, 20, 15 * 60 * 1000);
  if (!emailCheck.allowed) {
    res.status(429).json({
      error: `Too many login attempts for this account. Try again in ${emailCheck.retryAfterSec}s.`,
    });
    return;
  }

  const user = await findUserByEmail(email);
  const hashToCheck = user ? user.passwordHash : DUMMY_BCRYPT_HASH;
  const passwordMatches = await bcrypt.compare(password, hashToCheck);

  if (!user || !passwordMatches) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const rememberMe = req.body?.rememberMe === true;
  const token = createSessionToken(
    user,
    rememberMe ? REMEMBER_SESSION_TTL_MS : SESSION_TTL_MS
  );
  if (rememberMe) {
    setRememberSessionCookie(res, token);
  } else {
    clearSessionCookie(res);
  }
  const preferences = await getUserPreferences(user.id);
  res.json({
    token,
    user: { id: user.id, email: user.email },
    preferences,
  });
}

export function handleLogout(req: Request, res: Response): void {
  if (!isSafeCookieMutationRequest(req)) {
    res.status(403).json({ error: 'Cross-site request blocked.' });
    return;
  }
  clearSessionCookie(res);
  res.status(200).json({ ok: true });
}

const GENERIC_FORGOT_MESSAGE =
  'If an account exists for that email, a 6-digit verification code has been sent.';

export async function handleForgotPassword(req: Request, res: Response): Promise<void> {
  const ip = getClientIp(req);
  const ipCheck = checkBucket(ipRateBuckets, `forgot:${ip}`, 10, 15 * 60 * 1000);
  if (!ipCheck.allowed) {
    res.status(429).json({
      error: `Too many password reset requests. Try again in ${ipCheck.retryAfterSec}s.`,
    });
    return;
  }

  const email = normalizeEmail(req.body?.email);
  if (!email) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  // Enforce resend cooldown & per-email limits identically regardless of account existence
  const now = Date.now();
  const nextAllowedAt = emailCooldowns.get(email) ?? 0;
  if (nextAllowedAt > now) {
    const retryAfterSeconds = Math.ceil((nextAllowedAt - now) / 1000);
    res.status(429).json({
      error: `Please wait ${retryAfterSeconds}s before requesting another code.`,
      retryAfterSeconds,
    });
    return;
  }

  const emailDailyCheck = checkBucket(
    emailRateBuckets,
    `otp_daily:${email}`,
    5,
    24 * 60 * 60 * 1000
  );
  if (!emailDailyCheck.allowed) {
    res.status(429).json({
      error: 'Daily reset code limit reached for this email. Try again tomorrow.',
    });
    return;
  }

  const withinDailyQuota = await incrementDailyOtpCounter(DAILY_OTP_SEND_LIMIT);
  if (!withinDailyQuota) {
    res.status(429).json({
      error: 'Daily password reset email limit reached. Please try again tomorrow.',
    });
    return;
  }

  emailCooldowns.set(email, now + OTP_RESEND_COOLDOWN_MS);

  const user = await findUserByEmail(email);
  if (user && isEmailConfigured()) {
    const otp = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
    const otpHash = hashOtp(email, otp);
    const expiresAt = new Date(now + OTP_TTL_MS);

    await upsertPasswordResetOtp(email, otpHash, expiresAt);
    await sendPasswordResetOtpEmail(email, otp);
  }

  // Always return the exact same response whether or not an account exists
  res.status(200).json({
    message: GENERIC_FORGOT_MESSAGE,
    cooldownSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
  });
}

const GENERIC_OTP_ERROR = 'Invalid or expired verification code.';

export async function handleResetPassword(req: Request, res: Response): Promise<void> {
  const ip = getClientIp(req);
  const ipCheck = checkBucket(ipRateBuckets, `reset:${ip}`, 15, 15 * 60 * 1000);
  if (!ipCheck.allowed) {
    res.status(429).json({
      error: `Too many verification attempts. Try again in ${ipCheck.retryAfterSec}s.`,
    });
    return;
  }

  const email = normalizeEmail(req.body?.email);
  const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (!email) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  if (!/^\d{6}$/.test(otp)) {
    res.status(400).json({ error: 'Enter the 6-digit numeric verification code.' });
    return;
  }

  if (newPassword.length < 8 || newPassword.length > 128) {
    res.status(400).json({ error: 'New password must be between 8 and 128 characters.' });
    return;
  }

  const user = await findUserByEmail(email);
  const activeOtp = user ? await getActiveOtp(email) : null;

  if (!user || !activeOtp) {
    res.status(400).json({ error: GENERIC_OTP_ERROR });
    return;
  }

  const matches = verifyOtpHash(email, otp, activeOtp.otpHash);
  if (!matches) {
    await recordFailedOtpAttempt(email);
    res.status(400).json({ error: GENERIC_OTP_ERROR });
    return;
  }

  const consumed = await consumeActiveOtp(activeOtp.id, email);
  if (!consumed) {
    res.status(400).json({ error: GENERIC_OTP_ERROR });
    return;
  }

  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await updateUserPassword(email, passwordHash);
  clearSessionCookie(res);

  res.status(200).json({
    message: 'Password updated. All previous sessions have been signed out.',
  });
}
