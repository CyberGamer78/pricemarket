import type { CandleBar } from '../types/chart';
import type { CanvasPoint, DrawingHandle, DrawingHitResult, DrawingStyle } from './types';

export function applyLineStyle(
  ctx: CanvasRenderingContext2D,
  style: DrawingStyle
): void {
  ctx.strokeStyle = style.color;
  ctx.lineWidth = style.lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (style.lineStyle === 'dashed') {
    ctx.setLineDash([7, 5]);
  } else if (style.lineStyle === 'dotted') {
    ctx.setLineDash([2, 4]);
  } else {
    ctx.setLineDash([]);
  }
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  let r = 56;
  let g = 189;
  let b = 248;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16);
    g = parseInt(clean[1] + clean[1], 16);
    b = parseInt(clean[2] + clean[2], 16);
  } else if (clean.length >= 6) {
    r = parseInt(clean.slice(0, 2), 16);
    g = parseInt(clean.slice(2, 4), 16);
    b = parseInt(clean.slice(4, 6), 16);
  }
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export function distBetween(a: CanvasPoint, b: CanvasPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function distToSegment(p: CanvasPoint, a: CanvasPoint, b: CanvasPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return distBetween(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function distToRay(p: CanvasPoint, origin: CanvasPoint, through: CanvasPoint): number {
  const dx = through.x - origin.x;
  const dy = through.y - origin.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return distBetween(p, origin);
  const t = Math.max(0, ((p.x - origin.x) * dx + (p.y - origin.y) * dy) / lenSq);
  return Math.hypot(p.x - (origin.x + t * dx), p.y - (origin.y + t * dy));
}

export function projectRayToBounds(
  origin: CanvasPoint,
  through: CanvasPoint,
  width: number,
  height: number
): CanvasPoint {
  const dx = through.x - origin.x;
  const dy = through.y - origin.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.001) return through;
  const scale = Math.max(width, height) * 2 + 1000;
  return {
    x: origin.x + (dx / len) * scale,
    y: origin.y + (dy / len) * scale,
  };
}

export function hitTestHandles(
  point: CanvasPoint,
  handles: DrawingHandle[],
  radius = 10
): DrawingHitResult | null {
  let bestIdx: number | undefined;
  let bestDist = Infinity;
  for (const h of handles) {
    const d = distBetween(point, h);
    if (d <= radius && d < bestDist) {
      bestDist = d;
      bestIdx = h.index;
    }
  }
  if (bestIdx !== undefined) {
    return { hit: true, handleIndex: bestIdx, distance: bestDist };
  }
  return null;
}

export function drawHandles(
  ctx: CanvasRenderingContext2D,
  handles: DrawingHandle[],
  color: string,
  theme: 'dark' | 'light'
): void {
  ctx.save();
  ctx.setLineDash([]);
  for (const h of handles) {
    ctx.beginPath();
    ctx.arc(h.x, h.y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = theme === 'dark' ? '#0B0F17' : '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  ctx.restore();
}

export function formatPriceCompact(val: number): string {
  if (!Number.isFinite(val)) return '—';
  if (Math.abs(val) >= 1000) {
    return val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return Math.abs(val) >= 1 ? val.toFixed(2) : val.toFixed(4);
}

export function countBarsBetween(candles: CandleBar[], t1: number, t2: number): number {
  if (candles.length === 0) return 0;
  const minT = Math.min(t1, t2);
  const maxT = Math.max(t1, t2);
  let count = 0;
  for (const c of candles) {
    if (c.time >= minT && c.time <= maxT) count += 1;
  }
  return Math.max(1, count - 1);
}

export function formatElapsedTime(secondsDelta: number): string {
  const abs = Math.abs(secondsDelta);
  const days = Math.floor(abs / 86400);
  const hours = Math.floor((abs % 86400) / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}
