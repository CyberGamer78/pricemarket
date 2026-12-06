export type PaperCurrency = 'INR' | 'USD';
export type TradeSegment = 'intraday' | 'delivery';
export type BrokerageModelType = 'none' | 'flat' | 'percentage' | 'lower_of_flat_or_pct';
export type ChargeApplySide = 'both' | 'buy' | 'sell';

export const PAPER_CAPITAL_MIN = 1_000;
export const PAPER_CAPITAL_MAX = 100_000_000;
export const PAPER_CAPITAL_MIN_PAISE = PAPER_CAPITAL_MIN * 100; // 100,000
export const PAPER_CAPITAL_MAX_PAISE = PAPER_CAPITAL_MAX * 100; // 10,000,000,000

export interface StatutoryChargeRule {
  enabled: boolean;
  ratePct: number; // e.g., 0.025 means 0.025%, 18 means 18%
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
  percentageRate: number; // e.g., 0.03 means 0.03%
  capPaise: number; // 0 means no extra cap beyond flatPaise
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

export class ChargeValidationError extends Error {
  statusCode = 400;

  constructor(message: string) {
    super(message);
    this.name = 'ChargeValidationError';
  }
}

export function majorToPaise(amount: number, fieldName = 'Amount'): number {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    throw new ChargeValidationError(`${fieldName} must be a finite number.`);
  }
  const paise = Math.round(amount * 100);
  if (!Number.isSafeInteger(paise)) {
    throw new ChargeValidationError(`${fieldName} is outside supported precision bounds.`);
  }
  return paise;
}

export function priceToPaise(price: number, fieldName = 'Price'): number {
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
    throw new ChargeValidationError(`${fieldName} must be a positive finite number.`);
  }
  const paise = Math.round(price * 100);
  if (!Number.isSafeInteger(paise) || paise <= 0) {
    throw new ChargeValidationError(`${fieldName} must be at least 0.01.`);
  }
  return paise;
}

export function paiseToMajor(paise: number): number {
  return Math.round(paise) / 100;
}

export function assertSafeIntegerPaise(paise: number, fieldName = 'Paise value'): number {
  if (typeof paise !== 'number' || !Number.isFinite(paise) || !Number.isSafeInteger(paise)) {
    throw new ChargeValidationError(`${fieldName} must be a safe integer.`);
  }
  return paise;
}

/**
 * Computes round-half-up integer paise percentage using BigInt so floating point drift cannot occur.
 * Supports rates down to 0.000001% (e.g. SEBI turnover fee 0.0001%).
 */
export function calcPercentOfPaise(basePaise: number, ratePct: number): number {
  if (!Number.isFinite(basePaise) || basePaise <= 0) return 0;
  if (!Number.isFinite(ratePct) || ratePct <= 0) return 0;
  const safeBase = Math.round(basePaise);
  const rateMicroPct = Math.round(ratePct * 1_000_000);
  if (rateMicroPct <= 0) return 0;
  const numerator = BigInt(safeBase) * BigInt(rateMicroPct);
  const rounded = (numerator + 50_000_000n) / 100_000_000n;
  return Number(rounded);
}

export function calcTurnoverPaise(quantity: number, unitPricePaise: number): number {
  if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitPricePaise) || unitPricePaise <= 0) {
    return 0;
  }
  const turnover = Math.round(quantity * unitPricePaise);
  if (!Number.isSafeInteger(turnover)) {
    throw new ChargeValidationError('Order notional value exceeds maximum supported bounds.');
  }
  return turnover;
}

function shouldApplySide(applyOn: ChargeApplySide, side: 'buy' | 'sell'): boolean {
  return applyOn === 'both' || applyOn === side;
}

export function calculateSegmentChargesPaise(input: {
  config: SegmentBrokerageConfig;
  side: 'buy' | 'sell';
  quantity: number;
  pricePaise: number;
}): OrderChargeBreakdownPaise {
  const turnoverPaise = calcTurnoverPaise(input.quantity, input.pricePaise);
  const { config, side } = input;

  let brokeragePaise = 0;
  if (turnoverPaise > 0) {
    if (config.model === 'none') {
      brokeragePaise = 0;
    } else if (config.model === 'flat') {
      brokeragePaise = Math.max(0, Math.round(config.flatPaise));
    } else if (config.model === 'percentage') {
      const rawPct = calcPercentOfPaise(turnoverPaise, config.percentageRate);
      brokeragePaise =
        config.capPaise > 0 ? Math.min(rawPct, Math.round(config.capPaise)) : rawPct;
    } else if (config.model === 'lower_of_flat_or_pct') {
      const flat = Math.max(0, Math.round(config.flatPaise));
      const pct = calcPercentOfPaise(turnoverPaise, config.percentageRate);
      let combined = Math.min(flat, pct);
      if (config.capPaise > 0) {
        combined = Math.min(combined, Math.round(config.capPaise));
      }
      brokeragePaise = combined;
    }
  }

  const stat = config.statutory;
  const sttPaise =
    stat.stt.enabled && shouldApplySide(stat.stt.applyOn, side)
      ? calcPercentOfPaise(turnoverPaise, stat.stt.ratePct)
      : 0;

  const exchangeTxnPaise =
    stat.exchangeTxn.enabled && shouldApplySide(stat.exchangeTxn.applyOn, side)
      ? calcPercentOfPaise(turnoverPaise, stat.exchangeTxn.ratePct)
      : 0;

  const sebiPaise =
    stat.sebi.enabled && shouldApplySide(stat.sebi.applyOn, side)
      ? calcPercentOfPaise(turnoverPaise, stat.sebi.ratePct)
      : 0;

  const stampDutyPaise =
    stat.stampDuty.enabled && shouldApplySide(stat.stampDuty.applyOn, side)
      ? calcPercentOfPaise(turnoverPaise, stat.stampDuty.ratePct)
      : 0;

  // GST applies on brokerage + exchange transaction charges
  const gstPaise = stat.gst.enabled
    ? calcPercentOfPaise(brokeragePaise + exchangeTxnPaise, stat.gst.ratePct)
    : 0;

  const totalChargesPaise =
    brokeragePaise + sttPaise + exchangeTxnPaise + gstPaise + sebiPaise + stampDutyPaise;

  return {
    turnoverPaise,
    brokeragePaise,
    sttPaise,
    exchangeTxnPaise,
    gstPaise,
    sebiPaise,
    stampDutyPaise,
    totalChargesPaise,
  };
}

export function cloneBrokerageConfig(cfg: BrokerageConfig): BrokerageConfig {
  return {
    intraday: {
      model: cfg.intraday.model,
      flatPaise: cfg.intraday.flatPaise,
      percentageRate: cfg.intraday.percentageRate,
      capPaise: cfg.intraday.capPaise,
      statutory: {
        stt: { ...cfg.intraday.statutory.stt },
        exchangeTxn: { ...cfg.intraday.statutory.exchangeTxn },
        gst: { ...cfg.intraday.statutory.gst },
        sebi: { ...cfg.intraday.statutory.sebi },
        stampDuty: { ...cfg.intraday.statutory.stampDuty },
      },
    },
    delivery: {
      model: cfg.delivery.model,
      flatPaise: cfg.delivery.flatPaise,
      percentageRate: cfg.delivery.percentageRate,
      capPaise: cfg.delivery.capPaise,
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

function makeStandardIndianStatutory(segment: TradeSegment, overrides?: Partial<StatutoryChargesConfig>): StatutoryChargesConfig {
  const base: StatutoryChargesConfig =
    segment === 'intraday'
      ? {
          stt: { enabled: true, ratePct: 0.025, applyOn: 'sell' },
          exchangeTxn: { enabled: true, ratePct: 0.00297, applyOn: 'both' },
          gst: { enabled: true, ratePct: 18, applyOn: 'both' },
          sebi: { enabled: true, ratePct: 0.0001, applyOn: 'both' },
          stampDuty: { enabled: true, ratePct: 0.003, applyOn: 'buy' },
        }
      : {
          stt: { enabled: true, ratePct: 0.1, applyOn: 'both' },
          exchangeTxn: { enabled: true, ratePct: 0.00297, applyOn: 'both' },
          gst: { enabled: true, ratePct: 18, applyOn: 'both' },
          sebi: { enabled: true, ratePct: 0.0001, applyOn: 'both' },
          stampDuty: { enabled: true, ratePct: 0.015, applyOn: 'buy' },
        };

  return {
    stt: overrides?.stt ? { ...overrides.stt } : base.stt,
    exchangeTxn: overrides?.exchangeTxn ? { ...overrides.exchangeTxn } : base.exchangeTxn,
    gst: overrides?.gst ? { ...overrides.gst } : base.gst,
    sebi: overrides?.sebi ? { ...overrides.sebi } : base.sebi,
    stampDuty: overrides?.stampDuty ? { ...overrides.stampDuty } : base.stampDuty,
  };
}

export const INDIAN_BROKER_PRESETS: ReadonlyArray<BrokerPlanPreset> = [
  {
    id: 'zerodha_style',
    label: 'Zerodha Equity Plan (approximate, verify with your broker)',
    disclaimer: 'approximate, verify with your broker',
    description: 'Intraday: lower of ₹20 or 0.03% (cap ₹20). Delivery: ₹0 brokerage + statutory levies.',
    config: {
      intraday: {
        model: 'lower_of_flat_or_pct',
        flatPaise: 2000,
        percentageRate: 0.03,
        capPaise: 2000,
        statutory: makeStandardIndianStatutory('intraday'),
      },
      delivery: {
        model: 'none',
        flatPaise: 0,
        percentageRate: 0,
        capPaise: 0,
        statutory: makeStandardIndianStatutory('delivery'),
      },
    },
  },
  {
    id: 'upstox_angel_style',
    label: 'Upstox / Angel One Equity Plan (approximate, verify with your broker)',
    disclaimer: 'approximate, verify with your broker',
    description: 'Intraday: lower of ₹20 or 0.05%. Delivery: lower of ₹20 or 0.10%.',
    config: {
      intraday: {
        model: 'lower_of_flat_or_pct',
        flatPaise: 2000,
        percentageRate: 0.05,
        capPaise: 2000,
        statutory: makeStandardIndianStatutory('intraday'),
      },
      delivery: {
        model: 'lower_of_flat_or_pct',
        flatPaise: 2000,
        percentageRate: 0.1,
        capPaise: 2000,
        statutory: makeStandardIndianStatutory('delivery'),
      },
    },
  },
  {
    id: 'groww_style',
    label: 'Groww Equity Plan (approximate, verify with your broker)',
    disclaimer: 'approximate, verify with your broker',
    description: 'Intraday & Delivery: lower of ₹20 or 0.10% per executed order (cap ₹20).',
    config: {
      intraday: {
        model: 'lower_of_flat_or_pct',
        flatPaise: 2000,
        percentageRate: 0.1,
        capPaise: 2000,
        statutory: makeStandardIndianStatutory('intraday'),
      },
      delivery: {
        model: 'lower_of_flat_or_pct',
        flatPaise: 2000,
        percentageRate: 0.1,
        capPaise: 2000,
        statutory: makeStandardIndianStatutory('delivery'),
      },
    },
  },
  {
    id: 'flat_20_all',
    label: 'Flat ₹20 Per Order Plan (approximate, verify with your broker)',
    disclaimer: 'approximate, verify with your broker',
    description: 'Fixed ₹20 brokerage per executed order for both Intraday and Delivery.',
    config: {
      intraday: {
        model: 'flat',
        flatPaise: 2000,
        percentageRate: 0,
        capPaise: 2000,
        statutory: makeStandardIndianStatutory('intraday'),
      },
      delivery: {
        model: 'flat',
        flatPaise: 2000,
        percentageRate: 0,
        capPaise: 2000,
        statutory: makeStandardIndianStatutory('delivery'),
      },
    },
  },
  {
    id: 'full_service_pct',
    label: 'Full-Service Broker Plan (approximate, verify with your broker)',
    disclaimer: 'approximate, verify with your broker',
    description: 'Intraday: 0.05% of turnover. Delivery: 0.50% of turnover + statutory charges.',
    config: {
      intraday: {
        model: 'percentage',
        flatPaise: 0,
        percentageRate: 0.05,
        capPaise: 0,
        statutory: makeStandardIndianStatutory('intraday'),
      },
      delivery: {
        model: 'percentage',
        flatPaise: 0,
        percentageRate: 0.5,
        capPaise: 0,
        statutory: makeStandardIndianStatutory('delivery'),
      },
    },
  },
  {
    id: 'zero_charges',
    label: 'Zero Brokerage & Zero Taxes (approximate, verify with your broker)',
    disclaimer: 'approximate, verify with your broker',
    description: 'No brokerage and all statutory levies disabled for pure price simulation.',
    config: {
      intraday: {
        model: 'none',
        flatPaise: 0,
        percentageRate: 0,
        capPaise: 0,
        statutory: {
          stt: { enabled: false, ratePct: 0.025, applyOn: 'sell' },
          exchangeTxn: { enabled: false, ratePct: 0.00297, applyOn: 'both' },
          gst: { enabled: false, ratePct: 18, applyOn: 'both' },
          sebi: { enabled: false, ratePct: 0.0001, applyOn: 'both' },
          stampDuty: { enabled: false, ratePct: 0.003, applyOn: 'buy' },
        },
      },
      delivery: {
        model: 'none',
        flatPaise: 0,
        percentageRate: 0,
        capPaise: 0,
        statutory: {
          stt: { enabled: false, ratePct: 0.1, applyOn: 'both' },
          exchangeTxn: { enabled: false, ratePct: 0.00297, applyOn: 'both' },
          gst: { enabled: false, ratePct: 18, applyOn: 'both' },
          sebi: { enabled: false, ratePct: 0.0001, applyOn: 'both' },
          stampDuty: { enabled: false, ratePct: 0.015, applyOn: 'buy' },
        },
      },
    },
  },
];

export function getDefaultBrokerageConfig(): BrokerageConfig {
  return cloneBrokerageConfig(INDIAN_BROKER_PRESETS[0].config);
}

const VALID_MODELS = new Set<BrokerageModelType>([
  'none',
  'flat',
  'percentage',
  'lower_of_flat_or_pct',
]);
const VALID_APPLY_SIDES = new Set<ChargeApplySide>(['both', 'buy', 'sell']);

function sanitizeStatutoryRule(raw: unknown, fieldLabel: string): StatutoryChargeRule {
  if (!raw || typeof raw !== 'object') {
    throw new ChargeValidationError(`Invalid ${fieldLabel} charge configuration.`);
  }
  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : Boolean(obj.enabled);
  const ratePct = obj.ratePct;
  if (typeof ratePct !== 'number' || !Number.isFinite(ratePct) || ratePct < 0 || ratePct > 100) {
    throw new ChargeValidationError(`${fieldLabel} rate (%) must be between 0 and 100.`);
  }
  const applyOn = obj.applyOn;
  if (typeof applyOn !== 'string' || !VALID_APPLY_SIDES.has(applyOn as ChargeApplySide)) {
    throw new ChargeValidationError(`${fieldLabel} side must be both, buy, or sell.`);
  }
  return {
    enabled,
    ratePct: Math.round(ratePct * 1_000_000) / 1_000_000,
    applyOn: applyOn as ChargeApplySide,
  };
}

export function sanitizeSegmentBrokerageConfig(
  raw: unknown,
  segmentLabel: string
): SegmentBrokerageConfig {
  if (!raw || typeof raw !== 'object') {
    throw new ChargeValidationError(`Invalid ${segmentLabel} brokerage configuration.`);
  }
  const obj = raw as Record<string, unknown>;
  const model = obj.model;
  if (typeof model !== 'string' || !VALID_MODELS.has(model as BrokerageModelType)) {
    throw new ChargeValidationError(`Invalid ${segmentLabel} brokerage model.`);
  }

  let flatPaise = 0;
  if (typeof obj.flatPaise === 'number') {
    if (!Number.isFinite(obj.flatPaise) || obj.flatPaise < 0 || obj.flatPaise > 10_000_000) {
      throw new ChargeValidationError(`${segmentLabel} flat brokerage (paise) is out of range.`);
    }
    flatPaise = Math.round(obj.flatPaise);
  } else if (typeof obj.flatAmount === 'number') {
    if (!Number.isFinite(obj.flatAmount) || obj.flatAmount < 0 || obj.flatAmount > 100_000) {
      throw new ChargeValidationError(`${segmentLabel} flat brokerage amount must be between 0 and 100,000.`);
    }
    flatPaise = majorToPaise(obj.flatAmount, `${segmentLabel} flat brokerage`);
  }

  const percentageRate = typeof obj.percentageRate === 'number' ? obj.percentageRate : 0;
  if (!Number.isFinite(percentageRate) || percentageRate < 0 || percentageRate > 25) {
    throw new ChargeValidationError(`${segmentLabel} brokerage percentage must be between 0% and 25%.`);
  }

  let capPaise = 0;
  if (typeof obj.capPaise === 'number') {
    if (!Number.isFinite(obj.capPaise) || obj.capPaise < 0 || obj.capPaise > 10_000_000) {
      throw new ChargeValidationError(`${segmentLabel} brokerage cap (paise) is out of range.`);
    }
    capPaise = Math.round(obj.capPaise);
  } else if (typeof obj.capAmount === 'number') {
    if (!Number.isFinite(obj.capAmount) || obj.capAmount < 0 || obj.capAmount > 100_000) {
      throw new ChargeValidationError(`${segmentLabel} brokerage cap amount must be between 0 and 100,000.`);
    }
    capPaise = majorToPaise(obj.capAmount, `${segmentLabel} brokerage cap`);
  }

  if (!obj.statutory || typeof obj.statutory !== 'object') {
    throw new ChargeValidationError(`Missing ${segmentLabel} statutory charges.`);
  }
  const stat = obj.statutory as Record<string, unknown>;

  return {
    model: model as BrokerageModelType,
    flatPaise,
    percentageRate: Math.round(percentageRate * 1_000_000) / 1_000_000,
    capPaise,
    statutory: {
      stt: sanitizeStatutoryRule(stat.stt, `${segmentLabel} STT`),
      exchangeTxn: sanitizeStatutoryRule(stat.exchangeTxn, `${segmentLabel} Exchange Txn`),
      gst: sanitizeStatutoryRule(stat.gst, `${segmentLabel} GST`),
      sebi: sanitizeStatutoryRule(stat.sebi, `${segmentLabel} SEBI`),
      stampDuty: sanitizeStatutoryRule(stat.stampDuty, `${segmentLabel} Stamp Duty`),
    },
  };
}

export function sanitizeBrokerageConfig(raw: unknown): BrokerageConfig {
  if (!raw || typeof raw !== 'object') {
    throw new ChargeValidationError('Brokerage settings object is required.');
  }
  const obj = raw as Record<string, unknown>;
  return {
    intraday: sanitizeSegmentBrokerageConfig(obj.intraday, 'Intraday'),
    delivery: sanitizeSegmentBrokerageConfig(obj.delivery, 'Delivery'),
  };
}

export function sanitizeStartingCapitalPaise(rawMajorAmount: unknown): number {
  if (typeof rawMajorAmount !== 'number' || !Number.isFinite(rawMajorAmount)) {
    throw new ChargeValidationError(
      `Starting capital must be a number between ${PAPER_CAPITAL_MIN.toLocaleString()} and ${PAPER_CAPITAL_MAX.toLocaleString()}.`
    );
  }
  const paise = majorToPaise(rawMajorAmount, 'Starting capital');
  if (paise < PAPER_CAPITAL_MIN_PAISE || paise > PAPER_CAPITAL_MAX_PAISE) {
    throw new ChargeValidationError(
      `Starting capital must be between ${PAPER_CAPITAL_MIN.toLocaleString()} and ${PAPER_CAPITAL_MAX.toLocaleString()}.`
    );
  }
  return paise;
}

export function sanitizeAccountName(rawName: unknown): string {
  if (typeof rawName !== 'string') {
    throw new ChargeValidationError('Account name is required.');
  }
  const cleaned = rawName.replace(/[\u0000-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2 || cleaned.length > 48) {
    throw new ChargeValidationError('Account name must be between 2 and 48 characters.');
  }
  return cleaned;
}
