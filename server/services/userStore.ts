import crypto from 'node:crypto';
import {
  DailyCounterModel,
  PasswordResetOtpModel,
  UserModel,
  UserPreferencesModel,
} from '../db/models.ts';
import { isMongoConnected } from '../db/mongo.ts';

export const USER_RESOURCE_LIMITS = {
  maxDrawingsPerSymbol: 200,
  maxTotalDrawings: 1000,
  maxScripts: 50,
  maxWatchlistItems: 100,
  maxAlerts: 100,
  maxIndicators: 12,
  maxPaperPositions: 50,
  maxPaperOpenOrders: 100,
  maxPaperOrdersStored: 500,
  maxPaperAccounts: 15,
  maxPaperFundTxnsStored: 500,
  maxPaperArchivesStored: 100,
} as const;

export class UserQuotaError extends Error {
  statusCode = 403;

  constructor(message: string) {
    super(message);
    this.name = 'UserQuotaError';
  }
}

export function assertWithinUserLimit(
  resourceName: string,
  currentCount: number,
  maxAllowed: number
): void {
  if (currentCount >= maxAllowed) {
    throw new UserQuotaError(
      `Maximum limit of ${maxAllowed} ${resourceName} per user has been reached.`
    );
  }
}

export interface StoredUser {
  id: string;
  email: string;
  passwordHash: string;
  tokenVersion: number;
}

export interface StoredOtp {
  id: string;
  email: string;
  otpHash: string;
  expiresAt: Date;
  attempts: number;
  used: boolean;
}

export interface StoredIndicatorConfig {
  instanceId: string;
  indicatorId: string;
  visible: boolean;
  params: Record<string, number | string | boolean>;
}

export interface UserPreferences {
  lastSymbol: string;
  lastInterval: string;
  theme: 'dark' | 'light';
  paperCurrency: 'INR' | 'USD';
  lastPaperAccountId?: string;
  indicators: StoredIndicatorConfig[];
}

const DEFAULT_PREFS: UserPreferences = {
  lastSymbol: '^NSEI',
  lastInterval: '1d',
  theme: 'dark',
  paperCurrency: 'INR',
  lastPaperAccountId: undefined,
  indicators: [],
};

const memUsersByEmail = new Map<string, StoredUser>();
const memUsersById = new Map<string, StoredUser>();
const memOtps = new Map<string, StoredOtp>();
const memPrefs = new Map<string, UserPreferences>();
const memDailyCounters = new Map<string, { count: number; expiresAt: number }>();

export async function findUserByEmail(email: string): Promise<StoredUser | null> {
  const normalized = email.trim().toLowerCase();
  if (isMongoConnected()) {
    const doc = await UserModel.findOne({ email: normalized }).lean();
    if (!doc) return null;
    return {
      id: String(doc._id),
      email: doc.email,
      passwordHash: doc.passwordHash,
      tokenVersion: doc.tokenVersion,
    };
  }
  return memUsersByEmail.get(normalized) ?? null;
}

export async function findUserById(userId: string): Promise<StoredUser | null> {
  if (isMongoConnected()) {
    if (!/^[a-f0-9]{24}$/i.test(userId)) {
      return null;
    }
    const doc = await UserModel.findById(userId).lean();
    if (!doc) return null;
    return {
      id: String(doc._id),
      email: doc.email,
      passwordHash: doc.passwordHash,
      tokenVersion: doc.tokenVersion,
    };
  }
  return memUsersById.get(userId) ?? null;
}

export async function createUser(email: string, passwordHash: string): Promise<StoredUser> {
  const normalized = email.trim().toLowerCase();
  if (isMongoConnected()) {
    const doc = await UserModel.create({
      email: normalized,
      passwordHash,
      tokenVersion: 0,
    });
    return {
      id: String(doc._id),
      email: doc.email,
      passwordHash: doc.passwordHash,
      tokenVersion: doc.tokenVersion,
    };
  }

  if (memUsersByEmail.has(normalized)) {
    const err = new Error('Duplicate email') as Error & { code?: number };
    err.code = 11000;
    throw err;
  }

  const user: StoredUser = {
    id: crypto.randomUUID(),
    email: normalized,
    passwordHash,
    tokenVersion: 0,
  };
  memUsersByEmail.set(normalized, user);
  memUsersById.set(user.id, user);
  return user;
}

export async function updateUserPassword(email: string, passwordHash: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (isMongoConnected()) {
    const res = await UserModel.updateOne(
      { email: normalized },
      { $set: { passwordHash }, $inc: { tokenVersion: 1 } }
    );
    return res.matchedCount > 0;
  }

  const existing = memUsersByEmail.get(normalized);
  if (!existing) return false;
  existing.passwordHash = passwordHash;
  existing.tokenVersion += 1;
  return true;
}

export async function upsertPasswordResetOtp(
  email: string,
  otpHash: string,
  expiresAt: Date
): Promise<void> {
  const normalized = email.trim().toLowerCase();
  if (isMongoConnected()) {
    await PasswordResetOtpModel.findOneAndUpdate(
      { email: normalized },
      {
        $set: {
          email: normalized,
          otpHash,
          expiresAt,
          attempts: 0,
          used: false,
          createdAt: new Date(),
        },
      },
      { upsert: true, new: true }
    );
    return;
  }

  memOtps.set(normalized, {
    id: crypto.randomUUID(),
    email: normalized,
    otpHash,
    expiresAt,
    attempts: 0,
    used: false,
  });
}

export async function getActiveOtp(email: string): Promise<StoredOtp | null> {
  const normalized = email.trim().toLowerCase();
  const now = new Date();

  if (isMongoConnected()) {
    const doc = await PasswordResetOtpModel.findOne({
      email: normalized,
      used: false,
      expiresAt: { $gt: now },
      attempts: { $lt: 5 },
    }).lean();
    if (!doc) return null;
    return {
      id: String(doc._id),
      email: doc.email,
      otpHash: doc.otpHash,
      expiresAt: new Date(doc.expiresAt),
      attempts: doc.attempts,
      used: doc.used,
    };
  }

  const record = memOtps.get(normalized);
  if (!record || record.used || record.expiresAt <= now || record.attempts >= 5) {
    return null;
  }
  return record;
}

export async function recordFailedOtpAttempt(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  if (isMongoConnected()) {
    const updated = await PasswordResetOtpModel.findOneAndUpdate(
      { email: normalized, used: false },
      { $inc: { attempts: 1 } },
      { new: true }
    );
    if (updated && updated.attempts >= 5) {
      await PasswordResetOtpModel.updateOne({ _id: updated._id }, { $set: { used: true } });
    }
    return;
  }

  const record = memOtps.get(normalized);
  if (!record || record.used) return;
  record.attempts += 1;
  if (record.attempts >= 5) {
    record.used = true;
  }
}

export async function consumeActiveOtp(otpId: string, email: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  const now = new Date();

  if (isMongoConnected()) {
    const doc = await PasswordResetOtpModel.findOneAndUpdate(
      {
        _id: otpId,
        email: normalized,
        used: false,
        attempts: { $lt: 5 },
        expiresAt: { $gt: now },
      },
      { $set: { used: true } },
      { new: true }
    );
    return doc !== null;
  }

  const record = memOtps.get(normalized);
  if (
    !record ||
    record.id !== otpId ||
    record.used ||
    record.attempts >= 5 ||
    record.expiresAt <= now
  ) {
    return false;
  }
  record.used = true;
  return true;
}

export async function incrementDailyOtpCounter(maxPerDay: number): Promise<boolean> {
  const utcDate = new Date().toISOString().slice(0, 10);
  const key = `otp_daily:${utcDate}`;
  const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

  if (isMongoConnected()) {
    try {
      const doc = await DailyCounterModel.findOneAndUpdate(
        { key, count: { $lt: maxPerDay } },
        {
          $inc: { count: 1 },
          $setOnInsert: { expiresAt },
        },
        { upsert: true, new: true }
      );
      return doc !== null;
    } catch (err) {
      const code = (err as { code?: number } | null)?.code;
      if (code === 11000) {
        // Concurrent upsert race on first document or limit reached; retry increment conditionally
        const retried = await DailyCounterModel.findOneAndUpdate(
          { key, count: { $lt: maxPerDay } },
          { $inc: { count: 1 } },
          { new: true }
        );
        return retried !== null;
      }
      throw err;
    }
  }

  const now = Date.now();
  const existing = memDailyCounters.get(key);
  if (!existing || existing.expiresAt <= now) {
    memDailyCounters.set(key, { count: 1, expiresAt: expiresAt.getTime() });
    return true;
  }
  if (existing.count >= maxPerDay) {
    return false;
  }
  existing.count += 1;
  return true;
}

export async function getUserPreferences(userId: string): Promise<UserPreferences> {
  if (isMongoConnected()) {
    const doc = await UserPreferencesModel.findOne({ userId }).lean();
    if (!doc) return { ...DEFAULT_PREFS, indicators: [] };
    return {
      lastSymbol: doc.lastSymbol,
      lastInterval: doc.lastInterval,
      theme: doc.theme === 'light' ? 'light' : 'dark',
      paperCurrency: doc.paperCurrency === 'USD' ? 'USD' : 'INR',
      lastPaperAccountId:
        typeof doc.lastPaperAccountId === 'string' && doc.lastPaperAccountId
          ? doc.lastPaperAccountId
          : undefined,
      indicators: Array.isArray(doc.indicators) ? doc.indicators : [],
    };
  }

  return memPrefs.get(userId) ?? { ...DEFAULT_PREFS, indicators: [] };
}

export async function saveUserPreferences(
  userId: string,
  partial: Partial<UserPreferences>
): Promise<UserPreferences> {
  const current = await getUserPreferences(userId);
  const next: UserPreferences = {
    lastSymbol: partial.lastSymbol ?? current.lastSymbol,
    lastInterval: partial.lastInterval ?? current.lastInterval,
    theme: partial.theme ?? current.theme,
    paperCurrency: partial.paperCurrency ?? current.paperCurrency,
    lastPaperAccountId:
      partial.lastPaperAccountId !== undefined
        ? partial.lastPaperAccountId
        : current.lastPaperAccountId,
    indicators: partial.indicators ?? current.indicators,
  };

  if (isMongoConnected()) {
    await UserPreferencesModel.updateOne(
      { userId },
      {
        $set: {
          lastSymbol: next.lastSymbol,
          lastInterval: next.lastInterval,
          theme: next.theme,
          paperCurrency: next.paperCurrency,
          lastPaperAccountId: next.lastPaperAccountId ?? '',
          indicators: next.indicators,
          updatedAt: new Date(),
        },
      },
      { upsert: true }
    );
    return next;
  }

  memPrefs.set(userId, next);
  return next;
}
