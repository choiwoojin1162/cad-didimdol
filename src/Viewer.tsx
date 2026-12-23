import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { Doc, FaceRef, MeshData, PlaneName } from './types.ts'
import { FRAMES, to3 } from './frames.ts'
import { strokes } from './sketch/regions.ts'
import type { Pick3 } from './measure.ts'
import { syncNav, ViewNav } from './ViewNav.tsx'

export type PickedFace = { plane: PlaneName; offset: number; dir: 1 | -1; faceId: number; u: number; v: number }
export type Grow = { mesh: MeshData; axis: 0 | 1 | 2; at: number; cut: boolean; spin?: boolean }
/** 화면에 보일 평면. id가 있으면 작업평면, 없으면 원점 평면 */
export type PlaneView = { id?: string; name: string; ref: FaceRef; c: [number, number]; r: number; on?: boolean }
export type Handle = { id: string; from: [number, number, number]; dir: [number, number, number]; value: number }
type Props = {
  mesh: MeshData | null; ghost?: MeshData | null; /** 정답을 맞춰 겹칠 온전한 몸체(단면을 보는 동안 mesh는 잘려 있습니다) */ base?: MeshData | null; sketches?: Doc; picked?: PickedFace | null
  onPick?: (f: PickedFace | null, reason?: 'curved' | 'slanted') => void; mini?: boolean; fitKey?: string
  edges?: number[][]; onEdge?: (mid: number[]) => void; planes?: PlaneView[]; onPlane?: (p: PlaneView) => void
  /** 방금 추가한 작업의 덩어리. 평면에서 자라나는 모습을 보여 줍니다. */ grow?: Grow | null
  /** 측정할 때 고른 것들 */ picks?: Pick3[]; onMeasure?: (p: Pick3 | null) => void
  /** 끌어서 거리를 바꾸는 화살표 */ handle?: Handle | null; onHandle?: (v: number) => void
  /** 단면의 자른 면을 칠합니다 */ cap?: { plane: PlaneName; at: number } | null; onMenu?: (x: number, y: number) => void; com?: number[] | null
}
const geo = (m: MeshData, indices = m.indices) => {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3))
  g.setIndex(new THREE.BufferAttribute(indices, 1))
  return g
}
const lines = (p: ArrayLike<number>, color: number, opacity = 1) => {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(Array.from(p), 3))
  return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }))
}
const wipe = (g: THREE.Object3D) => {
  g.traverse((o: any) => { o.geometry?.dispose(); o.material?.dispose?.() })
  g.clear()
}
const paint = (m: MeshData, i: number, color: number, opacity: number) => { const f = m.faceGroups[i]; return new THREE.Mesh(geo(m, m.indices.slice(f.start, f.start + f.count)), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })) }
/** 선 굵기를 못 바꾸므로 살짝 겹쳐 굵게 보이게 합니다 */
const bold = (to: THREE.Group, p: ArrayLike<number>, color: number) => { for (const k of [0, 1, 2]) { const l = lines(p, color); l.renderOrder = 5; (l.material as THREE.Material).depthTest = false; l.position.setComponent(k, 0.12); to.add(l) } }
const edgePts = (m: MeshData, i: number) => { const g = m.edgeGroups[i]; return m.edges.slice(g.start * 3, (g.start + g.count) * 3) }
export const LOOKS = { full: '음영과 모서리', glass: '비쳐 보이게', wire: '선만' } as const

export function Viewer(props: Props) {
  const { mesh, ghost, base, sketches, picked, mini, fitKey, edges, grow, planes, picks, handle, cap, com } = props
  const host = useRef<HTMLDivElement>(null), S = useRef<any>(null), nav = useRef<HTMLDivElement>(null), latest = useRef(props)
  latest.current = props
  const [look, setLook] = useState<keyof typeof LOOKS>('full')

  useEffect(() => {
    const el = host.current!
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    el.append(renderer.domElement)
    const scene = new THREE.Scene(), cv = renderer.domElement
    // CAD는 원근 없이(직교) 봅니다. 같은 길이가 멀리 있어도 같은 길이로 보입니다.
    const FAR = 5000, cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, FAR * 2)
    cam.up.set(0, 0, 1)
    cam.position.set(120, -190, 140)
    scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa6b2, 2.1))
    const sun = new THREE.DirectionalLight(0xffffff, 1.6)
    sun.position.set(80, -140, 220)
    scene.add(sun)
    if (!mini) {
      const grid = new THREE.GridHelper(200, 20, 0xaab4be, 0xd5dbe1)
      grid.rotation.x = Math.PI / 2
      grid.position.z = -0.05
      scene.add(grid, lines([0, 0, 0, 100, 0, 0], 0xc8402f), lines([0, 0, 0, 0, 100, 0], 0x3d8b40), lines([0, 0, 0, 0, 0, 100], 0x2563b8))
    }
    const G = Object.fromEntries(['body', 'over', 'sk', 'hl', 'el2', 'gr', 'pl', 'hov', 'ms', 'arrow'].map((n) => { const g = new THREE.Group(); scene.add(g); return [n, g] })) as Record<string, THREE.Group>
    const { body, pl, hov, arrow } = G
    const ctl = new OrbitControls(cam, cv)
    ctl.enableDamping = false
    // Inventor처럼: 휠 누르고 끌기 = 이동, Shift+휠 누르기 = 회전, 휠 굴리기 = 확대
    ctl.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }
    const noScroll = (e: MouseEvent) => { if (e.button === 1) e.preventDefault() }
    cv.addEventListener('mousedown', noScroll)
    if (mini) { ctl.enableZoom = false; ctl.enablePan = false }
    let w = 1, h = 1
    /** 화면에서 늘 같은 크기로 보이게 하는 화살표 */
    const size = () => { const s = 1 / cam.zoom; for (const a of arrow.children) a.scale.setScalar(s) }
    const draw = () => { size(); renderer.render(scene, cam); syncNav(nav.current, cam) }
    ctl.addEventListener('change', draw)
    const ro = new ResizeObserver(() => {
      if (!el.clientWidth || !el.clientHeight) return
      const old = Math.min(w, h); w = el.clientWidth; h = el.clientHeight
      renderer.setSize(w, h); Object.assign(cam, { left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2 }); if (old > 1) cam.zoom *= Math.min(w, h) / old; cam.updateProjectionMatrix(); draw()
    })
    ro.observe(el)
    const view = (d: [number, number, number], obj: THREE.Object3D = body) => {
      if (el.clientWidth && w === 1) { w = el.clientWidth; h = el.clientHeight; Object.assign(cam, { left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2 }) }
      const box = new THREE.Box3().setFromObject(obj)
      if (box.isEmpty()) box.set(new THREE.Vector3(-40, -40, 0), new THREE.Vector3(40, 40, 30))
      const s = box.getBoundingSphere(new THREE.Sphere())
      cam.zoom = Math.min(w, h) / (2 * s.radius * (mini ? 1.05 : 1.45)); cam.updateProjectionMatrix()
      ctl.target.copy(s.center)
      cam.position.copy(s.center).add(new THREE.Vector3(...d).normalize().multiplyScalar(FAR))
      ctl.update(); draw()
    }
    const ray = new THREE.Raycaster(), v3 = new THREE.Vector3(), look = new THREE.Vector3()
    const cast = (e: { clientX: number; clientY: number }) => { const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; ray.setFromCamera(new THREE.Vector2((x / r.width) * 2 - 1, -(y / r.height) * 2 + 1), cam); return [x, y] }
    /** 커서에서 7픽셀 안쪽의, 가려지지 않은 모서리 */
    const edgeAt = (m: MeshData, x: number, y: number, wall: number) => {
      let best = 7, hit = -1
      cam.getWorldDirection(look)
      const px = (i: number) => { v3.set(m.edges[i * 3], m.edges[i * 3 + 1], m.edges[i * 3 + 2]); const far = v3.clone().sub(cam.position).dot(look); v3.project(cam); return [((v3.x + 1) / 2) * w, ((1 - v3.y) / 2) * h, far] }
      m.edgeGroups.forEach((g, k) => { for (let i = g.start; i < g.start + g.count; i += 2) {
        const a = px(i), b = px(i + 1), dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy
        const t = L2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L2)) : 0
        const gap = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y), far = a[2] + (b[2] - a[2]) * t
        if (gap < best && far < wall + 3 / cam.zoom + 0.5) { best = gap; hit = k }
      } })
      return hit
    }
    const solid = () => body.children.find((o) => (o as THREE.Mesh).isMesh)
    const under = (e: { clientX: number; clientY: number }) => {
      const { mesh: m, onEdge, onMeasure } = latest.current, [x, y] = cast(e), s = solid(), hit = m && s ? ray.intersectObject(s, false)[0] : undefined
      const eg = m && (onEdge || onMeasure) ? edgeAt(m, x, y, hit ? hit.distance : Infinity) : -1
      const plane = latest.current.onPlane && ray.intersectObjects(pl.children.filter((o) => (o as THREE.Mesh).isMesh), false)[0]
      return { m, hit, eg, face: hit && m ? m.faceGroups.findIndex((q) => hit.faceIndex! * 3 >= q.start && hit.faceIndex! * 3 < q.start + q.count) : -1, plane: plane && (!hit || plane.distance < hit.distance - 1e-3) ? (plane.object.userData.p as PlaneView) : null }
    }
    let down = [0, 0], pull: { h: Handle; t0: number } | null = null
    /** 커서가 화살표 축의 어디쯤을 가리키는지 */
    const along = (e: PointerEvent, k: Handle) => { cast(e); const u = new THREE.Vector3(...k.dir), d = ray.ray.direction, p = new THREE.Vector3(...k.from).sub(ray.ray.origin), b = u.dot(d), den = 1 - b * b; return den < 1e-4 ? null : (b * p.dot(d) - p.dot(u)) / den }
    const onDown = (e: PointerEvent) => {
      down = [e.clientX, e.clientY]
      const k = latest.current.handle
      if (e.button || !k || !arrow.children.length) return
      cast(e)
      if (!ray.intersectObjects(arrow.children, true).length) return
      const t = along(e, k)
      if (t === null) return
      pull = { h: k, t0: t }; ctl.enabled = false; cv.setPointerCapture(e.pointerId); cv.style.cursor = 'grabbing'
    }
    const letGo = () => { if (!pull) return; pull = null; ctl.enabled = true; cv.style.cursor = '' }
    let queued = 0
    const onMove = (e: PointerEvent) => {
      if (pull && !e.buttons) letGo()
      if (pull) { const t = along(e, pull.h); if (t !== null) latest.current.onHandle?.(Math.max(1, Math.round(pull.h.value + t - pull.t0))); return }
      if (mini || e.buttons || queued) return
      queued = requestAnimationFrame(() => {
        queued = 0
        if (!S.current) return
        const q = under(e), key = q.plane ? `p${q.plane.name}` : q.eg >= 0 ? `e${q.eg}` : q.face >= 0 && latest.current.onPick ? `f${q.face}` : ''
        if (hov.userData.key === key && hov.userData.m === q.m) return
        wipe(hov); hov.userData = { key, m: q.m }; cv.style.cursor = key ? 'pointer' : ''
        if (key[0] === 'e') bold(hov, edgePts(q.m!, q.eg), 0x2a86e0); else if (key[0] === 'f') hov.add(paint(q.m!, q.face, 0x5aa6ea, 0.28)); else if (key[0] === 'p') { const o = pl.children.find((c) => c.userData.p === q.plane && (c as THREE.Mesh).isMesh) as THREE.Mesh, c = new THREE.Mesh(o.geometry.clone(), new THREE.MeshBasicMaterial({ color: 0x2a86e0, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false })); c.matrixAutoUpdate = false; c.matrix.copy(o.matrix); hov.add(c) }
        draw()
      })
    }
    const onUp = (e: PointerEvent) => {
      if (pull) return letGo()
      const { onPick: cb, onMeasure, onEdge, onPlane, onMenu } = latest.current
      if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return
      if (e.button === 2) return onMenu?.(e.clientX, e.clientY)
      if (!cb || e.button !== 0) return
      const { m, hit, eg, face, plane } = under(e)
      if (onMeasure) return onMeasure(eg >= 0 ? { kind: 'edge', i: eg, at: m!.edgeGroups[eg].mid } : face >= 0 ? { kind: 'face', i: face, at: hit!.point.toArray() } : null)
      if (plane) return onPlane!(plane)
      if (eg >= 0 && onEdge) return onEdge(m!.edgeGroups[eg].mid)
      if (!hit || !m || face < 0) return cb(null)
      const g = m.faceGroups[face], n = hit.face!.normal
      for (let i = g.start; i < g.start + g.count; i++) {
        const k = m.indices[i] * 3
        if (n.x * m.normals[k] + n.y * m.normals[k + 1] + n.z * m.normals[k + 2] < 0.9999) return cb(null, 'curved')
      }
      for (const p of Object.keys(FRAMES) as PlaneName[]) {
        const N = new THREE.Vector3(...FRAMES[p].n), dot = N.dot(n)
        if (Math.abs(dot) > 0.9999)
          return cb({ plane: p, offset: Math.round(N.dot(hit.point) * 1000) / 1000, dir: dot > 0 ? 1 : -1, faceId: g.faceId, u: hit.point.dot(new THREE.Vector3(...FRAMES[p].x)), v: hit.point.dot(new THREE.Vector3(...FRAMES[p].y)) })
      }
      cb(null, 'slanted')
    }
    const leave = () => { if (hov.children.length) { wipe(hov); hov.userData = {}; draw() } }
    const noMenu = (e: Event) => e.preventDefault()
    cv.addEventListener('pointerdown', onDown, true); cv.addEventListener('pointerup', onUp); cv.addEventListener('pointercancel', letGo); cv.addEventListener('pointermove', onMove); cv.addEventListener('pointerleave', leave); cv.addEventListener('contextmenu', noMenu)
    S.current = { ...G, draw, view, cam }
    if (!mini) (window as any).__view = { px: (p: number[]) => { const r = cv.getBoundingClientRect(), q = new THREE.Vector3(...p).project(cam); return [r.left + ((q.x + 1) / 2) * r.width, r.top + ((1 - q.y) / 2) * r.height] }, grip: () => { const o = arrow.children[0]; if (!o) return null; const v = o.localToWorld(new THREE.Vector3(0, 40, 0)); return (window as any).__view.px(v.toArray()) } } // 자동 시험용
    return () => { cancelAnimationFrame(queued); ro.disconnect(); ctl.dispose(); wipe(scene); renderer.dispose(); renderer.forceContextLoss(); cv.remove(); S.current = null }
  }, [mini])

  useEffect(() => {
    const { body, hov, draw, view } = S.current
    const first = !body.userData.had
    wipe(body); wipe(hov); hov.userData = {}
    if (mesh) {
      const mat = new THREE.MeshStandardMaterial({ color: mini ? 0xd9b25f : 0x8fb0cf, roughness: 0.62, metalness: 0.08, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, ...(look === 'glass' ? { transparent: true, opacity: 0.35, depthWrite: false } : {}) })
      const m = new THREE.Mesh(geo(mesh), mat); mat.visible = look !== 'wire'
      body.add(m, lines(mesh.edges, 0x1c2a38))
      if (cap) { // 잘린 단면은 빗금 대신 주황으로 칠합니다
        const N = FRAMES[cap.plane].n
        mesh.faceGroups.forEach((f, i) => { if (f.n && Math.abs(f.n[0] * N[0] + f.n[1] * N[1] + f.n[2] * N[2]) > 0.999 && Math.abs(f.c[0] * N[0] + f.c[1] * N[1] + f.c[2] * N[2] - cap.at) < 2e-3) body.add(paint(mesh, i, 0xe39a3b, 0.9)) })
      }
      body.userData.had = true
      if (first) view([0.62, -1, 0.72])
    } else body.userData.had = false
    draw()
  }, [mesh, mini, look, cap])

  useEffect(() => { S.current.view([0.62, -1, 0.72]) }, [fitKey])

  useEffect(() => {
    const { over, draw } = S.current
    wipe(over)
    if (ghost) over.add(new THREE.Mesh(geo(ghost), new THREE.MeshBasicMaterial({ color: 0xd99a1c, transparent: true, opacity: 0.16, depthWrite: false })), lines(ghost.edges, 0xb87708, 0.85))
    // 학습자가 어디서 그리기 시작했든 정답을 같은 모서리에 맞춰 겹칩니다
    const min = (m: MeshData) => [0, 1, 2].map((k) => { let v = Infinity; for (let i = k; i < m.positions.length; i += 3) v = Math.min(v, m.positions[i]); return v })
    const whole = base ?? mesh; if (ghost && whole) { const a = min(whole), b = min(ghost); over.position.set(a[0] - b[0], a[1] - b[1], a[2] - b[2]) } else over.position.set(0, 0, 0)
    draw()
  }, [ghost, base ?? mesh])

  useEffect(() => {
    const { sk, draw } = S.current
    wipe(sk)
    for (const f of sketches ?? []) {
      if (f.type !== 'sketch') continue
      const p: number[] = []
      for (const o of strokes(f.geo)) for (let i = 1; i < o.length; i++) p.push(...to3(f.plane, f.offset + 0.05 * f.dir, ...o[i - 1]), ...to3(f.plane, f.offset + 0.05 * f.dir, ...o[i]))
      if (p.length) sk.add(lines(p, 0x1f5fa8))
    }
    draw()
  }, [sketches])

  useEffect(() => {
    const { hl, draw } = S.current
    wipe(hl)
    const g = picked && mesh ? mesh.faceGroups.findIndex((q) => q.faceId === picked.faceId) : -1
    if (g >= 0) hl.add(paint(mesh!, g, 0x1f6fd0, 0.55))
    draw()
  }, [picked, mesh])

  useEffect(() => {
    const { el2, draw } = S.current
    wipe(el2)
    const p: number[] = []
    for (const mid of edges ?? []) { const i = mesh?.edgeGroups.findIndex((q) => Math.hypot(...q.mid.map((v, k) => v - mid[k])) < 0.02) ?? -1; if (i >= 0) p.push(...edgePts(mesh!, i)) }
    if (p.length) bold(el2, p, 0xe07b00)
    draw()
  }, [edges, mesh])

  useEffect(() => {
    const { ms, draw } = S.current
    wipe(ms)
    if (mesh) for (const p of picks ?? []) { if (p.kind === 'face' && mesh.faceGroups[p.i]) ms.add(paint(mesh, p.i, 0xe07b00, 0.45)); else if (p.kind === 'edge' && mesh.edgeGroups[p.i]) bold(ms, edgePts(mesh, p.i), 0xe07b00) }
    if (com) { const l = 8; bold(ms, [com[0] - l, com[1], com[2], com[0] + l, com[1], com[2], com[0], com[1] - l, com[2], com[0], com[1] + l, com[2], com[0], com[1], com[2] - l, com[0], com[1], com[2] + l], 0xc22f86) }
    draw()
  }, [picks, mesh, com])

  useEffect(() => {
    const { pl, draw } = S.current
    wipe(pl)
    for (const p of planes ?? []) {
      const [u, v] = p.c, s = p.r, at = (a: number, b: number) => to3(p.ref.plane, p.ref.offset, u + a * s, v + b * s), q = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(q.flat(), 3)); g.setIndex([0, 1, 2, 0, 2, 3])
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xe8a63a, transparent: true, opacity: p.on ? 0.3 : 0.13, side: THREE.DoubleSide, depthWrite: false })); m.userData.p = p
      pl.add(m, lines([0, 1, 1, 2, 2, 3, 3, 0].flatMap((i) => q[i]), 0xb87708))
    }
    draw()
  }, [planes])

  useEffect(() => {
    const { arrow, draw } = S.current
    wipe(arrow)
    if (handle) {
      const a = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ color: 0xf0a020, depthTest: false }), rod = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 34, 10), mat), tip = new THREE.Mesh(new THREE.ConeGeometry(9, 20, 16), mat.clone()), grab = new THREE.Mesh(new THREE.CylinderGeometry(13, 13, 62, 8), new THREE.MeshBasicMaterial({ visible: false }))
      rod.position.y = 17; tip.position.y = 44; grab.position.y = 30; rod.renderOrder = tip.renderOrder = 9
      a.add(rod, tip, grab); a.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...handle.dir)); a.position.set(...handle.from); arrow.add(a)
    }
    draw()
  }, [handle?.id, handle?.from.join(), handle?.dir.join()])

  useEffect(() => {
    const { gr, draw } = S.current
    wipe(gr)
    if (!grow || matchMedia('(prefers-reduced-motion: reduce)').matches) return draw()
    gr.add(new THREE.Mesh(geo(grow.mesh), new THREE.MeshBasicMaterial({ color: grow.cut ? 0xc8402f : 0x1f6fd0, transparent: true, opacity: 0.45, depthWrite: false })), lines(grow.mesh.edges, grow.cut ? 0xb3392a : 0x1f5fa8))
    let raf = 0
    const t0 = performance.now()
    const tick = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - t0) / 900)), s = Math.max(0.001, 1 - (1 - k) ** 3)
      gr.scale.set(1, 1, 1); gr.position.set(0, 0, 0)
      if (!grow.spin) { gr.scale.setComponent(grow.axis, s); gr.position.setComponent(grow.axis, (1 - s) * grow.at) }
      if (t - t0 > 1200) { wipe(gr); return draw() }
      draw(); raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); if (S.current) wipe(gr) }
  }, [grow])

  return (
    <div className="viewer" ref={host}>
      {!mini && <ViewNav nav={nav} onView={(d) => S.current.view(d)}><select aria-label="보이는 방식" value={look} onChange={(e) => setLook(e.target.value as keyof typeof LOOKS)}>{Object.entries(LOOKS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></ViewNav>}
    </div>
  )
}
