import type { Views } from './types.ts'
const r = (n: number) => String(Math.round(n * 10) / 10)
/** 제3각법 배치: 정면도 위에 평면도, 오른쪽에 우측면도 */
export function DrawingSheet({ v, dims, onClose }: { v: Views; dims: string[]; onClose: () => void }) {
  const { front: f, top: t, right: s } = v, gap = Math.max(f.box[2], f.box[3], t.box[3]) * 0.32
  const W = f.box[2] + gap + s.box[2], H = t.box[3] + gap + f.box[3], u = Math.max(W, H * 1.5) / 100
  const put = (q: Views['front'], x: number, y: number, name: string, w: boolean, h: boolean) => <g transform={`translate(${x} ${y})`} key={name}>
    <g transform={`translate(${-q.box[0]} ${-q.box[1]})`} fill="none" stroke="#1c2a38" strokeLinejoin="round">
      {q.hidden.map((p, i) => <path key={`h${i}`} d={p} strokeWidth={u * 0.22} strokeDasharray={`${u * 1.3} ${u * 0.8}`} stroke="#5c6a78" />)}
      {q.visible.map((p, i) => <path key={i} d={p} strokeWidth={u * 0.42} />)}</g>
    <g fontSize={u * 3} fill="#1f5fa8" stroke="#1f5fa8" strokeWidth={u * 0.18} textAnchor="middle">
      {w && <><path d={`M0 ${q.box[3] + u * 2}v${u * 3}M${q.box[2]} ${q.box[3] + u * 2}v${u * 3}M0 ${q.box[3] + u * 3.6}H${q.box[2]}`} /><text stroke="none" x={q.box[2] / 2} y={q.box[3] + u * 7.2}>{r(q.box[2])}</text></>}
      {h && <><path d={`M${-u * 2} 0h${-u * 3}M${-u * 2} ${q.box[3]}h${-u * 3}M${-u * 3.6} 0V${q.box[3]}`} /><text stroke="none" transform={`translate(${-u * 5} ${q.box[3] / 2}) rotate(-90)`}>{r(q.box[3])}</text></>}</g>
    <text x={q.box[2] / 2} y={-u * 1.8} fontSize={u * 2.8} fill="#5c6a78" textAnchor="middle">{name}</text></g>
  return <div className="sheet" role="dialog" aria-label="도면">
    <header><b>도면 (제3각법)</b><button onClick={onClose}>도면 닫기</button></header>
    <svg viewBox={`${-u * 9} ${-u * 6} ${W + u * 14} ${H + u * 15}`}>
      {put(t, 0, 0, '평면도 (위에서)', false, true)}{put(f, 0, t.box[3] + gap, '정면도', true, true)}{put(s, f.box[2] + gap, t.box[3] + gap, '우측면도', true, false)}</svg>
    <ul>{dims.map((d) => <li key={d}>{d}</li>)}</ul>
    <p>실선은 보이는 모서리, 점선은 뒤에 가려진 모서리입니다. 반대쪽에서 보면 대부분 같은 윤곽이 좌우만 바뀌므로, 보통 세 방향이면 충분합니다.</p>
  </div>
}
