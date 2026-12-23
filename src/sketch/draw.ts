// 스케치 화면에 필요한 계산: 치수선, 구속 기호의 자리, 몸체에서 비친 선. 그리는 일은 Sketcher가 합니다.
import type { Doc, MeshData, PlaneName, Pt } from '../types.ts'
import { FRAMES } from '../frames.ts'
import { sourceOf } from '../doc.ts'
import { isDim, type Con, type Geo, type Look, type Src } from './geo.ts'
import type { BodyPt } from './edit.ts'
import { stroke } from './regions.ts'

const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]], add = (a: Pt, b: Pt, k = 1): Pt => [a[0] + b[0] * k, a[1] + b[1] * k], dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1], len = (a: Pt) => Math.hypot(a[0], a[1])
const unit = (a: Pt): Pt => { const l = len(a) || 1; return [a[0] / l, a[1] / l] }, mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
const M = (p: Pt) => `${p[0].toFixed(4)} ${(-p[1]).toFixed(4)}`, seg = (a: Pt, b: Pt) => `M${M(a)}L${M(b)}`
export const poly = (p: Pt[]) => p.map((q, i) => (i ? 'L' : 'M') + M(q)).join('')
export const show = (v: number) => String(Math.round(v * 100) / 100)

const feet = (k: Con, L: Look): { a: Pt; b: Pt; u: Pt } | null => {
  const [r0, r1] = k.refs, c = L.isPt(r0) ? null : L.c(r0)
  if (k.type === 'pl') { const l = L.c(r1) as any, p = L.p(r0), u = unit(sub(L.p(l.b), L.p(l.a))), f = add(L.p(l.a), u, dot(sub(p, L.p(l.a)), u)); return { a: p, b: f, u: unit(sub(f, p)) } }
  const a = c?.kind === 'line' ? L.p(c.a) : L.isPt(r0) ? L.p(r0) : null, b = c?.kind === 'line' ? L.p(c.b) : r1 && L.isPt(r1) ? L.p(r1) : null
  return a && b ? { a, b, u: k.type === 'dx' ? [1, 0] : k.type === 'dy' ? [0, 1] : unit(sub(b, a)) } : null
}
/** 치수 글자의 기준점 */
export function anchor(k: Con, L: Look): Pt {
  const f = k.type === 'ang' ? null : feet(k, L)
  if (f) return mid(f.a, f.b)
  const c = L.c(k.refs[0])
  if (k.type === 'ang') { const l = c as any, o = L.c(k.refs[1]) as any; return cross2(L.p(l.a), L.p(l.b), L.p(o.a), L.p(o.b)) ?? L.p(l.a) }
  return L.p((c as any).c)
}
function cross2(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null { const u = sub(b, a), v = sub(d, c), k = u[0] * v[1] - u[1] * v[0]; if (Math.abs(k) < 1e-9) return null; const w = sub(c, a), t = (w[0] * v[1] - w[1] * v[0]) / k; return add(a, u, t) }
/** 치수 하나를 그리는 선과 글자 자리 */
export function dimView(k: Con, g: Geo, L: Look, px: number, hub: Pt, order: number): { line: string; tip: string; at: Pt; text: string } {
  const A = anchor(k, L), v = show(k.v ?? 0), text = (k.expr ? 'fx: ' : '') + (k.ref ? `(${k.type === 'dia' ? 'Ø' : k.type === 'rad' ? 'R' : ''}${v}${k.type === 'ang' ? '°' : ''})` : `${k.type === 'dia' ? 'Ø' : k.type === 'rad' ? 'R' : ''}${v}${k.type === 'ang' ? '°' : ''}`)
  const head = (p: Pt, d: Pt) => { const n: Pt = [-d[1], d[0]], q = add(p, d, -9 * px); return `M${M(p)}L${M(add(q, n, 3 * px))}L${M(add(q, n, -3 * px))}Z` }
  if (k.type === 'dia' || k.type === 'rad') {
    const r = L.r(L.c(k.refs[0])), at = add(A, k.at ?? [r * 0.72 + 16 * px, r * 0.72 + 14 * px]), d = unit(sub(at, A)), e = add(A, d, r)
    return { line: seg(k.type === 'rad' ? A : add(A, d, -r), len(sub(at, A)) > r ? at : e), tip: head(e, d) + (k.type === 'dia' ? head(add(A, d, -r), [-d[0], -d[1]]) : ''), at, text }
  }
  if (k.type === 'ang') {
    const a = L.c(k.refs[0]) as any, s = k.s ?? [1, 1, 1], u = unit(sub(L.p(a.b), L.p(a.a))), t0 = Math.atan2(u[1] * s[0], u[0] * s[0]), sw = (s[2] * (k.v ?? 0) * Math.PI) / 180, m = t0 + sw / 2, at = k.at ? add(A, k.at) : add(A, [Math.cos(m), Math.sin(m)], 44 * px), r = Math.max(len(sub(at, A)), 12 * px)
    const pts = Array.from({ length: 25 }, (_, i): Pt => { const t = t0 + (sw * i) / 24; return [A[0] + r * Math.cos(t), A[1] + r * Math.sin(t)] }), dirs = [t0, t0 + sw].map((t): Pt => [Math.cos(t), Math.sin(t)])
    return { line: poly(pts) + dirs.map((d) => seg(A, add(A, d, r + 5 * px))).join(''), tip: head(pts[24], unit(sub(pts[24], pts[22]))) + head(pts[0], unit(sub(pts[0], pts[2]))), at, text }
  }
  const { a, b, u } = feet(k, L)!, n: Pt = [-u[1], u[0]]
  let at = k.at ? add(A, k.at) : null
  if (!at) { // 처음 자리: 도형 바깥쪽
    const side = Math.sign(dot(sub(A, hub), n)) || -1, ds = [a, b].map((p) => dot(sub(p, A), n) * side), far = Math.max(...ds)
    at = add(A, n, side * (far + (24 + (order % 4) * 15) * px))
  }
  const h = dot(sub(at, A), n), on = (p: Pt) => add(p, n, h - dot(sub(p, A), n)), a1 = on(a), b1 = on(b), t = dot(sub(at, A), u), half = Math.abs(dot(sub(b1, a1), u)) / 2
  const ext = (p: Pt, q: Pt) => (len(sub(p, q)) < 3 * px ? '' : seg(add(p, unit(sub(q, p)), 3 * px), add(q, unit(sub(q, p)), 5 * px)))
  return { line: ext(a, a1) + ext(b, b1) + seg(a1, b1) + (Math.abs(t) > half ? seg(t > 0 === dot(sub(b1, a1), u) > 0 ? b1 : a1, add(add(A, n, h), u, t)) : ''), tip: half * 2 > 22 * px ? head(b1, dot(sub(b1, a1), u) > 0 ? u : [-u[0], -u[1]]) + head(a1, dot(sub(b1, a1), u) > 0 ? [-u[0], -u[1]] : u) : '', at, text }
}
/** 구속 기호를 놓을 자리. 같은 선에 여러 개면 옆으로 늘어놓습니다. */
export function glyphs(g: Geo, L: Look, px: number): { con: Con; at: Pt }[] {
  const n = new Map<string, number>(), out: { con: Con; at: Pt }[] = []
  const put = (con: Con, ref: string) => {
    const i = n.get(ref) ?? 0; n.set(ref, i + 1)
    if (L.isPt(ref)) return void out.push({ con, at: add(L.p(ref), [(12 + i * 17) * px, 13 * px]) })
    const c = L.c(ref), s = stroke(g, ref), m = c.kind === 'line' ? mid(s[0], s.at(-1)!) : s[Math.floor(s.length / 2)] ?? L.p((c as any).c), d = c.kind === 'line' ? unit(sub(s.at(-1)!, s[0])) : unit([-(m[1] - L.p((c as any).c)[1]), m[0] - L.p((c as any).c)[0]])
    out.push({ con, at: add(add(m, d, (i * 17 - 0) * px), [-d[1], d[0]], 13 * px) })
  }
  for (const k of g.con) if (!isDim(k)) { if (['par', 'perp', 'eq', 'col', 'conc'].includes(k.type)) k.refs.forEach((r) => put(k, r)); else if (k.type === 'tan') put(k, k.refs.find((r) => L.c(r).kind !== 'line') ?? k.refs[0]); else put(k, k.refs[0]) }
  return out.filter((q) => q.at.every(Number.isFinite))
}

// ---------- 몸체에서 비친 선 ----------
export type BodyEdge = { path: string; near: (p: Pt) => number; make: { line: [BodyPt, BodyPt] } | { circle: BodyPt; r: number; src?: Src } | { arc: [BodyPt, BodyPt, BodyPt] } }
export type Backdrop = { path: string; box: number[] | null; pts: BodyPt[]; mid: [BodyPt, BodyPt] | null; edges: BodyEdge[] }
export function backdrop(mesh: MeshData | null, plane: PlaneName, before: Doc): Backdrop {
  const out: Backdrop = { path: '', box: null, pts: [], mid: null, edges: [] }
  if (!mesh?.edges.length) return out
  const F = FRAMES[plane], e = mesh.edges, dot3 = (a: ArrayLike<number>, v: number[]) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2]
  const flat = (a: ArrayLike<number>): Pt => [dot3(a, F.x), dot3(a, F.y)].map((v) => Math.round(v * 1e4) / 1e4) as Pt, at = (i: number) => e.slice(i * 3, i * 3 + 3), eq = (a: Pt, b: Pt) => len(sub(a, b)) < 1e-3
  const pt = (p: Pt): BodyPt => { let q = out.pts.find((k) => eq(k.p, p)); if (!q) out.pts.push((q = { p, src: sourceOf(before, plane, p) })); return q }
  const box = [Infinity, Infinity, -Infinity, -Infinity], seen = new Set<string>()
  for (const g of mesh.edgeGroups) {
    const p = Array.from({ length: g.count }, (_, i) => flat(at(g.start + i))), a = p[0], b = p.at(-1)!
    let path = ''
    for (let i = 0; i < p.length; i += 2) path += seg(p[i], p[i + 1])
    out.path += path
    for (const q of p) { box[0] = Math.min(box[0], q[0]); box[1] = Math.min(box[1], q[1]); box[2] = Math.max(box[2], q[0]); box[3] = Math.max(box[3], q[1]) }
    const near = (q: Pt) => { let d = Infinity; for (let i = 0; i < p.length; i += 2) { const w = sub(p[i + 1], p[i]), t = Math.max(0, Math.min(1, dot(sub(q, p[i]), w) / (dot(w, w) || 1))); d = Math.min(d, len(sub(add(p[i], w, t), q))) } return d }
    const level = Array.from({ length: g.count }, (_, i) => dot3(at(g.start + i), F.n)), even = Math.max(...level) - Math.min(...level) < 1e-3
    if (g.kind === 'LINE') { if (eq(a, b)) { pt(a); continue } const A = pt(a), B = pt(b), key = [A, B].map((q) => q.p.join()).sort().join('|'); if (!seen.has(key)) { seen.add(key); out.edges.push({ path, near, make: { line: [A, B] } }) } }
    else if (g.kind === 'CIRCLE' && even && g.c && g.r) {
      const c = pt(flat(g.c)), key = `${c.p.join()}r${g.r}${eq(a, b) ? '' : a.join()}`
      if (!seen.has(key)) { seen.add(key); const src = sourceOf(before, plane, c.p, g.r)
        if (eq(a, b)) out.edges.push({ path, near, make: { circle: c, r: g.r, src } })
        else { const m = p[Math.floor(p.length / 2)], w = (q: Pt) => { const t = Math.atan2(q[1] - c.p[1], q[0] - c.p[0]) - Math.atan2(a[1] - c.p[1], a[0] - c.p[0]); return ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) }, ok = w(m) < w(b); out.edges.push({ path, near, make: { arc: ok ? [c, pt(a), pt(b)] : [c, pt(b), pt(a)] } }) } }
    }
  }
  out.box = box
  const corner = (x: number, y: number) => out.pts.find((q) => eq(q.p, [x, y])), lo = corner(box[0], box[1]), hi = corner(box[2], box[3])
  if (lo && hi) out.mid = [lo, hi]
  return out
}
