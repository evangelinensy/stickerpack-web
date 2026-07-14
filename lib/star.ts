/**
 * Star-shape utilities for the hole-punch feature.
 *
 * A hole is a 5-pointed star punched (via canvas destination-out) through a
 * target layer. The removed pixels are captured as a "fallen chunk" — a
 * separate canvas the user can drag around, rendered with a drop shadow so it
 * reads as a physical piece that fell out.
 */

export type HoleShape = "star" | "circle";

export interface HolePunch {
  id: string;
  /** Position of the shape's center within the target canvas, 0..1. */
  xPct: number;
  yPct: number;
  /** Shape size (outer radius × 2) as a fraction of the shorter dim. */
  sizePct: number;
  shape: HoleShape;
}

let __holeIdCounter = 0;
export const nextHoleId = () => `hole-${++__holeIdCounter}`;

/**
 * Trace a 5-pointed star path centered on (cx, cy). Doesn't fill or stroke —
 * callers decide.
 */
export function drawStarPath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius = outerRadius * 0.42,
  points = 5
): void {
  const step = Math.PI / points;
  ctx.beginPath();
  for (let i = 0; i < 2 * points; i++) {
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    // -PI/2 makes the top point of the star point straight up.
    const angle = i * step - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/** Trace the current shape's path into `ctx`. */
function traceShape(
  ctx: CanvasRenderingContext2D,
  shape: HoleShape,
  cx: number,
  cy: number,
  r: number
): void {
  if (shape === "star") {
    drawStarPath(ctx, cx, cy, r);
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.closePath();
  }
}

/**
 * Punch a shape-clipped hole through a canvas in place. Uses destination-out
 * so the region becomes fully transparent.
 */
export function punchHole(canvas: HTMLCanvasElement, hole: HolePunch): void {
  const ctx = canvas.getContext("2d")!;
  const shorterDim = Math.min(canvas.width, canvas.height);
  const r = (shorterDim * hole.sizePct) / 2;
  const cx = hole.xPct * canvas.width;
  const cy = hole.yPct * canvas.height;
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  traceShape(ctx, hole.shape, cx, cy, r);
  ctx.fillStyle = "black";
  ctx.fill();
  ctx.restore();
}

/**
 * Sample the pixels of `source` inside the punch shape. Returns a NEW canvas
 * sized to fit the shape with a bit of shadow padding, transparent outside.
 */
export function sampleShapeChunk(
  source: HTMLCanvasElement,
  hole: HolePunch
): HTMLCanvasElement {
  const shorterDim = Math.min(source.width, source.height);
  const r = (shorterDim * hole.sizePct) / 2;
  const cx = hole.xPct * source.width;
  const cy = hole.yPct * source.height;

  const pad = r * 0.4;
  const size = Math.ceil(r * 2 + pad * 2);
  const chunk = document.createElement("canvas");
  chunk.width = size;
  chunk.height = size;
  const ctx = chunk.getContext("2d")!;
  ctx.save();
  traceShape(ctx, hole.shape, size / 2, size / 2, r);
  ctx.clip();
  ctx.drawImage(source, size / 2 - cx, size / 2 - cy);
  ctx.restore();
  return chunk;
}
