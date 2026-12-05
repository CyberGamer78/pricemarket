import {
  extractSourceSeries,
  readColorParam,
  readNumberParam,
  readSourceParam,
  type IndicatorPlugin,
} from '../types';

export const bollingerIndicator: IndicatorPlugin = {
  id: 'bollinger',
  name: 'Bollinger Bands',
  shortName: 'BB',
  category: 'Volatility',
  description: 'SMA basis with upper and lower standard deviation bands.',
  pane: 'overlay',
  inputs: [
    { key: 'length', label: 'Length', type: 'number', defaultValue: 20, min: 2, max: 200, step: 1 },
    { key: 'mult', label: 'StdDev Multiplier', type: 'number', defaultValue: 2, min: 0.5, max: 5, step: 0.1 },
    { key: 'source', label: 'Source', type: 'source', defaultValue: 'close' },
    { key: 'color', label: 'Color', type: 'color', defaultValue: '#06B6D4' },
  ],
  formatTitle(params) {
    const length = Math.round(readNumberParam(params, 'length', 20, 2, 200));
    const mult = readNumberParam(params, 'mult', 2, 0.5, 5);
    return `BB (${length}, ${mult})`;
  },
  calculate(candles, params) {
    const length = Math.round(readNumberParam(params, 'length', 20, 2, 200));
    const mult = readNumberParam(params, 'mult', 2, 0.5, 5);
    const source = readSourceParam(params, 'source', 'close');
    const color = readColorParam(params, 'color', '#06B6D4');

    const values = extractSourceSeries(candles, source);
    const basisData: Array<{ time: number; value: number }> = [];
    const upperData: Array<{ time: number; value: number }> = [];
    const lowerData: Array<{ time: number; value: number }> = [];

    for (let i = length - 1; i < values.length; i++) {
      let sum = 0;
      for (let j = i - length + 1; j <= i; j++) {
        sum += values[j];
      }
      const mean = sum / length;
      let variance = 0;
      for (let j = i - length + 1; j <= i; j++) {
        const diff = values[j] - mean;
        variance += diff * diff;
      }
      const stdDev = Math.sqrt(variance / length);
      const time = candles[i].time;
      basisData.push({ time, value: mean });
      upperData.push({ time, value: mean + mult * stdDev });
      lowerData.push({ time, value: mean - mult * stdDev });
    }

    return {
      pane: 'overlay',
      plots: [
        { id: 'upper', title: 'Upper', type: 'line', color, lineWidth: 1, data: upperData },
        { id: 'basis', title: 'Basis', type: 'line', color, lineWidth: 1, lineStyle: 'dashed', data: basisData },
        { id: 'lower', title: 'Lower', type: 'line', color, lineWidth: 1, data: lowerData },
      ],
    };
  },
};

export default bollingerIndicator;
