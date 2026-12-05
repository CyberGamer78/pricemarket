import {
  extractSourceSeries,
  readColorParam,
  readNumberParam,
  readSourceParam,
  type IndicatorPlugin,
} from '../types';

function computeEmaCausal(values: readonly number[], length: number): Array<number | null> {
  const out = new Array<number | null>(values.length).fill(null);
  if (values.length < length) return out;

  const k = 2 / (length + 1);
  let sum = 0;
  for (let i = 0; i < length; i++) {
    sum += values[i];
  }
  let ema = sum / length;
  out[length - 1] = ema;

  for (let i = length; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

export const macdIndicator: IndicatorPlugin = {
  id: 'macd',
  name: 'MACD (Moving Average Convergence Divergence)',
  shortName: 'MACD',
  category: 'Momentum',
  description: 'Trend-following momentum indicator showing fast/slow EMA spread and signal line.',
  pane: 'separate',
  inputs: [
    { key: 'fastLength', label: 'Fast Length', type: 'number', defaultValue: 12, min: 2, max: 100, step: 1 },
    { key: 'slowLength', label: 'Slow Length', type: 'number', defaultValue: 26, min: 3, max: 200, step: 1 },
    { key: 'signalLength', label: 'Signal Length', type: 'number', defaultValue: 9, min: 2, max: 100, step: 1 },
    { key: 'source', label: 'Source', type: 'source', defaultValue: 'close' },
    { key: 'macdColor', label: 'MACD Color', type: 'color', defaultValue: '#38BDF8' },
    { key: 'signalColor', label: 'Signal Color', type: 'color', defaultValue: '#F97316' },
  ],
  formatTitle(params) {
    const fast = Math.round(readNumberParam(params, 'fastLength', 12, 2, 100));
    const slow = Math.round(readNumberParam(params, 'slowLength', 26, 3, 200));
    const sig = Math.round(readNumberParam(params, 'signalLength', 9, 2, 100));
    return `MACD (${fast}, ${slow}, ${sig})`;
  },
  calculate(candles, params) {
    const fast = Math.round(readNumberParam(params, 'fastLength', 12, 2, 100));
    const slow = Math.round(readNumberParam(params, 'slowLength', 26, 3, 200));
    const signalLen = Math.round(readNumberParam(params, 'signalLength', 9, 2, 100));
    const source = readSourceParam(params, 'source', 'close');
    const macdColor = readColorParam(params, 'macdColor', '#38BDF8');
    const signalColor = readColorParam(params, 'signalColor', '#F97316');

    const values = extractSourceSeries(candles, source);
    const fastEma = computeEmaCausal(values, fast);
    const slowEma = computeEmaCausal(values, slow);

    const macdLine: Array<{ time: number; value: number }> = [];
    const macdRaw: number[] = [];
    const macdTimes: number[] = [];

    for (let i = 0; i < candles.length; i++) {
      const f = fastEma[i];
      const s = slowEma[i];
      if (f !== null && s !== null) {
        const diff = f - s;
        macdRaw.push(diff);
        macdTimes.push(candles[i].time);
        macdLine.push({ time: candles[i].time, value: diff });
      }
    }

    const signalEma = computeEmaCausal(macdRaw, signalLen);
    const signalLine: Array<{ time: number; value: number }> = [];
    const histData: Array<{ time: number; value: number; color: string }> = [];

    for (let i = 0; i < macdRaw.length; i++) {
      const sig = signalEma[i];
      if (sig !== null) {
        const hist = macdRaw[i] - sig;
        const prevHist = i > 0 && signalEma[i - 1] !== null ? macdRaw[i - 1] - (signalEma[i - 1] as number) : 0;
        let barColor: string;
        if (hist >= 0) {
          barColor = hist >= prevHist ? 'rgba(16, 185, 129, 0.72)' : 'rgba(16, 185, 129, 0.36)';
        } else {
          barColor = hist <= prevHist ? 'rgba(239, 68, 68, 0.72)' : 'rgba(239, 68, 68, 0.36)';
        }
        signalLine.push({ time: macdTimes[i], value: sig });
        histData.push({ time: macdTimes[i], value: hist, color: barColor });
      }
    }

    return {
      pane: 'separate',
      plots: [
        {
          id: 'histogram',
          title: 'Histogram',
          type: 'histogram',
          color: '#10B981',
          data: histData,
        },
        {
          id: 'macd',
          title: 'MACD',
          type: 'line',
          color: macdColor,
          lineWidth: 2,
          data: macdLine,
        },
        {
          id: 'signal',
          title: 'Signal',
          type: 'line',
          color: signalColor,
          lineWidth: 2,
          data: signalLine,
        },
      ],
      referenceLines: [{ value: 0, color: 'rgba(148, 163, 184, 0.45)', label: '0' }],
    };
  },
};

export default macdIndicator;
