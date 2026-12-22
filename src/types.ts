export type PlaneName = 'XY' | 'XZ' | 'YZ'
export type Pt = [number, number]
/** 사용자가 확정한 치수 이름. 없는 치수는 아직 정해지지 않은 것(보라색)입니다. */
export type Fix = { fix?: Record<string, true> }
export type Entity =
  | ({ id: string; kind: 'rect'; x: number; y: number; w: number; h: number } & Fix)
  | ({ id: string; kind: 'circle'; cx: number; cy: number; d: number } & Fix)
  | ({ id: string; kind: 'poly'; cx: number; cy: number; s: number; n: number } & Fix)
  | ({ id: string; kind: 'slot'; cx: number; cy: number; l: number; d: number; v?: boolean } & Fix)
  | ({ id: string; kind: 'line'; pts: Pt[]; closed: boolean; hv?: ('H' | 'V' | '')[] } & Fix)

export type SketchFeature = {
  id: string; type: 'sketch'; name: string; plane: PlaneName; offset: number
  /** 면 바깥 방향이 평면 법선과 같으면 1, 반대면 -1 */
  dir: 1 | -1; entities: Entity[]
}
export type ExtrudeFeature = {
  id: string; type: 'extrude'; name: string; sketchId: string; op: 'add' | 'cut'
  distance: number; through: boolean; flip: boolean; mid?: boolean
}
export type RevolveFeature = {
  id: string; type: 'revolve'; name: string; sketchId: string; op: 'add' | 'cut'
  axis: 'V' | 'H'; angle: number
}
export type PatternFeature = {
  id: string; type: 'pattern'; name: string; targetId: string; kind: 'rect' | 'circ'
  nx: number; dx: number; ny: number; dy: number; n: number; angle: number; cu: number; cv: number
}
export type MirrorFeature = { id: string; type: 'mirror'; name: string; targetId: string; axis: 'V' | 'H'; at: number }
type EdgeWork<T> = { id: string; type: T; name: string; size: number; where: 'pick' | 'vertical' | 'top' | 'all'; edges: number[][] }
export type EdgeFeature = EdgeWork<'fillet'> | EdgeWork<'chamfer'>
/** 면 위의 한 점에 뚫는 구멍. u, v는 그 평면의 좌표입니다. */
export type HoleFeature = {
  id: string; type: 'hole'; name: string; plane: PlaneName; offset: number; dir: 1 | -1; u: number; v: number
  d: number; through: boolean; depth: number; bore: boolean; bd: number; bdepth: number
}
export type FaceRef = { plane: PlaneName; offset: number; dir: 1 | -1 }
export type ShellFeature = { id: string; type: 'shell'; name: string; t: number; open: FaceRef[] }
export type Feature = HoleFeature | ShellFeature | SketchFeature | ExtrudeFeature | RevolveFeature | PatternFeature | MirrorFeature | EdgeFeature
export type Doc = Feature[]

export type ErrorCode =
  | 'SKETCH_EMPTY' | 'SKETCH_OPEN' | 'SKETCH_INVALID' | 'SKETCH_MISSING' | 'REVOLVE_AXIS_CROSS'
  | 'CUT_NO_BODY' | 'CUT_NO_EFFECT' | 'CUT_ALL' | 'BAD_VALUE' | 'BODY_SPLIT' | 'KERNEL_FAIL'
  | 'TARGET_MISSING' | 'BAD_COUNT' | 'NO_BODY' | 'NO_EDGE' | 'EDGE_LOST' | 'EDGE_TOO_BIG' | 'BORE_SMALL' | 'FACE_LOST' | 'SHELL_FAIL'
export type FeatureError = { featureId: string; code: ErrorCode }

export type Metrics = { volume: number; area: number; size: [number, number, number]; min: [number, number, number]; solids: number }
export type MeshData = {
  positions: Float32Array; normals: Float32Array; indices: Uint32Array
  faceGroups: { start: number; count: number; faceId: number }[]
  edges: Float32Array
  edgeGroups: { start: number; count: number; mid: number[] }[]
}
export type BuildResult = { mesh: MeshData | null; metrics: Metrics | null; errors: FeatureError[] }

export type GradeResult = {
  pass: boolean
  checks: { key: 'solids' | 'size' | 'volume' | 'area' | 'match'; ok: boolean; got: number | number[]; want: number | number[] }[]
}

export type Views = Record<'front' | 'top' | 'right', { visible: string[]; hidden: string[]; box: [number, number, number, number] }>
