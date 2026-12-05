import {
  applyLineStyle,
  drawHandles,
  hitTestHandles,
} from '../geometry';
import type { DrawingHandle, DrawingToolPlugin } from '../types';

const verticalLineTool: DrawingToolPlugin = {
  id: 'vertical',
  label: 'Vertical Line',
  interactionMode: 'single-click',
  defaultStyle: {
    color: '#A78BFA',
    lineWidth: 2,
    lineStyle: 'dashed',
  },
  render(ctx, drawing, helpers) {
    if (drawing.anchors.length < 1) return;
    const anchor = drawing.anchors[0];
    const x = helpers.timeToX(anchor.time);
    if (x === null) return;

    ctx.save();
    applyLineStyle(ctx, drawing.style);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, helpers.height);
    ctx.stroke();

    const label = helpers.formatTime(anchor.time);
    ctx.font = "500 11px 'JetBrains Mono', monospace";
    const textW = ctx.measureText(label).width;
    const boxW = textW + 12;
    const boxH = 18;
    const boxX = Math.max(4, Math.min(helpers.width - boxW - 4, x - boxW / 2));
    const boxY = Math.max(4, helpers.height - boxH - 6);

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
    const x = helpers.timeToX(drawing.anchors[0].time);
    if (x === null) return [];
    const y = helpers.priceToY(drawing.anchors[0].price) ?? helpers.height * 0.5;
    const clampedY = Math.max(16, Math.min(Math.max(16, helpers.height - 16), y));
    return [{ x, y: clampedY, index: 0 }];
  },
  hitTest(point, drawing, helpers) {
    const handles = this.getHandles(drawing, helpers);
    const handleHit = hitTestHandles(point, handles);
    if (handleHit) return handleHit;

    if (drawing.anchors.length < 1) return { hit: false, distance: Infinity };
    const x = helpers.timeToX(drawing.anchors[0].time);
    if (x === null) return { hit: false, distance: Infinity };
    const dist = Math.abs(point.x - x);
    return { hit: dist <= 8, distance: dist };
  },
};

export default verticalLineTool;
