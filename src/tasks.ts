import type { Doc, Entity, Feature, PatternFeature, PlaneName } from './types.ts'
import type { Dim3, P3, ViewName } from './project.ts'
import { TASKS_A } from './tasks-a.ts'
import { TASKS_B } from './tasks-b.ts'
import { FASTER } from './tasks-fast.ts'

// 과제는 데이터입니다. 과제를 늘리려면 여기에 하나 더 적으면 됩니다.
export type StepNeed =
  | { sketch: PlaneName | 'face' | 'any' }
  | { draw: Entity['kind']; count: number }
  | { feature: 'extrude' | 'revolve'; op: 'add' | 'cut'; count: number }
  | { made: 'pattern' | 'mirror' | 'fillet' | 'chamfer' }
  | { when: (doc: Doc) => boolean }
  | { submit: true }
export type Step = { text: string; inventor: string; need: StepNeed; button: string }
export type Task = {
  id: string; level: '기본' | '중급' | '심화' | '실전'; title: string; goal: string; concept: string; dims: string[]; answer: Doc; steps: Step[]; hints: string[]
  /** 가장 손이 덜 가는 방법. 없으면 answer가 그것입니다 */ fast?: Doc; /** 초보자가 흔히 하는 느린 방법 (검사용) */ slow?: Doc
  /** 처음부터 주어지는 부품 (설계 변경 과제) */ start?: Doc
  /** 도면에 적을 치수. 없으면 전체 크기와 구멍 지름만 저절로 적습니다 */ draw?: Dim3[]
}

const sk = (id: string, plane: PlaneName, offset: number, entities: Entity[]): Feature =>
  ({ id, type: 'sketch', name: id, plane, offset, dir: 1, geo: undefined!, entities })
const rect = (x: number, y: number, w: number, h: number): Entity => ({ id: `r${x}${y}`, kind: 'rect', x, y, w, h })
const circ = (cx: number, cy: number, d: number): Entity => ({ id: `c${cx}${cy}${d}`, kind: 'circle', cx, cy, d })
const line = (...pts: [number, number][]): Entity => ({ id: 'l', kind: 'line', pts, closed: true })
const ext = (id: string, sketchId: string, distance: number, op: 'add' | 'cut' = 'add', through = false): Feature =>
  ({ id, type: 'extrude', name: id, sketchId, op, distance, through, flip: false })

const pat = (id: string, targetId: string, p: Partial<PatternFeature>): Feature =>
  ({ id, type: 'pattern', name: id, targetId, kind: 'rect', nx: 1, dx: 0, ny: 1, dy: 0, n: 1, angle: 360, cu: 0, cv: 0, ...p })
/** 크기가 다른 두 원을 접선으로 이은 링크 */
const link = (R: number, r: number, d: number, h1: number, h2: number): Feature => {
  const s = (R - r) / d, c = Math.sqrt(1 - s * s), p = (id: string, x: number, k: number, up: number) => ({ id, x: x + k * s, y: up * k * c })
  return { id: 's1', type: 'sketch', name: 's1', plane: 'XY', offset: 0, dir: 1, geo: {
    pts: [{ id: 'o', x: 0, y: 0 }, { id: 'q', x: d, y: 0 }, p('a', 0, R, 1), p('b', 0, R, -1), p('e', d, r, -1), p('f', d, r, 1)],
    cur: [{ id: 'A', kind: 'arc', c: 'o', a: 'a', b: 'b' }, { id: 'L1', kind: 'line', a: 'b', b: 'e' }, { id: 'B', kind: 'arc', c: 'q', a: 'e', b: 'f' }, { id: 'L2', kind: 'line', a: 'f', b: 'a' }, { id: 'h', kind: 'circle', c: 'o', r: h1 / 2 }, { id: 'i', kind: 'circle', c: 'q', r: h2 / 2 }], con: [] } }
}
/** 치수 하나를 여러 뷰에 같이 적습니다. 뷰마다 밀어 낼 방향과 칸 수를 줍니다. */
const D = (a: P3, b: P3, ...where: [ViewName, P3, number?][]): Dim3[] => where.map(([v, o, k]) => ({ v, a, b, o, ...(k ? { k } : {}) }))
const R: P3 = [1, 0, 0], L: P3 = [-1, 0, 0], UP: P3 = [0, 0, 1], DN: P3 = [0, 0, -1], FR: P3 = [0, -1, 0], BK: P3 = [0, 1, 0]
/** 점 p에서 중심 c, 반지름 r인 원에 그은 접선의 접점. side는 어느 쪽 접선인지 */
const touch = (p: [number, number], c: [number, number], r: number, side: 1 | -1): [number, number] => {
  const d = Math.hypot(p[0] - c[0], p[1] - c[1]), a = Math.atan2(p[1] - c[1], p[0] - c[0]) + side * Math.acos(r / d)
  return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]
}
/** 레버 팔의 접선이 x = 40에서 지나는 y */
const ARM = 16 / Math.sqrt(0.99)
/** 윗면에 바로 뚫는 관통 구멍 */
const hole = (id: string, z: number, u: number, v: number, d: number): Feature => ({ id, type: 'hole', name: id, plane: 'XY', offset: z, dir: 1, kind: 'simple', u, v, d, through: true, depth: 10, bd: 14, bdepth: 4 })
const mid = (f: Feature): Feature => ({ ...f, mid: true }) as Feature
const SUBMIT: Step = { text: '[채점]을 눌러 확인하세요.', inventor: '검사 · 측정', need: { submit: true }, button: 'submit' }

export const TASKS: Task[] = [
  {
    id: 'block', level: '기본', title: '1. 블록', concept: '스케치 → 치수 → 돌출',
    goal: '가로 60, 세로 40, 높이 20짜리 블록을 만드세요.',
    dims: ['가로 60', '세로 40', '높이 20'],
    answer: [sk('s1', 'XY', 0, [rect(0, 0, 60, 40)]), ext('e1', 's1', 20)],
    steps: [
      { text: '바닥에 그림판을 놓습니다. [2D 스케치]를 누르고 윗면(XY)을 고르세요.', inventor: '2D 스케치 시작', need: { sketch: 'XY' }, button: 'sketch' },
      { text: '[직사각형]으로 두 모서리를 클릭한 뒤, 왼쪽 특성 창에서 가로 60, 세로 40을 입력하세요. 선이 보라색에서 검은색으로 바뀌면 확정된 것입니다.', inventor: '직사각형 · 치수', need: { draw: 'rect', count: 1 }, button: 'rect' },
      { text: '[스케치 마무리] 후 [돌출]을 누르고 거리 20을 입력하세요. 스케치는 두께가 없는 그림이라, 돌출로 두께를 줘야 덩어리가 됩니다.', inventor: '스케치 마무리 · 돌출', need: { feature: 'extrude', op: 'add', count: 1 }, button: 'extrude' },
      { text: '[채점]을 눌러 확인하세요.', inventor: '검사 · 측정', need: { submit: true }, button: 'submit' },
    ],
    hints: ['CAD는 평면에 그린 그림을 밀어 올려서 입체를 만듭니다.', '대충 그리고 나서 숫자로 고치는 것이 정상입니다.'],
  },
  {
    id: 'plate', level: '기본', title: '2. 구멍 뚫린 판', concept: '면 위에 스케치 → 잘라내기',
    goal: '80 × 50 × 10 판의 한가운데에 지름 16 구멍을 관통시키세요.',
    dims: ['판 80 × 50 × 10', '구멍 지름 16', '구멍 위치: 판의 한가운데'],
    answer: [sk('s1', 'XY', 0, [rect(-40, -25, 80, 50)]), ext('e1', 's1', 10), sk('s2', 'XY', 10, [circ(0, 0, 16)]), ext('e2', 's2', 10, 'cut', true)],
    fast: [sk('s1', 'XY', 0, [rect(-40, -25, 80, 50), circ(0, 0, 16)]), ext('e1', 's1', 10)],
    steps: [
      { text: '윗면(XY) 스케치에 80 × 50 사각형을 그리세요.', inventor: '2D 스케치 · 직사각형', need: { draw: 'rect', count: 1 }, button: 'rect' },
      { text: '거리 10으로 돌출하세요.', inventor: '돌출', need: { feature: 'extrude', op: 'add', count: 1 }, button: 'extrude' },
      { text: '3D 화면에서 판의 윗면을 클릭해 고른 뒤 [2D 스케치]를 누르세요.', inventor: '면에 새 스케치', need: { sketch: 'face' }, button: 'sketch' },
      { text: '[원]을 그리고 지름 16, 중심을 판 한가운데로 맞추세요.', inventor: '원 · 치수', need: { draw: 'circle', count: 1 }, button: 'circle' },
      { text: '[잘라내기]에서 [관통]을 고르세요.', inventor: '돌출 → 잘라내기 · 전체 관통', need: { feature: 'extrude', op: 'cut', count: 1 }, button: 'cut' },
      { text: '[채점]을 눌러 확인하세요.', inventor: '검사 · 측정', need: { submit: true }, button: 'submit' },
    ],
    hints: ['사각형의 시작점이 (0, 0)이고 크기가 80 × 50이면 한가운데는 (40, 25)입니다.', '구멍도 그림입니다. 원을 그리고, 밀어 올리는 대신 파냅니다.'],
  },
  {
    id: 'bracket', level: '기본', title: '3. ㄴ자 브래킷', concept: '정면 스케치 · 선으로 닫힌 모양',
    goal: '정면에서 본 ㄴ자(가로 60, 높이 40, 두께 10)를 폭 30만큼 돌출하세요.',
    dims: ['전체 가로 60', '전체 높이 40', '두께 10', '폭(깊이) 30'],
    answer: [sk('s1', 'XZ', 0, [line([0, 0], [60, 0], [60, 10], [10, 10], [10, 40], [0, 40])]), ext('e1', 's1', 30)],
    steps: [
      { text: '[2D 스케치]에서 이번에는 정면(XZ)을 고르세요. ㄴ자가 보이는 방향입니다.', inventor: '2D 스케치 · XZ 평면', need: { sketch: 'XZ' }, button: 'sketch' },
      { text: '[선]으로 ㄴ자를 한 바퀴 돌고 시작점을 다시 클릭해 닫으세요. 원점에서 시작하고, 왼쪽 특성 창에서 치수를 넣어 모두 검은색으로 만드세요.', inventor: '선 · 닫힌 프로파일', need: { draw: 'line', count: 1 }, button: 'line' },
      { text: '거리 30으로 돌출하세요.', inventor: '돌출', need: { feature: 'extrude', op: 'add', count: 1 }, button: 'extrude' },
      { text: '[채점]을 눌러 확인하세요.', inventor: '검사 · 측정', need: { submit: true }, button: 'submit' },
    ],
    hints: ['꼭짓점 순서: (0,0) → (60,0) → (60,10) → (10,10) → (10,40) → (0,40) → 처음으로.', '모양이 끊겨 있으면 입체가 되지 않습니다. 시작점에서 끝나야 합니다.'],
  },
  {
    id: 'shaft', level: '기본', title: '4. 단차 축', concept: '반쪽 단면 → 회전',
    goal: '아래는 지름 40 · 높이 10, 위는 지름 20 · 높이 30인 축을 회전으로 만드세요.',
    dims: ['아래 지름 40, 높이 10', '위 지름 20, 높이 30', '전체 높이 40'],
    answer: [sk('s1', 'XZ', 0, [line([0, 0], [20, 0], [20, 10], [10, 10], [10, 40], [0, 40])]), { id: 'e1', type: 'revolve', name: 'e1', sketchId: 's1', op: 'add', axis: 'V', angle: 360 }],
    steps: [
      { text: '정면(XZ)에 스케치를 여세요. 파란 세로축이 회전축입니다.', inventor: '2D 스케치 · XZ 평면', need: { sketch: 'XZ' }, button: 'sketch' },
      { text: '[선]으로 축의 오른쪽 반쪽 단면만 그려 닫으세요. 지름이 아니라 반지름으로 그리고, 치수를 넣어 모두 검은색으로 만드세요.', inventor: '선 · 닫힌 프로파일', need: { draw: 'line', count: 1 }, button: 'line' },
      { text: '[회전]을 누르고 세로축, 360도를 고르세요.', inventor: '회전', need: { feature: 'revolve', op: 'add', count: 1 }, button: 'revolve' },
      { text: '[채점]을 눌러 확인하세요.', inventor: '검사 · 측정', need: { submit: true }, button: 'submit' },
    ],
    hints: ['꼭짓점 순서: (0,0) → (20,0) → (20,10) → (10,10) → (10,40) → (0,40) → 처음으로.', '단면이 회전축을 넘어가면 겹쳐서 만들 수 없습니다.'],
  },
  {
    id: 'holes4', level: '중급', title: '5. 볼트 구멍 4개', concept: '직사각형 패턴',
    goal: '구멍은 하나만 뚫고, 나머지 3개는 간격을 입력해 복사하세요.',
    dims: ['판 100 × 60 × 8', '구멍 지름 8, 관통', '구멍 중심: 양쪽 가장자리에서 15', '구멍 간격: 가로 70, 세로 30'],
    answer: [sk('s1', 'XY', 0, [rect(0, 0, 100, 60)]), ext('e1', 's1', 8), sk('s2', 'XY', 8, [circ(15, 15, 8)]), ext('e2', 's2', 8, 'cut', true), pat('p1', 'e2', { nx: 2, dx: 70, ny: 2, dy: 30 })],
    steps: [
      { text: '100 × 60 사각형을 8만큼 돌출해 판을 만드세요.', inventor: '스케치 · 돌출', need: { feature: 'extrude', op: 'add', count: 1 }, button: 'extrude' },
      { text: '윗면에 지름 8 원을 (15, 15)에 하나만 그려 관통하세요.', inventor: '돌출 → 잘라내기', need: { feature: 'extrude', op: 'cut', count: 1 }, button: 'cut' },
      { text: '[직사각형 패턴]을 누르고 가로 2개·간격 70, 세로 2개·간격 30을 입력하세요.', inventor: '직사각형 패턴', need: { made: 'pattern' }, button: 'rectPattern' }, SUBMIT,
    ],
    hints: ['같은 구멍을 네 번 그리면 나중에 지름을 바꿀 때 네 번 고쳐야 합니다. 패턴은 한 번이면 됩니다.', '간격은 구멍 중심에서 다음 구멍 중심까지입니다: 100 − 15 − 15 = 70.'],
  },
  {
    id: 'ring', level: '중급', title: '6. 원형 플랜지', concept: '원형 패턴',
    goal: '원판 둘레에 볼트 구멍 6개를 같은 각도로 배치하세요.',
    dims: ['원판 지름 90, 두께 10', '가운데 구멍 지름 30', '볼트 구멍 지름 9, 6개', '볼트 구멍 중심이 놓이는 원의 지름 65'],
    answer: [sk('s1', 'XY', 0, [circ(0, 0, 90), circ(0, 0, 30)]), ext('e1', 's1', 10), sk('s2', 'XY', 10, [circ(32.5, 0, 9)]), ext('e2', 's2', 10, 'cut', true), pat('p1', 'e2', { kind: 'circ', n: 6 })],
    steps: [
      { text: '원점에 지름 90과 지름 30 원을 겹쳐 그리고 10만큼 돌출하세요. 안쪽 원은 구멍이 됩니다.', inventor: '스케치 · 돌출', need: { feature: 'extrude', op: 'add', count: 1 }, button: 'extrude' },
      { text: '윗면의 (32.5, 0)에 지름 9 원을 그려 관통하세요. 32.5는 65의 절반입니다.', inventor: '돌출 → 잘라내기', need: { feature: 'extrude', op: 'cut', count: 1 }, button: 'cut' },
      { text: '[원형 패턴]을 누르고 개수 6을 입력하세요.', inventor: '원형 패턴', need: { made: 'pattern' }, button: 'circPattern' }, SUBMIT,
    ],
    hints: ['두 원의 중심을 원점 (0, 0)에 맞추면 패턴 중심도 (0, 0)이 됩니다.', '중심에서 구멍까지의 거리는 지름 65의 절반인 32.5입니다.'],
  },
  {
    id: 'trim', level: '중급', title: '7. 모서리 다듬기', concept: '모깎기 · 모따기',
    goal: '블록의 세로 모서리는 둥글게, 윗면 둘레는 비스듬히 깎으세요.',
    dims: ['블록 60 × 40 × 20', '세로 모서리 4개: 모깎기 반지름 8', '윗면 둘레: 모따기 2'],
    answer: [sk('s1', 'XY', 0, [rect(0, 0, 60, 40)]), ext('e1', 's1', 20), { id: 'f1', type: 'fillet', name: 'f1', size: 8, where: 'vertical', edges: [] }, { id: 'f2', type: 'chamfer', name: 'f2', size: 2, where: 'top', edges: [] }],
    steps: [
      { text: '60 × 40 × 20 블록을 만드세요.', inventor: '스케치 · 돌출', need: { feature: 'extrude', op: 'add', count: 1 }, button: 'extrude' },
      { text: '3D 화면에서 세로 모서리 4개를 클릭하거나, [모깎기]를 누른 뒤 [세로 모서리 전부]를 고르세요. 반지름은 8입니다.', inventor: '모깎기', need: { made: 'fillet' }, button: 'fillet' },
      { text: '[모따기]를 누르고 [윗면 둘레], 크기 2를 고르세요.', inventor: '모따기', need: { made: 'chamfer' }, button: 'chamfer' }, SUBMIT,
    ],
    hints: ['큰 모깎기를 먼저 하고 모따기를 나중에 하는 편이 안전합니다.', '실제 부품은 손을 다치지 않게, 또 조립이 쉽게 모서리를 깎아 둡니다.'],
  },
  {
    id: 'mirror', level: '중급', title: '8. 대칭 받침', concept: '대칭 복사',
    goal: '왼쪽 원기둥만 만들고 오른쪽은 대칭으로 복사하세요.',
    dims: ['판 100 × 40 × 10', '원기둥 지름 20, 판 위로 15', '왼쪽 원기둥 중심: 왼쪽 끝에서 20, 세로 한가운데', '오른쪽은 좌우 대칭'],
    answer: [sk('s1', 'XY', 0, [rect(0, 0, 100, 40)]), ext('e1', 's1', 10), sk('s2', 'XY', 10, [circ(20, 20, 20)]), ext('e2', 's2', 15), { id: 'm1', type: 'mirror', name: 'm1', targetId: 'e2', axis: 'V', at: 50 }],
    steps: [
      { text: '100 × 40 사각형을 10만큼 돌출하세요.', inventor: '스케치 · 돌출', need: { feature: 'extrude', op: 'add', count: 1 }, button: 'extrude' },
      { text: '윗면 (20, 20)에 지름 20 원을 그려 15만큼 돌출하세요.', inventor: '돌출', need: { feature: 'extrude', op: 'add', count: 2 }, button: 'extrude' },
      { text: '[미러]을 누르세요. 기준선은 판의 한가운데인 50입니다.', inventor: '미러', need: { made: 'mirror' }, button: 'mirror' }, SUBMIT,
    ],
    hints: ['대칭 기준선은 거울이 서 있는 위치입니다.', '판이 0에서 시작해 100에서 끝나면 한가운데는 50입니다.'],
  },
  {
    id: 'nut', level: '중급', title: '9. 육각 너트', concept: '다각형 · 모따기',
    goal: '육각형을 돌출하고 가운데를 뚫으세요. 나사산은 만들지 않습니다.',
    dims: ['맞변 거리 24인 육각형', '두께 12', '가운데 구멍 지름 14'],
    answer: [sk('s1', 'XY', 0, [{ id: 'n', kind: 'poly', cx: 0, cy: 0, s: 24, n: 6 }, circ(0, 0, 14)]), ext('e1', 's1', 12)],
    steps: [
      { text: '[폴리곤]을 원점에 그리고 변 6개, 맞변 거리 24를 입력하세요.', inventor: '폴리곤', need: { draw: 'poly', count: 1 }, button: 'poly' },
      { text: '같은 스케치에 지름 14 원을 원점에 그리세요.', inventor: '원', need: { draw: 'circle', count: 1 }, button: 'circle' },
      { text: '12만큼 돌출하세요.', inventor: '돌출', need: { feature: 'extrude', op: 'add', count: 1 }, button: 'extrude' }, SUBMIT,
    ],
    hints: ['맞변 거리는 마주 보는 두 변 사이의 거리이고, 스패너 크기와 같습니다.', '스케치 안쪽에 그린 도형은 돌출하면 구멍이 됩니다.'],
  },
  {
    id: 'link', level: '중급', title: '10. 연결 링크', concept: '접선 구속',
    goal: '크기가 다른 두 원을 매끄러운 직선으로 이어 링크를 만드세요. 접점의 좌표는 계산하지 않아도 됩니다.',
    dims: ['왼쪽 둥근 끝 지름 40, 구멍 지름 16', '오른쪽 둥근 끝 지름 24, 구멍 지름 10', '두 중심 사이 거리 60', '두 원을 잇는 직선 2개: 원과 접선', '두께 10'],
    answer: [link(20, 12, 60, 16, 10), ext('e1', 's1', 10)],
    steps: [
      { text: '윗면(XY)에서 원점에 지름 40 원, (60, 0)에 지름 24 원을 그리세요. 두 번째 원은 빨간 축 위에 중심을 찍고 [중심 X]에 60을 넣으면 됩니다.', inventor: '원 · 치수', need: { draw: 'circle', count: 2 }, button: 'circle' },
      { text: '[선]으로 큰 원의 위쪽 테두리에서 작은 원의 위쪽 테두리까지 이으세요. 아래쪽도 하나 더 그립니다. 대충 이어도 됩니다.', inventor: '선', need: { when: (d) => d.some((f) => f.type === 'sketch' && f.geo?.cur.filter((c) => c.kind === 'line' && !c.aux).length >= 2) }, button: 'line' },
      { text: '구속조건 [접선]을 누르고 선과 원을 차례로 클릭하세요. 선마다 양쪽 원에 한 번씩, 모두 네 번입니다. 선이 돌아가 원에 매끄럽게 붙습니다.', inventor: '접선 구속', need: { when: (d) => d.some((f) => f.type === 'sketch' && f.geo?.con.filter((c) => c.type === 'tan').length >= 4) }, button: 'k:tan' },
      { text: '같은 중심에 구멍이 될 지름 16, 지름 10 원을 그린 뒤 10만큼 돌출하세요.', inventor: '원 · 돌출', need: { feature: 'extrude', op: 'add', count: 1 }, button: 'extrude' }, SUBMIT,
    ],
    hints: ['접선은 선과 원이 꺾이지 않고 한 점에서만 닿는 상태입니다.', '원 안쪽에 남은 선은 지우지 않아도 돌출할 때 하나로 합쳐집니다.'],
  },
  {
    id: 'edit', level: '중급', title: '11. 설계 변경', concept: '치수 고치기 · 따라 바뀌는 모형',
    goal: '이미 만든 판의 주문이 바뀌었습니다. 새로 그리지 말고 치수만 고쳐서 맞추세요.',
    dims: ['가로 80 → 120', '두께 10 → 15', '가운데 구멍 지름 16: 여전히 한가운데', '네 귀퉁이 구멍 지름 8: 여전히 가장자리에서 10'],
    start: [
      { id: 's1', type: 'sketch', name: '스케치1', plane: 'XY', offset: 0, dir: 1, geo: undefined!, entities: [{ id: 'r', kind: 'rect', x: 0, y: 0, w: 80, h: 50, fix: { w: true, h: true, x: true, y: true } }] }, { ...ext('e1', 's1', 10), name: '돌출1' },
      { id: 's2', type: 'sketch', name: '스케치2', plane: 'XY', offset: 10, dir: 1, link: { f: 'e1', side: 'end' }, geo: { pts: [{ id: 'a', x: 0, y: 0, fixed: true, src: ['s1', 'p0'] }, { id: 'b', x: 80, y: 50, fixed: true, src: ['s1', 'p2'] }, { id: 'm', x: 40, y: 25 }], cur: [{ id: 'dg', kind: 'line', a: 'a', b: 'b', aux: true, proj: true }, { id: 'c', kind: 'circle', c: 'm', r: 8 }], con: [{ id: 'k1', type: 'mid', refs: ['m', 'dg'] }, { id: 'k2', type: 'dia', refs: ['c'], v: 16 }] } }, { ...ext('e2', 's2', 10, 'cut', true), name: '가운데 구멍' },
      { id: 's3', type: 'sketch', name: '스케치3', plane: 'XY', offset: 10, dir: 1, link: { f: 'e1', side: 'end' }, geo: undefined!, entities: [{ id: 'c', kind: 'circle', cx: 10, cy: 10, d: 8, fix: { cx: true, cy: true, d: true } }] }, { ...ext('e3', 's3', 10, 'cut', true), name: '귀퉁이 구멍' },
      { ...pat('p1', 'e3', { nx: 2, dx: 60, ny: 2, dy: 30 }), name: '직사각형패턴1' },
    ],
    answer: [sk('s1', 'XY', 0, [rect(0, 0, 120, 50)]), ext('e1', 's1', 15), sk('s2', 'XY', 0, [circ(60, 25, 16), circ(10, 10, 8), circ(110, 10, 8), circ(10, 40, 8), circ(110, 40, 8)]), ext('e2', 's2', 10, 'cut', true)],
    steps: [
      { text: '모형 트리에서 [돌출1] 아래의 [스케치1]을 두 번 클릭해 열고, 가로 80을 120으로 고친 뒤 마무리하세요. 가운데 구멍이 저절로 따라옵니다.', inventor: '스케치 편집 · 치수 수정', need: { when: (d) => d.some((f) => f.type === 'sketch' && f.geo?.con.some((c) => Math.abs((c.v ?? 0) - 120) < 1e-6)) }, button: 'finish' },
      { text: '트리에서 [돌출1]을 누르고 거리를 15로 고치세요.', inventor: '피처 편집', need: { when: (d) => d.some((f) => f.type === 'extrude' && Math.abs(f.distance - 15) < 1e-6) }, button: '' },
      { text: '오른쪽 구멍 두 개가 안쪽에 남았습니다. [직사각형패턴1]의 가로 간격을 100으로 고치세요.', inventor: '패턴 편집', need: { when: (d) => d.some((f) => f.type === 'pattern' && Math.abs(f.dx - 100) < 1e-6) }, button: '' }, SUBMIT,
    ],
    hints: ['가운데 구멍은 판의 대각선 한가운데에 묶어 두었기 때문에 판이 커져도 따라갑니다. 이런 것을 설계 의도라고 합니다.', '간격은 가로 120에서 양쪽 가장자리 10씩을 뺀 100입니다. 패턴 간격에 식을 넣으면 이것도 저절로 바뀝니다.'],
  },
  {
    id: 'flange', level: '심화', title: '12. 플랜지', concept: '지금까지 배운 것 모두',
    goal: '도면만 보고 혼자 만들어 보세요. 같은 부품을 Inventor로도 만들어 STEP으로 비교할 수 있습니다.',
    dims: ['판 80 × 60 × 12', '가운데 원기둥: 지름 40, 판 위로 20', '가운데 관통 구멍: 지름 20', '네 모서리 관통 구멍: 지름 8, 가장자리에서 10'],
    answer: [
      sk('s1', 'XY', 0, [rect(-40, -30, 80, 60)]), ext('e1', 's1', 12),
      sk('s2', 'XY', 12, [circ(0, 0, 40)]), ext('e2', 's2', 20),
      sk('s3', 'XY', 0, [circ(0, 0, 20), circ(-30, -20, 8), circ(30, -20, 8), circ(-30, 20, 8), circ(30, 20, 8)]), ext('e3', 's3', 1, 'cut', true),
    ],
    fast: [sk('s1', 'XY', 0, [rect(-40, -30, 80, 60), circ(0, 0, 20)]), ext('e1', 's1', 12), sk('s2', 'XY', 12, [circ(0, 0, 40), circ(0, 0, 20)]), ext('e2', 's2', 20), hole('h1', 12, -30, -20, 8), pat('p1', 'h1', { nx: 2, dx: 60, ny: 2, dy: 40 })],
    steps: [],
    hints: ['큰 덩어리부터: 판 → 원기둥 → 구멍 순서가 편합니다.', '구멍 5개는 스케치 하나에 모두 그려 한 번에 관통할 수 있습니다.'],
  },
  {
    id: 'pillow', level: '심화', title: '13. 베어링 받침대', concept: '도면 읽기 · 겹친 프로파일',
    goal: '도면을 보고 혼자 만드세요. 어느 방향에서 그리면 쉬운지부터 정해 보세요.',
    dims: ['바닥판: 가로 120, 깊이 40, 높이 15', '기둥: 폭 50, 바닥판 가운데', '위쪽은 반지름 25로 둥글고 그 중심 높이 50', '축 구멍 지름 25, 둥근 부분과 같은 중심', '바닥판 양쪽 관통 구멍 지름 10, 끝에서 15, 깊이 한가운데'],
    answer: [
      sk('s1', 'XZ', 0, [rect(0, 0, 120, 15), rect(35, 0, 50, 50), circ(60, 50, 50)]), ext('e1', 's1', 40),
      sk('s2', 'XZ', 0, [circ(60, 50, 25)]), ext('e2', 's2', 1, 'cut', true),
      sk('s3', 'XY', 15, [circ(15, -20, 10), circ(105, -20, 10)]), ext('e3', 's3', 1, 'cut', true),
    ],
    fast: [sk('s1', 'XZ', 0, [rect(-60, 0, 120, 15), rect(-25, 0, 50, 50), circ(0, 50, 50)]), ext('e1', 's1', 40), sk('s2', 'XZ', 0, [circ(0, 50, 25)]), ext('e2', 's2', 1, 'cut', true), hole('h1', 15, 45, -20, 10), { id: 'm1', type: 'mirror', name: 'm1', targetId: 'h1', axis: 'V', at: 0 }],
    steps: [], hints: ['정면(XZ)에서 사각형 2개와 원 1개를 겹쳐 그리면 한 번에 돌출됩니다.', '정면 스케치를 돌출하면 앞쪽(Y가 작아지는 쪽)으로 나옵니다. 바닥 구멍의 Y 좌표가 음수가 됩니다.'],
  },
  {
    id: 'pulley', level: '심화', title: '14. V벨트 풀리', concept: '회전 + 원형 패턴',
    goal: '반쪽 단면을 회전하고, 무게를 줄이는 구멍 4개를 원형 패턴으로 뚫으세요.',
    dims: ['바깥 지름 80, 폭 30, 축 구멍 지름 20', 'V홈: 바깥에서 폭 14, 바닥에서 폭 6, 깊이 10, 폭의 한가운데', '구멍 지름 8, 4개, 중심이 놓이는 원의 지름 40'],
    answer: [
      sk('s1', 'XZ', 0, [line([10, 0], [40, 0], [40, 8], [30, 12], [30, 18], [40, 22], [40, 30], [10, 30])]), { id: 'e1', type: 'revolve', name: 'e1', sketchId: 's1', op: 'add', axis: 'V', angle: 360 },
      sk('s2', 'XY', 30, [circ(20, 0, 8)]), ext('e2', 's2', 1, 'cut', true), pat('p1', 'e2', { kind: 'circ', n: 4 }),
    ],
    steps: [], hints: ['단면 순서: (10,0) → (40,0) → (40,8) → (30,12) → (30,18) → (40,22) → (40,30) → (10,30).', '축 구멍을 따로 뚫지 말고, 단면을 회전축에서 10만큼 띄우면 됩니다.'],
  },
  {
    id: 'rib', level: '심화', title: '15. 보강 브래킷', concept: '여러 평면에서 스케치',
    goal: 'ㄴ자 브래킷에 보강대와 볼트 구멍을 더하세요. 스케치 평면을 세 번 바꿔야 합니다.',
    dims: ['ㄴ자: 가로 80, 높이 60, 두께 10, 깊이 50', '보강대: 안쪽 모서리에서 가로 40, 높이 40인 직각삼각형', '보강대 두께 10, 깊이 한가운데', '바닥 구멍 지름 10, 2개: 오른쪽 끝에서 15, 앞뒤 가장자리에서 12.5'],
    answer: [
      sk('s1', 'XZ', 0, [line([0, 0], [80, 0], [80, 10], [10, 10], [10, 60], [0, 60])]), ext('e1', 's1', 50),
      sk('s2', 'XZ', 20, [line([10, 10], [50, 10], [10, 50])]), ext('e2', 's2', 10),
      sk('s3', 'XY', 10, [circ(65, -12.5, 10)]), ext('e3', 's3', 1, 'cut', true), pat('p1', 'e3', { ny: 2, dy: -25 }),
    ],
    steps: [], hints: ['정면 스케치의 [평면 위치]를 20으로 바꾸면 깊이 20인 곳에 그린 것이 됩니다.', '보강대는 깊이 50의 한가운데 10이므로 20에서 30까지입니다.'],
  },
  {
    id: 'pipe', level: '심화', title: '16. 굽은 손잡이', concept: '스윕 · 접선 호',
    goal: '둥근 단면이 굽은 길을 따라가게 해서 손잡이를 만드세요. 스케치가 두 개 필요합니다.',
    dims: ['단면: 지름 12 원', '길: 위로 40, 반지름 20으로 90도 꺾어서, 옆으로 40', '전체 높이 66, 전체 가로 66'],
    answer: [sk('s1', 'XY', 0, [circ(0, 0, 12)]),
      { id: 's2', type: 'sketch', name: 's2', plane: 'XZ', offset: 0, dir: 1, geo: { pts: [['a', 0, 0], ['b', 0, 40], ['m', 20, 40], ['c', 20, 60], ['d', 60, 60]].map(([id, x, y]) => ({ id: id as string, x: x as number, y: y as number })), cur: [{ id: 'l1', kind: 'line', a: 'a', b: 'b' }, { id: 'r', kind: 'arc', c: 'm', a: 'c', b: 'b' }, { id: 'l2', kind: 'line', a: 'c', b: 'd' }], con: [] } },
      { id: 'w', type: 'sweep', name: 'w', sketchId: 's1', pathId: 's2', op: 'add' }],
    steps: [], hints: ['바닥(XY)에 지름 12 원을, 정면(XZ)에 길을 그리세요. 길은 원점에서 출발합니다.', '길은 선으로 40만큼 올린 뒤 [A]를 눌러 호로 바꾸고 (20, 60)을 클릭하면 매끄럽게 이어집니다. 그다음 다시 선입니다.', '두 스케치를 마무리하고 [스윕]을 누르면 닫힌 쪽이 단면, 열린 쪽이 길이 됩니다.'],
  },
  {
    id: 'stand', level: '실전', title: '17. 축 지지대', concept: '도면 읽기 · 대칭 돌출',
    goal: '도면만 보고 만드세요. 축을 받치는 통과 받침판을 가운데 벽이 잇는 부품입니다. 도면을 누르면 크게 보입니다.',
    dims: ['받침판 100 × 60 × 12, 구멍 4개는 지름 10', '통: 바깥지름 44, 안지름 26, 길이 50, 중심 높이 55', '벽: 두께 12, 아래 폭 70, 양쪽 빗변은 통에 접선', '앞뒤, 좌우 모두 대칭'],
    answer: [sk('s1', 'XY', 0, [rect(-50, -30, 100, 60), ...[[-38, -18], [38, -18], [-38, 18], [38, 18]].map(([x, y]) => circ(x, y, 10))]), ext('e1', 's1', 12),
      sk('s2', 'XZ', 0, [line([-35, 12], [35, 12], touch([35, 12], [0, 55], 22, 1), touch([-35, 12], [0, 55], 22, -1))]), mid(ext('e2', 's2', 12)),
      sk('s3', 'XZ', 0, [circ(0, 55, 44)]), mid(ext('e3', 's3', 50)), sk('s4', 'XZ', 0, [circ(0, 55, 26)]), mid(ext('e4', 's4', 60, 'cut'))],
    fast: [sk('s1', 'XY', 0, [rect(-50, -30, 100, 60)]), ext('e1', 's1', 12), hole('h1', 12, -38, -18, 10), pat('p1', 'h1', { nx: 2, dx: 76, ny: 2, dy: 36 }),
      sk('s2', 'XZ', 0, [line([-35, 12], [35, 12], touch([35, 12], [0, 55], 22, 1), touch([-35, 12], [0, 55], 22, -1))]), mid(ext('e2', 's2', 12)), sk('s3', 'XZ', 0, [circ(0, 55, 44)]), mid(ext('e3', 's3', 50)), sk('s4', 'XZ', 0, [circ(0, 55, 26)]), mid(ext('e4', 's4', 60, 'cut'))],
    draw: [...D([-50, -30, 0], [50, -30, 0], ['front', DN, 2.7], ['iso', FR, 3]), ...D([-35, -6, 12], [35, -6, 12], ['front', DN, 3.1]), ...D([50, -30, 0], [50, 30, 0], ['iso', R, 3], ['cut', DN, 2]), ...D([-50, -30, 0], [-50, 30, 0], ['top', L, 2]),
      ...D([-50, -30, 0], [-50, -30, 12], ['front', L], ['iso', L]), ...D([50, 0, 0], [0, 0, 55], ['front', R, 1]), ...D([-38, -18, 12], [38, -18, 12], ['top', FR, 3], ['iso', FR, 2]), ...D([38, -18, 12], [38, 18, 12], ['top', R, 2.6], ['iso', R, 2]),
      ...D([0, -25, 77], [0, 25, 77], ['cut', UP], ['iso', UP]), ...D([0, -6, 12], [0, 6, 12], ['cut', UP, 1.6])],
    steps: [], hints: ['대칭인 부품은 원점을 한가운데 두고 그리면 편합니다. 받침판은 [중심 사각형]으로 원점에서 시작하세요.', '벽과 통은 정면(XZ)에 그리고 돌출 방향을 [양쪽으로 반씩]으로 고르면 앞뒤로 똑같이 나갑니다.', '벽의 빗변은 대충 그은 뒤 [접선] 구속으로 원에 붙이세요. 구멍은 마지막에 한 번에 뚫습니다.'],
  },
  {
    id: 'lever', level: '실전', title: '18. 레버', concept: '도면 읽기 · 키 홈',
    goal: '도면만 보고 만드세요. 큰 통과 작은 통을 얇은 팔이 잇습니다. 큰 구멍에는 축이 헛돌지 않게 하는 키 홈이 있습니다.',
    dims: ['큰 통: 바깥지름 40, 안지름 22, 높이 30', '작은 통: 바깥지름 24, 안지름 12, 높이 20', '중심 거리 80, 팔 두께 10 (두 통에 접선)', '키 홈: 폭 6, 구멍 중심에서 홈 바닥까지 14'],
    answer: [link(20, 12, 80, 22, 12), ext('e1', 's1', 10), sk('s2', 'XY', 0, [circ(0, 0, 40)]), ext('e2', 's2', 30), sk('s3', 'XY', 0, [circ(80, 0, 24)]), ext('e3', 's3', 20),
      sk('s4', 'XY', 0, [circ(0, 0, 22), circ(80, 0, 12)]), ext('e4', 's4', 30, 'cut', true), sk('s5', 'XY', 0, [rect(-3, 0, 6, 14)]), ext('e5', 's5', 30, 'cut', true)],
    draw: [...D([0, 0, 30], [80, 0, 20], ['top', FR, 4]), ...D([0, 0, 30], [80, 0, 30], ['iso', FR, 4]), ...D([-20, 0, 0], [-20, 0, 30], ['front', L]), ...D([92, 0, 0], [92, 0, 20], ['front', R], ['iso', R, 2]), ...D([40, -ARM, 0], [40, -ARM, 10], ['front', R, 0.7]), ...D([-20, 0, 0], [-20, 0, 30], ['iso', L, 2]), ...D([40, -ARM, 0], [40, -ARM, 10], ['iso', FR, 2]),
      ...D([-3, 14, 30], [3, 14, 30], ['top', BK], ['iso', BK, 3]), ...D([0, 0, 30], [0, 14, 30], ['top', L, 3.1], ['cut', UP])],
    steps: [], hints: ['팔은 10번 과제의 링크와 같은 방법입니다. 원 두 개와 접선 두 줄이면 됩니다.', '높이가 세 가지라서 돌출도 세 번입니다. 같은 스케치를 여러 번 쓰지 말고 통마다 하나씩 그리는 편이 고치기 쉽습니다.', '키 홈은 큰 구멍 위쪽에 폭 6짜리 사각형을 그려 관통으로 잘라냅니다.'],
  },
  {
    id: 'coupling', level: '실전', title: '19. 축이음 플랜지', concept: '단면도 읽기 · 회전 · 원형 패턴',
    goal: '단면도 A-A를 읽고 만드세요. 빗금 친 곳이 재료가 있는 곳입니다. 같은 부품 두 개를 볼트로 맞대어 축 두 개를 잇습니다.',
    dims: ['원판: 지름 90, 두께 12', '목: 지름 44, 전체 높이 40', '가운데 구멍 지름 22, 아래쪽 넓은 자리 지름 50 깊이 4', '볼트 구멍 6개: 지름 9, 지름 68인 원 위에 같은 간격'],
    answer: [sk('s1', 'XZ', 0, [line([11, 4], [25, 4], [25, 0], [45, 0], [45, 12], [22, 12], [22, 40], [11, 40])]), { id: 'v', type: 'revolve', name: 'v', sketchId: 's1', op: 'add', axis: 'V', angle: 360 },
      sk('s2', 'XY', 0, [circ(0, 34, 9)]), ext('e2', 's2', 12, 'cut', true), pat('p1', 'e2', { kind: 'circ', n: 6 })],
    draw: [...D([0, -45, 0], [0, 45, 0], ['cut', DN, 4]), ...D([0, -25, 0], [0, 25, 0], ['cut', DN, 3]), ...D([0, -11, 0], [0, 11, 0], ['cut', DN, 2]), ...D([0, -22, 40], [0, 22, 40], ['cut', UP]), ...D([0, 45, 0], [0, 45, 12], ['cut', BK]), ...D([0, -45, 0], [0, -45, 40], ['cut', FR, 2]), ...D([0, -25, 0], [0, -25, 4], ['cut', FR, 5]), ...D([0, -34, 12], [0, 34, 12], ['top', R, 9.4]),
      ...D([0, -45, 0], [0, -45, 12], ['iso', L, 6]), ...D([-31.82, -31.82, 0], [-31.82, -31.82, 40], ['iso', [-1, -1, 0], 3.5])],
    steps: [], hints: ['단면의 오른쪽 절반만 정면(XZ)에 그려서 파란 축 둘레로 [회전]하면 원판, 목, 구멍이 한 번에 나옵니다.', '절반만 그리므로 지름은 반으로 나눈 값에 찍습니다. 지름 90이면 축에서 45입니다. 스케치 탭의 [눈금 맞춤]을 1 mm로 바꾸면 찍기 쉽습니다.', '볼트 구멍은 축에서 34 떨어진 곳에 하나만 뚫고 [원형 패턴]으로 6개를 만드세요.'],
  },
  ...TASKS_A, ...TASKS_B.map((t) => (FASTER[t.id] ? { ...t, fast: FASTER[t.id] } : t)),
]
