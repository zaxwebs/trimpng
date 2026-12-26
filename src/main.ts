import {
  createElement,
  type IconNode,
  CircleHelp,
  Code,
  Crop,
  Images,
  Sun,
  Moon,
  Plus,
  SlidersHorizontal,
  RotateCcw,
  Scan,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Minus,
  Info,
  TextCursorInput,
  CornerDownRight,
  ShieldCheck,
  X,
  Download,
  LoaderCircle,
} from 'lucide'
import { names, type Mode, type ResponseData, type Result } from './trim'
import TrimWorker from './worker?worker&inline'
import { Zip, ZipPassThrough } from 'fflate'

const icons: Record<string, IconNode> = {
  CircleHelp,
  Code,
  Crop,
  Images,
  Sun,
  Plus,
  SlidersHorizontal,
  RotateCcw,
  Scan,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Minus,
  Info,
  TextCursorInput,
  CornerDownRight,
  ShieldCheck,
  X,
}
const icon = (node: IconNode) => createElement(node, { 'aria-hidden': 'true' })
document
  .querySelectorAll<HTMLElement>('[data-i]')
  .forEach((el) => el.replaceWith(icon(icons[el.dataset.i!])))
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const input = (id: string) => $<HTMLInputElement>(id)
const picker = input('picker'),
  pattern = input('pattern')
const mode = $<HTMLSelectElement>('mode'),
  padding = input('padding'),
  tolerance = input('tolerance')
const guide = $<HTMLDialogElement>('guide'),
  preview = $<HTMLDialogElement>('preview')
const save = $<HTMLButtonElement>('save')
const rename = $('rename')
const number = (field: HTMLInputElement) =>
  Math.min(Number(field.max), Math.max(Number(field.min), Math.floor(field.valueAsNumber || 0)))

function theme(light: boolean) {
  document.documentElement.classList.toggle('light', light)
  $('theme').replaceChildren(icon(light ? Moon : Sun))
  $('theme').ariaLabel = light ? 'Switch to dark theme' : 'Switch to light theme'
}
try {
  theme(localStorage.getItem('theme') === 'light')
} catch {
  theme(false)
}
$('theme').onclick = () => {
  const light = !document.documentElement.classList.contains('light')
  theme(light)
  try {
    localStorage.setItem('theme', light ? 'light' : 'dark')
  } catch {
    /* storage may be disabled */
  }
}
$('help').onclick = $('info').onclick = () => guide.showModal()
for (const dlg of [guide, preview])
  dlg.onclick = (e) => {
    if (e.target === dlg && !dlg.matches(':hover')) dlg.close()
  }
if (/Mac|iPhone|iPad/.test(navigator.platform)) document.querySelector('kbd')!.textContent = '⌘'

type Item = {
  file: File
  row: HTMLElement
  name: string
  result?: Result
  error?: string
  url?: string
}
let items: Item[] = []
let previewItem: Item | undefined
let previewOriginal: string | undefined
let previewObserver: ResizeObserver | undefined
let exporting = false
let revision = 0
let pending: Item[] = []
let timer: number | undefined
const idle: Worker[] = []
let working = 0
const concurrency = Math.min(4, Math.max(1, Math.floor((navigator.hardwareConcurrency || 4) / 2)))

function renameAll() {
  const enabled = rename.ariaChecked === 'true'
  const filenames = names(
    items.length ? items.map((i) => i.file.name) : ['image.png'],
    enabled ? pattern.value : '',
  )
  items.forEach((item, i) => {
    item.name = filenames[i]
    const label = item.row.querySelector('strong')!
    label.textContent = item.name
    label.title = item.file.name
  })
  $('example').textContent = enabled ? filenames[0] : 'Keep original filenames'
}
rename.onclick = () => {
  rename.ariaChecked = String(rename.ariaChecked !== 'true')
  renameAll()
}
pattern.oninput = () => {
  rename.ariaChecked = 'true'
  renameAll()
}

function update() {
  $('drop').hidden = !!items.length
  $('batch').hidden = !items.length
  const count = items.length
  const ready = items.filter((i) => i.result).length
  const done = items.every((i) => i.result || i.error)
  $('count').textContent = count + (count === 1 ? ' image' : ' images')
  save.disabled = !done || !ready || exporting
  const title = exporting
    ? 'Packing…'
    : !done
      ? 'Trimming ' + ready + '/' + count
      : !ready
        ? 'No valid PNGs'
        : ready > 1
          ? 'Download ZIP (' + ready + ')'
          : 'Download PNG'
  save.replaceChildren(icon(done && !exporting ? Download : LoaderCircle), title)
  if (preview.open) updatePreviewNav()
}

function release(item: Item) {
  if (item.url) URL.revokeObjectURL(item.url)
  item.url = item.result = item.error = undefined
}
function updatePreviewNav() {
  const ready = items.filter((item) => item.result && item.url)
  const index = ready.indexOf(previewItem!)
  preview.querySelector<HTMLElement>('.preview-nav')!.hidden = ready.length < 2
  const prev = $<HTMLButtonElement>('preview-prev')
  const next = $<HTMLButtonElement>('preview-next')
  const focused = document.activeElement
  prev.disabled = index <= 0
  next.disabled = index < 0 || index >= ready.length - 1
  if (preview.open && ready.length > 1) {
    if (focused === prev && prev.disabled) next.focus()
    if (focused === next && next.disabled) prev.focus()
  }
  $('preview-position').querySelector('.position-full')!.textContent =
    'Image ' + (index + 1) + ' of ' + ready.length
  $('preview-position').querySelector('.position-short')!.textContent = index + 1 + '/' + ready.length
}

function sizePreview() {
  if (!previewItem?.result) return
  const { originalWidth, originalHeight, width, height, cropX, cropY } = previewItem.result
  const stages = [...preview.querySelectorAll<HTMLElement>('.preview-stage')]
  const frames = [...preview.querySelectorAll<HTMLElement>('.preview-image')]
  const crop = preview.querySelector<HTMLElement>('.crop-box')!
  const scale = Math.max(
    0,
    Math.min(
      8,
      ...stages.flatMap((stage) => [
        (stage.clientWidth - 24) / originalWidth,
        (stage.clientHeight - 24) / originalHeight,
      ]),
    ),
  )
  frames[0].style.width = originalWidth * scale + 'px'
  frames[0].style.height = originalHeight * scale + 'px'
  frames[1].style.width = width * scale + 'px'
  frames[1].style.height = height * scale + 'px'
  crop.style.left = cropX * scale + 'px'
  crop.style.top = cropY * scale + 'px'
  crop.style.width = width * scale + 'px'
  crop.style.height = height * scale + 'px'
}

function renderPreview(item: Item) {
  if (!item.result || !item.url) return
  if (previewOriginal) URL.revokeObjectURL(previewOriginal)
  previewItem = item
  previewOriginal = URL.createObjectURL(item.file)
  $('filename').textContent = item.name
  const images = preview.querySelectorAll('img')
  images[0].src = previewOriginal
  images[1].src = item.url
  const { originalWidth, originalHeight, width, height } = item.result
  const crop = preview.querySelector<HTMLElement>('.crop-box')!
  const changed = width !== originalWidth || height !== originalHeight
  crop.hidden = !changed
  $('preview-note').textContent = changed
    ? 'The red outline shows the area kept. Both images use the same scale.'
    : 'No crop was needed. Both images are the same size.'

  const captions = preview.querySelectorAll('figcaption')
  captions[0].textContent = 'Original · ' + originalWidth + ' × ' + originalHeight
  captions[1].textContent = 'Trimmed · ' + width + ' × ' + height
  updatePreviewNav()
  sizePreview()
}

function showPreview(item: Item) {
  if (!item.result || !item.url) return
  renderPreview(item)
  preview.showModal()
  sizePreview()
  previewObserver = new ResizeObserver(sizePreview)
  preview.querySelectorAll('.preview-stage').forEach((stage) => previewObserver!.observe(stage))
}

function movePreview(direction: number) {
  const ready = items.filter((item) => item.result && item.url)
  const index = ready.indexOf(previewItem!)
  if (index >= 0 && ready[index + direction]) renderPreview(ready[index + direction])
}

$('preview-prev').onclick = () => movePreview(-1)
$('preview-next').onclick = () => movePreview(1)
preview.addEventListener('keydown', (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    movePreview(event.key === 'ArrowLeft' ? -1 : 1)
  }
})
preview.addEventListener('close', () => {
  previewObserver?.disconnect()
  previewObserver = undefined
  if (previewOriginal) URL.revokeObjectURL(previewOriginal)
  previewOriginal = undefined
  previewItem = undefined
  preview.querySelectorAll('img').forEach((img) => img.removeAttribute('src'))
})
function paint(item: Item) {
  const { result, row } = item
  const thumb = row.querySelector('button')!
  const details = row.querySelector('small')!
  row.querySelectorAll('button')[1].disabled = thumb.disabled = !result
  details.classList.toggle('error', !!item.error)
  if (!result) {
    thumb.replaceChildren(icon(item.error ? Info : LoaderCircle))
    details.textContent = item.error || 'Trimming…'
    return
  }
  const img = new Image()
  img.alt = ''
  img.loading = 'lazy'
  img.src = item.url = URL.createObjectURL(result.blob)
  thumb.replaceChildren(img)
  const { originalWidth: w, originalHeight: h, width, height, background } = result
  details.textContent = w + ' × ' + h + ' → ' + width + ' × ' + height + '  ·  ' + background
}
function makeItem(file: File): Item {
  const row = document.createElement('article')
  const item = { row, file, name: file.name } as Item
  row.innerHTML =
    '<button class="thumb" aria-label="Compare original and trimmed"></button><div><strong></strong><small></small></div><button title="Download PNG" aria-label="Download"></button><button title="Remove image" aria-label="Remove"></button>'
  const [thumb, download, remove] = row.querySelectorAll('button')
  download.append(icon(Download))
  remove.append(icon(X))
  thumb.onclick = () => showPreview(item)
  download.onclick = () => {
    if (item.result) saveBlob(item.result.blob, item.name)
  }
  remove.onclick = () => {
    items = items.filter((i) => i !== item)
    pending = pending.filter((i) => i !== item)
    release(item)
    row.remove()
    renameAll()
    update()
  }
  paint(item)
  $('list').append(row)
  return item
}

// Only the newest settings can commit a result, even while a slider is moving.
function pump() {
  if (timer !== undefined) return
  while (working < concurrency && pending.length) {
    const item = pending.shift()!
    const worker = idle.pop() ?? new TrimWorker()
    const job = revision
    working++
    function finish(data: ResponseData, failed = false) {
      working--
      worker.onmessage = worker.onerror = null
      if (failed || item.file.size > 16_000_000) worker.terminate()
      else idle.push(worker)
      if (job === revision && item.row.isConnected) {
        if ('error' in data) item.error = data.error
        else item.result = data
        paint(item)
        update()
      }
      pump()
    }
    worker.onmessage = (e) => finish(e.data)
    worker.onerror = () => finish({ error: 'Could not start image processor.' }, true)
    worker.postMessage({
      file: item.file,
      settings: {
        mode: mode.value as Mode,
        padding: number(padding),
        tolerance: number(tolerance),
      },
    })
  }
}
function change() {
  document.querySelector('output')!.textContent = tolerance.value + '%'
  tolerance.style.setProperty('--level', tolerance.value + '%')
  revision++
  clearTimeout(timer)
  items.forEach((item) => {
    release(item)
    paint(item)
  })
  pending = [...items]
  update()
  timer = window.setTimeout(() => {
    timer = undefined
    pump()
  }, 110)
}
mode.onchange = padding.oninput = tolerance.oninput = change
padding.onchange = () => {
  padding.value = String(number(padding))
}
$('minus').onclick = () => {
  padding.stepDown()
  change()
}
$('plus').onclick = () => {
  padding.stepUp()
  change()
}
$('reset').onclick = () => {
  mode.selectedIndex = 0
  tolerance.value = '5'
  padding.value = '0'
  change()
}
$('clear').onclick = () => {
  revision++
  items.forEach(release)
  items = []
  pending = []
  $('list').replaceChildren()
  $('notice').textContent = ''
  renameAll()
  update()
}

function add(files: FileList) {
  const pngs = [...files].filter((file) => file.type === 'image/png' || /\.png$/i.test(file.name))
  $('notice').textContent =
    pngs.length === files.length ? '' : 'Only PNG files are supported. Other files were skipped.'
  const added = pngs.map(makeItem)
  items.push(...added)
  pending.push(...added)
  renameAll()
  update()
  pump()
}
$('drop').onclick = $('add').onclick = () => picker.click()
picker.onchange = () => {
  if (picker.files) add(picker.files)
  picker.value = ''
}
window.addEventListener('paste', (e) => {
  if (e.clipboardData?.files.length && !document.querySelector('dialog[open]')) {
    e.preventDefault()
    add(e.clipboardData.files)
  }
})
window.addEventListener('dragover', (e) => {
  if (e.dataTransfer?.types.includes('Files')) {
    e.preventDefault()
    $('drag').hidden = false
  }
})
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) $('drag').hidden = true
})
window.addEventListener('drop', (e) => {
  e.preventDefault()
  $('drag').hidden = true
  if (e.dataTransfer) add(e.dataTransfer.files)
})

function saveBlob(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
save.onclick = async () => {
  const files = items.filter((i) => i.result).map((i) => ({ name: i.name, blob: i.result!.blob }))
  if (files.length === 1) return saveBlob(files[0].blob, files[0].name)
  exporting = true
  update()
  try {
    const chunks: BlobPart[] = []
    const zip = new Zip((error, chunk) => {
      if (error) throw error
      chunks.push(chunk as Uint8Array<ArrayBuffer>)
    })
    for (const file of files) {
      const entry = new ZipPassThrough(file.name)
      zip.add(entry)
      entry.push(new Uint8Array(await file.blob.arrayBuffer()), true)
    }
    zip.end()
    saveBlob(new Blob(chunks, { type: 'application/zip' }), 'trimmed.zip')
  } catch {
    $('notice').textContent =
      'Could not pack this batch. Try a smaller batch or download individual PNGs.'
  } finally {
    exporting = false
    update()
  }
}
renameAll()
change()
