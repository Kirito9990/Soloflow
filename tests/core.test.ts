import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_CENTS,
  parseMoney,
  shift,
  days,
  today,
  paid,
  outstanding,
  remaining,
  overdue,
  progress,
  activeContract,
  risks,
  draft,
  validateState,
} from '../src/domain.ts'
import { demo, blank } from '../src/seed.ts'
import type { Project } from '../src/types.ts'

const day = '2026-12-17'
const video = () => demo(day).projects[0]

test('decimal amounts use integer fen, including tiny amounts and the configured upper bound', () => {
  assert.equal(parseMoney(' 0.01 '), 1)
  assert.equal(parseMoney('0.10') + parseMoney('0.20'), 30)
  assert.equal(parseMoney('10.03'), 1003)
  assert.equal(parseMoney('1,200.5'), 120050)
  assert.equal(parseMoney('0'), 0)
  assert.equal(parseMoney('10000000000'), MAX_CENTS)
  for (const bad of ['1.005', '1..2', '', '1e2', '1,2', '-3', 'NaN', 'Infinity', '10000000000.01']) {
    assert.throws(() => parseMoney(bad), RangeError, bad)
  }
})

test('calendar arithmetic handles leap years, daylight-saving changes and year boundaries', () => {
  assert.match(today(), /^\d{4}-\d{2}-\d{2}$/)
  assert.equal(shift('2024-03-01', -1), '2024-02-29')
  assert.equal(shift('2026-12-31', 1), '2027-01-01')
  assert.equal(days('2026-03-07', '2026-03-09'), 2)
  assert.equal(days('2026-11-02', '2026-10-31'), -2)
  assert.throws(() => shift('2026-02-29', 0), RangeError)
  assert.throws(() => days('2026-1-1', day), RangeError)
})

test('video demo keeps exact source evidence and flags a 7-day delay and the third request', () => {
  const state = demo(day)
  assert.ok(validateState(state))
  assert.ok(validateState(blank()))
  const project = state.projects[0]
  assert.equal(project.amount, 500000)
  assert.equal(paid(project), 200000)
  assert.equal(outstanding(project), 300000)
  assert.equal(overdue(project, day), 300000)
  assert.equal(progress(project), 75)
  const source = activeContract(project)!
  assert.equal(source.text, Buffer.from(source.original!.base64, 'base64').toString('utf8'))
  const list = risks(project, day, 'zh')
  assert.deepEqual(
    list.map((r) => r.kind),
    ['overdue', 'revision'],
  )
  assert.match(list[0].title, /逾期 7 天/)
  assert.match(list[0].quote, /2026-12-10/)
  assert.match(list[1].reason, /3 次/)
  assert.match(list[1].quote, /2 次/)
  assert.ok(list.every((r) => r.quote.length && source.text.includes(r.quote) && r.suggestion.length))
})

test('payment reminders start within three days, stay current through the due date and end at full payment', () => {
  const p = video()
  const final = p.installments[1]
  p.tasks = []
  assert.equal(progress(p), 100)
  assert.equal(risks(p, shift(final.due, -4), 'en').length, 0)
  assert.equal(risks(p, shift(final.due, -3), 'en')[0].kind, 'upcoming')
  assert.match(risks(p, final.due, 'en')[0].title, /due today/)
  assert.equal(overdue(p, final.due), 0)
  assert.match(risks(p, shift(final.due, 1), 'en')[0].title, /1 day$/)
  p.receipts.push({ id: 'part', installmentId: final.id, amount: 100001, date: day, note: '部分到账' })
  assert.equal(remaining(p, final), 199999)
  assert.equal(overdue(p, day), 199999)
  const copy = draft(p, risks(p, day, 'zh')[0], 'reminder', 'zh')
  assert.ok(copy.includes('¥1,999.99') && copy.includes(final.due) && copy.includes(p.client))
  p.receipts.push({ id: 'rest', installmentId: final.id, amount: 199999, date: day, note: '' })
  assert.equal(remaining(p, final), 0)
  assert.equal(overdue(p, day), 0)
  assert.equal(outstanding(p), 0)
  assert.deepEqual(risks(p, day, 'zh'), [])
  assert.ok(validateState({ ...blank(), projects: [p] }))
})

test('a milestone has its own balance, date and reminder independently of the final installment', () => {
  const p = video()
  const stage = { id: 'stage', kind: 'stage' as const, amount: 120000, due: shift(day, 2) }
  p.installments.push(stage)
  p.installments[1].amount -= stage.amount
  p.receipts.push({ id: 'partial', installmentId: stage.id, amount: 50000, date: day, note: '' })
  assert.ok(validateState({ ...blank(), projects: [p] }))
  assert.equal(overdue(p, day), 180000)
  assert.equal(outstanding(p), 250000)
  const item = risks(p, day, 'en').find((r) => r.installmentId === stage.id)!
  assert.equal(item.kind, 'upcoming')
  assert.equal(item.quote, '')
  assert.match(draft(p, item, 'reminder', 'en'), /Milestone payment of ¥700/)
})

test('only the newest confirmed version controls revisions; drafts and unknown limits do not override evidence', () => {
  const p = video()
  const first = p.versions[0]
  const latest = {
    ...first,
    id: 'v2',
    text: 'Allowance set separately.',
    confirmed: false,
    terms: { ...first.terms, revisions: 3 },
  }
  p.versions.push(latest)
  assert.equal(activeContract(p), first)
  assert.equal(risks(p, day, 'en').filter((r) => r.kind === 'revision').length, 1)
  latest.confirmed = true
  assert.equal(activeContract(p), latest)
  assert.deepEqual(
    risks(p, day, 'en').map((r) => r.kind),
    ['overdue'],
  )
  latest.terms.revisions = -1
  assert.deepEqual(
    risks(p, day, 'en').map((r) => r.kind),
    ['overdue'],
  )
  latest.terms.revisions = 0
  const revision = risks(p, day, 'en').find((r) => r.kind === 'revision')!
  assert.equal(revision.quote, '')
  assert.equal(first.terms.revisions, 2)
  p.versions = []
  assert.deepEqual(
    risks(p, day, 'en').map((r) => r.kind),
    ['overdue'],
  )
})

test('scope alerts use task classification and written approval independently of completion', () => {
  const p = video()
  const work = {
    id: 'more',
    kind: 'extra' as const,
    title: 'Extra cut',
    date: day,
    done: true,
    approved: false,
  }
  p.tasks.push(work, { ...work, id: 'request', kind: 'request' }, { ...work, id: 'normal', kind: 'task' })
  assert.deepEqual(
    risks(p, day, 'en').filter((r) => r.taskId === 'normal'),
    [],
  )
  const alerts = risks(p, day, 'en').filter((r) => ['extra', 'request'].includes(r.kind))
  assert.equal(alerts.length, 2)
  assert.ok(alerts.every((r) => r.quote.includes(p.versions[0].terms.scope)))
  work.approved = true
  assert.equal(
    risks(p, day, 'zh').some((r) => r.kind === 'extra'),
    false,
  )
  assert.equal(
    risks(p, day, 'zh').some((r) => r.kind === 'request'),
    true,
  )
})

test('draft generation includes a specific change and fee without mutating original records', () => {
  const p = video()
  const original = structuredClone(p)
  const risk = risks(p, day, 'en').find((r) => r.kind === 'revision')!
  const addendum = draft(p, risk, 'supplement', 'zh', 58050)
  for (const value of ['补充协议', p.client, p.name, 'V1', p.tasks.at(-1)!.title, '¥580.50']) {
    assert.ok(addendum.includes(value))
  }
  assert.match(draft(p, risk, 'message', 'en'), /to be agreed/)
  assert.match(draft(p, risk, 'message', 'zh', 0), /¥0/)
  assert.deepEqual(p, original)
})

test('invalid backups cannot introduce malformed fields, duplicated IDs, broken references or overpayment', () => {
  const corrupt: Array<(p: Project) => void> = [
    (p) => p.tasks.push(p.tasks[0]),
    (p) => (p.deadline = '2026-02-29'),
    (p) => (p.amount = 0),
    (p) => (p.amount += 0.01),
    (p) => p.installments[1].amount--,
    (p) => (p.receipts[0].installmentId = 'missing'),
    (p) => p.receipts[0].amount++,
    (p) => (p.receipts[0].amount = -1),
    (p) => (p.versions[0].original!.base64 = '@@@@'),
    (p) => (p.versions[0].terms.revisions = -2),
    (p) => (p.versions[0].terms.due = 'tomorrow'),
    (p) => (p.events[0].attachment = { name: 'oversize', base64: 'a'.repeat(8 * 1024 * 1024 + 4) }),
  ]
  for (const mutate of corrupt) {
    const p = video()
    mutate(p)
    assert.equal(validateState({ ...blank(), projects: [p] }), false, String(mutate))
  }
  for (const bad of [
    null,
    [],
    'hello',
    { schema: 2 },
    { ...blank(), projects: [null] },
    { ...blank(), projects: [video(), null] },
  ]) {
    assert.equal(validateState(bad), false)
  }
})

test('written approval resolves only the logged overage and a subsequent request reopens the alert', () => {
  const p = video()
  p.tasks.at(-1)!.approved = true
  assert.equal(
    risks(p, day, 'en').some((r) => r.kind === 'revision'),
    false,
  )
  p.tasks.push({ id: 'fourth', kind: 'revision', done: false, title: 'Fourth request', date: day })
  assert.equal(risks(p, day, 'en').find((r) => r.kind === 'revision')?.taskId, 'fourth')
  assert.equal(p.versions[0].terms.revisions, 2)
})

test('task hints surface exclusions and explicit requests without interpreting vague titles', async () => {
  const { suggestTaskKind } = await import('../src/domain.ts')
  assert.equal(suggestTaskKind('追加拍摄素材', '仅剪辑，不包含拍摄素材。'), 'extra')
  assert.equal(suggestTaskKind('新增横版', ''), 'request')
  assert.equal(suggestTaskKind('第二次修改', ''), 'revision')
  assert.equal(suggestTaskKind('Prepare subtitles', 'Scope excludes subtitles.'), 'extra')
  assert.equal(suggestTaskKind('剪辑短片', '剪辑短片'), undefined)
})
