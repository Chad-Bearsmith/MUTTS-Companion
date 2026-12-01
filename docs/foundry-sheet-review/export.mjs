// Export the review as a single HTML document for a reviewer without the repository.
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const destination = process.argv[2]
if (!destination) throw new Error('Supply an output HTML path.')
const root = fileURLToPath(new URL('.', import.meta.url))
const entry = fileURLToPath(new URL('./sheet.js', import.meta.url))
const [{ output }] = await build({
  root,
  configFile: false,
  build: { write: false, lib: { entry, name: 'MuttsReview', formats: ['iife'] } },
})
const js = output.find(file => file.type === 'chunk').code
const css = output.find(file => file.fileName.endsWith('.css')).source
const portrait = await readFile(new URL('./mara.webp', import.meta.url))
const template = await readFile(new URL('./index.html', import.meta.url), 'utf8')
const html = template
  .replace('<body>',process.argv.includes('--wealth-review') ? '<body data-wealth-review>' : process.argv.includes('--build-review') ? '<body data-build-review>' : process.argv.includes('--play-review') ? '<body data-play-review>' : '<body>')
  .replace('</head>', () => '<style>' + css + '</style>\n</head>')
  .replace('./mara.webp', 'data:image/webp;base64,' + portrait.toString('base64'))
  .replace('<script type="module" src="./sheet.js"></script>',
    () => '<script>' + js.replace(/<\/script/gi, '<\\/script') + '</script>')
await writeFile(destination, html)
