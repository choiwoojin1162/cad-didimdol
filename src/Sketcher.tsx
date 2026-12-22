import { useEffect, useMemo, useRef, useState } from 'react'
import type { Entity, MeshData, Pt, SketchFeature } from './types.ts'
import { FRAMES } from './frames.ts'

export type Tool = 'select' | 'line' | 'rect' | 'circle'
type Draft = { tool: Tool; pts: Pt[]; resume?: string } | null
type Props = {
  sketch: SketchFeature; mesh: MeshData | null; tool: Tool; snap: number; selected: string | null
  onSelect: (id: string | null) => void
  onAdd: (e: Entity, replaces?: string) => void
  onChange: (e: Entity) => void
}
const uid = () => Math.random().toString(36).slice(2, 8)
const r2 = (n: number) => Math.round(n * 100) / 100

export function Sketcher({ sketch, mesh, tool, snap, selected, onSelect, onAdd, onChange }: Props) {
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
    ...sketch.entities.flatMap((q): Pt[] => q.kind === 'line' ? q.pts : q.kind === 'circle' ? [[q.cx, q.cy]] : [[q.x, q.y], [q.x + q.w, q.y], [q.x + q.w, q.y + q.h], [q.x, q.y + q.h], [q.x + q.w / 2, q.y + q.h / 2]]),
    ...(draft?.pts ?? []),
  ]
  const snapped = (p: Pt): Pt => {
    const t = targets().find((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) * view.k < 9)
    return t ? [t[0], t[1]] : [r2(Math.round(p[0] / snap) * snap), r2(Math.round(p[1] / snap) * snap)]
  }

  const finish = (d: NonNullable<Draft>, end: Pt) => {
    const [a] = d.pts
    if (d.tool === 'rect') {
      const w = Math.abs(end[0] - a[0]), h = Math.abs(end[1] - a[1])
      if (!w || !h) return
      onAdd({ id: uid(), kind: 'rect', x: Math.min(a[0], end[0]), y: Math.min(a[1], end[1]), w: r2(w), h: r2(h) })
    } else {
      const dia = r2(2 * Math.hypot(end[0] - a[0], end[1] - a[1]))
      if (!dia) return
      onAdd({ id: uid(), kind: 'circle', cx: a[0], cy: a[1], d: dia })
    }
    setDraft(null); setTyped('')
  }
  const endLine = (d: NonNullable<Draft>, closed: boolean) => {
    if (d.pts.length >= (closed ? 3 : 2)) onAdd({ id: d.resume ?? uid(), kind: 'line', pts: d.pts, closed }, d.resume)
    setDraft(null); setTyped('')
  }
  const addPoint = (p: Pt) => {
    if (!draft) {
      const open = tool === 'line' && sketch.entities.find((e) => e.kind === 'line' && !e.closed &&
        [e.pts[0], e.pts.at(-1)!].some((q) => q[0] === p[0] && q[1] === p[1]))
      if (open && open.kind === 'line') {
        const atEnd = open.pts.at(-1)![0] === p[0] && open.pts.at(-1)![1] === p[1]
        return setDraft({ tool, pts: atEnd ? open.pts : [...open.pts].reverse(), resume: open.id })
      }
      return setDraft({ tool, pts: [p] })
    }
    if (tool !== 'line') return finish(draft, p)
    const [s] = draft.pts, l = draft.pts.at(-1)!
    if (draft.pts.length > 2 && s[0] === p[0] && s[1] === p[1]) return endLine(draft, true)
    if (l[0] === p[0] && l[1] === p[1]) return
    setDraft({ ...draft, pts: [...draft.pts, p] }); setTyped('')
  }

  // 그리는 중에 숫자를 치면 치수로 받습니다: 선 "60", 사각형 "60,40", 원 "16"(지름)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).matches('input,select,textarea') || e.ctrlKey || e.metaKey) return
      if (!draft) return
      if (e.key === 'Escape') { e.preventDefault(); if (typed) setTyped(''); else if (draft.tool === 'line') endLine(draft, false); else setDraft(null); return }
      if (/^[0-9.,]$/.test(e.key)) { e.preventDefault(); setTyped((t) => t + e.key); return }
      if (e.key === 'Backspace') { e.preventDefault(); if (typed) setTyped((t) => t.slice(0, -1)); else setDraft(draft.pts.length > 1 ? { ...draft, pts: draft.pts.slice(0, -1) } : null); return }
      if (e.key !== 'Enter') return
      e.preventDefault()
      const v = typed.split(',').map(Number), a = draft.pts.at(-1)!
      if (!typed) { if (draft.tool === 'line') endLine(draft, false); return }
      if (!v.every((n) => n > 0)) return
      const dx = cur[0] - a[0], dy = cur[1] - a[1]
      if (draft.tool === 'rect' && v.length === 2) finish(draft, [a[0] + v[0] * (dx < 0 ? -1 : 1), a[1] + v[1] * (dy < 0 ? -1 : 1)])
      if (draft.tool === 'circle') finish(draft, [a[0] + v[0] / 2, a[1]])
      if (draft.tool === 'line') addPoint(Math.abs(dx) >= Math.abs(dy) ? [r2(a[0] + v[0] * (dx < 0 ? -1 : 1)), a[1]] : [a[0], r2(a[1] + v[0] * (dy < 0 ? -1 : 1))])
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })

  const down = (e: React.PointerEvent) => {
    svg.current!.setPointerCapture(e.pointerId)
    if (e.button !== 0) { drag.current = { pan: [e.clientX, e.clientY], view }; return }
    const p = snapped(raw(e))
    if (tool !== 'select') { drag.current = { start: p, fresh: !draft, at: [e.clientX, e.clientY] }; setCur(p); addPoint(p); return }
    const id = (e.target as Element).getAttribute('data-id')
    onSelect(id)
    const ent = sketch.entities.find((q) => q.id === id)
    drag.current = ent ? { ent, from: raw(e) } : { pan: [e.clientX, e.clientY], view }
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (d?.pan) return setView({ ...d.view, x: d.view.x - (e.clientX - d.pan[0]) / view.k, y: d.view.y + (e.clientY - d.pan[1]) / view.k })
    if (d?.ent) {
      const p = raw(e), q: Entity = d.ent
      const s = (v: number) => Math.round(v / snap) * snap
      const dx = s(p[0] - d.from[0]), dy = s(p[1] - d.from[1])
      if (!dx && !dy && !d.moved) return
      d.moved = true
      return onChange(q.kind === 'rect' ? { ...q, x: r2(q.x + dx), y: r2(q.y + dy) } : q.kind === 'circle' ? { ...q, cx: r2(q.cx + dx), cy: r2(q.cy + dy) }
        : { ...q, pts: q.pts.map(([x, y]) => [r2(x + dx), r2(y + dy)]) })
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
  const label = (x: number, y: number, t: string, key: string, on = false) => (
    <text key={key} x={x} y={-y} fontSize={12 * px} className={on ? 'dim on' : 'dim'} textAnchor="middle" strokeWidth={3.5 * px}>{t}</text>)
  const seg = (a: Pt, b: Pt, key: string, on = false) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy)
    if (L * view.k < 26) return null
    return label((a[0] + b[0]) / 2 + (dy / L) * 13 * px, (a[1] + b[1]) / 2 - (dx / L) * 13 * px - 4 * px, String(r2(L)), key, on)
  }
  const d = (p: Pt[], c: boolean) => p.map((q, i) => `${i ? 'L' : 'M'}${q[0]} ${-q[1]}`).join('') + (c ? 'Z' : '')

  return (
    <svg ref={svg} className={`sketcher ${tool}`} viewBox={`${x0} ${-(y0 + H)} ${W} ${H}`} data-testid="sketcher"
      data-view={JSON.stringify(view)} onPointerDown={down} onPointerMove={move} onPointerUp={up} onContextMenu={(e) => e.preventDefault()}
      onDoubleClick={() => draft?.tool === 'line' && endLine(draft, false)}>
      <path d={grid.minor} className="grid" strokeWidth={px * 0.6} />
      <path d={grid.major} className="grid major" strokeWidth={px} />
      <path d={back.path} className="back" strokeWidth={1.2 * px} />
      <path d={`M${x0} 0H${x0 + W}`} className="axis h" strokeWidth={1.6 * px} />
      <path d={`M0 ${-y0}V${-(y0 + H)}`} className="axis v" strokeWidth={1.6 * px} />
      {sketch.entities.map((e) => {
        const on = e.id === selected, cls = `ent${on ? ' on' : ''}${e.kind === 'line' && !e.closed ? ' open' : ''}`
        const p = { 'data-id': e.id, className: cls, strokeWidth: (on ? 3 : 2) * px }
        if (e.kind === 'rect') return <g key={e.id}><rect {...p} x={e.x} y={-(e.y + e.h)} width={Math.max(e.w, 0)} height={Math.max(e.h, 0)} />
          {label(e.x + e.w / 2, e.y - 17 * px, String(e.w), 'w', on)}{label(e.x + e.w + 18 * px, e.y + e.h / 2 - 4 * px, String(e.h), 'h', on)}</g>
        if (e.kind === 'circle') return <g key={e.id}><circle {...p} cx={e.cx} cy={-e.cy} r={Math.max(e.d / 2, 0)} />
          <path d={`M${e.cx - 4 * px} ${-e.cy}h${8 * px}M${e.cx} ${-e.cy - 4 * px}v${8 * px}`} className="ctr" strokeWidth={px} />{label(e.cx, e.cy + e.d / 2 + 6 * px, `Ø${e.d}`, 'd', on)}</g>
        return <g key={e.id}><path {...p} d={d(e.pts, e.closed)} />
          {e.pts.map((q, i) => (e.closed || i < e.pts.length - 1) && seg(q, e.pts[(i + 1) % e.pts.length], `s${i}`, on))}
          {!e.closed && [e.pts[0], e.pts.at(-1)!].map((q, i) => <circle key={i} className="gap" cx={q[0]} cy={-q[1]} r={5 * px} strokeWidth={2 * px} />)}</g>
      })}
      {draft && (() => {
        const a = draft.pts[0], l = draft.pts.at(-1)!, p = { className: 'draft', strokeWidth: 2 * px }
        if (draft.tool === 'rect') return <><rect {...p} x={Math.min(a[0], cur[0])} y={-Math.max(a[1], cur[1])} width={Math.abs(cur[0] - a[0])} height={Math.abs(cur[1] - a[1])} />
          {label((a[0] + cur[0]) / 2, Math.min(a[1], cur[1]) - 17 * px, String(r2(Math.abs(cur[0] - a[0]))), 'w', true)}{label(Math.max(a[0], cur[0]) + 18 * px, (a[1] + cur[1]) / 2, String(r2(Math.abs(cur[1] - a[1]))), 'h', true)}</>
        if (draft.tool === 'circle') { const r = Math.hypot(cur[0] - a[0], cur[1] - a[1]); return <><circle {...p} cx={a[0]} cy={-a[1]} r={r} />{label(a[0], a[1] + r + 6 * px, `Ø${r2(2 * r)}`, 'd', true)}</> }
        return <><path {...p} d={d([...draft.pts, cur], false)} />{seg(l, cur, 'len', true)}
          <circle className={`start${draft.pts.length > 2 ? ' ready' : ''}`} cx={a[0]} cy={-a[1]} r={6 * px} strokeWidth={2 * px} /></>
      })()}
      {tool !== 'select' && <circle className="cursor" cx={cur[0]} cy={-cur[1]} r={3.5 * px} />}
      {(tool !== 'select' || typed) && <text x={x0 + 12 * px} y={-y0 - 12 * px} fontSize={12 * px} className="hud">{typed ? `치수 입력: ${typed}  (Enter)` : `X ${cur[0]}  Y ${cur[1]}`}</text>}
    </svg>
  )
}
