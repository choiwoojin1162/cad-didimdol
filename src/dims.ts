// 치수 확정(구속)을 다루는 곳.
// 가로축과 세로축을 따로 보고, 점들이 "치수"와 "수평/수직"으로 원점까지 이어져 있으면 정해진 것으로 봅니다.
import type { Entity, Pt } from './types.ts'

type Axis = 'x' | 'y'
type Edge = { axis: Axis; a: number; b: number; key: string | null } // a = -1 이면 원점
export type DimState = 'fixed' | 'free' | 'ref'
const r3 = (n: number) => Math.round(n * 1000) / 1000

export const hvOf = (pts: Pt[], closed: boolean) =>
  pts.slice(0, closed ? undefined : -1).map((p, i) => {
    const q = pts[(i + 1) % pts.length]
    return Math.abs(p[1] - q[1]) < 1e-6 ? 'H' as const : Math.abs(p[0] - q[0]) < 1e-6 ? 'V' as const : '' as const
  })
function nodes(e: Entity): Record<Axis, number[]> {
  if (e.kind === 'rect') return { x: [e.x, e.x + e.w], y: [e.y, e.y + e.h] }
  if (e.kind === 'line') return { x: e.pts.map((p) => p[0]), y: e.pts.map((p) => p[1]) }
  return { x: [e.cx], y: [e.cy] }
}
function withNodes(e: Entity, n: Record<Axis, number[]>): Entity {
  if (e.kind === 'rect') return { ...e, x: r3(n.x[0]), w: r3(n.x[1] - n.x[0]), y: r3(n.y[0]), h: r3(n.y[1] - n.y[0]) }
  if (e.kind === 'line') return { ...e, pts: n.x.map((x, i) => [r3(x), r3(n.y[i])] as Pt) }
  return { ...e, cx: r3(n.x[0]), cy: r3(n.y[0]) }
}
export const scalars = (e: Entity): string[] => (e.kind === 'circle' ? ['d'] : e.kind === 'poly' ? ['s'] : e.kind === 'slot' ? ['l', 'd'] : [])
function edges(e: Entity): Edge[] {
  if (e.kind === 'rect') return [
    { axis: 'x', a: 0, b: 1, key: 'w' }, { axis: 'y', a: 0, b: 1, key: 'h' },
    { axis: 'x', a: -1, b: 0, key: 'x' }, { axis: 'y', a: -1, b: 0, key: 'y' }, { axis: 'x', a: -1, b: 1, key: 'x1' }, { axis: 'y', a: -1, b: 1, key: 'y1' }]
  if (e.kind !== 'line') return [{ axis: 'x', a: -1, b: 0, key: 'cx' }, { axis: 'y', a: -1, b: 0, key: 'cy' }]
  const n = e.pts.length
  return [
    ...(e.hv ?? hvOf(e.pts, e.closed)).flatMap((t, i): Edge[] => {
      const b = (i + 1) % n
      return t === 'H' ? [{ axis: 'x', a: i, b, key: `L${i}` }, { axis: 'y', a: i, b, key: null }] : t === 'V' ? [{ axis: 'y', a: i, b, key: `L${i}` }, { axis: 'x', a: i, b, key: null }] : []
    }),
    ...e.pts.flatMap((_, i): Edge[] => [{ axis: 'x', a: -1, b: i, key: `X${i}` }, { axis: 'y', a: -1, b: i, key: `Y${i}` }]),
  ]
}
const active = (e: Entity) => edges(e).filter((q) => q.key === null || e.fix?.[q.key])
function reach(list: Edge[], axis: Axis, from: number) {
  const seen = new Set([from])
  for (let grew = true; grew;) {
    grew = false
    for (const q of list) if (q.axis === axis && seen.has(q.a) !== seen.has(q.b)) { seen.add(q.a); seen.add(q.b); grew = true }
  }
  return seen
}
export function dimState(e: Entity, key: string): DimState {
  if (e.fix?.[key]) return 'fixed'
  if (scalars(e).includes(key)) return 'free'
  const q = edges(e).find((k) => k.key === key)
  return q && reach(active(e), q.axis, q.a).has(q.b) ? 'ref' : 'free'
}
/** 아직 정해지지 않은 값의 수. 0이면 완전히 정해진 도형입니다. */
export function freeCount(e: Entity): number {
  let n = scalars(e).filter((k) => !e.fix?.[k]).length
  const list = active(e), v = nodes(e)
  for (const axis of ['x', 'y'] as const) {
    const seen = reach(list, axis, -1)
    v[axis].forEach((_, i) => { if (!seen.has(i)) { n++; reach(list, axis, i).forEach((k) => seen.add(k)) } })
  }
  return n
}
export function dimValue(e: Entity, key: string): number {
  if (scalars(e).includes(key)) return (e as any)[key]
  const q = edges(e).find((k) => k.key === key)
  if (!q) return NaN
  const v = nodes(e)[q.axis]
  return r3(q.a < 0 ? v[q.b] : Math.abs(v[q.b] - v[q.a]))
}
/** 치수를 넣고 확정합니다. 이미 다른 치수로 정해진 값이면 null. */
export function setDim(e: Entity, key: string, val: number): Entity | null {
  // 사각형 반대쪽 모서리가 원점에 붙어 있었다면, 시작점을 직접 적는 순간 기준을 옮깁니다
  if (e.kind === 'rect' && (key === 'x' || key === 'y') && e.fix?.[`${key}1`]) e = release(e, `${key}1`)
  if (dimState(e, key) === 'ref') return null
  const fix = { ...e.fix, [key]: true as const }
  if (scalars(e).includes(key)) return { ...e, [key]: val, fix } as Entity
  const target = edges(e).find((k) => k.key === key)
  if (!target) return null
  const old = nodes(e), next = { x: [...old.x], y: [...old.y] }, ax = target.axis
  const list = active({ ...e, fix }).filter((q) => q.axis === ax)
  const comp = reach(list, ax, target.b)
  const done = new Set([comp.has(-1) ? -1 : target.a])
  const at = (v: number[], i: number) => (i < 0 ? 0 : v[i])
  for (let grew = true; grew;) {
    grew = false
    for (const q of list) {
      if (done.has(q.a) === done.has(q.b)) continue
      let gap = at(old[ax], q.b) - at(old[ax], q.a)
      if (q.key === key) gap = q.a < 0 ? val : val * (gap < 0 ? -1 : 1)
      if (done.has(q.a)) { next[ax][q.b] = at(next[ax], q.a) + gap; done.add(q.b) } else { next[ax][q.a] = at(next[ax], q.b) - gap; done.add(q.a) }
      grew = true
    }
  }
  return { ...withNodes(e, next), fix }
}
export function release(e: Entity, key: string): Entity {
  const fix = { ...e.fix }
  delete fix[key]
  return { ...e, fix }
}
/** 값은 그대로 두고 확정만 합니다 (원점이나 다른 점에 붙여 그렸을 때). */
export const pin = (e: Entity, key: string): Entity => (dimState(e, key) === 'free' ? { ...e, fix: { ...e.fix, [key]: true } } : e)

/** 끌기: 정해지지 않은 부분만 움직입니다. node가 없으면 전체를 잡은 것입니다. */
export function drag(e: Entity, node: { x: number; y: number } | null, dx: number, dy: number): { e: Entity; moved: boolean } {
  const list = active(e), v = nodes(e), out = { x: [...v.x], y: [...v.y] }
  let moved = false
  for (const [axis, by] of [['x', dx], ['y', dy]] as const) {
    if (!by) continue
    const held = reach(list, axis, -1)
    const go = node ? [...reach(list, axis, node[axis])] : v[axis].map((_, i) => i)
    if (node && held.has(node[axis])) continue
    for (const i of go) if (i >= 0 && !held.has(i)) { out[axis][i] += by; moved = true }
  }
  const n = withNodes(e, out)
  return n.kind === 'rect' && (n.w <= 0 || n.h <= 0) ? { e, moved: false } : { e: n, moved }
}
export function reverseLine(e: Entity & { kind: 'line' }): Entity & { kind: 'line' } {
  const n = e.pts.length, fix: Record<string, true> = {}
  for (const k of Object.keys(e.fix ?? {})) fix[k[0] === 'L' ? `L${n - 2 - Number(k.slice(1))}` : `${k[0]}${n - 1 - Number(k.slice(1))}`] = true
  return { ...e, pts: [...e.pts].reverse(), hv: [...(e.hv ?? hvOf(e.pts, false))].reverse(), fix }
}
