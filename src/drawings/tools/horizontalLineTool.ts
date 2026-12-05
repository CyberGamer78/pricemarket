import {
  applyLineStyle,
  drawHandles,
  hitTestHandles,
} from '../geometry';
import type { DrawingHandle, DrawingToolPlugin } from '../types';

const horizontalLineTool: DrawingToolPlugin = {
  id: 'horizontal',
  label: 'Horizontal Line',
  interactionMode: 'single-click',
  defaultStyle: {
    color: '#F59E0B',
    lineWidth: 2,
    lineStyle: 'solid',
  },
  render(ctx, drawing, helpers) {
    if (drawing.anchors.length < 1) return;
    const anchor = drawing.anchors[0];
    const y = helpers.priceToY(anchor.price);
    if (y === null) return;

    ctx.save();
    applyLineStyle(ctx, drawing.style);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(helpers.width, y);
    ctx.stroke();

    // Price pill on left/right edge of plot
    const label = helpers.formatPrice(anchor.price);
    ctx.font = "500 11px 'JetBrains Mono', monospace";
    const textW = ctx.measureText(label).width;
    const boxW = textW + 12;
    const boxH = 18;
    const boxX = Math.max(8, helpers.width - boxW - 8);
    const boxY = Math.max(4, Math.min(helpers.height - boxH - 4, y - boxH / 2));

    ctx.setLineDash([]);
    ctx.fillStyle = drawing.style.color;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 4);
    ctx.fill();

    ctx.fillStyle = '#0B0F17';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, boxX + boxW / 2, boxY + boxH / 2 + 0.5);
    ctx.restore();

    if (helpers.selected) {
      drawHandles(ctx, this.getHandles(drawing, helpers), drawing.style.color, helpers.theme);
    }
  },
  getHandles(drawing, helpers): DrawingHandle[] {
    if (drawing.anchors.length < 1) return [];
    const y = helpers.priceToY(drawing.anchors[0].price);
    if (y === null) return [];
    const x = helpers.timeToX(drawing.anchors[0].time) ?? helpers.width * 0.5;
    const clampedX = Math.max(16, Math.min(Math.max(16, helpers.width - 16), x));
    return [{ x: clampedX, y, index: 0 }];
  },
  hitTest(point, drawing, helpers) {
    const handles = this.getHandles(drawing, helpers);
    const handleHit = hitTestHandles(point, handles);
    if (handleHit) return handleHit;

    if (drawing.anchors.length < 1) return { hit: false, distance: Infinity };
    const y = helpers.priceToY(drawing.anchors[0].price);
    if (y === null) return { hit: false, distance: Infinity };
    const dist = Math.abs(point.y - y);
    return { hit: dist <= 8, distance: dist };
  },
};

export default horizontalLineTool;
