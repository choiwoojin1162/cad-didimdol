// 레벨 과제 검사. 모두: node scripts/check-levels.mjs / 한 파일만: node scripts/check-levels.mjs src/tasks-a.ts
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import opencascade from 'replicad-opencascadejs'
import { setOC } from 'replicad'
import * as K from '../src/kernel.ts'
import { TASKS } from '../src/tasks.ts'
import { LEVELS, cost, isFast, place, rows, candidates } from '../src/level.ts'
import { begin, diff, lines, passes, speed, tally, tidy, total, write } from '../src/journal.ts'
import { late, settle } from '../src/coach.ts'
setOC(await opencascade({ wasmBinary: readFileSync(createRequire(import.meta.url).resolve('replicad-opencascadejs/wasm')) }))
let bad = 0
const ok = (n, c, x = '') => { if (!c) bad++; console.log(c ? '  ok ' : 'FAIL ', n, x) }
const file = process.argv[2], own = file ? Object.values(await import(pathToFileURL(file).href)).flat() : TASKS
const mk = (d) => K.buildShape(structuredClone(d))
for (const t of TASKS) for (const k of ['answer', 'fast', 'slow']) { const i = (t[k] ?? []).map((f) => f.id); if (new Set(i).size !== i.length) ok(`${t.id} ${k}에 같은 id가 두 번`, false) }
for (const t of own) {
  const l = LEVELS.find((q) => q.ids.includes(t.id)); if (!l) { if (t.id !== 'edit') ok(`${t.id} 레벨표에 있음`, false); continue }
  const a = mk(t.answer), m = a.shape && K.metrics(a.shape), n = `L${l.lv} ${t.id}`
  if (!m) { ok(`${n} 정답이 만들어짐`, false, JSON.stringify(a.errors)); continue }
  ok(`${n} 정답 한 덩어리`, !a.errors.length && m.solids === 1, `크기 ${m.size.map((v) => v.toFixed(1)).join('×')} 부피 ${m.volume.toFixed(0)}`)
  const best = cost(t.fast ?? t.answer), g = (d) => { const s = mk(d); return !s.errors.length && s.shape && K.grade(s.shape, a.shape).pass }
  if (t.fast) ok(`${n} 빠른 방법이 채점 통과`, g(t.fast))
  if (t.slow) ok(`${n} 느린 방법이 채점 통과하고 느림으로 판정`, g(t.slow) && !isFast(cost(t.slow), best), `빠름 ${best} · 느림 ${cost(t.slow)}`)
  else if (file) ok(`${n} 느린 방법이 있음`, false)
  ok(`${n} 손 작업`, best > 0, `${best} (작업 ${rows(t.fast ?? t.answer).length}개)`)
  // 작업 하나를 빠뜨리면 떨어져야 합니다
  const src = t.fast ?? t.answer, miss = src.filter((f) => { if (['sketch', 'plane', 'param'].includes(f.type)) return false; const r = mk(src.filter((q) => q.id !== f.id && q.targetId !== f.id)); return r.shape && !r.errors.length && K.grade(r.shape, a.shape).pass })
  ok(`${n} 하나라도 빠지면 불합격`, !miss.length, miss.map((f) => f.id).join())
}
if (!file) {
  ok('레벨마다 3개, 모두 있음', LEVELS.every((l, i) => l.lv === i + 1 && l.ids.length === 3 && l.ids.every((i) => TASKS.some((t) => t.id === i))), LEVELS.flatMap((l) => l.ids).filter((i) => !TASKS.some((t) => t.id === i)).join())
  const p = (s) => JSON.stringify(place(s.split(' ').filter(Boolean).map((q) => ({ lv: +q.slice(1), how: { f: 'fast', s: 'slow', x: 'fail' }[q[0]] }))))
  for (const [s, w] of [['', '{"test":3}'], ['x3', '{"test":2}'], ['x3 f2', '{"start":3}'], ['f3', '{"test":6}'], ['f3 x6', '{"test":5}'], ['f3 x6 f5', '{"start":6}'], ['f3 x6 x5', '{"test":4}'], ['f3 x6 x5 f4', '{"start":5}'], ['f3 x6 x5 x4', '{"start":4}'], ['x3 x2 x1', '{"start":1}'], ['s3', '{"start":3}'], ['f3 s6', '{"start":6}'], ['f3 f6 f9 f12', '{"start":13}']]) ok(`레벨 테스트 [${s}]`, p(s) === w, p(s))
  { // 레벨은 85점부터 오릅니다
    const m = (o, f, c) => ({ order: o, fix: f, care: c }), run = (o = {}) => ({ task: 'ring', kind: 'learn', asked: 1, chat: [], fails: 0, guide: false, on: true, passed: true, wait: 'T', ...o }), st = (o = {}, r = {}) => ({ seen: true, lv: 5, test: [], tried: ['ring'], tip: '', goal: '', notes: [], run: run(r), ...o }), k = (s) => [s.lv, s.tried.length, s.run.wait, !!s.graduated].join()
    ok('85점부터 통과, 84점은 아님', passes(60, m(10, 10, 5)) && !passes(60, m(10, 10, 4)) && passes(45, m(15, 15, 10)) && !passes(44, m(15, 15, 10)))
    ok('AI 점수가 없으면 빠르기 51점부터', passes(51) && !passes(50))
    ok('레벨 정하기: 오름, 그대로, 졸업', [k(settle(st(), 'T', 5, true)), k(settle(st(), 'T', 5, false)), k(settle(st({ lv: 15 }), 'T', 15, true))].join('|') === '6,0,,false|5,1,,false|15,1,,true')
    ok('쉬운 과제를 다시 해도 레벨은 내려가거나 두 번 오르지 않음', [k(settle(st({ lv: 6 }), 'T', 5, true)), k(settle(st({ lv: 6 }), 'T', 5, false))].join('|') === '6,1,,false|6,1,,false')
    const a = settle(st(), 'T', 5, true), b = st({}, { wait: '다른 과제' }); ok('한 번만 정하고, 다른 과제에는 손대지 않음', settle(a, 'T', 5, true) === a && settle(b, 'T', 5, true) === b)
    const t = (speed, marks) => [{ t: 'T', task: 'ring', speed, marks }], old = { wait: undefined }
    ok('예전 규칙으로 멈춘 98점은 다시 열 때 올라감', k(late(st({}, old), t(60, m(15, 13, 10)))) === '6,0,,false' && k(late(st({}, old), t(40, m(15, 15, 10)))) === '5,1,,false')
    ok('점수를 못 받고 닫았으면 빠르기로 정함', k(late(st(), t(60))) === '6,0,,false' && k(late(st(), t(40))) === '5,1,,false')
    const c = [late(st({}, { kind: 'test' }), t(60)), late(st({ lv: 6 }, old), t(60)), late(st({}, { passed: false }), t(60)), late(st(), [])]; ok('레벨 테스트, 이미 오른 과제, 만드는 중에는 그대로', c.map((x) => x.lv).join() === '5,6,5,5')
  }
  { // 과정 기록
    const sk = (id, d) => ({ id, type: 'sketch', name: id, plane: 'XY', offset: 0, dir: 1, geo: { pts: [{ id: 'c', x: 0, y: 0 }], cur: [{ id: 'k', kind: 'circle', c: 'c', r: d / 2 }], con: [] } }), ex = (h) => ({ id: 'e', type: 'extrude', name: '돌출1', sketchId: 's', op: 'add', distance: h, through: false, flip: false })
    const a = [sk('s', 10)], b = [...a, ex(10)], c = [a[0], ex(20)], k = (x, y, u) => diff(x, y, u).map((i) => i.k).join()
    ok('기록: 만듦, 고침, 지움, 되돌림, 그대로', [k(a, b), k(b, c), k(b, a), k(b, a, true), k(b, [...b])].join('|') === '만듦|고침|지움|되돌림|')
    let j = begin('block', 0); j = write(j, diff([], a), 5000); j = write(j, diff(a, b), 10000); j = write(j, diff(b, c), 12000); j = write(j, diff(c, [a[0], ex(30)]), 14000); ok('기록: 만들고 바로 고친 것은 한 줄로', j.items.length === 2 && j.items[1].text.includes('30 mm'), JSON.stringify(j.items))
    j = write(j, [{ k: '채점', text: '떨어짐' }], 14000 + 3600e3); ok('기록: 오래 쉰 시간은 2분으로', j.items.at(-1).s === 134 && tally(j).채점_실패 === 1)
    { const cut = { ...ex(5), id: 'c', name: '잘라내기1', op: 'cut' }, s2 = { ...sk('s', 6), id: 's2', name: '스케치2' }, last = [...b, s2, { ...cut, sketchId: 's2' }]
      let q = begin('block', 0); q = write(q, diff([], a), 1000); q = write(q, diff(a, b), 5000); q = write(q, diff(b, [...b, cut]), 9000); q = write(q, diff([...b, cut], b, true), 12000); q = write(q, [{ k: '오류', text: '안 됨' }], 13000); q = write(q, diff(b, [...b, s2]), 15000); q = write(q, diff([...b, s2], last.map((f) => (f.id === 'c' ? { ...f, id: 'd' } : f))), 20000)
      const fin = last.map((f) => (f.id === 'c' ? { ...f, id: 'd' } : f)), t = tidy(q, fin); ok('정리: 되돌린 것과 오류를 빼고 쓰인 작업만', q.items.length === 7 && t.map((x) => x.id).join() === fin.map((f) => f.id).join(), t.map((x) => x.id).join()) }
    let big = begin('block', 0); for (let i = 0; i < 300; i++) big = write(big, [{ k: i === 150 ? '오류' : '만듦', text: `일 ${i}` }], i * 1000); const l = lines(big); ok('기록이 길어도 오류 줄은 남기고 줄임', l.length === 90 && l.some((q) => q.no === 150 && q.text.includes('오류')) && l[0].no === 0 && l.at(-1).no === 299)
    ok('점수: 거의 같으면 만점, 느리면 비율로, 과정까지 더하면 100', speed(19, 17, 3) === 60 && speed(40, 17, 3) === 30 && total(60, { order: 15, fix: 15, care: 10 }) === 100 && total(60) === null)
  }
  ok('비슷한 과제 고르기', candidates(1, ['block'], 'block').join() === 'bracket,steps' && candidates(1, ['block', 'bracket', 'steps'], 'steps').join() === 'block,bracket')
}
console.log(bad ? `${bad}개 실패` : '모두 통과'); process.exit(bad ? 1 : 0)
