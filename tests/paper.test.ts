import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_PAPER_CAPITAL,
  PaperTradeError,
  applyOrderFill,
  cancelPaperOrderForUser,
  fillLimitOrderForUser,
  getPaperState,
  placePaperOrder,
  resetPaperAccountForUser,
  type PaperCurrency,
  type PaperPosition,
} from '../server/services/paperStore.ts';
import { formatPaperMoney } from '../src/lib/currency.ts';

test('applyOrderFill handles long open, average-in, partial close, and full close accurately', () => {
  let account: {
    currency: PaperCurrency;
    initialBalance: number;
    cashBalance: number;
    realizedPnl: number;
    positions: PaperPosition[];
    updatedAt: string;
  } = {
    currency: 'INR',
    initialBalance: DEFAULT_PAPER_CAPITAL.INR,
    cashBalance: DEFAULT_PAPER_CAPITAL.INR,
    realizedPnl: 0,
    positions: [],
    updatedAt: new Date().toISOString(),
  };

  // Buy 10 @ 1000 => cash 990,000
  const step1 = applyOrderFill(account, {
    symbol: 'RELIANCE.NS',
    side: 'buy',
    quantity: 10,
    price: 1000,
  });
  account = step1.nextAccount;
  assert.equal(account.cashBalance, 990_000);
  assert.equal(account.positions.length, 1);
  assert.equal(account.positions[0].avgPrice, 1000);

  // Add 10 @ 1200 => avg 1100, qty 20, cash 978,000
  const step2 = applyOrderFill(account, {
    symbol: 'RELIANCE.NS',
    side: 'buy',
    quantity: 10,
    price: 1200,
  });
  account = step2.nextAccount;
  assert.equal(account.cashBalance, 978_000);
  assert.equal(account.positions[0].quantity, 20);
  assert.equal(account.positions[0].avgPrice, 1100);

  // Partial sell 5 @ 1300 => realized = (1300 - 1100)*5 = +1000, cash += 6500 => 984,500
  const step3 = applyOrderFill(account, {
    symbol: 'RELIANCE.NS',
    side: 'sell',
    quantity: 5,
    price: 1300,
  });
  account = step3.nextAccount;
  assert.equal(step3.realizedPnl, 1000);
  assert.equal(account.realizedPnl, 1000);
  assert.equal(account.cashBalance, 984_500);
  assert.equal(account.positions[0].quantity, 15);

  // Close remaining 15 @ 1100 => realized 0, cash += 16,500 => 1,001,000
  const step4 = applyOrderFill(account, {
    symbol: 'RELIANCE.NS',
    side: 'sell',
    quantity: 15,
    price: 1100,
  });
  account = step4.nextAccount;
  assert.equal(step4.realizedPnl, 0);
  assert.equal(account.cashBalance, 1_001_000);
  assert.equal(account.positions.length, 0);
});

test('applyOrderFill handles short entry, cover, and reversal flip', () => {
  let account: {
    currency: PaperCurrency;
    initialBalance: number;
    cashBalance: number;
    realizedPnl: number;
    positions: PaperPosition[];
    updatedAt: string;
  } = {
    currency: 'USD',
    initialBalance: DEFAULT_PAPER_CAPITAL.USD,
    cashBalance: DEFAULT_PAPER_CAPITAL.USD,
    realizedPnl: 0,
    positions: [],
    updatedAt: new Date().toISOString(),
  };

  // Short 10 AAPL @ 200 => cash 98,000
  const s1 = applyOrderFill(account, {
    symbol: 'AAPL',
    side: 'sell',
    quantity: 10,
    price: 200,
  });
  account = s1.nextAccount;
  assert.equal(account.cashBalance, 98_000);
  assert.equal(account.positions[0].side, 'short');

  // Buy 15 @ 180 => covers 10 (+200 realized, +2200 cash -> 100,200), flips long 5 @ 180 (-900 -> 99,300)
  const s2 = applyOrderFill(account, {
    symbol: 'AAPL',
    side: 'buy',
    quantity: 15,
    price: 180,
  });
  account = s2.nextAccount;
  assert.equal(s2.realizedPnl, 200);
  assert.equal(account.realizedPnl, 200);
  assert.equal(account.cashBalance, 99_300);
  assert.equal(account.positions.length, 1);
  assert.equal(account.positions[0].side, 'long');
  assert.equal(account.positions[0].quantity, 5);
  assert.equal(account.positions[0].avgPrice, 180);

  assert.throws(
    () =>
      applyOrderFill(account, {
        symbol: 'AAPL',
        side: 'buy',
        quantity: 10_000,
        price: 180,
      }),
    PaperTradeError
  );
});

test('paperStore supports separate INR and USD wallets, limit orders, cancel, and reset', async () => {
  const userId = `paper_test_${Date.now()}`;

  const inrInit = await getPaperState(userId, 'INR');
  assert.equal(inrInit.currency, 'INR');
  assert.equal(inrInit.cashBalance, 1_000_000);

  const usdInit = await getPaperState(userId, 'USD');
  assert.equal(usdInit.currency, 'USD');
  assert.equal(usdInit.cashBalance, 100_000);

  // Place resting Buy Limit below market
  const placed = await placePaperOrder(userId, {
    currency: 'INR',
    symbol: '^NSEI',
    side: 'buy',
    orderType: 'limit',
    quantity: 2,
    executionPrice: 24_500,
    limitPrice: 24_000,
  });
  assert.equal(placed.order.status, 'open');
  assert.equal(placed.account.positions.length, 0);

  // Fill when price drops to 23,950
  const filled = await fillLimitOrderForUser(userId, 'INR', placed.order.id, 23_950);
  assert.equal(filled.order.status, 'filled');
  assert.equal(filled.account.positions.length, 1);
  assert.equal(filled.account.cashBalance, 1_000_000 - 2 * 23_950);

  // Place another limit and cancel it
  const placed2 = await placePaperOrder(userId, {
    currency: 'INR',
    symbol: '^NSEI',
    side: 'sell',
    orderType: 'limit',
    quantity: 1,
    executionPrice: 24_000,
    limitPrice: 25_000,
  });
  const afterCancel = await cancelPaperOrderForUser(userId, 'INR', placed2.order.id);
  const cancelledOrder = afterCancel.orders.find((o) => o.id === placed2.order.id);
  assert.equal(cancelledOrder?.status, 'cancelled');

  // Reset INR wallet without affecting USD wallet
  const reset = await resetPaperAccountForUser(userId, 'INR', 500_000);
  assert.equal(reset.cashBalance, 500_000);
  assert.equal(reset.positions.length, 0);
  assert.equal(reset.orders.length, 0);

  const usdCheck = await getPaperState(userId, 'USD');
  assert.equal(usdCheck.cashBalance, 100_000);
});

test('formatPaperMoney formats INR (₹) with Indian locale and USD ($) with US locale', () => {
  assert.equal(formatPaperMoney(1_000_000, 'INR'), '₹10,00,000.00');
  assert.equal(formatPaperMoney(100_000, 'USD'), '$100,000.00');
  assert.equal(formatPaperMoney(-2500.5, 'INR', { signed: true }), '-₹2,500.50');
  assert.equal(formatPaperMoney(1250, 'USD', { signed: true }), '+$1,250.00');
});
