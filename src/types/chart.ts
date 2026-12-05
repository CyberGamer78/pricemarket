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
