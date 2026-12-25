import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { draftContract, extractTerms, parseExtraction, syncContractTerms } from '../src/contract.ts'
import type { Project } from '../src/types.ts'
import { importContract, readAttachment } from '../src/importer.ts'

const fixture = readFileSync(new URL('../examples/video-editing.txt', import.meta.url))

test('TXT import retains the original UTF-8 bytes and extracts the five demo terms', async () => {
  const file = new File([fixture], '剪辑.TXT')
  const { text, original } = await importContract(file)
  assert.equal(original.name, file.name)
  assert.deepEqual(Buffer.from(original.base64, 'base64'), fixture)
  assert.deepEqual(extractTerms(text), {
    amount: 500_000,
    revisions: 2,
    due: '2026-12-10',
    scope: '剪辑一支 90 秒品牌宣传片，含调色、字幕与混音。',
    delivery: '交付一版 4K 横屏 MP4 成片。',
  })
})

test('multichunk attachment encoding does not modify bytes', async () => {
  const bytes = Buffer.alloc(72_931, 0xff)
  const file = new File([bytes], 'demo.png')
  const result = await readAttachment(file)
  assert.equal(result.base64, bytes.toString('base64'))
})

test('invalid file type, unsafe size, empty text and malformed encoding return localized errors', async () => {
  await assert.rejects(importContract(new File([fixture], 'test.exe')), /PDF/)
  await assert.rejects(importContract(new File(['  '], 'test.txt'), 'en'), /OCR/)
  await assert.rejects(importContract(new File([Buffer.from([0xff])], 'test.txt'), 'en'), /UTF-8/)
  await assert.rejects(importContract(new File(['a'.repeat(200_001)], 'test.txt')), /20 万/)
  await assert.rejects(readAttachment(new File([Buffer.alloc(6 * 1024 * 1024 + 1)], 'test.png')), /6 MiB/)
})

test('rule extraction handles decimal CNY and does not mistake a deposit for the contract value', () => {
  assert.equal(extractTerms('预付款￥2,000.00，合同总金额为人民币 5,123.09 元。').amount, 512_309)
  assert.equal(extractTerms('合同总价：￥０．０１').amount, 1)
  for (const text of [
    '预付款500元，尾款3000元。',
    '合同金额：¥1,23.4',
    '合同金额：2.354',
    '合同金额：3万元',
    '合同金额：-20',
    'Contract amount: USD 32',
    'Total: 100 USD',
    'Deposit amount: 200 CNY',
    '合同金额：9999999999999999元',
  ])
    assert.equal(extractTerms(text).amount, 0, text)
})

test('payment deadline uses explicit valid final dates and does not infer from relative conditions', () => {
  assert.equal(extractTerms('预付款 2026-11-28，尾款于 2026年12月3日 付清。').due, '2026-12-03')
  assert.equal(extractTerms('交付日期：2026-11-28\n付款期限：\n2028/2/29').due, '2028-02-29')
  assert.equal(extractTerms('交付日期：2026-11-28\n尾款验收后五天内付清。').due, '')
  assert.equal(extractTerms('2026-10-12交付，尾款验收后五天内付清。').due, '')
  assert.equal(extractTerms('定金付款期限：2026-12-01。尾款：2026-02-29').due, '')
})

test('revision allowances handle Chinese numerals, missing values and explicit zero', () => {
  assert.equal(extractTerms('合同内含两次免费修改。').revisions, 2)
  assert.equal(extractTerms('免费修改十一轮。').revisions, 11)
  assert.equal(extractTerms('免费修改次数：0').revisions, 0)
  assert.equal(extractTerms('本次不包含免费修改。').revisions, 0)
  assert.equal(extractTerms('客户提出第三次修改。').revisions, -1)
  assert.equal(extractTerms('不限修改次数。').revisions, -1)
})

test('English contracts include exact scope, deliverables and numbers', () => {
  const text =
    'Scope of work: Edit raw footage. Deliverables: One MP4 file.\n' +
    'Contract value: CNY 1,259.05\nIncludes two rounds of free revisions.\nFinal payment due 2027-02-01.'
  assert.deepEqual(extractTerms(text), {
    scope: 'Edit raw footage.',
    delivery: 'One MP4 file.',
    amount: 125_905,
    revisions: 2,
    due: '2027-02-01',
  })
})

test('both template languages round-trip agreed values and leave unconfirmed fields blank', () => {
  const input = {
    client: 'Demo',
    project: 'Video',
    requirements: 'Cut a short reel',
    amount: 123_456,
    deadline: '2026-12-07',
  }
  for (const lang of ['en', 'zh'] as const) {
    const basic = { scope: input.requirements, amount: input.amount, delivery: '', revisions: -1, due: '' }
    assert.deepEqual(extractTerms(draftContract(input, lang)), basic)
    const extra = { revisions: 2, due: '2026-12-10' }
    assert.deepEqual(extractTerms(draftContract({ ...input, ...extra }, lang)), { ...basic, ...extra })
  }
})

test('model quote parser rejects invented evidence and never trusts model-supplied numbers', () => {
  const text = 'Provide one video. Contract amount: CNY 250.\n1 free revision'
  const response = JSON.stringify({
    scope: 'Provide one video.',
    delivery: 'Made up',
    amount: 53,
    revisions: 100,
    due: '2026-01-02',
  })
  assert.deepEqual(parseExtraction(response, text), {
    scope: 'Provide one video.',
    delivery: '',
    due: '',
    amount: 25_000,
    revisions: 1,
  })
  assert.throws(() => parseExtraction('{"scope":"unknown phrase"}', text, 'en'), /source/)
  assert.throws(() => parseExtraction('x', text), /原文/)
})

test('opt-in payment plan update preserves deposits, receipts and the input project', () => {
  const project: Project = {
    id: 'test',
    name: 'Video',
    client: 'Demo',
    phase: 'active',
    amount: 500_000,
    deadline: '2026-12-01',
    versions: [],
    events: [],
    tasks: [],
    installments: [
      { id: 'a', kind: 'deposit', due: '2026-11-01', amount: 200_000 },
      { id: 'b', kind: 'final', due: '2026-12-01', amount: 300_000 },
    ],
    receipts: [
      { id: '1', installmentId: 'a', date: '2026-11-01', amount: 200_000, note: '' },
      { id: '2', installmentId: 'b', date: '2026-12-02', amount: 50_000, note: '' },
    ],
  }
  const terms = extractTerms('合同金额：5,500 元。尾款期限：2026-12-10')
  const next = syncContractTerms(project, terms)!
  assert.equal(next.amount, 550_000)
  assert.deepEqual(next.installments[0], project.installments[0])
  assert.deepEqual(next.installments[1], { id: 'b', kind: 'final', amount: 350_000, due: '2026-12-10' })
  assert.deepEqual(next.receipts, project.receipts)
  assert.equal(project.installments[1].amount, 300_000)
  assert.equal(syncContractTerms(project, { ...terms, amount: 230_000 }), null)
  assert.equal(syncContractTerms({ ...project, installments: [] }, terms), null)
  project.receipts[1].amount = 300_000
  assert.equal(syncContractTerms(project, terms), null)
})
