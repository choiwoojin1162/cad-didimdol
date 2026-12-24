import type { Geo } from './sketch/geo.ts'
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

/** 면이 어디서 나온 것인지. 앞 작업의 치수가 바뀌면 그 면을 따라갑니다. */
export type Link = { f: string; side: 'start' | 'end' } | { f: string; curve: string }
export type FaceRef = { plane: PlaneName; offset: number; dir: 1 | -1; link?: Link }
type Base = { id: string; name: string; /** 억제: 지우지 않고 계산에서만 뺍니다 */ off?: boolean; /** 숫자 칸에 넣은 식 (칸 이름 -> 식) */ ex?: Record<string, string> }
export type SketchFeature = Base & FaceRef & { type: 'sketch'; geo: Geo; /** 예전 형식. 열 때 geo로 옮깁니다 */ entities?: Entity[] }
type FromSketch = { sketchId: string; op: 'add' | 'cut' | 'int'; /** 고른 영역. 없으면 저절로 고릅니다 */ pick?: string[] }
export type ExtrudeFeature = Base & FromSketch & {
  type: 'extrude'; distance: number; through: boolean; flip: boolean; mid?: boolean
  /** 반대쪽으로도 미는 거리 */ back?: number; /** 이 면까지 */ to?: FaceRef; /** 옆면 기울기(도). 양수면 끝이 넓어집니다 */ taper?: number
}
/** axis: 세로축 V, 가로축 H, 또는 스케치 선의 id */
export type RevolveFeature = Base & FromSketch & { type: 'revolve'; axis: string; angle: number }
export type LoftFeature = Base & { type: 'loft'; sketchId: string; toId: string; op: 'add' | 'cut' | 'int' }
export type SweepFeature = Base & { type: 'sweep'; sketchId: string; pathId: string; op: 'add' | 'cut' | 'int' }
export type PatternFeature = Base & {
  type: 'pattern'; targetId: string; kind: 'rect' | 'circ'
  nx: number; dx: number; ny: number; dy: number; n: number; angle: number; cu: number; cv: number
}
export type MirrorFeature = Base & { type: 'mirror'; targetId: string; axis: 'V' | 'H'; at: number }
type EdgeWork<T> = Base & { type: T; size: number; where: 'pick' | 'vertical' | 'top' | 'all'; edges: number[][] }
export type EdgeFeature = EdgeWork<'fillet'> | EdgeWork<'chamfer'>
/** 면 위의 한 점에 뚫는 구멍. u, v는 그 평면의 좌표입니다. */
export type HoleKind = 'simple' | 'cbore' | 'csink' | 'tap'
export type HoleFeature = Base & FaceRef & {
  type: 'hole'; kind: HoleKind; u: number; v: number; d: number; through: boolean; depth: number
  /** 자리파기·접시 머리의 지름과 깊이 */ bd: number; bdepth: number; /** 나사 규격 (M8 등) */ size?: string
  /** 드릴 끝의 118도 뾰족한 바닥 */ tip?: boolean; /** 예전 형식 */ bore?: boolean
}
export type ShellFeature = Base & { type: 'shell'; t: number; open: FaceRef[] }
/** 작업평면: 기준면에서 d만큼 떨어진 평면. offset은 계산된 위치입니다. */
export type PlaneFeature = Base & { type: 'plane'; plane: PlaneName; from: FaceRef; d: number; offset: number }
/** 이름 붙인 숫자. 치수에 이름이나 식을 넣으면 함께 바뀝니다. */
export type ParamFeature = Base & { type: 'param'; expr: string; v: number }
/** 부품 끝 표식. 이 아래의 작업은 잠시 없는 것으로 봅니다. */
export type EndMark = Base & { type: 'end' }
export type MaterialFeature = Base & { type: 'material' }
export type Solidish = ExtrudeFeature | RevolveFeature | LoftFeature | SweepFeature
export type Feature = HoleFeature | ShellFeature | SketchFeature | Solidish | PatternFeature | MirrorFeature | EdgeFeature | PlaneFeature | ParamFeature | EndMark | MaterialFeature
export type Doc = Feature[]

export type ErrorCode =
  | 'SKETCH_EMPTY' | 'SKETCH_OPEN' | 'PICK_LOST' | 'PATH_BAD' | 'LOFT_BAD' | 'TAPER_BAD' | 'TO_BAD' | 'EXPR_BAD' | 'CUT_INT' | 'SKETCH_MISSING' | 'REVOLVE_AXIS_CROSS'
  | 'CUT_NO_BODY' | 'CUT_NO_EFFECT' | 'CUT_ALL' | 'BAD_VALUE' | 'BODY_SPLIT' | 'KERNEL_FAIL'
  | 'TARGET_MISSING' | 'BAD_COUNT' | 'NO_BODY' | 'NO_EDGE' | 'EDGE_LOST' | 'EDGE_TOO_BIG' | 'BORE_SMALL' | 'FACE_LOST' | 'SHELL_FAIL'
export type FeatureError = { featureId: string; code: ErrorCode }

export type Metrics = { volume: number; area: number; size: [number, number, number]; min: [number, number, number]; solids: number; /** 무게중심 */ com: [number, number, number] }
export type MeshData = {
  positions: Float32Array; normals: Float32Array; indices: Uint32Array
  faceGroups: { start: number; count: number; faceId: number; /** 측정값 */ kind: string; area: number; n?: number[]; c: number[]; r?: number; /** 원기둥 축의 방향 */ axis?: number[] }[]
  edges: Float32Array
  edgeGroups: { start: number; count: number; mid: number[]; kind: string; len: number; r?: number; c?: number[]; dir?: number[] }[]
}
export type BuildResult = { mesh: MeshData | null; metrics: Metrics | null; errors: FeatureError[] }

export type GradeResult = {
  pass: boolean
  checks: { key: 'solids' | 'size' | 'volume' | 'area' | 'match'; ok: boolean; got: number | number[]; want: number | number[] }[]
}

export type FlatView = { visible: string[]; hidden: string[]; box: [number, number, number, number] }
/** 원기둥이나 구멍의 테두리: 중심, 반지름, 원이 바라보는 방향 */
export type Round = { c: [number, number, number]; r: number; n: [number, number, number]; /** 입체도에서 보이는지 */ seen?: boolean; /** 입체도에서 가려지지 않은 테두리의 점 */ rim?: [number, number, number][] }
export type Views = Record<'front' | 'top' | 'right' | 'iso', FlatView> & {
  /** 단면도 A-A: 자른 위치(x)와 잘린 면의 윤곽(빗금 칠할 곳) */ cut: (FlatView & { at: number; hatch: string }) | null
  rounds: Round[]; min: [number, number, number]; size: [number, number, number]
}
