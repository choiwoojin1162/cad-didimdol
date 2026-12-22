import type { Api } from './worker.ts'
const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
const waiting = new Map<number, { res: (v: any) => void; rej: (e: Error) => void }>()
let n = 0
w.onmessage = (e) => {
  const p = waiting.get(e.data.id)
  waiting.delete(e.data.id)
  if (e.data.error) p?.rej(new Error(e.data.error)); else p?.res(e.data.value)
}
w.onerror = (e) => { waiting.forEach((p) => p.rej(new Error(e.message || 'worker'))); waiting.clear() }
export const cad = new Proxy({} as Api, {
  get: (_, fn: string) => (...args: unknown[]) =>
    new Promise((res, rej) => { waiting.set(++n, { res, rej }); w.postMessage({ id: n, fn, args }) }),
})
