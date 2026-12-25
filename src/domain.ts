import type {
  Attachment,
  Installment,
  Kind,
  Lang,
  Project,
  Risk,
  State,
  Version,
  TaskKind,
} from './types.ts'

export const MAX_CENTS = 1_000_000_000_000

// Convert a decimal input directly to integral fen, without rounding a floating point price.
export function parseMoney(input: string): number {
  const raw = input.trim()
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(raw)) {
    throw new RangeError('金额最多保留两位小数 / Use up to two decimal places')
  }
  const [units, fraction = ''] = raw.replaceAll(',', '').split('.')
  const amount = Number(units + fraction.padEnd(2, '0'))
  if (amount > MAX_CENTS) throw new RangeError('金额过大 / Amount too large')
  return amount
}

function validDate(value: string): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000'))
    return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function today(): string {
  const d = new Date()
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}

// ISO calendar days are counted from UTC midnights so DST never adds or removes a day.
function midnight(date: string): number {
  if (!validDate(date)) throw new RangeError('日期无效 / Invalid date')
  return Date.parse(date)
}

const DAY = 86_400_000
export function shift(date: string, count: number): string {
  const result = new Date(midnight(date) + count * DAY).toISOString().slice(0, 10)
  if (!Number.isInteger(count) || !validDate(result)) throw new RangeError('日期无效 / Invalid date')
  return result
}

export function days(a: string, b: string): number {
  return (midnight(b) - midnight(a)) / DAY
}

export const paid = (p: Project) => p.receipts.reduce((n, r) => n + r.amount, 0)
export const outstanding = (p: Project) => p.amount - paid(p)
export const remaining = (p: Project, i: Installment) =>
  p.receipts.reduce((n, r) => (r.installmentId === i.id ? n - r.amount : n), i.amount)
export const overdue = (p: Project, date: string) =>
  p.installments.reduce((n, i) => (i.due < date ? n + remaining(p, i) : n), 0)
export const progress = (p: Project) =>
  p.tasks.length
    ? Math.round((100 * p.tasks.filter((t) => t.done).length) / p.tasks.length)
    : p.phase === 'closed' || p.phase === 'delivered'
      ? 100
      : 0
export const activeContract = (p: Project): Version | undefined => p.versions.findLast((v) => v.confirmed)

function money(amount: number): string {
  return '¥' + (amount / 100).toLocaleString('en-US', { minimumFractionDigits: amount % 100 ? 2 : 0 })
}

function paymentName(kind: Kind, lang: Lang): string {
  return lang === 'zh'
    ? { deposit: '预付款', stage: '阶段款', final: '尾款' }[kind]
    : { deposit: 'Deposit', stage: 'Milestone payment', final: 'Balance' }[kind]
}

// Return verbatim substrings only. Never reconstruct a quotation from an extracted field.
function quote(v: Version | undefined, match: RegExp, preferred = ''): string {
  if (!v) return ''
  const clauses = v.text
    .split(/[\n\r]+|(?<=[。；;])/)
    .map((s) => s.trim())
    .filter((s) => s && match.test(s))
  const clause = (preferred && clauses.find((s) => s.includes(preferred))) || clauses[0]
  if (!clause) return ''
  const start = Math.max(0, clause.search(match) - 60)
  return clause.slice(start, start + 300)
}

function paymentQuote(v: Version | undefined, i: Installment): string {
  const match = {
    deposit: /预付款|首款|定金|订金|deposit|advance payment/i,
    stage: /阶段款|进度款|milestone|instal+ment/i,
    final: /付款期限|付款日期|尾款|结清|付清|payment (?:terms|deadline|due)|balance|final payment/i,
  }[i.kind]
  return quote(v, match, i.due)
}

export function risks(p: Project, date: string, lang: Lang): Risk[] {
  const zh = lang === 'zh'
  const v = activeContract(p)
  const list: Risk[] = []
  for (const i of p.installments) {
    const dueIn = days(date, i.due)
    const amount = remaining(p, i)
    if (dueIn > 3 || amount <= 0) continue
    const name = paymentName(i.kind, lang)
    const late = dueIn < 0
    const title = late
      ? zh
        ? `${name}逾期 ${-dueIn} 天`
        : `${name} overdue by ${-dueIn} day${dueIn === -1 ? '' : 's'}`
      : zh
        ? name + (dueIn === 0 ? '今日到期' : `将在 ${dueIn} 天后到期`)
        : name + (dueIn === 0 ? ' due today' : ` due in ${dueIn} day${dueIn === 1 ? '' : 's'}`)
    list.push({
      id: p.id + ':payment:' + i.id,
      kind: late ? 'overdue' : 'upcoming',
      installmentId: i.id,
      title,
      reason: zh
        ? `收款计划中，${name}应于 ${i.due} 结清，尚有 ${money(amount)} 未收。`
        : `The scheduled due date is ${i.due}. ${money(amount)} remains outstanding.`,
      quote: paymentQuote(v, i),
      suggestion: late
        ? zh
          ? '核对到账记录，向客户发送付款提醒并确认付款日期。'
          : 'Check receipts, send a reminder and request a payment date.'
        : zh
          ? '提前核对付款信息，提醒客户安排付款。'
          : 'Check payment details and remind the client of the due date.',
    })
  }

  // Count requests, including pending ones. No revision limit can be inferred from a draft.
  const limit = v?.terms.revisions ?? -1
  const revisions = p.tasks.filter((t) => t.kind === 'revision')
  // A paid change confirmed in writing remains part of the history.
  const unresolved = limit < 0 ? undefined : revisions.slice(limit).find((t) => !t.approved)
  if (unresolved) {
    list.push({
      id: p.id + ':revision',
      kind: 'revision',
      taskId: unresolved.id,
      title: zh ? '超出免费修改次数' : 'Revision limit exceeded',
      reason: zh
        ? `已收到 ${revisions.length} 次修改请求，合同约定免费修改 ${limit} 次，超出 ${revisions.length - limit} 次。`
        : `${revisions.length} revision requests exceed the confirmed allowance of ${limit} by ${revisions.length - limit}.`,
      quote: quote(v, /修改|修订|改稿|revisions?|rounds? of (?:edits|changes)/i),
      suggestion: zh
        ? '继续修改前，与客户确认额外费用和交付时间，记录补充约定。'
        : 'Confirm extra fees and timing with the client in writing before making further changes.',
    })
  }

  for (const t of p.tasks) {
    if (t.approved || (t.kind !== 'extra' && t.kind !== 'request')) continue
    const extra = t.kind === 'extra'
    const scope = v?.terms.scope
    list.push({
      id: p.id + ':scope:' + t.id,
      kind: t.kind,
      taskId: t.id,
      title: extra
        ? zh
          ? '超出服务范围'
          : 'Out-of-scope work'
        : zh
          ? '新增需求待确认'
          : 'New request to review',
      reason: zh
        ? `「${t.title}」已标记为${extra ? '范围外工作' : '新增需求'}，尚无书面确认记录。`
        : `“${t.title}” was tagged as ${extra ? 'out-of-scope work' : 'a new request'}. No written approval has been recorded.`,
      quote:
        quote(v, /服务范围|工作范围|服务内容|工作内容|scope|services to be provided/i, scope) ||
        (scope && v!.text.includes(scope) ? scope.slice(0, 300) : ''),
      suggestion: zh
        ? '核对原服务范围，确认新增工作量、报价和交付日期，保存书面回复。'
        : 'Review the original scope, agree on the work, fee and deadline, and save the written response.',
    })
  }
  return list
}

export function draft(
  p: Project,
  risk: Risk,
  type: 'supplement' | 'message' | 'reminder',
  lang: Lang,
  fee?: number,
): string {
  const zh = lang === 'zh'
  const greeting = zh ? `${p.client}，您好！` : `Hello ${p.client},`
  const i = p.installments.find((x) => x.id === risk.installmentId)
  if (type === 'reminder' || i) {
    const amount = money(i ? remaining(p, i) : outstanding(p))
    const name = i ? paymentName(i.kind, lang) : zh ? '款项' : 'Payment'
    const due = i ? (zh ? `，约定付款日为 ${i.due}` : `, due ${i.due}`) : ''
    return zh
      ? `${greeting}\n\n《${p.name}》的${name}尚有 ${amount} 未到账${due}。烦请确认付款安排和预计到账时间。如已付款，请提供转账凭证以便核对。谢谢！`
      : `${greeting}\n\nA quick reminder about “${p.name}”. ${name} of ${amount} is outstanding${due}. Please confirm the expected payment date. If already paid, could you share the transfer reference so I can reconcile it? Thank you!`
  }

  const v = activeContract(p)
  const change = p.tasks.find((t) => t.id === risk.taskId)?.title || risk.title
  const price = fee === undefined ? (zh ? '【待确认】' : '[to be agreed]') : money(fee)
  if (type === 'message') {
    const why =
      risk.kind === 'revision'
        ? risk.reason
        : zh
          ? '这项工作需要先核对服务范围。'
          : 'I’d like to check this change against the agreed scope.'
    return zh
      ? `${greeting}\n\n关于《${p.name}》的「${change}」，${why}本次额外报价为 ${price}，交付日期待协商。请书面确认工作内容、费用和时间后，我再安排制作。谢谢！`
      : `${greeting}\n\nRegarding “${change}” for “${p.name}”, ${why} The proposed fee is ${price}, with timing to be agreed. Please confirm the work, fee and timing in writing before I proceed. Thank you!`
  }

  const version = v ? `V${p.versions.indexOf(v) + 1} · ${v.date}` : zh ? '【待填写】' : '[to be specified]'
  return zh
    ? [
        `《${p.name}》补充协议（草稿）`,
        `委托方：${p.client}　服务方：【待填写】\n原合同版本：${version}`,
        `1. 本次新增工作为「${change}」。交付形式及验收标准由双方书面确认。`,
        `2. 新增费用为 ${price}，支付时间及方式为【待确认】。`,
        '3. 交付日期为【待确认】，本次包含【待确认】次修改。',
        '4. 以上变更经双方书面确认后执行，未涉及的事项沿用原合同约定。',
        '委托方确认：【待填写】　服务方确认：【待填写】\n日期：【待填写】',
      ].join('\n\n')
    : [
        `Draft addendum to “${p.name}”`,
        `Client: ${p.client}   Provider: [name]\nOriginal agreement: ${version}`,
        `1. Additional work covers “${change}”. Both parties will confirm deliverables and acceptance criteria in writing.`,
        `2. The proposed additional fee is ${price}. Payment date and method are [to be agreed].`,
        '3. Delivery is due [date] and includes [number] revision rounds.',
        '4. Work on these changes starts after both parties confirm them in writing. Other terms of the original agreement remain unchanged.',
        'Client confirmation: [name]   Provider confirmation: [name]\nDate: [date]',
      ].join('\n\n')
}

const text = (s: unknown): s is string => typeof s === 'string'
const filled = (s: unknown) => text(s) && s.trim().length > 0
const cents = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= MAX_CENTS
const optionalFlag = (v: unknown) => v === undefined || typeof v === 'boolean'

function validFile(file?: Attachment): boolean {
  if (file === undefined) return true
  if (!file || !filled(file.name) || !text(file.base64)) return false
  const raw = file.base64
  return (
    raw.length > 0 &&
    raw.length <= 8 * 1024 * 1024 &&
    raw.length % 4 === 0 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(raw)
  )
}

function records<T extends { id: string }>(rows: T[], check: (record: T) => boolean): boolean {
  if (!Array.isArray(rows)) return false
  const seen = new Set<string>()
  for (const row of rows) {
    if (!row || !filled(row.id) || seen.has(row.id) || !check(row)) return false
    seen.add(row.id)
  }
  return true
}

function validVersion(v: Version): boolean {
  const t = v.terms
  return (
    validDate(v.date) &&
    typeof v.confirmed === 'boolean' &&
    ['import', 'manual', 'template', 'ollama'].includes(v.source) &&
    filled(v.text) &&
    v.text.length <= 200_000 &&
    validFile(v.original) &&
    !!t &&
    text(t.scope) &&
    text(t.delivery) &&
    cents(t.amount) &&
    Number.isSafeInteger(t.revisions) &&
    t.revisions >= -1 &&
    (t.due === '' || validDate(t.due))
  )
}

function validProject(p: Project): boolean {
  if (
    !filled(p.name) ||
    !filled(p.client) ||
    !cents(p.amount) ||
    p.amount <= 0 ||
    !validDate(p.deadline) ||
    !['active', 'review', 'delivered', 'closed'].includes(p.phase) ||
    !optionalFlag(p.demo) ||
    (p.icon !== undefined && (!Number.isSafeInteger(p.icon) || p.icon < 0))
  )
    return false

  // Validate each payment against its own installment. A balanced project total alone is insufficient.
  const balances = new Map<string, number>()
  let total = 0
  if (
    !records(p.installments, (i) => {
      if (
        !validDate(i.due) ||
        !['deposit', 'stage', 'final'].includes(i.kind) ||
        !cents(i.amount) ||
        !i.amount
      )
        return false
      balances.set(i.id, i.amount)
      total += i.amount
      return total <= p.amount
    }) ||
    total !== p.amount
  )
    return false

  return (
    records(p.receipts, (r) => {
      const balance = balances.get(r.installmentId)
      if (
        balance === undefined ||
        !cents(r.amount) ||
        !r.amount ||
        r.amount > balance ||
        !text(r.note) ||
        !validDate(r.date)
      )
        return false
      balances.set(r.installmentId, balance - r.amount)
      return true
    }) &&
    records(
      p.tasks,
      (t) =>
        filled(t.title) &&
        validDate(t.date) &&
        ['task', 'revision', 'extra', 'request'].includes(t.kind) &&
        typeof t.done === 'boolean' &&
        optionalFlag(t.approved),
    ) &&
    records(p.versions, validVersion) &&
    records(
      p.events,
      (e) =>
        filled(e.title) &&
        text(e.detail) &&
        validDate(e.date) &&
        validFile(e.attachment) &&
        [
          'project',
          'contract',
          'task',
          'delivery',
          'feedback',
          'payment',
          'draft',
          'note',
          'acceptance',
        ].includes(e.kind),
    )
  )
}

export function validateState(value: unknown): value is State {
  if (!value || typeof value !== 'object') return false
  const state = value as Partial<State>
  return (
    state.schema === 1 &&
    text(state.model) &&
    Array.isArray(state.projects) &&
    records(state.projects, validProject)
  )
}

// A hint in the task form only. Users confirm the category before the rules run.
export function suggestTaskKind(title: string, scope: string): TaskKind | undefined {
  const folded = title.trim().normalize('NFKC').toLowerCase()
  if (!folded) return
  const exclusions = scope
    .normalize('NFKC')
    .toLowerCase()
    .matchAll(
      /(?:不包含?|不含|不包括|不提供|另计费用[：:]?|excludes?\s+|does not include\s+)([^。，,；;.!！\n]+)/g,
    )
  for (const [, clause] of exclusions) {
    const items = clause.split(/、|及|和|与|\band\b|\bor\b/i).map((s) => s.trim())
    if (items.some((s) => s.length >= 2 && folded.includes(s))) return 'extra'
  }
  if (/超出.{0,5}范围|范围外|out[ -]of[ -]scope/i.test(folded)) return 'extra'
  if (/新增|追加|额外|加做|另做|new request|additional|extra /i.test(folded)) return 'request'
  if (/修改|改稿|修订|返工|\brevision|\brevise\b/i.test(folded)) return 'revision'
}
