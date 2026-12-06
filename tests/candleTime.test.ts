import assert from 'node:assert/strict';
import test from 'node:test';
import type { DataProvider } from '../server/providers/DataProvider.ts';
import { CandleService } from '../server/services/candleService.ts';
import type { CandleFetchResult, SymbolSearchResult, Timeframe } from '../server/types.ts';
import {
  getCandleBucketStart,
  isAlignedToCandleBucket,
  mergeRefreshedCandles,
  normalizeCandles,
} from '../shared/candleTime.ts';

function utc(iso: string): number {
  return Math.floor(Date.parse(iso) / 1000);
}

test('1m bucketing aligns to UTC minute start, including 09:15 IST market open', () => {
  const openIst = utc('2026-12-04T09:15:00+05:30'); // 03:45:00Z
  const poll15s = utc('2026-12-04T09:15:15+05:30'); // 03:45:15Z
  const poll47s = utc('2026-12-04T09:15:47+05:30'); // 03:45:47Z
  const nextMin = utc('2026-12-04T09:16:02+05:30'); // 03:46:02Z

  assert.equal(openIst, utc('2026-12-04T03:45:00Z'));
  assert.equal(getCandleBucketStart(openIst, '1m', { timezone: 'Asia/Kolkata' }), openIst);
  assert.equal(getCandleBucketStart(poll15s, '1m', { timezone: 'Asia/Kolkata' }), openIst);
  assert.equal(getCandleBucketStart(poll47s, '1m', { timezone: 'Asia/Kolkata' }), openIst);
  assert.equal(
    getCandleBucketStart(nextMin, '1m', { timezone: 'Asia/Kolkata' }),
    utc('2026-12-04T03:46:00Z')
  );
  assert.equal(isAlignedToCandleBucket(openIst, '1m'), true);
  assert.equal(isAlignedToCandleBucket(poll15s, '1m'), false);
});

test('5m bucketing aligns 09:15 IST market open and rolls over at 09:20 IST', () => {
  const openIst = utc('2026-12-04T09:15:00+05:30'); // 03:45:00Z
  const mid1 = utc('2026-12-04T09:15:15+05:30');
  const mid2 = utc('2026-12-04T09:19:59+05:30');
  const rolled = utc('2026-12-04T09:20:05+05:30'); // 03:50:05Z

  assert.equal(getCandleBucketStart(openIst, '5m', { timezone: 'Asia/Kolkata' }), openIst);
  assert.equal(getCandleBucketStart(mid1, '5m', { timezone: 'Asia/Kolkata' }), openIst);
  assert.equal(getCandleBucketStart(mid2, '5m', { timezone: 'Asia/Kolkata' }), openIst);
  assert.equal(
    getCandleBucketStart(rolled, '5m', { timezone: 'Asia/Kolkata' }),
    utc('2026-12-04T03:50:00Z')
  );
  assert.equal(isAlignedToCandleBucket(mid1, '5m'), false);
});

test('1h bucketing aligns NSE 09:15 IST session hours and UTC crypto hours', () => {
  // NSE (Asia/Kolkata): 09:15 IST -> 03:45Z, next hour 10:15 IST -> 04:45Z
  const nseOpen = utc('2026-12-04T09:15:00+05:30'); // 03:45:00Z
  const nseTick = utc('2026-12-04T09:42:15+05:30'); // 04:12:15Z
  const nseEndOfFirstHour = utc('2026-12-04T10:14:59+05:30');
  const nseSecondHour = utc('2026-12-04T10:15:00+05:30'); // 04:45:00Z
  const nseLastHour = utc('2026-12-04T15:15:00+05:30'); // 09:45:00Z
  const nseCloseTick = utc('2026-12-04T15:30:00+05:30'); // 10:00:00Z

  assert.equal(getCandleBucketStart(nseOpen, '1h', { timezone: 'Asia/Kolkata' }), nseOpen);
  assert.equal(getCandleBucketStart(nseTick, '1h', { timezone: 'Asia/Kolkata' }), nseOpen);
  assert.equal(
    getCandleBucketStart(nseEndOfFirstHour, '1h', { timezone: 'Asia/Kolkata' }),
    nseOpen
  );
  assert.equal(
    getCandleBucketStart(nseSecondHour, '1h', { timezone: 'Asia/Kolkata' }),
    utc('2026-12-04T04:45:00Z')
  );
  assert.equal(
    getCandleBucketStart(nseCloseTick, '1h', { timezone: 'Asia/Kolkata' }),
    nseLastHour
  );

  // UTC 24x7 market (e.g. BTC-USD)
  const btcHour = utc('2026-12-06T04:00:00Z');
  const btcQuoteTick = utc('2026-12-06T04:47:51Z');
  const btcNextHour = utc('2026-12-06T05:00:00Z');
  assert.equal(getCandleBucketStart(btcQuoteTick, '1h', { timezone: 'UTC' }), btcHour);
  assert.equal(getCandleBucketStart(btcNextHour, '1h', { timezone: 'UTC' }), btcNextHour);
});

test('1d bucketing normalizes 09:15 IST open and intraday ticks to UTC day start', () => {
  const istOpen = utc('2026-12-04T09:15:00+05:30'); // 03:45:00Z
  const istMidday = utc('2026-12-04T12:30:17+05:30'); // 07:00:17Z
  const istClose = utc('2026-12-04T15:30:00+05:30'); // 10:00:00Z
  const nextDayOpen = utc('2026-12-05T09:15:00+05:30');

  const expectedDay = utc('2026-12-04T00:00:00Z');
  assert.equal(getCandleBucketStart(istOpen, '1d', { timezone: 'Asia/Kolkata' }), expectedDay);
  assert.equal(getCandleBucketStart(istOpen, '1d', { timezone: 'UTC' }), expectedDay);
  assert.equal(getCandleBucketStart(istMidday, '1d', { timezone: 'Asia/Kolkata' }), expectedDay);
  assert.equal(getCandleBucketStart(istClose, '1d', { timezone: 'Asia/Kolkata' }), expectedDay);
  assert.equal(
    getCandleBucketStart(nextDayOpen, '1d', { timezone: 'Asia/Kolkata' }),
    utc('2026-12-05T00:00:00Z')
  );

  // Weekly & monthly NSE timestamps from Yahoo (00:00 IST -> 18:30Z prior UTC day)
  assert.equal(
    getCandleBucketStart(utc('2026-11-29T18:30:00Z'), '1wk', { timezone: 'Asia/Kolkata' }),
    utc('2026-11-30T00:00:00Z')
  );
  assert.equal(
    getCandleBucketStart(utc('2026-12-04T10:01:15Z'), '1wk', { timezone: 'Asia/Kolkata' }),
    utc('2026-11-30T00:00:00Z')
  );
  assert.equal(
    getCandleBucketStart(utc('2026-11-30T18:30:00Z'), '1mo', { timezone: 'Asia/Kolkata' }),
    utc('2026-12-01T00:00:00Z')
  );
});

test('normalizeCandles merges unaligned provider quote points into owning bucket without overwriting volume with 0', () => {
  const normalized = normalizeCandles(
    [
      {
        time: utc('2026-12-06T04:00:00Z'),
        open: 44097,
        high: 44414,
        low: 43849,
        close: 44073,
        volume: 4194992128,
      },
      {
        time: utc('2026-12-06T04:47:51Z'), // Yahoo trailing live quote point with v=0
        open: 44122,
        high: 44122,
        low: 44122,
        close: 44122,
        volume: 0,
      },
    ],
    '1h',
    { timezone: 'UTC' }
  );

  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].time, utc('2026-12-06T04:00:00Z'));
  assert.equal(normalized[0].open, 44097);
  assert.equal(normalized[0].high, 44414);
  assert.equal(normalized[0].low, 43849);
  assert.equal(normalized[0].close, 44122);
  assert.equal(normalized[0].volume, 4194992128);
});

test('mergeRefreshedCandles updates active candle on 15s refreshes and only appends when interval rolls over', () => {
  const barOpen = utc('2026-12-04T09:15:00+05:30');
  const nextBar = utc('2026-12-04T09:16:00+05:30');

  // Initial poll at 09:15:15 IST
  const state1 = normalizeCandles(
    [
      {
        time: utc('2026-12-04T09:15:15+05:30'),
        open: 25700,
        high: 25700,
        low: 25700,
        close: 25700,
        volume: 1000,
      },
    ],
    '1m',
    { timezone: 'Asia/Kolkata' }
  );
  assert.equal(state1.length, 1);
  assert.equal(state1[0].time, barOpen);

  // Refresh 15s later at 09:15:30 IST (higher price + higher volume)
  const state2 = mergeRefreshedCandles(
    state1,
    [
      {
        time: utc('2026-12-04T09:15:30+05:30'),
        open: 25712,
        high: 25712,
        low: 25712,
        close: 25712,
        volume: 1450,
      },
    ],
    '1m',
    { timezone: 'Asia/Kolkata' }
  );
  assert.equal(state2.length, 1);
  assert.equal(state2[0].time, barOpen);
  assert.equal(state2[0].open, 25700); // Open stays
  assert.equal(state2[0].high, 25712); // High extended
  assert.equal(state2[0].low, 25700);
  assert.equal(state2[0].close, 25712); // Close updated
  assert.equal(state2[0].volume, 1450); // Volume updated

  // Refresh 15s later at 09:15:45 IST (lower price, quote tick v=0)
  const state3 = mergeRefreshedCandles(
    state2,
    [
      {
        time: utc('2026-12-04T09:15:45+05:30'),
        open: 25692,
        high: 25692,
        low: 25692,
        close: 25692,
        volume: 0,
      },
    ],
    '1m',
    { timezone: 'Asia/Kolkata' }
  );
  assert.equal(state3.length, 1);
  assert.equal(state3[0].open, 25700);
  assert.equal(state3[0].high, 25712);
  assert.equal(state3[0].low, 25692); // Low extended
  assert.equal(state3[0].close, 25692);
  assert.equal(state3[0].volume, 1450);

  // Rollover at 09:16:05 IST -> appends a new candle at 09:16:00 IST
  const state4 = mergeRefreshedCandles(
    state3,
    [
      {
        time: utc('2026-12-04T09:15:00+05:30'),
        open: 25700,
        high: 25714,
        low: 25692,
        close: 25705,
        volume: 1900,
      },
      {
        time: utc('2026-12-04T09:16:05+05:30'),
        open: 25706,
        high: 25706,
        low: 25706,
        close: 25706,
        volume: 120,
      },
    ],
    '1m',
    { timezone: 'Asia/Kolkata' }
  );
  assert.equal(state4.length, 2);
  assert.equal(state4[0].time, barOpen);
  assert.equal(state4[0].high, 25714);
  assert.equal(state4[0].close, 25705);
  assert.equal(state4[0].volume, 1900);
  assert.equal(state4[1].time, nextBar);
  assert.equal(state4[1].open, 25706);
});

test('CandleService merges consecutive forceRefresh polls cleanly without duplicating active bar', async () => {
  let pollIdx = 0;
  const snapshots: CandleFetchResult[] = [
    {
      candles: [
        { time: utc('2026-12-04T09:15:12+05:30'), open: 100, high: 100, low: 100, close: 100, volume: 10 },
      ],
      meta: {
        symbol: '^NSEI',
        name: 'NIFTY 50',
        exchange: 'NSE',
        currency: 'INR',
        instrumentType: 'INDEX',
        timezone: 'Asia/Kolkata',
        regularMarketPrice: 100,
        previousClose: 99,
      },
    },
    {
      candles: [
        { time: utc('2026-12-04T09:15:27+05:30'), open: 103, high: 103, low: 103, close: 103, volume: 25 },
      ],
      meta: {
        symbol: '^NSEI',
        name: 'NIFTY 50',
        exchange: 'NSE',
        currency: 'INR',
        instrumentType: 'INDEX',
        timezone: 'Asia/Kolkata',
        regularMarketPrice: 103,
        previousClose: 99,
      },
    },
    {
      candles: [
        { time: utc('2026-12-04T09:15:00+05:30'), open: 100, high: 104, low: 99, close: 102, volume: 40 },
        { time: utc('2026-12-04T09:16:04+05:30'), open: 102.5, high: 102.5, low: 102.5, close: 102.5, volume: 5 },
      ],
      meta: {
        symbol: '^NSEI',
        name: 'NIFTY 50',
        exchange: 'NSE',
        currency: 'INR',
        instrumentType: 'INDEX',
        timezone: 'Asia/Kolkata',
        regularMarketPrice: 102.5,
        previousClose: 99,
      },
    },
  ];

  const mockProvider: DataProvider = {
    name: 'mock',
    async fetchCandles(_symbol: string, _interval: Timeframe): Promise<CandleFetchResult> {
      const idx = Math.min(pollIdx, snapshots.length - 1);
      pollIdx += 1;
      return snapshots[idx];
    },
    async searchSymbols(): Promise<SymbolSearchResult[]> {
      return [];
    },
  };

  const service = new CandleService(mockProvider);
  const res1 = await service.getCandles('^NSEI', '1m', { forceRefresh: true });
  assert.equal(res1.candles.length, 1);
  assert.equal(res1.candles[0].time, utc('2026-12-04T03:45:00Z'));

  const res2 = await service.getCandles('^NSEI', '1m', { forceRefresh: true });
  assert.equal(res2.candles.length, 1);
  assert.equal(res2.candles[0].time, utc('2026-12-04T03:45:00Z'));
  assert.equal(res2.candles[0].open, 100);
  assert.equal(res2.candles[0].high, 103);
  assert.equal(res2.candles[0].close, 103);
  assert.equal(res2.candles[0].volume, 25);

  const res3 = await service.getCandles('^NSEI', '1m', { forceRefresh: true });
  assert.equal(res3.candles.length, 2);
  assert.equal(res3.candles[0].time, utc('2026-12-04T03:45:00Z'));
  assert.equal(res3.candles[1].time, utc('2026-12-04T03:46:00Z'));
});
