export type Mode = 'Auto' | 'Transparent' | 'Solid color'
export type Settings = { mode: Mode; padding: number; tolerance: number }
export type Result = {
  width: number
  height: number
  originalWidth: number
  originalHeight: number
  cropX: number
  cropY: number
  blob: Blob
  background: string
}
export type ResponseData = Result | { error: string }

export function names(originals: string[], pattern: string) {
  const used = new Set<string>()
  const counts = new Map<string, number>()
  return originals.map((original) => {
    const stem = original.replace(/\.png$/i, '')
    const base =
      (pattern || 'ORIGINAL-NAME')
        .replace(/\.png$/i, '')
        .replaceAll('ORIGINAL-NAME', () => stem)
        .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
        .trim()
        .slice(0, 120)
        .replace(/[. ]+$/, '') || 'image'
    const key = base.toLowerCase()
    let next = counts.get(key) || 1
    let name = base
    while (used.has(name.toLowerCase())) name = base + '-' + ++next
    used.add(name.toLowerCase())
    counts.set(key, next)
    return name + '.png'
  })
}
