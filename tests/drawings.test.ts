import assert from 'node:assert/strict';
import test from 'node:test';
import type { IChartApi, ISeriesApi, Logical, UTCTimestamp } from 'lightweight-charts';
import {
  coordinateToFloatLogical,
  createCoordinateMapper,
  floatLogicalToCoordinate,
  snapAnchorWithMagnet,
} from '../src/drawings/coordinateMapper.ts';
import brushTool from '../src/drawings/tools/brushTool.ts';
import fibonacciTool from '../src/drawings/tools/fibonacciTool.ts';
import horizontalLineTool from '../src/drawings/tools/horizontalLineTool.ts';
import longPositionTool from '../src/drawings/tools/longPositionTool.ts';
import measureTool from '../src/drawings/tools/measureTool.ts';
import parallelChannelTool from '../src/drawings/tools/parallelChannelTool.ts';
import rayTool from '../src/drawings/tools/rayTool.ts';
import rectangleTool from '../src/drawings/tools/rectangleTool.ts';
import shortPositionTool from '../src/drawings/tools/shortPositionTool.ts';
import textTool from '../src/drawings/tools/textTool.ts';
import trendlineTool from '../src/drawings/tools/trendlineTool.ts';
import verticalLineTool from '../src/drawings/tools/verticalLineTool.ts';
import type { DrawingObject, DrawingRenderHelpers } from '../src/drawings/types.ts';
import type { CandleBar } from '../src/types/chart.ts';

/**
 * Mirrors Lightweight Charts v5 exact TimeScale & PriceScale math:
 * - coordinateToLogical(x) returns Math.ceil(floatIndex)
 * - logicalToCoordinate(logical) returns 0 whenever !Number.isInteger(logical)
 */
function createMockChartEnv(params: {
  candles: CandleBar[];
  width: number;
  height: number;
  barSpacing: number;
  rightOffset: number;
  minPrice: number;
  maxPrice: number;
}) {
  const { candles, width, height, barSpacing, rightOffset, minPrice, maxPrice } = params;
  const baseIndex = candles.length - 1;
  const timeToIdx = new Map<number, number>();
  candles.forEach((c, idx) => timeToIdx.set(c.time, idx));

  const indexToCoord = (index: number): number => {
    const deltaFromRight = baseIndex + rightOffset - index;
    return width - (deltaFromRight + 0.5) * barSpacing - 1;
  };

  const coordToFloatIndex = (x: number): number => {
    const deltaFromRight = (width - 1 - x) / barSpacing;
    const index = baseIndex + rightOffset - deltaFromRight;
    return Math.round(index * 1_000_000) / 1_000_000;
  };

  const timeScale = {
    coordinateToLogical(x: number): Logical | null {
      if (candles.length === 0) return null;
      return Math.ceil(coordToFloatIndex(x)) as Logical;
    },
    logicalToCoordinate(logical: Logical): number | null {
      if (candles.length === 0 || !Number.isInteger(logical)) {
        // Exact Lightweight Charts quirk: non-integer logical returns 0
        return candles.length === 0 ? null : 0;
      }
      return indexToCoord(logical);
    },
    timeToCoordinate(time: UTCTimestamp): number | null {
      const idx = timeToIdx.get(Number(time));
      if (idx === undefined) return null;
      return indexToCoord(idx);
    },
  };

  const chart = {
    timeScale: () => timeScale,
  } as unknown as IChartApi;

  const candleSeries = {
    priceToCoordinate(price: number): number | null {
      if (!Number.isFinite(price) || maxPrice === minPrice) return null;
      return height * (1 - (price - minPrice) / (maxPrice - minPrice));
    },
    coordinateToPrice(y: number): number | null {
      if (!Number.isFinite(y)) return null;
      return minPrice + (1 - y / height) * (maxPrice - minPrice);
    },
  } as unknown as ISeriesApi<'Candlestick'>;

  return { chart, candleSeries, timeScale };
}

function makeDailyCandlesWithWeekendGap(): CandleBar[] {
  // Thu, Fri, (Sat+Sun gap), Mon, Tue, Wed...
  const days = [0, 1, 4, 5, 6, 7, 8, 11, 12, 13, 14, 15];
  const start = 1700000000;
  return days.map((d, idx) => ({
    time: start + d * 86400,
    open: 100 + idx,
    high: 104 + idx,
    low: 98 + idx,
    close: 102 + idx,
    volume: 50000 + idx * 1000,
  }));
}

test('coordinateToFloatLogical & floatLogicalToCoordinate never trigger integer-rounding or x=0 bug', () => {
  const candles = makeDailyCandlesWithWeekendGap();
  const { timeScale } = createMockChartEnv({
    candles,
    width: 900,
    height: 450,
    barSpacing: 28,
    rightOffset: 8, // plenty of whitespace beyond the last candle
    minPrice: 90,
    maxPrice: 130,
  });

  // Confirm mock accurately reproduces Lightweight Charts returning 0 for fractional logical index
  assert.equal(timeScale.logicalToCoordinate(13.45 as Logical), 0);

  for (const sampleX of [42.25, 211.8, 377.4, 515.1, 745.6, 862.9]) {
    const floatLogical = coordinateToFloatLogical(timeScale, sampleX);
    assert.ok(floatLogical !== null);
    const roundTripX = floatLogicalToCoordinate(timeScale, floatLogical);
    assert.ok(roundTripX !== null);
    assert.ok(
      Math.abs(roundTripX - sampleX) < 0.01,
      `Expected round-trip x=${roundTripX} to match sampleX=${sampleX}`
    );
  }
});

test('timeToX(xToTime(x)) round-trips accurately inside bars, across weekend gaps, before bar 0, and beyond last candle', () => {
  const candles = makeDailyCandlesWithWeekendGap();
  const { chart, candleSeries } = createMockChartEnv({
    candles,
    width: 900,
    height: 450,
    barSpacing: 32,
    rightOffset: 10, // bars occupy right up to index 11, leaving ~320px past last candle
    minPrice: 95,
    maxPrice: 125,
  });

  const mapper = createCoordinateMapper({
    chart,
    candleSeries,
    candles,
    interval: '1d',
    timezone: 'UTC',
    width: 900,
    height: 450,
    theme: 'dark',
  });

  // Check bar 1 (index 1) and bar 2 (index 2) across the 3-day weekend gap + beyond last candle
  const lastBarX = mapper.timeToX(candles[candles.length - 1].time)!;
  const firstBarX = mapper.timeToX(candles[0].time)!;
  assert.ok(firstBarX > 100, 'Expected whitespace before first bar for test');
  assert.ok(lastBarX < 750, 'Expected whitespace beyond last bar for test');

  const testPointsX = [
    firstBarX - 45.7, // before first candle
    firstBarX + 12.3, // between bar 0 and bar 1
    mapper.timeToX(candles[1].time)! + 15.6, // mid-weekend-gap between Fri and Mon
    lastBarX + 0.4, // just past last candle
    lastBarX + 94.25, // well beyond last candle
    lastBarX + 210.8, // far right whitespace
  ];

  for (const x of testPointsX) {
    const t = mapper.xToTime(x);
    assert.ok(t !== null, `xToTime returned null at x=${x}`);
    const rx = mapper.timeToX(t);
    assert.ok(rx !== null, `timeToX returned null at t=${t} (from x=${x})`);
    assert.ok(
      Math.abs(rx - x) < 0.05,
      `Coordinate mismatch at x=${x}: mapped to t=${t}, then back to rx=${rx}`
    );
  }

  // Price round-trip too
  for (const y of [15, 112.4, 225, 418.75]) {
    const price = mapper.yToPrice(y)!;
    const ry = mapper.priceToY(price)!;
    assert.ok(Math.abs(ry - y) < 0.01);
  }
});

test('snapAnchorWithMagnet snaps to nearest candle OHLC when enabled, and preserves sub-bar cursor when disabled', () => {
  const candles = makeDailyCandlesWithWeekendGap();
  const { chart, candleSeries } = createMockChartEnv({
    candles,
    width: 800,
    height: 400,
    barSpacing: 24,
    rightOffset: 5,
    minPrice: 90,
    maxPrice: 120,
  });
  const helpers = createCoordinateMapper({
    chart,
    candleSeries,
    candles,
    interval: '1d',
    timezone: 'UTC',
    width: 800,
    height: 400,
    theme: 'dark',
  });

  const bar5 = candles[5];
  const bar5X = helpers.timeToX(bar5.time)!;
  const high5Y = helpers.priceToY(bar5.high)!;

  // Magnet ON slightly offset from high of bar 5
  const snapped = snapAnchorWithMagnet({
    x: bar5X + 4,
    y: high5Y + 5,
    chart,
    candles,
    helpers,
    magnetEnabled: true,
  });
  assert.deepEqual(snapped, { time: bar5.time, price: bar5.high });

  // Magnet OFF stays exactly at cursor coordinate
  const free = snapAnchorWithMagnet({
    x: bar5X + 9.25,
    y: high5Y + 11.5,
    chart,
    candles,
    helpers,
    magnetEnabled: false,
  });
  assert.ok(free !== null);
  assert.ok(Math.abs(helpers.timeToX(free.time)! - (bar5X + 9.25)) < 0.05);
  assert.ok(Math.abs(helpers.priceToY(free.price)! - (high5Y + 11.5)) < 0.05);
});

function createPixelHelpers(candles: CandleBar[], selected = true): DrawingRenderHelpers {
  // Simple 1:1 linear pixel coordinate mapping for deterministic geometry hit-test verification
  return {
    timeToX: (t) => t,
    priceToY: (p) => p,
    xToTime: (x) => x,
    yToPrice: (y) => y,
    width: 800,
    height: 500,
    theme: 'dark',
    candles,
    selected,
    formatPrice: (p) => p.toFixed(2),
    formatTime: (t) => `T${Math.round(t)}`,
  };
}

function makeDrawing(
  type: DrawingObject['type'],
  anchors: Array<{ time: number; price: number }>,
  text?: string
): DrawingObject {
  return {
    id: `test_${type}`,
    symbol: '^NSEI',
    type,
    anchors,
    style: {
      color: '#38BDF8',
      lineWidth: 2,
      lineStyle: 'solid',
      fillOpacity: 0.14,
      fontSize: 13,
    },
    text,
    locked: false,
    hidden: false,
  };
}

test('hitTest finds handles, bodies, and misses accurately across all 12 enabled drawing tools', () => {
  const candles: CandleBar[] = [
    { time: 100, open: 100, high: 110, low: 90, close: 105, volume: 1000 },
    { time: 200, open: 105, high: 115, low: 95, close: 110, volume: 1200 },
    { time: 300, open: 110, high: 120, low: 100, close: 115, volume: 1500 },
  ];
  const h = createPixelHelpers(candles, true);

  // 1. Trendline
  const trend = makeDrawing('trendline', [
    { time: 100, price: 100 },
    { time: 300, price: 200 },
  ]);
  assert.equal(trendlineTool.hitTest({ x: 101, y: 99 }, trend, h).handleIndex, 0);
  assert.equal(trendlineTool.hitTest({ x: 302, y: 201 }, trend, h).handleIndex, 1);
  assert.deepEqual(
    {
      hit: trendlineTool.hitTest({ x: 200, y: 151 }, trend, h).hit,
      handleIndex: trendlineTool.hitTest({ x: 200, y: 151 }, trend, h).handleIndex,
    },
    { hit: true, handleIndex: undefined }
  );
  assert.equal(trendlineTool.hitTest({ x: 200, y: 260 }, trend, h).hit, false);

  // 2. Ray (extends infinitely forward past anchor 1, does not hit behind anchor 0)
  const ray = makeDrawing('ray', [
    { time: 100, price: 100 },
    { time: 200, price: 100 },
  ]);
  assert.equal(rayTool.hitTest({ x: 450, y: 102 }, ray, h).hit, true);
  assert.equal(rayTool.hitTest({ x: 40, y: 100 }, ray, h).hit, false);

  // 3. Horizontal Line
  const horiz = makeDrawing('horizontal', [{ time: 250, price: 180 }]);
  assert.equal(horizontalLineTool.hitTest({ x: 250, y: 180 }, horiz, h).handleIndex, 0);
  assert.equal(horizontalLineTool.hitTest({ x: 600, y: 182 }, horiz, h).hit, true);
  assert.equal(horizontalLineTool.hitTest({ x: 600, y: 220 }, horiz, h).hit, false);

  // 4. Vertical Line
  const vert = makeDrawing('vertical', [{ time: 250, price: 180 }]);
  assert.equal(verticalLineTool.hitTest({ x: 250, y: 180 }, vert, h).handleIndex, 0);
  assert.equal(verticalLineTool.hitTest({ x: 252, y: 380 }, vert, h).hit, true);
  assert.equal(verticalLineTool.hitTest({ x: 310, y: 380 }, vert, h).hit, false);

  // 5. Rectangle
  const rect = makeDrawing('rectangle', [
    { time: 120, price: 120 },
    { time: 260, price: 240 },
  ]);
  assert.equal(rectangleTool.hitTest({ x: 120, y: 120 }, rect, h).handleIndex, 0);
  assert.equal(rectangleTool.hitTest({ x: 260, y: 240 }, rect, h).handleIndex, 1);
  assert.equal(rectangleTool.hitTest({ x: 190, y: 180 }, rect, h).hit, true);
  assert.equal(rectangleTool.hitTest({ x: 400, y: 400 }, rect, h).hit, false);

  // 6. Parallel Channel
  const chan = makeDrawing('channel', [
    { time: 100, price: 100 },
    { time: 300, price: 100 },
    { time: 200, price: 180 },
  ]);
  assert.equal(parallelChannelTool.hitTest({ x: 200, y: 180 }, chan, h).handleIndex, 2);
  assert.equal(parallelChannelTool.hitTest({ x: 150, y: 140 }, chan, h).hit, true); // midline
  assert.equal(parallelChannelTool.hitTest({ x: 150, y: 260 }, chan, h).hit, false);

  // 7. Fibonacci Retracement
  const fib = makeDrawing('fib', [
    { time: 100, price: 100 },
    { time: 300, price: 200 },
  ]);
  assert.equal(fibonacciTool.hitTest({ x: 100, y: 100 }, fib, h).handleIndex, 0);
  assert.equal(fibonacciTool.hitTest({ x: 200, y: 150 }, fib, h).hit, true); // 0.5 level
  assert.equal(fibonacciTool.hitTest({ x: 500, y: 150 }, fib, h).hit, false);

  // 8. Text annotation
  const txt = makeDrawing('text', [{ time: 150, price: 200 }], 'Breakout Zone');
  assert.equal(textTool.hitTest({ x: 150, y: 200 }, txt, h).handleIndex, 0);
  assert.equal(textTool.hitTest({ x: 190, y: 200 }, txt, h).hit, true);
  assert.equal(textTool.hitTest({ x: 190, y: 320 }, txt, h).hit, false);

  // 9. Brush freehand stroke
  const brush = makeDrawing('brush', [
    { time: 100, price: 100 },
    { time: 150, price: 120 },
    { time: 220, price: 110 },
  ]);
  assert.equal(brushTool.hitTest({ x: 100, y: 100 }, brush, h).handleIndex, 0);
  assert.equal(brushTool.hitTest({ x: 220, y: 110 }, brush, h).handleIndex, 2);
  assert.equal(brushTool.hitTest({ x: 185, y: 115 }, brush, h).hit, true);
  assert.equal(brushTool.hitTest({ x: 185, y: 250 }, brush, h).hit, false);

  // 10. Measure box
  const meas = makeDrawing('measure', [
    { time: 100, price: 100 },
    { time: 200, price: 180 },
  ]);
  assert.equal(measureTool.hitTest({ x: 200, y: 180 }, meas, h).handleIndex, 1);
  assert.equal(measureTool.hitTest({ x: 150, y: 140 }, meas, h).hit, true);
  assert.equal(measureTool.hitTest({ x: 350, y: 350 }, meas, h).hit, false);

  // 11. Long Position (note pixel y is direct here; handles 0=Entry, 1=Stop, 2=Target)
  const longPos = makeDrawing('long', [
    { time: 100, price: 200 },
    { time: 220, price: 150 },
    { time: 220, price: 300 },
  ]);
  assert.equal(longPositionTool.hitTest({ x: 100, y: 200 }, longPos, h).handleIndex, 0);
  assert.equal(longPositionTool.hitTest({ x: 220, y: 150 }, longPos, h).handleIndex, 1);
  assert.equal(longPositionTool.hitTest({ x: 220, y: 300 }, longPos, h).handleIndex, 2);
  assert.equal(longPositionTool.hitTest({ x: 160, y: 250 }, longPos, h).hit, true);
  assert.equal(longPositionTool.hitTest({ x: 400, y: 250 }, longPos, h).hit, false);

  // 12. Short Position
  const shortPos = makeDrawing('short', [
    { time: 100, price: 200 },
    { time: 220, price: 250 },
    { time: 220, price: 100 },
  ]);
  assert.equal(shortPositionTool.hitTest({ x: 100, y: 200 }, shortPos, h).handleIndex, 0);
  assert.equal(shortPositionTool.hitTest({ x: 220, y: 250 }, shortPos, h).handleIndex, 1);
  assert.equal(shortPositionTool.hitTest({ x: 220, y: 100 }, shortPos, h).handleIndex, 2);
  assert.equal(shortPositionTool.hitTest({ x: 160, y: 150 }, shortPos, h).hit, true);
  assert.equal(shortPositionTool.hitTest({ x: 400, y: 150 }, shortPos, h).hit, false);
});
