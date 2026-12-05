import {
  readColorParam,
  readNumberParam,
  type IndicatorPlugin,
} from '../types';

export const atrIndicator: IndicatorPlugin = {
  id: 'atr',
  name: 'Average True Range',
  shortName: 'ATR',
  category: 'Volatility',
  description: 'Wilder-smoothed volatility measure across high-low ranges and gaps.',
  pane: 'separate',
  inputs: [
    { key: 'length', label: 'Length', type: 'number', defaultValue: 14, min: 1, max: 200, step: 1 },
    { key: 'color', label: 'Color', type: 'color', defaultValue: '#F43F5E' },
  ],
  formatTitle(params) {
    const length = Math.round(readNumberParam(params, 'length', 14, 1, 200));
    return `ATR (${length})`;
  },
  calculate(candles, params) {
    const length = Math.round(readNumberParam(params, 'length', 14, 1, 200));
    const color = readColorParam(params, 'color', '#F43F5E');

    const data: Array<{ time: number; value: number }> = [];
    if (candles.length < length) {
      return {
        pane: 'separate',
        plots: [{ id: 'atr', title: `ATR ${length}`, type: 'line', color, lineWidth: 2, data }],
      };
    }

    const tr = new Array<number>(candles.length);
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      if (i === 0) {
        tr[i] = c.high - c.low;
      } else {
        const prevClose = candles[i - 1].close;
        tr[i] = Math.max(
          c.high - c.low,
          Math.abs(c.high - prevClose),
          Math.abs(c.low - prevClose)
        );
      }
    }

    let sum = 0;
    for (let i = 0; i < length; i++) {
      sum += tr[i];
    }
    let atr = sum / length;
    data.push({ time: candles[length - 1].time, value: atr });

    for (let i = length; i < tr.length; i++) {
      atr = (atr * (length - 1) + tr[i]) / length;
      data.push({ time: candles[i].time, value: atr });
    }

    return {
      pane: 'separate',
      plots: [{ id: 'atr', title: `ATR ${length}`, type: 'line', color, lineWidth: 2, data }],
    };
  },
};

export default atrIndicator;
