export const VALID_TIMEFRAMES = ['1m', '5m', '15m', '1h', '1d', '1wk', '1mo'] as const;

export type Timeframe = (typeof VALID_TIMEFRAMES)[number];

export interface TimeframeSpec {
  yahooInterval: string;
  yahooRange: string;
  freshnessMs: number;
  intradayTtlMs: number | null;
}

export const TIMEFRAME_SPECS: Record<Timeframe, TimeframeSpec> = {
  '1m': {
    yahooInterval: '1m',
    yahooRange: '7d',
    freshnessMs: 45 * 1000,
    intradayTtlMs: 7 * 24 * 60 * 60 * 1000,
  },
  '5m': {
    yahooInterval: '5m',
    yahooRange: '60d',
    freshnessMs: 90 * 1000,
    intradayTtlMs: 30 * 24 * 60 * 60 * 1000,
  },
  '15m': {
    yahooInterval: '15m',
    yahooRange: '60d',
    freshnessMs: 3 * 60 * 1000,
    intradayTtlMs: 30 * 24 * 60 * 60 * 1000,
  },
  '1h': {
    yahooInterval: '60m',
    yahooRange: '1y',
    freshnessMs: 5 * 60 * 1000,
    intradayTtlMs: 90 * 24 * 60 * 60 * 1000,
  },
  '1d': {
    yahooInterval: '1d',
    yahooRange: '5y',
    freshnessMs: 10 * 60 * 1000,
    intradayTtlMs: null,
  },
  '1wk': {
    yahooInterval: '1wk',
    yahooRange: '10y',
    freshnessMs: 30 * 60 * 1000,
    intradayTtlMs: null,
  },
  '1mo': {
    yahooInterval: '1mo',
    yahooRange: 'max',
    freshnessMs: 60 * 60 * 1000,
    intradayTtlMs: null,
  },
};

export interface CandleBar {
  time: number; // Unix epoch seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface InstrumentMeta {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  instrumentType: string;
  timezone: string;
  regularMarketPrice: number | null;
  previousClose: number | null;
}

export interface SymbolSearchResult {
  symbol: string;
  name: string;
  exchange: string;
  type: string;
}

export interface CandleFetchResult {
  candles: CandleBar[];
  meta: InstrumentMeta;
}

export type DataSourceOrigin = 'live' | 'cache' | 'cache-stale';
export type StorageMode = 'mongodb' | 'memory';

export interface CandleApiResponse {
  symbol: string;
  interval: Timeframe;
  candles: CandleBar[];
  meta: InstrumentMeta;
  lastUpdated: string;
  source: DataSourceOrigin;
  storageMode: StorageMode;
  warning?: string;
}

export function isValidTimeframe(value: string): value is Timeframe {
  return (VALID_TIMEFRAMES as readonly string[]).includes(value);
}

export function sanitizeSymbol(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isAllowedSymbolFormat(symbol: string): boolean {
  return /^[A-Z0-9^.\-=]{1,24}$/.test(symbol);
}
