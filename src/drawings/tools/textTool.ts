import { drawHandles, hexToRgba, hitTestHandles } from '../geometry';
import type { DrawingHandle, DrawingObject, DrawingRenderHelpers, DrawingToolPlugin } from '../types';

function measureTextBox(
  ctx: CanvasRenderingContext2D,
  drawing: DrawingObject,
  x: number,
  y: number
): { left: number; top: number; width: number; height: number; lines: string[]; fontSize: number } {
  const fontSize = drawing.style.fontSize ?? 13;
  const content = (drawing.text && drawing.text.trim().length > 0 ? drawing.text : 'Text note');
  const lines = content.split('\n');
  ctx.font = `600 ${fontSize}px 'Plus Jakarta Sans', sans-serif`;
  let maxW = 40;
  for (const line of lines) {
    const w = ctx.measureText(line).width;
    if (w > maxW) maxW = w;
  }
  const lineHeight = fontSize * 1.35;
  const padX = 10;
  const padY = 6;
  const width = maxW + padX * 2;
  const height = lines.length * lineHeight + padY * 2;
  return {
    left: x,
    top: y - height / 2,
    width,
    height,
    lines,
    fontSize,
  };
}

const textTool: DrawingToolPlugin = {
  id: 'text',
  label: 'Text',
  interactionMode: 'single-click',
  supportsText: true,
  defaultStyle: {
    color: '#F8FAFC',
    lineWidth: 1,
    lineStyle: 'solid',
    fontSize: 13,
  },
  render(ctx, drawing, helpers) {
    if (drawing.anchors.length < 1) return;
    const x = helpers.timeToX(drawing.anchors[0].time);
    const y = helpers.priceToY(drawing.anchors[0].price);
    if (x === null || y === null) return;

    ctx.save();
    const box = measureTextBox(ctx, drawing, x, y);
    const bgColor = helpers.theme === 'dark' ? 'rgba(17, 24, 39, 0.88)' : 'rgba(255, 255, 255, 0.92)';
    const borderColor = helpers.selected
      ? '#38BDF8'
      : hexToRgba(drawing.style.color, helpers.theme === 'dark' ? 0.35 : 0.45);

    ctx.fillStyle = bgColor;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = helpers.selected ? 1.5 : 1;
    ctx.beginPath();
    ctx.roundRect(box.left, box.top, box.width, box.height, 6);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle =
      drawing.style.color === '#F8FAFC' && helpers.theme === 'light'
        ? '#0F172A'
        : drawing.style.color;
    ctx.font = `600 ${box.fontSize}px 'Plus Jakarta Sans', sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const lineHeight = box.fontSize * 1.35;
    box.lines.forEach((line, idx) => {
      ctx.fillText(line, box.left + 10, box.top + 6 + idx * lineHeight);
    });
    ctx.restore();

    if (helpers.selected) {
      drawHandles(ctx, this.getHandles(drawing, helpers), '#38BDF8', helpers.theme);
    }
  },
  getHandles(drawing, helpers): DrawingHandle[] {
    if (drawing.anchors.length < 1) return [];
    const x = helpers.timeToX(drawing.anchors[0].time);
    const y = helpers.priceToY(drawing.anchors[0].price);
    if (x === null || y === null) return [];
    return [{ x, y, index: 0 }];
  },
  hitTest(point, drawing, helpers) {
    const handles = this.getHandles(drawing, helpers);
    const handleHit = hitTestHandles(point, handles);
    if (handleHit) return handleHit;

    if (drawing.anchors.length < 1) return { hit: false, distance: Infinity };
    const x = helpers.timeToX(drawing.anchors[0].time);
    const y = helpers.priceToY(drawing.anchors[0].price);
    if (x === null || y === null) return { hit: false, distance: Infinity };

    const fontSize = drawing.style.fontSize ?? 13;
    const content = drawing.text && drawing.text.trim().length > 0 ? drawing.text : 'Text note';
    const lines = content.split('\n');
    const maxLen = Math.max(...lines.map((l) => l.length));
    const estWidth = Math.max(72, maxLen * fontSize * 0.65 + 24);
    const estHeight = lines.length * fontSize * 1.35 + 12;
    const top = y - estHeight / 2;

    if (
      point.x >= x - 6 &&
      point.x <= x + estWidth + 6 &&
      point.y >= top - 6 &&
      point.y <= top + estHeight + 6
    ) {
      return { hit: true, distance: 0 };
    }
    return { hit: false, distance: Infinity };
  },
};

export default textTool;
