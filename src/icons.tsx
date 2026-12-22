// 직접 그린 아이콘. 파랑 = 형상, 주황 = 그 버튼이 하는 일, 빨강 = 파내기.
import type { ReactNode } from 'react'
const L = '#35495e', T = '#e4eef8', M = '#b4cce4', D = '#86a9cb', A = '#f0a020', R = '#cf4a38', B = '#1f5fa8'
const box = (x = 5, y = 9, w = 22, h = 12) => { const c = x + w / 2, k = w / 4; return <g stroke={L} strokeWidth="1.3" strokeLinejoin="round">
  <path d={`M${c} ${y - k}L${x + w} ${y}L${c} ${y + k}L${x} ${y}Z`} fill={T} /><path d={`M${x} ${y}L${c} ${y + k}V${y + k + h}L${x} ${y + h}Z`} fill={M} /><path d={`M${x + w} ${y}L${c} ${y + k}V${y + k + h}L${x + w} ${y + h}Z`} fill={D} /></g> }
const line = { fill: 'none', stroke: L, strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const
const dot = (x: number, y: number, c = B) => <circle key={`${x},${y}`} cx={x} cy={y} r="2" fill="#fff" stroke={c} strokeWidth="1.4" />
const I: Record<string, ReactNode> = {
  sketch: <><path d="M3 19 13 9h16L19 19Z" fill={T} stroke={L} strokeWidth="1.3" strokeLinejoin="round" /><path d="M10 16.500h7l3-3.500h-6.500z" fill="none" stroke={B} strokeWidth="1.5" /><path d="m15 27 1.500-5L26 11l3.500 3L20 25.500Z" fill={A} stroke={L} strokeWidth="1.3" strokeLinejoin="round" /></>,
  extrude: <><path d="M16 20 28 25.500 16 31 4 25.500Z" fill="none" stroke={B} strokeWidth="1.4" strokeDasharray="2.500 1.800" />{box(5, 13, 22, 9)}<path d="M16 12V2.500M12.500 6 16 2l3.500 4" {...line} stroke={A} strokeWidth="2.600" /></>,
  cut: <>{box(4, 11, 24, 12)}<path d="M16 8.200 21.500 11 16 13.800 10.500 11Z" fill="#7a2c20" stroke={R} strokeWidth="1.3" /><path d="M16 1v8M12.800 6 16 9.500 19.200 6" {...line} stroke={R} strokeWidth="2.400" /></>,
  revolve: <><path d="M16 1v30" stroke={B} strokeWidth="1.3" strokeDasharray="4 1.800" /><path d="M7 9v14c0 2.500 4 4.500 9 4.500s9-2 9-4.500V9" fill={M} stroke={L} strokeWidth="1.3" /><ellipse cx="16" cy="9" rx="9" ry="4" fill={T} stroke={L} strokeWidth="1.3" /><path d="M4 17c1 4 6 6 12 6s10-2 12-5M28.500 22.500 28.300 17.500 23.800 19" {...line} stroke={A} strokeWidth="2.300" /></>,
  fillet: <><path d="M4 8h12c7 0 12 5 12 12v8H4Z" fill={M} stroke={L} strokeWidth="1.3" /><path d="M16 8c7 0 12 5 12 12" {...line} stroke={A} strokeWidth="3" /><path d="M16 20 24.300 11.700" {...line} strokeWidth="1.2" /></>,
  chamfer: <><path d="M4 8h12l12 12v8H4Z" fill={M} stroke={L} strokeWidth="1.3" /><path d="M16 8l12 12" {...line} stroke={A} strokeWidth="3" /><path d="M18 5h10v10" {...line} strokeWidth="1.2" strokeDasharray="2 2" /></>,
  hole: <><path d="M3 14 16 8l13 6-13 6Z" fill={T} stroke={L} strokeWidth="1.3" strokeLinejoin="round" /><path d="M3 14v8l13 6 13-6v-8l-13 6Z" fill={M} stroke={L} strokeWidth="1.3" strokeLinejoin="round" /><ellipse cx="16" cy="14" rx="5" ry="2.400" fill="#5a2a22" stroke={R} strokeWidth="1.600" /><path d="M16 1v9M13 7l3 3.500L19 7" {...line} stroke={A} strokeWidth="2.200" /></>,
  shell: <><path d="M4 9v14l12 6 12-6V9l-12 6Z" fill={M} stroke={L} strokeWidth="1.3" strokeLinejoin="round" /><path d="M4 9 16 3l12 6-12 6Z" fill={T} stroke={L} strokeWidth="1.3" strokeLinejoin="round" /><path d="M8.500 9 16 5.300 23.500 9 16 12.700Z" fill="#fff" stroke={A} strokeWidth="2" strokeLinejoin="round" /></>,
  save: <><path d="M4 10 16 4l12 6v12l-12 6-12-6Z" fill={M} stroke={L} strokeWidth="1.300" strokeLinejoin="round" /><path d="M16 9v11M11.500 16l4.500 4.500 4.500-4.500" {...line} stroke={A} strokeWidth="2.600" /></>,
  mate: <><path d="M4 5h24v9H4z" fill={T} stroke={L} strokeWidth="1.300" /><path d="M4 19h24v9H4z" fill={M} stroke={L} strokeWidth="1.300" /><path d="M5 16.500h22" stroke={A} strokeWidth="3" /></>,
  rectPattern: <>{[4, 13, 22].flatMap((x) => [6, 18].map((y) => <rect key={`${x}${y}`} x={x} y={y} width="7" height="7" rx="1" fill={x === 4 && y === 18 ? A : M} stroke={L} strokeWidth="1.2" />))}<path d="M4 29h22M23.500 27l2.800 2-2.800 2" {...line} strokeWidth="1.2" /></>,
  circPattern: <><circle cx="16" cy="16" r="10.500" fill="none" stroke={B} strokeWidth="1.1" strokeDasharray="2.500 2" />{[0, 60, 120, 180, 240, 300].map((a) => <circle key={a} cx={16 + 10.500 * Math.sin(a * Math.PI / 180)} cy={16 - 10.500 * Math.cos(a * Math.PI / 180)} r="3.600" fill={a ? M : A} stroke={L} strokeWidth="1.2" />)}<path d="M14 16h4M16 14v4" {...line} strokeWidth="1.2" /></>,
  mirror: <><path d="M13 7v18H3Z" fill={A} stroke={L} strokeWidth="1.3" strokeLinejoin="round" /><path d="M19 7v18h10Z" fill={M} stroke={L} strokeWidth="1.3" strokeLinejoin="round" /><path d="M16 2v28" stroke={B} strokeWidth="1.4" strokeDasharray="4 1.800" /></>,
  submit: <><rect x="6" y="5" width="20" height="24" rx="2" fill="#fff" stroke={L} strokeWidth="1.3" /><rect x="11" y="2.500" width="10" height="5" rx="1.500" fill={M} stroke={L} strokeWidth="1.3" /><path d="m10.500 18 4 4.500 7.500-9" {...line} stroke="#2c8a45" strokeWidth="3" /></>,
  drawing: <><rect x="3" y="5" width="26" height="22" fill="#fff" stroke={L} strokeWidth="1.3" /><path d="M7 9h9v5H7zM7 17h9v6H7zM20 17h5v6h-5z" fill={T} stroke={B} strokeWidth="1.2" /></>,
  ghost: <><g opacity=".45" transform="translate(4 -2)">{box(5, 11, 20, 10)}</g><path d="M4 13 14 18v10L4 23ZM14 18l10-5v10l-10 5ZM4 13l10-5 10 5" fill="none" stroke={A} strokeWidth="1.700" strokeLinejoin="round" /></>,
  select: <path d="M9 4v21l5.500-5 3.500 8 3.500-1.500-3.500-8H25Z" fill="#fff" stroke={L} strokeWidth="1.600" strokeLinejoin="round" />,
  line: <><path d="M6 25 15 9l11 7" {...line} strokeWidth="2" />{dot(6, 25)}{dot(15, 9)}{dot(26, 16)}</>,
  rect: <><rect x="5" y="9" width="22" height="14" fill={T} stroke={L} strokeWidth="1.800" />{dot(5, 23)}{dot(27, 9)}</>,
  circle: <><circle cx="16" cy="16" r="11" fill={T} stroke={L} strokeWidth="1.800" /><path d="M16 16 24 8.500" {...line} strokeWidth="1.2" />{dot(16, 16)}</>,
  poly: <><path d="M16 4 26.400 10v12L16 28 5.600 22V10Z" fill={T} stroke={L} strokeWidth="1.800" />{dot(16, 16)}</>,
  slot: <><rect x="3" y="10" width="26" height="12" rx="6" fill={T} stroke={L} strokeWidth="1.800" />{dot(9, 16)}{dot(23, 16)}</>,
  finish: <path d="m5 17 7.500 8L27 7" fill="none" stroke="#2c9a48" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />,
  flush: <><path d="M3 12h12v16H3z" fill={T} stroke={L} strokeWidth="1.3" /><path d="M17 12h12v9H17z" fill={M} stroke={L} strokeWidth="1.3" /><path d="M2 9.500h28" stroke={A} strokeWidth="3" /></>,
  insert: <><path d="M11 3h10v6H11z" fill={M} stroke={L} strokeWidth="1.300" /><path d="M13.500 9h5v7h-5z" fill={T} stroke={L} strokeWidth="1.300" /><ellipse cx="16" cy="22" rx="12" ry="5" fill={D} stroke={L} strokeWidth="1.300" /><ellipse cx="16" cy="22" rx="4.500" ry="1.900" fill="#fff" stroke={A} strokeWidth="1.900" /></>,
  more: <path d="M6 12l10 9 10-9" {...line} strokeWidth="2.600" />,
  undo: <path d="M6 13h13a7 7 0 0 1 0 14h-6M12 6l-7 7 7 7" {...line} stroke="currentColor" strokeWidth="2.800" />,
  redo: <path d="M26 13H13a7 7 0 0 0 0 14h6M20 6l7 7-7 7" {...line} stroke="currentColor" strokeWidth="2.800" />,
  home: <path d="M4 16 16 5l12 11M8 14v13h6v-8h4v8h6V14" {...line} strokeWidth="2.200" />,
  part: box(4, 10, 24, 12), pattern: null, plane: <path d="M4 21 13 9h15l-9 12Z" fill="#fbe3b4" stroke="#b87708" strokeWidth="1.700" strokeLinejoin="round" />,
  end: <><circle cx="16" cy="16" r="11" fill={R} /><path d="M10 16h12" stroke="#fff" strokeWidth="3.500" /></>,
  join: <><rect x="4" y="12" width="15" height="15" fill={M} stroke={L} strokeWidth="1.300" /><rect x="13" y="5" width="15" height="15" fill={M} stroke={L} strokeWidth="1.300" /><path d="M14 13h4v6h-4z" fill={M} /></>,
  minus: <><path d="M4 12h9v8h6v7H4Z" fill={M} stroke={L} strokeWidth="1.300" /><rect x="13" y="5" width="15" height="15" fill="none" stroke={R} strokeWidth="1.600" strokeDasharray="3 2" /></>,
  dir: <><path d="M4 26h24" {...line} strokeWidth="2" /><path d="M16 23V6M10 12l6-7 6 7" {...line} stroke={A} strokeWidth="2.800" /></>,
  flip: <><path d="M4 6h24" {...line} strokeWidth="2" /><path d="M16 9v17M10 20l6 7 6-7" {...line} stroke={A} strokeWidth="2.800" /></>,
  both: <><path d="M4 16h24" {...line} strokeWidth="2" /><path d="M16 13V3M12 7l4-4.500L20 7M16 19v10M12 25l4 4.500 4-4.500" {...line} stroke={A} strokeWidth="2.500" /></>,
}
export const Icon = ({ n, s = 30 }: { n: string; s?: number }) => <svg className="ico" viewBox="0 0 32 32" width={s} height={s} aria-hidden>{I[n]}</svg>
/** 작업 트리에서 쓰는 아이콘 이름 */
export const iconOf = (f: { type: string; op?: string; kind?: string }) =>
  f.type === 'extrude' ? (f.op === 'cut' ? 'cut' : 'extrude') : f.type === 'pattern' ? (f.kind === 'rect' ? 'rectPattern' : 'circPattern') : f.type
