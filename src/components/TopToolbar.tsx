import {
  Activity,
  Bell,
  Briefcase,
  LogOut,
  Moon,
  Redo2,
  RefreshCw,
  Rewind,
  Search,
  Sun,
  Undo2,
} from 'lucide-react';
import { getCurrencySymbol } from '../lib/currency';
import { TIMEFRAMES, type InstrumentMeta, type PaperCurrency, type Timeframe } from '../types/chart';
import { BrandLogo } from './BrandLogo';

interface TopToolbarProps {
  symbol: string;
  interval: Timeframe;
  userEmail: string | null;
  meta: InstrumentMeta | null;
  lastUpdated: string | null;
  source: 'live' | 'cache' | 'cache-stale' | null;
  storageMode: 'mongodb' | 'memory' | null;
  loading: boolean;
  theme: 'dark' | 'light';
  canUndo: boolean;
  canRedo: boolean;
  activeIndicatorCount: number;
  activeAlertCount: number;
  replayActive: boolean;
  paperCurrency: PaperCurrency;
  paperPositionCount: number;
  onOpenIndicators: () => void;
  onOpenAlerts: () => void;
  onToggleReplay: () => void;
  onOpenPaper: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenSearch: () => void;
  onChangeInterval: (tf: Timeframe) => void;
  onRefresh: () => void;
  onToggleTheme: () => void;
  onLogout: () => void;
}

function formatLastUpdated(iso: string | null): string {
  if (!iso) return 'Not loaded';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d);
}

function formatPrice(val: number | null | undefined): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  if (Math.abs(val) >= 1000) {
    return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return val >= 1 ? val.toFixed(2) : val.toFixed(4);
}

export function TopToolbar({
  symbol,
  interval,
  userEmail,
  meta,
  lastUpdated,
  source,
  storageMode,
  loading,
  theme,
  canUndo,
  canRedo,
  activeIndicatorCount,
  activeAlertCount,
  replayActive,
  paperCurrency,
  paperPositionCount,
  onOpenIndicators,
  onOpenAlerts,
  onToggleReplay,
  onOpenPaper,
  onUndo,
  onRedo,
  onOpenSearch,
  onChangeInterval,
  onRefresh,
  onToggleTheme,
  onLogout,
}: TopToolbarProps) {
  const price = meta?.regularMarketPrice ?? null;
  const prevClose = meta?.previousClose ?? null;
  const diff = price !== null && prevClose !== null ? price - prevClose : null;
  const pct =
    diff !== null && prevClose !== null && prevClose !== 0 ? (diff / prevClose) * 100 : null;
  const isPositive = diff === null || diff >= 0;

  const sourceLabel =
    source === 'live'
      ? 'Live'
      : source === 'cache'
        ? 'Cached'
        : source === 'cache-stale'
          ? 'Stale cache'
          : '';

  const storageLabel =
    storageMode === 'mongodb' ? 'MongoDB' : storageMode === 'memory' ? 'Memory cache' : '';

  return (
    <header className="relative z-40 shrink-0 border-b border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-[#000000]">
      <div className="px-2.5 sm:px-4 h-11 sm:h-12 flex items-center justify-between gap-2 sm:gap-3">
        {/* Left: Brand, Symbol, Timeframes, Chart Actions */}
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <div className="sm:hidden shrink-0">
            <BrandLogo size="sm" showWordmark={false} />
          </div>
          <div className="hidden sm:block shrink-0">
            <BrandLogo size="sm" showWordmark={true} />
          </div>

          <div className="h-4 w-px bg-slate-200 dark:bg-neutral-800 shrink-0" aria-hidden="true" />

          {/* Symbol search */}
          <button
            type="button"
            onClick={onOpenSearch}
            className="min-h-8 sm:min-h-9 px-2.5 py-1 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] hover:border-slate-300 dark:hover:border-neutral-700 flex items-center gap-2 text-left transition-colors cursor-pointer min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="font-mono-tabular text-xs font-semibold text-slate-900 dark:text-neutral-100 whitespace-nowrap shrink-0">
              {symbol}
            </span>
            {meta?.name && (
              <span className="hidden 2xl:inline text-xs text-slate-500 dark:text-neutral-400 truncate max-w-36">
                {meta.name}
              </span>
            )}
            <span className="hidden sm:inline text-[10px] font-mono-tabular text-slate-400 dark:text-neutral-500 shrink-0">
              /
            </span>
          </button>

          {/* Desktop Timeframe selector */}
          <div className="hidden md:flex items-center gap-0.5 p-0.5 rounded-md bg-slate-200/70 dark:bg-[#0A0A0A] border border-slate-200 dark:border-neutral-800 shrink-0">
            {TIMEFRAMES.map((tf) => {
              const active = tf.value === interval;
              return (
                <button
                  key={tf.value}
                  type="button"
                  onClick={() => onChangeInterval(tf.value)}
                  className={`px-2 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                    active
                      ? 'bg-white dark:bg-[#171717] text-sky-600 dark:text-sky-400 shadow-xs'
                      : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-200'
                  }`}
                >
                  {tf.label}
                </button>
              );
            })}
          </div>

          {/* Desktop Chart Actions: Indicators, Alert, Replay, Undo, Redo */}
          <div className="hidden lg:flex items-center gap-1.5 shrink-0">
            <div className="h-4 w-px bg-slate-200 dark:bg-neutral-800 mx-0.5 shrink-0" aria-hidden="true" />
            <button
              type="button"
              onClick={onOpenIndicators}
              title="Indicators & Studies"
              className={`h-9 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                activeIndicatorCount > 0
                  ? 'border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400'
                  : 'border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-700 dark:text-neutral-200 hover:border-slate-300 dark:hover:border-neutral-700'
              }`}
            >
              <Activity className="w-3.5 h-3.5 shrink-0" />
              <span>Indicators</span>
              {activeIndicatorCount > 0 && (
                <span className="font-mono-tabular text-[11px] opacity-80">
                  {activeIndicatorCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenAlerts}
              title="Price Alerts (active while app is open)"
              className={`h-9 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                activeAlertCount > 0
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                  : 'border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-700 dark:text-neutral-200 hover:border-slate-300 dark:hover:border-neutral-700'
              }`}
            >
              <Bell className="w-3.5 h-3.5 shrink-0" />
              <span>Alert</span>
              {activeAlertCount > 0 && (
                <span className="font-mono-tabular text-[11px] opacity-80">
                  {activeAlertCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleReplay}
              title="Bar Replay"
              className={`h-9 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                replayActive
                  ? 'border-sky-500 bg-sky-500 text-slate-950 font-semibold'
                  : 'border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-700 dark:text-neutral-200 hover:border-slate-300 dark:hover:border-neutral-700'
              }`}
            >
              <Rewind className="w-3.5 h-3.5 shrink-0" />
              <span>Replay</span>
            </button>

            <button
              type="button"
              onClick={onOpenPaper}
              title={`Paper Trading (${paperCurrency})`}
              className={`h-9 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                paperPositionCount > 0
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-700 dark:text-neutral-200 hover:border-slate-300 dark:hover:border-neutral-700'
              }`}
            >
              <Briefcase className="w-3.5 h-3.5 shrink-0" />
              <span>Paper {getCurrencySymbol(paperCurrency)}</span>
              {paperPositionCount > 0 && (
                <span className="font-mono-tabular text-[11px] opacity-80">
                  {paperPositionCount}
                </span>
              )}
            </button>

            <div className="h-4 w-px bg-slate-200 dark:bg-neutral-800 mx-0.5 shrink-0" aria-hidden="true" />
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
              className="w-9 h-9 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-600 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <Undo2 className="w-3.5 h-3.5 shrink-0" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo (Ctrl+Y)"
              aria-label="Redo"
              className="w-9 h-9 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-600 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <Redo2 className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>

        {/* Right: Price readout, Last updated, Utility buttons */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {price !== null && (
            <div className="hidden sm:flex items-baseline gap-1.5 font-mono-tabular text-xs whitespace-nowrap">
              <span className="font-semibold text-slate-900 dark:text-neutral-100">
                {formatPrice(price)}
              </span>
              {diff !== null && pct !== null && (
                <span
                  className={
                    isPositive
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }
                >
                  ({pct >= 0 ? '+' : ''}
                  {pct.toFixed(2)}%)
                </span>
              )}
            </div>
          )}

          {lastUpdated && (
            <div className="hidden 2xl:flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-neutral-400 whitespace-nowrap">
              <span>Updated</span>
              <span className="font-mono-tabular">{formatLastUpdated(lastUpdated)}</span>
              {sourceLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{sourceLabel}</span>
                </>
              )}
              {storageLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{storageLabel}</span>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            title="Refresh candles from Yahoo Finance"
            aria-label="Refresh candles"
            className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-600 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-50 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-600 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={onLogout}
            title={userEmail ? `Sign out (${userEmail})` : 'Sign out'}
            aria-label="Sign out"
            className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-600 dark:text-neutral-300 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Tablet / Mobile secondary scrollable row for timeframes & disabled actions */}
      <div className="lg:hidden px-2.5 sm:px-4 pb-1.5 flex items-center gap-2 overflow-x-auto no-scrollbar">
        <div className="md:hidden flex items-center gap-1 shrink-0">
          {TIMEFRAMES.map((tf) => {
            const active = tf.value === interval;
            return (
              <button
                key={tf.value}
                type="button"
                onClick={() => onChangeInterval(tf.value)}
                className={`h-8 px-2.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-sky-500 text-slate-950 font-semibold'
                    : 'bg-white dark:bg-[#0A0A0A] text-slate-600 dark:text-neutral-400 border border-slate-200 dark:border-neutral-800'
                }`}
              >
                {tf.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenIndicators}
            className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeIndicatorCount > 0
                ? 'border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400'
                : 'border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-700 dark:text-neutral-200'
            }`}
          >
            <Activity className="w-3.5 h-3.5 shrink-0" />
            <span>Indicators</span>
            {activeIndicatorCount > 0 && (
              <span className="font-mono-tabular text-[11px]">{activeIndicatorCount}</span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenAlerts}
            className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeAlertCount > 0
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-700 dark:text-neutral-200'
            }`}
          >
            <Bell className="w-3.5 h-3.5 shrink-0" />
            <span>Alert</span>
            {activeAlertCount > 0 && (
              <span className="font-mono-tabular text-[11px]">{activeAlertCount}</span>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleReplay}
            className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              replayActive
                ? 'border-sky-500 bg-sky-500 text-slate-950 font-semibold'
                : 'border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-700 dark:text-neutral-200'
            }`}
          >
            <Rewind className="w-3.5 h-3.5 shrink-0" />
            <span>Replay</span>
          </button>

          <button
            type="button"
            onClick={onOpenPaper}
            className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              paperPositionCount > 0
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-700 dark:text-neutral-200'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5 shrink-0" />
            <span>Paper {getCurrencySymbol(paperCurrency)}</span>
            {paperPositionCount > 0 && (
              <span className="font-mono-tabular text-[11px]">{paperPositionCount}</span>
            )}
          </button>

          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-600 dark:text-neutral-300 disabled:opacity-40 cursor-pointer shrink-0"
          >
            <Undo2 className="w-3.5 h-3.5 shrink-0" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
            className="w-8 h-8 inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] text-slate-600 dark:text-neutral-300 disabled:opacity-40 cursor-pointer shrink-0"
          >
            <Redo2 className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      </div>
    </header>
  );
}
