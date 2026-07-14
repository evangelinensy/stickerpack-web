"use client";

import { useEffect } from "react";
import Image from "next/image";
import { PRESET_STICKERS } from "@/lib/stickers";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Called with the sticker asset src when the user taps a tile. */
  onPickSticker: (src: string) => void;
}

/**
 * Bottom drawer with a grid of preset stickers. Tapping a tile calls
 * `onPickSticker` — the drawer stays open so users can stack several onto
 * the canvas in one session. Dismisses on Escape / backdrop click / "Done".
 */
export function StickersDrawer({ open, onClose, onPickSticker }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <>
      {/* Backdrop */}
      <div
        aria-hidden={!open}
        onClick={onClose}
        className={`fixed inset-0 z-40 bg-ink/40 transition-opacity ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />

      {/* Drawer */}
      <div
        role="dialog"
        aria-label="Pick a sticker"
        className={`fixed inset-x-0 bottom-0 z-50 transition-transform duration-300 ease-out ${
          open ? "translate-y-0" : "translate-y-full"
        }`}
      >
        <div className="mx-auto max-w-4xl px-3 pb-3">
          <div className="pixel-border rounded-t-3xl bg-paper">
            {/* Grabber */}
            <div className="flex justify-center pt-3">
              <div className="h-1.5 w-12 rounded-full bg-ink/20" />
            </div>

            <div className="flex items-center justify-between px-6 pt-3">
              <div>
                <p className="font-mono text-xs uppercase tracking-widest text-ink/60">
                  /// stickers
                </p>
                <h3 className="font-display text-2xl font-bold">
                  Add a stamp
                </h3>
              </div>
              <button
                onClick={onClose}
                className="pixel-border rounded-full bg-bg px-4 py-2 font-mono text-xs uppercase tracking-widest"
              >
                Done
              </button>
            </div>

            <div className="max-h-[45vh] overflow-y-auto px-6 py-5">
              <p className="mb-3 font-mono text-[10px] uppercase tracking-widest text-ink/50">
                Tap to add · drag on the canvas to place · pick more than one
              </p>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                {PRESET_STICKERS.map((sticker) => (
                  <button
                    key={sticker.key}
                    onClick={() => onPickSticker(sticker.src)}
                    className="pixel-border relative flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-bg p-2 transition-transform hover:-translate-y-0.5"
                    title={sticker.label}
                  >
                    <Image
                      src={sticker.src}
                      alt={sticker.label}
                      width={200}
                      height={200}
                      className="max-h-full max-w-full object-contain"
                    />
                    <span className="absolute bottom-1 left-1 rounded-sm bg-ink/70 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-widest text-paper">
                      {sticker.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
