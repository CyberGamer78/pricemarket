import {
  Bell,
  BellOff,
  CheckCircle2,
  Info,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { AlertCondition, AlertFrequency, PriceAlert } from '../types/chart';

interface AlertsPanelProps {
  open: boolean;
  currentSymbol: string;
  currentPrice: number | null;
  alerts: PriceAlert[];
  onClose: () => void;
  onCreateAlert: (payload: {
    symbol: string;
    condition: AlertCondition;
    targetPrice: number;
    frequency: AlertFrequency;
    note?: string;
    lastEvaluatedPrice?: number | null;
  }) => Promise<void>;
  onToggleAlert: (id: string, active: boolean) => Promise<void>;
  onRearmAlert: (id: string) => Promise<void>;
  onDeleteAlert: (id: string) => Promise<void>;
}

function conditionLabel(condition: AlertCondition): string {
  switch (condition) {
    case 'above':
      return 'Crossing Above';
    case 'below':
      return 'Crossing Below';
    case 'cross':
      return 'Crossing';
  }
}

function formatAlertPrice(price: number): string {
  if (!Number.isFinite(price)) return '—';
  if (Math.abs(price) >= 1000) {
    return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return price >= 1 ? price.toFixed(2) : price.toFixed(4);
}

function formatAlertTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export function AlertsPanel({
  open,
  currentSymbol,
  currentPrice,
  alerts,
  onClose,
  onCreateAlert,
  onToggleAlert,
  onRearmAlert,
  onDeleteAlert,
}: AlertsPanelProps) {
  const [condition, setCondition] = useState<AlertCondition>('above');
  const [targetPriceInput, setTargetPriceInput] = useState('');
  const [frequency, setFrequency] = useState<AlertFrequency>('once');
  const [note, setNote] = useState('');
  const [filterScope, setFilterScope] = useState<'symbol' | 'all'>('symbol');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    if (currentPrice !== null && Number.isFinite(currentPrice)) {
      const decimals = Math.abs(currentPrice) >= 1 ? 2 : 4;
      setTargetPriceInput(currentPrice.toFixed(decimals));
    } else {
      setTargetPriceInput('');
    }
  }, [open, currentSymbol, currentPrice]);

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

  const visibleAlerts = useMemo(() => {
    if (filterScope === 'all') return alerts;
    return alerts.filter((a) => a.symbol === currentSymbol);
  }, [alerts, filterScope, currentSymbol]);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const parsedPrice = Number(targetPriceInput);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setFormError('Enter a valid positive target price.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateAlert({
        symbol: currentSymbol,
        condition,
        targetPrice: parsedPrice,
        frequency,
        note: note.trim() || undefined,
        lastEvaluatedPrice: currentPrice,
      });
      setNote('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save alert.');
    } finally {
      setSubmitting(false);
    }
  }

  function applyOffset(pct: number) {
    if (currentPrice === null || !Number.isFinite(currentPrice)) return;
    const next = currentPrice * (1 + pct);
    const decimals = Math.abs(next) >= 1 ? 2 : 4;
    setTargetPriceInput(next.toFixed(decimals));
    setCondition(pct >= 0 ? 'above' : 'below');
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Price Alerts"
        className="w-full max-w-md h-full flex flex-col border-l border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3.5 border-b border-slate-200 dark:border-neutral-800">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-sky-500 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">
              Price Alerts
            </h2>
            <span className="text-xs text-slate-500 dark:text-neutral-400 font-mono-tabular">
              · {alerts.filter((a) => a.active).length} active
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close alerts panel"
            className="w-9 h-9 inline-flex items-center justify-center rounded-md text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clear UI disclosure: Alerts work only while the app is open */}
        <div className="shrink-0 px-4 py-3 border-b border-amber-500/25 bg-amber-500/10 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
          <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <span className="font-semibold">Alerts run only while ChartBazaa₹ is open.</span>{' '}
            Prices are checked in this browser session and during Replay. Alerts do not fire or send email/push notifications when the app is closed.
          </div>
        </div>

        {/* Create Alert Form */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="shrink-0 p-4 border-b border-slate-200 dark:border-neutral-800 space-y-3 bg-slate-50/50 dark:bg-[#000000]/50"
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-800 dark:text-neutral-200">
              New alert on <span className="font-mono-tabular text-sky-600 dark:text-sky-400">{currentSymbol}</span>
            </span>
            {currentPrice !== null && (
              <span className="text-slate-500 dark:text-neutral-400 font-mono-tabular">
                Last: {formatAlertPrice(currentPrice)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1 text-xs">
              <span className="text-slate-600 dark:text-neutral-400 block">Condition</span>
              <select
                value={condition}
                onChange={(e) => setCondition(e.target.value as AlertCondition)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="above">Crossing Above</option>
                <option value="below">Crossing Below</option>
                <option value="cross">Crossing</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="text-slate-600 dark:text-neutral-400 block">Target price</span>
              <input
                type="number"
                step="any"
                min="0.0001"
                required
                value={targetPriceInput}
                onChange={(e) => setTargetPriceInput(e.target.value)}
                placeholder="0.00"
                className="w-full h-9 px-2.5 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 font-mono-tabular focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>
          </div>

          {currentPrice !== null && (
            <div className="flex items-center gap-1.5 text-[11px]">
              <span className="text-slate-500 dark:text-neutral-400 mr-1">Quick set:</span>
              {[-0.02, -0.01, 0.01, 0.02].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => applyOffset(pct)}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-600 dark:text-neutral-300 hover:border-sky-500/60 font-mono-tabular transition-colors cursor-pointer"
                >
                  {pct > 0 ? '+' : ''}
                  {(pct * 100).toFixed(0)}%
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1 text-xs">
              <span className="text-slate-600 dark:text-neutral-400 block">Trigger</span>
              <select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as AlertFrequency)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="once">Only once</option>
                <option value="every">Every crossing</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="text-slate-600 dark:text-neutral-400 block">Note (optional)</span>
              <input
                type="text"
                maxLength={160}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Breakout level"
                className="w-full h-9 px-2.5 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>
          </div>

          {formError && (
            <p className="text-xs text-rose-600 dark:text-rose-400">{formError}</p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-9 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-neutral-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{submitting ? 'Saving alert...' : 'Create alert'}</span>
          </button>
        </form>

        {/* Filter bar */}
        <div className="shrink-0 px-4 py-2.5 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-[#000000] border border-slate-200 dark:border-neutral-800">
            <button
              type="button"
              onClick={() => setFilterScope('symbol')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                filterScope === 'symbol'
                  ? 'bg-white dark:bg-[#171717] text-sky-600 dark:text-sky-400 shadow-xs'
                  : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-200'
              }`}
            >
              {currentSymbol}
            </button>
            <button
              type="button"
              onClick={() => setFilterScope('all')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                filterScope === 'all'
                  ? 'bg-white dark:bg-[#171717] text-sky-600 dark:text-sky-400 shadow-xs'
                  : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-200'
              }`}
            >
              All symbols ({alerts.length})
            </button>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-neutral-400">
            Polls live while open
          </span>
        </div>

        {/* Alerts list */}
        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-200/80 dark:divide-neutral-800/80">
          {visibleAlerts.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-2">
              <BellOff className="w-6 h-6 text-slate-400 mx-auto" />
              <p className="text-xs font-medium text-slate-700 dark:text-neutral-300">
                No alerts for {filterScope === 'symbol' ? currentSymbol : 'your account'}
              </p>
              <p className="text-xs text-slate-500 dark:text-neutral-400">
                Set a target price above to get notified immediately while ChartBazaa₹ is open.
              </p>
            </div>
          ) : (
            visibleAlerts.map((alert) => {
              const wasTriggeredOnce = !alert.active && alert.triggeredAt && alert.frequency === 'once';
              return (
                <div key={alert.id} className="px-4 py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono-tabular font-semibold text-slate-900 dark:text-neutral-100">
                        {alert.symbol}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <span className="text-slate-600 dark:text-neutral-300">
                        {conditionLabel(alert.condition)}
                      </span>
                      <span className="font-mono-tabular font-semibold text-sky-600 dark:text-sky-400">
                        {formatAlertPrice(alert.targetPrice)}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-neutral-400">
                      {alert.active ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                          Active
                        </span>
                      ) : wasTriggeredOnce ? (
                        <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 font-medium">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Triggered</span>
                        </span>
                      ) : (
                        <span>Paused</span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>{alert.frequency === 'once' ? 'Once' : 'Every time'}</span>
                      {alert.triggeredAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular">
                            Last fired {formatAlertTime(alert.triggeredAt)}
                          </span>
                        </>
                      )}
                    </div>

                    {alert.note && (
                      <p className="mt-1 text-xs text-slate-600 dark:text-neutral-300 break-words">
                        {alert.note}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {wasTriggeredOnce ? (
                      <button
                        type="button"
                        onClick={() => void onRearmAlert(alert.id)}
                        title="Re-enable alert"
                        aria-label="Re-enable alert"
                        className="w-8 h-8 inline-flex items-center justify-center rounded-md text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void onToggleAlert(alert.id, !alert.active)}
                        title={alert.active ? 'Pause alert' : 'Resume alert'}
                        aria-label={alert.active ? 'Pause alert' : 'Resume alert'}
                        className="w-8 h-8 inline-flex items-center justify-center rounded-md text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                      >
                        {alert.active ? (
                          <Pause className="w-3.5 h-3.5" />
                        ) : (
                          <Play className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void onDeleteAlert(alert.id)}
                      title="Delete alert"
                      aria-label="Delete alert"
                      className="w-8 h-8 inline-flex items-center justify-center rounded-md text-slate-500 dark:text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
