import {
  getExchangeHourOffsetSeconds,
  normalizeCandles,
} from '../../shared/candleTime.ts';
import type {
  CandleBar,
  CandleFetchResult,
  InstrumentMeta,
  SymbolSearchResult,
  Timeframe,
} from '../types.ts';
import { TIMEFRAME_SPECS } from '../types.ts';
import {
  DataProviderError,
  RateLimitError,
  type DataProvider,
} from './DataProvider.ts';

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        symbol?: string;
        shortName?: string;
        longName?: string;
        exchangeName?: string;
        fullExchangeName?: string;
        currency?: string;
        instrumentType?: string;
        exchangeTimezoneName?: string;
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
        currentTradingPeriod?: {
          regular?: {
            start?: number;
            end?: number;
          };
        };
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
    error?: {
      code?: string;
      description?: string;
    } | null;
  };
}

interface YahooSearchResponse {
  quotes?: Array<{
    symbol?: string;
    shortname?: string;
    longname?: string;
    exchDisp?: string;
    exchange?: string;
    quoteType?: string;
  }>;
}

const YAHOO_HOSTS = [
  'https://query1.finance.yahoo.com',
  'https://query2.finance.yahoo.com',
];

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerValue: string | null): number {
  if (!headerValue) return 2000;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(seconds * 1000, 15000);
  }
  const dateMs = Date.parse(headerValue);
  if (Number.isFinite(dateMs)) {
    return Math.max(1000, Math.min(dateMs - Date.now(), 15000));
  }
  return 2000;
}

export class YahooFinanceProvider implements DataProvider {
  readonly name = 'yahoo-finance';
  private inFlightCandles = new Map<string, Promise<CandleFetchResult>>();
  private searchCache = new Map<string, { expiresAt: number; results: SymbolSearchResult[] }>();
  private symbolCooldownUntil = new Map<string, number>();
  private searchCooldownUntil = 0;

  async fetchCandles(symbol: string, interval: Timeframe): Promise<CandleFetchResult> {
    const key = `${symbol}::${interval}`;
    const existing = this.inFlightCandles.get(key);
    if (existing) {
      return existing;
    }

    const requestPromise = this.fetchCandlesWithBackoff(symbol, interval).finally(() => {
      this.inFlightCandles.delete(key);
    });
    this.inFlightCandles.set(key, requestPromise);
    return requestPromise;
  }

  private async fetchCandlesWithBackoff(
    symbol: string,
    interval: Timeframe
  ): Promise<CandleFetchResult> {
    const now = Date.now();
    const cooldownUntil = this.symbolCooldownUntil.get(symbol) ?? 0;
    if (cooldownUntil > now) {
      const waitMs = cooldownUntil - now;
      throw new RateLimitError(
        `Yahoo Finance rate limit cooldown active for ${symbol}. Retry in ${Math.ceil(waitMs / 1000)}s.`,
        waitMs
      );
    }

    const spec = TIMEFRAME_SPECS[interval];
    const encodedSymbol = encodeURIComponent(symbol);
    const queryPath = `/v8/finance/chart/${encodedSymbol}?interval=${encodeURIComponent(
      spec.yahooInterval
    )}&range=${encodeURIComponent(spec.yahooRange)}&includePrePost=false`;

    const maxAttempts = 3;
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const host = YAHOO_HOSTS[attempt % YAHOO_HOSTS.length];
      const url = `${host}${queryPath}`;

      try {
        const response = await fetch(url, {
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'application/json',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          signal: AbortSignal.timeout(12000),
        });

        if (response.status === 429) {
          const retryMs = parseRetryAfterMs(response.headers.get('retry-after'));
          if (attempt < maxAttempts - 1) {
            const jitter = Math.floor(Math.random() * 400);
            await sleep(Math.min(retryMs, 4000) + jitter);
            continue;
          }
          this.symbolCooldownUntil.set(symbol, Date.now() + Math.max(retryMs, 5000));
          throw new RateLimitError(
            'Yahoo Finance rate limit reached. Showing cached candles if available.',
            retryMs
          );
        }

        if (response.status === 404) {
          throw new DataProviderError(`Symbol "${symbol}" was not found on Yahoo Finance.`, 404, false);
        }

        if (response.status >= 500) {
          throw new DataProviderError(
            `Yahoo Finance returned HTTP ${response.status}.`,
            502,
            true
          );
        }

        if (!response.ok) {
          throw new DataProviderError(
            `Yahoo Finance request failed with HTTP ${response.status}.`,
            response.status,
            false
          );
        }

        const payload = (await response.json()) as YahooChartResponse;
        const chartError = payload.chart?.error;
        if (chartError) {
          const desc = chartError.description || chartError.code || 'Unknown symbol error';
          const status = chartError.code === 'Not Found' ? 404 : 400;
          throw new DataProviderError(desc, status, false);
        }

        const result = payload.chart?.result?.[0];
        if (!result) {
          throw new DataProviderError(`No chart data returned for "${symbol}".`, 404, false);
        }

        return this.parseChartResult(symbol, interval, result);
      } catch (err) {
        if (err instanceof DataProviderError && !err.retryable) {
          throw err;
        }
        lastError = err instanceof Error ? err : new Error('Unknown upstream error');
        if (attempt < maxAttempts - 1) {
          const backoffMs = 500 * Math.pow(2, attempt) + Math.floor(Math.random() * 300);
          await sleep(backoffMs);
        }
      }
    }

    if (lastError instanceof DataProviderError) {
      throw lastError;
    }
    throw new DataProviderError(
      lastError?.message || 'Failed to reach Yahoo Finance after retries.',
      502,
      true
    );
  }

  private parseChartResult(
    requestedSymbol: string,
    interval: Timeframe,
    result: NonNullable<NonNullable<YahooChartResponse['chart']>['result']>[number]
  ): CandleFetchResult {
    const rawMeta = result.meta ?? {};
    const timestamps = result.timestamp ?? [];
    const quote = result.indicators?.quote?.[0] ?? {};
    const opens = quote.open ?? [];
    const highs = quote.high ?? [];
    const lows = quote.low ?? [];
    const closes = quote.close ?? [];
    const volumes = quote.volume ?? [];

    const rawPoints: CandleBar[] = [];

    for (let i = 0; i < timestamps.length; i++) {
      const time = timestamps[i];
      const open = opens[i];
      const high = highs[i];
      const low = lows[i];
      const close = closes[i];
      const rawVolume = volumes[i];

      if (
        typeof time !== 'number' ||
        !Number.isFinite(time) ||
        typeof open !== 'number' ||
        !Number.isFinite(open) ||
        typeof high !== 'number' ||
        !Number.isFinite(high) ||
        typeof low !== 'number' ||
        !Number.isFinite(low) ||
        typeof close !== 'number' ||
        !Number.isFinite(close)
      ) {
        continue;
      }

      const volume =
        typeof rawVolume === 'number' && Number.isFinite(rawVolume) && rawVolume >= 0
          ? rawVolume
          : 0;

      rawPoints.push({
        time: Math.trunc(time),
        open,
        high,
        low,
        close,
        volume,
      });
    }

    const timezone = rawMeta.exchangeTimezoneName || 'UTC';
    const regularStart = rawMeta.currentTradingPeriod?.regular?.start;
    const hourOffsetSeconds =
      typeof regularStart === 'number' &&
      Number.isFinite(regularStart) &&
      Math.trunc(regularStart) % 900 === 0
        ? ((Math.trunc(regularStart) % 3600) + 3600) % 3600
        : getExchangeHourOffsetSeconds(timezone);

    const candles = normalizeCandles(rawPoints, interval, {
      timezone,
      hourOffsetSeconds,
    });

    const meta: InstrumentMeta = {
      symbol: (rawMeta.symbol || requestedSymbol).toUpperCase(),
      name: rawMeta.longName || rawMeta.shortName || requestedSymbol,
      exchange: rawMeta.fullExchangeName || rawMeta.exchangeName || 'Market',
      currency: rawMeta.currency || '',
      instrumentType: rawMeta.instrumentType || 'EQUITY',
      timezone: rawMeta.exchangeTimezoneName || 'UTC',
      regularMarketPrice:
        typeof rawMeta.regularMarketPrice === 'number' &&
        Number.isFinite(rawMeta.regularMarketPrice)
          ? rawMeta.regularMarketPrice
          : candles.length > 0
            ? candles[candles.length - 1].close
            : null,
      previousClose:
        typeof rawMeta.previousClose === 'number' && Number.isFinite(rawMeta.previousClose)
          ? rawMeta.previousClose
          : typeof rawMeta.chartPreviousClose === 'number' &&
              Number.isFinite(rawMeta.chartPreviousClose)
            ? rawMeta.chartPreviousClose
            : null,
    };

    return { candles, meta };
  }

  async searchSymbols(query: string): Promise<SymbolSearchResult[]> {
    const normalized = query.trim();
    if (!normalized) {
      return [];
    }

    const cacheKey = normalized.toLowerCase();
    const cached = this.searchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.results;
    }

    if (this.searchCooldownUntil > Date.now()) {
      throw new RateLimitError('Symbol search temporarily rate-limited by Yahoo Finance.', 5000);
    }

    const path = `/v1/finance/search?q=${encodeURIComponent(
      normalized
    )}&quotesCount=14&newsCount=0&enableFuzzyQuery=false`;

    let lastError: Error | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const host = YAHOO_HOSTS[attempt % YAHOO_HOSTS.length];
      const url = `${host}${path}`;
      try {
        const response = await fetch(url, {
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'application/json',
            'Accept-Language': 'en-US,en;q=0.9',
          },
          signal: AbortSignal.timeout(8000),
        });

        if (response.status === 429) {
          const retryMs = parseRetryAfterMs(response.headers.get('retry-after'));
          if (attempt === 0) {
            await sleep(800);
            continue;
          }
          this.searchCooldownUntil = Date.now() + Math.max(retryMs, 5000);
          throw new RateLimitError('Yahoo Finance search rate limited.', retryMs);
        }

        if (!response.ok) {
          throw new DataProviderError(`Search failed with HTTP ${response.status}.`, 502, true);
        }

        const data = (await response.json()) as YahooSearchResponse;
        const results: SymbolSearchResult[] = (data.quotes ?? [])
          .filter((item) => Boolean(item.symbol))
          .map((item) => ({
            symbol: String(item.symbol).toUpperCase(),
            name: item.longname || item.shortname || String(item.symbol),
            exchange: item.exchDisp || item.exchange || 'Market',
            type: item.quoteType || 'EQUITY',
          }));

        this.searchCache.set(cacheKey, {
          expiresAt: Date.now() + 5 * 60 * 1000,
          results,
        });

        if (this.searchCache.size > 200) {
          const oldestKey = this.searchCache.keys().next().value;
          if (oldestKey) {
            this.searchCache.delete(oldestKey);
          }
        }

        return results;
      } catch (err) {
        if (err instanceof DataProviderError && !err.retryable) {
          throw err;
        }
        lastError = err instanceof Error ? err : new Error('Search failed');
        if (attempt === 0) {
          await sleep(400);
        }
      }
    }

    if (lastError instanceof DataProviderError) {
      throw lastError;
    }
    throw new DataProviderError(lastError?.message || 'Yahoo Finance search failed.', 502, true);
  }
}
