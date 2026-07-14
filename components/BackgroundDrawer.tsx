"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  BackgroundChoice,
  PRESET_BACKGROUNDS,
  PRESET_COLORS,
  StickerPlacement,
} from "@/lib/exports";
import { BackgroundCameraCapture } from "./BackgroundCameraCapture";
import { HexColorPicker } from "react-colorful";

interface Props {
  open: boolean;
  onClose: () => void;
  value: BackgroundChoice;
  onChange: (v: BackgroundChoice) => void;
  /** Data URL of the outlined+dithered sticker for the camera overlay. */
  stickerPreviewUrl?: string | null;
}

type Tab = "presets" | "colors" | "upload";

export function BackgroundDrawer({
  open,
  onClose,
  value,
  onChange,
  stickerPreviewUrl,
}: Props) {
  const [tab, setTab] = useState<Tab>("presets");
  const uploadRef = useRef<HTMLInputElement | null>(null);
  const [customUrl, setCustomUrl] = useState<string | null>(
    value.kind === "custom" ? value.src : null
  );
  const [cameraOpen, setCameraOpen] = useState(false);

  // Close on escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const handleUpload = (file: File) => {
    // Object URL kept for the session; cleaned up when a new upload replaces it
    if (customUrl?.startsWith("blob:")) URL.revokeObjectURL(customUrl);
    const url = URL.createObjectURL(file);
    setCustomUrl(url);
    onChange({ kind: "custom", src: url });
  };

  const handleCameraCapture = (url: string, placement: StickerPlacement) => {
    // Same blob-URL lifecycle as an upload
    if (customUrl?.startsWith("blob:")) URL.revokeObjectURL(customUrl);
    setCustomUrl(url);
    onChange({ kind: "custom", src: url, placement });
  };

  return (
    <>
      <BackgroundCameraCapture
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        stickerPreviewUrl={stickerPreviewUrl}
        onCapture={handleCameraCapture}
      />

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
        aria-label="Choose background"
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
                  /// background
                </p>
                <h3 className="font-display text-2xl font-bold">
                  Pick a backdrop
                </h3>
              </div>
              <button
                onClick={onClose}
                className="pixel-border rounded-full bg-bg px-4 py-2 font-mono text-xs uppercase tracking-widest"
              >
                Done
              </button>
            </div>

            {/* Tabs */}
            <div className="mt-4 flex gap-2 border-b-2 border-ink/10 px-6">
              {(
                [
                  ["presets", "Presets"],
                  ["colors", "Colors"],
                  ["upload", "Upload"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setTab(k)}
                  className={`-mb-[2px] border-b-2 px-3 py-2 font-mono text-xs uppercase tracking-widest transition-colors ${
                    tab === k
                      ? "border-accent text-ink"
                      : "border-transparent text-ink/50 hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
              <button
                onClick={() => onChange({ kind: "none" })}
                className={`ml-auto -mb-[2px] border-b-2 px-3 py-2 font-mono text-xs uppercase tracking-widest transition-colors ${
                  value.kind === "none"
                    ? "border-accent text-ink"
                    : "border-transparent text-ink/50 hover:text-ink"
                }`}
              >
                None (transparent)
              </button>
            </div>

            {/* Content */}
            <div className="max-h-[45vh] overflow-y-auto px-6 py-5">
              {tab === "presets" && (
                <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
                  {/* Take photo — always first tile */}
                  <button
                    onClick={() => setCameraOpen(true)}
                    className="pixel-border relative flex aspect-[3/4] flex-col items-center justify-center gap-2 overflow-hidden rounded-xl bg-ink text-paper transition-transform hover:-translate-y-0.5"
                    title="Take a photo of your background"
                  >
                    <span className="text-4xl leading-none">+</span>
                    <span className="px-2 text-center font-mono text-[10px] uppercase tracking-widest">
                      Take photo
                    </span>
                  </button>

                  {PRESET_BACKGROUNDS.map((bg) => {
                    const active =
                      value.kind === "preset" && value.src === bg.src;
                    return (
                      <button
                        key={bg.src}
                        onClick={() =>
                          onChange({ kind: "preset", src: bg.src })
                        }
                        className={`pixel-border relative aspect-[3/4] overflow-hidden rounded-xl transition-transform hover:-translate-y-0.5 ${
                          active ? "ring-4 ring-accent" : ""
                        }`}
                        title={bg.label}
                      >
                        <Image
                          src={bg.thumb}
                          alt={bg.label}
                          fill
                          sizes="(min-width: 640px) 20vw, 33vw"
                          className="object-cover"
                        />
                        <span className="absolute bottom-1 left-1 rounded-sm bg-ink/70 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-widest text-paper">
                          {bg.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {tab === "colors" && (
                <ColorsTab value={value} onChange={onChange} />
              )}

              {tab === "upload" && (
                <div className="flex flex-col items-center gap-4 py-6">
                  <button
                    onClick={() => uploadRef.current?.click()}
                    className="pixel-border rounded-full bg-ink px-6 py-3 font-mono text-xs uppercase tracking-widest text-paper"
                  >
                    Choose image
                  </button>
                  <input
                    ref={uploadRef}
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUpload(f);
                    }}
                  />
                  {customUrl && (
                    <div className="pixel-border w-40 overflow-hidden rounded-xl">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={customUrl}
                        alt="Your background"
                        className="h-auto w-full"
                      />
                    </div>
                  )}
                  <p className="max-w-sm text-center font-mono text-xs uppercase tracking-widest text-ink/50">
                    Uploaded backgrounds stay in your browser. Nothing is sent
                    to a server.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * Colors tab: curated preset swatches for one-tap picks, plus an HSV picker +
 * hex input for anything custom.
 */
function ColorsTab({
  value,
  onChange,
}: {
  value: BackgroundChoice;
  onChange: (v: BackgroundChoice) => void;
}) {
  const currentColor =
    value.kind === "color" ? value.color : PRESET_COLORS[0];
  const [hexDraft, setHexDraft] = useState(currentColor);

  // Keep the hex text field in sync when the swatch/picker updates the value
  useEffect(() => {
    if (value.kind === "color") setHexDraft(value.color);
  }, [value]);

  const commitHex = (raw: string) => {
    const s = raw.trim();
    const withHash = s.startsWith("#") ? s : `#${s}`;
    // Accept #RGB or #RRGGBB, otherwise ignore
    if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(withHash)) {
      onChange({ kind: "color", color: withHash.toLowerCase() });
    }
  };

  return (
    <div className="flex flex-col gap-6 sm:flex-row">
      {/* Preset swatches */}
      <div className="flex-1">
        <p className="mb-2 font-mono text-[10px] uppercase tracking-widest text-ink/50">
          Quick picks
        </p>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-4">
          {PRESET_COLORS.map((color) => {
            const active =
              value.kind === "color" && value.color === color;
            return (
              <button
                key={color}
                onClick={() => onChange({ kind: "color", color })}
                className={`pixel-border aspect-square rounded-xl transition-transform hover:-translate-y-0.5 ${
                  active ? "ring-4 ring-accent" : ""
                }`}
                style={{ backgroundColor: color }}
                title={color}
              />
            );
          })}
        </div>
      </div>

      {/* Custom picker */}
      <div className="flex flex-col gap-3">
        <p className="font-mono text-[10px] uppercase tracking-widest text-ink/50">
          Custom
        </p>
        <div className="pixel-border overflow-hidden rounded-xl bg-paper p-3">
          <HexColorPicker
            color={currentColor}
            onChange={(c) => onChange({ kind: "color", color: c })}
            style={{ width: 200, height: 160 }}
          />
        </div>
        <label className="flex items-center gap-2">
          <span
            className="pixel-border h-8 w-8 shrink-0 rounded-md"
            style={{ backgroundColor: currentColor }}
          />
          <input
            type="text"
            value={hexDraft}
            onChange={(e) => setHexDraft(e.target.value)}
            onBlur={(e) => commitHex(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitHex((e.target as HTMLInputElement).value);
            }}
            className="w-32 rounded-md border-2 border-ink bg-paper px-2 py-1 font-mono text-sm uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-accent"
            spellCheck={false}
            aria-label="Hex color"
          />
        </label>
      </div>
    </div>
  );
}
