import { useState, useRef } from 'react'
import {
  ArrowDownToLine,
  ChevronRight,
  FileText,
  FileUp,
  Pencil,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react'
import {
  cny,
  Empty,
  errorText,
  Field,
  Mark,
  Modal,
  money,
  original,
  pretty,
  ProjectSelect,
  useApp,
  type Translator,
} from './shared'
import type { Attachment, Project, Terms, Version } from './types'
import { Heading, NewProject } from './Dashboard'
import { activeContract, parseMoney } from './domain'
import {
  draftContract,
  draftPrompt,
  extractTerms,
  extractionPrompt,
  parseExtraction,
  syncContractTerms,
} from './contract'
import { event, uid } from './seed'
import { printDocument } from './print'

function sourceLabel(v: Pick<Version, 'source'>, t: Translator) {
  return {
    template: t('本地模板', 'Template'),
    import: t('文件导入', 'Imported'),
    manual: t('手动编辑', 'Manual'),
    ollama: 'Ollama',
  }[v.source]
}

function Status({ p, v }: { p: Project; v: Version }) {
  const { t } = useApp()
  const current = activeContract(p) === v
  return (
    <span className={'tag ' + (current ? 'active' : v.confirmed ? 'closed' : 'review')}>
      <i />
      {current ? t('当前生效', 'Active') : v.confirmed ? t('历史版本', 'Previous') : t('草稿', 'Draft')}
    </span>
  )
}

export function Contracts() {
  const { t, state, open } = useApp()
  const [q, search] = useState(''),
    [filter, set] = useState('')
  const list = state.projects
    .flatMap((p) => p.versions.map((v, i) => ({ p, v, i })).reverse())
    .filter(
      ({ p, v }) =>
        (!filter ||
          (filter === 'draft' && !v.confirmed) ||
          (filter === 'active' && activeContract(p) === v)) &&
        [p.name, p.client, v.original?.name, v.text].some((s) =>
          s?.toLowerCase().includes(q.trim().toLowerCase()),
        ),
    )
    .sort((a, b) => b.v.date.localeCompare(a.v.date))
  return (
    <>
      <Heading
        actions={
          state.projects.length ? (
            <>
              <button className="btn" onClick={() => open({ type: 'contract', item: 'import' })}>
                <FileUp size={16} />
                {t('导入合同', 'Import contract')}
              </button>
              <button className="btn primary" onClick={() => open({ type: 'contract' })}>
                <Plus size={17} />
                {t('新建合同', 'New contract')}
              </button>
            </>
          ) : (
            <NewProject />
          )
        }
      >
        {t('合同管理', 'Contracts')}
      </Heading>
      <div className="row wrap">
        <div className="query">
          <Search size={17} />
          <input
            value={q}
            onChange={(e) => search(e.target.value)}
            placeholder={t('搜索合同、项目或客户', 'Contract, project or client')}
          />
        </div>
        <select
          className="inline"
          aria-label={t('合同状态', 'Contract status')}
          value={filter}
          onChange={(e) => set(e.target.value)}
        >
          <option value="">{t('全部版本', 'All versions')}</option>
          <option value="active">{t('当前生效', 'Active')}</option>
          <option value="draft">{t('草稿', 'Drafts')}</option>
        </select>
      </div>
      <section className="panel table">
        {!state.projects.length ? (
          <Empty>{t('先创建项目，再关联服务合同。', 'Create a project to attach a contract.')}</Empty>
        ) : !list.length ? (
          <Empty />
        ) : (
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {[
                    t('关联项目', 'Project'),
                    t('版本', 'Version'),
                    t('来源', 'Source'),
                    t('合同金额', 'Amount'),
                    t('付款期限', 'Payment due'),
                    t('保存日期', 'Saved'),
                    t('状态', 'Status'),
                    '',
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.map(({ p, v, i }) => (
                  <tr
                    key={v.id}
                    className="selectable"
                    onClick={() => open({ type: 'version', id: p.id, item: v.id })}
                  >
                    <td>
                      <button className="pname">
                        <Mark p={p} />
                        <strong>{p.name}</strong>
                      </button>
                    </td>
                    <td>V{i + 1}</td>
                    <td>{sourceLabel(v, t)}</td>
                    <td className="num">{v.terms.amount ? money(v.terms.amount) : '—'}</td>
                    <td>{pretty(v.terms.due) || '—'}</td>
                    <td>{pretty(v.date)}</td>
                    <td>
                      <Status p={p} v={v} />
                    </td>
                    <td>
                      <ChevronRight size={16} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}

export function VersionList({ p }: { p: Project }) {
  const { t, open } = useApp()
  if (!p.versions.length) return <Empty>{t('还没有合同', 'No contract yet')}</Empty>
  return p.versions
    .map((v, i) => (
      <button
        key={v.id}
        className="row listrow"
        style={{ width: '100%', textAlign: 'left' }}
        onClick={() => open({ type: 'version', id: p.id, item: v.id })}
      >
        <FileText size={18} />
        <span className="grow">
          <strong>
            V{i + 1} · {sourceLabel(v, t)}
          </strong>
          <small>
            {pretty(v.date)}
            {v.terms.amount ? ' · ' + money(v.terms.amount) : ''}
          </small>
        </span>
        <Status p={p} v={v} />
        <ChevronRight size={16} />
      </button>
    ))
    .reverse()
}

function VersionDetail({ p, v }: { p: Project; v: Version }) {
  const { t, lang, open } = useApp()
  const title = p.name + ' · V' + (p.versions.indexOf(v) + 1)
  const fields = v.terms
  return (
    <Modal title={title} wide>
      <div className="stack">
        <div className="row wrap">
          <Status p={p} v={v} />
          <span className="muted">
            {p.client} · {sourceLabel(v, t)} · {pretty(v.date)}
          </span>
        </div>
        <div className="row wrap">
          <button
            type="button"
            className="btn primary"
            onClick={() => open({ type: 'contract', id: p.id, item: v.id })}
          >
            <Pencil size={15} />
            {t('编辑为新版本', 'Edit as new version')}
          </button>
          <button type="button" className="btn" onClick={() => printDocument(title, v.text, lang)}>
            <FileText size={16} />
            {t('打印 / 另存为 PDF', 'Print / Save as PDF')}
          </button>
          {v.original && (
            <button
              type="button"
              className="btn"
              title={v.original.name}
              onClick={() => original(v.original!)}
            >
              <ArrowDownToLine size={16} />
              {t('下载原件', 'Download original')}
            </button>
          )}
        </div>
        <div className="hint" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {[
            t('服务范围', 'Scope') + ' · ' + (fields.scope || '—'),
            t('交付标准', 'Delivery') + ' · ' + (fields.delivery || '—'),
            t('合同金额', 'Amount') + ' · ' + (fields.amount ? money(fields.amount) : '—'),
            t('免费修改次数', 'Included revisions') +
              ' · ' +
              (fields.revisions < 0 ? '—' : fields.revisions),
            t('付款期限', 'Payment due') + ' · ' + (pretty(fields.due) || '—'),
          ].join('\n')}
        </div>
        <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.8, overflowWrap: 'anywhere' }}>{v.text}</div>
      </div>
    </Modal>
  )
}

type Editor = { text: string; terms: Terms; source: Version['source']; original?: Attachment }
type Mode = 'import' | 'draft' | 'manual'
function ContractEditor({ initial, base }: { initial: Project; base?: Version }) {
  const { state, modal, lang, t, update, ai, notice, date } = useApp()
  const [projectId, select] = useState(initial.id)
  const p = state.projects.find((p) => p.id === projectId)!
  const [mode, choose] = useState<Mode>(modal?.item === 'import' ? 'import' : 'draft')
  const [doc, setDoc] = useState<Editor | undefined>(
    base && { text: base.text, terms: base.terms, source: 'manual' },
  )
  const [working, wait] = useState('')
  const [requirements, describe] = useState('')
  const [rounds, setRounds] = useState('')
  const [confirm, check] = useState(false),
    [sync, link] = useState(false)
  const [fee, price] = useState(cny(base?.terms.amount || 0))
  const [stale, changed] = useState(false)
  const upload = useRef<HTMLInputElement>(null)
  const final = p.installments.find((i) => i.kind === 'final')
  const input = {
    project: p.name,
    client: p.client,
    amount: p.amount,
    deadline: p.deadline,
    requirements,
    revisions: rounds ? Number(rounds) : undefined,
    due: final?.due,
  }
  const disabled = !!working
  async function run(label: string, fn: () => Promise<void>) {
    wait(label)
    try {
      await fn()
    } catch (e) {
      notice(errorText(e, t), true)
    } finally {
      wait('')
    }
  }
  function start(text: string, source: Version['source'], original?: Attachment) {
    const terms = extractTerms(text)
    price(cny(terms.amount))
    setDoc({ text, terms, source, original })
  }
  function suggest(local: boolean) {
    if (!requirements.trim()) return notice(t('请填写服务需求。', 'Enter your service requirements.'), true)
    if (rounds && !/^\d{1,3}$/.test(rounds))
      return notice(t('请输入 0 至 999 的整数。', 'Use a whole number from 0 to 999.'), true)
    if (!local) return start(draftContract(input, lang), 'template')
    void run(t('Ollama 正在起草…', 'Drafting with Ollama…'), async () =>
      start(await ai(draftPrompt(input, lang)), 'ollama'),
    )
  }
  if (!doc)
    return (
      <Modal title={t('合同助手', 'Contract assistant')}>
        <div className="stack">
          <ProjectSelect
            value={p.id}
            onChange={(id) => {
              if (!disabled) select(id)
            }}
          />
          <div className="tabs">
            {(['draft', 'import', 'manual'] as Mode[]).map((m) => (
              <button
                key={m}
                type="button"
                className={m === mode ? 'on' : ''}
                disabled={disabled}
                onClick={() => choose(m)}
              >
                {
                  {
                    draft: t('起草合同', 'Draft'),
                    import: t('导入文件', 'Import'),
                    manual: t('手动录入', 'Manual'),
                  }[m]
                }
              </button>
            ))}
          </div>
          {mode === 'import' ? (
            <>
              <p className="muted">
                {t(
                  '支持文字版 PDF、DOCX 与 UTF-8 TXT，单个文件最大 6 MiB。原件随版本保存在本机。',
                  'Text PDFs, DOCX and UTF-8 TXT up to 6 MiB. Originals stay with the saved version.',
                )}
              </p>
              <input
                type="file"
                hidden
                style={{ display: 'none' }}
                ref={upload}
                accept=".pdf,.docx,.txt"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file)
                    void run(t('本地解析中…', 'Reading locally…'), async () => {
                      const { importContract } = await import('./importer')
                      const { text, original } = await importContract(file, lang)
                      start(text, 'import', original)
                    })
                }}
              />
              <button
                className="btn primary"
                type="button"
                disabled={disabled}
                onClick={() => upload.current?.click()}
              >
                <FileUp size={16} />
                {t('选择文件', 'Choose file')}
              </button>
            </>
          ) : mode === 'manual' ? (
            <button type="button" className="btn primary" onClick={() => start('', 'manual')}>
              <Pencil size={15} />
              {t('打开空白编辑器', 'Open blank editor')}
            </button>
          ) : (
            <>
              <div className="hint">
                {money(p.amount)} · {t('交付日期', 'Delivery')} {pretty(p.deadline)}
                {final && ' · ' + t('尾款到期', 'Balance due') + ' ' + pretty(final.due)}
              </div>
              <Field label={t('服务需求', 'Service requirements')}>
                <textarea
                  rows={4}
                  value={requirements}
                  maxLength={10000}
                  disabled={disabled}
                  onChange={(e) => describe(e.target.value)}
                  placeholder={t(
                    '例如，剪辑一支 90 秒品牌宣传片，交付 4K 横屏 MP4。',
                    'For example, edit a 90-second promo and deliver a 4K landscape MP4.',
                  )}
                />
              </Field>
              <Field label={t('免费修改次数', 'Included revisions')}>
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={rounds}
                  disabled={disabled}
                  onChange={(e) => setRounds(e.target.value)}
                  placeholder={t('未约定可留空', 'Leave blank if unknown')}
                />
              </Field>
              <div className="row wrap">
                <button
                  className={'btn' + (!state.model ? ' primary' : '')}
                  type="button"
                  disabled={disabled}
                  onClick={() => suggest(false)}
                >
                  <FileText size={16} />
                  {t('使用模板起草', 'Use template')}
                </button>
                {state.model && (
                  <button
                    className="btn primary"
                    type="button"
                    disabled={disabled}
                    onClick={() => suggest(true)}
                  >
                    <Sparkles size={16} />
                    {t('Ollama 起草', 'Draft with Ollama')}
                  </button>
                )}
              </div>
              <small className="muted">
                {state.model
                  ? 'Ollama · ' + state.model
                  : t(
                      '当前使用本地模板和规则，可在隐私与设置中连接 Ollama。',
                      'Templates and rules are available. Connect Ollama in Privacy & Settings.',
                    )}
              </small>
            </>
          )}
          {working && <p role="status">{working}</p>}
        </div>
      </Modal>
    )

  const terms = doc.terms
  function changeTerms(patch: Partial<Terms>) {
    setDoc({ ...doc!, terms: { ...terms, ...patch } })
    link(false)
  }
  function applyTerms(next: Terms) {
    changeTerms(next)
    check(false)
    price(cny(next.amount))
    changed(false)
  }
  function extract() {
    const prompt = extractionPrompt(doc!.text, lang)
    if (prompt.length > 100000)
      return notice(t('正文过长，请使用规则提取。', 'Text too long for Ollama. Use rules.'), true)
    void run(t('Ollama 正在提取…', 'Extracting with Ollama…'), async () => {
      applyTerms(parseExtraction(await ai(prompt, true), doc!.text, lang))
      notice(t('已结合原文与规则填写，请核对。', 'Source quotes and rule results are ready for review.'))
    })
  }
  let amount = 0
  try {
    amount = fee ? parseMoney(fee) : 0
  } catch {
    /* Display validation on submit. */
  }
  const mismatch = !!((amount && amount !== p.amount) || (terms.due && terms.due !== final?.due))
  const synced = mismatch ? syncContractTerms(p, { ...terms, amount }) : null
  const num = p.versions.length + 1
  async function save() {
    if (!doc?.text.trim()) throw Error(t('请填写合同正文。', 'Enter the agreement text.'))
    if (fee && !parseMoney(fee))
      throw Error(t('请输入正数金额或留空。', 'Enter a positive amount or leave blank.'))
    const version: Version = { ...doc, id: uid(), confirmed: confirm, terms: { ...terms, amount }, date }
    const next = confirm && sync && synced ? synced : p
    const title =
      (confirm ? t('确认合同', 'Confirmed contract') : t('保存合同草稿', 'Saved contract draft')) +
      ' V' +
      num
    const detail = [
      base ? 'V' + (p.versions.indexOf(base) + 1) : doc.original?.name || sourceLabel(version, t),
      next !== p
        ? t('已同步收款计划', 'Payment plan synced') +
          ' · ' +
          money(next.amount) +
          ' · ' +
          next.installments.find((i) => i.kind === 'final')?.due
        : '',
    ]
      .filter(Boolean)
      .join(' · ')
    await update(
      {
        ...next,
        versions: [...p.versions, version],
        events: [...p.events, event('contract', title, detail)],
      },
      title,
    )
  }
  return (
    <Modal
      title={p.name + ' · V' + num}
      wide
      submit={save}
      action={confirm ? t('保存并确认', 'Save & confirm') : t('保存草稿', 'Save draft')}
      disabled={disabled}
    >
      <div className="stack">
        <div className="row wrap">
          <span className="tag" style={{ maxWidth: '100%', overflow: 'hidden' }}>
            {doc.original?.name || sourceLabel(doc, t)}
          </span>
          <span className="muted">{p.client}</span>
        </div>
        <Field label={t('合同正文', 'Contract text')}>
          <textarea
            rows={8}
            required
            maxLength={200000}
            value={doc.text}
            disabled={disabled}
            onChange={(e) => {
              setDoc({ ...doc, text: e.target.value })
              changed(true)
              check(false)
              link(false)
            }}
          />
        </Field>
        <div className="row wrap">
          <strong className="grow">{t('核对条款', 'Review terms')}</strong>
          <button
            type="button"
            className="btn"
            disabled={disabled || !doc.text}
            onClick={() => {
              applyTerms(extractTerms(doc.text))
              notice(t('已按本地规则提取，请核对。', 'Rules applied. Review the terms.'))
            }}
          >
            {t('规则提取', 'Extract with rules')}
          </button>
          {state.model && (
            <button type="button" className="btn" disabled={disabled || !doc.text} onClick={extract}>
              <Sparkles size={15} />
              {t('Ollama 提取', 'Extract with Ollama')}
            </button>
          )}
        </div>
        {working ? (
          <span role="status">{working}</span>
        ) : (
          <small className="muted">
            {stale
              ? t('正文已更改，请重新提取或手动核对。', 'Text changed. Extract again or review manually.')
              : t(
                  '请核对原文，未约定的条款可留空。',
                  'Verify against the source. Leave unknown fields blank.',
                )}
          </small>
        )}
        <div className="grid">
          <Field label={t('服务范围', 'Scope')}>
            <textarea
              rows={2}
              disabled={disabled}
              value={terms.scope}
              onChange={(e) => changeTerms({ scope: e.target.value })}
            />
          </Field>
          <Field label={t('交付标准', 'Delivery standards')}>
            <textarea
              rows={2}
              disabled={disabled}
              value={terms.delivery}
              onChange={(e) => changeTerms({ delivery: e.target.value })}
            />
          </Field>
          <Field label={t('合同金额（元）', 'Contract amount (CNY)')}>
            <input
              inputMode="decimal"
              value={fee}
              disabled={disabled}
              onChange={(e) => {
                price(e.target.value)
                link(false)
              }}
            />
          </Field>
          <Field label={t('免费修改次数', 'Included revisions')}>
            <input
              type="number"
              min={0}
              max={999}
              disabled={disabled}
              value={terms.revisions === -1 ? '' : terms.revisions}
              onChange={(e) =>
                changeTerms({ revisions: e.target.value === '' ? -1 : Number(e.target.value) })
              }
            />
          </Field>
          <Field label={t('尾款付款期限', 'Final payment due')} wide>
            <input
              type="date"
              value={terms.due}
              disabled={disabled}
              onChange={(e) => changeTerms({ due: e.target.value })}
            />
          </Field>
        </div>
        <label className="row">
          <input
            type="checkbox"
            checked={confirm}
            disabled={disabled}
            onChange={(e) => {
              check(e.target.checked)
              link(false)
            }}
          />
          {t(
            '确认条款并启用此版本进行风险检测',
            'Confirm these terms and use this version for risk checks',
          )}
        </label>
        {mismatch && (
          <div className="hint">
            {t('合同与收款计划不一致。当前计划', 'Contract differs from the payment plan. Current plan') +
              ' · ' +
              money(p.amount) +
              ' · ' +
              (final?.due || '—')}
            {confirm && synced ? (
              <label className="row">
                <input type="checkbox" checked={sync} onChange={(e) => link(e.target.checked)} />
                {t(
                  '同步合同金额和尾款期限，仅调整尾款',
                  'Sync total and due date by adjusting only the final balance',
                )}
              </label>
            ) : (
              <div>
                {t(
                  '收款计划保持不变，可在项目中单独调整。',
                  'The payment plan stays unchanged. Edit it in Projects.',
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}

export function ContractModals() {
  const { state, modal, t } = useApp()
  const p = state.projects.find((p) => p.id === modal?.id) || state.projects[0]
  if (!p)
    return (
      <Modal title={t('新建合同', 'New contract')}>
        <NewProject />
      </Modal>
    )
  const v = p.versions.find((v) => v.id === modal?.item)
  return modal?.type === 'version' && v ? (
    <VersionDetail p={p} v={v} />
  ) : (
    <ContractEditor initial={p} base={v} />
  )
}
