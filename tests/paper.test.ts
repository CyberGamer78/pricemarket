import assert from 'node:assert/strict';
import test from 'node:test';
import {
  INDIAN_BROKER_PRESETS,
  calcPercentOfPaise,
  calculateSegmentChargesPaise,
  cloneBrokerageConfig,
  getDefaultBrokerageConfig,
  majorToPaise,
  paiseToMajor,
  sanitizeStartingCapitalPaise,
} from '../server/services/paperCharges.ts';
import {
  PaperTradeError,
  adjustPaperAccountFundsForUser,
  applyOrderFillPaise,
  cancelPaperOrderForUser,
  createPaperAccountForUser,
  fillLimitOrderForUser,
  getPaperAccountDetailForUser,
  getPaperState,
  placePaperOrder,
  resetPaperAccountWithArchiveForUser,
  updatePaperAccountSettingsForUser,
  type CorePaperAccountV2,
} from '../server/services/paperStore.ts';
import { formatPaiseMoney, formatPaperMoney } from '../src/lib/currency.ts';

test('integer paise conversion and percentage math avoid floating-point drift', () => {
  assert.equal(majorToPaise(1000.25), 100_025);
  assert.equal(paiseToMajor(100_025), 1000.25);

  // ₹1,00,00,000 turnover = 1,000,000,000 paise; 0.0001% SEBI fee = ₹10.00 (1000 paise)
  assert.equal(calcPercentOfPaise(1_000_000_000, 0.0001), 1000);
  // ₹1,00,000 turnover = 10,000,000 paise; 0.025% STT = ₹25.00 (2500 paise)
  assert.equal(calcPercentOfPaise(10_000_000, 0.025), 2500);
});

test('brokerage models (none, flat, percentage, lower_of_flat_or_pct) and statutory charges calculate accurately', () => {
  const baseCfg = getDefaultBrokerageConfig().intraday;
  // Disable all statutory first to test pure brokerage models cleanly
  const pureCfg = {
    ...baseCfg,
    statutory: {
      stt: { enabled: false, ratePct: 0.025, applyOn: 'sell' as const },
      exchangeTxn: { enabled: false, ratePct: 0.00297, applyOn: 'both' as const },
      gst: { enabled: false, ratePct: 18, applyOn: 'both' as const },
      sebi: { enabled: false, ratePct: 0.0001, applyOn: 'both' as const },
      stampDuty: { enabled: false, ratePct: 0.003, applyOn: 'buy' as const },
    },
  };

  // 1. None
  const noneRes = calculateSegmentChargesPaise({
    config: { ...pureCfg, model: 'none' },
    side: 'buy',
    quantity: 100,
    pricePaise: 100_000, // ₹1,000
  });
  assert.equal(noneRes.brokeragePaise, 0);
  assert.equal(noneRes.totalChargesPaise, 0);

  // 2. Flat per order (₹20 = 2000 paise)
  const flatRes = calculateSegmentChargesPaise({
    config: { ...pureCfg, model: 'flat', flatPaise: 2000 },
    side: 'buy',
    quantity: 10,
    pricePaise: 10_000, // ₹100 -> turnover ₹1,000
  });
  assert.equal(flatRes.brokeragePaise, 2000);

  // 3. Percentage of turnover (0.05% of ₹1,00,000 = ₹50 = 5000 paise), optional cap ₹35
  const pctRes = calculateSegmentChargesPaise({
    config: { ...pureCfg, model: 'percentage', percentageRate: 0.05, capPaise: 0 },
    side: 'buy',
    quantity: 100,
    pricePaise: 100_000, // turnover ₹1,00,000
  });
  assert.equal(pctRes.brokeragePaise, 5000);

  const pctCappedRes = calculateSegmentChargesPaise({
    config: { ...pureCfg, model: 'percentage', percentageRate: 0.05, capPaise: 3500 },
    side: 'buy',
    quantity: 100,
    pricePaise: 100_000,
  });
  assert.equal(pctCappedRes.brokeragePaise, 3500);

  // 4. Lower of flat (₹20) or percentage (0.03%) with cap
  const smallTurnover = calculateSegmentChargesPaise({
    config: { ...pureCfg, model: 'lower_of_flat_or_pct', flatPaise: 2000, percentageRate: 0.03, capPaise: 2000 },
    side: 'buy',
    quantity: 10,
    pricePaise: 100_000, // turnover ₹10,000 -> 0.03% = ₹3.00 (300 paise) < ₹20
  });
  assert.equal(smallTurnover.brokeragePaise, 300);

  const largeTurnover = calculateSegmentChargesPaise({
    config: { ...pureCfg, model: 'lower_of_flat_or_pct', flatPaise: 2000, percentageRate: 0.03, capPaise: 2000 },
    side: 'buy',
    quantity: 200,
    pricePaise: 100_000, // turnover ₹2,00,000 -> 0.03% = ₹60 > ₹20 cap
  });
  assert.equal(largeTurnover.brokeragePaise, 2000);

  // 5. Full statutory breakdown including GST on brokerage + exchange charges
  const withStat = calculateSegmentChargesPaise({
    config: {
      ...baseCfg,
      model: 'flat',
      flatPaise: 2000,
      statutory: {
        stt: { enabled: true, ratePct: 0.025, applyOn: 'sell' },
        exchangeTxn: { enabled: true, ratePct: 0.01, applyOn: 'both' },
        gst: { enabled: true, ratePct: 18, applyOn: 'both' },
        sebi: { enabled: true, ratePct: 0.001, applyOn: 'both' },
        stampDuty: { enabled: true, ratePct: 0.01, applyOn: 'buy' },
      },
    },
    side: 'sell',
    quantity: 100,
    pricePaise: 100_000, // turnover ₹1,00,000 = 10,000,000 paise
  });
  // Brokerage = 2000
  // STT (sell 0.025% of 10M) = 2500
  // Exch (0.01% of 10M) = 1000
  // SEBI (0.001% of 10M) = 100
  // Stamp (buy only, on sell = 0) = 0
  // GST (18% on 2000 + 1000 = 3000) = 540
  assert.equal(withStat.brokeragePaise, 2000);
  assert.equal(withStat.sttPaise, 2500);
  assert.equal(withStat.exchangeTxnPaise, 1000);
  assert.equal(withStat.sebiPaise, 100);
  assert.equal(withStat.stampDutyPaise, 0);
  assert.equal(withStat.gstPaise, 540);
  assert.equal(withStat.totalChargesPaise, 2000 + 2500 + 1000 + 100 + 540);
});

test('broker presets include approximate broker disclaimer', () => {
  assert.ok(INDIAN_BROKER_PRESETS.length >= 4);
  for (const preset of INDIAN_BROKER_PRESETS) {
    assert.equal(preset.disclaimer, 'approximate, verify with your broker');
    assert.ok(preset.label.includes('approximate, verify with your broker'));
  }
});

test('starting capital validates minimum 1,000 and maximum 100,000,000 bounds', () => {
  assert.throws(() => sanitizeStartingCapitalPaise(999));
  assert.throws(() => sanitizeStartingCapitalPaise(100_000_001));
  assert.throws(() => sanitizeStartingCapitalPaise(NaN));
  assert.equal(sanitizeStartingCapitalPaise(1_000), 100_000);
  assert.equal(sanitizeStartingCapitalPaise(100_000_000), 10_000_000_000);
});

test('applyOrderFillPaise enforces integer-paise balance checks (including charges) and Net P&L = Gross P&L - charges', () => {
  const customCfg = cloneBrokerageConfig(getDefaultBrokerageConfig());
  customCfg.intraday = {
    model: 'flat',
    flatPaise: 2000, // ₹20
    percentageRate: 0,
    capPaise: 0,
    statutory: {
      stt: { enabled: false, ratePct: 0, applyOn: 'both' },
      exchangeTxn: { enabled: false, ratePct: 0, applyOn: 'both' },
      gst: { enabled: false, ratePct: 0, applyOn: 'both' },
      sebi: { enabled: false, ratePct: 0, applyOn: 'both' },
      stampDuty: { enabled: false, ratePct: 0, applyOn: 'both' },
    },
  };

  let acct: CorePaperAccountV2 = {
    id: 'acc-1',
    userId: 'u-1',
    name: 'Test',
    currency: 'INR',
    startingCapitalPaise: 1_000_000, // ₹10,000
    netDepositedPaise: 0,
    cashBalancePaise: 1_000_000,
    realizedGrossPnlPaise: 0,
    totalChargesPaise: 0,
    realizedNetPnlPaise: 0,
    brokerageConfig: customCfg,
    positions: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // Trying to buy ₹10,000 worth when balance is ₹10,000 fails because ₹20 charge pushes total to ₹10,020
  assert.throws(
    () =>
      applyOrderFillPaise(acct, {
        symbol: 'INFY.NS',
        segment: 'intraday',
        side: 'buy',
        quantity: 10,
        pricePaise: 100_000, // ₹1,000
      }),
    PaperTradeError
  );

  // Buy 5 @ ₹1,000 = ₹5,000 + ₹20 charge -> cash ₹4,980
  const step1 = applyOrderFillPaise(acct, {
    symbol: 'INFY.NS',
    segment: 'intraday',
    side: 'buy',
    quantity: 5,
    pricePaise: 100_000,
  });
  acct = step1.nextAccount;
  assert.equal(acct.cashBalancePaise, 498_000);
  assert.equal(acct.totalChargesPaise, 2000);
  assert.equal(acct.realizedGrossPnlPaise, 0);
  assert.equal(acct.realizedNetPnlPaise, -2000);

  // Sell 5 @ ₹1,200 = ₹6,000 - ₹20 charge -> gross P&L +₹1,000, total charges ₹40, net P&L +₹960, cash ₹10,960
  const step2 = applyOrderFillPaise(acct, {
    symbol: 'INFY.NS',
    segment: 'intraday',
    side: 'sell',
    quantity: 5,
    pricePaise: 120_000,
  });
  acct = step2.nextAccount;
  assert.equal(step2.grossPnlPaise, 100_000);
  assert.equal(acct.realizedGrossPnlPaise, 100_000);
  assert.equal(acct.totalChargesPaise, 4000);
  assert.equal(acct.realizedNetPnlPaise, 96_000);
  assert.equal(acct.cashBalancePaise, 1_096_000);
  assert.equal(acct.cashBalancePaise - acct.startingCapitalPaise, acct.realizedNetPnlPaise);
});

test('multi-account creation, user isolation, funds add/withdraw without P&L mutation, brokerage editing, and archive reset', async () => {
  const userA = `user_a_${Date.now()}`;
  const userB = `user_b_${Date.now()}`;

  // User A creates two distinct accounts
  const created1 = await createPaperAccountForUser(userA, {
    name: 'Scalping INR',
    startingCapital: 50_000,
    currency: 'INR',
  });
  assert.equal(created1.account.startingCapitalPaise, 5_000_000);
  assert.equal(created1.account.cashBalancePaise, 5_000_000);
  assert.equal(created1.account.fundTransactions.length, 1);

  const created2 = await createPaperAccountForUser(userA, {
    name: 'Swing INR',
    startingCapital: 250_000,
    currency: 'INR',
  });
  assert.ok(created2.accounts.length >= 2);

  // User B cannot access or mutate User A's account
  await assert.rejects(
    () => getPaperAccountDetailForUser(userB, created1.account.id),
    PaperTradeError
  );
  await assert.rejects(
    () =>
      adjustPaperAccountFundsForUser(userB, created1.account.id, {
        type: 'deposit',
        amount: 5000,
      }),
    PaperTradeError
  );

  // Update brokerage config cleanly on Account 1 (zero charges so trade math is exact)
  const zeroCfg = cloneBrokerageConfig(INDIAN_BROKER_PRESETS[5].config);
  const updatedCfg = await updatePaperAccountSettingsForUser(userA, created1.account.id, {
    name: 'Scalping Zero Fee',
    brokerageConfig: zeroCfg,
  });
  assert.equal(updatedCfg.account.name, 'Scalping Zero Fee');
  assert.equal(updatedCfg.account.brokerageConfig.intraday.model, 'none');

  // Execute a round-trip trade to build +5,000 realized P&L
  await placePaperOrder(userA, {
    accountId: created1.account.id,
    symbol: 'TCS.NS',
    segment: 'intraday',
    side: 'buy',
    orderType: 'market',
    quantity: 10,
    executionPrice: 3000,
  });
  const closed = await placePaperOrder(userA, {
    accountId: created1.account.id,
    symbol: 'TCS.NS',
    segment: 'intraday',
    side: 'sell',
    orderType: 'market',
    quantity: 10,
    executionPrice: 3500,
  });
  assert.equal(closed.account.realizedNetPnlPaise, 500_000); // +₹5,000

  // Deposit ₹10,000 -> cash goes up, P&L stays untouched!
  const afterDeposit = await adjustPaperAccountFundsForUser(userA, created1.account.id, {
    type: 'deposit',
    amount: 10_000,
    note: 'Monthly allocation',
  });
  assert.equal(afterDeposit.account.cashBalancePaise, 6_500_000); // 50k + 5k + 10k
  assert.equal(afterDeposit.account.netDepositedPaise, 1_000_000);
  assert.equal(afterDeposit.account.realizedNetPnlPaise, 500_000); // Unchanged!
  assert.equal(afterDeposit.account.fundTransactions[0].type, 'deposit');

  // Cannot withdraw more than available cash
  await assert.rejects(
    () =>
      adjustPaperAccountFundsForUser(userA, created1.account.id, {
        type: 'withdrawal',
        amount: 99_999,
      }),
    PaperTradeError
  );

  // Withdraw ₹5,000
  const afterWithdraw = await adjustPaperAccountFundsForUser(userA, created1.account.id, {
    type: 'withdrawal',
    amount: 5_000,
    note: 'Profit skim',
  });
  assert.equal(afterWithdraw.account.cashBalancePaise, 6_000_000);
  assert.equal(afterWithdraw.account.realizedNetPnlPaise, 500_000);

  // Reset without confirm=true must reject
  await assert.rejects(
    () =>
      resetPaperAccountWithArchiveForUser(userA, created1.account.id, {
        startingCapital: 100_000,
        confirm: false,
      }),
    PaperTradeError
  );

  // Confirm reset -> archives history and starts clean at ₹1,00,000
  const afterReset = await resetPaperAccountWithArchiveForUser(userA, created1.account.id, {
    startingCapital: 100_000,
    confirm: true,
  });
  assert.equal(afterReset.account.startingCapitalPaise, 10_000_000);
  assert.equal(afterReset.account.cashBalancePaise, 10_000_000);
  assert.equal(afterReset.account.realizedNetPnlPaise, 0);
  assert.equal(afterReset.account.orders.length, 0);
  assert.equal(afterReset.account.archives.length, 1);
  assert.equal(afterReset.account.archives[0].realizedNetPnlPaise, 500_000);
  assert.equal(afterReset.account.archives[0].ordersCount, 2);

  // Account 2 (Swing INR) remained completely isolated
  const swingCheck = await getPaperAccountDetailForUser(userA, created2.account.id);
  assert.equal(swingCheck.activeAccount.cashBalancePaise, 25_000_000);
});

test('limit orders, fill, and cancel still operate cleanly on paperStore', async () => {
  const userId = `paper_limit_${Date.now()}`;
  const init = await getPaperState(userId, 'INR');

  const placed = await placePaperOrder(userId, {
    accountId: init.id,
    currency: 'INR',
    symbol: '^NSEI',
    segment: 'intraday',
    side: 'buy',
    orderType: 'limit',
    quantity: 2,
    executionPrice: 24_500,
    limitPrice: 24_000,
  });
  assert.equal(placed.order.status, 'open');

  const filled = await fillLimitOrderForUser(userId, init.id, placed.order.id, 23_950);
  assert.equal(filled.order.status, 'filled');
  assert.equal(filled.account.positions.length, 1);

  const placed2 = await placePaperOrder(userId, {
    accountId: init.id,
    currency: 'INR',
    symbol: '^NSEI',
    segment: 'intraday',
    side: 'sell',
    orderType: 'limit',
    quantity: 1,
    executionPrice: 24_000,
    limitPrice: 25_000,
  });
  const cancelled = await cancelPaperOrderForUser(userId, init.id, placed2.order.id);
  assert.equal(
    cancelled.orders.find((o) => o.id === placed2.order.id)?.status,
    'cancelled'
  );
});

test('formatPaperMoney and formatPaiseMoney format INR (₹) and USD ($) accurately', () => {
  assert.equal(formatPaperMoney(1_000_000, 'INR'), '₹10,00,000.00');
  assert.equal(formatPaperMoney(100_000, 'USD'), '$100,000.00');
  assert.equal(formatPaiseMoney(-250_050, 'INR', { signed: true }), '-₹2,500.50');
  assert.equal(formatPaiseMoney(125_000, 'USD', { signed: true }), '+$1,250.00');
});
