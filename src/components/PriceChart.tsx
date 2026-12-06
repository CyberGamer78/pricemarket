import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type BusinessDay,
  type IChartApi,
  type IPaneApi,
  type IPriceLine,
  type ISeriesApi,
  type MouseEventParams,
  type TickMarkType,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { Eye, EyeOff, Maximize2, RefreshCw, Settings2, X, ZoomIn, ZoomOut } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { DrawingsPrimitive } from '../drawings/DrawingsPrimitive';
import { createCoordinateMapper, snapAnchorWithMagnet } from '../drawings/coordinateMapper';
import { getDrawingTool } from '../drawings/registry';
import type {
  CanvasPoint,
  DrawingAnchor,
  DrawingObject,
  DrawingToolId,
} from '../drawings/types';
import { getIndicatorPlugin } from '../indicators/registry';
import type { ActiveIndicatorConfig, IndicatorResult } from '../indicators/types';
import type {
  CandleBar,
  InstrumentMeta,
  PaperOrder,
  PaperPosition,
  PriceAlert,
  Timeframe,
} from '../types/chart';
import { DrawingInspector } from './DrawingInspector';

interface PriceChartProps {
  symbol: string;
  interval: Timeframe;
  candles: CandleBar[];
  meta: InstrumentMeta | null;
  loading: boolean;
  error: string | null;
  theme: 'dark' | 'light';
  activeTool: DrawingToolId;
  drawings: DrawingObject[];
  selectedDrawingId: string | null;
  magnetEnabled: boolean;
  lockAllDrawings: boolean;
  hideAllDrawings: boolean;
  activeIndicators: ActiveIndicatorConfig[];
  symbolAlerts: PriceAlert[];
  paperPosition?: PaperPosition | null;
  paperOpenOrders?: PaperOrder[];
  replayActive: boolean;
  replayPickingStartBar: boolean;
  onEditIndicator: (instanceId: string) => void;
  onToggleIndicatorVisibility: (instanceId: string) => void;
  onRemoveIndicator: (instanceId: string) => void;
  onPickReplayStartBar?: (timeEpoch: number) => void;
  onRetry: () => void;
  onSelectDrawing: (id: string | null) => void;
  onAddDrawing: (drawing: DrawingObject) => void;
  onUpdateDrawingAnchors: (id: string, anchors: DrawingAnchor[], commitHistory: boolean) => void;
  onRestyleDrawing: (id: string, updates: Partial<DrawingObject>) => void;
  onDeleteDrawing: (id: string) => void;
  onShowAllHidden: () => void;
}

interface HoverOhlcv {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface PlacementDraft {
  toolId: Exclude<DrawingToolId, 'cursor'>;
  anchors: DrawingAnchor[];
  startPixel: CanvasPoint;
  step: number;
}

interface DragState {
  mode: 'move' | 'resize';
  drawingId: string;
  handleIndex?: number;
  startPixel: CanvasPoint;
  startAnchors: DrawingAnchor[];
  latestAnchors: DrawingAnchor[];
  moved: boolean;
}

function getPanePlotElement(chart: IChartApi | null): HTMLElement | null {
  if (!chart) return null;
  const rowEl = chart.panes()?.[0]?.getHTMLElement();
  if (!rowEl) return null;
  // In Lightweight Charts' PaneWidget <tr>, index 1 is always _private__paneCell
  if (rowEl.children.length >= 2 && rowEl.children[1] instanceof HTMLElement) {
    return rowEl.children[1];
  }
  return rowEl.querySelector('canvas')?.parentElement ?? null;
}

function isChartUiTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-chart-ui="true"]') !== null;
}

function isIntradayTimeframe(interval: Timeframe): boolean {
  return interval === '1m' || interval === '5m' || interval === '15m' || interval === '1h';
}

function toEpochSeconds(time: Time): number | null {
  if (typeof time === 'number') {
    return time;
  }
  if (typeof time === 'string') {
    const parsed = Date.parse(time);
    return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : null;
  }
  const bd = time as BusinessDay;
  if (bd && typeof bd.year === 'number') {
    return Math.floor(Date.UTC(bd.year, bd.month - 1, bd.day) / 1000);
  }
  return null;
}

function formatPrice(val: number): string {
  if (!Number.isFinite(val)) return '—';
  if (Math.abs(val) >= 1000) {
    return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  if (Math.abs(val) >= 1) {
    return val.toFixed(2);
  }
  return val.toFixed(4);
}

function formatVolume(val: number): string {
  if (!Number.isFinite(val) || val === 0) return '—';
  if (val >= 1_000_000_000) return `${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(1)}K`;
  return String(Math.round(val));
}

function safeTimezone(tz: string | undefined): string {
  if (!tz) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return tz;
  } catch {
    return 'UTC';
  }
}

function createDrawingId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  }
  return `d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function buildPositionAnchors(
  toolId: 'long' | 'short',
  a0: DrawingAnchor,
  a1: DrawingAnchor
): DrawingAnchor[] {
  const minRisk = Math.max(a0.price * 0.005, 0.0001);
  if (toolId === 'long') {
    const rawRisk = a0.price - a1.price;
    const stopPrice = rawRisk > minRisk * 0.2 ? a1.price : a0.price - minRisk;
    const risk = a0.price - stopPrice;
    return [a0, { time: a1.time, price: stopPrice }, { time: a1.time, price: a0.price + risk * 2 }];
  }
  const rawRisk = a1.price - a0.price;
  const stopPrice = rawRisk > minRisk * 0.2 ? a1.price : a0.price + minRisk;
  const risk = stopPrice - a0.price;
  return [
    a0,
    { time: a1.time, price: stopPrice },
    { time: a1.time, price: Math.max(0.0001, a0.price - risk * 2) },
  ];
}

interface IndicatorSeriesHandle {
  instanceId: string;
  pane: IPaneApi<Time>;
  seriesList: Array<{
    plotId: string;
    type: 'line' | 'histogram';
    api: ISeriesApi<'Line'> | ISeriesApi<'Histogram'>;
    lastPlotData: Array<{ time: number; value: number; color?: string }>;
  }>;
  refLines: IPriceLine[];
}

export function PriceChart({
  symbol,
  interval,
  candles,
  meta,
  loading,
  error,
  theme,
  activeTool,
  drawings,
  selectedDrawingId,
  magnetEnabled,
  lockAllDrawings,
  hideAllDrawings,
  activeIndicators,
  symbolAlerts,
  paperPosition = null,
  paperOpenOrders = [],
  replayActive,
  replayPickingStartBar,
  onEditIndicator,
  onToggleIndicatorVisibility,
  onRemoveIndicator,
  onPickReplayStartBar,
  onRetry,
  onSelectDrawing,
  onAddDrawing,
  onUpdateDrawingAnchors,
  onRestyleDrawing,
  onDeleteDrawing,
  onShowAllHidden,
}: PriceChartProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const drawingsPrimitiveRef = useRef<DrawingsPrimitive | null>(null);
  const indicatorHandlesRef = useRef<IndicatorSeriesHandle[]>([]);
  const indicatorStructKeyRef = useRef<string>('');
  const alertPriceLinesRef = useRef<IPriceLine[]>([]);
  const paperPriceLinesRef = useRef<IPriceLine[]>([]);
  const prevFitKeyRef = useRef<string>('');
  const prevRenderKeyRef = useRef<string>('');
  const prevRenderedCandlesRef = useRef<CandleBar[]>([]);
  const prevReplayRef = useRef<boolean>(false);

  const candlesRef = useRef<CandleBar[]>(candles);
  candlesRef.current = candles;
  const symbolRef = useRef(symbol);
  symbolRef.current = symbol;
  const drawingsRef = useRef<DrawingObject[]>(drawings);
  drawingsRef.current = drawings;
  const selectedIdRef = useRef<string | null>(selectedDrawingId);
  selectedIdRef.current = selectedDrawingId;
  const activeToolRef = useRef<DrawingToolId>(activeTool);
  activeToolRef.current = activeTool;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const intervalRef = useRef(interval);
  intervalRef.current = interval;
  const hideAllRef = useRef(hideAllDrawings);
  hideAllRef.current = hideAllDrawings;
  const lockAllRef = useRef(lockAllDrawings);
  lockAllRef.current = lockAllDrawings;
  const replayPickingRef = useRef(replayPickingStartBar);
  replayPickingRef.current = replayPickingStartBar;
  const replayHoverXRef = useRef<number | null>(null);

  const [hoverBar, setHoverBar] = useState<HoverOhlcv | null>(null);
  const [cursorStyle, setCursorStyle] = useState<string>('default');
  const [editingTextId, setEditingTextId] = useState<string | null>(null);

  const draftRef = useRef<PlacementDraft | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const isFreehandDrawingRef = useRef(false);
  const blockChartGestureRef = useRef(false);

  const timezone = safeTimezone(meta?.timezone);
  const timezoneRef = useRef(timezone);
  timezoneRef.current = timezone;
  const intraday = isIntradayTimeframe(interval);

  const volumeByTime = useMemo(() => {
    const map = new Map<number, number>();
    for (const c of candles) {
      map.set(c.time, c.volume);
    }
    return map;
  }, [candles]);

  const volumeByTimeRef = useRef(volumeByTime);
  volumeByTimeRef.current = volumeByTime;

  const computedIndicators = useMemo(() => {
    return activeIndicators
      .map((config) => {
        const plugin = getIndicatorPlugin(config.indicatorId);
        if (!plugin) return null;
        const result: IndicatorResult = config.visible
          ? plugin.calculate(candles, config.params)
          : { pane: plugin.pane, plots: [] };
        return {
          config,
          plugin,
          title: plugin.formatTitle(config.params),
          result,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [activeIndicators, candles]);

  const getMapper = useCallback(() => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    if (!chart || !candleSeries) return null;
    const size = chart.paneSize(0);
    return createCoordinateMapper({
      chart,
      candleSeries,
      candles: candlesRef.current,
      interval: intervalRef.current,
      timezone: timezoneRef.current,
      width: size.width,
      height: size.height,
      theme: themeRef.current,
    });
  }, []);

  const scheduleRedraw = useCallback(() => {
    drawingsPrimitiveRef.current?.requestUpdate();
  }, []);

  const setChartInteractionEnabled = useCallback((enabled: boolean) => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.applyOptions({
      handleScroll: enabled,
      handleScale: enabled,
    });
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: theme === 'dark' ? '#A3A3A3' : '#475569',
        fontFamily: "'JetBrains Mono', ui-monospace, monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: {
          color: theme === 'dark' ? 'rgba(38, 38, 38, 0.55)' : 'rgba(226, 232, 240, 0.8)',
        },
        horzLines: {
          color: theme === 'dark' ? 'rgba(38, 38, 38, 0.55)' : 'rgba(226, 232, 240, 0.8)',
        },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: theme === 'dark' ? 'rgba(163, 163, 163, 0.4)' : 'rgba(100, 116, 139, 0.4)',
          labelBackgroundColor: theme === 'dark' ? '#171717' : '#334155',
        },
        horzLine: {
          color: theme === 'dark' ? 'rgba(163, 163, 163, 0.4)' : 'rgba(100, 116, 139, 0.4)',
          labelBackgroundColor: theme === 'dark' ? '#171717' : '#334155',
        },
      },
      rightPriceScale: {
        borderColor: theme === 'dark' ? '#262626' : '#E2E8F0',
        scaleMargins: {
          top: 0.08,
          bottom: 0.22,
        },
      },
      timeScale: {
        borderColor: theme === 'dark' ? '#262626' : '#E2E8F0',
        timeVisible: intraday,
        secondsVisible: false,
      },
      handleScroll: true,
      handleScale: true,
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10B981',
      downColor: '#EF4444',
      borderVisible: false,
      wickUpColor: '#10B981',
      wickDownColor: '#EF4444',
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: {
        type: 'volume',
      },
      priceScaleId: '',
    });

    volumeSeries.priceScale().applyOptions({
      scaleMargins: {
        top: 0.82,
        bottom: 0,
      },
    });

    const drawingsPrimitive = new DrawingsPrimitive(() => {
      const draft = draftRef.current;
      let draftDrawing: DrawingObject | null = null;
      if (draft && draft.anchors.length > 0) {
        const plugin = getDrawingTool(draft.toolId);
        if (plugin) {
          const previewAnchors =
            (draft.toolId === 'long' || draft.toolId === 'short') && draft.anchors.length === 2
              ? buildPositionAnchors(draft.toolId, draft.anchors[0], draft.anchors[1])
              : draft.anchors;
          draftDrawing = {
            id: '__draft__',
            symbol: symbolRef.current,
            type: draft.toolId,
            anchors: previewAnchors,
            style: plugin.defaultStyle,
            text: draft.toolId === 'text' ? 'Text note' : undefined,
            locked: false,
            hidden: false,
          };
        }
      }

      return {
        candles: candlesRef.current,
        interval: intervalRef.current,
        timezone: timezoneRef.current,
        theme: themeRef.current,
        drawings: drawingsRef.current,
        selectedDrawingId: selectedIdRef.current,
        activeTool: activeToolRef.current,
        hideAllDrawings: hideAllRef.current,
        lockAllDrawings: lockAllRef.current,
        draftDrawing,
        replayPickingStartBar: replayPickingRef.current,
        replayHoverX: replayHoverXRef.current,
      };
    });

    candleSeries.attachPrimitive(drawingsPrimitive);
    drawingsPrimitiveRef.current = drawingsPrimitive;

    const handleCrosshair = (param: MouseEventParams) => {
      if (!param.time || !param.point || param.point.x < 0 || param.point.y < 0) {
        setHoverBar(null);
        return;
      }

      const barData = param.seriesData.get(candleSeries) as
        | { open?: number; high?: number; low?: number; close?: number }
        | undefined;
      const epoch = toEpochSeconds(param.time);

      if (
        barData &&
        epoch !== null &&
        typeof barData.open === 'number' &&
        typeof barData.high === 'number' &&
        typeof barData.low === 'number' &&
        typeof barData.close === 'number'
      ) {
        setHoverBar({
          time: epoch,
          open: barData.open,
          high: barData.high,
          low: barData.low,
          close: barData.close,
          volume: volumeByTimeRef.current.get(epoch) ?? 0,
        });
      } else {
        setHoverBar(null);
      }
    };

    const handleRangeChange = () => {
      scheduleRedraw();
    };

    chart.subscribeCrosshairMove(handleCrosshair);
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleRangeChange);
    chart.timeScale().subscribeVisibleTimeRangeChange(handleRangeChange);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) {
        chart.applyOptions({ width: Math.floor(width), height: Math.floor(height) });
        scheduleRedraw();
      }
    });
    observer.observe(container);

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;

    return () => {
      observer.disconnect();
      chart.unsubscribeCrosshairMove(handleCrosshair);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleRangeChange);
      chart.timeScale().unsubscribeVisibleTimeRangeChange(handleRangeChange);
      try {
        candleSeries.detachPrimitive(drawingsPrimitive);
      } catch {
        // ignore if already removed
      }
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      drawingsPrimitiveRef.current = null;
      indicatorHandlesRef.current = [];
      indicatorStructKeyRef.current = '';
      alertPriceLinesRef.current = [];
      paperPriceLinesRef.current = [];
    };
  }, [scheduleRedraw]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    chart.applyOptions({
      layout: {
        textColor: theme === 'dark' ? '#A3A3A3' : '#475569',
      },
      grid: {
        vertLines: {
          color: theme === 'dark' ? 'rgba(38, 38, 38, 0.55)' : 'rgba(226, 232, 240, 0.8)',
        },
        horzLines: {
          color: theme === 'dark' ? 'rgba(38, 38, 38, 0.55)' : 'rgba(226, 232, 240, 0.8)',
        },
      },
      crosshair: {
        vertLine: {
          color: theme === 'dark' ? 'rgba(163, 163, 163, 0.4)' : 'rgba(100, 116, 139, 0.4)',
          labelBackgroundColor: theme === 'dark' ? '#171717' : '#334155',
        },
        horzLine: {
          color: theme === 'dark' ? 'rgba(163, 163, 163, 0.4)' : 'rgba(100, 116, 139, 0.4)',
          labelBackgroundColor: theme === 'dark' ? '#171717' : '#334155',
        },
      },
      rightPriceScale: {
        borderColor: theme === 'dark' ? '#262626' : '#E2E8F0',
      },
      localization: {
        timeFormatter: (time: Time) => {
          const epoch = toEpochSeconds(time);
          if (epoch === null) return '';
          const d = new Date(epoch * 1000);
          const displayTz = intraday ? timezone : 'UTC';
          return new Intl.DateTimeFormat('en-GB', {
            timeZone: displayTz,
            day: '2-digit',
            month: 'short',
            year: intraday ? undefined : '2-digit',
            hour: intraday ? '2-digit' : undefined,
            minute: intraday ? '2-digit' : undefined,
            hour12: false,
          }).format(d);
        },
      },
      timeScale: {
        borderColor: theme === 'dark' ? '#262626' : '#E2E8F0',
        timeVisible: intraday,
        secondsVisible: false,
        tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) => {
          const epoch = toEpochSeconds(time);
          if (epoch === null) return '';
          const d = new Date(epoch * 1000);
          const displayTz = intraday ? timezone : 'UTC';
          if (tickMarkType === 0) {
            return new Intl.DateTimeFormat('en-US', {
              timeZone: displayTz,
              year: 'numeric',
            }).format(d);
          }
          if (tickMarkType === 1) {
            return new Intl.DateTimeFormat('en-US', {
              timeZone: displayTz,
              month: 'short',
            }).format(d);
          }
          if (tickMarkType === 2 || !intraday) {
            return new Intl.DateTimeFormat('en-GB', {
              timeZone: displayTz,
              day: '2-digit',
              month: 'short',
            }).format(d);
          }
          return new Intl.DateTimeFormat('en-GB', {
            timeZone: displayTz,
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          }).format(d);
        },
      },
    });
    scheduleRedraw();
  }, [theme, timezone, intraday, scheduleRedraw]);

  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    const chart = chartRef.current;
    if (!candleSeries || !volumeSeries || !chart) return;

    const candleData = candles.map((bar) => ({
      time: bar.time as UTCTimestamp,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
    }));

    const volumeData = candles.map((bar) => ({
      time: bar.time as UTCTimestamp,
      value: bar.volume,
      color:
        bar.close >= bar.open
          ? theme === 'dark'
            ? 'rgba(16, 185, 129, 0.35)'
            : 'rgba(16, 185, 129, 0.42)'
          : theme === 'dark'
            ? 'rgba(239, 68, 68, 0.35)'
            : 'rgba(239, 68, 68, 0.42)',
    }));

    const fitKey = `${symbol}::${interval}`;
    const renderKey = `${symbol}::${interval}::${theme}`;
    const seriesChanged = prevFitKeyRef.current !== fitKey;
    const shouldFit =
      candles.length > 0 &&
      (seriesChanged || (prevReplayRef.current && !replayActive));

    const prevCandles = prevRenderedCandlesRef.current;
    const canIncrementalUpdate =
      prevRenderKeyRef.current === renderKey &&
      !shouldFit &&
      prevCandles.length > 0 &&
      candles.length >= prevCandles.length &&
      candles.length - prevCandles.length <= 2 &&
      candles[0].time === prevCandles[0].time &&
      candles[prevCandles.length - 1].time >= prevCandles[prevCandles.length - 1].time &&
      (prevCandles.length < 2 ||
        (candles[prevCandles.length - 2].time === prevCandles[prevCandles.length - 2].time &&
          candles[prevCandles.length - 2].open === prevCandles[prevCandles.length - 2].open &&
          candles[prevCandles.length - 2].high === prevCandles[prevCandles.length - 2].high &&
          candles[prevCandles.length - 2].low === prevCandles[prevCandles.length - 2].low &&
          candles[prevCandles.length - 2].close === prevCandles[prevCandles.length - 2].close &&
          candles[prevCandles.length - 2].volume === prevCandles[prevCandles.length - 2].volume));

    if (canIncrementalUpdate) {
      try {
        for (let i = prevCandles.length - 1; i < candles.length; i++) {
          const prevBar = prevCandles[i];
          const nextBar = candles[i];
          if (
            prevBar &&
            prevBar.time === nextBar.time &&
            prevBar.open === nextBar.open &&
            prevBar.high === nextBar.high &&
            prevBar.low === nextBar.low &&
            prevBar.close === nextBar.close &&
            prevBar.volume === nextBar.volume
          ) {
            continue;
          }
          candleSeries.update(candleData[i]);
          volumeSeries.update(volumeData[i]);
        }
      } catch {
        candleSeries.setData(candleData);
        volumeSeries.setData(volumeData);
      }
    } else {
      candleSeries.setData(candleData);
      volumeSeries.setData(volumeData);
    }

    if (seriesChanged || candles.length === 0) {
      setHoverBar(null);
    } else {
      setHoverBar((prev) => {
        if (!prev) return null;
        return candles.find((bar) => bar.time === prev.time) ?? null;
      });
    }

    if (shouldFit) {
      chart.timeScale().fitContent();
    }
    if (candles.length > 0) {
      prevFitKeyRef.current = fitKey;
      prevRenderKeyRef.current = renderKey;
      prevRenderedCandlesRef.current = candles;
    } else {
      prevFitKeyRef.current = '';
      prevRenderKeyRef.current = '';
      prevRenderedCandlesRef.current = [];
    }
    prevReplayRef.current = replayActive;
    scheduleRedraw();
  }, [candles, symbol, interval, theme, replayActive, scheduleRedraw]);

  // Render indicator series & sub-panes without unnecessary pane teardown on Replay ticks
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const visibleItems = computedIndicators.filter(
      (item) => item.config.visible && item.result.plots.length > 0
    );

    const nextStructKey = visibleItems
      .map((item) => {
        const plotSig = item.result.plots
          .map(
            (p) =>
              `${p.id}:${p.type}:${p.color}:${p.lineWidth ?? 2}:${p.lineStyle ?? 'solid'}`
          )
          .join(',');
        const refSig = (item.result.referenceLines ?? [])
          .map((r) => `${r.value}:${r.color}:${r.label ?? ''}`)
          .join(',');
        return `${item.config.instanceId}|${item.result.pane}|${plotSig}|${refSig}`;
      })
      .join('||');

    if (indicatorStructKeyRef.current !== nextStructKey) {
      // Tear down existing indicator series and extra panes cleanly
      for (const handle of indicatorHandlesRef.current) {
        for (const s of handle.seriesList) {
          try {
            if (s.plotId === handle.seriesList[0]?.plotId) {
              for (const line of handle.refLines) {
                s.api.removePriceLine(line);
              }
            }
            chart.removeSeries(s.api);
          } catch {
            // ignore during chart teardown
          }
        }
      }
      indicatorHandlesRef.current = [];

      const panes = chart.panes();
      for (let idx = panes.length - 1; idx >= 1; idx--) {
        try {
          chart.removePane(idx);
        } catch {
          // ignore if already removed
        }
      }

      const newHandles: IndicatorSeriesHandle[] = [];
      let separateCount = 0;

      for (const item of visibleItems) {
        const isSeparate = item.result.pane === 'separate';
        const pane = isSeparate ? chart.addPane() : chart.panes()[0];
        if (isSeparate) {
          separateCount += 1;
          pane.setStretchFactor(1);
        }

        const seriesList: IndicatorSeriesHandle['seriesList'] = [];
        const refLines: IPriceLine[] = [];

        for (let pIdx = 0; pIdx < item.result.plots.length; pIdx++) {
          const plot = item.result.plots[pIdx];
          if (plot.type === 'histogram') {
            const histSeries = pane.addSeries(HistogramSeries, {
              priceScaleId: 'right',
              lastValueVisible: false,
              priceLineVisible: false,
            });
            const initialPlotData = plot.data.map((pt) => ({
              time: pt.time,
              value: pt.value,
              color: pt.color ?? plot.color,
            }));
            histSeries.setData(
              initialPlotData.map((pt) => ({
                time: pt.time as UTCTimestamp,
                value: pt.value,
                color: pt.color,
              }))
            );
            seriesList.push({
              plotId: plot.id,
              type: 'histogram',
              api: histSeries,
              lastPlotData: initialPlotData,
            });
          } else {
            const lwLineStyle =
              plot.lineStyle === 'dashed'
                ? LineStyle.Dashed
                : plot.lineStyle === 'dotted'
                  ? LineStyle.Dotted
                  : LineStyle.Solid;
            const lineSeries = pane.addSeries(LineSeries, {
              color: plot.color,
              lineWidth: plot.lineWidth ?? 2,
              lineStyle: lwLineStyle,
              priceScaleId: 'right',
              lastValueVisible: true,
              priceLineVisible: false,
              crosshairMarkerVisible: true,
            });
            const initialPlotData = plot.data.map((pt) => ({
              time: pt.time,
              value: pt.value,
            }));
            lineSeries.setData(
              initialPlotData.map((pt) => ({
                time: pt.time as UTCTimestamp,
                value: pt.value,
              }))
            );
            seriesList.push({
              plotId: plot.id,
              type: 'line',
              api: lineSeries,
              lastPlotData: initialPlotData,
            });

            if (pIdx === 0 && item.result.referenceLines?.length) {
              for (const ref of item.result.referenceLines) {
                const pl = lineSeries.createPriceLine({
                  price: ref.value,
                  color: ref.color,
                  lineWidth: 1,
                  lineStyle: LineStyle.Dashed,
                  axisLabelVisible: true,
                  title: ref.label ?? '',
                });
                refLines.push(pl);
              }
            }
          }
        }

        newHandles.push({
          instanceId: item.config.instanceId,
          pane,
          seriesList,
          refLines,
        });
      }

      const mainPane = chart.panes()[0];
      if (mainPane) {
        mainPane.setStretchFactor(separateCount > 0 ? Math.max(2.6, separateCount * 1.8) : 1);
      }

      indicatorHandlesRef.current = newHandles;
      indicatorStructKeyRef.current = nextStructKey;
      scheduleRedraw();
      return;
    }

    // Fast in-place update when structure matches (using series.update() for live ticks)
    for (const item of visibleItems) {
      const handle = indicatorHandlesRef.current.find(
        (h) => h.instanceId === item.config.instanceId
      );
      if (!handle) continue;
      for (const plot of item.result.plots) {
        const s = handle.seriesList.find((x) => x.plotId === plot.id);
        if (!s) continue;

        const prevData = s.lastPlotData;
        const nextData = plot.data.map((pt) => ({
          time: pt.time,
          value: pt.value,
          ...(s.type === 'histogram' ? { color: pt.color ?? plot.color } : {}),
        }));

        const canUpdateIndicator =
          prevData.length > 0 &&
          nextData.length >= prevData.length &&
          nextData.length - prevData.length <= 2 &&
          nextData[0].time === prevData[0].time &&
          nextData[prevData.length - 1].time >= prevData[prevData.length - 1].time &&
          (prevData.length < 2 ||
            (nextData[prevData.length - 2].time === prevData[prevData.length - 2].time &&
              nextData[prevData.length - 2].value === prevData[prevData.length - 2].value &&
              nextData[prevData.length - 2].color === prevData[prevData.length - 2].color));

        if (s.type === 'histogram') {
          const histApi = s.api as ISeriesApi<'Histogram'>;
          if (canUpdateIndicator) {
            try {
              for (let i = prevData.length - 1; i < nextData.length; i++) {
                const prevPt = prevData[i];
                const nextPt = nextData[i];
                if (
                  prevPt &&
                  prevPt.time === nextPt.time &&
                  prevPt.value === nextPt.value &&
                  prevPt.color === nextPt.color
                ) {
                  continue;
                }
                histApi.update({
                  time: nextPt.time as UTCTimestamp,
                  value: nextPt.value,
                  color: nextPt.color,
                });
              }
            } catch {
              histApi.setData(
                nextData.map((pt) => ({
                  time: pt.time as UTCTimestamp,
                  value: pt.value,
                  color: pt.color,
                }))
              );
            }
          } else {
            histApi.setData(
              nextData.map((pt) => ({
                time: pt.time as UTCTimestamp,
                value: pt.value,
                color: pt.color,
              }))
            );
          }
        } else {
          const lineApi = s.api as ISeriesApi<'Line'>;
          if (canUpdateIndicator) {
            try {
              for (let i = prevData.length - 1; i < nextData.length; i++) {
                const prevPt = prevData[i];
                const nextPt = nextData[i];
                if (prevPt && prevPt.time === nextPt.time && prevPt.value === nextPt.value) {
                  continue;
                }
                lineApi.update({
                  time: nextPt.time as UTCTimestamp,
                  value: nextPt.value,
                });
              }
            } catch {
              lineApi.setData(
                nextData.map((pt) => ({
                  time: pt.time as UTCTimestamp,
                  value: pt.value,
                }))
              );
            }
          } else {
            lineApi.setData(
              nextData.map((pt) => ({
                time: pt.time as UTCTimestamp,
                value: pt.value,
              }))
            );
          }
        }
        s.lastPlotData = nextData;
      }
    }
  }, [computedIndicators, scheduleRedraw]);

  // Render active price alerts as dashed horizontal lines on the candlestick series
  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    if (!candleSeries) return;

    for (const pl of alertPriceLinesRef.current) {
      try {
        candleSeries.removePriceLine(pl);
      } catch {
        // ignore if already removed
      }
    }
    alertPriceLinesRef.current = [];

    for (const alert of symbolAlerts) {
      if (!alert.active) continue;
      const line = candleSeries.createPriceLine({
        price: alert.targetPrice,
        color: '#F59E0B',
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `Alert ${alert.condition === 'above' ? '▲' : alert.condition === 'below' ? '▼' : '◆'}`,
      });
      alertPriceLinesRef.current.push(line);
    }
  }, [symbolAlerts]);

  // Render active Paper Trading position (entry, SL, TP) and open limit orders on the candlestick series
  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    if (!candleSeries) return;

    for (const pl of paperPriceLinesRef.current) {
      try {
        candleSeries.removePriceLine(pl);
      } catch {
        // ignore if already removed
      }
    }
    paperPriceLinesRef.current = [];

    if (paperPosition) {
      paperPriceLinesRef.current.push(
        candleSeries.createPriceLine({
          price: paperPosition.avgPrice,
          color: paperPosition.side === 'long' ? '#10B981' : '#EF4444',
          lineWidth: 1,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          title: `${paperPosition.side === 'long' ? 'Long' : 'Short'} ${paperPosition.quantity}`,
        })
      );
      if (paperPosition.stopLoss !== null) {
        paperPriceLinesRef.current.push(
          candleSeries.createPriceLine({
            price: paperPosition.stopLoss,
            color: '#F43F5E',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: 'SL',
          })
        );
      }
      if (paperPosition.takeProfit !== null) {
        paperPriceLinesRef.current.push(
          candleSeries.createPriceLine({
            price: paperPosition.takeProfit,
            color: '#22C55E',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: 'TP',
          })
        );
      }
    }

    for (const order of paperOpenOrders) {
      if (order.status !== 'open') continue;
      paperPriceLinesRef.current.push(
        candleSeries.createPriceLine({
          price: order.requestedPrice,
          color: '#38BDF8',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: `${order.side === 'buy' ? 'Buy' : 'Sell'} Limit ${order.quantity}`,
        })
      );
    }
  }, [paperPosition, paperOpenOrders]);

  useEffect(() => {
    scheduleRedraw();
  }, [drawings, selectedDrawingId, hideAllDrawings, scheduleRedraw]);

  // Clear pending draft if user switches active tool
  useEffect(() => {
    draftRef.current = null;
    dragRef.current = null;
    isFreehandDrawingRef.current = false;
    blockChartGestureRef.current = false;
    setChartInteractionEnabled(true);
    setCursorStyle(
      replayPickingStartBar ? 'col-resize' : activeTool === 'cursor' ? 'default' : 'crosshair'
    );
    if (!replayPickingStartBar) {
      replayHoverXRef.current = null;
    }
    scheduleRedraw();
  }, [activeTool, replayPickingStartBar, scheduleRedraw, setChartInteractionEnabled]);

  // Reset editing text when selection changes
  useEffect(() => {
    if (editingTextId && editingTextId !== selectedDrawingId) {
      setEditingTextId(null);
    }
  }, [selectedDrawingId, editingTextId]);

  function getLocalPoint(clientX: number, clientY: number): CanvasPoint | null {
    const plotEl = getPanePlotElement(chartRef.current);
    if (!plotEl) return null;
    const rect = plotEl.getBoundingClientRect();
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
    };
  }

  function isInsidePlotArea(pt: CanvasPoint): boolean {
    const chart = chartRef.current;
    if (!chart) return false;
    const size = chart.paneSize(0);
    return pt.x >= 0 && pt.y >= 0 && pt.x <= size.width && pt.y <= size.height;
  }

  function snapPoint(pt: CanvasPoint, disableMagnet = false): DrawingAnchor | null {
    const chart = chartRef.current;
    const mapper = getMapper();
    if (!chart || !mapper) return null;
    return snapAnchorWithMagnet({
      x: pt.x,
      y: pt.y,
      chart,
      candles: candlesRef.current,
      helpers: mapper,
      magnetEnabled: !disableMagnet && magnetEnabled,
    });
  }

  function finalizeDrawing(
    toolId: Exclude<DrawingToolId, 'cursor'>,
    anchors: DrawingAnchor[],
    text?: string
  ) {
    const plugin = getDrawingTool(toolId);
    if (!plugin) return;

    const finalAnchors =
      (toolId === 'long' || toolId === 'short') && anchors.length >= 2
        ? buildPositionAnchors(toolId, anchors[0], anchors[1])
        : anchors;

    const created: DrawingObject = {
      id: createDrawingId(),
      symbol,
      type: toolId,
      anchors: finalAnchors,
      style: { ...plugin.defaultStyle },
      text,
      locked: false,
      hidden: false,
    };
    draftRef.current = null;
    blockChartGestureRef.current = false;
    setChartInteractionEnabled(true);
    onAddDrawing(created);
    if (toolId === 'text') {
      setEditingTextId(created.id);
    }
    scheduleRedraw();
  }

  function hitTestTopmost(pt: CanvasPoint): { drawing: DrawingObject; handleIndex?: number } | null {
    if (hideAllRef.current) return null;
    const mapper = getMapper();
    if (!mapper) return null;

    for (let i = drawingsRef.current.length - 1; i >= 0; i--) {
      const drawing = drawingsRef.current[i];
      if (drawing.hidden) continue;
      const plugin = getDrawingTool(drawing.type);
      if (!plugin) continue;
      const res = plugin.hitTest(pt, drawing, {
        ...mapper,
        selected: drawing.id === selectedIdRef.current,
      });
      if (res.hit) {
        return { drawing, handleIndex: res.handleIndex };
      }
    }
    return null;
  }

  function capturePointerSafely(el: HTMLDivElement, pointerId: number) {
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // ignore if pointer is synthetic or already released
    }
  }

  function releasePointerSafely(el: HTMLDivElement, pointerId: number) {
    try {
      if (el.hasPointerCapture(pointerId)) {
        el.releasePointerCapture(pointerId);
      }
    } catch {
      // ignore
    }
  }

  function handleMouseDownCapture(e: ReactMouseEvent<HTMLDivElement>) {
    if (isChartUiTarget(e.target)) return;
    if (e.button !== 0) return;
    const pt = getLocalPoint(e.clientX, e.clientY);
    if (!pt || !isInsidePlotArea(pt)) return;

    if (replayPickingRef.current || activeTool !== 'cursor' || blockChartGestureRef.current) {
      e.stopPropagation();
    }
  }

  function handleTouchStartCapture(e: ReactTouchEvent<HTMLDivElement>) {
    if (isChartUiTarget(e.target)) return;
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    const pt = getLocalPoint(touch.clientX, touch.clientY);
    if (!pt || !isInsidePlotArea(pt)) return;

    if (replayPickingRef.current || activeTool !== 'cursor') {
      e.stopPropagation();
      return;
    }
    if (hitTestTopmost(pt)) {
      e.stopPropagation();
    }
  }

  function handlePointerDownCapture(e: ReactPointerEvent<HTMLDivElement>) {
    if (isChartUiTarget(e.target)) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!e.isPrimary) return;

    const pt = getLocalPoint(e.clientX, e.clientY);
    if (!pt) return;

    // If user is picking a Replay start bar, resolve bar timestamp cleanly
    if (replayPickingRef.current && onPickReplayStartBar && isInsidePlotArea(pt)) {
      blockChartGestureRef.current = true;
      e.stopPropagation();
      e.preventDefault();
      const mapper = getMapper();
      const pickedTime = mapper?.xToTime(pt.x);
      if (pickedTime !== null && pickedTime !== undefined) {
        replayHoverXRef.current = null;
        onPickReplayStartBar(pickedTime);
      }
      blockChartGestureRef.current = false;
      return;
    }

    // If user is clicking on the price scale, time scale, or an indicator sub-pane
    if (!isInsidePlotArea(pt)) {
      blockChartGestureRef.current = false;
      return;
    }

    if (activeTool === 'cursor') {
      const hit = hitTestTopmost(pt);
      if (hit) {
        blockChartGestureRef.current = true;
        setChartInteractionEnabled(false);
        capturePointerSafely(e.currentTarget, e.pointerId);
        e.stopPropagation();
        e.preventDefault();
        onSelectDrawing(hit.drawing.id);

        if (!hit.drawing.locked && !lockAllDrawings) {
          const startAnchors = hit.drawing.anchors.map((a) => ({ ...a }));
          dragRef.current = {
            mode: hit.handleIndex !== undefined ? 'resize' : 'move',
            drawingId: hit.drawing.id,
            handleIndex: hit.handleIndex,
            startPixel: pt,
            startAnchors,
            latestAnchors: startAnchors,
            moved: false,
          };
          setCursorStyle(hit.handleIndex !== undefined ? 'crosshair' : 'grabbing');
        }
        scheduleRedraw();
      } else {
        blockChartGestureRef.current = false;
        setChartInteractionEnabled(true);
        if (selectedIdRef.current !== null) {
          onSelectDrawing(null);
        }
      }
      return;
    }

    // Placement mode for active drawing tool
    blockChartGestureRef.current = true;
    setChartInteractionEnabled(false);
    capturePointerSafely(e.currentTarget, e.pointerId);
    e.stopPropagation();
    e.preventDefault();

    const plugin = getDrawingTool(activeTool);
    if (!plugin) {
      blockChartGestureRef.current = false;
      setChartInteractionEnabled(true);
      return;
    }

    const anchor = snapPoint(pt, activeTool === 'brush' || activeTool === 'text');
    if (!anchor) {
      blockChartGestureRef.current = false;
      setChartInteractionEnabled(true);
      return;
    }

    if (plugin.interactionMode === 'single-click') {
      finalizeDrawing(
        activeTool,
        [anchor],
        activeTool === 'text' ? 'Text note' : undefined
      );
      return;
    }

    if (plugin.interactionMode === 'freehand') {
      isFreehandDrawingRef.current = true;
      draftRef.current = {
        toolId: activeTool,
        anchors: [anchor],
        startPixel: pt,
        step: 1,
      };
      scheduleRedraw();
      return;
    }

    if (plugin.interactionMode === 'two-point') {
      const existing = draftRef.current;
      if (!existing || existing.toolId !== activeTool) {
        draftRef.current = {
          toolId: activeTool,
          anchors: [anchor, anchor],
          startPixel: pt,
          step: 1,
        };
        scheduleRedraw();
      } else {
        finalizeDrawing(activeTool, [existing.anchors[0], anchor]);
      }
      return;
    }

    if (plugin.interactionMode === 'three-point') {
      const existing = draftRef.current;
      if (!existing || existing.toolId !== activeTool) {
        draftRef.current = {
          toolId: activeTool,
          anchors: [anchor, anchor],
          startPixel: pt,
          step: 1,
        };
        scheduleRedraw();
      } else if (existing.step === 1) {
        draftRef.current = {
          ...existing,
          anchors: [existing.anchors[0], anchor, anchor],
          step: 2,
        };
        scheduleRedraw();
      } else {
        finalizeDrawing(activeTool, [existing.anchors[0], existing.anchors[1], anchor]);
      }
    }
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!e.isPrimary) return;
    const pt = getLocalPoint(e.clientX, e.clientY);
    if (!pt) return;

    // Dragging an existing drawing (move or resize)
    const drag = dragRef.current;
    if (drag) {
      e.stopPropagation();
      const drawing = drawingsRef.current.find((d) => d.id === drag.drawingId);
      const mapper = getMapper();
      if (!drawing || !mapper) return;

      const dist = Math.hypot(pt.x - drag.startPixel.x, pt.y - drag.startPixel.y);
      if (dist > 2) drag.moved = true;

      if (drag.mode === 'resize' && drag.handleIndex !== undefined) {
        const snapped = snapPoint(pt, drawing.type === 'text' || drawing.type === 'brush');
        if (!snapped) return;
        const plugin = getDrawingTool(drawing.type);
        let nextAnchors: DrawingAnchor[];
        if (plugin?.onHandleDrag) {
          nextAnchors = plugin.onHandleDrag(
            { ...drawing, anchors: drag.startAnchors },
            drag.handleIndex,
            snapped
          );
        } else {
          nextAnchors = drag.startAnchors.map((a, idx) =>
            idx === drag.handleIndex ? snapped : { ...a }
          );
        }
        drag.latestAnchors = nextAnchors;
        onUpdateDrawingAnchors(drawing.id, nextAnchors, false);
        scheduleRedraw();
        return;
      }

      if (drag.mode === 'move') {
        const dx = pt.x - drag.startPixel.x;
        const dy = pt.y - drag.startPixel.y;
        const nextAnchors: DrawingAnchor[] = [];
        for (const orig of drag.startAnchors) {
          const ox = mapper.timeToX(orig.time);
          const oy = mapper.priceToY(orig.price);
          if (ox === null || oy === null) {
            nextAnchors.push({ ...orig });
            continue;
          }
          const nt = mapper.xToTime(ox + dx);
          const np = mapper.yToPrice(oy + dy);
          nextAnchors.push({
            time: nt ?? orig.time,
            price: np ?? orig.price,
          });
        }
        drag.latestAnchors = nextAnchors;
        onUpdateDrawingAnchors(drawing.id, nextAnchors, false);
        scheduleRedraw();
        return;
      }
    }

    // Active placement draft preview
    const draft = draftRef.current;
    if (draft) {
      if (draft.toolId === 'brush' && isFreehandDrawingRef.current) {
        const mapper = getMapper();
        if (!mapper) return;
        const lastAnchor = draft.anchors[draft.anchors.length - 1];
        const lx = mapper.timeToX(lastAnchor.time);
        const ly = mapper.priceToY(lastAnchor.price);
        if (lx !== null && ly !== null && Math.hypot(pt.x - lx, pt.y - ly) >= 4) {
          const nextAnchor = snapPoint(pt, true);
          if (nextAnchor && draft.anchors.length < 1500) {
            draft.anchors.push(nextAnchor);
            scheduleRedraw();
          }
        }
        return;
      }

      const anchor = snapPoint(pt, draft.toolId === 'text' || draft.toolId === 'brush');
      if (!anchor) return;
      if (draft.step === 1 && draft.anchors.length >= 2) {
        draft.anchors = [draft.anchors[0], anchor];
        scheduleRedraw();
      } else if (draft.step === 2 && draft.anchors.length >= 3) {
        draft.anchors = [draft.anchors[0], draft.anchors[1], anchor];
        scheduleRedraw();
      }
      return;
    }

    // Replay start bar picker guide tracking
    if (replayPickingRef.current) {
      replayHoverXRef.current = isInsidePlotArea(pt) ? pt.x : null;
      setCursorStyle(isInsidePlotArea(pt) ? 'col-resize' : 'default');
      scheduleRedraw();
      return;
    }

    // Hover hit-testing in cursor mode
    if (activeTool === 'cursor' && isInsidePlotArea(pt) && !isChartUiTarget(e.target)) {
      const hit = hitTestTopmost(pt);
      if (hit) {
        setCursorStyle(
          hit.handleIndex !== undefined
            ? 'crosshair'
            : hit.drawing.locked || lockAllDrawings
              ? 'pointer'
              : 'grab'
        );
      } else {
        setCursorStyle('default');
      }
    }
  }

  function finishActiveInteraction(pointerId: number, el: HTMLDivElement, pt: CanvasPoint | null, commitDrag: boolean) {
    releasePointerSafely(el, pointerId);
    blockChartGestureRef.current = false;
    setChartInteractionEnabled(true);

    const drag = dragRef.current;
    if (drag) {
      dragRef.current = null;
      if (commitDrag && drag.moved) {
        onUpdateDrawingAnchors(drag.drawingId, drag.latestAnchors, true);
      } else if (!commitDrag && drag.moved) {
        onUpdateDrawingAnchors(drag.drawingId, drag.startAnchors, false);
      }
      setCursorStyle('grab');
      scheduleRedraw();
      return;
    }

    const draft = draftRef.current;
    if (draft && draft.toolId === 'brush' && isFreehandDrawingRef.current) {
      isFreehandDrawingRef.current = false;
      if (commitDrag && draft.anchors.length >= 2) {
        finalizeDrawing('brush', draft.anchors);
      } else {
        draftRef.current = null;
        scheduleRedraw();
      }
      return;
    }

    // Support drag-to-place for two-point tools when dragged >= 14px
    if (commitDrag && draft && draft.toolId !== 'channel' && draft.anchors.length === 2) {
      if (pt && Math.hypot(pt.x - draft.startPixel.x, pt.y - draft.startPixel.y) >= 14) {
        const anchor = snapPoint(pt);
        if (anchor) {
          finalizeDrawing(draft.toolId, [draft.anchors[0], anchor]);
        }
      }
    }
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (!e.isPrimary) return;
    const pt = getLocalPoint(e.clientX, e.clientY);
    finishActiveInteraction(e.pointerId, e.currentTarget, pt, true);
  }

  function handlePointerCancel(e: ReactPointerEvent<HTMLDivElement>) {
    if (!e.isPrimary) return;
    finishActiveInteraction(e.pointerId, e.currentTarget, null, false);
  }

  function handleDoubleClick(e: ReactMouseEvent<HTMLDivElement>) {
    if (isChartUiTarget(e.target)) return;
    if (activeTool !== 'cursor') return;
    const pt = getLocalPoint(e.clientX, e.clientY);
    if (!pt || !isInsidePlotArea(pt)) return;
    const hit = hitTestTopmost(pt);
    if (hit && hit.drawing.type === 'text') {
      e.stopPropagation();
      onSelectDrawing(hit.drawing.id);
      setEditingTextId(hit.drawing.id);
    }
  }

  const activeBar: HoverOhlcv | null =
    hoverBar ?? (candles.length > 0 ? candles[candles.length - 1] : null);

  const barDeltaPct =
    activeBar && activeBar.open !== 0
      ? ((activeBar.close - activeBar.open) / activeBar.open) * 100
      : null;

  const isBarUp = activeBar ? activeBar.close >= activeBar.open : true;

  const selectedDrawing = useMemo(
    () => drawings.find((d) => d.id === selectedDrawingId && !d.hidden) ?? null,
    [drawings, selectedDrawingId]
  );

  const hiddenCount = useMemo(
    () => drawings.filter((d) => d.hidden).length,
    [drawings]
  );

  function handleFitContent() {
    chartRef.current?.timeScale().fitContent();
    scheduleRedraw();
  }

  function handleZoom(direction: 'in' | 'out') {
    const chart = chartRef.current;
    if (!chart || candlesRef.current.length === 0) return;
    const timeScale = chart.timeScale();
    const range = timeScale.getVisibleLogicalRange();
    if (!range) return;

    const span = Math.max(1, range.to - range.from);
    const factor = 0.72;
    const minSpan = 5;
    const maxSpan = Math.max(candlesRef.current.length * 1.25, 40);
    const nextSpan =
      direction === 'in'
        ? Math.max(minSpan, span * factor)
        : Math.min(maxSpan, span / factor);

    const lastIdx = candlesRef.current.length - 1;
    const anchoredToRight = range.to >= lastIdx - 5;

    let nextFrom: number;
    let nextTo: number;
    if (anchoredToRight) {
      nextTo = range.to;
      nextFrom = nextTo - nextSpan;
    } else {
      const center = (range.from + range.to) / 2;
      nextFrom = center - nextSpan / 2;
      nextTo = center + nextSpan / 2;
    }

    timeScale.setVisibleLogicalRange({ from: nextFrom, to: nextTo });
    scheduleRedraw();
  }

  return (
    <div
      ref={wrapperRef}
      onPointerDownCapture={handlePointerDownCapture}
      onMouseDownCapture={handleMouseDownCapture}
      onTouchStartCapture={handleTouchStartCapture}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onWheel={() => scheduleRedraw()}
      onDoubleClick={handleDoubleClick}
      style={{ cursor: cursorStyle }}
      className="relative flex-1 min-h-0 w-full bg-white dark:bg-[#000000] overflow-hidden touch-none"
    >
      {/* OHLCV Crosshair Readout + Active Indicators Legend */}
      <div className="pointer-events-none absolute top-3 left-3 right-14 z-20 flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="font-semibold text-slate-900 dark:text-neutral-100">
            {meta?.symbol || symbol}
          </span>
          {meta?.exchange && (
            <span className="text-slate-500 dark:text-neutral-400">
              {meta.exchange}
              {meta.currency ? ` · ${meta.currency}` : ''}
            </span>
          )}
          {activeBar && (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono-tabular">
              <span className="text-slate-500 dark:text-neutral-400">
                O <span className={isBarUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{formatPrice(activeBar.open)}</span>
              </span>
              <span className="text-slate-500 dark:text-neutral-400">
                H <span className={isBarUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{formatPrice(activeBar.high)}</span>
              </span>
              <span className="text-slate-500 dark:text-neutral-400">
                L <span className={isBarUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{formatPrice(activeBar.low)}</span>
              </span>
              <span className="text-slate-500 dark:text-neutral-400">
                C <span className={isBarUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{formatPrice(activeBar.close)}</span>
              </span>
              {barDeltaPct !== null && (
                <span className={isBarUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                  {barDeltaPct >= 0 ? '+' : ''}
                  {barDeltaPct.toFixed(2)}%
                </span>
              )}
              <span className="text-slate-500 dark:text-neutral-400">
                Vol <span className="text-slate-700 dark:text-neutral-300">{formatVolume(activeBar.volume)}</span>
              </span>
            </div>
          )}
        </div>

        {/* Active Indicator Legend Strip */}
        {computedIndicators.length > 0 && (
          <div
            data-chart-ui="true"
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]"
          >
            {computedIndicators.map(({ config, title, result }) => {
              const targetTime = hoverBar?.time ?? candles[candles.length - 1]?.time;
              const mainPlot = result.plots.find((p) => p.type === 'line') ?? result.plots[0];
              const pt =
                config.visible && mainPlot && targetTime !== undefined
                  ? mainPlot.data.find((d) => d.time === targetTime) ??
                    mainPlot.data[mainPlot.data.length - 1]
                  : undefined;
              const swatch =
                typeof config.params.color === 'string'
                  ? config.params.color
                  : typeof config.params.macdColor === 'string'
                    ? config.params.macdColor
                    : '#38BDF8';

              return (
                <div
                  key={config.instanceId}
                  className={`inline-flex items-center gap-1.5 py-0.5 ${
                    config.visible
                      ? 'text-slate-700 dark:text-neutral-300'
                      : 'text-slate-400 dark:text-neutral-500'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-xs shrink-0"
                    style={{ backgroundColor: swatch }}
                  />
                  <span className="font-medium whitespace-nowrap">{title}</span>
                  {config.visible && pt && (
                    <span className="font-mono-tabular text-sky-600 dark:text-sky-400">
                      {formatPrice(pt.value)}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onToggleIndicatorVisibility(config.instanceId)}
                    title={config.visible ? 'Hide indicator' : 'Show indicator'}
                    aria-label={config.visible ? 'Hide indicator' : 'Show indicator'}
                    className="p-0.5 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    {config.visible ? (
                      <Eye className="w-3 h-3" />
                    ) : (
                      <EyeOff className="w-3 h-3" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onEditIndicator(config.instanceId)}
                    title="Indicator settings"
                    aria-label="Indicator settings"
                    className="p-0.5 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <Settings2 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveIndicator(config.instanceId)}
                    title="Remove indicator"
                    aria-label="Remove indicator"
                    className="p-0.5 text-slate-400 hover:text-rose-500 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Replay / Active drawing placement hint */}
      {replayPickingStartBar ? (
        <div className="pointer-events-none absolute top-3 right-20 z-20 px-2.5 py-1 rounded bg-sky-500 text-neutral-950 text-[11px] font-semibold shadow">
          Click any bar on the chart to start Replay
        </div>
      ) : activeTool !== 'cursor' ? (
        <div className="pointer-events-none absolute top-3 right-20 z-20 px-2.5 py-1 rounded bg-sky-500/15 border border-sky-500/30 text-[11px] font-medium text-sky-600 dark:text-sky-300">
          {getDrawingTool(activeTool)?.label ?? activeTool}
          {magnetEnabled ? ' · Magnet' : ''}
        </div>
      ) : null}

      {/* Selected Drawing Floating Inspector */}
      {selectedDrawing && activeTool === 'cursor' && (
        <DrawingInspector
          key={selectedDrawing.id}
          drawing={selectedDrawing}
          editingText={editingTextId === selectedDrawing.id}
          onStartEditText={() => setEditingTextId(selectedDrawing.id)}
          onStopEditText={() => setEditingTextId(null)}
          onUpdate={(updates) => onRestyleDrawing(selectedDrawing.id, updates)}
          onDelete={() => onDeleteDrawing(selectedDrawing.id)}
        />
      )}

      {/* Chart Canvas */}
      <div ref={containerRef} className="w-full h-full" />

      {/* Bottom-right chart zoom & fit controls */}
      {candles.length > 0 && (
        <div
          data-chart-ui="true"
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-9 right-16 z-20 flex items-center gap-1"
        >
          <button
            type="button"
            onClick={() => handleZoom('out')}
            title="Decrease graph size (zoom out)"
            aria-label="Decrease graph size"
            className="w-8 h-8 flex items-center justify-center rounded-md border border-slate-200 dark:border-neutral-800 bg-white/90 dark:bg-[#0A0A0A]/90 text-slate-600 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleZoom('in')}
            title="Increase graph size (zoom in)"
            aria-label="Increase graph size"
            className="w-8 h-8 flex items-center justify-center rounded-md border border-slate-200 dark:border-neutral-800 bg-white/90 dark:bg-[#0A0A0A]/90 text-slate-600 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitContent}
            title="Fit chart to loaded candles"
            aria-label="Fit chart to loaded candles"
            className="w-8 h-8 flex items-center justify-center rounded-md border border-slate-200 dark:border-neutral-800 bg-white/90 dark:bg-[#0A0A0A]/90 text-slate-600 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Required TradingView Lightweight Charts attribution + hidden drawings unhide */}
      <div
        data-chart-ui="true"
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute bottom-2 left-3 z-20 flex items-center gap-2 text-[11px] text-slate-500 dark:text-neutral-400"
      >
        <a
          href="https://www.tradingview.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-slate-900 dark:hover:text-neutral-200 underline underline-offset-2 transition-colors"
        >
          Charts by TradingView
        </a>
        <span aria-hidden="true">·</span>
        <span>Timezone: {timezone}</span>
        {hiddenCount > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onShowAllHidden}
              className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
            >
              Show {hiddenCount} hidden
            </button>
          </>
        )}
      </div>

      {/* Loading overlay */}
      {loading && candles.length === 0 && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-white/85 dark:bg-[#000000]/85 px-4">
          <div className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-neutral-300">
            <RefreshCw className="w-4 h-4 animate-spin text-sky-500" />
            <span>Loading {symbol} ({interval}) candles...</span>
          </div>
        </div>
      )}

      {/* Error / Empty state when no candles are available */}
      {!loading && candles.length === 0 && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-white/95 dark:bg-[#000000]/95 px-6 text-center">
          <p className="text-sm font-medium text-slate-900 dark:text-neutral-100 mb-1.5">
            {error ? `Unable to load ${symbol}` : `No OHLCV candles available for ${symbol}`}
          </p>
          <p className="text-xs text-slate-500 dark:text-neutral-400 max-w-md mb-4">
            {error || 'Yahoo Finance returned no price bars for this symbol and timeframe.'}
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="h-10 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 text-neutral-950 text-xs font-semibold transition-colors cursor-pointer"
          >
            Retry fetch
          </button>
        </div>
      )}
    </div>
  );
}
