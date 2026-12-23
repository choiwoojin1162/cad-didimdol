import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { cad } from './cad.ts'
import type { Doc, MeshData } from './types.ts'
import { syncNav, ViewNav } from './ViewNav.tsx'
import { Group, Tabs, TitleBar, Tool } from './Ribbon.tsx'
import { Icon } from './icons.tsx'
import { flats, misplaced, rims, solve, type AsmTask, type Insert, type Kind, type Part, type Ref, type Shapes } from './assembly.ts'

const KIND: Record<Kind, string> = { insert: '삽입', mate: '메이트', flush: '플러시' }
const MINE = [0x8fa3b5, 0xd9b25f, 0x86b08a, 0xc98b6b, 0xa391c4, 0x7fb3bd]
const COLORS: Record<string, number> = { mine0: MINE[0], mine1: MINE[1], mine2: MINE[2], mine3: MINE[3], mine4: MINE[4], mine5: MINE[5], base: 0x8fa3b5, cover: 0xd9b25f, bolt: 0x6f7f8e, pin: 0xd08a5a }
type Props = { task: AsmTask; blocked?: boolean; picker: ReactNode; next?: ReactNode; onPass: () => void; record: (a: string, d?: unknown) => void; saved: Insert[]; save: (l: Insert[]) => void
  library: { group: string; items: { name: string; doc: Doc }[] }[]; savedParts: Part[]; saveParts: (p: Part[]) => void; download: (b: Blob, name: string) => void }

export function Assembly({ task, blocked, picker, next, onPass, record, saved, save, library, savedParts, saveParts, download }: Props) {
  const host = useRef<HTMLDivElement>(null), S = useRef<any>(null), nav = useRef<HTMLDivElement>(null)
  const [data, setData] = useState<{ parts: Part[]; mesh: Record<string, MeshData>; shape: Shapes } | null>(null)
  const [parts, setParts] = useState<Part[]>(task.free ? savedParts : task.parts)
  const [mode, setMode] = useState<Kind>('insert')
  const [busy, setBusy] = useState(false)
  const [hist, setHist] = useState<{ past: Insert[][]; list: Insert[]; next: Insert[][] }>({ past: [], list: saved, next: [] })
  const [first, setFirst] = useState<Ref | null>(null)
  const [hints, setHints] = useState(0)
  const [note, setNote] = useState('')
  const [result, setResult] = useState<string[] | null>(null)
  const list = hist.list

  useEffect(() => {
    let live = true
    Promise.all(parts.map(async (p) => [p.id, (await cad.build(p.doc)).mesh] as const)).then((all) => {
      const m = all.flatMap(([id, q]) => (q ? [[id, q] as const] : [])), whole = parts.filter((p) => m.some(([id]) => id === p.id)) // 몸체를 못 만드는 부품은 뺍니다
      if (live && whole.length < parts.length) { setNote('형상을 만들 수 없는 부품은 뺐습니다.'); return setParts(whole) }
      if (live) setData({ parts, mesh: Object.fromEntries(m), shape: Object.fromEntries(m.map(([id, q]) => [id, { rims: rims(q), flats: flats(q) }])) })
    }, () => setNote('부품을 불러오지 못했습니다. 새로고침해 주세요.'))
    return () => { live = false }
  }, [parts])
  const solved = useMemo(() => (data ? solve(data.parts, data.shape, list) : null), [data, list])
  const change = (l: Insert[]) => { setHist((h) => ({ past: [...h.past, h.list], list: l, next: [] })); save(l); setResult(null); setNote('') }
  const travel = (back: boolean) => {
    const from = back ? hist.past : hist.next
    if (!from.length) return
    const l = back ? from.at(-1)! : from[0]
    setHist(back ? { past: from.slice(0, -1), list: l, next: [list, ...hist.next] } : { past: [...hist.past, list], list: l, next: from.slice(1) })
    save(l); setResult(null); setFirst(null); record(back ? 'undo' : 'redo')
  }
  const name = (id: string) => parts.find((p) => p.id === id)?.name ?? ''
  const setAll = (p: Part[]) => { setParts(p); saveParts(p); setFirst(null); setResult(null) }
  const addPart = async (item: { name: string; doc: Doc }) => {
    if (parts.length >= 20) return setNote('부품은 20개까지 불러올 수 있습니다.')
    setBusy(true)
    const r = await cad.build(item.doc).catch(() => null)
    setBusy(false)
    if (!r?.mesh || !r.metrics) return setNote('이 부품에는 덩어리가 없습니다. 돌출이나 회전으로 입체를 만든 뒤 다시 불러오세요.')
    const { min, size } = r.metrics, edge = Math.max(0, ...parts.map((p) => p.right ?? 0)), x = parts.length ? edge + 20 - min[0] : 0
    let n = item.name, i = 2
    while (parts.some((p) => p.name === n)) n = `${item.name} (${i++})`
    setAll([...parts, { id: Math.random().toString(36).slice(2, 8), name: n, type: `mine${parts.length % 6}`, doc: item.doc, start: { p: [x, 0, 0], q: [0, 0, 0, 1] }, fixed: !parts.length, right: x + min[0] + size[0] }])
    setNote(parts.length ? '' : '첫 부품을 기준으로 고정했습니다. 맞출 부품을 하나 더 불러오세요.'); record('asm.add', item.name)
  }
  const removePart = (id: string) => {
    const left = parts.filter((p) => p.id !== id)
    // 기준 부품을 빼면 다음 부품이 기준이 되고, 그 부품이 움직이던 구속은 풀립니다
    if (left.length && !left.some((p) => p.fixed)) left[0] = { ...left[0], fixed: true }
    const l = list.filter((c) => c.move.part !== id && c.to.part !== id && !left.find((p) => p.id === c.move.part)?.fixed)
    setHist({ past: [], list: l, next: [] }); save(l); setAll(left); record('asm.remove')
  }
  const placed = () => parts.map((p) => ({ name: p.name, doc: p.doc, ...solved!.pose[p.id] }))
  const clash = async () => {
    if (parts.length < 2) return setNote('부품이 두 개 이상 있어야 검사할 수 있습니다.')
    if (!solved || data!.parts !== parts) return setNote('부품을 불러오는 중입니다. 잠시 뒤 다시 눌러 주세요.')
    setBusy(true); setResult(null)
    const c = await cad.clashes(placed()).catch(() => null)
    setBusy(false)
    if (!c) return setNote('간섭을 검사하지 못했습니다. 다시 눌러 주세요.')
    record('asm.clash', c.length)
    setNote(c.length ? `서로 파고든 곳: ${c.map((q) => `${q.a} ↔ ${q.b} (${(q.volume / 1000).toFixed(2)} cm³)`).join(', ')}` : '간섭이 없습니다. 서로 파고든 부품이 없습니다.')
  }
  const exportAll = async () => {
    if (!parts.length) return setNote('저장할 부품이 없습니다. 왼쪽에서 부품을 먼저 불러오세요.')
    if (!solved || data!.parts !== parts) return setNote('부품을 불러오는 중입니다. 잠시 뒤 다시 눌러 주세요.')
    setBusy(true)
    const b = await cad.asmStep(placed()).catch(() => null)
    setBusy(false)
    if (b) { download(b, '조립품.step'); record('asm.step') } else setNote('저장하지 못했습니다. 다시 눌러 주세요.')
  }

  const pick = (r: Ref | null) => {
    if (data?.parts !== parts) return
    if (!r) return setFirst(null)
    if (!first) { setFirst(r); setNote(''); return }
    if (first.part === r.part) { setFirst(r); return }
    const fixed = (id: string) => parts.find((p) => p.id === id)!.fixed
    const [move, to] = fixed(first.part) ? [r, first] : [first, r]
    setFirst(null)
    if (list.some((c) => c.move.part === move.part && c.to.part === to.part && c.move.rim === move.rim && c.move.face === move.face && c.to.rim === to.rim && c.to.face === to.face)) return setNote('이미 맞춘 곳입니다. 다른 곳을 고르세요.')
    const l = [...list, { id: Math.random().toString(36).slice(2, 8), kind: mode, move, to }]
    const out = solve(data!.parts, data!.shape, l)
    if (out.bad.length) { record('asm.conflict', { move, to }); return setNote('이 구속은 앞에서 맞춘 것과 동시에 만족할 수 없습니다. 고른 곳이나 앞의 구속을 확인하세요.') }
    change(l); record(`asm.${mode}`, { move: name(move.part), to: name(to.part) })
  }
  const cb = useRef({ pick, mode })
  cb.current = { pick, mode }
  const choose = (m: Kind) => { setMode(m); setFirst(null); setNote('') }
  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    if (blocked || (e.key === 'Escape' && e.defaultPrevented)) return
    if (e.key === 'Escape') { setFirst(null); setResult(null); setNote('') }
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
    for (const p of data.parts) {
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
      if (s.isEmpty()) s.set(new THREE.Vector3(-40, -40, -40), new THREE.Vector3(40, 40, 40))
      const b = s.getBoundingSphere(new THREE.Sphere())
      ctl.target.copy(b.center); cam.position.copy(b.center).add(new THREE.Vector3(...(d as [number, number, number])).normalize().multiplyScalar(b.radius / Math.sin((16 * Math.PI) / 180) * 1.1)); ctl.update(); draw()
    }
    const ro = new ResizeObserver(() => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); draw() })
    ro.observe(el)
    const show = (which: 'first' | 'hover', r: Ref | null) => {
      const g = mark[which]
      g.children.slice().forEach((c: any) => { c.geometry.dispose(); c.material.dispose() }); g.clear(); g.removeFromParent()
      if (r) {
        if (r.face !== undefined) {
          const m = data.mesh[r.part], f = data.shape[r.part].flats[r.face], q = new THREE.BufferGeometry()
          q.setAttribute('position', new THREE.BufferAttribute(m.positions, 3)); q.setIndex(new THREE.BufferAttribute(m.indices.slice(f.start, f.start + f.count), 1))
          g.add(new THREE.Mesh(q, new THREE.MeshBasicMaterial({ color: which === 'first' ? 0xe07b00 : 0x1f6fd0, transparent: true, opacity: 0.55, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })))
        } else for (const k of [0, 1, 2]) { const l = line(data.shape[r.part].rims[r.rim].pts, which === 'first' ? 0xe07b00 : 0x1f6fd0); (l.material as THREE.Material).depthTest = false; l.renderOrder = 5; l.position.setComponent(k, 0.12); g.add(l) }
        G[r.part].add(g)
      }
      draw()
    }
    const find = (e: PointerEvent): Ref | null => {
      const b = renderer.domElement.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top
      const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2((x / b.width) * 2 - 1, 1 - (y / b.height) * 2), cam)
      const hit = ray.intersectObjects(meshes, false)[0], wall = hit?.distance ?? Infinity
      if (cb.current.mode !== 'insert') {
        if (!hit) return null
        const part = data.parts[meshes.indexOf(hit.object as THREE.Mesh)].id, i = hit.faceIndex! * 3
        const face = data.shape[part].flats.findIndex((f) => i >= f.start && i < f.start + f.count)
        return face < 0 ? null : { part, rim: -1, face }
      }
      let best = 10, out: Ref | null = null
      const v = new THREE.Vector3()
      for (const p of data.parts) data.shape[p.id].rims.forEach((r, i) => {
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
    renderer.domElement.addEventListener('pointerup', (e) => { held = false; if (e.button === 0 && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) cb.current.pick(find(e)) })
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
    S.current = { go, view, show, first: true, facePt: (part: string, i: number) => { const f = data.shape[part].flats[i], m = data.mesh[part], b = renderer.domElement.getBoundingClientRect(), out: number[][] = []
        for (let t = f.start; t < f.start + f.count; t += 3) { const v = new THREE.Vector3(); for (const k of [0, 1, 2]) v.add(new THREE.Vector3().fromArray(m.positions, m.indices[t + k] * 3)); v.divideScalar(3).applyMatrix4(G[part].matrixWorld).project(cam); out.push([b.left + ((v.x + 1) / 2) * b.width, b.top + ((1 - v.y) / 2) * b.height]) }
        return out }, spot: (part: string, rim: number, k = 0) => { // 자동 시험용: 모서리의 화면 좌표
      const p = data.shape[part].rims[rim].pts, v = new THREE.Vector3(p[k], p[k + 1], p[k + 2]).applyMatrix4(G[part].matrixWorld).project(cam), b = renderer.domElement.getBoundingClientRect()
      return [b.left + ((v.x + 1) / 2) * b.width, b.top + ((1 - v.y) / 2) * b.height] } }
    ;(window as any).__asm = { ...S.current, parts: data.parts, shape: data.shape, rim: Object.fromEntries(Object.entries(data.shape).map(([k, q]) => [k, q.rims])), mesh: data.mesh, find: (x: number, y: number) => find({ clientX: x, clientY: y } as PointerEvent) }
    return () => { cancelAnimationFrame(raf); ro.disconnect(); ctl.dispose(); scene.traverse((o: any) => { o.geometry?.dispose(); o.material?.dispose?.() }); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); S.current = null; delete (window as any).__asm }
  }, [data])
  useEffect(() => {
    if (!solved || !S.current) return
    const jump = S.current.first || matchMedia('(prefers-reduced-motion: reduce)').matches
    S.current.go(solved.pose, jump)
    if (S.current.first) { S.current.view([0.5, -1, 0.75]); S.current.first = false }
  }, [solved])
  useEffect(() => { S.current?.show('first', first) }, [first, data])

  const submit = () => {
    if (!data || !solved) return
    const m = misplaced(data.parts, data.shape, solved.pose, task.answer)
    setResult(m); record('grade', { pass: !m.length, wrong: m })
    if (!m.length) onPass()
  }
  return <div className="app">
    <header className="bar">
      <TitleBar title={task.title} undo={hist.past.length ? () => travel(true) : undefined} redo={hist.next.length ? () => travel(false) : undefined}>
        <button disabled={!list.length && !(task.free && parts.length)} onClick={() => { change([]); if (task.free) { setHist({ past: [], list: [], next: [] }); setAll([]) } record('reset') }}>처음부터 다시</button></TitleBar>
      <Tabs tabs={[{ text: '조립', active: true }]} />
      <div className="ribbon" role="toolbar" aria-label="조립 도구">
        <Group name="관계"><Tool id="insert" text="삽입" desc="둥근 모서리 두 개를 차례로 골라 중심축을 맞추고 면을 붙입니다. 볼트와 핀에 씁니다." active={mode === 'insert'} on={() => choose('insert')} />
          <Tool id="mate" text="메이트" desc="평평한 면 두 개를 차례로 골라 서로 맞댑니다." active={mode === 'mate'} on={() => choose('mate')} />
          <Tool id="flush" text="플러시" desc="평평한 면 두 개를 같은 쪽으로 나란히 맞춥니다. 위아래로 겹친 부품의 옆면을 맞출 때 씁니다." active={mode === 'flush'} on={() => choose('flush')} /></Group>
        <Group name="검사">{!task.free && <Tool id="submit" text="채점" desc="모든 부품이 제자리에 있는지 확인합니다." on={submit} />}
          <Tool id="clash" icon="ghost" text="간섭 검사" desc="부품끼리 서로 파고든 곳이 있는지 찾습니다. 실제로 만들면 끼워지지 않는 곳입니다." on={clash} /></Group>
        {task.free && <Group name="저장"><Tool id="asmstep" icon="save" text="조립품 저장" desc="합친 상태 그대로 STEP 파일 하나로 저장합니다." on={exportAll} /></Group>}</div></header>
    <aside className="left"><section className="browser full"><h2>모형</h2>
      <div className="node root"><Icon n="part" s={18} />{task.title.replace(/^\d+\. /, '')}</div>
      {task.free && <select className="wide" aria-label="부품 가져오기" value="" disabled={busy} onChange={(e) => { const [g, i] = e.target.value.split('.').map(Number); addPart(library[g].items[i]) }}>
        <option value="" disabled>부품 가져오기</option>{library.map((g, gi) => g.items.length > 0 && <optgroup key={g.group} label={g.group}>{g.items.map((q, i) => <option key={q.name} value={`${gi}.${i}`}>{q.name}</option>)}</optgroup>)}</select>}
      {task.free && !parts.length && <p className="empty">아직 불러온 부품이 없습니다. 위에서 하나 골라 보세요. 직접 만든 것이 없으면 기본 부품으로 연습할 수 있습니다.</p>}
      <ul className="parts">{parts.map((p) => { const mine = list.filter((c) => c.move.part === p.id)
        return <li key={p.id}><div className="node"><i style={{ background: `#${(COLORS[p.type] ?? 0x8fb0cf).toString(16)}` }} /><span>{p.name}</span><small>{p.fixed ? '고정' : mine.length ? '맞춤' : '떠 있음'}</small>{task.free && <button className="link" aria-label={`${p.name} 빼기`} onClick={() => removePart(p.id)}>빼기</button>}</div>
          {mine.map((c) => <div key={c.id} className="node mate"><Icon n={c.kind ?? 'insert'} s={16} />{KIND[c.kind ?? 'insert']}: {name(c.to.part)}<button className="link" onClick={() => { change(list.filter((q) => q.id !== c.id)); record('asm.delete') }}>지우기</button></div>)}</li> })}</ul></section></aside>
    <main><div className="viewer" ref={host}><ViewNav nav={nav} onView={(d) => S.current?.view(d)} /></div>
      <p className="tip">{!data || busy ? '계산하는 중' : !parts.length ? '왼쪽에서 부품을 불러오세요' : first ? `${name(first.part)}을(를) 골랐습니다. 맞출 상대의 ${mode === 'insert' ? '둥근 모서리를' : '평평한 면을'} 클릭하세요 · Esc로 취소` : `움직일 부품의 ${mode === 'insert' ? '둥근 모서리를' : '평평한 면을'} 클릭하세요`}</p>
      {note && <div className={result ? 'note up' : 'note'} role="status">{note}<button className="link" onClick={() => setNote('')}>닫기</button></div>}
      {result && <div className={`result ${result.length ? 'fail' : 'pass'}`} role="status" data-testid="result"><b>{result.length ? '아직 다릅니다' : '통과했습니다'}</b>
        <p>{result.length ? `제자리에 없는 부품: ${result.join(', ')}` : '모든 부품이 제자리에 맞습니다.'}</p><div>{!result.length && next}<button className="link" onClick={() => setResult(null)}>닫기</button></div></div>}</main>
    <aside className="right"><h2>과제</h2>{picker}<p className="goal">{task.goal}</p><ul className="dims">{task.dims.map((d) => <li key={d}>{d}</li>)}</ul>
      <ol className="steps plain">{task.steps.map((s) => <li key={s}>{s}</li>)}</ol>
      {hints > 0 && <ul className="hints">{task.hints.slice(0, hints).map((h) => <li key={h}>{h}</li>)}</ul>}
      {hints < task.hints.length && <button className="link" onClick={() => { setHints(hints + 1); record('hint', hints + 1) }}>힌트 보기 ({hints}/{task.hints.length})</button>}
      <p className="sub">Inventor에서는 이 작업을 조립 파일(.iam)의 [구속조건]에서 메이트, 플러시, 삽입으로 합니다.</p></aside>
    <footer><span>휠 누르고 끌기: 화면 이동 · 왼쪽 버튼 끌기: 회전 · 휠: 확대</span></footer>
  </div>
}
