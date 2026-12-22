// CAD 커널: 피처 목록(JSON) -> 형상. 웹 워커와 Node 시험이 같은 파일을 씁니다.
import {
  draw, drawCircle, drawRectangle, exportSTEP, importSTEP, measureArea, measureVolume,
} from 'replicad'
import type { Drawing, Shape3D } from 'replicad'
import type {
  BuildResult, Doc, Entity, ErrorCode, FeatureError, GradeResult, MeshData, Metrics, Pt, SketchFeature,
} from './types.ts'
import { FRAMES } from './frames.ts'

class CadError extends Error {
  code: ErrorCode
  constructor(code: ErrorCode) { super(code); this.code = code }
}

const FAR = 2000
const pos = (n: number) => Number.isFinite(n) && n > 0

// ---------- 스케치 ----------
function outline(e: Entity): Pt[] {
  if (e.kind === 'rect') return [[e.x, e.y], [e.x + e.w, e.y], [e.x + e.w, e.y + e.h], [e.x, e.y + e.h]]
  if (e.kind === 'circle')
    return Array.from({ length: 48 }, (_, i) => {
      const a = (i / 48) * Math.PI * 2
      return [e.cx + (e.d / 2) * Math.cos(a), e.cy + (e.d / 2) * Math.sin(a)] as Pt
    })
  return e.pts
}
function polyArea(p: Pt[]) {
  let s = 0
  p.forEach((a, i) => { const b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1] })
  return Math.abs(s / 2)
}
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
  const pen = draw(e.pts[0])
  e.pts.slice(1).forEach((p) => pen.lineTo(p))
  return pen.close()
}

/** 안쪽에 들어간 도형은 구멍으로 봅니다 (Inventor의 프로파일 선택과 같은 결과). */
export function profile(sk: SketchFeature): Drawing {
  if (!sk.entities.length) throw new CadError('SKETCH_EMPTY')
  for (const e of sk.entities) {
    if (e.kind === 'line' && !e.closed) throw new CadError('SKETCH_OPEN')
    if (e.kind === 'rect' && !(pos(e.w) && pos(e.h))) throw new CadError('BAD_VALUE')
    if (e.kind === 'circle' && !pos(e.d)) throw new CadError('BAD_VALUE')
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
export function buildShape(doc: Doc): { shape: Shape3D | null; errors: FeatureError[] } {
  let body: Shape3D | null = null
  const errors: FeatureError[] = []
  for (const f of doc) {
    try {
      if (f.type === 'sketch') { if (f.entities.length) profile(f); continue }
      const sk = doc.find((s): s is SketchFeature => s.type === 'sketch' && s.id === f.sketchId)
      if (!sk) throw new CadError('SKETCH_MISSING')
      if (f.op === 'cut' && !body) throw new CadError('CUT_NO_BODY')
      const d = profile(sk)
      let tool: Shape3D
      if (f.type === 'extrude') {
        if (f.op === 'cut' && f.through) {
          tool = d.sketchOnPlane(sk.plane, sk.offset - FAR / 2).extrude(FAR) as Shape3D
        } else {
          if (!pos(f.distance)) throw new CadError('BAD_VALUE')
          // 기본 방향: 돌출은 면 바깥쪽, 잘라내기는 안쪽
          const sign = sk.dir * (f.op === 'cut' ? -1 : 1) * (f.flip ? -1 : 1)
          tool = d.sketchOnPlane(sk.plane, sk.offset).extrude(sign * f.distance) as Shape3D
        }
      } else {
        if (!(f.angle > 0 && f.angle <= 360)) throw new CadError('BAD_VALUE')
        if (crossesAxis(sk, f.axis)) throw new CadError('REVOLVE_AXIS_CROSS')
        const fr = FRAMES[sk.plane]
        const origin = fr.n.map((n) => n * sk.offset) as [number, number, number]
        tool = d.sketchOnPlane(sk.plane, sk.offset)
          .revolve(f.axis === 'V' ? fr.y : fr.x, { origin, angle: f.angle }) as Shape3D
      }
      if (!body) { body = tool; continue }
      const before = measureVolume(body)
      const next = (f.op === 'cut' ? body.cut(tool) : body.fuse(tool)) as Shape3D
      const after = measureVolume(next)
      if (f.op === 'cut' && Math.abs(after) < 1e-3) throw new CadError('CUT_ALL')
      if (f.op === 'cut' && before - after < 1e-3) throw new CadError('CUT_NO_EFFECT')
      body = next
      if (solidCount(body) > 1) errors.push({ featureId: f.id, code: 'BODY_SPLIT' })
    } catch (e) {
      errors.push({ featureId: f.id, code: e instanceof CadError ? e.code : 'KERNEL_FAIL' })
      if (!(e instanceof CadError)) console.warn('kernel', f, e)
    }
  }
  return { shape: body, errors }
}

function solidCount(s: Shape3D) {
  const any = s as any
  return any.solids?.length ?? 1
}
export function metrics(s: Shape3D): Metrics {
  const [a, b] = s.boundingBox.bounds
  const size = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as [number, number, number]
  return { volume: measureVolume(s), area: measureArea(s), size, solids: solidCount(s) }
}
export function meshOf(s: Shape3D): MeshData {
  const m = s.mesh({ tolerance: 0.05, angularTolerance: 0.2 })
  const e = s.meshEdges({ tolerance: 0.05, angularTolerance: 0.2 })
  return {
    positions: new Float32Array(m.vertices), normals: new Float32Array(m.normals), indices: new Uint32Array(m.triangles),
    faceGroups: m.faceGroups, edges: new Float32Array(e.lines),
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
