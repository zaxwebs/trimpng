# TrimPNG

Open [dist/TrimPNG.html](dist/TrimPNG.html) in a modern browser. It contains the whole app including the fonts, WebAssembly module and workers. No server or internet connection is needed. Only the theme choice uses local storage.

Drop or paste PNGs, adjust the trim settings and select a thumbnail to compare the result. The default pattern `ORIGINAL-NAME-trimmed` turns `image.png` into `image-trimmed.png`. Save individual PNGs or a ZIP. Output names are sanitized and collisions receive suffixes.

## Development

Use Node 24 and npm.

```sh
npm ci
npm run dev
npm run build
npm test
```

The production build generates a static website in `dist/` and a self-contained `dist/TrimPNG.html`. Playwright tests use installed Chrome and the production build, including a file URL test with networking disabled.

## Blood engine

[engine/lib.blood](engine/lib.blood) computes the foreground bounds for each strip of RGBA pixels. The compiled [src/trim.wasm](src/trim.wasm) is included so normal frontend builds need only Node. After editing Blood, run `npm run wasm`, then rebuild the site. The script runs Blood VM tests, check, lint and an optimized wasm32-unknown-unknown build. It searches `.tools/bin` and `.tools/sdk/bin` before the system PATH.

This workspace uses a project-local [Blood 0.0.23](https://github.com/anomalyco/blood/releases/tag/v0.0.23) toolchain with its standard library and [WASI SDK 29](https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-29) for clang and wasm-ld. The extracted toolchains are ignored by version control. The installed Blood skill lives at `.tools/share/blood/skill/SKILL.md`. To rebuild elsewhere, install these tools on PATH or unpack the release archives into the directories above.

## Behavior and limits

- Workers process up to four files concurrently. Each worker scans strips of at most 1,048,576 pixels. Unchanged files pass through as-is. ZIP packing stores the existing PNG data without a second compression pass.
- Auto samples corner colors and tests for a repeating two-tone gray checkerboard across both horizontal edges. This works best on uniform margins. Gradients, grain, shadows and foregrounds close to the background color may need tolerance adjustments. Use Transparent at 0% to keep every nonzero alpha pixel.
- Cropping only removes outer rows and columns. A baked-in background remains inside the crop. Padding is limited by the original canvas.
- Static PNGs only, up to 64 Mi pixels and 32,767 pixels on either axis, subject to browser memory and canvas limits. Crops use the browser's 8-bit canvas PNG encoder, so metadata, original color profiles, 16-bit channel precision and exact RGB values of semitransparent pixels may change. Keep your originals.
