// 도면의 각 뷰가 3차원 점을 종이 위 어디에 놓는지. 커널의 투영과 같은지는 check-kernel이 확인합니다.
export type P3 = [number, number, number]
export type ViewName = 'front' | 'top' | 'right' | 'cut' | 'iso'
const q2 = Math.SQRT1_2, q3 = 1 / Math.sqrt(3), q6 = 1 / Math.sqrt(6)
/** x: 종이의 오른쪽, y: 종이의 위쪽, n: 보는 사람 쪽 */
export const EYES: Record<ViewName, { x: P3; y: P3; n: P3 }> = {
  front: { x: [1, 0, 0], y: [0, 0, 1], n: [0, -1, 0] }, top: { x: [1, 0, 0], y: [0, 1, 0], n: [0, 0, 1] },
  right: { x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] }, cut: { x: [0, 1, 0], y: [0, 0, 1], n: [1, 0, 0] },
  iso: { x: [q2, q2, 0], y: [-q6, q6, 2 * q6], n: [q3, -q3, q3] },
}
export const dot3 = (a: ArrayLike<number>, b: ArrayLike<number>) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
/** 종이 좌표. 화면처럼 아래쪽이 +y입니다. */
export const flat3 = (v: ViewName, p: ArrayLike<number>): [number, number] => [dot3(EYES[v].x, p), -dot3(EYES[v].y, p)]
/** 도면에 손으로 정한 치수. b가 없으면 a를 가리키는 지시선이고 t를 적습니다. 값은 a와 b에서 계산하므로 틀리게 적을 수 없습니다.
 *  o: 치수선을 밀어 낼 방향, k: 몇 칸 밀지 */
export type Dim3 = { v: ViewName; a: P3; b?: P3; o: P3; k?: number; t?: string }
/** 치수선이 실제로 재는 방향과 길이: 보는 방향과 밀어 내는 방향의 성분은 뺍니다 */
export function span(d: Dim3): P3 {
  const n = EYES[d.v].n, gap = d.b!.map((v, i) => v - d.a[i]), deep = d.v === 'iso' ? 0 : dot3(gap, n), dir = gap.map((v, i) => v - deep * n[i]), l = dot3(d.o, d.o), along = dot3(dir, d.o) / l
  return dir.map((v, i) => v - d.o[i] * along) as P3
}
