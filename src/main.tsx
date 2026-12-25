import { createRoot } from 'react-dom/client'
import { useEffect, useState, useRef } from 'react'
import {
  LayoutDashboard,
  FolderKanban,
  FileText,
  ShieldAlert,
  Wallet,
  History,
  Settings2,
  Search,
  Moon,
  Sun,
  Bell,
  PanelLeft,
  Languages,
  ShieldCheck,
  LockKeyhole,
  ChevronRight,
  Menu,
  Check,
  CircleAlert,
  X,
} from 'lucide-react'
import {
  AppContext,
  api,
  errorText,
  pageName,
  pages,
  useApp,
  type Page,
  type Vault,
  type Overlay,
  type Translator,
} from './shared'
import type { State, Lang } from './types'
import { today, risks, validateState } from './domain'
import { demo } from './seed'
import { Dashboard, Projects } from './Dashboard'
import { ProjectDetail, Payments, Timeline, ProjectModals } from './Projects'
import { Contracts, ContractModals } from './Contracts'
import { Monitor, RiskModals } from './Risks'
import { Settings, SettingsModals, SearchModal } from './Settings'
import './style.css'

const icons = [LayoutDashboard, FolderKanban, FileText, ShieldAlert, Wallet, History, Settings2]
function Logo() {
  return (
    <div className="logo">
      <img src="/brand.svg" alt="" width="34" />
      SoloFlow
    </div>
  )
}
function Workspace({
  page,
  id,
  dark,
  setDark,
  setLang,
}: {
  page: Page
  id?: string
  dark: boolean
  setDark: (b: boolean) => void
  setLang: (l: Lang) => void
}) {
  const { state, lang, go, t, date, open, modal, vault } = useApp()
  const [small, collapse] = useState(false)
  const [drawer, show] = useState(false)
  const p = state.projects.find((x) => x.id === id)
  const count = state.projects.flatMap((p) => risks(p, date, lang)).length
  const navigate = (page: Page) => {
    go(page)
    show(false)
  }
  function navLink(item: Page) {
    const Icon = icons[pages.indexOf(item)]
    return (
      <button
        key={item}
        title={pageName(item, t)}
        aria-current={item === page ? 'page' : undefined}
        onClick={() => navigate(item)}
      >
        <Icon size={19} />
        <span>{pageName(item, t)}</span>
        {item === 'risks' && count > 0 && <b>{count}</b>}
      </button>
    )
  }
  return (
    <div className={'shell' + (small ? ' mini' : '') + (drawer ? ' drawer' : '')}>
      {drawer && <div className="scrim" onClick={() => show(false)} />}
      <aside>
        <button className="identity" onClick={() => navigate('home')}>
          <Logo />
        </button>
        <nav>{pages.slice(0, -1).map(navLink)}</nav>
        <div className="asidebottom">
          <nav>{navLink('settings')}</nav>
          <button className="local" onClick={() => navigate('settings')}>
            <span className="localicon">
              <ShieldCheck size={21} />
            </span>
            <span>
              <strong>{t('本地工作区', 'Local workspace')}</strong>
              <small>
                <i />
                {vault.encrypted ? t('已加密', 'Encrypted') : t('仅本机存储', 'On this device')}
              </small>
            </span>
            <ChevronRight size={15} />
          </button>
        </div>
      </aside>
      <div className="main">
        <div className="bar">
          <button
            className="icon desktop"
            onClick={() => collapse(!small)}
            title={t('收起或展开侧栏', 'Toggle sidebar')}
          >
            <PanelLeft size={19} />
          </button>
          <button className="icon mobile" onClick={() => show(true)} aria-label={t('菜单', 'Menu')}>
            <Menu size={20} />
          </button>
          <i className="divider desktop" />
          <button
            className="search"
            aria-label={t('搜索工作区', 'Search workspace')}
            onClick={() => open({ type: 'search' })}
          >
            <Search size={17} />
            <span>{t('搜索项目、合同、客户…', 'Search projects, contracts, clients…')}</span>
            <kbd>{/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd>
          </button>
          <div className="spacer" />
          <button
            className="language"
            onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
            title={t('Switch to English', '切换为中文')}
          >
            <Languages size={18} />
            <span>{t('中文', 'EN')}</span>
          </button>
          <button
            className="icon"
            aria-label={t('切换主题', 'Toggle theme')}
            onClick={() => setDark(!dark)}
          >
            {dark ? <Sun size={19} /> : <Moon size={18} />}
          </button>
          <button className="icon bell" aria-label={t('提醒', 'Alerts')} onClick={() => go('risks')}>
            <Bell size={19} />
            {count > 0 && <i />}
          </button>
          <i className="divider" />
          <button
            className="avatar"
            onClick={() => go('settings')}
            title={t('本地个人工作区', 'Personal workspace')}
          >
            SF
          </button>
        </div>
        <main key={page + (id || '')}>
          {page === 'home' ? (
            <Dashboard />
          ) : page === 'projects' ? (
            p ? (
              <ProjectDetail p={p} />
            ) : (
              <Projects />
            )
          ) : page === 'contracts' ? (
            <Contracts />
          ) : page === 'risks' ? (
            <Monitor />
          ) : page === 'payments' ? (
            <Payments />
          ) : page === 'timeline' ? (
            <Timeline />
          ) : (
            <Settings />
          )}
        </main>
      </div>
      {modal && (
        <div key={JSON.stringify([modal.type, modal.id, modal.item, modal.draft])}>
          {modal.type === 'search' ? (
            <SearchModal />
          ) : ['project', 'task', 'receipt', 'record', 'report', 'approve'].includes(modal.type) ? (
            <ProjectModals />
          ) : ['version', 'contract'].includes(modal.type) ? (
            <ContractModals />
          ) : ['risk', 'draft'].includes(modal.type) ? (
            <RiskModals />
          ) : (
            <SettingsModals />
          )}
        </div>
      )}
    </div>
  )
}

function App() {
  const [lang, setLanguage] = useState<Lang>(localStorage.lang === 'en' ? 'en' : 'zh')
  const [dark, setTheme] = useState(localStorage.theme === 'dark')
  const [vault, changeVault] = useState<Vault>()
  const [fatal, setFatal] = useState('')
  const [route, setRoute] = useState(location.hash.slice(1))
  const [modal, open] = useState<Overlay | null>(null)
  const [date, setDate] = useState(today)
  const [busy, setBusy] = useState(false)
  const [toast, toastSet] = useState({ msg: '', error: false })
  const timer = useRef(0)
  const t: Translator = (cn, en) => (lang === 'zh' ? cn : en)
  function notice(msg: string, error = false) {
    clearTimeout(timer.current)
    toastSet({ msg, error })
    timer.current = window.setTimeout(() => toastSet({ msg: '', error: false }), error ? 6200 : 3100)
  }
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.lang = lang
    localStorage.theme = dark ? 'dark' : 'light'
  }, [lang, dark])
  useEffect(() => {
    async function boot() {
      let v = await api<Vault>('state')
      if (!v.locked && !v.data) {
        const data = demo()
        if (!validateState(data)) throw Error('invalid_state')
        v = await api<Vault>('save', { revision: v.revision, data })
      }
      if (!v.locked && !validateState(v.data)) throw Error('invalid_state')
      changeVault(v)
    }
    boot().catch((err) => setFatal(errorText(err, t)))
    function routeChanged() {
      open(null)
      setRoute(location.hash.slice(1))
      window.scrollTo(0, 0)
    }
    function hotkey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!document.querySelector('dialog[open]')) open({ type: 'search' })
      }
    }
    function watchLock(e: StorageEvent) {
      if (e.key === 'lockTime') location.reload()
    }
    window.addEventListener('storage', watchLock)
    const tick = window.setInterval(() => setDate(today()), 15000)
    window.addEventListener('hashchange', routeChanged)
    window.addEventListener('keydown', hotkey)
    return () => {
      clearInterval(tick)
      window.removeEventListener('storage', watchLock)
      window.removeEventListener('hashchange', routeChanged)
      window.removeEventListener('keydown', hotkey)
    }
  }, [])
  useEffect(() => {
    const el = document.querySelector<HTMLElement>('#toast')!
    if (toast.msg) {
      el.hidePopover?.()
      el.showPopover?.()
    } else el.hidePopover?.()
  }, [toast])
  const [view, id] = route.split('/')
  const page = pages.find((x) => x === view) || 'home'
  function go(page: Page, id?: string) {
    open(null)
    location.hash = page + (id ? '/' + id : '')
  }
  async function save(data: State, success?: string) {
    if (!vault || busy) return false
    setBusy(true)
    try {
      if (!validateState(data)) throw Error('invalid_state')
      changeVault(await api<Vault>('save', { revision: vault.revision, data }))
      open(null)
      notice(success || t('已保存到本机', 'Saved locally'))
      return true
    } catch (err) {
      notice(errorText(err, t), true)
      return false
    } finally {
      setBusy(false)
    }
  }
  const state = vault?.data
  const toastEl = (
    <div id="toast" role="status" popover="manual" className={toast.error ? 'bad' : ''}>
      {toast.msg && (
        <>
          {toast.error ? <CircleAlert size={16} /> : <Check size={16} />}
          {toast.msg}
          <button onClick={() => toastSet({ msg: '', error: false })}>
            <X size={15} />
          </button>
        </>
      )}
    </div>
  )
  if (!vault || vault.locked || !state)
    return (
      <div className="start">
        {toastEl}
        <section className="panel stack">
          <Logo />
          <p>Protect your work. Secure your income.</p>
          {fatal ? (
            <>
              <p className="danger">{fatal}</p>
              <button className="btn" onClick={() => location.reload()}>
                {t('重试', 'Retry')}
              </button>
            </>
          ) : vault?.locked ? (
            <form
              className="stack"
              onSubmit={async (e) => {
                e.preventDefault()
                setBusy(true)
                try {
                  const next = await api<Vault>('unlock', {
                    password: new FormData(e.currentTarget).get('password'),
                  })
                  if (!validateState(next.data)) throw Error('invalid_state')
                  open(null)
                  changeVault(next)
                } catch (err) {
                  notice(errorText(err, t), true)
                } finally {
                  setBusy(false)
                }
              }}
            >
              <input
                type="password"
                name="password"
                placeholder={t('工作区密码', 'Workspace password')}
                autoFocus
                required
              />
              <button className="btn primary" disabled={busy}>
                <LockKeyhole size={16} />
                {t('解锁工作区', 'Unlock')}
              </button>
            </form>
          ) : (
            t('正在打开工作区…', 'Opening workspace…')
          )}
        </section>
      </div>
    )
  return (
    <AppContext.Provider
      value={{
        state,
        vault,
        lang,
        t,
        date,
        modal,
        open,
        go,
        save,
        changeVault,
        notice,
        busy,
        update: (p, success) =>
          save({ ...state, projects: [p, ...state.projects.filter((x) => x.id !== p.id)] }, success),
        ai: async (prompt, json = false) =>
          (await api<{ response: string }>('generate', { prompt, json, model: state.model })).response,
      }}
    >
      {toastEl}
      <Workspace page={page} id={id} dark={dark} setDark={setTheme} setLang={setLanguage} />
    </AppContext.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
