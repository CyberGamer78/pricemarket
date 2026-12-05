import assert from 'node:assert/strict';
import test from 'node:test';
import atrIndicator from '../src/indicators/plugins/atr.ts';
import bollingerIndicator from '../src/indicators/plugins/bollinger.ts';
import emaIndicator from '../src/indicators/plugins/ema.ts';
import macdIndicator from '../src/indicators/plugins/macd.ts';
import rsiIndicator from '../src/indicators/plugins/rsi.ts';
import smaIndicator from '../src/indicators/plugins/sma.ts';
import { getDefaultParams } from '../src/indicators/types.ts';
import type { CandleBar } from '../src/types/chart.ts';

function makeSeries(closes: number[]): CandleBar[] {
  return closes.map((close, idx) => ({
    time: 1700000000 + idx * 86400,
    open: close - 0.5,
    high: close + 1.5,
    low: close - 1.5,
    close,
    volume: 10000 + idx * 250,
  }));
}

function assertCausalNonLookahead(
  plugin: typeof smaIndicator,
  candles: CandleBar[],
  customParams?: Record<string, number | string | boolean>
) {
  const params = customParams ?? getDefaultParams(plugin);
  const full = plugin.calculate(candles, params);

  // Test multiple replay cutoff points to guarantee zero future-candle leakage
  for (const cutoff of [15, 25, 35]) {
    if (cutoff >= candles.length) continue;
    const sliced = candles.slice(0, cutoff + 1);
    const partial = plugin.calculate(sliced, params);
    const maxTime = sliced[sliced.length - 1].time;

    assert.equal(partial.plots.length, full.plots.length);
    for (let p = 0; p < full.plots.length; p++) {
      const expectedPrefix = full.plots[p].data.filter((pt) => pt.time <= maxTime);
      const actual = partial.plots[p].data;
      assert.equal(
        actual.length,
        expectedPrefix.length,
        `${plugin.id} plot ${full.plots[p].id} length mismatch at cutoff ${cutoff}`
      );
      for (let j = 0; j < actual.length; j++) {
        assert.equal(actual[j].time, expectedPrefix[j].time);
        assert.ok(
          Math.abs(actual[j].value - expectedPrefix[j].value) < 1e-9,
          `${plugin.id} value differed at cutoff ${cutoff} index ${j}: got ${actual[j].value}, expected ${expectedPrefix[j].value}`
        );
      }
    }
  }
}

test('SMA computes exact rolling arithmetic mean', () => {
  const candles = makeSeries([10, 20, 30, 40, 50]);
  const res = smaIndicator.calculate(candles, { length: 3, source: 'close', color: '#38BDF8' });
  assert.equal(res.pane, 'overlay');
  assert.deepEqual(
    res.plots[0].data.map((d) => d.value),
    [20, 30, 40]
  );
});

test('EMA seeds with SMA and applies smoothing factor k = 2/(N+1)', () => {
  const candles = makeSeries([10, 12, 14, 16, 18]);
  const res = emaIndicator.calculate(candles, { length: 3, source: 'close', color: '#F59E0B' });
  // Seed SMA(3) at idx 2 = (10+12+14)/3 = 12
  // k = 2 / 4 = 0.5 -> idx 3 = 16*0.5 + 12*0.5 = 14 -> idx 4 = 18*0.5 + 14*0.5 = 16
  assert.deepEqual(
    res.plots[0].data.map((d) => Number(d.value.toFixed(6))),
    [12, 14, 16]
  );
});

test('RSI handles monotonic gains cleanly and remains bounded 0..100', () => {
  const rising = makeSeries(Array.from({ length: 25 }, (_, i) => 100 + i * 2));
  const resRising = rsiIndicator.calculate(rising, { length: 14, source: 'close' });
  assert.equal(resRising.pane, 'separate');
  assert.ok(resRising.plots[0].data.length > 0);
  for (const pt of resRising.plots[0].data) {
    assert.ok(Math.abs(pt.value - 100) < 1e-6);
  }

  const oscillating = makeSeries(
    Array.from({ length: 40 }, (_, i) => 100 + Math.sin(i * 0.7) * 8 + i * 0.4)
  );
  const resOsc = rsiIndicator.calculate(oscillating, { length: 14, source: 'close' });
  for (const pt of resOsc.plots[0].data) {
    assert.ok(pt.value >= 0 && pt.value <= 100);
  }
});

test('MACD emits MACD, Signal, and Histogram aligned with fast-slow EMA difference', () => {
  const candles = makeSeries(Array.from({ length: 60 }, (_, i) => 200 + Math.sin(i * 0.3) * 10 + i));
  const res = macdIndicator.calculate(candles, {
    fastLength: 12,
    slowLength: 26,
    signalLength: 9,
    source: 'close',
  });
  assert.equal(res.pane, 'separate');
  const hist = res.plots.find((p) => p.id === 'histogram')!;
  const macd = res.plots.find((p) => p.id === 'macd')!;
  const signal = res.plots.find((p) => p.id === 'signal')!;

  assert.equal(macd.data.length, 60 - 26 + 1); // 35 points
  assert.equal(signal.data.length, 35 - 9 + 1); // 27 points
  assert.equal(hist.data.length, 27);

  const macdByTime = new Map(macd.data.map((d) => [d.time, d.value]));
  const sigByTime = new Map(signal.data.map((d) => [d.time, d.value]));
  for (const h of hist.data) {
    const expected = macdByTime.get(h.time)! - sigByTime.get(h.time)!;
    assert.ok(Math.abs(h.value - expected) < 1e-9);
  }
});

test('All indicator plugins are strictly causal (zero lookahead in Replay slices)', () => {
  const candles = makeSeries(
    Array.from({ length: 50 }, (_, i) => 150 + Math.cos(i * 0.45) * 12 + i * 0.6)
  );
  assertCausalNonLookahead(smaIndicator, candles, { length: 10, source: 'close', color: '#38BDF8' });
  assertCausalNonLookahead(emaIndicator, candles, { length: 10, source: 'close', color: '#F59E0B' });
  assertCausalNonLookahead(rsiIndicator, candles, { length: 7, source: 'close' });
  assertCausalNonLookahead(macdIndicator, candles, { fastLength: 6, slowLength: 12, signalLength: 5 });
  assertCausalNonLookahead(bollingerIndicator, candles, { length: 10, mult: 2 });
  assertCausalNonLookahead(atrIndicator, candles, { length: 7 });
});
