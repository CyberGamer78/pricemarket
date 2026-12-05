import crypto from 'node:crypto';
import {
  PaperAccountModel,
  PaperOrderModel,
  type PaperAccountDocument,
  type PaperOrderDocument,
} from '../db/models.ts';
import { isMongoConnected } from '../db/mongo.ts';
import {
  USER_RESOURCE_LIMITS,
  assertWithinUserLimit,
} from './userStore.ts';

export type PaperCurrency = 'INR' | 'USD';
export type PaperOrderSide = 'buy' | 'sell';
export type PaperOrderType = 'market' | 'limit';
export type PaperOrderStatus = 'open' | 'filled' | 'cancelled';

export interface PaperPosition {
  symbol: string;
  side: 'long' | 'short';
  quantity: number;
  avgPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  openedAt: string;
}

export interface PaperOrder {
  id: string;
  currency: PaperCurrency;
  symbol: string;
  side: PaperOrderSide;
  orderType: PaperOrderType;
  quantity: number;
  requestedPrice: number;
  filledPrice: number | null;
  status: PaperOrderStatus;
  realizedPnl: number;
  stopLoss: number | null;
  takeProfit: number | null;
  note?: string;
  createdAt: string;
  filledAt: string | null;
}

export interface PaperAccountState {
  currency: PaperCurrency;
  initialBalance: number;
  cashBalance: number;
  realizedPnl: number;
  positions: PaperPosition[];
  orders: PaperOrder[];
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

export function roundMoney(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function isValidPaperCurrency(val: unknown): val is PaperCurrency {
  return val === 'INR' || val === 'USD';
}

export function isValidPaperSide(val: unknown): val is PaperOrderSide {
  return val === 'buy' || val === 'sell';
}

export function isValidPaperOrderType(val: unknown): val is PaperOrderType {
  return val === 'market' || val === 'limit';
}

function isValidOrderId(id: string): boolean {
  if (isMongoConnected()) {
    return /^[a-f0-9]{24}$/i.test(id);
  }
  return /^[a-f0-9-]{8,64}$/i.test(id);
}

interface CorePaperAccount {
  currency: PaperCurrency;
  initialBalance: number;
  cashBalance: number;
  realizedPnl: number;
  positions: PaperPosition[];
  updatedAt: string;
}

export interface FillExecutionInput {
  symbol: string;
  side: PaperOrderSide;
  quantity: number;
  price: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  nowIso?: string;
}

export function applyOrderFill(
  account: CorePaperAccount,
  fill: FillExecutionInput
): {
  nextAccount: CorePaperAccount;
  realizedPnl: number;
} {
  const symbol = fill.symbol.trim().toUpperCase();
  const qty = roundQty(fill.quantity);
  const price = roundMoney(fill.price);
  const nowIso = fill.nowIso ?? new Date().toISOString();

  if (!Number.isFinite(qty) || qty <= QTY_EPSILON) {
    throw new PaperTradeError('Order quantity must be greater than zero.');
  }
  if (!Number.isFinite(price) || price <= 0) {
    throw new PaperTradeError('Execution price must be a positive number.');
  }

  const positions = account.positions.map((p) => ({ ...p }));
  const existingIdx = positions.findIndex((p) => p.symbol === symbol);
  const existing = existingIdx >= 0 ? positions[existingIdx] : null;
  const orderDirection: 'long' | 'short' = fill.side === 'buy' ? 'long' : 'short';

  let cashBalance = account.cashBalance;
  let totalRealizedPnl = account.realizedPnl;
  let tradeRealizedPnl = 0;

  if (!existing) {
    if (positions.length >= USER_RESOURCE_LIMITS.maxPaperPositions) {
      throw new PaperTradeError(
        `Maximum limit of ${USER_RESOURCE_LIMITS.maxPaperPositions} open positions reached.`,
        403
      );
    }
    const requiredCash = roundMoney(qty * price);
    if (cashBalance + 1e-6 < requiredCash) {
      throw new PaperTradeError('Insufficient cash balance for this order.');
    }
    cashBalance = Math.max(0, roundMoney(cashBalance - requiredCash));
    positions.unshift({
      symbol,
      side: orderDirection,
      quantity: qty,
      avgPrice: price,
      stopLoss: fill.stopLoss ?? null,
      takeProfit: fill.takeProfit ?? null,
      openedAt: nowIso,
    });
  } else if (existing.side === orderDirection) {
    const requiredCash = roundMoney(qty * price);
    if (cashBalance + 1e-6 < requiredCash) {
      throw new PaperTradeError('Insufficient cash balance to add to position.');
    }
    const nextQty = roundQty(existing.quantity + qty);
    const nextAvg = roundMoney(
      (existing.quantity * existing.avgPrice + qty * price) / nextQty
    );
    cashBalance = Math.max(0, roundMoney(cashBalance - requiredCash));
    positions[existingIdx] = {
      ...existing,
      quantity: nextQty,
      avgPrice: nextAvg,
      stopLoss: fill.stopLoss !== undefined ? fill.stopLoss : existing.stopLoss,
      takeProfit: fill.takeProfit !== undefined ? fill.takeProfit : existing.takeProfit,
    };
  } else {
    const closeQty = roundQty(Math.min(existing.quantity, qty));
    const remQty = roundQty(qty - closeQty);
    const pnlPerUnit =
      existing.side === 'long' ? price - existing.avgPrice : existing.avgPrice - price;
    tradeRealizedPnl = roundMoney(pnlPerUnit * closeQty);
    totalRealizedPnl = roundMoney(totalRealizedPnl + tradeRealizedPnl);

    const releaseCash = roundMoney(closeQty * existing.avgPrice + tradeRealizedPnl);
    const cashAfterClose = Math.max(0, roundMoney(cashBalance + releaseCash));

    if (remQty <= QTY_EPSILON) {
      cashBalance = cashAfterClose;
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
      const reverseCost = roundMoney(remQty * price);
      if (cashAfterClose + 1e-6 < reverseCost) {
        throw new PaperTradeError('Insufficient cash balance to reverse position.');
      }
      cashBalance = Math.max(0, roundMoney(cashAfterClose - reverseCost));
      positions[existingIdx] = {
        symbol,
        side: orderDirection,
        quantity: remQty,
        avgPrice: price,
        stopLoss: fill.stopLoss ?? null,
        takeProfit: fill.takeProfit ?? null,
        openedAt: nowIso,
      };
    }
  }

  return {
    nextAccount: {
      currency: account.currency,
      initialBalance: account.initialBalance,
      cashBalance,
      realizedPnl: totalRealizedPnl,
      positions,
      updatedAt: nowIso,
    },
    realizedPnl: tradeRealizedPnl,
  };
}

interface MemPaperBucket {
  account: CorePaperAccount;
  orders: PaperOrder[];
}

const memPaperStore = new Map<string, MemPaperBucket>();

function memKey(userId: string, currency: PaperCurrency): string {
  return `${userId}:${currency}`;
}

function createDefaultCoreAccount(currency: PaperCurrency): CorePaperAccount {
  const cap = DEFAULT_PAPER_CAPITAL[currency];
  return {
    currency,
    initialBalance: cap,
    cashBalance: cap,
    realizedPnl: 0,
    positions: [],
    updatedAt: new Date().toISOString(),
  };
}

function mapAccountDoc(doc: PaperAccountDocument): CorePaperAccount {
  return {
    currency: doc.currency,
    initialBalance: doc.initialBalance,
    cashBalance: doc.cashBalance,
    realizedPnl: doc.realizedPnl ?? 0,
    positions: Array.isArray(doc.positions)
      ? doc.positions.map((p) => ({
          symbol: p.symbol,
          side: p.side,
          quantity: p.quantity,
          avgPrice: p.avgPrice,
          stopLoss: typeof p.stopLoss === 'number' ? p.stopLoss : null,
          takeProfit: typeof p.takeProfit === 'number' ? p.takeProfit : null,
          openedAt: p.openedAt ? new Date(p.openedAt).toISOString() : new Date().toISOString(),
        }))
      : [],
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : new Date().toISOString(),
  };
}

function mapOrderDoc(doc: PaperOrderDocument): PaperOrder {
  return {
    id: String(doc._id),
    currency: doc.currency,
    symbol: doc.symbol,
    side: doc.side,
    orderType: doc.orderType,
    quantity: doc.quantity,
    requestedPrice: doc.requestedPrice,
    filledPrice: typeof doc.filledPrice === 'number' ? doc.filledPrice : null,
    status: doc.status,
    realizedPnl: doc.realizedPnl ?? 0,
    stopLoss: typeof doc.stopLoss === 'number' ? doc.stopLoss : null,
    takeProfit: typeof doc.takeProfit === 'number' ? doc.takeProfit : null,
    note: doc.note,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
    filledAt: doc.filledAt ? new Date(doc.filledAt).toISOString() : null,
  };
}

async function getOrInitCoreAccount(
  userId: string,
  currency: PaperCurrency
): Promise<CorePaperAccount> {
  if (isMongoConnected()) {
    let doc = await PaperAccountModel.findOne({ userId, currency }).lean();
    if (!doc) {
      const cap = DEFAULT_PAPER_CAPITAL[currency];
      try {
        const created = await PaperAccountModel.create({
          userId,
          currency,
          initialBalance: cap,
          cashBalance: cap,
          realizedPnl: 0,
          positions: [],
          updatedAt: new Date(),
        });
        doc = created.toObject();
      } catch (err) {
        const code = (err as { code?: number } | null)?.code;
        if (code === 11000) {
          doc = await PaperAccountModel.findOne({ userId, currency }).lean();
        } else {
          throw err;
        }
      }
    }
    return doc ? mapAccountDoc(doc) : createDefaultCoreAccount(currency);
  }

  const key = memKey(userId, currency);
  let bucket = memPaperStore.get(key);
  if (!bucket) {
    bucket = {
      account: createDefaultCoreAccount(currency),
      orders: [],
    };
    memPaperStore.set(key, bucket);
  }
  return {
    ...bucket.account,
    positions: bucket.account.positions.map((p) => ({ ...p })),
  };
}

async function saveCoreAccount(userId: string, account: CorePaperAccount): Promise<void> {
  if (isMongoConnected()) {
    await PaperAccountModel.updateOne(
      { userId, currency: account.currency },
      {
        $set: {
          initialBalance: account.initialBalance,
          cashBalance: account.cashBalance,
          realizedPnl: account.realizedPnl,
          positions: account.positions.map((p) => ({
            symbol: p.symbol,
            side: p.side,
            quantity: p.quantity,
            avgPrice: p.avgPrice,
            stopLoss: p.stopLoss,
            takeProfit: p.takeProfit,
            openedAt: new Date(p.openedAt),
          })),
          updatedAt: new Date(account.updatedAt),
        },
      },
      { upsert: true }
    );
    return;
  }

  const key = memKey(userId, account.currency);
  const existing = memPaperStore.get(key);
  memPaperStore.set(key, {
    account: {
      ...account,
      positions: account.positions.map((p) => ({ ...p })),
    },
    orders: existing?.orders ?? [],
  });
}

async function listOrders(userId: string, currency: PaperCurrency): Promise<PaperOrder[]> {
  if (isMongoConnected()) {
    const docs = await PaperOrderModel.find({ userId, currency })
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
    return docs.map(mapOrderDoc);
  }

  const bucket = memPaperStore.get(memKey(userId, currency));
  return bucket ? bucket.orders.slice(0, 200).map((o) => ({ ...o })) : [];
}

export async function getPaperState(
  userId: string,
  currency: PaperCurrency
): Promise<PaperAccountState> {
  const account = await getOrInitCoreAccount(userId, currency);
  const orders = await listOrders(userId, currency);
  return {
    ...account,
    orders,
  };
}

export async function placePaperOrder(
  userId: string,
  input: {
    currency: PaperCurrency;
    symbol: string;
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
  const currentAccount = await getOrInitCoreAccount(userId, input.currency);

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

  const nowIso = new Date().toISOString();

  if (shouldFillImmediately) {
    const fillPrice =
      input.executionPrice && input.executionPrice > 0
        ? roundMoney(input.executionPrice)
        : null;
    if (!fillPrice) {
      throw new PaperTradeError('Current market price is unavailable for market execution.');
    }

    const { nextAccount, realizedPnl } = applyOrderFill(currentAccount, {
      symbol: input.symbol,
      side: input.side,
      quantity: qty,
      price: fillPrice,
      stopLoss: input.stopLoss ?? null,
      takeProfit: input.takeProfit ?? null,
      nowIso,
    });

    await saveCoreAccount(userId, nextAccount);

    const requestedPrice =
      input.orderType === 'limit' && input.limitPrice ? roundMoney(input.limitPrice) : fillPrice;

    let createdOrder: PaperOrder;
    if (isMongoConnected()) {
      const doc = await PaperOrderModel.create({
        userId,
        currency: input.currency,
        symbol: input.symbol,
        side: input.side,
        orderType: input.orderType,
        quantity: qty,
        requestedPrice,
        filledPrice: fillPrice,
        status: 'filled',
        realizedPnl,
        stopLoss: input.stopLoss ?? null,
        takeProfit: input.takeProfit ?? null,
        note: input.note,
        filledAt: new Date(nowIso),
      });
      createdOrder = mapOrderDoc(doc.toObject());
    } else {
      createdOrder = {
        id: crypto.randomUUID(),
        currency: input.currency,
        symbol: input.symbol,
        side: input.side,
        orderType: input.orderType,
        quantity: qty,
        requestedPrice,
        filledPrice: fillPrice,
        status: 'filled',
        realizedPnl,
        stopLoss: input.stopLoss ?? null,
        takeProfit: input.takeProfit ?? null,
        note: input.note,
        createdAt: nowIso,
        filledAt: nowIso,
      };
      const key = memKey(userId, input.currency);
      const bucket = memPaperStore.get(key)!;
      bucket.orders = [createdOrder, ...bucket.orders].slice(
        0,
        USER_RESOURCE_LIMITS.maxPaperOrdersStored
      );
    }

    const orders = await listOrders(userId, input.currency);
    return {
      account: { ...nextAccount, orders },
      order: createdOrder,
    };
  }

  // Pending Limit Order
  const limitPrice = typeof input.limitPrice === 'number' ? roundMoney(input.limitPrice) : 0;
  if (!Number.isFinite(limitPrice) || limitPrice <= 0) {
    throw new PaperTradeError('Limit price must be a positive number.');
  }

  if (isMongoConnected()) {
    const openCount = await PaperOrderModel.countDocuments({
      userId,
      currency: input.currency,
      status: 'open',
    });
    assertWithinUserLimit(
      'open paper orders',
      openCount,
      USER_RESOURCE_LIMITS.maxPaperOpenOrders
    );

    const doc = await PaperOrderModel.create({
      userId,
      currency: input.currency,
      symbol: input.symbol,
      side: input.side,
      orderType: 'limit',
      quantity: qty,
      requestedPrice: limitPrice,
      filledPrice: null,
      status: 'open',
      realizedPnl: 0,
      stopLoss: input.stopLoss ?? null,
      takeProfit: input.takeProfit ?? null,
      note: input.note,
      filledAt: null,
    });
    const createdOrder = mapOrderDoc(doc.toObject());
    const orders = await listOrders(userId, input.currency);
    return {
      account: { ...currentAccount, orders },
      order: createdOrder,
    };
  }

  const key = memKey(userId, input.currency);
  const bucket = memPaperStore.get(key)!;
  const openCount = bucket.orders.filter((o) => o.status === 'open').length;
  assertWithinUserLimit(
    'open paper orders',
    openCount,
    USER_RESOURCE_LIMITS.maxPaperOpenOrders
  );

  const createdOrder: PaperOrder = {
    id: crypto.randomUUID(),
    currency: input.currency,
    symbol: input.symbol,
    side: input.side,
    orderType: 'limit',
    quantity: qty,
    requestedPrice: limitPrice,
    filledPrice: null,
    status: 'open',
    realizedPnl: 0,
    stopLoss: input.stopLoss ?? null,
    takeProfit: input.takeProfit ?? null,
    note: input.note,
    createdAt: nowIso,
    filledAt: null,
  };
  bucket.orders = [createdOrder, ...bucket.orders].slice(
    0,
    USER_RESOURCE_LIMITS.maxPaperOrdersStored
  );
  return {
    account: { ...currentAccount, orders: bucket.orders.slice(0, 200) },
    order: createdOrder,
  };
}

export async function fillLimitOrderForUser(
  userId: string,
  currency: PaperCurrency,
  orderId: string,
  executionPrice: number
): Promise<{ account: PaperAccountState; order: PaperOrder }> {
  if (!isValidOrderId(orderId)) {
    throw new PaperTradeError('Invalid order identifier.');
  }

  const fillPrice = roundMoney(executionPrice);
  if (!Number.isFinite(fillPrice) || fillPrice <= 0) {
    throw new PaperTradeError('Invalid execution price.');
  }

  const currentAccount = await getOrInitCoreAccount(userId, currency);
  const nowIso = new Date().toISOString();

  if (isMongoConnected()) {
    const doc = await PaperOrderModel.findOne({ _id: orderId, userId, currency }).lean();
    if (!doc) {
      throw new PaperTradeError('Order not found.', 404);
    }
    if (doc.status !== 'open') {
      throw new PaperTradeError('Order is no longer open.', 409);
    }
    if (doc.side === 'buy' && fillPrice > doc.requestedPrice + 1e-6) {
      throw new PaperTradeError('Market price is above buy limit price.');
    }
    if (doc.side === 'sell' && fillPrice + 1e-6 < doc.requestedPrice) {
      throw new PaperTradeError('Market price is below sell limit price.');
    }

    const { nextAccount, realizedPnl } = applyOrderFill(currentAccount, {
      symbol: doc.symbol,
      side: doc.side,
      quantity: doc.quantity,
      price: fillPrice,
      stopLoss: typeof doc.stopLoss === 'number' ? doc.stopLoss : null,
      takeProfit: typeof doc.takeProfit === 'number' ? doc.takeProfit : null,
      nowIso,
    });

    const updatedDoc = await PaperOrderModel.findOneAndUpdate(
      { _id: orderId, userId, currency, status: 'open' },
      {
        $set: {
          status: 'filled',
          filledPrice: fillPrice,
          realizedPnl,
          filledAt: new Date(nowIso),
        },
      },
      { new: true }
    ).lean();

    if (!updatedDoc) {
      throw new PaperTradeError('Order was already processed.', 409);
    }

    await saveCoreAccount(userId, nextAccount);
    const orders = await listOrders(userId, currency);
    return {
      account: { ...nextAccount, orders },
      order: mapOrderDoc(updatedDoc),
    };
  }

  const key = memKey(userId, currency);
  const bucket = memPaperStore.get(key);
  const idx = bucket ? bucket.orders.findIndex((o) => o.id === orderId) : -1;
  if (!bucket || idx === -1) {
    throw new PaperTradeError('Order not found.', 404);
  }
  const order = bucket.orders[idx];
  if (order.status !== 'open') {
    throw new PaperTradeError('Order is no longer open.', 409);
  }
  if (order.side === 'buy' && fillPrice > order.requestedPrice + 1e-6) {
    throw new PaperTradeError('Market price is above buy limit price.');
  }
  if (order.side === 'sell' && fillPrice + 1e-6 < order.requestedPrice) {
    throw new PaperTradeError('Market price is below sell limit price.');
  }

  const { nextAccount, realizedPnl } = applyOrderFill(currentAccount, {
    symbol: order.symbol,
    side: order.side,
    quantity: order.quantity,
    price: fillPrice,
    stopLoss: order.stopLoss,
    takeProfit: order.takeProfit,
    nowIso,
  });

  const updatedOrder: PaperOrder = {
    ...order,
    status: 'filled',
    filledPrice: fillPrice,
    realizedPnl,
    filledAt: nowIso,
  };
  bucket.orders[idx] = updatedOrder;
  await saveCoreAccount(userId, nextAccount);

  return {
    account: { ...nextAccount, orders: bucket.orders.slice(0, 200) },
    order: updatedOrder,
  };
}

export async function cancelPaperOrderForUser(
  userId: string,
  currency: PaperCurrency,
  orderId: string
): Promise<PaperAccountState> {
  if (!isValidOrderId(orderId)) {
    throw new PaperTradeError('Invalid order identifier.');
  }

  if (isMongoConnected()) {
    const doc = await PaperOrderModel.findOneAndUpdate(
      { _id: orderId, userId, currency, status: 'open' },
      { $set: { status: 'cancelled' } },
      { new: true }
    ).lean();
    if (!doc) {
      throw new PaperTradeError('Open order not found.', 404);
    }
    return getPaperState(userId, currency);
  }

  const bucket = memPaperStore.get(memKey(userId, currency));
  const idx = bucket ? bucket.orders.findIndex((o) => o.id === orderId && o.status === 'open') : -1;
  if (!bucket || idx === -1) {
    throw new PaperTradeError('Open order not found.', 404);
  }
  bucket.orders[idx] = { ...bucket.orders[idx], status: 'cancelled' };
  return getPaperState(userId, currency);
}

export async function closePaperPositionForUser(
  userId: string,
  currency: PaperCurrency,
  symbol: string,
  executionPrice: number,
  note?: string
): Promise<{ account: PaperAccountState; order: PaperOrder }> {
  const cleanSymbol = symbol.trim().toUpperCase();
  const currentAccount = await getOrInitCoreAccount(userId, currency);
  const existing = currentAccount.positions.find((p) => p.symbol === cleanSymbol);
  if (!existing) {
    throw new PaperTradeError(`No open position found for ${cleanSymbol}.`, 404);
  }

  return placePaperOrder(userId, {
    currency,
    symbol: cleanSymbol,
    side: existing.side === 'long' ? 'sell' : 'buy',
    orderType: 'market',
    quantity: existing.quantity,
    executionPrice,
    note: note ?? 'Close position',
  });
}

export async function updatePositionProtectionForUser(
  userId: string,
  currency: PaperCurrency,
  symbol: string,
  stopLoss: number | null,
  takeProfit: number | null
): Promise<PaperAccountState> {
  const cleanSymbol = symbol.trim().toUpperCase();
  const currentAccount = await getOrInitCoreAccount(userId, currency);
  const idx = currentAccount.positions.findIndex((p) => p.symbol === cleanSymbol);
  if (idx === -1) {
    throw new PaperTradeError(`No open position found for ${cleanSymbol}.`, 404);
  }

  const updatedPositions = currentAccount.positions.map((p, i) =>
    i === idx
      ? {
          ...p,
          stopLoss: stopLoss !== null ? roundMoney(stopLoss) : null,
          takeProfit: takeProfit !== null ? roundMoney(takeProfit) : null,
        }
      : p
  );

  await saveCoreAccount(userId, {
    ...currentAccount,
    positions: updatedPositions,
    updatedAt: new Date().toISOString(),
  });

  return getPaperState(userId, currency);
}

export async function resetPaperAccountForUser(
  userId: string,
  currency: PaperCurrency,
  initialBalance?: number
): Promise<PaperAccountState> {
  const cap =
    typeof initialBalance === 'number' && Number.isFinite(initialBalance)
      ? roundMoney(initialBalance)
      : DEFAULT_PAPER_CAPITAL[currency];

  if (cap < 100 || cap > 1_000_000_000) {
    throw new PaperTradeError('Starting balance must be between 100 and 1,000,000,000.');
  }

  const nowIso = new Date().toISOString();
  const resetAccount: CorePaperAccount = {
    currency,
    initialBalance: cap,
    cashBalance: cap,
    realizedPnl: 0,
    positions: [],
    updatedAt: nowIso,
  };

  await saveCoreAccount(userId, resetAccount);

  if (isMongoConnected()) {
    await PaperOrderModel.deleteMany({ userId, currency });
  } else {
    memPaperStore.set(memKey(userId, currency), {
      account: resetAccount,
      orders: [],
    });
  }

  return {
    ...resetAccount,
    orders: [],
  };
}
