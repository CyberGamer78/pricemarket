import { DrawingModel } from '../db/models.ts';
import { isMongoConnected } from '../db/mongo.ts';
import {
  USER_RESOURCE_LIMITS,
  UserQuotaError,
  assertWithinUserLimit,
} from './userStore.ts';

export const ALLOWED_DRAWING_TYPES = [
  'trendline',
  'ray',
  'horizontal',
  'vertical',
  'rectangle',
  'channel',
  'fib',
  'text',
  'brush',
  'measure',
  'long',
  'short',
] as const;

export type DrawingToolType = (typeof ALLOWED_DRAWING_TYPES)[number];

export interface DrawingAnchor {
  time: number;
  price: number;
}

export interface DrawingStyle {
  color: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  fillColor?: string;
  fillOpacity?: number;
  fontSize?: number;
}

export interface StoredDrawing {
  id: string;
  symbol: string;
  type: DrawingToolType;
  anchors: DrawingAnchor[];
  style: DrawingStyle;
  text?: string;
  locked: boolean;
  hidden: boolean;
}

const memDrawings = new Map<string, Map<string, StoredDrawing[]>>();

function isAllowedDrawingType(val: string): val is DrawingToolType {
  return (ALLOWED_DRAWING_TYPES as readonly string[]).includes(val);
}

function sanitizeColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  return fallback;
}

export function validateDrawingPayload(
  raw: unknown,
  symbol: string
): StoredDrawing | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  if (!id || id.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(id)) return null;

  const type = typeof obj.type === 'string' ? obj.type.trim() : '';
  if (!isAllowedDrawingType(type)) return null;

  if (!Array.isArray(obj.anchors) || obj.anchors.length === 0 || obj.anchors.length > 2000) {
    return null;
  }

  const anchors: DrawingAnchor[] = [];
  for (const item of obj.anchors) {
    if (!item || typeof item !== 'object') return null;
    const a = item as Record<string, unknown>;
    if (
      typeof a.time !== 'number' ||
      !Number.isFinite(a.time) ||
      typeof a.price !== 'number' ||
      !Number.isFinite(a.price)
    ) {
      return null;
    }
    anchors.push({ time: a.time, price: a.price });
  }

  const rawStyle =
    obj.style && typeof obj.style === 'object' ? (obj.style as Record<string, unknown>) : {};
  const lineStyle =
    rawStyle.lineStyle === 'dashed' || rawStyle.lineStyle === 'dotted'
      ? rawStyle.lineStyle
      : 'solid';
  const lineWidthRaw = typeof rawStyle.lineWidth === 'number' ? rawStyle.lineWidth : 2;
  const lineWidth = Math.max(1, Math.min(6, Math.round(lineWidthRaw)));

  const style: DrawingStyle = {
    color: sanitizeColor(rawStyle.color, '#38BDF8'),
    lineWidth,
    lineStyle,
  };

  if (typeof rawStyle.fillColor === 'string') {
    style.fillColor = sanitizeColor(rawStyle.fillColor, style.color);
  }
  if (typeof rawStyle.fillOpacity === 'number' && Number.isFinite(rawStyle.fillOpacity)) {
    style.fillOpacity = Math.max(0, Math.min(0.8, rawStyle.fillOpacity));
  }
  if (typeof rawStyle.fontSize === 'number' && Number.isFinite(rawStyle.fontSize)) {
    style.fontSize = Math.max(10, Math.min(32, Math.round(rawStyle.fontSize)));
  }

  let text: string | undefined;
  if (typeof obj.text === 'string') {
    text = obj.text.slice(0, 500);
  }

  return {
    id,
    symbol,
    type,
    anchors,
    style,
    text,
    locked: Boolean(obj.locked),
    hidden: Boolean(obj.hidden),
  };
}

export async function getDrawingsForUserSymbol(
  userId: string,
  symbol: string
): Promise<StoredDrawing[]> {
  if (isMongoConnected()) {
    const docs = await DrawingModel.find({ userId, symbol })
      .sort({ createdAt: 1 })
      .lean();
    return docs.map((d) => ({
      id: d.drawingId,
      symbol: d.symbol,
      type: d.type as DrawingToolType,
      anchors: d.anchors.map((a) => ({ time: a.time, price: a.price })),
      style: {
        color: d.style.color,
        lineWidth: d.style.lineWidth,
        lineStyle: d.style.lineStyle,
        fillColor: d.style.fillColor,
        fillOpacity: d.style.fillOpacity,
        fontSize: d.style.fontSize,
      },
      text: d.text,
      locked: d.locked,
      hidden: d.hidden,
    }));
  }

  const userMap = memDrawings.get(userId);
  return [...(userMap?.get(symbol) ?? [])];
}

export async function syncDrawingsForUserSymbol(
  userId: string,
  symbol: string,
  drawings: StoredDrawing[]
): Promise<StoredDrawing[]> {
  // Enforce per-symbol limit (check before saving)
  if (drawings.length > USER_RESOURCE_LIMITS.maxDrawingsPerSymbol) {
    assertWithinUserLimit(
      `drawings on ${symbol}`,
      USER_RESOURCE_LIMITS.maxDrawingsPerSymbol,
      USER_RESOURCE_LIMITS.maxDrawingsPerSymbol
    );
  }

  if (isMongoConnected()) {
    const otherSymbolsCount = await DrawingModel.countDocuments({
      userId,
      symbol: { $ne: symbol },
    });
    if (otherSymbolsCount + drawings.length > USER_RESOURCE_LIMITS.maxTotalDrawings) {
      throw new UserQuotaError(
        `Maximum limit of ${USER_RESOURCE_LIMITS.maxTotalDrawings} total drawings per user exceeded.`
      );
    }

    const incomingIds = drawings.map((d) => d.id);
    if (incomingIds.length === 0) {
      await DrawingModel.deleteMany({ userId, symbol });
      return [];
    }

    await DrawingModel.deleteMany({
      userId,
      symbol,
      drawingId: { $nin: incomingIds },
    });

    const ops = drawings.map((d) => ({
      updateOne: {
        filter: { userId, drawingId: d.id },
        update: {
          $set: {
            userId,
            symbol,
            drawingId: d.id,
            type: d.type,
            anchors: d.anchors,
            style: d.style,
            text: d.text,
            locked: d.locked,
            hidden: d.hidden,
          },
        },
        upsert: true,
      },
    }));

    await DrawingModel.bulkWrite(ops, { ordered: false });
    return drawings;
  }

  let userMap = memDrawings.get(userId);
  if (!userMap) {
    userMap = new Map();
    memDrawings.set(userId, userMap);
  }

  let otherCount = 0;
  for (const [sym, list] of userMap.entries()) {
    if (sym !== symbol) otherCount += list.length;
  }
  if (otherCount + drawings.length > USER_RESOURCE_LIMITS.maxTotalDrawings) {
    throw new UserQuotaError(
      `Maximum limit of ${USER_RESOURCE_LIMITS.maxTotalDrawings} total drawings per user exceeded.`
    );
  }

  userMap.set(symbol, drawings);
  return drawings;
}
