import { getDefaultParams, type IndicatorPlugin } from './types';

const pluginModules = import.meta.glob<{ default?: IndicatorPlugin }>(
  './plugins/*.ts',
  { eager: true }
);

const plugins: IndicatorPlugin[] = [];
const pluginById = new Map<string, IndicatorPlugin>();

for (const mod of Object.values(pluginModules)) {
  const plugin = mod?.default;
  if (plugin && typeof plugin.id === 'string' && typeof plugin.calculate === 'function') {
    if (!pluginById.has(plugin.id)) {
      pluginById.set(plugin.id, plugin);
      plugins.push(plugin);
    }
  }
}

const ORDER_PRIORITY: Record<string, number> = {
  sma: 1,
  ema: 2,
  bollinger: 3,
  rsi: 4,
  macd: 5,
  atr: 6,
};

plugins.sort((a, b) => {
  const pa = ORDER_PRIORITY[a.id] ?? 99;
  const pb = ORDER_PRIORITY[b.id] ?? 99;
  if (pa !== pb) return pa - pb;
  return a.name.localeCompare(b.name);
});

export function listIndicators(): readonly IndicatorPlugin[] {
  return plugins;
}

export function getIndicatorPlugin(id: string): IndicatorPlugin | undefined {
  return pluginById.get(id);
}

export function createIndicatorDefaultParams(id: string) {
  const plugin = pluginById.get(id);
  return plugin ? getDefaultParams(plugin) : {};
}
