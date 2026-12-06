import { mergeRefreshedCandles, normalizeCandles } from '../../shared/candleTime.ts';
import { CandleModel, SeriesMetaModel } from '../db/models.ts';
import { isMongoConnected } from '../db/mongo.ts';
import { DataProviderError, type DataProvider } from '../providers/DataProvider.ts';
import {
  TIMEFRAME_SPECS,
  type CandleApiResponse,
  type CandleBar,
  type InstrumentMeta,
  type Timeframe,
} from '../types.ts';

interface MemoryCacheEntry {
  candles: CandleBar[];
  meta: InstrumentMeta;
  lastUpdatedAt: Date;
  expiresAt: Date | null;
}

export class CandleService {
  private provider: DataProvider;
  private memoryCache = new Map<string, MemoryCacheEntry>();
  private lastMongoSnapshot = new Map<string, CandleBar[]>();

  constructor(provider: DataProvider) {
    this.provider = provider;
  }

  async getCandles(
    symbol: string,
    interval: Timeframe,
    options: { forceRefresh?: boolean } = {}
  ): Promise<CandleApiResponse> {
    const spec = TIMEFRAME_SPECS[interval];
    const useMongo = isMongoConnected();
    const forceRefresh = Boolean(options.forceRefresh);
    const cacheKey = `${symbol}::${interval}`;

    let cached: MemoryCacheEntry | null = null;
    if (!forceRefresh) {
      cached = useMongo
        ? await this.readFromMongo(symbol, interval)
        : this.readFromMemory(symbol, interval);

      if (useMongo && cached && cached.candles.length > 0) {
        this.rememberMongoSnapshot(cacheKey, cached.candles);
      }

      const now = Date.now();
      const isFresh =
        cached !== null &&
        cached.candles.length > 0 &&
        now - cached.lastUpdatedAt.getTime() < spec.freshnessMs;

      if (isFresh && cached) {
        return {
          symbol,
          interval,
          candles: cached.candles,
          meta: cached.meta,
          lastUpdated: cached.lastUpdatedAt.toISOString(),
          source: 'cache',
          storageMode: useMongo ? 'mongodb' : 'memory',
        };
      }
    }

    try {
      const live = await this.provider.fetchCandles(symbol, interval);
      const fetchedAt = new Date();
      const expiresAt =
        spec.intradayTtlMs !== null ? new Date(fetchedAt.getTime() + spec.intradayTtlMs) : null;
      const bucketOpts = { timezone: live.meta.timezone };

      const normalizedLive = normalizeCandles(live.candles, interval, bucketOpts);

      let previous: CandleBar[] | null = null;
      if (useMongo) {
        previous = cached?.candles ?? this.lastMongoSnapshot.get(cacheKey) ?? null;
        if (!previous) {
          previous = await this.readTailFromMongo(symbol, interval, live.meta.timezone);
        }
      } else {
        previous = cached?.candles ?? this.readFromMemory(symbol, interval)?.candles ?? null;
      }

      const candles =
        normalizedLive.length > 0
          ? previous && previous.length > 0
            ? mergeRefreshedCandles(previous, normalizedLive, interval, bucketOpts)
            : normalizedLive
          : previous ?? [];

      if (candles.length > 0) {
        if (useMongo) {
          await this.writeToMongo(
            symbol,
            interval,
            candles,
            live.meta,
            fetchedAt,
            expiresAt,
            previous
          );
          this.rememberMongoSnapshot(cacheKey, candles);
        } else {
          this.writeToMemory(symbol, interval, candles, live.meta, fetchedAt, expiresAt);
        }
      }

      return {
        symbol,
        interval,
        candles,
        meta: live.meta,
        lastUpdated: fetchedAt.toISOString(),
        source: 'live',
        storageMode: useMongo ? 'mongodb' : 'memory',
      };
    } catch (err) {
      const fallback =
        cached ??
        (useMongo
          ? await this.readFromMongo(symbol, interval)
          : this.readFromMemory(symbol, interval));

      if (fallback && fallback.candles.length > 0) {
        const message =
          err instanceof Error ? err.message : 'Upstream market data temporarily unavailable.';
        return {
          symbol,
          interval,
          candles: fallback.candles,
          meta: fallback.meta,
          lastUpdated: fallback.lastUpdatedAt.toISOString(),
          source: 'cache-stale',
          storageMode: useMongo ? 'mongodb' : 'memory',
          warning: `${message} Showing cached data.`,
        };
      }

      if (err instanceof DataProviderError) {
        throw err;
      }
      throw new DataProviderError(
        err instanceof Error ? err.message : 'Unable to fetch market data.',
        502,
        true
      );
    }
  }

  private rememberMongoSnapshot(key: string, candles: CandleBar[]): void {
    this.lastMongoSnapshot.delete(key);
    this.lastMongoSnapshot.set(key, candles);
    if (this.lastMongoSnapshot.size > 60) {
      const oldestKey = this.lastMongoSnapshot.keys().next().value;
      if (oldestKey) {
        this.lastMongoSnapshot.delete(oldestKey);
      }
    }
  }

  private async readTailFromMongo(
    symbol: string,
    interval: Timeframe,
    timezone?: string
  ): Promise<CandleBar[] | null> {
    const docs = await CandleModel.find({ symbol, interval })
      .sort({ time: -1 })
      .limit(10)
      .select({ _id: 0, time: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 })
      .lean();

    if (docs.length === 0) return null;
    return normalizeCandles(docs, interval, { timezone });
  }

  private async readFromMongo(symbol: string, interval: Timeframe): Promise<MemoryCacheEntry | null> {
    const [metaDoc, candleDocs] = await Promise.all([
      SeriesMetaModel.findOne({ symbol, interval }).lean(),
      CandleModel.find({ symbol, interval })
        .sort({ time: 1 })
        .select({ _id: 0, time: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 })
        .lean(),
    ]);

    if (!metaDoc || candleDocs.length === 0) {
      return null;
    }

    const candles = normalizeCandles(
      candleDocs.map((doc) => ({
        time: doc.time,
        open: doc.open,
        high: doc.high,
        low: doc.low,
        close: doc.close,
        volume: doc.volume,
      })),
      interval,
      { timezone: metaDoc.meta.timezone }
    );

    if (candles.length === 0) {
      return null;
    }

    return {
      candles,
      meta: metaDoc.meta,
      lastUpdatedAt: new Date(metaDoc.lastUpdatedAt),
      expiresAt: metaDoc.expiresAt ? new Date(metaDoc.expiresAt) : null,
    };
  }

  private async writeToMongo(
    symbol: string,
    interval: Timeframe,
    candles: CandleBar[],
    meta: InstrumentMeta,
    fetchedAt: Date,
    expiresAt: Date | null,
    previousCandles: CandleBar[] | null
  ): Promise<void> {
    let changedCandles = candles;
    if (previousCandles && previousCandles.length > 0) {
      const prevByTime = new Map<number, CandleBar>();
      for (const bar of previousCandles) {
        prevByTime.set(bar.time, bar);
      }
      changedCandles = candles.filter((bar) => {
        const prev = prevByTime.get(bar.time);
        return (
          !prev ||
          prev.open !== bar.open ||
          prev.high !== bar.high ||
          prev.low !== bar.low ||
          prev.close !== bar.close ||
          prev.volume !== bar.volume
        );
      });
    }

    const ops = changedCandles.map((bar) => ({
      updateOne: {
        filter: { symbol, interval, time: bar.time },
        update: {
          $set: {
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
            volume: bar.volume,
            fetchedAt,
            expiresAt,
          },
        },
        upsert: true,
      },
    }));

    if (ops.length > 0) {
      await CandleModel.bulkWrite(ops, { ordered: false });
    }

    await SeriesMetaModel.updateOne(
      { symbol, interval },
      {
        $set: {
          lastUpdatedAt: fetchedAt,
          expiresAt,
          meta,
        },
      },
      { upsert: true }
    );
  }

  private readFromMemory(symbol: string, interval: Timeframe): MemoryCacheEntry | null {
    const key = `${symbol}::${interval}`;
    const entry = this.memoryCache.get(key);
    if (!entry) return null;

    if (entry.expiresAt && entry.expiresAt.getTime() <= Date.now()) {
      this.memoryCache.delete(key);
      return null;
    }
    return entry;
  }

  private writeToMemory(
    symbol: string,
    interval: Timeframe,
    candles: CandleBar[],
    meta: InstrumentMeta,
    fetchedAt: Date,
    expiresAt: Date | null
  ): void {
    const key = `${symbol}::${interval}`;
    this.memoryCache.set(key, {
      candles,
      meta,
      lastUpdatedAt: fetchedAt,
      expiresAt,
    });

    if (this.memoryCache.size > 60) {
      const oldestKey = this.memoryCache.keys().next().value;
      if (oldestKey) {
        this.memoryCache.delete(oldestKey);
      }
    }
  }
}
