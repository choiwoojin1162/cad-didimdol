// 스케치 자료: 점을 공유하는 선·호·원과, 그 사이의 구속·치수.
import type { Entity, Pt } from '../types.ts'

/** 앞 스케치의 어느 점·원에서 투영했는지. 그쪽이 바뀌면 따라갑니다. */
export type Src = [sketch: string, id: string]
export type GP = { id: string; x: number; y: number; /** 몸체에서 투영한 점: 움직이지 않습니다 */ fixed?: boolean; src?: Src }
export type Curve = { id: string; aux?: boolean; /** 몸체에서 투영한 선 */ proj?: boolean; src?: Src } & (
  | { kind: 'line'; a: string; b: string }
  | { kind: 'circle'; c: string; r: number }
  | { kind: 'arc'; c: string; a: string; b: string }) // a에서 b까지 반시계 방향
export type GeoType = 'co' | 'on' | 'mid' | 'hor' | 'ver' | 'par' | 'perp' | 'tan' | 'conc' | 'eq' | 'sym' | 'col' | 'fix'
export type DimType = 'len' | 'dist' | 'dx' | 'dy' | 'pl' | 'ang' | 'dia' | 'rad'
export type Con = {
  id: string; type: GeoType | DimType; refs: string[]
  /** 치수값(mm, 도) */ v?: number; /** 이름(d0, d1…)과 식 */ name?: string; expr?: string
  /** 방향 부호: 치수를 바꿔도 반대편으로 뒤집히지 않게 합니다 */ s?: number[]
  /** 참조 치수: 모양을 정하지 않고 재기만 합니다 */ ref?: boolean
  /** 치수 글자의 위치(기준점에서). 고정 구속에서는 고정한 좌표 */ at?: Pt
  /** 간격띄우기가 만든 딸린 치수: 화면에 따로 그리지 않습니다 */ hide?: boolean
}
export type Geo = { pts: GP[]; cur: Curve[]; con: Con[] }

export const DIMS: DimType[] = ['len', 'dist', 'dx', 'dy', 'pl', 'ang', 'dia', 'rad']
export const isDim = (c: Con) => (DIMS as string[]).includes(c.type)
export const empty = (): Geo => ({ pts: [], cur: [], con: [] })
export const uid = () => Math.random().toString(36).slice(2, 8)
/** 원점 O와 두 축 X, Y는 모든 스케치에 있고 저장하지 않습니다. */
export const BASE: Geo = { pts: [{ id: 'O', x: 0, y: 0, fixed: true }, { id: 'X1', x: 100, y: 0, fixed: true }, { id: 'Y1', x: 0, y: 100, fixed: true }], cur: [{ id: 'X', kind: 'line', a: 'O', b: 'X1', aux: true }, { id: 'Y', kind: 'line', a: 'O', b: 'Y1', aux: true }], con: [] }

export type Look = { p: (id: string) => Pt; c: (id: string) => Curve; isPt: (id: string) => boolean; has: (id: string) => boolean; r: (c: Curve) => number }
export function look(g: Geo): Look {
  const P = new Map([...BASE.pts, ...g.pts].map((p) => [p.id, p])), C = new Map([...BASE.cur, ...g.cur].map((c) => [c.id, c]))
  const p = (id: string): Pt => { const q = P.get(id)!; return [q.x, q.y] }
  return { p, c: (id) => C.get(id)!, isPt: (id) => P.has(id), has: (id) => P.has(id) || C.has(id),
    r: (c) => (c.kind === 'circle' ? c.r : c.kind === 'arc' ? Math.hypot(p(c.a)[0] - p(c.c)[0], p(c.a)[1] - p(c.c)[1]) : 0) }
}
export const ptsOf = (c: Curve): string[] => (c.kind === 'line' ? [c.a, c.b] : c.kind === 'arc' ? [c.c, c.a, c.b] : [c.c])

/** 선택한 것을 지우고, 거기에 걸린 구속과 아무도 쓰지 않는 점도 정리합니다. */
export function remove(g: Geo, ids: Set<string>): Geo {
  // 간격띄우기의 대표 치수를 지우면 화면에 안 보이는 딸린 치수도 함께 지웁니다
  const lead = new Set(g.con.filter((c) => ids.has(c.id) && c.name).map((c) => c.name)), con0 = g.con.filter((c) => !ids.has(c.id) && !(c.hide && lead.has(c.expr)))
  const cur = g.cur.filter((c) => !ids.has(c.id) && !ptsOf(c).some((p) => ids.has(p)))
  const before = new Set(g.cur.flatMap(ptsOf)), used = new Set(cur.flatMap(ptsOf))
  const pts = g.pts.filter((p) => !ids.has(p.id) && (used.has(p.id) || !before.has(p.id)))
  const alive = new Set([...pts.map((p) => p.id), ...cur.map((c) => c.id), 'O', 'X', 'Y'])
  let con = con0.filter((c) => c.refs.every((r) => alive.has(r)))
  // 대표 치수가 걸린 선만 지웠으면 남은 것 가운데 하나가 대표가 됩니다
  for (const c of con0) if (c.name && !con.includes(c)) { const heir = con.find((q) => q.hide && q.expr === c.name); if (heir) con = con.map((q) => { if (q !== heir) return q; const { expr, hide, ...r } = q; void expr; void hide; return { ...r, name: c.name } }) }
  const held = new Set([...used, ...con.flatMap((c) => c.refs)])
  return { pts: pts.filter((p) => held.has(p.id)), cur, con }
}
/** 점 b를 점 a에 합칩니다 (일치 구속). */
export function merge(g: Geo, a: string, b: string): Geo {
  const m = (id: string) => (id === b ? a : id)
  const cur = g.cur.map((c) => (c.kind === 'line' ? { ...c, a: m(c.a), b: m(c.b) } : c.kind === 'arc' ? { ...c, c: m(c.c), a: m(c.a), b: m(c.b) } : { ...c, c: m(c.c) }))
  const con = g.con.map((c) => ({ ...c, refs: c.refs.map(m) })).filter((c) => new Set(c.refs).size === c.refs.length)
  return { pts: g.pts.filter((p) => p.id !== b), cur, con }
}

// ---------- 예전 형식(도형 묶음)에서 옮기기 ----------
export function upgrade(entities: Entity[]): Geo {
  const g = empty()
  let n = 0
  const P = (x: number, y: number) => { const id = `p${n++}`; g.pts.push({ id, x, y }); return id }
  const L = (a: string, b: string, aux = false) => { const id = `c${n++}`; g.cur.push({ id, kind: 'line', a, b, ...(aux ? { aux } : {}) }); return id }
  const K = (type: Con['type'], refs: string[], v?: number, s?: number[]) => { g.con.push({ id: `k${n++}`, type, refs, ...(v !== undefined ? { v } : {}), ...(s ? { s } : {}) }) }
  const pin = (p: string, x: number | null, y: number | null) => {
    if (x === 0 && y === 0) return K('co', [p, 'O'])
    if (x !== null) x === 0 ? K('on', [p, 'Y']) : K('dx', ['O', p], Math.abs(x), [Math.sign(x)])
    if (y !== null) y === 0 ? K('on', [p, 'X']) : K('dy', ['O', p], Math.abs(y), [Math.sign(y)])
  }
  for (const e of entities) {
    const f = e.fix ?? {}
    if (e.kind === 'rect') {
      const q = [P(e.x, e.y), P(e.x + e.w, e.y), P(e.x + e.w, e.y + e.h), P(e.x, e.y + e.h)]
      const l = q.map((p, i) => L(p, q[(i + 1) % 4]))
      K('hor', [l[0]]); K('ver', [l[1]]); K('hor', [l[2]]); K('ver', [l[3]])
      if (f.w) K('len', [l[0]], e.w)
      if (f.h) K('len', [l[1]], e.h)
      if (f.x || f.y) pin(q[0], f.x ? e.x : null, f.y ? e.y : null)
      if (f.x1 || f.y1) pin(q[2], f.x1 ? e.x + e.w : null, f.y1 ? e.y + e.h : null)
    } else if (e.kind === 'circle') {
      const c = P(e.cx, e.cy), id = `c${n++}`
      g.cur.push({ id, kind: 'circle', c, r: e.d / 2 })
      if (f.d) K('dia', [id], e.d)
      pin(c, f.cx ? e.cx : null, f.cy ? e.cy : null)
    } else if (e.kind === 'poly') {
      const c = P(e.cx, e.cy), m = polygon(g, () => `q${n++}`, c, [e.cx, e.cy], e.s / 2, Math.max(3, Math.round(e.n)))
      if (f.s) K('dia', [m], e.s)
      pin(c, f.cx ? e.cx : null, f.cy ? e.cy : null)
    } else if (e.kind === 'slot') {
      const s = slot(g, () => `q${n++}`, e.v ? [e.cx, e.cy - e.l / 2] : [e.cx - e.l / 2, e.cy], e.v ? [e.cx, e.cy + e.l / 2] : [e.cx + e.l / 2, e.cy], e.d / 2)
      const m = P(e.cx, e.cy)
      K('mid', [m, s.axis])
      if (f.l) K('len', [s.axis], e.l)
      if (f.d) K('dia', [s.arc], e.d)
      pin(m, f.cx ? e.cx : null, f.cy ? e.cy : null)
    } else {
      const q = e.pts.map((p) => P(p[0], p[1])), m = e.closed ? q.length : q.length - 1
      for (let i = 0; i < m; i++) {
        const j = (i + 1) % q.length, l = L(q[i], q[j]), [a, b] = [e.pts[i], e.pts[j]]
        const t = e.hv ? e.hv[i] : Math.abs(a[1] - b[1]) < 1e-6 ? 'H' : Math.abs(a[0] - b[0]) < 1e-6 ? 'V' : ''
        if (t) K(t === 'H' ? 'hor' : 'ver', [l])
        if (f[`L${i}`]) K('len', [l], Math.hypot(a[0] - b[0], a[1] - b[1]))
      }
      e.pts.forEach((p, i) => { if (f[`X${i}`] || f[`Y${i}`]) pin(q[i], f[`X${i}`] ? p[0] : null, f[`Y${i}`] ? p[1] : null) })
    }
  }
  return g
}
/** 정다각형: 꼭짓점은 바깥 보조원 위에, 변은 같은 길이로. 안쪽 보조원의 지름이 맞변 거리입니다. */
export function polygon(g: Geo, id: () => string, c: string, [cx, cy]: Pt, r: number, n: number): string {
  const R = r / Math.cos(Math.PI / n), v = Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + Math.PI / n + (i * 2 * Math.PI) / n, p = id()
    g.pts.push({ id: p, x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) })
    return p
  })
  const out = id(), inn = id()
  g.cur.push({ id: out, kind: 'circle', c, r: R, aux: true }, { id: inn, kind: 'circle', c, r, aux: true })
  const l = v.map((p, i) => { const k = id(); g.cur.push({ id: k, kind: 'line', a: p, b: v[(i + 1) % n] }); return k })
  v.forEach((p) => g.con.push({ id: id(), type: 'on', refs: [p, out] }))
  l.slice(1).forEach((k) => g.con.push({ id: id(), type: 'eq', refs: [l[0], k] }))
  g.con.push({ id: id(), type: 'tan', refs: [l[0], inn] }, { id: id(), type: 'hor', refs: [l[n - 1]] })
  return inn
}
/** 슬롯: 두 중심을 잇는 보조선, 나란한 선 2개, 양 끝 반원 2개 */
export function slot(g: Geo, id: () => string, a: Pt, b: Pt, r: number): { axis: string; arc: string; a: string; b: string } {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [-u[1] * r, u[0] * r]
  const P = (x: number, y: number) => { const p = id(); g.pts.push({ id: p, x, y }); return p }
  const ca = P(...a), cb = P(...b), a1 = P(a[0] - n[0], a[1] - n[1]), b1 = P(b[0] - n[0], b[1] - n[1]), b2 = P(b[0] + n[0], b[1] + n[1]), a2 = P(a[0] + n[0], a[1] + n[1])
  const [axis, l1, l2, r1, r2] = [id(), id(), id(), id(), id()]
  g.cur.push({ id: axis, kind: 'line', a: ca, b: cb, aux: true }, { id: l1, kind: 'line', a: a1, b: b1 }, { id: r1, kind: 'arc', c: cb, a: b1, b: b2 }, { id: l2, kind: 'line', a: b2, b: a2 }, { id: r2, kind: 'arc', c: ca, a: a2, b: a1 })
  for (const l of [l1, l2]) for (const q of [r1, r2]) g.con.push({ id: id(), type: 'tan', refs: [l, q] })
  g.con.push({ id: id(), type: 'eq', refs: [r1, r2] })
  if (Math.abs(u[1]) < 1e-9) g.con.push({ id: id(), type: 'hor', refs: [axis] })
  else if (Math.abs(u[0]) < 1e-9) g.con.push({ id: id(), type: 'ver', refs: [axis] })
  return { axis, arc: r1, a: ca, b: cb }
}
