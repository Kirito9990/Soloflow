import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createSoloFlow } from '../server.mjs'
import { createOllama } from '../backend/ollama.mjs'
import { createVault } from '../backend/vault.mjs'

const sentinel = 'MINT-STUDIO-FICTIONAL-CLIENT'
const data = {
  schema: 1,
  model: '',
  projects: [
    {
      id: 'project-1',
      name: 'Test',
      client: sentinel,
      amount: 500000,
      deadline: '2026-12-17',
      phase: 'active',
      tasks: [],
      installments: [{ id: 'one', kind: 'final', amount: 500000, due: '2026-12-17' }],
      receipts: [],
      versions: [],
      events: [
        {
          id: 'event-1',
          kind: 'note',
          title: 'Test',
          date: '2026-12-17',
          detail: '独立测试'.repeat(10000),
        },
      ],
    },
  ],
}
const password = 'fixture-passphrase-1'
const backupPassword = 'fixture-passphrase-2'

function temp(t) {
  const directory = mkdtempSync(join(tmpdir(), 'soloflow-vault-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}

async function fixture(t, call = () => assert.fail('unexpected Ollama request')) {
  const directory = temp(t)
  const dist = join(directory, 'public')
  mkdirSync(dist)
  writeFileSync(join(dist, 'index.html'), '<main>SoloFlow</main>')
  const server = createSoloFlow({ directory, dist, ollama: createOllama(call) })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const { address, port } = server.address()
  assert.equal(address, '127.0.0.1')
  const url = 'http://' + address + ':' + port
  async function api(path, body, expected = 200, headers = {}) {
    const result = await fetch(url + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'X-SoloFlow': '1', 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
    assert.equal(result.status, expected, path)
    assert.equal(result.headers.get('Cache-Control'), 'no-store')
    assert.equal(result.headers.get('Access-Control-Allow-Origin'), null)
    return result.json()
  }
  return { api, url }
}

test('Loopback API rejects cross-origin reads, DNS rebinding, form posts and static traversal', async (t) => {
  const { api, url } = await fixture(t)
  const page = await fetch(url + '/projects')
  assert.equal(await page.text(), '<main>SoloFlow</main>')
  assert.match(page.headers.get('Content-Security-Policy'), /connect-src 'self' blob:;/)
  assert.equal((await fetch(url + '/api/state')).status, 403)
  await api('state', undefined, 403, { Origin: 'https://unrelated.invalid' })
  await api('state', undefined, 403, { 'Sec-Fetch-Site': 'cross-site' })
  await api('save', { revision: 0, data }, 415, { 'Content-Type': 'text/plain' })
  const hostileHost = request(url + '/api/state', { headers: { Host: 'spoof.invalid', 'X-SoloFlow': '1' } })
  hostileHost.end()
  const [response] = await once(hostileHost, 'response')
  assert.equal(response.statusCode, 403)
  response.resume()
  assert.equal((await fetch(url + '/..%2Fsoloflow.sqlite')).status, 404)
  assert.equal((await fetch(url + '/soloflow.sqlite')).status, 404)
})

test('Workspace saves survive reopening and reject stale edits', (t) => {
  const directory = temp(t)
  const first = createVault(directory)
  assert.deepEqual(first.state(), { revision: 0, encrypted: false, locked: false, data: null })
  assert.equal(first.save({ revision: 0, data }).revision, 1)
  first.close()
  const second = createVault(directory)
  assert.throws(() => second.save({ revision: 0, data: {} }), /conflict/)
  assert.throws(() => second.save({ revision: 1, data: [] }), /invalid_data/)
  assert.deepEqual(second.state().data, data)
  second.close()
})

test('Lock blocks payload access and model requests, unlock authenticates', async (t) => {
  let contacted = false
  const { api } = await fixture(t, () => {
    contacted = true
  })
  await api('save', { revision: 0, data })
  await api('encrypt', { revision: 1, password: 'short' }, 400)
  const result = await api('encrypt', { revision: 1, password })
  assert.equal(result.encrypted, true)
  assert.equal(result.revision, 2)
  await api('save', { revision: 2, data })
  await api('save', { revision: 2, data }, 409)
  await api('lock', {})
  assert.deepEqual(await api('state'), { revision: 3, encrypted: true, locked: true, data: null })
  await api('save', { revision: 3, data }, 423)
  await api('backup', { password }, 423)
  await api('restore', { password }, 423)
  await api('models', undefined, 423)
  await api('generate', { model: 'demo', prompt: 'test' }, 423)
  assert.equal(contacted, false)
  await api('unlock', { password: backupPassword }, 400)
  assert.equal((await api('state')).data, null)
  assert.deepEqual((await api('unlock', { password })).data, data)
})

test('Encrypted SQLite main file has no test markers after migration; restart locks and tamper fails closed', (t) => {
  const directory = temp(t)
  const file = join(directory, 'soloflow.sqlite')
  const vault = createVault(directory)
  vault.save({ revision: 0, data })
  assert.ok(readFileSync(file).includes(sentinel))
  vault.encrypt({ revision: 1, password })
  vault.close()
  for (const name of readdirSync(directory)) {
    const bytes = readFileSync(join(directory, name))
    for (const marker of [sentinel, password, '独立测试']) assert.ok(!bytes.includes(marker))
  }
  const reopened = createVault(directory)
  assert.equal(reopened.state().locked, true)
  assert.deepEqual(reopened.unlock({ password }).data, data)
  reopened.close()
  const db = new DatabaseSync(file)
  db.exec('UPDATE workspace SET revision = revision + 1')
  db.close()
  const modified = createVault(directory)
  assert.throws(() => modified.unlock({ password }), /invalid_password/)
  assert.equal(modified.state().data, null)
  modified.close()
})

test('Portable backup is encrypted and authenticated. Preview never replaces the target workspace.', (t) => {
  const source = createVault(temp(t))
  source.save({ revision: 0, data })
  source.encrypt({ revision: 1, password })
  const backup = source.backup({ password: backupPassword })
  source.close()
  for (const marker of [sentinel, password, backupPassword])
    assert.ok(!JSON.stringify(backup).includes(marker))
  const target = createVault(temp(t))
  const bytes = Buffer.from(backup.payload, 'base64')
  bytes[bytes.length - 1] ^= 1
  const tampered = { ...backup, payload: bytes.toString('base64') }
  assert.throws(() => target.restore({ backup, password }), /invalid_backup/)
  assert.throws(() => target.restore({ backup: tampered, password: backupPassword }), /invalid_backup/)
  const preview = target.restore({ backup, password: backupPassword })
  assert.deepEqual(preview.data, data)
  assert.equal(target.state().revision, 0)
  assert.deepEqual(target.save({ revision: 0, data: preview.data }).data, data)
  target.close()
})

test('Ollama transport fixture excludes cloud tags and renamed remotes before passing a prompt', async (t) => {
  const calls = []
  const { api } = await fixture(t, (path, body) => {
    calls.push({ path, body })
    if (path === '/api/tags')
      return {
        models: [
          { name: 'example:cloud' },
          { name: 'big:1b-cloud' },
          { name: 'alias', remote_host: 'remote' },
          { name: 'another', remote_model: 'LLM' },
          { name: 'unverified' },
          { name: 'local:2b' },
        ],
      }
    if (path === '/api/show')
      return body.model === 'unverified'
        ? { capabilities: ['completion'], remote_host: 'remote' }
        : { capabilities: ['completion'] }
    if (path === '/api/generate') return { done: true, response: 'test-only transport fixture' }
    assert.fail('unexpected API path')
  })
  await api('state')
  await api('save', { revision: 0, data })
  assert.equal(calls.length, 0)
  assert.deepEqual((await api('models')).models, ['unverified', 'local:2b'])
  for (const model of ['example:cloud', 'alias', 'unverified', 'missing']) {
    await api('generate', { model, prompt: sentinel }, 400)
  }
  assert.ok(!JSON.stringify(calls).includes(sentinel))
  const output = await api('generate', {
    model: 'local:2b',
    prompt: sentinel,
    json: true,
    url: 'https://unused.invalid/',
  })
  assert.equal(output.response, 'test-only transport fixture')
  const last = calls.at(-1)
  assert.equal(last.path, '/api/generate')
  assert.equal(last.body.prompt, sentinel)
  assert.equal(last.body.format, 'json')
  assert.ok(!('url' in last.body))
})
