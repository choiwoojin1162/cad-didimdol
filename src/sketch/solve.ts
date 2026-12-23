// 2D 구속 풀이. 방법은 SolveSpace·FreeCAD PlaneGCS가 공개한 것과 같은 계열입니다(코드는 새로 작성):
// 구속을 "0이 되어야 하는 식"으로 바꾸고, 가장 적게 움직이는 쪽으로 감쇠 뉴턴법을 반복합니다.
// 식의 기울기(야코비안)가 만드는 공간으로 남은 자유도, 도형별 확정 여부, 중복 구속까지 알아냅니다.
import { BASE, isDim, look, ptsOf, type Con, type Curve, type Geo } from './geo.ts'
import type { Pt } from '../types.ts'

const K = 10 // 각도 식을 길이와 비슷한 크기로 맞추는 배수
type Eq = { con: string; on: number[]; f: (v: Float64Array) => number }
type Sys = { v: Float64Array; n: number; eqs: Eq[]; at: Map<string, number>; owner: string[] }

function compile(g: Geo): Sys {
  const pts = [...g.pts, ...BASE.pts], cur = new Map<string, Curve>([...BASE.cur, ...g.cur].map((c) => [c.id, c]))
  const at = new Map<string, number>(), val: number[] = [], owner: string[] = []
  const add = (id: string, ...x: number[]) => { at.set(id, val.length); x.forEach(() => owner.push(id)); val.push(...x) }
  g.pts.forEach((p) => !p.fixed && add(p.id, p.x, p.y))
  g.cur.forEach((c) => c.kind === 'circle' && !c.proj && add(c.id, c.r))
  const n = val.length
  pts.forEach((p) => p.fixed && add(p.id, p.x, p.y))
  g.cur.forEach((c) => c.kind === 'circle' && c.proj && add(c.id, c.r))
  const v = new Float64Array(val), eqs: Eq[] = []

  const X = (V: Float64Array, id: string): Pt => { const i = at.get(id)!; return [V[i], V[i + 1]] }
  const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]]
  const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1], cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0]
  const len = (a: Pt) => Math.hypot(a[0], a[1]), unit = (a: Pt): Pt => { const l = len(a) || 1e-12; return [a[0] / l, a[1] / l] }
  const C = (id: string) => cur.get(id)!
  const dir = (V: Float64Array, c: Curve) => (c.kind === 'line' ? unit(sub(X(V, c.b), X(V, c.a))) : [1, 0] as Pt)
  const rad = (V: Float64Array, c: Curve) => (c.kind === 'circle' ? V[at.get(c.id)!] : c.kind === 'arc' ? len(sub(X(V, c.a), X(V, c.c))) : 0)
  const vars = (refs: string[]) => {
    const out: number[] = [], P = (id: string) => { const i = at.get(id); if (i !== undefined) out.push(i, i + 1) }
    for (const r of refs) {
      const c = cur.get(r)
      if (!c) P(r)
      else if (c.kind === 'line') { P(c.a); P(c.b) } else if (c.kind === 'arc') { P(c.c); P(c.a); P(c.b) } else { P(c.c); out.push(at.get(c.id)!) }
    }
    return [...new Set(out)].filter((i) => i < n)
  }
  const eq = (con: string, refs: string[], f: Eq['f']) => eqs.push({ con, on: vars(refs), f })

  for (const c of g.cur) if (c.kind === 'arc') eq(`arc:${c.id}`, [c.id], (V) => len(sub(X(V, c.a), X(V, c.c))) - len(sub(X(V, c.b), X(V, c.c))))
  for (const k of g.con) {
    if (k.ref) continue
    const [r0, r1, r2] = k.refs, c0 = cur.get(r0), c1 = cur.get(r1), E = (f: Eq['f']) => eq(k.id, k.refs, f), s = k.s?.[0] ?? 1, want = k.v ?? 0
    const ends = (V: Float64Array): [Pt, Pt] => (c0?.kind === 'line' ? [X(V, c0.a), X(V, c0.b)] : [X(V, r0), X(V, r1)])
    const line = (V: Float64Array, c: Curve, p: Pt) => (c.kind === 'line' ? cross(dir(V, c), sub(p, X(V, c.a))) : 0) // 부호 있는 거리
    switch (k.type) {
      case 'co': for (const i of [0, 1]) E((V) => X(V, r0)[i] - X(V, r1)[i]); break
      case 'conc': if (c0 && c1 && c0.kind !== 'line' && c1.kind !== 'line') for (const i of [0, 1]) E((V) => X(V, c0.c)[i] - X(V, c1.c)[i]); break
      case 'hor': E((V) => { const [a, b] = ends(V); return a[1] - b[1] }); break
      case 'ver': E((V) => { const [a, b] = ends(V); return a[0] - b[0] }); break
      case 'par': E((V) => K * cross(dir(V, c0!), dir(V, c1!))); break
      case 'perp': E((V) => K * dot(dir(V, c0!), dir(V, c1!))); break
      case 'col': if (c1?.kind === 'line') { E((V) => line(V, c0!, X(V, c1.a))); E((V) => line(V, c0!, X(V, c1.b))) } break
      case 'eq': E((V) => (c0!.kind === 'line' ? len(sub(X(V, (c0 as any).b), X(V, (c0 as any).a))) - len(sub(X(V, (c1 as any).b), X(V, (c1 as any).a))) : rad(V, c0!) - rad(V, c1!))); break
      case 'mid': if (c1?.kind === 'line') for (const i of [0, 1]) E((V) => X(V, r0)[i] - (X(V, c1.a)[i] + X(V, c1.b)[i]) / 2); break
      case 'on': E((V) => (c1!.kind === 'line' ? line(V, c1!, X(V, r0)) : len(sub(X(V, r0), X(V, (c1 as any).c))) - rad(V, c1!))); break
      case 'sym': {
        const l = C(r2)
        E((V) => { const a = X(V, r0), b = X(V, r1); return line(V, l, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) })
        E((V) => dot(dir(V, l), sub(X(V, r1), X(V, r0))))
        break
      }
      case 'fix': k.at && [0, 1].forEach((i) => E((V) => X(V, r0)[i] - k.at![i])); break
      case 'tan': {
        const [l, o] = c0!.kind === 'line' ? [c0!, c1!] : c1!.kind === 'line' ? [c1!, c0!] : [null, null]
        const ptsOf = (c: Curve) => (c.kind === 'line' || c.kind === 'arc' ? [c.a, c.b] : [])
        // 끝점을 같이 쓰거나, 선의 끝이 그 원 위에 붙어 있으면 그 점이 접점입니다
        const touch = (p: string, c: Curve) => ptsOf(c).includes(p) || g.con.some((q) => q.type === 'on' && q.refs[0] === p && q.refs[1] === c.id)
        const share = ptsOf(c0!).find((p) => touch(p, c1!)) ?? ptsOf(c1!).find((p) => touch(p, c0!))
        if (l && o && o.kind !== 'line') {
          // 끝점을 같이 쓰면 "반지름과 직각"으로 써야 기울기가 사라지지 않습니다
          if (share) E((V) => K * dot(dir(V, l), unit(sub(X(V, share), X(V, o.c)))))
          else { const sg = Math.sign(line(v, l, X(v, o.c))) || 1; E((V) => sg * line(V, l, X(V, o.c)) - rad(V, o)) }
        } else if (c0!.kind !== 'line' && c1!.kind !== 'line') {
          const a = c0 as Curve & { c: string }, b = c1 as Curve & { c: string }
          if (share) E((V) => K * cross(unit(sub(X(V, share), X(V, a.c))), unit(sub(X(V, share), X(V, b.c)))))
          else {
            const d = len(sub(X(v, a.c), X(v, b.c))), ra = rad(v, a), rb = rad(v, b), inner = Math.abs(d - Math.abs(ra - rb)) < Math.abs(d - ra - rb), sg = ra > rb ? 1 : -1
            E((V) => len(sub(X(V, a.c), X(V, b.c))) - (inner ? sg * (rad(V, a) - rad(V, b)) : rad(V, a) + rad(V, b)))
          }
        }
        break
      }
      case 'len': E((V) => { const [a, b] = ends(V); return len(sub(b, a)) - want }); break
      case 'dist': E((V) => len(sub(X(V, r1), X(V, r0))) - want); break
      case 'dx': E((V) => { const [a, b] = ends(V); return s * (b[0] - a[0]) - want }); break
      case 'dy': E((V) => { const [a, b] = ends(V); return s * (b[1] - a[1]) - want }); break
      case 'pl': E((V) => s * line(V, c1!, X(V, r0)) - want); break
      case 'dia': E((V) => 2 * rad(V, c0!) - want); break
      case 'rad': E((V) => rad(V, c0!) - want); break
      case 'ang': E((V) => {
        const f = k.s ?? [1, 1, 1], a = dir(V, c0!), b = dir(V, c1!), A: Pt = [a[0] * f[0], a[1] * f[0]], B: Pt = [b[0] * f[1], b[1] * f[1]]
        let d = f[2] * Math.atan2(cross(A, B), dot(A, B)) - (want * Math.PI) / 180
        while (d > Math.PI) d -= 2 * Math.PI
        while (d < -Math.PI) d += 2 * Math.PI
        return K * d
      }); break
    }
  }
  return { v, n, eqs, at, owner }
}
/** 식마다 관련된 값만 살짝 바꿔 기울기를 구합니다. */
function jacobian(S: Sys, v: Float64Array): Float64Array[] {
  return S.eqs.map((e) => {
    const row = new Float64Array(S.n)
    for (const i of e.on) { const h = 1e-5, o = v[i]; v[i] = o + h; const a = e.f(v); v[i] = o - h; const b = e.f(v); v[i] = o; row[i] = (a - b) / (2 * h) }
    return row
  })
}
const norm = (r: number[]) => Math.sqrt(r.reduce((s, x) => s + x * x, 0))
const worst = (r: number[]) => r.reduce((m, x) => Math.max(m, Math.abs(x)), 0)

/** 가장 적게 움직이는 해로 다가갑니다. weight가 큰 값일수록 잘 움직입니다. */
function newton(S: Sys, v: Float64Array, weight?: Float64Array): boolean {
  const m = S.eqs.length, n = S.n
  if (!m) return true
  const res = (x: Float64Array) => S.eqs.map((e) => e.f(x))
  let r = res(v), mu = 1e-9
  for (let it = 0; it < 80; it++) {
    if (worst(r) < 1e-9) return true
    const J = jacobian(S, v), W = J.map((q) => (weight ? q.map((x, i) => x * weight[i]) : q))
    const A = J.map((a, i) => { const row = new Float64Array(m); for (let j = 0; j <= i; j++) { let s = 0; const b = W[j]; for (let k = 0; k < n; k++) s += a[k] * b[k]; row[j] = s } return row })
    let moved = false
    for (let t = 0; t < 14 && !moved; t++) {
      const y = cholesky(A, r, mu)
      if (y) {
        const next = v.slice()
        for (let i = 0; i < m; i++) if (y[i]) for (let k = 0; k < n; k++) next[k] -= W[i][k] * y[i]
        const q = res(next)
        if (q.every(Number.isFinite) && norm(q) < norm(r)) { v.set(next); r = q; mu = Math.max(mu / 10, 1e-12); moved = true; continue }
      }
      mu = Math.max(mu * 12, 1e-8)
    }
    if (!moved) break
  }
  return worst(r) < 1e-6
}
function cholesky(A: Float64Array[], r: number[], mu: number): number[] | null {
  const m = r.length, L = A.map((a) => a.slice()), y = new Array<number>(m)
  for (let i = 0; i < m; i++) for (let j = 0; j <= i; j++) {
    let s = A[i][j] + (i === j ? mu * (1 + A[i][i]) : 0)
    for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k]
    if (i === j) { if (s <= 0) return null; L[i][i] = Math.sqrt(s) } else L[i][j] = s / L[j][j]
  }
  for (let i = 0; i < m; i++) { let s = r[i]; for (let k = 0; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i] }
  for (let i = m - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < m; k++) s -= L[k][i] * y[k]; y[i] = s / L[i][i] }
  return y
}
const r7 = (x: number) => { const q = Math.round(x * 1e7) / 1e7; return q === 0 ? 0 : q }
/** 계산 찌꺼기 털기: -3.0000021처럼 0.001 단위에 거의 붙은 값은 붙입니다. 구속이 깨지면 그대로 둡니다. */
function tidy(S: Sys, v: Float64Array): Float64Array {
  const q = v.slice(); for (let i = 0; i < S.n; i++) { const k = Math.round(q[i] * 1000) / 1000; if (Math.abs(k - q[i]) < 1e-5) q[i] = k }
  return worst(S.eqs.map((e) => e.f(q))) < 1e-6 ? q : v
}
function write(g: Geo, S: Sys, raw: Float64Array): Geo {
  const v = tidy(S, raw)
  const out = { ...g, pts: g.pts.map((p) => { const i = S.at.get(p.id)!; return p.fixed ? p : { ...p, x: r7(v[i]), y: r7(v[i + 1]) } }), cur: g.cur.map((c) => (c.kind === 'circle' && !c.proj ? { ...c, r: r7(v[S.at.get(c.id)!]) } : c)) }
  // 괄호 치수(참조)는 재기만 하므로 모양이 바뀔 때마다 다시 잽니다
  return g.con.some((c) => c.ref && isDim(c)) ? { ...out, con: out.con.map((c) => { if (!c.ref || !isDim(c)) return c; const m = measure(out, c); return Number.isFinite(m) ? { ...c, v: r7(c.type === 'ang' ? m : Math.abs(m)) } : c }) } : out
}
/** 선이나 원이 한 점으로 쪼그라든 답은 답으로 치지 않습니다 */
const sane = (g: Geo, from: Geo) => {
  const at = (q: Geo) => new Map([...BASE.pts, ...q.pts].map((p) => [p.id, p])), A = at(from), B = at(g), L = (m: typeof A, a: string, b: string) => Math.hypot(m.get(a)!.x - m.get(b)!.x, m.get(a)!.y - m.get(b)!.y)
  return g.cur.every((c) => (c.kind === 'circle' ? c.r > 1e-4 : c.kind === 'line' ? L(B, c.a, c.b) > 1e-4 || L(A, c.a, c.b) < 1e-4 : L(B, c.c, c.a) > 1e-4))
}

/** 구속을 모두 만족하게 고친 스케치. 만족할 수 없으면 null이고 원래 것은 그대로입니다. hold의 점은 give만큼만 움직입니다(0이면 그대로). */
export function solve(g: Geo, hold?: string[], give = 0): Geo | null {
  const S = compile(g), v = S.v.slice()
  let w: Float64Array | undefined
  if (hold?.length) { w = new Float64Array(S.n).fill(1); for (const id of hold) { const i = S.at.get(id); if (i !== undefined && i < S.n) w[i] = w[i + 1] = give } }
  if (!newton(S, v, w)) return null
  const out = write(g, S, v)
  return sane(out, g) ? out : null
}
/** 치수를 바꿀 때 제자리에 둘 점: 원은 중심, 각도는 첫 선, 나머지는 왼쪽 아래에 있는 쪽 */
function stay(g: Geo, k: Con): string[] {
  const L = look(g), pts = (r: string) => (L.isPt(r) ? [r] : ptsOf(L.c(r))), low = (l: string[]) => l.reduce((s, p) => s + L.p(p)[0] + L.p(p)[1], 0) / l.length
  if (k.type === 'dia' || k.type === 'rad') return [(L.c(k.refs[0]) as Curve & { kind: 'circle' }).c]
  if (k.type === 'ang') return pts(k.refs[0])
  const [a, b] = k.refs.length === 1 ? pts(k.refs[0]).map((p) => [p]) : [pts(k.refs[0]), pts(k.refs[1])]
  return low(a) <= low(b) ? a : b
}
/** 치수를 한 번에 크게 바꾸면 모양이 뒤집힐 수 있어 나누어 다가갑니다. */
export function setValue(g: Geo, id: string, v: number): Geo | null {
  const k = g.con.find((c) => c.id === id)!, hold = stay(g, k), from = k.v ?? v, steps = Math.min(24, Math.max(1, Math.ceil(Math.abs(v - from) / Math.max(1, Math.abs(from) * 0.2))))
  const put = (q: Geo, x: number): Geo => ({ ...q, con: q.con.map((c) => (c.id === id ? { ...c, v: x } : c)) })
  for (const give of [0, 1e-4, 1]) {
    let cur: Geo | null = g
    for (let i = 1; i <= steps && cur; i++) cur = solve(put(cur, from + ((v - from) * i) / steps), hold, give)
    if (cur) return cur
  }
  return solve(put(g, v))
}
/** 끌기: 잡은 점을 커서로 옮기고 나머지가 따라오게 합니다. */
export function drag(g: Geo, to: Record<string, Pt>, radius?: { id: string; r: number }): Geo {
  const S = compile(g), v = S.v.slice(), w = new Float64Array(S.n).fill(1)
  const pull = (i: number, x: number) => { if (i < S.n) { v[i] = x; w[i] = 0.02 } }
  // 한 번에는 손끝보다 조금 덜 따라오므로, 더 움직이지 않을 때까지 다시 당깁니다
  for (let k = 0; k < 6; k++) {
    const was = v.slice()
    for (const [id, p] of Object.entries(to)) { const i = S.at.get(id); if (i !== undefined) { pull(i, p[0]); pull(i + 1, p[1]) } }
    if (radius) pull(S.at.get(radius.id)!, radius.r)
    if (!newton(S, v, w)) { if (!k) return g; v.set(was); break }
    if (k && v.every((x, i) => Math.abs(x - was[i]) < 1e-7)) break
  }
  const out = write(g, S, v)
  return sane(out, g) ? out : g
}

export type State = { dof: number; /** 아직 움직일 수 있는 점과 원 */ loose: Set<string>; /** 다른 구속만으로 이미 정해진 구속 */ redundant: string[]; /** 점마다 움직일 수 있는 방향(가로, 세로) */ way: Map<string, [boolean, boolean]> }
/** 남은 자유도와, 어떤 도형이 아직 정해지지 않았는지 */
export function diagnose(g: Geo): State {
  const S = compile(g), J = jacobian(S, S.v), Q: Float64Array[] = [], extra = new Map<string, boolean>(), way: State['way'] = new Map()
  J.forEach((row, e) => {
    const L = Math.hypot(...row), q = row.map((x) => x / (L || 1))
    for (let pass = 0; pass < 2; pass++) for (const b of Q) { let d = 0; for (let k = 0; k < S.n; k++) d += q[k] * b[k]; if (d) for (let k = 0; k < S.n; k++) q[k] -= d * b[k] }
    const rest = Math.hypot(...q), fresh = L > 1e-9 && rest > 1e-6, id = S.eqs[e].con
    extra.set(id, (extra.get(id) ?? true) && !fresh)
    if (fresh) Q.push(q.map((x) => x / rest))
  })
  const loose = new Set<string>()
  for (let i = 0; i < S.n; i++) { let s = 0; for (const b of Q) s += b[i] * b[i]; if (s < 1 - 1e-6) { const id = S.owner[i], w = way.get(id) ?? [false, false]; loose.add(id); w[i - S.at.get(id)!] = true; way.set(id, w) } }
  return { dof: S.n - Q.length, loose, redundant: [...extra].filter(([, x]) => x).map(([id]) => id), way }
}
/** 지금 있는 구속만으로 이미 값이 정해진 치수인지 (넣으면 참조 치수가 될 것) */
export function implied(g: Geo, cons: Con[]): boolean[] {
  const S = compile({ ...g, con: [...g.con, ...cons] }), J = jacobian(S, S.v), mine = new Set(cons.map((c) => c.id)), Q: Float64Array[] = [], out = new Map(cons.map((c) => [c.id, true]))
  const left = (row: Float64Array) => { const L = Math.hypot(...row) || 1, q = row.map((x) => x / L); for (let pass = 0; pass < 2; pass++) for (const b of Q) { let d = 0; for (let k = 0; k < S.n; k++) d += q[k] * b[k]; if (d) for (let k = 0; k < S.n; k++) q[k] -= d * b[k] } return { q, rest: Math.hypot(...q) } }
  J.forEach((row, e) => { if (mine.has(S.eqs[e].con)) return; const { q, rest } = left(row); if (rest > 1e-6) Q.push(q.map((x) => x / rest)) })
  J.forEach((row, e) => { const id = S.eqs[e].con; if (mine.has(id) && left(row).rest > 1e-6) out.set(id, false) })
  return cons.map((c) => out.get(c.id)!)
}
/** 저절로 붙이는 구속: 이미 정해졌거나 모순이면 조용히 넘어갑니다. */
export function quiet(g: Geo, k: Con): Geo {
  const s = solve({ ...g, con: [...g.con, k] })
  return s && !diagnose(s).redundant.includes(k.id) ? s : g
}
export const curveLoose = (c: Curve, s: State) => (c.kind === 'line' ? [c.a, c.b] : c.kind === 'arc' ? [c.a, c.b, c.c] : [c.c, c.id]).some((p) => s.loose.has(p))

export type Added = { ok: true; g: Geo } | { ok: false; why: 'redundant' | 'conflict'; with: string[] }
/** 누운 선에 [수직]을 걸면 길이가 0으로 줄지 않게 먼저 세워 봅니다. */
function turn(g: Geo, k: Con): Geo {
  if ((k.type !== 'hor' && k.type !== 'ver') || k.refs.length !== 1) return g
  const c = g.cur.find((q) => q.id === k.refs[0]), P = (id: string) => [...BASE.pts, ...g.pts].find((p) => p.id === id)!
  if (c?.kind !== 'line') return g
  const a = P(c.a), b = P(c.b), dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy), up = k.type === 'ver'
  return (up ? Math.abs(dy) > Math.abs(dx) : Math.abs(dx) > Math.abs(dy)) ? g : drag(g, { [c.b]: up ? [a.x, a.y + (dy < 0 ? -L : L)] : [a.x + (dx < 0 ? -L : L), a.y] })
}
/** 구속을 더해 봅니다. 이미 정해진 것이거나 모순이면 원래대로 두고, 얽힌 구속을 알려 줍니다. */
export function addCon(g: Geo, k: Con): Added {
  const put = (q: Geo) => { const t = turn(q, k); return { ...t, con: [...t.con, k] } }
  const s = solve(put(g)), extra = s && diagnose(s).redundant.includes(k.id)
  if (s && !extra) return { ok: true, g: s }
  const mix = g.con.filter((c) => {
    if (c.ref) return false
    const less = put({ ...g, con: g.con.filter((q) => q.id !== c.id) })
    return s ? !diagnose(less).redundant.includes(k.id) : !!solve(less)
  }).map((c) => c.id)
  return { ok: false, why: s ? 'redundant' : 'conflict', with: mix }
}
/** 치수가 지금 재고 있는 값 */
export function measure(g: Geo, k: Con): number {
  const S = compile({ ...g, con: [{ ...k, v: 0, ref: false }] }), e = S.eqs.find((q) => q.con === k.id)
  if (!e || !isDim(k)) return NaN
  const x = e.f(S.v)
  return k.type === 'ang' ? ((((x / K) * 180) / Math.PI) + 360) % 360 : x
}
