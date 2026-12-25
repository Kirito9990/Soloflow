import { useEffect, useRef, useState } from 'react'
import {
  Archive,
  ArrowDownToLine,
  ChevronRight,
  FileText,
  History,
  Import,
  LockKeyhole,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { Heading } from './Dashboard'
import { api, download, Empty, errorText, Field, Mark, Modal, Panel, useApp, type Vault } from './shared'
import { demo } from './seed'
import { validateState } from './domain'
import type { Project, State } from './types'

function LocalModel() {
  const { t, state, save, busy } = useApp()
  const [models, setModels] = useState<string[]>([])
  const [checking, setChecking] = useState(false)
  const [status, setStatus] = useState<'ready' | 'offline' | 'empty' | null>(null)
  const [guide, showGuide] = useState(false)
  async function check() {
    setChecking(true)
    try {
      const { models } = await api<{ models: string[] }>('models')
      setModels(models)
      setStatus(models.length ? 'ready' : 'empty')
      if (!models.length) showGuide(true)
    } catch {
      setModels([])
      setStatus('offline')
      showGuide(true)
    } finally {
      setChecking(false)
    }
  }
  return (
    <Panel
      title={t('本地 AI', 'Local AI')}
      action={<span className="tag">{state.model ? 'Ollama' : t('规则模式', 'Rules only')}</span>}
    >
      <div className="stack">
        <p className="muted">
          {t(
            '检测仅读取本机模型列表。手动使用 AI 功能时，相关文本会发送至本机 Ollama。',
            'Detection reads the local model list. Using AI sends the relevant text to Ollama on this device.',
          )}
        </p>
        <div className="row wrap">
          <select
            className="inline"
            style={{ flex: '1 1 150px', minWidth: 0 }}
            aria-label={t('本地模型', 'Local model')}
            value={state.model}
            disabled={busy || checking}
            onChange={(e) => save({ ...state, model: e.target.value })}
          >
            <option value="">{t('仅使用规则与模板', 'Rules and templates only')}</option>
            {state.model && !models.includes(state.model) && (
              <option disabled value={state.model}>
                {state.model}
              </option>
            )}
            {models.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <button className="btn" disabled={busy || checking} onClick={check}>
            <RefreshCw size={15} />
            {checking ? t('检测中…', 'Checking…') : t('检测模型', 'Detect models')}
          </button>
        </div>
        {status && !checking && (
          <small role="status" className="muted">
            {status === 'ready'
              ? t(
                  '检测到 ' + models.length + ' 个模型，请选择本地文本模型。',
                  'Found ' + models.length + ' models. Select a local text model.',
                )
              : status === 'empty'
                ? t(
                    '未找到可用的本地模型，可继续使用规则。',
                    'No local models found. Rules are still available.',
                  )
                : t(
                    '无法连接 127.0.0.1:11434，可继续使用规则。',
                    'Cannot reach 127.0.0.1:11434. Rules are still available.',
                  )}
          </small>
        )}
        <details open={guide} onToggle={(e) => showGuide(e.currentTarget.open)}>
          <summary className="link" style={{ cursor: 'pointer' }}>
            <ChevronRight size={15} style={{ transform: guide ? 'rotate(90deg)' : 'none' }} />
            {t('Ollama 安装指引', 'Set up Ollama')}
          </summary>
          <ol className="muted" style={{ paddingLeft: 20, lineHeight: 1.9 }}>
            <li>
              {t(
                '从 ollama.com/download 安装并启动 Ollama，或在安装后运行 ',
                'Install from ollama.com/download and open Ollama, or run ',
              )}
              <code>ollama serve</code>
            </li>
            <li>
              {t('在终端下载本地模型，例如 ', 'Download a local model in Terminal, e.g. ')}
              <code>ollama pull qwen3:4b</code>
            </li>
            <li>
              {t(
                '检测并选择本地模型。下载需要联网，使用前请核对 Ollama 隐私配置。',
                'Detect and select a model. Downloads require internet access. Review Ollama privacy settings before use.',
              )}
            </li>
          </ol>
        </details>
      </div>
    </Panel>
  )
}

export function Settings() {
  const { t, state, open, vault, changeVault, busy, notice } = useApp()
  const [locking, setLocking] = useState(false)
  const count = state.projects.filter((p) => p.demo).length
  async function lock() {
    setLocking(true)
    try {
      const next = await api<Vault>('lock', {})
      open(null)
      changeVault(next)
      try {
        localStorage.setItem('lockTime', String(Date.now()))
      } catch {
        /* Locked server-side even if storage is unavailable. */
      }
    } catch (err) {
      notice(errorText(err, t), true)
      setLocking(false)
    }
  }
  return (
    <>
      <Heading>{t('隐私与设置', 'Privacy & Settings')}</Heading>
      <div className="grid">
        <Panel
          title={t('本地数据保护', 'Local data protection')}
          action={
            <span className={'tag ' + (vault.encrypted ? 'active' : 'review')}>
              {vault.encrypted ? t('已加密', 'Encrypted') : t('未加密', 'Unencrypted')}
            </span>
          }
        >
          <div className="stack">
            <p className="muted">
              {t(
                '业务数据保存在本机 SQLite，请避开云同步目录。SoloFlow 默认不上传合同和客户信息，不启用遥测。',
                'Keep the local SQLite database outside cloud-synced folders. By default, SoloFlow does not upload contracts or client records. Telemetry is off.',
              )}
            </p>
            <p className="muted">
              {vault.encrypted
                ? t(
                    '锁定或停止本地服务后需要密码。其他已打开的页面可能仍显示数据，请一并关闭。',
                    'After locking or restarting the server, enter your password to unlock. Close other open tabs as they may still display data.',
                  )
                : t(
                    '开启后，使用 AES-256-GCM 加密数据库内的业务数据。下载的文件需单独保管。',
                    'Enable AES-256-GCM encryption for saved business records. Protect downloaded files separately.',
                  )}
            </p>
            <div className="tools">
              <button
                className="btn primary"
                disabled={busy || locking}
                onClick={() => (vault.encrypted ? lock() : open({ type: 'protect' }))}
              >
                <LockKeyhole size={16} />
                {vault.encrypted ? t('立即锁定', 'Lock now') : t('开启加密', 'Enable encryption')}
              </button>
            </div>
          </div>
        </Panel>
        <LocalModel />
        <Panel title={t('备份与迁移', 'Backup & transfer')}>
          <div className="stack">
            <p className="muted">
              {t(
                '加密备份包含全部项目、合同、原件和收款记录。恢复前可预览项目数量。',
                'Encrypted backups include projects, contracts, originals and payments. Preview the project count before restoring.',
              )}
            </p>
            <div className="row wrap">
              <button className="btn" onClick={() => open({ type: 'backup' })}>
                <Archive size={16} />
                {t('加密备份', 'Encrypted backup')}
              </button>
              <button className="btn" onClick={() => open({ type: 'restore' })}>
                <Upload size={16} />
                {t('恢复备份', 'Restore backup')}
              </button>
            </div>
            <div className="row wrap">
              <button className="link" onClick={() => open({ type: 'export' })}>
                <ArrowDownToLine size={15} />
                {t('导出明文 JSON', 'Export plaintext JSON')}
              </button>
              <button className="link" onClick={() => open({ type: 'restore', item: 'plain' })}>
                <Import size={15} />
                {t('导入 JSON', 'Import JSON')}
              </button>
            </div>
          </div>
        </Panel>
        <Panel title={t('演示数据', 'Demo data')}>
          <div className="stack">
            <p className="muted">
              {t(
                '当前有 ' + count + ' 个虚构项目。重置会按今天的日期重新生成演示订单，保留你新建的项目。',
                count + ' fictional projects. Reset to refresh demo dates and keep projects you created.',
              )}
            </p>
            <div className="row wrap">
              <button className="btn" onClick={() => open({ type: 'demo', item: 'reset' })}>
                <RefreshCw size={15} />
                {t('重置演示数据', 'Reset demo data')}
              </button>
              {count > 0 && (
                <button className="btn danger" onClick={() => open({ type: 'demo', item: 'clear' })}>
                  <Trash2 size={15} />
                  {t('清除演示数据', 'Remove demo data')}
                </button>
              )}
            </div>
          </div>
        </Panel>
      </div>
    </>
  )
}

function PasswordModal({ protect }: { protect: boolean }) {
  const { t, vault, changeVault, open, notice, date } = useApp()
  const [pending, setPending] = useState(false)
  async function confirm(form: FormData) {
    const password = String(form.get('password'))
    if (password !== form.get('confirm'))
      throw Error(t('两次输入的密码不一致。', 'Passwords do not match.'))
    if (!password.trim()) throw Error(t('密码不能全为空格。', 'A password cannot contain only spaces.'))
    setPending(true)
    try {
      if (protect) {
        changeVault(await api<Vault>('encrypt', { revision: vault.revision, password }))
        notice(t('本地业务数据已加密', 'Local records encrypted'))
      } else {
        const backup = await api('backup', { password })
        download(JSON.stringify(backup), 'SoloFlow-' + date + '.soloflow')
        notice(t('已发起加密备份下载', 'Encrypted backup download started'))
      }
      open(null)
    } finally {
      setPending(false)
    }
  }
  return (
    <Modal
      title={protect ? t('开启加密', 'Enable encryption') : t('加密备份', 'Encrypted backup')}
      disabled={pending}
      action={protect ? t('确认开启', 'Enable encryption') : t('下载备份', 'Download backup')}
      submit={confirm}
    >
      <div className="stack">
        <p className="muted">
          {protect
            ? t(
                '保存好密码，忘记后无法解锁。当前版本开启后无法关闭加密。建议先保存一份加密备份。',
                'Keep your password safe. Lost passwords cannot be recovered. Encryption cannot be disabled in this version. Make an encrypted backup first.',
              )
            : t(
                '为本次备份单独设置密码。恢复时需要该密码，遗失后无法找回。',
                'Set a password for this file. You will need it to restore this backup. Lost passwords cannot be recovered.',
              )}
        </p>
        <Field label={protect ? t('工作区密码', 'Workspace password') : t('备份密码', 'Backup password')}>
          <input
            type="password"
            name="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={1024}
            required
            placeholder={t('至少 8 个字符', 'At least 8 characters')}
          />
        </Field>
        <Field label={t('确认密码', 'Confirm password')}>
          <input
            type="password"
            name="confirm"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={1024}
          />
        </Field>
      </div>
    </Modal>
  )
}

function Restore({ plain }: { plain: boolean }) {
  const { t, state, save, vault } = useApp()
  const [preview, setPreview] = useState<{ data: State; name: string } | null>(null)
  const [pending, setPending] = useState(false)
  async function prepare(form: FormData) {
    const file = form.get('file')
    if (!(file instanceof File) || !file.size) throw Error(t('请选择有效文件。', 'Choose a nonempty file.'))
    if (file.size > (plain ? 64 : 90) * 1024 * 1024) throw Error('too_large')
    setPending(true)
    try {
      let parsed: unknown
      try {
        parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()))
      } catch {
        throw Error(plain ? 'invalid_state' : 'invalid_backup')
      }
      const data = plain
        ? parsed
        : (await api<{ data: unknown }>('restore', { backup: parsed, password: form.get('password') })).data
      if (!validateState(data)) throw Error('invalid_state')
      setPreview({ name: file.name, data })
    } finally {
      setPending(false)
    }
  }
  if (preview) {
    const items = preview.data.projects
    return (
      <Modal
        key="preview"
        title={t('确认替换工作区', 'Confirm workspace replacement')}
        action={t('确认替换', 'Replace workspace')}
        submit={() => save(preview.data, t('工作区已恢复', 'Workspace restored'))}
      >
        <div className="stack">
          <strong style={{ overflowWrap: 'anywhere' }}>{preview.name}</strong>
          <p>
            {t(
              '将导入 ' +
                items.length +
                ' 个项目、' +
                items.reduce((n, p) => n + p.versions.length, 0) +
                ' 份合同版本。',
              'Importing ' +
                items.length +
                ' projects and ' +
                items.reduce((n, p) => n + p.versions.length, 0) +
                ' contract versions.',
            )}
          </p>
          {items.length > 0 && (
            <small className="muted">
              {items
                .slice(0, 3)
                .map((p) => p.name)
                .join(' · ')}
              {items.length > 3 ? '…' : ''}
            </small>
          )}
          <p className="danger">
            {t(
              '当前工作区的 ' + state.projects.length + ' 个项目与模型设置将被替换。此操作无法撤销。',
              'This replaces all ' +
                state.projects.length +
                ' current projects and model settings. This cannot be undone.',
            )}
          </p>
          <p className="muted">
            {vault.encrypted
              ? t('保留现有的工作区密码。', 'Your current workspace password stays in effect.')
              : t(
                  '当前工作区未加密，恢复后数据将以明文保存。',
                  'This workspace is not encrypted. Restored data will be saved in plaintext.',
                )}
          </p>
        </div>
      </Modal>
    )
  }
  return (
    <Modal
      key="select"
      title={plain ? t('导入 JSON', 'Import JSON') : t('恢复备份', 'Restore backup')}
      action={t('预览数据', 'Preview data')}
      submit={prepare}
      disabled={pending}
    >
      <div className="stack">
        <Field
          label={
            plain
              ? t('SoloFlow 明文 JSON 文件', 'SoloFlow plaintext JSON')
              : t('SoloFlow 加密备份', 'Encrypted SoloFlow backup')
          }
        >
          <input required type="file" name="file" accept={plain ? '.json' : '.soloflow'} />
        </Field>
        {!plain && (
          <Field label={t('备份密码', 'Backup password')}>
            <input
              required
              name="password"
              type="password"
              minLength={8}
              maxLength={1024}
              autoComplete="off"
            />
          </Field>
        )}
        <p className="muted">
          {t(
            '请仅导入可信来源的文件。确认替换前，当前数据保持不变。',
            'Use only trusted files. Your current data stays intact until you confirm replacement.',
          )}
        </p>
      </div>
    </Modal>
  )
}

export function SettingsModals() {
  const { t, state, modal, save, open, date } = useApp()
  if (!modal) return null
  if (modal.type === 'protect' || modal.type === 'backup')
    return <PasswordModal protect={modal.type === 'protect'} />
  if (modal.type === 'restore') return <Restore plain={modal.item === 'plain'} />
  if (modal.type === 'export')
    return (
      <Modal
        title={t('导出明文 JSON', 'Export plaintext JSON')}
        action={t('导出明文', 'Export plaintext')}
        submit={() => {
          download(JSON.stringify(state), 'SoloFlow-' + date + '.json')
          open(null)
        }}
      >
        <p className="danger">
          {t(
            '文件包含客户资料、合同原件和所有业务记录。任何能读取该文件的人均可查看内容，请妥善保管。',
            'This file contains client information, original documents and business records. Anyone with access to this file can read them. Store it privately.',
          )}
        </p>
      </Modal>
    )
  if (modal.type !== 'demo') return null
  const reset = modal.item === 'reset'
  const keep = state.projects.filter((p) => !p.demo)
  const count = state.projects.length - keep.length
  return (
    <Modal
      title={reset ? t('重置演示数据', 'Reset demo data') : t('清除演示数据', 'Remove demo data')}
      action={reset ? t('确认重置', 'Reset') : t('确认清除', 'Remove')}
      submit={() => save({ ...state, projects: reset ? [...demo(date).projects, ...keep] : keep })}
    >
      <div className="stack">
        {count > 0 && (
          <p className="danger">
            {t(
              '将移除 ' + count + ' 个演示项目，包括你在其中新增的合同、附件和记录，无法撤销。',
              'This removes ' +
                count +
                ' demo projects and all contracts, files and records added to them. This cannot be undone.',
            )}
          </p>
        )}
        <p>
          {reset &&
            t('将重新生成一组虚构的演示项目。', 'A fresh set of fictional projects will be created. ')}
          {t('保留 ' + keep.length + ' 个非演示项目。', keep.length + ' non-demo projects will be kept.')}
        </p>
      </div>
    </Modal>
  )
}

type Match = {
  p: Project
  kind: 'project' | 'contract' | 'event'
  label: string
  detail: string
  select: () => void
}

export function SearchModal() {
  const { state, t, go, open } = useApp()
  const [query, search] = useState('')
  const [limit, show] = useState(12)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])
  const q = query.trim().toLowerCase()
  const matches: Match[] = []
  function excerpt(value: string) {
    const i = value.toLowerCase().indexOf(q)
    if (i < 0) return ''
    return (
      (i > 12 ? '…' : '') +
      value.slice(Math.max(i - 12, 0), i + 48).replace(/\s+/g, ' ') +
      (value.length > i + 48 ? '…' : '')
    )
  }
  for (const p of state.projects) {
    const project = () => go('projects', p.id)
    const match = q && p.tasks.find((task) => excerpt(task.title))
    if (!q || excerpt(p.name) || excerpt(p.client) || match) {
      matches.push({
        p,
        kind: 'project',
        label: p.name,
        detail: p.client + (match ? ' · ' + excerpt(match.title) : ''),
        select: project,
      })
    }
    if (!q) continue
    p.versions.forEach((v, index) => {
      const snippet =
        excerpt(v.original?.name || '') ||
        excerpt(v.text) ||
        excerpt(v.terms.scope) ||
        excerpt(v.terms.delivery)
      if (snippet)
        matches.push({
          p,
          kind: 'contract',
          label: p.name + ' · V' + (index + 1),
          detail: snippet,
          select: () => open({ type: 'version', id: p.id, item: v.id }),
        })
    })
    for (const e of p.events) {
      const snippet = excerpt(e.title) || excerpt(e.detail) || excerpt(e.attachment?.name || '')
      if (snippet)
        matches.push({
          p,
          kind: 'event',
          label: p.name + ' · ' + e.date,
          detail: snippet,
          select: () => go('timeline', p.id),
        })
    }
  }
  return (
    <Modal title={t('搜索工作区', 'Search workspace')}>
      <div className="stack">
        <div className="query" style={{ width: '100%' }}>
          <Search size={17} />
          <input
            ref={input}
            type="search"
            autoComplete="off"
            aria-label={t('搜索内容', 'Search term')}
            placeholder={t('搜索项目、客户、合同或记录', 'Projects, clients, contracts or activity')}
            value={query}
            onChange={(e) => {
              search(e.target.value)
              show(12)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                matches[0]?.select()
              }
            }}
          />
        </div>
        <small className="muted">
          {q
            ? t('找到 ' + matches.length + ' 条结果', matches.length + ' results')
            : t('近期项目', 'Recent projects')}
        </small>
        {!matches.length && <Empty>{t('未找到匹配项', 'No matches')}</Empty>}
        {matches.slice(0, limit).map(({ p, kind, label, detail, select }, i) => (
          <button
            type="button"
            key={i}
            className="listrow row"
            onClick={select}
            style={{ textAlign: 'left', width: '100%' }}
          >
            {kind === 'project' ? (
              <Mark p={p} />
            ) : (
              <span className="mark">
                {kind === 'contract' ? <FileText size={17} /> : <History size={17} />}
              </span>
            )}
            <span className="grow" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              <strong>{label}</strong>
              <small className="muted" style={{ display: 'block' }}>
                {detail}
              </small>
            </span>
            <ChevronRight size={15} />
          </button>
        ))}
        {matches.length > limit && (
          <button type="button" className="link" onClick={() => show(limit + 12)}>
            {t('显示更多', 'Show more')}
          </button>
        )}
      </div>
    </Modal>
  )
}
