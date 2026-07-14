/**
 * Preset stickers users can stamp onto their canvas. These are asset overlays
 * (used as-is, NOT run through bg-removal / outline / dither) — decorative
 * Y2K/holographic elements.
 */

export interface StickerAsset {
  key: string;
  label: string;
  src: string;
}

export const PRESET_STICKERS: StickerAsset[] = [
  { key: "y2k-star", label: "Y2K star", src: "/stickers/y2k-star.webp" },
  { key: "y2k-diamond", label: "Y2K diamond", src: "/stickers/y2k-diamond.avif" },
  { key: "y2k-heart", label: "Y2K heart", src: "/stickers/y2k-heart.png" },
];
