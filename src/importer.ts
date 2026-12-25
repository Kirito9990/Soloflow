import type { Attachment, Lang } from './types'
import type JSZip from 'jszip'

const MAX_BYTES = 6 * 1024 * 1024
const MAX_TEXT = 200_000
const MAX_XML = 8 * 1024 * 1024

class ImportError extends Error {}
function fail(lang: Lang, zh: string, en: string): never {
  throw new ImportError(lang === 'zh' ? zh : en)
}

async function readFile(file: File, lang: Lang) {
  if (!file.size) fail(lang, '文件为空。', 'This file is empty.')
  if (file.size > MAX_BYTES) fail(lang, '文件大小不能超过 6 MiB。', 'Choose a file up to 6 MiB.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  // Keep exact bytes before transferring the PDF buffer to its worker.
  const pieces: string[] = []
  for (let i = 0; i < bytes.length; i += 24_576) {
    pieces.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24_576))))
  }
  return { bytes, original: { name: file.name, base64: pieces.join('') } }
}

export async function readAttachment(file: File, lang: Lang = 'zh'): Promise<Attachment> {
  return (await readFile(file, lang)).original
}

async function pdfText(bytes: Uint8Array, lang: Lang): Promise<string> {
  const [pdf, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  pdf.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdf.getDocument({
    data: bytes,
    cMapUrl: new URL('/cmaps/', location.origin).href,
    cMapPacked: true,
    useWorkerFetch: true,
    disableFontFace: true,
    useWasm: false,
    verbosity: 0,
  })
  try {
    const doc = await task.promise
    if (doc.numPages > 100) fail(lang, 'PDF 最多支持 100 页。', 'PDFs may contain up to 100 pages.')
    let text = ''
    for (let i = 1; i <= doc.numPages; ++i) {
      const page = await doc.getPage(i)
      const { items } = await page.getTextContent()
      for (const item of items) {
        if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '')
      }
      text += '\n'
      page.cleanup()
      if (text.length > MAX_TEXT) break
    }
    // Some CJK PDF subsets encode ordinary characters as Kangxi radical glyphs.
    return text
      .replace(/[\u2F00-\u2FD5]/g, (glyph) => glyph.normalize('NFKC'))
      .replaceAll('人⺠币', '人民币')
  } finally {
    await task.destroy()
  }
}

// Read only word/document.xml, not images, embedded objects or external relationships.
// Cap decompressed data while reading instead of trusting the size listed in the ZIP.
function readXml(file: JSZip.JSZipObject, lang: Lang): Promise<string> {
  type Entry = JSZip.JSZipObject & {
    internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array>
  }
  const stream = (file as Entry).internalStream('uint8array')
  return new Promise((resolve, reject) => {
    let length = 0
    let xml = ''
    const decoder = new TextDecoder()
    stream
      .on('data', (chunk) => {
        length += chunk.length
        if (length > MAX_XML) {
          stream.pause()
          reject(
            new ImportError(
              lang === 'zh' ? 'DOCX 正文解压后超过 8 MiB。' : 'Unpacked DOCX body exceeds 8 MiB.',
            ),
          )
        } else {
          xml += decoder.decode(chunk, { stream: true })
        }
      })
      .on('error', reject)
      .on('end', () => resolve(xml + decoder.decode()))
      .resume()
  })
}

async function docxText(bytes: Uint8Array, lang: Lang): Promise<string> {
  const { default: Zip } = await import('jszip')
  const zip = await Zip.loadAsync(bytes)
  const body = zip.file('word/document.xml')
  if (!body) throw new Error('Missing document.xml')
  const xml = await readXml(body, lang)
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Unsupported XML declarations')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('Malformed XML')
  const ns = doc.documentElement.namespaceURI
  if (!ns || doc.documentElement.localName !== 'document') throw new Error('Invalid document')
  const lines: string[] = []
  // Word may split a word, number or even a single date into many differently styled runs.
  for (const p of doc.getElementsByTagNameNS(ns, 'p')) {
    let line = ''
    for (const node of p.getElementsByTagNameNS(ns, '*')) {
      if (node.localName === 't') line += node.textContent
      else if (node.localName === 'tab') line += '\t'
      else if (node.localName === 'br' || node.localName === 'cr') line += '\n'
    }
    lines.push(line)
  }
  return lines.join('\n')
}

export async function importContract(
  file: File,
  lang: Lang = 'zh',
): Promise<{ text: string; original: Attachment }> {
  const ext = file.name.match(/\.(txt|docx|pdf)$/i)?.[1].toLowerCase()
  if (!ext) fail(lang, '请选择 PDF、DOCX 或 TXT 文件。', 'Choose a PDF, DOCX or TXT file.')
  const { bytes, original } = await readFile(file, lang)
  let text = ''
  try {
    if (ext === 'pdf') text = await pdfText(bytes, lang)
    if (ext === 'docx') text = await docxText(bytes, lang)
    if (ext === 'txt') {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      if (text.includes('\0')) throw new Error('Binary data')
    }
  } catch (e) {
    if (e instanceof ImportError) throw e
    if (ext === 'txt') fail(lang, '请将 TXT 文件另存为 UTF-8 编码。', 'Please save the TXT file as UTF-8.')
    fail(
      lang,
      '无法解析文件。请检查文件是否损坏或受密码保护。',
      'Cannot parse this file. Check for corruption or password protection.',
    )
  }
  if (text.length > MAX_TEXT)
    fail(lang, '合同正文最多支持 20 万字。', 'Contract text exceeds 200,000 characters.')
  text = text.replace(/\r\n?/g, '\n').trim()
  if (!text)
    fail(
      lang,
      '未找到可提取的文字。扫描件请先在本地进行 OCR 识别。',
      'No readable text. Run local OCR first for scanned documents.',
    )
  return { text, original }
}
