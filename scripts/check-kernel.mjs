import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import opencascade from 'replicad-opencascadejs'
import { setOC } from 'replicad'
import * as K from '../src/kernel.ts'
import { TASKS } from '../src/tasks.ts'
import { FRAMES, to3 } from '../src/frames.ts'
const wasm = createRequire(import.meta.url).resolve('replicad-opencascadejs/wasm')
setOC(await opencascade({ wasmBinary: readFileSync(wasm) }))
let bad = 0
const ok = (n, c, x = '') => { if (!c) bad++; console.log(c ? '  ok ' : 'FAIL ', n, x) }
const near = (a, b, t = 1e-3) => Math.abs(a - b) <= Math.abs(b) * t + 1e-6
const mk = (d) => K.buildShape(structuredClone(d))
const pi = Math.PI
const want = { block: 48000, plate: 40000 - pi * 64 * 10, bracket: 900 * 30, shaft: pi * (400 * 10 + 100 * 30),
  flange: 80 * 60 * 12 + pi * 400 * 20 - pi * 100 * 32 - 4 * pi * 16 * 12,
  holes4: 48000 - 4 * pi * 16 * 8, ring: (pi * (45 ** 2 - 15 ** 2) - 6 * pi * 4.5 ** 2) * 10,
  // 윗면 모따기: 둘레를 따라 안쪽으로 t만큼 들어간 넓이를 깊이 2까지 적분
  trim: (2400 - (4 - pi) * 64) * 20 - ((200 - 64 + 16 * pi) * 2 - pi * 8 / 3),
  mirror: 40000 + 2 * pi * 100 * 15, nut: (24 ** 2 * Math.sqrt(3) / 2 - pi * 49) * 12,
  pillow: (1800 + 50 * 35 + pi * 625 / 2 - pi * 156.25) * 40 - 2 * pi * 25 * 15,
  pulley: pi * ((1600 * 16 + 900 * 6 + 2 * 4 * (1600 + 1200 + 900) / 3) - 100 * 30) - 4 * pi * 16 * 30,
  rib: 1300 * 50 + 800 * 10 - 2 * pi * 25 * 10 }
for (const t of TASKS) {
  const { shape, errors } = mk(t.answer); const m = K.metrics(shape)
  ok(`${t.id} 부피 = 손계산`, !errors.length && near(m.volume, want[t.id]) && m.solids === 1, m.volume.toFixed(1))
  const back = await K.fromStep(K.toStep(structuredClone(t.answer)))
  const t0 = performance.now(); const g = K.grade(back, shape)
  ok(`${t.id} STEP 왕복 후 채점 통과`, g.pass, `${(performance.now() - t0).toFixed(0)}ms`)
  ok(`${t.id} 세운 자세로 만들어도 통과`, K.grade(back.clone().rotate(90, [0, 0, 0], [1, 0, 0]).translate([7, -3, 11]), shape).pass)
}
for (const p of Object.keys(FRAMES)) {
  const { shape } = mk([{ id: 's', type: 'sketch', plane: p, offset: 5, dir: 1, entities: [{ id: 'r', kind: 'rect', x: 1, y: 2, w: 10, h: 20 }] }, { id: 'e', type: 'extrude', sketchId: 's', op: 'add', distance: 3 }])
  const c = to3(p, 6.5, 6, 12), k = shape.boundingBox.center
  ok(`${p} 화면 좌표 = 커널 좌표`, c.every((v, i) => Math.abs(v - k[i]) < 1e-3), k.map((v) => v.toFixed(2)).join())
}
for (const t of TASKS) { const v = K.views(structuredClone(t.answer)); ok(`${t.id} 3면도`, ['front', 'top', 'right'].every((k) => v[k].visible.length && v[k].box[2] > 0), Object.values(v).map((q) => q.hidden.length).join()) }
const one = mk([{ id: 's', type: 'sketch', plane: 'XY', offset: 0, dir: 1, entities: [{ id: 'q', kind: 'slot', cx: 5, cy: 5, l: 30, d: 10, v: true }] }, { id: 'e', type: 'extrude', sketchId: 's', op: 'add', distance: 4, mid: true }]).shape
ok('세로 슬롯 부피와 방향', near(K.metrics(one).volume, (300 + pi * 25) * 4) && near(K.metrics(one).size[1], 40) && near(K.metrics(one).min[2], -2))
ok('모서리 선: 이음매는 숨기고 진짜 모서리만 24개', K.meshOf(mk(TASKS.find((t) => t.id === 'trim').answer).shape).edgeGroups.length === 24)
const plate = TASKS[1].answer, target = mk(plate).shape
const edit = (f) => { const d = structuredClone(plate); f(d); return d }
for (const mm of [1, 5]) {
  const s = mk(edit((d) => { d[2].entities[0].cx = mm })).shape, g = K.grade(s, target)
  ok(`구멍이 ${mm}mm 어긋나면 불합격`, !g.pass, `부피 같음=${g.checks[2].ok}, 겹침 ${g.checks[4].got.toFixed(4)}`)
}
ok('구멍 지름이 다르면 불합격', !K.grade(mk(edit((d) => { d[2].entities[0].d = 12 })).shape, target).pass)
const mir = (s) => [{ id: 's', type: 'sketch', plane: 'XY', offset: 0, dir: 1, entities: [{ id: 'l', kind: 'line', closed: true, pts: [[0, 0], [60, 0], [60, 10], [10, 10], [10, 40], [0, 40]].map(([x, y]) => [x * s, y]) }] },
  { id: 'e', type: 'extrude', sketchId: 's', op: 'add', distance: 20 }, { id: 's2', type: 'sketch', plane: 'XY', offset: 20, dir: 1, entities: [{ id: 'r', kind: 'rect', x: s > 0 ? 0 : -10, y: 30, w: 10, h: 10 }] }, { id: 'e2', type: 'extrude', sketchId: 's2', op: 'add', distance: 7 }]
ok('좌우가 뒤집힌 부품은 불합격', !K.grade(mk(mir(-1)).shape, mk(mir(1)).shape).pass)
const code = (n, d, c) => { const e = mk(d).errors; ok(`오류 코드 ${c}: ${n}`, e.at(-1)?.code === c, JSON.stringify(e)) }
const S = (e, plane = 'XY', offset = 0) => ({ id: 's', type: 'sketch', plane, offset, dir: 1, entities: e })
const R = { id: 'r', kind: 'rect', x: 0, y: 0, w: 10, h: 10 }, E = { id: 'e', type: 'extrude', sketchId: 's', op: 'add', distance: 5 }
code('열린 선', [S([{ id: 'l', kind: 'line', closed: false, pts: [[0, 0], [1, 0], [1, 1]] }]), E], 'SKETCH_OPEN')
code('꼬인 선', [S([{ id: 'l', kind: 'line', closed: true, pts: [[0, 0], [10, 10], [10, 0], [0, 10]] }]), E], 'SKETCH_INVALID')
code('빈 스케치', [S([]), E], 'SKETCH_EMPTY')
code('축을 넘은 회전', [S([{ ...R, x: -5 }], 'XZ'), { id: 'e', type: 'revolve', sketchId: 's', op: 'add', axis: 'V', angle: 360 }], 'REVOLVE_AXIS_CROSS')
code('몸체 없이 잘라내기', [S([R]), { ...E, op: 'cut' }], 'CUT_NO_BODY')
code('빗나간 잘라내기', [S([R]), E, { ...S([{ ...R, x: 50 }]), id: 's2' }, { ...E, id: 'e2', sketchId: 's2', op: 'cut', through: true }], 'CUT_NO_EFFECT')
code('떨어진 몸체', [S([R]), E, { ...S([{ ...R, x: 50 }]), id: 's2' }, { ...E, id: 'e2', sketchId: 's2' }], 'BODY_SPLIT')
const F = (o) => ({ id: 'f', type: 'fillet', size: 3, where: 'pick', edges: [[0, 0, 2.5]], ...o })
ok('고른 모서리만 모깎기', near(K.metrics(mk([S([R]), E, F()]).shape).volume, 500 - (1 - pi / 4) * 9 * 5))
code('너무 큰 모깎기', [S([R]), E, F({ size: 30 })], 'EDGE_TOO_BIG')
code('사라진 모서리', [S([R]), E, F({ edges: [[99, 0, 0]] })], 'EDGE_LOST')
code('패턴 개수', [S([R]), E, { id: 'p', type: 'pattern', targetId: 'e', kind: 'circ', n: 2.5, angle: 360, cu: 0, cv: 0 }], 'BAD_COUNT')
const H = (o) => ({ id: 'h', type: 'hole', plane: 'XY', offset: 5, dir: 1, u: 5, v: 5, d: 4, through: true, depth: 2, bore: false, bd: 6, bdepth: 1, ...o })
ok('구멍 관통', near(K.metrics(mk([S([R]), E, H()]).shape).volume, 500 - pi * 4 * 5))
ok('막힌 구멍 + 자리파기', near(K.metrics(mk([S([R]), E, H({ through: false, depth: 3, bore: true })]).shape).volume, 500 - pi * 4 * 3 - pi * (9 - 4)))
ok('구멍 패턴', near(K.metrics(mk([S([{ ...R, w: 40 }]), E, H(), { id: 'p', type: 'pattern', targetId: 'h', kind: 'rect', nx: 3, dx: 10, ny: 1, dy: 0 }]).shape).volume, 2000 - 3 * pi * 4 * 5))
code('좁은 자리파기', [S([R]), E, H({ bore: true, bd: 3 })], 'BORE_SMALL'); code('빗나간 구멍', [S([R]), E, H({ u: 90 })], 'CUT_NO_EFFECT')
const sh = (t, offset = 5) => ({ id: 'q', type: 'shell', t, open: [{ plane: 'XY', offset, dir: 1 }] })
ok('쉘은 안쪽으로 두께만 남김', near(K.metrics(mk([S([R]), E, sh(1)]).shape).volume, 500 - 8 * 8 * 4) && near(K.metrics(mk([S([R]), E, sh(1)]).shape).size[0], 10))
code('두꺼운 쉘', [S([R]), E, sh(9)], 'SHELL_FAIL'); code('없는 면 쉘', [S([R]), E, sh(1, 77)], 'FACE_LOST')
// 치수 확정
const D = await import('../src/dims.ts')
let q = { id: 'q', kind: 'rect', x: 0, y: 0, w: 30, h: 20 }
ok('막 그린 사각형은 자유값 4개', D.freeCount(q) === 4); q = D.pin(D.pin(q, 'x'), 'y'); q = D.setDim(q, 'w', 60)
ok('원점+가로 확정이면 자유값 1개', D.freeCount(q) === 1 && q.w === 60)
let g1 = D.drag(q, { x: 1, y: 1 }, 7, 5); ok('끌면 정해지지 않은 세로만 변함', g1.e.w === 60 && g1.e.h === 25 && g1.moved)
q = D.setDim(q, 'h', 40); ok('모두 확정되면 움직이지 않음', D.freeCount(q) === 0 && !D.drag(q, null, 5, 5).moved)
let L = { id: 'l', kind: 'line', closed: true, pts: [[0, 0], [50, 0], [50, 12], [15, 12], [15, 35], [0, 35]] }
L = D.pin(D.pin(L, 'X0'), 'Y0'); for (const [k, v] of [['L0', 60], ['L1', 10], ['L5', 40], ['L4', 10]]) L = D.setDim(L, k, v)
ok('ㄴ자는 원점과 치수 4개로 완전히 정해짐', D.freeCount(L) === 0 && JSON.stringify(L.pts) === '[[0,0],[60,0],[60,10],[10,10],[10,40],[0,40]]', JSON.stringify(L.pts))
ok('남는 치수는 참조가 되고 중복 입력은 거절', D.dimState(L, 'L2') === 'ref' && D.setDim(L, 'L2', 5) === null)
ok('확정 치수를 바꾸면 따라 움직임', JSON.stringify(D.setDim(L, 'L0', 80).pts) === '[[0,0],[80,0],[80,10],[10,10],[10,40],[0,40]]')
const rv = D.reverseLine({ id: 'l', kind: 'line', closed: false, pts: [[0, 0], [9, 0], [9, 4]], fix: { L0: true, X0: true } }); ok('선 뒤집기', rv.fix.L1 && rv.fix.X2 && D.dimValue(rv, 'L1') === 9)
// 조립: 구속 풀이, 간섭, STEP
const A = await import('../src/assembly.ts')
const setup = (docs) => {
  const parts = docs.map((doc, i) => ({ id: 'p' + i, name: 'p' + i, type: '', doc, fixed: !i, start: { p: [i * 90, i * 7, 0], q: [0, 0, 0, 1] } })), S = {}
  for (const p of parts) { const m = K.meshOf(mk(p.doc).shape); S[p.id] = { rims: A.rims(m), flats: A.flats(m) } }
  return { parts, S }
}
const rimAt = (S, id, z, sign, xy) => S[id].rims.findIndex((r) => Math.abs(r.center[2] - z) < 0.01 && Math.sign(r.normal[2]) === sign && (!xy || Math.hypot(r.center[0] - xy[0], r.center[1] - xy[1]) < 0.01))
const flatOf = (S, id, n) => S[id].flats.findIndex((f) => f.normal.every((v, k) => Math.abs(v - n[k]) < 1e-3))
const blockDoc = TASKS.find((t) => t.id === 'block').answer, placedAt = (parts, pose) => parts.map((p) => ({ name: p.name, doc: p.doc, ...pose[p.id] }))
{ const { parts, S } = setup([blockDoc, blockDoc]), mate = (id, a, b2) => ({ id, kind: 'mate', move: { part: 'p1', rim: -1, face: flatOf(S, 'p1', a) }, to: { part: 'p0', rim: -1, face: flatOf(S, 'p0', b2) } })
  const t0 = performance.now(), list = [mate('a', [0, 0, -1], [0, 0, 1]), mate('b', [1, 0, 0], [-1, 0, 0]), mate('c', [0, 1, 0], [0, -1, 0])], r = A.solve(parts, S, list)
  const h = mk(blockDoc).shape.boundingBox.bounds[1][2], c = K.clashes(placedAt(parts, r.pose))
  ok('메이트 3개로 위치 확정', !r.bad.length && Math.abs(r.pose.p1.p[2] - h) < 0.01, `${(performance.now() - t0).toFixed(0)}ms ${JSON.stringify(r.pose.p1.p.map((v) => +v.toFixed(2)))}`)
  ok('맞닿기만 하면 간섭 없음', !c.length)
  const over = K.clashes([{ name: 'a', doc: blockDoc, p: [0, 0, 0], q: [0, 0, 0, 1] }, { name: 'b', doc: blockDoc, p: [0, 0, h - 1], q: [0, 0, 0, 1] }])
  ok('1mm 파고들면 간섭 부피가 맞음', over.length === 1 && near(over[0].volume, 2400), String(over[0]?.volume))
  const fl = A.solve(parts, S, [list[0], { ...mate('e', [1, 0, 0], [1, 0, 0]), kind: 'flush' }, { ...mate('f', [0, 1, 0], [0, 1, 0]), kind: 'flush' }]); ok('메이트 + 플러시로 똑바로 쌓기', !fl.bad.length && Math.hypot(fl.pose.p1.p[0], fl.pose.p1.p[1], fl.pose.p1.p[2] - h) < 0.01)
  const bad2 = A.solve(parts, S, [...list, mate('d', [-1, 0, 0], [0, 0, -1])]); ok('모순된 메이트는 거절', bad2.bad.length > 0)
  const st = await K.asmStep(placedAt(parts, r.pose)).text(); ok('조립품 STEP에 부품 두 개', (st.match(/MANIFOLD_SOLID_BREP/g) ?? []).length >= 1 && st.includes("'p0'") && st.includes("'p1'")) }
{ const { parts, S } = setup([A.STANDARD[2].doc, A.STANDARD[0].doc]), ins = { id: 'a', kind: 'insert', move: { part: 'p1', rim: 0 }, to: { part: 'p0', rim: S.p0.rims.findIndex((r) => r.normal[2] > 0.9) } }
  const under = S.p1.rims.map((r, i) => ({ r, i })).filter((o) => o.r.normal[2] < -0.9).sort((a, b) => b.r.center[2] - a.r.center[2])[0]; ins.move.rim = under.i
  const r = A.solve(parts, S, [ins]); ok('볼트 삽입', !r.bad.length && !K.clashes(placedAt(parts, r.pose)).length)
  const side = { id: 's', kind: 'mate', move: { part: 'p1', rim: -1, face: S.p1.flats.findIndex((f) => f.normal[2] < -0.9 && Math.abs(f.point[2] - under.r.center[2]) < 0.01) }, to: { part: 'p0', rim: -1, face: flatOf(S, 'p0', [0, 0, 1]) } }
  const m = A.solve(parts, S, [side, ins]); ok('메이트 뒤 삽입', side.move.face >= 0 && !m.bad.length && Math.hypot(...m.pose.p1.p.map((v, k) => v - r.pose.p1.p[k])) < 0.05) }
console.log(bad ? `\n실패 ${bad}건` : '\n모두 통과'); process.exit(bad ? 1 : 0)
