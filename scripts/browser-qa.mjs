import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createSoloFlow } from '../server.mjs'

const directory = await mkdtemp(join(tmpdir(), 'soloflow-ui-'))
const server = createSoloFlow({ directory })
let browser
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  browser = await chromium.launch({ channel: process.env.SOLOFLOW_BROWSER || 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true })
  page.setDefaultTimeout(5000)
  const errors = [],
    blocked = [],
    api = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text())
  })
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === origin || url.protocol === 'data:') {
      if (url.pathname.startsWith('/api/')) api.push(url.pathname)
      return route.continue()
    }
    blocked.push(url.href)
    return route.abort()
  })
  await mkdir('.qa', { recursive: true })
  const snap = async (name) => {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({
      path: '.qa/' + name + '.png',
      animations: 'disabled',
      fullPage: !name.startsWith('mobile'),
    })
  }
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const click = (name, scope) => button(name, scope).click()
  const dialog = page.getByRole('dialog')
  const submit = async (name) => {
    await click(name, dialog)
    await dialog.waitFor({ state: 'hidden' })
  }
  const goto = async (path) => {
    await page.goto(origin + '/#' + path)
    await page.waitForSelector('h1')
  }
  const state = () =>
    page.evaluate(
      async () => (await (await fetch('/api/state', { headers: { 'X-SoloFlow': '1' } })).json()).data,
    )
  await goto('home')
  await snap('home')
  await page.setViewportSize({ width: 390, height: 840 })
  await snap('mobile')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await snap('mobile-bottom')
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.setViewportSize({ width: 1280, height: 835 })
  await click('切换主题')
  await page.locator('.language').click()
  await page.getByRole('heading', { name: 'Dashboard' }).waitFor()
  await snap('dark')
  await page.locator('.language').click()
  await click('切换主题')
  for (const path of ['projects', 'contracts', 'risks', 'payments', 'timeline', 'settings']) {
    await goto(path)
    await snap(path)
  }
  await goto('home')

  const video = (await state()).projects[0]
  assert.equal(video.amount, 500000)
  assert.equal(video.receipts[0].amount, 200000)
  const alert = (label) => page.locator('.riskrows button').filter({ hasText: label }).click()
  const close = () => click('关闭', dialog)
  await alert('超出免费修改次数')
  assert.match(await dialog.innerText(), /免费修改次数：2 次/)
  await snap('revision')
  await click('生成补充协议')
  await dialog.getByPlaceholder('额外报价 (¥)，可留空').fill('380.50')
  await click('更新模板')
  assert.match(await dialog.locator('textarea').inputValue(), /¥380.50/)
  await submit('保存至时间线')
  await alert('超出免费修改次数')
  await click('客户沟通文案')
  assert.match(await dialog.locator('textarea').inputValue(), /替换片尾/)
  await close()
  await alert('尾款逾期 7 天')
  await click('生成付款提醒')
  assert.match(await dialog.locator('textarea').inputValue(), /¥3,000/)
  await submit('保存至时间线')
  await alert('尾款逾期 7 天')
  await click('记录收款')
  const amount = dialog.locator('[name=amount]')
  await amount.fill('3000.01')
  await click('确认到账')
  await page.getByText(/且不能超过待收金额/).waitFor()
  assert.equal((await state()).projects[0].receipts.length, 1)
  await amount.fill('1700.35')
  await submit('确认到账')
  await page
    .locator('.riskrows')
    .getByText(/¥1,299.65/)
    .waitFor()
  await alert('尾款逾期 7 天')
  await click('记录收款')
  assert.equal(await amount.inputValue(), '1299.65')
  await submit('确认到账')
  assert.equal(await page.locator('.riskrows').getByText('尾款逾期 7 天').count(), 0)
  await alert('超出免费修改次数')
  await click('记录书面确认')
  await dialog.locator('textarea').fill('确认额外修改及报价，另行结算。')
  await submit('保存')
  assert.equal(await page.locator('.riskrows').getByText('超出免费修改次数').count(), 0)
  console.log(
    'Passed demo, clause, addendum, client message, reminder, overpayment rejection, partial payment, final settlement, written approval',
  )
  await click('新建项目')
  await dialog.locator('[name=name]').fill('QA 剪辑项目')
  await dialog.locator('[name=client]').fill('虚构客户')
  await amount.fill('5000')
  const part = dialog.locator('.part')
  await part.first().locator('select').selectOption('deposit')
  await part.first().locator('input').first().fill('2000')
  await click('添加分期')
  assert.equal(await part.last().locator('input').first().inputValue(), '3000')
  await snap('create')
  await submit('创建项目')
  await page.getByRole('heading', { name: 'QA 剪辑项目' }).waitFor()
  await page.locator('tbody tr').first().getByText('登记').click()
  await submit('确认到账')
  await click('新建 / 导入')
  await click('导入文件')
  await dialog.locator('input[type=file]').setInputFiles('examples/video-editing.txt')
  await dialog.getByText('核对条款').waitFor()
  assert.equal(await dialog.getByRole('spinbutton').inputValue(), '2')
  assert.equal(await dialog.getByLabel('合同金额（元）').inputValue(), '5000')
  await dialog.locator('input[type=checkbox]').first().check()
  await snap('terms')
  await submit('保存并确认')
  await page.getByText('V1 · 文件导入').click()
  const file = page.waitForEvent('download')
  await click('下载原件')
  const filePath = await (await file).path()
  assert.deepEqual(await readFile(filePath), await readFile('examples/video-editing.txt'))
  await click('打印 / 另存为 PDF')
  const preview = page.frameLocator('iframe.printframe').locator('body')
  await preview.getByText(/合同金额/).waitFor({ state: 'attached' })
  const content = await preview.innerText()
  assert.match(content, /5,000.00/)
  // Exercise Chrome's PDF renderer with the exact markup of the print frame.
  const printTab = await browser.newPage()
  await printTab.setContent(
    await page.locator('iframe.printframe').evaluate((el) => el.contentDocument.documentElement.outerHTML),
  )
  const output = await printTab.pdf({ preferCSSPageSize: true })
  assert.equal(output.subarray(0, 5).toString(), '%PDF-')
  await printTab.close()
  await click('编辑为新版本')
  await dialog.getByLabel('合同正文').fill('修改次数：5 次免费修改')
  await click('规则提取')
  await submit('保存草稿')
  await click('新建 / 导入')
  await dialog.getByLabel('服务需求').fill('剪辑 90 秒横屏视频')
  await dialog.getByRole('spinbutton').fill('3')
  await click('使用模板起草')
  assert.match(await dialog.getByLabel('合同正文').inputValue(), /剪辑 90 秒横屏视频/)
  await submit('保存草稿')
  await click('新建 / 导入')
  await click('导入文件')
  await dialog
    .locator('input[type=file]')
    .setInputFiles({ name: 'contract.pdf', mimeType: 'application/pdf', buffer: output })
  await dialog.getByText('核对条款').waitFor()
  assert.equal(await dialog.getByRole('spinbutton').inputValue(), '2')
  assert.equal(await dialog.getByLabel('合同金额（元）').inputValue(), '5000')
  await close()
  const qa = (await state()).projects[0]
  assert.equal(qa.versions.length, 3)
  assert.equal(qa.versions[1].terms.revisions, 5)
  assert.equal(qa.versions[0].terms.revisions, 2)
  assert.equal(qa.versions[0].original.base64, (await readFile(filePath)).toString('base64'))
  console.log(
    'Passed project, installment, TXT import, original download, PDF print and reimport, separate draft and confirmed versions, template',
  )
  for (const [idx, kind] of ['revision', 'revision', 'revision', 'extra', 'request'].entries()) {
    await click('添加任务')
    await dialog.locator('[name=kind]').selectOption(kind)
    await dialog.locator('[name=name]').fill('新任务 ' + idx)
    await submit('保存')
  }
  await page.getByText('超出免费修改次数').waitFor()
  await page.getByText('超出服务范围').waitFor()
  await page.getByText('新增需求待确认').waitFor()
  await snap('detail')
  await click('添加任务')
  await dialog.locator('[name=name]').fill('新增封面设计')
  assert.equal(await dialog.locator('[name=kind]').inputValue(), 'request')
  await close()
  await page.locator('[title=标记完成]').first().click()
  await page.locator('[title=重新打开]').waitFor()
  await click('添加记录')
  await dialog.locator('[name=kind]').selectOption('feedback')
  await dialog.locator('[name=name]').fill('核对反馈记录')
  await dialog.locator('[name=detail]').fill('QA 测试内容 <b>示例</b>')
  await dialog.locator('[name=file]').setInputFiles('examples/video-editing.txt')
  await submit('保存')
  await click('证据报告')
  assert.match(await dialog.locator('.document').innerText(), /QA 测试内容 <b>示例<\/b>/)
  await close()
  await page.reload()
  await page.getByRole('heading', { name: 'QA 剪辑项目' }).waitFor()
  const final = (await state()).projects[0]
  assert.equal(final.tasks.length, 5)
  assert.equal(final.tasks[0].done, true)
  assert.equal(final.events.at(-1).attachment.base64, qa.versions[0].original.base64)
  assert.equal(await page.evaluate(() => Object.values(localStorage).join('').includes('虚构客户')), false)
  assert.equal(
    api.some((x) => x === '/api/generate' || x === '/api/models'),
    false,
  )
  assert.deepEqual(errors, [])
  assert.deepEqual(blocked, [])
  console.log(
    'Passed task risk checks, completion, original feedback, report, persistence, layout, bilingual theme, no observed external or model requests',
  )
} finally {
  await browser?.close()
  server.close()
  await rm(directory, { recursive: true, force: true })
}
