# Vendored: Image-to-Pixel

Source: https://github.com/Tezumie/Image-to-Pixel (MIT-licensed library)

We vendored `image-to-pixel.js` (the standalone library, not the app) so we can
call `pixelate()` from the client-side pipeline in `/create`. The only
modification is a single `export { pixelate };` appended at the end so it
loads as an ES module in Next.js/Turbopack.

License: see `LICENSE-image-to-pixel.txt` in this folder.
