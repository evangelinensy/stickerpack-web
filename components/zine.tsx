/**
 * Zine-y decorative bits: pixel-star sparkle + micro catalog label.
 * Reusable across the landing, header, and create page so the identity feels
 * consistent without repeating markup.
 */

import { CSSProperties } from "react";

interface PixelStarProps {
  size?: number;
  className?: string;
  style?: CSSProperties;
}

/**
 * Chunky 4-point pixel sparkle. Uses `currentColor` so callers control it
 * with `text-accent`, `text-ink`, etc.
 *
 * Grid is 15×15 with a 2-wide center cross + diagonal accent dots.
 */
export function PixelStar({ size = 24, className, style }: PixelStarProps) {
  return (
    <svg
      viewBox="0 0 15 15"
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className={className}
      style={style}
      aria-hidden
    >
      {/* Vertical bar */}
      <rect x="6" y="0" width="3" height="15" fill="currentColor" />
      {/* Horizontal bar */}
      <rect x="0" y="6" width="15" height="3" fill="currentColor" />
      {/* Diagonal accent pips */}
      <rect x="3" y="3" width="2" height="2" fill="currentColor" />
      <rect x="10" y="3" width="2" height="2" fill="currentColor" />
      <rect x="3" y="10" width="2" height="2" fill="currentColor" />
      <rect x="10" y="10" width="2" height="2" fill="currentColor" />
    </svg>
  );
}

interface CatalogLabelProps {
  children: React.ReactNode;
  className?: string;
  style?: CSSProperties;
}

/**
 * The little `vol/16` style tags that float around the reference layout —
 * mono, small, boxed with a chunky outline.
 */
export function CatalogLabel({
  children,
  className,
  style,
}: CatalogLabelProps) {
  return (
    <span
      className={`pixel-border inline-flex items-center rounded-sm bg-paper px-2 py-0.5 font-mono text-[10px] uppercase tracking-widest ${
        className ?? ""
      }`}
      style={style}
    >
      {children}
    </span>
  );
}

interface InfoTagProps {
  eyebrow: string;
  title: string;
  className?: string;
}

/**
 * The dashed corner block from the reference (top-right of the poster) —
 * dashed border, small eyebrow, chunky headline. Sits absolutely.
 */
export function InfoTag({ eyebrow, title, className }: InfoTagProps) {
  return (
    <div
      className={`rounded-lg border-2 border-dashed border-ink bg-paper/70 px-3 py-2 backdrop-blur-sm ${
        className ?? ""
      }`}
    >
      <p className="font-mono text-[9px] uppercase tracking-widest text-ink/60">
        {eyebrow}
      </p>
      <p className="font-display text-sm font-bold uppercase leading-tight">
        {title}
      </p>
    </div>
  );
}
