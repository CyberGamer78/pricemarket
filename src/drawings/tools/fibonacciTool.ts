import {
  applyLineStyle,
  distToSegment,
  drawHandles,
  hexToRgba,
  hitTestHandles,
} from '../geometry';
import type { CanvasPoint, DrawingHandle, DrawingObject, DrawingRenderHelpers, DrawingToolPlugin } from '../types';

const FIB_LEVELS = [
  { ratio: 0, color: '#94A3B8' },
  { ratio: 0.236, color: '#EF4444' },
  { ratio: 0.382, color: '#F59E0B' },
  { ratio: 0.5, color: '#10B981' },
  { ratio: 0.618, color: '#38BDF8' },
  { ratio: 0.786, color: '#818CF8' },
  { ratio: 1, color: '#94A3B8' },
] as const;

function resolvePoints(drawing: DrawingObject, helpers: DrawingRenderHelpers): [CanvasPoint, CanvasPoint] | null {
  if (drawing.anchors.length < 2) return null;
  const x1 = helpers.timeToX(drawing.anchors[0].time);
  const y1 = helpers.priceToY(drawing.anchors[0].price);
  const x2 = helpers.timeToX(drawing.anchors[1].time);
  const y2 = helpers.priceToY(drawing.anchors[1].price);
  if (x1 === null || y1 === null || x2 === null || y2 === null) return null;
  return [
    { x: x1, y: y1 },
    { x: x2, y: y2 },
  ];
}

const fibonacciTool: DrawingToolPlugin = {
  id: 'fib',
  label: 'Fibonacci Retracement',
  interactionMode: 'two-point',
  supportsFill: true,
  defaultStyle: {
    color: '#38BDF8',
    lineWidth: 1,
    lineStyle: 'solid',
    fillOpacity: 0.08,
  },
  render(ctx, drawing, helpers) {
    const pts = resolvePoints(drawing, helpers);
    if (!pts) return;
    const [p1, p2] = pts;
    const a0 = drawing.anchors[0];
    const a1 = drawing.anchors[1];

    const left = Math.min(p1.x, p2.x);
    const right = Math.max(p1.x, p2.x);
    const spanX = Math.max(40, right - left);
    const endX = left + spanX;
    const priceDiff = a0.price - a1.price;

    ctx.save();

    // Diagonal anchor guide
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = hexToRgba(drawing.style.color, 0.55);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();

    const fillAlpha = drawing.style.fillOpacity ?? 0.08;
    const levelYs: Array<{ ratio: number; price: number; y: number; color: string }> = [];
    for (const lvl of FIB_LEVELS) {
      const levelPrice = a1.price + priceDiff * lvl.ratio;
      const y = helpers.priceToY(levelPrice);
      if (y !== null) {
        levelYs.push({ ratio: lvl.ratio, price: levelPrice, y, color: lvl.color });
      }
    }

    // Subtle shaded bands between adjacent levels
    if (fillAlpha > 0) {
      for (let i = 0; i < levelYs.length - 1; i++) {
        const cur = levelYs[i];
        const next = levelYs[i + 1];
        ctx.fillStyle = hexToRgba(next.color, fillAlpha);
        const top = Math.min(cur.y, next.y);
        const h = Math.abs(next.y - cur.y);
        ctx.fillRect(left, top, endX - left, h);
      }
    }

    // Level lines & labels
    ctx.font = "500 11px 'JetBrains Mono', monospace";
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'left';

    for (const lvl of levelYs) {
      applyLineStyle(ctx, { ...drawing.style, color: lvl.color });
      ctx.beginPath();
      ctx.moveTo(left, lvl.y);
      ctx.lineTo(endX, lvl.y);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = lvl.color;
      const text = `${lvl.ratio} (${helpers.formatPrice(lvl.price)})`;
      ctx.fillText(text, left + 4, lvl.y - 2);
    }

    ctx.restore();

    if (helpers.selected) {
      drawHandles(ctx, this.getHandles(drawing, helpers), drawing.style.color, helpers.theme);
    }
  },
  getHandles(drawing, helpers): DrawingHandle[] {
    const pts = resolvePoints(drawing, helpers);
    if (!pts) return [];
    return [
      { x: pts[0].x, y: pts[0].y, index: 0 },
      { x: pts[1].x, y: pts[1].y, index: 1 },
    ];
  },
  hitTest(point, drawing, helpers) {
    const handles = this.getHandles(drawing, helpers);
    const handleHit = hitTestHandles(point, handles);
    if (handleHit) return handleHit;

    const pts = resolvePoints(drawing, helpers);
    if (!pts) return { hit: false, distance: Infinity };
    const [p1, p2] = pts;
    const left = Math.min(p1.x, p2.x);
    const right = Math.max(left + 40, Math.max(p1.x, p2.x));
    const a0 = drawing.anchors[0];
    const a1 = drawing.anchors[1];
    const priceDiff = a0.price - a1.price;

    let minDist = distToSegment(point, p1, p2);
    for (const lvl of FIB_LEVELS) {
      const y = helpers.priceToY(a1.price + priceDiff * lvl.ratio);
      if (y !== null) {
        const d = distToSegment(point, { x: left, y }, { x: right, y });
        if (d < minDist) minDist = d;
      }
    }
    return { hit: minDist <= 8, distance: minDist };
  },
};

export default fibonacciTool;
