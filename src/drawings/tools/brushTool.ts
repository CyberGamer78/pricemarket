import {
  applyLineStyle,
  distToSegment,
  drawHandles,
  hitTestHandles,
} from '../geometry';
import type { CanvasPoint, DrawingHandle, DrawingObject, DrawingRenderHelpers, DrawingToolPlugin } from '../types';

function resolvePath(drawing: DrawingObject, helpers: DrawingRenderHelpers): CanvasPoint[] {
  const pts: CanvasPoint[] = [];
  for (const a of drawing.anchors) {
    const x = helpers.timeToX(a.time);
    const y = helpers.priceToY(a.price);
    if (x !== null && y !== null) {
      pts.push({ x, y });
    }
  }
  return pts;
}

const brushTool: DrawingToolPlugin = {
  id: 'brush',
  label: 'Brush',
  interactionMode: 'freehand',
  defaultStyle: {
    color: '#38BDF8',
    lineWidth: 2,
    lineStyle: 'solid',
  },
  render(ctx, drawing, helpers) {
    const pts = resolvePath(drawing, helpers);
    if (pts.length < 2) return;

    ctx.save();
    applyLineStyle(ctx, drawing.style);
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.stroke();
    ctx.restore();

    if (helpers.selected) {
      drawHandles(ctx, this.getHandles(drawing, helpers), drawing.style.color, helpers.theme);
    }
  },
  getHandles(drawing, helpers): DrawingHandle[] {
    const pts = resolvePath(drawing, helpers);
    if (pts.length === 0) return [];
    const lastIdx = drawing.anchors.length - 1;
    if (pts.length === 1) return [{ x: pts[0].x, y: pts[0].y, index: 0 }];
    return [
      { x: pts[0].x, y: pts[0].y, index: 0 },
      { x: pts[pts.length - 1].x, y: pts[pts.length - 1].y, index: lastIdx },
    ];
  },
  hitTest(point, drawing, helpers) {
    const handles = this.getHandles(drawing, helpers);
    const handleHit = hitTestHandles(point, handles);
    if (handleHit) return handleHit;

    const pts = resolvePath(drawing, helpers);
    if (pts.length < 2) return { hit: false, distance: Infinity };

    let minDist = Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
      const d = distToSegment(point, pts[i], pts[i + 1]);
      if (d < minDist) minDist = d;
    }
    return { hit: minDist <= 8, distance: minDist };
  },
};

export default brushTool;
