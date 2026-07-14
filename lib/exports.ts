/**
 * Export presets + background-choice types shared between the create page
 * and the background drawer.
 */

export const SIZE_PRESETS = {
  original: { label: "Original", width: 0, height: 0 },
  square: { label: "IG Post · 1:1", width: 1080, height: 1080 },
  portrait: { label: "IG Post · 4:5", width: 1080, height: 1350 },
  story: { label: "Story · 9:16", width: 1080, height: 1920 },
  landscape: { label: "Landscape · 16:9", width: 1920, height: 1080 },
  avatar: { label: "Avatar · 500", width: 500, height: 500 },
} as const;

export type SizePresetKey = keyof typeof SIZE_PRESETS;

export const PRESET_BACKGROUNDS: {
  src: string;
  thumb: string;
  label: string;
}[] = [
  { src: "/backgrounds/forest-path.jpg", thumb: "/backgrounds/forest-path.jpg", label: "Forest path" },
  { src: "/backgrounds/red-canopy.jpg", thumb: "/backgrounds/red-canopy.jpg", label: "Red canopy" },
  { src: "/backgrounds/rocky-trail.jpg", thumb: "/backgrounds/rocky-trail.jpg", label: "Rocky trail" },
  { src: "/backgrounds/bg4.avif", thumb: "/backgrounds/bg4.avif", label: "Golden hour" },
  { src: "/backgrounds/bg5.avif", thumb: "/backgrounds/bg5.avif", label: "Misty grove" },
];

export const PRESET_COLORS: string[] = [
  "#f5f0e6", // paper
  "#ff5a3c", // accent
  "#111111", // ink
  "#8ec5ff",
  "#ffd166",
  "#a8e6cf",
  "#ffb3c1",
  "#c084fc",
];

/**
 * Where the subject sticker sits on the background. Values are 0..1 of the
 * canvas, measured to the sticker's *center*. Only set for camera captures
 * where the user has dragged the subject; presets & uploads default to center.
 */
export interface StickerPlacement {
  xPct: number;
  yPct: number;
}

/** A user's picked background — kept flat/serializable so it round-trips React state cleanly. */
export type BackgroundChoice =
  | { kind: "none" }
  | { kind: "color"; color: string }
  | { kind: "preset"; src: string }
  | { kind: "custom"; src: string; placement?: StickerPlacement };

export function loadBackgroundImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load background: ${src}`));
    img.src = src;
  });
}
