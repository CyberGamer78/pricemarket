import 'dotenv/config';
import mongoose from 'mongoose';
import { CandleModel, SeriesMetaModel } from '../server/db/models.ts';
import { connectMongoDB } from '../server/db/mongo.ts';
import { isValidTimeframe, type Timeframe } from '../server/types.ts';
import { getCandleBucketStart, type CandleBarLike } from '../shared/candleTime.ts';

interface RawCandleRow extends CandleBarLike {
  _id: mongoose.Types.ObjectId;
}

interface SeriesPair {
  symbol: string;
  interval: string;
}

function mergeBucketRows(rows: RawCandleRow[], bucketTime: number): CandleBarLike {
  const sorted = [...rows].sort((a, b) => a.time - b.time);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  let high = Math.max(first.open, first.high, first.low, first.close);
  let low = Math.min(first.open, first.high, first.low, first.close);
  let volume = Number.isFinite(first.volume) && first.volume >= 0 ? first.volume : 0;

  for (let i = 1; i < sorted.length; i++) {
    const row = sorted[i];
    const rowHigh = Math.max(row.open, row.high, row.low, row.close);
    const rowLow = Math.min(row.open, row.high, row.low, row.close);
    high = Math.max(high, rowHigh);
    low = Math.min(low, rowLow);
    if (Number.isFinite(row.volume) && row.volume > volume) {
      volume = row.volume;
    }
  }

  return {
    time: bucketTime,
    open: first.open,
    high,
    low,
    close: last.close,
    volume,
  };
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const apply = args.has('--apply');

  console.log(
    `[cleanup-candles] Mode: ${apply ? 'APPLY (will modify MongoDB)' : 'DRY-RUN (read-only preview; pass --apply to execute)'}`
  );

  const connected = await connectMongoDB();
  if (!connected) {
    console.error('[cleanup-candles] MONGODB_URI is not configured or MongoDB connection failed.');
    process.exitCode = 1;
    return;
  }

  try {
    const [metaDocs, distinctSeries] = await Promise.all([
      SeriesMetaModel.find({}).lean(),
      CandleModel.aggregate<SeriesPair>([
        { $group: { _id: { symbol: '$symbol', interval: '$interval' } } },
        { $project: { _id: 0, symbol: '$_id.symbol', interval: '$_id.interval' } },
      ]),
    ]);

    const timezoneBySeries = new Map<string, string>();
    const seriesMap = new Map<string, SeriesPair>();

    for (const m of metaDocs) {
      const key = `${m.symbol}::${m.interval}`;
      timezoneBySeries.set(key, m.meta?.timezone || 'UTC');
      seriesMap.set(key, { symbol: m.symbol, interval: m.interval });
    }
    for (const s of distinctSeries) {
      const key = `${s.symbol}::${s.interval}`;
      if (!seriesMap.has(key)) {
        seriesMap.set(key, s);
      }
    }

    let totalRowsScanned = 0;
    let totalMisaligned = 0;
    let totalDuplicateExtraRows = 0;
    let totalBucketsFixed = 0;

    for (const { symbol, interval } of seriesMap.values()) {
      if (!isValidTimeframe(interval)) {
        console.warn(`[cleanup-candles] Skipping unsupported interval "${interval}" for ${symbol}`);
        continue;
      }

      const tf: Timeframe = interval;
      const timezone = timezoneBySeries.get(`${symbol}::${interval}`) || 'UTC';
      const rows = (await CandleModel.find({ symbol, interval: tf })
        .sort({ time: 1 })
        .select({ _id: 1, time: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 })
        .lean()) as unknown as RawCandleRow[];

      totalRowsScanned += rows.length;
      if (rows.length === 0) continue;

      const buckets = new Map<number, RawCandleRow[]>();
      for (const row of rows) {
        const bucketTime = getCandleBucketStart(row.time, tf, { timezone });
        const list = buckets.get(bucketTime);
        if (list) {
          list.push(row);
        } else {
          buckets.set(bucketTime, [row]);
        }
      }

      let seriesMisaligned = 0;
      let seriesDuplicateExtras = 0;
      const dirtyBuckets: Array<{ bucketTime: number; rows: RawCandleRow[]; merged: CandleBarLike }> =
        [];

      for (const [bucketTime, bucketRows] of buckets.entries()) {
        const hasMisaligned = bucketRows.some((r) => r.time !== bucketTime);
        const hasDuplicate = bucketRows.length > 1;
        for (const r of bucketRows) {
          if (r.time !== bucketTime) seriesMisaligned += 1;
        }
        if (hasDuplicate) {
          seriesDuplicateExtras += bucketRows.length - 1;
        }
        if (hasMisaligned || hasDuplicate) {
          dirtyBuckets.push({
            bucketTime,
            rows: bucketRows,
            merged: mergeBucketRows(bucketRows, bucketTime),
          });
        }
      }

      totalMisaligned += seriesMisaligned;
      totalDuplicateExtraRows += seriesDuplicateExtras;
      totalBucketsFixed += dirtyBuckets.length;

      if (dirtyBuckets.length === 0) {
        console.log(
          `[cleanup-candles] ${symbol} (${tf}, tz=${timezone}): ${rows.length} rows -> clean`
        );
        continue;
      }

      console.log(
        `[cleanup-candles] ${symbol} (${tf}, tz=${timezone}): ${rows.length} rows, ${seriesMisaligned} misaligned, ${seriesDuplicateExtras} duplicate extra rows across ${dirtyBuckets.length} bucket(s)`
      );

      for (const sample of dirtyBuckets.slice(0, 5)) {
        const rawTimes = sample.rows.map((r) => new Date(r.time * 1000).toISOString()).join(', ');
        console.log(
          `    sample: [${rawTimes}] -> ${new Date(sample.bucketTime * 1000).toISOString()} (O=${sample.merged.open} H=${sample.merged.high} L=${sample.merged.low} C=${sample.merged.close})`
        );
      }

      if (apply) {
        const now = new Date();
        const idsToDelete: mongoose.Types.ObjectId[] = [];
        const upsertOps: Array<{
          updateOne: {
            filter: { symbol: string; interval: string; time: number };
            update: {
              $set: {
                open: number;
                high: number;
                low: number;
                close: number;
                volume: number;
                fetchedAt: Date;
              };
            };
            upsert: true;
          };
        }> = [];

        for (const bucket of dirtyBuckets) {
          const exactMatch = bucket.rows.find((r) => r.time === bucket.bucketTime);
          for (const row of bucket.rows) {
            if (!exactMatch || !row._id.equals(exactMatch._id)) {
              idsToDelete.push(row._id);
            }
          }
          upsertOps.push({
            updateOne: {
              filter: { symbol, interval: tf, time: bucket.bucketTime },
              update: {
                $set: {
                  open: bucket.merged.open,
                  high: bucket.merged.high,
                  low: bucket.merged.low,
                  close: bucket.merged.close,
                  volume: bucket.merged.volume,
                  fetchedAt: now,
                },
              },
              upsert: true,
            },
          });
        }

        if (idsToDelete.length > 0) {
          await CandleModel.deleteMany({ _id: { $in: idsToDelete } });
        }
        if (upsertOps.length > 0) {
          await CandleModel.bulkWrite(upsertOps, { ordered: false });
        }
      }
    }

    if (apply) {
      await CandleModel.syncIndexes();
      console.log('[cleanup-candles] Synced CandleModel unique index { symbol, interval, time }.');
    }

    console.log(
      `[cleanup-candles] Summary: scanned=${totalRowsScanned}, misaligned=${totalMisaligned}, duplicateExtras=${totalDuplicateExtraRows}, bucketsToFix=${totalBucketsFixed}, applied=${apply}`
    );
  } finally {
    await mongoose.disconnect();
  }
}

void main();
