import type { CandleFetchResult, SymbolSearchResult, Timeframe } from '../types.ts';

export class DataProviderError extends Error {
  statusCode: number;
  retryable: boolean;

  constructor(message: string, statusCode = 502, retryable = false) {
    super(message);
    this.name = 'DataProviderError';
    this.statusCode = statusCode;
    this.retryable = retryable;
  }
}

export class RateLimitError extends DataProviderError {
  retryAfterMs: number;

  constructor(message: string, retryAfterMs = 15000) {
    super(message, 429, true);
    this.name = 'RateLimitError';
    this.retryAfterMs = retryAfterMs;
  }
}

export interface DataProvider {
  readonly name: string;
  fetchCandles(symbol: string, interval: Timeframe): Promise<CandleFetchResult>;
  searchSymbols(query: string): Promise<SymbolSearchResult[]>;
}
