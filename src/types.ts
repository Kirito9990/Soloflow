export type Lang = 'zh' | 'en'
export type Phase = 'active' | 'review' | 'delivered' | 'closed'
export type TaskKind = 'task' | 'revision' | 'extra' | 'request'
export type Kind = 'deposit' | 'stage' | 'final'
export type Task = {
  id: string
  title: string
  kind: TaskKind
  approved?: boolean
  done: boolean
  date: string
}
export type Installment = { id: string; kind: Kind; amount: number; due: string }
export type Receipt = { id: string; installmentId: string; amount: number; date: string; note: string }
export type Terms = { scope: string; amount: number; delivery: string; revisions: number; due: string }
export type Attachment = { name: string; base64: string }
export type Version = {
  id: string
  text: string
  terms: Terms
  date: string
  confirmed: boolean
  source: 'import' | 'template' | 'manual' | 'ollama'
  original?: Attachment
}
export type EventKind =
  'project' | 'contract' | 'task' | 'delivery' | 'feedback' | 'payment' | 'draft' | 'note' | 'acceptance'
export type Activity = {
  id: string
  kind: EventKind
  title: string
  detail: string
  date: string
  attachment?: Attachment
}
export type Project = {
  id: string
  name: string
  client: string
  amount: number
  deadline: string
  phase: Phase
  tasks: Task[]
  installments: Installment[]
  receipts: Receipt[]
  versions: Version[]
  events: Activity[]
  demo?: boolean
  icon?: number
}
export type State = { schema: 1; projects: Project[]; model: string }
export type Risk = {
  id: string
  kind: 'revision' | 'extra' | 'request' | 'overdue' | 'upcoming'
  title: string
  reason: string
  quote: string
  suggestion: string
  installmentId?: string
  taskId?: string
}
