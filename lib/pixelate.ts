/**
 * Thin TypeScript wrapper around the vendored image-to-pixel library.
 * See lib/vendor/README.md for source + license.
 *
 * Adds:
 *   - typed options
 *   - `pixelateSticker()` that preserves the cutout's alpha mask so the
 *     transparent-background sticker doesn't grow a rectangular halo when
 *     dithered against a null palette-bg.
 */

import { pixelate as vendorPixelate } from "./vendor/image-to-pixel";

export type DitherAlgo =
  | "none"
  | "Floyd-Steinberg"
  | "atkinson"
  | "ordered"
  | "2x2 Bayer"
  | "4x4 Bayer"
  | "Clustered 4x4";

export interface PixelateOptions {
  image: HTMLCanvasElement | HTMLImageElement;
  /** Target width in "pixels". Smaller = chunkier. */
  width: number;
  dither?: DitherAlgo;
  /** 0..100 */
  strength?: number;
  /** Hex color array, e.g. ["#000", "#fff"]. Null = keep original colors. */
  palette?: string[] | null;
  /** "original" = upscale back to source dims. "pixel" = keep pixelated size. */
  resolution?: "original" | "pixel";
}

/**
 * Direct wrapper — returns a fresh canvas.
 */
export async function pixelate(
  opts: PixelateOptions
): Promise<HTMLCanvasElement> {
  // The vendored JSDoc types `palette` as `string | Array` (no null), but the
  // implementation happily treats a missing/undefined palette as "keep original
  // colors". Passing `undefined` avoids a TS mismatch.
  const paletteArg = opts.palette ?? undefined;
  const out = (await vendorPixelate({
    image: opts.image,
    width: opts.width,
    dither: opts.dither ?? "none",
    strength: opts.strength ?? 0,
    palette: paletteArg,
    resolution: opts.resolution ?? "original",
  })) as HTMLCanvasElement;
  return out;
}

/**
 * Same as `pixelate` but restores the alpha channel from the source so a
 * transparent-background cutout stays cleanly transparent after palette
 * quantization (the library treats the outside as color-quantizable pixels
 * and can leak the darkest palette color into the alpha=0 region).
 */
export async function pixelateSticker(
  sourceCanvas: HTMLCanvasElement,
  opts: Omit<PixelateOptions, "image">
): Promise<HTMLCanvasElement> {
  const dithered = await pixelate({ image: sourceCanvas, ...opts });

  // If the vendor returned a differently sized canvas (rare when
  // resolution:'original'), fall back to the raw output.
  if (
    dithered.width !== sourceCanvas.width ||
    dithered.height !== sourceCanvas.height
  ) {
    return dithered;
  }

  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const srcCtx = sourceCanvas.getContext("2d")!;
  const outCtx = dithered.getContext("2d")!;
  const srcAlpha = srcCtx.getImageData(0, 0, w, h).data;
  const out = outCtx.getImageData(0, 0, w, h);
  for (let p = 3; p < out.data.length; p += 4) {
    out.data[p] = srcAlpha[p];
  }
  outCtx.putImageData(out, 0, 0);
  return dithered;
}
