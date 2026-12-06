export type CandleTimeframe = '1m' | '5m' | '15m' | '1h' | '1d' | '1wk' | '1mo';

export interface CandleBarLike {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface CandleBucketOptions {
  timezone?: string;
  hourOffsetSeconds?: number;
}

const FIXED_STEP_SECONDS: Record<'1m' | '5m' | '15m' | '1h', number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
};

const dateFormatterCache = new Map<string, Intl.DateTimeFormat>();

function getDateFormatter(timezone: string): Intl.DateTimeFormat | null {
  const cached = dateFormatterCache.get(timezone);
  if (cached) return cached;
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dateFormatterCache.set(timezone, fmt);
    return fmt;
  } catch {
    return null;
  }
}

/**
 * Returns the exchange session open offset within a UTC hour (in seconds, 0..3599)
 * for 1h candle alignment. For example, NSE/BSE (Asia/Kolkata) opens at 09:15 IST
 * (03:45 UTC -> 2700s), and NYSE/NASDAQ (America/New_York) opens at 09:30 ET (1800s).
 */
export function getExchangeHourOffsetSeconds(timezone?: string): number {
  const tz = timezone?.trim();
  if (!tz || tz === 'UTC' || tz === 'Etc/UTC' || tz === 'GMT') return 0;
  if (tz === 'Asia/Kolkata' || tz === 'Asia/Calcutta' || tz === 'IST') {
    return 45 * 60; // 09:15 IST = :45 UTC
  }
  if (
    tz === 'America/New_York' ||
    tz === 'America/Toronto' ||
    tz === 'Asia/Hong_Kong' ||
    tz === 'Asia/Shanghai'
  ) {
    return 30 * 60; // 09:30 local open = :30 UTC
  }
  return 0;
}

function resolveHourOffsetSeconds(options?: CandleBucketOptions): number {
  if (
    typeof options?.hourOffsetSeconds === 'number' &&
    Number.isFinite(options.hourOffsetSeconds)
  ) {
    const mod = Math.trunc(options.hourOffsetSeconds) % 3600;
    return mod < 0 ? mod + 3600 : mod;
  }
  return getExchangeHourOffsetSeconds(options?.timezone);
}

function getCalendarDateInTimezone(
  epochSeconds: number,
  timezone?: string
): { year: number; month: number; day: number } {
  const tz = timezone?.trim() || 'UTC';

  // Fast paths for UTC and IST (Asia/Kolkata has no DST and is fixed UTC+05:30)
  if (tz === 'UTC' || tz === 'Etc/UTC' || tz === 'GMT') {
    const d = new Date(epochSeconds * 1000);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
    };
  }
  if (tz === 'Asia/Kolkata' || tz === 'Asia/Calcutta' || tz === 'IST') {
    const d = new Date((epochSeconds + 19800) * 1000);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
    };
  }

  const formatter = getDateFormatter(tz);
  if (formatter) {
    try {
      const parts = formatter.formatToParts(new Date(epochSeconds * 1000));
      let year = 0;
      let month = 0;
      let day = 0;
      for (const part of parts) {
        if (part.type === 'year') year = Number(part.value);
        else if (part.type === 'month') month = Number(part.value);
        else if (part.type === 'day') day = Number(part.value);
      }
      if (year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return { year, month, day };
      }
    } catch {
      // Fallback to UTC below
    }
  }

  const d = new Date(epochSeconds * 1000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

/**
 * Normalizes any Unix epoch timestamp (in seconds) to the start of its candle
 * interval in UTC seconds.
 */
export function getCandleBucketStart(
  epochSeconds: number,
  interval: CandleTimeframe,
  options?: CandleBucketOptions
): number {
  const t = Math.trunc(epochSeconds);

  if (interval === '1m' || interval === '5m' || interval === '15m') {
    const step = FIXED_STEP_SECONDS[interval];
    return Math.floor(t / step) * step;
  }

  if (interval === '1h') {
    const offset = resolveHourOffsetSeconds(options);
    return Math.floor((t - offset) / 3600) * 3600 + offset;
  }

  const { year, month, day } = getCalendarDateInTimezone(t, options?.timezone);

  if (interval === '1d') {
    return Math.floor(Date.UTC(year, month - 1, day) / 1000);
  }

  if (interval === '1wk') {
    const utcDayStart = new Date(Date.UTC(year, month - 1, day));
    const mondayOffsetDays = (utcDayStart.getUTCDay() + 6) % 7;
    return Math.floor(utcDayStart.getTime() / 1000) - mondayOffsetDays * 86400;
  }

  // '1mo'
  return Math.floor(Date.UTC(year, month - 1, 1) / 1000);
}

export function isAlignedToCandleBucket(
  epochSeconds: number,
  interval: CandleTimeframe,
  options?: CandleBucketOptions
): boolean {
  if (!Number.isFinite(epochSeconds)) return false;
  const t = Math.trunc(epochSeconds);
  return t === epochSeconds && t === getCandleBucketStart(t, interval, options);
}

function isValidCandlePoint(bar: CandleBarLike): boolean {
  return (
    Number.isFinite(bar.time) &&
    Number.isFinite(bar.open) &&
    Number.isFinite(bar.high) &&
    Number.isFinite(bar.low) &&
    Number.isFinite(bar.close) &&
    bar.open > 0 &&
    bar.high > 0 &&
    bar.low > 0 &&
    bar.close > 0
  );
}

/**
 * Normalizes a raw array of candles/ticks into strictly bucket-aligned,
 * ascending, deduplicated candles in UTC seconds. Any unaligned point is
 * merged into the candle bucket it belongs to.
 */
export function normalizeCandles<T extends CandleBarLike>(
  rawPoints: ReadonlyArray<T>,
  interval: CandleTimeframe,
  options?: CandleBucketOptions
): CandleBarLike[] {
  const validSorted = rawPoints
    .filter(isValidCandlePoint)
    .map((pt, index) => ({ pt, index }))
    .sort((a, b) => a.pt.time - b.pt.time || a.index - b.index);

  const buckets = new Map<number, CandleBarLike>();

  for (const { pt } of validSorted) {
    const bucketTime = getCandleBucketStart(pt.time, interval, options);
    const barHigh = Math.max(pt.open, pt.high, pt.low, pt.close);
    const barLow = Math.min(pt.open, pt.high, pt.low, pt.close);
    const cleanVolume =
      typeof pt.volume === 'number' && Number.isFinite(pt.volume) && pt.volume >= 0
        ? pt.volume
        : 0;

    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: pt.open,
        high: barHigh,
        low: barLow,
        close: pt.close,
        volume: cleanVolume,
      });
    } else {
      existing.high = Math.max(existing.high, barHigh);
      existing.low = Math.min(existing.low, barLow);
      existing.close = pt.close;
      existing.volume += cleanVolume;
    }
  }

  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

/**
 * Merges a refreshed snapshot of candles onto an existing candle series.
 * - Normalizes both inputs to interval boundaries in UTC seconds.
 * - Updates the active/last candle in place (open stays, high/low extend,
 *   close and volume update) without duplicating or creating sub-interval bars.
 * - Appends a new candle only when the interval bucket rolls over.
 */
export function mergeRefreshedCandles(
  existingRaw: ReadonlyArray<CandleBarLike>,
  incomingRaw: ReadonlyArray<CandleBarLike>,
  interval: CandleTimeframe,
  options?: CandleBucketOptions
): CandleBarLike[] {
  const existing = normalizeCandles(existingRaw, interval, options);
  const incoming = normalizeCandles(incomingRaw, interval, options);

  if (existing.length === 0) return incoming;
  if (incoming.length === 0) return existing;

  const existingLastTime = existing[existing.length - 1].time;
  const merged = new Map<number, CandleBarLike>();

  for (const bar of existing) {
    merged.set(bar.time, { ...bar });
  }

  for (const inc of incoming) {
    const prev = merged.get(inc.time);
    if (!prev) {
      merged.set(inc.time, { ...inc });
    } else if (inc.time >= existingLastTime) {
      merged.set(inc.time, {
        time: inc.time,
        open: prev.open,
        high: Math.max(prev.high, inc.high),
        low: Math.min(prev.low, inc.low),
        close: inc.close,
        volume: inc.volume > 0 ? Math.max(prev.volume, inc.volume) : prev.volume,
      });
    } else {
      merged.set(inc.time, { ...inc });
    }
  }

  return Array.from(merged.values()).sort((a, b) => a.time - b.time);
}
