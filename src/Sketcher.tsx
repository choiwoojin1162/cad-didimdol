import { useEffect, useMemo, useRef, useState } from 'react'
import type { Doc, MeshData, Pt, SketchFeature } from './types.ts'
import { BASE, isDim, look, ptsOf, type Con, type Curve, type Geo, type GeoType } from './sketch/geo.ts'
import { curveLoose, diagnose, drag as pull, measure } from './sketch/solve.ts'
import { closest, flat, regions, stroke } from './sketch/regions.ts'
import { addDim, atOrigin, CLICKS, CON, conFor, dimFor, extend, gaps, join, mirror, offset, outward, Pen, piece, round, segment, shape, tangentCentre, trim, type Hit, type Shape } from './sketch/edit.ts'
import { anchor, backdrop, dimView, glyphs as marks, poly, show, type BodyEdge } from './sketch/draw.ts'
import { Icon } from './icons.tsx'

export type Tool = 'select' | 'line' | 'arcT' | Shape | 'trim' | 'extend' | 'round' | 'offset' | 'mirror2' | 'project' | 'dim' | `k:${GeoType}`
export type GeoNote = { key?: string; act?: string; detail?: unknown }
type Draft = { hits: Hit[]; prev?: string; first?: string; arc?: boolean; ids: string[]; typed: number[]; turn: number } | null
type Props = {
  sketch: SketchFeature; mesh: MeshData | null; before: Doc; tool: Tool; snap: number; sides: number; newName: () => string
  sel: string[]; onSel: (ids: string[]) => void; /** 얽혀서 문제가 된 구속 */ warn: string[]; allMarks: boolean; arrows: boolean
  onGeo: (g: Geo, o?: GeoNote) => void; onDim: (id: string, text: string) => string | null; say: (t: string, warn?: string[]) => void
  /** 위에 다른 화면이 덮여 있으면 글쇠를 받지 않습니다 */ blocked?: boolean; onIdleEsc: () => void; onMenu: (x: number, y: number) => void
}
export const TIPS: Partial<Record<string, string>> = {
  select: '끌어서 움직이기 · 빈 곳을 끌어 상자로 고르기 · 치수 숫자를 누르면 고치기 · 오른쪽 버튼으로 메뉴', line: '클릭으로 잇고 시작점에서 닫기 · 60 Enter로 길이, 60 Tab 30 Enter로 길이와 각도 · A 누르면 매끄러운 호 · Esc로 끝내기', arcT: '선이나 호의 끝점을 누르고, 호가 끝날 곳을 클릭하세요',
  rect: '두 모서리를 클릭 · 60,40 Enter로 크기 지정', rectC: '한가운데를 찍고 모서리를 클릭 · 60,40 Enter로 크기 지정', circle: '중심을 찍고 바깥을 클릭 · 16 Enter로 지름 지정', poly: '중심을 찍고 변까지 클릭 · 24 Enter로 맞변 거리 지정', slot: '양 끝 중심 두 곳을 찍고 폭을 클릭 · 숫자 Enter로 거리와 폭 지정',
  arc3: '시작점, 끝점, 지나는 점을 차례로 클릭 · 숫자 Enter로 반지름', arcC: '중심, 시작점, 끝점을 차례로 클릭', trim: '지울 토막을 클릭하세요. 만나는 선까지만 잘립니다', extend: '늘릴 선의 끝 쪽을 클릭하세요', round: '두 선이 만나는 꼭짓점을 클릭하세요', offset: '선을 고르고 띄울 쪽을 클릭 · 5 Enter로 거리 지정',
  mirror2: '복사할 선을 클릭한 다음, 기준이 될 보조선이나 빨강·파랑 축을 클릭하세요', project: '회색으로 비친 몸체 모서리를 클릭하면 스케치 선이 됩니다', dim: '선, 원, 또는 두 도형을 고르고 숫자를 놓을 자리를 클릭하세요',
}
const R = 9, r2 = (n: number) => Math.round(n * 100) / 100, dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])
const isShape = (t: string): t is Shape => t in CLICKS
export const conName = (k: Con) => (isDim(k) ? `치수 ${k.name ?? ''} ${show(k.v ?? 0)}` : CON[k.type as GeoType].name)

/** 구속을 걸어 보고, 안 되면 까닭을 말로 돌려줍니다 */
export function applyCon(g: Geo, type: GeoType, sel: string[]): { g: Geo } | { why: string; warn: string[] } | null {
  const list = conFor(g, type, sel)
  if (!list) return null
  let out = g, fail: { why: string; warn: string[] } | null = null
  for (const k of list) {
    const r = join(out, k)
    if (r.ok) { out = r.g; continue }
    const who = r.with.map((id) => g.con.find((c) => c.id === id)).filter((c): c is Con => !!c).slice(0, 4).map(conName).join(', ')
    fail = { why: r.why === 'redundant' ? `[${CON[type].name}]은 이미 다른 구속으로 정해져 있어 더 걸 필요가 없습니다.${who ? ` 겹치는 것: ${who}` : ''}` : `[${CON[type].name}]을 걸 수 없습니다. 이미 있는 구속과 서로 어긋납니다.${who ? ` 부딪히는 것: ${who}` : ''}`, warn: r.with }
  }
  return out !== g ? { g: out } : fail
}

export function Sketcher(P: Props) {
  const { sketch, mesh, before, tool, snap, sel, onSel, onGeo, say } = P, g = sketch.geo
  const svg = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ w: 800, h: 600 })
  const [view, setView] = useState({ x: 20, y: 15, k: 6 }) // 화면 중심(mm)과 mm당 픽셀
  const [cur, setCur] = useState<Hit>({ p: [0, 0] })
  const [mouse, setMouse] = useState<Pt>([0, 0])
  const [draft, setDraft] = useState<Draft>(null)
  const [typed, setTyped] = useState('')
  const [picks, setPicks] = useState<string[]>([])
  const [over, setOver] = useState<string | null>(null)
  const [box, setBox] = useState<[Pt, Pt] | null>(null)
  const [edit, setEdit] = useState<{ id: string; text: string; err?: string } | null>(null)
  const drag = useRef<any>(null), lastR = useRef(5)
  const L = useMemo(() => look(g), [g]), px = 1 / view.k

  useEffect(() => {
    const ro = new ResizeObserver(() => { const b = svg.current!.getBoundingClientRect(); if (b.width) setSize({ w: b.width, h: b.height }) })
    ro.observe(svg.current!)
    return () => ro.disconnect()
  }, [])
  const drop = () => { drag.current = null; setBox(null) }
  useEffect(() => { setDraft(null); setTyped(''); setPicks([]); setEdit(null); drop() }, [tool, sketch.id])
  const back = useMemo(() => backdrop(mesh, sketch.plane, before), [mesh, sketch.plane, sketch.id])
  const zoomFit = () => {
    const all = [...(back.box ? [[back.box[0], back.box[1]], [back.box[2], back.box[3]]] : []), ...g.cur.flatMap((c) => stroke(g, c.id))]
    if (!all.length) return
    const x = all.map((p) => p[0]), y = all.map((p) => p[1]), [a, b, c, d] = [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)], r = svg.current!.getBoundingClientRect()
    setView({ x: (a + b) / 2, y: (c + d) / 2, k: Math.min((r.width * 0.62) / Math.max(b - a, 20), (r.height * 0.62) / Math.max(d - c, 20), 12) })
  }
  useEffect(zoomFit, [sketch.id]) // 스케치를 열 때만 맞춥니다

  const state = useMemo(() => diagnose(g), [g])
  const open = useMemo(() => gaps(g), [g])
  // 치수를 바꿔 도형이 화면 밖으로 커지면 다시 맞춥니다. 일부러 확대해 둔 화면은 그대로 둡니다.
  const inside = useRef(true), seen = useRef(g)
  useEffect(() => {
    const w = size.w / view.k / 2, h = size.h / view.k / 2, fits = g.pts.every((p) => Math.abs(p.x - view.x) <= w && Math.abs(p.y - view.y) <= h)
    const grew = seen.current !== g; seen.current = g
    const jump = grew && !fits && inside.current && !draft && !drag.current
    inside.current = fits
    if (jump) zoomFit()
  }, [g, view, size])
  // 치수 칸이 열리면 커서를 넣습니다 (화면을 누른 동작이 끝난 다음이라야 커서가 남습니다)
  useEffect(() => { if (!edit) return; const t = setTimeout(() => svg.current?.parentElement?.querySelector<HTMLInputElement>('.dimedit input')?.focus()); return () => clearTimeout(t) }, [edit?.id])
  const found = useMemo(() => { try { return regions(g) } catch { return null } }, [g])
  const raw = (e: { clientX: number; clientY: number }): Pt => { const b = svg.current!.getBoundingClientRect(); return [view.x + (e.clientX - b.left - b.width / 2) / view.k, view.y - (e.clientY - b.top - b.height / 2) / view.k] }
  const grid = (p: Pt): Pt => (snap ? [r2(Math.round(p[0] / snap) * snap), r2(Math.round(p[1] / snap) * snap)] : [r2(p[0]), r2(p[1])])

  /** 커서를 가까운 점, 중간점, 선, 눈금 순서로 붙이고, 그때 걸릴 구속을 함께 돌려줍니다 */
  const aim = (p: Pt, skip: string[] = []): Hit => {
    const pts = [{ id: 'O', x: 0, y: 0 }, ...g.pts].filter((q) => !skip.includes(q.id)).map((q) => ({ q, d: dist([q.x, q.y], p) * view.k })).filter((q) => q.d < R).sort((a, b) => a.d - b.d)
    if (pts[0]) return { p: [pts[0].q.x, pts[0].q.y], id: pts[0].q.id }
    const body = back.pts.find((q) => dist(q.p, p) * view.k < R)
    if (body) return { p: body.p, body: { src: body.src } }
    if (back.mid) { const m: Pt = [(back.mid[0].p[0] + back.mid[1].p[0]) / 2, (back.mid[0].p[1] + back.mid[1].p[1]) / 2]; if (dist(m, p) * view.k < R) return { p: m, body: { mid: back.mid } } }
    for (const c of g.cur) if (c.kind === 'line' && !c.aux && !skip.includes(c.a) && !skip.includes(c.b)) { const m: Pt = [(L.p(c.a)[0] + L.p(c.b)[0]) / 2, (L.p(c.a)[1] + L.p(c.b)[1]) / 2]; if (dist(m, p) * view.k < 7) return { p: m, cons: [['mid', c.id]] } }
    const q = grid(p), on = (id: string) => closest(g, id, p, id === 'X' || id === 'Y')
    const line = [...g.cur.map((c) => c.id), 'X', 'Y'].filter((id) => !ptsOf(L.c(id)).some((r) => skip.includes(r))).map((id) => ({ id, ...on(id) })).filter((c) => c.d * view.k < 7).sort((a, b) => a.d - b.d)[0]
    if (!line) return { p: q }
    const s = closest(g, line.id, q, line.id === 'X' || line.id === 'Y'), at = snap && dist(s.p, p) < snap && s.t > 1e-9 && s.t < 1 - 1e-9 ? s.p : line.p // 선 위에서도 눈금에 가까운 자리를 씁니다
    return { p: [r2(at[0]) === at[0] ? at[0] : at[0], at[1]], cons: [['on', line.id]] }
  }
  /** 고르기: 점이 먼저, 그다음 선 */
  const find = (p: Pt, axes = true): string | null => {
    const pt = [...(axes ? [{ id: 'O', x: 0, y: 0 }] : []), ...g.pts].map((q) => ({ id: q.id, d: dist([q.x, q.y], p) * view.k })).filter((q) => q.d < 8).sort((a, b) => a.d - b.d)[0]
    if (pt) return pt.id
    const near = (ids: string[], free = false) => ids.map((id) => ({ id, d: closest(g, id, p, free).d * view.k })).filter((q) => q.d < 7).sort((a, b) => a.d - b.d)[0]?.id
    return near(g.cur.map((c) => c.id)) ?? (axes ? near(['X', 'Y'], true) : undefined) ?? null
  }
  const edgeAt = (p: Pt): BodyEdge | undefined => back.edges.map((e) => ({ e, d: e.near(p) * view.k })).filter((q) => q.d < 8).sort((a, b) => a.d - b.d)[0]?.e
  const last = draft?.hits.at(-1)
  /** 이어 그릴 때 가로세로에 가까우면 반듯하게 맞춥니다 */
  const level = (h: Hit): Hit => {
    if (tool !== 'line' || !last || h.id || h.body || h.cons || draft?.arc) return h
    const d: Pt = [h.p[0] - last.p[0], h.p[1] - last.p[1]]
    return Math.abs(d[1]) * view.k < 5 ? { p: [h.p[0], last.p[1]] } : Math.abs(d[0]) * view.k < 5 ? { p: [last.p[0], h.p[1]] } : h
  }

  const finish = (hits: Hit[], values: number[] = []) => {
    const r = isShape(tool) && shape(g, tool, hits, { typed: values, sides: P.sides, turn: draft?.turn || undefined })
    if (!r) return say(tool === 'arc3' ? '세 점이 한 직선 위에 있으면 호를 만들 수 없습니다.' : '크기가 0인 도형은 만들 수 없습니다. 조금 떨어진 곳을 클릭하세요.')
    onGeo(r.g, { act: 'entity.add', detail: { kind: tool } }); onSel(r.made); setDraft(null); setTyped('')
  }
  const click = (h: Hit, values: number[] = []) => {
    if (isShape(tool)) {
      const hits = [...(draft?.hits ?? []), h]
      if (last && dist(last.p, h.p) < 1e-6) return
      if (hits.length >= CLICKS[tool]) return finish(hits, [...values, ...(draft?.typed ?? [])])
      setDraft({ hits, ids: [], typed: values, turn: 0 }); setTyped(''); return
    }
    // 선과 접선 호
    if (!draft) {
      const prev = h.id && [...g.cur].reverse().find((c) => !c.aux && c.kind !== 'circle' && (c.a === h.id || c.b === h.id))
      if (tool === 'arcT' && !prev) return say('접선 호는 이미 그린 선이나 호의 끝점에서 시작합니다.')
      return setDraft({ hits: [h], prev: prev ? prev.id : undefined, arc: tool === 'arcT', first: h.id, ids: [], typed: [], turn: 0 })
    }
    const r = segment(g, last!, h, { prev: draft.prev, arc: draft.arc, typed: values })
    if (!r) return
    const joined = h.id === 'O' ? !!atOrigin(g) : h.id ? g.cur.some((c) => !c.aux && c.kind !== 'circle' && (c.a === h.id || c.b === h.id)) || h.id === draft.first : false
    onGeo(r.g, { act: 'entity.add', detail: { kind: draft.arc ? 'arcT' : 'line' } }); onSel([r.id]); setTyped('')
    if (joined) return setDraft(null) // 시작점이나 다른 선의 끝에 닿으면 끝납니다
    setDraft({ ...draft, hits: [...draft.hits.slice(0, -1), { ...last!, id: r.a }, { p: look(r.g).p(r.b), id: r.b }], first: draft.first ?? r.a, prev: r.id, ids: [...draft.ids, r.id], arc: tool === 'arcT' })
  }

  // 숫자를 치면 치수로 받습니다. 듣는 함수는 한 번만 붙입니다(그릴 때마다 다시 붙이면 다른 Esc 처리와 겹칠 때 키를 놓칩니다).
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {})
  onKey.current = (e) => {
    if ((e.target as HTMLElement).matches('input,select,textarea') || e.ctrlKey || e.metaKey || P.blocked || (e.key === 'Escape' && e.defaultPrevented)) return
    const live = draft || (tool === 'offset' && picks.length)
    if (e.key === 'Home' || e.key === 'F6') { e.preventDefault(); return zoomFit() }
    if (e.key === 'Escape') { if (typed) { e.preventDefault(); setTyped('') } else if (live || picks.length) { e.preventDefault(); setDraft(null); setPicks([]) } else P.onIdleEsc(); return }
    if (!live) return
    if (/^[0-9.,-]$/.test(e.key) || (e.key === 'Tab' && typed)) { e.preventDefault(); setTyped((t) => t + (e.key === 'Tab' ? ',' : e.key)); return }
    if (draft && tool === 'line' && draft.prev && e.code === 'KeyA') { e.preventDefault(); return setDraft({ ...draft, arc: !draft.arc }) }
    if (e.key === 'Backspace') {
      e.preventDefault()
      if (typed) return setTyped((t) => t.slice(0, -1))
      if (!draft) return setPicks([])
      if (!draft.ids.length) return setDraft(draft.hits.length > 1 ? { ...draft, hits: draft.hits.slice(0, -1) } : null)
      const id = draft.ids.at(-1)!, n = new Pen(g), c = L.c(id); void n
      const g1 = { ...g, cur: g.cur.filter((q) => q.id !== id) }, used = new Set(g1.cur.flatMap(ptsOf)), keep = draft.hits.at(-2)!.id, pts = g.pts.filter((q) => used.has(q.id) || q.id === keep || !ptsOf(c).includes(q.id))
      const alive = new Set([...pts.map((q) => q.id), ...g1.cur.map((q) => q.id), 'O', 'X', 'Y'])
      onGeo({ ...g1, pts, con: g.con.filter((k) => k.refs.every((r) => alive.has(r))) }, { act: 'entity.back' })
      return setDraft({ ...draft, hits: draft.hits.slice(0, -1), ids: draft.ids.slice(0, -1), prev: draft.ids.at(-2) })
    }
    if (e.key !== 'Enter') return
    e.preventDefault()
    if (!typed) return setDraft(null)
    const v = typed.split(',').filter(Boolean).map(Number)
    if (!v.length || !v.every(Number.isFinite) || !(v[0] > 0)) return say('0보다 큰 숫자를 넣어 주세요.')
    if (tool === 'offset') return doOffset(v[0])
    const a = last!.p, d: Pt = [cur.p[0] - a[0], cur.p[1] - a[1]], sx = d[0] < 0 ? -1 : 1, sy = d[1] < 0 ? -1 : 1, l = Math.hypot(...d) || 1, u: Pt = [d[0] / l, d[1] / l], n = draft!.hits.length
    if (tool === 'rect' || tool === 'rectC') { const k = tool === 'rect' ? 1 : 0.5; return finish([draft!.hits[0], { p: [a[0] + v[0] * k * sx, v[1] > 0 ? a[1] + v[1] * k * sy : cur.p[1]] }], v) }
    if (tool === 'circle' || tool === 'poly') return finish([draft!.hits[0], { p: [a[0] + v[0] / 2, a[1]] }], v)
    if (tool === 'slot' && n === 1) return click({ p: Math.abs(d[1]) > Math.abs(d[0]) ? [a[0], a[1] + v[0] * sy] : [a[0] + v[0] * sx, a[1]] }, v)
    if (tool === 'slot') { const [p, q] = draft!.hits.map((h) => h.p), w = dist(p, q), k: Pt = [-(q[1] - p[1]) / w, (q[0] - p[0]) / w]; return finish([...draft!.hits, { p: [p[0] + (k[0] * v[0]) / 2, p[1] + (k[1] * v[0]) / 2] }], [v[0], ...draft!.typed]) }
    if (tool === 'arc3' && n === 2) {
      const [p, q] = draft!.hits.map((h) => h.p), w = dist(p, q), side = Math.sign((q[0] - p[0]) * (cur.p[1] - p[1]) - (q[1] - p[1]) * (cur.p[0] - p[0])) || 1
      if (v[0] < w / 2) return say(`두 점 사이가 ${show(w)}이라 반지름은 ${show(w / 2)} 이상이어야 합니다.`)
      const sag = v[0] - Math.sqrt(v[0] ** 2 - (w / 2) ** 2); return finish([...draft!.hits, { p: [(p[0] + q[0]) / 2 - ((q[1] - p[1]) / w) * sag * side, (p[1] + q[1]) / 2 + ((q[0] - p[0]) / w) * sag * side] }], [v[0]])
    }
    if (tool === 'arcC' && n === 1) return click({ p: [a[0] + u[0] * v[0], a[1] + u[1] * v[0]] }, v)
    if (tool === 'arcC') { const [c, s] = draft!.hits.map((h) => h.p), w = (((draft!.turn < 0 ? -1 : 1) * v[0]) * Math.PI) / 180, x = s[0] - c[0], y = s[1] - c[1]; return finish([...draft!.hits, { p: [c[0] + x * Math.cos(w) - y * Math.sin(w), c[1] + x * Math.sin(w) + y * Math.cos(w)] }], draft!.typed) }
    if (tool === 'line' || tool === 'arcT') {
      if (draft!.arc) return say('호는 끝날 곳을 클릭해 그린 뒤 치수를 넣으세요.')
      const w = v[1] !== undefined ? (v[1] * Math.PI) / 180 : null, k: Pt = w !== null ? [Math.cos(w), Math.sin(w)] : Math.abs(d[1]) < 1e-9 || Math.abs(d[0]) < 1e-9 ? u : Math.abs(d[1]) < Math.abs(d[0]) * 0.18 ? [sx, 0] : Math.abs(d[0]) < Math.abs(d[1]) * 0.18 ? [0, sy] : u
      return click({ p: [r2(a[0] + k[0] * v[0]) === a[0] + k[0] * v[0] ? r2(a[0] + k[0] * v[0]) : a[0] + k[0] * v[0], a[1] + k[1] * v[0]] }, v)
    }
  }
  useEffect(() => { const f = (e: KeyboardEvent) => onKey.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])

  const doOffset = (d: number) => {
    const out = offset(g, picks[0], mouse, d, P.newName())
    if (!out) return say('이 거리로는 띄울 수 없습니다. 모양이 뒤집히거나 사라집니다. 거리를 줄여 보세요.')
    const k = out.con.find((c) => !g.con.includes(c) && isDim(c) && !c.hide)
    onGeo(out, { act: 'sketch.offset' }); onSel(out.cur.filter((c) => !g.cur.includes(c)).map((c) => c.id)); setPicks([]); setTyped(''); if (k) openEdit(k)
  }
  const openEdit = (k: Con) => setEdit(k.ref ? null : { id: k.id, text: k.expr ?? show(k.v ?? 0) })
  const saveEdit = () => {
    if (!edit) return
    const err = P.onDim(edit.id, edit.text)
    setEdit(err ? { ...edit, err } : null)
  }
  const act = (p: Pt, extra: boolean) => { // 그리기가 아닌 도구의 클릭
    const id = find(p), own = id && g.cur.some((c) => c.id === id) ? id : null
    if (tool === 'trim') { const c = own && L.c(own); if (!c || c.proj) return say('지울 선을 클릭하세요.'); return onGeo(trim(g, own, p), { act: 'sketch.trim' }) }
    if (tool === 'extend') { if (!own) return say('늘릴 선을 클릭하세요.'); const r = extend(g, own, p); return r ? onGeo(r, { act: 'sketch.extend' }) : say(L.c(own).kind === 'line' ? '그 방향에는 만나는 선이 없습니다.' : '직선만 늘릴 수 있습니다.') }
    if (tool === 'round') {
      const l = id ? g.cur.filter((c) => c.kind === 'line' && !c.proj && (c.a === id || c.b === id)) : []
      if (l.length !== 2) return say('직선 두 개가 만나는 꼭짓점을 클릭하세요.')
      const max = Math.min(...l.map((c) => dist(L.p((c as any).a), L.p((c as any).b)))), r = round(g, id!, Math.min(lastR.current, r2(max * 0.4)))
      if (!r) return say('이 꼭짓점은 둥글게 만들 수 없습니다.')
      const k = r.con.find((c) => !g.con.includes(c) && c.type === 'rad'); onGeo(r, { act: 'sketch.fillet' }); if (k) openEdit(k); return
    }
    if (tool === 'offset') { if (!picks.length) { if (!own || L.c(own).proj) return say('띄울 선이나 원을 클릭하세요.'); return setPicks([own]) } return doOffset(Math.max(snap || 0.1, grid([closest(g, picks[0], p).d, 0])[0])) }
    if (tool === 'mirror2') {
      const c = id && !L.isPt(id) ? L.c(id) : null
      if (!c) return say('선을 클릭하세요.')
      const src = sel.filter((s) => g.cur.some((q) => q.id === s && q.id !== c.id))
      if (c.kind !== 'line' || !c.aux || !src.length) return onSel(sel.includes(c.id) ? sel.filter((s) => s !== c.id) : [...sel.filter((s) => g.cur.some((q) => q.id === s)), c.id])
      const r = mirror(g, src, c.id)
      if (!r) return say('이 기준선으로는 복사할 것이 없습니다.')
      onGeo(r.g, { act: 'sketch.mirror' }); onSel(r.made); return
    }
    if (tool === 'project') {
      const e = edgeAt(p)?.make
      if (!e) return say(mesh ? '회색으로 비친 몸체 모서리를 클릭하세요.' : '비출 몸체가 아직 없습니다.')
      const n = new Pen(g), more = { proj: true }
      if ('line' in e) { const [a, b] = e.line.map((q) => n.body(q)); if (g.cur.some((c) => c.kind === 'line' && ptsOf(c).includes(a) && ptsOf(c).includes(b))) return say('이미 투영한 모서리입니다.'); onSel([n.line(a, b, more)]) }
      else if ('circle' in e) { const c = n.body(e.circle); if (g.cur.some((q) => q.kind === 'circle' && q.proj && q.c === c && Math.abs(q.r - e.r) < 1e-6)) return say('이미 투영한 모서리입니다.'); onSel([n.circle(c, e.r, { ...more, ...(e.src ? { src: e.src } : {}) })]) }
      else { const [c, a, b] = e.arc.map((q) => n.body(q)); onSel([n.arc(c, a, b, more)]) }
      return onGeo(n.g, { act: 'sketch.project' })
    }
    if (tool === 'dim') {
      const con = dimFor(g, picks, p)
      if (con && (!id || picks.includes(id) || picks.length > 1)) {
        const made = addDim(g, { ...con, at: [p[0] - anchor(con, L)[0], p[1] - anchor(con, L)[1]] }), k = made.con.at(-1)!
        onGeo(made, { act: 'sketch.dim', detail: k.type }); setPicks([]); onSel([k.id])
        return k.ref ? say('이미 다른 치수로 정해진 값이라, 재기만 하는 참조 치수로 넣었습니다. 괄호가 붙은 숫자는 고칠 수 없습니다.') : openEdit(k)
      }
      return id ? setPicks(picks.length > 1 ? [id] : [...picks, id]) : undefined
    }
    if (tool.startsWith('k:')) {
      if (!id) return
      const list = picks.includes(id) ? picks.filter((q) => q !== id) : [...picks, id], r = applyCon(g, tool.slice(2) as GeoType, list)
      if (!r) return setPicks(list)
      setPicks([])
      if ('why' in r) return say(r.why, r.warn)
      onGeo(r.g, { act: 'sketch.con', detail: tool }); onSel(list); return
    }
    void extra
  }

  const down = (e: React.PointerEvent) => {
    if (edit) saveEdit()
    svg.current!.setPointerCapture(e.pointerId)
    if (e.button !== 0) { e.preventDefault(); drag.current = { pan: [e.clientX, e.clientY], view, menu: e.button === 2 }; return }
    const p = raw(e), extra = e.shiftKey || e.ctrlKey, con = (e.target as Element).closest('[data-con]')?.getAttribute('data-con')
    // 치수선이 도형과 겹치면 도형이 먼저입니다. 숫자를 직접 누른 때만 치수가 먼저입니다.
    if (con && (tool === 'select' || tool === 'dim') && !draft && !picks.length && ((e.target as Element).tagName === 'text' || !find(p))) { const k = g.con.find((c) => c.id === con)!; onSel([con]); drag.current = { label: k, from: p, at: isDim(k) ? k.at ?? null : null, client: [e.clientX, e.clientY] }; return }
    if (tool === 'select') {
      const id = find(p)
      if (!id) { if (!extra) onSel([]); drag.current = { box: p, extra }; return }
      const list = extra ? (sel.includes(id) ? sel.filter((s) => s !== id) : [...sel, id]) : sel.includes(id) ? sel : [id]
      onSel(list); drag.current = { id, list, g, from: p, client: [e.clientX, e.clientY], key: `move${Date.now()}`, single: !extra }
      return
    }
    if (tool === 'line' || tool === 'arcT' || isShape(tool)) { const h = level(aim(p, last?.id && draft!.hits.length ? [last.id] : [])); setCur(h); drag.current = { fresh: !draft, client: [e.clientX, e.clientY] }; click(h); return }
    act(p, extra)
  }
  const move = (e: React.PointerEvent) => {
    if (drag.current && !e.buttons) drop() // 창 밖에서 버튼을 놓았으면 끌기도 끝입니다
    const d = drag.current, p = raw(e), far = d?.client ? Math.hypot(e.clientX - d.client[0], e.clientY - d.client[1]) > 4 : false
    if (d?.pan) { if (Math.hypot(e.clientX - d.pan[0], e.clientY - d.pan[1]) > 4) d.menu = false; return setView({ ...d.view, x: d.view.x - (e.clientX - d.pan[0]) / view.k, y: d.view.y + (e.clientY - d.pan[1]) / view.k }) }
    if (d?.label) { // 치수 글자 옮기기
      if (!far && !d.moved || !isDim(d.label)) return
      d.moved = true; const A = anchor(d.label, L)
      return onGeo({ ...g, con: g.con.map((c) => (c.id === d.label.id ? { ...c, at: [p[0] - A[0], p[1] - A[1]] as Pt } : c)) }, { key: `lab${d.label.id}` })
    }
    if (d?.box) return setBox([d.box, p])
    if (d?.id) { if (far || d.moved) pullTo(d, p); return }
    const h = level(aim(p, last?.id ? [last.id] : []))
    if (draft && tool === 'arcC' && draft.hits.length === 2) { const c = draft.hits[0].p, t = (q: Pt) => Math.atan2(q[1] - c[1], q[0] - c[0]); let w = t(p) - t(d2.current ?? draft.hits[1].p); if (w > Math.PI) w -= 2 * Math.PI; if (w < -Math.PI) w += 2 * Math.PI; d2.current = p; draft.turn += w } else d2.current = null
    setCur(h); setMouse(p); setOver(tool === 'select' || tool === 'dim' || tool.startsWith('k:') || ['trim', 'extend', 'round', 'offset', 'mirror2'].includes(tool) ? find(p) : null)
  }
  const d2 = useRef<Pt | null>(null)
  const pullTo = (d: any, p: Pt) => {
    const G: Geo = d.g, l = look(G), ids = (d.list.includes(d.id) ? d.list : [d.id]).filter((i: string) => l.has(i)) as string[], single = ids.length === 1 && !l.isPt(ids[0]) ? l.c(ids[0]) : null
    let out: Geo
    if (single?.kind === 'circle') { const c = l.p(single.c), st = snap || 0.01; out = pull(G, {}, { id: single.id, r: Math.max(st / 2, Math.round((2 * dist(c, p)) / st) * st / 2) }) }
    else {
      const pts = [...new Set(ids.flatMap((i) => (l.isPt(i) ? [i] : ptsOf(l.c(i)))))].filter((i) => i !== 'O'), lead = l.isPt(d.id) ? l.p(d.id) : d.from, to = pts.length === 1 ? aim(p, pts).p : grid(p), by: Pt = pts.length === 1 ? [to[0] - lead[0], to[1] - lead[1]] : [grid([p[0] - lead[0], 0])[0], grid([0, p[1] - lead[1]])[1]]
      if (!d.moved && !by[0] && !by[1]) return
      out = pull(G, Object.fromEntries(pts.map((i) => [i, [l.p(i)[0] + by[0], l.p(i)[1] + by[1]] as Pt])))
    }
    const changed = out.pts.some((q, i) => dist([q.x, q.y], [G.pts[i].x, G.pts[i].y]) > 1e-6) || out.cur.some((c, i) => c.kind === 'circle' && Math.abs(c.r - (G.cur[i] as any).r) > 1e-6)
    if (changed || d.moved) { d.moved = true; onGeo(out, { key: d.key }) } else if (!d.told) { d.told = true; say('치수와 구속으로 모두 정해져 있어 움직이지 않습니다. 치수를 고치거나, 왼쪽 특성 창에서 [풀기]를 누르세요.') }
  }
  const up = (e: React.PointerEvent) => {
    const d = drag.current, p = raw(e)
    drag.current = null
    if (d?.menu) return P.onMenu(e.clientX, e.clientY)
    if (d?.label && !d.moved && isDim(d.label)) return openEdit(d.label)
    if (d?.box) { // 왼쪽에서 오른쪽으로 끌면 완전히 들어온 것만, 반대로 끌면 닿은 것도 고릅니다
      setBox(null)
      if (dist(d.box, p) * view.k < 5) return
      const [x0, x1] = [Math.min(d.box[0], p[0]), Math.max(d.box[0], p[0])], [y0, y1] = [Math.min(d.box[1], p[1]), Math.max(d.box[1], p[1])], inside = (q: Pt) => q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1
      const hit = g.cur.filter((c) => { const s = stroke(g, c.id), fine = c.kind === 'line' ? Array.from({ length: 33 }, (_, i): Pt => [s[0][0] + ((s[1][0] - s[0][0]) * i) / 32, s[0][1] + ((s[1][1] - s[0][1]) * i) / 32]) : s; return p[0] > d.box[0] ? fine.every(inside) : fine.some(inside) }).map((c) => c.id)
      return onSel(d.extra ? [...new Set([...sel, ...hit])] : hit)
    }
    if (d?.id && !d.moved && d.single && d.list.length > 1) return onSel([d.id])
    if (d?.id && d.moved && L.isPt(d.id) && d.list.length === 1) { // 끝점을 다른 점 위에 놓으면 붙입니다
      const h = aim(p, [d.id]), at = L.p(d.id), r = h.id && dist(h.p, at) < 1e-3 ? join(g, { id: 'snap', type: 'co', refs: h.id === 'O' ? [d.id, 'O'] : [h.id, d.id] }) : null
      if (r?.ok) { onGeo(r.g, { act: 'sketch.join' }); onSel([]) }
      return
    }
    // 클릭-클릭 대신 끌어서 그려도 됩니다
    if (d?.fresh && draft && draft.hits.length === 1 && CLICKS[tool as Shape] === 2 && Math.hypot(e.clientX - d.client[0], e.clientY - d.client[1]) > 12) finish([draft.hits[0], aim(p)])
  }
  useEffect(() => {
    const el = svg.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const p = raw(e)
      setView((v) => { const k = Math.min(200, Math.max(0.5, v.k * Math.exp(-e.deltaY * 0.0012))); return { k, x: p[0] - ((p[0] - v.x) * v.k) / k, y: p[1] - ((p[1] - v.y) * v.k) / k } })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  })

  // ---------- 그리기 ----------
  const W = size.w / view.k, H = size.h / view.k, x0 = view.x - W / 2, y0 = view.y - H / 2, step = [0.5, 1, 5, 10, 50, 100].find((s) => s * view.k > 13) ?? 500
  const lines = useMemo(() => {
    let minor = '', major = ''
    for (let i = Math.floor(x0 / step); i * step < x0 + W; i++) { const s = `M${i * step} ${-y0}V${-(y0 + H)}`; if (i % 5) minor += s; else major += s }
    for (let i = Math.floor(y0 / step); i * step < y0 + H; i++) { const s = `M${x0} ${-i * step}H${x0 + W}`; if (i % 5) minor += s; else major += s }
    return { minor, major }
  }, [x0, y0, W, H, step])
  const label = (x: number, y: number, t: string, key: string, hot = false) => <text key={key} x={x} y={-y} fontSize={12.5 * px} className={`dim live${hot ? ' hot' : ''}`} textAnchor="middle" dominantBaseline="middle" strokeWidth={4 * px}>{t}</text>
  const hub = useMemo((): Pt => { const s = g.cur.filter((c) => !c.aux).flatMap((c) => stroke(g, c.id)); return s.length ? [s.reduce((n, p) => n + p[0], 0) / s.length, s.reduce((n, p) => n + p[1], 0) / s.length] : [0, 0] }, [g])
  const lit = new Set([...sel, ...picks, ...(over ? [over] : [])]), tips = useMemo(() => marks(g, L, px), [g, L, px])
  const shown = tips.filter(({ con }) => P.allMarks || P.warn.includes(con.id) || sel.includes(con.id) || con.refs.some((r) => sel.includes(r) || r === over || (over && !L.isPt(over) && L.has(over) && ptsOf(L.c(over)).includes(r)) || sel.some((s) => L.has(s) && !L.isPt(s) && ptsOf(L.c(s)).includes(r))))
  const dims = g.con.filter((k) => isDim(k) && !k.hide && k.refs.every((r) => L.has(r)))
  const cut = tool === 'trim' && over && !L.isPt(over) && g.cur.some((c) => c.id === over) ? piece(g, over, mouse) : null
  const hot = tool === 'project' ? edgeAt(mouse) : undefined
  const parts = typed.split(',')
  const preview = () => {
    if (tool === 'offset' && picks.length) { const q = typed ? Number(parts[0]) : Math.max(snap || 0.1, grid([closest(g, picks[0], mouse).d, 0])[0]), o = q > 0 ? offset(g, picks[0], mouse, q, 'preview') : null; return <>{o?.cur.filter((c) => !g.cur.includes(c)).map((c) => <path key={c.id} className="draft" strokeWidth={2 * px} d={poly(stroke(o, c.id))} />)}{label(mouse[0], mouse[1] + 16 * px, show(q), 'o', true)}</> }
    if (tool === 'dim') { const k = dimFor(g, picks, mouse); if (!k) return null; const A = anchor(k, L), v = measure(g, k), d = dimView({ ...k, v, at: [mouse[0] - A[0], mouse[1] - A[1]] }, g, L, px, hub, 0); return <g className="dimg draft-dim"><path d={d.line} strokeWidth={px} /><path className="tip" d={d.tip} />{label(...d.at, d.text, 'd', true)}</g> }
    if (!draft) return null
    const a = draft.hits[0].p, q = cur.p, path = (pts: Pt[], k = 'p') => <path key={k} className="draft" strokeWidth={2 * px} d={poly(pts)} />, val = (i: number, v: number, pre = '') => (parts[i] ? pre + parts[i] : pre + show(v))
    if (isShape(tool)) {
      const pts = [...draft.hits.map((h) => ({ p: h.p })), { p: q }], n = pts.length
      if (n < CLICKS[tool]) return <>{path(pts.map((h) => h.p))}{label((a[0] + q[0]) / 2, (a[1] + q[1]) / 2 + 14 * px, val(0, dist(a, q)), 'w', !!typed)}</>
      const s = shape({ pts: [], cur: [], con: [] }, tool, pts, { sides: P.sides, turn: draft.turn || undefined })
      if (!s) return path(pts.map((h) => h.p))
      const w = Math.abs(q[0] - a[0]) * (tool === 'rectC' ? 2 : 1), h = Math.abs(q[1] - a[1]) * (tool === 'rectC' ? 2 : 1), arc = s.g.cur.find((c) => c.kind === 'arc')
      return <>{s.g.cur.filter((c) => !c.aux).map((c) => path(stroke(s.g, c.id), c.id))}
        {tool === 'rect' || tool === 'rectC' ? <>{label(tool === 'rect' ? (a[0] + q[0]) / 2 : a[0], Math.min(a[1], q[1], tool === 'rectC' ? 2 * a[1] - q[1] : q[1]) - 15 * px, val(0, w), 'w', parts.length < 2)}{label(Math.max(a[0], q[0]) + 20 * px, tool === 'rect' ? (a[1] + q[1]) / 2 : a[1], val(1, h), 'h', parts.length > 1)}</>
          : arc && tool !== 'slot' ? label(q[0], q[1] + 16 * px, val(0, look(s.g).r(arc), 'R'), 'r', true) : tool === 'slot' ? label(q[0], q[1] + 16 * px, val(0, 2 * look(s.g).r(arc!)), 'r', true) : label(q[0], q[1] + 16 * px, val(0, 2 * dist(a, q), tool === 'circle' ? 'Ø' : ''), 'd', true)}</>
    }
    const f = last!.p, first = draft.first ? L.p(draft.first) : a, d: Pt = [q[0] - f[0], q[1] - f[1]], ang = ((Math.atan2(d[1], d[0]) * 180) / Math.PI + 360) % 360, u = dist(q, f) || 1
    const t = draft.arc && draft.prev && u > 1e-6 ? tangentCentre(f, outward(g, draft.prev, last!.id!), q) : null
    const curve = t ? (() => { const m = new Pen({ pts: [], cur: [], con: [] }), [c, x, y] = [t.c, f, q].map((k) => m.dot(k)); const id = t.ccw ? m.arc(c, x, y) : m.arc(c, y, x); return stroke(m.g, id) })() : [f, q]
    return <>{path(curve)}{u * view.k > 20 && label((f[0] + q[0]) / 2 + (d[1] / u) * 15 * px, (f[1] + q[1]) / 2 - (d[0] / u) * 15 * px, t ? `R${show(dist(t.c, f))}` : val(0, u), 'len', parts.length < 2)}{!t && u * view.k > 40 && label(f[0] + 34 * px, f[1] + 14 * px * (d[1] < 0 ? -1 : 1), val(1, ang) + '°', 'ang', parts.length > 1)}
      {draft.ids.length > 1 && <circle className={`start${cur.id === draft.first ? ' ready' : ''}`} cx={first[0]} cy={-first[1]} r={6 * px} strokeWidth={2 * px} />}</>
  }
  const snapMark = !['select', 'trim', 'extend', 'round', 'offset', 'mirror2', 'project', 'dim'].includes(tool) && !tool.startsWith('k:') ? cur : null
  const inferred = snapMark && (snapMark.id || snapMark.body ? 'co' : snapMark.cons?.[0]?.[0] ?? (last && tool === 'line' && !draft?.arc ? (Math.abs(cur.p[1] - last.p[1]) < 1e-6 ? 'hor' : Math.abs(cur.p[0] - last.p[0]) < 1e-6 ? 'ver' : null) : null))
  const cls = (c: Curve) => `ent${c.aux ? ' aux' : ''}${c.proj ? ' proj' : curveLoose(c, state) ? ' free' : ''}${sel.includes(c.id) || picks.includes(c.id) ? ' on' : ''}${over === c.id ? ' over' : ''}`
  const editing = edit && g.con.find((k) => k.id === edit.id), spot = editing && dimView(editing, g, L, px, hub, dims.indexOf(editing)).at

  return <div className="sk">
    <svg ref={svg} className={`sketcher ${tool.startsWith('k:') ? 'con' : tool}`} viewBox={`${x0} ${-(y0 + H)} ${W} ${H}`} data-testid="sketcher" data-view={JSON.stringify(view)}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={drop} onMouseDown={(e) => e.button === 1 && e.preventDefault()} onContextMenu={(e) => e.preventDefault()} onDoubleClick={() => (tool === 'line' || tool === 'arcT') && setDraft(null)}>
      <path d={lines.minor} className="grid" strokeWidth={px * 0.6} /><path d={lines.major} className="grid major" strokeWidth={px} />
      <path d={back.path} className="back" strokeWidth={1.2 * px} />{hot && <path d={hot.path} className="back hot" strokeWidth={4 * px} />}
      <path d={`M${x0} 0H${x0 + W}`} className={`axis h${lit.has('X') ? ' on' : ''}`} strokeWidth={(lit.has('X') ? 3 : 1.6) * px} /><path d={`M0 ${-y0}V${-(y0 + H)}`} className={`axis v${lit.has('Y') ? ' on' : ''}`} strokeWidth={(lit.has('Y') ? 3 : 1.6) * px} />
      {found?.regions.filter((r) => r.auto).map((r) => <path key={r.key} className="fill" fillRule="evenodd" d={[r.outer, ...r.holes].map((l) => poly(flat(l)) + 'Z').join('')} />)}
      {g.cur.map((c) => <path key={c.id} data-id={c.id} className={cls(c)} strokeDasharray={c.aux ? `${7 * px} ${4 * px}` : undefined} strokeWidth={(lit.has(c.id) ? 3.2 : c.aux ? 1.3 : 2) * px} d={poly(stroke(g, c.id))} />)}
      {cut && <path className="cut" strokeWidth={5 * px} d={poly(cut.line)} />}
      {[...BASE.pts.slice(0, 1), ...g.pts].map((q) => <circle key={q.id} className={`pt${q.id === 'O' ? ' org' : q.fixed ? ' proj' : state.loose.has(q.id) ? ' free' : ''}${lit.has(q.id) ? ' on' : ''}`} cx={q.x} cy={-q.y} r={(lit.has(q.id) ? 5 : 3) * px} strokeWidth={1.4 * px} />)}
      {open.map((q, i) => <circle key={`gap${i}`} className="gap" cx={q[0]} cy={-q[1]} r={6.5 * px} strokeWidth={2 * px} />)}
      {P.arrows && g.pts.filter((q) => state.way.has(q.id)).map((q) => { const [x, y] = state.way.get(q.id)!, l = 17 * px, h = 4 * px; return <path key={`w${q.id}`} className="way" strokeWidth={1.6 * px} d={(x ? `M${q.x - l} ${-q.y}h${2 * l}m${-h} ${-h}l${h} ${h}l${-h} ${h}M${q.x - l + h} ${-q.y - h}l${-h} ${h}l${h} ${h}` : '') + (y ? `M${q.x} ${-q.y - l}v${2 * l}m${-h} ${-h}l${h} ${h}l${h} ${-h}M${q.x - h} ${-q.y - l + h}l${h} ${-h}l${h} ${h}` : '')} /> })}
      {dims.map((k, i) => { const d = dimView(k, g, L, px, hub, i), on = sel.includes(k.id), hidden = edit?.id === k.id; return <g key={k.id} data-con={k.id} className={`dimg${k.ref ? ' ref' : ''}${on ? ' on' : ''}${P.warn.includes(k.id) ? ' warn' : ''}`}><path d={d.line} strokeWidth={px} /><path className="tip" d={d.tip} />{!hidden && <text x={d.at[0]} y={-d.at[1]} fontSize={12.5 * px} className="dim" textAnchor="middle" dominantBaseline="middle" strokeWidth={4 * px}>{d.text}</text>}</g> })}
      {shown.map(({ con, at }, i) => <g key={con.id + i} data-con={con.id} className={`mark${sel.includes(con.id) ? ' on' : ''}${P.warn.includes(con.id) ? ' warn' : ''}`} transform={`translate(${at[0] - 7.5 * px} ${-at[1] - 7.5 * px}) scale(${(15 * px) / 32})`}><rect x="-2" y="-2" width="36" height="36" rx="5" /><Icon n={`k:${con.type}`} s={32} /><title>{CON[con.type as GeoType].name}</title></g>)}
      {preview()}
      {snapMark && <circle className="cursor" cx={cur.p[0]} cy={-cur.p[1]} r={3.5 * px} />}
      {inferred && <g className="mark ghosted" transform={`translate(${cur.p[0] + 12 * px} ${-cur.p[1] + 12 * px}) scale(${(17 * px) / 32})`}><rect x="-2" y="-2" width="36" height="36" rx="5" /><Icon n={`k:${inferred}`} s={32} /></g>}
      {box && <rect className={`pickbox${box[1][0] < box[0][0] ? ' cross' : ''}`} x={Math.min(box[0][0], box[1][0])} y={-Math.max(box[0][1], box[1][1])} width={Math.abs(box[1][0] - box[0][0])} height={Math.abs(box[1][1] - box[0][1])} strokeWidth={px} strokeDasharray={box[1][0] < box[0][0] ? `${5 * px} ${3 * px}` : undefined} />}
      {(snapMark || typed) && <text x={x0 + 12 * px} y={-y0 - 12 * px} fontSize={12 * px} className="hud">{typed ? `치수 입력: ${typed}  (Enter)` : `X ${show(cur.p[0])}  Y ${show(cur.p[1])}`}</text>}
    </svg>
    {editing && spot && <form className={`dimedit${edit.err ? ' bad' : ''}`} style={{ left: size.w / 2 + (spot[0] - view.x) * view.k, top: size.h / 2 - (spot[1] - view.y) * view.k }} onSubmit={(e) => { e.preventDefault(); saveEdit() }}>
      <label>{editing.name}<input data-testid="dimedit" aria-label="치수 값" autoFocus value={edit.text} onFocus={(e) => e.target.select()} onChange={(e) => setEdit({ id: edit.id, text: e.target.value })} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') setEdit(null) }} /></label><button aria-label="확인">✓</button>{edit.err && <p>{edit.err}</p>}</form>}
  </div>
}
