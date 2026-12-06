import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  handleAuthStatus,
  handleForgotPassword,
  handleLogin,
  handleLogout,
  handleResetPassword,
  handleSignup,
  requireAuth,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { connectMongoDB, getDbStatus } from './server/db/mongo.ts';
import { DataProviderError } from './server/providers/DataProvider.ts';
import { YahooFinanceProvider } from './server/providers/YahooFinanceProvider.ts';
import { CandleService } from './server/services/candleService.ts';
import {
  getDrawingsForUserSymbol,
  syncDrawingsForUserSymbol,
  validateDrawingPayload,
  type StoredDrawing,
} from './server/services/drawingStore.ts';
import {
  createAlertForUser,
  deleteAlertForUser,
  isValidAlertCondition,
  isValidAlertFrequency,
  listAlertsForUser,
  updateAlertForUser,
  type AlertCondition,
  type AlertFrequency,
} from './server/services/alertStore.ts';
import {
  USER_RESOURCE_LIMITS,
  UserQuotaError,
  getUserPreferences,
  saveUserPreferences,
  type StoredIndicatorConfig,
} from './server/services/userStore.ts';
import {
  ChargeValidationError,
  INDIAN_BROKER_PRESETS,
  calculateSegmentChargesPaise,
  paiseToMajor,
  priceToPaise,
  sanitizeBrokerageConfig,
} from './server/services/paperCharges.ts';
import {
  PaperTradeError,
  adjustPaperAccountFundsForUser,
  cancelPaperOrderForUser,
  closePaperPositionForUser,
  createPaperAccountForUser,
  fillLimitOrderForUser,
  getPaperAccountDetailForUser,
  getPaperState,
  isValidAccountId,
  isValidPaperCurrency,
  isValidPaperOrderType,
  isValidPaperSide,
  isValidTradeSegment,
  placePaperOrder,
  resetPaperAccountForUser,
  resetPaperAccountWithArchiveForUser,
  updatePaperAccountSettingsForUser,
  updatePositionProtectionForUser,
  type PaperCurrency,
} from './server/services/paperStore.ts';
import {
  isAllowedSymbolFormat,
  isValidTimeframe,
  sanitizeSymbol,
  type SymbolSearchResult,
} from './server/types.ts';
import { APP_NAME } from './shared/brand.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PRESET_SYMBOLS: SymbolSearchResult[] = [
  { symbol: '^NSEI', name: 'NIFTY 50 Index', exchange: 'NSE', type: 'INDEX' },
  { symbol: '^NSEBANK', name: 'NIFTY Bank Index', exchange: 'NSE', type: 'INDEX' },
  { symbol: '^BSESN', name: 'S&P BSE SENSEX', exchange: 'BSE', type: 'INDEX' },
  { symbol: 'RELIANCE.NS', name: 'Reliance Industries Ltd', exchange: 'NSE', type: 'EQUITY' },
  { symbol: 'TCS.NS', name: 'Tata Consultancy Services Ltd', exchange: 'NSE', type: 'EQUITY' },
  { symbol: 'HDFCBANK.NS', name: 'HDFC Bank Ltd', exchange: 'NSE', type: 'EQUITY' },
  { symbol: 'INFY.NS', name: 'Infosys Ltd', exchange: 'NSE', type: 'EQUITY' },
  { symbol: 'ICICIBANK.NS', name: 'ICICI Bank Ltd', exchange: 'NSE', type: 'EQUITY' },
  { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ', type: 'EQUITY' },
  { symbol: 'NVDA', name: 'NVIDIA Corporation', exchange: 'NASDAQ', type: 'EQUITY' },
  { symbol: 'BTC-USD', name: 'Bitcoin USD', exchange: 'CCC', type: 'CRYPTOCURRENCY' },
];

function wrapAuthMiddleware(req: Request, res: Response, next: NextFunction): void {
  void requireAuth(req as AuthenticatedRequest, res, next).catch((err) => {
    console.error('[auth/middleware]', err);
    res.status(500).json({ error: 'Authentication check failed.' });
  });
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '64kb' }));

  const dbConnected = await connectMongoDB();
  if (dbConnected) {
    console.log(`[${APP_NAME}] Connected to MongoDB Atlas.`);
  } else if (process.env.MONGODB_URI?.trim()) {
    console.warn(`[${APP_NAME}] MONGODB_URI configured but initial connection failed; using memory fallback.`);
  } else {
    console.log(`[${APP_NAME}] MONGODB_URI not set; running with in-memory fallback.`);
  }

  const dataProvider = new YahooFinanceProvider();
  const candleService = new CandleService(dataProvider);

  app.get('/health', (_req: Request, res: Response) => {
    const db = getDbStatus();
    res.status(200).json({
      status: 'ok',
      app: APP_NAME,
      provider: dataProvider.name,
      db: db.status,
      dbConfigured: db.configured,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/auth/status', (req, res) => {
    void handleAuthStatus(req, res).catch((err) => {
      console.error('[auth/status]', err);
      res.status(500).json({ error: 'Unable to check auth status.' });
    });
  });

  app.post('/api/auth/signup', (req, res) => {
    void handleSignup(req, res).catch((err) => {
      console.error('[auth/signup]', err);
      res.status(500).json({ error: 'Sign-up failed.' });
    });
  });

  app.post('/api/auth/login', (req, res) => {
    void handleLogin(req, res).catch((err) => {
      console.error('[auth/login]', err);
      res.status(500).json({ error: 'Sign-in failed.' });
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    handleLogout(req, res);
  });

  app.post('/api/auth/forgot-password', (req, res) => {
    void handleForgotPassword(req, res).catch((err) => {
      console.error('[auth/forgot-password]', err);
      res.status(500).json({ error: 'Unable to process reset request.' });
    });
  });

  app.post('/api/auth/reset-password', (req, res) => {
    void handleResetPassword(req, res).catch((err) => {
      console.error('[auth/reset-password]', err);
      res.status(500).json({ error: 'Unable to reset password.' });
    });
  });

  app.get('/api/user/preferences', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const prefs = await getUserPreferences(req.user.id);
    res.json({ preferences: prefs });
  });

  app.put('/api/user/preferences', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const updates: {
      lastSymbol?: string;
      lastInterval?: string;
      theme?: 'dark' | 'light';
      paperCurrency?: 'INR' | 'USD';
      lastPaperAccountId?: string;
      indicators?: StoredIndicatorConfig[];
    } = {};

    if (typeof req.body?.lastSymbol === 'string') {
      const clean = sanitizeSymbol(req.body.lastSymbol);
      if (!isAllowedSymbolFormat(clean)) {
        res.status(400).json({ error: 'Invalid symbol format.' });
        return;
      }
      updates.lastSymbol = clean;
    }

    if (typeof req.body?.lastInterval === 'string') {
      if (!isValidTimeframe(req.body.lastInterval)) {
        res.status(400).json({ error: 'Invalid timeframe interval.' });
        return;
      }
      updates.lastInterval = req.body.lastInterval;
    }

    if (req.body?.theme === 'dark' || req.body?.theme === 'light') {
      updates.theme = req.body.theme;
    }

    if (req.body?.paperCurrency === 'INR' || req.body?.paperCurrency === 'USD') {
      updates.paperCurrency = req.body.paperCurrency;
    }

    if (typeof req.body?.lastPaperAccountId === 'string') {
      const cleanAccountId = req.body.lastPaperAccountId.trim();
      if (cleanAccountId === '' || isValidAccountId(cleanAccountId)) {
        updates.lastPaperAccountId = cleanAccountId;
      }
    }

    if (Array.isArray(req.body?.indicators)) {
      if (req.body.indicators.length > USER_RESOURCE_LIMITS.maxIndicators) {
        res.status(400).json({
          error: `Maximum of ${USER_RESOURCE_LIMITS.maxIndicators} active indicators supported.`,
        });
        return;
      }
      const cleanIndicators: StoredIndicatorConfig[] = [];
      for (const item of req.body.indicators) {
        if (!item || typeof item !== 'object') {
          res.status(400).json({ error: 'Invalid indicator configuration.' });
          return;
        }
        const rec = item as Record<string, unknown>;
        const instanceId = typeof rec.instanceId === 'string' ? rec.instanceId.trim() : '';
        const indicatorId = typeof rec.indicatorId === 'string' ? rec.indicatorId.trim() : '';
        if (
          !instanceId ||
          instanceId.length > 64 ||
          !/^[a-zA-Z0-9_-]+$/.test(instanceId) ||
          !indicatorId ||
          indicatorId.length > 32 ||
          !/^[a-z0-9_-]+$/i.test(indicatorId)
        ) {
          res.status(400).json({ error: 'Invalid indicator identifier.' });
          return;
        }
        const cleanParams: Record<string, number | string | boolean> = {};
        if (rec.params && typeof rec.params === 'object') {
          const entries = Object.entries(rec.params as Record<string, unknown>).slice(0, 16);
          for (const [k, v] of entries) {
            if (!/^[a-zA-Z0-9_]{1,32}$/.test(k)) continue;
            if (typeof v === 'number' && Number.isFinite(v)) {
              cleanParams[k] = v;
            } else if (typeof v === 'string') {
              cleanParams[k] = v.slice(0, 32);
            } else if (typeof v === 'boolean') {
              cleanParams[k] = v;
            }
          }
        }
        cleanIndicators.push({
          instanceId,
          indicatorId,
          visible: typeof rec.visible === 'boolean' ? rec.visible : true,
          params: cleanParams,
        });
      }
      updates.indicators = cleanIndicators;
    }

    const prefs = await saveUserPreferences(req.user.id, updates);
    res.json({ preferences: prefs });
  });

  app.get('/api/alerts', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    let symbol: string | undefined;
    if (typeof req.query.symbol === 'string' && req.query.symbol.trim()) {
      const clean = sanitizeSymbol(req.query.symbol);
      if (!isAllowedSymbolFormat(clean)) {
        res.status(400).json({ error: 'Invalid symbol format.' });
        return;
      }
      symbol = clean;
    }

    const alerts = await listAlertsForUser(req.user.id, symbol);
    res.json({ alerts });
  });

  app.post('/api/alerts', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const rawSymbol = typeof req.body?.symbol === 'string' ? req.body.symbol : '';
    const symbol = sanitizeSymbol(rawSymbol);
    if (!isAllowedSymbolFormat(symbol)) {
      res.status(400).json({ error: 'Invalid symbol format.' });
      return;
    }

    if (!isValidAlertCondition(req.body?.condition)) {
      res.status(400).json({ error: 'Invalid alert condition.' });
      return;
    }

    const targetPrice = req.body?.targetPrice;
    if (typeof targetPrice !== 'number' || !Number.isFinite(targetPrice) || targetPrice <= 0) {
      res.status(400).json({ error: 'Target price must be a positive finite number.' });
      return;
    }

    const frequency: AlertFrequency = isValidAlertFrequency(req.body?.frequency)
      ? req.body.frequency
      : 'once';

    const note =
      typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 160) : undefined;

    const lastEvaluatedPrice =
      typeof req.body?.lastEvaluatedPrice === 'number' && Number.isFinite(req.body.lastEvaluatedPrice)
        ? req.body.lastEvaluatedPrice
        : null;

    try {
      const alert = await createAlertForUser(req.user.id, {
        symbol,
        condition: req.body.condition,
        targetPrice,
        frequency,
        note,
        lastEvaluatedPrice,
      });
      res.status(201).json({ alert });
    } catch (err) {
      if (err instanceof UserQuotaError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.patch('/api/alerts/:id', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const updates: {
      active?: boolean;
      condition?: AlertCondition;
      targetPrice?: number;
      frequency?: AlertFrequency;
      note?: string;
      triggeredAt?: string | null;
      lastEvaluatedPrice?: number | null;
    } = {};

    if (typeof req.body?.active === 'boolean') {
      updates.active = req.body.active;
    }
    if (req.body?.condition !== undefined) {
      if (!isValidAlertCondition(req.body.condition)) {
        res.status(400).json({ error: 'Invalid alert condition.' });
        return;
      }
      updates.condition = req.body.condition;
    }
    if (req.body?.targetPrice !== undefined) {
      if (
        typeof req.body.targetPrice !== 'number' ||
        !Number.isFinite(req.body.targetPrice) ||
        req.body.targetPrice <= 0
      ) {
        res.status(400).json({ error: 'Target price must be a positive finite number.' });
        return;
      }
      updates.targetPrice = req.body.targetPrice;
    }
    if (req.body?.frequency !== undefined) {
      if (!isValidAlertFrequency(req.body.frequency)) {
        res.status(400).json({ error: 'Invalid alert frequency.' });
        return;
      }
      updates.frequency = req.body.frequency;
    }
    if (typeof req.body?.note === 'string') {
      updates.note = req.body.note.trim().slice(0, 160);
    }
    if (req.body?.triggeredAt === null) {
      updates.triggeredAt = null;
    } else if (typeof req.body?.triggeredAt === 'string') {
      const d = new Date(req.body.triggeredAt);
      if (Number.isNaN(d.getTime())) {
        res.status(400).json({ error: 'Invalid triggeredAt timestamp.' });
        return;
      }
      updates.triggeredAt = d.toISOString();
    }
    if (
      req.body?.lastEvaluatedPrice === null ||
      (typeof req.body?.lastEvaluatedPrice === 'number' && Number.isFinite(req.body.lastEvaluatedPrice))
    ) {
      updates.lastEvaluatedPrice = req.body.lastEvaluatedPrice;
    }

    const updated = await updateAlertForUser(req.user.id, String(req.params.id), updates);
    if (updated === 'invalid_id') {
      res.status(400).json({ error: 'Invalid alert identifier.' });
      return;
    }
    if (!updated) {
      res.status(404).json({ error: 'Alert not found.' });
      return;
    }
    res.json({ alert: updated });
  });

  app.delete('/api/alerts/:id', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const removed = await deleteAlertForUser(req.user.id, String(req.params.id));
    if (removed === 'invalid_id') {
      res.status(400).json({ error: 'Invalid alert identifier.' });
      return;
    }
    if (!removed) {
      res.status(404).json({ error: 'Alert not found.' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/paper/presets', wrapAuthMiddleware, (_req: AuthenticatedRequest, res: Response) => {
    res.json({ presets: INDIAN_BROKER_PRESETS });
  });

  app.get('/api/paper/accounts', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const requestedAccountId =
      typeof req.query.accountId === 'string' && req.query.accountId.trim()
        ? req.query.accountId.trim()
        : undefined;
    try {
      const data = await getPaperAccountDetailForUser(req.user.id, requestedAccountId);
      res.json({ ...data, presets: INDIAN_BROKER_PRESETS });
    } catch (err) {
      if (err instanceof PaperTradeError) {
        if (err.statusCode === 404 && requestedAccountId) {
          const fallback = await getPaperAccountDetailForUser(req.user.id);
          res.json({ ...fallback, presets: INDIAN_BROKER_PRESETS });
          return;
        }
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.post('/api/paper/accounts', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    try {
      const result = await createPaperAccountForUser(req.user.id, {
        name: req.body?.name,
        startingCapital: req.body?.startingCapital,
        currency: req.body?.currency,
        brokerageConfig: req.body?.brokerageConfig,
      });
      await saveUserPreferences(req.user.id, {
        lastPaperAccountId: result.account.id,
        paperCurrency: result.account.currency,
      });
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof PaperTradeError || err instanceof UserQuotaError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.patch('/api/paper/accounts/:id/brokerage', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    try {
      const result = await updatePaperAccountSettingsForUser(req.user.id, String(req.params.id), {
        name: req.body?.name,
        brokerageConfig: req.body?.brokerageConfig,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof PaperTradeError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.post('/api/paper/accounts/:id/funds', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    try {
      const result = await adjustPaperAccountFundsForUser(req.user.id, String(req.params.id), {
        type: req.body?.type,
        amount: req.body?.amount,
        note: req.body?.note,
      });
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof PaperTradeError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.post('/api/paper/accounts/:id/reset', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    try {
      const result = await resetPaperAccountWithArchiveForUser(req.user.id, String(req.params.id), {
        startingCapital: req.body?.startingCapital,
        confirm: req.body?.confirm,
      });
      res.json(result);
    } catch (err) {
      if (err instanceof PaperTradeError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.post('/api/paper/charges/preview', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const segment = isValidTradeSegment(req.body?.segment) ? req.body.segment : 'intraday';
    if (!isValidPaperSide(req.body?.side)) {
      res.status(400).json({ error: 'Order side must be buy or sell.' });
      return;
    }
    const quantity = req.body?.quantity;
    if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000) {
      res.status(400).json({ error: 'Quantity must be between 0 and 1,000,000.' });
      return;
    }
    const price = req.body?.price;
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0 || price > 100_000_000) {
      res.status(400).json({ error: 'Price must be a positive number.' });
      return;
    }

    try {
      let config;
      if (req.body?.brokerageConfig) {
        config = sanitizeBrokerageConfig(req.body.brokerageConfig);
      } else if (typeof req.body?.accountId === 'string' && req.body.accountId.trim()) {
        const detail = await getPaperAccountDetailForUser(req.user.id, req.body.accountId.trim());
        config = detail.activeAccount.brokerageConfig;
      } else {
        const detail = await getPaperAccountDetailForUser(req.user.id);
        config = detail.activeAccount.brokerageConfig;
      }

      const pricePaise = priceToPaise(price, 'Preview price');
      const segmentCfg = segment === 'intraday' ? config.intraday : config.delivery;
      const charges = calculateSegmentChargesPaise({
        config: segmentCfg,
        side: req.body.side,
        quantity,
        pricePaise,
      });

      res.json({
        charges,
        breakdownMajor: {
          turnover: paiseToMajor(charges.turnoverPaise),
          brokerage: paiseToMajor(charges.brokeragePaise),
          stt: paiseToMajor(charges.sttPaise),
          exchangeTxn: paiseToMajor(charges.exchangeTxnPaise),
          gst: paiseToMajor(charges.gstPaise),
          sebi: paiseToMajor(charges.sebiPaise),
          stampDuty: paiseToMajor(charges.stampDutyPaise),
          totalCharges: paiseToMajor(charges.totalChargesPaise),
        },
      });
    } catch (err) {
      if (err instanceof ChargeValidationError || err instanceof PaperTradeError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.get('/api/paper', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const rawCurrency = typeof req.query.currency === 'string' ? req.query.currency.toUpperCase() : 'INR';
    const currency: PaperCurrency = isValidPaperCurrency(rawCurrency) ? rawCurrency : 'INR';
    const accountId =
      typeof req.query.accountId === 'string' && req.query.accountId.trim()
        ? req.query.accountId.trim()
        : undefined;
    try {
      const account = await getPaperState(req.user.id, currency, accountId);
      res.json({ account });
    } catch (err) {
      if (err instanceof PaperTradeError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.post('/api/paper/orders', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const accountId =
      typeof req.body?.accountId === 'string' && req.body.accountId.trim()
        ? req.body.accountId.trim()
        : undefined;
    const rawCurrency = typeof req.body?.currency === 'string' ? req.body.currency.toUpperCase() : 'INR';
    if (!isValidPaperCurrency(rawCurrency)) {
      res.status(400).json({ error: 'Currency must be INR or USD.' });
      return;
    }

    const rawSymbol = typeof req.body?.symbol === 'string' ? req.body.symbol : '';
    const symbol = sanitizeSymbol(rawSymbol);
    if (!isAllowedSymbolFormat(symbol)) {
      res.status(400).json({ error: 'Invalid ticker symbol.' });
      return;
    }

    const segment = isValidTradeSegment(req.body?.segment) ? req.body.segment : 'delivery';

    if (!isValidPaperSide(req.body?.side)) {
      res.status(400).json({ error: 'Order side must be buy or sell.' });
      return;
    }

    if (!isValidPaperOrderType(req.body?.orderType)) {
      res.status(400).json({ error: 'Order type must be market or limit.' });
      return;
    }

    const quantity = req.body?.quantity;
    if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000) {
      res.status(400).json({ error: 'Quantity must be a positive number up to 1,000,000.' });
      return;
    }

    const executionPrice =
      typeof req.body?.executionPrice === 'number' &&
      Number.isFinite(req.body.executionPrice) &&
      req.body.executionPrice > 0 &&
      req.body.executionPrice <= 100_000_000
        ? req.body.executionPrice
        : null;

    const limitPrice =
      typeof req.body?.limitPrice === 'number' &&
      Number.isFinite(req.body.limitPrice) &&
      req.body.limitPrice > 0 &&
      req.body.limitPrice <= 100_000_000
        ? req.body.limitPrice
        : null;

    let stopLoss: number | null = null;
    if (req.body?.stopLoss !== undefined && req.body?.stopLoss !== null) {
      if (
        typeof req.body.stopLoss !== 'number' ||
        !Number.isFinite(req.body.stopLoss) ||
        req.body.stopLoss <= 0 ||
        req.body.stopLoss > 100_000_000
      ) {
        res.status(400).json({ error: 'Stop loss must be a positive price.' });
        return;
      }
      stopLoss = req.body.stopLoss;
    }

    let takeProfit: number | null = null;
    if (req.body?.takeProfit !== undefined && req.body?.takeProfit !== null) {
      if (
        typeof req.body.takeProfit !== 'number' ||
        !Number.isFinite(req.body.takeProfit) ||
        req.body.takeProfit <= 0 ||
        req.body.takeProfit > 100_000_000
      ) {
        res.status(400).json({ error: 'Take profit must be a positive price.' });
        return;
      }
      takeProfit = req.body.takeProfit;
    }

    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 120) : undefined;

    try {
      const result = await placePaperOrder(req.user.id, {
        accountId,
        currency: rawCurrency,
        symbol,
        segment,
        side: req.body.side,
        orderType: req.body.orderType,
        quantity,
        executionPrice,
        limitPrice,
        stopLoss,
        takeProfit,
        note,
      });
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof PaperTradeError || err instanceof UserQuotaError || err instanceof ChargeValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.post('/api/paper/orders/:id/fill', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const accountId =
      typeof req.body?.accountId === 'string' && req.body.accountId.trim()
        ? req.body.accountId.trim()
        : undefined;
    const rawCurrency = typeof req.body?.currency === 'string' ? req.body.currency.toUpperCase() : 'INR';
    if (!accountId && !isValidPaperCurrency(rawCurrency)) {
      res.status(400).json({ error: 'Account ID or valid currency (INR or USD) is required.' });
      return;
    }
    const executionPrice = req.body?.executionPrice;
    if (
      typeof executionPrice !== 'number' ||
      !Number.isFinite(executionPrice) ||
      executionPrice <= 0 ||
      executionPrice > 100_000_000
    ) {
      res.status(400).json({ error: 'Valid execution price is required.' });
      return;
    }

    try {
      const result = await fillLimitOrderForUser(
        req.user.id,
        accountId ?? rawCurrency,
        String(req.params.id),
        executionPrice
      );
      res.json(result);
    } catch (err) {
      if (err instanceof PaperTradeError || err instanceof ChargeValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.delete('/api/paper/orders/:id', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const accountId =
      typeof req.query.accountId === 'string' && req.query.accountId.trim()
        ? req.query.accountId.trim()
        : undefined;
    const rawCurrency = typeof req.query.currency === 'string' ? req.query.currency.toUpperCase() : 'INR';
    if (!accountId && !isValidPaperCurrency(rawCurrency)) {
      res.status(400).json({ error: 'Currency must be INR or USD.' });
      return;
    }
    try {
      const account = await cancelPaperOrderForUser(
        req.user.id,
        accountId ?? rawCurrency,
        String(req.params.id)
      );
      res.json({ account });
    } catch (err) {
      if (err instanceof PaperTradeError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.post('/api/paper/positions/close', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const accountId =
      typeof req.body?.accountId === 'string' && req.body.accountId.trim()
        ? req.body.accountId.trim()
        : undefined;
    const rawCurrency = typeof req.body?.currency === 'string' ? req.body.currency.toUpperCase() : 'INR';
    if (!accountId && !isValidPaperCurrency(rawCurrency)) {
      res.status(400).json({ error: 'Currency must be INR or USD.' });
      return;
    }
    const symbol = sanitizeSymbol(typeof req.body?.symbol === 'string' ? req.body.symbol : '');
    if (!isAllowedSymbolFormat(symbol)) {
      res.status(400).json({ error: 'Invalid ticker symbol.' });
      return;
    }
    const executionPrice = req.body?.executionPrice;
    if (
      typeof executionPrice !== 'number' ||
      !Number.isFinite(executionPrice) ||
      executionPrice <= 0 ||
      executionPrice > 100_000_000
    ) {
      res.status(400).json({ error: 'Valid closing price is required.' });
      return;
    }
    const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 120) : undefined;
    try {
      const result = await closePaperPositionForUser(
        req.user.id,
        accountId ?? rawCurrency,
        symbol,
        executionPrice,
        note
      );
      res.json(result);
    } catch (err) {
      if (err instanceof PaperTradeError || err instanceof ChargeValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.patch('/api/paper/positions/protection', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const accountId =
      typeof req.body?.accountId === 'string' && req.body.accountId.trim()
        ? req.body.accountId.trim()
        : undefined;
    const rawCurrency = typeof req.body?.currency === 'string' ? req.body.currency.toUpperCase() : 'INR';
    if (!accountId && !isValidPaperCurrency(rawCurrency)) {
      res.status(400).json({ error: 'Currency must be INR or USD.' });
      return;
    }
    const symbol = sanitizeSymbol(typeof req.body?.symbol === 'string' ? req.body.symbol : '');
    if (!isAllowedSymbolFormat(symbol)) {
      res.status(400).json({ error: 'Invalid ticker symbol.' });
      return;
    }

    const stopLoss =
      req.body?.stopLoss === null || req.body?.stopLoss === undefined
        ? null
        : typeof req.body.stopLoss === 'number' &&
            Number.isFinite(req.body.stopLoss) &&
            req.body.stopLoss > 0 &&
            req.body.stopLoss <= 100_000_000
          ? req.body.stopLoss
          : NaN;

    const takeProfit =
      req.body?.takeProfit === null || req.body?.takeProfit === undefined
        ? null
        : typeof req.body.takeProfit === 'number' &&
            Number.isFinite(req.body.takeProfit) &&
            req.body.takeProfit > 0 &&
            req.body.takeProfit <= 100_000_000
          ? req.body.takeProfit
          : NaN;

    if (Number.isNaN(stopLoss) || Number.isNaN(takeProfit)) {
      res.status(400).json({ error: 'Stop loss and take profit must be positive numbers or null.' });
      return;
    }

    try {
      const account = await updatePositionProtectionForUser(
        req.user.id,
        accountId ?? rawCurrency,
        symbol,
        stopLoss,
        takeProfit
      );
      res.json({ account });
    } catch (err) {
      if (err instanceof PaperTradeError || err instanceof ChargeValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.post('/api/paper/reset', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const accountId =
      typeof req.body?.accountId === 'string' && req.body.accountId.trim()
        ? req.body.accountId.trim()
        : undefined;
    const rawCurrency = typeof req.body?.currency === 'string' ? req.body.currency.toUpperCase() : 'INR';
    if (!accountId && !isValidPaperCurrency(rawCurrency)) {
      res.status(400).json({ error: 'Currency must be INR or USD.' });
      return;
    }
    const initialBalance =
      typeof req.body?.initialBalance === 'number' && Number.isFinite(req.body.initialBalance)
        ? req.body.initialBalance
        : undefined;

    try {
      const account = await resetPaperAccountForUser(req.user.id, accountId ?? rawCurrency, initialBalance);
      res.json({ account });
    } catch (err) {
      if (err instanceof PaperTradeError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.get('/api/drawings', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const rawSymbol = typeof req.query.symbol === 'string' ? req.query.symbol : '';
    const symbol = sanitizeSymbol(rawSymbol);
    if (!isAllowedSymbolFormat(symbol)) {
      res.status(400).json({ error: 'Invalid symbol format.' });
      return;
    }

    const drawings = await getDrawingsForUserSymbol(req.user.id, symbol);
    res.json({ drawings });
  });

  app.put('/api/drawings', wrapAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const rawSymbol = typeof req.body?.symbol === 'string' ? req.body.symbol : '';
    const symbol = sanitizeSymbol(rawSymbol);
    if (!isAllowedSymbolFormat(symbol)) {
      res.status(400).json({ error: 'Invalid symbol format.' });
      return;
    }

    if (!Array.isArray(req.body?.drawings)) {
      res.status(400).json({ error: 'Drawings must be an array.' });
      return;
    }

    const validated: StoredDrawing[] = [];
    for (const rawItem of req.body.drawings) {
      const clean = validateDrawingPayload(rawItem, symbol);
      if (!clean) {
        res.status(400).json({ error: 'Invalid drawing payload.' });
        return;
      }
      validated.push(clean);
    }

    try {
      const saved = await syncDrawingsForUserSymbol(req.user.id, symbol, validated);
      res.json({ drawings: saved });
    } catch (err) {
      if (err instanceof UserQuotaError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      throw err;
    }
  });

  app.get('/api/symbols/presets', wrapAuthMiddleware, (_req: Request, res: Response) => {
    res.json({ presets: PRESET_SYMBOLS });
  });

  app.get('/api/search', wrapAuthMiddleware, async (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.json({ results: PRESET_SYMBOLS });
      return;
    }

    if (q.length > 40) {
      res.status(400).json({ error: 'Search query is too long.' });
      return;
    }

    try {
      const results = await dataProvider.searchSymbols(q);
      res.json({ results });
    } catch (err) {
      if (err instanceof DataProviderError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(502).json({ error: 'Symbol search failed.' });
    }
  });

  app.get('/api/candles', wrapAuthMiddleware, async (req: Request, res: Response) => {
    const rawSymbol = typeof req.query.symbol === 'string' ? req.query.symbol : '^NSEI';
    const rawInterval = typeof req.query.interval === 'string' ? req.query.interval : '1d';
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

    const symbol = sanitizeSymbol(rawSymbol);
    if (!isAllowedSymbolFormat(symbol)) {
      res.status(400).json({ error: 'Invalid ticker symbol format.' });
      return;
    }

    if (!isValidTimeframe(rawInterval)) {
      res.status(400).json({ error: 'Unsupported timeframe interval.' });
      return;
    }

    try {
      const data = await candleService.getCandles(symbol, rawInterval, { forceRefresh });
      res.json(data);
    } catch (err) {
      if (err instanceof DataProviderError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('[api/candles]', err);
      res.status(502).json({ error: 'Unable to load market candles.' });
    }
  });

  app.get('/api/status', wrapAuthMiddleware, (_req: Request, res: Response) => {
    const db = getDbStatus();
    res.json({
      provider: dataProvider.name,
      db: db.status,
      dbConfigured: db.configured,
    });
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtml = path.resolve(distDir, 'index.html');

    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir, { index: false }));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(indexHtml);
      });
    } else {
      console.warn('[server] dist/ directory not found. Run `npm run build` before starting in production.');
    }
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`[server] ${APP_NAME} listening on http://0.0.0.0:${port} (${isProduction ? 'production' : 'development'})`);
  });
}

void startServer();
