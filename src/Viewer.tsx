import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { Doc, MeshData, PlaneName } from './types.ts'
import { FRAMES, to3 } from './frames.ts'
import { outline } from './geom.ts'
import { syncNav, ViewNav } from './ViewNav.tsx'

export type PickedFace = { plane: PlaneName; offset: number; dir: 1 | -1; faceId: number; u: number; v: number }
export type Grow = { mesh: MeshData; axis: 0 | 1 | 2; at: number; cut: boolean; spin?: boolean }
type Props = {
  mesh: MeshData | null; ghost?: MeshData | null; sketches?: Doc; picked?: PickedFace | null
  onPick?: (f: PickedFace | null, reason?: 'curved' | 'slanted') => void; mini?: boolean; fitKey?: string
  edges?: number[][]; onEdge?: (mid: number[]) => void
  /** 방금 추가한 작업의 덩어리. 평면에서 자라나는 모습을 보여 줍니다. */
  grow?: Grow | null
}
const geo = (m: MeshData) => {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3))
  g.setIndex(new THREE.BufferAttribute(m.indices, 1))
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

export function Viewer({ mesh, ghost, sketches, picked, onPick, mini, fitKey, edges, onEdge, grow }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const S = useRef<any>(null), nav = useRef<HTMLDivElement>(null)
  const latest = useRef({ mesh, onPick, onEdge })
  latest.current = { mesh, onPick, onEdge }

  useEffect(() => {
    const el = host.current!
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    el.append(renderer.domElement)
    const scene = new THREE.Scene()
    const cam = new THREE.PerspectiveCamera(32, 1, 1, 8000)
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
    const body = new THREE.Group(), over = new THREE.Group(), sk = new THREE.Group(), hl = new THREE.Group(), el2 = new THREE.Group(), gr = new THREE.Group()
    scene.add(body, over, sk, hl, el2, gr)
    const ctl = new OrbitControls(cam, renderer.domElement)
    ctl.enableDamping = false
    // Inventor처럼: 휠 누르고 끌기 = 이동, Shift+휠 누르기 = 회전, 휠 굴리기 = 확대
    ctl.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }
    const noScroll = (e: MouseEvent) => { if (e.button === 1) e.preventDefault() }
    renderer.domElement.addEventListener('mousedown', noScroll)
    if (mini) { ctl.enableZoom = false; ctl.enablePan = false }
    const draw = () => { renderer.render(scene, cam); syncNav(nav.current, cam) }
    ctl.addEventListener('change', draw)
    const ro = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = el
      if (!w || !h) return
      renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); draw()
    })
    ro.observe(el)
    const view = (d: [number, number, number], obj: THREE.Object3D = body) => {
      const box = new THREE.Box3().setFromObject(obj)
      if (box.isEmpty()) box.set(new THREE.Vector3(-40, -40, 0), new THREE.Vector3(40, 40, 30))
      const s = box.getBoundingSphere(new THREE.Sphere())
      const dist = (s.radius / Math.sin((cam.fov / 2) * Math.PI / 180)) * (mini ? 1.05 : 1.45) / Math.min(1, cam.aspect || 1)
      ctl.target.copy(s.center)
      cam.position.copy(s.center).add(new THREE.Vector3(...d).normalize().multiplyScalar(dist))
      ctl.update(); draw()
    }
    /** 커서에서 7픽셀 안쪽의, 가려지지 않은 모서리 */
    const edgeAt = (m: MeshData, x: number, y: number, w: number, h: number, wall: number) => {
      let best = 7, mid: number[] | null = null
      const v = new THREE.Vector3()
      const px = (i: number) => { v.set(m.edges[i * 3], m.edges[i * 3 + 1], m.edges[i * 3 + 2]); const far = v.distanceTo(cam.position); v.project(cam); return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h, far] }
      for (const g of m.edgeGroups) for (let i = g.start; i < g.start + g.count; i += 2) {
        const a = px(i), b = px(i + 1), dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy
        const t = L2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L2)) : 0
        const gap = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y), far = a[2] + (b[2] - a[2]) * t
        if (gap < best && far < wall * 1.02) { best = gap; mid = g.mid }
      }
      return mid
    }
    let down = [0, 0]
    const onDown = (e: PointerEvent) => { down = [e.clientX, e.clientY] }
    const onUp = (e: PointerEvent) => {
      const { mesh: m, onPick: cb } = latest.current
      if (!cb || e.button !== 0 || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return
      const r = renderer.domElement.getBoundingClientRect()
      const ray = new THREE.Raycaster()
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), cam)
      const solid = body.children.find((o) => (o as THREE.Mesh).isMesh)
      const hit = solid && ray.intersectObject(solid, false)[0]
      const eg = latest.current.onEdge && m && edgeAt(m, e.clientX - r.left, e.clientY - r.top, r.width, r.height, hit ? hit.distance : Infinity)
      if (eg) return latest.current.onEdge!(eg)
      if (!hit || !m) return cb(null)
      const g = m.faceGroups.find((q) => hit.faceIndex! * 3 >= q.start && hit.faceIndex! * 3 < q.start + q.count)!
      const n = hit.face!.normal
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
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointerup', onUp)
    S.current = { body, over, sk, hl, el2, gr, draw, view }
    return () => { ro.disconnect(); ctl.dispose(); wipe(scene); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); S.current = null }
  }, [mini])

  useEffect(() => {
    const { body, draw, view } = S.current
    const first = !body.children.length
    wipe(body)
    if (mesh) {
      body.add(new THREE.Mesh(geo(mesh), new THREE.MeshStandardMaterial({
        color: mini ? 0xd9b25f : 0x8fb0cf, roughness: 0.62, metalness: 0.08, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
      })), lines(mesh.edges, 0x1c2a38))
      if (first) view([0.62, -1, 0.72])
    }
    draw()
  }, [mesh, mini])

  useEffect(() => { S.current.view([0.62, -1, 0.72]) }, [fitKey])

  useEffect(() => {
    const { over, draw } = S.current
    wipe(over)
    if (ghost) over.add(new THREE.Mesh(geo(ghost), new THREE.MeshBasicMaterial({ color: 0xd99a1c, transparent: true, opacity: 0.16, depthWrite: false })), lines(ghost.edges, 0xb87708, 0.85))
    // 학습자가 어디서 그리기 시작했든 정답을 같은 모서리에 맞춰 겹칩니다
    const min = (m: MeshData) => [0, 1, 2].map((k) => { let v = Infinity; for (let i = k; i < m.positions.length; i += 3) v = Math.min(v, m.positions[i]); return v })
    if (ghost && mesh) { const a = min(mesh), b = min(ghost); over.position.set(a[0] - b[0], a[1] - b[1], a[2] - b[2]) } else over.position.set(0, 0, 0)
    draw()
  }, [ghost, mesh])

  useEffect(() => {
    const { sk, draw } = S.current
    wipe(sk)
    for (const f of sketches ?? []) {
      if (f.type !== 'sketch') continue
      const p: number[] = []
      for (const e of f.entities) {
        const q = outline(e), o = e.kind === 'line' && !e.closed ? q : [...q, q[0]]
        for (let i = 1; i < o.length; i++) p.push(...to3(f.plane, f.offset + 0.05 * f.dir, ...o[i - 1]), ...to3(f.plane, f.offset + 0.05 * f.dir, ...o[i]))
      }
      if (p.length) sk.add(lines(p, 0x1f5fa8))
    }
    draw()
  }, [sketches])

  useEffect(() => {
    const { hl, draw } = S.current
    wipe(hl)
    const g = picked && mesh?.faceGroups.find((q) => q.faceId === picked.faceId)
    if (g && mesh) {
      const b = geo({ ...mesh, indices: mesh.indices.slice(g.start, g.start + g.count) })
      hl.add(new THREE.Mesh(b, new THREE.MeshBasicMaterial({ color: 0x1f6fd0, transparent: true, opacity: 0.55, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })))
    }
    draw()
  }, [picked, mesh])

  useEffect(() => {
    const { el2, draw } = S.current
    wipe(el2)
    const p: number[] = []
    for (const mid of edges ?? []) {
      const g = mesh?.edgeGroups.find((q) => Math.hypot(...q.mid.map((v, i) => v - mid[i])) < 0.02)
      if (g && mesh) p.push(...mesh.edges.slice(g.start * 3, (g.start + g.count) * 3))
    }
    if (p.length) for (const k of [0, 1, 2]) { // 선 굵기를 못 바꾸므로 살짝 겹쳐 굵게 보이게 합니다
      const l = lines(p, 0xe07b00); l.renderOrder = 5; (l.material as THREE.Material).depthTest = false
      l.position.setComponent(k, 0.12); el2.add(l)
    }
    draw()
  }, [edges, mesh])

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
      {!mini && <ViewNav nav={nav} onView={(d) => S.current.view(d)} />}
    </div>
  )
}
