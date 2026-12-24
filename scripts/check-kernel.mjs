import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import opencascade from 'replicad-opencascadejs'
import { setOC } from 'replicad'
import * as K from '../src/kernel.ts'
import { TASKS as ALL } from '../src/tasks.ts'
import { FRAMES, to3 } from '../src/frames.ts'
import { flat3, span as reach } from '../src/project.ts'
import { thumb } from './make-thumbs.mjs'
const wasm = createRequire(import.meta.url).resolve('replicad-opencascadejs/wasm')
setOC(await opencascade({ wasmBinary: readFileSync(wasm) }))
const thumbs = JSON.parse(readFileSync(new URL('../src/thumbs.json', import.meta.url)))
// 오래 걸리므로 과제를 나눠 돌릴 수 있습니다: PART=1/4 node scripts/check-kernel.mjs
const [part, parts] = (process.env.PART ?? '1/1').split('/').map(Number), TASKS = ALL, MINE = ALL.filter((_, i) => i % parts === part - 1)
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
  rib: 1300 * 50 + 800 * 10 - 2 * pi * 25 * 10,
  // 접선 링크: 두 부채꼴 + 접선 아래 사다리꼴 둘 − 구멍
  link: (() => { const b = Math.asin(8 / 60); return (200 * (pi + 2 * b) + 72 * (pi - 2 * b) + 32 * Math.sqrt(60 ** 2 - 64) - pi * 89) * 10 })(),
  edit: (120 * 50 - pi * 64 - 4 * pi * 16) * 15, pipe: pi * 36 * (80 + 10 * pi),
  // 벽 넓이는 접점까지의 사다리꼴에서 통이 차지한 부분을 뺀 값
  stand: (() => { const P = [35, 12], C = [0, 55], d = Math.hypot(35, 43), t = Math.sqrt(d * d - 484), A = Math.acos(22 / d), al = Math.atan2(-43, 35), th = al + A, wall = 2 * (35 * 43 / 2) - 0; void P; void C
    // 통 중심과 두 아래 모서리의 삼각형 + 접선 삼각형 둘 − 부채꼴
    const sector = 484 * ((th - -pi / 2) * 2) / 2; return 100 * 60 * 12 - 4 * pi * 25 * 12 + (wall + 2 * (22 * t / 2) - sector) * 12 + pi * (484 - 169) * 50 })(),
  lever: (() => { const b = Math.asin(8 / 80), link = 200 * (pi + 2 * b) + 72 * (pi - 2 * b) + 32 * Math.sqrt(6400 - 64), key = 6 * 14 - (2 * (121 / 2) * Math.asin(3 / 11) + 3 * Math.sqrt(112)); return link * 10 + pi * 400 * 20 + pi * 144 * 10 - pi * 121 * 30 - pi * 36 * 20 - key * 30 })(),
  coupling: pi * (45 ** 2 * 12 + 22 ** 2 * 28 - 121 * 36 - 625 * 4) - 6 * pi * 4.5 ** 2 * 12 }
for (const t of MINE) {
  const { shape, errors } = mk(t.answer); const m = K.metrics(shape)
  // 손계산이 없는 과제는 check-levels가 다른 순서로 만든 모형과 맞대어 확인합니다
  ok(`${t.id} 부피${t.id in want ? ' = 손계산' : ''}`, !errors.length && (t.id in want ? near(m.volume, want[t.id]) : !!t.slow) && m.solids === 1, m.volume.toFixed(1))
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
{ let slow = 0; for (const t of MINE) {
  const t0 = performance.now(), v = K.views(structuredClone(t.answer)); slow = Math.max(slow, performance.now() - t0)
  ok(`${t.id} 도면`, ['front', 'top', 'right', 'iso'].every((k) => v[k].visible.length && v[k].box[2] > 0), `가려진 선 ${v.front.hidden.length}, 원 ${v.rounds.length}, 단면 ${v.cut ? v.cut.at : '없음'}`)
  if (JSON.stringify(thumb(v.iso)) !== JSON.stringify(thumbs[t.id])) ok(`${t.id} 과제 모음 그림이 낡음: npm run thumbs`, false)
  // 치수를 놓는 자리와 커널이 그린 그림이 같은 좌표를 쓰는지: 몸체의 점을 직접 투영한 범위와 비교
  const m = K.meshOf(mk(t.answer).shape), span = (n) => { let b = [Infinity, Infinity, -Infinity, -Infinity]; for (let i = 0; i < m.edges.length; i += 3) { const [x, y] = flat3(n, m.edges.slice(i, i + 3)); b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)] } return b }
  for (const n of ['front', 'top', 'right', 'iso']) { const a = span(n), q = v[n].box; if (!(q[0] <= a[0] + 0.1 && q[1] <= a[1] + 0.1 && q[0] + q[2] >= a[2] - 0.1 && q[1] + q[3] >= a[3] - 0.1 && (n === 'iso' || Math.abs(q[2] - (a[2] - a[0])) < 0.1 || t.id === 'pipe'))) ok(`${t.id} ${n} 투영 좌표`, false, JSON.stringify([a, q])) }
  // 적어 둔 치수의 양 끝은 부품의 모서리, 원의 중심, 겉면 가운데 하나에 있어야 합니다
  const on = (p) => { const s = v.size.map((d, i) => [v.min[i], v.min[i] + d]); if (p.every((c, i) => c >= s[i][0] - 1e-3 && c <= s[i][1] + 1e-3) === false) return false
    if (v.rounds.some((q) => { const d = p.map((c, i) => c - q.c[i]), h = d.reduce((k, c, i) => k + c * q.n[i], 0), r = Math.hypot(...d.map((c, i) => c - h * q.n[i])); return r < 0.01 || Math.abs(r - q.r) < 0.01 })) return true
    for (let i = 0; i < m.edges.length; i += 6) { const a = m.edges.slice(i, i + 3), b = m.edges.slice(i + 3, i + 6), w = b.map((c, k) => c - a[k]), l = w.reduce((k, c) => k + c * c, 0) || 1, u = Math.max(0, Math.min(1, p.reduce((k, c, j) => k + (c - a[j]) * w[j], 0) / l)); if (Math.hypot(...p.map((c, j) => c - a[j] - w[j] * u)) < 0.05) return true } return false }
  for (const d of t.draw ?? []) for (const p of [d.a, d.b].filter(Boolean)) if (!on(p)) ok(`${t.id} 도면 치수의 자리`, false, JSON.stringify([d.v, p]))
  // 종이에 적히는 숫자: 0이거나 비스듬히 잰 80.62 같은 값이면 자리를 잘못 고른 것입니다
  for (const d of t.draw ?? []) if (d.b) { const l = Math.hypot(...reach(d)); if (l < 1 || Math.abs(l - Math.round(l)) > 1e-6) ok(`${t.id} 도면 치수의 값`, false, `${d.v} ${l}`) }
} ok('도면 만드는 시간', slow < 12000 /* 졸업 과제는 혼자 돌릴 때 3초쯤, 여럿을 함께 돌리면 더 걸립니다 */, `가장 느린 것 ${Math.round(slow)}ms`) }
{ // 손으로 그리면 좌표에 0.000002 같은 찌꺼기가 남습니다. 그래도 맞는 답은 합격이어야 합니다.
  // 스케치마다 통째로 조금씩 다르게 밉니다. 회전축에 붙은 스케치는 축을 넘게 되므로 뺍니다.
  const jig = (id, e) => { const d = structuredClone(TASKS.find((t) => t.id === id).answer), spun = new Set(d.filter((f) => f.type === 'revolve').map((f) => f.sketchId)); let n = 0
    for (const f of d) if (f.type === 'sketch' && !spun.has(f.id)) { const u = e * ((n++ % 3) - 1), move = (o) => { for (const [x, y] of [['x', 'y'], ['cx', 'cy']]) if (typeof o[x] === 'number') { o[x] += u; o[y] -= u }; for (const q of o.pts ?? []) if (Array.isArray(q)) { q[0] += u; q[1] -= u; if (q.length > 3) { q[2] += u; q[3] -= u } } else move(q) }; if (f.geo) move(f.geo); else f.entities.forEach(move) }
    return mk(d) }
  let slow = 0; const lost = []
  for (const t of MINE) for (const e of [2.1e-6, 3e-5]) { const { shape, errors } = jig(t.id, e); if (!shape || errors.length) { lost.push(`${t.id} ${e} 못 만듦 ${JSON.stringify(errors)}`); continue } const t0 = performance.now(), g = K.grade(shape, mk(t.answer).shape); slow = Math.max(slow, performance.now() - t0); if (!g.checks[0].ok) continue /* 벽이 통에서 살짝 떨어지면 몸체가 둘: 다른 답이 맞습니다 */; if (!g.pass) lost.push(`${t.id} ${e} ${g.checks.at(-1).got}`) }
  ok('좌표에 아주 작은 오차가 있어도 합격', !lost.length, lost.join(' | ') || `가장 느린 채점 ${Math.round(slow)}ms`) }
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
// ---------- 앞 작업을 바꾸면 뒤 작업이 따라오는지 ----------
const { linkOf, resolve, calc, active, family, normalize } = await import('../src/doc.ts')
const { upgrade } = await import('../src/sketch/geo.ts'), { regions } = await import('../src/sketch/regions.ts')
const vol = (d) => { const r = mk(d); return r.errors.length ? NaN : K.metrics(r.shape).volume }, face = (plane, offset, dir = 1) => ({ plane, offset, dir })
{ const base = [S([{ ...R, w: 40, h: 20 }]), { ...E, distance: 10 }], top = linkOf(normalize(base), face('XY', 10)), side = linkOf(normalize(base), face('YZ', 40)), bottom = linkOf(normalize(base), face('XY', 0, -1))
  ok('고른 면이 어느 돌출의 면인지 앎', top.link?.side === 'end' && bottom.link?.side === 'start' && !!side.link?.curve)
  const doc = [...base, { id: 's2', type: 'sketch', name: '', ...top, entities: [{ id: 'c', kind: 'circle', cx: 10, cy: 10, d: 8 }] }, { ...E, id: 'e2', sketchId: 's2', distance: 6 }, H({ ...top, u: 30, v: 10 }), { id: 's3', type: 'sketch', name: '', ...side, entities: [{ id: 'c', kind: 'circle', cx: 10, cy: 5, d: 4 }] }, { ...E, id: 'e3', sketchId: 's3', distance: 5 }]
  const want = (h, w = 40) => w * 20 * h + pi * 16 * 6 - pi * 4 * h + pi * 4 * 5
  ok('따라가기 전 부피', near(vol(doc), want(10)))
  const thick = structuredClone(doc); thick[1].distance = 25; ok('바닥 두께를 바꾸면 윗면 원기둥과 구멍이 따라감', near(vol(thick), want(25)) && near(K.metrics(mk(thick).shape).size[2], 31))
  const wide = structuredClone(doc); wide[0].entities[0].w = 55; ok('가로를 바꾸면 옆면 원기둥이 따라감', near(vol(wide), want(10, 55)) && near(K.metrics(mk(wide).shape).size[0], 60))
  const box = [...base, { id: 'q', type: 'shell', t: 1, open: [top] }]; box[1] = { ...box[1], distance: 30 }; ok('쉘로 연 면도 따라감', near(vol(box), 40 * 20 * 30 - 38 * 18 * 29))
  const to = [...base, { id: 'pl', type: 'plane', name: '', plane: 'XY', from: top, d: 15, offset: 25 }, { id: 's4', type: 'sketch', name: '', ...face('XY', 25), link: { f: 'pl', side: 'end' }, entities: [R] }, { ...E, id: 'e4', sketchId: 's4', to: top }]
  ok('작업평면에서 면까지 돌출', near(vol(to), 8000 + 100 * 15)); to[1] = { ...to[1], distance: 20 }; ok('작업평면도 바닥 두께를 따라감', near(vol(to), 16000 + 100 * 15) && near(K.metrics(mk(to).shape).size[2], 35)) }
// 돌출 범위와 기울기
ok('양쪽 거리가 다른 돌출', near(vol([S([R]), { ...E, distance: 5, back: 7 }]), 1200) && near(K.metrics(mk([S([R]), { ...E, distance: 5, back: 7 }]).shape).min[2], -7))
{ const k = 10 * Math.tan(5 * pi / 180), frus = (a, b, h) => h * (a * a + a * b + b * b) / 3
  for (const [n, o, sign] of [['위로', {}, 1], ['아래로', { flip: true }, 1], ['좁아지게', { taper: -5 }, -1]]) { const v = vol([S([R]), { ...E, distance: 10, taper: 5, ...o }]); ok(`테이퍼 5도 ${n}`, near(v, frus(10, 10 + 2 * k * sign, 10)), String(v)) }
  const c = vol([S([{ id: 'c', kind: 'circle', cx: 0, cy: 0, d: 20 }], 'XZ'), { ...E, distance: 10, taper: -5 }]); ok('원뿔대 테이퍼', near(c, pi * 10 * (100 + 10 * (10 - k) + (10 - k) ** 2) / 3), String(c)) }
ok('교차', near(vol([S([R]), E, { ...S([{ ...R, x: 5 }]), id: 's2' }, { ...E, id: 'e2', sketchId: 's2', op: 'int' }]), 250))
// 구멍 종류 (모든 방향에서)
{ const cone = (R0, r, h) => pi * h * (R0 * R0 + R0 * r + r * r) / 3, HH = (o) => H({ kind: 'simple', ...o })
  ok('접시 머리 구멍', near(vol([S([R]), E, HH({ kind: 'csink', bd: 8 })]), 500 - pi * 4 * 5 - (cone(4, 2, 2) - pi * 4 * 2)))
  ok('드릴 끝이 뾰족한 막힌 구멍', near(vol([S([R]), E, HH({ through: false, depth: 3, tip: true })]), 500 - pi * 4 * 3 - pi * 4 * (2 / Math.tan(59 * pi / 180)) / 3))
  ok('탭 구멍', near(vol([S([R]), E, HH({ kind: 'tap', size: 'M5', d: 4.2 })]), 500 - pi * 2.1 ** 2 * 5))
  for (const [pl, off, dir, u, v] of [['XY', 0, -1, 5, 5], ['XY', 10, 1, 5, 5], ['XZ', 0, 1, 5, 5], ['XZ', -10, -1, 5, 5], ['YZ', 0, -1, 5, 5], ['YZ', 10, 1, 5, 5]]) { const x = vol([S([R]), { ...E, distance: 10 }, HH({ plane: pl, offset: off, dir, u, v, kind: 'cbore', through: false, depth: 6, bd: 6, bdepth: 2 })]); ok(`${pl}${dir > 0 ? '+' : '-'} 면 자리파기`, near(x, 1000 - pi * 4 * 6 - pi * 5 * 2), String(x)) } }
// 로프트, 스윕, 아무 선이나 축으로 회전
ok('로프트: 사각뿔대', near(vol([S([R]), { ...S([{ ...R, x: 2, y: 2, w: 6, h: 6 }], 'XY', 9), id: 's2' }, { id: 'l', type: 'loft', sketchId: 's', toId: 's2', op: 'add' }]), 9 * (100 + 60 + 36) / 3))
code('같은 평면 로프트', [S([R]), { ...S([R]), id: 's2' }, { id: 'l', type: 'loft', sketchId: 's', toId: 's2', op: 'add' }], 'LOFT_BAD')
{ const path = { id: 's2', type: 'sketch', name: '', plane: 'XZ', offset: 0, dir: 1, geo: { pts: [['a', 0, 0], ['b', 0, 20], ['m', 15, 20], ['c', 15, 35], ['d', 30, 35]].map(([id, x, y]) => ({ id, x, y })), cur: [{ id: '1', kind: 'line', a: 'a', b: 'b' }, { id: '2', kind: 'arc', c: 'm', a: 'c', b: 'b' }, { id: '3', kind: 'line', a: 'c', b: 'd' }], con: [] } }
  const v = vol([S([{ id: 'c', kind: 'circle', cx: 0, cy: 0, d: 6 }]), path, { id: 'w', type: 'sweep', sketchId: 's', pathId: 's2', op: 'add' }]); ok('스윕: 굽은 봉', near(v, pi * 9 * (20 + 15 * pi / 2 + 15)), String(v))
  code('끊긴 경로', [S([{ id: 'c', kind: 'circle', cx: 0, cy: 0, d: 6 }]), { ...path, geo: { ...path.geo, cur: path.geo.cur.filter((c) => c.id !== '2') } }, { id: 'w', type: 'sweep', sketchId: 's', pathId: 's2', op: 'add' }], 'PATH_BAD') }
{ const g = upgrade([{ ...R, x: 10 }]); g.pts.push({ id: 'z1', x: 5, y: 0 }, { id: 'z2', x: 5, y: 9 }); g.cur.push({ id: 'ax', kind: 'line', a: 'z1', b: 'z2', aux: true }); ok('보조선을 축으로 회전', near(vol([{ ...S([]), plane: 'XZ', entities: undefined, geo: g }, { id: 'e', type: 'revolve', sketchId: 's', op: 'add', axis: 'ax', angle: 360 }]), pi * (225 - 25) * 10)) }
// 겹친 스케치에서 영역 고르기
{ const two = [{ ...R, w: 20 }, { ...R, id: 'r2', x: 10, w: 20 }], ks = regions(upgrade(two)).regions; ok('영역 하나만 돌출', ks.length === 3 && near(vol([S(two), { ...E, pick: [ks[0].key] }]), 500) && near(vol([S(two), E]), 1500)); code('사라진 영역', [S(two), { ...E, pick: ['없음'] }], 'PICK_LOST') }
// 억제, 부품 끝, 식
{ const doc = [S([{ ...R, w: 40, fix: { w: true, h: true, x: true, y: true } }]), E, H(), { id: 'p', type: 'pattern', targetId: 'h', kind: 'rect', nx: 3, dx: 10, ny: 1, dy: 0 }]
  ok('억제하면 딸린 패턴도 빠짐', near(vol(doc.map((f) => (f.id === 'h' ? { ...f, off: true } : f))), 2000)); ok('부품 끝 위쪽만 계산', near(vol([...doc.slice(0, 3), { id: 'end', type: 'end', name: '' }, doc[3]]), 2000 - pi * 4 * 5)); ok('딸린 작업 찾기', [...family(normalize(doc), 'h')].join() === 'h,p')
  const N = normalize(doc), con = N[0].geo.con.find((c) => c.v === 40), P = (v) => [{ id: 'v', type: 'param', name: '폭', expr: String(v), v }, { ...N[0], geo: { ...N[0].geo, con: N[0].geo.con.map((c) => (c === con ? { ...c, expr: '폭*2 + 10' } : c.v === 10 ? { ...c, expr: `${con.name}/4` } : c)) } }, N[1]]
  const r = resolve(P(20)); ok('매개변수와 식', near(vol(P(20)), 50 * 12.5 * 5) && !r.bad.length, String(vol(P(20)))); ok('식 계산기', calc('2*(3+4)^2/7 - -1', {}) === 15 && calc('가로 / 2 mm', { 가로: 9 }) === 4.5 && calc('sqrt(16)+max(1, 2)', {}) === 6 && calc('constructor', {}) === null && calc('1 +', {}) === null && calc('alert(1)', {}) === null) }
// 두 번째 계산은 앞부분을 다시 쓰되, 답은 처음부터 계산한 것과 같아야 합니다
{ const d = structuredClone(TASKS.find((t) => t.id === 'rib').answer), a = vol(d); vol(TASKS[0].answer); vol(d); const t0 = performance.now(); d.at(-2).through = true; d[1].distance = 50; const b2 = vol(d), t1 = performance.now(); d[1].distance = 60; const c1 = vol(d); vol(TASKS[0].answer); ok('이어서 계산해도 결과가 같음', near(a, b2, 1e-9) && near(c1, vol(d), 1e-9) && c1 !== a, `${(t1 - t0).toFixed(0)}ms`) }
// 측정값과 단면
{ const m = K.meshOf(mk(TASKS.find((t) => t.id === 'plate').answer).shape), c = m.edgeGroups.find((g) => g.kind === 'CIRCLE'), f = m.faceGroups.find((g) => g.kind === 'CYLINDRE')
  ok('모서리·면 측정값', near(c.r, 8) && near(c.len, 16 * pi) && c.c.slice(0, 2).every((v) => Math.abs(v) < 1e-3) && near(f.r, 8) && near(f.area, 160 * pi) && m.edgeGroups.some((g) => near(g.len, 80)), JSON.stringify([c.r, c.c, f.r]))
  const cut = K.section(TASKS.find((t) => t.id === 'plate').answer, 'XZ', 0, false); ok('단면 보기: 잘린 면이 채워짐', cut.faceGroups.some((g) => g.kind === 'PLANE' && Math.abs(g.n[1]) > 0.99 && near(g.area, (80 - 16) / 2 * 10)), cut.faceGroups.map((g) => g.area.toFixed(0)).join())
  ok('무게중심', K.metrics(mk([S([R]), E]).shape).com.every((v, i) => near(v, [5, 5, 2.5][i]))) }
void active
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
