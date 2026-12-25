import type { Lang } from './types'

// A local print view keeps the original characters selectable in a saved PDF.
// Render only text, never HTML from uploaded files or generated drafts.
export function printDocument(title: string, body: string, lang: Lang) {
  const page = document.createElement('iframe')
  page.className = 'printframe'
  page.title = title
  document.body.appendChild(page)
  const doc = page.contentDocument!,
    win = page.contentWindow!
  doc.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
  doc.title = title
  const style = doc.createElement('style')
  style.textContent =
    '@page{size:A4;margin:22mm}body{font:11pt/1.8 "PingFang SC","Microsoft YaHei",sans-serif;color:#182924;white-space:pre-wrap;overflow-wrap:anywhere}h1{font-size:17pt;margin:0 0 18pt;border-bottom:1px solid #449883;padding-bottom:10pt}'
  const heading = doc.createElement('h1')
  heading.textContent = title
  doc.head.appendChild(style)
  doc.body.append(heading, document.createTextNode(body))
  win.onafterprint = () => setTimeout(() => page.remove(), 500)
  win.focus()
  win.print()
  setTimeout(() => page.remove(), 180000)
}
