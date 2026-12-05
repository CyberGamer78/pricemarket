import { AlertTriangle, BellRing, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertsPanel } from './components/AlertsPanel';
import { AuthView } from './components/AuthView';
import { IndicatorsModal } from './components/IndicatorsModal';
import { LandingPage, type AuthMode } from './components/LandingPage';
import { LeftDrawingBar } from './components/LeftDrawingBar';
import { PriceChart } from './components/PriceChart';
import { ReplayControlBar, type ReplaySpeed } from './components/ReplayControlBar';
import { SymbolSearchModal } from './components/SymbolSearchModal';
import { TopToolbar } from './components/TopToolbar';
import type { DrawingAnchor, DrawingObject, DrawingToolId } from './drawings/types';
import { createIndicatorDefaultParams, getIndicatorPlugin } from './indicators/registry';
import type { ActiveIndicatorConfig, IndicatorParams } from './indicators/types';
import {
  ApiError,
  createAlert,
  deleteAlert,
  fetchAlerts,
  fetchAuthStatus,
  fetchCandles,
  fetchDrawings,
  fetchUserPreferences,
  saveUserPreferences,
  setAuthToken,
  syncDrawings,
  updateAlert,
} from './lib/api';
import type {
  AlertCondition,
  AlertFrequency,
  AuthStatusResponse,
  AuthSuccessResponse,
  AuthUser,
  CandleBar,
  InstrumentMeta,
  PriceAlert,
  Timeframe,
} from './types/chart';

const MAX_HISTORY = 100;

interface TriggeredAlertToast {
  toastId: string;
  symbol: string;
  condition: AlertCondition;
  targetPrice: number;
  triggerPrice: number;
  note?: string;
  triggeredAt: string;
}

function createInstanceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ind_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `ind_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function checkAlertCondition(
  condition: AlertCondition,
  targetPrice: number,
  prevPrice: number | null,
  currentPrice: number
): boolean {
  if (!Number.isFinite(currentPrice) || !Number.isFinite(targetPrice)) return false;
  if (condition === 'above') {
    return prevPrice !== null
      ? prevPrice < targetPrice && currentPrice >= targetPrice
      : currentPrice >= targetPrice;
  }
  if (condition === 'below') {
    return prevPrice !== null
      ? prevPrice > targetPrice && currentPrice <= targetPrice
      : currentPrice <= targetPrice;
  }
  if (prevPrice === null) return false;
  return (
    (prevPrice < targetPrice && currentPrice >= targetPrice) ||
    (prevPrice > targetPrice && currentPrice <= targetPrice)
  );
}

function findNearestCandleIndex(candles: CandleBar[], targetTime: number): number {
  if (candles.length === 0) return 0;
  let lo = 0;
  let hi = candles.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (candles[mid].time < targetTime) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  if (lo > 0) {
    const prevDiff = Math.abs(candles[lo - 1].time - targetTime);
    const currDiff = Math.abs(candles[lo].time - targetTime);
    if (prevDiff < currDiff) return lo - 1;
  }
  return lo;
}

export default function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authScreen, setAuthScreen] = useState<AuthMode | null>(null);

  const [symbol, setSymbol] = useState('^NSEI');
  const [interval, setInterval] = useState<Timeframe>('1d');
  const [candles, setCandles] = useState<CandleBar[]>([]);
  const [meta, setMeta] = useState<InstrumentMeta | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [source, setSource] = useState<'live' | 'cache' | 'cache-stale' | null>(null);
  const [storageMode, setStorageMode] = useState<'mongodb' | 'memory' | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  // Phase C Drawing state + Undo/Redo history
  const [activeTool, setActiveTool] = useState<DrawingToolId>('cursor');
  const [drawings, setDrawings] = useState<DrawingObject[]>([]);
  const [undoStack, setUndoStack] = useState<DrawingObject[][]>([]);
  const [redoStack, setRedoStack] = useState<DrawingObject[][]>([]);
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [magnetEnabled, setMagnetEnabled] = useState(false);
  const [lockAllDrawings, setLockAllDrawings] = useState(false);
  const [hideAllDrawings, setHideAllDrawings] = useState(false);

  // Phase D: Indicators, Replay, Alerts
  const [activeIndicators, setActiveIndicators] = useState<ActiveIndicatorConfig[]>([]);
  const [indicatorsOpen, setIndicatorsOpen] = useState(false);
  const [editingIndicatorId, setEditingIndicatorId] = useState<string | null>(null);

  const [replayActive, setReplayActive] = useState(false);
  const [replayPickingStartBar, setReplayPickingStartBar] = useState(false);
  const [replayIndex, setReplayIndex] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState<ReplaySpeed>(1);

  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [triggeredToasts, setTriggeredToasts] = useState<TriggeredAlertToast[]>([]);

  const drawingsRef = useRef<DrawingObject[]>(drawings);
  drawingsRef.current = drawings;
  const preDragSnapshotRef = useRef<DrawingObject[] | null>(null);
  const alertsRef = useRef<PriceAlert[]>(alerts);
  alertsRef.current = alerts;
  const activeIndicatorsRef = useRef<ActiveIndicatorConfig[]>(activeIndicators);
  activeIndicatorsRef.current = activeIndicators;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  const checkAuth = useCallback(async () => {
    try {
      const status = await fetchAuthStatus();
      setAuthStatus(status);
      setUser(status.user);
      if (status.authenticated && status.user) {
        const [prefs, userAlerts] = await Promise.all([
          fetchUserPreferences(),
          fetchAlerts(),
        ]);
        setSymbol(prefs.lastSymbol);
        setInterval(prefs.lastInterval);
        setTheme(prefs.theme);
        setActiveIndicators(
          Array.isArray(prefs.indicators)
            ? prefs.indicators.filter((i) => Boolean(getIndicatorPlugin(i.indicatorId)))
            : []
        );
        setAlerts(userAlerts);
      }
    } catch {
      setUser(null);
    } finally {
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    void checkAuth();
  }, [checkAuth]);

  const evaluatePriceForSymbol = useCallback(
    async (targetSymbol: string, price: number | null) => {
      if (!user || price === null || !Number.isFinite(price)) return;
      const matching = alertsRef.current.filter(
        (a) => a.active && a.symbol === targetSymbol
      );
      if (matching.length === 0) return;

      for (const alert of matching) {
        if (alert.lastEvaluatedPrice === price) continue;

        const prevPrice = alert.lastEvaluatedPrice;
        const fired = checkAlertCondition(
          alert.condition,
          alert.targetPrice,
          prevPrice,
          price
        );

        const nextTriggeredAt = fired ? new Date().toISOString() : alert.triggeredAt;
        const nextActive = fired && alert.frequency === 'once' ? false : alert.active;

        // Optimistically update local baseline to prevent duplicate triggers on rapid ticks
        setAlerts((prevList) =>
          prevList.map((item) =>
            item.id === alert.id
              ? {
                  ...item,
                  lastEvaluatedPrice: price,
                  triggeredAt: nextTriggeredAt,
                  active: nextActive,
                }
              : item
          )
        );

        if (fired) {
          setTriggeredToasts((prevToasts) => [
            {
              toastId: `${alert.id}_${Date.now()}`,
              symbol: alert.symbol,
              condition: alert.condition,
              targetPrice: alert.targetPrice,
              triggerPrice: price,
              note: alert.note,
              triggeredAt: nextTriggeredAt ?? new Date().toISOString(),
            },
            ...prevToasts.slice(0, 3),
          ]);
        }

        void updateAlert(alert.id, {
          lastEvaluatedPrice: price,
          ...(fired ? { triggeredAt: nextTriggeredAt, active: nextActive } : {}),
        }).catch(() => {});
      }
    },
    [user]
  );

  const loadChart = useCallback(
    async (targetSymbol: string, targetInterval: Timeframe, forceRefresh = false) => {
      setLoading(true);
      setError(null);
      setWarning(null);
      try {
        const res = await fetchCandles(targetSymbol, targetInterval, forceRefresh);
        setCandles(res.candles);
        setMeta(res.meta);
        setLastUpdated(res.lastUpdated);
        setSource(res.source);
        setStorageMode(res.storageMode);
        setWarning(res.warning ?? null);

        const latestPrice =
          res.meta?.regularMarketPrice ??
          (res.candles.length > 0 ? res.candles[res.candles.length - 1].close : null);
        void evaluatePriceForSymbol(targetSymbol, latestPrice);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthToken(null);
          setUser(null);
          return;
        }
        setCandles([]);
        setError(err instanceof Error ? err.message : 'Unable to load chart data.');
      } finally {
        setLoading(false);
      }
    },
    [evaluatePriceForSymbol]
  );

  useEffect(() => {
    if (!user) return;
    setReplayActive(false);
    setReplayPickingStartBar(false);
    setReplayPlaying(false);
    void loadChart(symbol, interval, false);
  }, [user, symbol, interval, loadChart]);

  // Live in-app polling while open whenever active alerts exist
  useEffect(() => {
    if (!user) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      const activeSymbols = Array.from(
        new Set(alertsRef.current.filter((a) => a.active).map((a) => a.symbol))
      );
      if (activeSymbols.length === 0) return;

      // Refresh active chart if it has an active alert, else check up to 3 watched alert symbols
      if (activeSymbols.includes(symbol) && !replayActive) {
        void loadChart(symbol, interval, true);
      }
      for (const altSym of activeSymbols.filter((s) => s !== symbol).slice(0, 3)) {
        void fetchCandles(altSym, '1d', true)
          .then((res) => {
            const latest =
              res.meta?.regularMarketPrice ??
              (res.candles.length > 0 ? res.candles[res.candles.length - 1].close : null);
            void evaluatePriceForSymbol(altSym, latest);
          })
          .catch(() => {});
      }
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [user, symbol, interval, replayActive, loadChart, evaluatePriceForSymbol]);

  // Load saved drawings per user + symbol from MongoDB
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setSelectedDrawingId(null);
    setUndoStack([]);
    setRedoStack([]);
    preDragSnapshotRef.current = null;

    fetchDrawings(symbol)
      .then((items) => {
        if (!cancelled) {
          setDrawings(items);
        }
      })
      .catch((err) => {
        if (!cancelled && err instanceof ApiError && err.status === 401) {
          setAuthToken(null);
          setUser(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user, symbol]);

  // Replay playback timer
  useEffect(() => {
    if (!replayActive || replayPickingStartBar || !replayPlaying || candles.length === 0) {
      return;
    }
    const delayMs = Math.max(80, Math.round(800 / replaySpeed));
    const id = window.setInterval(() => {
      setReplayIndex((prev) => {
        if (prev >= candles.length - 1) {
          setReplayPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, delayMs);
    return () => window.clearInterval(id);
  }, [replayActive, replayPickingStartBar, replayPlaying, replaySpeed, candles.length]);

  // Evaluate alerts during Replay stepping/playback as bars reveal
  useEffect(() => {
    if (!replayActive || replayPickingStartBar || candles.length === 0) return;
    const bar = candles[Math.max(0, Math.min(candles.length - 1, replayIndex))];
    if (bar) {
      void evaluatePriceForSymbol(symbol, bar.close);
    }
  }, [replayActive, replayPickingStartBar, replayIndex, candles, symbol, evaluatePriceForSymbol]);

  // Strict non-lookahead: when Replay is active (after start bar is chosen), only pass bars up to replayIndex
  const displayedCandles = useMemo(() => {
    if (!replayActive || replayPickingStartBar || candles.length === 0) {
      return candles;
    }
    return candles.slice(0, Math.max(1, Math.min(candles.length, replayIndex + 1)));
  }, [candles, replayActive, replayPickingStartBar, replayIndex]);

  const currentVisiblePrice = useMemo(() => {
    if (displayedCandles.length > 0) {
      return displayedCandles[displayedCandles.length - 1].close;
    }
    return meta?.regularMarketPrice ?? null;
  }, [displayedCandles, meta]);

  const symbolAlerts = useMemo(
    () => alerts.filter((a) => a.symbol === symbol),
    [alerts, symbol]
  );

  const persistDrawings = useCallback(
    (targetSymbol: string, nextList: DrawingObject[]) => {
      if (!user) return;
      void syncDrawings(targetSymbol, nextList).catch((err) => {
        if (err instanceof ApiError) {
          setWarning(err.message);
        }
      });
    },
    [user]
  );

  const commitDrawingChange = useCallback(
    (nextList: DrawingObject[], previousSnapshot?: DrawingObject[]) => {
      const prev = previousSnapshot ?? drawingsRef.current;
      setUndoStack((stack) => [...stack.slice(-(MAX_HISTORY - 1)), prev]);
      setRedoStack([]);
      setDrawings(nextList);
      persistDrawings(symbol, nextList);
    },
    [persistDrawings, symbol]
  );

  const handleAddDrawing = useCallback(
    (created: DrawingObject) => {
      const next = [...drawingsRef.current, created];
      commitDrawingChange(next);
      setSelectedDrawingId(created.id);
      if (created.type !== 'brush') {
        setActiveTool('cursor');
      }
    },
    [commitDrawingChange]
  );

  const handleUpdateDrawingAnchors = useCallback(
    (id: string, nextAnchors: DrawingAnchor[], commitHistory: boolean) => {
      if (!commitHistory && preDragSnapshotRef.current === null) {
        preDragSnapshotRef.current = drawingsRef.current;
      }

      const nextList = drawingsRef.current.map((d) =>
        d.id === id ? { ...d, anchors: nextAnchors } : d
      );

      if (commitHistory) {
        const snapshot = preDragSnapshotRef.current ?? drawingsRef.current;
        preDragSnapshotRef.current = null;
        commitDrawingChange(nextList, snapshot);
      } else {
        setDrawings(nextList);
      }
    },
    [commitDrawingChange]
  );

  const handleRestyleDrawing = useCallback(
    (id: string, updates: Partial<DrawingObject>) => {
      const nextList = drawingsRef.current.map((d) => (d.id === id ? { ...d, ...updates } : d));
      commitDrawingChange(nextList);
      if (updates.hidden) {
        setSelectedDrawingId((cur) => (cur === id ? null : cur));
      }
    },
    [commitDrawingChange]
  );

  const handleDeleteDrawing = useCallback(
    (id: string) => {
      const nextList = drawingsRef.current.filter((d) => d.id !== id);
      commitDrawingChange(nextList);
      setSelectedDrawingId((cur) => (cur === id ? null : cur));
    },
    [commitDrawingChange]
  );

  const handleClearAllDrawings = useCallback(() => {
    if (drawingsRef.current.length === 0) return;
    commitDrawingChange([]);
    setSelectedDrawingId(null);
  }, [commitDrawingChange]);

  const handleShowAllHidden = useCallback(() => {
    const nextList = drawingsRef.current.map((d) => (d.hidden ? { ...d, hidden: false } : d));
    commitDrawingChange(nextList);
    setHideAllDrawings(false);
  }, [commitDrawingChange]);

  const handleUndo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const previous = stack[stack.length - 1];
      const current = drawingsRef.current;
      setRedoStack((rStack) => [...rStack.slice(-(MAX_HISTORY - 1)), current]);
      setDrawings(previous);
      setSelectedDrawingId(null);
      persistDrawings(symbol, previous);
      return stack.slice(0, -1);
    });
  }, [persistDrawings, symbol]);

  const handleRedo = useCallback(() => {
    setRedoStack((stack) => {
      if (stack.length === 0) return stack;
      const next = stack[stack.length - 1];
      const current = drawingsRef.current;
      setUndoStack((uStack) => [...uStack.slice(-(MAX_HISTORY - 1)), current]);
      setDrawings(next);
      setSelectedDrawingId(null);
      persistDrawings(symbol, next);
      return stack.slice(0, -1);
    });
  }, [persistDrawings, symbol]);

  // Indicator management
  const persistIndicators = useCallback(
    (nextList: ActiveIndicatorConfig[]) => {
      if (!user) return;
      void saveUserPreferences({ indicators: nextList }).catch((err) => {
        if (err instanceof ApiError) {
          setWarning(err.message);
        }
      });
    },
    [user]
  );

  const handleAddIndicator = useCallback(
    (pluginId: string) => {
      if (activeIndicatorsRef.current.length >= 12) return;
      const newInstance: ActiveIndicatorConfig = {
        instanceId: createInstanceId(),
        indicatorId: pluginId,
        visible: true,
        params: createIndicatorDefaultParams(pluginId),
      };
      const next = [...activeIndicatorsRef.current, newInstance];
      setActiveIndicators(next);
      persistIndicators(next);
      return newInstance.instanceId;
    },
    [persistIndicators]
  );

  const handleUpdateIndicatorParams = useCallback(
    (instanceId: string, params: IndicatorParams) => {
      const next = activeIndicatorsRef.current.map((item) =>
        item.instanceId === instanceId ? { ...item, params } : item
      );
      setActiveIndicators(next);
      persistIndicators(next);
    },
    [persistIndicators]
  );

  const handleToggleIndicatorVisibility = useCallback(
    (instanceId: string) => {
      const next = activeIndicatorsRef.current.map((item) =>
        item.instanceId === instanceId ? { ...item, visible: !item.visible } : item
      );
      setActiveIndicators(next);
      persistIndicators(next);
    },
    [persistIndicators]
  );

  const handleRemoveIndicator = useCallback(
    (instanceId: string) => {
      const next = activeIndicatorsRef.current.filter((item) => item.instanceId !== instanceId);
      setActiveIndicators(next);
      persistIndicators(next);
    },
    [persistIndicators]
  );

  // Replay handlers
  function handleToggleReplay() {
    if (replayActive) {
      setReplayActive(false);
      setReplayPickingStartBar(false);
      setReplayPlaying(false);
      return;
    }
    if (candles.length < 2) {
      setWarning('Load at least 2 candles before starting Bar Replay.');
      return;
    }
    setReplayActive(true);
    setReplayPickingStartBar(true);
    setReplayPlaying(false);
    setReplayIndex(Math.max(0, Math.floor(candles.length * 0.7)));
  }

  function handlePickReplayStartBar(timeEpoch: number) {
    const idx = findNearestCandleIndex(candles, timeEpoch);
    setReplayIndex(idx);
    setReplayPickingStartBar(false);
    setReplayPlaying(false);
  }

  // Alert CRUD handlers
  async function handleCreateAlert(payload: {
    symbol: string;
    condition: AlertCondition;
    targetPrice: number;
    frequency: AlertFrequency;
    note?: string;
    lastEvaluatedPrice?: number | null;
  }) {
    const created = await createAlert(payload);
    setAlerts((prev) => [created, ...prev]);
  }

  async function handleToggleAlert(id: string, active: boolean) {
    const updated = await updateAlert(id, { active });
    setAlerts((prev) => prev.map((a) => (a.id === id ? updated : a)));
  }

  async function handleRearmAlert(id: string) {
    const updated = await updateAlert(id, {
      active: true,
      triggeredAt: null,
      lastEvaluatedPrice: currentVisiblePrice,
    });
    setAlerts((prev) => prev.map((a) => (a.id === id ? updated : a)));
  }

  async function handleDeleteAlert(id: string) {
    await deleteAlert(id);
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  }

  // Keyboard shortcuts
  useEffect(() => {
    if (!user) return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }

      if (isInput || indicatorsOpen || alertsOpen || searchOpen) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedDrawingId) {
        e.preventDefault();
        handleDeleteDrawing(selectedDrawingId);
        return;
      }

      if (e.key === 'Escape') {
        if (replayPickingStartBar) {
          setReplayPickingStartBar(false);
          return;
        }
        setActiveTool('cursor');
        setSelectedDrawingId(null);
        return;
      }

      if (e.key === '/') {
        e.preventDefault();
        setSearchOpen(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    user,
    selectedDrawingId,
    indicatorsOpen,
    alertsOpen,
    searchOpen,
    replayPickingStartBar,
    handleUndo,
    handleRedo,
    handleDeleteDrawing,
  ]);

  function handleAuthSuccess(auth: AuthSuccessResponse) {
    setUser(auth.user);
    setAuthScreen(null);
    setSymbol(auth.preferences.lastSymbol);
    setInterval(auth.preferences.lastInterval);
    setTheme(auth.preferences.theme);
    setActiveIndicators(
      Array.isArray(auth.preferences.indicators)
        ? auth.preferences.indicators.filter((i) => Boolean(getIndicatorPlugin(i.indicatorId)))
        : []
    );
    void fetchAlerts()
      .then((list) => setAlerts(list))
      .catch(() => {});
  }

  function handleSelectSymbol(nextSymbol: string) {
    setSymbol(nextSymbol);
    if (user) {
      void saveUserPreferences({ lastSymbol: nextSymbol }).catch(() => {});
    }
  }

  function handleChangeInterval(nextInterval: Timeframe) {
    setInterval(nextInterval);
    if (user) {
      void saveUserPreferences({ lastInterval: nextInterval }).catch(() => {});
    }
  }

  function handleToggleTheme() {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    if (user) {
      void saveUserPreferences({ theme: nextTheme }).catch(() => {});
    }
  }

  function handleLogout() {
    setAuthToken(null);
    setUser(null);
    setAuthScreen(null);
    setCandles([]);
    setMeta(null);
    setDrawings([]);
    setActiveIndicators([]);
    setAlerts([]);
    setTriggeredToasts([]);
    setReplayActive(false);
    setReplayPlaying(false);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedDrawingId(null);
    setSymbol('^NSEI');
    setInterval('1d');
    void checkAuth();
  }

  if (!authChecked) {
    return (
      <div className="h-dvh flex items-center justify-center bg-slate-50 dark:bg-[#000000] text-xs text-slate-500 dark:text-neutral-400">
        Loading ChartBazaa₹...
      </div>
    );
  }

  if (!user) {
    if (authScreen !== null) {
      return (
        <AuthView
          initialMode={authScreen}
          authStatus={authStatus}
          onBack={() => setAuthScreen(null)}
          onSuccess={handleAuthSuccess}
        />
      );
    }

    return (
      <LandingPage
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onOpenAuth={(mode) => setAuthScreen(mode)}
      />
    );
  }

  const activeAlertCount = alerts.filter((a) => a.active).length;

  return (
    <div className="h-dvh flex flex-col bg-white dark:bg-[#000000] text-slate-900 dark:text-neutral-100 overflow-hidden">
      <TopToolbar
        symbol={symbol}
        interval={interval}
        userEmail={user.email}
        meta={meta}
        lastUpdated={lastUpdated}
        source={source}
        storageMode={storageMode}
        loading={loading}
        theme={theme}
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        activeIndicatorCount={activeIndicators.filter((i) => i.visible).length}
        activeAlertCount={activeAlertCount}
        replayActive={replayActive}
        onOpenIndicators={() => {
          setEditingIndicatorId(null);
          setIndicatorsOpen(true);
        }}
        onOpenAlerts={() => setAlertsOpen(true)}
        onToggleReplay={handleToggleReplay}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onOpenSearch={() => setSearchOpen(true)}
        onChangeInterval={handleChangeInterval}
        onRefresh={() => void loadChart(symbol, interval, true)}
        onToggleTheme={handleToggleTheme}
        onLogout={handleLogout}
      />

      {warning && (
        <div className="shrink-0 px-4 py-1.5 bg-amber-500/10 border-b border-amber-500/20 text-xs text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{warning}</span>
          </div>
          <button
            type="button"
            onClick={() => setWarning(null)}
            aria-label="Dismiss warning"
            className="p-0.5 hover:opacity-80 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 flex overflow-hidden">
        <LeftDrawingBar
          activeTool={activeTool}
          magnetEnabled={magnetEnabled}
          lockAllDrawings={lockAllDrawings}
          hideAllDrawings={hideAllDrawings}
          hasDrawings={drawings.length > 0}
          onSelectTool={(t) => {
            setActiveTool(t);
            if (t !== 'cursor') {
              setSelectedDrawingId(null);
            }
          }}
          onToggleMagnet={() => setMagnetEnabled((prev) => !prev)}
          onToggleLockAll={() => setLockAllDrawings((prev) => !prev)}
          onToggleHideAll={() => {
            setHideAllDrawings((prev) => !prev);
            setSelectedDrawingId(null);
          }}
          onClearAllDrawings={handleClearAllDrawings}
        />

        <PriceChart
          symbol={symbol}
          interval={interval}
          candles={displayedCandles}
          meta={meta}
          loading={loading}
          error={error}
          theme={theme}
          activeTool={activeTool}
          drawings={drawings}
          selectedDrawingId={selectedDrawingId}
          magnetEnabled={magnetEnabled}
          lockAllDrawings={lockAllDrawings}
          hideAllDrawings={hideAllDrawings}
          activeIndicators={activeIndicators}
          symbolAlerts={symbolAlerts}
          replayActive={replayActive}
          replayPickingStartBar={replayPickingStartBar}
          onEditIndicator={(instanceId) => {
            setEditingIndicatorId(instanceId);
            setIndicatorsOpen(true);
          }}
          onToggleIndicatorVisibility={handleToggleIndicatorVisibility}
          onRemoveIndicator={handleRemoveIndicator}
          onPickReplayStartBar={handlePickReplayStartBar}
          onRetry={() => void loadChart(symbol, interval, true)}
          onSelectDrawing={setSelectedDrawingId}
          onAddDrawing={handleAddDrawing}
          onUpdateDrawingAnchors={handleUpdateDrawingAnchors}
          onRestyleDrawing={handleRestyleDrawing}
          onDeleteDrawing={handleDeleteDrawing}
          onShowAllHidden={handleShowAllHidden}
        />
      </div>

      {replayActive && (
        <ReplayControlBar
          candles={candles}
          replayIndex={replayIndex}
          pickingStartBar={replayPickingStartBar}
          playing={replayPlaying}
          speed={replaySpeed}
          timezone={meta?.timezone ?? 'UTC'}
          onTogglePickStartBar={() => {
            setReplayPlaying(false);
            setReplayPickingStartBar((prev) => !prev);
          }}
          onTogglePlay={() => {
            if (replayPickingStartBar) {
              setReplayPickingStartBar(false);
            }
            if (replayIndex >= candles.length - 1) {
              setReplayIndex(0);
            }
            setReplayPlaying((prev) => !prev);
          }}
          onStepBack={() => {
            setReplayPlaying(false);
            setReplayPickingStartBar(false);
            setReplayIndex((prev) => Math.max(0, prev - 1));
          }}
          onStepForward={() => {
            setReplayPlaying(false);
            setReplayPickingStartBar(false);
            setReplayIndex((prev) => Math.min(Math.max(0, candles.length - 1), prev + 1));
          }}
          onSeekIndex={(idx) => {
            setReplayPlaying(false);
            setReplayPickingStartBar(false);
            setReplayIndex(Math.max(0, Math.min(Math.max(0, candles.length - 1), idx)));
          }}
          onChangeSpeed={setReplaySpeed}
          onExit={() => {
            setReplayActive(false);
            setReplayPickingStartBar(false);
            setReplayPlaying(false);
          }}
        />
      )}

      {/* Triggered In-App Price Alert Toasts */}
      {triggeredToasts.length > 0 && (
        <div className="fixed bottom-14 right-4 z-50 flex flex-col gap-2 max-w-xs w-full pointer-events-none">
          {triggeredToasts.map((toast) => (
            <div
              key={toast.toastId}
              className="pointer-events-auto rounded-lg border border-amber-500/40 bg-white dark:bg-[#0A0A0A] shadow-xl px-3.5 py-2.5 text-xs flex items-start justify-between gap-2.5"
            >
              <div className="flex items-start gap-2 min-w-0">
                <BellRing className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 dark:text-neutral-100 font-mono-tabular">
                    {toast.symbol} · {toast.condition} {toast.targetPrice}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-neutral-400">
                    Price reached {toast.triggerPrice.toFixed(2)} · Triggered while open
                  </div>
                  {toast.note && (
                    <div className="mt-1 text-[11px] text-slate-700 dark:text-neutral-300 truncate">
                      {toast.note}
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setTriggeredToasts((cur) => cur.filter((t) => t.toastId !== toast.toastId))
                }
                aria-label="Dismiss triggered alert"
                className="p-0.5 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <SymbolSearchModal
        open={searchOpen}
        currentSymbol={symbol}
        onClose={() => setSearchOpen(false)}
        onSelectSymbol={handleSelectSymbol}
      />

      <IndicatorsModal
        open={indicatorsOpen}
        activeIndicators={activeIndicators}
        initialEditingInstanceId={editingIndicatorId}
        onClose={() => {
          setIndicatorsOpen(false);
          setEditingIndicatorId(null);
        }}
        onAddIndicator={handleAddIndicator}
        onUpdateIndicatorParams={handleUpdateIndicatorParams}
        onToggleIndicatorVisibility={handleToggleIndicatorVisibility}
        onRemoveIndicator={handleRemoveIndicator}
      />

      <AlertsPanel
        open={alertsOpen}
        currentSymbol={symbol}
        currentPrice={currentVisiblePrice}
        alerts={alerts}
        onClose={() => setAlertsOpen(false)}
        onCreateAlert={handleCreateAlert}
        onToggleAlert={handleToggleAlert}
        onRearmAlert={handleRearmAlert}
        onDeleteAlert={handleDeleteAlert}
      />
    </div>
  );
}
