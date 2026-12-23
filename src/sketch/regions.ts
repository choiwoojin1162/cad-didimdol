// 겹쳐 그린 선에서 닫힌 영역을 찾습니다. 선끼리 만나는 곳을 모두 자르고, 왼쪽으로 돌며 한 바퀴씩 따라갑니다.
import type { Pt } from '../types.ts'
import { BASE, look, type Curve, type Geo, type Look } from './geo.ts'

/** 자른 조각. 호는 중심과 각도(반시계, a0 < a1)를 가집니다. */
type Seg = { id: string; a: Pt; b: Pt; c?: Pt; r?: number; a0?: number; a1?: number }
export type Step = { id: string; to: Pt; /** 호일 때 중간점 */ via?: Pt; c?: Pt; r?: number }
/** start에서 출발해 step을 따라가면 닫힙니다. circle이 있으면 온전한 원입니다. */
export type Loop = { start: Pt; steps: Step[]; circle?: { c: Pt; r: number } }
export type Region = { key: string; outer: Loop; holes: Loop[]; /** 저절로 골라지는 영역 */ auto: boolean; area: number; inside: Pt }
export type Found = { regions: Region[]; /** 끊긴 끝점 */ open: Pt[]; outline: (keys: string[] | null) => { outer: Loop; holes: Loop[] }[] }

const EPS = 1e-5, TAU = 2 * Math.PI
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]], cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0], dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1]
const near = (a: Pt, b: Pt) => Math.abs(a[0] - b[0]) < EPS && Math.abs(a[1] - b[1]) < EPS
const on = (c: Pt, r: number, t: number): Pt => [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]
const wrap = (t: number, from: number) => { let q = (t - from) % TAU; if (q < 0) q += TAU; return from + q }

/** 조각 위의 점이면 0~1 사이의 위치, 아니면 null */
function where(s: Seg, p: Pt): number | null {
  if (!s.c) {
    const d = sub(s.b, s.a), L = Math.hypot(...d)
    if (L < EPS || Math.abs(cross(d, sub(p, s.a))) / L > EPS) return null
    const t = dot(d, sub(p, s.a)) / (L * L)
    return t > -EPS / L && t < 1 + EPS / L ? Math.min(1, Math.max(0, t)) : null
  }
  if (Math.abs(Math.hypot(...sub(p, s.c)) - s.r!) > EPS) return null
  const tol = EPS / s.r!, t = wrap(Math.atan2(p[1] - s.c[1], p[0] - s.c[0]), s.a0! - tol) - s.a0!
  const w = s.a1! - s.a0!
  return t <= w + tol ? Math.min(1, Math.max(0, t / w)) : null
}
function meet(a: Seg, b: Seg): Pt[] {
  const out: Pt[] = []
  for (const p of [a.a, a.b]) if (where(b, p) !== null) out.push(p)
  for (const p of [b.a, b.b]) if (where(a, p) !== null) out.push(p)
  const line = (s: Seg, c: Pt, r: number) => { // 직선과 원
    const d = sub(s.b, s.a), f = sub(s.a, c), A = dot(d, d), B = 2 * dot(f, d), C = dot(f, f) - r * r, D = B * B - 4 * A * C
    if (A < 1e-18) return
    const h = Math.abs(D) < 1e-9 * A * (r * r + 1) ? 0 : D < 0 ? NaN : Math.sqrt(D)
    if (Number.isNaN(h)) return
    for (const t of [(-B - h) / (2 * A), (-B + h) / (2 * A)]) out.push([s.a[0] + d[0] * t, s.a[1] + d[1] * t])
  }
  if (!a.c && !b.c) {
    const d = sub(a.b, a.a), e = sub(b.b, b.a), D = cross(d, e)
    if (Math.abs(D) > 1e-9 * Math.hypot(...d) * Math.hypot(...e)) { const t = cross(sub(b.a, a.a), e) / D; out.push([a.a[0] + d[0] * t, a.a[1] + d[1] * t]) }
  } else if (!a.c) line(a, b.c!, b.r!)
  else if (!b.c) line(b, a.c, a.r!)
  else {
    const d = sub(b.c, a.c), L = Math.hypot(...d), r = a.r!, q = b.r!
    if (L > EPS && L < r + q + EPS && L > Math.abs(r - q) - EPS) {
      const x = (L * L + r * r - q * q) / (2 * L), h = Math.sqrt(Math.max(0, r * r - x * x)), u: Pt = [d[0] / L, d[1] / L]
      for (const s of h < 1e-4 ? [0] : [1, -1]) out.push([a.c[0] + u[0] * x - u[1] * h * s, a.c[1] + u[1] * x + u[0] * h * s])
    }
  }
  return out.filter((p, i) => where(a, p) !== null && where(b, p) !== null && out.findIndex((q) => near(p, q)) === i)
}
export function segsOf(g: Geo): Seg[] {
  const L = look(g)
  return g.cur.filter((c) => !c.aux).flatMap((c) => segOf(L, c))
}
function segOf(L: Look, c: Curve): Seg[] {
    if (c.kind === 'line') return [{ id: c.id, a: L.p(c.a), b: L.p(c.b) }]
    const m = L.p(c.c), r = L.r(c)
    if (r < EPS) return []
    if (c.kind === 'circle') return [0, 1].map((i) => ({ id: c.id, c: m, r, a0: i * Math.PI, a1: (i + 1) * Math.PI, a: on(m, r, i * Math.PI), b: on(m, r, (i + 1) * Math.PI) }))
    const a = L.p(c.a), b = L.p(c.b), a0 = Math.atan2(a[1] - m[1], a[0] - m[0]), a1 = wrap(Math.atan2(b[1] - m[1], b[0] - m[0]), a0 + 1e-9)
    return [{ id: c.id, c: m, r, a0, a1, a, b }]
}
const partAt = (s: Seg, t: number): Pt => (s.c ? on(s.c, s.r!, s.a0! + (s.a1! - s.a0!) * t) : [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t])
/** 곡선 위의 위치 t(0~1, 원은 한 바퀴)에 있는 점 */
export function pointAt(g: Geo, id: string, t: number): Pt { const s = segOf(look(g), look(g).c(id)), k = Math.min(s.length - 1, Math.floor((((t % 1) + 1) % 1 || (t === 1 && s.length === 1 ? 1 : 0)) * s.length)); return partAt(s[k], (((t % 1) + 1) % 1 || (t === 1 && s.length === 1 ? 1 : 0)) * s.length - k) }
/** 다른 선과 만나는 곳들 */
export function cuts(g: Geo, id: string): { t: number; p: Pt; by: string }[] {
  const L = look(g), mine = segOf(L, L.c(id)), out: { t: number; p: Pt; by: string }[] = []
  for (const o of [...BASE.cur, ...g.cur]) if (o.id !== id) for (const q of segOf(L, o)) mine.forEach((s, i) => { for (const p of meet(s, q)) { const t = (i + where(s, p)!) / mine.length; if (!out.some((r) => near(r.p, p) && r.by === o.id)) out.push({ t, p, by: o.id }) } })
  return out.sort((a, b) => a.t - b.t)
}
/** 점에서 가장 가까운 곡선 위의 점과 거리 */
export function closest(g: Geo, id: string, p: Pt, endless = false): { p: Pt; t: number; d: number } {
  const L = look(g), s = segOf(L, L.c(id)); let best = { p, t: 0, d: Infinity }
  s.forEach((q, i) => {
    let t: number
    if (!q.c) { const d = sub(q.b, q.a), n = dot(d, d) || 1; t = dot(sub(p, q.a), d) / n; if (!endless) t = Math.min(1, Math.max(0, t)) }
    else { const w = q.a1! - q.a0!, m = q.a0! + w / 2, a = wrap(Math.atan2(p[1] - q.c[1], p[0] - q.c[0]), m - Math.PI); t = Math.min(1, Math.max(0, (a - q.a0!) / w)) }
    const at = partAt(q, t), d = Math.hypot(...sub(at, p)); if (d < best.d) best = { p: at, t: (i + t) / s.length, d }
  })
  return best
}
/** 곡선 하나를 화면에 그릴 점들 */
export const stroke = (g: Geo, id: string, from = 0, to = 1): Pt[] => { const c = look(g).c(id); if (c.kind === 'line') return [pointAt(g, id, from), from === 0 && to === 1 ? look(g).p(c.b) : pointAt(g, id, to)]; const n = Math.max(4, Math.ceil(64 * (to - from))); const L = look(g), s = segOf(L, c); return s.length ? Array.from({ length: n + 1 }, (_, i) => { const t = (from + ((to - from) * i) / n) * s.length, k = Math.floor(t) % s.length; return i === n && to === 1 && s.length === 1 ? s[0].b : partAt(s[k], t - Math.floor(t)) }) : [] }
type Half = { e: number; rev: boolean; from: number; to: number; ang: number; bend: number; next: number; loop: number }

export function regions(g: Geo): Found {
  const src = segsOf(g), V: Pt[] = [], edges: (Seg & { u: number; w: number })[] = []
  const vert = (p: Pt) => { const i = V.findIndex((q) => near(p, q)); return i >= 0 ? i : V.push(p) - 1 }
  const part = (s: Seg, t0: number, t1: number): Seg => {
    if (!s.c) { const f = (t: number): Pt => [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t]; return { id: s.id, a: f(t0), b: f(t1) } }
    const w = s.a1! - s.a0!, a0 = s.a0! + w * t0, a1 = s.a0! + w * t1
    return { ...s, a0, a1, a: on(s.c, s.r!, a0), b: on(s.c, s.r!, a1) }
  }
  const half = (s: Seg): Pt => (s.c ? on(s.c, s.r!, (s.a0! + s.a1!) / 2) : [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2])
  src.forEach((s, i) => {
    const cut = [0, 1]
    src.forEach((q, j) => { if (i !== j) for (const p of meet(s, q)) cut.push(where(s, p)!) })
    cut.sort((a, b) => a - b)
    for (let k = 1; k < cut.length; k++) {
      const e = part(s, cut[k - 1], cut[k]), long = s.c ? s.r! * (e.a1! - e.a0!) : Math.hypot(...sub(e.b, e.a))
      if (long < EPS) continue // 꼭짓점을 합치는 거리와 같아야 선이 끊기지 않습니다
      const u = vert(e.a), w = vert(e.b), m = half(e)
      // 똑같이 겹친 조각은 하나만 남깁니다
      if (!edges.some((q) => ((q.u === u && q.w === w) || (q.u === w && q.w === u)) && near(half(q), m))) edges.push({ ...e, u, w })
    }
  })
  // 막다른 가지는 영역을 만들지 못하므로 떼어 냅니다
  const deg = new Map<number, number>(), add = (i: number, n: number) => deg.set(i, (deg.get(i) ?? 0) + n)
  edges.forEach((e) => { add(e.u, 1); add(e.w, 1) })
  const open = [...deg].filter(([, n]) => n === 1).map(([i]) => V[i])
  let live = edges
  for (let go = true; go;) { const keep = live.filter((e) => deg.get(e.u)! > 1 && deg.get(e.w)! > 1); go = keep.length < live.length; live.forEach((e) => { if (!keep.includes(e)) { add(e.u, -1); add(e.w, -1) } }); live = keep }

  const H: Half[] = []
  live.forEach((e, i) => {
    const d = sub(e.b, e.a), base = Math.atan2(d[1], d[0])
    H.push({ e: i, rev: false, from: e.u, to: e.w, ang: e.c ? e.a0! + Math.PI / 2 : base, bend: e.c ? 1 / e.r! : 0, next: -1, loop: -1 })
    H.push({ e: i, rev: true, from: e.w, to: e.u, ang: e.c ? e.a1! - Math.PI / 2 : base + Math.PI, bend: e.c ? -1 / e.r! : 0, next: -1, loop: -1 })
  })
  H.forEach((h) => { h.ang = wrap(h.ang, 0); if (TAU - h.ang < 1e-7) h.ang = 0 })
  const star = new Map<number, number[]>()
  H.forEach((h, i) => star.set(h.from, [...(star.get(h.from) ?? []), i]))
  for (const l of star.values()) l.sort((a, b) => (Math.abs(H[a].ang - H[b].ang) > 1e-7 ? H[a].ang - H[b].ang : H[a].bend - H[b].bend))
  H.forEach((h, i) => { const l = star.get(h.to)!, k = l.indexOf(i ^ 1); h.next = l[(k + l.length - 1) % l.length] })

  const pts = (h: Half): Pt[] => { const e = live[h.e]; if (!e.c) return [V[h.from]]; const n = Math.max(4, Math.ceil(((e.a1! - e.a0!) / TAU) * 64)); return Array.from({ length: n }, (_, k) => on(e.c!, e.r!, h.rev ? e.a1! - ((e.a1! - e.a0!) * k) / n : e.a0! + ((e.a1! - e.a0!) * k) / n)) }
  const loops: { hs: number[]; area: number; poly: Pt[] }[] = []
  H.forEach((_, i) => {
    if (H[i].loop >= 0) return
    const hs: number[] = []
    for (let k = i; H[k].loop < 0; k = H[k].next) { H[k].loop = loops.length; hs.push(k) }
    let area = 0
    for (const k of hs) { const h = H[k], e = live[h.e], a = V[h.from], b = V[h.to]; area += cross(a, b) / 2; if (e.c) { const t = e.a1! - e.a0!; area += ((h.rev ? -1 : 1) * e.r! * e.r! * (t - Math.sin(t))) / 2 } }
    loops.push({ hs, area, poly: hs.flatMap((k) => pts(H[k])) })
  })
  // 서로 이어진 덩어리끼리 묶고, 어느 덩어리가 어느 영역 안에 들어 있는지 찾습니다
  const comp = V.map((_, i) => i), root = (i: number): number => (comp[i] === i ? i : (comp[i] = root(comp[i])))
  live.forEach((e) => { comp[root(e.u)] = root(e.w) })
  const of = (l: number) => root(H[loops[l].hs[0]].from)
  const faces = loops.map((_, i) => i).filter((i) => loops[i].area > 1e-6)
  const rims = loops.map((_, i) => i).filter((i) => loops[i].area <= 1e-6 && Math.abs(loops[i].area) > 1e-6)
  const parent = new Map<number, number>() // 덩어리 -> 감싸는 영역
  for (const r of rims) {
    const p = V[H[loops[r].hs[0]].from]
    const box = faces.filter((f) => of(f) !== of(r) && inPoly(p, loops[f].poly)).sort((a, b) => loops[a].area - loops[b].area)[0]
    if (box !== undefined) parent.set(of(r), box)
  }
  const depth = (c: number): number => (parent.has(c) ? depth(of(parent.get(c)!)) + 1 : 0)
  const key = (l: number) => [...new Set(loops[l].hs.map((k) => live[H[k].e].id + (H[k].rev ? '-' : '+')))].sort().join(',')

  const loopOf = (hs: number[]): Loop => {
    const steps: Step[] = [], ids = new Set(hs.map((k) => live[H[k].e].id)), first = live[H[hs[0]].e]
    if (ids.size === 1 && first.c) return { start: V[H[hs[0]].from], steps: [], circle: { c: first.c, r: first.r! } }
    // 같은 선이 이어지면 한 조각으로 합칩니다. 시작은 선이 바뀌는 곳으로 잡습니다.
    const at = Math.max(0, hs.findIndex((k, i) => live[H[k].e].id !== live[H[hs[(i + hs.length - 1) % hs.length]].e].id)), run = [...hs.slice(at), ...hs.slice(0, at)]
    let sweep = 0; const arcs = new Map<Step, { from: number; turn: number }>() // 합친 호가 어디서 얼마나 도는지
    run.forEach((k, i) => {
      const h = H[k], e = live[h.e], prev = i ? live[H[run[i - 1]].e] : null, last = steps.at(-1)
      if (prev?.id === e.id && last && (!e.c || H[run[i - 1]].rev === h.rev)) {
        sweep += e.c ? e.a1! - e.a0! : 0
        last.to = V[h.to]
        if (e.c) last.via = on(e.c, e.r!, (h.rev ? e.a0! : e.a1!) + ((h.rev ? 1 : -1) * sweep) / 2)
        if (e.c) arcs.get(last)!.turn = (h.rev ? -1 : 1) * sweep
      } else { sweep = e.c ? e.a1! - e.a0! : 0; steps.push({ id: e.id, to: V[h.to], ...(e.c ? { via: half(e), c: e.c, r: e.r } : {}) }); if (e.c) arcs.set(steps.at(-1)!, { from: h.rev ? e.a1! : e.a0!, turn: (h.rev ? -1 : 1) * sweep }) }
    })
    // 거의 한 바퀴인 호는 시작과 끝이 같아 그릴 수 없으므로 둘로 나눕니다 (원 두 개가 한 점에서 맞닿은 경우)
    const cut = steps.flatMap((s): Step[] => { const q = arcs.get(s); if (!q || Math.abs(q.turn) < Math.PI * 1.5) return [s]; const p = (k: number) => on(s.c!, s.r!, q.from + q.turn * k); return [{ ...s, via: p(0.25), to: p(0.5) }, { ...s, via: p(0.75) }] })
    return { start: V[H[run[0]].from], steps: cut }
  }
  const list = faces.map((f): Region & { f: number } => {
    const holes = rims.filter((r) => parent.get(of(r)) === f)
    return { f, key: key(f), outer: loopOf(loops[f].hs), holes: holes.map((r) => loopOf(loops[r].hs)), auto: depth(of(f)) % 2 === 0,
      area: loops[f].area + holes.reduce((s, r) => s + loops[r].area, 0), inside: interior(loops[f].poly, holes.map((r) => loops[r].poly)) }
  })
  const outline = (keys: string[] | null) => {
    const pick = new Set(list.filter((r) => (keys ? keys.includes(r.key) : r.auto)).map((r) => r.f))
    // 고른 영역끼리 맞닿은 선은 지우고 바깥 둘레만 다시 따라갑니다
    const edge = (k: number) => pick.has(H[k].loop) && !pick.has(H[k ^ 1].loop)
    const seen = new Set<number>(), found: { hs: number[]; poly: Pt[]; area: number }[] = []
    H.forEach((_, i) => {
      if (!edge(i) || seen.has(i)) return
      const hs: number[] = []
      for (let k = i; !seen.has(k);) { seen.add(k); hs.push(k); let n = H[k].next; while (!edge(n)) n = H[n ^ 1].next; k = n }
      const poly = hs.flatMap((k) => pts(H[k]))
      found.push({ hs, poly, area: signed(poly) })
    })
    const outs = found.filter((q) => q.area > 0).sort((a, b) => a.area - b.area)
    const res = outs.map((o) => ({ o, outer: loopOf(o.hs), holes: [] as Loop[] }))
    const drill = (hs: number[], poly: Pt[]) => { const m: Pt = poly[0]; res.find((q) => inPoly(m, q.o.poly) || q.o.poly.some((p) => near(p, m)))?.holes.push(loopOf(hs)) }
    found.filter((q) => q.area < 0).forEach((q) => drill(q.hs, q.poly))
    // 안쪽 덩어리가 고른 영역 안에 있으면 구멍입니다. 안쪽 영역까지 골랐다면 그 부분은 다시 채워집니다.
    rims.forEach((r) => { const f = parent.get(of(r)); if (f !== undefined && pick.has(f)) drill(loops[r].hs, loops[r].poly) })
    return res.map(({ outer, holes }) => ({ outer, holes }))
  }
  return { regions: list.map(({ f, ...r }) => (void f, r)), open, outline }
}
const signed = (p: Pt[]) => p.reduce((s, a, i) => s + cross(a, p[(i + 1) % p.length]) / 2, 0)
export function inPoly(p: Pt, poly: Pt[]) {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = [poly[i], poly[j]]; if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c }
  return c
}
/** 영역 안쪽의 점 하나: 가로줄을 그어 가장 넓은 칸의 가운데를 씁니다 */
function interior(poly: Pt[], holes: Pt[][]): Pt {
  const ys = poly.map((p) => p[1]), lo = Math.min(...ys), hi = Math.max(...ys)
  let best: Pt = poly[0], wide = -1
  for (const f of [0.5, 0.31, 0.72, 0.13, 0.9]) {
    const y = lo + (hi - lo) * f + 1e-7, xs = [poly, ...holes].flatMap((q) => q.flatMap((a, i) => { const b = q[(i + 1) % q.length]; return a[1] > y !== b[1] > y ? [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])] : [] })).sort((a, b) => a - b)
    for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > wide) { wide = xs[i + 1] - xs[i]; best = [(xs[i] + xs[i + 1]) / 2, y] }
  }
  return best
}
/** 화면에 칠할 때 쓰는 점 목록 */
export function flat(l: Loop): Pt[] {
  if (l.circle) return Array.from({ length: 64 }, (_, i) => on(l.circle!.c, l.circle!.r, (i * TAU) / 64))
  const out: Pt[] = []
  let p = l.start
  for (const s of l.steps) {
    if (s.via && s.c) {
      const a = Math.atan2(p[1] - s.c[1], p[0] - s.c[0]), m = Math.atan2(s.via[1] - s.c[1], s.via[0] - s.c[0]), b = Math.atan2(s.to[1] - s.c[1], s.to[0] - s.c[0])
      const ccw = wrap(m, a) <= wrap(b, a), w = ccw ? wrap(b, a) - a : wrap(b, a) - a - TAU, n = Math.max(3, Math.ceil((Math.abs(w) / TAU) * 64))
      for (let i = 0; i < n; i++) out.push(on(s.c, s.r!, a + (w * i) / n))
    } else out.push(p)
    p = s.to
  }
  return out
}
/** 스케치의 선을 화면에 그릴 점들로 폅니다. 보조선은 빼고요. */
export function strokes(g: Geo, aux = false): Pt[][] {
  return segsOf(aux ? { ...g, cur: g.cur.map((c) => ({ ...c, aux: !c.aux })) } : g).map((s) => (!s.c ? [s.a, s.b] : Array.from({ length: Math.max(4, Math.ceil(((s.a1! - s.a0!) / TAU) * 64)) + 1 }, (_, i, n = Math.max(4, Math.ceil(((s.a1! - s.a0!) / TAU) * 64))) => on(s.c!, s.r!, s.a0! + ((s.a1! - s.a0!) * i) / n))))
}
