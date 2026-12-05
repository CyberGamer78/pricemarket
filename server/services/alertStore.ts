import crypto from 'node:crypto';
import { AlertModel } from '../db/models.ts';
import { isMongoConnected } from '../db/mongo.ts';
import {
  USER_RESOURCE_LIMITS,
  assertWithinUserLimit,
} from './userStore.ts';

export type AlertCondition = 'above' | 'below' | 'cross';
export type AlertFrequency = 'once' | 'every';

export interface StoredAlert {
  id: string;
  symbol: string;
  condition: AlertCondition;
  targetPrice: number;
  frequency: AlertFrequency;
  note?: string;
  active: boolean;
  triggeredAt: string | null;
  lastEvaluatedPrice: number | null;
  createdAt: string;
}

const memAlerts = new Map<string, StoredAlert[]>();

function isValidAlertId(id: string): boolean {
  if (isMongoConnected()) {
    return /^[a-f0-9]{24}$/i.test(id);
  }
  return /^[a-f0-9-]{8,64}$/i.test(id);
}

export function isValidAlertCondition(val: unknown): val is AlertCondition {
  return val === 'above' || val === 'below' || val === 'cross';
}

export function isValidAlertFrequency(val: unknown): val is AlertFrequency {
  return val === 'once' || val === 'every';
}

export async function listAlertsForUser(
  userId: string,
  symbol?: string
): Promise<StoredAlert[]> {
  if (isMongoConnected()) {
    const filter: { userId: string; symbol?: string } = { userId };
    if (symbol) filter.symbol = symbol;
    const docs = await AlertModel.find(filter).sort({ createdAt: -1 }).lean();
    return docs.map((d) => ({
      id: String(d._id),
      symbol: d.symbol,
      condition: d.condition,
      targetPrice: d.targetPrice,
      frequency: d.frequency,
      note: d.note,
      active: d.active,
      triggeredAt: d.triggeredAt ? new Date(d.triggeredAt).toISOString() : null,
      lastEvaluatedPrice: typeof d.lastEvaluatedPrice === 'number' ? d.lastEvaluatedPrice : null,
      createdAt: new Date(d.createdAt).toISOString(),
    }));
  }

  const list = memAlerts.get(userId) ?? [];
  const filtered = symbol ? list.filter((a) => a.symbol === symbol) : list;
  return filtered.map((a) => ({ ...a }));
}

export async function createAlertForUser(
  userId: string,
  input: {
    symbol: string;
    condition: AlertCondition;
    targetPrice: number;
    frequency: AlertFrequency;
    note?: string;
    lastEvaluatedPrice?: number | null;
  }
): Promise<StoredAlert> {
  if (isMongoConnected()) {
    const count = await AlertModel.countDocuments({ userId });
    assertWithinUserLimit('price alerts', count, USER_RESOURCE_LIMITS.maxAlerts);

    const doc = await AlertModel.create({
      userId,
      symbol: input.symbol,
      condition: input.condition,
      targetPrice: input.targetPrice,
      frequency: input.frequency,
      note: input.note,
      active: true,
      triggeredAt: null,
      lastEvaluatedPrice:
        typeof input.lastEvaluatedPrice === 'number' && Number.isFinite(input.lastEvaluatedPrice)
          ? input.lastEvaluatedPrice
          : null,
    });

    return {
      id: String(doc._id),
      symbol: doc.symbol,
      condition: doc.condition,
      targetPrice: doc.targetPrice,
      frequency: doc.frequency,
      note: doc.note,
      active: doc.active,
      triggeredAt: null,
      lastEvaluatedPrice:
        typeof doc.lastEvaluatedPrice === 'number' ? doc.lastEvaluatedPrice : null,
      createdAt: new Date(doc.createdAt).toISOString(),
    };
  }

  const existing = memAlerts.get(userId) ?? [];
  assertWithinUserLimit('price alerts', existing.length, USER_RESOURCE_LIMITS.maxAlerts);

  const created: StoredAlert = {
    id: crypto.randomUUID(),
    symbol: input.symbol,
    condition: input.condition,
    targetPrice: input.targetPrice,
    frequency: input.frequency,
    note: input.note,
    active: true,
    triggeredAt: null,
    lastEvaluatedPrice:
      typeof input.lastEvaluatedPrice === 'number' && Number.isFinite(input.lastEvaluatedPrice)
        ? input.lastEvaluatedPrice
        : null,
    createdAt: new Date().toISOString(),
  };

  memAlerts.set(userId, [created, ...existing]);
  return { ...created };
}

export async function updateAlertForUser(
  userId: string,
  alertId: string,
  updates: {
    active?: boolean;
    condition?: AlertCondition;
    targetPrice?: number;
    frequency?: AlertFrequency;
    note?: string;
    triggeredAt?: string | null;
    lastEvaluatedPrice?: number | null;
  }
): Promise<StoredAlert | 'invalid_id' | null> {
  if (!isValidAlertId(alertId)) {
    return 'invalid_id';
  }

  if (isMongoConnected()) {
    const $set: Record<string, unknown> = {};
    if (typeof updates.active === 'boolean') $set.active = updates.active;
    if (updates.condition) $set.condition = updates.condition;
    if (typeof updates.targetPrice === 'number') $set.targetPrice = updates.targetPrice;
    if (updates.frequency) $set.frequency = updates.frequency;
    if (updates.note !== undefined) $set.note = updates.note;
    if (updates.triggeredAt !== undefined) {
      $set.triggeredAt = updates.triggeredAt ? new Date(updates.triggeredAt) : null;
    }
    if (updates.lastEvaluatedPrice !== undefined) {
      $set.lastEvaluatedPrice = updates.lastEvaluatedPrice;
    }

    const doc = await AlertModel.findOneAndUpdate(
      { _id: alertId, userId },
      { $set },
      { new: true }
    ).lean();

    if (!doc) return null;
    return {
      id: String(doc._id),
      symbol: doc.symbol,
      condition: doc.condition,
      targetPrice: doc.targetPrice,
      frequency: doc.frequency,
      note: doc.note,
      active: doc.active,
      triggeredAt: doc.triggeredAt ? new Date(doc.triggeredAt).toISOString() : null,
      lastEvaluatedPrice: typeof doc.lastEvaluatedPrice === 'number' ? doc.lastEvaluatedPrice : null,
      createdAt: new Date(doc.createdAt).toISOString(),
    };
  }

  const existing = memAlerts.get(userId) ?? [];
  const idx = existing.findIndex((a) => a.id === alertId);
  if (idx === -1) return null;

  const updated: StoredAlert = {
    ...existing[idx],
    ...(typeof updates.active === 'boolean' ? { active: updates.active } : {}),
    ...(updates.condition ? { condition: updates.condition } : {}),
    ...(typeof updates.targetPrice === 'number' ? { targetPrice: updates.targetPrice } : {}),
    ...(updates.frequency ? { frequency: updates.frequency } : {}),
    ...(updates.note !== undefined ? { note: updates.note } : {}),
    ...(updates.triggeredAt !== undefined ? { triggeredAt: updates.triggeredAt } : {}),
    ...(updates.lastEvaluatedPrice !== undefined
      ? { lastEvaluatedPrice: updates.lastEvaluatedPrice }
      : {}),
  };

  existing[idx] = updated;
  return { ...updated };
}

export async function deleteAlertForUser(
  userId: string,
  alertId: string
): Promise<boolean | 'invalid_id'> {
  if (!isValidAlertId(alertId)) {
    return 'invalid_id';
  }

  if (isMongoConnected()) {
    const res = await AlertModel.deleteOne({ _id: alertId, userId });
    return res.deletedCount > 0;
  }

  const existing = memAlerts.get(userId) ?? [];
  const next = existing.filter((a) => a.id !== alertId);
  if (next.length === existing.length) return false;
  memAlerts.set(userId, next);
  return true;
}
