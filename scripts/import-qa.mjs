// Exercise the production PDF.js worker, Word XML parser and server CSP on mock data.
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { cp, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'vite'
import { chromium } from 'playwright'
import JSZip from 'jszip'
import { createSoloFlow } from '../server.mjs'

const dist = resolve('.qa/import-dist')
await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    outDir: dist,
    rollupOptions: {
      input: 'src/importer.ts',
      preserveEntrySignatures: 'strict',
      output: { entryFileNames: 'importer.js' },
    },
  },
})
await cp('node_modules/pdfjs-dist/cmaps', dist + '/cmaps', { recursive: true })
await writeFile(
  dist + '/index.html',
  '<!doctype html><meta charset="UTF-8"><link rel="icon" href="data:,">',
)
const server = createSoloFlow({ directory: resolve('.qa/import-db'), dist })
const browser = await chromium.launch({ channel: process.env.SOLOFLOW_BROWSER || 'chrome' })
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const page = await browser.newPage()
  const unexpected = []
  page.on('pageerror', (e) => unexpected.push(e.message))
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue()
    unexpected.push(url.href)
    return route.abort()
  })
  await page.goto(origin)
  const run = (name, bytes) =>
    page.evaluate(
      async ({ name, data }) => {
        const { importContract } = await import('/importer.js')
        const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
        try {
          const { text, original } = await importContract(new File([raw], name), 'en')
          return { text, exact: original.base64 === data }
        } catch (error) {
          return { error: error.message }
        }
      },
      { name, data: bytes.toString('base64') },
    )

  const original = await readFile('examples/video-editing.txt')
  assert.deepEqual(await run('sample.txt', original), { text: original.toString().trim(), exact: true })

  const xml =
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    '<w:p><w:r><w:t>合同金额：</w:t></w:r><w:r><w:t>5,000 元</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t>免费修改两次</w:t></w:r></w:p></w:body></w:document>'
  async function word(body) {
    const zip = new JSZip()
    zip.file('word/document.xml', body)
    zip.file(
      'word/_rels/document.xml.rels',
      '<Relationships><Relationship Target="https://example.invalid" TargetMode="External"/></Relationships>',
    )
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  }
  assert.deepEqual(await run('sample.docx', await word(xml)), {
    text: '合同金额：5,000 元\n免费修改两次',
    exact: true,
  })
  assert.match((await run('large.docx', await word('x'.repeat(8 * 1024 * 1024 + 128)))).error, /8 MiB/)
  assert.match((await run('unsafe.docx', await word('<!DOCTYPE doc>' + xml))).error, /Cannot parse/)

  await page.evaluate(() => {
    document.body.textContent = '合同金额：5,000 元'
  })
  const pdf = await page.pdf()
  const result = await run('sample.pdf', pdf)
  assert.equal(result.text?.replaceAll(' ', ''), '合同金额：5,000元', JSON.stringify(result))
  assert.equal(result.exact, true)
  assert.match((await run('invalid.pdf', Buffer.from('broken'))).error, /Cannot parse/)
  assert.deepEqual(unexpected, [])
  console.log('PASS: TXT, DOCX, PDF, byte preservation, rejection cases and browser network checks.')
} finally {
  await browser.close()
  server.close()
}
