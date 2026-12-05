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

    const cached = useMongo
      ? await this.readFromMongo(symbol, interval)
      : this.readFromMemory(symbol, interval);

    const now = Date.now();
    const isFresh =
      cached !== null &&
      cached.candles.length > 0 &&
      now - cached.lastUpdatedAt.getTime() < spec.freshnessMs;

    if (!forceRefresh && isFresh && cached) {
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

    try {
      const live = await this.provider.fetchCandles(symbol, interval);
      const fetchedAt = new Date();
      const expiresAt =
        spec.intradayTtlMs !== null ? new Date(fetchedAt.getTime() + spec.intradayTtlMs) : null;

      if (live.candles.length > 0) {
        if (useMongo) {
          await this.writeToMongo(symbol, interval, live.candles, live.meta, fetchedAt, expiresAt);
        } else {
          this.writeToMemory(symbol, interval, live.candles, live.meta, fetchedAt, expiresAt);
        }
      }

      return {
        symbol,
        interval,
        candles: live.candles,
        meta: live.meta,
        lastUpdated: fetchedAt.toISOString(),
        source: 'live',
        storageMode: useMongo ? 'mongodb' : 'memory',
      };
    } catch (err) {
      if (cached && cached.candles.length > 0) {
        const message =
          err instanceof Error ? err.message : 'Upstream market data temporarily unavailable.';
        return {
          symbol,
          interval,
          candles: cached.candles,
          meta: cached.meta,
          lastUpdated: cached.lastUpdatedAt.toISOString(),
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

    return {
      candles: candleDocs.map((doc) => ({
        time: doc.time,
        open: doc.open,
        high: doc.high,
        low: doc.low,
        close: doc.close,
        volume: doc.volume,
      })),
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
    expiresAt: Date | null
  ): Promise<void> {
    const ops = candles.map((bar) => ({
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
