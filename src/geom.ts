import type { Entity, Pt } from './types.ts'
/** 도형의 바깥선을 점으로 폅니다. 화면 그리기와 안팎 판정이 같이 씁니다. */
export function outline(e: Entity): Pt[] {
  const arc = (cx: number, cy: number, r: number, from: number, to: number, n: number): Pt[] =>
    Array.from({ length: n + 1 }, (_, i) => { const a = ((from + ((to - from) * i) / n) * Math.PI) / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)] })
  switch (e.kind) {
    case 'rect': return [[e.x, e.y], [e.x + e.w, e.y], [e.x + e.w, e.y + e.h], [e.x, e.y + e.h]]
    case 'circle': return arc(e.cx, e.cy, e.d / 2, 0, 360, 64).slice(0, -1)
    case 'poly': {
      const n = Math.max(3, Math.round(e.n)), R = e.s / 2 / Math.cos(Math.PI / n)
      return Array.from({ length: n }, (_, i) => { const a = -Math.PI / 2 + Math.PI / n + (i * 2 * Math.PI) / n; return [e.cx + R * Math.cos(a), e.cy + R * Math.sin(a)] })
    }
    case 'slot': {
      const p = [...arc(e.l / 2, 0, e.d / 2, -90, 90, 20), ...arc(-e.l / 2, 0, e.d / 2, 90, 270, 20)]
      return p.map(([x, y]) => (e.v ? [e.cx - y, e.cy + x] : [e.cx + x, e.cy + y]))
    }
    case 'line': return e.pts
  }
}
export function polyArea(p: Pt[]) {
  let s = 0
  p.forEach((a, i) => { const b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1] })
  return Math.abs(s / 2)
}
