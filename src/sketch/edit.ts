// 스케치를 그리고 고치는 동작. 화면과 떨어져 있어 Node에서 바로 시험합니다.
import type { Pt } from '../types.ts'
import { isDim, look, merge, polygon, ptsOf, remove, slot, uid, type Con, type Curve, type Geo, type GeoType, type Src } from './geo.ts'
import { addCon, diagnose, drag, implied, measure, quiet, setValue, type Added } from './solve.ts'
import { closest, cuts, pointAt, regions, stroke } from './regions.ts'

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]], add = (a: Pt, b: Pt, k = 1): Pt => [a[0] + b[0] * k, a[1] + b[1] * k]
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1], cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0], len = (a: Pt) => Math.hypot(a[0], a[1])
const unit = (a: Pt): Pt => { const l = len(a) || 1; return [a[0] / l, a[1] / l] }, left = (a: Pt): Pt => [-a[1], a[0]]

/** 클릭한 곳: 있는 점이면 id, 새 점이면 거기에 저절로 걸릴 구속 */
export type Hit = { p: Pt; id?: string; cons?: [GeoType, string][]; /** 몸체에서 투영한 점 */ body?: { src?: Src; /** 몸체 한가운데: 마주 보는 두 꼭짓점 */ mid?: [BodyPt, BodyPt] } }
export type BodyPt = { p: Pt; src?: Src }

/** 도형을 그리는 붓. g를 조금씩 바꿔 갑니다. */
/** 원점에 붙어 있는 선이나 호의 끝점 */
export const atOrigin = (g: Geo) => g.con.find((k) => k.type === 'co' && k.refs.includes('O') && g.cur.some((c) => !c.aux && c.kind !== 'circle' && [c.a, c.b].some((p) => p !== 'O' && k.refs.includes(p))))?.refs.find((p) => p !== 'O')
export class Pen {
  g: Geo
  constructor(g: Geo) { this.g = g }
  dot(p: Pt, more: Partial<Geo['pts'][number]> = {}) { const id = uid(); this.g = { ...this.g, pts: [...this.g.pts, { id, x: p[0], y: p[1], ...more }] }; return id }
  body(b: BodyPt) { const have = this.g.pts.find((q) => q.fixed && len(sub([q.x, q.y], b.p)) < 1e-6); return have?.id ?? this.dot(b.p, { fixed: true, ...(b.src ? { src: b.src } : {}) }) }
  con(type: Con['type'], refs: string[], v?: number, s?: number[]) { this.g = quiet(this.g, { id: uid(), type, refs, ...(v !== undefined ? { v } : {}), ...(s ? { s } : {}) }) }
  bind(id: string, h: Hit) {
    if (h.id === 'O') return this.con('co', [id, 'O'])
    if (h.id) this.g = merge(this.g, h.id, id)
    for (const [t, r] of h.cons ?? []) this.con(t, [id, r])
  }
  at(h: Hit) {
    if (h.id && h.id !== 'O') return h.id
    if (h.body?.mid) { // 몸체 한가운데: 대각선 보조선의 중간점으로 잡아야 몸체 크기를 따라갑니다
      const [a, b] = h.body.mid.map((q) => this.body(q)), l = this.line(a, b, { aux: true, proj: true }), id = this.dot(h.p)
      this.con('mid', [id, l]); return id
    }
    if (h.body) return this.body({ p: h.p, src: h.body.src })
    const id = this.dot(h.p); this.bind(id, h); return id
  }
  /** 선의 끝점. 원점에 이미 다른 선의 끝이 붙어 있으면 그 점을 같이 써서 이어진 선이 되게 합니다 */
  tip(h: Hit) { return (h.id === 'O' && atOrigin(this.g)) || this.at(h) }
  line(a: string, b: string, more: Partial<Curve> = {}) { const id = uid(); this.g = { ...this.g, cur: [...this.g.cur, { id, kind: 'line', a, b, ...more } as Curve] }; return id }
  circle(c: string, r: number, more: Partial<Curve> = {}) { const id = uid(); this.g = { ...this.g, cur: [...this.g.cur, { id, kind: 'circle', c, r, ...more } as Curve] }; return id }
  arc(c: string, a: string, b: string, more: Partial<Curve> = {}) { const id = uid(); this.g = { ...this.g, cur: [...this.g.cur, { id, kind: 'arc', c, a, b, ...more } as Curve] }; return id }
  copy() { this.g = { pts: [...this.g.pts], cur: [...this.g.cur], con: [...this.g.con] } }
}

export type Shape = 'rect' | 'rectC' | 'circle' | 'poly' | 'slot' | 'arc3' | 'arcC'
export const CLICKS: Record<Shape, number> = { rect: 2, rectC: 2, circle: 2, poly: 2, slot: 3, arc3: 3, arcC: 3 }
/** 세 점을 지나는 원의 중심 */
export function centre(a: Pt, b: Pt, c: Pt): Pt | null {
  const u = sub(b, a), v = sub(c, a), d = 2 * cross(u, v)
  return Math.abs(d) < 1e-9 ? null : add(a, [(v[1] * dot(u, u) - u[1] * dot(v, v)) / d, (u[0] * dot(v, v) - v[0] * dot(u, u)) / d])
}
const ccw = (c: Pt, a: Pt, b: Pt, via: Pt) => { const t = (p: Pt) => { const q = Math.atan2(p[1] - c[1], p[0] - c[0]) - Math.atan2(a[1] - c[1], a[0] - c[0]); return ((q % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) }; return t(via) <= t(b) }
/** 클릭이 다 모이면 도형을 만듭니다. typed는 숫자로 친 크기입니다. 만들 수 없으면 null. */
export function shape(g: Geo, tool: Shape, h: Hit[], o: { typed?: number[]; sides?: number; turn?: number } = {}): { g: Geo; made: string[] } | null {
  const n = new Pen(g), [a, b, c] = h.map((q) => q.p), t = o.typed ?? [], before = new Set(g.cur.map((q) => q.id))
  const done = () => ({ g: n.g, made: n.g.cur.filter((q) => !before.has(q.id) && !q.proj).map((q) => q.id) })
  if (tool === 'rect' || tool === 'rectC') {
    const lo: Pt = tool === 'rect' ? a : [2 * a[0] - b[0], 2 * a[1] - b[1]]
    if (Math.abs(b[0] - lo[0]) < 1e-6 || Math.abs(b[1] - lo[1]) < 1e-6) return null
    const mid = tool === 'rectC' ? n.at(h[0]) : '', p0 = tool === 'rect' ? n.at(h[0]) : n.dot(lo), p1 = n.dot([b[0], lo[1]]), p2 = n.at(h[1]), p3 = n.dot([lo[0], b[1]])
    const l = [n.line(p0, p1), n.line(p1, p2), n.line(p2, p3), n.line(p3, p0)]
    l.forEach((q, i) => n.con(i % 2 ? 'ver' : 'hor', [q]))
    if (mid) { const d = n.line(p0, p2, { aux: true }); n.con('mid', [mid, d]) }
    if (t[0]) n.con('len', [l[0]], t[0])
    if (t[1]) n.con('len', [l[1]], t[1])
    return done()
  }
  if (tool === 'circle' || tool === 'poly') {
    const r = len(sub(b, a))
    if (r < 1e-6) return null
    const m = n.at(h[0])
    if (tool === 'circle') { const k = n.circle(m, r); if (t[0]) n.con('dia', [k], t[0]); else if (h[1].id) n.con('on', [h[1].id, k]) }
    else { n.copy(); const k = polygon(n.g, uid, m, a, r, o.sides ?? 6); if (t[0]) n.con('dia', [k], t[0]) }
    return done()
  }
  if (tool === 'slot') {
    const r = c ? len(sub(c, closestOnLine(a, b, c))) : len(sub(b, a)) / 3
    if (len(sub(b, a)) < 1e-6 || r < 1e-6) return null
    n.copy()
    const s = slot(n.g, uid, a, b, r)
    n.bind(s.a, h[0]); n.bind(s.b, h[1])
    if (t[0]) n.con('dia', [s.arc], t[0])
    return done()
  }
  if (tool === 'arc3') {
    const m = centre(a, b, c)
    if (!m) return null
    const A = n.at(h[0]), B = n.at(h[1]), M = n.dot(m), turn = ccw(m, a, b, c), k = turn ? n.arc(M, A, B) : n.arc(M, B, A)
    if (t[0]) n.con('rad', [k], t[0])
    return done()
  }
  const r = len(sub(b, a)), u = unit(sub(c, a)) // arcC: 중심, 시작, 끝
  if (r < 1e-6 || len(sub(c, a)) < 1e-6 || len(sub(u, unit(sub(b, a)))) < 1e-6) return null
  const M = n.at(h[0]), A = n.at(h[1]), B = n.dot(add(a, u, r)), k = (o.turn ?? cross(sub(b, a), sub(c, a))) >= 0 ? n.arc(M, A, B) : n.arc(M, B, A)
  if (t[0]) n.con('rad', [k], t[0])
  return done()
}
const closestOnLine = (a: Pt, b: Pt, p: Pt): Pt => { const u = unit(sub(b, a)); return add(a, u, dot(sub(p, a), u)) }

/** 곡선 끝점에서 바깥으로 나가는 방향 */
export function outward(g: Geo, id: string, pt: string): Pt {
  const L = look(g), c = L.c(id)
  if (c.kind === 'line') return unit(sub(L.p(pt), L.p(c.a === pt ? c.b : c.a)))
  if (c.kind !== 'arc') return [1, 0]
  const r = unit(sub(L.p(pt), L.p(c.c)))
  return c.b === pt ? left(r) : [r[1], -r[0]]
}
/** 점 s에서 d 방향으로 매끄럽게 출발해 e에 닿는 호의 중심. 곧게 이어지면 null */
export function tangentCentre(s: Pt, d: Pt, e: Pt): { c: Pt; ccw: boolean } | null {
  const n = left(d), w = sub(e, s), q = 2 * dot(n, w)
  if (Math.abs(q) <= 1e-6 * len(w)) return null
  const k = dot(w, w) / q
  return { c: add(s, n, k), ccw: k > 0 }
}
/** 이어 그리기의 한 마디: 직선이나 접선 호 */
export function segment(g: Geo, from: Hit, to: Hit, o: { prev?: string; arc?: boolean; typed?: number[] } = {}): { g: Geo; a: string; b: string; id: string } | null {
  if (len(sub(to.p, from.p)) < 1e-6) return null
  const n = new Pen(g), a = n.tip(from), b = n.tip(to)
  if (a === b) return null
  if (o.arc && o.prev) {
    const t = tangentCentre(from.p, outward(g, o.prev, a), to.p)
    if (t) { const m = n.dot(t.c), id = t.ccw ? n.arc(m, a, b) : n.arc(m, b, a); n.con('tan', [o.prev, id]); return { g: n.g, a, b, id } }
  }
  const id = n.line(a, b), w = sub(to.p, from.p), t = o.typed ?? []
  if (t[1] !== undefined) n.con('ang', ['X', id], ((t[1] % 360) + 360) % 360)
  else if (Math.abs(w[1]) < 1e-6) n.con('hor', [id])
  else if (Math.abs(w[0]) < 1e-6) n.con('ver', [id])
  else if (o.prev) { const u = outward(g, o.prev, a), v = unit(w); if (Math.abs(dot(u, v)) < 0.01) n.con('perp', [o.prev, id]); else if (look(g).c(o.prev).kind !== 'line' && dot(u, v) > 0.9999) n.con('tan', [o.prev, id]) }
  if (t[0]) n.con('len', [id], t[0])
  return { g: n.g, a, b, id }
}

// ---------- 고치기 ----------
/** 더는 쓰이지 않는 점과 구속을 정리합니다 */
function tidy(g: Geo, before: Geo): Geo {
  const used = new Set(g.cur.flatMap(ptsOf)), had = new Set(before.cur.flatMap(ptsOf)), pts = g.pts.filter((p) => used.has(p.id) || !had.has(p.id))
  const alive = new Set([...pts.map((p) => p.id), ...g.cur.map((c) => c.id), 'O', 'X', 'Y'])
  return { ...g, pts, con: g.con.filter((c) => c.refs.every((r) => alive.has(r)) && new Set(c.refs).size === c.refs.length) }
}
/** 자를 부분: 누른 곳에서 가장 가까운 양쪽 교차점 사이 */
export function piece(g: Geo, id: string, at: Pt): { from: number; to: number; whole: boolean; line: Pt[]; lo?: { p: Pt; by: string }; hi?: { p: Pt; by: string } } {
  const L = look(g), c = L.c(id), t = closest(g, id, at).t, round = c.kind === 'circle'
  const list = cuts(g, id).filter((q) => round || (q.t > 1e-6 && q.t < 1 - 1e-6))
  let lo = list.filter((q) => q.t <= t).at(-1), hi = list.find((q) => q.t > t)
  if (round) { lo ??= list.at(-1); hi ??= list[0]; if (!lo || !hi || Math.abs(lo.t - hi.t) < 1e-6) return { from: 0, to: 1, whole: true, line: stroke(g, id) }; const to = hi.t > lo.t ? hi.t : hi.t + 1; return { from: lo.t, to, whole: false, line: stroke(g, id, lo.t, to), lo, hi } }
  return { from: lo?.t ?? 0, to: hi?.t ?? 1, whole: !lo && !hi, line: stroke(g, id, lo?.t ?? 0, hi?.t ?? 1), lo, hi }
}
export function trim(g: Geo, id: string, at: Pt): Geo {
  const L = look(g), c = L.c(id), k = piece(g, id, at)
  if (k.whole) return remove(g, new Set([id]))
  // 길이가 바뀌므로 그 선의 길이 치수, 같은 길이, 중간점은 풀립니다
  const n = new Pen({ ...g, con: g.con.filter((q) => !(q.refs.includes(id) && (q.type === 'len' || q.type === 'mid' || (c.kind === 'line' && q.type === 'eq')))) })
  const tip = (q: { p: Pt; by: string }) => { const near = [...ptsOf(L.c(q.by))].find((p) => len(sub(L.p(p), q.p)) < 1e-5 && L.c(q.by).kind !== 'circle'); if (near && near !== 'O') return near; const p = n.dot(q.p); n.g = { ...n.g, con: [...n.g.con, { id: uid(), type: 'on', refs: [p, q.by] }] }; return p }
  const put = (q: Curve) => { n.g = { ...n.g, cur: n.g.cur.map((x) => (x.id === id ? q : x)) } }
  if (c.kind === 'circle') { const a = tip(k.hi!), b = tip(k.lo!), { r, ...rest } = c; void r; put({ ...rest, kind: 'arc', a, b }) }
  else {
    const lo = k.lo && tip(k.lo), hi = k.hi && tip(k.hi)
    if (lo && hi) {
      put({ ...c, b: lo }); const two = uid()
      n.g = { ...n.g, cur: [...n.g.cur, { ...c, id: two, a: hi }], con: n.g.con.filter((q) => !(q.type === 'on' && q.refs[1] === id && (q.refs[0] === lo || q.refs[0] === hi))) }
      if (c.kind === 'line') n.con('col', [id, two])
      else n.con('eq', [id, two])
    } else put(lo ? { ...c, b: lo } : { ...c, a: hi! })
    // 끝점이 된 점에 남은 "선 위의 점" 구속은 군더더기입니다
    n.g = { ...n.g, con: n.g.con.filter((q) => !(q.type === 'on' && q.refs[1] === id && (q.refs[0] === lo || q.refs[0] === hi))) }
  }
  return tidy(n.g, g)
}
/** 선의 가까운 끝을 다음 선까지 늘립니다 */
export function extend(g: Geo, id: string, at: Pt): Geo | null {
  const L = look(g), c = L.c(id)
  if (c.kind !== 'line') return null
  const back = closest(g, id, at).t < 0.5, tip = back ? c.a : c.b, base = back ? c.b : c.a, w = sub(L.p(tip), L.p(base)), far = 1e4 / (len(w) || 1), T = 'far-end'
  const test: Geo = { ...g, pts: [...g.pts, { id: T, x: L.p(base)[0] + w[0] * far, y: L.p(base)[1] + w[1] * far }], cur: g.cur.map((q) => (q.id === id ? { ...c, a: base, b: T } : q)) }
  const hit = cuts(test, id).find((q) => q.t > 1 / far + 1e-7)
  if (!hit) return null
  const n = new Pen({ ...g, con: g.con.filter((q) => !(q.type === 'len' && q.refs.includes(id))) }), near = ptsOf(L.c(hit.by)).find((p) => L.c(hit.by).kind !== 'circle' && p !== 'O' && len(sub(L.p(p), hit.p)) < 1e-5), p = near ?? n.dot(hit.p)
  n.g = { ...n.g, cur: n.g.cur.map((q) => (q.id === id ? ({ ...q, [back ? 'a' : 'b']: p } as Curve) : q)) }
  if (!near) n.con('on', [p, hit.by])
  return tidy(n.g, g)
}
/** 두 직선이 만나는 꼭짓점을 둥글게. 원래 꼭짓점은 치수의 기준점으로 남깁니다. */
export function round(g: Geo, pid: string, r: number): Geo | null {
  const L = look(g), l = g.cur.filter((c) => c.kind === 'line' && !c.proj && (c.a === pid || c.b === pid)) as (Curve & { kind: 'line' })[]
  if (l.length !== 2 || !(r > 0)) return null
  const p = L.p(pid), o = l.map((c) => (c.a === pid ? c.b : c.a)), u = o.map((q) => unit(sub(L.p(q), p))), half = Math.acos(Math.max(-1, Math.min(1, dot(u[0], u[1])))) / 2
  if (half < 1e-3 || half > Math.PI / 2 - 1e-3) return null
  const d = r / Math.tan(half)
  if (o.some((q) => len(sub(L.p(q), p)) <= d + 1e-6)) return null
  const n = new Pen({ ...g, con: g.con.map((c) => (c.type === 'len' && l.some((q) => q.id === c.refs[0]) ? { ...c, type: 'dist' as const, refs: ptsOf(L.c(c.refs[0])) } : c)) })
  const t = u.map((v) => n.dot(add(p, v, d))), m = n.dot(add(p, unit(add(u[0], u[1])), r / Math.sin(half)))
  n.g = { ...n.g, cur: n.g.cur.map((c) => { const i = l.findIndex((q) => q.id === c.id); return i < 0 ? c : ({ ...c, a: (c as any).a === pid ? t[i] : (c as any).a, b: (c as any).b === pid ? t[i] : (c as any).b } as Curve) }) }
  const k = cross(u[0], u[1]) > 0 ? n.arc(m, t[1], t[0]) : n.arc(m, t[0], t[1])
  n.con('tan', [l[0].id, k]); n.con('tan', [l[1].id, k]); n.con('rad', [k], r)
  n.con('on', [pid, l[0].id]); n.con('on', [pid, l[1].id])
  return tidy({ ...n.g, pts: n.g.pts }, { ...g, cur: [] })
}
/** 이어진 선을 한 줄로 세웁니다 */
export function chain(g: Geo, id: string): { list: { id: string; rev: boolean }[]; closed: boolean } {
  const cur = g.cur.filter((c) => c.kind !== 'circle' && !c.aux) as (Curve & { a: string; b: string })[], first = cur.find((c) => c.id === id)
  if (!first) return { list: [{ id, rev: false }], closed: g.cur.find((c) => c.id === id)?.kind === 'circle' }
  const at = (p: string) => cur.filter((c) => c.a === p || c.b === p), go = (p: string, from: string) => { const l = at(p); return l.length === 2 ? l.find((c) => c.id !== from) : undefined }
  const list = [{ id, rev: false }]
  let p = first.b, now = first
  for (;;) { const q = go(p, now.id); if (!q) break; if (q.id === id) return { list, closed: true }; list.push({ id: q.id, rev: q.b === p }); p = q.b === p ? q.a : q.b; now = q }
  p = first.a; now = first
  for (;;) { const q = go(p, now.id); if (!q) break; list.unshift({ id: q.id, rev: q.a === p }); p = q.a === p ? q.b : q.a; now = q }
  return { list, closed: false }
}
/** 간격띄우기: 이어진 선 전체를 at 쪽으로 d만큼 띄운 사본. 거리 치수 하나가 전체를 움직입니다. */
export function offset(g: Geo, id: string, at: Pt, dist: number, name: string): Geo | null {
  const L = look(g), c0 = L.c(id), { list, closed } = chain(g, id)
  if (!(dist > 0)) return null
  if (c0.kind === 'circle') {
    const r = c0.r + (len(sub(at, L.p(c0.c))) > c0.r ? dist : -dist)
    if (r <= 1e-6) return null
    const n = new Pen(g), k = n.circle(c0.c, r); n.con('dia', [k], 2 * r); return n.g
  }
  // 진행 방향의 왼쪽을 +로 봅니다
  const near = closest(g, id, at), dir0 = c0.kind === 'line' ? unit(sub(L.p(c0.b), L.p(c0.a))) : left(unit(sub(near.p, L.p((c0 as any).c)))), side = Math.sign(cross(dir0, sub(at, near.p))) || 1, d = side * dist
  const n = new Pen(g), ends = (q: { id: string; rev: boolean }) => { const c = L.c(q.id) as Curve & { a: string; b: string }; return q.rev ? [c.b, c.a] : [c.a, c.b] }
  const flip = list.find((q) => q.id === id)!.rev ? -1 : 1
  const push = (q: { id: string; rev: boolean }, p: string): Pt => { // 점을 그 선의 왼쪽으로 옮깁니다
    const c = L.c(q.id)
    if (c.kind === 'line') { const [a, b] = ends(q); return add(L.p(p), left(unit(sub(L.p(b), L.p(a)))), d * flip) }
    const m = L.p((c as any).c), v = unit(sub(L.p(p), m)); return add(L.p(p), v, (q.rev ? 1 : -1) * d * flip)
  }
  const verts: Pt[] = [], m = closed ? list.length : list.length + 1
  for (let i = 0; i < m; i++) {
    const out = i < list.length ? list[i] : null, into = i > 0 ? list[i - 1] : closed ? list.at(-1)! : null, p = out ? ends(out)[0] : ends(into!)[1]
    const A = into && push(into, p), B = out && push(out, p)
    if (!A || !B || len(sub(A, B)) < 1e-6) { verts.push((A ?? B)!); continue }
    const [ci, co] = [L.c(into!.id), L.c(out!.id)]
    if (ci.kind !== 'line' || co.kind !== 'line') return null // 매끄럽지 않게 만나는 호는 다루지 않습니다
    const u = outward(g, ci.id, p), v = outward(g, co.id, p), k = cross(u, v)
    if (Math.abs(k) < 1e-9) return null
    verts.push(add(A, u, cross(sub(B, A), v) / k))
  }
  const ids = verts.map((p) => n.dot(p)), made: string[] = []
  list.forEach((q, i) => {
    const c = L.c(q.id), a = ids[i], b = ids[(i + 1) % ids.length], [x, y] = q.rev ? [b, a] : [a, b]
    if (c.kind === 'line' && dot(sub(verts[(i + 1) % ids.length], verts[i]), sub(L.p(ends(q)[1]), L.p(ends(q)[0]))) <= 0) made.push('')
    else made.push(c.kind === 'line' ? n.line(x, y) : n.arc((c as any).c, x, y))
  })
  if (made.includes('')) return null
  let lead = true
  list.forEach((q, i) => {
    const c = L.c(q.id)
    if (c.kind !== 'line') return
    const p = look(n.g).p(ids[i]), s = Math.sign(cross(unit(sub(L.p(c.b), L.p(c.a))), sub(p, L.p(c.a)))) || 1, k: Con = { id: uid(), type: 'pl', refs: [ids[i], c.id], v: dist, s: [s], ...(lead ? { name } : { expr: name, hide: true }) }
    n.con('par', [c.id, made[i]])
    const more = quiet(n.g, k); if (more !== n.g) { n.g = more; lead = false }
  })
  list.forEach((_, i) => { const q = list[(i + 1) % list.length]; if ((i + 1 < list.length || closed) && (L.c(list[i].id).kind !== 'line' || L.c(q.id).kind !== 'line')) n.con('tan', [made[i], made[(i + 1) % list.length]]) })
  if (lead) { const k = list.findIndex((q) => L.c(q.id).kind === 'arc'); if (k >= 0) n.con('rad', [made[k]], look(n.g).r(look(n.g).c(made[k]))) }
  return n.g
}
/** 대칭 복사: 원본을 고치면 반대쪽도 따라갑니다 */
export function mirror(g: Geo, ids: string[], axis: string): { g: Geo; made: string[] } | null {
  const L = look(g), ax = L.c(axis)
  if (ax?.kind !== 'line') return null
  const o = L.p(ax.a), u = unit(sub(L.p(ax.b), o)), n = new Pen(g), twin = new Map<string, string>(), made: string[] = []
  const flip = (id: string) => {
    if (twin.has(id)) return twin.get(id)!
    const p = L.p(id), k = cross(u, sub(p, o)), t = Math.abs(k) < 1e-6 ? id : n.dot(add(p, left(u), -2 * k))
    twin.set(id, t); return t
  }
  for (const id of ids) {
    const c = L.c(id)
    if (!c || id === axis || c.proj) continue
    if (c.kind === 'line') { const [a, b] = [flip(c.a), flip(c.b)]; if (a !== c.a || b !== c.b) made.push(n.line(a, b, c.aux ? { aux: true } : {})) }
    else if (c.kind === 'arc') made.push(n.arc(flip(c.c), flip(c.b), flip(c.a), c.aux ? { aux: true } : {}))
    else if (flip(c.c) !== c.c) { const k = n.circle(flip(c.c), c.r, c.aux ? { aux: true } : {}); n.con('eq', [id, k]); made.push(k) }
  }
  for (const [a, b] of twin) if (a !== b) n.con('sym', [a, b, axis])
  return made.length ? { g: n.g, made } : null
}

// ---------- 구속 ----------
export const CON: Record<GeoType, { name: string; desc: string; pick: string }> = {
  co: { name: '일치', desc: '두 점을 한 점으로 모으거나, 점을 선 위에 붙입니다.', pick: '점 두 개, 또는 점과 선을 차례로 클릭하세요.' }, on: { name: '선 위의 점', desc: '점이 선 위에서만 움직입니다.', pick: '점과 선을 클릭하세요.' },
  mid: { name: '중간점', desc: '점을 선의 한가운데에 둡니다.', pick: '점과 선을 차례로 클릭하세요.' }, hor: { name: '수평', desc: '선을 가로로 반듯하게, 또는 두 점의 높이를 같게 합니다.', pick: '선 하나, 또는 점 두 개를 클릭하세요.' },
  ver: { name: '수직', desc: '선을 세로로 반듯하게, 또는 두 점을 위아래로 나란히 둡니다.', pick: '선 하나, 또는 점 두 개를 클릭하세요.' }, par: { name: '평행', desc: '두 선의 기울기를 같게 합니다.', pick: '선 두 개를 클릭하세요.' },
  perp: { name: '직각', desc: '두 선이 90도로 만나게 합니다.', pick: '선 두 개를 클릭하세요.' }, tan: { name: '접선', desc: '선과 원, 또는 원과 원이 꺾이지 않고 매끄럽게 닿게 합니다.', pick: '원(호)과 선, 또는 원 두 개를 클릭하세요.' },
  conc: { name: '동심', desc: '두 원의 중심을 같게 합니다.', pick: '원(호) 두 개를 클릭하세요.' }, eq: { name: '같음', desc: '두 선의 길이, 또는 두 원의 크기를 같게 합니다.', pick: '선 두 개, 또는 원 두 개를 클릭하세요.' },
  sym: { name: '대칭', desc: '두 점이 기준선을 거울 삼아 마주 보게 합니다.', pick: '점 두 개를 고르고 기준선을 클릭하세요.' }, col: { name: '동일선상', desc: '두 선을 한 직선 위에 놓습니다.', pick: '선 두 개를 클릭하세요.' }, fix: { name: '고정', desc: '점을 지금 자리에 못 박습니다.', pick: '점이나 선을 클릭하세요.' },
}
/** 고른 것으로 만들 수 있는 구속. 아직 모자라면 null */
export function conFor(g: Geo, type: GeoType, sel: string[]): Con[] | null {
  const L = look(g), pt = sel.filter((s) => L.isPt(s)), ln = sel.filter((s) => L.has(s) && !L.isPt(s) && L.c(s).kind === 'line'), rd = sel.filter((s) => L.has(s) && !L.isPt(s) && L.c(s).kind !== 'line')
  const mk = (refs: string[], t: GeoType = type, more: Partial<Con> = {}): Con => ({ id: uid(), type: t, refs, ...more })
  const pairs = (l: string[]) => l.slice(1).map((q) => mk([l[0], q]))
  if (type === 'hor' || type === 'ver') return ln.length ? ln.map((q) => mk([q])) : pt.length > 1 ? pairs(pt) : null
  if (type === 'co' || type === 'on') return pt.length > 1 ? [mk(pt[1] === 'O' ? pt : [pt[1], pt[0]], 'co')] : pt.length && ln.length + rd.length ? [mk([pt[0], [...ln, ...rd][0]], 'on')] : null
  if (type === 'mid') return pt.length && ln.length ? [mk([pt[0], ln[0]])] : null
  if (type === 'par' || type === 'perp' || type === 'col') return ln.length > 1 ? pairs(ln) : null
  if (type === 'tan') return rd.length && ln.length ? [mk([ln[0], rd[0]])] : rd.length > 1 ? [mk([rd[0], rd[1]])] : null
  if (type === 'conc') return rd.length > 1 ? pairs(rd) : null
  if (type === 'eq') return ln.length > 1 ? pairs(ln) : rd.length > 1 ? pairs(rd) : null
  if (type === 'sym') return pt.length > 1 && ln.length ? [mk([pt[0], pt[1], ln[0]])] : rd.length > 1 && ln.length && rd.every((r) => L.c(r).kind === 'circle') ? [mk([(L.c(rd[0]) as any).c, (L.c(rd[1]) as any).c, ln[0]]), mk([rd[0], rd[1]], 'eq')] : null
  const all = [...new Set([...pt, ...[...ln, ...rd].flatMap((q) => ptsOf(L.c(q)))])].filter((p) => p !== 'O' && !g.pts.find((q) => q.id === p)?.fixed)
  return all.length ? all.map((p) => mk([p], 'fix', { at: L.p(p) })) : null
}
/** 구속을 겁니다. 점끼리의 일치는 두 점을 합칩니다. */
export function join(g: Geo, k: Con): Added {
  if (k.type !== 'co' || k.refs.includes('O') || k.refs.some((r) => g.pts.find((p) => p.id === r)?.fixed)) return addCon(g, k)
  const r = addCon(g, k)
  return r.ok ? { ok: true, g: merge({ ...r.g, con: r.g.con.filter((c) => c.id !== k.id) }, k.refs[1], k.refs[0]) } : r
}

// ---------- 치수 ----------
/** 고른 것과 커서 위치로 어떤 치수인지 정합니다 */
export function dimFor(g: Geo, refs: string[], at: Pt): Con | null {
  const L = look(g), id = uid(), kind = (r: string) => (L.isPt(r) ? 'pt' : L.c(r).kind === 'line' ? 'line' : 'round')
  const two = (a: Pt, b: Pt, r: string[], own: 'len' | 'dist'): Con => {
    const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])], [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])], flat = y1 - y0 < 1e-6, tall = x1 - x0 < 1e-6
    const inX = at[0] >= x0 && at[0] <= x1, inY = at[1] >= y0 && at[1] <= y1, t = own === 'len' && (flat || tall) ? own : flat ? 'dx' : tall ? 'dy' : inX && !inY ? 'dx' : inY && !inX ? 'dy' : own
    return { id, type: t, refs: r, ...(t === 'dx' ? { s: [Math.sign(b[0] - a[0]) || 1] } : t === 'dy' ? { s: [Math.sign(b[1] - a[1]) || 1] } : {}) }
  }
  const [r0, r1] = refs
  if (!r0) return null
  if (!r1) { const c = L.isPt(r0) ? null : L.c(r0); return !c ? null : c.kind === 'line' ? two(L.p(c.a), L.p(c.b), refs, 'len') : { id, type: c.kind === 'arc' ? 'rad' : 'dia', refs } }
  const flatten = refs.map((r) => (kind(r) === 'round' ? (L.c(r) as any).c as string : r)), [a, b] = flatten
  if (a === b) return null
  const ka = kind(a), kb = kind(b)
  if (ka === 'pt' && kb === 'pt') return two(L.p(a), L.p(b), [a, b], 'dist')
  const far = (p: string, l: string): Con | null => { const c = L.c(l) as any, d = cross(unit(sub(L.p(c.b), L.p(c.a))), sub(L.p(p), L.p(c.a))); return Math.abs(d) < 1e-6 ? null : { id, type: 'pl', refs: [p, l], s: [Math.sign(d)] } }
  if (ka === 'pt') return far(a, b)
  if (kb === 'pt') return far(b, a)
  const A = L.c(a) as any, B = L.c(b) as any, u = unit(sub(L.p(A.b), L.p(A.a))), v = unit(sub(L.p(B.b), L.p(B.a))), k = cross(u, v)
  if (Math.abs(k) < 1e-4) return far(B.a, a)
  const I = add(L.p(A.a), u, cross(sub(L.p(B.a), L.p(A.a)), v) / k), w = sub(at, I), f0 = Math.sign(cross(w, v) / k) || 1, f1 = Math.sign(cross(u, w) / k) || 1
  return { id, type: 'ang', refs: [a, b], s: [f0, f1, Math.sign(f0 * f1 * k)] }
}
/** 치수를 답니다. 이미 정해진 값이면 참조 치수 (60)이 됩니다. */
export function addDim(g: Geo, k: Con): Geo { const c = { ...k, v: measure(g, k) }, r = addCon(g, c); return r.ok ? r.g : { ...g, con: [...g.con, { ...c, ref: true }] } }

/** 점의 위치를 원점에서 잰 값으로 정합니다. 0이면 축 위의 점이 됩니다. */
export const posCon = (g: Geo, p: string, x: boolean): Con | undefined => g.con.find((c) => !c.ref && ((c.type === (x ? 'dx' : 'dy') && c.refs.includes('O') && c.refs.includes(p)) || (c.type === 'on' && c.refs[0] === p && c.refs[1] === (x ? 'Y' : 'X')) || (c.type === 'co' && c.refs.includes('O') && c.refs.includes(p))))
export function freePos(g: Geo, p: string, x: boolean): Geo {
  const k = posCon(g, p, x)
  if (!k) return g
  const con = g.con.filter((c) => c.id !== k.id)
  return { ...g, con: k.type === 'co' ? [...con, { id: uid(), type: 'on', refs: [p, x ? 'X' : 'Y'] }] : con }
}
export function setPos(g: Geo, p: string, x: boolean, v: number): Geo | null {
  const old = posCon(g, p, x)
  if (old && old.type.startsWith('d') && v * (old.s?.[0] ?? 1) * (old.refs[0] === 'O' ? 1 : -1) > 0) return setValue(g, old.id, Math.abs(v))
  const free = freePos(g, p, x), q = look(free).p(p), g1 = drag(free, { [p]: x ? [v, q[1]] : [q[0], v] })
  const r = addCon(g1, v === 0 ? { id: uid(), type: 'on', refs: [p, x ? 'Y' : 'X'] } : { id: uid(), type: x ? 'dx' : 'dy', refs: ['O', p], v: Math.abs(v), s: [Math.sign(v)] })
  return r.ok ? r.g : null
}
/** 치수 값을 정합니다: 있으면 고치고, 없으면 새로 답니다. */
export function putDim(g: Geo, k: Con, v: number): Geo | null {
  const old = same(g, k)
  if (old) return setValue(g, old.id, v)
  const r = addCon(g, { ...k, id: uid(), v: measure(g, k) })
  return r.ok ? setValue(r.g, r.g.con.at(-1)!.id, v) : null
}
const same = (g: Geo, k: Con) => { const L = look(g), c = k.type === 'len' ? L.c(k.refs[0]) as any : null; return g.con.find((q) => !q.ref && isDim(q) && ((q.type === k.type && q.refs.join() === k.refs.join()) || (c && q.type === 'dist' && q.refs.includes(c.a) && q.refs.includes(c.b)) || (k.type === 'dia' && q.type === 'rad' && q.refs[0] === k.refs[0] && false))) }

// ---------- 도형 단위로 묶어 보기 (특성 창과 단계 안내가 씁니다) ----------
export type Field = { label: string; con?: Con; have?: Con; pos?: { p: string; x: boolean }; value: number; state: 'fixed' | 'free' | 'ref' }
export type Item = { id: string; kind: 'rect' | 'circle' | 'poly' | 'slot' | 'line' | 'arc'; closed: boolean; ids: string[]; pts: string[]; fields: Field[]; n?: number }
export function items(g: Geo): Item[] {
  const L = look(g), root = new Map(g.cur.map((c) => [c.id, c.id])), find = (i: string): string => (root.get(i) === i ? i : find(root.get(i)!)), own = new Map<string, string>()
  for (const c of g.cur) if (!c.proj) for (const p of c.kind === 'line' ? [c.a, c.b] : c.kind === 'arc' ? [c.a, c.b, ...(g.cur.some((q) => q.aux && q.kind === 'line' && (q.a === c.c || q.b === c.c)) ? [c.c] : [])] : c.aux ? [c.c] : []) { const o = own.get(p); if (o) root.set(find(c.id), find(o)); else own.set(p, c.id) }
  // 다각형의 보조원은 꼭짓점과 이어 묶습니다
  for (const k of g.con) if (k.type === 'on' && root.has(k.refs[1]) && L.c(k.refs[1]).aux && L.c(k.refs[1]).kind === 'circle' && own.has(k.refs[0])) root.set(find(k.refs[1]), find(own.get(k.refs[0])!))
  const groups = new Map<string, Curve[]>()
  for (const c of g.cur) if (!c.proj) groups.set(find(c.id), [...(groups.get(find(c.id)) ?? []), c])
  const out: Item[] = [], ask: Con[] = [], tip = (type: Con['type'], refs: string[], more: Partial<Con> = {}): Con => { const k: Con = { id: `ask${ask.length}`, type, refs, ...more }; ask.push(k); return k }
  const dim = (label: string, type: Con['type'], refs: string[]): Field => { const con: Con = { id: '', type, refs }, have = same(g, con); return { label, con: have ? con : { ...con, id: tip(type, refs, { v: measure(g, { ...con, id: 'm' }) }).id }, have, value: have?.v ?? measure(g, { ...con, id: 'm' }), state: have ? 'fixed' : 'free' } }
  const pos = (label: string, p: string, x: boolean): Field => { const have = posCon(g, p, x), v = L.p(p)[x ? 0 : 1]; return { label, pos: { p, x }, have, value: v, state: have ? 'fixed' : 'free', con: have ? undefined : tip(x ? 'dx' : 'dy', ['O', p], { v: Math.abs(v) }) } }
  for (const cs of groups.values()) {
    const solid = cs.filter((c) => !c.aux), aux = cs.filter((c) => c.aux), lines = solid.filter((c) => c.kind === 'line') as (Curve & { kind: 'line' })[], arcs = solid.filter((c) => c.kind === 'arc') as (Curve & { kind: 'arc' })[]
    const ids = cs.map((c) => c.id), pts = [...new Set(cs.flatMap(ptsOf))], base = { id: cs[0].id, ids, pts }
    const has = (t: string, id: string) => g.con.some((k) => k.type === t && k.refs.length === 1 && k.refs[0] === id), flat = (c: Curve & { kind: 'line' }) => has('hor', c.id) || Math.abs(L.p(c.a)[1] - L.p(c.b)[1]) < 1e-6, tall = (c: Curve & { kind: 'line' }) => has('ver', c.id) || Math.abs(L.p(c.a)[0] - L.p(c.b)[0]) < 1e-6
    if (solid.length === 1 && solid[0].kind === 'circle') { const c = solid[0]; out.push({ ...base, kind: 'circle', closed: true, fields: [dim('지름', 'dia', [c.id]), pos('중심 X', c.c, true), pos('중심 Y', c.c, false)] }); continue }
    const rings = aux.filter((c) => c.kind === 'circle') as (Curve & { kind: 'circle' })[], hubs = new Set(rings.map((c) => c.c))
    if (rings.length === 2 && hubs.size === 1 && lines.length === solid.length && lines.length > 2) { const inn = rings[0].r < rings[1].r ? rings[0] : rings[1]; out.push({ ...base, kind: 'poly', closed: true, n: lines.length, fields: [dim('맞변 거리', 'dia', [inn.id]), pos('중심 X', inn.c, true), pos('중심 Y', inn.c, false)] }); continue }
    if (lines.length === 2 && arcs.length === 2 && aux.length === 1 && aux[0].kind === 'line') { const x = aux[0]; out.push({ ...base, kind: 'slot', closed: true, fields: [dim('중심 거리', 'len', [x.id]), dim('폭', 'dia', [arcs[0].id]), pos('첫 중심 X', x.a, true), pos('첫 중심 Y', x.a, false)] }); continue }
    const use = new Map<string, number>(); for (const c of [...lines, ...arcs]) for (const p of [c.a, c.b]) use.set(p, (use.get(p) ?? 0) + 1)
    const closed = solid.length > 1 && [...use.values()].every((n) => n === 2)
    if (closed && lines.length === 4 && !arcs.length && lines.filter(flat).length === 2 && lines.filter(tall).length === 2) {
      const h = lines.find(flat)!, v = lines.find(tall)!, corner = [...use.keys()].reduce((a, b) => (L.p(b)[0] + L.p(b)[1] < L.p(a)[0] + L.p(a)[1] - 1e-6 ? b : a))
      const side = (label: string, one: Curve, all: Curve[]) => { const d = all.map((c) => ({ c, k: same(g, { id: '', type: 'len', refs: [c.id] }) })).find((q) => q.k); return dim(label, 'len', [(d?.c ?? one).id]) }
      out.push({ ...base, kind: 'rect', closed: true, fields: [side('가로', h, lines.filter(flat)), side('세로', v, lines.filter(tall)), pos('시작 X', corner, true), pos('시작 Y', corner, false)] }); continue
    }
    if (!solid.length) { if (aux.length) out.push({ ...base, kind: 'line', closed: false, fields: aux.filter((c) => c.kind === 'line').map((c, i) => dim(`보조선 ${i + 1}`, 'len', [c.id])) }); continue }
    const order = chain(g, solid[0].id).list.map((q) => q.id), rest = solid.map((c) => c.id).filter((i) => !order.includes(i)), all = [...order, ...rest].map((i) => L.c(i))
    const verts = [...new Set(all.flatMap((c) => (c.kind === 'circle' ? [] : [(c as any).a, (c as any).b] as string[])))]
    out.push({ ...base, kind: arcs.length && !lines.length ? 'arc' : 'line', closed, fields: [
      ...all.map((c, i): Field => c.kind === 'line' ? dim(`${i + 1}번 ${flat(c) ? '가로' : tall(c) ? '세로' : '빗선'}`, 'len', [c.id]) : c.kind === 'circle' ? dim(`${i + 1}번 원 지름`, 'dia', [c.id]) : dim(`${i + 1}번 호 반지름`, 'rad', [c.id])),
      ...verts.flatMap((p) => [pos('X', p, true), pos('Y', p, false)])] })
  }
  if (ask.length) { const known = new Map(ask.map((k, i) => [k.id, i])), yes = implied(g, ask); for (const it of out) for (const f of it.fields) if (f.con && known.has(f.con.id)) { if (yes[known.get(f.con.id)!]) f.state = 'ref' } }
  return out
}
const memo = new WeakMap<Geo, { state: ReturnType<typeof diagnose>; items: Item[] }>()
/** 스케치의 확정 상태와 도형 목록 (같은 스케치면 다시 계산하지 않습니다) */
export function info(g: Geo) { let m = memo.get(g); if (!m) memo.set(g, (m = { state: diagnose(g), items: items(g) })); return m }
/** 다각형의 변의 수를 바꿉니다. 중심과 맞변 거리는 그대로입니다. */
export function reSide(g: Geo, it: Item, n: number): Geo {
  const L = look(g), inn = g.cur.filter((c) => it.ids.includes(c.id) && c.kind === 'circle').sort((a, b) => L.r(a) - L.r(b))[0] as Curve & { kind: 'circle' }, keep = g.con.find((k) => k.type === 'dia' && k.refs[0] === inn.id)
  const hub = g.pts.find((p) => p.id === inn.c)!, cut = remove(g, new Set(it.ids)), pen = new Pen({ pts: [...cut.pts.filter((p) => p.id !== hub.id), hub], cur: [...cut.cur], con: [...cut.con, ...g.con.filter((k) => k.refs.includes(hub.id) && !cut.con.includes(k) && k.refs.every((r) => ['O', 'X', 'Y', hub.id].includes(r) || cut.pts.some((p) => p.id === r) || cut.cur.some((c) => c.id === r)))] })
  const m = polygon(pen.g, uid, hub.id, [hub.x, hub.y], inn.r, n)
  if (keep) pen.g = { ...pen.g, con: [...pen.g.con, { ...keep, refs: [m] }] }
  return pen.g
}
export { pointAt }
/** 이어 주어야 할 끊긴 끝점. 투영해 온 선의 끝은 세지 않습니다 */
export function gaps(g: Geo): Pt[] {
  try { const L = look(g), own = g.cur.filter((c) => !c.proj && !c.aux && c.kind !== 'circle').flatMap((c) => [(c as any).a, (c as any).b]).map((p) => L.p(p)); return regions(g).open.filter((q) => own.some((p) => len(sub(p, q)) < 1e-4)) } catch { return [] }
}
