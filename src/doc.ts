// 문서(작업 목록)를 계산할 수 있는 상태로 정리하는 곳: 예전 형식 옮기기, 억제·부품 끝, 면 따라가기, 식 계산.
import type { Doc, ExtrudeFeature, FaceRef, Feature, HoleFeature, Link, PlaneName, SketchFeature } from './types.ts'
import { FRAMES, to3 } from './frames.ts'
import { isDim, look, upgrade, type Con, type Geo } from './sketch/geo.ts'
import { setValue, solve } from './sketch/solve.ts'

export function normalize(doc: Doc): Doc {
  return doc.map((f): Feature => {
    if (f.type === 'sketch' && !f.geo) { const { entities, ...r } = f as unknown as SketchFeature; return { ...r, dir: f.dir ?? 1, geo: name0(upgrade(entities ?? [])) } }
    if (f.type === 'hole' && !f.kind) { const { bore, ...r } = f as unknown as HoleFeature; return { ...r, kind: bore ? 'cbore' : 'simple', tip: false } }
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
  for (const f of doc) if (f.type !== 'sketch' && f.type !== 'plane' && needs(f).some((n) => gone.has(n))) gone.add(f.id)
  return gone
}
/** 실제로 계산할 작업만: 부품 끝 표식 위쪽이고 억제되지 않은 것 */
export function active(doc: Doc): Doc {
  const end = doc.findIndex((f) => f.type === 'end'), list = end < 0 ? doc : [...doc.slice(0, end), ...doc.slice(end).filter((f) => f.type === 'param' || f.type === 'material')]
  const gone = new Set<string>()
  return list.filter((f) => { const out = !!f.off || (f.type !== 'sketch' && f.type !== 'plane' && needs(f).some((n) => gone.has(n))); if (out) gone.add(f.id); return !out })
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
  const all = src.match(/\d*\.?\d+(?:e[-+]?\d+)?|[\p{L}_][\p{L}\p{N}_]*|[-+*/^(),°]/gu) ?? []
  if (all.join('') !== src.replace(/\s/g, '')) return null
  // 단위는 값 바로 뒤에 홀로 있을 때만 뗍니다. '각도'나 'width_mm' 같은 이름은 그대로 둡니다.
  const t = all.filter((k, i) => !(['mm', '도', '°'].includes(k) && i > 0 && /[\p{L}\p{N}_)]$/u.test(all[i - 1])))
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
export const usesName = (expr: string, n: string) => ((expr.match(/[\p{L}_][\p{L}\p{N}_]*/gu) ?? []) as string[]).includes(n)
export const nextDim = (doc: Doc) => { const have = names(doc); let i = 0; while (Object.hasOwn(have, `d${i}`)) i++; return `d${i}` }

/** 매개변수 → 식이 있는 치수 → 면 위치 순서로 다시 맞춥니다. 바뀐 것이 없으면 같은 객체를 돌려줍니다. */
export function resolve(input: Doc): { doc: Doc; bad: string[] } {
  let doc = normalize(input)
  let bad: string[] = []
  const have = names(doc), most = Math.min(200, Object.keys(have).length + 2)
  // 뒤에 있는 값을 앞에서 부를 수도 있어, 더 바뀌지 않을 때까지 되풀이합니다. 오류는 마지막 바퀴의 것만 남깁니다.
  for (let pass = 0; pass < most; pass++) {
    let changed = false
    bad = []
    doc = doc.map((f): Feature => {
      if (f.type === 'param') {
        const v = calc(f.expr, Object.fromEntries(Object.entries(have).filter(([k]) => k !== f.name)))
        if (v === null) { bad.push(f.id); return f }
        if (Math.abs(v - f.v) < 1e-9) return f
        have[f.name] = v; changed = true
        return { ...f, v }
      }
      if (f.type !== 'sketch') {
        let q = f as Record<string, any>
        for (const [k, src] of Object.entries(f.ex ?? {})) {
          const v = calc(src, have)
          if (v === null) bad.push(f.id); else if (Math.abs(v - q[k]) > 1e-9) { q = { ...q, [k]: v }; changed = true }
        }
        return q as Feature
      }
      let g = f.geo
      for (const c of f.geo.con) if (c.expr && !c.ref) {
        const v = calc(c.expr, Object.fromEntries(Object.entries(have).filter(([k]) => k !== c.name)))
        if (v === null || (c.type !== 'ang' && !(v > 0))) { bad.push(f.id); continue }
        if (Math.abs(v - c.v!) < 1e-9) continue
        const n = setValue(g, c.id, v)
        if (!n) { bad.push(f.id); continue }
        g = n; if (c.name) have[c.name] = v; changed = true
        for (const r of n.con) if (r.ref && r.name && r.v !== undefined) have[r.name] = r.v
      }
      return g === f.geo ? f : { ...f, geo: g }
    })
    if (!changed) break
  }
  const out: Doc = []
  const at = <T extends FaceRef>(r: T): T => { if (!r.link) return r; const w = where(out, r.link, r.plane); return w === null || Math.abs(w - r.offset) < 1e-9 ? r : { ...r, offset: w } }
  for (const f of doc) {
    if (f.type === 'sketch') { const q = follow(at(f), out); if (!q) bad.push(f.id); out.push(q ?? at(f)) }
    else if (f.type === 'hole') out.push(at(f))
    else if (f.type === 'shell') { const open = f.open.map(at); out.push(open.every((o, i) => o === f.open[i]) ? f : { ...f, open }) }
    else if (f.type === 'plane') { const from = at(f.from), offset = from.offset + f.d; out.push(from === f.from && offset === f.offset ? f : { ...f, from, offset }) }
    else if (f.type === 'extrude' && f.to) { const to = at(f.to); out.push(to === f.to ? f : { ...f, to }) }
    else out.push(f)
  }
  return { doc: out, bad: [...new Set(bad)] }
}

/** 앞 스케치에서 투영한 점과 원을 지금 위치로 옮기고 다시 풉니다. 풀 수 없으면 null */
function follow(f: SketchFeature, before: Doc): SketchFeature | null {
  let moved = false
  const from = (s?: [string, string]) => { const k = s && before.find((q): q is SketchFeature => q.type === 'sketch' && q.id === s[0]); return k && look(k.geo).has(s![1]) ? look(k.geo) : null }
  const pts = f.geo.pts.map((p) => { const L = from(p.src); if (!L) return p; const [x, y] = L.p(p.src![1]); if (Math.abs(x - p.x) + Math.abs(y - p.y) < 1e-6) return p; moved = true; return { ...p, x, y } })
  const cur = f.geo.cur.map((c) => { const L = from(c.src); if (!L || c.kind !== 'circle') return c; const r = L.r(L.c(c.src![1])); if (Math.abs(r - c.r) < 1e-6) return c; moved = true; return { ...c, r } })
  if (!moved) return f
  const geo = solve({ ...f.geo, pts, cur })
  return geo && { ...f, geo }
}

// ---------- 문서 고치기 ----------
/** 새 작업은 [부품 끝] 표식 바로 위에 들어갑니다 */
export function insert(doc: Doc, ...f: Feature[]): Doc { const i = doc.findIndex((q) => q.type === 'end'); return i < 0 ? [...doc, ...f] : [...doc.slice(0, i), ...f, ...doc.slice(i)] }
/** 치수에 이름이 없으면 d0, d1…을 붙입니다 */
export function nameDims(doc: Doc): Doc {
  let have = names(doc), i = 0
  return doc.map((f) => (f.type === 'sketch' && f.geo.con.some((c) => isDim(c) && !c.name) ? { ...f, geo: { ...f.geo, con: f.geo.con.map((c) => { if (!isDim(c) || c.name) return c; while (Object.hasOwn(have, `d${i}`)) i++; have = { ...have, [`d${i}`]: c.v ?? 0 }; return { ...c, name: `d${i}` } }) } } : f))
}
/** 치수 칸에 적은 글을 반영합니다. 숫자나 식(폭/2)을 받습니다. */
export function setDimText(doc: Doc, sketchId: string, conId: string, text: string): { doc: Doc } | { err: string } {
  const f = doc.find((q): q is SketchFeature => q.id === sketchId && q.type === 'sketch')!, k = f.geo.con.find((c) => c.id === conId)
  if (!k) return { err: '이 치수가 지워졌습니다.' }
  const others = Object.fromEntries(Object.entries(names(doc)).filter(([n]) => n !== k.name)), v = calc(text, others), plain = /^[-+\d.\s]+$/.test(text)
  if (v === null) return { err: '숫자나 식을 넣어 주세요. 예: 60, 폭/2' }
  if (!plain && loops(doc, k.name ?? '', text)) return { err: '이 치수를 다시 부르는 식이라 계산이 돌고 돕니다.' }
  if (k.type !== 'ang' && !(v > 0)) return { err: '치수는 0보다 커야 합니다.' }
  const g = Math.abs(v - (k.v ?? 0)) < 1e-9 ? f.geo : setValue(f.geo, conId, v)
  if (!g) return { err: '다른 구속 때문에 이 값으로는 그릴 수 없습니다.' }
  const con = g.con.map((c): Con => { if (c.id !== conId) return c; const { expr, ...r } = c; void expr; return plain ? r : { ...r, expr: text.trim() } })
  return { doc: doc.map((q) => (q === f ? { ...f, geo: { ...g, con } } : q)) }
}
const exprs = (doc: Doc): Record<string, string> => { const o: Record<string, string> = {}; for (const f of doc) { if (f.type === 'param') o[f.name] = f.expr; if (f.type === 'sketch') for (const c of f.geo.con) if (c.name && c.expr) o[c.name] = c.expr } return o }
/** name을 text로 정하면 자기 자신을 다시 부르게 되는지 */
export function loops(doc: Doc, name: string, text: string): boolean {
  const map = exprs(doc), seen = new Set<string>(), go = (t: string): boolean => (t.match(/[\p{L}_][\p{L}\p{N}_]*/gu) ?? []).some((n) => n === name || (!seen.has(n) && (seen.add(n), go(map[n] ?? ''))))
  return go(text)
}
/** 이름을 바꾸면 그 이름을 쓰는 식도 함께 바뀝니다 */
export function rename(doc: Doc, from: string, to: string): Doc {
  const fix = (t: string) => t.replace(/[\p{L}_][\p{L}\p{N}_]*/gu, (w) => (w === from ? to : w)), con = (c: Con): Con => ({ ...c, ...(c.name === from ? { name: to } : {}), ...(c.expr ? { expr: fix(c.expr) } : {}) })
  return doc.map((f): Feature => {
    const q = f.ex ? { ...f, ex: Object.fromEntries(Object.entries(f.ex).map(([k, t]) => [k, fix(t)])) } : f
    return q.type === 'param' ? { ...q, name: q.name === from ? to : q.name, expr: fix(q.expr) } : q.type === 'sketch' ? { ...q, geo: { ...q.geo, con: q.geo.con.map(con) } } : q
  })
}
/** 순서 바꾸기: 자기가 쓰는 작업보다 앞으로 갈 수 없습니다. 못 옮기면 null */
export function move(doc: Doc, id: string, by: -1 | 1): Doc | null {
  // 스케치는 그것을 쓴 작업에 붙어 다니므로, 트리에 보이는 줄 단위로 옮깁니다
  const rows: Feature[][] = [], owner = new Map<string, string>()
  for (const f of doc) for (const s of [(f as any).sketchId, (f as any).toId, (f as any).pathId]) if (s && !owner.has(s) && doc.some((q) => q.id === s && q.type === 'sketch')) owner.set(s, f.id)
  for (const f of doc) { if (f.type === 'sketch' && owner.has(f.id)) continue; rows.push([...doc.filter((q) => owner.get(q.id) === f.id), f]) }
  const i = rows.findIndex((r) => r.some((f) => f.id === id)); let j = i + by
  while (rows[j]?.every((f) => f.type === 'param' || f.type === 'material')) j += by // 트리에 안 보이는 줄은 건너뜁니다
  if (i < 0 || j < 0 || j >= rows.length) return null
  ;[rows[i], rows[j]] = [rows[j], rows[i]]
  const out = rows.flat(), seen = new Set<string>(), have = new Set(doc.map((f) => f.id))
  for (const f of out) { if (needs(f).some((n) => have.has(n) && !seen.has(n))) return null; seen.add(f.id) }
  return out
}
/** 이 평면과 나란한 앞 스케치에서 같은 자리의 점·원을 찾습니다 */
export function sourceOf(doc: Doc, plane: PlaneName, p: [number, number], r?: number): [string, string] | undefined {
  for (const f of doc) {
    if (f.type !== 'sketch' || f.plane !== plane) continue
    const L = look(f.geo), near = (q: readonly number[]) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-3
    if (r === undefined) { const q = f.geo.pts.find((k) => near([k.x, k.y]) && (f.geo as Geo).cur.some((c) => !c.aux && c.kind !== 'circle' && (c.a === k.id || c.b === k.id))) ?? f.geo.pts.find((k) => near([k.x, k.y])); if (q) return [f.id, q.id] }
    else { const c = f.geo.cur.find((k) => k.kind !== 'line' && near(L.p(k.c)) && Math.abs(L.r(k) - r) < 1e-3); if (c) return [f.id, c.id] }
  }
}

export const MATERIALS: Record<string, number> = { '강철': 7.85, '스테인리스강': 8, '알루미늄 6061': 2.7, '황동': 8.5, '구리': 8.96, 'ABS 플라스틱': 1.05, 'PLA (3D 프린터)': 1.24, '나무(소나무)': 0.5 }
/** 미터 보통 나사: 나사를 내기 전에 뚫는 구멍, 볼트가 지나가는 구멍, 볼트 머리 자리, 접시 머리 */
export const METRIC: Record<string, { tap: number; clear: number; head: number; deep: number; flat: number }> = {
  M3: { tap: 2.5, clear: 3.4, head: 6.5, deep: 3.4, flat: 6.72 }, M4: { tap: 3.3, clear: 4.5, head: 8, deep: 4.4, flat: 8.96 }, M5: { tap: 4.2, clear: 5.5, head: 10, deep: 5.4, flat: 11.2 },
  M6: { tap: 5, clear: 6.6, head: 11, deep: 6.4, flat: 13.44 }, M8: { tap: 6.8, clear: 9, head: 15, deep: 8.6, flat: 17.92 }, M10: { tap: 8.5, clear: 11, head: 18, deep: 10.6, flat: 22.4 },
  M12: { tap: 10.2, clear: 13.5, head: 20, deep: 12.6, flat: 26.88 }, M16: { tap: 14, clear: 17.5, head: 26, deep: 16.6, flat: 33.6 }, M20: { tap: 17.5, clear: 22, head: 33, deep: 20.6, flat: 40.32 },
}
