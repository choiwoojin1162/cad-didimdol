import { useMemo, useState, type ReactNode } from 'react'
import type { FlatView, Round, Views } from './types.ts'
import { dot3, EYES, flat3, span, type Dim3, type P3, type ViewName } from './project.ts'

// 도면 한 장(A3 가로, 420 × 297 mm). 선 굵기와 글자 크기는 종이 위의 mm입니다.
type Pt = [number, number]
type Place = { v: ViewName; q: FlatView; s: number; x: number; y: number }
const INK = '#1c2a38', THIN = 0.25, THICK = 0.6, TXT = 4.5, STEP = 8.5
const r2 = (n: number) => String(Math.round(n * 100) / 100), f1 = (n: number) => n.toFixed(2)
const at = (p: Place, a: ArrayLike<number>): Pt => { const [x, y] = flat3(p.v, a); return [p.x + (x - p.q.box[0]) * p.s, p.y + (y - p.q.box[1]) * p.s] }
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]], add = (a: Pt, b: Pt, k = 1): Pt => [a[0] + b[0] * k, a[1] + b[1] * k], len = (a: Pt) => Math.hypot(...a), unit = (a: Pt): Pt => { const l = len(a) || 1; return [a[0] / l, a[1] / l] }
const seg = (a: Pt, b: Pt) => `M${f1(a[0])} ${f1(a[1])}L${f1(b[0])} ${f1(b[1])}`
const head = (p: Pt, d: Pt) => { const b = add(p, d, -2.8), n: Pt = [-d[1] * 0.5, d[0] * 0.5]; return `M${f1(p[0])} ${f1(p[1])}L${f1(b[0] + n[0])} ${f1(b[1] + n[1])}L${f1(b[0] - n[0])} ${f1(b[1] - n[1])}Z` }
const Text = ({ p, a = 0, s = TXT, anchor = 'middle', children }: { p: Pt; a?: number; s?: number; anchor?: 'start' | 'middle' | 'end'; children: ReactNode }) =>
  <text transform={`translate(${f1(p[0])} ${f1(p[1])}) rotate(${f1(a)})`} fontSize={s} textAnchor={anchor} fill={INK} stroke="var(--paper)" strokeWidth={1.1} paintOrder="stroke">{children}</text>

/** 치수선 하나: 부품에서 살짝 띄운 보조선, 화살표, 숫자 */
function Dim({ p, d }: { p: Place; d: Dim3 }) {
  const o = unit(sub(at(p, [d.a[0] + d.o[0], d.a[1] + d.o[1], d.a[2] + d.o[2]]), at(p, d.a))), off = (d.k ?? 1) * STEP, A = at(p, d.a)
  if (!d.b) { const e = add(A, o, off); return <g><path d={seg(A, e)} stroke={INK} strokeWidth={THIN} /><path d={head(A, [-o[0], -o[1]])} fill={INK} /><Text p={add(e, o, 2)}>{d.t}</Text></g> }
  // 두 점의 높이가 달라도 치수선은 곧게: b를 밀어 내는 방향으로 a와 나란한 자리까지 옮깁니다
  const B = at(p, d.b), true3 = span(d), u = unit(sub(at(p, d.a.map((v, i) => v + true3[i]) as P3), A)), size = Math.hypot(...true3)
  const a1 = add(A, o, off), b1 = add(at(p, d.a.map((v, i) => v + true3[i]) as P3), o, off), w = len(sub(b1, a1)), tight = w < 9
  let ang = (Math.atan2(u[1], u[0]) * 180) / Math.PI; if (ang > 89.99) ang -= 180; if (ang < -90.01) ang += 180 // 세로 치수는 오른쪽에서 읽습니다
  const up: Pt = [Math.sin((ang * Math.PI) / 180), -Math.cos((ang * Math.PI) / 180)], mid = tight ? add(b1, u, 6.5) : add(a1, sub(b1, a1), 0.5)
  const ext = (q: Pt, e: Pt) => (len(sub(e, q)) < 1.5 ? '' : seg(add(q, unit(sub(e, q)), 1), add(e, unit(sub(e, q)), 1.4)))
  return <g data-dim={r2(size)}><path d={ext(A, a1) + ext(B, b1) + (tight ? seg(add(a1, u, -6), add(b1, u, 10)) : seg(a1, b1))} stroke={INK} strokeWidth={THIN} fill="none" />
    <path d={tight ? head(a1, u) + head(b1, [-u[0], -u[1]]) : head(a1, [-u[0], -u[1]]) + head(b1, u)} fill={INK} /><Text p={add(mid, up, 1.1)} a={ang}>{d.t ?? r2(size)}</Text></g>
}
/** 같은 지름끼리 묶은 원: 4×Ø8 처럼 적습니다 */
function holes(rounds: Round[], v: ViewName) {
  const eye = EYES[v].n, m = new Map<string, Round[]>()
  for (const q of rounds) {
    const k = Math.abs(dot3(q.n, eye)); if (v === 'iso' ? k < 0.3 : k < 0.999) continue
    const key = `${q.r.toFixed(2)}|${v === 'iso' ? q.n.map((c) => c.toFixed(1)) : ''}`, l = m.get(key) ?? [], [x, y] = flat3(v, q.c)
    // 앞뒤로 겹친 원은 하나로 치고, 보는 쪽에 가까운 것을 남깁니다
    const same = l.findIndex((o) => { const d = o.c.map((c, i) => c - q.c[i]), h = dot3(d, q.n); return v === 'iso' ? Math.hypot(...d.map((c, i) => c - h * q.n[i])) < 0.01 : Math.hypot(flat3(v, o.c)[0] - x, flat3(v, o.c)[1] - y) < 0.01 })
    if (same < 0) l.push(q); else if (v === 'iso' && !q.seen !== !l[same].seen ? q.seen : dot3(q.c, eye) > dot3(l[same].c, eye)) l[same] = q
    m.set(key, l)
  }
  // 입체도에서는 하나라도 보여야 적되, 개수는 가려진 것까지 셉니다
  return [...m.values()].filter((l) => v !== 'iso' || l.some((q) => q.seen)).sort((a, b) => b[0].r - a[0].r)
}
/** 지름 표시: 그림 오른쪽에 위아래로 늘어놓아 서로 겹치지 않게 합니다 */
function Callouts({ p, rounds, side = 1 }: { p: Place; rounds: Round[]; side?: 1 | -1 }) {
  const groups = holes(rounds, p.v).slice(0, 6), [, , w, h] = p.q.box, right = p.x + (side > 0 ? w * p.s : 0) + side * 6
  const rows = groups.map((g) => {
    // 오른쪽 위에 가까운 원의 테두리에서 지시선을 꺼냅니다
    const c = g.filter((q) => p.v !== 'iso' || q.seen).sort((a, b) => { const A = at(p, a.c), B = at(p, b.c); return side * (B[0] - A[0]) - (B[1] - A[1]) })[0], o = at(p, c.c)
    const e = Math.abs(c.n[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1], u = e.map((v, i) => v - dot3(e, c.n) * c.n[i]), t = [c.n[1] * u[2] - c.n[2] * u[1], c.n[2] * u[0] - c.n[0] * u[2], c.n[0] * u[1] - c.n[1] * u[0]]
    // 입체도에서는 눈에 보이는 테두리만 가리킵니다
    const rim = p.v === 'iso' && c.rim?.length ? c.rim.map((q) => at(p, q)) : Array.from({ length: 48 }, (_, i) => { const a = (i * Math.PI) / 24; return at(p, c.c.map((v, k) => v + c.r * (Math.cos(a) * u[k] + Math.sin(a) * t[k]))) })
    return { g, o, rim, y: Math.min(...rim.map((q) => q[1])) }
  }).sort((a, b) => a.y - b.y)
  let last = -Infinity; const gap = Math.max(7, Math.min(16, (h * p.s) / Math.max(1, rows.length)))
  return <g>{rows.map(({ g, o, rim, y }, i) => {
    last = Math.max(last + gap, Math.max(p.y - 6, y - 5)); const e: Pt = [right, last], q = rim.reduce((a, b) => { const k = (z: Pt) => dot2(unit(sub(z, o)), unit(sub(e, o))); return k(b) > k(a) ? b : a }), d = unit(sub(q, e))
    return <g key={i} data-hole={g[0].r * 2}><path d={seg(q, e) + seg(e, add(e, [side * 4, 0]))} stroke={INK} strokeWidth={THIN} fill="none" /><path d={head(q, d)} fill={INK} /><Text p={add(e, [side * 5, 1.3])} anchor={side > 0 ? 'start' : 'end'}>{g.length > 1 ? `${g.length}×` : ''}Ø{r2(g[0].r * 2)}</Text></g>
  })}</g>
}
const dot2 = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1]
/** 중심선: 원은 십자, 옆에서 본 원기둥은 축 */
function Centres({ p, rounds }: { p: Place; rounds: Round[] }) {
  const d: string[] = [], seen = new Set<string>(), eye = EYES[p.v].n, axes = new Map<string, [P3, P3, Round]>()
  for (const q of rounds) {
    if (Math.abs(dot3(q.n, eye)) > 0.999) { const o = at(p, q.c), k = o.map((v) => v.toFixed(1)).join(); const big = Math.max(...rounds.filter((z) => Math.abs(dot3(z.n, eye)) > 0.999 && at(p, z.c).map((v) => v.toFixed(1)).join() === k).map((z) => z.r)), l = big * p.s + 2.2; if (!seen.has(k)) { seen.add(k); d.push(seg([o[0] - l, o[1]], [o[0] + l, o[1]]), seg([o[0], o[1] - l], [o[0], o[1] + l])) } }
    else { const h = dot3(q.c, q.n), foot = q.c.map((c, i) => c - h * q.n[i]), k = foot.map((c) => c.toFixed(1)).join() + q.n.map((c) => c.toFixed(1)).join(), e = axes.get(k); if (!e) axes.set(k, [q.c, q.c, q]); else { if (h < dot3(e[0], q.n)) e[0] = q.c; if (h > dot3(e[1], q.n)) e[1] = q.c } }
  }
  for (const [a, b] of axes.values()) { const A = at(p, a), B = at(p, b); if (len(sub(A, B)) < 0.5) continue; const u = unit(sub(B, A)); d.push(seg(add(A, u, -3), add(B, u, 3))) }
  return <path d={[...new Set(d)].join('')} stroke="#2c5f8f" strokeWidth={THIN * 0.8} strokeDasharray="5 1.1 1 1.1" fill="none" />
}
const Lines = ({ p }: { p: Place }) => <g transform={`translate(${p.x} ${p.y}) scale(${p.s}) translate(${-p.q.box[0]} ${-p.q.box[1]})`} fill="none" stroke={INK} strokeLinejoin="round" strokeLinecap="round">
  {p.q.hidden.map((d, i) => <path key={`h${i}`} d={d} vectorEffect="non-scaling-stroke" className="hid" />)}{p.q.visible.map((d, i) => <path key={i} d={d} className="vis" vectorEffect="non-scaling-stroke" />)}</g>
/** 위에서 볼 때 전체가 하나의 원인 부품 */
const round = (v: Views) => v.rounds.find((q) => Math.abs(q.n[2]) > 0.999 && Math.abs(2 * q.r - v.size[0]) < 0.01 && Math.abs(2 * q.r - v.size[1]) < 0.01)
const box3 = (v: Views) => { const [x, y, z] = v.min, [w, d, h] = v.size; return { x, y, z, X: x + w, Y: y + d, Z: z + h } }
const SCALES = [10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05]

/** 입체도. 치수를 적어 둔 과제는 그 치수를, 아니면 전체 크기를 붙입니다. */
function Iso({ v, dims, area, plain, max = 6 }: { v: Views; dims?: Dim3[]; area: [number, number, number, number]; plain?: boolean; max?: number }) {
  const own = dims?.filter((d) => d.v === 'iso') ?? [], b = box3(v), wide = round(v) // 둥근 부품은 가로세로 대신 지름으로 읽습니다
  const list: Dim3[] = plain ? [] : own.length ? own : wide ? [{ v: 'iso', a: [wide.c[0] - wide.r * Math.SQRT1_2, wide.c[1] - wide.r * Math.SQRT1_2, b.z], b: [wide.c[0] - wide.r * Math.SQRT1_2, wide.c[1] - wide.r * Math.SQRT1_2, b.Z], o: [-Math.SQRT1_2, -Math.SQRT1_2, 0], k: 1.6 }] : [{ v: 'iso', a: [b.x, b.y, b.z], b: [b.X, b.y, b.z], o: [0, -1, 0], k: 1.6 }, { v: 'iso', a: [b.X, b.y, b.z], b: [b.X, b.Y, b.z], o: [1, 0, 0], k: 1.6 }, { v: 'iso', a: [b.x, b.y, b.z], b: [b.x, b.y, b.Z], o: [-1, 0, 0], k: 1.6 }]
  // 치수를 붙인 점까지 종이 안에 들어오게 크기를 정합니다
  const most = Math.max(0, ...list.map((d) => d.k ?? 1)), pad = plain ? 0 : most * STEP * 0.75 + 5, right = plain ? 0 : Math.max(pad, 30), [x0, y0, w0, h0] = v.iso.box
  const pts = [[x0, y0], [x0 + w0, y0 + h0], ...list.flatMap((d) => (d.b ? [d.a, d.b] : [d.a]).map((q) => flat3('iso', q)))], X = Math.min(...pts.map((q) => q[0])), Y = Math.min(...pts.map((q) => q[1])), w = Math.max(...pts.map((q) => q[0])) - X, h = Math.max(...pts.map((q) => q[1])) - Y
  const s = Math.min((area[2] - pad - right) / w, (area[3] - pad * 1.7) / h, max)
  const p: Place = { v: 'iso', q: v.iso, s, x: area[0] + pad + (area[2] - pad - right - w * s) / 2 + (x0 - X) * s, y: area[1] + pad * 0.6 + (area[3] - pad * 1.7 - h * s) / 2 + (y0 - Y) * s }
  return <g data-view="iso"><Lines p={p} />{!plain && <><Centres p={p} rounds={v.rounds} />{list.map((d, i) => <Dim key={i} p={p} d={d} />)}<Callouts p={p} rounds={v.rounds} /></>}</g>
}
/** 오른쪽 창의 작은 입체 도면. 작아서 읽을 수 없는 치수는 뺍니다. */
export const Pictorial = ({ v }: { v: Views }) => <svg className="paper pictorial" viewBox="0 0 200 150" role="img" aria-label="입체 도면"><Iso v={v} plain area={[14, 12, 172, 126]} /></svg>

export function DrawingSheet({ v, dims, notes, title, start = 'three', onClose }: { v: Views; dims?: Dim3[]; notes: string[]; title: string; start?: 'three' | 'iso'; onClose: () => void }) {
  const [mode, setMode] = useState(start)
  const three = useMemo(() => {
    const F = v.front.box, T = v.top.box, side = v.cut ?? v.right, S = side.box, L = 34, g = 46, top = 24, low = 34, W = 392, H = 239
    const s = SCALES.find((k) => (F[2] + S[2]) * k + L + g + 34 <= W && (T[3] + F[3]) * k + top + g * 0.75 + low <= H) ?? 0.02
    const ty = 14 + top, fy = ty + T[3] * s + g * 0.75, fx = 14 + L, sx = fx + F[2] * s + g
    const P: Place[] = [{ v: 'top', q: v.top, s, x: fx, y: ty }, { v: 'front', q: v.front, s, x: fx, y: fy }, { v: v.cut ? 'cut' : 'right', q: side, s, x: sx, y: fy }]
    // 입체도는 남는 자리 가운데 넓은 쪽에: 평면도 오른쪽 위, 또는 단면도 오른쪽
    const a: [number, number, number, number] = [fx + F[2] * s + g * 0.8, 16, 402 - fx - F[2] * s - g * 0.8, fy - 30], b: [number, number, number, number] = [sx + S[2] * s + 34, 16, 402 - sx - S[2] * s - 34, 232], [, , w, h] = v.iso.box, fit = (r: number[]) => Math.min(r[2] / w, r[3] / h)
    return { P, s, iso: fit(a) >= fit(b) ? a : b }
  }, [v])
  const b = box3(v), has = (n: ViewName, k: 0 | 1 | 2) => dims?.some((d) => d.v === n && d.b && Math.abs(Math.abs(d.b[k] - d.a[k]) - v.size[k]) < 1e-3)
  const over = (n: ViewName): Dim3[] => [
    ...(n === 'front' && !has(n, 0) ? [{ v: n, a: [b.x, b.y, b.z] as P3, b: [b.X, b.y, b.z] as P3, o: [0, 0, -1] as P3, k: 1.4 }] : []),
    ...(n === 'front' && !has(n, 2) ? [{ v: n, a: [b.x, b.y, b.z] as P3, b: [b.x, b.y, b.Z] as P3, o: [-1, 0, 0] as P3, k: 2.4 }] : []),
    ...(n === 'top' && !has(n, 1) && !has('cut', 1) && !round(v) ? [{ v: n, a: [b.x, b.y, b.Z] as P3, b: [b.x, b.Y, b.Z] as P3, o: [-1, 0, 0] as P3, k: 1.6 }] : [])]
  const F = three.P[1], x = v.cut ? at(F, [v.cut.at, 0, 0])[0] : 0, y0 = F.y - 9, y1 = F.y + F.q.box[3] * F.s + 4, cap = (t: string, p: Place) => <Text p={[p.x + (p.q.box[2] * p.s) / 2, p.y - Math.max(13, ...(dims ?? []).filter((d) => d.v === p.v && (d.o[2] > 0 || (p.v === 'top' && d.o[1] > 0))).map((d) => (d.k ?? 1) * STEP + 8))]} s={4}>{t}</Text>
  const scale = mode === 'iso' ? '없음 (NS)' : three.s >= 1 ? `${three.s} : 1` : `1 : ${r2(1 / three.s)}`
  return <div className="sheet" role="dialog" aria-label="도면">
    <header><b>{title} 도면</b><div className="seg" role="radiogroup" aria-label="도면 종류"><button className={mode === 'three' ? 'active' : ''} role="radio" aria-checked={mode === 'three'} onClick={() => setMode('three')}>세 방향 도면</button><button className={mode === 'iso' ? 'active' : ''} role="radio" aria-checked={mode === 'iso'} onClick={() => setMode('iso')}>입체 도면</button></div><button onClick={onClose}>도면 닫기</button></header>
    <svg className="paper" viewBox="0 0 420 297" data-mode={mode}>
      <defs><pattern id="hatch" width="2.6" height="2.6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V2.6" stroke={INK} strokeWidth="0.35" /></pattern></defs>
      <rect width="420" height="297" fill="var(--paper)" /><Frame />
      {mode === 'iso' ? <Iso v={v} dims={dims} area={[20, 16, 380, 236]} /> : <>
        {three.P.map((p) => <g key={p.v} data-view={p.v}>
          {v.cut && p.v === 'cut' && <path d={v.cut.hatch.replace(/([ML])([-\d.e]+),([-\d.e]+)/g, (_, c, X, Y) => `${c}${f1(p.x + (Number(X) - p.q.box[0]) * p.s)} ${f1(p.y + (Number(Y) - p.q.box[1]) * p.s)}`)} fill="url(#hatch)" fillRule="evenodd" />}
          <Lines p={p} /><Centres p={p} rounds={v.rounds.filter((q) => p.v !== 'cut' || q.c[0] <= v.cut!.at + 0.01)} />
          {[...(dims ?? []).filter((d) => d.v === p.v), ...over(p.v)].map((d, i) => <Dim key={i} p={p} d={d} />)}{p.v !== 'cut' && <Callouts p={p} rounds={v.rounds} />}</g>)}
        {cap('평면도', three.P[0])}{cap('정면도', F)}{cap(v.cut ? '단면도 A-A' : '우측면도', three.P[2])}
        {v.cut && <g stroke={INK} fill="none"><path d={seg([x, y0], [x, y1])} strokeWidth={THIN * 1.4} strokeDasharray="7 1.4 1.2 1.4" stroke="#b3392a" /><path d={seg([x, y0], [x + 7, y0]) + seg([x, y1], [x + 7, y1])} strokeWidth={THICK} /><path d={head([x, y0], [-1, 0]) + head([x, y1], [-1, 0])} fill={INK} stroke="none" /><g stroke="none"><Text p={[x + 10, y0 + 1.5]} s={5}>A</Text><Text p={[x + 10, y1 + 1.5]} s={5}>A</Text></g></g>}
        <Iso v={v} area={three.iso} plain max={three.s * 1.15} /></>}
      <g fontSize={3.9} fill={INK}><text x={16} y={262} fontSize={3.2} fill="#5c6a78">주서</text>{notes.slice(0, 6).map((n, i) => <text key={n} x={16 + (i > 2 ? 118 : 0)} y={268 + (i % 3) * 5.6}>{i + 1}. {n}</text>)}</g>
      <Block title={title} scale={scale} />
    </svg>
    <p>{mode === 'iso' ? '주요 치수를 붙인 입체 그림입니다. 여기에 없는 치수는 [세 방향 도면]에 있습니다. 가는 선이 가리키는 두 모서리 사이의 거리가 그 숫자입니다. Ø는 지름, 4×는 같은 구멍이 네 개라는 뜻입니다.' : `굵은 선은 보이는 모서리, 점선은 뒤에 가려진 모서리, 파란 선은 중심선입니다.${v.cut ? ' 단면도 A-A는 정면도의 빨간 선에서 잘라 화살표 쪽으로 본 모습이고, 빗금은 잘린 재료입니다.' : ''}`}</p>
  </div>
}
const Frame = () => <g stroke={INK} fill="none"><rect x="5" y="5" width="410" height="287" strokeWidth={THIN} /><rect x="10" y="10" width="400" height="277" strokeWidth={THICK} />
  {Array.from({ length: 8 }, (_, i) => <g key={i}>{i > 0 && <path d={`M${10 + i * 50} 5v5m0 277v5`} strokeWidth={THIN} />}{[8.8, 290.8].map((y) => <text key={y} x={35 + i * 50} y={y} fontSize={3.2} textAnchor="middle" fill={INK} stroke="none">{8 - i}</text>)}</g>)}
  {['F', 'E', 'D', 'C', 'B', 'A'].map((c, i) => <g key={c}>{i > 0 && <path d={`M5 ${10 + (i * 277) / 6}h5m400 0h5`} strokeWidth={THIN} />}{[7.5, 412.5].map((x) => <text key={x} x={x} y={11.2 + ((i + 0.5) * 277) / 6} fontSize={3.2} textAnchor="middle" fill={INK} stroke="none">{c}</text>)}</g>)}</g>
/** 표제란: 이름, 척도, 단위, 투상법(제3각법 기호) */
const Block = ({ title, scale }: { title: string; scale: string }) => { const cell = (x: number, w: number, k: string, t: ReactNode) => <g><text x={x + 2} y={273.5} fontSize={2.7} fill="#5c6a78">{k}</text><text x={x + w / 2} y={282.5} fontSize={5} textAnchor="middle" fill={INK}>{t}</text></g>
  return <g><rect x="258" y="256" width="152" height="31" fill="var(--paper)" stroke={INK} strokeWidth={THICK} /><path d="M258 270H410M296 270V287M328 270V287M352 270V287" stroke={INK} strokeWidth={THIN} /><text x="262" y="266" fontSize={7} fontWeight={700} fill={INK}>{title}</text><text x="406" y="265.5" fontSize={4} textAnchor="end" fill="#5c6a78">CAD 디딤돌</text>
    {cell(258, 38, '척도', scale)}{cell(296, 32, '용지', 'A3')}{cell(328, 24, '단위', 'mm')}<text x={354} y={273.5} fontSize={2.7} fill="#5c6a78">투상법 (제3각법)</text>
    <g stroke={INK} fill="none" strokeWidth={0.4}><circle cx="376" cy="280.5" r="4.2" /><circle cx="376" cy="280.5" r="2.1" /><path d="M387 278.4L397 276.3V284.7L387 282.6Z" /><path d="M370 280.5H382M376 275V286M384 280.5H400" strokeWidth={0.2} strokeDasharray="2.4 .6 .6 .6" /></g></g> }
