// Explicit allowlist: never include workspaces, local settings, dependencies or QA data.
import { readFile, writeFile, readdir } from 'node:fs/promises'
import JSZip from 'jszip'
const zip = new JSZip()
const root = zip.folder('SoloFlow')
async function add(path) {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue
    const file = path + '/' + entry.name
    if (entry.isDirectory()) await add(file)
    if (entry.isFile() && /\.(mjs|ts|tsx|css|js|woff2|svg|png|bcmap|html|md|txt)$|\/LICENSE$/.test(file)) {
      root.file(file, await readFile(file))
    }
  }
}
for (const dir of ['src', 'public', 'backend', 'tests', 'scripts', 'dist', 'examples', 'docs'])
  await add(dir)
for (const file of [
  'README.md',
  'server.mjs',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'index.html',
  '.gitignore',
  '.prettierrc.json',
]) {
  root.file(file, await readFile(file))
}
for (const dep of [
  'react',
  'react-dom',
  'scheduler',
  '@fontsource-variable/inter',
  'pdfjs-dist',
  'lucide-react',
  'jszip',
  'pako',
  'lie',
  'immediate',
  'setimmediate',
]) {
  const dir = 'node_modules/' + dep
  const license = (await readdir(dir)).find((x) => /^license(\.|$)/i.test(x))
  if (license) root.file('licenses/' + dep + '/' + license, await readFile(dir + '/' + license))
}
const file = 'SoloFlow-MVP.zip'
await writeFile(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
console.log(file)
