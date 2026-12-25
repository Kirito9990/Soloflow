// Run after npm run build. Uses an isolated temporary SQLite workspace, never the user's database.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createSoloFlow } from '../server.mjs'

const directory = await mkdtemp(join(tmpdir(), 'soloflow-settings-'))
const server = createSoloFlow({ directory })
let browser
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  browser = await chromium.launch({ channel: process.env.SOLOFLOW_BROWSER || 'chrome', headless: true })
  const context = await browser.newContext({
    acceptDownloads: true,
    viewport: { width: 1280, height: 850 },
  })
  context.setDefaultTimeout(10000)
  const page = await context.newPage()
  const errors = [],
    blocked = []
  context.on('weberror', (e) => errors.push(e.error().message))
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.origin === origin || url.protocol === 'data:') return route.continue()
    blocked.push(url.origin)
    return route.abort()
  })
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const submit = (name) => button(name, dialog).click()
  const finish = async (name) => {
    await submit(name)
    await dialog.waitFor({ state: 'hidden' })
  }
  async function state() {
    const res = await fetch(origin + '/api/state', { headers: { 'X-SoloFlow': '1' } })
    assert.ok(res.ok)
    return res.json()
  }
  const data = async () => (await state()).data
  const apiResponse = (name, click) =>
    Promise.all([
      page.waitForResponse((response) => response.url() === origin + '/api/' + name),
      click(),
    ]).then(([res]) => res)
  async function download(name) {
    const [file] = await Promise.all([page.waitForEvent('download'), finish(name)])
    const path = join(directory, file.suggestedFilename())
    await file.saveAs(path)
    return path
  }
  async function passwords(password) {
    await dialog.locator('[name=password]').fill(password)
    await dialog.locator('[name=confirm]').fill(password)
  }
  async function preview(path, password) {
    await button(password ? '恢复备份' : '导入 JSON').click()
    await dialog.locator('[name=file]').setInputFiles(path)
    if (password) await dialog.locator('[name=password]').fill(password)
    await submit('预览数据')
    await button('确认替换', dialog).waitFor()
  }
  const settings = async () => {
    await page.goto(origin + '/#settings')
    await page.getByRole('heading', { name: '隐私与设置' }).waitFor()
  }
  await settings()
  const initial = await data()
  assert.ok(initial.projects.length > 0 && initial.projects.every((p) => p.demo))
  assert.equal(initial.model, '')
  await page.locator('button.search').click()
  await dialog.getByRole('searchbox').fill(initial.projects[0].client)
  await dialog.getByRole('button').filter({ hasText: initial.projects[0].name }).first().click()
  await page.waitForURL(origin + '/#projects/' + initial.projects[0].id)
  await settings()
  const probe = await apiResponse('models', () => button('检测模型').click())
  if (!probe.ok()) {
    assert.equal(probe.status(), 503)
    await page.getByText(/无法连接 127\.0\.0\.1/).waitFor()
    await page.getByText('ollama pull qwen3:4b').waitFor()
  } else {
    const { models } = await probe.json()
    await page.getByText(models.length ? /检测到 \d+ 个模型/ : /未找到可用的本地模型/).waitFor()
  }
  assert.equal((await data()).model, '')
  console.log('✓ Search and Ollama detection (HTTP ' + probe.status() + '), rules remain active')

  await button('导出明文 JSON').click()
  const plain = await download('导出明文')
  assert.deepEqual(JSON.parse(await readFile(plain, 'utf8')), initial)
  const backupPassword = 'SoloFlow-test-backup-only'
  const workspacePassword = 'SoloFlow-test-workspace-only'
  await button('加密备份').click()
  await passwords(backupPassword)
  const encrypted = await download('下载备份')
  const encryptedText = await readFile(encrypted, 'utf8')
  assert.equal(JSON.parse(encryptedText).format, 'SoloFlow/backup/1')
  for (const marker of [initial.projects[0].client, initial.projects[0].name, backupPassword]) {
    assert.equal(encryptedText.includes(marker), false)
  }
  console.log('✓ Plaintext JSON matches the original, encrypted download lacks test markers')

  await button('清除演示数据').click()
  await finish('确认清除')
  assert.deepEqual((await data()).projects, [])
  await page.goto(origin + '/#projects')
  await page.getByText('暂无记录').waitFor()
  await settings()
  await button('重置演示数据').click()
  await finish('确认重置')
  assert.equal((await data()).projects.length, initial.projects.length)
  const revision = (await state()).revision
  const invalid = join(directory, 'invalid.json')
  await writeFile(invalid, JSON.stringify({ ...initial, projects: [null] }))
  await button('导入 JSON').click()
  await dialog.locator('[name=file]').setInputFiles(invalid)
  await submit('预览数据')
  await page.getByText(/请检查数据格式/).waitFor()
  await finish('取消')
  await preview(plain)
  await finish('取消')
  assert.equal((await state()).revision, revision)
  await preview(plain)
  await finish('确认替换')
  assert.deepEqual(await data(), initial)
  console.log('✓ Empty workspace, reset, invalid file rejection, cancellable JSON preview and replacement')

  await button('开启加密').click()
  await passwords(workspacePassword)
  await finish('确认开启')
  assert.equal((await state()).encrypted, true)
  const second = await context.newPage()
  await second.goto(origin + '/#projects')
  await second.getByRole('heading', { name: '项目管理' }).waitFor()
  await button('立即锁定').click()
  await button('解锁工作区').waitFor()
  await button('解锁工作区', second).waitFor()
  await second.close()
  assert.equal(await data(), null)
  await page.reload()
  await page.locator('input[type=password]').fill(backupPassword)
  const wrong = await apiResponse('unlock', () => button('解锁工作区').click())
  assert.equal(wrong.status(), 400)
  assert.equal(await data(), null)
  await page.locator('input[type=password]').fill(workspacePassword)
  await button('解锁工作区').click()
  await button('立即锁定').waitFor()
  assert.deepEqual(await data(), initial)
  console.log('✓ Encryption, lock in two tabs and across reload, wrong password rejection and unlock')

  await button('清除演示数据').click()
  await finish('确认清除')
  await button('恢复备份').click()
  await dialog.locator('[name=file]').setInputFiles(encrypted)
  await dialog.locator('[name=password]').fill(workspacePassword)
  assert.equal((await apiResponse('restore', () => submit('预览数据'))).status(), 400)
  await finish('取消')
  await preview(encrypted, backupPassword)
  assert.deepEqual((await data()).projects, [])
  await finish('确认替换')
  assert.deepEqual(await data(), initial)
  assert.equal((await state()).encrypted, true)
  console.log('✓ Backup has its own password, preview is read-only and restore preserves encryption')

  const mixed = structuredClone(initial)
  const kept = mixed.projects[0]
  kept.demo = false
  kept.name = '独立测试项目'
  await writeFile(plain, JSON.stringify(mixed))
  await preview(plain)
  await finish('确认替换')
  await button('重置演示数据').click()
  await finish('确认重置')
  assert.deepEqual(
    (await data()).projects.filter((p) => !p.demo),
    [kept],
  )
  await button('清除演示数据').click()
  await finish('确认清除')
  assert.deepEqual((await data()).projects, [kept])
  assert.deepEqual(errors, [])
  assert.deepEqual(blocked, [])
  console.log(
    '✓ Non-demo records retained after reset and removal. No external page requests or uncaught errors.',
  )
} finally {
  await browser?.close()
  await new Promise((resolve) => server.close(resolve))
  await rm(directory, { recursive: true, force: true })
}
