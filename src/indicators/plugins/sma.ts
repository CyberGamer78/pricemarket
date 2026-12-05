import {
  extractSourceSeries,
  readColorParam,
  readNumberParam,
  readSourceParam,
  type IndicatorPlugin,
} from '../types';

export const smaIndicator: IndicatorPlugin = {
  id: 'sma',
  name: 'Simple Moving Average',
  shortName: 'SMA',
  category: 'Trend',
  description: 'Arithmetic mean of recent bars over a lookback window.',
  pane: 'overlay',
  inputs: [
    { key: 'length', label: 'Length', type: 'number', defaultValue: 20, min: 1, max: 500, step: 1 },
    { key: 'source', label: 'Source', type: 'source', defaultValue: 'close' },
    { key: 'color', label: 'Color', type: 'color', defaultValue: '#38BDF8' },
  ],
  formatTitle(params) {
    const length = Math.round(readNumberParam(params, 'length', 20, 1, 500));
    return `SMA (${length})`;
  },
  calculate(candles, params) {
    const length = Math.round(readNumberParam(params, 'length', 20, 1, 500));
    const source = readSourceParam(params, 'source', 'close');
    const color = readColorParam(params, 'color', '#38BDF8');

    const values = extractSourceSeries(candles, source);
    const data: Array<{ time: number; value: number }> = [];

    let rollingSum = 0;
    for (let i = 0; i < values.length; i++) {
      rollingSum += values[i];
      if (i >= length) {
        rollingSum -= values[i - length];
      }
      if (i >= length - 1) {
        data.push({
          time: candles[i].time,
          value: rollingSum / length,
        });
      }
    }

    return {
      pane: 'overlay',
      plots: [
        {
          id: 'sma',
          title: `SMA ${length}`,
          type: 'line',
          color,
          lineWidth: 2,
          data,
        },
      ],
    };
  },
};

export default smaIndicator;
