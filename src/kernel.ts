// CAD 커널: 피처 목록(JSON) -> 형상. 웹 워커와 Node 시험이 같은 파일을 씁니다.
import {
  draw, drawCircle, drawProjection, exportSTEP, genericSweep, importSTEP, makeBaseBox, makePlane, measureArea, measureShapeVolumeProperties, measureVolume,
} from 'replicad'
import type { Drawing, Shape3D } from 'replicad'
import type {
  BuildResult, Doc, EdgeFeature, ErrorCode, ExtrudeFeature, FaceRef, HoleFeature, LoftFeature, ShellFeature, FeatureError, GradeResult, MeshData, Metrics, MirrorFeature, PatternFeature, PlaneName, RevolveFeature, SketchFeature, SweepFeature, Views,
} from './types.ts'
import { active, ends, resolve } from './doc.ts'
import { FRAMES, to3 } from './frames.ts'
import { look } from './sketch/geo.ts'
import { flat, regions, type Loop } from './sketch/regions.ts'
import type { Pt } from './types.ts'

class CadError extends Error {
  code: ErrorCode
  constructor(code: ErrorCode) { super(code); this.code = code }
}

const FAR = 2000
const pos = (n: number) => Number.isFinite(n) && n > 0

// ---------- 스케치 ----------
const loopDrawing = (l: Loop): Drawing => {
  if (l.circle) return drawCircle(l.circle.r).translate(...l.circle.c)
  const pen = draw(l.start)
  l.steps.forEach((s, i) => { if (s.via) pen.threePointsArcTo(s.to, s.via); else if (i < l.steps.length - 1) pen.lineTo(s.to) })
  return pen.close()
}
/** 고른 영역(없으면 저절로 고른 영역)의 바깥 둘레와 구멍. 겹치거나 맞닿은 영역은 하나로 합쳐져 있습니다. */
function shapesOf(sk: SketchFeature, pick?: string[]) {
  if (!sk.geo.cur.some((c) => !c.aux)) throw new CadError('SKETCH_EMPTY')
  const f = regions(sk.geo)
  if (!f.regions.length) throw new CadError('SKETCH_OPEN')
  const out = f.outline(pick ?? null)
  if (!out.length || pick?.some((k) => !f.regions.some((r) => r.key === k))) throw new CadError('PICK_LOST')
  return out
}
export function profile(sk: SketchFeature, pick?: string[]): Drawing {
  const parts = shapesOf(sk, pick).map((o) => o.holes.reduce((d, h) => d.cut(loopDrawing(h)), loopDrawing(o.outer)))
  return parts.reduce((a, b) => a.fuse(b))
}

// ---------- 형상 만들기 ----------
/** 패턴과 대칭이 다시 쓰도록, 작업마다 더하거나 뺀 덩어리를 기억합니다. */
type Op = 'add' | 'cut' | 'int'
type Tools = { shapes: Shape3D[]; op: Op; plane: PlaneName }
type P3 = [number, number, number]
const whole = (n: number) => Number.isInteger(n) && n >= 1 && n <= 60
const vec = (n: readonly number[], k: number) => n.map((v) => v * k) as P3

function extrudeTool(f: ExtrudeFeature, sk: SketchFeature): Shape3D {
  const d = profile(sk, f.pick)
  if (f.op === 'cut' && f.through) return d.sketchOnPlane(sk.plane, sk.offset - FAR / 2).extrude(FAR) as Shape3D
  if (!f.to && !pos(f.distance)) throw new CadError('BAD_VALUE')
  if (f.back !== undefined && !(f.back >= 0)) throw new CadError('BAD_VALUE')
  if (f.to && f.to.plane !== sk.plane) throw new CadError('TO_BAD')
  const { start, end } = ends(f, sk), h = end - start
  if (Math.abs(h) < 1e-6) throw new CadError('TO_BAD')
  const s = d.sketchOnPlane(sk.plane, start).extrude(h) as Shape3D
  if (!f.taper) return s
  if (!(Math.abs(f.taper) < 60)) throw new CadError('BAD_VALUE')
  const N = FRAMES[sk.plane].n
  /** 둘레 하나를 기울여 세웁니다. 구멍의 벽은 반대로 기웁니다. */
  const lean = (l: Loop, deg: number): Shape3D => {
    if (l.circle) { // 원은 원뿔대로 바로 만듭니다
      const ring = (z: number) => { const r = l.circle!.r + Math.abs(z - sk.offset) * Math.sign((z - sk.offset) * h) * Math.tan((deg * Math.PI) / 180); if (r < 1e-3) throw 0; return drawCircle(r).translate(...l.circle!.c).sketchOnPlane(sk.plane, z) as any }
      return ring(start).loftWith(ring(end), { ruled: true }) as Shape3D
    }
    const wall = loopDrawing(l).sketchOnPlane(sk.plane, start).extrude(h) as Shape3D
    // 커널의 각도는 안쪽으로 기우는 쪽이 양수입니다
    return wall.draft(-deg * Math.sign(h), (q) => q.when(({ element }) => { const n = (element as any).normalAt().toTuple(); return (element as any).geomType !== 'PLANE' || Math.abs(n[0] * N[0] + n[1] * N[1] + n[2] * N[2]) < 1e-4 }), makePlane(sk.plane, sk.offset)) as Shape3D
  }
  try {
    const out = shapesOf(sk, f.pick).map((o) => o.holes.reduce((b, l) => b.cut(lean(l, -f.taper!)) as Shape3D, lean(o.outer, f.taper!))).reduce((a, b) => a.fuse(b) as Shape3D)
    const v = measureVolume(out)
    if (!(v > 0) || Math.abs(v - measureVolume(s)) < 1e-6) throw 0
    return out
  } catch { throw new CadError('TAPER_BAD') }
}
function revolveTool(f: RevolveFeature, sk: SketchFeature): Shape3D {
  if (!(f.angle > 0 && f.angle <= 360)) throw new CadError('BAD_VALUE')
  const L = look(sk.geo), id = f.axis === 'V' ? 'Y' : f.axis === 'H' ? 'X' : f.axis, c = L.has(id) ? L.c(id) : null
  if (c?.kind !== 'line') throw new CadError('REVOLVE_AXIS_CROSS')
  const a = L.p(c.a), b = L.p(c.b), u: Pt = [b[0] - a[0], b[1] - a[1]], len = Math.hypot(...u)
  const side = shapesOf(sk, f.pick).flatMap((o) => flat(o.outer)).map((p) => (u[0] * (p[1] - a[1]) - u[1] * (p[0] - a[0])) / len)
  if (Math.min(...side) < -1e-5 && Math.max(...side) > 1e-5) throw new CadError('REVOLVE_AXIS_CROSS')
  const A = to3(sk.plane, sk.offset, ...a), B = to3(sk.plane, sk.offset, ...b)
  return profile(sk, f.pick).sketchOnPlane(sk.plane, sk.offset).revolve([B[0] - A[0], B[1] - A[1], B[2] - A[2]], { origin: A, angle: f.angle }) as Shape3D
}
function loftTool(f: LoftFeature, a: SketchFeature, b: SketchFeature): Shape3D {
  const one = (s: SketchFeature) => { const o = shapesOf(s); if (o.length !== 1 || o[0].holes.length) throw new CadError('LOFT_BAD'); return loopDrawing(o[0].outer).sketchOnPlane(s.plane, s.offset) as any }
  if (a.plane !== b.plane || Math.abs(a.offset - b.offset) < 1e-6) throw new CadError('LOFT_BAD')
  try { const s = one(a).loftWith(one(b), { ruled: true }) as Shape3D; if (!(Math.abs(measureVolume(s)) > 0)) throw 0; return s } catch { throw new CadError('LOFT_BAD') }
}
function sweepTool(f: SweepFeature, sk: SketchFeature, path: SketchFeature): Shape3D {
  void f
  const L = look(path.geo), cur = path.geo.cur.filter((c) => !c.aux && c.kind !== 'circle')
  const o = shapesOf(sk)
  if (!cur.length || o.length !== 1 || o[0].holes.length) throw new CadError('PATH_BAD')
  // 끝점이 이어지는 순서대로 한 줄로 세웁니다. 단면 평면에 가까운 끝에서 출발합니다.
  const deg = new Map<string, number>()
  for (const c of cur) if (c.kind !== 'circle') for (const p of [c.a, c.b]) deg.set(p, (deg.get(p) ?? 0) + 1)
  const tips = [...deg].filter(([, n]) => n === 1).map(([p]) => p), N = FRAMES[sk.plane].n
  if (tips.length !== 2 || [...deg.values()].some((n) => n > 2)) throw new CadError('PATH_BAD')
  const far = (p: string) => Math.abs(to3(path.plane, path.offset, ...L.p(p)).reduce((s, v, i) => s + v * N[i], 0) - sk.offset)
  let at = far(tips[0]) <= far(tips[1]) ? tips[0] : tips[1]
  const pen = draw(L.p(at)), left = new Set(cur)
  while (left.size) {
    const c = [...left].find((q) => q.kind !== 'circle' && (q.a === at || q.b === at))
    if (!c || c.kind === 'circle') throw new CadError('PATH_BAD')
    left.delete(c); const to = c.a === at ? c.b : c.a
    if (c.kind === 'line') pen.lineTo(L.p(to))
    else {
      const m = L.p(c.c), r = L.r(c), t = (id: string) => Math.atan2(L.p(id)[1] - m[1], L.p(id)[0] - m[0]); let w = t(c.b) - t(c.a); if (w <= 0) w += 2 * Math.PI
      pen.threePointsArcTo(L.p(to), [m[0] + r * Math.cos(t(c.a) + w / 2), m[1] + r * Math.sin(t(c.a) + w / 2)])
    }
    at = to
  }
  try {
    const spine = (pen.done().sketchOnPlane(path.plane, path.offset) as any).wire, wire = (loopDrawing(o[0].outer).sketchOnPlane(sk.plane, sk.offset) as any).wire
    const s = genericSweep(wire, spine, { transitionMode: 'right' }) as Shape3D
    if (!(Math.abs(measureVolume(s)) > 0)) throw 0
    return s
  } catch { throw new CadError('PATH_BAD') }
}
/** 구멍 모양을 반쪽 단면으로 그려 회전합니다. 원점에서 아래(-Z)로 파는 자세로 만든 뒤 제자리로 돌립니다. */
function holeTool(f: HoleFeature): Shape3D {
  const r = f.d / 2, R = f.bd / 2, wide = f.kind === 'cbore' || f.kind === 'csink'
  if (!pos(f.d) || (!f.through && !pos(f.depth)) || (wide && !pos(f.bd)) || (f.kind === 'cbore' && !pos(f.bdepth))) throw new CadError('BAD_VALUE')
  if (wide && f.bd <= f.d) throw new CadError('BORE_SMALL')
  const deep = f.through ? FAR : f.depth, head = f.kind === 'cbore' ? f.bdepth : f.kind === 'csink' ? R - r : 0 // 접시 머리는 90도
  if (!f.through && head >= deep) throw new CadError('BAD_VALUE')
  const p: Pt[] = [[0, 0]]
  if (f.kind === 'cbore') p.push([R, 0], [R, -head], [r, -head])
  else if (f.kind === 'csink') p.push([R, 0], [r, -head])
  else p.push([r, 0])
  p.push([r, -deep], [0, -deep - (f.tip && !f.through ? r / Math.tan((59 * Math.PI) / 180) : 0)])
  const pen = draw(p[0]); p.slice(1).forEach((q) => pen.lineTo(q))
  const s = pen.close().sketchOnPlane('XZ').revolve([0, 0, 1]) as Shape3D
  const [axis, turn]: [P3, number] = f.plane === 'XY' ? [[1, 0, 0], f.dir > 0 ? 0 : 180] : f.plane === 'XZ' ? [[1, 0, 0], f.dir > 0 ? 90 : -90] : [[0, 1, 0], f.dir > 0 ? 90 : -90]
  return (turn ? (s.rotate(turn, [0, 0, 0], axis) as Shape3D) : s).translate(to3(f.plane, f.offset, f.u, f.v)) as Shape3D
}
function shell(body: Shape3D, f: ShellFeature): Shape3D {
  if (!pos(f.t)) throw new CadError('BAD_VALUE')
  // 고른 면과 같은 평면에 있는 면을 엽니다
  const hit = body.faces.filter((q) => {
    if (q.geomType !== 'PLANE') return false
    const n = q.normalAt().toTuple(), c = q.center.toTuple()
    return f.open.some((o) => { const N = FRAMES[o.plane].n, dot = (a: number[]) => a[0] * N[0] + a[1] * N[1] + a[2] * N[2]; return dot(n) * o.dir > 0.999 && Math.abs(dot(c) - o.offset) < 0.01 })
  })
  if (!hit.length) throw new CadError('FACE_LOST')
  const ids = new Set(hit.map((q) => q.hashCode))
  try {
    const before = measureVolume(body)
    const out = body.shell(f.t, (q) => q.when(({ element }) => ids.has(element.hashCode))) as Shape3D
    const v = measureVolume(out)
    if (!(v > 0) || v >= before - 1e-6) throw 0
    return out
  } catch { throw new CadError('SHELL_FAIL') }
}

function copies(f: PatternFeature | MirrorFeature, t: Tools): Shape3D[] {
  const fr = FRAMES[t.plane]
  const at = (u: number, v: number) => fr.x.map((x, i) => x * u + fr.y[i] * v) as P3
  if (f.type === 'mirror') {
    const o = f.axis === 'V' ? at(f.at, 0) : at(0, f.at)
    const n = (f.axis === 'V' ? fr.x : fr.y).map(Math.abs)
    return t.shapes.map((s) => s.clone().mirror(n[0] ? 'YZ' : n[1] ? 'XZ' : 'XY', o) as Shape3D)
  }
  const out: Shape3D[] = []
  if (f.kind === 'rect') {
    if (!whole(f.nx) || !whole(f.ny) || f.nx * f.ny > 200) throw new CadError('BAD_COUNT')
    if ((f.nx > 1 && !f.dx) || (f.ny > 1 && !f.dy)) throw new CadError('BAD_VALUE')
    for (let i = 0; i < f.nx; i++) for (let j = 0; j < f.ny; j++)
      if (i || j) for (const s of t.shapes) out.push(s.clone().translate(at(i * f.dx, j * f.dy)) as Shape3D)
  } else {
    if (!whole(f.n)) throw new CadError('BAD_COUNT')
    if (!(f.angle > 0 && f.angle <= 360)) throw new CadError('BAD_VALUE')
    const step = f.angle === 360 ? 360 / f.n : f.angle / Math.max(1, f.n - 1)
    for (let i = 1; i < f.n; i++) for (const s of t.shapes) out.push(s.clone().rotate(i * step, at(f.cu, f.cv), fr.n) as Shape3D)
  }
  return out
}

/** 양쪽 면이 매끄럽게 이어지는 선(원기둥의 이음매)은 모서리가 아닙니다. */
function realEdges(s: Shape3D) {
  const faces = s.faces.map((f) => ({ f, ids: new Set(f.edges.map((e) => e.hashCode)) }))
  return s.edges.filter((e) => {
    const near = faces.filter((q) => q.ids.has(e.hashCode))
    if (near.length < 2) return false
    const p = e.pointAt(0.5)
    const [a, b] = near.map((q) => q.f.normalAt(p).toTuple())
    // 곡면의 법선은 길이가 1이 아닐 수 있어 각도로 비교합니다
    return Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b)) < 0.9999
  })
}
function dressEdges(body: Shape3D, f: EdgeFeature): Shape3D {
  if (!pos(f.size)) throw new CadError('BAD_VALUE')
  const top = body.boundingBox.bounds[1][2]
  const mid = (e: { pointAt: (n: number) => { toTuple: () => P3 } }) => e.pointAt(0.5).toTuple()
  const flat = (e: any) => [0, 0.5, 1].every((t) => Math.abs(e.pointAt(t).toTuple()[2] - top) < 1e-3)
  const edges = realEdges(body).filter((e) =>
    f.where === 'all' ? true
      : f.where === 'top' ? flat(e)
        : f.where === 'vertical' ? e.geomType === 'LINE' && Math.hypot(...(e.tangentAt(0.5).toTuple().slice(0, 2) as [number, number])) < 1e-4
          : f.edges.some((p) => Math.hypot(...mid(e).map((v, i) => v - p[i])) < 0.02))
  if (!edges.length) throw new CadError(f.where === 'pick' && f.edges.length ? 'EDGE_LOST' : 'NO_EDGE')
  const ids = new Set(edges.map((e) => e.hashCode))
  const lost = f.where === 'pick' && edges.length < f.edges.length
  let out: Shape3D
  try {
    const size = (e: { hashCode: number }) => (ids.has(e.hashCode) ? f.size : null)
    out = (f.type === 'fillet' ? body.fillet(size) : body.chamfer(size)) as Shape3D
    if (!(measureVolume(out) > 0) || Math.abs(measureVolume(out) - measureVolume(body)) < 1e-6) throw 0
  } catch { throw new CadError('EDGE_TOO_BIG') }
  if (lost) throw new CadError('EDGE_LOST')
  return out
}

type Stage = { key: string; body: Shape3D | null; made: Map<string, Tools>; errors: FeatureError[] }
/** 앞부분이 그대로면 그 뒤만 다시 계산합니다. 돌출 거리를 끌 때 화면이 바로 따라오게 하는 비결입니다. */
let cache: Stage[] = []
export function buildShape(input: Doc): { shape: Shape3D | null; errors: FeatureError[] } {
  const full = resolve(input), doc = active(full.doc).filter((f) => f.type !== 'param' && f.type !== 'end' && f.type !== 'material')
  const sketch = (id: string) => { const s = doc.find((q): q is SketchFeature => q.type === 'sketch' && q.id === id); if (!s) throw new CadError('SKETCH_MISSING'); return s }
  const stages: Stage[] = []
  let same = true
  doc.forEach((f, i) => {
    // 치수 이름이나 글자 위치처럼 모양과 무관한 변화는 다시 계산하지 않습니다
    const key = JSON.stringify(f.type === 'sketch' ? [f.id, f.plane, f.offset, f.dir, f.geo.pts, f.geo.cur] : { ...f, name: '' })
    if (same && cache[i]?.key === key) return void stages.push(cache[i])
    same = false
    const prev = stages.at(-1), st: Stage = { key, body: prev?.body ?? null, made: new Map(prev?.made), errors: [] }
    stages.push(st)
    let body = st.body
    try {
      if (f.type === 'sketch') { if (f.geo.cur.some((c) => !c.aux)) regions(f.geo); return }
      if (f.type === 'plane') return
      if (f.type === 'fillet' || f.type === 'chamfer' || f.type === 'shell') {
        if (!body) throw new CadError('NO_BODY')
        st.body = f.type === 'shell' ? shell(body, f) : dressEdges(body, f)
        return
      }
      let t: Tools
      if (f.type === 'pattern' || f.type === 'mirror') {
        const src = st.made.get(f.targetId)
        if (!src) throw new CadError('TARGET_MISSING')
        t = { ...src, shapes: copies(f, src) }
        // 패턴을 다시 복사할 때는 원본까지 함께 복사합니다
        st.made.set(f.id, { ...src, shapes: [...src.shapes, ...t.shapes] })
        if (!t.shapes.length) return
      } else {
        if (f.type === 'hole') { if (!body) throw new CadError('NO_BODY'); t = { shapes: [holeTool(f)], op: 'cut', plane: f.plane } }
        else {
          const sk = sketch(f.sketchId)
          if (f.op !== 'add' && !body) throw new CadError('CUT_NO_BODY')
          t = { shapes: [f.type === 'extrude' ? extrudeTool(f, sk) : f.type === 'revolve' ? revolveTool(f, sk) : f.type === 'loft' ? loftTool(f, sk, sketch(f.toId)) : sweepTool(f, sk, sketch(f.pathId))], op: f.op, plane: sk.plane }
        }
        st.made.set(f.id, t)
      }
      let next: Shape3D | null = body
      for (const tool of t.shapes) next = !next ? (tool.clone() as Shape3D) : ((t.op === 'cut' ? next.cut(tool) : t.op === 'int' ? next.intersect(tool) : next.fuse(tool)) as Shape3D)
      if (body && t.op !== 'add') {
        const after = Math.abs(measureVolume(next!))
        if (after < 1e-3) throw new CadError(t.op === 'cut' ? 'CUT_ALL' : 'CUT_INT')
        if (measureVolume(body) - after < 1e-3) throw new CadError('CUT_NO_EFFECT')
      }
      st.body = body = next
      if (solidCount(body!) > 1) st.errors.push({ featureId: f.id, code: 'BODY_SPLIT' })
    } catch (e) {
      st.errors.push({ featureId: f.id, code: e instanceof CadError ? e.code : 'KERNEL_FAIL' })
      if (!(e instanceof CadError)) console.warn('kernel', f, e)
    }
  })
  if (stages.length) cache = stages
  return { shape: stages.at(-1)?.body ?? null, errors: [...full.bad.map((id) => ({ featureId: id, code: 'EXPR_BAD' as ErrorCode })), ...stages.flatMap((q) => q.errors)] }
}

/** 제3각법 도면: 정면도, 평면도, 우측면도. 안 보이는 선은 따로 돌려줍니다. */
export function views(doc: Doc): Views | null {
  const { shape } = buildShape(doc)
  if (!shape) return null
  const one = (v: 'front' | 'top' | 'right') => {
    const p = drawProjection(shape, v)
    const paths = (d: Drawing) => { try { return (d.toSVGPaths() as (string | string[])[]).flat() } catch { return [] } }
    const [a, b] = p.visible.boundingBox.bounds
    return { visible: paths(p.visible), hidden: paths(p.hidden), box: [a[0], -b[1], b[0] - a[0], b[1] - a[1]] as [number, number, number, number] }
  }
  return { front: one('front'), top: one('top'), right: one('right') }
}

function solidCount(s: Shape3D) {
  const any = s as any
  return any.solids?.length ?? 1
}
export function metrics(s: Shape3D): Metrics {
  const [a, b] = s.boundingBox.bounds
  const size = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as [number, number, number]
  return { volume: measureVolume(s), area: measureArea(s), size, min: [...a] as P3, solids: solidCount(s), com: measureShapeVolumeProperties(s).centerOfMass }
}
const r4 = (v: number) => Math.round(v * 1e4) / 1e4
/** 원과 호는 세 점으로 중심과 반지름을 구합니다 */
function round3(a: P3, b: P3, c: P3): { c: P3; r: number } {
  const u = a.map((v, i) => v - c[i]), w = b.map((v, i) => v - c[i]), X = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]
  const dot = (p: number[], q: number[]) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], uu = dot(u, u), ww = dot(w, w), d = 2 * dot(X, X), t = w.map((v, i) => uu * v - ww * u[i])
  const o = [t[1] * X[2] - t[2] * X[1], t[2] * X[0] - t[0] * X[2], t[0] * X[1] - t[1] * X[0]].map((v) => v / d)
  return { c: o.map((v, i) => r4(v + c[i])) as P3, r: r4(Math.hypot(...o)) }
}
export function meshOf(s: Shape3D): MeshData {
  const m = s.mesh({ tolerance: 0.05, angularTolerance: 0.2 }), e = s.meshEdges({ tolerance: 0.05, angularTolerance: 0.2 })
  const real = new Map(realEdges(s).map((q) => [q.hashCode, q])), faces = new Map(s.faces.map((f) => [f.hashCode, f]))
  const edges: number[] = [], edgeGroups: MeshData['edgeGroups'] = []
  for (const g of e.edgeGroups) {
    const q = real.get(g.edgeId)
    if (!q) continue
    const at = (t: number) => q.pointAt(t).toTuple() as P3, kind = q.geomType as string, info: MeshData['edgeGroups'][number] = { start: edges.length / 3, count: g.count, mid: at(0.5), kind, len: r4(q.length) }
    if (kind === 'CIRCLE') Object.assign(info, round3(at(0), at(0.3), at(0.6)))
    if (kind === 'LINE') info.dir = (q.tangentAt(0.5).toTuple() as P3).map((v, _, l) => v / Math.hypot(...l))
    edgeGroups.push(info)
    for (let i = g.start * 3; i < (g.start + g.count) * 3; i++) edges.push(e.lines[i])
  }
  const faceGroups = m.faceGroups.map((g) => {
    const f = faces.get(g.faceId)
    if (!f) return { ...g, kind: '', area: 0, c: [0, 0, 0] }
    const kind = f.geomType as string, c = f.center.toTuple() as P3, info: MeshData['faceGroups'][number] = { ...g, kind, area: r4(measureArea(f)), c }
    if (kind === 'PLANE') { const n = f.normalAt().toTuple(); info.n = n.map((v) => r4(v / Math.hypot(...n))) }
    if (kind === 'CYLINDRE') { const rim = f.edges.find((q) => q.geomType === 'CIRCLE'); if (rim) { const o = round3(rim.pointAt(0).toTuple() as P3, rim.pointAt(0.3).toTuple() as P3, rim.pointAt(0.6).toTuple() as P3); info.r = o.r; info.c = o.c } }
    return info
  })
  return { positions: new Float32Array(m.vertices), normals: new Float32Array(m.normals), indices: new Uint32Array(m.triangles), faceGroups, edges: new Float32Array(edges), edgeGroups }
}
/** 단면 보기: 평면 한쪽을 잘라 낸 모습. 부품 자체는 바뀌지 않습니다. */
export function section(doc: Doc, plane: PlaneName, at: number, flip: boolean): MeshData | null {
  const { shape } = buildShape(doc)
  if (!shape) return null
  const N = FRAMES[plane].n, k = (flip ? -1 : 1) * FAR
  const box = makeBaseBox(FAR * 2, FAR * 2, FAR * 2).translate([0, 0, -FAR]).translate(vec(N, at + k)) as Shape3D
  try { return meshOf(shape.cut(box) as Shape3D) } catch { return null }
}
export function build(doc: Doc): BuildResult {
  const { shape, errors } = buildShape(doc)
  return { mesh: shape && meshOf(shape), metrics: shape && metrics(shape), errors }
}
export function toStep(doc: Doc): Blob | null {
  const { shape } = buildShape(doc)
  return shape && exportSTEP([{ shape, name: 'didimdol' }], { unit: 'MM', modelUnit: 'MM' })
}
export async function fromStep(b: Blob) { return (await importSTEP(b)) as Shape3D }

// ---------- 조립품 ----------
export type Placed = { name: string; doc: Doc; p: P3; q: [number, number, number, number] }
function place(a: Placed): Shape3D | null {
  const s = buildShape(a.doc).shape
  if (!s) return null
  const [x, y, z, w] = a.q, half = Math.hypot(x, y, z)
  const r = half > 1e-9 ? (s.clone().rotate((2 * Math.atan2(half, w) * 180) / Math.PI, [0, 0, 0], [x / half, y / half, z / half]) as Shape3D) : s
  return r.clone().translate(a.p) as Shape3D
}
/** 서로 파고든 부품 쌍과 겹친 부피 */
export function clashes(list: Placed[]): { a: string; b: string; volume: number }[] {
  const s = list.map(place), out: { a: string; b: string; volume: number }[] = []
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
    if (!s[i] || !s[j]) continue
    const [a, b] = [s[i]!.boundingBox.bounds, s[j]!.boundingBox.bounds]
    if ([0, 1, 2].some((k) => a[1][k] <= b[0][k] + 1e-3 || b[1][k] <= a[0][k] + 1e-3)) continue
    const v = measureVolume(s[i]!.intersect(s[j]!) as Shape3D)
    if (v > 0.5) out.push({ a: list[i].name, b: list[j].name, volume: v })
  }
  return out
}
export function asmStep(list: Placed[]): Blob {
  return exportSTEP(list.flatMap((a) => { const shape = place(a); return shape ? [{ shape, name: a.name }] : [] }), { unit: 'MM', modelUnit: 'MM' })
}

// ---------- 채점 ----------
// 부피만 보면 "구멍 위치가 틀린" 답이 통과합니다. 그래서 정답과 겹쳐 보고 어긋난 부피까지 잽니다.
const ROT: { axis: [number, number, number]; angle: number }[][] = (() => {
  // 축에 나란한 24가지 자세 (좌우가 뒤집힌 답은 포함하지 않습니다)
  const X: [number, number, number] = [1, 0, 0], Y: [number, number, number] = [0, 1, 0], Z: [number, number, number] = [0, 0, 1]
  const up = [[], [{ axis: X, angle: 90 }], [{ axis: X, angle: 180 }], [{ axis: X, angle: 270 }], [{ axis: Y, angle: 90 }], [{ axis: Y, angle: 270 }]]
  return up.flatMap((u) => [0, 90, 180, 270].map((z) => [...u, ...(z ? [{ axis: Z, angle: z }] : [])]))
})()

export function grade(got: Shape3D, want: Shape3D): GradeResult {
  const g = metrics(got), w = metrics(want)
  const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= Math.max(Math.abs(b) * tol, 1e-3)
  const sort = (s: number[]) => [...s].sort((a, b) => b - a)
  const gs = sort(g.size), ws = sort(w.size)
  const checks: GradeResult['checks'] = [
    { key: 'solids', ok: g.solids === w.solids, got: g.solids, want: w.solids },
    { key: 'size', ok: gs.every((v, i) => near(v, ws[i], 0.005)), got: gs, want: ws },
    { key: 'volume', ok: near(g.volume, w.volume, 0.01), got: g.volume, want: w.volume },
    { key: 'area', ok: near(g.area, w.area, 0.01), got: g.area, want: w.area },
  ]
  let best = 0
  if (checks.every((c) => c.ok)) {
    const c = want.boundingBox.center
    for (const r of ROT) {
      let s = got.clone() as Shape3D
      for (const q of r) s = s.rotate(q.angle, [0, 0, 0], q.axis) as Shape3D
      const [a, b] = s.boundingBox.bounds
      if (![0, 1, 2].every((i) => near(b[i] - a[i], w.size[i], 0.005))) continue
      const k = s.boundingBox.center
      s = s.translate([c[0] - k[0], c[1] - k[1], c[2] - k[2]]) as Shape3D
      const common = measureVolume(s.intersect(want) as Shape3D)
      best = Math.max(best, common / (g.volume + w.volume - common))
      if (best > 0.9999) break
    }
  }
  checks.push({ key: 'match', ok: best >= 0.995, got: best, want: 1 })
  return { pass: checks.every((x) => x.ok), checks }
}
