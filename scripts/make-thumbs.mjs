// 과제 모음 화면의 그림을 정답에서 만들어 src/thumbs.json에 적습니다. 과제를 고치면 다시 돌리세요: npm run thumbs
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import opencascade from 'replicad-opencascadejs'
import { setOC } from 'replicad'
import * as K from '../src/kernel.ts'
import { TASKS } from '../src/tasks.ts'
const n = (x) => Math.round(Number(x) * 100) / 100
export const thumb = (v) => ({ box: v.box.map(n), d: v.visible.map((p) => p.replace(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi, n)).join('') })
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  setOC(await opencascade({ wasmBinary: readFileSync(createRequire(import.meta.url).resolve('replicad-opencascadejs/wasm')) }))
  const all = Object.fromEntries(TASKS.map((t) => [t.id, thumb(K.views(structuredClone(t.answer)).iso)]))
  writeFileSync(new URL('../src/thumbs.json', import.meta.url), JSON.stringify(all) + '\n'); console.log(Object.keys(all).length, '개')
}
