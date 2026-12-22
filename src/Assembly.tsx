import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { cad } from './cad.ts'
import type { MeshData } from './types.ts'
import { syncNav, ViewNav } from './ViewNav.tsx'
import { Group, Tabs, TitleBar, Tool } from './Ribbon.tsx'
import { Icon } from './icons.tsx'
import { misplaced, rims, solve, type AsmTask, type Insert, type Ref, type Rim } from './assembly.ts'

const COLORS: Record<string, number> = { base: 0x8fa3b5, cover: 0xd9b25f, bolt: 0x6f7f8e, pin: 0xd08a5a }
type Props = { task: AsmTask; picker: ReactNode; next?: ReactNode; onPass: () => void; record: (a: string, d?: unknown) => void; saved: Insert[]; save: (l: Insert[]) => void }

export function Assembly({ task, picker, next, onPass, record, saved, save }: Props) {
  const host = useRef<HTMLDivElement>(null), S = useRef<any>(null), nav = useRef<HTMLDivElement>(null)
  const [data, setData] = useState<{ mesh: Record<string, MeshData>; rim: Record<string, Rim[]> } | null>(null)
  const [hist, setHist] = useState<{ past: Insert[][]; list: Insert[]; next: Insert[][] }>({ past: [], list: saved, next: [] })
  const [first, setFirst] = useState<Ref | null>(null)
  const [hints, setHints] = useState(0)
  const [note, setNote] = useState('')
  const [result, setResult] = useState<string[] | null>(null)
  const list = hist.list

  useEffect(() => {
    let live = true
    Promise.all(task.parts.map(async (p) => [p.id, (await cad.build(p.doc)).mesh!] as const)).then((m) => {
      if (live) setData({ mesh: Object.fromEntries(m), rim: Object.fromEntries(m.map(([id, q]) => [id, rims(q)])) })
    }, () => setNote('부품을 불러오지 못했습니다. 새로고침해 주세요.'))
    return () => { live = false }
  }, [task])
  const solved = useMemo(() => (data ? solve(task.parts, data.rim, list) : null), [data, list])
  const change = (l: Insert[]) => { setHist((h) => ({ past: [...h.past, h.list], list: l, next: [] })); save(l); setResult(null); setNote('') }
  const travel = (back: boolean) => {
    const from = back ? hist.past : hist.next
    if (!from.length) return
    const l = back ? from.at(-1)! : from[0]
    setHist(back ? { past: from.slice(0, -1), list: l, next: [list, ...hist.next] } : { past: [...hist.past, list], list: l, next: from.slice(1) })
    save(l); setResult(null); setFirst(null); record(back ? 'undo' : 'redo')
  }
  const name = (id: string) => task.parts.find((p) => p.id === id)!.name

  const pick = (r: Ref | null) => {
    if (!r) return setFirst(null)
    if (!first) { setFirst(r); setNote(''); return }
    if (first.part === r.part) { setFirst(r); return }
    const fixed = (id: string) => task.parts.find((p) => p.id === id)!.fixed
    const [move, to] = fixed(first.part) ? [r, first] : [first, r]
    const a = data!.rim[move.part][move.rim], b = data!.rim[to.part][to.rim]
    setFirst(null)
    if (list.some((c) => c.move.part === move.part && c.to.part === to.part && c.move.rim === move.rim)) return setNote('이미 맞춘 모서리입니다. 다른 모서리를 고르세요.')
    const l = [...list, { id: Math.random().toString(36).slice(2, 8), move, to }]
    const out = solve(task.parts, data!.rim, l)
    if (out.bad.length) { record('asm.conflict', { move, to }); return setNote('이 구속은 앞에서 맞춘 것과 동시에 만족할 수 없습니다. 고른 모서리나 앞의 구속을 확인하세요.') }
    change(l); record('asm.insert', { move: move.part, to: to.part, rMove: a.r, rTo: b.r })
  }
  const cb = useRef(pick)
  cb.current = pick
  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    if (e.key === 'Escape') setFirst(null)
    if (!(e.ctrlKey || e.metaKey)) return
    const k = e.key.toLowerCase()
    if (k === 'z') { e.preventDefault(); travel(!e.shiftKey) } else if (k === 'y') { e.preventDefault(); travel(false) }
  }
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])

  useEffect(() => {
    if (!data) return
    const el = host.current!, renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); el.append(renderer.domElement)
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, 1, 8000)
    cam.up.set(0, 0, 1)
    scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa6b2, 2.1))
    const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(80, -140, 220); scene.add(sun)
    const line = (p: Float32Array, color: number) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color })) }
    const G: Record<string, THREE.Group> = {}, meshes: THREE.Mesh[] = []
    for (const p of task.parts) {
      const m = data.mesh[p.id], g = new THREE.BufferGeometry(), group = new THREE.Group()
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3)); g.setIndex(new THREE.BufferAttribute(m.indices, 1))
      const solid = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: COLORS[p.type] ?? 0x8fb0cf, roughness: 0.62, metalness: 0.1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }))
      meshes.push(solid); group.add(solid, line(m.edges, 0x1c2a38)); G[p.id] = group; scene.add(group)
    }
    const mark = { first: new THREE.Group(), hover: new THREE.Group() }
    const ctl = new OrbitControls(cam, renderer.domElement)
    ctl.enableDamping = false
    ctl.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }
    const draw = () => { renderer.render(scene, cam); syncNav(nav.current, cam) }
    ctl.addEventListener('change', draw)
    const view = (d: number[]) => {
      const s = new THREE.Box3(); Object.values(G).forEach((g) => s.expandByObject(g))
      const b = s.getBoundingSphere(new THREE.Sphere())
      ctl.target.copy(b.center); cam.position.copy(b.center).add(new THREE.Vector3(...(d as [number, number, number])).normalize().multiplyScalar(b.radius / Math.sin((16 * Math.PI) / 180) * 1.1)); ctl.update(); draw()
    }
    const ro = new ResizeObserver(() => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); draw() })
    ro.observe(el)
    const show = (which: 'first' | 'hover', r: Ref | null) => {
      const g = mark[which]
      g.children.slice().forEach((c: any) => { c.geometry.dispose(); c.material.dispose() }); g.clear(); g.removeFromParent()
      if (r) {
        for (const k of [0, 1, 2]) { const l = line(data.rim[r.part][r.rim].pts, which === 'first' ? 0xe07b00 : 0x1f6fd0); (l.material as THREE.Material).depthTest = false; l.renderOrder = 5; l.position.setComponent(k, 0.12); g.add(l) }
        G[r.part].add(g)
      }
      draw()
    }
    const find = (e: PointerEvent): Ref | null => {
      const b = renderer.domElement.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top
      const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((x / b.width) * 2 - 1, 1 - (y / b.height) * 2), cam)
      const wall = ray.intersectObjects(meshes, false)[0]?.distance ?? Infinity
      let best = 10, out: Ref | null = null
      const v = new THREE.Vector3()
      for (const p of task.parts) data.rim[p.id].forEach((r, i) => {
        for (let k = 0; k < r.pts.length; k += 3) {
          v.set(r.pts[k], r.pts[k + 1], r.pts[k + 2]).applyMatrix4(G[p.id].matrixWorld)
          const far = v.distanceTo(cam.position); v.project(cam)
          const gap = Math.hypot(((v.x + 1) / 2) * b.width - x, ((1 - v.y) / 2) * b.height - y)
          if (gap < best && far < wall * 1.015) { best = gap; out = { part: p.id, rim: i } }
        }
      })
      return out
    }
    let down = [0, 0], held = false
    renderer.domElement.addEventListener('mousedown', (e) => e.button === 1 && e.preventDefault())
    renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; held = true })
    renderer.domElement.addEventListener('pointermove', (e) => { if (held) return; const r = find(e); renderer.domElement.style.cursor = r ? 'pointer' : ''; show('hover', r) })
    renderer.domElement.addEventListener('pointerup', (e) => { held = false; if (e.button === 0 && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) cb.current(find(e)) })
    let raf = 0
    const go = (pose: ReturnType<typeof solve>['pose'], jump: boolean) => {
      cancelAnimationFrame(raf)
      const from = Object.fromEntries(Object.entries(G).map(([k, g]) => [k, { p: g.position.clone(), q: g.quaternion.clone() }])), t0 = performance.now()
      const tick = (t: number) => {
        const k = jump ? 1 : Math.min(1, Math.max(0, (t - t0) / 450)), s = 1 - (1 - k) ** 3
        for (const [id, g] of Object.entries(G)) { g.position.lerpVectors(from[id].p, new THREE.Vector3(...pose[id].p), s); g.quaternion.slerpQuaternions(from[id].q, new THREE.Quaternion(...pose[id].q), s) }
        scene.updateMatrixWorld(); draw()
        if (k < 1) raf = requestAnimationFrame(tick)
      }
      tick(t0)
    }
    S.current = { go, view, show, first: true, spot: (part: string, rim: number, k = 0) => { // 자동 시험용: 모서리의 화면 좌표
      const p = data.rim[part][rim].pts, v = new THREE.Vector3(p[k], p[k + 1], p[k + 2]).applyMatrix4(G[part].matrixWorld).project(cam), b = renderer.domElement.getBoundingClientRect()
      return [b.left + ((v.x + 1) / 2) * b.width, b.top + ((1 - v.y) / 2) * b.height] } }
    ;(window as any).__asm = { ...S.current, rim: data.rim, mesh: data.mesh, find: (x: number, y: number) => find({ clientX: x, clientY: y } as PointerEvent) }
    return () => { cancelAnimationFrame(raf); ro.disconnect(); ctl.dispose(); scene.traverse((o: any) => { o.geometry?.dispose(); o.material?.dispose?.() }); renderer.dispose(); renderer.domElement.remove(); S.current = null; delete (window as any).__asm }
  }, [data, task])
  useEffect(() => {
    if (!solved || !S.current) return
    const jump = S.current.first || matchMedia('(prefers-reduced-motion: reduce)').matches
    S.current.go(solved.pose, jump)
    if (S.current.first) { S.current.view([0.5, -1, 0.75]); S.current.first = false }
  }, [solved])
  useEffect(() => { S.current?.show('first', first) }, [first, data])

  const submit = () => {
    if (!data || !solved) return
    const m = misplaced(task.parts, data.rim, solved.pose, task.answer)
    setResult(m); record('grade', { pass: !m.length, wrong: m })
    if (!m.length) onPass()
  }
  return <div className="app">
    <header className="bar">
      <TitleBar title={task.title} undo={hist.past.length ? () => travel(true) : undefined} redo={hist.next.length ? () => travel(false) : undefined}>
        <button disabled={!list.length} onClick={() => { change([]); record('reset') }}>처음부터 다시</button></TitleBar>
      <Tabs tabs={[{ text: '조립', active: true }]} />
      <div className="ribbon" role="toolbar" aria-label="조립 도구">
        <Group name="관계"><Tool id="insert" text="삽입" desc="둥근 모서리 두 개를 차례로 골라 중심축을 맞추고 면을 붙입니다. 볼트와 핀에 씁니다." active on={() => setFirst(null)} /></Group>
        <Group name="검사"><Tool id="submit" text="채점" desc="모든 부품이 제자리에 있는지 확인합니다." on={submit} /></Group></div></header>
    <aside className="left"><section className="browser full"><h2>모형</h2>
      <div className="node root"><Icon n="part" s={18} />{task.title.replace(/^\d+\. /, '')}</div>
      <ul className="parts">{task.parts.map((p) => { const mine = list.filter((c) => c.move.part === p.id)
        return <li key={p.id}><div className="node"><i style={{ background: `#${(COLORS[p.type] ?? 0x8fb0cf).toString(16)}` }} />{p.name}<small>{p.fixed ? '고정' : mine.length ? '맞춤' : '떠 있음'}</small></div>
          {mine.map((c) => <div key={c.id} className="node mate"><Icon n="insert" s={16} />삽입: {name(c.to.part)}<button className="link" onClick={() => { change(list.filter((q) => q.id !== c.id)); record('asm.delete') }}>지우기</button></div>)}</li> })}</ul></section></aside>
    <main><div className="viewer" ref={host}><ViewNav nav={nav} onView={(d) => S.current?.view(d)} /></div>
      <p className="tip">{!data ? '부품을 불러오는 중' : first ? `${name(first.part)}을(를) 골랐습니다. 맞출 상대의 둥근 모서리를 클릭하세요 · Esc로 취소` : '움직일 부품의 둥근 모서리를 클릭하세요'}</p>
      {note && <div className="note" role="status">{note}<button className="link" onClick={() => setNote('')}>닫기</button></div>}
      {result && <div className={`result ${result.length ? 'fail' : 'pass'}`} role="status" data-testid="result"><b>{result.length ? '아직 다릅니다' : '통과했습니다'}</b>
        <p>{result.length ? `제자리에 없는 부품: ${result.join(', ')}` : '모든 부품이 제자리에 맞습니다.'}</p><div>{!result.length && next}<button className="link" onClick={() => setResult(null)}>닫기</button></div></div>}</main>
    <aside className="right"><h2>과제</h2>{picker}<p className="goal">{task.goal}</p><ul className="dims">{task.dims.map((d) => <li key={d}>{d}</li>)}</ul>
      <ol className="steps plain">{task.steps.map((s) => <li key={s}>{s}</li>)}</ol>
      {hints > 0 && <ul className="hints">{task.hints.slice(0, hints).map((h) => <li key={h}>{h}</li>)}</ul>}
      {hints < task.hints.length && <button className="link" onClick={() => { setHints(hints + 1); record('hint', hints + 1) }}>힌트 보기 ({hints}/{task.hints.length})</button>}
      <p className="sub">Inventor에서는 이 작업을 조립 파일(.iam)의 [구속조건 → 삽입]으로 합니다.</p></aside>
    <footer><span>휠 누르고 끌기: 화면 이동 · 왼쪽 버튼 끌기: 회전 · 휠: 확대</span></footer>
  </div>
}
