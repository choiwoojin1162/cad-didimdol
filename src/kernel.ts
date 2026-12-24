// CAD 커널: 피처 목록(JSON) -> 형상. 웹 워커와 Node 시험이 같은 파일을 씁니다.
import {
  draw, drawCircle, drawProjection, exportSTEP, genericSweep, getOC, importSTEP, makeBaseBox, makePlane, measureArea, measureShapeVolumeProperties, measureVolume, ProjectionCamera,
} from 'replicad'
import type { Drawing, Shape3D } from 'replicad'
import type {
  FlatView, Round,
  BuildResult, Doc, EdgeFeature, ErrorCode, ExtrudeFeature, FaceRef, HoleFeature, LoftFeature, ShellFeature, FeatureError, GradeResult, MeshData, Metrics, MirrorFeature, PatternFeature, PlaneName, RevolveFeature, SketchFeature, SweepFeature, Views,
} from './types.ts'
import { active, ends, resolve } from './doc.ts'
import { FRAMES, to3 } from './frames.ts'
import { dot3, EYES, flat3 } from './project.ts'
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
      next = combineAll(next, t.shapes, t.op)
      if (body && t.op !== 'add') {
        const after = Math.abs(measureVolume(next!))
        if (after < 1e-3) throw new CadError(t.op !== 'cut' ? 'CUT_INT' : vanished(next!, body, t.shapes) ? 'KERNEL_FAIL' : 'CUT_ALL')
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
/** 완전한 원 모서리만 모읍니다. 같은 자리는 하나로 칩니다. */
function roundsOf(s: Shape3D): Round[] {
  // 원 하나가 호 여러 토막으로 나뉘어 있기도 합니다. 토막을 모아 60%가 넘으면 원으로 칩니다(키 홈이 난 구멍도 지름으로 적습니다).
  const all = new Map<string, { q: Round; len: number }>()
  for (const e of realEdges(s)) {
    if (e.geomType !== 'CIRCLE') continue
    const [a, b, c] = [0, 1 / 3, 2 / 3].map((t) => e.pointAt(t).toTuple() as P3), { c: o, r } = round3(a, b, c)
    const t = e.tangentAt(0).toTuple(), u = a.map((v, k) => (v - o[k]) / r), l = Math.hypot(...t), n = [u[1] * t[2] - u[2] * t[1], u[2] * t[0] - u[0] * t[2], u[0] * t[1] - u[1] * t[0]].map((v) => r4(v / l)), k = Math.sign(n.find((v) => Math.abs(v) > 1e-6) ?? 1)
    const q: Round = { c: o, r, n: n.map((v) => v * k + 0) as P3 }, id = [...o, r, ...q.n].map((v) => (v + 0).toFixed(2)).join().replace(/-0\.00/g, '0.00'), was = all.get(id)
    if (was) was.len += e.length; else all.set(id, { q, len: e.length })
  }
  return [...all.values()].filter((v) => v.len > 2 * Math.PI * v.q.r * 0.6).map((v) => v.q)
}
/** 도면: 세 방향과 입체도, 그리고 가장 큰 구멍을 지나는 단면도 A-A. 정답은 바뀌지 않으므로 화면 쪽이 결과를 기억해 둡니다. */
export function views(doc: Doc, at?: number): Views | null { const { shape } = buildShape(doc); return shape && viewsOf(shape, at) }
/** 입체도 하나만. 단계 카드처럼 그림이 여러 장 필요할 때 씁니다. */
/** 단계마다 그때까지 만들어진 모형의 지문: 부피, 겉넓이, 크기, 무게중심이 한가운데에서 벗어난 정도. 놓인 방향이 달라도 같습니다. */
export type Print = { id: string; v: number; a: number; size: number[]; off: number[] }
export function stages(doc: Doc): Print[] {
  const down = (l: number[]) => l.sort((x, y) => y - x)
  return doc.flatMap((f, i) => {
    if (['sketch', 'plane', 'material'].includes(f.type)) return []
    const { shape } = buildShape(doc.slice(0, i + 1)); if (!shape) return []
    const m = metrics(shape); return [{ id: f.id, v: m.volume, a: m.area, size: down([...m.size]), off: down(m.com.map((c, k) => Math.abs(c - m.min[k] - m.size[k] / 2))) }]
  })
}
export function iso(doc: Doc): FlatView | null { const { shape } = buildShape(doc); return shape && flatView(shape, 'iso') }
function flatView(s: Shape3D, v: 'front' | 'top' | 'right' | 'iso'): FlatView {
    // 원기둥의 이음매와 접해서 부드럽게 이어지는 경계는 도면에 그리지 않습니다. 등각선은 만들지 않으므로 늘 비어 있습니다.
    const lines = getOC().HLRBRep_HLRToShape.prototype; lines.Rg1LineVCompound = lines.IsoLineVCompound; lines.Rg1LineHCompound = lines.IsoLineHCompound
    // 구멍 속 이음매는 날카로운 모서리로 분류될 때가 있어 입체도에서 한 번 더 거릅니다
    type Bar = { a: number[]; b: number[]; near: (p: number[]) => number }
    const real = new Set(v === 'iso' ? realEdges(s).map((e) => e.hashCode) : []), far = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1])
    const bars = (want: boolean): Bar[] => (v !== 'iso' ? [] : s.edges.filter((e) => real.has(e.hashCode) === want && e.geomType === 'LINE').map((e) => { const [P, Q] = [0, 1].map((t) => e.pointAt(t).toTuple()), a = flat3(v, P), b = flat3(v, Q), l = far(a, b) || 1; return { a, b, near: (p) => dot3(P, EYES[v].n) + ((dot3(Q, EYES[v].n) - dot3(P, EYES[v].n)) * far(a, p)) / l } }))
    const seams = bars(false), solid = bars(true), on = (p: number[], q: number[], k: Bar) => [p, q].every((o) => Math.abs(far(o, k.a) + far(o, k.b) - far(k.a, k.b)) < 1e-4)
    // 더 앞에 있는 진짜 모서리와 겹쳐 보이면 그 선은 이음매가 아닙니다
    const seam = (p: number[], q: number[]) => far(p, q) > 1e-3 && seams.some((k) => on(p, q, k) && !solid.some((r) => on(p, q, r) && r.near(p) >= k.near(p) - 1e-3))
    // 경로 하나에 호와 직선이 이어져 있으므로 이음매인 직선 토막만 건너뜁니다
    const clean = (d: string) => { if (!seams.length) return d; let at = [0, 0], first = at, out = ''; for (const m of d.matchAll(/([MLHVACQZ])([^MLHVACQZ]*)/g)) { const n = (m[2].match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number), to = m[1] === 'Z' ? first : m[1] === 'H' ? [n[0], at[1]] : m[1] === 'V' ? [at[0], n[0]] : n.slice(-2); if (m[1] === 'M') first = to; out += 'LHVZ'.includes(m[1]) && seam(at, to) ? `M ${to[0]} ${to[1]} ` : m[1] === 'Z' ? `L ${to[0]} ${to[1]} ` : m[0]; at = to } return out.replace(/(M [^MLHVACQZ]+)+(?=M|$)/g, '') }
    const eye = EYES[v], p = drawProjection(s, new ProjectionCamera([0, 0, 0], eye.n, eye.x))
    const paths = (d: Drawing) => { try { return (d.toSVGPaths() as (string | string[])[]).flat().map(clean).filter(Boolean) } catch { return [] } }
    const [a, b] = p.visible.boundingBox.bounds
    return { visible: paths(p.visible), hidden: v === 'iso' ? [] : paths(p.hidden), box: [a[0], -b[1], b[0] - a[0], b[1] - a[1]] }
}
function viewsOf(shape: Shape3D, at?: number): Views {
  const one = flatView, m = metrics(shape), rounds = roundsOf(shape), big = rounds.filter((q) => Math.abs(q.n[0]) < 0.01).sort((a, b) => b.r - a.r)[0], x = at ?? big?.c[0]
  let cut: Views['cut'] = null
  if (x !== undefined && x > m.min[0] + 0.5 && x < m.min[0] + m.size[0] - 0.5) try {
    // 바로 그 자리에 원래 겉면이 있으면 잘린 면과 섞이므로 0.001 mm 비켜 자릅니다
    const near = x + 1e-3, half = shape.cut(makeBaseBox(FAR * 2, FAR * 2, FAR * 2).translate([near + FAR, 0, -FAR]) as Shape3D) as Shape3D, mesh = meshOf(half)
    // 잘린 면의 삼각형에서 한 번만 쓰인 변이 윤곽입니다
    const seen = new Map<string, [number, number]>(), P = (i: number) => [0, 1, 2].map((k) => mesh.positions[i * 3 + k]), key = (i: number) => P(i).map((v) => v.toFixed(3)).join()
    for (const g of mesh.faceGroups) if (g.n && Math.abs(g.n[0]) > 0.999 && Math.abs(P(mesh.indices[g.start])[0] - near) < 1e-4)
      for (let i = g.start; i < g.start + g.count; i += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]].map(([q, w]) => [mesh.indices[i + q], mesh.indices[i + w]])) { const back = `${key(b)}|${key(a)}`; if (seen.has(back)) seen.delete(back); else seen.set(`${key(a)}|${key(b)}`, [a, b]) }
    // 한 꼭짓점에서 두 영역이 만날 수 있으므로 꼭짓점마다 나가는 변을 모두 적어 둡니다
    const next = new Map<string, [number, number][]>(); for (const e of seen.values()) next.set(key(e[0]), [...(next.get(key(e[0])) ?? []), e]); let hatch = ''
    const take = (k: string) => { const l = next.get(k), e = l?.pop(); if (l && !l.length) next.delete(k); return e }
    while (next.size) { const first = next.keys().next().value!; let e = take(first)!; hatch += `M${flat3('cut', P(e[0])).map(r4)}`; while (key(e[1]) !== first) { hatch += `L${flat3('cut', P(e[1])).map(r4)}`; const n = take(key(e[1])); if (!n) break; e = n } hatch += 'Z' }
    if (hatch) cut = { ...one(half, 'right'), hidden: [], at: x, hatch }
  } catch { /* 단면을 만들 수 없으면 우측면도를 씁니다 */ }
  // 입체도에서 보는 사람을 가리는 것이 없는 원만 지름을 적습니다
  const mesh = meshOf(shape), eye = EYES.iso.n, blocked = (o: number[]) => {
    for (let i = 0; i < mesh.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => { const j = mesh.indices[i + k] * 3; return [mesh.positions[j] - o[0], mesh.positions[j + 1] - o[1], mesh.positions[j + 2] - o[2]] }), x = (u: number[], w: number[]) => eye[0] * (u[1] * w[2] - u[2] * w[1]) + eye[1] * (u[2] * w[0] - u[0] * w[2]) + eye[2] * (u[0] * w[1] - u[1] * w[0])
      const p = x(b, c), q = x(c, a), r = x(a, b), sum = p + q + r
      if (Math.abs(sum) > 1e-9 && ((p > 0 && q > 0 && r > 0) || (p < 0 && q < 0 && r < 0)) && (p * dot3(a, eye) + q * dot3(b, eye) + r * dot3(c, eye)) / sum > 0.05) return true
    } return false }
  for (const q of rounds) { const e = Math.abs(q.n[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], h = dot3(e, q.n), u = e.map((v, i) => v - h * q.n[i]), l = Math.hypot(...u), k = [q.n[1] * u[2] - q.n[2] * u[1], q.n[2] * u[0] - q.n[0] * u[2], q.n[0] * u[1] - q.n[1] * u[0]]
    q.rim = Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12 + 0.1).map((t) => q.c.map((v, i) => v + (q.r / l) * (Math.cos(t) * u[i] + Math.sin(t) * k[i])) as P3).filter((o) => !blocked(o)); q.seen = q.rim.length >= 10 }
  return { front: one(shape, 'front'), top: one(shape, 'top'), right: one(shape, 'right'), iso: one(shape, 'iso'), cut, rounds, min: m.min, size: m.size }
}

/** 삼각형으로 잰 부피. 면이 깨진 몸체는 정확히 잰 부피와 크게 다릅니다. */
function meshVolume(s: Shape3D) {
  const { vertices: p, triangles: t } = s.mesh({ tolerance: 0.05, angularTolerance: 0.2 }); let v = 0
  for (let i = 0; i < t.length; i += 3) { const [a, b, c] = [t[i] * 3, t[i + 1] * 3, t[i + 2] * 3]; v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]) }
  return v / 6
}
const sound = (s: Shape3D) => { const v = Math.abs(measureVolume(s)); return v < 1e-3 || Math.abs(Math.abs(meshVolume(s)) - v) < v * 0.012 + 0.5 }
/** 파내는 것이 몸체를 다 덮지도 않는데 결과가 비었으면, 다 파인 것이 아니라 커널이 틀린 것입니다. */
function vanished(s: Shape3D, body: Shape3D, tools: Shape3D[]) {
  if (Math.abs(measureVolume(s)) > 1e-3) return false
  const [lo, hi] = body.boundingBox.bounds, b = tools.map((t) => t.boundingBox.bounds)
  return [0, 1, 2].some((k) => Math.min(...b.map((q) => q[0][k])) > lo[k] + 1e-3 || Math.max(...b.map((q) => q[1][k])) < hi[k] - 1e-3)
}
/** 여러 덩어리를 차례로. 한 번에 계산해서 마지막에만 검산하고, 이상할 때만 하나씩 검산하며 다시 합니다. */
function combineAll(body: Shape3D | null, tools: Shape3D[], op: Op): Shape3D | null {
  const bad = (s: Shape3D) => op === 'cut' && !!body && vanished(s, body, tools)
  if (body && tools.length > 1) try { const s = tools.reduce((b, t) => (op === 'cut' ? b.cut(t) : op === 'int' ? b.intersect(t) : b.fuse(t)) as Shape3D, body); if (sound(s) && !bad(s)) return s } catch { /* 아래에서 하나씩 */ }
  return tools.reduce<Shape3D | null>((b, t) => (b ? combine(b, t, op) : (t.clone() as Shape3D)), body)
}
/** 더하기, 빼기, 겹친 곳만. 같은 원기둥 면끼리 만나면 커널이 면을 정리하다가 몸체를 깨뜨리는 일이 있어, 결과를 재 보고 다른 방법으로 다시 합니다. */
function combine(body: Shape3D, tool: Shape3D, op: Op): Shape3D {
  const run = (simplify: boolean, turn = false) => (op === 'cut' ? body.cut(tool, { simplify }) : op === 'int' ? body.intersect(tool, { simplify }) : turn ? tool.fuse(body, { simplify }) : body.fuse(tool, { simplify })) as Shape3D
  const fine = (s: Shape3D) => sound(s) && !(op === 'cut' && vanished(s, body, [tool]))
  let first: Shape3D | null = null
  try { first = run(true) } catch { /* 아래에서 다른 방법으로 */ }
  if (first && fine(first)) return first
  for (const again of [() => (op === 'add' ? run(true, true) : null), () => run(false)]) { const s = again(); if (s && fine(s)) return s }
  return first ?? run(false)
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
    if (kind === 'CYLINDRE') { const rim = f.edges.find((q) => q.geomType === 'CIRCLE'); if (rim) { const o = round3(rim.pointAt(0).toTuple() as P3, rim.pointAt(0.3).toTuple() as P3, rim.pointAt(0.6).toTuple() as P3); info.r = o.r; info.c = o.c; const u = rim.pointAt(0).toTuple().map((v, i) => v - o.c[i]), t = rim.tangentAt(0).toTuple(), x = [u[1] * t[2] - u[2] * t[1], u[2] * t[0] - u[0] * t[2], u[0] * t[1] - u[1] * t[0]], l = Math.hypot(...x); info.axis = x.map((v) => v / l) } }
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

type Rays = { x: number; y: number; w: number; h: number; nx: number; ny: number }
/** 물체를 위에서 촘촘한 광선으로 꿰뚫어, 광선마다 물체 안에 있던 구간 [들어간 높이, 나온 높이, ...]을 적습니다. */
function pierce(v: ArrayLike<number>, tri: ArrayLike<number>, q: Rays): number[][] {
  const hits: number[][] = Array.from({ length: q.nx * q.ny }, () => []), dx = q.w / q.nx, dy = q.h / q.ny
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3, ax = v[a], ay = v[a + 1], bx = v[b], by = v[b + 1], cx = v[c], cy = v[c + 1], area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if (!area) continue
    // 모서리에 정확히 걸리지 않도록 광선을 칸의 한가운데에서 조금 비켜 세웁니다
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - q.x) / dx - 0.5137)), i1 = Math.min(q.nx - 1, Math.floor((Math.max(ax, bx, cx) - q.x) / dx - 0.5137)), j0 = Math.max(0, Math.ceil((Math.min(ay, by, cy) - q.y) / dy - 0.4871)), j1 = Math.min(q.ny - 1, Math.floor((Math.max(ay, by, cy) - q.y) / dy - 0.4871))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = q.x + (i + 0.5137) * dx, y = q.y + (j + 0.4871) * dy, u = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / area, w = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / area
      if (u >= 0 && w >= 0 && u + w < 1) hits[j * q.nx + i].push(v[a + 2] + u * (v[b + 2] - v[a + 2]) + w * (v[c + 2] - v[a + 2]))
    }
  }
  for (const h of hits) h.sort((m, n) => m - n)
  return hits
}
/** 겹친 정도(0~1): 두 물체의 구간이 겹치는 길이 / 둘을 합친 길이.
 *  커널의 불리언은 면이 0.000002 mm쯤 어긋나 겹치면 공통 부피를 엉뚱하게 세어, 맞게 만든 부품이 불합격한 적이 있습니다. */
function overlap(a: number[][], b: number[][]): number {
  let both = 0, all = 0
  for (let k = 0; k < a.length; k++) {
    const p = a[k], q = b[k]; if (p.length % 2 || q.length % 2) continue
    let la = 0, lb = 0, c = 0
    for (let i = 0; i < p.length; i += 2) la += p[i + 1] - p[i]
    for (let i = 0; i < q.length; i += 2) lb += q[i + 1] - q[i]
    for (let i = 0, j = 0; i < p.length && j < q.length;) { c += Math.max(0, Math.min(p[i + 1], q[j + 1]) - Math.max(p[i], q[j])); if (p[i + 1] < q[j + 1]) i += 2; else j += 2 }
    both += c; all += la + lb - c
  }
  return all ? both / all : 0
}
export function grade(got: Shape3D, want: Shape3D): GradeResult {
  const g = metrics(got), w = metrics(want)
  const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= Math.max(Math.abs(b) * tol, 1e-3)
  const sort = (s: number[]) => [...s].sort((a, b) => b - a)
  const gs = sort(g.size), ws = sort(w.size)
  const checks: GradeResult['checks'] = [
    { key: 'solids', ok: g.solids === w.solids, got: g.solids, want: w.solids },
    { key: 'size', ok: gs.every((v, i) => near(v, ws[i], 0.005)), got: gs, want: ws },
    { key: 'volume', ok: near(g.volume, w.volume, 0.0003), got: g.volume, want: w.volume },
    { key: 'area', ok: near(g.area, w.area, 0.003), got: g.area, want: w.area },
  ]
  let best = 0
  if (checks.every((c) => c.ok || c.key === 'area')) {
    const fine = { tolerance: 0.02, angularTolerance: 0.1 }, A = got.mesh(fine), B = want.mesh(fine), [lo, hi] = want.boundingBox.bounds, mid = lo.map((v, i) => (v + hi[i]) / 2), [m0, m1] = got.boundingBox.bounds, from = m0.map((v, i) => (v + m1[i]) / 2)
    const w0 = hi[0] - lo[0], h0 = hi[1] - lo[1], cell = Math.sqrt((w0 * h0) / 40000), rays: Rays = { x: lo[0], y: lo[1], w: w0, h: h0, nx: Math.max(24, Math.round(w0 / cell)), ny: Math.max(24, Math.round(h0 / cell)) }, goal = pierce(B.vertices, B.triangles, rays)
    for (const r of ROT) {
      const turn = (p: number[]) => { for (const { axis, angle } of r) { const k = axis.indexOf(1), i = (k + 1) % 3, j = (k + 2) % 3, c = Math.round(Math.cos((angle * Math.PI) / 180)), n = Math.round(Math.sin((angle * Math.PI) / 180)), q = [...p]; q[i] = p[i] * c - p[j] * n; q[j] = p[i] * n + p[j] * c; p = q } return p }
      if (!turn(g.size).every((v, i) => near(Math.abs(v), w.size[i], 0.005))) continue
      const v = new Float64Array(A.vertices.length)
      for (let i = 0; i < v.length; i += 3) { const p = turn([A.vertices[i] - from[0], A.vertices[i + 1] - from[1], A.vertices[i + 2] - from[2]]); v[i] = p[0] + mid[0]; v[i + 1] = p[1] + mid[1]; v[i + 2] = p[2] + mid[2] }
      best = Math.max(best, overlap(pierce(v, A.triangles, rays), goal))
      if (best > 0.9995) break
    }
  }
  // 두 덩어리 사이에 0.000002 mm 틈이 남으면 겉넓이만 커집니다. 거의 완전히 겹치면 같은 부품입니다.
  if (best >= 0.9995 && near(g.volume, w.volume, 1e-5)) checks[3].ok = true
  checks.push({ key: 'match', ok: best >= 0.995, got: best, want: 1 })
  return { pass: checks.every((x) => x.ok), checks }
}
