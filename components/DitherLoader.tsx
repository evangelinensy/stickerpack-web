"use client";

import { useEffect, useRef } from "react";
import { ditherSubject } from "@/lib/pipeline";

interface Props {
  sourceCanvas: HTMLCanvasElement | null;
  progress: number; // 0..1
  label?: string;
}

/**
 * Loading screen: shows the source photo with a Bayer dither applied at full
 * intensity, plus an animated scanline. As `progress` climbs, the dithered
 * pixels dissolve back toward the real photo — a "reveal" sync'd to how far
 * the model has gotten.
 */
export function DitherLoader({ sourceCanvas, progress, label }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ditheredRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);

  // When source changes, pre-compute the fully-dithered version once so we're
  // not re-running the filter on every frame.
  useEffect(() => {
    if (!sourceCanvas) return;
    // Clone so we don't mutate the caller's canvas.
    const clone = document.createElement("canvas");
    clone.width = sourceCanvas.width;
    clone.height = sourceCanvas.height;
    clone.getContext("2d")!.drawImage(sourceCanvas, 0, 0);
    ditheredRef.current = ditherSubject(clone, {
      intensity: 1,
      scale: 2,
      minAlpha: 1, // dither everything, incl. non-transparent bg
    });
  }, [sourceCanvas]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !sourceCanvas || !ditheredRef.current) return;

    canvas.width = sourceCanvas.width;
    canvas.height = sourceCanvas.height;
    const ctx = canvas.getContext("2d")!;

    let start = performance.now();

    const draw = (now: number) => {
      const t = (now - start) / 1000;
      const w = canvas.width;
      const h = canvas.height;

      // Base = real photo (bottom layer, always drawn).
      ctx.drawImage(sourceCanvas, 0, 0);

      // Dithered overlay fades out as progress climbs. Even at 100% keep a
      // tiny wisp so the result-swap feels earned.
      const cover = Math.max(0, 1 - progress) * 0.85 + 0.15;
      ctx.globalAlpha = cover;
      ctx.drawImage(ditheredRef.current!, 0, 0);
      ctx.globalAlpha = 1;

      // Scanline sweep
      const sweepY = ((t * 0.5) % 1) * h;
      const bandH = Math.max(20, h * 0.12);
      const grd = ctx.createLinearGradient(0, sweepY - bandH, 0, sweepY + bandH);
      grd.addColorStop(0, "rgba(107,227,107,0)");
      grd.addColorStop(0.5, "rgba(107,227,107,0.35)");
      grd.addColorStop(1, "rgba(107,227,107,0)");
      ctx.fillStyle = grd;
      ctx.fillRect(0, sweepY - bandH, w, bandH * 2);

      rafRef.current = requestAnimationFrame(draw);
    };

    rafRef.current = requestAnimationFrame(draw);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [sourceCanvas, progress]);

  return (
    <div className="flex flex-col items-center gap-6">
      <div className="pixel-border relative overflow-hidden rounded-2xl bg-ink jitter">
        <canvas
          ref={canvasRef}
          className="block max-h-[60vh] w-auto max-w-full"
          style={{ imageRendering: "pixelated" }}
        />
      </div>

      {/* Progress bar */}
      <div className="w-full max-w-md">
        <div className="mb-2 flex items-center justify-between font-mono text-xs uppercase tracking-widest text-ink/60">
          <span>{label ?? "Cutting out the subject…"}</span>
          <span>{Math.round(progress * 100)}%</span>
        </div>
        <div className="pixel-border h-3 w-full overflow-hidden rounded-full bg-paper">
          <div
            className="h-full bg-accent transition-[width] duration-150 ease-linear"
            style={{ width: `${Math.max(3, progress * 100)}%` }}
          />
        </div>
      </div>
    </div>
  );
}
