// 과제 하나를 만드는 동안 있었던 일을 순서대로 적습니다: 만들고, 고치고, 지우고, 되돌리고, 틀린 것까지 모두.
// 완성된 모형에는 남지 않는 시행착오를 AI 코치가 읽을 수 있게 하는 자료입니다.
import type { Doc, Feature } from './types.ts'
import { describe, story } from './coach.ts'
import { PASS } from './level.ts'
import type { Print } from './kernel.ts'

export type Kind = '만듦' | '고침' | '지움' | '되돌림' | '오류' | '막힘' | '채점' | '도움'
export type Item = { /** 시작하고 지난 시간(초). 오래 쉰 시간은 뺍니다 */ s: number; k: Kind; text: string; /** 어느 작업인지 */ f?: string; /** 이어서 몇 번 */ n?: number }
export type Journal = { task: string; at: number; /** 마지막으로 적은 때 */ last: number; items: Item[] }
export const begin = (task: string, now = Date.now()): Journal => ({ task, at: now, last: now, items: [] })
export const reviveJournal = (v: any, task: string): Journal => (v && v.task === task && Array.isArray(v.items) && Number.isFinite(v.last) ? { ...v, items: v.items.filter((i: any) => i && typeof i.text === 'string' && Number.isFinite(i.s)) } : begin(task))
const REST = 120, MAX = 400
/** 한 줄 적기. 같은 작업을 이어서 고친 것은 한 줄로 묶습니다. 2분 넘게 쉰 시간은 2분으로 셉니다. */
export function write(j: Journal, list: Omit<Item, 's'>[], now = Date.now()): Journal {
  if (!list.length) return j
  const s = Math.round((j.items.at(-1)?.s ?? 0) + Math.min(REST, Math.max(0, (now - j.last) / 1000))), items = [...j.items]
  for (const i of list) {
    const p = items.at(-1)
    if (p && i.f && p.f === i.f && i.k === '고침' && (p.k === '고침' || p.k === '만듦')) items[items.length - 1] = { ...p, s, text: i.text, n: (p.n ?? 1) + (p.k === '고침' ? 1 : 0) }
    else if (p && p.k === i.k && p.text === i.text) items[items.length - 1] = { ...p, s, n: (p.n ?? 1) + 1 }
    else items.push({ s, ...i })
  }
  return { ...j, last: now, items: items.slice(-MAX) }
}
const shape = (f: Feature) => JSON.stringify(f.type === 'sketch' ? [f.plane, f.offset, f.geo.pts.map((p) => [Math.round(p.x * 100), Math.round(p.y * 100)]), f.geo.cur, f.geo.con.length] : { ...f, name: '', ex: undefined })
/** 바뀌기 전과 후를 견주어 무슨 일이 있었는지 알아냅니다. 앞 작업을 고쳐서 저절로 따라 바뀐 것은 적지 않습니다. */
export function diff(a: Doc, b: Doc, undo = false): Omit<Item, 's'>[] {
  const A = new Map(a.map((f) => [f.id, f])), B = new Set(b.map((f) => f.id)), say = (f: Feature, d: Doc) => `${f.name}: ${describe(f, d)}`
  const gone = a.filter((f) => !B.has(f.id)), made = b.filter((f) => !A.has(f.id)), changed = made.length || gone.length ? undefined : b.find((f) => shape(f) !== shape(A.get(f.id)!))
  const out: Omit<Item, 's'>[] = [...gone.map((f) => ({ k: '지움' as Kind, text: say(f, a), f: f.id })), ...made.map((f) => ({ k: '만듦' as Kind, text: say(f, b), f: f.id })), ...(changed ? [{ k: '고침' as Kind, text: say(changed, b), f: changed.id }] : [])]
  return undo && out.length ? [{ k: '되돌림', text: out.map((i) => `${i.text} (${i.k === '만듦' ? '되살림' : i.k === '지움' ? '없앰' : '이전 값으로'})`).join(', ') }] : out
}
export type Tally = { minutes: number } & Record<'지움' | '되돌림' | '오류' | '막힘' | '채점_실패' | '도움', number>
export function tally(j: Journal): Tally {
  const n = (k: Kind) => j.items.filter((i) => i.k === k).reduce((c, i) => c + (i.n ?? 1), 0)
  return { minutes: Math.max(1, Math.round((j.items.at(-1)?.s ?? 0) / 60)), 지움: n('지움'), 되돌림: n('되돌림'), 오류: n('오류'), 막힘: n('막힘'), 채점_실패: n('채점'), 도움: n('도움') }
}
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
/** AI에게 보낼 줄들. 번호로 가리킬 수 있게 하고, 너무 길면 가운데의 평범한 줄부터 뺍니다. */
export function lines(j: Journal, max = 90): { no: number; text: string }[] {
  const all = j.items.map((i, no) => ({ no, dull: i.k === '만듦' || i.k === '고침', text: `${clock(i.s)} ${i.k} ${i.text}${(i.n ?? 1) > 1 ? ` (${i.n}번)` : ''}`.slice(0, 160) }))
  let extra = all.length - max
  return all.filter((l, i) => { if (extra > 0 && l.dull && i > 15 && i < all.length - 15) { extra--; return false } return true }).slice(-max).map(({ no, text }) => ({ no, text }))
}

// ---------- 통과한 뒤 정리하기 ----------
export type Core = { id: string; s: number; text: string; cost: number; /** 나중에 고친 횟수 */ n: number }
/** 되돌린 것, 지운 것, 겹치는 줄을 걷어 내고 완성품에 정말 쓰인 작업만 순서대로 남깁니다 */
export function tidy(j: Journal, doc: Doc): Core[] {
  let s = 0
  return story(doc).map((x) => {
    const mine = j.items.filter((t) => t.f === x.id)
    s = mine.find((t) => t.k === '만듦')?.s ?? s
    return { id: x.id, s, text: `${x.name}: ${x.say}`, cost: x.cost, n: mine.filter((t) => t.k === '고침').reduce((c, t) => c + (t.n ?? 1), 0) }
  })
}
/** 두 방법이 같은 모양에 이른 곳에서 끊은 한 구간 */
export type Section = { mine: Core[]; best: Core[]; a: number; b: number }
const same = (p: Print, q: Print) => {
  const near = (x: number, y: number, tol: number) => Math.abs(x - y) <= Math.max(1e-3, Math.abs(y) * tol), L = q.size[0]
  return near(p.v, q.v, 1e-4) && near(p.a, q.a, 1e-3) && p.size.every((x, i) => Math.abs(x - q.size[i]) <= L * 1e-3) && p.off.every((x, i) => Math.abs(x - q.off[i]) <= L * 1e-3)
}
/** 단계마다 만들어진 중간 모형을 견주어, 같은 모양이 되는 곳마다 끊습니다. 작업 종류가 달라도 모양이 같으면 같은 구간입니다. */
export function sections(mine: Core[], best: Core[], A: Print[] = [], B: Print[] = []): Section[] {
  // 끝은 채점이 이미 같다고 확인했습니다. 그 앞에서 순서대로 가장 많이 짝지어지는 곳을 찾습니다.
  const has = (l: Core[], P: Print[]) => { const ids = new Set(l.map((c) => c.id)); return P.filter((x) => ids.has(x.id)).slice(0, -1) }
  const a = has(mine, A), b = has(best, B), L = Array.from({ length: a.length + 1 }, () => Array<number>(b.length + 1).fill(0)), cut: [string, string][] = []
  for (let i = a.length - 1; i >= 0; i--) for (let k = b.length - 1; k >= 0; k--) L[i][k] = Math.max(L[i + 1][k], L[i][k + 1], same(a[i], b[k]) ? L[i + 1][k + 1] + 1 : 0)
  for (let i = 0, k = 0; i < a.length && k < b.length;) { if (same(a[i], b[k]) && L[i][k] === L[i + 1][k + 1] + 1) cut.push([a[i++].id, b[k++].id]); else if (L[i + 1][k] >= L[i][k + 1]) i++; else k++ }
  const sum = (l: Core[]) => l.reduce((n, x) => n + x.cost, 0), out: Section[] = []; let p = 0, q = 0
  for (const [x, y] of [...cut, ['', '']]) { const e = x ? mine.findIndex((c) => c.id === x) + 1 : mine.length, f = y ? best.findIndex((c) => c.id === y) + 1 : best.length, m = mine.slice(p, e), n = best.slice(q, f); if (m.length || n.length) out.push({ mine: m, best: n, a: sum(m), b: sum(n) }); p = e; q = f }
  return out
}

// ---------- 점수 ----------
/** 빠르기는 코드가 잽니다(60점). 거의 차이가 없으면 만점입니다. 과정(40점)은 AI가 기록을 읽고 매깁니다. */
export const speed = (mine: number, best: number, slack: number) => Math.round(60 * Math.min(1, (best + slack) / Math.max(1, mine)))
export const PARTS = { order: { name: '순서 세우기', max: 15 }, fix: { name: '실수 고치기', max: 15 }, care: { name: '치수 챙기기', max: 10 } } as const
export type Marks = Record<keyof typeof PARTS, number>
export const total = (sp: number, m?: Marks) => (m ? sp + m.order + m.fix + m.care : null)
/** 다음 레벨로 갈 점수인지. AI 점수가 없으면 빠르기 60점 만점의 같은 비율(51점)로 봅니다. */
export const passes = (sp: number, m?: Marks) => (total(sp, m) ?? (sp / 60) * 100) >= PASS
/** 끝낸 시도 하나의 기록 */
export type Try = { t: string; task: string; lv: number; kind: 'test' | 'learn'; mine: number; best: number; speed: number; marks?: Marks; tally: Tally; /** 정리한 작업 순서 */ steps: Core[]; /** AI가 짚은 순간 */ moments: (Item & { say: string })[] }
