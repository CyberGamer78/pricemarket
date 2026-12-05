import {
  applyLineStyle,
  distToSegment,
  drawHandles,
  hexToRgba,
  hitTestHandles,
} from '../geometry';
import type { CanvasPoint, DrawingHandle, DrawingObject, DrawingRenderHelpers, DrawingToolPlugin } from '../types';

function resolveChannel(
  drawing: DrawingObject,
  helpers: DrawingRenderHelpers
): { p1: CanvasPoint; p2: CanvasPoint; p3: CanvasPoint; p4: CanvasPoint } | null {
  if (drawing.anchors.length < 3) return null;
  const x1 = helpers.timeToX(drawing.anchors[0].time);
  const y1 = helpers.priceToY(drawing.anchors[0].price);
  const x2 = helpers.timeToX(drawing.anchors[1].time);
  const y2 = helpers.priceToY(drawing.anchors[1].price);
  const x3 = helpers.timeToX(drawing.anchors[2].time);
  const y3 = helpers.priceToY(drawing.anchors[2].price);
  if (x1 === null || y1 === null || x2 === null || y2 === null || x3 === null || y3 === null) {
    return null;
  }

  // Parallel offset computed from anchor 2 relative to baseline (anchor 0 -> anchor 1)
  const p1 = { x: x1, y: y1 };
  const p2 = { x: x2, y: y2 };
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dyOffset = y3 - (Math.abs(dx) > 0.001 ? p1.y + ((x3 - p1.x) / dx) * dy : p1.y);
  const p3 = { x: p1.x, y: p1.y + dyOffset };
  const p4 = { x: p2.x, y: p2.y + dyOffset };
  return { p1, p2, p3, p4 };
}

const parallelChannelTool: DrawingToolPlugin = {
  id: 'channel',
  label: 'Parallel Channel',
  interactionMode: 'three-point',
  supportsFill: true,
  defaultStyle: {
    color: '#38BDF8',
    lineWidth: 1.5,
    lineStyle: 'solid',
    fillColor: '#38BDF8',
    fillOpacity: 0.1,
  },
  render(ctx, drawing, helpers) {
    if (drawing.anchors.length === 2) {
      // Preview baseline during 3-point placement
      const x1 = helpers.timeToX(drawing.anchors[0].time);
      const y1 = helpers.priceToY(drawing.anchors[0].price);
      const x2 = helpers.timeToX(drawing.anchors[1].time);
      const y2 = helpers.priceToY(drawing.anchors[1].price);
      if (x1 === null || y1 === null || x2 === null || y2 === null) return;
      ctx.save();
      applyLineStyle(ctx, drawing.style);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const ch = resolveChannel(drawing, helpers);
    if (!ch) return;
    const { p1, p2, p3, p4 } = ch;

    ctx.save();
    const fillAlpha = drawing.style.fillOpacity ?? 0.1;
    if (fillAlpha > 0) {
      ctx.fillStyle = hexToRgba(drawing.style.fillColor || drawing.style.color, fillAlpha);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.lineTo(p4.x, p4.y);
      ctx.lineTo(p3.x, p3.y);
      ctx.closePath();
      ctx.fill();
    }

    applyLineStyle(ctx, drawing.style);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.moveTo(p3.x, p3.y);
    ctx.lineTo(p4.x, p4.y);
    ctx.stroke();

    // Dashed midline
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = hexToRgba(drawing.style.color, 0.65);
    ctx.beginPath();
    ctx.moveTo((p1.x + p3.x) / 2, (p1.y + p3.y) / 2);
    ctx.lineTo((p2.x + p4.x) / 2, (p2.y + p4.y) / 2);
    ctx.stroke();
    ctx.restore();

    if (helpers.selected) {
      drawHandles(ctx, this.getHandles(drawing, helpers), drawing.style.color, helpers.theme);
    }
  },
  getHandles(drawing, helpers): DrawingHandle[] {
    const ch = resolveChannel(drawing, helpers);
    if (!ch) return [];
    const x3 = helpers.timeToX(drawing.anchors[2].time);
    const y3 = helpers.priceToY(drawing.anchors[2].price);
    const handles: DrawingHandle[] = [
      { x: ch.p1.x, y: ch.p1.y, index: 0 },
      { x: ch.p2.x, y: ch.p2.y, index: 1 },
    ];
    if (x3 !== null && y3 !== null) {
      handles.push({ x: x3, y: y3, index: 2 });
    }
    return handles;
  },
  hitTest(point, drawing, helpers) {
    const handles = this.getHandles(drawing, helpers);
    const handleHit = hitTestHandles(point, handles);
    if (handleHit) return handleHit;

    const ch = resolveChannel(drawing, helpers);
    if (!ch) return { hit: false, distance: Infinity };
    const dist = Math.min(
      distToSegment(point, ch.p1, ch.p2),
      distToSegment(point, ch.p3, ch.p4),
      distToSegment(
        point,
        { x: (ch.p1.x + ch.p3.x) / 2, y: (ch.p1.y + ch.p3.y) / 2 },
        { x: (ch.p2.x + ch.p4.x) / 2, y: (ch.p2.y + ch.p4.y) / 2 }
      )
    );
    return { hit: dist <= 9, distance: dist };
  },
};

export default parallelChannelTool;
