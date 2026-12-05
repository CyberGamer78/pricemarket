import {
  Activity,
  Eye,
  EyeOff,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createIndicatorDefaultParams, getIndicatorPlugin, listIndicators } from '../indicators/registry';
import type {
  ActiveIndicatorConfig,
  IndicatorCategory,
  IndicatorInputField,
  IndicatorParams,
  IndicatorPlugin,
  PriceSource,
} from '../indicators/types';

interface IndicatorsModalProps {
  open: boolean;
  activeIndicators: ActiveIndicatorConfig[];
  initialEditingInstanceId?: string | null;
  onClose: () => void;
  onAddIndicator: (pluginId: string) => string | void;
  onUpdateIndicatorParams: (instanceId: string, params: IndicatorParams) => void;
  onToggleIndicatorVisibility: (instanceId: string) => void;
  onRemoveIndicator: (instanceId: string) => void;
}

const CATEGORIES: Array<'All' | IndicatorCategory> = ['All', 'Trend', 'Momentum', 'Volatility'];

const PRICE_SOURCES: Array<{ value: PriceSource; label: string }> = [
  { value: 'close', label: 'Close' },
  { value: 'open', label: 'Open' },
  { value: 'high', label: 'High' },
  { value: 'low', label: 'Low' },
  { value: 'hl2', label: 'HL/2' },
  { value: 'hlc3', label: 'HLC/3' },
];

const QUICK_COLORS = [
  '#38BDF8',
  '#F59E0B',
  '#A855F7',
  '#10B981',
  '#EF4444',
  '#06B6D4',
  '#F97316',
  '#E2E8F0',
];

function IndicatorParamControl({
  field,
  value,
  onChange,
}: {
  field: IndicatorInputField;
  value: number | string | boolean | undefined;
  onChange: (nextValue: number | string | boolean) => void;
}) {
  if (field.type === 'number') {
    const numVal = typeof value === 'number' ? value : field.defaultValue;
    return (
      <label className="flex items-center justify-between gap-3 text-xs">
        <span className="text-slate-600 dark:text-neutral-300">{field.label}</span>
        <input
          type="number"
          min={field.min}
          max={field.max}
          step={field.step ?? 1}
          value={numVal}
          onChange={(e) => {
            const parsed = Number(e.target.value);
            if (!Number.isFinite(parsed)) return;
            const clamped = Math.max(field.min, Math.min(field.max, parsed));
            onChange(clamped);
          }}
          className="w-24 h-8 px-2 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 font-mono-tabular text-right focus:outline-none focus:ring-2 focus:ring-sky-500"
        />
      </label>
    );
  }

  if (field.type === 'source') {
    const srcVal = typeof value === 'string' ? value : field.defaultValue;
    return (
      <label className="flex items-center justify-between gap-3 text-xs">
        <span className="text-slate-600 dark:text-neutral-300">{field.label}</span>
        <select
          value={srcVal}
          onChange={(e) => onChange(e.target.value)}
          className="w-28 h-8 px-2 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
        >
          {PRICE_SOURCES.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </label>
    );
  }

  const colorVal = typeof value === 'string' ? value : field.defaultValue;
  return (
    <div className="flex items-center justify-between gap-3 text-xs">
      <span className="text-slate-600 dark:text-neutral-300">{field.label}</span>
      <div className="flex items-center gap-1.5">
        {QUICK_COLORS.slice(0, 5).map((swatch) => (
          <button
            key={swatch}
            type="button"
            onClick={() => onChange(swatch)}
            aria-label={`Select color ${swatch}`}
            className={`w-5 h-5 rounded-full border transition-transform cursor-pointer ${
              colorVal.toLowerCase() === swatch.toLowerCase()
                ? 'border-slate-900 dark:border-white scale-110'
                : 'border-slate-300 dark:border-neutral-700'
            }`}
            style={{ backgroundColor: swatch }}
          />
        ))}
        <input
          type="color"
          value={colorVal}
          onChange={(e) => onChange(e.target.value)}
          aria-label={field.label}
          className="w-7 h-7 rounded border border-slate-200 dark:border-neutral-800 bg-transparent cursor-pointer"
        />
      </div>
    </div>
  );
}

export function IndicatorsModal({
  open,
  activeIndicators,
  initialEditingInstanceId = null,
  onClose,
  onAddIndicator,
  onUpdateIndicatorParams,
  onToggleIndicatorVisibility,
  onRemoveIndicator,
}: IndicatorsModalProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'All' | IndicatorCategory>('All');
  const [expandedInstanceId, setExpandedInstanceId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const allPlugins = useMemo(() => listIndicators(), []);

  useEffect(() => {
    if (!open) return;
    setExpandedInstanceId(initialEditingInstanceId);
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(id);
  }, [open, initialEditingInstanceId]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const filteredPlugins = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allPlugins.filter((plugin) => {
      if (category !== 'All' && plugin.category !== category) return false;
      if (!q) return true;
      return (
        plugin.name.toLowerCase().includes(q) ||
        plugin.shortName.toLowerCase().includes(q) ||
        plugin.category.toLowerCase().includes(q) ||
        plugin.description.toLowerCase().includes(q)
      );
    });
  }, [allPlugins, query, category]);

  const countByPluginId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of activeIndicators) {
      counts.set(item.indicatorId, (counts.get(item.indicatorId) ?? 0) + 1);
    }
    return counts;
  }, [activeIndicators]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-10 sm:pt-16 px-3 sm:px-4 bg-black/70 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Technical Indicators"
        className="w-full max-w-4xl max-h-[82dvh] flex flex-col rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-4 px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-neutral-800">
          <div className="flex items-center gap-2.5">
            <Activity className="w-4 h-4 text-sky-500 shrink-0" />
            <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-neutral-100">
              Indicators & Studies
            </h2>
            <span className="text-xs text-slate-500 dark:text-neutral-400 font-mono-tabular">
              · {activeIndicators.length}/12 active
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close indicators"
            className="w-9 h-9 inline-flex items-center justify-center rounded-md text-slate-500 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: 2-column desktop split (Library + Active Settings) */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-neutral-800 overflow-hidden">
          {/* Left: Indicator Search & Catalog */}
          <div className="md:col-span-6 flex flex-col min-h-0 overflow-hidden">
            <div className="shrink-0 p-3.5 sm:p-4 space-y-2.5 border-b border-slate-200 dark:border-neutral-800 bg-slate-50/70 dark:bg-[#000000]/60">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search indicators (SMA, EMA, RSI, MACD...)"
                  className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-xs sm:text-sm text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-[#000000] border border-slate-200 dark:border-neutral-800 overflow-x-auto">
                {CATEGORIES.map((cat) => {
                  const selected = cat === category;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        selected
                          ? 'bg-white dark:bg-[#171717] text-sky-600 dark:text-sky-400 shadow-xs'
                          : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-200'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 dark:divide-neutral-800/70">
              {filteredPlugins.length === 0 ? (
                <div className="py-12 px-4 text-center text-xs text-slate-500 dark:text-neutral-400">
                  No indicators match "{query}".
                </div>
              ) : (
                filteredPlugins.map((plugin: IndicatorPlugin) => {
                  const count = countByPluginId.get(plugin.id) ?? 0;
                  const limitReached = activeIndicators.length >= 12;
                  return (
                    <div
                      key={plugin.id}
                      className="px-4 py-3 flex items-start justify-between gap-3 hover:bg-slate-50 dark:hover:bg-neutral-800/40 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-slate-900 dark:text-neutral-100 truncate">
                            {plugin.name}
                          </span>
                          <span className="text-[11px] font-mono-tabular text-sky-600 dark:text-sky-400 shrink-0">
                            {plugin.shortName}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-neutral-400">
                          <span>{plugin.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>{plugin.pane === 'overlay' ? 'Price overlay' : 'Separate pane'}</span>
                          {count > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-emerald-600 dark:text-emerald-400 font-mono-tabular">
                                {count} added
                              </span>
                            </>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-slate-500 dark:text-neutral-400 leading-relaxed">
                          {plugin.description}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={limitReached}
                        onClick={() => {
                          const newId = onAddIndicator(plugin.id);
                          if (typeof newId === 'string') {
                            setExpandedInstanceId(newId);
                          }
                        }}
                        className="shrink-0 h-8 px-3 rounded-md bg-sky-500 hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed text-neutral-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Active Indicators & Editable Settings */}
          <div className="md:col-span-6 flex flex-col min-h-0 overflow-hidden bg-slate-50/40 dark:bg-[#000000]/40">
            <div className="shrink-0 px-4 py-3 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-neutral-200">
                Active on chart
              </span>
              <span className="text-[11px] text-slate-500 dark:text-neutral-400">
                Click gear icon to adjust inputs
              </span>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-200/80 dark:divide-neutral-800/80">
              {activeIndicators.length === 0 ? (
                <div className="py-12 px-5 text-center space-y-2">
                  <p className="text-xs font-medium text-slate-700 dark:text-neutral-300">
                    No active indicators yet
                  </p>
                  <p className="text-xs text-slate-500 dark:text-neutral-400 max-w-xs mx-auto">
                    Add SMA, EMA, RSI, MACD, Bollinger Bands, or ATR from the list to overlay studies or add sub-panes.
                  </p>
                </div>
              ) : (
                activeIndicators.map((inst) => {
                  const plugin = getIndicatorPlugin(inst.indicatorId);
                  if (!plugin) return null;
                  const isExpanded = expandedInstanceId === inst.instanceId;
                  const title = plugin.formatTitle(inst.params);
                  const swatch =
                    typeof inst.params.color === 'string'
                      ? inst.params.color
                      : typeof inst.params.macdColor === 'string'
                        ? inst.params.macdColor
                        : '#38BDF8';

                  return (
                    <div key={inst.instanceId} className="bg-white/60 dark:bg-[#0A0A0A]/80">
                      <div className="px-4 py-2.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: swatch }}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-neutral-100 truncate">
                              {title}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-neutral-400">
                              {plugin.pane === 'overlay' ? 'Overlay' : 'Sub-pane'}
                              {!inst.visible ? ' · Hidden' : ''}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => onToggleIndicatorVisibility(inst.instanceId)}
                            title={inst.visible ? 'Hide indicator' : 'Show indicator'}
                            aria-label={inst.visible ? 'Hide indicator' : 'Show indicator'}
                            className="w-8 h-8 inline-flex items-center justify-center rounded-md text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                          >
                            {inst.visible ? (
                              <Eye className="w-3.5 h-3.5" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedInstanceId((cur) =>
                                cur === inst.instanceId ? null : inst.instanceId
                              )
                            }
                            title="Edit settings"
                            aria-label="Edit indicator settings"
                            className={`w-8 h-8 inline-flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                              isExpanded
                                ? 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                                : 'text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-neutral-800'
                            }`}
                          >
                            <Settings2 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => onRemoveIndicator(inst.instanceId)}
                            title="Remove indicator"
                            aria-label="Remove indicator"
                            className="w-8 h-8 inline-flex items-center justify-center rounded-md text-slate-500 dark:text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="px-4 pb-3.5 pt-2 border-t border-slate-100 dark:border-neutral-800/80 space-y-2.5">
                          {plugin.inputs.map((field) => (
                            <IndicatorParamControl
                              key={field.key}
                              field={field}
                              value={inst.params[field.key]}
                              onChange={(nextVal) =>
                                onUpdateIndicatorParams(inst.instanceId, {
                                  ...inst.params,
                                  [field.key]: nextVal,
                                })
                              }
                            />
                          ))}

                          <div className="pt-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateIndicatorParams(
                                  inst.instanceId,
                                  createIndicatorDefaultParams(plugin.id)
                                )
                              }
                              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-200 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reset defaults</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
