# TrimPNG

TrimPNG is a web app for cropping empty space around PNG images. Add one image or a batch, preview the crops, and download the results with optional filename changes. Image processing happens in your browser, so your files stay on your device.

## Use TrimPNG

1. Open the TrimPNG website in a modern browser.
2. Drop PNGs onto the page, choose **Browse files**, or paste an image with Ctrl+V (Cmd+V on Mac).
3. Adjust **Trim settings** if needed. Select a thumbnail to compare the original and cropped images.
4. Download a single PNG or use **Download ZIP** for a batch.

For example, a 100 × 100 image with a 60 × 60 object in the middle can be cropped to 60 × 60. By default, `image.png` is saved as `image-trimmed.png`.

### Trim settings

| Setting | What it does |
| --- | --- |
| Auto detect | Looks for transparent edges, a consistent corner color, or a regular gray checkerboard. Start here for most images. |
| Transparent | Crops using opacity alone. Set tolerance to 0% to preserve every nontransparent pixel. |
| Solid color | Uses the most common corner color as the background. Useful when the edge is a uniform color. |
| Tolerance | Ignores faint pixels and small color differences. Raise it carefully if noise remains, and lower it if parts of the object disappear. |
| Padding | Keeps up to this many original pixels around the crop. It cannot add space beyond the original image. |

Cropping removes outer rows and columns only. Any background inside the crop remains. Images with no detected foreground keep their original size.

### Filenames and limits

- **Batch rename** is on by default. Use `ORIGINAL-NAME` in the filename pattern to include each file's original name, or turn the switch off to keep the original names. Invalid filename characters are replaced and duplicates get numeric suffixes.
- Only static PNGs are supported, up to 64 Mi pixels (about 67 million pixels) and 32,767 pixels per side. Browser memory and canvas limits may also apply.
- Gradients, shadows, grain, or objects close in color to the background can make detection less reliable. Check the preview before downloading.
- Cropped images are re-encoded by the browser's 8-bit canvas PNG encoder. Metadata, color profiles, 16-bit precision, and exact RGB values of semitransparent pixels may change. Keep your originals.

## Development

Use Node.js 24 and npm. From the project directory, install dependencies and start the development server.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Changes to the frontend reload in the browser.

To build the production site, run

```sh
npm run build
```

The build writes the site to `dist/`. This directory is generated and is not checked into Git. To preview the production build locally, run `npm run preview`.

### Deploy to Vercel

Import the repository into Vercel and select the **Vite** framework preset. Use these settings if they are not detected automatically.

| Setting | Value |
| --- | --- |
| Install command | `npm ci` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node.js version | 24.x |

Deploy from the project root containing `package.json`. No environment variables or backend service are required. See [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite) for platform setup.

### Tests

```sh
npm test
```

The test command builds the project first, then runs Playwright against the production build. The tests use the Chrome channel, so Google Chrome must be installed.

### Project layout

| Path | Purpose |
| --- | --- |
| `index.html`, `src/main.ts`, `src/style.css` | Page markup, controls, batch handling, and styling |
| `src/worker.ts` | Processes PNGs in browser workers and calls the WebAssembly engine |
| `src/trim.ts` | Shared types and output filename handling |
| `engine/lib.blood`, `src/trim.wasm` | Pixel-boundary scanner source and its compiled WebAssembly |
| `scripts/` | WebAssembly build and production packaging scripts |
| `tests/` | Playwright tests for cropping, downloads, and layout |

### Rebuild the WebAssembly engine

The compiled `src/trim.wasm` is included in the repository. You only need the Blood toolchain if you change the engine.

Install [Blood 0.0.23](https://github.com/anomalyco/blood/releases/tag/v0.0.23) with its standard library and [WASI SDK 29](https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-29). The build script looks for tools in `.tools/bin` and `.tools/sdk/bin` before the system PATH. These local tool directories are ignored by Git.

After editing the Blood source, run

```sh
npm run wasm
npm run build
```

The first command runs the Blood VM tests, checks and linting, then rebuilds `src/trim.wasm` with optimization. The second includes the updated engine in the frontend build.
