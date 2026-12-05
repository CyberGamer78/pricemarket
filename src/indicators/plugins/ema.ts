import {
  extractSourceSeries,
  readColorParam,
  readNumberParam,
  readSourceParam,
  type IndicatorPlugin,
} from '../types';

export const emaIndicator: IndicatorPlugin = {
  id: 'ema',
  name: 'Exponential Moving Average',
  shortName: 'EMA',
  category: 'Trend',
  description: 'Exponentially weighted moving average giving greater weight to recent bars.',
  pane: 'overlay',
  inputs: [
    { key: 'length', label: 'Length', type: 'number', defaultValue: 9, min: 1, max: 500, step: 1 },
    { key: 'source', label: 'Source', type: 'source', defaultValue: 'close' },
    { key: 'color', label: 'Color', type: 'color', defaultValue: '#F59E0B' },
  ],
  formatTitle(params) {
    const length = Math.round(readNumberParam(params, 'length', 9, 1, 500));
    return `EMA (${length})`;
  },
  calculate(candles, params) {
    const length = Math.round(readNumberParam(params, 'length', 9, 1, 500));
    const source = readSourceParam(params, 'source', 'close');
    const color = readColorParam(params, 'color', '#F59E0B');

    const values = extractSourceSeries(candles, source);
    const data: Array<{ time: number; value: number }> = [];

    if (values.length < length) {
      return {
        pane: 'overlay',
        plots: [{ id: 'ema', title: `EMA ${length}`, type: 'line', color, lineWidth: 2, data }],
      };
    }

    const k = 2 / (length + 1);
    let seedSum = 0;
    for (let i = 0; i < length; i++) {
      seedSum += values[i];
    }
    let ema = seedSum / length;
    data.push({ time: candles[length - 1].time, value: ema });

    for (let i = length; i < values.length; i++) {
      ema = values[i] * k + ema * (1 - k);
      data.push({ time: candles[i].time, value: ema });
    }

    return {
      pane: 'overlay',
      plots: [
        {
          id: 'ema',
          title: `EMA ${length}`,
          type: 'line',
          color,
          lineWidth: 2,
          data,
        },
      ],
    };
  },
};

export default emaIndicator;
