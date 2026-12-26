// Produce an offline, double-clickable version alongside the static site.
import { readFileSync, writeFileSync } from 'node:fs'

const read = (path) => readFileSync('dist/' + path, 'utf8')
function embed(path, type) {
  return 'data:' + type + ';base64,' + readFileSync('dist/' + path).toString('base64')
}

const licenses = [
  'lucide',
  'fflate',
  '@fontsource-variable/geist',
  '@fontsource-variable/geist-mono',
].map((pkg) => pkg + '\n' + readFileSync('node_modules/' + pkg + '/LICENSE', 'utf8'))
licenses.push('Blood\n' + readFileSync('engine/LICENSE-Blood', 'utf8'))
const notices = licenses.join('\n\n')
writeFileSync('dist/NOTICE.txt', notices)

const html = read('index.html')
  .replace(
    /<script [^>]*src="\/([^"]+)"><\/script>/g,
    (_, path) =>
      '<script type="module">' + read(path).replace(/<\/script/gi, '<\\/script') + '</script>',
  )
  .replace(
    /<link rel="stylesheet" [^>]*href="\/([^"]+)">/g,
    (_, path) =>
      '<style>' +
      read(path).replace(
        /url\(["']?\/([^"')]+\.woff2)["']?\)/g,
        (_, font) => 'url(' + embed(font, 'font/woff2') + ')',
      ) +
      '</style>',
  )
  .replace(
    /"\/(mark|folder)\.svg"/g,
    (_, name) => '"' + embed(name + '.svg', 'image/svg+xml') + '"',
  )
if (html.includes('"/assets/') || html.includes('url(/assets/'))
  throw Error('Unresolved asset in standalone HTML')
writeFileSync(
  'dist/TrimPNG.html',
  html + '\n<!--\n' + notices.replaceAll('-->', '-- >') + '\n-->\n',
)
