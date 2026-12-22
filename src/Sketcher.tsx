import { useEffect, useMemo, useRef, useState } from 'react'
import type { Entity, MeshData, Pt, SketchFeature } from './types.ts'
import { FRAMES } from './frames.ts'
import { outline } from './geom.ts'
import { dimState, drag as dragEnt, dimValue, freeCount, hvOf, pin, reverseLine } from './dims.ts'

export type Tool = 'select' | 'line' | 'rect' | 'circle' | 'poly' | 'slot'
type Draft = { tool: Tool; pts: Pt[]; resume?: Entity & { kind: 'line' }; typed: number[] } | null
type Props = {
  sketch: SketchFeature; mesh: MeshData | null; tool: Tool; snap: number; selected: string | null
  onSelect: (id: string | null) => void
  onAdd: (e: Entity, replaces?: string) => void
  onChange: (e: Entity) => void
  onStuck: () => void
  onIdleEsc: () => void
}
const uid = () => Math.random().toString(36).slice(2, 8)
const r2 = (n: number) => Math.round(n * 100) / 100

export function Sketcher({ sketch, mesh, tool, snap, selected, onSelect, onAdd, onChange, onStuck, onIdleEsc }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ w: 800, h: 600 })
  const [view, setView] = useState({ x: 20, y: 15, k: 6 }) // 화면 중심(mm)과 mm당 픽셀
  const [cur, setCur] = useState<Pt>([0, 0])
  const [draft, setDraft] = useState<Draft>(null)
  const [typed, setTyped] = useState('')
  const drag = useRef<any>(null)

  useEffect(() => {
    const ro = new ResizeObserver(() => { const b = svg.current!.getBoundingClientRect(); if (b.width) setSize({ w: b.width, h: b.height }) })
    ro.observe(svg.current!)
    return () => ro.disconnect()
  }, [])
  useEffect(() => { setDraft(null); setTyped('') }, [tool, sketch.id])

  // 이미 만든 몸체의 모서리를 이 평면에 비춰 보여 줍니다.
  const back = useMemo(() => {
    if (!mesh) return { path: '', box: null as null | number[] }
    const f = FRAMES[sketch.plane], e = mesh.edges
    const dot = (i: number, v: number[]) => e[i] * v[0] + e[i + 1] * v[1] + e[i + 2] * v[2]
    let path = ''
    const box = [Infinity, Infinity, -Infinity, -Infinity]
    for (let i = 0; i < e.length; i += 6) {
      const a = [dot(i, f.x), dot(i, f.y)], b = [dot(i + 3, f.x), dot(i + 3, f.y)]
      path += `M${r2(a[0])} ${r2(-a[1])}L${r2(b[0])} ${r2(-b[1])}`
      for (const q of [a, b]) { box[0] = Math.min(box[0], q[0]); box[1] = Math.min(box[1], q[1]); box[2] = Math.max(box[2], q[0]); box[3] = Math.max(box[3], q[1]) }
    }
    return { path, box: e.length ? box : null }
  }, [mesh, sketch.plane])
  useEffect(() => {
    const b = back.box
    if (!b) return
    const w = Math.max(b[2] - b[0], 20), h = Math.max(b[3] - b[1], 20)
    const r = svg.current!.getBoundingClientRect()
    setView({ x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, k: Math.min((r.width * 0.65) / w, (r.height * 0.65) / h, 12) })
  }, [sketch.id]) // 스케치를 열 때만 맞춥니다

  const raw = (e: { clientX: number; clientY: number }): Pt => {
    const b = svg.current!.getBoundingClientRect()
    return [view.x + (e.clientX - b.left - b.width / 2) / view.k, view.y - (e.clientY - b.top - b.height / 2) / view.k]
  }
  const targets = (): Pt[] => [
    [0, 0], ...(back.box ? [[(back.box[0] + back.box[2]) / 2, (back.box[1] + back.box[3]) / 2] as Pt] : []),
    ...sketch.entities.flatMap((q): Pt[] => q.kind === 'line' ? q.pts : q.kind !== 'rect' ? [[q.cx, q.cy]] : [[q.x, q.y], [q.x + q.w, q.y], [q.x + q.w, q.y + q.h], [q.x, q.y + q.h], [q.x + q.w / 2, q.y + q.h / 2]]),
  ]
  // 원점, 몸체 중심, 다른 도형의 점에 붙여 그리면 그 위치는 정해진 것으로 봅니다 (Inventor의 일치 구속)
  const anchored = (p: Pt) => targets().some((q) => q[0] === p[0] && q[1] === p[1])
  const snapped = (p: Pt): Pt => {
    const t = [...targets(), ...(draft?.pts ?? [])].find((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) * view.k < 9)
    return t ? [t[0], t[1]] : [r2(Math.round(p[0] / snap) * snap), r2(Math.round(p[1] / snap) * snap)]
  }

  const finish = (d: NonNullable<Draft>, end: Pt, typed: string[] = []) => {
    const [a] = d.pts
    let e: Entity
    if (d.tool === 'rect') {
      const w = r2(Math.abs(end[0] - a[0])), h = r2(Math.abs(end[1] - a[1]))
      if (!w || !h) return
      e = { id: uid(), kind: 'rect', x: Math.min(a[0], end[0]), y: Math.min(a[1], end[1]), w, h }
      if (anchored(a)) { e = pin(e, end[0] > a[0] ? 'x' : 'x1'); e = pin(e, end[1] > a[1] ? 'y' : 'y1') }
      if (anchored(end)) { e = pin(e, end[0] > a[0] ? 'x1' : 'x'); e = pin(e, end[1] > a[1] ? 'y1' : 'y') }
    } else {
      const R = Math.hypot(end[0] - a[0], end[1] - a[1])
      if (!R) return
      const at = { id: uid(), cx: a[0], cy: a[1] }
      if (d.tool === 'circle') e = { ...at, kind: 'circle', d: r2(2 * R) }
      else if (d.tool === 'poly') e = { ...at, kind: 'poly', n: 6, s: r2(2 * R) }
      else { const v = Math.abs(end[1] - a[1]) > Math.abs(end[0] - a[0]), l = r2(2 * Math.max(Math.abs(end[0] - a[0]), Math.abs(end[1] - a[1]))); e = { ...at, kind: 'slot', l, d: r2(l / 3), v } }
      if (anchored(a)) e = pin(pin(e, 'cx'), 'cy')
    }
    for (const k of typed) e = pin(e, k)
    onAdd(e); setDraft(null); setTyped('')
  }
  const endLine = (d: NonNullable<Draft>, closed: boolean) => {
    if (d.pts.length >= (closed ? 3 : 2)) {
      let e: Entity = { id: d.resume?.id ?? uid(), kind: 'line', pts: d.pts, closed, hv: hvOf(d.pts, closed), fix: d.resume?.fix }
      d.pts.forEach((p, i) => { if (anchored(p) && !(d.resume && i < d.resume.pts.length)) { e = pin(e, `X${i}`); e = pin(e, `Y${i}`) } })
      for (const i of d.typed) e = pin(e, `L${i}`)
      onAdd(e, d.resume?.id)
    }
    setDraft(null); setTyped('')
  }
  const addPoint = (p: Pt, byNumber = false) => {
    if (!draft) {
      const open = tool === 'line' && sketch.entities.find((e) => e.kind === 'line' && !e.closed &&
        [e.pts[0], e.pts.at(-1)!].some((q) => q[0] === p[0] && q[1] === p[1]))
      if (open && open.kind === 'line') {
        const atEnd = open.pts.at(-1)![0] === p[0] && open.pts.at(-1)![1] === p[1]
        const from = atEnd ? open : reverseLine(open)
        return setDraft({ tool, pts: from.pts, resume: from, typed: [] })
      }
      return setDraft({ tool, pts: [p], typed: [] })
    }
    if (tool !== 'line') return finish(draft, p)
    const [s] = draft.pts, l = draft.pts.at(-1)!
    if (draft.pts.length > 2 && s[0] === p[0] && s[1] === p[1]) return endLine(draft, true)
    if (l[0] === p[0] && l[1] === p[1]) return
    setDraft({ ...draft, pts: [...draft.pts, p], typed: byNumber ? [...draft.typed, draft.pts.length - 1] : draft.typed }); setTyped('')
  }

  // 그리는 중에 숫자를 치면 치수로 받습니다: 선 "60", 사각형 "60,40", 원 "16"(지름), 다각형 "24"(맞변), 슬롯 "30"(중심거리)
  // 듣는 함수는 한 번만 붙입니다. 그릴 때마다 다시 붙이면 다른 Esc 처리와 겹칠 때 키를 놓칩니다.
  const onKey = useRef<(e: KeyboardEvent) => void>(() => {})
  onKey.current = (e) => {
    if ((e.target as HTMLElement).matches('input,select,textarea') || e.ctrlKey || e.metaKey) return
    if (!draft) { if (e.key === 'Escape') onIdleEsc(); return }
    if (e.key === 'Escape') { e.preventDefault(); if (typed) setTyped(''); else if (draft.tool === 'line') endLine(draft, false); else setDraft(null); return }
    if (/^[0-9.,]$/.test(e.key)) { e.preventDefault(); setTyped((t) => t + e.key); return }
    if (e.key === 'Backspace') { e.preventDefault(); if (typed) setTyped((t) => t.slice(0, -1)); else setDraft(draft.pts.length > 1 ? { ...draft, pts: draft.pts.slice(0, -1), typed: draft.typed.filter((i) => i < draft.pts.length - 2), resume: draft.resume && draft.pts.length > draft.resume.pts.length ? draft.resume : undefined } : null); return }
    if (e.key !== 'Enter') return
    e.preventDefault()
    const v = typed.split(',').map(Number), a = draft.pts.at(-1)!
    if (!typed) { if (draft.tool === 'line') endLine(draft, false); return }
    if (!v.every((n) => n > 0)) return
    const dx = cur[0] - a[0], dy = cur[1] - a[1]
    if (draft.tool === 'rect' && v.length === 2) finish(draft, [a[0] + v[0] * (dx < 0 ? -1 : 1), a[1] + v[1] * (dy < 0 ? -1 : 1)], ['w', 'h'])
    if (draft.tool === 'circle') finish(draft, [a[0] + v[0] / 2, a[1]], ['d'])
    if (draft.tool === 'poly') finish(draft, [a[0] + v[0] / 2, a[1]], ['s'])
    if (draft.tool === 'slot') finish(draft, Math.abs(dy) > Math.abs(dx) ? [a[0], a[1] + v[0] / 2] : [a[0] + v[0] / 2, a[1]], ['l'])
    if (draft.tool === 'line') addPoint(Math.abs(dx) >= Math.abs(dy) ? [r2(a[0] + v[0] * (dx < 0 ? -1 : 1)), a[1]] : [a[0], r2(a[1] + v[0] * (dy < 0 ? -1 : 1))], true)
  }
  useEffect(() => { const f = (e: KeyboardEvent) => onKey.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])

  const down = (e: React.PointerEvent) => {
    svg.current!.setPointerCapture(e.pointerId)
    if (e.button !== 0) { e.preventDefault(); drag.current = { pan: [e.clientX, e.clientY], view }; return }
    const p = snapped(raw(e))
    if (tool !== 'select') { drag.current = { start: p, fresh: !draft, at: [e.clientX, e.clientY] }; setCur(p); addPoint(p); return }
    const el = e.target as Element, id = el.getAttribute('data-id')
    const dim = el.getAttribute('data-dim')
    if (dim) { // 치수 숫자를 누르면 오른쪽 입력칸으로 갑니다
      onSelect(id)
      drag.current = null
      setTimeout(() => { const i = document.getElementById(`dim-${id}-${dim}`) as HTMLInputElement | null; i?.focus(); i?.select() }, 30)
      return
    }
    onSelect(id)
    const ent = sketch.entities.find((q) => q.id === id)
    drag.current = ent ? { ent, from: raw(e), node: el.getAttribute('data-node'), size: el.getAttribute('data-size') } : { pan: [e.clientX, e.clientY], view }
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (d?.pan) return setView({ ...d.view, x: d.view.x - (e.clientX - d.pan[0]) / view.k, y: d.view.y + (e.clientY - d.pan[1]) / view.k })
    if (d?.ent) {
      const p = raw(e), q: Entity = d.ent
      const st = (v: number) => Math.round(v / snap) * snap
      if (d.size && q.kind !== 'rect' && q.kind !== 'line') {
        if (dimState(q, d.size) !== 'free') return onStuck()
        const far = Math.max(snap, st(2 * Math.hypot(p[0] - q.cx, p[1] - q.cy)))
        return onChange({ ...q, [d.size]: far } as Entity)
      }
      const dx = st(p[0] - d.from[0]), dy = st(p[1] - d.from[1])
      if (!dx && !dy && !d.moved) return
      const node = d.node ? { x: Number(d.node.split(',')[0]), y: Number(d.node.split(',')[1]) } : null
      const res = dragEnt(q, node, dx, dy)
      if (res.moved || d.moved) { d.moved = true; onChange(res.e) } else if (freeCount(q) === 0) onStuck()
      return
    }
    setCur(snapped(raw(e)))
  }
  const up = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    // 클릭-클릭 대신 끌어서 그려도 됩니다
    if (d?.fresh && draft && tool !== 'line' && Math.hypot(e.clientX - d.at[0], e.clientY - d.at[1]) > 12) finish(draft, snapped(raw(e)))
  }
  useEffect(() => {
    const el = svg.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const p = raw(e)
      setView((v) => {
        const k = Math.min(60, Math.max(1, v.k * Math.exp(-e.deltaY * 0.0012)))
        return { k, x: p[0] - ((p[0] - v.x) * v.k) / k, y: p[1] - ((p[1] - v.y) * v.k) / k }
      })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  })

  const W = size.w / view.k, H = size.h / view.k, px = 1 / view.k
  const x0 = view.x - W / 2, y0 = view.y - H / 2
  const gstep = view.k > 14 ? 1 : view.k > 3 ? 5 : 10
  const grid = useMemo(() => {
    let minor = '', major = ''
    for (let i = Math.floor(x0 / gstep); i * gstep < x0 + W; i++) { const s = `M${i * gstep} ${-y0}V${-(y0 + H)}`; if (i % 5) minor += s; else major += s }
    for (let i = Math.floor(y0 / gstep); i * gstep < y0 + H; i++) { const s = `M${x0} ${-i * gstep}H${x0 + W}`; if (i % 5) minor += s; else major += s }
    return { minor, major }
  }, [x0, y0, W, H, gstep])
  const label = (x: number, y: number, t: string, key: string, cls = 'on', id?: string, dim?: string) => (
    <text key={key} x={x} y={-y} fontSize={12 * px} className={`dim ${cls}`} data-id={id} data-dim={dim} textAnchor="middle" strokeWidth={3.5 * px}>{t}</text>)
  const dimLabel = (e: Entity, k: string, x: number, y: number, pre = '') => {
    const st = dimState(e, k), t = pre + dimValue(e, k)
    return label(x, y, st === 'ref' ? `(${t})` : t, k, st, e.id, k)
  }
  const segAt = (a: Pt, b: Pt): Pt | null => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy)
    return L * view.k < 26 ? null : [(a[0] + b[0]) / 2 + (dy / L) * 13 * px, (a[1] + b[1]) / 2 - (dx / L) * 13 * px - 4 * px]
  }
  const d = (p: Pt[], c: boolean) => p.map((q, i) => `${i ? 'L' : 'M'}${q[0]} ${-q[1]}`).join('') + (c ? 'Z' : '')

  return (
    <svg ref={svg} className={`sketcher ${tool}`} viewBox={`${x0} ${-(y0 + H)} ${W} ${H}`} data-testid="sketcher"
      data-view={JSON.stringify(view)} onPointerDown={down} onPointerMove={move} onPointerUp={up} onMouseDown={(e) => e.button === 1 && e.preventDefault()} onContextMenu={(e) => e.preventDefault()}
      onDoubleClick={() => draft?.tool === 'line' && endLine(draft, false)}>
      <path d={grid.minor} className="grid" strokeWidth={px * 0.6} />
      <path d={grid.major} className="grid major" strokeWidth={px} />
      <path d={back.path} className="back" strokeWidth={1.2 * px} />
      <path d={`M${x0} 0H${x0 + W}`} className="axis h" strokeWidth={1.6 * px} />
      <path d={`M0 ${-y0}V${-(y0 + H)}`} className="axis v" strokeWidth={1.6 * px} />
      {sketch.entities.map((e) => {
        const on = e.id === selected, free = freeCount(e) > 0
        const cls = `ent${on ? ' on' : ''}${e.kind === 'line' && !e.closed ? ' open' : ''}${free ? ' free' : ''}`
        const grip = (p: Pt, o: { node?: string; size?: string }) => tool === 'select' &&
          <circle key={`grip${o.node ?? ''}${o.size ?? ''}`} className={`grip${free ? ' free' : ''}`} data-id={e.id} data-node={o.node} data-size={o.size} cx={p[0]} cy={-p[1]} r={4.5 * px} strokeWidth={1.5 * px} />
        return <g key={e.id}>
          <path data-id={e.id} className={cls} strokeWidth={(on ? 3.2 : 2) * px} d={d(outline(e), e.kind !== 'line' || e.closed)} />
          {e.kind === 'rect' && <>{dimLabel(e, 'w', e.x + e.w / 2, e.y - 17 * px)}{dimLabel(e, 'h', e.x + e.w + 18 * px, e.y + e.h / 2 - 4 * px)}
            {([[0, 0], [1, 0], [1, 1], [0, 1]] as const).map(([i, j]) => grip([e.x + i * e.w, e.y + j * e.h], { node: `${i},${j}` }))}</>}
          {e.kind !== 'rect' && e.kind !== 'line' && <>
            <path d={`M${e.cx - 4 * px} ${-e.cy}h${8 * px}M${e.cx} ${-e.cy - 4 * px}v${8 * px}`} className={`ctr${dimState(e, 'cx') === 'free' || dimState(e, 'cy') === 'free' ? ' free' : ''}`} strokeWidth={px} />
            {e.kind === 'circle' && <>{dimLabel(e, 'd', e.cx, e.cy + e.d / 2 + 6 * px, 'Ø')}{grip([e.cx + e.d / 2, e.cy], { size: 'd' })}</>}
            {e.kind === 'poly' && <>{dimLabel(e, 's', e.cx, e.cy + e.s / 2 + 10 * px)}{grip([e.cx, e.cy - e.s / 2], { size: 's' })}</>}
            {e.kind === 'slot' && <>{dimLabel(e, 'l', e.cx, e.cy + (e.v ? e.l / 2 : 0) + e.d / 2 + 6 * px)}{dimLabel(e, 'd', e.cx + (e.v ? 0 : e.l / 2) + e.d / 2 + 16 * px, e.cy)}{grip(e.v ? [e.cx, e.cy + e.l / 2] : [e.cx + e.l / 2, e.cy], { size: 'l' })}</>}</>}
          {e.kind === 'line' && <>
            {(e.hv ?? hvOf(e.pts, e.closed)).map((t, i) => { const p = segAt(e.pts[i], e.pts[(i + 1) % e.pts.length]); return p && (t ? dimLabel(e, `L${i}`, ...p) : null) })}
            {e.pts.map((q, i) => grip(q, { node: `${i},${i}` }))}
            {!e.closed && [e.pts[0], e.pts.at(-1)!].map((q, i) => <circle key={`g${i}`} className="gap" cx={q[0]} cy={-q[1]} r={6.5 * px} strokeWidth={2 * px} pointerEvents="none" />)}</>}
        </g>
      })}
      {draft && (() => {
        const a = draft.pts[0], l = draft.pts.at(-1)!, p = { className: 'draft', strokeWidth: 2 * px }
        if (draft.tool === 'rect') return <><rect {...p} x={Math.min(a[0], cur[0])} y={-Math.max(a[1], cur[1])} width={Math.abs(cur[0] - a[0])} height={Math.abs(cur[1] - a[1])} />
          {label((a[0] + cur[0]) / 2, Math.min(a[1], cur[1]) - 17 * px, String(r2(Math.abs(cur[0] - a[0]))), 'w')}{label(Math.max(a[0], cur[0]) + 18 * px, (a[1] + cur[1]) / 2, String(r2(Math.abs(cur[1] - a[1]))), 'h')}</>
        if (draft.tool === 'poly' || draft.tool === 'slot') {
          const R = Math.hypot(cur[0] - a[0], cur[1] - a[1]), v = Math.abs(cur[1] - a[1]) > Math.abs(cur[0] - a[0]), l = 2 * Math.max(Math.abs(cur[0] - a[0]), Math.abs(cur[1] - a[1]))
          return R > 0 && <><path {...p} d={d(outline(draft.tool === 'poly' ? { id: '', kind: 'poly', cx: a[0], cy: a[1], s: 2 * R, n: 6 } : { id: '', kind: 'slot', cx: a[0], cy: a[1], l, d: l / 3, v }), true)} />{label(a[0], a[1] + R + 12 * px, String(r2(draft.tool === 'poly' ? 2 * R : l)), 'd')}</>
        }
        if (draft.tool === 'circle') { const r = Math.hypot(cur[0] - a[0], cur[1] - a[1]); return <><circle {...p} cx={a[0]} cy={-a[1]} r={r} />{label(a[0], a[1] + r + 6 * px, `Ø${r2(2 * r)}`, 'd')}</> }
        return <><path {...p} d={d([...draft.pts, cur], false)} />{(() => { const q = segAt(l, cur); return q && label(q[0], q[1], String(r2(Math.hypot(cur[0] - l[0], cur[1] - l[1]))), 'len') })()}
          <circle className={`start${draft.pts.length > 2 ? ' ready' : ''}`} cx={a[0]} cy={-a[1]} r={6 * px} strokeWidth={2 * px} /></>
      })()}
      {tool !== 'select' && <circle className="cursor" cx={cur[0]} cy={-cur[1]} r={3.5 * px} />}
      {(tool !== 'select' || typed) && <text x={x0 + 12 * px} y={-y0 - 12 * px} fontSize={12 * px} className="hud">{typed ? `치수 입력: ${typed}  (Enter)` : `X ${cur[0]}  Y ${cur[1]}`}</text>}
    </svg>
  )
}
