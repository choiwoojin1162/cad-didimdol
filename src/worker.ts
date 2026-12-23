import opencascade from 'replicad-opencascadejs'
import wasmUrl from 'replicad-opencascadejs/wasm?url'
import { getOC, setOC } from 'replicad'
import * as K from './kernel.ts'
import type { Doc, PlaneName } from './types.ts'

const ready = (async () => { setOC(await (opencascade as any)({ locateFile: () => wasmUrl })); postMessage({ warm: true }) })()

const api = {
  ready: async () => true,
  build: async (doc: Doc) => K.build(doc),
  section: async (doc: Doc, plane: PlaneName, at: number, flip: boolean) => K.section(doc, plane, at, flip),
  clashes: async (l: K.Placed[]) => K.clashes(l),
  asmStep: async (l: K.Placed[]) => K.asmStep(l),
  /** 시험용: 엔진이 멈춘 상황을 흉내 냅니다 */
  hang: async () => { for (;;); },
  views: async (doc: Doc, at?: number) => K.views(doc, at),
  step: async (doc: Doc) => K.toStep(doc),
  grade: async (doc: Doc, answer: Doc) => {
    const g = K.buildShape(doc).shape
    return g && K.grade(g, K.buildShape(answer).shape!)
  },
  gradeStep: async (file: Blob, answer: Doc) => {
    const s = await K.fromStep(file)
    return { grade: K.grade(s, K.buildShape(answer).shape!), mesh: K.meshOf(s) }
  },
}
export type Api = typeof api
self.onmessage = async (e: MessageEvent) => {
  const { id, fn, args } = e.data
  try {
    await ready
    const value = await (api as any)[fn](...args)
    postMessage({ id, value, heap: (getOC() as any).HEAPU8?.length ?? 0 })
  } catch (err) { postMessage({ id, error: String(err) }) }
}
