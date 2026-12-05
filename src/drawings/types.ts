import type { CandleBar } from '../types/chart';

export type DrawingToolId =
  | 'cursor'
  | 'trendline'
  | 'ray'
  | 'horizontal'
  | 'vertical'
  | 'rectangle'
  | 'channel'
  | 'fib'
  | 'text'
  | 'brush'
  | 'measure'
  | 'long'
  | 'short';

export interface DrawingAnchor {
  time: number;
  price: number;
}

export interface DrawingStyle {
  color: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  fillColor?: string;
  fillOpacity?: number;
  fontSize?: number;
}

export interface DrawingObject {
  id: string;
  symbol: string;
  type: Exclude<DrawingToolId, 'cursor'>;
  anchors: DrawingAnchor[];
  style: DrawingStyle;
  text?: string;
  locked: boolean;
  hidden: boolean;
}

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface DrawingHandle {
  x: number;
  y: number;
  index: number;
  label?: string;
}

export interface DrawingHitResult {
  hit: boolean;
  handleIndex?: number;
  distance: number;
}

export interface DrawingRenderHelpers {
  timeToX: (time: number) => number | null;
  priceToY: (price: number) => number | null;
  xToTime: (x: number) => number | null;
  yToPrice: (y: number) => number | null;
  width: number;
  height: number;
  theme: 'dark' | 'light';
  candles: CandleBar[];
  selected: boolean;
  formatPrice: (price: number) => string;
  formatTime: (time: number) => string;
}

export type ToolInteractionMode =
  | 'cursor'
  | 'single-click'
  | 'two-point'
  | 'three-point'
  | 'freehand';

export interface DrawingToolPlugin {
  id: DrawingToolId;
  label: string;
  interactionMode: ToolInteractionMode;
  supportsFill?: boolean;
  supportsText?: boolean;
  defaultStyle: DrawingStyle;
  render: (
    ctx: CanvasRenderingContext2D,
    drawing: DrawingObject,
    helpers: DrawingRenderHelpers
  ) => void;
  getHandles: (drawing: DrawingObject, helpers: DrawingRenderHelpers) => DrawingHandle[];
  hitTest: (
    point: CanvasPoint,
    drawing: DrawingObject,
    helpers: DrawingRenderHelpers
  ) => DrawingHitResult;
  onHandleDrag?: (
    drawing: DrawingObject,
    handleIndex: number,
    nextAnchor: DrawingAnchor
  ) => DrawingAnchor[];
}
