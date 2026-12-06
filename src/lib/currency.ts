import type { PaperCurrency } from '../types/chart';

export function getCurrencySymbol(currency: PaperCurrency): '₹' | '$' {
  return currency === 'USD' ? '$' : '₹';
}

export function formatPaperMoney(
  amount: number,
  currency: PaperCurrency,
  options?: { signed?: boolean; compactDecimals?: boolean }
): string {
  if (!Number.isFinite(amount)) return '—';
  const symbol = getCurrencySymbol(currency);
  const abs = Math.abs(amount);
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  const maxDigits = options?.compactDecimals && abs >= 1000 ? 0 : abs >= 1 || abs === 0 ? 2 : 4;
  const minDigits = options?.compactDecimals && abs >= 1000 ? 0 : 2;
  const formatted = abs.toLocaleString(locale, {
    minimumFractionDigits: minDigits,
    maximumFractionDigits: maxDigits,
  });

  if (options?.signed) {
    if (amount > 0) return `+${symbol}${formatted}`;
    if (amount < 0) return `-${symbol}${formatted}`;
    return `${symbol}${formatted}`;
  }

  return amount < 0 ? `-${symbol}${formatted}` : `${symbol}${formatted}`;
}

export function formatOrderPrice(price: number, currency: PaperCurrency): string {
  if (!Number.isFinite(price)) return '—';
  const symbol = getCurrencySymbol(currency);
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  const formatted =
    Math.abs(price) >= 1
      ? price.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : price.toFixed(4);
  return `${symbol}${formatted}`;
}

export function formatPaiseMoney(
  paise: number,
  currency: PaperCurrency,
  options?: { signed?: boolean; compactDecimals?: boolean }
): string {
  if (!Number.isFinite(paise)) return '—';
  return formatPaperMoney(paise / 100, currency, options);
}
