import { useRef, type ReactNode, type RefObject } from 'react'
import type * as THREE from 'three'
import { Icon } from './icons.tsx'

type Dir = [number, number, number]
const FACES: [string, Dir, string][] = [
  ['위', [0, -0.001, 1], ''], ['아래', [0, -0.001, -1], 'rotateX(180deg)'], ['정면', [0, -1, 0], 'rotateX(-90deg)'],
  ['우측', [1, 0, 0], 'rotateZ(-90deg) rotateX(-90deg)'], ['뒤', [0, 1, 0], 'rotateZ(180deg) rotateX(-90deg)'], ['좌측', [-1, 0, 0], 'rotateZ(90deg) rotateX(-90deg)'],
]
const EXTRA: [string, Dir][] = [['입체', [0.62, -1, 0.72]], ['아래에서', [0.5, -1, -0.75]]]

/** 카메라가 움직일 때마다 큐브와 좌표축 표시를 같은 방향으로 돌립니다. */
export function syncNav(root: HTMLElement | null, cam: THREE.Camera) {
  if (!root) return
  const e = cam.matrixWorldInverse.elements, f = [1, -1, 1], r = (i: number, j: number) => e[j * 4 + i]
  const cube = root.querySelector<HTMLElement>('.cube')
  if (cube) cube.style.transform = `matrix3d(${[0, 1, 2].map((j) => [0, 1, 2].map((i) => (f[i] * f[j] * r(i, j)).toFixed(5)).join() + ',0').join()},0,0,0,1)`
  root.querySelectorAll<SVGGElement>('.triad g').forEach((g, j) => {
    const x = 30 + r(0, j) * 21, y = 30 - r(1, j) * 21, l = g.querySelector('line')!, t = g.querySelector('text')!
    l.setAttribute('x2', String(x)); l.setAttribute('y2', String(y))
    t.setAttribute('x', String(30 + r(0, j) * 27)); t.setAttribute('y', String(34 - r(1, j) * 27))
  })
}
export function ViewNav({ nav, onView, children }: { nav: RefObject<HTMLDivElement | null>; onView: (d: Dir) => void; children?: ReactNode }) {
  const sel = useRef<HTMLSelectElement>(null)
  const all: [string, Dir][] = [EXTRA[0], ...FACES.map(([t, d]) => [t, d] as [string, Dir]), EXTRA[1]]
  return <div ref={nav}>
    <div className="nav">
      <div className="cubebox" aria-hidden><div className="cube">{FACES.map(([t, d, tr]) => <button key={t} tabIndex={-1} title={`${t}에서 보기`} style={{ transform: `${tr} translateZ(27px)` }} onClick={() => onView(d)}>{t}</button>)}</div></div>
      <div className="navrow"><button title="처음 각도로 보기" aria-label="처음 각도로 보기" onClick={() => onView(EXTRA[0][1])}><Icon n="home" s={16} /></button>
        <select ref={sel} aria-label="보기 방향" value="" onChange={(e) => { const v = all.find(([t]) => t === e.target.value); if (v) onView(v[1]) }}><option value="" disabled>보기</option>{all.map(([t]) => <option key={t} value={t}>{t}</option>)}</select></div>{children}
    </div>
    <svg className="triad" viewBox="0 0 60 60" aria-hidden>{(['X', 'Y', 'Z'] as const).map((t, i) => <g key={t} stroke={['#c8402f', '#3d8b40', '#2563b8'][i]} fill={['#c8402f', '#3d8b40', '#2563b8'][i]}><line x1="30" y1="30" strokeWidth="2.5" strokeLinecap="round" /><text stroke="none" textAnchor="middle" fontSize="11" fontWeight="700">{t}</text></g>)}</svg>
  </div>
}
