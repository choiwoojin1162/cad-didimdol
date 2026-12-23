// 측정: 고른 면과 모서리 사이의 거리, 각도, 크기
import type { MeshData } from './types.ts'
export type Pick3 = { kind: 'face' | 'edge'; i: number; at: number[] }
const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a: ArrayLike<number>, b: ArrayLike<number>) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], len = (a: number[]) => Math.hypot(...a)
const n2 = (v: number) => (Math.round(v * 100) / 100).toLocaleString('ko-KR')
export function measure3(m: MeshData, picks: Pick3[]): [string, string][] {
  const F = (p: Pick3) => m.faceGroups[p.i], E = (p: Pick3) => m.edgeGroups[p.i], round = (p: Pick3) => (p.kind === 'edge' ? E(p)?.kind === 'CIRCLE' : F(p)?.kind === 'CYLINDRE') && (p.kind === 'edge' ? E(p) : F(p)).c
  if (!picks.length || picks.some((p) => !(p.kind === 'face' ? F(p) : E(p)))) return []
  const out: [string, string][] = []
  if (picks.length === 1) {
    const p = picks[0]
    if (p.kind === 'face') { const f = F(p); if (f.r) out.push(['지름', `Ø${n2(f.r * 2)} mm`], ['반지름', `${n2(f.r)} mm`]); out.push(['넓이', `${n2(f.area)} mm²`]); if (f.kind === 'PLANE') out.push(['종류', '평평한 면']); else if (f.kind === 'CYLINDRE') out.push(['종류', '원기둥 면']) }
    else { const e = E(p); if (e.r) out.push(['지름', `Ø${n2(e.r * 2)} mm`], ['반지름', `${n2(e.r)} mm`]); out.push(['길이', `${n2(e.len)} mm`]) }
    return out
  }
  const [a, b] = picks, dir = (p: Pick3) => (p.kind === 'face' ? F(p).n : E(p).dir), flat = (p: Pick3) => p.kind === 'face' && F(p).kind === 'PLANE'
  const pts = (p: Pick3): number[][] => { if (p.kind === 'edge') { const e = E(p); return Array.from({ length: e.count }, (_, i) => [...m.edges.slice((e.start + i) * 3, (e.start + i) * 3 + 3)]) } const f = F(p), s = new Set(m.indices.slice(f.start, f.start + f.count)); return [...s].map((i) => [...m.positions.slice(i * 3, i * 3 + 3)]) }
  const u = dir(a), v = dir(b)
  // 원기둥 면은 중심이 점이 아니라 축입니다. 나란한 두 축은 축끼리의 거리로 잽니다.
  const axis = (p: Pick3) => (p.kind === 'face' ? F(p).axis : undefined)
  if (round(a) && round(b)) { const d = sub(round(a) as number[], round(b) as number[]), x = axis(a), y = axis(b), n = x ?? y, h = n ? dot(d, n) : 0
    if (!x || !y || Math.abs(dot(x, y)) > 0.9999) out.push([n ? '중심축 사이 거리' : '중심 사이 거리', `${n2(len(n ? d.map((v, i) => v - h * n[i]) : d))} mm`]) }
  if (u && v) {
    const c = Math.min(1, Math.abs(dot(u, v))), mixed = flat(a) !== flat(b), ang = (Math.acos(c) * 180) / Math.PI, deg = mixed ? 90 - ang : ang
    out.push(['각도', `${n2(deg)}°`])
    if (flat(a) && flat(b) && ang < 0.01) { out.push(['면 사이 거리', `${n2(Math.abs(dot(sub(F(a).c, F(b).c), F(a).n!)))} mm`]); return out }
  }
  if (flat(a) !== flat(b)) { const [f, o] = flat(a) ? [a, b] : [b, a], q = round(o), x = axis(o); if (q && (!x || Math.abs(dot(x, F(f).n!)) < 1e-4)) out.push(['중심에서 면까지', `${n2(Math.abs(dot(sub(q as number[], F(f).c), F(f).n!)))} mm`]) }
  // 최단 거리: 선분끼리 견줍니다. 둥근 면은 잘게 나눈 점으로 보므로 어림값입니다.
  const P = pts(a), Q = pts(b); let best = Infinity, d3: number[] = [0, 0, 0]
  const point = (p: number[], q: number[], r: number[]) => { const w = sub(r, q), t = Math.max(0, Math.min(1, dot(sub(p, q), w) / (dot(w, w) || 1))), c = [q[0] + w[0] * t, q[1] + w[1] * t, q[2] + w[2] * t], d = sub(p, c); if (len(d) < best) { best = len(d); d3 = d } }
  const thin = (l: number[][], pair: boolean) => { const k = Math.max(1, Math.ceil(l.length / 400)) * (pair ? 1 : 1); return l.filter((_, i) => i % k === 0) }
  for (const [x, y, side] of [[P, Q, b], [Q, P, a]] as const) for (const p of thin(x, false)) if (side.kind === 'edge') for (let i = 0; i + 1 < y.length; i += 2) point(p, y[i], y[i + 1]); else for (const q of thin(y, false)) point(p, q, q)
  out.push(['가장 가까운 거리', `${[a, b].some((p) => p.kind === 'face' || E(p).kind !== 'LINE') ? '약 ' : ''}${n2(best)} mm`], ['X · Y · Z 차이', d3.map((v) => n2(Math.abs(v))).join(' · ')])
  return out
}
