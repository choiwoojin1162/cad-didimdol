import type { Doc, Entity, Feature, PlaneName } from './types.ts'

// 과제는 데이터입니다. 과제를 늘리려면 여기에 하나 더 적으면 됩니다.
export type StepNeed =
  | { sketch: PlaneName | 'face' | 'any' }
  | { draw: Entity['kind']; count: number }
  | { feature: 'extrude' | 'revolve'; op: 'add' | 'cut'; count: number }
  | { submit: true }
export type Step = { text: string; inventor: string; need: StepNeed; button: string }
export type Task = {
  id: string; title: string; goal: string; concept: string; dims: string[]; answer: Doc; steps: Step[]; hints: string[]
}

const sk = (id: string, plane: PlaneName, offset: number, entities: Entity[]): Feature =>
  ({ id, type: 'sketch', name: id, plane, offset, dir: 1, entities })
const rect = (x: number, y: number, w: number, h: number): Entity => ({ id: `r${x}${y}`, kind: 'rect', x, y, w, h })
const circ = (cx: number, cy: number, d: number): Entity => ({ id: `c${cx}${cy}${d}`, kind: 'circle', cx, cy, d })
const line = (...pts: [number, number][]): Entity => ({ id: 'l', kind: 'line', pts, closed: true })
const ext = (id: string, sketchId: string, distance: number, op: 'add' | 'cut' = 'add', through = false): Feature =>
  ({ id, type: 'extrude', name: id, sketchId, op, distance, through, flip: false })

export const TASKS: Task[] = [
  {
    id: 'block', title: '1. 블록', concept: '스케치 → 치수 → 돌출',
    goal: '가로 60, 세로 40, 높이 20짜리 블록을 만드세요.',
    dims: ['가로 60', '세로 40', '높이 20'],
    answer: [sk('s1', 'XY', 0, [rect(0, 0, 60, 40)]), ext('e1', 's1', 20)],
    steps: [
      { text: '바닥에 그림판을 놓습니다. [스케치]를 누르고 윗면(XY)을 고르세요.', inventor: '2D 스케치 시작', need: { sketch: 'XY' }, button: 'sketch' },
      { text: '[사각형]으로 두 모서리를 클릭한 뒤, 오른쪽에서 가로 60, 세로 40을 입력하세요.', inventor: '직사각형 · 치수', need: { draw: 'rect', count: 1 }, button: 'rect' },
      { text: '[스케치 마무리] 후 [돌출]을 누르고 거리 20을 입력하세요.', inventor: '스케치 마무리 · 돌출', need: { feature: 'extrude', op: 'add', count: 1 }, button: 'extrude' },
      { text: '[채점]을 눌러 확인하세요.', inventor: '검사 · 측정', need: { submit: true }, button: 'submit' },
    ],
    hints: ['CAD는 평면에 그린 그림을 밀어 올려서 입체를 만듭니다.', '대충 그리고 나서 숫자로 고치는 것이 정상입니다.'],
  },
  {
    id: 'plate', title: '2. 구멍 뚫린 판', concept: '면 위에 스케치 → 잘라내기',
    goal: '80 × 50 × 10 판의 한가운데에 지름 16 구멍을 관통시키세요.',
    dims: ['판 80 × 50 × 10', '구멍 지름 16', '구멍 위치: 판의 한가운데'],
    answer: [sk('s1', 'XY', 0, [rect(-40, -25, 80, 50)]), ext('e1', 's1', 10), sk('s2', 'XY', 10, [circ(0, 0, 16)]), ext('e2', 's2', 10, 'cut', true)],
    steps: [
      { text: '윗면(XY) 스케치에 80 × 50 사각형을 그리세요.', inventor: '2D 스케치 · 직사각형', need: { draw: 'rect', count: 1 }, button: 'rect' },
      { text: '거리 10으로 돌출하세요.', inventor: '돌출', need: { feature: 'extrude', op: 'add', count: 1 }, button: 'extrude' },
      { text: '3D 화면에서 판의 윗면을 클릭해 고른 뒤 [스케치]를 누르세요.', inventor: '면에 새 스케치', need: { sketch: 'face' }, button: 'sketch' },
      { text: '[원]을 그리고 지름 16, 중심을 판 한가운데로 맞추세요.', inventor: '원 · 치수', need: { draw: 'circle', count: 1 }, button: 'circle' },
      { text: '[잘라내기]에서 [관통]을 고르세요.', inventor: '돌출 → 잘라내기 · 전체 관통', need: { feature: 'extrude', op: 'cut', count: 1 }, button: 'cut' },
      { text: '[채점]을 눌러 확인하세요.', inventor: '검사 · 측정', need: { submit: true }, button: 'submit' },
    ],
    hints: ['사각형의 시작점이 (0, 0)이고 크기가 80 × 50이면 한가운데는 (40, 25)입니다.', '구멍도 그림입니다. 원을 그리고, 밀어 올리는 대신 파냅니다.'],
  },
  {
    id: 'bracket', title: '3. ㄴ자 브래킷', concept: '정면 스케치 · 선으로 닫힌 모양',
    goal: '정면에서 본 ㄴ자(가로 60, 높이 40, 두께 10)를 폭 30만큼 돌출하세요.',
    dims: ['전체 가로 60', '전체 높이 40', '두께 10', '폭(깊이) 30'],
    answer: [sk('s1', 'XZ', 0, [line([0, 0], [60, 0], [60, 10], [10, 10], [10, 40], [0, 40])]), ext('e1', 's1', 30)],
    steps: [
      { text: '[스케치]에서 이번에는 정면(XZ)을 고르세요. ㄴ자가 보이는 방향입니다.', inventor: '2D 스케치 · XZ 평면', need: { sketch: 'XZ' }, button: 'sketch' },
      { text: '[선]으로 ㄴ자를 한 바퀴 돌고 시작점을 다시 클릭해 닫으세요.', inventor: '선 · 닫힌 프로파일', need: { draw: 'line', count: 1 }, button: 'line' },
      { text: '거리 30으로 돌출하세요.', inventor: '돌출', need: { feature: 'extrude', op: 'add', count: 1 }, button: 'extrude' },
      { text: '[채점]을 눌러 확인하세요.', inventor: '검사 · 측정', need: { submit: true }, button: 'submit' },
    ],
    hints: ['꼭짓점 순서: (0,0) → (60,0) → (60,10) → (10,10) → (10,40) → (0,40) → 처음으로.', '모양이 끊겨 있으면 입체가 되지 않습니다. 시작점에서 끝나야 합니다.'],
  },
  {
    id: 'shaft', title: '4. 단차 축', concept: '반쪽 단면 → 회전',
    goal: '아래는 지름 40 · 높이 10, 위는 지름 20 · 높이 30인 축을 회전으로 만드세요.',
    dims: ['아래 지름 40, 높이 10', '위 지름 20, 높이 30', '전체 높이 40'],
    answer: [sk('s1', 'XZ', 0, [line([0, 0], [20, 0], [20, 10], [10, 10], [10, 40], [0, 40])]), { id: 'e1', type: 'revolve', name: 'e1', sketchId: 's1', op: 'add', axis: 'V', angle: 360 }],
    steps: [
      { text: '정면(XZ)에 스케치를 여세요. 파란 세로축이 회전축입니다.', inventor: '2D 스케치 · XZ 평면', need: { sketch: 'XZ' }, button: 'sketch' },
      { text: '[선]으로 축의 오른쪽 반쪽 단면만 그려 닫으세요. 지름이 아니라 반지름으로 그립니다.', inventor: '선 · 닫힌 프로파일', need: { draw: 'line', count: 1 }, button: 'line' },
      { text: '[회전]을 누르고 세로축, 360도를 고르세요.', inventor: '회전', need: { feature: 'revolve', op: 'add', count: 1 }, button: 'revolve' },
      { text: '[채점]을 눌러 확인하세요.', inventor: '검사 · 측정', need: { submit: true }, button: 'submit' },
    ],
    hints: ['꼭짓점 순서: (0,0) → (20,0) → (20,10) → (10,10) → (10,40) → (0,40) → 처음으로.', '단면이 회전축을 넘어가면 겹쳐서 만들 수 없습니다.'],
  },
  {
    id: 'flange', title: '5. 졸업 연습: 플랜지', concept: '지금까지 배운 것 모두',
    goal: '도면만 보고 혼자 만들어 보세요. 같은 부품을 Inventor로도 만들어 STEP으로 비교할 수 있습니다.',
    dims: ['판 80 × 60 × 12', '가운데 원기둥: 지름 40, 판 위로 20', '가운데 관통 구멍: 지름 20', '네 모서리 관통 구멍: 지름 8, 가장자리에서 10'],
    answer: [
      sk('s1', 'XY', 0, [rect(-40, -30, 80, 60)]), ext('e1', 's1', 12),
      sk('s2', 'XY', 12, [circ(0, 0, 40)]), ext('e2', 's2', 20),
      sk('s3', 'XY', 0, [circ(0, 0, 20), circ(-30, -20, 8), circ(30, -20, 8), circ(-30, 20, 8), circ(30, 20, 8)]), ext('e3', 's3', 1, 'cut', true),
    ],
    steps: [],
    hints: ['큰 덩어리부터: 판 → 원기둥 → 구멍 순서가 편합니다.', '구멍 5개는 스케치 하나에 모두 그려 한 번에 관통할 수 있습니다.'],
  },
]
