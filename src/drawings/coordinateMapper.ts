import type { IChartApi, ISeriesApi, Logical, UTCTimestamp } from 'lightweight-charts';
import type { CandleBar, Timeframe } from '../types/chart';
import type { DrawingAnchor, DrawingRenderHelpers } from './types';
import { formatPriceCompact } from './geometry';

export interface TimeScaleCoordApi {
  coordinateToLogical: (x: number) => number | null;
  logicalToCoordinate: (logical: Logical) => number | null;
  timeToCoordinate?: (time: UTCTimestamp) => number | null;
}

export const FALLBACK_STEP_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '1d': 86400,
  '1wk': 604800,
  '1mo': 2592000,
};

export function estimateStepSeconds(candles: CandleBar[], interval: Timeframe): number {
  if (candles.length < 2) return FALLBACK_STEP_SECONDS[interval];
  const sampleCount = Math.min(candles.length - 1, 20);
  const diffs: number[] = [];
  for (let i = candles.length - sampleCount; i < candles.length; i++) {
    const d = candles[i].time - candles[i - 1].time;
    if (d > 0) diffs.push(d);
  }
  if (diffs.length === 0) return FALLBACK_STEP_SECONDS[interval];
  diffs.sort((a, b) => a - b);
  return diffs[Math.floor(diffs.length / 2)];
}

/**
 * Lightweight Charts' `coordinateToLogical(x)` returns Math.ceil(floatIndex).
 * Using two adjacent integer logical coordinates recovers exact barSpacing and
 * gives a true continuous floating-point logical index for sub-bar & beyond-bar clicks.
 */
export function coordinateToFloatLogical(
  timeScale: TimeScaleCoordApi,
  x: number
): number | null {
  if (!Number.isFinite(x)) return null;
  const i0 = timeScale.coordinateToLogical(x);
  if (i0 === null || !Number.isFinite(i0)) return null;

  const baseInt = Math.round(i0);
  const x0 = timeScale.logicalToCoordinate(baseInt as Logical);
  if (x0 === null || !Number.isFinite(x0)) return i0;

  const xNext = timeScale.logicalToCoordinate((baseInt + 1) as Logical);
  if (xNext !== null && Number.isFinite(xNext) && xNext !== x0) {
    return baseInt + (x - x0) / (xNext - x0);
  }

  const xPrev = timeScale.logicalToCoordinate((baseInt - 1) as Logical);
  if (xPrev !== null && Number.isFinite(xPrev) && x0 !== xPrev) {
    return baseInt + (x - x0) / (x0 - xPrev);
  }

  return i0;
}

/**
 * Lightweight Charts' `logicalToCoordinate(logical)` returns `0` when passed a
 * non-integer logical index. Interpolating between `Math.floor(logical)` and
 * `Math.floor(logical) + 1` ensures we only ever pass strict integers and maps
 * accurately everywhere (sub-bar, gaps, before first bar, and beyond last bar).
 */
export function floatLogicalToCoordinate(
  timeScale: TimeScaleCoordApi,
  floatLogical: number
): number | null {
  if (!Number.isFinite(floatLogical)) return null;

  const base = Math.floor(floatLogical);
  const frac = floatLogical - base;

  const x0 = timeScale.logicalToCoordinate(base as Logical);
  if (x0 === null || !Number.isFinite(x0)) return null;
  if (Math.abs(frac) < 1e-9) return x0;

  const x1 = timeScale.logicalToCoordinate((base + 1) as Logical);
  if (x1 === null || !Number.isFinite(x1)) return x0;

  return x0 + frac * (x1 - x0);
}

export function timeToContinuousLogical(
  timeSec: number,
  candles: CandleBar[],
  avgStep: number
): number | null {
  if (candles.length === 0 || !Number.isFinite(timeSec) || avgStep <= 0) return null;

  const first = candles[0].time;
  const lastIdx = candles.length - 1;
  const last = candles[lastIdx].time;

  if (timeSec <= first) {
    return (timeSec - first) / avgStep;
  }
  if (timeSec >= last) {
    return lastIdx + (timeSec - last) / avgStep;
  }

  let lo = 0;
  let hi = lastIdx;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = candles[mid].time;
    if (t === timeSec) return mid;
    if (t < timeSec) lo = mid + 1;
    else hi = mid - 1;
  }

  const leftIdx = Math.max(0, hi);
  const rightIdx = Math.min(lastIdx, lo);
  const t0 = candles[leftIdx].time;
  const t1 = candles[rightIdx].time;
  if (t1 === t0) return leftIdx;
  return leftIdx + (timeSec - t0) / (t1 - t0);
}

export function continuousLogicalToTime(
  logical: number,
  candles: CandleBar[],
  avgStep: number
): number | null {
  if (candles.length === 0 || !Number.isFinite(logical) || avgStep <= 0) return null;

  const lastIdx = candles.length - 1;
  if (logical <= 0) {
    return Math.round((candles[0].time + logical * avgStep) * 1000) / 1000;
  }
  if (logical >= lastIdx) {
    return Math.round((candles[lastIdx].time + (logical - lastIdx) * avgStep) * 1000) / 1000;
  }

  const leftIdx = Math.floor(logical);
  const rightIdx = Math.min(lastIdx, leftIdx + 1);
  const frac = logical - leftIdx;
  if (frac < 1e-6) return candles[leftIdx].time;
  if (1 - frac < 1e-6) return candles[rightIdx].time;

  const t0 = candles[leftIdx].time;
  const t1 = candles[rightIdx].time;
  return Math.round((t0 + frac * (t1 - t0)) * 1000) / 1000;
}

export function createCoordinateMapper(params: {
  chart: IChartApi;
  candleSeries: ISeriesApi<'Candlestick'>;
  candles: CandleBar[];
  interval: Timeframe;
  timezone: string;
  width: number;
  height: number;
  theme: 'dark' | 'light';
}): Omit<DrawingRenderHelpers, 'selected'> {
  const { chart, candleSeries, candles, interval, timezone, width, height, theme } = params;
  const timeScale = chart.timeScale();
  const avgStep = estimateStepSeconds(candles, interval);
  const intraday = interval === '1m' || interval === '5m' || interval === '15m' || interval === '1h';

  function timeToX(timeSec: number): number | null {
    if (!Number.isFinite(timeSec)) return null;

    if (Number.isInteger(timeSec)) {
      const direct = timeScale.timeToCoordinate(timeSec as UTCTimestamp);
      if (direct !== null && Number.isFinite(direct)) return direct;
    }

    const logical = timeToContinuousLogical(timeSec, candles, avgStep);
    if (logical === null) return null;
    return floatLogicalToCoordinate(timeScale, logical);
  }

  function xToTime(x: number): number | null {
    if (candles.length === 0) return null;
    const floatLogical = coordinateToFloatLogical(timeScale, x);
    if (floatLogical === null) return null;
    return continuousLogicalToTime(floatLogical, candles, avgStep);
  }

  function priceToY(price: number): number | null {
    if (!Number.isFinite(price)) return null;
    return candleSeries.priceToCoordinate(price);
  }

  function yToPrice(y: number): number | null {
    if (!Number.isFinite(y)) return null;
    return candleSeries.coordinateToPrice(y);
  }

  function formatTime(timeSec: number): string {
    const d = new Date(timeSec * 1000);
    try {
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: intraday ? timezone : 'UTC',
        day: '2-digit',
        month: 'short',
        year: intraday ? undefined : '2-digit',
        hour: intraday ? '2-digit' : undefined,
        minute: intraday ? '2-digit' : undefined,
        hour12: false,
      }).format(d);
    } catch {
      return d.toISOString().slice(0, 16).replace('T', ' ');
    }
  }

  return {
    timeToX,
    priceToY,
    xToTime,
    yToPrice,
    width,
    height,
    theme,
    candles,
    formatPrice: formatPriceCompact,
    formatTime,
  };
}

export function snapAnchorWithMagnet(params: {
  x: number;
  y: number;
  chart: IChartApi;
  candles: CandleBar[];
  helpers: Omit<DrawingRenderHelpers, 'selected'>;
  magnetEnabled: boolean;
}): DrawingAnchor | null {
  const { x, y, chart, candles, helpers, magnetEnabled } = params;
  const rawTime = helpers.xToTime(x);
  const rawPrice = helpers.yToPrice(y);
  if (rawTime === null || rawPrice === null) return null;

  if (!magnetEnabled || candles.length === 0) {
    return { time: rawTime, price: rawPrice };
  }

  const floatLogical = coordinateToFloatLogical(chart.timeScale(), x);
  if (floatLogical === null) {
    return { time: rawTime, price: rawPrice };
  }

  const idx = Math.max(0, Math.min(candles.length - 1, Math.round(floatLogical)));
  const bar = candles[idx];
  const barX = helpers.timeToX(bar.time);
  if (barX === null || Math.abs(barX - x) > 28) {
    return { time: rawTime, price: rawPrice };
  }

  const candidates = [bar.open, bar.high, bar.low, bar.close];
  let bestPrice = rawPrice;
  let bestDistPx = 28;

  for (const candidate of candidates) {
    const cy = helpers.priceToY(candidate);
    if (cy !== null) {
      const dist = Math.abs(cy - y);
      if (dist <= bestDistPx) {
        bestDistPx = dist;
        bestPrice = candidate;
      }
    }
  }

  return {
    time: bar.time,
    price: bestPrice,
  };
}
