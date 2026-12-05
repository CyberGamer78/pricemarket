import { drawHandles, hexToRgba, hitTestHandles } from '../geometry';
import type { DrawingAnchor, DrawingHandle, DrawingObject, DrawingRenderHelpers, DrawingToolPlugin } from '../types';

function resolvePositionCoords(drawing: DrawingObject, helpers: DrawingRenderHelpers) {
  if (drawing.anchors.length < 2) return null;
  const entry = drawing.anchors[0];
  const stop = drawing.anchors[1];
  const risk = Math.max(Math.abs(stop.price - entry.price), entry.price * 0.005);
  const stopPrice = stop.price > entry.price ? stop.price : entry.price + risk;
  const target =
    drawing.anchors[2] ??
    ({
      time: stop.time,
      price: Math.max(0.0001, entry.price - (stopPrice - entry.price) * 2),
    } as DrawingAnchor);
  const targetPrice = Math.min(entry.price - 0.0001, target.price);

  const x1 = helpers.timeToX(entry.time);
  const x2 = helpers.timeToX(stop.time);
  const yEntry = helpers.priceToY(entry.price);
  const yStop = helpers.priceToY(stopPrice);
  const yTarget = helpers.priceToY(targetPrice);

  if (x1 === null || x2 === null || yEntry === null || yStop === null || yTarget === null) {
    return null;
  }

  return {
    left: Math.min(x1, x2),
    right: Math.max(Math.min(x1, x2) + 48, Math.max(x1, x2)),
    x1,
    x2: Math.max(x1 + 48, x2),
    yEntry,
    yStop,
    yTarget,
    entryPrice: entry.price,
    stopPrice,
    targetPrice,
  };
}

const shortPositionTool: DrawingToolPlugin = {
  id: 'short',
  label: 'Short Position',
  interactionMode: 'two-point',
  defaultStyle: {
    color: '#EF4444',
    lineWidth: 1.5,
    lineStyle: 'solid',
    fillOpacity: 0.18,
  },
  render(ctx, drawing, helpers) {
    const pos = resolvePositionCoords(drawing, helpers);
    if (!pos) return;

    const w = pos.right - pos.left;
    const profitTop = Math.min(pos.yEntry, pos.yTarget);
    const profitH = Math.abs(pos.yTarget - pos.yEntry);
    const lossTop = Math.min(pos.yStop, pos.yEntry);
    const lossH = Math.abs(pos.yEntry - pos.yStop);

    const alpha = drawing.style.fillOpacity ?? 0.18;

    ctx.save();
    // Profit zone below entry (green)
    ctx.fillStyle = hexToRgba('#10B981', alpha);
    ctx.fillRect(pos.left, profitTop, w, profitH);
    ctx.strokeStyle = '#10B981';
    ctx.lineWidth = 1;
    ctx.strokeRect(pos.left, profitTop, w, profitH);

    // Stop zone above entry (red)
    ctx.fillStyle = hexToRgba('#EF4444', alpha);
    ctx.fillRect(pos.left, lossTop, w, lossH);
    ctx.strokeStyle = '#EF4444';
    ctx.strokeRect(pos.left, lossTop, w, lossH);

    // Entry line
    ctx.strokeStyle = helpers.theme === 'dark' ? '#E2E8F0' : '#1E293B';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pos.left, pos.yEntry);
    ctx.lineTo(pos.right, pos.yEntry);
    ctx.stroke();

    const reward = pos.entryPrice - pos.targetPrice;
    const risk = Math.max(0.00001, pos.stopPrice - pos.entryPrice);
    const rr = reward / risk;
    const targetPct = pos.entryPrice !== 0 ? (reward / pos.entryPrice) * 100 : 0;
    const stopPct = pos.entryPrice !== 0 ? (risk / pos.entryPrice) * 100 : 0;

    ctx.font = "600 10px 'JetBrains Mono', monospace";
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (lossH >= 18) {
      ctx.fillStyle = helpers.theme === 'dark' ? '#FCA5A5' : '#B91C1C';
      ctx.fillText(
        `SL ${helpers.formatPrice(pos.stopPrice)} (+${stopPct.toFixed(2)}%)`,
        pos.left + 6,
        lossTop + Math.min(12, lossH / 2)
      );
    }
    if (profitH >= 18) {
      ctx.fillStyle = helpers.theme === 'dark' ? '#6EE7B7' : '#047857';
      ctx.fillText(
        `TP ${helpers.formatPrice(pos.targetPrice)} (-${targetPct.toFixed(2)}%) · R:R ${rr.toFixed(2)}`,
        pos.left + 6,
        profitTop + profitH - Math.min(12, profitH / 2)
      );
    }
    ctx.restore();

    if (helpers.selected) {
      drawHandles(ctx, this.getHandles(drawing, helpers), '#38BDF8', helpers.theme);
    }
  },
  getHandles(drawing, helpers): DrawingHandle[] {
    const pos = resolvePositionCoords(drawing, helpers);
    if (!pos) return [];
    return [
      { x: pos.left, y: pos.yEntry, index: 0, label: 'Entry' },
      { x: pos.right, y: pos.yStop, index: 1, label: 'Stop' },
      { x: pos.right, y: pos.yTarget, index: 2, label: 'Target' },
    ];
  },
  hitTest(point, drawing, helpers) {
    const handles = this.getHandles(drawing, helpers);
    const handleHit = hitTestHandles(point, handles);
    if (handleHit) return handleHit;

    const pos = resolvePositionCoords(drawing, helpers);
    if (!pos) return { hit: false, distance: Infinity };
    const top = Math.min(pos.yTarget, pos.yEntry, pos.yStop);
    const bottom = Math.max(pos.yTarget, pos.yEntry, pos.yStop);
    if (point.x >= pos.left - 4 && point.x <= pos.right + 4 && point.y >= top - 4 && point.y <= bottom + 4) {
      return { hit: true, distance: 0 };
    }
    return { hit: false, distance: Infinity };
  },
  onHandleDrag(drawing, handleIndex, nextAnchor) {
    const anchors = drawing.anchors.map((a) => ({ ...a }));
    const entry = anchors[0];
    const stop = anchors[1];
    const risk = Math.max(Math.abs(stop.price - entry.price), entry.price * 0.005);
    const existingTarget = anchors[2] ?? {
      time: stop.time,
      price: Math.max(0.0001, entry.price - risk * 2),
    };

    if (handleIndex === 0) {
      anchors[0] = nextAnchor;
      return [anchors[0], stop, existingTarget];
    }
    if (handleIndex === 1) {
      const clampedStop = Math.max(nextAnchor.price, entry.price + entry.price * 0.0005);
      return [
        entry,
        { time: nextAnchor.time, price: clampedStop },
        { time: nextAnchor.time, price: existingTarget.price },
      ];
    }
    const clampedTarget = Math.min(nextAnchor.price, entry.price - entry.price * 0.0005);
    return [
      entry,
      { time: nextAnchor.time, price: stop.price },
      { time: nextAnchor.time, price: clampedTarget },
    ];
  },
};

export default shortPositionTool;
