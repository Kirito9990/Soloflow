import type { Activity, EventKind, Project, State, TaskKind, Phase } from './types.ts'
import { today, shift } from './domain.ts'

export const uid = () => crypto.randomUUID()
export function event(kind: EventKind, title: string, detail = '', date = today()): Activity {
  return { id: uid(), kind, title, detail, date }
}
export function blank(): State {
  return { schema: 1, projects: [], model: '' }
}
export function demo(day = today()): State {
  const back = (n: number) => shift(day, n)
  const monthDay = (n: number) => {
    const d = new Date(day + 'T12:00:00')
    d.setDate(1)
    d.setMonth(d.getMonth() - n)
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), '06'].join('-')
  }
  function make(
    name: string,
    client: string,
    scope: string,
    delivery: string,
    total: number,
    deposit: number,
    deadline: string,
    due: string,
    phase: Phase,
    icon: number,
    paidOn: string,
  ) {
    const id = uid(),
      start = shift(paidOn, -1)
    const text = [
      name + '服务合同',
      '委托方：' + client,
      '服务范围：' + scope,
      '合同金额：人民币 ' + total + ' 元',
      '交付标准：' + delivery,
      '免费修改次数：2 次',
      '交付日期：' + deadline,
      deposit === total
        ? '全款 ' + total + ' 元。'
        : '预付款 ' + deposit + ' 元，尾款 ' + (total - deposit) + ' 元。',
      '付款期限：' + due + ' 前结清全部款项。',
      '超出约定范围的工作须另行书面确认。',
    ].join('\n')
    const p: Project = {
      id: uid(),
      name,
      client,
      amount: total * 100,
      deadline,
      phase,
      icon,
      demo: true,
      installments: [
        { id, kind: total === deposit ? 'final' : 'deposit', amount: deposit * 100, due: paidOn },
      ],
      receipts: [{ id: uid(), installmentId: id, amount: deposit * 100, date: paidOn, note: '银行转账' }],
      versions: [
        {
          id: uid(),
          date: start,
          source: 'import',
          confirmed: true,
          text,
          terms: { scope, amount: total * 100, delivery, revisions: 2, due },
          original: {
            name: name + '服务合同.txt',
            base64: btoa(
              Array.from(new TextEncoder().encode(text), (v) => String.fromCharCode(v)).join(''),
            ),
          },
        },
      ],
      tasks: [],
      events: [
        event('project', '创建项目', name + ' · ' + client, start),
        event('contract', '导入并确认合同 V1', name + '服务合同.txt', start),
        event(
          'payment',
          deposit === total ? '已收全款' : '已收预付款',
          '¥' + deposit + ' · 银行转账',
          paidOn,
        ),
      ],
    }
    if (deposit < total)
      p.installments.push({ id: uid(), kind: 'final', amount: (total - deposit) * 100, due })
    return p
  }
  function add(p: Project, title: string, kind: TaskKind, date: string, done: boolean) {
    p.tasks.push({ id: uid(), title, kind, date, done })
    p.events.push(event('task', title, done ? '已完成' : '待处理', date))
  }
  const video = make(
    '品牌宣传片剪辑',
    '光影传媒',
    '剪辑一支 90 秒品牌宣传片，含调色、字幕与混音。',
    '交付一版 4K 横屏 MP4 成片。',
    5000,
    2000,
    back(-10),
    back(-7),
    'delivered',
    0,
    back(-26),
  )
  add(video, '素材整理与粗剪', 'task', back(-23), true)
  add(video, '第 1 次修改 · 调整片头与字幕', 'revision', back(-18), true)
  add(video, '第 2 次修改 · 调整背景音乐', 'revision', back(-13), true)
  video.events.push(
    event('delivery', '交付 4K 成片', '宣传片_final.mp4 · 90 秒，3840 × 2160', back(-10)),
    event('acceptance', '客户确认验收', '客户反馈：成片已通过内部审核，可以结算。', back(-9)),
    event('feedback', '客户提出第三次修改', '请再替换片尾标志，并调整字幕颜色。', back(-1)),
  )
  add(video, '第 3 次修改 · 替换片尾标志与字幕颜色', 'revision', back(-1), false)
  const app = make(
    '移动端 UI 设计',
    '星辰科技',
    '设计移动端商城的首页与详情页。',
    'Figma 设计稿及切图',
    12000,
    6000,
    back(9),
    back(12),
    'active',
    1,
    back(-8),
  )
  add(app, '首页原型确认', 'task', back(-5), true)
  add(app, '新增平板端适配', 'request', back(-2), false)
  const brand = make(
    '品牌视觉设计',
    '山野咖啡',
    '设计标志与基础品牌视觉。',
    '矢量文件与品牌手册 PDF',
    8500,
    4250,
    back(6),
    back(8),
    'review',
    2,
    back(-11),
  )
  add(brand, '提交视觉方案', 'task', back(-2), true)
  const web = make(
    '官网改版开发',
    '云帆网络',
    '设计并开发企业官网。',
    '响应式官网源码',
    15000,
    4500,
    back(20),
    back(24),
    'active',
    3,
    back(-3),
  )
  add(web, '网站信息架构', 'task', back(-2), true)
  add(web, '首页开发', 'task', day, false)
  const history: [string, string, number][] = [
    ['产品摄影与精修', '素简家居', 7800],
    ['电商详情页设计', '初禾生活', 11600],
    ['播客音频制作', '岛屿电台', 6400],
    ['插画与包装', '北岸烘焙', 9400],
    ['活动海报设计', '南风书店', 3600],
    ['短片配乐', '落日影业', 5600],
    ['产品演示动画', '知行软件', 8700],
    ['企业画册', '云川建筑', 4600],
    ['展会主视觉', '暮光展览', 6800],
    ['形象照拍摄', '知远教育', 3200],
    ['专栏撰稿', '清泉文化', 2300],
  ]
  const past = history.map(([name, client, amount], i) => {
    const date = monthDay(i + 1)
    const p = make(
      name,
      client,
      name,
      '经双方确认的最终文件',
      amount,
      amount,
      date,
      date,
      'closed',
      i + 4,
      date,
    )
    p.events.push(event('acceptance', '已验收', name, date))
    return p
  })
  return { ...blank(), projects: [video, app, brand, web, ...past] }
}
