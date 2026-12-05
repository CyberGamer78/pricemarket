import {
  countBarsBetween,
  drawHandles,
  formatElapsedTime,
  hexToRgba,
  hitTestHandles,
} from '../geometry';
import type { CanvasPoint, DrawingHandle, DrawingObject, DrawingRenderHelpers, DrawingToolPlugin } from '../types';

function resolveCorners(drawing: DrawingObject, helpers: DrawingRenderHelpers): [CanvasPoint, CanvasPoint] | null {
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

const measureTool: DrawingToolPlugin = {
  id: 'measure',
  label: 'Measure',
  interactionMode: 'two-point',
  defaultStyle: {
    color: '#38BDF8',
    lineWidth: 1.5,
    lineStyle: 'solid',
    fillOpacity: 0.16,
  },
  render(ctx, drawing, helpers) {
    const pts = resolveCorners(drawing, helpers);
    if (!pts) return;
    const [p1, p2] = pts;
    const a0 = drawing.anchors[0];
    const a1 = drawing.anchors[1];

    const priceDiff = a1.price - a0.price;
    const pct = a0.price !== 0 ? (priceDiff / a0.price) * 100 : 0;
    const isUp = priceDiff >= 0;
    const accent = isUp ? '#10B981' : '#EF4444';

    const left = Math.min(p1.x, p2.x);
    const top = Math.min(p1.y, p2.y);
    const w = Math.abs(p2.x - p1.x);
    const h = Math.abs(p2.y - p1.y);

    ctx.save();
    ctx.fillStyle = hexToRgba(accent, drawing.style.fillOpacity ?? 0.16);
    ctx.fillRect(left, top, w, h);

    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(left, top, w, h);

    // Center crosshair arrows
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(left + w / 2, top);
    ctx.lineTo(left + w / 2, top + h);
    ctx.moveTo(left, top + h / 2);
    ctx.lineTo(left + w, top + h / 2);
    ctx.stroke();

    // Info label
    const bars = countBarsBetween(helpers.candles, a0.time, a1.time);
    const elapsed = formatElapsedTime(a1.time - a0.time);
    const line1 = `${priceDiff >= 0 ? '+' : ''}${helpers.formatPrice(priceDiff)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`;
    const line2 = `${bars} bars · ${elapsed}`;

    ctx.setLineDash([]);
    ctx.font = "600 11px 'JetBrains Mono', monospace";
    const textW = Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width);
    const boxW = textW + 18;
    const boxH = 38;
    const boxX = Math.max(6, Math.min(helpers.width - boxW - 6, left + w / 2 - boxW / 2));
    const boxY = isUp
      ? Math.max(6, top - boxH - 6)
      : Math.min(helpers.height - boxH - 6, top + h + 6);

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 6);
    ctx.fill();

    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(line1, boxX + boxW / 2, boxY + 13);
    ctx.font = "500 10px 'JetBrains Mono', monospace";
    ctx.fillText(line2, boxX + boxW / 2, boxY + 27);

    ctx.restore();

    if (helpers.selected) {
      drawHandles(ctx, this.getHandles(drawing, helpers), accent, helpers.theme);
    }
  },
  getHandles(drawing, helpers): DrawingHandle[] {
    const pts = resolveCorners(drawing, helpers);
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

    const pts = resolveCorners(drawing, helpers);
    if (!pts) return { hit: false, distance: Infinity };
    const [p1, p2] = pts;
    const left = Math.min(p1.x, p2.x);
    const right = Math.max(p1.x, p2.x);
    const top = Math.min(p1.y, p2.y);
    const bottom = Math.max(p1.y, p2.y);

    if (point.x >= left - 4 && point.x <= right + 4 && point.y >= top - 4 && point.y <= bottom + 4) {
      return { hit: true, distance: 0 };
    }
    return { hit: false, distance: Infinity };
  },
};

export default measureTool;
