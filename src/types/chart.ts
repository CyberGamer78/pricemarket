export type Timeframe = '1m' | '5m' | '15m' | '1h' | '1d' | '1wk' | '1mo';

export const TIMEFRAMES: ReadonlyArray<{ value: Timeframe; label: string }> = [
  { value: '1m', label: '1m' },
  { value: '5m', label: '5m' },
  { value: '15m', label: '15m' },
  { value: '1h', label: '1h' },
  { value: '1d', label: '1D' },
  { value: '1wk', label: '1W' },
  { value: '1mo', label: '1M' },
];

export interface CandleBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface InstrumentMeta {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  instrumentType: string;
  timezone: string;
  regularMarketPrice: number | null;
  previousClose: number | null;
}

export interface SymbolSearchResult {
  symbol: string;
  name: string;
  exchange: string;
  type: string;
}

export interface CandleApiResponse {
  symbol: string;
  interval: Timeframe;
  candles: CandleBar[];
  meta: InstrumentMeta;
  lastUpdated: string;
  source: 'live' | 'cache' | 'cache-stale';
  storageMode: 'mongodb' | 'memory';
  warning?: string;
}

export interface AuthUser {
  id: string;
  email: string;
}

export type PaperCurrency = 'INR' | 'USD';

export interface UserPreferences {
  lastSymbol: string;
  lastInterval: Timeframe;
  theme: 'dark' | 'light';
  paperCurrency?: PaperCurrency;
  lastPaperAccountId?: string;
  indicators?: Array<{
    instanceId: string;
    indicatorId: string;
    visible: boolean;
    params: Record<string, number | string | boolean>;
  }>;
}

export type AlertCondition = 'above' | 'below' | 'cross';
export type AlertFrequency = 'once' | 'every';

export interface PriceAlert {
  id: string;
  symbol: string;
  condition: AlertCondition;
  targetPrice: number;
  frequency: AlertFrequency;
  note?: string;
  active: boolean;
  triggeredAt: string | null;
  lastEvaluatedPrice: number | null;
  createdAt: string;
}

export interface AuthStatusResponse {
  authenticated: boolean;
  user: AuthUser | null;
  emailDeliveryConfigured: boolean;
  dbConnected: boolean;
}

export interface AuthSuccessResponse {
  token: string;
  user: AuthUser;
  preferences: UserPreferences;
}

export type TradeSegment = 'intraday' | 'delivery';
export type BrokerageModelType = 'none' | 'flat' | 'percentage' | 'lower_of_flat_or_pct';
export type ChargeApplySide = 'both' | 'buy' | 'sell';

export interface StatutoryChargeRule {
  enabled: boolean;
  ratePct: number;
  applyOn: ChargeApplySide;
}

export interface StatutoryChargesConfig {
  stt: StatutoryChargeRule;
  exchangeTxn: StatutoryChargeRule;
  gst: StatutoryChargeRule;
  sebi: StatutoryChargeRule;
  stampDuty: StatutoryChargeRule;
}

export interface SegmentBrokerageConfig {
  model: BrokerageModelType;
  flatPaise: number;
  percentageRate: number;
  capPaise: number;
  statutory: StatutoryChargesConfig;
}

export interface BrokerageConfig {
  intraday: SegmentBrokerageConfig;
  delivery: SegmentBrokerageConfig;
}

export interface BrokerPlanPreset {
  id: string;
  label: string;
  disclaimer: 'approximate, verify with your broker';
  description: string;
  config: BrokerageConfig;
}

export interface OrderChargeBreakdownPaise {
  turnoverPaise: number;
  brokeragePaise: number;
  sttPaise: number;
  exchangeTxnPaise: number;
  gstPaise: number;
  sebiPaise: number;
  stampDutyPaise: number;
  totalChargesPaise: number;
}

export interface ChargePreviewResponse {
  charges: OrderChargeBreakdownPaise;
  breakdownMajor: {
    turnover: number;
    brokerage: number;
    stt: number;
    exchangeTxn: number;
    gst: number;
    sebi: number;
    stampDuty: number;
    totalCharges: number;
  };
}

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
  realizedPnl: number;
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
