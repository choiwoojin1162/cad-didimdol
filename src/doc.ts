// 문서(작업 목록)를 계산할 수 있는 상태로 정리하는 곳: 예전 형식 옮기기, 억제·부품 끝, 면 따라가기, 식 계산.
import type { Doc, ExtrudeFeature, FaceRef, Feature, Link, PlaneName, SketchFeature } from './types.ts'
import { FRAMES, to3 } from './frames.ts'
import { isDim, look, upgrade } from './sketch/geo.ts'
import { setValue } from './sketch/solve.ts'

export function normalize(doc: Doc): Doc {
  return doc.map((f): Feature => {
    if (f.type === 'sketch' && !f.geo) { const { entities, ...r } = f; return { ...r, dir: f.dir ?? 1, geo: name0(upgrade(entities ?? [])) } }
    if (f.type === 'hole' && !f.kind) { const { bore, ...r } = f; return { ...r, kind: bore ? 'cbore' : 'simple', tip: false } }
    return f
  })
}
const name0 = (g: SketchFeature['geo']) => { let n = 0; return { ...g, con: g.con.map((c) => (isDim(c) && !c.name ? { ...c, name: `d${n++}` } : c)) } }

export const needs = (f: Feature): string[] => [
  ...('sketchId' in f ? [f.sketchId] : []), ...('targetId' in f ? [f.targetId] : []), ...(f.type === 'loft' ? [f.toId] : []), ...(f.type === 'sweep' ? [f.pathId] : []),
  ...(f.type === 'sketch' && f.link ? [f.link.f] : []), ...(f.type === 'plane' && f.from.link ? [f.from.link.f] : []),
]
/** 지우거나 억제할 때 같이 빠져야 하는 작업. 면만 빌려 쓴 스케치는 마지막 위치에 남습니다. */
export function family(doc: Doc, id: string): Set<string> {
  const gone = new Set([id])
  for (const f of doc) if (needs(f).some((n) => gone.has(n) && !(f.type === 'sketch' || f.type === 'plane'))) gone.add(f.id)
  return gone
}
/** 실제로 계산할 작업만: 부품 끝 표식 위쪽이고 억제되지 않은 것 */
export function active(doc: Doc): Doc {
  const end = doc.findIndex((f) => f.type === 'end'), list = end < 0 ? doc : [...doc.slice(0, end), ...doc.slice(end).filter((f) => f.type === 'param' || f.type === 'material')]
  const gone = new Set<string>()
  return list.filter((f) => { const out = !!f.off || needs(f).some((n) => gone.has(n) && f.type !== 'sketch' && f.type !== 'plane'); if (out) gone.add(f.id); return !out })
}

// ---------- 면 따라가기 ----------
/** 돌출이 끝나는 두 면의 위치(평면 법선 방향) */
export function ends(f: ExtrudeFeature, sk: SketchFeature): { start: number; end: number; sign: 1 | -1 } {
  const sign = (sk.dir * (f.op === 'cut' ? -1 : 1) * (f.flip ? -1 : 1)) as 1 | -1
  if (f.mid) return { start: sk.offset - (sign * f.distance) / 2, end: sk.offset + (sign * f.distance) / 2, sign }
  const end = f.to ? f.to.offset : sk.offset + sign * f.distance
  return { start: sk.offset - (f.to ? Math.sign(end - sk.offset) || sign : sign) * (f.back ?? 0), end, sign: f.to ? ((Math.sign(end - sk.offset) || sign) as 1 | -1) : sign }
}
function where(doc: Doc, l: Link, plane: PlaneName): number | null {
  const f = doc.find((q) => q.id === l.f)
  if (f?.type === 'plane') return f.offset
  if (f?.type !== 'extrude') return null
  const sk = doc.find((q): q is SketchFeature => q.id === f.sketchId && q.type === 'sketch')
  if (!sk) return null
  if ('side' in l) return ends(f, sk)[l.side]
  const c = sk.geo.cur.find((q) => q.id === l.curve)
  if (c?.kind !== 'line') return null
  const g = look(sk.geo), N = FRAMES[plane].n, d = [c.a, c.b].map((p) => to3(sk.plane, sk.offset, ...g.p(p)).reduce((s, v, i) => s + v * N[i], 0))
  return Math.abs(d[0] - d[1]) < 1e-4 ? d[0] : null
}
/** 고른 면이 어느 돌출의 어느 면인지 찾아 둡니다. */
export function linkOf(doc: Doc, r: FaceRef): FaceRef {
  const same = (l: Link) => { const w = where(doc, l, r.plane); return w !== null && Math.abs(w - r.offset) < 1e-3 }
  for (const f of [...active(doc)].reverse()) {
    if (f.type !== 'extrude') continue
    const sk = doc.find((q): q is SketchFeature => q.id === f.sketchId && q.type === 'sketch')
    if (!sk) continue
    const tries: Link[] = sk.plane === r.plane ? (f.op === 'cut' && f.through ? [] : [{ f: f.id, side: 'end' }, { f: f.id, side: 'start' }]) : sk.geo.cur.filter((c) => c.kind === 'line' && !c.aux).map((c) => ({ f: f.id, curve: c.id }))
    const link = tries.find(same)
    if (link) return { ...r, link }
  }
  return r
}

// ---------- 식 ----------
/** 사칙연산, 괄호, 거듭제곱, 이름. eval을 쓰지 않습니다. */
export function calc(src: string, names: Record<string, number>): number | null {
  const t = src.replace(/\s|mm|도|°/g, '').match(/\d*\.?\d+|[\p{L}_][\p{L}\p{N}_]*|[-+*/^(),]/gu) ?? []
  if (t.join('') !== src.replace(/\s|mm|도|°/g, '')) return null
  let i = 0
  const F: Record<string, (...a: number[]) => number> = { sqrt: Math.sqrt, abs: Math.abs, min: Math.min, max: Math.max, round: Math.round, sin: (a) => Math.sin((a * Math.PI) / 180), cos: (a) => Math.cos((a * Math.PI) / 180), tan: (a) => Math.tan((a * Math.PI) / 180) }
  const atom = (): number => {
    const k = t[i++]
    if (k === '-') return -power()
    if (k === '+') return power()
    if (k === '(') { const v = sum(); if (t[i++] !== ')') throw 0; return v }
    if (k === undefined) throw 0
    if (/^[\d.]/.test(k)) return Number(k)
    if (F[k] && t[i] === '(') { i++; const a = [sum()]; while (t[i] === ',') { i++; a.push(sum()) } if (t[i++] !== ')') throw 0; return F[k](...a) }
    if (Object.hasOwn(names, k)) return names[k]
    throw 0
  }
  const power = (): number => { const b = atom(); if (t[i] === '^') { i++; return b ** power() } return b }
  const prod = (): number => { let v = power(); while (t[i] === '*' || t[i] === '/') v = t[i++] === '*' ? v * power() : v / power(); return v }
  const sum = (): number => { let v = prod(); while (t[i] === '+' || t[i] === '-') v = t[i++] === '+' ? v + prod() : v - prod(); return v }
  try { const v = sum(); return i === t.length && Number.isFinite(v) ? v : null } catch { return null }
}
export function names(doc: Doc): Record<string, number> {
  const out: Record<string, number> = {}
  for (const f of doc) { if (f.type === 'param') out[f.name] = f.v; if (f.type === 'sketch') for (const c of f.geo?.con ?? []) if (c.name && c.v !== undefined) out[c.name] = c.v }
  return out
}
/** 식에 나온 이름 */
export const usesName = (expr: string, n: string) => (expr.match(/[\p{L}_][\p{L}\p{N}_]*/gu) ?? []).includes(n)
export const nextDim = (doc: Doc) => { const have = names(doc); let i = 0; while (Object.hasOwn(have, `d${i}`)) i++; return `d${i}` }

/** 매개변수 → 식이 있는 치수 → 면 위치 순서로 다시 맞춥니다. 바뀐 것이 없으면 같은 객체를 돌려줍니다. */
export function resolve(input: Doc): { doc: Doc; bad: string[] } {
  let doc = normalize(input)
  const bad: string[] = []
  const have = names(doc)
  for (let pass = 0; pass < 6; pass++) {
    let changed = false
    doc = doc.map((f): Feature => {
      if (f.type === 'param') {
        const v = calc(f.expr, Object.fromEntries(Object.entries(have).filter(([k]) => k !== f.name)))
        if (v === null) { if (!pass) bad.push(f.id); return f }
        if (Math.abs(v - f.v) < 1e-9) return f
        have[f.name] = v; changed = true
        return { ...f, v }
      }
      if (f.type !== 'sketch') return f
      let g = f.geo
      for (const c of f.geo.con) if (c.expr && !c.ref) {
        const v = calc(c.expr, Object.fromEntries(Object.entries(have).filter(([k]) => k !== c.name)))
        if (v === null) { if (!pass) bad.push(f.id); continue }
        if (Math.abs(v - c.v!) < 1e-9) continue
        const n = setValue(g, c.id, v)
        if (!n) { if (!bad.includes(f.id)) bad.push(f.id); continue }
        g = n; if (c.name) have[c.name] = v; changed = true
      }
      return g === f.geo ? f : { ...f, geo: g }
    })
    if (!changed) break
  }
  const out: Doc = []
  const at = <T extends FaceRef>(r: T): T => { if (!r.link) return r; const w = where(out, r.link, r.plane); return w === null || Math.abs(w - r.offset) < 1e-9 ? r : { ...r, offset: w } }
  for (const f of doc) {
    if (f.type === 'sketch' || f.type === 'hole') out.push(at(f))
    else if (f.type === 'shell') { const open = f.open.map(at); out.push(open.every((o, i) => o === f.open[i]) ? f : { ...f, open }) }
    else if (f.type === 'plane') { const from = at(f.from), offset = from.offset + f.d; out.push(from === f.from && offset === f.offset ? f : { ...f, from, offset }) }
    else if (f.type === 'extrude' && f.to) { const to = at(f.to); out.push(to === f.to ? f : { ...f, to }) }
    else out.push(f)
  }
  return { doc: out, bad }
}

export const MATERIALS: Record<string, number> = { '강철': 7.85, '스테인리스강': 8, '알루미늄 6061': 2.7, '황동': 8.5, '구리': 8.96, 'ABS 플라스틱': 1.05, 'PLA (3D 프린터)': 1.24, '나무(소나무)': 0.5 }
/** 미터 보통 나사: 나사를 내기 전에 뚫는 구멍, 볼트가 지나가는 구멍, 볼트 머리 자리, 접시 머리 */
export const METRIC: Record<string, { tap: number; clear: number; head: number; deep: number; flat: number }> = {
  M3: { tap: 2.5, clear: 3.4, head: 6.5, deep: 3.4, flat: 6.72 }, M4: { tap: 3.3, clear: 4.5, head: 8, deep: 4.4, flat: 8.96 }, M5: { tap: 4.2, clear: 5.5, head: 10, deep: 5.4, flat: 11.2 },
  M6: { tap: 5, clear: 6.6, head: 11, deep: 6.4, flat: 13.44 }, M8: { tap: 6.8, clear: 9, head: 15, deep: 8.6, flat: 17.92 }, M10: { tap: 8.5, clear: 11, head: 18, deep: 10.6, flat: 22.4 },
  M12: { tap: 10.2, clear: 13.5, head: 20, deep: 12.6, flat: 26.88 }, M16: { tap: 14, clear: 17.5, head: 26, deep: 16.6, flat: 33.6 }, M20: { tap: 17.5, clear: 22, head: 33, deep: 20.6, flat: 40.32 },
}
