import {
  Archive,
  Check,
  DollarSign,
  History,
  Info,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { previewPaperCharges } from '../lib/api';
import { formatPaiseMoney, getCurrencySymbol } from '../lib/currency';
import type {
  BrokerageConfig,
  BrokerageModelType,
  BrokerPlanPreset,
  ChargeApplySide,
  ChargePreviewResponse,
  PaperAccountState,
  PaperCurrency,
  PaperOrderSide,
  SegmentBrokerageConfig,
  StatutoryChargesConfig,
  TradeSegment,
} from '../types/chart';

interface PaperAccountSettingsViewProps {
  account: PaperAccountState;
  presets: BrokerPlanPreset[];
  createOpen: boolean;
  onCloseCreate: () => void;
  onCreateAccount: (payload: {
    name: string;
    startingCapital: number;
    currency: PaperCurrency;
    brokerageConfig?: BrokerageConfig;
  }) => Promise<void>;
  onSaveSettings: (
    accountId: string,
    payload: { name?: string; brokerageConfig: BrokerageConfig }
  ) => Promise<void>;
  onAdjustFunds: (
    accountId: string,
    payload: { type: 'deposit' | 'withdrawal'; amount: number; note?: string }
  ) => Promise<void>;
  onResetAccount: (
    accountId: string,
    payload: { startingCapital: number; confirm: boolean }
  ) => Promise<void>;
}

const CAPITAL_MIN = 1_000;
const CAPITAL_MAX = 100_000_000;

function cloneBrokerageConfig(cfg: BrokerageConfig): BrokerageConfig {
  return {
    intraday: {
      ...cfg.intraday,
      statutory: {
        stt: { ...cfg.intraday.statutory.stt },
        exchangeTxn: { ...cfg.intraday.statutory.exchangeTxn },
        gst: { ...cfg.intraday.statutory.gst },
        sebi: { ...cfg.intraday.statutory.sebi },
        stampDuty: { ...cfg.intraday.statutory.stampDuty },
      },
    },
    delivery: {
      ...cfg.delivery,
      statutory: {
        stt: { ...cfg.delivery.statutory.stt },
        exchangeTxn: { ...cfg.delivery.statutory.exchangeTxn },
        gst: { ...cfg.delivery.statutory.gst },
        sebi: { ...cfg.delivery.statutory.sebi },
        stampDuty: { ...cfg.delivery.statutory.stampDuty },
      },
    },
  };
}

function formatDateTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

const STATUTORY_LABELS: ReadonlyArray<{
  key: keyof StatutoryChargesConfig;
  label: string;
  hint: string;
  allowSideSelect: boolean;
}> = [
  { key: 'stt', label: 'STT', hint: '% of turnover', allowSideSelect: true },
  { key: 'exchangeTxn', label: 'Exchange Txn', hint: '% of turnover', allowSideSelect: true },
  { key: 'gst', label: 'GST', hint: '% on brokerage + exchange', allowSideSelect: false },
  { key: 'sebi', label: 'SEBI Turnover', hint: '% of turnover', allowSideSelect: true },
  { key: 'stampDuty', label: 'Stamp Duty', hint: '% of turnover', allowSideSelect: true },
];

export function PaperAccountSettingsView({
  account,
  presets,
  createOpen,
  onCloseCreate,
  onCreateAccount,
  onSaveSettings,
  onAdjustFunds,
  onResetAccount,
}: PaperAccountSettingsViewProps) {
  // Create account form state
  const [newName, setNewName] = useState('');
  const [newCurrency, setNewCurrency] = useState<PaperCurrency>('INR');
  const [newCapitalInput, setNewCapitalInput] = useState('1000000');
  const [newPresetId, setNewPresetId] = useState<string>(presets[0]?.id ?? 'zerodha_style');
  const [creating, setCreating] = useState(false);

  // Account name + Brokerage draft state
  const [draftName, setDraftName] = useState(account.name);
  const [draftBrokerage, setDraftBrokerage] = useState<BrokerageConfig>(() =>
    cloneBrokerageConfig(account.brokerageConfig)
  );
  const [editSegment, setEditSegment] = useState<TradeSegment>('intraday');
  const [selectedPresetId, setSelectedPresetId] = useState<string>(presets[0]?.id ?? '');
  const [savingBrokerage, setSavingBrokerage] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  // Funds management state
  const [fundType, setFundType] = useState<'deposit' | 'withdrawal'>('deposit');
  const [fundAmountInput, setFundAmountInput] = useState('');
  const [fundNoteInput, setFundNoteInput] = useState('');
  const [adjustingFunds, setAdjustingFunds] = useState(false);

  // Reset confirmation state
  const [resetPanelOpen, setResetPanelOpen] = useState(false);
  const [resetCapitalInput, setResetCapitalInput] = useState(
    String(Math.round(account.startingCapitalPaise / 100))
  );
  const [resetConfirmed, setResetConfirmed] = useState(false);
  const [resetting, setResetting] = useState(false);

  // Sub-logs visibility
  const [historyView, setHistoryView] = useState<'funds' | 'archives'>('funds');

  // Server-side charge preview sandbox state
  const [previewSide, setPreviewSide] = useState<PaperOrderSide>('buy');
  const [previewQtyInput, setPreviewQtyInput] = useState('100');
  const [previewPriceInput, setPreviewPriceInput] = useState('1000');
  const [previewResult, setPreviewResult] = useState<ChargePreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [statusError, setStatusError] = useState<string | null>(null);

  useEffect(() => {
    setDraftName(account.name);
    setDraftBrokerage(cloneBrokerageConfig(account.brokerageConfig));
    setResetCapitalInput(String(Math.round(account.startingCapitalPaise / 100)));
    setResetConfirmed(false);
    setResetPanelOpen(false);
    setStatusError(null);
    setSavedBanner(null);
  }, [account.id, account.name, account.startingCapitalPaise, account.brokerageConfig]);

  useEffect(() => {
    if (!selectedPresetId && presets.length > 0) {
      setSelectedPresetId(presets[0].id);
    }
    if (!newPresetId && presets.length > 0) {
      setNewPresetId(presets[0].id);
    }
  }, [presets, selectedPresetId, newPresetId]);

  useEffect(() => {
    const qty = Number(previewQtyInput);
    const price = Number(previewPriceInput);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price <= 0) {
      setPreviewResult(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setPreviewLoading(true);
      void previewPaperCharges({
        brokerageConfig: draftBrokerage,
        segment: editSegment,
        side: previewSide,
        quantity: qty,
        price,
      })
        .then((res) => {
          if (!cancelled) setPreviewResult(res);
        })
        .catch(() => {
          if (!cancelled) setPreviewResult(null);
        })
        .finally(() => {
          if (!cancelled) setPreviewLoading(false);
        });
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [draftBrokerage, editSegment, previewSide, previewQtyInput, previewPriceInput]);

  const currSym = getCurrencySymbol(account.currency);
  const activeSegCfg =
    editSegment === 'intraday' ? draftBrokerage.intraday : draftBrokerage.delivery;

  function updateActiveSegment(mutator: (seg: SegmentBrokerageConfig) => SegmentBrokerageConfig) {
    setSavedBanner(null);
    setDraftBrokerage((prev) => ({
      ...prev,
      [editSegment]: mutator(prev[editSegment]),
    }));
  }

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    setStatusError(null);

    const cap = Number(newCapitalInput);
    if (!Number.isFinite(cap) || cap < CAPITAL_MIN || cap > CAPITAL_MAX) {
      setStatusError(
        `Starting capital must be between ${CAPITAL_MIN.toLocaleString()} and ${CAPITAL_MAX.toLocaleString()}.`
      );
      return;
    }

    const chosenPreset = presets.find((p) => p.id === newPresetId);
    setCreating(true);
    try {
      await onCreateAccount({
        name: newName.trim(),
        startingCapital: cap,
        currency: newCurrency,
        brokerageConfig: chosenPreset ? cloneBrokerageConfig(chosenPreset.config) : undefined,
      });
      setNewName('');
      setNewCapitalInput('1000000');
      onCloseCreate();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to create paper account.');
    } finally {
      setCreating(false);
    }
  }

  async function handleFundsSubmit(e: FormEvent) {
    e.preventDefault();
    setStatusError(null);
    const amt = Number(fundAmountInput);
    if (!Number.isFinite(amt) || amt < 1 || amt > CAPITAL_MAX) {
      setStatusError(
        `Enter an amount between 1 and ${CAPITAL_MAX.toLocaleString()}.`
      );
      return;
    }

    setAdjustingFunds(true);
    try {
      await onAdjustFunds(account.id, {
        type: fundType,
        amount: amt,
        note: fundNoteInput.trim() || undefined,
      });
      setFundAmountInput('');
      setFundNoteInput('');
      setSavedBanner(
        fundType === 'deposit' ? 'Funds added and logged.' : 'Funds withdrawn and logged.'
      );
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to update funds.');
    } finally {
      setAdjustingFunds(false);
    }
  }

  async function handleResetConfirm(e: FormEvent) {
    e.preventDefault();
    setStatusError(null);
    const cap = Number(resetCapitalInput);
    if (!Number.isFinite(cap) || cap < CAPITAL_MIN || cap > CAPITAL_MAX) {
      setStatusError(
        `Reset capital must be between ${CAPITAL_MIN.toLocaleString()} and ${CAPITAL_MAX.toLocaleString()}.`
      );
      return;
    }
    if (!resetConfirmed) {
      setStatusError('Confirm archival before resetting the account.');
      return;
    }

    setResetting(true);
    try {
      await onResetAccount(account.id, { startingCapital: cap, confirm: true });
      setResetPanelOpen(false);
      setResetConfirmed(false);
      setSavedBanner('Previous history archived and account reset.');
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to reset account.');
    } finally {
      setResetting(false);
    }
  }

  async function handleSaveBrokerage() {
    setStatusError(null);
    setSavedBanner(null);
    setSavingBrokerage(true);
    try {
      await onSaveSettings(account.id, {
        name: draftName.trim(),
        brokerageConfig: draftBrokerage,
      });
      setSavedBanner('Account & brokerage settings saved.');
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSavingBrokerage(false);
    }
  }

  function handleApplyPreset(presetId: string) {
    const found = presets.find((p) => p.id === presetId);
    if (!found) return;
    setSelectedPresetId(found.id);
    setDraftBrokerage(cloneBrokerageConfig(found.config));
    setSavedBanner('Preset loaded into editor — review fields and click Save Settings.');
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5 space-y-4">
      {statusError && (
        <div
          role="alert"
          className="px-3 py-2 rounded-md border border-rose-500/40 bg-rose-500/10 text-xs text-rose-600 dark:text-rose-400"
        >
          {statusError}
        </div>
      )}
      {savedBanner && (
        <div className="px-3 py-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>{savedBanner}</span>
        </div>
      )}

      {/* Create New Account Drawer Section */}
      {createOpen && (
        <form
          onSubmit={(e) => void handleCreateSubmit(e)}
          className="p-3.5 rounded-lg border border-sky-500/40 bg-sky-500/5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-neutral-100 flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5 text-sky-500" />
              Create New Paper Account
            </h3>
            <button
              type="button"
              onClick={onCloseCreate}
              className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-neutral-200 cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="space-y-1 text-xs">
              <span className="text-slate-600 dark:text-neutral-400 block">Account name</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={48}
                placeholder="e.g. Intraday Scalping"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="text-slate-600 dark:text-neutral-400 block">Currency</span>
              <select
                value={newCurrency}
                onChange={(e) => setNewCurrency(e.target.value as PaperCurrency)}
                className="w-full h-9 px-2.5 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                <option value="INR">₹ INR (Indian Rupee)</option>
                <option value="USD">$ USD (US Dollar)</option>
              </select>
            </label>
          </div>

          <label className="block space-y-1 text-xs">
            <span className="text-slate-600 dark:text-neutral-400 flex items-center justify-between">
              <span>Starting capital ({getCurrencySymbol(newCurrency)})</span>
              <span className="text-[11px] text-slate-400 font-mono-tabular">
                1,000 – 100,000,000
              </span>
            </span>
            <input
              type="number"
              required
              min={CAPITAL_MIN}
              max={CAPITAL_MAX}
              step="1"
              value={newCapitalInput}
              onChange={(e) => setNewCapitalInput(e.target.value)}
              className="w-full h-9 px-2.5 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 font-mono-tabular focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="text-slate-600 dark:text-neutral-400 block">
              Starting brokerage preset (editable after creation)
            </span>
            <select
              value={newPresetId}
              onChange={(e) => setNewPresetId(e.target.value)}
              className="w-full h-9 px-2 rounded-md border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 text-xs focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <span className="text-[11px] text-amber-600 dark:text-amber-400 block">
              Presets are approximate — verify with your broker.
            </span>
          </label>

          <button
            type="submit"
            disabled={creating}
            className="w-full h-9 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {creating ? 'Creating account...' : 'Create Paper Account'}
          </button>
        </form>
      )}

      {/* Section 1: Capital Breakdown & Funds Management */}
      <section className="rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50/50 dark:bg-[#000000]/60 p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-neutral-100">
            <DollarSign className="w-3.5 h-3.5 text-sky-500" />
            <span>Capital &amp; Funds</span>
          </div>
          <button
            type="button"
            onClick={() => setResetPanelOpen((v) => !v)}
            className="h-7 px-2.5 text-[11px] font-medium rounded border border-slate-200 dark:border-neutral-800 text-slate-700 dark:text-neutral-300 hover:border-rose-500/50 hover:text-rose-500 inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Account</span>
          </button>
        </div>

        {/* Account Name field + Capital Summary Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="p-2 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A]">
            <div className="text-[10px] text-slate-500 dark:text-neutral-400">Starting Capital</div>
            <div className="font-mono-tabular font-semibold text-slate-900 dark:text-neutral-100 mt-0.5 truncate">
              {formatPaiseMoney(account.startingCapitalPaise, account.currency)}
            </div>
          </div>
          <div className="p-2 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A]">
            <div className="text-[10px] text-slate-500 dark:text-neutral-400">Net Added/Withdrawn</div>
            <div className="font-mono-tabular font-semibold text-slate-900 dark:text-neutral-100 mt-0.5 truncate">
              {formatPaiseMoney(account.netDepositedPaise, account.currency, { signed: true })}
            </div>
          </div>
          <div className="p-2 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A]">
            <div className="text-[10px] text-slate-500 dark:text-neutral-400">Gross Realized P&amp;L</div>
            <div className="font-mono-tabular font-semibold text-slate-900 dark:text-neutral-100 mt-0.5 truncate">
              {formatPaiseMoney(account.realizedGrossPnlPaise, account.currency, { signed: true })}
            </div>
          </div>
          <div className="p-2 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A]">
            <div className="text-[10px] text-slate-500 dark:text-neutral-400">Total Charges Paid</div>
            <div className="font-mono-tabular font-semibold text-amber-600 dark:text-amber-400 mt-0.5 truncate">
              {formatPaiseMoney(account.totalChargesPaise, account.currency)}
            </div>
          </div>
        </div>

        {/* Reset Account Confirmation Box */}
        {resetPanelOpen && (
          <form
            onSubmit={(e) => void handleResetConfirm(e)}
            className="p-3 rounded-md border border-rose-500/40 bg-rose-500/5 space-y-2.5"
          >
            <div className="text-xs font-semibold text-rose-600 dark:text-rose-400">
              Reset {account.name} (archives current history)
            </div>
            <p className="text-[11px] text-slate-600 dark:text-neutral-400">
              Your past orders, P&amp;L, and fund transactions will be archived to history before starting fresh.
            </p>
            <label className="block space-y-1 text-xs">
              <span className="text-slate-600 dark:text-neutral-400 block">
                New starting capital ({currSym} 1,000 – 100,000,000)
              </span>
              <input
                type="number"
                required
                min={CAPITAL_MIN}
                max={CAPITAL_MAX}
                step="1"
                value={resetCapitalInput}
                onChange={(e) => setResetCapitalInput(e.target.value)}
                className="w-full h-8 px-2.5 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 font-mono-tabular"
              />
            </label>
            <label className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={resetConfirmed}
                onChange={(e) => setResetConfirmed(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I confirm archiving active P&amp;L, open positions, and orders, and resetting starting capital.
              </span>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setResetPanelOpen(false);
                  setResetConfirmed(false);
                }}
                className="h-7 px-2.5 text-[11px] rounded border border-slate-200 dark:border-neutral-800 text-slate-600 dark:text-neutral-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resetting || !resetConfirmed}
                className="h-7 px-3 text-[11px] font-semibold rounded bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-40 cursor-pointer"
              >
                {resetting ? 'Archiving & Resetting...' : 'Confirm Archive & Reset'}
              </button>
            </div>
          </form>
        )}

        {/* Add / Withdraw Funds Form */}
        <form onSubmit={(e) => void handleFundsSubmit(e)} className="pt-1 space-y-2">
          <div className="text-[11px] font-medium text-slate-700 dark:text-neutral-300">
            Add / Withdraw Funds (logged separately without altering past P&amp;L)
          </div>
          <div className="grid grid-cols-12 gap-2">
            <select
              aria-label="Fund adjustment type"
              value={fundType}
              onChange={(e) => setFundType(e.target.value as 'deposit' | 'withdrawal')}
              className="col-span-4 h-8 px-2 text-xs rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100"
            >
              <option value="deposit">+ Deposit</option>
              <option value="withdrawal">- Withdraw</option>
            </select>
            <input
              type="number"
              min="1"
              max={CAPITAL_MAX}
              step="any"
              required
              placeholder={`Amount (${currSym})`}
              value={fundAmountInput}
              onChange={(e) => setFundAmountInput(e.target.value)}
              className="col-span-4 h-8 px-2 text-xs rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 font-mono-tabular"
            />
            <button
              type="submit"
              disabled={adjustingFunds}
              className="col-span-4 h-8 px-2 text-xs font-semibold rounded bg-slate-900 dark:bg-[#171717] hover:bg-slate-800 dark:hover:bg-neutral-800 text-white border border-slate-700 dark:border-neutral-700 disabled:opacity-50 cursor-pointer"
            >
              {adjustingFunds ? 'Saving...' : fundType === 'deposit' ? 'Add Funds' : 'Withdraw'}
            </button>
          </div>
          <input
            type="text"
            maxLength={140}
            placeholder="Optional note (e.g. Monthly top-up)"
            value={fundNoteInput}
            onChange={(e) => setFundNoteInput(e.target.value)}
            className="w-full h-8 px-2.5 text-xs rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100"
          />
        </form>

        {/* Fund Transactions & Archives Mini-Log */}
        <div className="pt-2 border-t border-slate-200 dark:border-neutral-800 space-y-2">
          <div className="flex items-center gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => setHistoryView('funds')}
              className={`px-2 py-1 rounded font-medium inline-flex items-center gap-1 cursor-pointer ${
                historyView === 'funds'
                  ? 'bg-slate-200 dark:bg-[#171717] text-slate-900 dark:text-white'
                  : 'text-slate-500 dark:text-neutral-400'
              }`}
            >
              <History className="w-3 h-3" />
              Fund Log ({account.fundTransactions.length})
            </button>
            <button
              type="button"
              onClick={() => setHistoryView('archives')}
              className={`px-2 py-1 rounded font-medium inline-flex items-center gap-1 cursor-pointer ${
                historyView === 'archives'
                  ? 'bg-slate-200 dark:bg-[#171717] text-slate-900 dark:text-white'
                  : 'text-slate-500 dark:text-neutral-400'
              }`}
            >
              <Archive className="w-3 h-3" />
              Archives ({account.archives.length})
            </button>
          </div>

          {historyView === 'funds' ? (
            <div className="max-h-32 overflow-y-auto divide-y divide-slate-200/70 dark:divide-neutral-800/70 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A]">
              {account.fundTransactions.length === 0 ? (
                <div className="p-2.5 text-[11px] text-slate-500 dark:text-neutral-400">
                  No fund transactions logged yet.
                </div>
              ) : (
                account.fundTransactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold capitalize text-slate-800 dark:text-neutral-200">
                        {tx.type}
                      </span>
                      {tx.note && (
                        <span className="text-slate-500 dark:text-neutral-400 ml-1.5 truncate">
                          · {tx.note}
                        </span>
                      )}
                      <div className="text-[10px] text-slate-400 font-mono-tabular">
                        {formatDateTimeShort(tx.createdAt)} · Bal{' '}
                        {formatPaiseMoney(tx.balanceAfterPaise, account.currency)}
                      </div>
                    </div>
                    <span
                      className={`font-mono-tabular font-semibold shrink-0 ${
                        tx.type === 'withdrawal'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {tx.type === 'withdrawal' ? '-' : '+'}
                      {formatPaiseMoney(tx.amountPaise, account.currency)}
                    </span>
                  </div>
                ))
              )}
            </div>
          ) : (
            <div className="max-h-36 overflow-y-auto divide-y divide-slate-200/70 dark:divide-neutral-800/70 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A]">
              {account.archives.length === 0 ? (
                <div className="p-2.5 text-[11px] text-slate-500 dark:text-neutral-400">
                  No archived resets yet. Resetting an account saves a snapshot here.
                </div>
              ) : (
                account.archives.map((arch) => (
                  <div key={arch.id} className="px-2.5 py-2 text-[11px] space-y-0.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800 dark:text-neutral-200">
                        Archived {formatDateTimeShort(arch.archivedAt)}
                      </span>
                      <span
                        className={`font-mono-tabular font-semibold ${
                          arch.realizedNetPnlPaise >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        Net {formatPaiseMoney(arch.realizedNetPnlPaise, arch.currency, { signed: true })}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-neutral-400 font-mono-tabular">
                      Start {formatPaiseMoney(arch.startingCapitalPaise, arch.currency)} · End{' '}
                      {formatPaiseMoney(arch.endingCashPaise, arch.currency)} · Gross{' '}
                      {formatPaiseMoney(arch.realizedGrossPnlPaise, arch.currency, { signed: true })} ·
                      Charges {formatPaiseMoney(arch.totalChargesPaise, arch.currency)} ·{' '}
                      {arch.ordersCount} orders
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </section>

      {/* Section 2: Brokerage & Statutory Charges (Editable Per Account) */}
      <section className="rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-50/50 dark:bg-[#000000]/60 p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-neutral-100">
            <ShieldCheck className="w-3.5 h-3.5 text-sky-500" />
            <span>Brokerage &amp; Statutory Settings</span>
          </div>
          <button
            type="button"
            disabled={savingBrokerage}
            onClick={() => void handleSaveBrokerage()}
            className="h-7 px-2.5 text-[11px] font-semibold rounded bg-sky-500 hover:bg-sky-400 text-slate-950 inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-3 h-3" />
            <span>{savingBrokerage ? 'Saving...' : 'Save Settings'}</span>
          </button>
        </div>

        {/* Account Name edit */}
        <label className="block space-y-1 text-xs">
          <span className="text-slate-600 dark:text-neutral-400 block">Account name</span>
          <input
            type="text"
            minLength={2}
            maxLength={48}
            value={draftName}
            onChange={(e) => {
              setSavedBanner(null);
              setDraftName(e.target.value);
            }}
            className="w-full h-8 px-2.5 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100"
          />
        </label>

        {/* Indian Broker Plan Preset Loader */}
        <div className="p-2.5 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-slate-700 dark:text-neutral-300">
              Load Broker Plan Preset
            </span>
            <span className="text-amber-600 dark:text-amber-400">
              Approximate, verify with your broker
            </span>
          </div>
          <div className="flex gap-1.5">
            <select
              aria-label="Broker plan preset"
              value={selectedPresetId}
              onChange={(e) => setSelectedPresetId(e.target.value)}
              className="flex-1 min-w-0 h-8 px-2 text-xs rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handleApplyPreset(selectedPresetId)}
              className="h-8 px-2.5 text-xs font-medium rounded border border-slate-200 dark:border-neutral-800 text-slate-800 dark:text-neutral-200 hover:border-sky-500 cursor-pointer shrink-0"
            >
              Load
            </button>
          </div>
        </div>

        {/* Segment Selector: Intraday | Delivery */}
        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-[#000000] border border-slate-200 dark:border-neutral-800">
          {(['intraday', 'delivery'] as const).map((seg) => (
            <button
              key={seg}
              type="button"
              onClick={() => setEditSegment(seg)}
              className={`h-8 text-xs font-semibold rounded transition-colors cursor-pointer capitalize ${
                editSegment === seg
                  ? 'bg-white dark:bg-[#171717] text-sky-600 dark:text-sky-400 shadow-xs'
                  : 'text-slate-600 dark:text-neutral-400'
              }`}
            >
              {seg} Settings
            </button>
          ))}
        </div>

        {/* Brokerage Model & Parameters */}
        <div className="space-y-2.5 p-2.5 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A]">
          <label className="block space-y-1 text-xs">
            <span className="text-slate-600 dark:text-neutral-400 block">
              {editSegment === 'intraday' ? 'Intraday' : 'Delivery'} brokerage model
            </span>
            <select
              value={activeSegCfg.model}
              onChange={(e) => {
                const nextModel = e.target.value as BrokerageModelType;
                updateActiveSegment((seg) => ({ ...seg, model: nextModel }));
              }}
              className="w-full h-8 px-2 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100"
            >
              <option value="none">None (₹0 / Zero Brokerage)</option>
              <option value="flat">Flat per order</option>
              <option value="percentage">Percentage of turnover</option>
              <option value="lower_of_flat_or_pct">
                Lower of flat or percentage (with cap)
              </option>
            </select>
          </label>

          {activeSegCfg.model !== 'none' && (
            <div className="grid grid-cols-3 gap-2 text-xs">
              {(activeSegCfg.model === 'flat' || activeSegCfg.model === 'lower_of_flat_or_pct') && (
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-500 dark:text-neutral-400 block">
                    Flat ({currSym})
                  </span>
                  <input
                    type="number"
                    min="0"
                    max="100000"
                    step="0.01"
                    value={activeSegCfg.flatPaise / 100}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      updateActiveSegment((seg) => ({
                        ...seg,
                        flatPaise: Number.isFinite(val) && val >= 0 ? Math.round(val * 100) : 0,
                      }));
                    }}
                    className="w-full h-8 px-2 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 font-mono-tabular"
                  />
                </label>
              )}

              {(activeSegCfg.model === 'percentage' ||
                activeSegCfg.model === 'lower_of_flat_or_pct') && (
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-500 dark:text-neutral-400 block">
                    Rate (%)
                  </span>
                  <input
                    type="number"
                    min="0"
                    max="25"
                    step="0.001"
                    value={activeSegCfg.percentageRate}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      updateActiveSegment((seg) => ({
                        ...seg,
                        percentageRate: Number.isFinite(val) && val >= 0 ? val : 0,
                      }));
                    }}
                    className="w-full h-8 px-2 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 font-mono-tabular"
                  />
                </label>
              )}

              {(activeSegCfg.model === 'percentage' ||
                activeSegCfg.model === 'lower_of_flat_or_pct') && (
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-500 dark:text-neutral-400 block">
                    Cap ({currSym}, 0=none)
                  </span>
                  <input
                    type="number"
                    min="0"
                    max="100000"
                    step="0.01"
                    value={activeSegCfg.capPaise / 100}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      updateActiveSegment((seg) => ({
                        ...seg,
                        capPaise: Number.isFinite(val) && val >= 0 ? Math.round(val * 100) : 0,
                      }));
                    }}
                    className="w-full h-8 px-2 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 font-mono-tabular"
                  />
                </label>
              )}
            </div>
          )}

          {/* Optional Statutory Charges */}
          <div className="pt-2 border-t border-slate-200 dark:border-neutral-800 space-y-1.5">
            <div className="text-[11px] font-medium text-slate-700 dark:text-neutral-300">
              Statutory &amp; Regulatory Charges ({editSegment})
            </div>

            {STATUTORY_LABELS.map((item) => {
              const rule = activeSegCfg.statutory[item.key];
              return (
                <div
                  key={item.key}
                  className="grid grid-cols-12 items-center gap-1.5 text-[11px] py-1"
                >
                  <label className="col-span-5 flex items-center gap-1.5 cursor-pointer min-w-0">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        updateActiveSegment((seg) => ({
                          ...seg,
                          statutory: {
                            ...seg.statutory,
                            [item.key]: { ...seg.statutory[item.key], enabled: checked },
                          },
                        }));
                      }}
                    />
                    <span className="truncate text-slate-800 dark:text-neutral-200" title={item.hint}>
                      {item.label}
                    </span>
                  </label>

                  <div className="col-span-4 flex items-center gap-1">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.0001"
                      disabled={!rule.enabled}
                      aria-label={`${item.label} rate percent`}
                      value={rule.ratePct}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        updateActiveSegment((seg) => ({
                          ...seg,
                          statutory: {
                            ...seg.statutory,
                            [item.key]: {
                              ...seg.statutory[item.key],
                              ratePct: Number.isFinite(val) && val >= 0 ? val : 0,
                            },
                          },
                        }));
                      }}
                      className="w-full h-7 px-1.5 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 font-mono-tabular disabled:opacity-40"
                    />
                    <span className="text-slate-400 shrink-0">%</span>
                  </div>

                  <div className="col-span-3">
                    {item.allowSideSelect ? (
                      <select
                        disabled={!rule.enabled}
                        aria-label={`${item.label} side`}
                        value={rule.applyOn}
                        onChange={(e) => {
                          const side = e.target.value as ChargeApplySide;
                          updateActiveSegment((seg) => ({
                            ...seg,
                            statutory: {
                              ...seg.statutory,
                              [item.key]: { ...seg.statutory[item.key], applyOn: side },
                            },
                          }));
                        }}
                        className="w-full h-7 px-1 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 disabled:opacity-40"
                      >
                        <option value="both">Both</option>
                        <option value="buy">Buy</option>
                        <option value="sell">Sell</option>
                      </select>
                    ) : (
                      <span className="text-[10px] text-slate-400 block text-center">
                        Brk+Exch
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Live Server-Computed Charge Preview Estimator */}
        <div className="p-2.5 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#0A0A0A] space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-slate-800 dark:text-neutral-200 flex items-center gap-1">
              <Info className="w-3 h-3 text-sky-500" />
              Server Charge Calculator ({editSegment})
            </span>
            {previewLoading && <span className="text-slate-400">Calculating...</span>}
          </div>
          <div className="grid grid-cols-3 gap-1.5 text-xs">
            <select
              aria-label="Preview order side"
              value={previewSide}
              onChange={(e) => setPreviewSide(e.target.value as PaperOrderSide)}
              className="h-7 px-1.5 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100"
            >
              <option value="buy">Buy</option>
              <option value="sell">Sell</option>
            </select>
            <input
              type="number"
              min="1"
              step="any"
              aria-label="Preview quantity"
              value={previewQtyInput}
              onChange={(e) => setPreviewQtyInput(e.target.value)}
              placeholder="Qty"
              className="h-7 px-2 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 font-mono-tabular"
            />
            <input
              type="number"
              min="0.01"
              step="any"
              aria-label="Preview price"
              value={previewPriceInput}
              onChange={(e) => setPreviewPriceInput(e.target.value)}
              placeholder="Price"
              className="h-7 px-2 rounded border border-slate-200 dark:border-neutral-800 bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 font-mono-tabular"
            />
          </div>

          {previewResult && (
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-1 text-[11px] font-mono-tabular text-slate-600 dark:text-neutral-400 border-t border-slate-200/70 dark:border-neutral-800/70">
              <div className="flex justify-between">
                <span>Turnover</span>
                <span className="text-slate-900 dark:text-neutral-200">
                  {formatPaiseMoney(previewResult.charges.turnoverPaise, account.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Brokerage</span>
                <span className="text-slate-900 dark:text-neutral-200">
                  {formatPaiseMoney(previewResult.charges.brokeragePaise, account.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>STT</span>
                <span>{formatPaiseMoney(previewResult.charges.sttPaise, account.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span>Exchange Txn</span>
                <span>
                  {formatPaiseMoney(previewResult.charges.exchangeTxnPaise, account.currency)}
                </span>
              </div>
              <div className="flex justify-between">
                <span>GST</span>
                <span>{formatPaiseMoney(previewResult.charges.gstPaise, account.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span>SEBI Fee</span>
                <span>{formatPaiseMoney(previewResult.charges.sebiPaise, account.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span>Stamp Duty</span>
                <span>
                  {formatPaiseMoney(previewResult.charges.stampDutyPaise, account.currency)}
                </span>
              </div>
              <div className="flex justify-between font-semibold text-amber-600 dark:text-amber-400">
                <span>Total Charges</span>
                <span>
                  {formatPaiseMoney(previewResult.charges.totalChargesPaise, account.currency)}
                </span>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={savingBrokerage}
          onClick={() => void handleSaveBrokerage()}
          className="w-full h-9 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
        >
          {savingBrokerage
            ? 'Saving Account & Brokerage Settings...'
            : `Save ${account.name} Settings`}
        </button>
      </section>
    </div>
  );
}
