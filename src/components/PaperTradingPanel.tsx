import {
  ArrowDownRight,
  ArrowUpRight,
  Briefcase,
  Info,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { formatOrderPrice, formatPaperMoney, getCurrencySymbol } from '../lib/currency';
import type {
  PaperAccountState,
  PaperCurrency,
  PaperOrderSide,
  PaperOrderType,
  PaperPosition,
} from '../types/chart';

interface PaperTradingPanelProps {
  open: boolean;
  loading: boolean;
  currency: PaperCurrency;
  account: PaperAccountState | null;
  currentSymbol: string;
  currentPrice: number | null;
  symbolQuoteCurrency?: string;
  priceBook: Record<string, number>;
  onClose: () => void;
  onSelectSymbol: (symbol: string) => void;
  onChangeCurrency: (currency: PaperCurrency) => void;
  onPlaceOrder: (payload: {
    side: PaperOrderSide;
    orderType: PaperOrderType;
    quantity: number;
    limitPrice?: number | null;
    stopLoss?: number | null;
    takeProfit?: number | null;
  }) => Promise<void>;
  onClosePosition: (symbol: string, executionPrice: number) => Promise<void>;
  onUpdateProtection: (
    symbol: string,
    stopLoss: number | null,
    takeProfit: number | null
  ) => Promise<void>;
  onCancelOrder: (orderId: string) => Promise<void>;
  onResetAccount: (initialBalance?: number) => Promise<void>;
}

type LedgerTab = 'positions' | 'orders' | 'history';

const RESET_PRESETS: Record<PaperCurrency, Array<{ label: string; value: number }>> = {
  INR: [
    { label: '₹1L', value: 100_000 },
    { label: '₹5L', value: 500_000 },
    { label: '₹10L', value: 1_000_000 },
    { label: '₹50L', value: 5_000_000 },
  ],
  USD: [
    { label: '$10K', value: 10_000 },
    { label: '$50K', value: 50_000 },
    { label: '$100K', value: 100_000 },
    { label: '$500K', value: 500_000 },
  ],
};

function formatOrderTime(iso: string): string {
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

export function computePositionValuation(
  pos: PaperPosition,
  markPrice: number | null
): {
  lockedCapital: number;
  unrealizedPnl: number;
  equityContribution: number;
} {
  const lockedCapital = pos.quantity * pos.avgPrice;
  if (markPrice === null || !Number.isFinite(markPrice)) {
    return {
      lockedCapital,
      unrealizedPnl: 0,
      equityContribution: lockedCapital,
    };
  }
  const pnlPerUnit = pos.side === 'long' ? markPrice - pos.avgPrice : pos.avgPrice - markPrice;
  const unrealizedPnl = pnlPerUnit * pos.quantity;
  return {
    lockedCapital,
    unrealizedPnl,
    equityContribution: lockedCapital + unrealizedPnl,
  };
}

export function PaperTradingPanel({
  open,
  loading,
  currency,
  account,
  currentSymbol,
  currentPrice,
  symbolQuoteCurrency,
  priceBook,
  onClose,
  onSelectSymbol,
  onChangeCurrency,
  onPlaceOrder,
  onClosePosition,
  onUpdateProtection,
  onCancelOrder,
  onResetAccount,
}: PaperTradingPanelProps) {
  const [side, setSide] = useState<PaperOrderSide>('buy');
  const [orderType, setOrderType] = useState<PaperOrderType>('market');
  const [qtyInput, setQtyInput] = useState('1');
  const [limitPriceInput, setLimitPriceInput] = useState('');
  const [stopLossInput, setStopLossInput] = useState('');
  const [takeProfitInput, setTakeProfitInput] = useState('');
  const [activeTab, setActiveTab] = useState<LedgerTab>('positions');

  const [submitting, setSubmitting] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [resetOpen, setResetOpen] = useState(false);
  const [resetBalance, setResetBalance] = useState<number>(
    RESET_PRESETS[currency][2].value
  );

  const [editingSymbol, setEditingSymbol] = useState<string | null>(null);
  const [editSlInput, setEditSlInput] = useState('');
  const [editTpInput, setEditTpInput] = useState('');

  useEffect(() => {
    setResetBalance(RESET_PRESETS[currency][2].value);
  }, [currency]);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    if (currentPrice !== null && Number.isFinite(currentPrice)) {
      const decimals = Math.abs(currentPrice) >= 1 ? 2 : 4;
      setLimitPriceInput(currentPrice.toFixed(decimals));
    } else {
      setLimitPriceInput('');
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

  const positions = account?.positions ?? [];
  const orders = account?.orders ?? [];
  const openOrders = useMemo(() => orders.filter((o) => o.status === 'open'), [orders]);
  const historyOrders = useMemo(() => orders.filter((o) => o.status !== 'open'), [orders]);

  const portfolioMetrics = useMemo(() => {
    if (!account) {
      return {
        cash: 0,
        equity: 0,
        unrealizedPnl: 0,
        realizedPnl: 0,
      };
    }
    let positionsEquity = 0;
    let unrealizedPnl = 0;
    for (const pos of account.positions) {
      const mark =
        priceBook[pos.symbol] ?? (pos.symbol === currentSymbol ? currentPrice : null);
      const val = computePositionValuation(pos, mark);
      positionsEquity += val.equityContribution;
      unrealizedPnl += val.unrealizedPnl;
    }
    return {
      cash: account.cashBalance,
      equity: account.cashBalance + positionsEquity,
      unrealizedPnl,
      realizedPnl: account.realizedPnl,
    };
  }, [account, priceBook, currentSymbol, currentPrice]);

  if (!open) return null;

  const parsedQty = Number(qtyInput);
  const effectiveUnitPrice =
    orderType === 'limit' ? Number(limitPriceInput) : currentPrice ?? NaN;
  const estOrderTotal =
    Number.isFinite(parsedQty) &&
    parsedQty > 0 &&
    Number.isFinite(effectiveUnitPrice) &&
    effectiveUnitPrice > 0
      ? parsedQty * effectiveUnitPrice
      : null;

  function applyPercentAllocation(pct: number) {
    if (!account || !Number.isFinite(effectiveUnitPrice) || effectiveUnitPrice <= 0) return;
    const budget = account.cashBalance * pct;
    const rawQty = budget / effectiveUnitPrice;
    const rounded = rawQty >= 1 ? Math.floor(rawQty) : Number(rawQty.toFixed(4));
    setQtyInput(String(Math.max(rounded, 0)));
  }

  async function handleSubmitOrder(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setFormError('Enter a valid quantity greater than 0.');
      return;
    }

    if (orderType === 'market' && (currentPrice === null || !Number.isFinite(currentPrice))) {
      setFormError('Wait for candle prices to load before placing a market order.');
      return;
    }

    let parsedLimit: number | null = null;
    if (orderType === 'limit') {
      const lim = Number(limitPriceInput);
      if (!Number.isFinite(lim) || lim <= 0) {
        setFormError('Enter a valid positive limit price.');
        return;
      }
      parsedLimit = lim;
    }

    let parsedSl: number | null = null;
    if (stopLossInput.trim()) {
      const sl = Number(stopLossInput);
      if (!Number.isFinite(sl) || sl <= 0) {
        setFormError('Stop loss must be a positive number.');
        return;
      }
      parsedSl = sl;
    }

    let parsedTp: number | null = null;
    if (takeProfitInput.trim()) {
      const tp = Number(takeProfitInput);
      if (!Number.isFinite(tp) || tp <= 0) {
        setFormError('Take profit must be a positive number.');
        return;
      }
      parsedTp = tp;
    }

    setSubmitting(true);
    try {
      await onPlaceOrder({
        side,
        orderType,
        quantity: parsedQty,
        limitPrice: parsedLimit,
        stopLoss: parsedSl,
        takeProfit: parsedTp,
      });
      setStopLossInput('');
      setTakeProfitInput('');
      if (orderType === 'limit') {
        setActiveTab('orders');
      } else {
        setActiveTab('positions');
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to submit paper order.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmReset() {
    setFormError(null);
    setBusyActionId('reset');
    try {
      await onResetAccount(resetBalance);
      setResetOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to reset paper account.');
    } finally {
      setBusyActionId(null);
    }
  }

  async function handleSaveProtection(symbol: string) {
    setFormError(null);
    const sl = editSlInput.trim() ? Number(editSlInput) : null;
    const tp = editTpInput.trim() ? Number(editTpInput) : null;
    if ((sl !== null && (!Number.isFinite(sl) || sl <= 0)) || (tp !== null && (!Number.isFinite(tp) || tp <= 0))) {
      setFormError('Stop loss and take profit must be positive prices.');
      return;
    }
    setBusyActionId(`prot:${symbol}`);
    try {
      await onUpdateProtection(symbol, sl, tp);
      setEditingSymbol(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to update SL/TP.');
    } finally {
      setBusyActionId(null);
    }
  }

  const quoteDiffers =
    symbolQuoteCurrency &&
    symbolQuoteCurrency.toUpperCase() !== currency;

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
        aria-label="Paper Trading"
        className="w-full max-w-lg h-full flex flex-col border-l border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-neutral-800">
          <div className="flex items-center gap-2 min-w-0">
            <Briefcase className="w-4 h-4 text-sky-500 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-neutral-100 whitespace-nowrap">
              Paper Trading
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Currency selector: ₹ default, $ option */}
            <div
              role="group"
              aria-label="Paper trading currency"
              className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-[#000000] border border-slate-200 dark:border-neutral-800"
            >
              {(['INR', 'USD'] as const).map((curr) => {
                const active = currency === curr;
                return (
                  <button
                    key={curr}
                    type="button"
                    onClick={() => onChangeCurrency(curr)}
                    className={`h-7 px-2.5 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-[#171717] text-sky-600 dark:text-sky-400 shadow-xs'
                        : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-200'
                    }`}
                  >
                    {getCurrencySymbol(curr)} {curr}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setResetOpen((prev) => !prev)}
              title="Reset paper wallet"
              aria-label="Reset paper wallet"
              className={`w-9 h-9 inline-flex items-center justify-center rounded-md transition-colors cursor-pointer ${
                resetOpen
                  ? 'bg-slate-200 dark:bg-neutral-800 text-slate-900 dark:text-white'
                  : 'text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-neutral-800'
              }`}
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close paper trading panel"
              className="w-9 h-9 inline-flex items-center justify-center rounded-md text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Simulation disclosure */}
        <div className="shrink-0 px-4 py-2 border-b border-slate-200 dark:border-neutral-800 bg-slate-50/70 dark:bg-[#000000]/60 flex items-center gap-2 text-[11px] text-slate-600 dark:text-neutral-400">
          <Info className="w-3.5 h-3.5 text-sky-500 shrink-0" />
          <span>
            Virtual simulator using live chart prices. Limit orders and SL/TP execute while the app is open or during Replay.
          </span>
        </div>

        {/* Optional Reset Panel */}
        {resetOpen && (
          <div className="shrink-0 px-4 py-3 border-b border-slate-200 dark:border-neutral-800 bg-amber-500/5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-900 dark:text-neutral-100">
                Reset {currency} ({getCurrencySymbol(currency)}) paper wallet
              </span>
              <span className="text-[11px] text-slate-500 dark:text-neutral-400">
                Clears positions &amp; orders
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {RESET_PRESETS[currency].map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => setResetBalance(preset.value)}
                  className={`h-8 px-2.5 text-xs font-mono-tabular rounded border transition-colors cursor-pointer ${
                    resetBalance === preset.value
                      ? 'border-sky-500 bg-sky-500/15 text-sky-600 dark:text-sky-400 font-semibold'
                      : 'border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-700 dark:text-neutral-300'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetOpen(false)}
                className="h-8 px-3 text-xs rounded border border-slate-200 dark:border-neutral-800 text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyActionId === 'reset'}
                onClick={() => void handleConfirmReset()}
                className="h-8 px-3 text-xs font-semibold rounded bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50 cursor-pointer"
              >
                {busyActionId === 'reset'
                  ? 'Resetting...'
                  : `Reset to ${formatPaperMoney(resetBalance, currency, { compactDecimals: true })}`}
              </button>
            </div>
          </div>
        )}

        {/* Portfolio Summary Strip */}
        <div className="shrink-0 grid grid-cols-2 sm:grid-cols-4 border-b border-slate-200 dark:border-neutral-800 divide-x divide-y sm:divide-y-0 divide-slate-200 dark:divide-neutral-800">
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] text-slate-500 dark:text-neutral-400">Equity</div>
            <div className="text-xs font-semibold font-mono-tabular text-slate-900 dark:text-neutral-100 mt-0.5 truncate">
              {loading && !account ? '—' : formatPaperMoney(portfolioMetrics.equity, currency)}
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] text-slate-500 dark:text-neutral-400">Cash</div>
            <div className="text-xs font-semibold font-mono-tabular text-slate-900 dark:text-neutral-100 mt-0.5 truncate">
              {loading && !account ? '—' : formatPaperMoney(portfolioMetrics.cash, currency)}
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] text-slate-500 dark:text-neutral-400">Unrealized P&amp;L</div>
            <div
              className={`text-xs font-semibold font-mono-tabular mt-0.5 truncate ${
                portfolioMetrics.unrealizedPnl > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : portfolioMetrics.unrealizedPnl < 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-700 dark:text-neutral-300'
              }`}
            >
              {loading && !account
                ? '—'
                : formatPaperMoney(portfolioMetrics.unrealizedPnl, currency, { signed: true })}
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] text-slate-500 dark:text-neutral-400">Realized P&amp;L</div>
            <div
              className={`text-xs font-semibold font-mono-tabular mt-0.5 truncate ${
                portfolioMetrics.realizedPnl > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : portfolioMetrics.realizedPnl < 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-700 dark:text-neutral-300'
              }`}
            >
              {loading && !account
                ? '—'
                : formatPaperMoney(portfolioMetrics.realizedPnl, currency, { signed: true })}
            </div>
          </div>
        </div>

        {/* Order Ticket */}
        <form
          onSubmit={(e) => void handleSubmitOrder(e)}
          className="shrink-0 p-4 border-b border-slate-200 dark:border-neutral-800 space-y-3 bg-slate-50/40 dark:bg-[#000000]/40"
        >
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono-tabular font-semibold text-slate-900 dark:text-neutral-100">
                {currentSymbol}
              </span>
              {quoteDiffers && (
                <span className="text-[11px] text-slate-500 dark:text-neutral-400 truncate">
                  · Quoted {symbolQuoteCurrency} · Sim in {getCurrencySymbol(currency)}
                </span>
              )}
            </div>
            <span className="font-mono-tabular text-slate-600 dark:text-neutral-300 shrink-0">
              {currentPrice !== null ? formatOrderPrice(currentPrice, currency) : 'Price loading...'}
            </span>
          </div>

          {/* Side + Order Type toggles */}
          <div className="grid grid-cols-2 gap-2">
            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-[#000000] border border-slate-200 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setSide('buy')}
                className={`h-8 text-xs font-semibold rounded transition-colors cursor-pointer ${
                  side === 'buy'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-200'
                }`}
              >
                Buy
              </button>
              <button
                type="button"
                onClick={() => setSide('sell')}
                className={`h-8 text-xs font-semibold rounded transition-colors cursor-pointer ${
                  side === 'sell'
                    ? 'bg-rose-600 text-white'
                    : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-200'
                }`}
              >
                Sell
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-[#000000] border border-slate-200 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setOrderType('market')}
                className={`h-8 text-xs font-medium rounded transition-colors cursor-pointer ${
                  orderType === 'market'
                    ? 'bg-white dark:bg-[#171717] text-slate-900 dark:text-neutral-100 shadow-xs'
                    : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-200'
                }`}
              >
                Market
              </button>
              <button
                type="button"
                onClick={() => setOrderType('limit')}
                className={`h-8 text-xs font-medium rounded transition-colors cursor-pointer ${
                  orderType === 'limit'
                    ? 'bg-white dark:bg-[#171717] text-slate-900 dark:text-neutral-100 shadow-xs'
                    : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-200'
                }`}
              >
                Limit
              </button>
            </div>
          </div>

          {/* Quantity + Limit Price */}
          <div className={`grid gap-2.5 ${orderType === 'limit' ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <label className="space-y-1 text-xs">
              <span className="text-slate-600 dark:text-neutral-400 block">Quantity</span>
              <input
                type="number"
                step="any"
                min="0.0001"
                required
                value={qtyInput}
                onChange={(e) => setQtyInput(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 font-mono-tabular focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>

            {orderType === 'limit' && (
              <label className="space-y-1 text-xs">
                <span className="text-slate-600 dark:text-neutral-400 block">
                  Limit price ({getCurrencySymbol(currency)})
                </span>
                <input
                  type="number"
                  step="any"
                  min="0.0001"
                  required
                  value={limitPriceInput}
                  onChange={(e) => setLimitPriceInput(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 font-mono-tabular focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </label>
            )}
          </div>

          {/* Quick Quantity Presets */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-slate-500 dark:text-neutral-400 mr-0.5">Qty:</span>
            {['1', '5', '10', '25'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setQtyInput(preset)}
                className="px-2 py-1 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-600 dark:text-neutral-300 hover:border-sky-500/60 font-mono-tabular transition-colors cursor-pointer"
              >
                {preset}
              </button>
            ))}
            <button
              type="button"
              onClick={() => applyPercentAllocation(0.25)}
              disabled={!Number.isFinite(effectiveUnitPrice) || effectiveUnitPrice <= 0}
              className="px-2 py-1 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-600 dark:text-neutral-300 hover:border-sky-500/60 disabled:opacity-40 font-mono-tabular transition-colors cursor-pointer"
            >
              25% cash
            </button>
            <button
              type="button"
              onClick={() => applyPercentAllocation(0.5)}
              disabled={!Number.isFinite(effectiveUnitPrice) || effectiveUnitPrice <= 0}
              className="px-2 py-1 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-600 dark:text-neutral-300 hover:border-sky-500/60 disabled:opacity-40 font-mono-tabular transition-colors cursor-pointer"
            >
              50% cash
            </button>
          </div>

          {/* Optional SL / TP */}
          <div className="grid grid-cols-2 gap-2.5">
            <label className="space-y-1 text-xs">
              <span className="text-slate-600 dark:text-neutral-400 block">
                Stop loss (optional)
              </span>
              <input
                type="number"
                step="any"
                min="0.0001"
                value={stopLossInput}
                onChange={(e) => setStopLossInput(e.target.value)}
                placeholder="None"
                className="w-full h-9 px-2.5 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 font-mono-tabular focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-600 dark:text-neutral-400 block">
                Take profit (optional)
              </span>
              <input
                type="number"
                step="any"
                min="0.0001"
                value={takeProfitInput}
                onChange={(e) => setTakeProfitInput(e.target.value)}
                placeholder="None"
                className="w-full h-9 px-2.5 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 placeholder:text-slate-400 font-mono-tabular focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-neutral-400">
            <span>Est. value</span>
            <span className="font-mono-tabular font-semibold text-slate-900 dark:text-neutral-100">
              {estOrderTotal !== null ? formatPaperMoney(estOrderTotal, currency) : '—'}
            </span>
          </div>

          {formError && (
            <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
              {formError}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || (orderType === 'market' && currentPrice === null)}
            className={`w-full h-10 rounded-lg text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 ${
              side === 'buy'
                ? 'bg-emerald-600 hover:bg-emerald-500'
                : 'bg-rose-600 hover:bg-rose-500'
            }`}
          >
            {side === 'buy' ? (
              <ArrowUpRight className="w-4 h-4" />
            ) : (
              <ArrowDownRight className="w-4 h-4" />
            )}
            <span>
              {submitting
                ? 'Placing order...'
                : `${side === 'buy' ? 'Buy' : 'Sell'} ${currentSymbol} (${orderType === 'market' ? 'Market' : 'Limit'})`}
            </span>
          </button>
        </form>

        {/* Tabs: Positions | Open Orders | History */}
        <div className="shrink-0 px-4 py-2 border-b border-slate-200 dark:border-neutral-800 flex items-center gap-1">
          {(
            [
              { id: 'positions', label: `Positions (${positions.length})` },
              { id: 'orders', label: `Open (${openOrders.length})` },
              { id: 'history', label: `History (${historyOrders.length})` },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`h-8 px-2.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-slate-100 dark:bg-[#171717] text-sky-600 dark:text-sky-400 font-semibold'
                    : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-neutral-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Ledger Content */}
        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-200/80 dark:divide-neutral-800/80">
          {activeTab === 'positions' &&
            (positions.length === 0 ? (
              <div className="py-10 px-6 text-center space-y-1.5">
                <p className="text-xs font-medium text-slate-700 dark:text-neutral-300">
                  No open {currency} ({getCurrencySymbol(currency)}) positions
                </p>
                <p className="text-xs text-slate-500 dark:text-neutral-400">
                  Use the order ticket above to simulate a Buy or Sell on {currentSymbol}.
                </p>
              </div>
            ) : (
              positions.map((pos) => {
                const mark =
                  priceBook[pos.symbol] ?? (pos.symbol === currentSymbol ? currentPrice : null);
                const val = computePositionValuation(pos, mark);
                const isEditing = editingSymbol === pos.symbol;

                return (
                  <div key={pos.symbol} className="px-4 py-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => onSelectSymbol(pos.symbol)}
                            className="font-mono-tabular font-semibold text-slate-900 dark:text-neutral-100 hover:text-sky-500 cursor-pointer"
                          >
                            {pos.symbol}
                          </button>
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span
                            className={`font-semibold ${
                              pos.side === 'long'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {pos.side === 'long' ? 'Long' : 'Short'} {pos.quantity}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono-tabular text-slate-500 dark:text-neutral-400">
                          <span>Avg {formatOrderPrice(pos.avgPrice, currency)}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Mark {mark !== null ? formatOrderPrice(mark, currency) : 'Load chart'}
                          </span>
                          {(pos.stopLoss !== null || pos.takeProfit !== null) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                {pos.stopLoss !== null
                                  ? `SL ${formatOrderPrice(pos.stopLoss, currency)}`
                                  : ''}
                                {pos.stopLoss !== null && pos.takeProfit !== null ? ' / ' : ''}
                                {pos.takeProfit !== null
                                  ? `TP ${formatOrderPrice(pos.takeProfit, currency)}`
                                  : ''}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div
                          className={`text-xs font-semibold font-mono-tabular ${
                            val.unrealizedPnl > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : val.unrealizedPnl < 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-600 dark:text-neutral-300'
                          }`}
                        >
                          {mark !== null
                            ? formatPaperMoney(val.unrealizedPnl, currency, { signed: true })
                            : '—'}
                        </div>
                        <div className="mt-1.5 flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditing) {
                                setEditingSymbol(null);
                              } else {
                                setEditingSymbol(pos.symbol);
                                setEditSlInput(pos.stopLoss !== null ? String(pos.stopLoss) : '');
                                setEditTpInput(pos.takeProfit !== null ? String(pos.takeProfit) : '');
                              }
                            }}
                            title="Edit Stop Loss / Take Profit"
                            className="h-7 px-2 rounded border border-slate-200 dark:border-neutral-800 text-[11px] text-slate-600 dark:text-neutral-300 hover:border-slate-300 dark:hover:border-neutral-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            <span>SL/TP</span>
                          </button>

                          {mark !== null ? (
                            <button
                              type="button"
                              disabled={busyActionId === `close:${pos.symbol}`}
                              onClick={async () => {
                                setBusyActionId(`close:${pos.symbol}`);
                                try {
                                  await onClosePosition(pos.symbol, mark);
                                } catch (err) {
                                  setFormError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Unable to close position.'
                                  );
                                } finally {
                                  setBusyActionId(null);
                                }
                              }}
                              className="h-7 px-2.5 rounded bg-slate-900 dark:bg-[#171717] hover:bg-slate-800 dark:hover:bg-neutral-800 text-white text-[11px] font-medium border border-slate-700 dark:border-neutral-700 disabled:opacity-50 cursor-pointer"
                            >
                              {busyActionId === `close:${pos.symbol}` ? 'Closing...' : 'Close'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onSelectSymbol(pos.symbol)}
                              className="h-7 px-2.5 rounded border border-sky-500/40 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 cursor-pointer"
                            >
                              Load
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {isEditing && (
                      <div className="pt-2 border-t border-slate-200/70 dark:border-neutral-800/70 grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          step="any"
                          min="0.0001"
                          value={editSlInput}
                          onChange={(e) => setEditSlInput(e.target.value)}
                          placeholder="Stop loss"
                          className="h-8 px-2 text-xs rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 font-mono-tabular"
                        />
                        <input
                          type="number"
                          step="any"
                          min="0.0001"
                          value={editTpInput}
                          onChange={(e) => setEditTpInput(e.target.value)}
                          placeholder="Take profit"
                          className="h-8 px-2 text-xs rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 font-mono-tabular"
                        />
                        <div className="col-span-2 flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingSymbol(null)}
                            className="h-7 px-2.5 text-[11px] rounded border border-slate-200 dark:border-neutral-800 text-slate-600 dark:text-neutral-300 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={busyActionId === `prot:${pos.symbol}`}
                            onClick={() => void handleSaveProtection(pos.symbol)}
                            className="h-7 px-2.5 text-[11px] font-semibold rounded bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer"
                          >
                            Save SL/TP
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            ))}

          {activeTab === 'orders' &&
            (openOrders.length === 0 ? (
              <div className="py-10 px-6 text-center space-y-1.5">
                <p className="text-xs font-medium text-slate-700 dark:text-neutral-300">
                  No open limit orders
                </p>
                <p className="text-xs text-slate-500 dark:text-neutral-400">
                  Switch Order Type to Limit above to place a resting buy or sell order.
                </p>
              </div>
            ) : (
              openOrders.map((order) => (
                <div key={order.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => onSelectSymbol(order.symbol)}
                        className="font-mono-tabular font-semibold text-slate-900 dark:text-neutral-100 hover:text-sky-500 cursor-pointer"
                      >
                        {order.symbol}
                      </button>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span
                        className={`font-semibold ${
                          order.side === 'buy'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {order.side === 'buy' ? 'Buy' : 'Sell'} Limit
                      </span>
                      <span className="font-mono-tabular text-slate-700 dark:text-neutral-300">
                        {order.quantity} @ {formatOrderPrice(order.requestedPrice, currency)}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-neutral-400 font-mono-tabular">
                      Placed {formatOrderTime(order.createdAt)}
                      {order.stopLoss !== null ? ` · SL ${formatOrderPrice(order.stopLoss, currency)}` : ''}
                      {order.takeProfit !== null ? ` · TP ${formatOrderPrice(order.takeProfit, currency)}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyActionId === `cancel:${order.id}`}
                    onClick={async () => {
                      setBusyActionId(`cancel:${order.id}`);
                      try {
                        await onCancelOrder(order.id);
                      } catch (err) {
                        setFormError(
                          err instanceof Error ? err.message : 'Unable to cancel order.'
                        );
                      } finally {
                        setBusyActionId(null);
                      }
                    }}
                    className="h-7 px-2.5 rounded border border-slate-200 dark:border-neutral-800 text-[11px] text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer shrink-0"
                  >
                    Cancel
                  </button>
                </div>
              ))
            ))}

          {activeTab === 'history' &&
            (historyOrders.length === 0 ? (
              <div className="py-10 px-6 text-center space-y-1.5">
                <p className="text-xs font-medium text-slate-700 dark:text-neutral-300">
                  No executed orders yet
                </p>
                <p className="text-xs text-slate-500 dark:text-neutral-400">
                  Filled and cancelled {currency} orders will appear here.
                </p>
              </div>
            ) : (
              historyOrders.map((order) => (
                <div key={order.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono-tabular font-semibold text-slate-900 dark:text-neutral-100">
                        {order.symbol}
                      </span>
                      <span aria-hidden="true" className="text-slate-400">
                        ·
                      </span>
                      <span
                        className={`font-semibold ${
                          order.side === 'buy'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {order.side === 'buy' ? 'Buy' : 'Sell'}
                      </span>
                      <span className="font-mono-tabular text-slate-700 dark:text-neutral-300">
                        {order.quantity} @{' '}
                        {formatOrderPrice(order.filledPrice ?? order.requestedPrice, currency)}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-neutral-400 font-mono-tabular">
                      {order.status === 'filled' ? 'Filled' : 'Cancelled'} ·{' '}
                      {formatOrderTime(order.filledAt ?? order.createdAt)}
                      {order.note ? ` · ${order.note}` : ''}
                    </div>
                  </div>
                  {order.status === 'filled' && order.realizedPnl !== 0 && (
                    <span
                      className={`text-xs font-semibold font-mono-tabular shrink-0 ${
                        order.realizedPnl > 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatPaperMoney(order.realizedPnl, currency, { signed: true })}
                    </span>
                  )}
                </div>
              ))
            ))}
        </div>
      </aside>
    </div>
  );
}
