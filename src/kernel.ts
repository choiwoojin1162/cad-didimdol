// CAD 커널: 피처 목록(JSON) -> 형상. 웹 워커와 Node 시험이 같은 파일을 씁니다.
import {
  draw, drawCircle, drawProjection, drawRectangle, exportSTEP, importSTEP, measureArea, measureVolume,
} from 'replicad'
import type { Drawing, Shape3D } from 'replicad'
import type {
  BuildResult, Doc, EdgeFeature, Entity, ErrorCode, ExtrudeFeature, HoleFeature, ShellFeature, FeatureError, GradeResult, MeshData, Metrics, MirrorFeature, PatternFeature, RevolveFeature, SketchFeature, Views,
} from './types.ts'
import { FRAMES } from './frames.ts'
import { outline, polyArea } from './geom.ts'
import type { Pt } from './types.ts'

class CadError extends Error {
  code: ErrorCode
  constructor(code: ErrorCode) { super(code); this.code = code }
}

const FAR = 2000
const pos = (n: number) => Number.isFinite(n) && n > 0

// ---------- 스케치 ----------
function selfCrosses(p: Pt[]) {
  const side = (a: Pt, b: Pt, c: Pt) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
  for (let i = 0; i < p.length; i++)
    for (let j = i + 2; j < p.length; j++) {
      if (i === 0 && j === p.length - 1) continue
      const [a, b, c, d] = [p[i], p[i + 1], p[j], p[(j + 1) % p.length]]
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true
    }
  return false
}
function inside(pt: Pt, poly: Pt[]) {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c
  }
  return c
}
function toDrawing(e: Entity): Drawing {
  if (e.kind === 'rect') return drawRectangle(e.w, e.h).translate(e.x + e.w / 2, e.y + e.h / 2)
  if (e.kind === 'circle') return drawCircle(e.d / 2).translate(e.cx, e.cy)
  if (e.kind === 'slot') {
    const h = e.l / 2, r = e.d / 2
    const s = draw([-h, -r]).lineTo([h, -r]).threePointsArcTo([h, r], [h + r, 0]).lineTo([-h, r]).threePointsArcTo([-h, -r], [-h - r, 0]).close()
    return (e.v ? s.rotate(90, [0, 0]) : s).translate(e.cx, e.cy)
  }
  const pts = e.kind === 'poly' ? outline(e) : e.pts
  const pen = draw(pts[0])
  pts.slice(1).forEach((p) => pen.lineTo(p))
  return pen.close()
}

/** 안쪽에 들어간 도형은 구멍으로 봅니다 (Inventor의 프로파일 선택과 같은 결과). */
export function profile(sk: SketchFeature): Drawing {
  if (!sk.entities.length) throw new CadError('SKETCH_EMPTY')
  for (const e of sk.entities) {
    if (e.kind === 'line' && !e.closed) throw new CadError('SKETCH_OPEN')
    if (e.kind === 'rect' && !(pos(e.w) && pos(e.h))) throw new CadError('BAD_VALUE')
    if (e.kind === 'circle' && !pos(e.d)) throw new CadError('BAD_VALUE')
    if (e.kind === 'slot' && !(pos(e.d) && pos(e.l))) throw new CadError('BAD_VALUE')
    if (e.kind === 'poly' && !(pos(e.s) && Number.isInteger(e.n) && e.n >= 3 && e.n <= 24)) throw new CadError('BAD_VALUE')
    if (e.kind === 'line' && (e.pts.length < 3 || polyArea(e.pts) < 1e-6 || selfCrosses(e.pts)))
      throw new CadError('SKETCH_INVALID')
  }
  const items = sk.entities.map((e) => ({ e, o: outline(e), a: polyArea(outline(e)) })).sort((a, b) => b.a - a.a)
  let out: Drawing | null = null
  items.forEach((it, i) => {
    const depth = items.slice(0, i).filter((big) => it.o.every((p) => inside(p, big.o))).length
    const d = toDrawing(it.e)
    out = !out ? d : depth % 2 ? (out as Drawing).cut(d) : (out as Drawing).fuse(d)
  })
  return out!
}

function crossesAxis(sk: SketchFeature, axis: 'V' | 'H') {
  const k = axis === 'V' ? 0 : 1
  const v = sk.entities.flatMap((e) => outline(e).map((p) => p[k]))
  return Math.min(...v) < -1e-6 && Math.max(...v) > 1e-6
}

// ---------- 형상 만들기 ----------
/** 패턴과 대칭이 다시 쓰도록, 작업마다 더하거나 뺀 덩어리를 기억합니다. */
type Tools = { shapes: Shape3D[]; op: 'add' | 'cut'; sk: SketchFeature }
type P3 = [number, number, number]
const whole = (n: number) => Number.isInteger(n) && n >= 1 && n <= 60

function makeTool(f: ExtrudeFeature | RevolveFeature, sk: SketchFeature): Shape3D {
  const d = profile(sk)
  if (f.type === 'extrude') {
    if (f.op === 'cut' && f.through) return d.sketchOnPlane(sk.plane, sk.offset - FAR / 2).extrude(FAR) as Shape3D
    if (!pos(f.distance)) throw new CadError('BAD_VALUE')
    if (f.mid) return d.sketchOnPlane(sk.plane, sk.offset - f.distance / 2).extrude(f.distance) as Shape3D
    // 기본 방향: 돌출은 면 바깥쪽, 잘라내기는 안쪽
    const sign = sk.dir * (f.op === 'cut' ? -1 : 1) * (f.flip ? -1 : 1)
    return d.sketchOnPlane(sk.plane, sk.offset).extrude(sign * f.distance) as Shape3D
  }
  if (!(f.angle > 0 && f.angle <= 360)) throw new CadError('BAD_VALUE')
  if (crossesAxis(sk, f.axis)) throw new CadError('REVOLVE_AXIS_CROSS')
  const fr = FRAMES[sk.plane]
  return d.sketchOnPlane(sk.plane, sk.offset)
    .revolve(f.axis === 'V' ? fr.y : fr.x, { origin: fr.n.map((n) => n * sk.offset) as P3, angle: f.angle }) as Shape3D
}

function holeTool(f: HoleFeature): Shape3D {
  if (!pos(f.d) || (!f.through && !pos(f.depth))) throw new CadError('BAD_VALUE')
  if (f.bore && !(pos(f.bd) && pos(f.bdepth))) throw new CadError('BAD_VALUE')
  if (f.bore && f.bd <= f.d) throw new CadError('BORE_SMALL')
  const cyl = (d: number, depth: number) => drawCircle(d / 2).translate(f.u, f.v).sketchOnPlane(f.plane, f.offset).extrude(-f.dir * depth) as Shape3D
  const main = cyl(f.d, f.through ? FAR : f.depth)
  return f.bore ? (main.fuse(cyl(f.bd, f.bdepth)) as Shape3D) : main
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
  const fr = FRAMES[t.sk.plane]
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

export function buildShape(doc: Doc): { shape: Shape3D | null; errors: FeatureError[] } {
  let body: Shape3D | null = null
  const errors: FeatureError[] = []
  const made = new Map<string, Tools>()
  for (const f of doc) {
    try {
      if (f.type === 'sketch') { if (f.entities.length) profile(f); continue }
      if (f.type === 'fillet' || f.type === 'chamfer') {
        if (!body) throw new CadError('NO_BODY')
        body = dressEdges(body, f)
        continue
      }
      if (f.type === 'shell') {
        if (!body) throw new CadError('NO_BODY')
        body = shell(body, f)
        continue
      }
      let t: Tools
      if (f.type === 'pattern' || f.type === 'mirror') {
        const src = made.get(f.targetId)
        if (!src) throw new CadError('TARGET_MISSING')
        t = { ...src, shapes: copies(f, src) }
        // 패턴을 다시 복사할 때는 원본까지 함께 복사합니다
        made.set(f.id, { ...src, shapes: [...src.shapes, ...t.shapes] })
        if (!t.shapes.length) continue
      } else if (f.type === 'hole') {
        if (!body) throw new CadError('NO_BODY')
        t = { shapes: [holeTool(f)], op: 'cut', sk: { id: f.id, type: 'sketch', name: '', plane: f.plane, offset: f.offset, dir: f.dir, entities: [] } }
        made.set(f.id, t)
      } else {
        const sk = doc.find((s): s is SketchFeature => s.type === 'sketch' && s.id === f.sketchId)
        if (!sk) throw new CadError('SKETCH_MISSING')
        if (f.op === 'cut' && !body) throw new CadError('CUT_NO_BODY')
        t = { shapes: [makeTool(f, sk)], op: f.op, sk }
        made.set(f.id, t)
      }
      let next: Shape3D | null = body
      for (const tool of t.shapes) next = !next ? (tool.clone() as Shape3D) : ((t.op === 'cut' ? next.cut(tool) : next.fuse(tool)) as Shape3D)
      if (body && t.op === 'cut') {
        const after = measureVolume(next!)
        if (Math.abs(after) < 1e-3) throw new CadError('CUT_ALL')
        if (measureVolume(body) - after < 1e-3) throw new CadError('CUT_NO_EFFECT')
      }
      body = next
      if (solidCount(body!) > 1) errors.push({ featureId: f.id, code: 'BODY_SPLIT' })
    } catch (e) {
      errors.push({ featureId: f.id, code: e instanceof CadError ? e.code : 'KERNEL_FAIL' })
      if (!(e instanceof CadError)) console.warn('kernel', f, e)
    }
  }
  return { shape: body, errors }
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
  return { volume: measureVolume(s), area: measureArea(s), size, min: [...a] as [number, number, number], solids: solidCount(s) }
}
function realLines(s: Shape3D, m: { lines: number[]; edgeGroups: { start: number; count: number; edgeId: number }[] }) {
  const real = new Map(realEdges(s).map((e) => [e.hashCode, e.pointAt(0.5).toTuple() as number[]]))
  const edges: number[] = [], edgeGroups: MeshData['edgeGroups'] = []
  for (const g of m.edgeGroups) {
    const mid = real.get(g.edgeId)
    if (!mid) continue
    edgeGroups.push({ start: edges.length / 3, count: g.count, mid })
    for (let i = g.start * 3; i < (g.start + g.count) * 3; i++) edges.push(m.lines[i])
  }
  return { edges: new Float32Array(edges), edgeGroups }
}
export function meshOf(s: Shape3D): MeshData {
  const m = s.mesh({ tolerance: 0.05, angularTolerance: 0.2 })
  const e = s.meshEdges({ tolerance: 0.05, angularTolerance: 0.2 })
  return {
    positions: new Float32Array(m.vertices), normals: new Float32Array(m.normals), indices: new Uint32Array(m.triangles),
    faceGroups: m.faceGroups, ...realLines(s, e),
  }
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
