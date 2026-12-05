import {
  applyLineStyle,
  distToSegment,
  drawHandles,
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

const rectangleTool: DrawingToolPlugin = {
  id: 'rectangle',
  label: 'Rectangle',
  interactionMode: 'two-point',
  supportsFill: true,
  defaultStyle: {
    color: '#38BDF8',
    lineWidth: 1.5,
    lineStyle: 'solid',
    fillColor: '#38BDF8',
    fillOpacity: 0.14,
  },
  render(ctx, drawing, helpers) {
    const pts = resolveCorners(drawing, helpers);
    if (!pts) return;
    const [p1, p2] = pts;
    const left = Math.min(p1.x, p2.x);
    const top = Math.min(p1.y, p2.y);
    const w = Math.abs(p2.x - p1.x);
    const h = Math.abs(p2.y - p1.y);

    ctx.save();
    const fillAlpha = drawing.style.fillOpacity ?? 0.14;
    if (fillAlpha > 0) {
      ctx.fillStyle = hexToRgba(drawing.style.fillColor || drawing.style.color, fillAlpha);
      ctx.fillRect(left, top, w, h);
    }

    applyLineStyle(ctx, drawing.style);
    ctx.strokeRect(left, top, w, h);
    ctx.restore();

    if (helpers.selected) {
      drawHandles(ctx, this.getHandles(drawing, helpers), drawing.style.color, helpers.theme);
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
      const edgeDist = Math.min(
        distToSegment(point, { x: left, y: top }, { x: right, y: top }),
        distToSegment(point, { x: right, y: top }, { x: right, y: bottom }),
        distToSegment(point, { x: right, y: bottom }, { x: left, y: bottom }),
        distToSegment(point, { x: left, y: bottom }, { x: left, y: top })
      );
      return { hit: true, distance: edgeDist };
    }
    return { hit: false, distance: Infinity };
  },
};

export default rectangleTool;
