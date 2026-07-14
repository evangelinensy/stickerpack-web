/**
 * Curated palette presets for the dither pass. Sourced from Lospec-style
 * palettes (all copyright-free color lists). Each entry is a hex list the
 * image-to-pixel library will quantize toward.
 */

export type PaletteKey =
  | "original"
  | "monochrome"
  | "gameboy"
  | "gameboy-pocket"
  | "pico-8"
  | "endesga-16"
  | "sweetie-16"
  | "cga"
  | "obra-dinn"
  | "stickerpack-green";

interface PalettePreset {
  key: PaletteKey;
  label: string;
  /** null = keep original colors, no quantization */
  colors: string[] | null;
  /** For preview swatch — cluster of up to 5 representative colors */
  swatch: string[];
}

export const PALETTES: PalettePreset[] = [
  {
    key: "original",
    label: "Original",
    colors: null,
    swatch: ["#6be36b", "#ff5a3c", "#111111", "#ffffff", "#f5f0e6"],
  },
  {
    key: "monochrome",
    label: "1-bit",
    colors: ["#111111", "#ffffff"],
    swatch: ["#111111", "#ffffff"],
  },
  {
    key: "gameboy",
    label: "Game Boy",
    colors: ["#0f380f", "#306230", "#8bac0f", "#9bbc0f"],
    swatch: ["#0f380f", "#306230", "#8bac0f", "#9bbc0f"],
  },
  {
    key: "gameboy-pocket",
    label: "GB Pocket",
    colors: ["#2b2b26", "#5b5b52", "#8b8b83", "#c6c6b8"],
    swatch: ["#2b2b26", "#5b5b52", "#8b8b83", "#c6c6b8"],
  },
  {
    key: "pico-8",
    label: "PICO-8",
    colors: [
      "#000000", "#1d2b53", "#7e2553", "#008751",
      "#ab5236", "#5f574f", "#c2c3c7", "#fff1e8",
      "#ff004d", "#ffa300", "#ffec27", "#00e436",
      "#29adff", "#83769c", "#ff77a8", "#ffccaa",
    ],
    swatch: ["#000000", "#ff004d", "#29adff", "#ffec27", "#fff1e8"],
  },
  {
    key: "endesga-16",
    label: "Endesga-16",
    colors: [
      "#e4a672", "#b86f50", "#743f39", "#3f2832",
      "#9e2835", "#e53b44", "#fb922b", "#ffe762",
      "#63c64d", "#327345", "#193d3f", "#4f6781",
      "#afbfd2", "#ffffff", "#2ce8f4", "#0484d1",
    ],
    swatch: ["#e53b44", "#ffe762", "#63c64d", "#0484d1", "#ffffff"],
  },
  {
    key: "sweetie-16",
    label: "Sweetie-16",
    colors: [
      "#1a1c2c", "#5d275d", "#b13e53", "#ef7d57",
      "#ffcd75", "#a7f070", "#38b764", "#257179",
      "#29366f", "#3b5dc9", "#41a6f6", "#73eff7",
      "#f4f4f4", "#94b0c2", "#566c86", "#333c57",
    ],
    swatch: ["#b13e53", "#ffcd75", "#a7f070", "#41a6f6", "#f4f4f4"],
  },
  {
    key: "cga",
    label: "CGA",
    colors: ["#000000", "#55ffff", "#ff55ff", "#ffffff"],
    swatch: ["#000000", "#55ffff", "#ff55ff", "#ffffff"],
  },
  {
    key: "obra-dinn",
    label: "Obra Dinn",
    colors: ["#e5c8a0", "#3b2312", "#7f5c2e", "#2a1a08"],
    swatch: ["#e5c8a0", "#7f5c2e", "#3b2312", "#2a1a08"],
  },
  {
    key: "stickerpack-green",
    label: "StickerPack",
    colors: ["#111111", "#6be36b", "#f5f0e6", "#ffffff"],
    swatch: ["#111111", "#6be36b", "#f5f0e6", "#ffffff"],
  },
];

export const PALETTES_BY_KEY = Object.fromEntries(
  PALETTES.map((p) => [p.key, p])
) as Record<PaletteKey, PalettePreset>;

export const DITHER_ALGOS = [
  { key: "none", label: "None" },
  { key: "Floyd-Steinberg", label: "Floyd-Steinberg" },
  { key: "atkinson", label: "Atkinson" },
  { key: "ordered", label: "Ordered" },
  { key: "2x2 Bayer", label: "Bayer 2×2" },
  { key: "4x4 Bayer", label: "Bayer 4×4" },
  { key: "Clustered 4x4", label: "Clustered 4×4" },
] as const;

export type DitherAlgoKey = (typeof DITHER_ALGOS)[number]["key"];
