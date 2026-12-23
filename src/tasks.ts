import type { Doc, Entity, Feature, PatternFeature, PlaneName } from './types.ts'

// 과제는 데이터입니다. 과제를 늘리려면 여기에 하나 더 적으면 됩니다.
export type StepNeed =
  | { sketch: PlaneName | 'face' | 'any' }
  | { draw: Entity['kind']; count: number }
  | { feature: 'extrude' | 'revolve'; op: 'add' | 'cut'; count: number }
  | { made: 'pattern' | 'mirror' | 'fillet' | 'chamfer' }
  | { submit: true }
export type Step = { text: string; inventor: string; need: StepNeed; button: string }
export type Task = {
  id: string; level: '기본' | '중급' | '심화'; title: string; goal: string; concept: string; dims: string[]; answer: Doc; steps: Step[]; hints: string[]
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
    id: 'flange', level: '심화', title: '10. 플랜지', concept: '지금까지 배운 것 모두',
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
  {
    id: 'pillow', level: '심화', title: '11. 베어링 받침대', concept: '도면 읽기 · 겹친 프로파일',
    goal: '도면을 보고 혼자 만드세요. 어느 방향에서 그리면 쉬운지부터 정해 보세요.',
    dims: ['바닥판: 가로 120, 깊이 40, 높이 15', '기둥: 폭 50, 바닥판 가운데', '위쪽은 반지름 25로 둥글고 그 중심 높이 50', '축 구멍 지름 25, 둥근 부분과 같은 중심', '바닥판 양쪽 관통 구멍 지름 10, 끝에서 15, 깊이 한가운데'],
    answer: [
      sk('s1', 'XZ', 0, [rect(0, 0, 120, 15), rect(35, 0, 50, 50), circ(60, 50, 50)]), ext('e1', 's1', 40),
      sk('s2', 'XZ', 0, [circ(60, 50, 25)]), ext('e2', 's2', 1, 'cut', true),
      sk('s3', 'XY', 15, [circ(15, -20, 10), circ(105, -20, 10)]), ext('e3', 's3', 1, 'cut', true),
    ],
    steps: [], hints: ['정면(XZ)에서 사각형 2개와 원 1개를 겹쳐 그리면 한 번에 돌출됩니다.', '정면 스케치를 돌출하면 앞쪽(Y가 작아지는 쪽)으로 나옵니다. 바닥 구멍의 Y 좌표가 음수가 됩니다.'],
  },
  {
    id: 'pulley', level: '심화', title: '12. V벨트 풀리', concept: '회전 + 원형 패턴',
    goal: '반쪽 단면을 회전하고, 무게를 줄이는 구멍 4개를 원형 패턴으로 뚫으세요.',
    dims: ['바깥 지름 80, 폭 30, 축 구멍 지름 20', 'V홈: 바깥에서 폭 14, 바닥에서 폭 6, 깊이 10, 폭의 한가운데', '구멍 지름 8, 4개, 중심이 놓이는 원의 지름 40'],
    answer: [
      sk('s1', 'XZ', 0, [line([10, 0], [40, 0], [40, 8], [30, 12], [30, 18], [40, 22], [40, 30], [10, 30])]), { id: 'e1', type: 'revolve', name: 'e1', sketchId: 's1', op: 'add', axis: 'V', angle: 360 },
      sk('s2', 'XY', 30, [circ(20, 0, 8)]), ext('e2', 's2', 1, 'cut', true), pat('p1', 'e2', { kind: 'circ', n: 4 }),
    ],
    steps: [], hints: ['단면 순서: (10,0) → (40,0) → (40,8) → (30,12) → (30,18) → (40,22) → (40,30) → (10,30).', '축 구멍을 따로 뚫지 말고, 단면을 회전축에서 10만큼 띄우면 됩니다.'],
  },
  {
    id: 'rib', level: '심화', title: '13. 보강 브래킷', concept: '여러 평면에서 스케치',
    goal: 'ㄴ자 브래킷에 보강대와 볼트 구멍을 더하세요. 스케치 평면을 세 번 바꿔야 합니다.',
    dims: ['ㄴ자: 가로 80, 높이 60, 두께 10, 깊이 50', '보강대: 안쪽 모서리에서 가로 40, 높이 40인 직각삼각형', '보강대 두께 10, 깊이 한가운데', '바닥 구멍 지름 10, 2개: 오른쪽 끝에서 15, 앞뒤 가장자리에서 12.5'],
    answer: [
      sk('s1', 'XZ', 0, [line([0, 0], [80, 0], [80, 10], [10, 10], [10, 60], [0, 60])]), ext('e1', 's1', 50),
      sk('s2', 'XZ', 20, [line([10, 10], [50, 10], [10, 50])]), ext('e2', 's2', 10),
      sk('s3', 'XY', 10, [circ(65, -12.5, 10)]), ext('e3', 's3', 1, 'cut', true), pat('p1', 'e3', { ny: 2, dy: -25 }),
    ],
    steps: [], hints: ['정면 스케치의 [평면 위치]를 20으로 바꾸면 깊이 20인 곳에 그린 것이 됩니다.', '보강대는 깊이 50의 한가운데 10이므로 20에서 30까지입니다.'],
  },
]
