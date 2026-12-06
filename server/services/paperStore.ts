import crypto from 'node:crypto';
import {
  PaperAccountArchiveModel,
  PaperAccountModel,
  PaperAccountV2Model,
  PaperFundTxnModel,
  PaperOrderModel,
  PaperOrderV2Model,
  type PaperAccountArchiveDocument,
  type PaperAccountV2Document,
  type PaperFundTxnDocument,
  type PaperOrderV2Document,
} from '../db/models.ts';
import { isMongoConnected } from '../db/mongo.ts';
import {
  ChargeValidationError,
  PAPER_CAPITAL_MAX,
  PAPER_CAPITAL_MIN,
  calculateSegmentChargesPaise,
  cloneBrokerageConfig,
  getDefaultBrokerageConfig,
  majorToPaise,
  paiseToMajor,
  priceToPaise,
  sanitizeAccountName,
  sanitizeBrokerageConfig,
  sanitizeStartingCapitalPaise,
  type BrokerageConfig,
  type OrderChargeBreakdownPaise,
  type PaperCurrency,
  type TradeSegment,
} from './paperCharges.ts';
import {
  USER_RESOURCE_LIMITS,
  UserQuotaError,
  assertWithinUserLimit,
} from './userStore.ts';

export type { PaperCurrency, TradeSegment, BrokerageConfig, OrderChargeBreakdownPaise };
export type PaperOrderSide = 'buy' | 'sell';
export type PaperOrderType = 'market' | 'limit';
export type PaperOrderStatus = 'open' | 'filled' | 'cancelled';
export type PaperFundTxnType = 'initial' | 'deposit' | 'withdrawal' | 'reset';

export interface PaperPosition {
  symbol: string;
  segment: TradeSegment;
  side: 'long' | 'short';
  quantity: number;
  avgPricePaise: number;
  avgPrice: number;
  entryChargesPaise: number;
  stopLossPaise: number | null;
  stopLoss: number | null;
  takeProfitPaise: number | null;
  takeProfit: number | null;
  openedAt: string;
}

export interface PaperOrder {
  id: string;
  accountId: string;
  currency: PaperCurrency;
  symbol: string;
  segment: TradeSegment;
  side: PaperOrderSide;
  orderType: PaperOrderType;
  quantity: number;
  requestedPricePaise: number;
  requestedPrice: number;
  filledPricePaise: number | null;
  filledPrice: number | null;
  status: PaperOrderStatus;
  grossPnlPaise: number;
  charges: OrderChargeBreakdownPaise;
  netPnlPaise: number;
  realizedPnl: number; // Net realized P&L in major units for display
  stopLossPaise: number | null;
  stopLoss: number | null;
  takeProfitPaise: number | null;
  takeProfit: number | null;
  note?: string;
  createdAt: string;
  filledAt: string | null;
}

export interface PaperFundTransaction {
  id: string;
  accountId: string;
  type: PaperFundTxnType;
  amountPaise: number;
  amount: number;
  balanceAfterPaise: number;
  balanceAfter: number;
  note?: string;
  createdAt: string;
}

export interface PaperAccountArchive {
  id: string;
  accountId: string;
  accountName: string;
  currency: PaperCurrency;
  startingCapitalPaise: number;
  netDepositedPaise: number;
  endingCashPaise: number;
  realizedGrossPnlPaise: number;
  totalChargesPaise: number;
  realizedNetPnlPaise: number;
  ordersCount: number;
  positionsCount: number;
  newStartingCapitalPaise: number;
  archivedAt: string;
}

export interface PaperAccountSummary {
  id: string;
  name: string;
  currency: PaperCurrency;
  startingCapitalPaise: number;
  netDepositedPaise: number;
  cashBalancePaise: number;
  realizedGrossPnlPaise: number;
  totalChargesPaise: number;
  realizedNetPnlPaise: number;
  initialBalance: number;
  cashBalance: number;
  realizedPnl: number;
  positionsCount: number;
  updatedAt: string;
}

export interface PaperAccountState {
  id: string;
  name: string;
  currency: PaperCurrency;
  startingCapitalPaise: number;
  netDepositedPaise: number;
  cashBalancePaise: number;
  realizedGrossPnlPaise: number;
  totalChargesPaise: number;
  realizedNetPnlPaise: number;
  // Derived display fields (major currency units)
  initialBalance: number;
  cashBalance: number;
  realizedPnl: number;
  brokerageConfig: BrokerageConfig;
  positions: PaperPosition[];
  orders: PaperOrder[];
  fundTransactions: PaperFundTransaction[];
  archives: PaperAccountArchive[];
  createdAt: string;
  updatedAt: string;
}

export const DEFAULT_PAPER_CAPITAL: Record<PaperCurrency, number> = {
  INR: 1_000_000,
  USD: 100_000,
};

export class PaperTradeError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'PaperTradeError';
    this.statusCode = statusCode;
  }
}

const QTY_EPSILON = 1e-7;

export function roundQty(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function isValidPaperCurrency(val: unknown): val is PaperCurrency {
  return val === 'INR' || val === 'USD';
}

export function isValidTradeSegment(val: unknown): val is TradeSegment {
  return val === 'intraday' || val === 'delivery';
}

export function isValidPaperSide(val: unknown): val is PaperOrderSide {
  return val === 'buy' || val === 'sell';
}

export function isValidPaperOrderType(val: unknown): val is PaperOrderType {
  return val === 'market' || val === 'limit';
}

export function isValidAccountId(id: string): boolean {
  if (!id || typeof id !== 'string') return false;
  if (isMongoConnected()) {
    return /^[a-f0-9]{24}$/i.test(id);
  }
  return /^[a-f0-9-]{8,64}$/i.test(id);
}

function isValidOrderId(id: string): boolean {
  return isValidAccountId(id);
}

export interface CorePaperAccountV2 {
  id: string;
  userId: string;
  name: string;
  currency: PaperCurrency;
  startingCapitalPaise: number;
  netDepositedPaise: number;
  cashBalancePaise: number;
  realizedGrossPnlPaise: number;
  totalChargesPaise: number;
  realizedNetPnlPaise: number;
  brokerageConfig: BrokerageConfig;
  positions: PaperPosition[];
  createdAt: string;
  updatedAt: string;
}

export interface FillExecutionInputV2 {
  symbol: string;
  segment: TradeSegment;
  side: PaperOrderSide;
  quantity: number;
  pricePaise: number;
  stopLossPaise?: number | null;
  takeProfitPaise?: number | null;
  nowIso?: string;
}

function formatMissingPaiseHint(neededPaise: number, availPaise: number, currency: PaperCurrency): string {
  const sym = currency === 'USD' ? '$' : '₹';
  const needed = (neededPaise / 100).toFixed(2);
  const avail = (availPaise / 100).toFixed(2);
  return `Insufficient cash balance (requires ${sym}${needed} including charges, available ${sym}${avail}).`;
}

export function applyOrderFillPaise(
  account: CorePaperAccountV2,
  fill: FillExecutionInputV2
): {
  nextAccount: CorePaperAccountV2;
  grossPnlPaise: number;
  charges: OrderChargeBreakdownPaise;
  netPnlPaise: number;
} {
  const symbol = fill.symbol.trim().toUpperCase();
  const qty = roundQty(fill.quantity);
  const pricePaise = Math.round(fill.pricePaise);
  const nowIso = fill.nowIso ?? new Date().toISOString();

  if (!Number.isFinite(qty) || qty <= QTY_EPSILON) {
    throw new PaperTradeError('Order quantity must be greater than zero.');
  }
  if (!Number.isSafeInteger(pricePaise) || pricePaise <= 0) {
    throw new PaperTradeError('Execution price must be a positive integer paise value.');
  }

  const segmentCfg =
    fill.segment === 'intraday'
      ? account.brokerageConfig.intraday
      : account.brokerageConfig.delivery;

  const charges = calculateSegmentChargesPaise({
    config: segmentCfg,
    side: fill.side,
    quantity: qty,
    pricePaise,
  });

  const positions = account.positions.map((p) => ({ ...p }));
  const existingIdx = positions.findIndex((p) => p.symbol === symbol);
  const existing = existingIdx >= 0 ? positions[existingIdx] : null;
  const orderDirection: 'long' | 'short' = fill.side === 'buy' ? 'long' : 'short';

  let cashBalancePaise = account.cashBalancePaise;
  let totalGrossPnlPaise = account.realizedGrossPnlPaise;
  let totalChargesPaise = account.totalChargesPaise + charges.totalChargesPaise;
  let tradeGrossPnlPaise = 0;

  if (!existing) {
    if (positions.length >= USER_RESOURCE_LIMITS.maxPaperPositions) {
      throw new PaperTradeError(
        `Maximum limit of ${USER_RESOURCE_LIMITS.maxPaperPositions} open positions reached.`,
        403
      );
    }
    const notionalPaise = Math.round(qty * pricePaise);
    const totalDebitPaise = notionalPaise + charges.totalChargesPaise;
    if (cashBalancePaise < totalDebitPaise) {
      throw new PaperTradeError(
        formatMissingPaiseHint(totalDebitPaise, cashBalancePaise, account.currency)
      );
    }
    cashBalancePaise = cashBalancePaise - totalDebitPaise;
    positions.unshift({
      symbol,
      segment: fill.segment,
      side: orderDirection,
      quantity: qty,
      avgPricePaise: pricePaise,
      avgPrice: paiseToMajor(pricePaise),
      entryChargesPaise: charges.totalChargesPaise,
      stopLossPaise: fill.stopLossPaise ?? null,
      stopLoss: fill.stopLossPaise !== undefined && fill.stopLossPaise !== null ? paiseToMajor(fill.stopLossPaise) : null,
      takeProfitPaise: fill.takeProfitPaise ?? null,
      takeProfit: fill.takeProfitPaise !== undefined && fill.takeProfitPaise !== null ? paiseToMajor(fill.takeProfitPaise) : null,
      openedAt: nowIso,
    });
  } else if (existing.side === orderDirection) {
    const notionalPaise = Math.round(qty * pricePaise);
    const totalDebitPaise = notionalPaise + charges.totalChargesPaise;
    if (cashBalancePaise < totalDebitPaise) {
      throw new PaperTradeError(
        formatMissingPaiseHint(totalDebitPaise, cashBalancePaise, account.currency)
      );
    }
    const nextQty = roundQty(existing.quantity + qty);
    const nextAvgPaise = Math.round(
      (existing.quantity * existing.avgPricePaise + qty * pricePaise) / nextQty
    );
    const nextSlPaise =
      fill.stopLossPaise !== undefined ? fill.stopLossPaise : existing.stopLossPaise;
    const nextTpPaise =
      fill.takeProfitPaise !== undefined ? fill.takeProfitPaise : existing.takeProfitPaise;

    cashBalancePaise = cashBalancePaise - totalDebitPaise;
    positions[existingIdx] = {
      ...existing,
      quantity: nextQty,
      avgPricePaise: nextAvgPaise,
      avgPrice: paiseToMajor(nextAvgPaise),
      entryChargesPaise: existing.entryChargesPaise + charges.totalChargesPaise,
      stopLossPaise: nextSlPaise,
      stopLoss: nextSlPaise !== null ? paiseToMajor(nextSlPaise) : null,
      takeProfitPaise: nextTpPaise,
      takeProfit: nextTpPaise !== null ? paiseToMajor(nextTpPaise) : null,
    };
  } else {
    const closeQty = roundQty(Math.min(existing.quantity, qty));
    const remQty = roundQty(qty - closeQty);
    const pnlPerUnitPaise =
      existing.side === 'long'
        ? pricePaise - existing.avgPricePaise
        : existing.avgPricePaise - pricePaise;
    tradeGrossPnlPaise = Math.round(pnlPerUnitPaise * closeQty);
    totalGrossPnlPaise = totalGrossPnlPaise + tradeGrossPnlPaise;

    const releasePrincipalPaise = Math.round(closeQty * existing.avgPricePaise);
    const cashAfterClose =
      cashBalancePaise + releasePrincipalPaise + tradeGrossPnlPaise - charges.totalChargesPaise;

    if (remQty <= QTY_EPSILON) {
      if (cashAfterClose < 0) {
        throw new PaperTradeError(
          formatMissingPaiseHint(
            charges.totalChargesPaise,
            Math.max(0, cashBalancePaise + releasePrincipalPaise + tradeGrossPnlPaise),
            account.currency
          )
        );
      }
      cashBalancePaise = cashAfterClose;
      const leftoverQty = roundQty(existing.quantity - closeQty);
      if (leftoverQty <= QTY_EPSILON) {
        positions.splice(existingIdx, 1);
      } else {
        positions[existingIdx] = {
          ...existing,
          quantity: leftoverQty,
        };
      }
    } else {
      const reverseCostPaise = Math.round(remQty * pricePaise);
      if (cashAfterClose < reverseCostPaise) {
        throw new PaperTradeError(
          formatMissingPaiseHint(reverseCostPaise, Math.max(0, cashAfterClose), account.currency)
        );
      }
      cashBalancePaise = cashAfterClose - reverseCostPaise;
      positions[existingIdx] = {
        symbol,
        segment: fill.segment,
        side: orderDirection,
        quantity: remQty,
        avgPricePaise: pricePaise,
        avgPrice: paiseToMajor(pricePaise),
        entryChargesPaise: 0,
        stopLossPaise: fill.stopLossPaise ?? null,
        stopLoss:
          fill.stopLossPaise !== undefined && fill.stopLossPaise !== null
            ? paiseToMajor(fill.stopLossPaise)
            : null,
        takeProfitPaise: fill.takeProfitPaise ?? null,
        takeProfit:
          fill.takeProfitPaise !== undefined && fill.takeProfitPaise !== null
            ? paiseToMajor(fill.takeProfitPaise)
            : null,
        openedAt: nowIso,
      };
    }
  }

  const tradeNetPnlPaise = tradeGrossPnlPaise - charges.totalChargesPaise;
  const realizedNetPnlPaise = totalGrossPnlPaise - totalChargesPaise;

  return {
    nextAccount: {
      ...account,
      cashBalancePaise,
      realizedGrossPnlPaise: totalGrossPnlPaise,
      totalChargesPaise,
      realizedNetPnlPaise,
      positions,
      updatedAt: nowIso,
    },
    grossPnlPaise: tradeGrossPnlPaise,
    charges,
    netPnlPaise: tradeNetPnlPaise,
  };
}

interface MemUserPaperStore {
  accounts: CorePaperAccountV2[];
  ordersByAccount: Map<string, PaperOrder[]>;
  fundTxnsByAccount: Map<string, PaperFundTransaction[]>;
  archivesByAccount: Map<string, PaperAccountArchive[]>;
}

const memV2Store = new Map<string, MemUserPaperStore>();

function getMemUserStore(userId: string): MemUserPaperStore {
  let bucket = memV2Store.get(userId);
  if (!bucket) {
    bucket = {
      accounts: [],
      ordersByAccount: new Map(),
      fundTxnsByAccount: new Map(),
      archivesByAccount: new Map(),
    };
    memV2Store.set(userId, bucket);
  }
  return bucket;
}

function safeBrokerageFromRaw(raw: unknown): BrokerageConfig {
  try {
    return sanitizeBrokerageConfig(raw);
  } catch {
    return getDefaultBrokerageConfig();
  }
}

function mapAccountDoc(doc: PaperAccountV2Document): CorePaperAccountV2 {
  return {
    id: String(doc._id),
    userId: doc.userId,
    name: doc.name,
    currency: doc.currency === 'USD' ? 'USD' : 'INR',
    startingCapitalPaise: doc.startingCapitalPaise,
    netDepositedPaise: doc.netDepositedPaise ?? 0,
    cashBalancePaise: doc.cashBalancePaise,
    realizedGrossPnlPaise: doc.realizedGrossPnlPaise ?? 0,
    totalChargesPaise: doc.totalChargesPaise ?? 0,
    realizedNetPnlPaise: doc.realizedNetPnlPaise ?? 0,
    brokerageConfig: safeBrokerageFromRaw(doc.brokerageConfig),
    positions: Array.isArray(doc.positions)
      ? doc.positions.map((p) => {
          const slPaise = typeof p.stopLossPaise === 'number' ? p.stopLossPaise : null;
          const tpPaise = typeof p.takeProfitPaise === 'number' ? p.takeProfitPaise : null;
          return {
            symbol: p.symbol,
            segment: p.segment === 'intraday' ? 'intraday' : 'delivery',
            side: p.side,
            quantity: p.quantity,
            avgPricePaise: p.avgPricePaise,
            avgPrice: paiseToMajor(p.avgPricePaise),
            entryChargesPaise: p.entryChargesPaise ?? 0,
            stopLossPaise: slPaise,
            stopLoss: slPaise !== null ? paiseToMajor(slPaise) : null,
            takeProfitPaise: tpPaise,
            takeProfit: tpPaise !== null ? paiseToMajor(tpPaise) : null,
            openedAt: p.openedAt ? new Date(p.openedAt).toISOString() : new Date().toISOString(),
          };
        })
      : [],
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : new Date().toISOString(),
  };
}

function mapOrderDoc(doc: PaperOrderV2Document): PaperOrder {
  const filledPaise = typeof doc.filledPricePaise === 'number' ? doc.filledPricePaise : null;
  const slPaise = typeof doc.stopLossPaise === 'number' ? doc.stopLossPaise : null;
  const tpPaise = typeof doc.takeProfitPaise === 'number' ? doc.takeProfitPaise : null;
  const netPnlPaise = doc.netPnlPaise ?? 0;

  return {
    id: String(doc._id),
    accountId: doc.accountId,
    currency: doc.currency === 'USD' ? 'USD' : 'INR',
    symbol: doc.symbol,
    segment: doc.segment === 'intraday' ? 'intraday' : 'delivery',
    side: doc.side,
    orderType: doc.orderType,
    quantity: doc.quantity,
    requestedPricePaise: doc.requestedPricePaise,
    requestedPrice: paiseToMajor(doc.requestedPricePaise),
    filledPricePaise: filledPaise,
    filledPrice: filledPaise !== null ? paiseToMajor(filledPaise) : null,
    status: doc.status,
    grossPnlPaise: doc.grossPnlPaise ?? 0,
    charges: doc.charges ?? {
      turnoverPaise: 0,
      brokeragePaise: 0,
      sttPaise: 0,
      exchangeTxnPaise: 0,
      gstPaise: 0,
      sebiPaise: 0,
      stampDutyPaise: 0,
      totalChargesPaise: 0,
    },
    netPnlPaise,
    realizedPnl: paiseToMajor(netPnlPaise),
    stopLossPaise: slPaise,
    stopLoss: slPaise !== null ? paiseToMajor(slPaise) : null,
    takeProfitPaise: tpPaise,
    takeProfit: tpPaise !== null ? paiseToMajor(tpPaise) : null,
    note: doc.note,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
    filledAt: doc.filledAt ? new Date(doc.filledAt).toISOString() : null,
  };
}

function mapFundTxnDoc(doc: PaperFundTxnDocument): PaperFundTransaction {
  return {
    id: String(doc._id),
    accountId: doc.accountId,
    type: doc.type,
    amountPaise: doc.amountPaise,
    amount: paiseToMajor(doc.amountPaise),
    balanceAfterPaise: doc.balanceAfterPaise,
    balanceAfter: paiseToMajor(doc.balanceAfterPaise),
    note: doc.note,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
  };
}

function mapArchiveDoc(doc: PaperAccountArchiveDocument): PaperAccountArchive {
  return {
    id: String(doc._id),
    accountId: doc.accountId,
    accountName: doc.accountName,
    currency: doc.currency === 'USD' ? 'USD' : 'INR',
    startingCapitalPaise: doc.startingCapitalPaise,
    netDepositedPaise: doc.netDepositedPaise,
    endingCashPaise: doc.endingCashPaise,
    realizedGrossPnlPaise: doc.realizedGrossPnlPaise,
    totalChargesPaise: doc.totalChargesPaise,
    realizedNetPnlPaise: doc.realizedNetPnlPaise,
    ordersCount: doc.ordersCount,
    positionsCount: doc.positionsCount,
    newStartingCapitalPaise: doc.newStartingCapitalPaise,
    archivedAt: doc.archivedAt ? new Date(doc.archivedAt).toISOString() : new Date().toISOString(),
  };
}

function toAccountSummary(core: CorePaperAccountV2): PaperAccountSummary {
  return {
    id: core.id,
    name: core.name,
    currency: core.currency,
    startingCapitalPaise: core.startingCapitalPaise,
    netDepositedPaise: core.netDepositedPaise,
    cashBalancePaise: core.cashBalancePaise,
    realizedGrossPnlPaise: core.realizedGrossPnlPaise,
    totalChargesPaise: core.totalChargesPaise,
    realizedNetPnlPaise: core.realizedNetPnlPaise,
    initialBalance: paiseToMajor(core.startingCapitalPaise),
    cashBalance: paiseToMajor(core.cashBalancePaise),
    realizedPnl: paiseToMajor(core.realizedNetPnlPaise),
    positionsCount: core.positions.length,
    updatedAt: core.updatedAt,
  };
}

async function createInitialDefaultAccount(userId: string): Promise<CorePaperAccountV2> {
  return createCoreAccount(userId, {
    name: 'Primary Paper Account',
    currency: 'INR',
    startingCapitalPaise: majorToPaise(DEFAULT_PAPER_CAPITAL.INR),
    brokerageConfig: getDefaultBrokerageConfig(),
  });
}

async function migrateLegacyMongoAccountsIfNeeded(userId: string): Promise<CorePaperAccountV2[]> {
  const legacyDocs = await PaperAccountModel.find({ userId }).lean();
  const migrated: CorePaperAccountV2[] = [];

  for (const legacy of legacyDocs) {
    const legacyOrders = await PaperOrderModel.find({ userId, currency: legacy.currency })
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    const hasActivity =
      legacyOrders.length > 0 ||
      legacy.positions.length > 0 ||
      legacy.realizedPnl !== 0 ||
      legacy.initialBalance !== DEFAULT_PAPER_CAPITAL[legacy.currency];

    if (!hasActivity && legacy.currency === 'USD') {
      continue;
    }

    const startPaise = Math.max(100_000, Math.round(legacy.initialBalance * 100));
    const cashPaise = Math.max(0, Math.round(legacy.cashBalance * 100));
    const grossPaise = Math.round((legacy.realizedPnl ?? 0) * 100);
    const createdDoc = await PaperAccountV2Model.create({
      userId,
      name: legacy.currency === 'INR' ? 'Primary INR Account' : 'Legacy USD Account',
      currency: legacy.currency,
      startingCapitalPaise: startPaise,
      netDepositedPaise: 0,
      cashBalancePaise: cashPaise,
      realizedGrossPnlPaise: grossPaise,
      totalChargesPaise: 0,
      realizedNetPnlPaise: grossPaise,
      brokerageConfig: getDefaultBrokerageConfig(),
      positions: legacy.positions.map((p) => ({
        symbol: p.symbol,
        segment: 'delivery',
        side: p.side,
        quantity: p.quantity,
        avgPricePaise: Math.max(1, Math.round(p.avgPrice * 100)),
        entryChargesPaise: 0,
        stopLossPaise: typeof p.stopLoss === 'number' ? Math.round(p.stopLoss * 100) : null,
        takeProfitPaise: typeof p.takeProfit === 'number' ? Math.round(p.takeProfit * 100) : null,
        openedAt: p.openedAt ? new Date(p.openedAt) : new Date(),
      })),
    });

    const accountId = String(createdDoc._id);
    await PaperFundTxnModel.create({
      userId,
      accountId,
      type: 'initial',
      amountPaise: startPaise,
      balanceAfterPaise: startPaise,
      note: 'Migrated starting capital',
      createdAt: createdDoc.createdAt,
    });

    if (legacyOrders.length > 0) {
      await PaperOrderV2Model.insertMany(
        legacyOrders.map((o) => {
          const reqPaise = Math.max(1, Math.round(o.requestedPrice * 100));
          const fillPaise = typeof o.filledPrice === 'number' ? Math.round(o.filledPrice * 100) : null;
          const pnlPaise = Math.round((o.realizedPnl ?? 0) * 100);
          return {
            userId,
            accountId,
            currency: o.currency,
            symbol: o.symbol,
            segment: 'delivery',
            side: o.side,
            orderType: o.orderType,
            quantity: o.quantity,
            requestedPricePaise: reqPaise,
            filledPricePaise: fillPaise,
            status: o.status,
            grossPnlPaise: pnlPaise,
            charges: {
              turnoverPaise: fillPaise ? Math.round(o.quantity * fillPaise) : 0,
              brokeragePaise: 0,
              sttPaise: 0,
              exchangeTxnPaise: 0,
              gstPaise: 0,
              sebiPaise: 0,
              stampDutyPaise: 0,
              totalChargesPaise: 0,
            },
            netPnlPaise: pnlPaise,
            stopLossPaise: typeof o.stopLoss === 'number' ? Math.round(o.stopLoss * 100) : null,
            takeProfitPaise: typeof o.takeProfit === 'number' ? Math.round(o.takeProfit * 100) : null,
            note: o.note,
            filledAt: o.filledAt ?? null,
            createdAt: o.createdAt,
            updatedAt: o.updatedAt,
          };
        })
      );
    }

    migrated.push(mapAccountDoc(createdDoc.toObject()));
  }

  return migrated;
}

async function listCoreAccounts(userId: string): Promise<CorePaperAccountV2[]> {
  if (isMongoConnected()) {
    const docs = await PaperAccountV2Model.find({ userId }).sort({ createdAt: 1 }).lean();
    if (docs.length > 0) {
      return docs.map(mapAccountDoc);
    }
    const migrated = await migrateLegacyMongoAccountsIfNeeded(userId);
    if (migrated.length > 0) {
      return migrated;
    }
    const initial = await createInitialDefaultAccount(userId);
    return [initial];
  }

  const bucket = getMemUserStore(userId);
  if (bucket.accounts.length === 0) {
    const initial = await createInitialDefaultAccount(userId);
    return [initial];
  }
  return bucket.accounts.map((a) => ({
    ...a,
    brokerageConfig: cloneBrokerageConfig(a.brokerageConfig),
    positions: a.positions.map((p) => ({ ...p })),
  }));
}

async function getOwnedCoreAccount(userId: string, accountId: string): Promise<CorePaperAccountV2> {
  if (!isValidAccountId(accountId)) {
    throw new PaperTradeError('Invalid paper account identifier.', 400);
  }

  if (isMongoConnected()) {
    const doc = await PaperAccountV2Model.findOne({ _id: accountId, userId }).lean();
    if (!doc) {
      throw new PaperTradeError('Paper account not found.', 404);
    }
    return mapAccountDoc(doc);
  }

  const bucket = getMemUserStore(userId);
  const found = bucket.accounts.find((a) => a.id === accountId && a.userId === userId);
  if (!found) {
    throw new PaperTradeError('Paper account not found.', 404);
  }
  return {
    ...found,
    brokerageConfig: cloneBrokerageConfig(found.brokerageConfig),
    positions: found.positions.map((p) => ({ ...p })),
  };
}

async function createCoreAccount(
  userId: string,
  params: {
    name: string;
    currency: PaperCurrency;
    startingCapitalPaise: number;
    brokerageConfig: BrokerageConfig;
  }
): Promise<CorePaperAccountV2> {
  const nowIso = new Date().toISOString();

  if (isMongoConnected()) {
    const count = await PaperAccountV2Model.countDocuments({ userId });
    assertWithinUserLimit('paper accounts', count, USER_RESOURCE_LIMITS.maxPaperAccounts);

    const doc = await PaperAccountV2Model.create({
      userId,
      name: params.name,
      currency: params.currency,
      startingCapitalPaise: params.startingCapitalPaise,
      netDepositedPaise: 0,
      cashBalancePaise: params.startingCapitalPaise,
      realizedGrossPnlPaise: 0,
      totalChargesPaise: 0,
      realizedNetPnlPaise: 0,
      brokerageConfig: cloneBrokerageConfig(params.brokerageConfig),
      positions: [],
    });

    const mapped = mapAccountDoc(doc.toObject());
    await PaperFundTxnModel.create({
      userId,
      accountId: mapped.id,
      type: 'initial',
      amountPaise: params.startingCapitalPaise,
      balanceAfterPaise: params.startingCapitalPaise,
      note: 'Initial starting capital',
      createdAt: new Date(nowIso),
    });
    return mapped;
  }

  const bucket = getMemUserStore(userId);
  assertWithinUserLimit(
    'paper accounts',
    bucket.accounts.length,
    USER_RESOURCE_LIMITS.maxPaperAccounts
  );

  const id = crypto.randomUUID();
  const core: CorePaperAccountV2 = {
    id,
    userId,
    name: params.name,
    currency: params.currency,
    startingCapitalPaise: params.startingCapitalPaise,
    netDepositedPaise: 0,
    cashBalancePaise: params.startingCapitalPaise,
    realizedGrossPnlPaise: 0,
    totalChargesPaise: 0,
    realizedNetPnlPaise: 0,
    brokerageConfig: cloneBrokerageConfig(params.brokerageConfig),
    positions: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  bucket.accounts.push(core);
  bucket.ordersByAccount.set(id, []);
  bucket.fundTxnsByAccount.set(id, [
    {
      id: crypto.randomUUID(),
      accountId: id,
      type: 'initial',
      amountPaise: params.startingCapitalPaise,
      amount: paiseToMajor(params.startingCapitalPaise),
      balanceAfterPaise: params.startingCapitalPaise,
      balanceAfter: paiseToMajor(params.startingCapitalPaise),
      note: 'Initial starting capital',
      createdAt: nowIso,
    },
  ]);
  bucket.archivesByAccount.set(id, []);

  return {
    ...core,
    brokerageConfig: cloneBrokerageConfig(core.brokerageConfig),
    positions: [],
  };
}

async function saveCoreAccount(userId: string, core: CorePaperAccountV2): Promise<void> {
  if (isMongoConnected()) {
    await PaperAccountV2Model.updateOne(
      { _id: core.id, userId },
      {
        $set: {
          name: core.name,
          startingCapitalPaise: core.startingCapitalPaise,
          netDepositedPaise: core.netDepositedPaise,
          cashBalancePaise: core.cashBalancePaise,
          realizedGrossPnlPaise: core.realizedGrossPnlPaise,
          totalChargesPaise: core.totalChargesPaise,
          realizedNetPnlPaise: core.realizedNetPnlPaise,
          brokerageConfig: cloneBrokerageConfig(core.brokerageConfig),
          positions: core.positions.map((p) => ({
            symbol: p.symbol,
            segment: p.segment,
            side: p.side,
            quantity: p.quantity,
            avgPricePaise: p.avgPricePaise,
            entryChargesPaise: p.entryChargesPaise,
            stopLossPaise: p.stopLossPaise,
            takeProfitPaise: p.takeProfitPaise,
            openedAt: new Date(p.openedAt),
          })),
          updatedAt: new Date(core.updatedAt),
        },
      }
    );
    return;
  }

  const bucket = getMemUserStore(userId);
  const idx = bucket.accounts.findIndex((a) => a.id === core.id && a.userId === userId);
  if (idx === -1) {
    throw new PaperTradeError('Paper account not found.', 404);
  }
  bucket.accounts[idx] = {
    ...core,
    brokerageConfig: cloneBrokerageConfig(core.brokerageConfig),
    positions: core.positions.map((p) => ({ ...p })),
  };
}

async function listOrdersForAccount(userId: string, accountId: string): Promise<PaperOrder[]> {
  if (isMongoConnected()) {
    const docs = await PaperOrderV2Model.find({ userId, accountId })
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    return docs.map(mapOrderDoc);
  }
  const bucket = getMemUserStore(userId);
  return (bucket.ordersByAccount.get(accountId) ?? []).slice(0, 200).map((o) => ({
    ...o,
    charges: { ...o.charges },
  }));
}

async function listFundTxnsForAccount(
  userId: string,
  accountId: string
): Promise<PaperFundTransaction[]> {
  if (isMongoConnected()) {
    const docs = await PaperFundTxnModel.find({ userId, accountId })
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    return docs.map(mapFundTxnDoc);
  }
  const bucket = getMemUserStore(userId);
  return (bucket.fundTxnsByAccount.get(accountId) ?? [])
    .slice(0, 200)
    .map((t) => ({ ...t }));
}

async function listArchivesForAccount(
  userId: string,
  accountId: string
): Promise<PaperAccountArchive[]> {
  if (isMongoConnected()) {
    const docs = await PaperAccountArchiveModel.find({ userId, accountId })
      .sort({ archivedAt: -1 })
      .limit(50)
      .lean();
    return docs.map(mapArchiveDoc);
  }
  const bucket = getMemUserStore(userId);
  return (bucket.archivesByAccount.get(accountId) ?? [])
    .slice(0, 50)
    .map((a) => ({ ...a }));
}

async function hydrateAccountState(core: CorePaperAccountV2): Promise<PaperAccountState> {
  const [orders, fundTransactions, archives] = await Promise.all([
    listOrdersForAccount(core.userId, core.id),
    listFundTxnsForAccount(core.userId, core.id),
    listArchivesForAccount(core.userId, core.id),
  ]);

  return {
    id: core.id,
    name: core.name,
    currency: core.currency,
    startingCapitalPaise: core.startingCapitalPaise,
    netDepositedPaise: core.netDepositedPaise,
    cashBalancePaise: core.cashBalancePaise,
    realizedGrossPnlPaise: core.realizedGrossPnlPaise,
    totalChargesPaise: core.totalChargesPaise,
    realizedNetPnlPaise: core.realizedNetPnlPaise,
    initialBalance: paiseToMajor(core.startingCapitalPaise),
    cashBalance: paiseToMajor(core.cashBalancePaise),
    realizedPnl: paiseToMajor(core.realizedNetPnlPaise),
    brokerageConfig: cloneBrokerageConfig(core.brokerageConfig),
    positions: core.positions,
    orders,
    fundTransactions,
    archives,
    createdAt: core.createdAt,
    updatedAt: core.updatedAt,
  };
}

export async function listPaperAccountsForUser(userId: string): Promise<PaperAccountSummary[]> {
  const accounts = await listCoreAccounts(userId);
  return accounts.map(toAccountSummary);
}

export async function getPaperAccountDetailForUser(
  userId: string,
  accountId?: string
): Promise<{ accounts: PaperAccountSummary[]; activeAccount: PaperAccountState }> {
  const allAccounts = await listCoreAccounts(userId);
  let target: CorePaperAccountV2 | undefined;

  if (accountId) {
    target = allAccounts.find((a) => a.id === accountId);
    if (!target) {
      throw new PaperTradeError('Paper account not found.', 404);
    }
  } else {
    target = allAccounts[0];
  }

  const activeAccount = await hydrateAccountState(target);
  return {
    accounts: allAccounts.map(toAccountSummary),
    activeAccount,
  };
}

export async function createPaperAccountForUser(
  userId: string,
  input: {
    name: unknown;
    startingCapital: unknown;
    currency?: unknown;
    brokerageConfig?: unknown;
  }
): Promise<{ accounts: PaperAccountSummary[]; account: PaperAccountState }> {
  try {
    const cleanName = sanitizeAccountName(input.name);
    const startingCapitalPaise = sanitizeStartingCapitalPaise(input.startingCapital);
    const currency: PaperCurrency = isValidPaperCurrency(input.currency) ? input.currency : 'INR';
    const brokerageConfig =
      input.brokerageConfig !== undefined
        ? sanitizeBrokerageConfig(input.brokerageConfig)
        : getDefaultBrokerageConfig();

    const created = await createCoreAccount(userId, {
      name: cleanName,
      currency,
      startingCapitalPaise,
      brokerageConfig,
    });

    const allAccounts = await listCoreAccounts(userId);
    const hydrated = await hydrateAccountState(created);
    return {
      accounts: allAccounts.map(toAccountSummary),
      account: hydrated,
    };
  } catch (err) {
    if (err instanceof ChargeValidationError) {
      throw new PaperTradeError(err.message, 400);
    }
    throw err;
  }
}

export async function updatePaperAccountSettingsForUser(
  userId: string,
  accountId: string,
  input: {
    name?: unknown;
    brokerageConfig?: unknown;
  }
): Promise<{ accounts: PaperAccountSummary[]; account: PaperAccountState }> {
  const current = await getOwnedCoreAccount(userId, accountId);

  try {
    const nextName = input.name !== undefined ? sanitizeAccountName(input.name) : current.name;
    const nextBrokerage =
      input.brokerageConfig !== undefined
        ? sanitizeBrokerageConfig(input.brokerageConfig)
        : current.brokerageConfig;

    const updatedCore: CorePaperAccountV2 = {
      ...current,
      name: nextName,
      brokerageConfig: nextBrokerage,
      updatedAt: new Date().toISOString(),
    };

    await saveCoreAccount(userId, updatedCore);
    const [allAccounts, hydrated] = await Promise.all([
      listCoreAccounts(userId),
      hydrateAccountState(updatedCore),
    ]);

    return {
      accounts: allAccounts.map(toAccountSummary),
      account: hydrated,
    };
  } catch (err) {
    if (err instanceof ChargeValidationError) {
      throw new PaperTradeError(err.message, 400);
    }
    throw err;
  }
}

export async function adjustPaperAccountFundsForUser(
  userId: string,
  accountId: string,
  input: {
    type: unknown;
    amount: unknown;
    note?: unknown;
  }
): Promise<{ accounts: PaperAccountSummary[]; account: PaperAccountState }> {
  if (input.type !== 'deposit' && input.type !== 'withdrawal') {
    throw new PaperTradeError('Fund transaction type must be deposit or withdrawal.');
  }
  const type = input.type;

  if (typeof input.amount !== 'number' || !Number.isFinite(input.amount)) {
    throw new PaperTradeError('Fund amount must be a positive number.');
  }

  let amountPaise: number;
  try {
    amountPaise = majorToPaise(input.amount, 'Fund amount');
  } catch (err) {
    throw new PaperTradeError(
      err instanceof Error ? err.message : 'Invalid fund amount.'
    );
  }

  if (amountPaise < 100 || amountPaise > PAPER_CAPITAL_MAX * 100) {
    throw new PaperTradeError(
      `Fund transaction amount must be between 1 and ${PAPER_CAPITAL_MAX.toLocaleString()}.`
    );
  }

  const note =
    typeof input.note === 'string'
      ? input.note.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 140)
      : undefined;

  const current = await getOwnedCoreAccount(userId, accountId);

  let nextCashPaise = current.cashBalancePaise;
  let nextNetDepositedPaise = current.netDepositedPaise;

  if (type === 'deposit') {
    nextCashPaise = current.cashBalancePaise + amountPaise;
    nextNetDepositedPaise = current.netDepositedPaise + amountPaise;
    if (nextCashPaise > PAPER_CAPITAL_MAX * 1000) {
      throw new PaperTradeError('Account balance cannot exceed maximum simulation ceiling.');
    }
  } else {
    if (amountPaise > current.cashBalancePaise) {
      const sym = current.currency === 'USD' ? '$' : '₹';
      throw new PaperTradeError(
        `Insufficient cash balance to withdraw ${sym}${(amountPaise / 100).toFixed(2)}. Available cash is ${sym}${(current.cashBalancePaise / 100).toFixed(2)}.`
      );
    }
    nextCashPaise = current.cashBalancePaise - amountPaise;
    nextNetDepositedPaise = current.netDepositedPaise - amountPaise;
  }

  const nowIso = new Date().toISOString();
  // Explicitly preserve realizedGrossPnlPaise, totalChargesPaise, realizedNetPnlPaise untouched!
  const updatedCore: CorePaperAccountV2 = {
    ...current,
    cashBalancePaise: nextCashPaise,
    netDepositedPaise: nextNetDepositedPaise,
    updatedAt: nowIso,
  };

  await saveCoreAccount(userId, updatedCore);

  if (isMongoConnected()) {
    await PaperFundTxnModel.create({
      userId,
      accountId: current.id,
      type,
      amountPaise,
      balanceAfterPaise: nextCashPaise,
      note: note || (type === 'deposit' ? 'Funds added' : 'Funds withdrawn'),
      createdAt: new Date(nowIso),
    });
  } else {
    const bucket = getMemUserStore(userId);
    const list = bucket.fundTxnsByAccount.get(current.id) ?? [];
    const txn: PaperFundTransaction = {
      id: crypto.randomUUID(),
      accountId: current.id,
      type,
      amountPaise,
      amount: paiseToMajor(amountPaise),
      balanceAfterPaise: nextCashPaise,
      balanceAfter: paiseToMajor(nextCashPaise),
      note: note || (type === 'deposit' ? 'Funds added' : 'Funds withdrawn'),
      createdAt: nowIso,
    };
    bucket.fundTxnsByAccount.set(
      current.id,
      [txn, ...list].slice(0, USER_RESOURCE_LIMITS.maxPaperFundTxnsStored)
    );
  }

  const [allAccounts, hydrated] = await Promise.all([
    listCoreAccounts(userId),
    hydrateAccountState(updatedCore),
  ]);

  return {
    accounts: allAccounts.map(toAccountSummary),
    account: hydrated,
  };
}

export async function resetPaperAccountWithArchiveForUser(
  userId: string,
  accountId: string,
  input: {
    startingCapital: unknown;
    confirm: unknown;
  }
): Promise<{ accounts: PaperAccountSummary[]; account: PaperAccountState }> {
  if (input.confirm !== true) {
    throw new PaperTradeError('Explicit confirmation is required before resetting an account.');
  }

  let newStartingCapitalPaise: number;
  try {
    newStartingCapitalPaise = sanitizeStartingCapitalPaise(input.startingCapital);
  } catch (err) {
    throw new PaperTradeError(
      err instanceof Error
        ? err.message
        : `Starting capital must be between ${PAPER_CAPITAL_MIN.toLocaleString()} and ${PAPER_CAPITAL_MAX.toLocaleString()}.`
    );
  }

  const current = await getOwnedCoreAccount(userId, accountId);
  const [existingOrders, existingTxns] = await Promise.all([
    listOrdersForAccount(userId, accountId),
    listFundTxnsForAccount(userId, accountId),
  ]);

  const nowIso = new Date().toISOString();

  if (isMongoConnected()) {
    await PaperAccountArchiveModel.create({
      userId,
      accountId: current.id,
      accountName: current.name,
      currency: current.currency,
      startingCapitalPaise: current.startingCapitalPaise,
      netDepositedPaise: current.netDepositedPaise,
      endingCashPaise: current.cashBalancePaise,
      realizedGrossPnlPaise: current.realizedGrossPnlPaise,
      totalChargesPaise: current.totalChargesPaise,
      realizedNetPnlPaise: current.realizedNetPnlPaise,
      ordersCount: existingOrders.length,
      positionsCount: current.positions.length,
      ordersSnapshot: existingOrders.slice(0, 200),
      fundTxnsSnapshot: existingTxns.slice(0, 200),
      newStartingCapitalPaise,
      archivedAt: new Date(nowIso),
    });

    await Promise.all([
      PaperOrderV2Model.deleteMany({ userId, accountId: current.id }),
      PaperFundTxnModel.deleteMany({ userId, accountId: current.id }),
    ]);

    await PaperFundTxnModel.create({
      userId,
      accountId: current.id,
      type: 'reset',
      amountPaise: newStartingCapitalPaise,
      balanceAfterPaise: newStartingCapitalPaise,
      note: 'Account reset starting capital',
      createdAt: new Date(nowIso),
    });
  } else {
    const bucket = getMemUserStore(userId);
    const archives = bucket.archivesByAccount.get(current.id) ?? [];
    const archiveEntry: PaperAccountArchive = {
      id: crypto.randomUUID(),
      accountId: current.id,
      accountName: current.name,
      currency: current.currency,
      startingCapitalPaise: current.startingCapitalPaise,
      netDepositedPaise: current.netDepositedPaise,
      endingCashPaise: current.cashBalancePaise,
      realizedGrossPnlPaise: current.realizedGrossPnlPaise,
      totalChargesPaise: current.totalChargesPaise,
      realizedNetPnlPaise: current.realizedNetPnlPaise,
      ordersCount: existingOrders.length,
      positionsCount: current.positions.length,
      newStartingCapitalPaise,
      archivedAt: nowIso,
    };
    bucket.archivesByAccount.set(
      current.id,
      [archiveEntry, ...archives].slice(0, USER_RESOURCE_LIMITS.maxPaperArchivesStored)
    );
    bucket.ordersByAccount.set(current.id, []);
    bucket.fundTxnsByAccount.set(current.id, [
      {
        id: crypto.randomUUID(),
        accountId: current.id,
        type: 'reset',
        amountPaise: newStartingCapitalPaise,
        amount: paiseToMajor(newStartingCapitalPaise),
        balanceAfterPaise: newStartingCapitalPaise,
        balanceAfter: paiseToMajor(newStartingCapitalPaise),
        note: 'Account reset starting capital',
        createdAt: nowIso,
      },
    ]);
  }

  const resetCore: CorePaperAccountV2 = {
    ...current,
    startingCapitalPaise: newStartingCapitalPaise,
    netDepositedPaise: 0,
    cashBalancePaise: newStartingCapitalPaise,
    realizedGrossPnlPaise: 0,
    totalChargesPaise: 0,
    realizedNetPnlPaise: 0,
    positions: [],
    updatedAt: nowIso,
  };

  await saveCoreAccount(userId, resetCore);

  const [allAccounts, hydrated] = await Promise.all([
    listCoreAccounts(userId),
    hydrateAccountState(resetCore),
  ]);

  return {
    accounts: allAccounts.map(toAccountSummary),
    account: hydrated,
  };
}

// ---------- Order & Position Operations (scoped by accountId, fallback by currency) ----------

async function resolveAccountForCurrencyOrId(
  userId: string,
  accountId?: string,
  currency: PaperCurrency = 'INR'
): Promise<CorePaperAccountV2> {
  if (accountId) {
    return getOwnedCoreAccount(userId, accountId);
  }
  const all = await listCoreAccounts(userId);
  const matching = all.find((a) => a.currency === currency);
  if (matching) return matching;
  if (all.length > 0 && currency === 'INR') return all[0];
  return createCoreAccount(userId, {
    name: `${currency} Paper Account`,
    currency,
    startingCapitalPaise: majorToPaise(DEFAULT_PAPER_CAPITAL[currency]),
    brokerageConfig: getDefaultBrokerageConfig(),
  });
}

export async function getPaperState(
  userId: string,
  currency: PaperCurrency = 'INR',
  accountId?: string
): Promise<PaperAccountState> {
  const core = await resolveAccountForCurrencyOrId(userId, accountId, currency);
  return hydrateAccountState(core);
}

export async function placePaperOrder(
  userId: string,
  input: {
    accountId?: string;
    currency?: PaperCurrency;
    symbol: string;
    segment?: TradeSegment;
    side: PaperOrderSide;
    orderType: PaperOrderType;
    quantity: number;
    executionPrice: number | null;
    limitPrice?: number | null;
    stopLoss?: number | null;
    takeProfit?: number | null;
    note?: string;
  }
): Promise<{ account: PaperAccountState; order: PaperOrder }> {
  const currentAccount = await resolveAccountForCurrencyOrId(
    userId,
    input.accountId,
    input.currency ?? 'INR'
  );
  const segment: TradeSegment = input.segment === 'intraday' ? 'intraday' : 'delivery';
  const qty = roundQty(input.quantity);
  if (!Number.isFinite(qty) || qty <= QTY_EPSILON) {
    throw new PaperTradeError('Quantity must be greater than zero.');
  }

  const shouldFillImmediately =
    input.orderType === 'market' ||
    (input.orderType === 'limit' &&
      typeof input.limitPrice === 'number' &&
      typeof input.executionPrice === 'number' &&
      input.executionPrice > 0 &&
      ((input.side === 'buy' && input.limitPrice >= input.executionPrice) ||
        (input.side === 'sell' && input.limitPrice <= input.executionPrice)));

  const slPaise =
    typeof input.stopLoss === 'number' && Number.isFinite(input.stopLoss) && input.stopLoss > 0
      ? priceToPaise(input.stopLoss, 'Stop loss')
      : null;
  const tpPaise =
    typeof input.takeProfit === 'number' && Number.isFinite(input.takeProfit) && input.takeProfit > 0
      ? priceToPaise(input.takeProfit, 'Target')
      : null;

  const nowIso = new Date().toISOString();

  if (shouldFillImmediately) {
    const fillPricePaise =
      input.executionPrice && input.executionPrice > 0
        ? priceToPaise(input.executionPrice, 'Execution price')
        : null;
    if (!fillPricePaise) {
      throw new PaperTradeError('Current market price is unavailable for market execution.');
    }

    const { nextAccount, grossPnlPaise, charges, netPnlPaise } = applyOrderFillPaise(
      currentAccount,
      {
        symbol: input.symbol,
        segment,
        side: input.side,
        quantity: qty,
        pricePaise: fillPricePaise,
        stopLossPaise: slPaise,
        takeProfitPaise: tpPaise,
        nowIso,
      }
    );

    await saveCoreAccount(userId, nextAccount);

    const requestedPricePaise =
      input.orderType === 'limit' && input.limitPrice
        ? priceToPaise(input.limitPrice, 'Limit price')
        : fillPricePaise;

    let createdOrder: PaperOrder;
    if (isMongoConnected()) {
      const doc = await PaperOrderV2Model.create({
        userId,
        accountId: currentAccount.id,
        currency: currentAccount.currency,
        symbol: input.symbol,
        segment,
        side: input.side,
        orderType: input.orderType,
        quantity: qty,
        requestedPricePaise,
        filledPricePaise: fillPricePaise,
        status: 'filled',
        grossPnlPaise,
        charges,
        netPnlPaise,
        stopLossPaise: slPaise,
        takeProfitPaise: tpPaise,
        note: input.note,
        filledAt: new Date(nowIso),
      });
      createdOrder = mapOrderDoc(doc.toObject());
    } else {
      createdOrder = {
        id: crypto.randomUUID(),
        accountId: currentAccount.id,
        currency: currentAccount.currency,
        symbol: input.symbol,
        segment,
        side: input.side,
        orderType: input.orderType,
        quantity: qty,
        requestedPricePaise,
        requestedPrice: paiseToMajor(requestedPricePaise),
        filledPricePaise: fillPricePaise,
        filledPrice: paiseToMajor(fillPricePaise),
        status: 'filled',
        grossPnlPaise,
        charges,
        netPnlPaise,
        realizedPnl: paiseToMajor(netPnlPaise),
        stopLossPaise: slPaise,
        stopLoss: slPaise !== null ? paiseToMajor(slPaise) : null,
        takeProfitPaise: tpPaise,
        takeProfit: tpPaise !== null ? paiseToMajor(tpPaise) : null,
        note: input.note,
        createdAt: nowIso,
        filledAt: nowIso,
      };
      const bucket = getMemUserStore(userId);
      const prevOrders = bucket.ordersByAccount.get(currentAccount.id) ?? [];
      bucket.ordersByAccount.set(
        currentAccount.id,
        [createdOrder, ...prevOrders].slice(0, USER_RESOURCE_LIMITS.maxPaperOrdersStored)
      );
    }

    const account = await hydrateAccountState(nextAccount);
    return { account, order: createdOrder };
  }

  // Pending Limit Order
  const limitPricePaise =
    typeof input.limitPrice === 'number' && Number.isFinite(input.limitPrice) && input.limitPrice > 0
      ? priceToPaise(input.limitPrice, 'Limit price')
      : 0;
  if (!limitPricePaise) {
    throw new PaperTradeError('Limit price must be a positive number.');
  }

  const zeroCharges: OrderChargeBreakdownPaise = {
    turnoverPaise: 0,
    brokeragePaise: 0,
    sttPaise: 0,
    exchangeTxnPaise: 0,
    gstPaise: 0,
    sebiPaise: 0,
    stampDutyPaise: 0,
    totalChargesPaise: 0,
  };

  if (isMongoConnected()) {
    const openCount = await PaperOrderV2Model.countDocuments({
      userId,
      accountId: currentAccount.id,
      status: 'open',
    });
    assertWithinUserLimit(
      'open paper orders',
      openCount,
      USER_RESOURCE_LIMITS.maxPaperOpenOrders
    );

    const doc = await PaperOrderV2Model.create({
      userId,
      accountId: currentAccount.id,
      currency: currentAccount.currency,
      symbol: input.symbol,
      segment,
      side: input.side,
      orderType: 'limit',
      quantity: qty,
      requestedPricePaise: limitPricePaise,
      filledPricePaise: null,
      status: 'open',
      grossPnlPaise: 0,
      charges: zeroCharges,
      netPnlPaise: 0,
      stopLossPaise: slPaise,
      takeProfitPaise: tpPaise,
      note: input.note,
      filledAt: null,
    });
    const createdOrder = mapOrderDoc(doc.toObject());
    const account = await hydrateAccountState(currentAccount);
    return { account, order: createdOrder };
  }

  const bucket = getMemUserStore(userId);
  const existingOrders = bucket.ordersByAccount.get(currentAccount.id) ?? [];
  const openCount = existingOrders.filter((o) => o.status === 'open').length;
  assertWithinUserLimit(
    'open paper orders',
    openCount,
    USER_RESOURCE_LIMITS.maxPaperOpenOrders
  );

  const createdOrder: PaperOrder = {
    id: crypto.randomUUID(),
    accountId: currentAccount.id,
    currency: currentAccount.currency,
    symbol: input.symbol,
    segment,
    side: input.side,
    orderType: 'limit',
    quantity: qty,
    requestedPricePaise: limitPricePaise,
    requestedPrice: paiseToMajor(limitPricePaise),
    filledPricePaise: null,
    filledPrice: null,
    status: 'open',
    grossPnlPaise: 0,
    charges: zeroCharges,
    netPnlPaise: 0,
    realizedPnl: 0,
    stopLossPaise: slPaise,
    stopLoss: slPaise !== null ? paiseToMajor(slPaise) : null,
    takeProfitPaise: tpPaise,
    takeProfit: tpPaise !== null ? paiseToMajor(tpPaise) : null,
    note: input.note,
    createdAt: nowIso,
    filledAt: null,
  };
  bucket.ordersByAccount.set(
    currentAccount.id,
    [createdOrder, ...existingOrders].slice(0, USER_RESOURCE_LIMITS.maxPaperOrdersStored)
  );
  const account = await hydrateAccountState(currentAccount);
  return { account, order: createdOrder };
}

export async function fillLimitOrderForUser(
  userId: string,
  currencyOrAccountId: string,
  orderId: string,
  executionPrice: number
): Promise<{ account: PaperAccountState; order: PaperOrder }> {
  if (!isValidOrderId(orderId)) {
    throw new PaperTradeError('Invalid order identifier.');
  }
  const fillPricePaise = priceToPaise(executionPrice, 'Execution price');

  const currentAccount = isValidPaperCurrency(currencyOrAccountId)
    ? await resolveAccountForCurrencyOrId(userId, undefined, currencyOrAccountId)
    : await getOwnedCoreAccount(userId, currencyOrAccountId);

  const nowIso = new Date().toISOString();

  if (isMongoConnected()) {
    const doc = await PaperOrderV2Model.findOne({
      _id: orderId,
      userId,
      accountId: currentAccount.id,
    }).lean();
    if (!doc) {
      throw new PaperTradeError('Order not found.', 404);
    }
    if (doc.status !== 'open') {
      throw new PaperTradeError('Order is no longer open.', 409);
    }
    if (doc.side === 'buy' && fillPricePaise > doc.requestedPricePaise) {
      throw new PaperTradeError('Market price is above buy limit price.');
    }
    if (doc.side === 'sell' && fillPricePaise < doc.requestedPricePaise) {
      throw new PaperTradeError('Market price is below sell limit price.');
    }

    const { nextAccount, grossPnlPaise, charges, netPnlPaise } = applyOrderFillPaise(
      currentAccount,
      {
        symbol: doc.symbol,
        segment: doc.segment === 'intraday' ? 'intraday' : 'delivery',
        side: doc.side,
        quantity: doc.quantity,
        pricePaise: fillPricePaise,
        stopLossPaise: typeof doc.stopLossPaise === 'number' ? doc.stopLossPaise : null,
        takeProfitPaise: typeof doc.takeProfitPaise === 'number' ? doc.takeProfitPaise : null,
        nowIso,
      }
    );

    const updatedDoc = await PaperOrderV2Model.findOneAndUpdate(
      { _id: orderId, userId, accountId: currentAccount.id, status: 'open' },
      {
        $set: {
          status: 'filled',
          filledPricePaise: fillPricePaise,
          grossPnlPaise,
          charges,
          netPnlPaise,
          filledAt: new Date(nowIso),
        },
      },
      { new: true }
    ).lean();

    if (!updatedDoc) {
      throw new PaperTradeError('Order was already processed.', 409);
    }

    await saveCoreAccount(userId, nextAccount);
    const account = await hydrateAccountState(nextAccount);
    return { account, order: mapOrderDoc(updatedDoc) };
  }

  const bucket = getMemUserStore(userId);
  const orders = bucket.ordersByAccount.get(currentAccount.id) ?? [];
  const idx = orders.findIndex((o) => o.id === orderId);
  if (idx === -1) {
    throw new PaperTradeError('Order not found.', 404);
  }
  const order = orders[idx];
  if (order.status !== 'open') {
    throw new PaperTradeError('Order is no longer open.', 409);
  }
  if (order.side === 'buy' && fillPricePaise > order.requestedPricePaise) {
    throw new PaperTradeError('Market price is above buy limit price.');
  }
  if (order.side === 'sell' && fillPricePaise < order.requestedPricePaise) {
    throw new PaperTradeError('Market price is below sell limit price.');
  }

  const { nextAccount, grossPnlPaise, charges, netPnlPaise } = applyOrderFillPaise(
    currentAccount,
    {
      symbol: order.symbol,
      segment: order.segment,
      side: order.side,
      quantity: order.quantity,
      pricePaise: fillPricePaise,
      stopLossPaise: order.stopLossPaise,
      takeProfitPaise: order.takeProfitPaise,
      nowIso,
    }
  );

  const updatedOrder: PaperOrder = {
    ...order,
    status: 'filled',
    filledPricePaise: fillPricePaise,
    filledPrice: paiseToMajor(fillPricePaise),
    grossPnlPaise,
    charges,
    netPnlPaise,
    realizedPnl: paiseToMajor(netPnlPaise),
    filledAt: nowIso,
  };
  orders[idx] = updatedOrder;
  await saveCoreAccount(userId, nextAccount);
  const account = await hydrateAccountState(nextAccount);
  return { account, order: updatedOrder };
}

export async function cancelPaperOrderForUser(
  userId: string,
  currencyOrAccountId: string,
  orderId: string
): Promise<PaperAccountState> {
  if (!isValidOrderId(orderId)) {
    throw new PaperTradeError('Invalid order identifier.');
  }

  const currentAccount = isValidPaperCurrency(currencyOrAccountId)
    ? await resolveAccountForCurrencyOrId(userId, undefined, currencyOrAccountId)
    : await getOwnedCoreAccount(userId, currencyOrAccountId);

  if (isMongoConnected()) {
    const doc = await PaperOrderV2Model.findOneAndUpdate(
      { _id: orderId, userId, accountId: currentAccount.id, status: 'open' },
      { $set: { status: 'cancelled' } },
      { new: true }
    ).lean();
    if (!doc) {
      throw new PaperTradeError('Open order not found.', 404);
    }
    return hydrateAccountState(currentAccount);
  }

  const bucket = getMemUserStore(userId);
  const orders = bucket.ordersByAccount.get(currentAccount.id) ?? [];
  const idx = orders.findIndex((o) => o.id === orderId && o.status === 'open');
  if (idx === -1) {
    throw new PaperTradeError('Open order not found.', 404);
  }
  orders[idx] = { ...orders[idx], status: 'cancelled' };
  return hydrateAccountState(currentAccount);
}

export async function closePaperPositionForUser(
  userId: string,
  currencyOrAccountId: string,
  symbol: string,
  executionPrice: number,
  note?: string
): Promise<{ account: PaperAccountState; order: PaperOrder }> {
  const cleanSymbol = symbol.trim().toUpperCase();
  const currentAccount = isValidPaperCurrency(currencyOrAccountId)
    ? await resolveAccountForCurrencyOrId(userId, undefined, currencyOrAccountId)
    : await getOwnedCoreAccount(userId, currencyOrAccountId);
  const existing = currentAccount.positions.find((p) => p.symbol === cleanSymbol);
  if (!existing) {
    throw new PaperTradeError(`No open position found for ${cleanSymbol}.`, 404);
  }

  return placePaperOrder(userId, {
    accountId: currentAccount.id,
    currency: currentAccount.currency,
    symbol: cleanSymbol,
    segment: existing.segment,
    side: existing.side === 'long' ? 'sell' : 'buy',
    orderType: 'market',
    quantity: existing.quantity,
    executionPrice,
    note: note ?? 'Close position',
  });
}

export async function updatePositionProtectionForUser(
  userId: string,
  currencyOrAccountId: string,
  symbol: string,
  stopLoss: number | null,
  takeProfit: number | null
): Promise<PaperAccountState> {
  const cleanSymbol = symbol.trim().toUpperCase();
  const currentAccount = isValidPaperCurrency(currencyOrAccountId)
    ? await resolveAccountForCurrencyOrId(userId, undefined, currencyOrAccountId)
    : await getOwnedCoreAccount(userId, currencyOrAccountId);
  const idx = currentAccount.positions.findIndex((p) => p.symbol === cleanSymbol);
  if (idx === -1) {
    throw new PaperTradeError(`No open position found for ${cleanSymbol}.`, 404);
  }

  const slPaise = stopLoss !== null ? priceToPaise(stopLoss, 'Stop loss') : null;
  const tpPaise = takeProfit !== null ? priceToPaise(takeProfit, 'Target') : null;

  const updatedPositions = currentAccount.positions.map((p, i) =>
    i === idx
      ? {
          ...p,
          stopLossPaise: slPaise,
          stopLoss: slPaise !== null ? paiseToMajor(slPaise) : null,
          takeProfitPaise: tpPaise,
          takeProfit: tpPaise !== null ? paiseToMajor(tpPaise) : null,
        }
      : p
  );

  const nextCore: CorePaperAccountV2 = {
    ...currentAccount,
    positions: updatedPositions,
    updatedAt: new Date().toISOString(),
  };

  await saveCoreAccount(userId, nextCore);
  return hydrateAccountState(nextCore);
}

export async function resetPaperAccountForUser(
  userId: string,
  currencyOrAccountId: string,
  initialBalance?: number
): Promise<PaperAccountState> {
  const target = isValidPaperCurrency(currencyOrAccountId)
    ? await resolveAccountForCurrencyOrId(userId, undefined, currencyOrAccountId)
    : await getOwnedCoreAccount(userId, currencyOrAccountId);
  const cap =
    typeof initialBalance === 'number' && Number.isFinite(initialBalance)
      ? initialBalance
      : DEFAULT_PAPER_CAPITAL[target.currency];
  const res = await resetPaperAccountWithArchiveForUser(userId, target.id, {
    startingCapital: cap,
    confirm: true,
  });
  return res.account;
}
