// 코드 검사에서 나온 계산 문제들이 다시 생기지 않는지
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import opencascade from 'replicad-opencascadejs'
import { setOC } from 'replicad'
import * as K from '../src/kernel.ts'
import { calc, move, nameDims, names, resolve } from '../src/doc.ts'
import { measure3 } from '../src/measure.ts'
import { addDim, dimFor, offset, segment, setPos, shape } from '../src/sketch/edit.ts'
import { empty, look, remove, upgrade } from '../src/sketch/geo.ts'
import { regions } from '../src/sketch/regions.ts'
import { measure, setValue } from '../src/sketch/solve.ts'
import { TASKS } from '../src/tasks.ts'
let bad = 0
const ok = (n, c, x = '') => { if (!c) bad++; console.log(c ? '  ok ' : 'FAIL ', n, x) }, near = (a, b, t = 1e-3) => Math.abs(a - b) < t, H = (x, y, o = {}) => ({ p: [x, y], ...o }), O = H(0, 0, { id: 'O' })
const attempt = (n, f) => { try { f() } catch (e) { ok(n, false, String(e?.stack ?? e).slice(0, 300)) } }
// ---------- 스케치 ----------
attempt('비스듬한 선의 가로 치수', () => { const r = segment(empty(), O, H(30, 20)), k = dimFor(r.g, [r.id], [15, 35]), g = addDim(r.g, k), d = g.con.at(-1), v = setValue(g, d.id, 50); ok('비스듬한 선의 가로 치수를 바꿀 수 있음', d.type === 'dx' && !!v && near(v.pts.reduce((m, p) => Math.max(m, p.x), 0), 50), d.type) })
attempt('참조 치수', () => { const g0 = shape(empty(), 'rect', [O, H(60, 40)], { typed: [60, 40] }).g, wide = g0.con.find((c) => c.v === 60), top = g0.cur.find((c) => c.kind === 'line' && !wide.refs.includes(c.id) && Math.abs(look(g0).p(c.a)[1] - look(g0).p(c.b)[1]) < 1e-6 && look(g0).p(c.a)[1] > 1)
  const g = { ...g0, con: [...g0.con, { id: 'rf', type: 'len', refs: [top.id], v: 60, ref: true, name: 'd9' }] }, n = setValue(g, wide.id, 100), q = n.con.find((c) => c.id === 'rf'); ok('참조 치수가 모양을 따라 바뀜', near(q.v, 100) && near(measure(n, q), 100), String(q.v)) })
attempt('중심 좌표', () => { const r = shape(empty(), 'circle', [H(20, 10), H(28, 10)]), p = look(r.g).c(r.made[0]).c, k = dimFor(r.g, [p, 'O'], [10, 25]), g = setPos(addDim(r.g, k), p, true, -30); ok('원점 치수의 순서와 관계없이 -30으로 옮김', near(look(g).p(p)[0], -30), String(look(g).p(p)[0])) })
attempt('간격띄우기 지우기', () => { const r = shape(empty(), 'rect', [O, H(40, 30)], { typed: [40, 30] }), g = offset(r.g, r.made[0], [-5, 15], 4, 'd99').g ?? offset(r.g, r.made[0], [-5, 15], 4, 'd99'), lead = g.con.find((c) => c.name === 'd99'), kids = g.con.filter((c) => c.hide).length, n = remove(g, new Set([lead.id]))
  ok('간격 치수를 지우면 딸린 치수도 지워짐', kids === 3 && !n.con.some((c) => c.hide) && !resolve([{ id: 's', type: 'sketch', name: 's', plane: 'XY', offset: 0, dir: 1, geo: n }]).bad.length, `${kids}`) })
// ---------- 식 ----------
ok('이름에 도, mm가 들어가도 됨', calc('각도 * 2', { 각도: 30 }) === 60 && calc('width_mm + 5', { width_mm: 20 }) === 25 && calc('1e-3 + 1', {}) === 1.001); ok('단위를 붙여 적기', calc('60mm / 2', {}) === 30 && calc('30 도', {}) === 30 && calc('90°', {}) === 90 && calc('(폭 + 2) mm', { 폭: 3 }) === 5 && calc('폭 mm', { 폭: 3 }) === 3 && calc('mm', {}) === null)
const P = (name, expr, v) => ({ id: name, type: 'param', name, expr, v })
{ const r = resolve([P('B', '100 / (A - 10)', 10), P('A', 'C - 10', 20), P('C', '20', 20)]); ok('나중에 0으로 나누게 되면 알림', r.bad.join() === 'B', r.bad.join())
  const c = resolve([...Array.from({ length: 12 }, (_, i) => P(`v${12 - i}`, i === 11 ? '100' : `v${11 - i} + 1`, 1))]); ok('거꾸로 이어진 매개변수 12개', c.doc[0].v === 111 && !c.bad.length, String(c.doc[0].v)) }
attempt('음수 치수', () => { const g = nameDims([P('폭', '30', 30), { id: 's', type: 'sketch', name: 's', plane: 'XY', offset: 0, dir: 1, geo: shape(empty(), 'rect', [O, H(40, 30)], { typed: [40, 30] }).g }]), k = g[1].geo.con.find((c) => c.v === 40), d = g.map((f) => (f.type === 'param' ? { ...f, expr: '5' } : { ...f, geo: { ...f.geo, con: f.geo.con.map((c) => (c === k ? { ...c, expr: '폭 - 20' } : c)) } })), r = resolve(d); ok('식의 답이 0 이하인 치수는 알리고 그대로 둠', r.bad.join() === 's' && r.doc[1].geo.con.find((c) => c.id === k.id).v === 40, r.bad.join()) })
// ---------- 순서 ----------
{ const S = (id, offset) => ({ id, type: 'sketch', name: id, plane: 'XY', offset, dir: 1, geo: upgrade([{ id: 'c', kind: 'circle', cx: 0, cy: 0, d: 20 }]) }), d = [P('폭', '3', 3), S('a', 0), { id: 'e', type: 'extrude', name: 'e', sketchId: 'a', op: 'add', distance: 5 }, S('b', 0), S('c', 30), { id: 'l', type: 'loft', name: 'l', sketchId: 'b', toId: 'c', op: 'add' }], m = move(d, 'l', -1)
  ok('로프트는 스케치 둘을 데리고 올라감', m?.map((f) => f.id).join() === '폭,b,c,l,a,e', m?.map((f) => f.id).join()); ok('맨 위 작업은 매개변수보다 위로 안 감', move(d, 'e', -1) === null) }
// ---------- 입체 ----------
const shoe = (d) => d.split('Z').filter(Boolean).reduce((t, l) => { const p = l.slice(1).split('L').map((q) => q.split(',').map(Number)); return t + p.reduce((n, [x, y], i) => { const [a, b] = p[(i + 1) % p.length]; return n + (x * b - y * a) / 2 }, 0) }, 0)
setOC(await opencascade({ wasmBinary: readFileSync(createRequire(import.meta.url).resolve('replicad-opencascadejs/wasm')) }))
const mk = (d) => K.buildShape(structuredClone(d)), sk = (entities, id = 's', plane = 'XY', o = 0) => ({ id, type: 'sketch', plane, offset: o, dir: 1, entities }), ex = (id, sketchId, distance, more = {}) => ({ id, type: 'extrude', sketchId, op: 'add', distance, ...more }), circ = (cx, cy, d, id = `c${cx}${cy}${d}`) => ({ id, kind: 'circle', cx, cy, d }), rect = (x, y, w, h, id = 'r' + x + y) => ({ id, kind: 'rect', x, y, w, h })
const vol = (d) => { const r = mk(d); return r.shape && !r.errors.length ? K.metrics(r.shape).volume : JSON.stringify(r.errors) }
{ const inner = [circ(0, 0, 40), circ(10, 0, 20)], moon = regions(upgrade(inner)).regions.sort((a, b) => b.area - a.area)[0]; const v = vol([sk(inner), ex('e', 's', 10, { pick: [moon.key] })]); ok('안에서 맞닿은 두 원의 초승달', near(v, 3000 * Math.PI, 1), String(v))
  const w = vol([sk([rect(-30, -20, 60, 40), circ(-10, 0, 20), circ(10, 0, 20)]), ex('e', 's', 10)]); ok('맞닿은 구멍 두 개', near(w, 24000 - 2000 * Math.PI, 1), String(w)) }
{ const v = vol([sk([circ(0, 0, 20), { id: 'l', kind: 'line', closed: false, pts: [[-15, 1.5e-5], [15, 1.5e-5]] }]), ex('e', 's', 10)]); ok('중심을 0.000015 비켜 지나는 선', near(v, 1000 * Math.PI, 1), String(v)) }
{ const box = [sk([rect(0, 0, 60, 40)]), ex('e', 's', 20)], slit = [...box, sk([rect(1, 20, 58, 0.24)], 't'), ex('q', 't', 20, { op: 'cut', through: true })]; ok('가는 틈이 난 부품은 불합격', !K.grade(mk(slit).shape, mk(box).shape).pass)
  const slab = [sk([rect(0, 0, 100, 100)]), ex('e', 's', 20)]; ok('작은 구멍 하나를 빠뜨려도 불합격', !K.grade(mk(slab).shape, mk([...slab, sk([circ(30, 40, 4)], 't'), ex('q', 't', 20, { op: 'cut', through: true })]).shape).pass) }
{ const lost = []; let n = 0; for (const t of TASKS) { const want = mk(t.answer).shape; for (const f of t.answer) { if (f.type === 'sketch' || f.type === 'plane') continue; const less = t.answer.filter((q) => q.id !== f.id && q.targetId !== f.id), r = mk(less); if (!r.shape || r.errors.length) continue; n++; if (K.grade(r.shape, want).pass) lost.push(`${t.id}:${f.id}`) } } ok(`정답에서 작업 하나를 빼면 불합격 (${n}가지)`, n > 25 && !lost.length, lost.join()) }
{ const pick = (id, test) => { const m = K.meshOf(mk(TASKS.find((t) => t.id === id).answer).shape), l = m.faceGroups.map((f, i) => ({ f, i })).filter(({ f }) => f.kind === 'CYLINDRE').filter(({ f }) => test(f)); return [m, l.map(({ i }) => ({ kind: 'face', i, at: [0, 0, 0] }))] }
  const gap = ([m, l], a = 0, b = 1) => measure3(m, [l[a], l[b]]).find(([k]) => k.startsWith('중심축'))?.[1]
  const [fm, fl] = pick('flange', () => true), big = fl.find((q) => near(fm.faceGroups[q.i].r, 10)), small = fl.find((q) => near(fm.faceGroups[q.i].r, 4)); ok('높이가 달라도 구멍 축 사이 거리 36.06', gap([fm, [big, small]]) === '36.06 mm', gap([fm, [big, small]])); const st = pick('stand', (f) => near(f.r, 22) || near(f.r, 13)); ok('같은 축의 안팎은 0', gap(st) === '0 mm', gap(st)); const lv = pick('lever', (f) => near(f.r, 11) || near(f.r, 6)); ok('레버 두 구멍 80', gap(lv, 0, lv[1].length - 1) === '80 mm', gap(lv, 0, lv[1].length - 1)) }
{ const post = [sk([rect(0, 0, 50, 60)]), ex('e', 's', 5), sk([rect(30, 0, 20, 20)], 't'), ex('q', 't', 30), sk([circ(15, 30, 10)], 'u'), ex('w', 'u', 60)], v = K.views(post), x = 50 * Math.SQRT1_2; ok('이음매와 겹쳐 보이는 앞쪽 모서리는 남음', v.iso.visible.some((d) => (d.match(/-?\d+\.?\d*/g) ?? []).map(Number).filter((n) => near(n, x, 0.01)).length >= 2))
  const two = K.views([sk([rect(0, 0, 20, 10)]), ex('e', 's', 10), sk([rect(0, 10, 20, 10)], 't', 'XY', 10), ex('q', 't', 10)], 10); ok('모서리만 닿은 두 단면의 빗금 넓이', near(Math.abs(shoe(two.cut.hatch)), 200, 0.1), two?.cut?.hatch) 
  const step = K.views([sk([rect(0, 0, 10, 20)]), ex('e', 's', 20), sk([rect(10, 0, 10, 20)], 't'), ex('q', 't', 10)], 10); ok('원래 겉면에는 빗금 없음', near(Math.abs(shoe(step.cut.hatch)), 200, 0.1), step?.cut?.hatch) }
{ const d = [sk([rect(0, 0, 130, 130)]), ex('e', 's', 8), sk([circ(8, 8, 6)], 't'), ex('q', 't', 8, { op: 'cut', through: true }), { id: 'p', type: 'pattern', targetId: 'q', kind: 'rect', nx: 6, dx: 22, ny: 6, dy: 22, n: 2, angle: 360, cu: 0, cv: 0 }], t = performance.now(), v = vol(d), ms = Math.round(performance.now() - t); ok('구멍 36개 패턴도 5초 안에', near(v, 130 * 130 * 8 - 36 * 9 * Math.PI * 8, 1) && ms < 5000, `${ms}ms ${v}`) }
console.log(bad ? `\n실패 ${bad}건` : '\n모두 통과'); process.exit(bad ? 1 : 0)
