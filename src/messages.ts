import type { ErrorCode, GradeResult } from './types.ts'
export const ERRORS: Record<ErrorCode, string> = {
  SKETCH_EMPTY: '스케치가 비어 있습니다. 스케치를 열어 도형을 그려 주세요.',
  SKETCH_OPEN: '아직 닫히지 않았습니다. 빨간 동그라미로 표시된 끝점을 이어 주세요. (스윕의 경로로 쓸 선은 열린 채로 두어도 됩니다)',
  PICK_LOST: '고른 프로파일이 스케치에서 사라졌습니다. 특성 창에서 영역을 다시 고르세요.',
  PATH_BAD: '경로를 따라갈 수 없습니다. 경로 스케치에는 끊기지 않고 이어진 선 하나만 두고, 단면은 경로의 한쪽 끝에 그리세요.',
  LOFT_BAD: '두 단면을 이을 수 없습니다. 나란히 떨어진 두 평면에 구멍 없는 닫힌 모양을 하나씩 그리세요.',
  TAPER_BAD: '이 각도로는 옆면을 기울일 수 없습니다. 각도나 거리를 줄여 보세요.',
  TO_BAD: '이 면까지는 밀 수 없습니다. 스케치와 나란하고 떨어져 있는 면을 고르세요.',
  EXPR_BAD: '식을 계산할 수 없습니다. 이름을 잘못 적었거나 스케치가 그 값을 만들 수 없습니다.',
  CUT_INT: '겹치는 부분이 없습니다. 교차는 몸체와 겹친 부분만 남깁니다.',
  SKETCH_MISSING: '이 작업이 쓰던 스케치가 지워졌습니다.',
  REVOLVE_AXIS_CROSS: '단면이 회전축을 넘어갔습니다. 축의 한쪽에만 그려야 합니다.',
  CUT_NO_BODY: '파낼 몸체가 아직 없습니다. 먼저 돌출이나 회전으로 덩어리를 만드세요.',
  CUT_NO_EFFECT: '몸체에 닿지 않아 아무것도 파이지 않았습니다. 스케치 위치나 방향을 확인하세요.',
  CUT_ALL: '몸체가 통째로 사라집니다. 스케치 크기를 줄이세요.',
  BAD_VALUE: '치수는 0보다 커야 합니다. 회전 각도는 360도까지입니다.',
  BODY_SPLIT: '몸체가 두 덩어리로 떨어져 있습니다. 한 부품이 되려면 서로 닿아야 합니다.',
  TARGET_MISSING: '복사할 원래 작업이 지워졌거나 오류가 있습니다.',
  BAD_COUNT: '개수는 1부터 60까지의 정수여야 합니다.',
  NO_BODY: '다듬을 몸체가 아직 없습니다. 먼저 돌출이나 회전으로 덩어리를 만드세요.',
  NO_EDGE: '해당하는 모서리가 없습니다. 3D 화면에서 모서리를 클릭해 고르세요.',
  EDGE_LOST: '앞 작업의 치수가 바뀌어 골라 둔 모서리를 찾지 못했습니다. 이 작업을 지우고 모서리를 다시 고르세요.',
  BORE_SMALL: '자리파기 지름은 구멍 지름보다 커야 합니다.',
  FACE_LOST: '뚫어 둘 면을 찾지 못했습니다. 이 작업을 지우고 3D 화면에서 면을 다시 고르세요.',
  SHELL_FAIL: '이 두께로는 속을 파낼 수 없습니다. 두께를 줄여 보세요.',
  EDGE_TOO_BIG: '이 크기로는 모서리를 깎을 수 없습니다. 값을 줄여 보세요.',
  KERNEL_FAIL: '이 형상은 계산하지 못했습니다. 실행 취소 후 치수를 바꿔 보세요.',
}
const f = (n: number) => (Math.round(n * 10) / 10).toLocaleString('ko-KR')
export function gradeLines(g: GradeResult): string[] {
  if (g.pass) return []
  const c = Object.fromEntries(g.checks.map((x) => [x.key, x]))
  if (!c.solids.ok) return ['부품이 한 덩어리가 아닙니다. 떨어진 부분이 있는지 보세요.']
  if (!c.size.ok) {
    const a = c.size.got as number[], b = c.size.want as number[]
    const names = ['가장 긴 쪽', '중간 쪽', '가장 짧은 쪽']
    return a.flatMap((v, i) => (Math.abs(v - b[i]) > b[i] * 0.005 ? [`전체 크기: ${names[i]}이 ${f(v)}인데 ${f(b[i])}이어야 합니다.`] : []))
  }
  if (!c.volume.ok) {
    const r = ((c.volume.got as number) / (c.volume.want as number) - 1) * 100
    return [r > 0 ? `전체 크기는 맞지만 재료가 ${f(r)}% 많습니다. 덜 파냈거나 두꺼운 곳을 찾아보세요.`
      : `전체 크기는 맞지만 재료가 ${f(-r)}% 적습니다. 빠진 덩어리나 너무 큰 구멍을 찾아보세요.`]
  }
  if (!c.area.ok) return ['부피는 비슷하지만 겉모양이 다릅니다. 구멍의 개수와 지름을 확인하세요.']
  return ['크기와 부피는 맞지만 위치가 어긋난 곳이 있습니다. 구멍이나 돌출 위치의 좌표를 확인하세요.']
}
