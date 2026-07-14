"use client";

import { useEffect, useRef, useState } from "react";
import { StickerPlacement } from "@/lib/exports";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Data URL of the outlined+dithered subject to overlay on the live feed. */
  stickerPreviewUrl?: string | null;
  /** Called with a blob: URL of the captured still + where the user placed the subject. */
  onCapture: (objectUrl: string, placement: StickerPlacement) => void;
}

/**
 * Fullscreen camera modal for shooting a background photo.
 *
 * The user drags the sticker overlay to position their subject within the
 * frame; on capture we bank both the still and the final (xPct, yPct) so the
 * compose step can drop the sticker in exactly the same spot.
 *
 * The video is displayed at its native aspect (letterboxed if needed) inside a
 * fixed "frame box" — this makes drag coordinates map cleanly to the captured
 * image without any object-cover crop math.
 */
export function BackgroundCameraCapture({
  open,
  onClose,
  stickerPreviewUrl,
  onCapture,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stickerRef = useRef<HTMLImageElement | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [videoAspect, setVideoAspect] = useState<number>(3 / 4); // portrait default until we know

  // Sticker position is stored as fractions of the frame box (which will match
  // the captured image), so it survives resize.
  const [pos, setPos] = useState<StickerPlacement>({ xPct: 0.5, yPct: 0.5 });

  // Drag state — the offset between pointer and sticker center at grab time.
  const dragRef = useRef<{
    pointerId: number;
    grabDxPct: number;
    grabDyPct: number;
  } | null>(null);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setError(null);
    setStarting(true);
    setPos({ xPct: 0.5, yPct: 0.5 });

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
          // Once metadata is ready we can size the frame box to the real aspect.
          if (video.videoWidth && video.videoHeight) {
            setVideoAspect(video.videoWidth / video.videoHeight);
          }
        }
        setStarting(false);
      } catch (e) {
        setError(
          e instanceof Error
            ? e.message
            : "Couldn't access the camera. Check your browser permissions."
        );
        setStarting(false);
      }
    })();

    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [open]);

  // Escape closes
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const onLoadedMetadata = () => {
    const v = videoRef.current;
    if (v?.videoWidth && v?.videoHeight) {
      setVideoAspect(v.videoWidth / v.videoHeight);
    }
  };

  // ----- drag handlers -----
  const startDrag = (e: React.PointerEvent<HTMLElement>) => {
    const frame = frameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    const xPct = (e.clientX - rect.left) / rect.width;
    const yPct = (e.clientY - rect.top) / rect.height;
    dragRef.current = {
      pointerId: e.pointerId,
      grabDxPct: xPct - pos.xPct,
      grabDyPct: yPct - pos.yPct,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const moveDrag = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    const frame = frameRef.current;
    if (!drag || !frame || drag.pointerId !== e.pointerId) return;
    const rect = frame.getBoundingClientRect();
    const xPct = (e.clientX - rect.left) / rect.width - drag.grabDxPct;
    const yPct = (e.clientY - rect.top) / rect.height - drag.grabDyPct;
    setPos({
      xPct: Math.max(0, Math.min(1, xPct)),
      yPct: Math.max(0, Math.min(1, yPct)),
    });
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
    }
  };

  const snap = () => {
    const video = videoRef.current;
    if (!video) return;
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return;

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")!.drawImage(video, 0, 0, w, h);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        // Position is already normalized 0..1 against the frame box, which we
        // sized to match the video aspect — so it maps directly onto the
        // captured image.
        onCapture(url, pos);
        onClose();
      },
      "image/jpeg",
      0.92
    );
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black text-paper">
      {/* Top bar */}
      <div className="flex items-center justify-between p-4">
        <div className="rounded-full bg-black/50 px-3 py-1.5 font-mono text-xs uppercase tracking-widest">
          {starting ? "Starting camera…" : "Drag your subject to place it"}
        </div>
        <button
          onClick={onClose}
          className="rounded-full bg-black/50 px-4 py-2 font-mono text-xs uppercase tracking-widest hover:bg-black/70"
        >
          Cancel
        </button>
      </div>

      {/* Framed capture area at the video's native aspect */}
      <div className="flex flex-1 items-center justify-center px-2">
        <div
          ref={frameRef}
          className="relative max-h-full max-w-full overflow-hidden rounded-2xl bg-black/40 shadow-2xl"
          style={{ aspectRatio: videoAspect }}
        >
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            onLoadedMetadata={onLoadedMetadata}
            className="absolute inset-0 h-full w-full object-cover"
          />

          {/* Draggable sticker overlay */}
          {stickerPreviewUrl && (
            <img
              ref={stickerRef}
              src={stickerPreviewUrl}
              alt=""
              draggable={false}
              onPointerDown={startDrag}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className="absolute h-[78%] w-[78%] cursor-grab touch-none select-none object-contain drop-shadow-[0_10px_30px_rgba(0,0,0,0.5)] active:cursor-grabbing"
              style={{
                left: `${pos.xPct * 100}%`,
                top: `${pos.yPct * 100}%`,
                transform: "translate(-50%, -50%)",
                imageRendering: "pixelated",
              }}
            />
          )}
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/80 p-6">
          <div className="max-w-sm text-center">
            <p className="font-mono text-xs uppercase tracking-widest text-accent">
              /// camera error
            </p>
            <p className="mt-2 text-lg">{error}</p>
            <button
              onClick={onClose}
              className="pixel-border mt-6 rounded-full bg-paper px-6 py-3 font-mono text-xs uppercase tracking-widest text-ink"
            >
              Back
            </button>
          </div>
        </div>
      )}

      {/* Capture button */}
      <div className="flex flex-col items-center gap-3 pb-8 pt-4">
        <p className="rounded-full bg-black/50 px-3 py-1 font-mono text-[10px] uppercase tracking-widest">
          Press &amp; drag to reposition. Tap the shutter when it&rsquo;s right.
        </p>
        <button
          onClick={snap}
          disabled={!!error || starting}
          aria-label="Capture"
          className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-paper bg-paper/20 transition-transform hover:scale-105 active:scale-95 disabled:opacity-50"
        >
          <span className="block h-14 w-14 rounded-full bg-paper" />
        </button>
      </div>
    </div>
  );
}
