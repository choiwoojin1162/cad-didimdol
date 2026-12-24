// 단계 비교 시험: 과제마다 평범한 풀이와 빠른 풀이의 중간 모형을 견주어 구간이 맞게 나뉘는지 봅니다. PART=1/4로 나눠 돌릴 수 있습니다.
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import opencascade from 'replicad-opencascadejs'
import { setOC } from 'replicad'
import * as K from '../src/kernel.ts'
import { TASKS } from '../src/tasks.ts'
import { active, normalize } from '../src/doc.ts'
import { bestOf } from '../src/coach.ts'
import { begin, sections, tidy } from '../src/journal.ts'
import { cost, levelOf } from '../src/level.ts'
setOC(await opencascade({ wasmBinary: readFileSync(createRequire(import.meta.url).resolve('replicad-opencascadejs/wasm')) }))
const [part, parts] = (process.env.PART ?? '1/1').split('/').map(Number); let bad = 0, slow = 0, split = 0, pairs = 0
const ok = (n, c, x = '') => { if (!c) { bad++; console.log('FAIL ', n, x) } }
const J = begin('x'), cmp = (a, b, A = K.stages(a), B = K.stages(b)) => sections(tidy(J, a), tidy(J, b), A, B)
for (const t of TASKS.filter((t) => levelOf(t.id)).filter((_, i) => i % parts === part - 1)) {
  const a = normalize(t.slow ?? t.answer), b = bestOf(t), t0 = performance.now(), A = K.stages(a), B = K.stages(b), ms = performance.now() - t0; slow = Math.max(slow, ms)
  const self = cmp(b, b, B, B); ok(`${t.id} 자기 자신과는 모든 구간이 같음`, self.length === B.length && self.every((s) => s.a === s.b && s.mine.length === s.best.length), `${self.length}/${B.length}`)
  const s = cmp(a, b, A, B), sum = (k) => s.reduce((n, x) => n + x[k], 0)
  ok(`${t.id} 구간을 더하면 전체`, sum('a') === cost(a) && sum('b') === cost(b) && s.flatMap((x) => x.mine).length === tidy(J, a).length && s.flatMap((x) => x.best).length === tidy(J, b).length)
  // 학생이 작업을 억제해 두고 통과해도 구간이 꼬이지 않아야 합니다
  if (a.length < 14) for (let i = 1; i <= a.length; i++) { const x = active(normalize([...a.slice(0, i), { ...a[i - 1], id: 'zz', name: '억제', off: true }, ...a.slice(i)])), z = [...A.slice(0, i), { ...(A[i - 1] ?? A[0]), id: 'zz' }, ...A.slice(i)]; for (const P of [A, z]) { const r = cmp(x, b, P, B); if (r.flatMap((q) => q.mine).length !== tidy(J, a).length || r.reduce((n, q) => n + q.a, 0) !== cost(a)) { ok(`${t.id} 억제한 작업 ${i}`, false); break } } }
  if (cost(a) !== cost(b)) { pairs++; if (s.length > 1) split++; console.log(`  ${t.id} (${Math.round(ms)}ms): ` + s.map((x) => `${x.mine.length}단계 ${x.a} / ${x.best.length}단계 ${x.b}`).join(' | ')) }
}
console.log(`가장 느린 비교 ${Math.round(slow)}ms, 풀이가 다른 과제 ${pairs}개 가운데 중간에 같은 모양이 있는 것 ${split}개`); console.log(bad ? `실패 ${bad}` : '모두 통과'); process.exit(bad ? 1 : 0)
