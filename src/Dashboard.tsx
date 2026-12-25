import { useState, type ReactNode } from 'react'
import {
  CalendarDays,
  Plus,
  Wallet,
  ArrowDownToLine,
  Clock3,
  ShieldAlert,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Search,
  MoreHorizontal,
} from 'lucide-react'
import type { Project, Phase } from './types'
import { Mark, More, Panel, Empty, pretty, phaseName, money, useApp, RiskIcon } from './shared'
import { paid, outstanding, overdue, risks, remaining } from './domain'
export function Heading({
  children,
  actions,
  subtitle,
}: {
  children: ReactNode
  actions?: ReactNode
  subtitle?: ReactNode
}) {
  return (
    <div className="heading">
      <div>
        <h1>{children}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="tools">{actions}</div>
    </div>
  )
}
export function NewProject() {
  const { t, open } = useApp()
  return (
    <button className="btn primary" onClick={() => open({ type: 'project' })}>
      <Plus size={17} />
      {t('新建项目', 'New project')}
    </button>
  )
}
export function Metrics() {
  const { state, t, go, date, lang } = useApp()
  const all = state.projects
  const sum = (fn: (p: Project) => number) => all.reduce((acc, p) => acc + fn(p), 0)
  const recent = sum((p) =>
    p.receipts.reduce((n, r) => (r.date.startsWith(date.slice(0, 7)) ? n + r.amount : n), 0),
  )
  const n = sum((p) => risks(p, date, lang).length)
  const lateCount = sum((p) => p.installments.filter((i) => remaining(p, i) && i.due < date).length)
  const pending = all.filter((p) => outstanding(p)).length
  const cards = [
    {
      Icon: Wallet,
      label: t('累计收入', 'Total income'),
      value: money(sum(paid)),
      hint: t('本月收入 ', 'This month ') + money(recent),
      color: 'green',
    },
    {
      Icon: ArrowDownToLine,
      label: t('待收款', 'Outstanding'),
      value: money(sum(outstanding)),
      hint: t('涉及 ' + pending + ' 个项目', pending + ' project' + (pending === 1 ? '' : 's')),
      color: 'blue',
    },
    {
      Icon: Clock3,
      label: t('逾期款项', 'Overdue'),
      value: money(sum((p) => overdue(p, date))),
      hint: t('共 ' + lateCount + ' 笔逾期', lateCount + ' overdue payment' + (lateCount === 1 ? '' : 's')),
      color: 'red',
    },
    {
      Icon: ShieldAlert,
      label: t('风险项目', 'Projects at risk'),
      value: String(all.filter((p) => risks(p, date, lang).length).length),
      hint: t(n + ' 条提醒待处理', n + ' open alert' + (n === 1 ? '' : 's')),
      color: 'orange',
    },
  ]
  return (
    <div className="metrics">
      {cards.map(({ Icon, label, value, hint, color }, i) => (
        <button
          key={label}
          className={'panel metric ' + color}
          onClick={() => {
            if (i === 3) go('risks')
            else go('payments', ['received', 'pending', 'late'][i])
          }}
        >
          <div className="row">
            <span className="mark">
              <Icon size={18} />
            </span>
            {label}
            <ArrowUpRight className="jump" size={16} />
          </div>
          <strong style={value.length > 11 ? { fontSize: 'clamp(17px,1.55vw,24px)' } : undefined}>
            {value}
          </strong>
          <small>{hint}</small>
        </button>
      ))}
    </div>
  )
}
function Trend() {
  const { state, t, date, lang } = useApp()
  const [period, set] = useState(12)
  const [focus, hover] = useState<number | null>(null)
  const series = Array.from({ length: period }, (_, i) => {
    const d = new Date(date + 'T12:00:00')
    d.setDate(1)
    d.setMonth(d.getMonth() - period + 1 + i)
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
    const label = d.toLocaleDateString(lang === 'zh' ? 'zh-CN' : 'en', {
      month: lang === 'zh' ? 'numeric' : 'short',
    })
    const value = state.projects
      .flatMap((p) => p.receipts)
      .reduce((n, r) => n + (r.date.startsWith(key) ? r.amount : 0), 0)
    return { value, key, label }
  })
  const max = Math.max(...series.map((m) => m.value / 100), 1)
  const scale = 10 ** Math.floor(Math.log10(max / 4))
  const step = Math.ceil(max / 4 / scale) * scale
  const dots = series.map(({ value }, i) => ({
    x: (1000 * i) / (period - 1),
    y: 200 - (value / (step * 4)) * 2,
  }))
  const line = dots.reduce((line, { x, y }, i) => {
    if (!i) return 'M0 ' + y
    const prev = dots[i - 1],
      dx = (x - prev.x) * 0.38
    return line + ' C' + (prev.x + dx) + ' ' + prev.y + ' ' + (x - dx) + ' ' + y + ' ' + x + ' ' + y
  }, '')
  return (
    <Panel
      title={t('收入趋势', 'Income trend')}
      cls="trend"
      action={
        <div className="picker">
          <select
            aria-label={t('时间范围', 'Period')}
            value={period}
            onChange={(e) => {
              set(+e.target.value)
              hover(null)
            }}
          >
            {[3, 6, 12].map((n) => (
              <option key={n} value={n}>
                {t('近 ' + n + ' 个月', 'Last ' + n + ' months')}
              </option>
            ))}
          </select>
          <ChevronDown size={14} />
        </div>
      }
    >
      <div className="chart" onMouseLeave={() => hover(null)}>
        <div className="axis">
          {[4, 3, 2, 1, 0].map((n) => (
            <span key={n}>{n ? money(Math.round(step * n * 100)) : '¥0'}</span>
          ))}
        </div>
        <div className="plot">
          {[0, 1, 2, 3, 4].map((n) => (
            <i key={n} style={{ top: n * 25 + '%' }} />
          ))}
          <svg
            width="100%"
            height="100%"
            viewBox="0 0 1000 200"
            preserveAspectRatio="none"
            role="img"
            aria-label={t('每月实收金额', 'Monthly income')}
          >
            <defs>
              <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                <stop stopColor="#10b78c" stopOpacity=".23" />
                <stop offset="1" stopColor="#10b78c" stopOpacity=".015" />
              </linearGradient>
            </defs>
            <path fill="url(#fill)" d={line + ' L1000 200L0 200 Z'} />
            <path
              fill="none"
              stroke="var(--curve)"
              strokeWidth="2.7"
              vectorEffect="non-scaling-stroke"
              d={line}
            />
          </svg>
          {series.map((s, i) => (
            <button
              key={s.key}
              title={s.key + ' ' + money(s.value)}
              className={'data' + (focus === i ? ' focus' : '')}
              style={{ left: dots[i].x / 10 + '%', width: 100 / period + '%' }}
              onFocus={() => hover(i)}
              onBlur={() => hover(null)}
              onMouseEnter={() => hover(i)}
              onClick={() => hover(i)}
            >
              <i style={{ top: dots[i].y / 2 + '%' }} />
              <span>{s.label}</span>
              {focus === i && (
                <b
                  style={{
                    top: dots[i].y / 2 + '%',
                    transform:
                      'translate(' + (i === 0 ? '0' : i === period - 1 ? '-100%' : '-50%') + ', -130%)',
                  }}
                >
                  {s.key}　{money(s.value)}
                </b>
              )}
            </button>
          ))}
        </div>
      </div>
    </Panel>
  )
}
function Alerts() {
  const { state, t, date, lang, open } = useApp()
  const all = state.projects
    .flatMap((p) => risks(p, date, lang).map((r) => ({ p, r })))
    .sort((a, b) => Number(b.r.kind === 'overdue') - Number(a.r.kind === 'overdue'))
  return (
    <Panel cls="alerts" title={t('风险提醒', 'Risk alerts')} action={<More page="risks" />}>
      {all.length ? (
        <div className="riskrows">
          {all.slice(0, 3).map(({ p, r }) => (
            <button key={r.id} onClick={() => open({ type: 'risk', id: p.id, risk: r })}>
              <RiskIcon risk={r} />
              <span className="grow">
                <strong>{r.title}</strong>
                <small>
                  {p.name}
                  {r.installmentId &&
                    ' · ' +
                      money(
                        remaining(
                          p,
                          p.installments.find((i) => i.id === r.installmentId)!,
                        ),
                      )}
                </small>
              </span>
              <ChevronRight size={17} />
            </button>
          ))}
        </div>
      ) : (
        <Empty>{t('暂无风险提醒', 'No open alerts')}</Empty>
      )}
    </Panel>
  )
}
export function ProjectTable({ projects }: { projects: Project[] }) {
  const { t, go, open } = useApp()
  if (!projects.length) return <Empty />
  return (
    <div className="scroll">
      <table className="projects-table">
        <thead>
          <tr>
            {[
              t('项目名称', 'Project'),
              t('客户', 'Client'),
              t('合同金额', 'Value'),
              t('收款进度', 'Collected'),
              t('截止日期', 'Deadline'),
              t('状态', 'Status'),
              '',
            ].map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {projects.map((p) => {
            const percent = Math.floor((paid(p) * 100) / p.amount)
            return (
              <tr key={p.id} className="selectable" onClick={() => go('projects', p.id)}>
                <td>
                  <button className="pname">
                    <Mark p={p} />
                    <strong>{p.name}</strong>
                  </button>
                </td>
                <td>{p.client}</td>
                <td className="num">{money(p.amount)}</td>
                <td>
                  <div className="progress">
                    <div>
                      <i style={{ width: percent + '%' }} />
                    </div>
                    {percent}%
                  </div>
                </td>
                <td>{pretty(p.deadline)}</td>
                <td>
                  <span className={'tag ' + p.phase}>
                    <i />
                    {phaseName(p.phase, t)}
                  </span>
                </td>
                <td>
                  <button
                    className="icon"
                    title={t('编辑项目与收款计划', 'Edit project & plan')}
                    onClick={(e) => {
                      e.stopPropagation()
                      open({ type: 'project', id: p.id })
                    }}
                  >
                    <MoreHorizontal size={18} />
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
export function Dashboard() {
  const { state, t, date, lang } = useApp()
  return (
    <>
      <Heading
        actions={
          <>
            <span className="calendar">
              <CalendarDays size={16} />
              {new Date(date + 'T12:00:00').toLocaleDateString(lang === 'zh' ? 'zh-CN' : 'en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric',
                weekday: 'short',
              })}
            </span>
            <NewProject />
          </>
        }
      >
        {t('工作概览', 'Dashboard')}
      </Heading>
      <Metrics />
      <div className="insights">
        <Trend />
        <Alerts />
      </div>
      <Panel title={t('近期项目', 'Recent projects')} action={<More page="projects" />} cls="table">
        <ProjectTable projects={state.projects.slice(0, 5)} />
      </Panel>
    </>
  )
}
export function Projects() {
  const { state, t } = useApp()
  const [q, search] = useState(''),
    [filter, set] = useState('')
  const list = state.projects.filter(
    (p) => (!filter || filter === p.phase) && (p.name + p.client).toLowerCase().includes(q.toLowerCase()),
  )
  return (
    <>
      <Heading actions={<NewProject />}>{t('项目管理', 'Projects')}</Heading>
      <div className="row wrap">
        <div className="query">
          <Search size={17} />
          <input
            value={q}
            onChange={(e) => search(e.target.value)}
            placeholder={t('搜索项目或客户', 'Project or client')}
          />
        </div>
        <select className="inline" value={filter} onChange={(e) => set(e.target.value)}>
          <option value="">{t('全部状态', 'All statuses')}</option>
          {(['active', 'review', 'delivered', 'closed'] as Phase[]).map((p) => (
            <option key={p} value={p}>
              {phaseName(p, t)}
            </option>
          ))}
        </select>
      </div>
      <section className="panel table">
        <ProjectTable projects={list} />
      </section>
    </>
  )
}
