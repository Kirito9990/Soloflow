import { createContext, useContext, useEffect, useRef, type ReactNode, type FormEvent } from 'react'
import {
  Video,
  Layers,
  PenTool,
  CodeXml,
  Camera,
  Music2,
  Box,
  FileText,
  X,
  Inbox,
  ChevronRight,
  AlarmClock,
  Repeat2,
  ListPlus,
  Expand,
  CalendarClock,
} from 'lucide-react'
import type { State, Project, Lang, Risk, Phase, Kind, Attachment, EventKind, TaskKind } from './types'
import { today } from './domain'

export const pages = ['home', 'projects', 'contracts', 'risks', 'payments', 'timeline', 'settings'] as const
export type Page = (typeof pages)[number]
export type DialogType =
  | 'project'
  | 'task'
  | 'receipt'
  | 'contract'
  | 'version'
  | 'draft'
  | 'record'
  | 'report'
  | 'search'
  | 'risk'
  | 'protect'
  | 'backup'
  | 'restore'
  | 'demo'
  | 'export'
  | 'approve'
export type Overlay = {
  type: DialogType
  id?: string
  item?: string
  risk?: Risk
  draft?: 'supplement' | 'message' | 'reminder'
}
export type Translator = (cn: string, en: string) => string
export type Vault = { revision: number; encrypted: boolean; locked: boolean; data: State | null }
export type App = {
  state: State
  vault: Vault
  lang: Lang
  t: Translator
  date: string
  modal: Overlay | null
  open: (item: Overlay | null) => void
  go: (page: Page, id?: string) => void
  save: (s: State, success?: string) => Promise<boolean>
  update: (p: Project, success?: string) => Promise<boolean>
  changeVault: (v: Vault) => void
  notice: (msg: string, error?: boolean) => void
  ai: (prompt: string, json?: boolean) => Promise<string>
  busy: boolean
}
export const AppContext = createContext<App>(null!)
export const useApp = () => useContext(AppContext)
export const money = (n: number) =>
  '¥' +
  (n / 100).toLocaleString('en-US', {
    maximumFractionDigits: 2,
    minimumFractionDigits: n % 100 === 0 ? 0 : 2,
  })
export const cny = (n: number) => (n ? (n / 100).toFixed(2).replace(/\.00$/, '') : '')
export const pretty = (s: string) => s.replaceAll('-', '.')
export const pageName = (p: Page, t: Translator) =>
  ({
    home: t('工作概览', 'Dashboard'),
    projects: t('项目管理', 'Projects'),
    contracts: t('合同管理', 'Contracts'),
    risks: t('风险监测', 'AI Risk Monitor'),
    payments: t('收款管理', 'Payments'),
    timeline: t('活动时间线', 'Activity Timeline'),
    settings: t('隐私与设置', 'Privacy & Settings'),
  })[p]
export const phaseName = (p: Phase, t: Translator) =>
  ({
    active: t('进行中', 'In progress'),
    review: t('待验收', 'In review'),
    delivered: t('已交付', 'Delivered'),
    closed: t('已完成', 'Completed'),
  })[p]
export const kindName = (p: Kind, t: Translator) =>
  ({ deposit: t('预付款', 'Deposit'), stage: t('阶段款', 'Milestone'), final: t('尾款', 'Final balance') })[
    p
  ]
export const taskName = (p: TaskKind, t: Translator) =>
  ({
    task: t('合同内任务', 'In scope'),
    revision: t('修改请求', 'Revision'),
    extra: t('超范围工作', 'Out of scope'),
    request: t('新增需求', 'New request'),
  })[p]
export const eventName = (p: EventKind, t: Translator) =>
  ({
    task: t('任务', 'Task'),
    project: t('项目', 'Project'),
    delivery: t('交付', 'Delivery'),
    acceptance: t('验收', 'Acceptance'),
    feedback: t('客户反馈', 'Feedback'),
    payment: t('收款', 'Payment'),
    contract: t('合同', 'Contract'),
    note: t('沟通记录', 'Note'),
    draft: t('草稿', 'Draft'),
  })[p]
export async function api<T>(endpoint: string, body?: object): Promise<T> {
  const res = await fetch('/api/' + endpoint, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-SoloFlow': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    cache: 'no-store',
  })
  const result = await res.json()
  if (!res.ok) throw Error(result.error || 'server_error')
  return result
}
export function errorText(err: unknown, t: Translator) {
  const key = err instanceof Error ? err.message : ''
  const errors: Record<string, string> = {
    conflict: t('其他窗口已更新数据，刷新后重试。', 'Updated in another window. Refresh and retry.'),
    locked: t('工作区已锁定，请刷新页面。', 'Workspace locked. Refresh to unlock.'),
    invalid_password: t('密码错误或数据已损坏。', 'Incorrect password or damaged data.'),
    invalid_backup: t('文件无效或备份密码错误。', 'Invalid backup or incorrect password.'),
    invalid_data: t('数据无效或内容过长，请检查后重试。', 'Invalid or oversized input. Please check it.'),
    server_error: t(
      '本地服务异常，请检查磁盘空间和终端。',
      'Local server error. Check disk space and the server terminal.',
    ),
    invalid_state: t(
      '请检查数据格式、日期、金额及字数限制。',
      'Check data format, dates, amounts and lengths.',
    ),
    offline: t('无法连接本机 Ollama，请检查服务。', 'Local Ollama is unreachable.'),
    model_unavailable: t('模型不可用，请在设置中重新检测。', 'Model unavailable. Recheck in Settings.'),
    too_large: t('数据超出本地容量限制。', 'Data exceeds the local size limit.'),
    'Failed to fetch': t('无法连接本地服务，请确认已启动。', 'Cannot connect to local server.'),
  }
  return errors[key] || key || t('操作失败，请重试。', 'Operation failed. Please retry.')
}
export function download(value: Blob | string, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    typeof value === 'string' ? new Blob([value], { type: 'application/json' }) : value,
  )
  link.download = name.replace(/[\\/:*?"<>|]/g, '-')
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 15000)
}
export function original(file: Attachment) {
  download(
    new Blob([Uint8Array.from(atob(file.base64), (s) => s.charCodeAt(0))], {
      type: 'application/octet-stream',
    }),
    file.name,
  )
}
export function Mark({ p }: { p: Project }) {
  const i = (p.icon || 0) % 8
  const Icon = [Video, Layers, PenTool, CodeXml, Camera, Music2, Box, FileText][i] || FileText
  return (
    <span className={'mark m' + i}>
      <Icon size={18} />
    </span>
  )
}
export function Empty({ children }: { children?: ReactNode }) {
  const { t } = useApp()
  return (
    <div className="empty">
      <Inbox size={28} />
      {children || t('暂无记录', 'No records yet')}
    </div>
  )
}
export function Panel({
  title,
  action,
  children,
  cls = '',
}: {
  title: ReactNode
  action?: ReactNode
  children: ReactNode
  cls?: string
}) {
  return (
    <section className={'panel ' + cls}>
      <div className="paneltitle">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}
export function More({ page }: { page: Page }) {
  const { go, t } = useApp()
  return (
    <button className="link" onClick={() => go(page)}>
      {t('查看全部', 'View all')}
      <ChevronRight size={14} />
    </button>
  )
}
export function Field({
  label,
  children,
  wide = false,
}: {
  label: string
  children: ReactNode
  wide?: boolean
}) {
  return (
    <label className={'field' + (wide ? ' wide' : '')}>
      <span>{label}</span>
      {children}
    </label>
  )
}
export function ProjectSelect({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  const { state, t } = useApp()
  return (
    <Field label={t('关联项目', 'Project')} wide>
      <select required value={value} onChange={(e) => onChange(e.target.value)}>
        {state.projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {p.client}
          </option>
        ))}
      </select>
    </Field>
  )
}
export function Modal({
  title,
  children,
  submit,
  action,
  wide = false,
  disabled = false,
}: {
  title: string
  children: ReactNode
  submit?: (f: FormData) => void | Promise<unknown>
  action?: string
  wide?: boolean
  disabled?: boolean
}) {
  const { t, open, busy, notice } = useApp()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!busy && !disabled && submit)
      try {
        await submit(new FormData(e.currentTarget))
      } catch (err) {
        notice(errorText(err, t), true)
      }
  }
  return (
    <dialog
      aria-label={title}
      ref={ref}
      className={wide ? 'large' : ''}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) open(null)
      }}
    >
      <form onSubmit={send}>
        <header>
          <h2>{title}</h2>
          <button
            type="button"
            className="icon"
            disabled={busy}
            onClick={() => open(null)}
            aria-label={t('关闭', 'Close')}
          >
            <X size={19} />
          </button>
        </header>
        <div className="dialogbody">{children}</div>
        {submit && (
          <footer>
            <button type="button" className="btn" disabled={busy} onClick={() => open(null)}>
              {t('取消', 'Cancel')}
            </button>
            <button className="btn primary" disabled={busy || disabled}>
              {action || t('保存', 'Save')}
            </button>
          </footer>
        )}
      </form>
    </dialog>
  )
}
export function RiskIcon({ risk }: { risk: Risk }) {
  const Icon = {
    overdue: AlarmClock,
    revision: Repeat2,
    request: ListPlus,
    extra: Expand,
    upcoming: CalendarClock,
  }[risk.kind]
  return (
    <span className={'mark ' + risk.kind}>
      <Icon size={19} />
    </span>
  )
}
export const activitySort = <T extends { date: string }>(a: T, b: T) => b.date.localeCompare(a.date)
export const dateInput = (name = 'date') => (
  <input type="date" name={name} defaultValue={today()} max={today()} required />
)
