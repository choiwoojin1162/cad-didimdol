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
  flange: 80 * 60 * 12 + pi * 400 * 20 - pi * 100 * 32 - 4 * pi * 16 * 12 }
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
console.log(bad ? `\n실패 ${bad}건` : '\n모두 통과'); process.exit(bad ? 1 : 0)
