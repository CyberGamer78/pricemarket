import {
  applyLineStyle,
  distToRay,
  drawHandles,
  hitTestHandles,
  projectRayToBounds,
} from '../geometry';
import type { CanvasPoint, DrawingHandle, DrawingObject, DrawingRenderHelpers, DrawingToolPlugin } from '../types';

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

const rayTool: DrawingToolPlugin = {
  id: 'ray',
  label: 'Ray',
  interactionMode: 'two-point',
  defaultStyle: {
    color: '#38BDF8',
    lineWidth: 2,
    lineStyle: 'solid',
  },
  render(ctx, drawing, helpers) {
    const pts = resolvePoints(drawing, helpers);
    if (!pts) return;
    const [p1, p2] = pts;
    const far = projectRayToBounds(p1, p2, helpers.width, helpers.height);

    ctx.save();
    applyLineStyle(ctx, drawing.style);
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(far.x, far.y);
    ctx.stroke();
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
    const dist = distToRay(point, pts[0], pts[1]);
    return { hit: dist <= 8, distance: dist };
  },
};

export default rayTool;
