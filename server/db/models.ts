import mongoose, { Schema } from 'mongoose';

export interface CandleDocument {
  symbol: string;
  interval: string;
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  fetchedAt: Date;
  expiresAt?: Date | null;
}

const candleSchema = new Schema<CandleDocument>(
  {
    symbol: { type: String, required: true, trim: true, uppercase: true },
    interval: { type: String, required: true, trim: true },
    time: { type: Number, required: true },
    open: { type: Number, required: true },
    high: { type: Number, required: true },
    low: { type: Number, required: true },
    close: { type: Number, required: true },
    volume: { type: Number, required: true, default: 0 },
    fetchedAt: { type: Date, required: true, default: () => new Date() },
    expiresAt: { type: Date, default: null },
  },
  {
    versionKey: false,
    collection: 'candles',
  }
);

candleSchema.index({ symbol: 1, interval: 1, time: 1 }, { unique: true });
candleSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const CandleModel =
  (mongoose.models.Candle as mongoose.Model<CandleDocument> | undefined) ||
  mongoose.model<CandleDocument>('Candle', candleSchema);

export interface SeriesMetaDocument {
  symbol: string;
  interval: string;
  lastUpdatedAt: Date;
  expiresAt?: Date | null;
  meta: {
    symbol: string;
    name: string;
    exchange: string;
    currency: string;
    instrumentType: string;
    timezone: string;
    regularMarketPrice: number | null;
    previousClose: number | null;
  };
}

const seriesMetaSchema = new Schema<SeriesMetaDocument>(
  {
    symbol: { type: String, required: true, trim: true, uppercase: true },
    interval: { type: String, required: true, trim: true },
    lastUpdatedAt: { type: Date, required: true, default: () => new Date() },
    expiresAt: { type: Date, default: null },
    meta: {
      symbol: { type: String, required: true },
      name: { type: String, required: true },
      exchange: { type: String, required: true },
      currency: { type: String, default: '' },
      instrumentType: { type: String, default: 'EQUITY' },
      timezone: { type: String, default: 'UTC' },
      regularMarketPrice: { type: Number, default: null },
      previousClose: { type: Number, default: null },
    },
  },
  {
    versionKey: false,
    collection: 'series_meta',
  }
);

seriesMetaSchema.index({ symbol: 1, interval: 1 }, { unique: true });
seriesMetaSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SeriesMetaModel =
  (mongoose.models.SeriesMeta as mongoose.Model<SeriesMetaDocument> | undefined) ||
  mongoose.model<SeriesMetaDocument>('SeriesMeta', seriesMetaSchema);

export interface UserDocument {
  _id: mongoose.Types.ObjectId;
  email: string;
  passwordHash: string;
  tokenVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDocument>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    tokenVersion: { type: Number, required: true, default: 0 },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: 'users',
  }
);

export const UserModel =
  (mongoose.models.User as mongoose.Model<UserDocument> | undefined) ||
  mongoose.model<UserDocument>('User', userSchema);

export interface PasswordResetOtpDocument {
  _id: mongoose.Types.ObjectId;
  email: string;
  otpHash: string;
  expiresAt: Date;
  attempts: number;
  used: boolean;
  createdAt: Date;
}

const passwordResetOtpSchema = new Schema<PasswordResetOtpDocument>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    otpHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    attempts: { type: Number, required: true, default: 0 },
    used: { type: Boolean, required: true, default: false },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    versionKey: false,
    collection: 'password_reset_otps',
  }
);

passwordResetOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const PasswordResetOtpModel =
  (mongoose.models.PasswordResetOtp as mongoose.Model<PasswordResetOtpDocument> | undefined) ||
  mongoose.model<PasswordResetOtpDocument>('PasswordResetOtp', passwordResetOtpSchema);

export interface StoredIndicatorDoc {
  instanceId: string;
  indicatorId: string;
  visible: boolean;
  params: Record<string, number | string | boolean>;
}

export interface UserPreferencesDocument {
  userId: string;
  lastSymbol: string;
  lastInterval: string;
  theme: 'dark' | 'light';
  paperCurrency: 'INR' | 'USD';
  lastPaperAccountId?: string;
  indicators: StoredIndicatorDoc[];
  updatedAt: Date;
}

const userPreferencesSchema = new Schema<UserPreferencesDocument>(
  {
    userId: { type: String, required: true, unique: true },
    lastSymbol: { type: String, required: true, default: '^NSEI' },
    lastInterval: { type: String, required: true, default: '1d' },
    theme: { type: String, enum: ['dark', 'light'], required: true, default: 'dark' },
    paperCurrency: { type: String, enum: ['INR', 'USD'], required: true, default: 'INR' },
    lastPaperAccountId: { type: String, default: '' },
    indicators: [
      {
        _id: false,
        instanceId: { type: String, required: true },
        indicatorId: { type: String, required: true },
        visible: { type: Boolean, required: true, default: true },
        params: { type: Schema.Types.Mixed, default: {} },
      },
    ],
    updatedAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    versionKey: false,
    collection: 'user_preferences',
  }
);

export const UserPreferencesModel =
  (mongoose.models.UserPreferences as mongoose.Model<UserPreferencesDocument> | undefined) ||
  mongoose.model<UserPreferencesDocument>('UserPreferences', userPreferencesSchema);

export interface DailyCounterDocument {
  key: string;
  count: number;
  expiresAt: Date;
}

const dailyCounterSchema = new Schema<DailyCounterDocument>(
  {
    key: { type: String, required: true, unique: true },
    count: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  {
    versionKey: false,
    collection: 'daily_counters',
  }
);

dailyCounterSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const DailyCounterModel =
  (mongoose.models.DailyCounter as mongoose.Model<DailyCounterDocument> | undefined) ||
  mongoose.model<DailyCounterDocument>('DailyCounter', dailyCounterSchema);

export interface DrawingAnchorDoc {
  time: number;
  price: number;
}

export interface DrawingStyleDoc {
  color: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  fillColor?: string;
  fillOpacity?: number;
  fontSize?: number;
}

export interface DrawingDocument {
  userId: string;
  symbol: string;
  drawingId: string;
  type: string;
  anchors: DrawingAnchorDoc[];
  style: DrawingStyleDoc;
  text?: string;
  locked: boolean;
  hidden: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const drawingSchema = new Schema<DrawingDocument>(
  {
    userId: { type: String, required: true, index: true },
    symbol: { type: String, required: true, trim: true, uppercase: true },
    drawingId: { type: String, required: true },
    type: { type: String, required: true },
    anchors: [
      {
        _id: false,
        time: { type: Number, required: true },
        price: { type: Number, required: true },
      },
    ],
    style: {
      color: { type: String, required: true, default: '#38BDF8' },
      lineWidth: { type: Number, required: true, default: 2 },
      lineStyle: {
        type: String,
        enum: ['solid', 'dashed', 'dotted'],
        required: true,
        default: 'solid',
      },
      fillColor: { type: String },
      fillOpacity: { type: Number },
      fontSize: { type: Number },
    },
    text: { type: String },
    locked: { type: Boolean, required: true, default: false },
    hidden: { type: Boolean, required: true, default: false },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: 'drawings',
  }
);

drawingSchema.index({ userId: 1, symbol: 1 });
drawingSchema.index({ userId: 1, drawingId: 1 }, { unique: true });

export const DrawingModel =
  (mongoose.models.Drawing as mongoose.Model<DrawingDocument> | undefined) ||
  mongoose.model<DrawingDocument>('Drawing', drawingSchema);

export interface AlertDocument {
  _id: mongoose.Types.ObjectId;
  userId: string;
  symbol: string;
  condition: 'above' | 'below' | 'cross';
  targetPrice: number;
  frequency: 'once' | 'every';
  note?: string;
  active: boolean;
  triggeredAt?: Date | null;
  lastEvaluatedPrice?: number | null;
  createdAt: Date;
  updatedAt: Date;
}

const alertSchema = new Schema<AlertDocument>(
  {
    userId: { type: String, required: true, index: true },
    symbol: { type: String, required: true, trim: true, uppercase: true },
    condition: { type: String, enum: ['above', 'below', 'cross'], required: true },
    targetPrice: { type: Number, required: true },
    frequency: { type: String, enum: ['once', 'every'], required: true, default: 'once' },
    note: { type: String, trim: true },
    active: { type: Boolean, required: true, default: true },
    triggeredAt: { type: Date, default: null },
    lastEvaluatedPrice: { type: Number, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: 'alerts',
  }
);

alertSchema.index({ userId: 1, symbol: 1 });

export const AlertModel =
  (mongoose.models.Alert as mongoose.Model<AlertDocument> | undefined) ||
  mongoose.model<AlertDocument>('Alert', alertSchema);

export interface PaperPositionDoc {
  symbol: string;
  side: 'long' | 'short';
  quantity: number;
  avgPrice: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  openedAt: Date;
}

export interface PaperAccountDocument {
  _id: mongoose.Types.ObjectId;
  userId: string;
  currency: 'INR' | 'USD';
  initialBalance: number;
  cashBalance: number;
  realizedPnl: number;
  positions: PaperPositionDoc[];
  updatedAt: Date;
}

const paperAccountSchema = new Schema<PaperAccountDocument>(
  {
    userId: { type: String, required: true },
    currency: { type: String, enum: ['INR', 'USD'], required: true },
    initialBalance: { type: Number, required: true },
    cashBalance: { type: Number, required: true },
    realizedPnl: { type: Number, required: true, default: 0 },
    positions: [
      {
        _id: false,
        symbol: { type: String, required: true, trim: true, uppercase: true },
        side: { type: String, enum: ['long', 'short'], required: true },
        quantity: { type: Number, required: true },
        avgPrice: { type: Number, required: true },
        stopLoss: { type: Number, default: null },
        takeProfit: { type: Number, default: null },
        openedAt: { type: Date, required: true, default: () => new Date() },
      },
    ],
    updatedAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    versionKey: false,
    collection: 'paper_accounts',
  }
);

paperAccountSchema.index({ userId: 1, currency: 1 }, { unique: true });

export const PaperAccountModel =
  (mongoose.models.PaperAccount as mongoose.Model<PaperAccountDocument> | undefined) ||
  mongoose.model<PaperAccountDocument>('PaperAccount', paperAccountSchema);

export interface PaperOrderDocument {
  _id: mongoose.Types.ObjectId;
  userId: string;
  currency: 'INR' | 'USD';
  symbol: string;
  side: 'buy' | 'sell';
  orderType: 'market' | 'limit';
  quantity: number;
  requestedPrice: number;
  filledPrice?: number | null;
  status: 'open' | 'filled' | 'cancelled';
  realizedPnl: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  note?: string;
  filledAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const paperOrderSchema = new Schema<PaperOrderDocument>(
  {
    userId: { type: String, required: true, index: true },
    currency: { type: String, enum: ['INR', 'USD'], required: true },
    symbol: { type: String, required: true, trim: true, uppercase: true },
    side: { type: String, enum: ['buy', 'sell'], required: true },
    orderType: { type: String, enum: ['market', 'limit'], required: true },
    quantity: { type: Number, required: true },
    requestedPrice: { type: Number, required: true },
    filledPrice: { type: Number, default: null },
    status: { type: String, enum: ['open', 'filled', 'cancelled'], required: true },
    realizedPnl: { type: Number, required: true, default: 0 },
    stopLoss: { type: Number, default: null },
    takeProfit: { type: Number, default: null },
    note: { type: String, trim: true },
    filledAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: 'paper_orders',
  }
);

paperOrderSchema.index({ userId: 1, currency: 1, createdAt: -1 });

export const PaperOrderModel =
  (mongoose.models.PaperOrder as mongoose.Model<PaperOrderDocument> | undefined) ||
  mongoose.model<PaperOrderDocument>('PaperOrder', paperOrderSchema);

export interface PaperPositionV2Doc {
  symbol: string;
  segment: 'intraday' | 'delivery';
  side: 'long' | 'short';
  quantity: number;
  avgPricePaise: number;
  entryChargesPaise: number;
  stopLossPaise?: number | null;
  takeProfitPaise?: number | null;
  openedAt: Date;
}

export interface PaperAccountV2Document {
  _id: mongoose.Types.ObjectId;
  userId: string;
  name: string;
  currency: 'INR' | 'USD';
  startingCapitalPaise: number;
  netDepositedPaise: number;
  cashBalancePaise: number;
  realizedGrossPnlPaise: number;
  totalChargesPaise: number;
  realizedNetPnlPaise: number;
  brokerageConfig: unknown;
  positions: PaperPositionV2Doc[];
  createdAt: Date;
  updatedAt: Date;
}

const paperAccountV2Schema = new Schema<PaperAccountV2Document>(
  {
    userId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true },
    currency: { type: String, enum: ['INR', 'USD'], required: true, default: 'INR' },
    startingCapitalPaise: { type: Number, required: true },
    netDepositedPaise: { type: Number, required: true, default: 0 },
    cashBalancePaise: { type: Number, required: true },
    realizedGrossPnlPaise: { type: Number, required: true, default: 0 },
    totalChargesPaise: { type: Number, required: true, default: 0 },
    realizedNetPnlPaise: { type: Number, required: true, default: 0 },
    brokerageConfig: { type: Schema.Types.Mixed, required: true },
    positions: [
      {
        _id: false,
        symbol: { type: String, required: true, trim: true, uppercase: true },
        segment: { type: String, enum: ['intraday', 'delivery'], required: true, default: 'delivery' },
        side: { type: String, enum: ['long', 'short'], required: true },
        quantity: { type: Number, required: true },
        avgPricePaise: { type: Number, required: true },
        entryChargesPaise: { type: Number, required: true, default: 0 },
        stopLossPaise: { type: Number, default: null },
        takeProfitPaise: { type: Number, default: null },
        openedAt: { type: Date, required: true, default: () => new Date() },
      },
    ],
  },
  {
    timestamps: true,
    versionKey: false,
    collection: 'paper_v2_accounts',
  }
);

paperAccountV2Schema.index({ userId: 1, createdAt: 1 });

export const PaperAccountV2Model =
  (mongoose.models.PaperAccountV2 as mongoose.Model<PaperAccountV2Document> | undefined) ||
  mongoose.model<PaperAccountV2Document>('PaperAccountV2', paperAccountV2Schema);

export interface PaperFundTxnDocument {
  _id: mongoose.Types.ObjectId;
  userId: string;
  accountId: string;
  type: 'initial' | 'deposit' | 'withdrawal' | 'reset';
  amountPaise: number;
  balanceAfterPaise: number;
  note?: string;
  createdAt: Date;
}

const paperFundTxnSchema = new Schema<PaperFundTxnDocument>(
  {
    userId: { type: String, required: true },
    accountId: { type: String, required: true },
    type: { type: String, enum: ['initial', 'deposit', 'withdrawal', 'reset'], required: true },
    amountPaise: { type: Number, required: true },
    balanceAfterPaise: { type: Number, required: true },
    note: { type: String, trim: true },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    versionKey: false,
    collection: 'paper_v2_fund_txns',
  }
);

paperFundTxnSchema.index({ userId: 1, accountId: 1, createdAt: -1 });

export const PaperFundTxnModel =
  (mongoose.models.PaperFundTxn as mongoose.Model<PaperFundTxnDocument> | undefined) ||
  mongoose.model<PaperFundTxnDocument>('PaperFundTxn', paperFundTxnSchema);

export interface PaperAccountArchiveDocument {
  _id: mongoose.Types.ObjectId;
  userId: string;
  accountId: string;
  accountName: string;
  currency: 'INR' | 'USD';
  startingCapitalPaise: number;
  netDepositedPaise: number;
  endingCashPaise: number;
  realizedGrossPnlPaise: number;
  totalChargesPaise: number;
  realizedNetPnlPaise: number;
  ordersCount: number;
  positionsCount: number;
  ordersSnapshot: unknown[];
  fundTxnsSnapshot: unknown[];
  newStartingCapitalPaise: number;
  archivedAt: Date;
}

const paperAccountArchiveSchema = new Schema<PaperAccountArchiveDocument>(
  {
    userId: { type: String, required: true },
    accountId: { type: String, required: true },
    accountName: { type: String, required: true },
    currency: { type: String, enum: ['INR', 'USD'], required: true },
    startingCapitalPaise: { type: Number, required: true },
    netDepositedPaise: { type: Number, required: true },
    endingCashPaise: { type: Number, required: true },
    realizedGrossPnlPaise: { type: Number, required: true },
    totalChargesPaise: { type: Number, required: true },
    realizedNetPnlPaise: { type: Number, required: true },
    ordersCount: { type: Number, required: true },
    positionsCount: { type: Number, required: true },
    ordersSnapshot: { type: [Schema.Types.Mixed], default: [] },
    fundTxnsSnapshot: { type: [Schema.Types.Mixed], default: [] },
    newStartingCapitalPaise: { type: Number, required: true },
    archivedAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    versionKey: false,
    collection: 'paper_v2_archives',
  }
);

paperAccountArchiveSchema.index({ userId: 1, accountId: 1, archivedAt: -1 });

export const PaperAccountArchiveModel =
  (mongoose.models.PaperAccountArchive as mongoose.Model<PaperAccountArchiveDocument> | undefined) ||
  mongoose.model<PaperAccountArchiveDocument>('PaperAccountArchive', paperAccountArchiveSchema);

export interface PaperOrderV2Document {
  _id: mongoose.Types.ObjectId;
  userId: string;
  accountId: string;
  currency: 'INR' | 'USD';
  symbol: string;
  segment: 'intraday' | 'delivery';
  side: 'buy' | 'sell';
  orderType: 'market' | 'limit';
  quantity: number;
  requestedPricePaise: number;
  filledPricePaise?: number | null;
  status: 'open' | 'filled' | 'cancelled';
  grossPnlPaise: number;
  charges: {
    turnoverPaise: number;
    brokeragePaise: number;
    sttPaise: number;
    exchangeTxnPaise: number;
    gstPaise: number;
    sebiPaise: number;
    stampDutyPaise: number;
    totalChargesPaise: number;
  };
  netPnlPaise: number;
  stopLossPaise?: number | null;
  takeProfitPaise?: number | null;
  note?: string;
  filledAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const paperOrderV2Schema = new Schema<PaperOrderV2Document>(
  {
    userId: { type: String, required: true, index: true },
    accountId: { type: String, required: true },
    currency: { type: String, enum: ['INR', 'USD'], required: true },
    symbol: { type: String, required: true, trim: true, uppercase: true },
    segment: { type: String, enum: ['intraday', 'delivery'], required: true, default: 'delivery' },
    side: { type: String, enum: ['buy', 'sell'], required: true },
    orderType: { type: String, enum: ['market', 'limit'], required: true },
    quantity: { type: Number, required: true },
    requestedPricePaise: { type: Number, required: true },
    filledPricePaise: { type: Number, default: null },
    status: { type: String, enum: ['open', 'filled', 'cancelled'], required: true },
    grossPnlPaise: { type: Number, required: true, default: 0 },
    charges: {
      turnoverPaise: { type: Number, required: true, default: 0 },
      brokeragePaise: { type: Number, required: true, default: 0 },
      sttPaise: { type: Number, required: true, default: 0 },
      exchangeTxnPaise: { type: Number, required: true, default: 0 },
      gstPaise: { type: Number, required: true, default: 0 },
      sebiPaise: { type: Number, required: true, default: 0 },
      stampDutyPaise: { type: Number, required: true, default: 0 },
      totalChargesPaise: { type: Number, required: true, default: 0 },
    },
    netPnlPaise: { type: Number, required: true, default: 0 },
    stopLossPaise: { type: Number, default: null },
    takeProfitPaise: { type: Number, default: null },
    note: { type: String, trim: true },
    filledAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: 'paper_v2_orders',
  }
);

paperOrderV2Schema.index({ userId: 1, accountId: 1, createdAt: -1 });

export const PaperOrderV2Model =
  (mongoose.models.PaperOrderV2 as mongoose.Model<PaperOrderV2Document> | undefined) ||
  mongoose.model<PaperOrderV2Document>('PaperOrderV2', paperOrderV2Schema);



