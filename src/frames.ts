import type { PlaneName } from './types.ts'
type V = [number, number, number]
/** 스케치 2D 좌표가 놓이는 3D 축. check-kernel이 실제 커널과 같은지 확인합니다. */
export const FRAMES: Record<PlaneName, { x: V; y: V; n: V; label: string }> = {
  XY: { x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1], label: '윗면 (XY)' },
  XZ: { x: [1, 0, 0], y: [0, 0, 1], n: [0, -1, 0], label: '정면 (XZ)' },
  YZ: { x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0], label: '우측면 (YZ)' },
}
export const to3 = (p: PlaneName, off: number, u: number, v: number): V => {
  const f = FRAMES[p]
  return [0, 1, 2].map((i) => f.x[i] * u + f.y[i] * v + f.n[i] * off) as V
}
