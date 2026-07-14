# StickerPack

**Turn any photo into a sticker.** Background removed, chunky white outline, 1-bit dither, all in your browser. No signup, no uploads, no server.

Built as a low-friction creative tool and marketing loop for the [DogSpotter](https://dogspotting.map) iOS app.

## What it does

- **Photo → Sticker**: upload/snap a photo, the subject is cut out (on-device ML background removal), wrapped in a chunky white sticker outline, and dithered with your choice of algorithm + palette
- **Layered canvas**: add multiple photos, decorative Y2K stickers, and hole-punched star/circle cutouts. Everything is draggable, resizable, and rotatable via handles
- **Backgrounds**: pick from presets, solid colors (with hex picker), upload your own, or capture one with your camera — with a live preview of your subject overlaid on the viewfinder so you can compose in real time
- **Hole puncher**: a stationery-style tool that punches stars or circles out of your subject; the removed piece falls as a shadowed layer you can drag anywhere
- **Export**: dropdown menu with size presets (IG post, story, landscape, avatar…) → PNG download or native share

## Stack

- **Next.js 15** (App Router) + TypeScript + Tailwind v4
- **[@imgly/background-removal](https://github.com/imgly/background-removal-js)** — WASM/ONNX Runtime Web, runs entirely on-device
- **[image-to-pixel](https://github.com/Tezumie/Image-to-Pixel)** by [@Tezumie](https://github.com/Tezumie) — vendored (MIT) for the dither algorithm and palette-quantization presets (Floyd-Steinberg, Atkinson, Ordered, Bayer 2×2/4×4, Clustered 4×4)
- **[react-colorful](https://github.com/omgovich/react-colorful)** — 2.8 KB HSV color picker for the custom background color
- Custom Canvas 2D passes for the sticker outline (Gaussian blur + threshold for smooth Euclidean dilation) and star/circle hole punching

## Run locally

```bash
npm install
npm run dev
# → http://localhost:3000
```

On first `/create`, the browser downloads the background-removal model (~30 MB). It's cached after that, so future stickers snap fast.

## Pipeline

Every layer runs through:

1. `blobToCanvas` → `downscaleIfNeeded` (max 1400 px) so slow phones don't stall
2. `removeBg` (via `@imgly/background-removal`) — reports progress into the loader
3. `addStickerOutline` — Gaussian blur on alpha channel + threshold, then tight-crop
4. `pixelateSticker` (via vendored image-to-pixel) — pixelates + dithers + palette-quantizes
5. `punchHole` — optional; erases a shape via `destination-out`
6. `composeLayersOnBackground` — final composite (only at export time; the preview uses layered DOM elements for interactive drag/resize/rotate)

## Contributing

Issues and PRs welcome. This is a personal project so response times may be slow.

## Licenses & attribution

- **This project:** MIT — see [`LICENSE`](./LICENSE)
- **Vendored `image-to-pixel`:** MIT, © Tezumie — see [`lib/vendor/LICENSE-image-to-pixel.txt`](./lib/vendor/LICENSE-image-to-pixel.txt)
- **Fonts:** Call Four (L + S) — used with permission per their bundle license; if forking, replace with your own licensed fonts
- **Y2K sticker assets in `/public/stickers/`:** third-party PNG/AVIF/WebP images used for demo purposes; replace with your own for redistribution
- **Demo dog photos:** shot for the DogSpotter beta; free for demo use in this repo

## Deploy your own

The easiest path is Vercel:

```bash
npx vercel --prod
```

Or push to GitHub and click **New Project** in the Vercel dashboard — it auto-detects Next.js, no config needed.
