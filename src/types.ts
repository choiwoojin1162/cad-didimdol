export type PlaneName = 'XY' | 'XZ' | 'YZ'
export type Pt = [number, number]
export type Entity =
  | { id: string; kind: 'rect'; x: number; y: number; w: number; h: number }
  | { id: string; kind: 'circle'; cx: number; cy: number; d: number }
  | { id: string; kind: 'line'; pts: Pt[]; closed: boolean }

export type SketchFeature = {
  id: string; type: 'sketch'; name: string; plane: PlaneName; offset: number
  /** 면 바깥 방향이 평면 법선과 같으면 1, 반대면 -1 */
  dir: 1 | -1; entities: Entity[]
}
export type ExtrudeFeature = {
  id: string; type: 'extrude'; name: string; sketchId: string; op: 'add' | 'cut'
  distance: number; through: boolean; flip: boolean
}
export type RevolveFeature = {
  id: string; type: 'revolve'; name: string; sketchId: string; op: 'add' | 'cut'
  axis: 'V' | 'H'; angle: number
}
export type Feature = SketchFeature | ExtrudeFeature | RevolveFeature
export type Doc = Feature[]

export type ErrorCode =
  | 'SKETCH_EMPTY' | 'SKETCH_OPEN' | 'SKETCH_INVALID' | 'SKETCH_MISSING' | 'REVOLVE_AXIS_CROSS'
  | 'CUT_NO_BODY' | 'CUT_NO_EFFECT' | 'CUT_ALL' | 'BAD_VALUE' | 'BODY_SPLIT' | 'KERNEL_FAIL'
export type FeatureError = { featureId: string; code: ErrorCode }

export type Metrics = { volume: number; area: number; size: [number, number, number]; solids: number }
export type MeshData = {
  positions: Float32Array; normals: Float32Array; indices: Uint32Array
  faceGroups: { start: number; count: number; faceId: number }[]
  edges: Float32Array
}
export type BuildResult = { mesh: MeshData | null; metrics: Metrics | null; errors: FeatureError[] }

export type GradeResult = {
  pass: boolean
  checks: { key: 'solids' | 'size' | 'volume' | 'area' | 'match'; ok: boolean; got: number | number[]; want: number | number[] }[]
}
