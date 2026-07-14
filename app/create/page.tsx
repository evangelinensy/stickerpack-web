"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DitherLoader } from "@/components/DitherLoader";
import { PixelStar } from "@/components/zine";
import { BackgroundCameraCapture } from "@/components/BackgroundCameraCapture";
import { HexColorPicker } from "react-colorful";
import { PRESET_STICKERS } from "@/lib/stickers";
import {
  addStickerOutline,
  BackgroundSource,
  blobToCanvas,
  canvasToBlob,
  composeLayersOnBackground,
  downscaleIfNeeded,
  StickerLayer,
} from "@/lib/pipeline";
import { removeBg } from "@/lib/bg-removal";
import {
  BackgroundChoice,
  loadBackgroundImage,
  PRESET_BACKGROUNDS,
  PRESET_COLORS,
  SIZE_PRESETS,
  SizePresetKey,
  StickerPlacement,
} from "@/lib/exports";
import { pixelateSticker } from "@/lib/pixelate";
import {
  HolePunch,
  HoleShape,
  nextHoleId,
  punchHole,
  sampleShapeChunk,
} from "@/lib/star";
import {
  DITHER_ALGOS,
  DitherAlgoKey,
  PALETTES,
  PALETTES_BY_KEY,
  PaletteKey,
} from "@/lib/palettes";

type Stage = "pick" | "processing" | "result" | "error";

/**
 * One user-added sticker.
 *
 * - `kind: "photo"` — from an uploaded photo. `cutout` is the raw bg-removed
 *   canvas; `sticker` is (re)built by the outline + dither + palette pass
 *   whenever a global style control changes.
 * - `kind: "asset"` — a preset sticker asset (Y2K stars/hearts/etc). Used
 *   as-is: `cutout` is null and `sticker` is the loaded image drawn to a
 *   canvas once at add-time. Not re-processed by the style controls.
 */
interface PageLayer {
  id: string;
  kind: "photo" | "asset";
  cutout: HTMLCanvasElement | null;
  sticker: HTMLCanvasElement | null;
  stickerUrl: string | null;
  dims: { w: number; h: number } | null;
  placement: StickerPlacement;
  /** Scale multiplier on the default fill=0.78 (0.2..2.0). 1 = default. */
  scale: number;
  /** Clockwise rotation around the sticker center, in degrees. */
  rotation?: number;
  /** Star-shaped holes punched through this layer. Photo layers only. */
  holes?: HolePunch[];
  /** Draw with a drop shadow (used for fallen hole-punch chunks). */
  shadow?: boolean;
}

let __layerIdCounter = 0;
const nextLayerId = () => `layer-${++__layerIdCounter}`;

const DEMO_INPUTS = [
  { src: "/demo/dog-jump.png", label: "Jumping shiba" },
  { src: "/demo/dog-golden.png", label: "Golden" },
  { src: "/demo/dog-tongue.png", label: "Tongue" },
  { src: "/demo/dog-sleepy.png", label: "Sleepy pup" },
  { src: "/demo/dog-frenchie.png", label: "Frenchie" },
];

export default function CreatePage() {
  const [stage, setStage] = useState<Stage>("pick");
  const [progress, setProgress] = useState(0);
  const [loaderLabel, setLoaderLabel] = useState("Warming up…");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Sticker controls
  const [outlineThickness, setOutlineThickness] = useState(20);
  const [ditherAlgo, setDitherAlgo] = useState<DitherAlgoKey>("Floyd-Steinberg");
  const [ditherStrength, setDitherStrength] = useState(60);
  const [pixelSize, setPixelSize] = useState(3);
  const [paletteKey, setPaletteKey] = useState<PaletteKey>("monochrome");

  // Composition controls
  const [bgChoice, setBgChoice] = useState<BackgroundChoice>({ kind: "none" });
  const [sizeKey, setSizeKey] = useState<SizePresetKey>("original");

  // --- Layer model ---
  // Each layer is one processed subject (bg-removed cutout + outline+dither).
  // Users can add more via the "+" button. Layers stack in array order
  // (index 0 is drawn bottom, last is drawn top).
  const [layers, setLayers] = useState<PageLayer[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  // Set true while a "+ Add sticker" is running its background-removal step.
  const [addingLayer, setAddingLayer] = useState(false);
  // Punch mode: cursor becomes the holepuncher; clicks on the preview punch.
  const [punchMode, setPunchMode] = useState(false);
  const [punchShape, setPunchShape] = useState<HoleShape>("star");

  // Undo history. Snapshots capture pre-mutation state; undo pops one and
  // restores it. Capped at 50 entries so we don't hold onto layer canvases
  // forever if the user makes hundreds of edits.
  interface Snapshot {
    layers: PageLayer[];
    bgChoice: BackgroundChoice;
    selectedLayerId: string | null;
  }
  const [history, setHistory] = useState<Snapshot[]>([]);

  const pushHistory = useCallback(() => {
    setHistory((prev) => [
      ...prev.slice(-49),
      { layers, bgChoice, selectedLayerId },
    ]);
  }, [layers, bgChoice, selectedLayerId]);

  const undo = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setLayers(last.layers);
      setBgChoice(last.bgChoice);
      setSelectedLayerId(last.selectedLayerId);
      return prev.slice(0, -1);
    });
  }, []);

  const canUndo = history.length > 0;

  // Cmd/Ctrl+Z to undo. Only active on the result stage.
  useEffect(() => {
    if (stage !== "result") return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      // Ignore when the user is typing in an input (e.g. hex color).
      if (
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable
      ) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stage, undo]);

  // Wrapped bg setter that snapshots before changing.
  const setBgChoiceWithHistory = useCallback(
    (v: BackgroundChoice) => {
      pushHistory();
      setBgChoice(v);
    },
    [pushHistory]
  );

  // Cache loaded background <img> elements so we don't re-fetch on every tweak
  const bgImageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());

  // Kept around for the DitherLoader on the very first pipeline run.
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Kick off a fresh session: bg-remove the input and drop the resulting cutout
  // into `layers` as the first entry.
  const runPipeline = useCallback(async (input: Blob) => {
    setStage("processing");
    setProgress(0);
    setErrorMsg(null);
    setLoaderLabel("Warming up the model…");

    try {
      const rawCanvas = await blobToCanvas(input);
      const source = downscaleIfNeeded(rawCanvas, 1400);
      sourceCanvasRef.current = source;
      setSourceUrl(source.toDataURL("image/png"));

      setLoaderLabel("Cutting out the subject…");
      const cutoutBlob = await removeBg(input, (p) => {
        setProgress(Math.min(0.95, p.ratio));
      });

      const rawCutout = await blobToCanvas(cutoutBlob);
      const cutout = downscaleIfNeeded(rawCutout, 1400);

      const layer: PageLayer = {
        id: nextLayerId(),
        kind: "photo",
        cutout,
        sticker: null,
        stickerUrl: null,
        dims: null,
        placement: { xPct: 0.5, yPct: 0.5 },
        scale: 1,
      };
      setLayers([layer]);
      setSelectedLayerId(layer.id);

      setProgress(1);
      setStage("result");
    } catch (err) {
      console.error(err);
      setErrorMsg(err instanceof Error ? err.message : "Something went wrong");
      setStage("error");
    }
  }, []);

  // "+ Add sticker" — background-removes a new photo and appends a layer,
  // without leaving the result stage. Uses `addingLayer` as an inline
  // busy-indicator on the button.
  const addLayerFromBlob = useCallback(
    async (input: Blob) => {
      setAddingLayer(true);
      try {
        const cutoutBlob = await removeBg(input);
        const rawCutout = await blobToCanvas(cutoutBlob);
        const cutout = downscaleIfNeeded(rawCutout, 1400);
        const layer: PageLayer = {
          id: nextLayerId(),
          kind: "photo",
          cutout,
          sticker: null,
          stickerUrl: null,
          dims: null,
          // Offset a bit from center so successive adds don't stack perfectly.
          placement: {
            xPct: 0.5 + (Math.min(layers.length, 5) - 2) * 0.05,
            yPct: 0.5 + (Math.min(layers.length, 5) - 2) * 0.05,
          },
          scale: 0.7,
        };
        pushHistory();
        setLayers((prev) => [...prev, layer]);
        setSelectedLayerId(layer.id);
      } catch (err) {
        console.error(err);
        setErrorMsg(
          err instanceof Error ? err.message : "Couldn't add that sticker"
        );
      } finally {
        setAddingLayer(false);
      }
    },
    [layers.length, pushHistory]
  );

  // Add a preset sticker (Y2K stars/hearts/etc). Loaded straight into a canvas
  // — skips bg-removal and the outline/dither pipeline entirely so the asset
  // stays crisp and holographic.
  const addAssetLayer = useCallback(
    async (assetSrc: string) => {
      try {
        const img = new window.Image();
        img.crossOrigin = "anonymous";
        img.src = assetSrc;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        canvas.getContext("2d")!.drawImage(img, 0, 0);

        const offsetIndex = layers.length;
        const layer: PageLayer = {
          id: nextLayerId(),
          kind: "asset",
          cutout: null,
          sticker: canvas,
          stickerUrl: assetSrc,
          dims: { w: canvas.width, h: canvas.height },
          placement: {
            xPct: 0.5 + ((offsetIndex % 5) - 2) * 0.06,
            yPct: 0.5 + ((offsetIndex % 5) - 2) * 0.06,
          },
          // Preset stickers are decorative overlays — smaller by default.
          scale: 0.35,
        };
        pushHistory();
        setLayers((prev) => [...prev, layer]);
        setSelectedLayerId(layer.id);
      } catch (err) {
        console.error(err);
        setErrorMsg(
          err instanceof Error ? err.message : "Couldn't load that sticker"
        );
      }
    },
    [layers.length, pushHistory]
  );

  const removeLayer = (id: string) => {
    pushHistory();
    setLayers((prev) => prev.filter((l) => l.id !== id));
    setSelectedLayerId((cur) => (cur === id ? null : cur));
  };

  const updateLayer = useCallback(
    (id: string, patch: Partial<PageLayer>) => {
      setLayers((prev) =>
        prev.map((l) => (l.id === id ? { ...l, ...patch } : l))
      );
    },
    []
  );

  // Hole punch: sample the current sticker of the selected (or first) photo
  // layer as a fallen chunk (drop-shadowed asset layer), and record the hole
  // on the source layer so the rebuild effect erases it in place.
  //
  // Optional (xPct, yPct) target — comes from the punch-mode cursor. If
  // omitted, we scatter randomly (kept as a fallback for one-tap punches).
  const handleHolePunch = useCallback((target?: { xPct: number; yPct: number }) => {
    const layerTarget =
      layers.find((l) => l.id === selectedLayerId && l.kind === "photo") ??
      layers.find((l) => l.kind === "photo");
    if (!layerTarget || !layerTarget.sticker) return;

    pushHistory();

    const holeSpec: HolePunch = {
      id: nextHoleId(),
      xPct: target?.xPct ?? 0.25 + Math.random() * 0.5,
      yPct: target?.yPct ?? 0.2 + Math.random() * 0.55,
      // Small holes — a few percent of the shorter dim, so they read as
      // punched-out dots rather than giant windows.
      sizePct: 0.025 + Math.random() * 0.015,
      shape: punchShape,
    };

    // Capture the pixels ABOUT to be punched, before we add the hole.
    const chunkCanvas = sampleShapeChunk(layerTarget.sticker, holeSpec);

    updateLayer(layerTarget.id, {
      holes: [...(layerTarget.holes ?? []), holeSpec],
    });

    // Scatter the fallen chunk anywhere in the frame, at a random rotation
    // and slight size variation — matches the reference where stars are
    // strewn all over, not clustered in a corner.
    const chunkLayer: PageLayer = {
      id: nextLayerId(),
      kind: "asset",
      cutout: null,
      sticker: chunkCanvas,
      stickerUrl: chunkCanvas.toDataURL("image/png"),
      dims: { w: chunkCanvas.width, h: chunkCanvas.height },
      placement: {
        xPct: 0.1 + Math.random() * 0.8,
        yPct: 0.1 + Math.random() * 0.8,
      },
      // Small chunks to match the tiny holes; slight variation for organic feel.
      scale: 0.05 + Math.random() * 0.04,
      rotation: (Math.random() - 0.5) * 60, // ±30°
      shadow: true,
    };
    setLayers((prev) => [...prev, chunkLayer]);
    setSelectedLayerId(chunkLayer.id);
  }, [layers, selectedLayerId, updateLayer, pushHistory, punchShape]);

  // Whenever a style control changes, rebuild sticker canvases for any layers
  // whose stickers are stale (i.e. still null or produced under different
  // settings). We track staleness by re-running the effect on every relevant
  // control change and rebuilding all layers.
  //
  // Depends on: layers ids (so newly-added layers get processed), outline &
  // dither settings.
  // Includes hole ids so the rebuild effect refires when holes are added.
  const layerIdsKey = layers
    .map((l) => `${l.id}:${(l.holes ?? []).map((h) => h.id).join("+")}`)
    .join(",");
  useEffect(() => {
    if (stage !== "result") return;
    if (layers.length === 0) return;

    let cancelled = false;
    (async () => {
      // Rebuild each layer's sticker canvas from its cutout.
      const palette = PALETTES_BY_KEY[paletteKey].colors;

      // Iterate; update via updateLayer to keep referential integrity.
      for (const layer of layers) {
        if (cancelled) return;
        // Asset layers are decorative overlays used as-is — no outline/dither.
        if (layer.kind !== "photo" || !layer.cutout) continue;
        const outlined = addStickerOutline(layer.cutout, outlineThickness);
        // Base pixWidth on the raw cutout — NOT the outlined canvas — so
        // changing outline thickness (which grows the tight-cropped bounds)
        // doesn't shift the pixelation ratio and re-quantize the whole
        // image quality.
        const pixWidth = Math.max(32, Math.round(layer.cutout.width / pixelSize));
        const dithered = await pixelateSticker(outlined, {
          width: pixWidth,
          dither: ditherAlgo,
          strength: ditherStrength,
          palette,
          resolution: "original",
        });
        if (cancelled) return;

        // Apply hole punches on top of the dither. We punch a fresh copy so
        // the (cached) dither buffer stays reusable if the hole set changes.
        let final = dithered;
        if (layer.holes && layer.holes.length > 0) {
          const withHoles = document.createElement("canvas");
          withHoles.width = dithered.width;
          withHoles.height = dithered.height;
          withHoles.getContext("2d")!.drawImage(dithered, 0, 0);
          for (const hole of layer.holes) punchHole(withHoles, hole);
          final = withHoles;
        }

        updateLayer(layer.id, {
          sticker: final,
          stickerUrl: final.toDataURL("image/png"),
          dims: { w: final.width, h: final.height },
        });
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    layerIdsKey,
    outlineThickness,
    ditherAlgo,
    ditherStrength,
    pixelSize,
    paletteKey,
    stage,
    updateLayer,
  ]);

  // When a camera-captured background arrives with an embedded placement,
  // apply it to the currently-selected layer (or the last layer if none).
  useEffect(() => {
    if (bgChoice.kind === "custom" && bgChoice.placement) {
      const targetId =
        selectedLayerId ?? layers[layers.length - 1]?.id ?? null;
      if (targetId) {
        updateLayer(targetId, { placement: bgChoice.placement });
      }
    }
    // We only react to bgChoice.placement here — don't want to reset
    // positions when the user just picks a different background image.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bgChoice]);

  // Resolve the current bg choice into a compositable BackgroundSource,
  // loading and caching the underlying HTMLImageElement on demand.
  const resolveBgSource = useCallback(async (): Promise<BackgroundSource> => {
    if (bgChoice.kind === "none") return { kind: "none" };
    if (bgChoice.kind === "color")
      return { kind: "color", color: bgChoice.color };
    const src = bgChoice.src;
    let img = bgImageCacheRef.current.get(src);
    if (!img) {
      img = await loadBackgroundImage(src);
      bgImageCacheRef.current.set(src, img);
    }
    return { kind: "image", image: img };
  }, [bgChoice]);

  // Build the export canvas at click time (download/share) so the preview
  // stays interactive-fast and only the actual export pays the compose cost.
  const composeExport = useCallback(async (): Promise<HTMLCanvasElement | null> => {
    const ready = layers.filter(
      (l): l is PageLayer & { sticker: HTMLCanvasElement } => l.sticker !== null
    );
    if (ready.length === 0) return null;
    const bgSource = await resolveBgSource();

    let width: number;
    let height: number;
    if (sizeKey === "original") {
      // Use the first (main) sticker's dimensions as the canvas size.
      const first = ready[0].sticker;
      width = first.width;
      height = first.height;
    } else {
      ({ width, height } = SIZE_PRESETS[sizeKey]);
    }

    const stickerLayers: StickerLayer[] = ready.map((l) => ({
      sticker: l.sticker,
      placement: l.placement,
      scale: l.scale,
      rotation: l.rotation,
      shadow: l.shadow,
    }));

    return composeLayersOnBackground(stickerLayers, bgSource, {
      width,
      height,
      fill: 0.78,
    });
  }, [layers, resolveBgSource, sizeKey]);

  const onFile = (file: File) => {
    if (!file.type.startsWith("image/")) {
      setErrorMsg("That doesn't look like an image file.");
      setStage("error");
      return;
    }
    runPipeline(file);
  };

  const onPickDemo = async (src: string) => {
    const res = await fetch(src);
    const blob = await res.blob();
    runPipeline(blob);
  };

  const onDownload = async () => {
    const canvas = await composeExport();
    if (!canvas) return;
    const blob = await canvasToBlob(canvas, "image/png");
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `stickerpack-${sizeKey}-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5_000);
  };

  const onShare = async () => {
    const canvas = await composeExport();
    if (!canvas) return;
    const blob = await canvasToBlob(canvas, "image/png");
    const file = new File([blob], "sticker.png", { type: "image/png" });
    if (
      typeof navigator !== "undefined" &&
      navigator.canShare?.({ files: [file] })
    ) {
      await navigator.share({
        files: [file],
        title: "Sticker",
      });
    } else {
      onDownload();
    }
  };

  const reset = () => {
    setStage("pick");
    setProgress(0);
    setSourceUrl(null);
    setErrorMsg(null);
    setBgChoice({ kind: "none" });
    setSizeKey("original");
    setLayers([]);
    setSelectedLayerId(null);
    setHistory([]);
    sourceCanvasRef.current = null;
  };

  const selectedLayer = layers.find((l) => l.id === selectedLayerId) ?? null;
  // Prefer selected layer's sticker for the camera-overlay preview; fall back
  // to the last-added layer if nothing is selected.
  const stickerOverlayUrl =
    selectedLayer?.stickerUrl ??
    layers[layers.length - 1]?.stickerUrl ??
    null;

  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b-2 border-ink/10 bg-bg">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <Link
            href="/"
            className="flex items-center gap-2 font-display text-2xl font-bold tracking-tight"
          >
            <PixelStar size={18} className="text-accent" />
            StickerPack
          </Link>
          {stage !== "pick" && (
            <div className="flex items-center gap-2">
              <button
                onClick={undo}
                disabled={!canUndo}
                className="pixel-border rounded-full bg-paper px-5 py-2.5 font-mono text-sm uppercase tracking-widest transition-transform hover:-translate-y-0.5 disabled:opacity-40 disabled:hover:translate-y-0"
                title="Undo (⌘Z)"
              >
                ↺ Undo
              </button>
              <button
                onClick={reset}
                className="pixel-border rounded-full bg-paper px-5 py-2.5 font-mono text-sm uppercase tracking-widest hover:-translate-y-0.5 transition-transform"
              >
                ＋ New sticker
              </button>
              <ExportMenu
                sizeKey={sizeKey}
                setSizeKey={setSizeKey}
                onDownload={onDownload}
                onShare={onShare}
              />
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-6 py-10 sm:py-16">
        {stage === "pick" && (
          <PickStage onFile={onFile} onPickDemo={onPickDemo} />
        )}

        {stage === "processing" && (
          <div className="flex flex-1 flex-col items-center justify-center gap-8">
            <DitherLoader
              sourceCanvas={sourceCanvasRef.current}
              progress={progress}
              label={loaderLabel}
            />
            <p className="max-w-md text-center font-mono text-xs uppercase tracking-widest text-ink/50">
              First run downloads the model (~30 MB). It&rsquo;s cached after
              this, so future stickers snap fast.
            </p>
          </div>
        )}

        {stage === "result" && layers.length > 0 && (
          <ResultStage
            layers={layers}
            selectedLayerId={selectedLayerId}
            onSelectLayer={setSelectedLayerId}
            onUpdateLayer={updateLayer}
            onRemoveLayer={removeLayer}
            onAddLayer={addLayerFromBlob}
            addingLayer={addingLayer}
            outlineThickness={outlineThickness}
            setOutlineThickness={setOutlineThickness}
            ditherAlgo={ditherAlgo}
            setDitherAlgo={setDitherAlgo}
            ditherStrength={ditherStrength}
            setDitherStrength={setDitherStrength}
            pixelSize={pixelSize}
            setPixelSize={setPixelSize}
            paletteKey={paletteKey}
            setPaletteKey={setPaletteKey}
            bgChoice={bgChoice}
            setBgChoice={setBgChoiceWithHistory}
            sizeKey={sizeKey}
            stickerOverlayUrl={stickerOverlayUrl}
            punchMode={punchMode}
            setPunchMode={setPunchMode}
            punchShape={punchShape}
            setPunchShape={setPunchShape}
            onHolePunch={handleHolePunch}
            onAddAsset={addAssetLayer}
            onBeforeInteraction={pushHistory}
          />
        )}

        {stage === "error" && (
          <div className="mx-auto max-w-md text-center">
            <p className="font-mono text-xs uppercase tracking-widest text-accent">
              /// error
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold">
              Something broke.
            </h2>
            <p className="mt-2 text-ink/70">{errorMsg}</p>
            <button
              onClick={reset}
              className="pixel-border mt-6 rounded-full bg-ink px-6 py-3 font-mono text-xs uppercase tracking-widest text-paper"
            >
              Try again
            </button>
          </div>
        )}
      </main>

    </div>
  );
}

function PickStage({
  onFile,
  onPickDemo,
}: {
  onFile: (f: File) => void;
  onPickDemo: (src: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <div className="mx-auto w-full max-w-3xl">
      <p className="font-mono text-xs uppercase tracking-widest text-ink/60">
        /// step 1 · pick a photo
      </p>
      <h1 className="mt-2 font-display text-5xl font-bold sm:text-6xl">
        Drop a photo in.
      </h1>
      <p className="mt-4 max-w-lg text-ink/70">
        Anything works — pets, people, plants, that lamp you love. We&rsquo;ll
        cut out the main subject and turn it into a sticker.
      </p>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) onFile(f);
        }}
        className={`pixel-border mt-8 flex flex-col items-center justify-center gap-4 rounded-3xl bg-paper p-10 text-center transition-colors ${
          dragging ? "bg-accent/20" : ""
        }`}
      >
        <div className="font-display text-2xl font-bold">
          Drag &amp; drop, or…
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          <button
            onClick={() => inputRef.current?.click()}
            className="pixel-border rounded-full bg-ink px-6 py-3 font-mono text-xs uppercase tracking-widest text-paper"
          >
            Choose file
          </button>
          <button
            onClick={() => cameraRef.current?.click()}
            className="pixel-border rounded-full bg-accent px-6 py-3 font-mono text-xs uppercase tracking-widest text-ink"
          >
            📷 Take photo
          </button>
        </div>
        <p className="mt-2 font-mono text-xs uppercase tracking-widest text-ink/50">
          Nothing gets uploaded. Everything runs in your browser.
        </p>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFile(f);
          }}
        />
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFile(f);
          }}
        />
      </div>

      <div className="mt-12">
        <p className="font-mono text-xs uppercase tracking-widest text-ink/60">
          /// or try one of ours
        </p>
        <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-5">
          {DEMO_INPUTS.map((d) => (
            <button
              key={d.src}
              onClick={() => onPickDemo(d.src)}
              className="pixel-border overflow-hidden rounded-xl bg-paper transition-transform hover:-translate-y-0.5"
              title={d.label}
            >
              <Image
                src={d.src}
                alt={d.label}
                width={200}
                height={200}
                className="aspect-square h-auto w-full object-contain"
              />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Layered preview: background fills the frame, every layer's sticker floats
 * on top and is independently press-and-drag repositionable. Click a sticker
 * to select it. The selected sticker highlights with a dashed accent ring.
 *
 * Sizing math intentionally mirrors `composeLayersOnBackground`'s
 * `fill = 0.78`: each layer's box is a square sized to 78% of the shorter
 * frame dimension, scaled by the layer's own `scale`. The sticker <img> uses
 * object-contain so its aspect is preserved within that box.
 */
function PreviewCanvas({
  layers,
  selectedLayerId,
  onSelectLayer,
  onUpdateLayer,
  bgChoice,
  sizeKey,
  punchMode,
  punchShape,
  onPunchAt,
  onBeforeInteraction,
}: {
  layers: PageLayer[];
  selectedLayerId: string | null;
  onSelectLayer: (id: string | null) => void;
  onUpdateLayer: (id: string, patch: Partial<PageLayer>) => void;
  bgChoice: BackgroundChoice;
  sizeKey: SizePresetKey;
  punchMode: boolean;
  punchShape: HoleShape;
  onPunchAt: (target: { xPct: number; yPct: number }) => void;
  onBeforeInteraction: () => void;
}) {
  // Where the punch cursor is currently hovering, in frame pixels.
  const [punchCursor, setPunchCursor] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    layerId: string;
    pointerId: number;
    grabDxPct: number;
    grabDyPct: number;
  } | null>(null);
  const resizeRef = useRef<{
    layerId: string;
    pointerId: number;
    initialDist: number;
    initialScale: number;
  } | null>(null);
  const rotateRef = useRef<{
    layerId: string;
    pointerId: number;
    initialAngleDeg: number;
    initialRotationDeg: number;
  } | null>(null);

  // Layer center in browser (page) coordinates. Used for both resize
  // (distance-from-center) and rotate (angle-from-center) math.
  const layerCenter = (layer: PageLayer): { cx: number; cy: number } | null => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      cx: rect.left + layer.placement.xPct * rect.width,
      cy: rect.top + layer.placement.yPct * rect.height,
    };
  };

  const startResize = (
    e: React.PointerEvent<HTMLElement>,
    layer: PageLayer
  ) => {
    e.stopPropagation();
    onBeforeInteraction();
    const c = layerCenter(layer);
    if (!c) return;
    const dx = e.clientX - c.cx;
    const dy = e.clientY - c.cy;
    resizeRef.current = {
      layerId: layer.id,
      pointerId: e.pointerId,
      initialDist: Math.hypot(dx, dy) || 1,
      initialScale: layer.scale,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const moveResize = (e: React.PointerEvent<HTMLElement>) => {
    const r = resizeRef.current;
    if (!r || r.pointerId !== e.pointerId) return;
    const layer = layers.find((l) => l.id === r.layerId);
    if (!layer) return;
    const c = layerCenter(layer);
    if (!c) return;
    const dx = e.clientX - c.cx;
    const dy = e.clientY - c.cy;
    const dist = Math.hypot(dx, dy);
    const scale = Math.max(
      0.05,
      Math.min(4, (r.initialScale * dist) / r.initialDist)
    );
    onUpdateLayer(r.layerId, { scale });
  };
  const endResize = (e: React.PointerEvent<HTMLElement>) => {
    if (resizeRef.current?.pointerId === e.pointerId) resizeRef.current = null;
  };

  const startRotate = (
    e: React.PointerEvent<HTMLElement>,
    layer: PageLayer
  ) => {
    e.stopPropagation();
    onBeforeInteraction();
    const c = layerCenter(layer);
    if (!c) return;
    const dx = e.clientX - c.cx;
    const dy = e.clientY - c.cy;
    rotateRef.current = {
      layerId: layer.id,
      pointerId: e.pointerId,
      initialAngleDeg: (Math.atan2(dy, dx) * 180) / Math.PI,
      initialRotationDeg: layer.rotation ?? 0,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const moveRotate = (e: React.PointerEvent<HTMLElement>) => {
    const r = rotateRef.current;
    if (!r || r.pointerId !== e.pointerId) return;
    const layer = layers.find((l) => l.id === r.layerId);
    if (!layer) return;
    const c = layerCenter(layer);
    if (!c) return;
    const dx = e.clientX - c.cx;
    const dy = e.clientY - c.cy;
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    const rotation = r.initialRotationDeg + (angle - r.initialAngleDeg);
    onUpdateLayer(r.layerId, { rotation });
  };
  const endRotate = (e: React.PointerEvent<HTMLElement>) => {
    if (rotateRef.current?.pointerId === e.pointerId) rotateRef.current = null;
  };

  const aspect = useMemo(() => {
    if (sizeKey !== "original") {
      const p = SIZE_PRESETS[sizeKey];
      return p.width / p.height;
    }
    // "Original" uses the first (main) layer's aspect.
    const first = layers[0]?.dims;
    return first ? first.w / first.h : 1;
  }, [sizeKey, layers]);

  const startDrag = (
    e: React.PointerEvent<HTMLElement>,
    layer: PageLayer
  ) => {
    const frame = frameRef.current;
    if (!frame) return;
    onBeforeInteraction();
    onSelectLayer(layer.id);
    const rect = frame.getBoundingClientRect();
    const xPct = (e.clientX - rect.left) / rect.width;
    const yPct = (e.clientY - rect.top) / rect.height;
    dragRef.current = {
      layerId: layer.id,
      pointerId: e.pointerId,
      grabDxPct: xPct - layer.placement.xPct,
      grabDyPct: yPct - layer.placement.yPct,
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
    onUpdateLayer(drag.layerId, {
      placement: {
        xPct: Math.max(0, Math.min(1, xPct)),
        yPct: Math.max(0, Math.min(1, yPct)),
      },
    });
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
    }
  };

  const renderBackground = () => {
    if (bgChoice.kind === "none") {
      return (
        <div className="absolute inset-0 bg-[repeating-conic-gradient(#eee_0deg_25%,#f7f7f7_0deg_50%)] bg-[length:24px_24px]" />
      );
    }
    if (bgChoice.kind === "color") {
      return (
        <div
          className="absolute inset-0"
          style={{ backgroundColor: bgChoice.color }}
        />
      );
    }
    // preset or custom image
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={bgChoice.src}
        alt=""
        draggable={false}
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />
    );
  };

  // Punch-mode pointer handlers. These live on the overlay div, not the
  // frame, so we don't have to gate the frame's own onPointerDown.
  const punchOverlayMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const frame = frameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    setPunchCursor({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };
  const punchOverlayLeave = () => setPunchCursor(null);
  const punchOverlayClick = (e: React.PointerEvent<HTMLDivElement>) => {
    const frame = frameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    onPunchAt({
      xPct: (e.clientX - rect.left) / rect.width,
      yPct: (e.clientY - rect.top) / rect.height,
    });
  };

  return (
    <div
      ref={frameRef}
      onPointerDown={(e) => {
        // Clicking the empty frame deselects.
        if (e.target === e.currentTarget) onSelectLayer(null);
      }}
      className="pixel-border relative w-full max-w-full overflow-hidden rounded-3xl bg-ink"
      style={{ aspectRatio: aspect, maxHeight: "60vh" }}
    >
      {renderBackground()}

      {layers.map((layer) => {
        if (!layer.stickerUrl) return null;
        const selected = layer.id === selectedLayerId;
        // Uniform square box hugging the shorter frame dim, scaled per-layer.
        // The sticker <img> fits inside via object-contain, preserving its
        // own aspect. Handles are absolutely positioned inside this wrapper
        // so they rotate with the sticker.
        const boxStyle: React.CSSProperties =
          aspect >= 1
            ? {
                height: `${78 * layer.scale}%`,
                aspectRatio: "1 / 1",
              }
            : {
                width: `${78 * layer.scale}%`,
                aspectRatio: "1 / 1",
              };

        return (
          <div
            key={layer.id}
            className="absolute"
            style={{
              ...boxStyle,
              left: `${layer.placement.xPct * 100}%`,
              top: `${layer.placement.yPct * 100}%`,
              transform: `translate(-50%, -50%) rotate(${layer.rotation ?? 0}deg)`,
              zIndex: selected ? 2 : 1,
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={layer.stickerUrl}
              alt=""
              draggable={false}
              onPointerDown={(e) => startDrag(e, layer)}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className={`absolute inset-0 h-full w-full cursor-grab touch-none select-none object-contain active:cursor-grabbing ${
                selected ? "outline-2 outline-dashed outline-accent" : ""
              }`}
              style={{
                imageRendering: "pixelated",
                outlineOffset: selected ? "4px" : undefined,
                filter: layer.shadow
                  ? "drop-shadow(0 10px 12px rgba(0,0,0,0.45))"
                  : "drop-shadow(0 6px 20px rgba(0,0,0,0.25))",
              }}
            />

            {selected && !punchMode && (
              <>
                {/* Corner resize handles */}
                {[
                  { left: "0%", top: "0%", cursor: "nwse-resize" },
                  { left: "100%", top: "0%", cursor: "nesw-resize" },
                  { left: "0%", top: "100%", cursor: "nesw-resize" },
                  { left: "100%", top: "100%", cursor: "nwse-resize" },
                ].map((pos, i) => (
                  <div
                    key={i}
                    onPointerDown={(e) => startResize(e, layer)}
                    onPointerMove={moveResize}
                    onPointerUp={endResize}
                    onPointerCancel={endResize}
                    className="absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 touch-none rounded-sm border-2 border-ink bg-accent"
                    style={{
                      left: pos.left,
                      top: pos.top,
                      cursor: pos.cursor,
                    }}
                  />
                ))}

                {/* Rotate handle above top-center */}
                <div
                  onPointerDown={(e) => startRotate(e, layer)}
                  onPointerMove={moveRotate}
                  onPointerUp={endRotate}
                  onPointerCancel={endRotate}
                  className="absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 touch-none rounded-full border-2 border-ink bg-accent"
                  style={{
                    left: "50%",
                    top: "-22px",
                    cursor: "grab",
                  }}
                />
                {/* Stem connecting rotate handle to the box */}
                <div
                  className="absolute w-0.5 -translate-x-1/2 bg-ink"
                  style={{
                    left: "50%",
                    top: "-14px",
                    height: "10px",
                    pointerEvents: "none",
                  }}
                />
              </>
            )}
          </div>
        );
      })}

      {/* Punch-mode overlay — intercepts pointer events, hides the native
          cursor, draws the holepuncher tool + target star at the pointer. */}
      {punchMode && (
        <div
          className="absolute inset-0 z-30"
          style={{ cursor: "none" }}
          onPointerMove={punchOverlayMove}
          onPointerLeave={punchOverlayLeave}
          onPointerDown={punchOverlayClick}
        >
          {punchCursor && (
            <>
              {/* Target shape at exact click position — outline only, no fill,
                  so the user sees the subject underneath. Doubled stroke
                  (white halo + black dashed line) stays visible on both
                  light and dark subjects. Sized to match the actual punch. */}
              {(() => {
                const size = 28; // px — roughly the visible hole diameter
                const half = size / 2;
                const starPath =
                  "M50 4 L61 38 L96 38 L68 60 L79 96 L50 74 L21 96 L32 60 L4 38 L39 38 Z";
                return (
                  <svg
                    className="pointer-events-none absolute"
                    width={size}
                    height={size}
                    viewBox="0 0 100 100"
                    style={{
                      left: punchCursor.x - half,
                      top: punchCursor.y - half,
                    }}
                  >
                    {punchShape === "star" ? (
                      <>
                        <path
                          d={starPath}
                          fill="none"
                          stroke="#ffffff"
                          strokeWidth="7"
                          strokeLinejoin="round"
                        />
                        <path
                          d={starPath}
                          fill="none"
                          stroke="#111111"
                          strokeWidth="2.5"
                          strokeDasharray="5,3"
                          strokeLinejoin="round"
                        />
                      </>
                    ) : (
                      <>
                        <circle
                          cx="50"
                          cy="50"
                          r="46"
                          fill="none"
                          stroke="#ffffff"
                          strokeWidth="7"
                        />
                        <circle
                          cx="50"
                          cy="50"
                          r="46"
                          fill="none"
                          stroke="#111111"
                          strokeWidth="2.5"
                          strokeDasharray="5,3"
                        />
                      </>
                    )}
                    {/* Center crosshair marks the exact punch pixel */}
                    <circle cx="50" cy={punchShape === "star" ? 55 : 50} r="4" fill="#ff3355" />
                    <circle
                      cx="50"
                      cy={punchShape === "star" ? 55 : 50}
                      r="4"
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth="1"
                    />
                  </svg>
                );
              })()}
              {/* Holepuncher tool floats above the target, angled toward it */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/ui/holepuncher.png"
                alt=""
                className="pointer-events-none absolute drop-shadow-[0_6px_12px_rgba(0,0,0,0.5)]"
                style={{
                  left: punchCursor.x - 30,
                  top: punchCursor.y - 90,
                  width: 90,
                  height: "auto",
                  transform: "rotate(-15deg)",
                }}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}

type TabKey = "layers" | "background" | "effects" | "stickers" | "punch";

function ResultStage({
  layers,
  selectedLayerId,
  onSelectLayer,
  onUpdateLayer,
  onRemoveLayer,
  onAddLayer,
  addingLayer,
  outlineThickness,
  setOutlineThickness,
  ditherAlgo,
  setDitherAlgo,
  ditherStrength,
  setDitherStrength,
  pixelSize,
  setPixelSize,
  paletteKey,
  setPaletteKey,
  bgChoice,
  setBgChoice,
  sizeKey,
  stickerOverlayUrl,
  punchMode,
  setPunchMode,
  punchShape,
  setPunchShape,
  onHolePunch,
  onAddAsset,
  onBeforeInteraction,
}: {
  layers: PageLayer[];
  selectedLayerId: string | null;
  onSelectLayer: (id: string | null) => void;
  onUpdateLayer: (id: string, patch: Partial<PageLayer>) => void;
  onRemoveLayer: (id: string) => void;
  onAddLayer: (blob: Blob) => Promise<void>;
  addingLayer: boolean;
  outlineThickness: number;
  setOutlineThickness: (n: number) => void;
  ditherAlgo: DitherAlgoKey;
  setDitherAlgo: (k: DitherAlgoKey) => void;
  ditherStrength: number;
  setDitherStrength: (n: number) => void;
  pixelSize: number;
  setPixelSize: (n: number) => void;
  paletteKey: PaletteKey;
  setPaletteKey: (k: PaletteKey) => void;
  bgChoice: BackgroundChoice;
  setBgChoice: (b: BackgroundChoice) => void;
  sizeKey: SizePresetKey;
  stickerOverlayUrl: string | null;
  punchMode: boolean;
  setPunchMode: (v: boolean) => void;
  punchShape: HoleShape;
  setPunchShape: (s: HoleShape) => void;
  onHolePunch: (target?: { xPct: number; yPct: number }) => void;
  onAddAsset: (src: string) => void;
  onBeforeInteraction: () => void;
}) {
  const [activeTab, setActiveTab] = useState<TabKey>("layers");

  const TABS: { key: TabKey; label: string }[] = [
    { key: "layers", label: "Layers" },
    { key: "background", label: "Bg" },
    { key: "effects", label: "Effects" },
    { key: "stickers", label: "Stickers" },
    { key: "punch", label: "Punch" },
  ];

  return (
    <div className="flex flex-col items-center gap-6">
      <PreviewCanvas
        layers={layers}
        selectedLayerId={selectedLayerId}
        onSelectLayer={onSelectLayer}
        onUpdateLayer={onUpdateLayer}
        bgChoice={bgChoice}
        sizeKey={sizeKey}
        punchMode={punchMode}
        punchShape={punchShape}
        onPunchAt={(t) => onHolePunch(t)}
        onBeforeInteraction={onBeforeInteraction}
      />

      {/* Bottom drawer — always visible, folder-tab affordance */}
      <div className="w-full">
        {/* Folder tabs */}
        <div className="relative z-10 flex flex-wrap gap-1 px-4">
          {TABS.map((t) => {
            const active = t.key === activeTab;
            return (
              <button
                key={t.key}
                onClick={() => setActiveTab(t.key)}
                className={`rounded-t-xl border-2 border-b-0 border-ink px-5 py-2.5 font-mono text-sm uppercase tracking-widest transition-all ${
                  active
                    ? "z-20 bg-paper text-ink shadow-[4px_-4px_0_0_var(--ink)]"
                    : "translate-y-1 bg-bg text-ink/60 hover:text-ink"
                }`}
                style={{
                  // Add 2px overlap under the active tab so it visually
                  // "connects" to the panel edge.
                  marginBottom: active ? "-2px" : undefined,
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Panel */}
        <div className="folder-grain pixel-border relative min-h-[280px] rounded-3xl rounded-tl-none p-6">
          {activeTab === "layers" && (
            <LayersTab
              layers={layers}
              selectedLayerId={selectedLayerId}
              onSelectLayer={onSelectLayer}
              onUpdateLayer={onUpdateLayer}
              onRemoveLayer={onRemoveLayer}
              onAddLayer={onAddLayer}
              addingLayer={addingLayer}
            />
          )}
          {activeTab === "background" && (
            <BackgroundTab
              value={bgChoice}
              onChange={setBgChoice}
              stickerPreviewUrl={stickerOverlayUrl}
            />
          )}
          {activeTab === "effects" && (
            <EffectsTab
              outlineThickness={outlineThickness}
              setOutlineThickness={setOutlineThickness}
              ditherAlgo={ditherAlgo}
              setDitherAlgo={setDitherAlgo}
              ditherStrength={ditherStrength}
              setDitherStrength={setDitherStrength}
              pixelSize={pixelSize}
              setPixelSize={setPixelSize}
              paletteKey={paletteKey}
              setPaletteKey={setPaletteKey}
            />
          )}
          {activeTab === "stickers" && (
            <StickersTab onPickSticker={onAddAsset} />
          )}
          {activeTab === "punch" && (
            <PunchTab
              punchMode={punchMode}
              setPunchMode={setPunchMode}
              punchShape={punchShape}
              setPunchShape={setPunchShape}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function ControlSlider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  unit,
  format,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (n: number) => void;
  unit?: string;
  format?: (v: number) => string;
}) {
  return (
    <div className="mt-6">
      <div className="mb-2 flex items-center justify-between font-mono text-xs uppercase tracking-widest">
        <span>{label}</span>
        <span className="text-ink/60">
          {format ? format(value) : `${value}${unit ?? ""}`}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-accent"
      />
    </div>
  );
}

// -----------------------------------------------------------------------------
// Export dropdown (top-right of nav)
// -----------------------------------------------------------------------------

function ExportMenu({
  sizeKey,
  setSizeKey,
  onDownload,
  onShare,
}: {
  sizeKey: SizePresetKey;
  setSizeKey: (k: SizePresetKey) => void;
  onDownload: () => void;
  onShare: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const sizePresets = Object.entries(SIZE_PRESETS) as [
    SizePresetKey,
    (typeof SIZE_PRESETS)[SizePresetKey]
  ][];

  return (
    <div ref={rootRef} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="pixel-border rounded-full bg-accent px-5 py-2.5 font-mono text-sm uppercase tracking-widest text-ink transition-transform hover:-translate-y-0.5"
      >
        ↓ Export ▾
      </button>
      {open && (
        <div className="pixel-border absolute right-0 top-full z-40 mt-2 w-64 rounded-2xl bg-paper p-4 folder-grain">
          <p className="mb-2 font-mono text-[10px] uppercase tracking-widest text-ink/50">
            /// size
          </p>
          <div className="flex flex-col gap-1">
            {sizePresets.map(([key, preset]) => {
              const active = key === sizeKey;
              return (
                <button
                  key={key}
                  onClick={() => setSizeKey(key)}
                  className={`flex items-center justify-between rounded-md border-2 border-transparent px-3 py-1.5 font-mono text-xs uppercase tracking-widest transition-colors ${
                    active
                      ? "border-ink bg-accent text-ink"
                      : "hover:bg-bg"
                  }`}
                >
                  <span>{preset.label}</span>
                  {active && <span>✓</span>}
                </button>
              );
            })}
          </div>
          <div className="mt-4 flex flex-col gap-2 border-t-2 border-ink/10 pt-3">
            <button
              onClick={() => {
                onDownload();
                setOpen(false);
              }}
              className="pixel-border rounded-full bg-ink px-4 py-2 font-mono text-sm uppercase tracking-widest text-paper"
            >
              ↓ Download PNG
            </button>
            <button
              onClick={() => {
                onShare();
                setOpen(false);
              }}
              className="pixel-border rounded-full bg-paper px-4 py-2 font-mono text-sm uppercase tracking-widest"
            >
              ↗ Share
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Tab: Layers
// -----------------------------------------------------------------------------

function LayersTab({
  layers,
  selectedLayerId,
  onSelectLayer,
  onUpdateLayer,
  onRemoveLayer,
  onAddLayer,
  addingLayer,
}: {
  layers: PageLayer[];
  selectedLayerId: string | null;
  onSelectLayer: (id: string | null) => void;
  onUpdateLayer: (id: string, patch: Partial<PageLayer>) => void;
  onRemoveLayer: (id: string) => void;
  onAddLayer: (blob: Blob) => Promise<void>;
  addingLayer: boolean;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const selected = layers.find((l) => l.id === selectedLayerId) ?? null;

  return (
    <div className="flex flex-col gap-6 lg:flex-row">
      <div className="flex-1">
        <div className="mb-3 flex items-center gap-2">
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={addingLayer}
            className="pixel-border rounded-full bg-accent px-5 py-2 font-mono text-sm uppercase tracking-widest text-ink transition-transform hover:-translate-y-0.5 disabled:opacity-60"
          >
            {addingLayer ? "Adding…" : "＋ Add photo"}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onAddLayer(f);
              e.target.value = "";
            }}
          />
          <span className="font-mono text-xs uppercase tracking-widest text-ink/50">
            {layers.length} sticker{layers.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
          {layers.map((l, i) => {
            const active = l.id === selectedLayerId;
            return (
              <button
                key={l.id}
                onClick={() => onSelectLayer(l.id)}
                className={`pixel-border relative aspect-square overflow-hidden rounded-lg bg-bg transition-transform hover:-translate-y-0.5 ${
                  active ? "ring-4 ring-accent" : ""
                }`}
                title={`Layer ${i + 1} · ${l.kind}`}
              >
                {l.stickerUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={l.stickerUrl}
                    alt=""
                    className="h-full w-full object-contain p-1"
                  />
                )}
                <span className="absolute bottom-0 left-0 rounded-tr-sm bg-ink/70 px-1 py-0 font-mono text-[9px] uppercase tracking-widest text-paper">
                  {i + 1}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {selected && (
        <div className="w-full lg:w-64 lg:border-l-2 lg:border-ink/10 lg:pl-6">
          <p className="font-mono text-[10px] uppercase tracking-widest text-ink/50">
            /// selected sticker
          </p>
          <h3 className="mb-2 font-display text-lg font-bold">
            Layer {layers.findIndex((l) => l.id === selected.id) + 1}
          </h3>
          <ControlSlider
            label="Size"
            value={selected.scale}
            min={0.2}
            max={2}
            step={0.05}
            onChange={(v) => onUpdateLayer(selected.id, { scale: v })}
            format={(v) => `${Math.round(v * 100)}%`}
          />
          <div className="mt-4 flex flex-col gap-2">
            <button
              onClick={() =>
                onUpdateLayer(selected.id, {
                  placement: { xPct: 0.5, yPct: 0.5 },
                })
              }
              className="pixel-border rounded-full bg-bg px-4 py-2 font-mono text-xs uppercase tracking-widest"
            >
              ↺ Reset position
            </button>
            <button
              onClick={() => onRemoveLayer(selected.id)}
              className="pixel-border rounded-full bg-paper px-4 py-2 font-mono text-xs uppercase tracking-widest"
            >
              × Delete
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Tab: Background
// -----------------------------------------------------------------------------

function BackgroundTab({
  value,
  onChange,
  stickerPreviewUrl,
}: {
  value: BackgroundChoice;
  onChange: (v: BackgroundChoice) => void;
  stickerPreviewUrl: string | null;
}) {
  type SubTab = "presets" | "colors" | "upload";
  const [sub, setSub] = useState<SubTab>("presets");
  const [cameraOpen, setCameraOpen] = useState(false);
  const uploadRef = useRef<HTMLInputElement | null>(null);
  const [customUrl, setCustomUrl] = useState<string | null>(
    value.kind === "custom" ? value.src : null
  );

  const handleUpload = (file: File) => {
    if (customUrl?.startsWith("blob:")) URL.revokeObjectURL(customUrl);
    const url = URL.createObjectURL(file);
    setCustomUrl(url);
    onChange({ kind: "custom", src: url });
  };
  const handleCameraCapture = (url: string, placement: StickerPlacement) => {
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

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(
          [
            ["presets", "Presets"],
            ["colors", "Colors"],
            ["upload", "Upload"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setSub(k)}
            className={`rounded-full border-2 border-ink px-4 py-1.5 font-mono text-xs uppercase tracking-widest transition-transform hover:-translate-y-0.5 ${
              sub === k ? "bg-ink text-paper" : "bg-transparent text-ink"
            }`}
          >
            {label}
          </button>
        ))}
        <button
          onClick={() => onChange({ kind: "none" })}
          className={`ml-auto rounded-full border-2 border-ink px-4 py-1.5 font-mono text-xs uppercase tracking-widest transition-transform hover:-translate-y-0.5 ${
            value.kind === "none" ? "bg-accent text-ink" : "bg-transparent text-ink"
          }`}
        >
          None (transparent)
        </button>
      </div>

      {sub === "presets" && (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          <button
            onClick={() => setCameraOpen(true)}
            className="pixel-border flex aspect-[3/4] flex-col items-center justify-center gap-2 rounded-xl bg-ink text-paper transition-transform hover:-translate-y-0.5"
            title="Take a photo of your background"
          >
            <span className="text-4xl leading-none">+</span>
            <span className="px-2 text-center font-mono text-[10px] uppercase tracking-widest">
              Take photo
            </span>
          </button>
          {PRESET_BACKGROUNDS.map((bg) => {
            const active = value.kind === "preset" && value.src === bg.src;
            return (
              <button
                key={bg.src}
                onClick={() => onChange({ kind: "preset", src: bg.src })}
                className={`pixel-border relative aspect-[3/4] overflow-hidden rounded-xl transition-transform hover:-translate-y-0.5 ${
                  active ? "ring-4 ring-accent" : ""
                }`}
                title={bg.label}
              >
                <Image
                  src={bg.thumb}
                  alt={bg.label}
                  fill
                  sizes="(min-width: 640px) 16vw, 33vw"
                  className="object-cover"
                />
              </button>
            );
          })}
        </div>
      )}

      {sub === "colors" && (
        <ColorsSection value={value} onChange={onChange} />
      )}

      {sub === "upload" && (
        <div className="flex flex-col items-center gap-4 py-6">
          <button
            onClick={() => uploadRef.current?.click()}
            className="pixel-border rounded-full bg-ink px-6 py-3 font-mono text-sm uppercase tracking-widest text-paper"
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
              <img src={customUrl} alt="" className="h-auto w-full" />
            </div>
          )}
          <p className="max-w-sm text-center font-mono text-xs uppercase tracking-widest text-ink/50">
            Stays in your browser. Nothing uploaded.
          </p>
        </div>
      )}
    </>
  );
}

function ColorsSection({
  value,
  onChange,
}: {
  value: BackgroundChoice;
  onChange: (v: BackgroundChoice) => void;
}) {
  const currentColor =
    value.kind === "color" ? value.color : PRESET_COLORS[0];
  const [hexDraft, setHexDraft] = useState(currentColor);

  useEffect(() => {
    if (value.kind === "color") setHexDraft(value.color);
  }, [value]);

  const commitHex = (raw: string) => {
    const s = raw.trim();
    const withHash = s.startsWith("#") ? s : `#${s}`;
    if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(withHash)) {
      onChange({ kind: "color", color: withHash.toLowerCase() });
    }
  };

  return (
    <div className="flex flex-col gap-6 sm:flex-row">
      <div className="flex-1">
        <p className="mb-2 font-mono text-[10px] uppercase tracking-widest text-ink/50">
          Quick picks
        </p>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-4">
          {PRESET_COLORS.map((color) => {
            const active = value.kind === "color" && value.color === color;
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
              if (e.key === "Enter")
                commitHex((e.target as HTMLInputElement).value);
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

// -----------------------------------------------------------------------------
// Tab: Effects
// -----------------------------------------------------------------------------

function EffectsTab({
  outlineThickness,
  setOutlineThickness,
  ditherAlgo,
  setDitherAlgo,
  ditherStrength,
  setDitherStrength,
  pixelSize,
  setPixelSize,
  paletteKey,
  setPaletteKey,
}: {
  outlineThickness: number;
  setOutlineThickness: (n: number) => void;
  ditherAlgo: DitherAlgoKey;
  setDitherAlgo: (k: DitherAlgoKey) => void;
  ditherStrength: number;
  setDitherStrength: (n: number) => void;
  pixelSize: number;
  setPixelSize: (n: number) => void;
  paletteKey: PaletteKey;
  setPaletteKey: (k: PaletteKey) => void;
}) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div>
        <ControlSlider
          label="Outline thickness"
          value={outlineThickness}
          min={0}
          max={60}
          step={1}
          onChange={setOutlineThickness}
          unit="px"
        />
        <div className="mt-6">
          <div className="mb-2 flex items-center justify-between font-mono text-xs uppercase tracking-widest">
            <span>Dither algo</span>
            <span className="text-ink/60">{ditherAlgo}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DITHER_ALGOS.map((a) => {
              const active = a.key === ditherAlgo;
              return (
                <button
                  key={a.key}
                  onClick={() => setDitherAlgo(a.key)}
                  className={`pixel-border rounded-full px-3 py-1 font-mono text-[10px] uppercase tracking-widest transition-transform hover:-translate-y-0.5 ${
                    active ? "bg-accent text-ink" : "bg-bg"
                  }`}
                >
                  {a.label}
                </button>
              );
            })}
          </div>
        </div>
        <ControlSlider
          label="Dither strength"
          value={ditherStrength}
          min={0}
          max={100}
          step={1}
          onChange={setDitherStrength}
          format={(v) => `${v}%`}
        />
        <ControlSlider
          label="Pixel size"
          value={pixelSize}
          min={1}
          max={8}
          step={1}
          onChange={setPixelSize}
          unit="x"
        />
      </div>
      <div>
        <div className="mb-2 flex items-center justify-between font-mono text-xs uppercase tracking-widest">
          <span>Palette</span>
          <span className="text-ink/60">{PALETTES_BY_KEY[paletteKey].label}</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {PALETTES.map((p) => {
            const active = p.key === paletteKey;
            return (
              <button
                key={p.key}
                onClick={() => setPaletteKey(p.key)}
                className={`pixel-border flex items-center gap-2 rounded-md p-1.5 transition-transform hover:-translate-y-0.5 ${
                  active ? "bg-accent" : "bg-bg"
                }`}
              >
                <span className="flex overflow-hidden rounded-sm">
                  {p.swatch.map((c, i) => (
                    <span
                      key={i}
                      className="h-4 w-2"
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </span>
                <span className="truncate font-mono text-[10px] uppercase tracking-widest">
                  {p.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Tab: Stickers
// -----------------------------------------------------------------------------

function StickersTab({
  onPickSticker,
}: {
  onPickSticker: (src: string) => void;
}) {
  return (
    <div>
      <p className="mb-3 font-mono text-xs uppercase tracking-widest text-ink/60">
        Tap to stamp · drag on the canvas to place
      </p>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
        {PRESET_STICKERS.map((s) => (
          <button
            key={s.key}
            onClick={() => onPickSticker(s.src)}
            className="pixel-border relative flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-bg p-2 transition-transform hover:-translate-y-0.5"
            title={s.label}
          >
            <Image
              src={s.src}
              alt={s.label}
              width={200}
              height={200}
              className="max-h-full max-w-full object-contain"
            />
          </button>
        ))}
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Tab: Hole punch
// -----------------------------------------------------------------------------

function PunchTab({
  punchMode,
  setPunchMode,
  punchShape,
  setPunchShape,
}: {
  punchMode: boolean;
  setPunchMode: (v: boolean) => void;
  punchShape: HoleShape;
  setPunchShape: (s: HoleShape) => void;
}) {
  // Escape exits punch mode from anywhere on the page.
  useEffect(() => {
    if (!punchMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPunchMode(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [punchMode, setPunchMode]);

  return (
    <div className="flex flex-col items-center gap-4 py-6 text-center">
      <p className="font-mono text-xs uppercase tracking-widest text-ink/60">
        /// hole puncher
      </p>
      <h3 className="font-display text-3xl font-bold">
        Punch shapes out of your sticker.
      </h3>
      <p className="max-w-md text-ink/70">
        Turn on punch mode, then click on the preview to place a hole exactly
        where you want it. Each hole drops a matching piece somewhere in the
        frame with a shadow — drag to reposition.
      </p>

      {/* Shape picker */}
      <div className="flex items-center gap-2">
        <span className="font-mono text-xs uppercase tracking-widest text-ink/60">
          Shape:
        </span>
        {(
          [
            { key: "star" as const, label: "★ Star" },
            { key: "circle" as const, label: "● Circle" },
          ]
        ).map((s) => (
          <button
            key={s.key}
            onClick={() => setPunchShape(s.key)}
            className={`pixel-border rounded-full px-4 py-1.5 font-mono text-xs uppercase tracking-widest transition-transform hover:-translate-y-0.5 ${
              punchShape === s.key ? "bg-accent text-ink" : "bg-bg"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>
      {punchMode ? (
        <div className="flex flex-col items-center gap-2">
          <div className="pixel-border rounded-full bg-accent px-6 py-2 font-mono text-sm uppercase tracking-widest text-ink">
            ● Punch mode ON — click the preview
          </div>
          <button
            onClick={() => setPunchMode(false)}
            className="pixel-border rounded-full bg-paper px-6 py-2 font-mono text-sm uppercase tracking-widest transition-transform hover:-translate-y-0.5"
          >
            Done (Esc)
          </button>
        </div>
      ) : (
        <button
          onClick={() => setPunchMode(true)}
          className="pixel-border rounded-full bg-accent px-8 py-3 font-mono text-lg uppercase tracking-widest text-ink transition-transform hover:-translate-y-0.5"
        >
          🕳️ Start punching
        </button>
      )}
    </div>
  );
}
