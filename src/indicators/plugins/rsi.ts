import {
  extractSourceSeries,
  readColorParam,
  readNumberParam,
  readSourceParam,
  type IndicatorPlugin,
} from '../types';

export const rsiIndicator: IndicatorPlugin = {
  id: 'rsi',
  name: 'Relative Strength Index',
  shortName: 'RSI',
  category: 'Momentum',
  description: 'Wilder-smoothed momentum oscillator measuring speed and change of price moves.',
  pane: 'separate',
  inputs: [
    { key: 'length', label: 'Length', type: 'number', defaultValue: 14, min: 2, max: 200, step: 1 },
    { key: 'source', label: 'Source', type: 'source', defaultValue: 'close' },
    { key: 'overbought', label: 'Overbought', type: 'number', defaultValue: 70, min: 50, max: 95, step: 1 },
    { key: 'oversold', label: 'Oversold', type: 'number', defaultValue: 30, min: 5, max: 50, step: 1 },
    { key: 'color', label: 'Color', type: 'color', defaultValue: '#A855F7' },
  ],
  formatTitle(params) {
    const length = Math.round(readNumberParam(params, 'length', 14, 2, 200));
    return `RSI (${length})`;
  },
  calculate(candles, params) {
    const length = Math.round(readNumberParam(params, 'length', 14, 2, 200));
    const source = readSourceParam(params, 'source', 'close');
    const overbought = readNumberParam(params, 'overbought', 70, 50, 95);
    const oversold = readNumberParam(params, 'oversold', 30, 5, 50);
    const color = readColorParam(params, 'color', '#A855F7');

    const values = extractSourceSeries(candles, source);
    const data: Array<{ time: number; value: number }> = [];

    if (values.length <= length) {
      return {
        pane: 'separate',
        plots: [{ id: 'rsi', title: `RSI ${length}`, type: 'line', color, lineWidth: 2, data }],
        referenceLines: [
          { value: overbought, color: 'rgba(239, 68, 68, 0.55)', label: `${overbought}` },
          { value: oversold, color: 'rgba(16, 185, 129, 0.55)', label: `${oversold}` },
        ],
      };
    }

    let gainSum = 0;
    let lossSum = 0;
    for (let i = 1; i <= length; i++) {
      const change = values[i] - values[i - 1];
      if (change >= 0) gainSum += change;
      else lossSum -= change;
    }

    let avgGain = gainSum / length;
    let avgLoss = lossSum / length;

    const toRsi = (g: number, l: number): number => {
      if (l === 0 && g === 0) return 50;
      if (l === 0) return 100;
      const rs = g / l;
      return 100 - 100 / (1 + rs);
    };

    data.push({ time: candles[length].time, value: toRsi(avgGain, avgLoss) });

    for (let i = length + 1; i < values.length; i++) {
      const change = values[i] - values[i - 1];
      const gain = change > 0 ? change : 0;
      const loss = change < 0 ? -change : 0;
      avgGain = (avgGain * (length - 1) + gain) / length;
      avgLoss = (avgLoss * (length - 1) + loss) / length;
      data.push({ time: candles[i].time, value: toRsi(avgGain, avgLoss) });
    }

    return {
      pane: 'separate',
      plots: [
        {
          id: 'rsi',
          title: `RSI ${length}`,
          type: 'line',
          color,
          lineWidth: 2,
          data,
        },
      ],
      referenceLines: [
        { value: overbought, color: 'rgba(239, 68, 68, 0.55)', label: `${overbought}` },
        { value: oversold, color: 'rgba(16, 185, 129, 0.55)', label: `${oversold}` },
      ],
    };
  },
};

export default rsiIndicator;
