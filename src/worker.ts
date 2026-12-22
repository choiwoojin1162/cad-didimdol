import opencascade from 'replicad-opencascadejs'
import wasmUrl from 'replicad-opencascadejs/wasm?url'
import { setOC } from 'replicad'
import * as K from './kernel.ts'
import type { Doc } from './types.ts'

const ready = (async () => { setOC(await (opencascade as any)({ locateFile: () => wasmUrl })) })()

const api = {
  ready: async () => true,
  build: async (doc: Doc) => K.build(doc),
  views: async (doc: Doc) => K.views(doc),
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
    postMessage({ id, value: await (api as any)[fn](...args) })
  } catch (err) { postMessage({ id, error: String(err) }) }
}
