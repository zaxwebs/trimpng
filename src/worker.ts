import type { Mode, Settings, Result } from './trim'
import wasmURL from './trim.wasm?url&inline'

type Engine = {
  memory: WebAssembly.Memory
  blood_alloc(bytes: number, alignment: number): number
  blood_free(ptr: number, bytes: number): void
  __wasm_call_ctors(): void
  bounds(
    ptr: number,
    length: number,
    width: number,
    color: number,
    alt: number,
    tolerance: number,
    output: number,
    count: number,
  ): void
}

async function load() {
  const response = await fetch(wasmURL)
  if (!response.ok) throw Error('Could not load the trim engine.')
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer())
  const engine = instance.exports as unknown as Engine
  engine.__wasm_call_ctors()
  return engine
}

let engine: Promise<Engine> | undefined
const channel = (p: number, shift: number) => (p >>> shift) & 255
const distance = (a: number, b: number) =>
  Math.max(
    Math.abs((a & 255) - (b & 255)),
    Math.abs(channel(a, 8) - channel(b, 8)),
    Math.abs(channel(a, 16) - channel(b, 16)),
  )
const gray = (p: number) => distance(p, (p & 255) * 0x010101) <= 4

// Vote among the corners so artwork touching one corner doesn't set the background.
function identify(mode: Mode, tolerance: number, top: Uint32Array, bottom: Uint32Array) {
  const alpha = { color: 0, alt: 0, background: 'Transparent' }
  if (mode === 'Transparent') return alpha
  const corners = [top[0], top[top.length - 1], bottom[0], bottom[bottom.length - 1]]
  const opaque = corners.filter((p) => p >>> 24 > tolerance)
  if (!opaque.length || (mode === 'Auto' && opaque.length < 3)) return alpha
  const votes = (c: number) => opaque.filter((p) => distance(c, p) <= tolerance).length
  const color = opaque.sort((a, b) => votes(b) - votes(a))[0]

  // Look for a baked-in transparency grid. Require two neutral shades
  // alternating repeatedly along both edges, to avoid ordinary artwork.
  if (mode === 'Auto' && gray(color)) {
    const alt = top.find(
      (p) => p >>> 24 === 255 && gray(p) && distance(p, color) > Math.max(8, tolerance),
    )
    if (alt && distance(alt, color) < 110) {
      const alternating = (line: Uint32Array) => {
        let changes = 0,
          previous = -1
        for (const p of line) {
          const a = distance(p, color),
            b = distance(p, alt)
          if (Math.min(a, b) > Math.max(1, tolerance)) return false
          const current = a < b ? 0 : 1
          if (previous >= 0 && previous !== current) changes++
          previous = current
        }
        return changes >= 3
      }
      if (alternating(top) && alternating(bottom)) return { color, alt, background: 'Checkerboard' }
    }
  }
  if (mode === 'Auto' && votes(color) < 3) return alpha
  return { color, alt: 0, background: 'Solid color' }
}

async function inspect(file: File) {
  const header = new DataView(await file.slice(0, 4096).arrayBuffer())
  if (
    header.byteLength < 33 ||
    header.getUint32(0) !== 0x89504e47 ||
    header.getUint32(4) !== 0x0d0a1a0a
  )
    throw Error('Invalid PNG file.')
  const w = header.getUint32(16),
    h = header.getUint32(20)
  if (w * h > 64 * 1024 * 1024 || Math.max(w, h) > 32767)
    throw Error('PNG exceeds the 64 MP or 32,767 px limit.')
  // A valid APNG declares its animation control chunk before the first IDAT.
  for (let pos = 33; pos + 8 <= file.size;) {
    const view =
      pos + 8 <= header.byteLength
        ? header
        : new DataView(await file.slice(pos, pos + 8).arrayBuffer())
    const offset = view === header ? pos : 0
    const type = view.getUint32(offset + 4)
    if (type === 0x6163544c) throw Error('Animated PNGs are not supported.')
    if (type === 0x49444154) return
    pos += view.getUint32(offset) + 12
  }
  throw Error('Invalid PNG file.')
}

async function trim(file: File, settings: Settings): Promise<Result> {
  const [wasm] = await Promise.all([(engine ??= load()), inspect(file)])
  const bitmap = await createImageBitmap(file)
  const { width: w, height: h } = bitmap
  const rows = Math.min(h, Math.floor((1024 * 1024) / w))
  const canvas = new OffscreenCanvas(w, rows)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    bitmap.close()
    throw Error('Canvas unavailable.')
  }
  try {
    const tolerance = Math.round(settings.tolerance * 2.55)
    ctx.globalCompositeOperation = 'copy'
    const row = (y: number) => {
      ctx.drawImage(bitmap, 0, y, w, 1, 0, 0, w, 1)
      return new Uint32Array(ctx.getImageData(0, 0, w, 1).data.buffer)
    }
    const { color, alt, background } = identify(settings.mode, tolerance, row(0), row(h - 1))

    // Bounded scratch space per worker, even when importing large PNGs.
    const size = w * rows * 4 + 16
    const ptr = wasm.blood_alloc(size, 16) >>> 0
    if (!ptr) throw Error('Insufficient memory.')
    let left = w,
      right = 0,
      top = h,
      bottom = 0
    try {
      const pixels = new Uint8Array(wasm.memory.buffer, ptr, size - 16)
      const out = new Uint32Array(wasm.memory.buffer, ptr + size - 16, 4)
      for (let y = 0; y < h; y += rows) {
        const count = Math.min(rows, h - y)
        ctx.drawImage(bitmap, 0, y, w, count, 0, 0, w, count)
        pixels.set(ctx.getImageData(0, 0, w, count).data)
        wasm.bounds(ptr, w * count, w, color, alt, tolerance, out.byteOffset, 4)
        if (!out[2]) continue
        left = Math.min(left, out[0])
        top = Math.min(top, out[1] + y)
        right = Math.max(right, out[2])
        bottom = out[3] + y
      }
    } finally {
      wasm.blood_free(ptr, size)
    }
    const original = { originalWidth: w, originalHeight: h, cropX: 0, cropY: 0, background }
    if (!right)
      return { ...original, width: w, height: h, blob: file, background: 'Empty · unchanged' }
    left = Math.max(0, left - settings.padding)
    top = Math.max(0, top - settings.padding)
    const width = Math.min(w, right + settings.padding) - left
    const height = Math.min(h, bottom + settings.padding) - top
    if (width === w && height === h) return { ...original, width, height, blob: file }
    canvas.width = width
    canvas.height = height
    ctx.drawImage(bitmap, -left, -top)
    return {
      ...original,
      cropX: left,
      cropY: top,
      width,
      height,
      blob: await canvas.convertToBlob({ type: 'image/png' }),
    }
  } finally {
    bitmap.close()
    canvas.width = canvas.height = 1
  }
}

self.onmessage = async ({ data }: MessageEvent<{ file: File; settings: Settings }>) => {
  try {
    self.postMessage(await trim(data.file, data.settings))
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Could not process this PNG.' })
  }
}
