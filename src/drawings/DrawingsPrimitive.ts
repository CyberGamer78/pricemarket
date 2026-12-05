import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type {
  IChartApiBase,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  PrimitiveHoveredItem,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';
import type { CandleBar, Timeframe } from '../types/chart';
import { createCoordinateMapper } from './coordinateMapper';
import { getDrawingTool } from './registry';
import type { DrawingObject, DrawingToolId } from './types';

export interface DrawingsPrimitiveSnapshot {
  candles: CandleBar[];
  interval: Timeframe;
  timezone: string;
  theme: 'dark' | 'light';
  drawings: DrawingObject[];
  selectedDrawingId: string | null;
  activeTool: DrawingToolId;
  hideAllDrawings: boolean;
  lockAllDrawings: boolean;
  draftDrawing: DrawingObject | null;
  replayPickingStartBar: boolean;
  replayHoverX: number | null;
}

class DrawingsPaneRenderer implements IPrimitivePaneRenderer {
  private readonly getSnapshot: () => DrawingsPrimitiveSnapshot;
  private readonly getContext: () => {
    chart: IChartApiBase<Time> | null;
    series: ISeriesApi<SeriesType, Time> | null;
  };

  constructor(
    getSnapshot: () => DrawingsPrimitiveSnapshot,
    getContext: () => {
      chart: IChartApiBase<Time> | null;
      series: ISeriesApi<SeriesType, Time> | null;
    }
  ) {
    this.getSnapshot = getSnapshot;
    this.getContext = getContext;
  }

  draw(target: CanvasRenderingTarget2D): void {
    const { chart, series } = this.getContext();
    if (!chart || !series) return;

    const snap = this.getSnapshot();

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const width = mediaSize.width;
      const height = mediaSize.height;
      if (width <= 0 || height <= 0) return;

      const mapper = createCoordinateMapper({
        chart: chart as unknown as import('lightweight-charts').IChartApi,
        candleSeries: series as unknown as ISeriesApi<'Candlestick'>,
        candles: snap.candles,
        interval: snap.interval,
        timezone: snap.timezone,
        width,
        height,
        theme: snap.theme,
      });

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();

      if (!snap.hideAllDrawings) {
        for (const drawing of snap.drawings) {
          if (drawing.hidden) continue;
          const plugin = getDrawingTool(drawing.type);
          if (!plugin) continue;
          plugin.render(ctx, drawing, {
            ...mapper,
            selected: drawing.id === snap.selectedDrawingId,
          });
        }
      }

      if (snap.draftDrawing && snap.draftDrawing.anchors.length > 0) {
        const plugin = getDrawingTool(snap.draftDrawing.type);
        if (plugin) {
          plugin.render(ctx, snap.draftDrawing, {
            ...mapper,
            selected: true,
          });
        }
      }

      if (snap.replayPickingStartBar && snap.replayHoverX !== null) {
        const rx = snap.replayHoverX;
        ctx.save();
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(rx, 0);
        ctx.lineTo(rx, height);
        ctx.stroke();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
        ctx.fillRect(rx, 0, Math.max(0, width - rx), height);
        ctx.restore();
      }

      ctx.restore();
    });
  }
}

class DrawingsPaneView implements IPrimitivePaneView {
  private readonly rendererImpl: DrawingsPaneRenderer;

  constructor(rendererImpl: DrawingsPaneRenderer) {
    this.rendererImpl = rendererImpl;
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'top';
  }

  renderer(): IPrimitivePaneRenderer {
    return this.rendererImpl;
  }
}

export class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  private readonly getSnapshot: () => DrawingsPrimitiveSnapshot;
  private chart: IChartApiBase<Time> | null = null;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private requestUpdateFn: (() => void) | null = null;
  private readonly views: readonly IPrimitivePaneView[];

  constructor(getSnapshot: () => DrawingsPrimitiveSnapshot) {
    this.getSnapshot = getSnapshot;
    const renderer = new DrawingsPaneRenderer(getSnapshot, () => ({
      chart: this.chart,
      series: this.series,
    }));
    this.views = [new DrawingsPaneView(renderer)];
  }

  attached(param: SeriesAttachedParameter<Time, SeriesType>): void {
    this.chart = param.chart;
    this.series = param.series;
    this.requestUpdateFn = param.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.series = null;
    this.requestUpdateFn = null;
  }

  requestUpdate(): void {
    this.requestUpdateFn?.();
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this.views;
  }

  hitTest(x: number, y: number): PrimitiveHoveredItem | null {
    if (!this.chart || !this.series) return null;
    const snap = this.getSnapshot();
    if (snap.hideAllDrawings || snap.replayPickingStartBar || snap.activeTool !== 'cursor') {
      return null;
    }

    const size = this.chart.paneSize(0);
    if (size.width <= 0 || size.height <= 0) return null;
    if (x < 0 || y < 0 || x > size.width || y > size.height) return null;

    const mapper = createCoordinateMapper({
      chart: this.chart as unknown as import('lightweight-charts').IChartApi,
      candleSeries: this.series as unknown as ISeriesApi<'Candlestick'>,
      candles: snap.candles,
      interval: snap.interval,
      timezone: snap.timezone,
      width: size.width,
      height: size.height,
      theme: snap.theme,
    });

    for (let i = snap.drawings.length - 1; i >= 0; i--) {
      const drawing = snap.drawings[i];
      if (drawing.hidden) continue;
      const plugin = getDrawingTool(drawing.type);
      if (!plugin) continue;
      const res = plugin.hitTest({ x, y }, drawing, {
        ...mapper,
        selected: drawing.id === snap.selectedDrawingId,
      });
      if (res.hit) {
        return {
          externalId: drawing.id,
          zOrder: 'top',
          hitTestPriority: res.handleIndex !== undefined ? 2 : 1,
          cursorStyle:
            res.handleIndex !== undefined
              ? 'crosshair'
              : drawing.locked || snap.lockAllDrawings
                ? 'pointer'
                : 'grab',
        };
      }
    }

    return null;
  }
}
