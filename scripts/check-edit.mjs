// 스케치 그리기·고치기 동작 시험 (화면 없이)
import { addDim, conFor, dimFor, extend, items, join, mirror, offset, putDim, reSide, round, segment, setPos, shape, trim } from '../src/sketch/edit.ts'
import { diagnose, setValue, solve } from '../src/sketch/solve.ts'
import { empty, look, upgrade, isDim } from '../src/sketch/geo.ts'
import { regions } from '../src/sketch/regions.ts'
import { TASKS } from '../src/tasks.ts'
import { insert, loops, move, nameDims, names, normalize, rename, resolve, setDimText, sourceOf } from '../src/doc.ts'
let bad = 0
const ok = (n, c, x = '') => { if (!c) bad++; console.log(c ? '  ok ' : 'FAIL ', n, x) }
const near = (a, b, t = 1e-4) => Math.abs(a - b) < t, H = (x, y, o = {}) => ({ p: [x, y], ...o }), O = H(0, 0, { id: 'O' })
const area = (g) => regions(g).regions.filter((r) => r.auto).reduce((s, r) => s + r.area, 0), dof = (g) => diagnose(g).dof, field = (g, l, i = 0) => items(g)[i].fields.find((f) => f.label === l)
const holds = (g) => { const s = solve(g); return s && s.pts.every((p, i) => Math.hypot(p.x - g.pts[i].x, p.y - g.pts[i].y) < 1e-3) && !diagnose(g).redundant.length }

// 도형
{ const r = shape(empty(), 'rect', [O, H(40, 30)]); ok('사각형: 원점에서 시작하면 남은 치수 2개', dof(r.g) === 2 && r.made.length === 4 && items(r.g)[0].kind === 'rect')
  ok('특성 칸: 가로 40 미정, 시작 X 0 확정', field(r.g, '가로').value === 40 && field(r.g, '가로').state === 'free' && field(r.g, '시작 X').state === 'fixed')
  const w = putDim(r.g, field(r.g, '가로').con, 60), h = putDim(w, field(w, '세로').con, 40); ok('치수 두 개로 완전 구속 2400', dof(h) === 0 && near(area(h), 2400)); ok('칸이 모두 확정', items(h)[0].fields.every((f) => f.state === 'fixed'), items(h)[0].fields.map((f) => f.state).join())
  const back = shape(empty(), 'rect', [O, H(-40, -30)], { typed: [60, 40] }); ok('왼쪽 아래로 그려도 60×40, 원점 고정', dof(back.g) === 0 && near(area(back.g), 2400) && field(back.g, '시작 X').value === -60 && field(back.g, '시작 X').state === 'ref', String(field(back.g, '시작 X').value) + field(back.g, '시작 X').state) }
{ const r = shape(empty(), 'rectC', [O, H(20, 15)], { typed: [40, 30] }); ok('중심 직사각형: 원점이 한가운데', dof(r.g) === 0 && near(area(r.g), 1200) && items(r.g).length === 1 && items(r.g)[0].kind === 'rect', items(r.g).map((q) => q.kind).join()); const g = putDim(r.g, field(r.g, '가로').con, 100); ok('가로를 100으로 바꿔도 중심 유지', near(field(g, '시작 X').value, -50)) }
{ const r = shape(empty(), 'circle', [H(10, 5), H(18, 5)]); const g = setPos(setPos(putDim(r.g, field(r.g, '지름').con, 20), look(r.g).c(r.made[0]).c, true, 0), look(r.g).c(r.made[0]).c, false, -7); ok('원: 지름 20, 중심 (0,-7)', dof(g) === 0 && near(area(g), 100 * Math.PI, 1e-3) && field(g, '중심 Y').value === -7); const k = setPos(g, look(g).c(r.made[0]).c, false, 9); ok('중심 Y를 -7에서 9로(부호 바꿈)', near(field(k, '중심 Y').value, 9) && dof(k) === 0) }
{ const r = shape(empty(), 'poly', [O, H(12, 0)], { typed: [24] }); ok('육각형 하나로 묶임, 완전 구속', items(r.g).length === 1 && items(r.g)[0].kind === 'poly' && dof(r.g) === 0); const g = reSide(r.g, items(r.g)[0], 8); ok('변 8개로 바꿔도 맞변 24, 완전 구속', items(g)[0].n === 8 && dof(g) === 0 && near(area(g), 8 * 144 * Math.tan(Math.PI / 8), 1e-2), `${items(g).length} ${dof(g)} ${area(g)}`) }
{ const r = shape(empty(), 'slot', [O, H(30, 0), H(10, 5)]); ok('슬롯: 두 중심과 폭', items(r.g)[0].kind === 'slot' && near(area(r.g), 300 + 25 * Math.PI, 1e-2), `${dof(r.g)} ${area(r.g)}`); const g = putDim(putDim(r.g, field(r.g, '중심 거리').con, 40), field(r.g, '폭').con, 8); ok('중심 거리 40, 폭 8', near(area(g), 320 + 16 * Math.PI, 1e-2) && dof(g) === 0, `${dof(g)}`) }
{ const s = shape(shape(empty(), 'circle', [O, H(5, 0)]).g, 'slot', [H(0, 0, { id: 'O' }), H(0, 40), H(5, 20)]); ok('원점에서 시작한 세로 슬롯', items(s.g).some((q) => q.kind === 'slot') && field(s.g, '첫 중심 X', items(s.g).findIndex((q) => q.kind === 'slot')).state === 'fixed') }
{ const r = shape(empty(), 'arc3', [H(-10, 0), H(10, 0), H(0, 10)]); const c = r.g.cur[0], L = look(r.g); ok('3점 호: 위로 볼록한 반원', near(L.r(c), 10) && near(L.p(c.c)[1], 0) && L.p(c.a)[0] > 0); const d = shape(empty(), 'arcC', [O, H(10, 0), H(0, 20)]); ok('중심 호: 사분원', near(look(d.g).p(d.g.cur[0].b)[1], 10)) }
// 이어 그리기: 직선, 접선 호, 닫기
{ let a = segment(empty(), O, H(30, 0)), g = a.g; const first = a.a; let prev = a; const go = (h, o = {}) => { const r = segment(g, H(...look(g).p(prev.b), { id: prev.b }), h, { prev: prev.id, ...o }); g = r.g; prev = r; return r }
  go(H(30, 20), { arc: true }); go(H(0, 20)); const tan = g.con.filter((c) => c.type === 'tan').length; go(H(0, 0, { id: first })); ok('직선+접선 호로 닫힌 모양', regions(g).regions.length === 1 && near(area(g), 600 + 50 * Math.PI, 1e-2) && tan >= 1 && holds(g), `접선 ${tan} 넓이 ${area(g).toFixed(2)}`)
  const len = segment(empty(), O, H(10, 5), { typed: [50, 30] }); ok('길이 50, 각도 30도로 입력', near(look(len.g).p(len.b)[1], 25) && dof(len.g) === 0) }

const plate = shape(empty(), 'rect', [O, H(60, 40)], { typed: [60, 40] }).g, by = (g, f) => g.cur.find((c) => c.kind === 'line' && f(look(g).p(c.a), look(g).p(c.b))).id
// 자르기, 연장
{ const c = shape(plate, 'circle', [H(60, 20), H(70, 20)]), g = trim(c.g, c.made[0], [50, 20]); ok('원의 안쪽을 자르면 볼록한 판', g.cur.some((q) => q.kind === 'arc') && near(regions(g).regions.reduce((s, r) => s + r.area, 0), 2400 + 50 * Math.PI, 1e-2) && holds(g))
  const e = trim(g, by(g, (a, b) => a[0] > 59 && b[0] > 59 && Math.abs(a[1] - b[1]) > 5), [60, 20]); ok('가운데 변까지 자르면 바깥 둘레 하나', regions(e).regions.length === 1 && !regions(e).open.length && near(area(e), 2400 + 50 * Math.PI, 1e-2) && holds(e), `${regions(e).open.length} ${area(e)} 중복 ${diagnose(e).redundant.map((i) => JSON.stringify(e.con.find((c) => c.id === i) ?? i))}`)
  ok('만나는 데가 없으면 통째로 지움', trim(plate, plate.cur[0].id, [30, 0]).cur.length === 3) }
{ const s = segment(plate, H(10, 10), H(30, 10)); const g = extend(s.g, s.id, [29, 10]); ok('선을 다음 선까지 연장', near(look(g).p(look(g).c(s.id).b)[0], 60) && holds(g)); const k = extend(g, s.id, [11, 10]); ok('반대쪽도 연장하면 영역 2개', regions(k).regions.length === 2 && holds(k)) }
// 모깎기: 치수는 원래 꼭짓점을 기준으로 남음
{ let g = plate; for (const p of plate.pts.map((q) => q.id)) g = round(g, p, 5); ok('네 모서리 둥글게', near(area(g), 2400 - 100 + 25 * Math.PI, 1e-2) && holds(g) && dof(g) === 0, `${area(g).toFixed(2)} 자유도 ${dof(g)}`); const w = g.con.find((c) => isDim(c) && c.v === 60), h = setValue(g, w.id, 90); ok('모깎기 뒤 가로 60→90이면 전체 크기가 90', near(area(h), 3600 - 100 + 25 * Math.PI, 1e-2)); ok('너무 큰 반지름은 거절', round(plate, plate.pts[0].id, 40) === null); globalThis.rounded = g }
// 간격띄우기
{ const g = offset(plate, plate.cur[0].id, [30, 5], 4, 't'); ok('안쪽으로 4 띄우기', g && near(area(g), 2400 - 52 * 32, 1e-2) && holds(g) && dof(g) === 0, g && `${area(g)} 자유도 ${dof(g)}`)
  const out = offset(plate, plate.cur[0].id, [30, -5], 4, 't'); ok('바깥으로 4 띄우기', out && near(area(out), 68 * 48 - 2400, 1e-2), out && String(area(out)))
  const d = resolve(nameDims([{ id: 's', type: 'sketch', name: 's', plane: 'XY', offset: 0, dir: 1, geo: g }])).doc, k = d[0].geo.con.find((c) => c.name === 't'), r = resolve(setDimText(d, 's', k.id, '10').doc); ok('띄운 거리 하나만 바꾸면 네 변이 모두 따라옴', near(area(r.doc[0].geo), 2400 - 40 * 20, 1e-2), String(area(r.doc[0].geo)))
  const q = offset(rounded, rounded.cur.find((c) => c.kind === 'line').id, [30, 5], 3, 't'); ok('둥근 사각형도 띄우기', q && near(area(q), area(rounded) - (54 * 34 - 16 + 4 * Math.PI), 1e-2) && holds(q), q && `${area(q)} 자유도 ${dof(q)}`)
  const c = shape(empty(), 'circle', [O, H(10, 0)]); ok('원 띄우기', near(area(offset(c.g, c.made[0], [20, 0], 5, 't')), 125 * Math.PI, 1e-2)); ok('너무 많이 띄우면 거절', offset(plate, plate.cur[0].id, [30, 5], 25, 't') === null) }
// 대칭
{ const l = segment(empty(), H(0, 0, { id: 'O' }), H(20, 0)), m = segment(l.g, H(20, 0, { id: l.b }), H(0, 30, { cons: [['on', 'Y']] })), r = mirror(m.g, [l.id, m.id], 'Y'); ok('반쪽 삼각형을 대칭으로', near(area(r.g), 600, 1e-2) && holds(r.g), String(area(r.g))); const g = putDim(r.g, { id: 'x', type: 'len', refs: [l.id] }, 30); ok('한쪽을 고치면 반대쪽도', near(area(g), 900, 1e-2))
  const c = shape(empty(), 'circle', [H(15, 5), H(20, 5)]), k = mirror(c.g, c.made, 'Y'); ok('원 대칭, 크기도 같이', k && near(area(putDim(k.g, { id: 'x', type: 'dia', refs: [k.made[0]] }, 20)), 200 * Math.PI, 1e-2)) }
// 치수 도구
{ const r = shape(empty(), 'rect', [O, H(40, 30)]).g, [b, right] = r.cur.map((c) => c.id); const T = (refs, at) => dimFor(r, refs, at)
  ok('선 하나 → 길이', T([b], [20, -5]).type === 'len'); ok('나란한 선 둘 → 거리', T([b, r.cur[2].id], [20, 15]).type === 'pl'); ok('만나는 선 둘 → 각도 90', near(addDim(r, T([b, right], [30, 5])).con.at(-1).v, 90)); ok('이미 직각이면 참조 치수', addDim(r, T([b, right], [30, 5])).con.at(-1).ref === true)
  const p = r.pts.map((q) => q.id); ok('대각 두 점: 위에 놓으면 가로, 옆에 놓으면 세로, 사이는 빗거리', T([p[0], p[2]], [20, 50]).type === 'dx' && T([p[0], p[2]], [60, 15]).type === 'dy' && T([p[0], p[2]], [20, 15]).type === 'dist')
  let g = addDim(r, T([b], [20, -5])); g = addDim(g, T([right], [50, 15])); ok('치수 두 개면 완전 구속', dof(g) === 0); g = addDim(g, T([r.cur[2].id], [20, 40])); ok('세 번째는 참조 치수', g.con.at(-1).ref && near(g.con.at(-1).v, 40)) }
// 구속 도구
{ const a = segment(empty(), O, H(30, 4)), b = segment(a.g, H(0, 20), H(25, 28)); let g = b.g; const put = (t, s) => { const k = conFor(g, t, s); let r; for (const c of k) { r = join(g, c); if (r.ok) g = r.g } return r }
  put('hor', [a.id]); ok('수평', near(look(g).p(a.b)[1], 0)); put('par', [a.id, b.id]); ok('평행', near(look(g).p(b.a)[1], look(g).p(b.b)[1])); put('eq', [a.id, b.id]); ok('같은 길이', near(look(g).p(b.b)[0] - look(g).p(b.a)[0], look(g).p(a.b)[0])); const n = g.pts.length; put('co', [a.b, b.b]); ok('일치: 두 점이 하나로', g.pts.length === n - 1 && near(dof(g), dof(g))); const r = put('ver', [a.id]); ok('수평인 선에 수직은 모순, 얽힌 구속을 알려 줌', !r.ok && r.why === 'conflict' && r.with.some((i) => g.con.find((c) => c.id === i)?.type === 'hor'), JSON.stringify([r, g.con])); ok('고를 것이 모자라면 기다림', conFor(g, 'sym', [a.a]) === null) }
// 링크: 원 두 개를 대충 이은 선에 접선 네 번
{ let g = shape(empty(), 'circle', [O, H(20, 0)], { typed: [40] }).g; const A = g.cur[0].id; g = shape(g, 'circle', [H(60, 0, { cons: [['on', 'X']] }), H(72, 0)], { typed: [24] }).g; const B = g.cur[1].id, ls = []
  for (const s of [1, -1]) { const r = segment(g, H(3, s * Math.sqrt(391), { cons: [['on', A]] }), H(62, s * Math.sqrt(140), { cons: [['on', B]] })); g = r.g; ls.push(r.id) }
  for (const l of ls) for (const c of [A, B]) { const r = join(g, conFor(g, 'tan', [l, c])[0]); ok('접선 걸기', r.ok, r.why); if (r.ok) g = r.g }
  g = setPos(g, look(g).c(B).c, true, 60); const want = regions(normalize(TASKS.find((t) => t.id === 'link').answer)[0].geo).regions.reduce((s, r) => s + r.area, 0); ok('링크 넓이가 정답과 같고 완전 구속', near(regions(g).regions.reduce((s, r) => s + r.area, 0), want, 0.01) && dof(g) === 0, `${regions(g).regions.reduce((s, r) => s + r.area, 0)} ${want} 자유도 ${dof(g)}`) }
// 설계 변경 과제: 치수 셋만 고치면 정답
{ const d = resolve(nameDims(normalize(TASKS.find((t) => t.id === 'edit').start))).doc, w = d[0].geo.con.find((c) => c.v === 80), e = resolve(setDimText(d, 's1', w.id, '120').doc).doc; ok('설계 변경: 가로를 고치면 가운데 구멍이 따라옴', near(look(e[2].geo).p('m')[0], 60) && dof(e[2].geo) === 0) }
// 과제 정답을 모두 새 특성 칸으로 읽어도 모순이 없음
{ let n = 0; for (const t of TASKS) for (const f of normalize(t.answer)) if (f.type === 'sketch') { for (const it of items(f.geo)) { n++; if (it.fields.some((q) => !Number.isFinite(q.value))) ok(`${t.id} 칸 값`, false, JSON.stringify(it.fields.map((q) => [q.label, q.value]))) } } ok('과제 스케치의 도형 읽기', n > 25, `${n}개`) }

// 문서: 식, 이름 바꾸기, 투영 따라가기, 순서
{ const S = (id, geo, offset = 0) => ({ id, type: 'sketch', name: id, plane: 'XY', offset, dir: 1, geo }), E = (id, sketchId, op = 'add') => ({ id, type: 'extrude', name: id, sketchId, op, distance: 10, through: op === 'cut', flip: false })
  const src = (p) => sourceOf([S('a', plate)], 'XY', p), up = shape(empty(), 'circle', [{ p: [30, 20], body: { mid: [{ p: [0, 0], src: src([0, 0]) }, { p: [60, 40], src: src([60, 40]) }] } }, H(38, 20)], { typed: [16] }).g
  ok('판 한가운데의 원은 완전 구속', dof(up) === 0 && items(up).filter((q) => q.kind === 'circle').length === 1)
  let d = resolve(nameDims([{ id: 'p', type: 'param', name: '폭', expr: '60', v: 60 }, S('a', plate), E('b', 'a'), { ...S('c', up, 10), link: { f: 'b', side: 'end' } }, E('e', 'c', 'cut')])).doc
  const w = d[1].geo.con.find((c) => c.v === 60), h = d[1].geo.con.find((c) => c.v === 40); d = resolve(setDimText(setDimText(d, 'a', w.id, '폭').doc, 'a', h.id, '폭/2 + 10').doc).doc
  const e = resolve(d.map((f) => (f.id === 'p' ? { ...f, expr: '100' } : f.id === 'b' ? { ...f, ex: { distance: '폭/5' } } : f))), c = e.doc[3].geo.cur.find((q) => q.kind === 'circle'); ok('매개변수 하나로 판·두께·구멍 위치가 함께 바뀜', !e.bad.length && near(area(e.doc[1].geo), 6000) && near(look(e.doc[3].geo).p(c.c)[0], 50) && near(look(e.doc[3].geo).p(c.c)[1], 30) && near(e.doc[2].distance, 20) && near(e.doc[3].offset, 20), JSON.stringify([look(e.doc[3].geo).p(c.c), e.doc[2].distance, e.doc[3].offset]))
  const r = resolve(rename(e.doc, '폭', '가로길이')); ok('이름을 바꾸면 식도 바뀜', !r.bad.length && r.doc[1].geo.con.find((q) => q.id === h.id).expr === '가로길이/2 + 10' && r.doc[2].ex.distance === '가로길이/5'); ok('자기를 부르는 식은 거절', 'err' in setDimText(d, 'a', h.id, `${h.name}*2`) && loops(d, '폭', h.name) && !loops(d, '새이름', '폭*2')); ok('이름 목록', Object.keys(names(d)).length >= 4)
  ok('순서: 구멍은 판보다 앞으로 못 감', move(d, 'e', -1) === null && move([...d, { id: 'f', type: 'fillet', name: 'f', size: 1, where: 'all', edges: [] }], 'f', -1).map((q) => q.id).join() === 'p,a,b,f,c,e'); ok('부품 끝 위에 끼워 넣기', insert([...d, { id: 'z', type: 'end', name: '' }], { id: 'n' }).at(-2).id === 'n') }
ok('빈 스케치도 읽기', items(empty()).length === 0 && upgrade([]).pts.length === 0)
console.log(bad ? `\n실패 ${bad}건` : '\n모두 통과'); process.exit(bad ? 1 : 0)
