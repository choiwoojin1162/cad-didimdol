import type { Api } from './worker.ts'
// 계산 엔진(웹 워커). 한 작업이 너무 오래 걸리거나 엔진이 죽으면 새로 켜서 화면이 영영 멈추지 않게 합니다.
type Job = { res: (v: any) => void; rej: (e: Error) => void; fn: string }
const LIMIT = 15000, FULL = 700 * 1024 * 1024
let w: Worker, n = 0, timer = 0, warm = false
const waiting = new Map<number, Job>()

function restart(why: string) {
  clearTimeout(timer)
  w?.terminate()
  const lost = [...waiting.values()]
  waiting.clear()
  start()
  lost.forEach((p) => p.rej(new Error(why)))
}
/** 맨 앞 작업의 시간을 잽니다. 첫 실행은 엔진을 내려받아야 하므로 넉넉히 기다립니다. */
function watch() {
  clearTimeout(timer)
  if (waiting.size) timer = window.setTimeout(() => restart('timeout'), warm ? LIMIT : 120000)
}
function start() {
  warm = false
  const from = w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (e) => {
    if (!warm) { warm = true; watch() }
    if (e.data.warm) return // 엔진 준비 끝: 이제부터 15초를 잽니다
    const p = waiting.get(e.data.id)
    waiting.delete(e.data.id)
    watch()
    // 형상 엔진은 쓴 메모리를 스스로 돌려주지 않습니다. 많이 쌓이면 쉬는 틈에 새로 켭니다.
    if (e.data.heap > FULL && !waiting.size) setTimeout(() => { if (!waiting.size && w === from) restart('refresh') }, 1500)
    if (e.data.error) {
      p?.rej(new Error(e.data.error))
      // 엔진 내부가 깨진 오류는 다음 계산도 모두 실패하므로 새로 켭니다
      if (/RuntimeError|memory access|out of memory|unreachable|Aborted/i.test(e.data.error)) restart('crash')
    } else p?.res(e.data.value)
  }
  w.onerror = (e) => restart(e.message || 'worker')
}
start()
export const cad = new Proxy({} as Api, {
  get: (_, fn: string) => (...args: unknown[]) =>
    new Promise((res, rej) => { waiting.set(++n, { res, rej, fn }); if (waiting.size === 1) watch(); w.postMessage({ id: n, fn, args }) }),
})
;(window as any).__cad = cad // 자동 시험용
