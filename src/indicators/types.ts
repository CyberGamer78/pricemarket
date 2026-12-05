import type { CandleBar } from '../types/chart';

export type IndicatorCategory = 'Trend' | 'Momentum' | 'Volatility';

export type PriceSource = 'close' | 'open' | 'high' | 'low' | 'hl2' | 'hlc3';

export type IndicatorParamValue = number | string | boolean;

export type IndicatorParams = Record<string, IndicatorParamValue>;

export type IndicatorInputField =
  | {
      key: string;
      label: string;
      type: 'number';
      defaultValue: number;
      min: number;
      max: number;
      step?: number;
    }
  | {
      key: string;
      label: string;
      type: 'source';
      defaultValue: PriceSource;
    }
  | {
      key: string;
      label: string;
      type: 'color';
      defaultValue: string;
    };

export interface IndicatorPlotPoint {
  time: number;
  value: number;
  color?: string;
}

export interface IndicatorPlotSeries {
  id: string;
  title: string;
  type: 'line' | 'histogram';
  color: string;
  lineWidth?: 1 | 2 | 3 | 4;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  data: IndicatorPlotPoint[];
}

export interface IndicatorReferenceLine {
  value: number;
  color: string;
  label?: string;
}

export interface IndicatorResult {
  pane: 'overlay' | 'separate';
  plots: IndicatorPlotSeries[];
  referenceLines?: IndicatorReferenceLine[];
}

export interface IndicatorPlugin {
  id: string;
  name: string;
  shortName: string;
  category: IndicatorCategory;
  description: string;
  pane: 'overlay' | 'separate';
  inputs: IndicatorInputField[];
  calculate: (candles: readonly CandleBar[], params: IndicatorParams) => IndicatorResult;
  formatTitle: (params: IndicatorParams) => string;
}

export interface ActiveIndicatorConfig {
  instanceId: string;
  indicatorId: string;
  visible: boolean;
  params: IndicatorParams;
}

export function extractSourceSeries(
  candles: readonly CandleBar[],
  source: PriceSource = 'close'
): number[] {
  const out = new Array<number>(candles.length);
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    switch (source) {
      case 'open':
        out[i] = c.open;
        break;
      case 'high':
        out[i] = c.high;
        break;
      case 'low':
        out[i] = c.low;
        break;
      case 'hl2':
        out[i] = (c.high + c.low) / 2;
        break;
      case 'hlc3':
        out[i] = (c.high + c.low + c.close) / 3;
        break;
      case 'close':
      default:
        out[i] = c.close;
        break;
    }
  }
  return out;
}

export function getDefaultParams(plugin: IndicatorPlugin): IndicatorParams {
  const params: IndicatorParams = {};
  for (const field of plugin.inputs) {
    params[field.key] = field.defaultValue;
  }
  return params;
}

export function readNumberParam(
  params: IndicatorParams,
  key: string,
  fallback: number,
  min: number,
  max: number
): number {
  const raw = params[key];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.max(min, Math.min(max, raw));
}

export function readSourceParam(
  params: IndicatorParams,
  key: string,
  fallback: PriceSource = 'close'
): PriceSource {
  const raw = params[key];
  if (
    raw === 'close' ||
    raw === 'open' ||
    raw === 'high' ||
    raw === 'low' ||
    raw === 'hl2' ||
    raw === 'hlc3'
  ) {
    return raw;
  }
  return fallback;
}

export function readColorParam(
  params: IndicatorParams,
  key: string,
  fallback: string
): string {
  const raw = params[key];
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(raw.trim())) {
    return raw.trim();
  }
  return fallback;
}
