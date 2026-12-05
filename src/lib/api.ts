import type { DrawingObject } from '../drawings/types';
import type {
  AlertCondition,
  AlertFrequency,
  AuthStatusResponse,
  AuthSuccessResponse,
  CandleApiResponse,
  PriceAlert,
  SymbolSearchResult,
  Timeframe,
  UserPreferences,
} from '../types/chart';

let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export class ApiError extends Error {
  status: number;
  retryAfterSeconds?: number;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const response = await fetch(url, { ...init, headers });
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      `Request failed with status ${response.status}`;
    const retryAfter =
      data && typeof data.retryAfterSeconds === 'number' ? data.retryAfterSeconds : undefined;
    throw new ApiError(message, response.status, retryAfter);
  }

  return data as T;
}

export function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return apiFetch<AuthStatusResponse>('/api/auth/status');
}

export async function signupWithEmail(
  email: string,
  password: string
): Promise<AuthSuccessResponse> {
  const data = await apiFetch<AuthSuccessResponse>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  setAuthToken(data.token);
  return data;
}

export async function loginWithEmail(
  email: string,
  password: string
): Promise<AuthSuccessResponse> {
  const data = await apiFetch<AuthSuccessResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  setAuthToken(data.token);
  return data;
}

export function requestPasswordReset(
  email: string
): Promise<{ message: string; cooldownSeconds: number }> {
  return apiFetch<{ message: string; cooldownSeconds: number }>('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export function confirmPasswordReset(
  email: string,
  otp: string,
  newPassword: string
): Promise<{ message: string }> {
  return apiFetch<{ message: string }>('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ email, otp, newPassword }),
  });
}

export async function fetchUserPreferences(): Promise<UserPreferences> {
  const data = await apiFetch<{ preferences: UserPreferences }>('/api/user/preferences');
  return data.preferences;
}

export async function saveUserPreferences(
  updates: Partial<UserPreferences>
): Promise<UserPreferences> {
  const data = await apiFetch<{ preferences: UserPreferences }>('/api/user/preferences', {
    method: 'PUT',
    body: JSON.stringify(updates),
  });
  return data.preferences;
}

export async function fetchDrawings(symbol: string): Promise<DrawingObject[]> {
  const data = await apiFetch<{ drawings: DrawingObject[] }>(
    `/api/drawings?symbol=${encodeURIComponent(symbol)}`
  );
  return data.drawings;
}

export async function syncDrawings(
  symbol: string,
  drawings: DrawingObject[]
): Promise<DrawingObject[]> {
  const data = await apiFetch<{ drawings: DrawingObject[] }>('/api/drawings', {
    method: 'PUT',
    body: JSON.stringify({ symbol, drawings }),
  });
  return data.drawings;
}

export async function fetchPresets(): Promise<SymbolSearchResult[]> {
  const data = await apiFetch<{ presets: SymbolSearchResult[] }>('/api/symbols/presets');
  return data.presets;
}

export async function searchSymbols(query: string): Promise<SymbolSearchResult[]> {
  const data = await apiFetch<{ results: SymbolSearchResult[] }>(
    `/api/search?q=${encodeURIComponent(query)}`
  );
  return data.results;
}

export function fetchCandles(
  symbol: string,
  interval: Timeframe,
  forceRefresh = false
): Promise<CandleApiResponse> {
  const params = new URLSearchParams({
    symbol,
    interval,
  });
  if (forceRefresh) {
    params.set('refresh', '1');
  }
  return apiFetch<CandleApiResponse>(`/api/candles?${params.toString()}`);
}

export async function fetchAlerts(symbol?: string): Promise<PriceAlert[]> {
  const qs = symbol ? `?symbol=${encodeURIComponent(symbol)}` : '';
  const data = await apiFetch<{ alerts: PriceAlert[] }>(`/api/alerts${qs}`);
  return data.alerts;
}

export async function createAlert(payload: {
  symbol: string;
  condition: AlertCondition;
  targetPrice: number;
  frequency: AlertFrequency;
  note?: string;
  lastEvaluatedPrice?: number | null;
}): Promise<PriceAlert> {
  const data = await apiFetch<{ alert: PriceAlert }>('/api/alerts', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.alert;
}

export async function updateAlert(
  id: string,
  updates: Partial<{
    active: boolean;
    condition: AlertCondition;
    targetPrice: number;
    frequency: AlertFrequency;
    note: string;
    triggeredAt: string | null;
    lastEvaluatedPrice: number | null;
  }>
): Promise<PriceAlert> {
  const data = await apiFetch<{ alert: PriceAlert }>(`/api/alerts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  return data.alert;
}

export async function deleteAlert(id: string): Promise<void> {
  await apiFetch<{ ok: boolean }>(`/api/alerts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}
