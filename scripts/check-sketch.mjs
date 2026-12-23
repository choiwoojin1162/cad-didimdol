// 스케치 풀이 시험. 같은 문제를 FreeCAD의 풀이기(PlaneGCS)로도 풀어 답을 맞춰 봅니다.
import { createRequire } from 'node:module'
import { GcsWrapper, init_planegcs_module } from '@salusoft89/planegcs'
import { addCon, diagnose, drag, measure, setValue, solve } from '../src/sketch/solve.ts'
import { look, merge, polygon, remove, slot, upgrade, empty } from '../src/sketch/geo.ts'
import { flat, regions } from '../src/sketch/regions.ts'
import { TASKS } from '../src/tasks.ts'
let bad = 0
const ok = (n, c, x = '') => { if (!c) bad++; console.log(c ? '  ok ' : 'FAIL ', n, x) }
const near = (a, b, t = 1e-4) => Math.abs(a - b) < t
const wasm = createRequire(import.meta.url).resolve('@salusoft89/planegcs').replace(/index\.js$/, 'planegcs_dist/planegcs.wasm')
const mod = await init_planegcs_module({ locateFile: () => wasm })
/** 우리 스케치를 PlaneGCS 문제로 옮겨 자유도와 해를 구합니다 */
function reference(g) {
  const w = new GcsWrapper(new mod.GcsSystem()), L = look(g), out = [], C = (id) => L.c(id), kind = (id) => C(id).kind
  const pt = (p, fixed) => out.push({ id: p.id, type: 'point', x: p.x, y: p.y, fixed: !!fixed })
  pt({ id: 'O', x: 0, y: 0 }, true); pt({ id: 'X1', x: 100, y: 0 }, true); pt({ id: 'Y1', x: 0, y: 100 }, true); g.pts.forEach((p) => pt(p, p.fixed))
  out.push({ id: 'X', type: 'line', p1_id: 'O', p2_id: 'X1' }, { id: 'Y', type: 'line', p1_id: 'O', p2_id: 'Y1' })
  for (const c of g.cur) {
    if (c.kind === 'line') out.push({ id: c.id, type: 'line', p1_id: c.a, p2_id: c.b })
    else if (c.kind === 'circle') out.push({ id: c.id, type: 'circle', c_id: c.c, radius: c.r })
    else { const a = (p) => Math.atan2(L.p(p)[1] - L.p(c.c)[1], L.p(p)[0] - L.p(c.c)[0]); let a0 = a(c.a), a1 = a(c.b); if (a1 < a0) a1 += 2 * Math.PI; out.push({ id: c.id, type: 'arc', c_id: c.c, radius: L.r(c), start_angle: a0, end_angle: a1, start_id: c.a, end_id: c.b }, { id: `rules${c.id}`, type: 'arc_rules', a_id: c.id }) }
  }
  for (const k of g.con) {
    const [a, b, c] = k.refs, id = k.id, s = k.s?.[0] ?? 1, ends = L.isPt(a) ? [a, b] : [C(a).a, C(a).b]
    const add = (o) => out.push({ id, ...o })
    if (k.type === 'co') add({ type: 'p2p_coincident', p1_id: a, p2_id: b })
    else if (k.type === 'hor') add({ type: 'horizontal_pp', p1_id: ends[0], p2_id: ends[1] })
    else if (k.type === 'ver') add({ type: 'vertical_pp', p1_id: ends[0], p2_id: ends[1] })
    else if (k.type === 'par') add({ type: 'parallel', l1_id: a, l2_id: b })
    else if (k.type === 'perp') add({ type: 'perpendicular_ll', l1_id: a, l2_id: b })
    else if (k.type === 'on') kind(b) === 'line' ? add({ type: 'point_on_line_pl', p_id: a, l_id: b }) : kind(b) === 'circle' ? add({ type: 'point_on_circle', p_id: a, c_id: b }) : add({ type: 'point_on_arc', p_id: a, a_id: b })
    else if (k.type === 'eq') kind(a) === 'line' ? add({ type: 'equal_length', l1_id: a, l2_id: b }) : kind(a) === 'circle' ? add({ type: 'equal_radius_cc', c1_id: a, c2_id: b }) : add({ type: 'equal_radius_aa', a1_id: a, a2_id: b })
    else if (k.type === 'sym') add({ type: 'p2p_symmetric_ppl', p1_id: a, p2_id: b, l_id: c })
    else if (k.type === 'mid') { add({ type: 'point_on_line_pl', p_id: a, l_id: b }); out.push({ id: id + 'b', type: 'point_on_perp_bisector_pl', p_id: a, l_id: b }) }
    else if (k.type === 'tan') { const [l, o] = kind(a) === 'line' ? [a, b] : [b, a], q = [C(l).a, C(l).b].find((p) => p === C(o).a || p === C(o).b)
      // 끝점을 같이 쓰는 접선은 FreeCAD도 "반지름과 직각"으로 풉니다
      if (q) add({ type: 'perpendicular_pppp', l1p1_id: C(l).a, l1p2_id: C(l).b, l2p1_id: C(o).c, l2p2_id: q }); else add(kind(o) === 'circle' ? { type: 'tangent_lc', l_id: l, c_id: o } : { type: 'tangent_la', l_id: l, a_id: o }) }
    else if (k.type === 'len' || k.type === 'dist') add({ type: 'p2p_distance', p1_id: ends[0], p2_id: ends[1], distance: k.v })
    else if (k.type === 'dx' || k.type === 'dy') { const q = k.type === 'dx' ? 'x' : 'y'; add({ type: 'difference', param1: { o_id: ends[0], prop: q }, param2: { o_id: ends[1], prop: q }, difference: s * k.v }) }
    else if (k.type === 'dia') add(kind(a) === 'circle' ? { type: 'circle_diameter', c_id: a, diameter: k.v } : { type: 'arc_diameter', a_id: a, diameter: k.v })
    else if (k.type === 'rad') add({ type: 'arc_radius', a_id: a, radius: k.v })
    else throw new Error(`옮길 수 없는 구속 ${k.type}`)
  }
  w.push_primitives_and_params(out)
  const st = w.solve(); w.apply_solution()
  const sol = new Map(w.sketch_index.get_primitives().filter((q) => q.type === 'point').map((q) => [q.id, [q.x, q.y]]))
  const r = { ok: st < 2, dof: w.gcs.dof(), sol }
  w.destroy_gcs_module()
  return r
}
const versus = (name, g, sol = true) => { const r = reference(g), s = solve(g), d = diagnose(s ?? g); const far = s && sol ? Math.max(0, ...s.pts.map((p) => Math.hypot(p.x - r.sol.get(p.id)[0], p.y - r.sol.get(p.id)[1]))) : 0; ok(`PlaneGCS와 같은 답: ${name}`, s && r.ok && d.dof === r.dof && far < 1e-3, `자유도 ${d.dof}/${r.dof}, 점 차이 ${far.toExponential(1)}`) }

const shapes = {
  '사각형 전부 확정': [{ id: 'a', kind: 'rect', x: 0, y: 0, w: 60, h: 40, fix: { w: true, h: true, x: true, y: true } }],
  '사각형 가로만': [{ id: 'a', kind: 'rect', x: 5, y: 7, w: 60, h: 40, fix: { w: true } }],
  '슬롯': [{ id: 'a', kind: 'slot', cx: 5, cy: 3, l: 30, d: 10, fix: { l: true, d: true, cx: true, cy: true } }],
  '육각형': [{ id: 'a', kind: 'poly', cx: 0, cy: 0, s: 24, n: 6, fix: { s: true, cx: true, cy: true } }],
  'ㄴ자': [{ id: 'a', kind: 'line', closed: true, pts: [[0, 0], [60, 0], [60, 10], [10, 10], [10, 40], [0, 40]], fix: { X0: true, Y0: true, L0: true, L1: true, L4: true, L5: true } }],
}
for (const [n, e] of Object.entries(shapes)) versus(n, upgrade(e))
const dof = (e) => diagnose(upgrade(e)).dof
ok('모두 확정한 도형은 자유도 0', ['사각형 전부 확정', '슬롯', '육각형', 'ㄴ자'].every((n) => dof(shapes[n]) === 0), Object.keys(shapes).map((n) => dof(shapes[n])).join())
ok('확정 안 한 도형: 사각형 4, 원 3, 슬롯 4, 육각형 3', dof([{ id: 'a', kind: 'rect', x: 1, y: 2, w: 3, h: 4 }]) === 4 && dof([{ id: 'a', kind: 'circle', cx: 1, cy: 2, d: 4 }]) === 3 && dof([{ id: 'a', kind: 'slot', cx: 1, cy: 2, l: 9, d: 4 }]) === 4 && dof([{ id: 'a', kind: 'poly', cx: 1, cy: 2, s: 9, n: 6 }]) === 3)

// 치수를 크게 바꿔도 뒤집히지 않고, 답이 맞는지
{ let g = upgrade(shapes['ㄴ자']); const k = g.con.find((c) => c.type === 'len' && c.v === 60); for (const v of [80, 11, 500, 60]) { g = setValue(g, k.id, v); ok(`ㄴ자 가로 ${v}`, g && near(look(g).p('p1')[0], v) && near(look(g).p('p3')[0], 10) && near(look(g).p('p4')[1], 40)) } versus('ㄴ자 치수 여러 번 바꾼 뒤', g) }
{ let g = upgrade(shapes['슬롯']); const w = g.con.find((c) => c.type === 'dia'); g = setValue(g, w.id, 24); const L = look(g), arcs = g.cur.filter((c) => c.kind === 'arc'); ok('슬롯 폭 24', g && arcs.every((a) => near(L.r(a), 12)) && Math.abs(L.p(arcs[0].c)[0] - L.p(arcs[1].c)[0]) - 30 < 1e-4); versus('슬롯 폭 24', g) }
{ let g = upgrade(shapes['육각형']); g = setValue(g, g.con.find((c) => c.type === 'dia').id, 60); const p = g.pts.slice(1).map((q) => Math.hypot(q.x, q.y)); ok('육각형 맞변 60', g && p.every((r) => near(r, 30 / Math.cos(Math.PI / 6)))) }
// 접하는 호가 있는 모양: 직선 위로 둥근 문
const door = { pts: [['a', -9, 1], ['b', 11, -1], ['c', 10, 19], ['d', -11, 21], ['m', 1, 20]].map(([id, x, y]) => ({ id, x, y })), cur: [{ id: 'l1', kind: 'line', a: 'a', b: 'b' }, { id: 'l2', kind: 'line', a: 'b', b: 'c' }, { id: 'r', kind: 'arc', c: 'm', a: 'c', b: 'd' }, { id: 'l3', kind: 'line', a: 'd', b: 'a' }],
  con: [['hor', ['l1']], ['ver', ['l2']], ['ver', ['l3']], ['tan', ['l2', 'r']], ['tan', ['r', 'l3']], ['sym', ['a', 'b', 'Y']], ['on', ['a', 'X']], ['rad', ['r'], 10], ['len', ['l2'], 25]].map(([type, refs, v], i) => ({ id: 'k' + i, type, refs, v })) }
versus('접하는 호(둥근 문)', door)
{ const g = solve(door), L = look(g); ok('둥근 문 좌표', near(L.p('a')[0], -10) && near(L.p('c')[1], 25) && near(L.p('m')[1], 25) && near(L.p('m')[0], 0)); const f = regions(g); ok('둥근 문 넓이', near(f.regions[0].area, 500 + 50 * Math.PI, 1e-3), String(f.regions[0].area)) }
// 비스듬한 선, 직각, 평행, 같은 길이, 각도
{ const g = { pts: [['a', 0.3, 0.2], ['b', 28, 14], ['c', 20, 33], ['d', -8, 17]].map(([id, x, y]) => ({ id, x, y })), cur: ['ab', 'bc', 'cd', 'da'].map((n) => ({ id: n, kind: 'line', a: n[0], b: n[1] })),
  con: [['co', ['a', 'O']], ['par', ['ab', 'cd']], ['perp', ['ab', 'bc']], ['perp', ['bc', 'cd']], ['eq', ['ab', 'bc']], ['len', ['ab'], 30]].map(([type, refs, v], i) => ({ id: 'k' + i, type, refs, v })) }
  // 직사각형이 되려면 직각이 하나 더 필요하고, 평행+직각 두 개 가운데 하나는 중복입니다
  ok('중복 구속을 찾아냄', diagnose(solve(g)).redundant.length === 1, diagnose(solve(g)).redundant.join())
  const h = { ...g, con: g.con.filter((c) => c.id !== 'k3') }; versus('기울어진 정사각형 일부', h, false)
  const a = addCon(h, { id: 'ang', type: 'ang', refs: ['X', 'ab'], v: 30 }); ok('각도 30도', a.ok && near(look(a.g).p('b')[1], 15) && near(look(a.g).p('b')[0], 30 * Math.cos(Math.PI / 6)))
  const t = setValue(a.g, 'ang', 75); ok('각도 75도로 변경', near(Math.atan2(look(t).p('b')[1], look(t).p('b')[0]) * 180 / Math.PI, 75)); ok('각도 재기', near(measure(t, { id: 'z', type: 'ang', refs: ['X', 'ab'] }), 75)) }
// 중복과 모순
{ const g = upgrade(shapes['사각형 전부 확정']), l = g.cur.map((c) => c.id)
  const r = addCon(g, { id: 'x', type: 'len', refs: [l[2]], v: 60 }), c = addCon(g, { id: 'x', type: 'len', refs: [l[2]], v: 70 }), e = addCon(g, { id: 'x', type: 'eq', refs: [l[0], l[1]] })
  ok('이미 정해진 치수는 중복', !r.ok && r.why === 'redundant' && r.with.some((id) => g.con.find((q) => q.id === id).type === 'len')); ok('다른 값이면 모순', !c.ok && c.why === 'conflict' && c.with.length > 0); ok('60×40에 "같음"은 모순', !e.ok && e.why === 'conflict') }
// 끌기: 확정된 것은 그대로
{ const g = upgrade(shapes['사각형 가로만']), L0 = look(g), d = drag(g, { p2: [90, 80] }), L = look(d); ok('끌어도 확정한 가로는 유지', near(L.p('p1')[0] - L.p('p0')[0], 60) && L.p('p2')[1] > L0.p('p2')[1] + 20, L.p('p2').map((v) => v.toFixed(1)).join())
  const full = upgrade(shapes['사각형 전부 확정']); ok('다 확정되면 끌리지 않음', near(look(drag(full, { p2: [90, 80] })).p('p2')[0], 60)) }
{ const g = remove(upgrade(shapes['사각형 전부 확정']), new Set(['c4'])); ok('선 하나를 지우면 걸린 구속도 정리', g.cur.length === 3 && g.con.every((c) => !c.refs.includes('c4')) && g.pts.length === 4) }

// 영역 찾기
const R = (e) => regions(upgrade(e)), sum = (f, a = true) => f.regions.filter((r) => r.auto === a).reduce((s, r) => s + r.area, 0), rect = (x, y, w, h) => ({ id: 'r', kind: 'rect', x, y, w, h }), circ = (cx, cy, d) => ({ id: 'c', kind: 'circle', cx, cy, d })
ok('원 안의 원은 구멍', near(sum(R([circ(0, 0, 20), circ(0, 0, 10)])), 75 * Math.PI, 1e-3)); ok('과녁(원 3개)', near(sum(R([circ(0, 0, 30), circ(0, 0, 20), circ(0, 0, 10)])), (225 - 100 + 25) * Math.PI, 1e-3))
{ const f = R([rect(0, 0, 20, 10), rect(10, 0, 20, 10)]); ok('일부 겹친 사각형은 영역 3개', f.regions.length === 3 && f.regions.every((r) => near(r.area, 100)), f.regions.map((r) => r.area).join()); const o = f.outline(null); ok('합치면 사각형 하나(변 4개)', o.length === 1 && o[0].outer.steps.length <= 8 && !o[0].holes.length, String(o[0].outer.steps.length)) }
{ const f = R([circ(0, 0, 20), { id: 'l', kind: 'line', closed: false, pts: [[-15, 0], [15, 0]] }]); ok('원을 가로지른 선: 반원 2개', f.regions.length === 2 && new Set(f.regions.map((r) => r.key)).size === 2 && f.regions.every((r) => near(r.area, 50 * Math.PI, 1e-3)) && f.open.length === 2, f.regions.map((r) => r.key).join(' | ')); const o = f.outline([f.regions[0].key]); ok('반원 하나만 고르기', o.length === 1 && o[0].outer.steps.length === 2); ok('둘 다 고르면 원', !!f.outline(null)[0].outer.circle) }
{ const f = R([rect(0, 0, 100, 60), rect(10, 10, 20, 20), circ(70, 30, 20), circ(70, 30, 8)]), o = f.outline(null); ok('구멍 여러 개와 섬', near(sum(f), 6000 - 400 - 100 * Math.PI + 16 * Math.PI, 1e-3) && o.length === 2 && o.some((q) => q.holes.length === 2)) }
{ const f = R([rect(0, 0, 10, 10), rect(10, 0, 10, 10)]); ok('변을 맞댄 사각형', f.regions.length === 2 && near(sum(f), 200)) }
{ const f = R([rect(0, 0, 10, 10), rect(10, 10, 10, 10)]); ok('꼭짓점만 닿은 사각형', f.regions.length === 2 && near(sum(f), 200) && f.outline(null).length >= 1) }
{ const f = R([circ(0, 0, 20), circ(15, 0, 10)]); ok('바깥에서 접한 원', f.regions.length === 2 && near(sum(f), 125 * Math.PI, 1e-3)) }
{ const f = R([circ(0, 0, 20), circ(5, 0, 10)]); ok('안에서 접한 원', f.regions.length === 2 && f.regions.reduce((s, r) => s + r.area, 0) > 99 * Math.PI, f.regions.map((r) => [r.area.toFixed(1), r.auto]).join(' ')) }
{ const f = R([{ id: 'l', kind: 'line', closed: false, pts: [[0, 0], [10, 0], [10, 10]] }]); ok('열린 선은 끊긴 끝 2개', !f.regions.length && f.open.length === 2) }
for (const t of TASKS) for (const f of t.answer) if (f.type === 'sketch' && !t.answer.some((q) => q.pathId === f.id)) { const q = regions(f.geo ?? upgrade(f.entities ?? [])); const poly = q.outline(null).reduce((s, o) => s + Math.abs(flat(o.outer).reduce((a, p, i, l) => a + (p[0] * l[(i + 1) % l.length][1] - l[(i + 1) % l.length][0] * p[1]) / 2, 0)), 0); if (!(poly > 0) || !q.regions.every((r) => r.area > 0)) ok(`과제 ${t.id} 영역`, false) }
// 속도: 구멍 20개짜리 판
{ const big = upgrade([{ ...shapes['사각형 전부 확정'][0], w: 300, h: 200 }, ...Array.from({ length: 20 }, (_, i) => ({ id: 'c' + i, kind: 'circle', cx: 20 + (i % 5) * 50, cy: 20 + Math.floor(i / 5) * 50, d: 10, fix: { cx: true, cy: true, d: true } }))])
  let t = performance.now(); const s = solve(big), d = diagnose(s); const a = performance.now() - t; t = performance.now(); regions(s); const c = performance.now() - t; ok('큰 스케치도 빠름', d.dof === 0 && a < 120 && c < 80, `풀이 ${a.toFixed(0)}ms, 영역 ${c.toFixed(0)}ms`); versus('구멍 20개', big) }
void [merge, polygon, slot, empty]
console.log(bad ? `\n실패 ${bad}건` : '\n모두 통과'); process.exit(bad ? 1 : 0)
