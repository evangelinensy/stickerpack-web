/**
 * StickerPack pipeline
 *
 *   sourceImage  →  removeBg  →  addOutline  →  ditherSubject
 *
 * Every step operates on an HTMLCanvasElement (or a Blob for the initial input)
 * and returns a new canvas so intermediate results can be displayed if needed.
 */

// ---------- helpers ----------

export function canvasFromImage(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  return c;
}

export async function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally {
    // Revoke async — we still need the img.src until it's drawn to a canvas
    // once. Callers can call blobToCanvas below if they want a canvas straight
    // away.
    setTimeout(() => URL.revokeObjectURL(url), 5_000);
  }
}

export async function blobToCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  const img = await blobToImage(blob);
  return canvasFromImage(img);
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  type = "image/png"
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("toBlob failed"))),
      type
    );
  });
}

// ---------- 1) white sticker outline ----------

/**
 * Adds a smooth white outline around the visible (alpha > 0) region of the
 * source cutout.
 *
 * The trick: draw the cutout into an offscreen buffer with a Gaussian blur
 * applied (via the native `filter: blur(Npx)` — browser-optimized C++), then
 * treat the blurred alpha as a scalar field. Thresholding that field gives a
 * smooth Euclidean-distance dilation, with built-in anti-aliasing in the
 * transition band. Way rounder and cleaner than a Chebyshev / chessboard
 * distance transform on curved subjects.
 *
 * `thickness` is in pixels at the current canvas resolution.
 */
export function addStickerOutline(
  cutout: HTMLCanvasElement,
  thickness = 18
): HTMLCanvasElement {
  const w = cutout.width;
  const h = cutout.height;

  // Thickness 0 → no outline; still tight-crop so composition sizing is clean.
  if (thickness <= 0) return tightCropAlpha(cutout);

  // Pad enough for the blur not to clip near subject edges.
  const pad = Math.ceil(thickness * 2) + 4;
  const totalW = w + pad * 2;
  const totalH = h + pad * 2;

  // 1) Blur the cutout into a buffer. sigma ≈ thickness.
  const buf = document.createElement("canvas");
  buf.width = totalW;
  buf.height = totalH;
  const bctx = buf.getContext("2d")!;
  bctx.filter = `blur(${thickness}px)`;
  bctx.drawImage(cutout, pad, pad);
  bctx.filter = "none";

  // 2) Threshold the blurred alpha into a hard, smoothly-antialiased outline mask.
  //    T_LO..T_HI defines the AA transition band — outside T_LO is transparent,
  //    above T_HI is fully opaque outline. The band is narrow so the outline
  //    edge stays crisp while still avoiding jaggies.
  const bImg = bctx.getImageData(0, 0, totalW, totalH);
  const outCanvas = document.createElement("canvas");
  outCanvas.width = totalW;
  outCanvas.height = totalH;
  const octx = outCanvas.getContext("2d")!;
  const outImg = octx.createImageData(totalW, totalH);
  const T_LO = 15;
  const T_HI = 40;
  const T_RANGE = T_HI - T_LO;

  for (let p = 0; p < bImg.data.length; p += 4) {
    const a = bImg.data[p + 3];
    if (a < T_LO) continue;
    const alpha =
      a >= T_HI ? 255 : Math.round(((a - T_LO) * 255) / T_RANGE);
    outImg.data[p] = 255;
    outImg.data[p + 1] = 255;
    outImg.data[p + 2] = 255;
    outImg.data[p + 3] = alpha;
  }
  octx.putImageData(outImg, 0, 0);

  // 3) Composite the sharp original cutout on top of the smooth outline.
  octx.drawImage(cutout, pad, pad);

  // 4) Trim padding for downstream composition sizing.
  return tightCropAlpha(outCanvas);
}

/**
 * Crops a canvas down to the tight bounding box of its non-transparent pixels.
 * O(w*h) single scan.
 */
function tightCropAlpha(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.getImageData(0, 0, w, h);

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (img.data[(row + x) * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return canvas; // fully transparent — return as-is

  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;
  if (cw === w && ch === h) return canvas; // already tight

  const out = document.createElement("canvas");
  out.width = cw;
  out.height = ch;
  out.getContext("2d")!.drawImage(canvas, -minX, -minY);
  return out;
}

// ---------- 2) Bayer ordered dither ----------

// 8x8 Bayer matrix, normalized to 0..1 (added 0.5 offset so mid-grey dithers
// balanced).
const BAYER_8 = [
  [0, 32, 8, 40, 2, 34, 10, 42],
  [48, 16, 56, 24, 50, 18, 58, 26],
  [12, 44, 4, 36, 14, 46, 6, 38],
  [60, 28, 52, 20, 62, 30, 54, 22],
  [3, 35, 11, 43, 1, 33, 9, 41],
  [51, 19, 59, 27, 49, 17, 57, 25],
  [15, 47, 7, 39, 13, 45, 5, 37],
  [63, 31, 55, 23, 61, 29, 53, 21],
].map((row) => row.map((v) => (v + 0.5) / 64));

/**
 * Applies a 1-bit Bayer ordered dither to opaque pixels only. Transparent
 * pixels (the outline's edge, the background) are left untouched.
 *
 * `intensity` (0..1) controls how strongly the dither replaces the original —
 * 1 = full black/white dither, 0 = original colors.
 *
 * `scale` upsamples the dither pattern for a chunkier pixel look at high-res.
 */
export function ditherSubject(
  canvas: HTMLCanvasElement,
  {
    intensity = 1,
    scale = 1,
    tintDark = [0, 0, 0] as [number, number, number],
    tintLight = [255, 255, 255] as [number, number, number],
    // Only dither pixels whose alpha is above this — protects outline AA.
    minAlpha = 250,
  } = {}
): HTMLCanvasElement {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.getImageData(0, 0, w, h);
  const data = img.data;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const a = data[p + 3];
      if (a < minAlpha) continue;

      // Luminance
      const lum =
        (0.2126 * data[p] +
          0.7152 * data[p + 1] +
          0.0722 * data[p + 2]) /
        255;

      const bx = Math.floor(x / scale) & 7;
      const by = Math.floor(y / scale) & 7;
      const threshold = BAYER_8[by][bx];
      const bit = lum > threshold ? 1 : 0;

      const [dr, dg, db] = bit ? tintLight : tintDark;

      // Blend by intensity
      data[p] = data[p] * (1 - intensity) + dr * intensity;
      data[p + 1] = data[p + 1] * (1 - intensity) + dg * intensity;
      data[p + 2] = data[p + 2] * (1 - intensity) + db * intensity;
    }
  }

  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  out.getContext("2d")!.putImageData(img, 0, 0);
  return out;
}

// ---------- 3) composition onto a chosen background at a chosen size ----------

export type BackgroundSource =
  | { kind: "none" }
  | { kind: "color"; color: string }
  | { kind: "image"; image: HTMLImageElement };

export interface ComposeOptions {
  /** Canvas width in px. */
  width: number;
  /** Canvas height in px. */
  height: number;
  /** How much of the canvas the sticker should occupy (0..1). */
  fill?: number;
  /**
   * Sticker center as a fraction of the canvas (0..1, 0..1). Defaults to
   * (0.5, 0.5). Set by the camera-capture flow when the user drags the
   * subject to a specific spot.
   */
  center?: { xPct: number; yPct: number };
}

/**
 * Composites a finished sticker on top of a chosen background, at a chosen
 * canvas size. Sticker is scaled to `fill` of the shorter dim (preserving its
 * aspect ratio) and placed at `center` — defaults to the canvas midpoint.
 * Background image is cover-fit.
 */
export function composeOnBackground(
  sticker: HTMLCanvasElement,
  bg: BackgroundSource,
  { width, height, fill = 0.78, center }: ComposeOptions
): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";

  if (bg.kind === "color") {
    ctx.fillStyle = bg.color;
    ctx.fillRect(0, 0, width, height);
  } else if (bg.kind === "image") {
    drawCover(ctx, bg.image, width, height);
  }
  // kind === "none" → leave the canvas transparent

  const targetSide = Math.min(width, height) * fill;
  const scale = Math.min(
    targetSide / sticker.width,
    targetSide / sticker.height
  );
  const drawW = sticker.width * scale;
  const drawH = sticker.height * scale;

  const cx = (center?.xPct ?? 0.5) * width;
  const cy = (center?.yPct ?? 0.5) * height;

  // Clamp so a wildly-off placement can't push the sticker fully offscreen.
  const x = Math.max(0, Math.min(width - drawW, cx - drawW / 2));
  const y = Math.max(0, Math.min(height - drawH, cy - drawH / 2));

  ctx.drawImage(sticker, x, y, drawW, drawH);
  return out;
}

export interface StickerLayer {
  sticker: HTMLCanvasElement;
  /** 0..1, sticker center as fraction of canvas */
  placement: { xPct: number; yPct: number };
  /** Multiplier on the default fill (0.78 * min(w,h)). 1 = default size. */
  scale: number;
  /** Clockwise rotation around the sticker center, in degrees. */
  rotation?: number;
  /** If true, draw with a soft drop shadow (used for fallen hole-punch chunks). */
  shadow?: boolean;
}

/**
 * Compose a background + N stickers (in array order — earlier stickers sit
 * behind later ones) onto a fresh canvas.
 */
export function composeLayersOnBackground(
  layers: StickerLayer[],
  bg: BackgroundSource,
  { width, height, fill = 0.78 }: Omit<ComposeOptions, "center">
): HTMLCanvasElement {
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";

  if (bg.kind === "color") {
    ctx.fillStyle = bg.color;
    ctx.fillRect(0, 0, width, height);
  } else if (bg.kind === "image") {
    drawCover(ctx, bg.image, width, height);
  }

  const baseSide = Math.min(width, height) * fill;
  for (const layer of layers) {
    const { sticker, placement, scale, rotation = 0, shadow } = layer;
    const targetSide = baseSide * scale;
    const s = Math.min(targetSide / sticker.width, targetSide / sticker.height);
    const drawW = sticker.width * s;
    const drawH = sticker.height * s;
    const cx = placement.xPct * width;
    const cy = placement.yPct * height;

    ctx.save();
    // Rotate around the sticker's center. We DON'T clamp rotated stickers to
    // the canvas edge — the whole point of scattering is letting them peek
    // over the edge, matches the reference vibe.
    ctx.translate(cx, cy);
    if (rotation !== 0) ctx.rotate((rotation * Math.PI) / 180);

    if (shadow) {
      const shadowScale = drawH / 200;
      ctx.shadowColor = "rgba(0, 0, 0, 0.4)";
      ctx.shadowBlur = 20 * shadowScale;
      ctx.shadowOffsetY = 8 * shadowScale;
    }

    ctx.drawImage(sticker, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }

  return out;
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number
) {
  const ir = img.naturalWidth / img.naturalHeight;
  const cr = w / h;
  let sx = 0,
    sy = 0,
    sw = img.naturalWidth,
    sh = img.naturalHeight;
  if (ir > cr) {
    // image is wider → crop sides
    sw = img.naturalHeight * cr;
    sx = (img.naturalWidth - sw) / 2;
  } else {
    // image is taller → crop top/bottom
    sh = img.naturalWidth / cr;
    sy = (img.naturalHeight - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
}

// ---------- helper: fit within a max dimension so processing is snappy ----------

export function downscaleIfNeeded(
  canvas: HTMLCanvasElement,
  maxDim = 1400
): HTMLCanvasElement {
  const { width, height } = canvas;
  const longest = Math.max(width, height);
  if (longest <= maxDim) return canvas;

  const scale = maxDim / longest;
  const out = document.createElement("canvas");
  out.width = Math.round(width * scale);
  out.height = Math.round(height * scale);
  const ctx = out.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, 0, 0, out.width, out.height);
  return out;
}
