import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { BuildResult, Doc, EdgeFeature, Entity, ExtrudeFeature, Feature, GradeResult, MeshData, MirrorFeature, PatternFeature, PlaneName, RevolveFeature, SketchFeature, Views } from './types.ts'
import { TASKS, type Step } from './tasks.ts'
import { cad } from './cad.ts'
import { ERRORS, gradeLines } from './messages.ts'
import { FRAMES } from './frames.ts'
import { Viewer, type Grow, type PickedFace } from './Viewer.tsx'
import { Assembly } from './Assembly.tsx'
import { ASM, STANDARD } from './assembly.ts'
import { DrawingSheet } from './Drawing.tsx'
import { Choice, Group, Section, Stack, Tabs, TitleBar, Tool, type ToolProps } from './Ribbon.tsx'
import { Icon, iconOf } from './icons.tsx'
import { dimState, dimValue, freeCount, hvOf, release, setDim } from './dims.ts'
import { Sketcher, type Tool as DrawTool } from './Sketcher.tsx'

const uid = () => Math.random().toString(36).slice(2, 8)
const load = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k)!) ?? d } catch { return d } }
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* 저장 공간이 막힌 브라우저에서도 동작은 계속 */ } }
const download = (b: Blob, name: string) => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(b); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
type Log = { t: string; task: string; action: string; detail?: unknown }
type Graded = { from: 'app' | 'step'; result: GradeResult } | null

const stepDone = (s: Step, doc: Doc, pass: boolean) => {
  const n = s.need, sks = doc.filter((f): f is SketchFeature => f.type === 'sketch')
  if ('submit' in n) return pass
  if ('sketch' in n) return n.sketch === 'face' ? sks.length > 1 : sks.some((k) => n.sketch === 'any' || k.plane === n.sketch)
  if ('made' in n) return doc.some((f) => f.type === n.made)
  if ('draw' in n) return sks.flatMap((k) => k.entities.map((e) => [k.id, e] as const)).filter(([id, e]) => e.kind === n.draw && (e.kind !== 'line' || e.closed)
    // 치수까지 확정해야 다음 단계로 넘어갑니다. 이미 덩어리로 만들었다면 붙잡지 않습니다.
    && (freeCount(e) === 0 || doc.some((f) => 'sketchId' in f && f.sketchId === id))).length >= n.count
  return doc.filter((f) => (f.type === 'extrude' || f.type === 'revolve') && f.type === n.feature && f.op === n.op).length >= n.count
}

type NumProps = { label: string; value: number; onChange: (n: number) => void; min?: number; focus?: boolean; id?: string; state?: 'fixed' | 'free' | 'ref'; onRelease?: () => void }
function Num({ label, value, onChange, min, focus, id, state, onRelease }: NumProps) {
  const [text, setText] = useState(String(value))
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (Number(text) !== value) setText(String(value)) }, [value])
  useEffect(() => { if (focus) ref.current?.select() }, [])
  const n = Number(text), bad = text.trim() === '' || !Number.isFinite(n) || (min !== undefined && n <= min)
  return <label className={`num ${state ?? ''}`}><span>{label}{state === 'fixed' && onRelease && <button type="button" className="link" title="이 치수를 풀어 다시 움직일 수 있게 합니다" onClick={(e) => { e.preventDefault(); onRelease() }}>풀기</button>}</span>
    <input ref={ref} id={id} aria-label={label} inputMode="decimal" value={text} aria-invalid={bad} disabled={state === 'ref'} title={state === 'ref' ? '다른 치수로 이미 정해진 값입니다 (참조 치수)' : state === 'free' ? '아직 정해지지 않았습니다. 숫자를 넣거나 Enter를 누르면 확정됩니다' : undefined}
      onChange={(e) => { setText(e.target.value); const v = Number(e.target.value); if (e.target.value.trim() !== '' && Number.isFinite(v) && (min === undefined || v > min)) onChange(v) }}
      onKeyDown={(e) => { if (e.key === 'Enter') { if (!bad && state === 'free') onChange(n); e.currentTarget.blur() } }} onBlur={() => bad && setText(String(value))} /></label>
}
/** 치수 하나. 숫자를 넣으면 확정(검정), 풀면 다시 미정(보라)이 됩니다. */
function Dim({ e, k, label, on, min, focus }: { e: Entity; k: string; label: string; on: (e: Entity, k: string) => void; min?: number; focus?: boolean }) {
  return <Num id={`dim-${e.id}-${k}`} label={label} value={dimValue(e, k)} state={dimState(e, k)} min={min} focus={focus}
    onChange={(v) => { const n = setDim(e, k, v); if (n) on(n, k) }} onRelease={() => on(release(e, k), `${k}-`)} />
}

export function App() {
  const [ready, setReady] = useState<boolean | string>(false)
  const [taskId, setTaskId] = useState(() => load('dd.task', 'block'))
  const task = TASKS.find((t) => t.id === taskId) ?? null
  const asm = ASM.find((t) => t.id === taskId) ?? null
  const [hist, setHist] = useState<{ past: Doc[]; doc: Doc; next: Doc[] }>(() => ({ past: [], doc: load(`dd.doc.${load('dd.task', 'block')}`, []), next: [] }))
  const doc = hist.doc
  const [built, setBuilt] = useState<BuildResult>({ mesh: null, metrics: null, errors: [] })
  const [busy, setBusy] = useState(false)
  const [sketchId, setSketchId] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [tool, setTool] = useState<DrawTool>('select')
  const [snap, setSnap] = useState(5)
  const [selId, setSelId] = useState<string | null>(null)
  const [entId, setEntId] = useState<string | null>(null)
  const [picked, setPicked] = useState<PickedFace | null>(null)
  const [guide, setGuide] = useState(() => load('dd.guide', true))
  const [showGhost, setShowGhost] = useState(false)
  const [target, setTarget] = useState<MeshData | null>(null)
  const [graded, setGraded] = useState<Graded>(null)
  const shown = useRef(0)
  const [hints, setHints] = useState(0)
  const [note, setNote] = useState('')
  const [edges, setEdges] = useState<number[][]>([])
  const [grow, setGrow] = useState<Grow | null>(null)
  const [sheet, setSheet] = useState<Views | null>(null)
  const [more, setMore] = useState(() => load('dd.more', false))
  const [done, setDone] = useState<string[]>(() => load('dd.done', []))
  const log = useRef<Log[]>(load('dd.log', []))
  const merge = useRef({ key: '', t: 0 })
  const fileRef = useRef<HTMLInputElement>(null)

  const record = useCallback((action: string, detail?: unknown) => {
    log.current = [...log.current.slice(-1999), { t: new Date().toISOString(), task: taskId, action, detail }]
    save('dd.log', log.current)
  }, [taskId])

  useEffect(() => { cad.ready().then(() => setReady(true), (e) => setReady(String(e))) }, [])

  // 문서가 바뀌면 처음부터 다시 계산합니다 (파라메트릭 CAD의 원리)
  const ticket = useRef(0), running = useRef(false), pending = useRef<Doc | null>(null)
  // 끌거나 숫자를 치는 동안에는 가장 최근 것만 계산합니다. 중간 것까지 줄 세우면 화면이 밀립니다.
  const pump = useCallback(async () => {
    if (running.current) return
    running.current = true
    while (pending.current) {
      const d = pending.current, my = ticket.current
      pending.current = null
      try { const r = await cad.build(d); if (my === ticket.current) setBuilt(r) } catch { if (my === ticket.current) setNote('이 형상을 계산하다 멈춰서 엔진을 다시 켰습니다. 실행 취소로 되돌린 뒤 치수를 바꿔 보세요.') }
    }
    running.current = false
    setBusy(false)
  }, [])
  useEffect(() => {
    ++ticket.current
    pending.current = doc
    setBusy(true)
    pump()
    save(`dd.doc.${taskId}`, doc)
  }, [doc, taskId])
  useEffect(() => {
    let live = true
    setTarget(null)
    setGrow(null)
    if (task) cad.build(task.answer).then((r) => live && setTarget(r.mesh), () => {})
    return () => { live = false }
  }, [taskId])
  const errKey = built.errors.map((e) => e.code).join()
  useEffect(() => { if (errKey) record('error', built.errors) }, [errKey])

  const commit = (next: Doc, key = '') => {
    const now = Date.now(), same = key !== '' && key === merge.current.key && now - merge.current.t < 1200
    merge.current = { key, t: now }
    setHist((h) => ({ past: same ? h.past : [...h.past.slice(-99), h.doc], doc: next, next: [] }))
    setGraded(null); setNote(''); setEdges([]); setSheet(null)
  }
  const patch = (id: string, p: Partial<Feature>, key = '') => commit(doc.map((f) => (f.id === id ? ({ ...f, ...p } as Feature) : f)), key && `${id}.${key}`)
  const travel = (dir: 'undo' | 'redo') => {
    const h = hist
    if (dir === 'undo' ? !h.past.length : !h.next.length) return
    const doc2 = dir === 'undo' ? h.past.at(-1)! : h.next[0]
    setHist(dir === 'undo' ? { past: h.past.slice(0, -1), doc: doc2, next: [h.doc, ...h.next] } : { past: [...h.past, h.doc], doc: doc2, next: h.next.slice(1) })
    merge.current.key = ''
    if (sketchId && !doc2.some((f) => f.id === sketchId)) setSketchId(null)
    setGraded(null); setPicked(null); record(dir)
  }

  const sketch = doc.find((f): f is SketchFeature => f.id === sketchId && f.type === 'sketch') ?? null
  const sel = doc.find((f) => f.id === selId) ?? null
  const name = (t: string) => { let i = 1; while (doc.some((f) => f.name === `${t}${i}`)) i++; return `${t}${i}` }

  const openSketch = (plane: PlaneName, offset = 0, dir: 1 | -1 = 1) => {
    const f: SketchFeature = { id: uid(), type: 'sketch', name: name('스케치'), plane, offset, dir, entities: [] }
    commit([...doc, f]); setSketchId(f.id); setSelId(f.id); setEntId(null); setTool('rect'); setChoosing(false); setPicked(null)
    record('sketch.start', { plane, offset })
  }
  const clickSketch = () => { if (choosing) { setChoosing(false); return } setEdges([]); setSheet(null); setGraded(null); if (picked) openSketch(picked.plane, picked.offset, picked.dir); else { setChoosing(true); setSelId(null) } }
  const finishSketch = () => { setSketchId(null); setTool('select'); setEntId(null); record('sketch.finish', { entities: sketch?.entities.length, free: sketch?.entities.reduce((n, e) => n + freeCount(e), 0) }) }
  const used = new Set(doc.flatMap((f) => (f.type === 'extrude' || f.type === 'revolve' ? [f.sketchId] : [])))
  const addFeature = (kind: 'extrude' | 'cut' | 'revolve') => {
    setChoosing(false); setSheet(null); setGraded(null)
    const base = sel?.type === 'sketch' ? sel : doc.filter((f): f is SketchFeature => f.type === 'sketch' && !used.has(f.id)).at(-1)
    if (!base) { setNote('먼저 스케치가 필요합니다. [2D 스케치]를 눌러 평면에 그림을 그려 주세요.'); record('blocked', kind); return }
    if (kind === 'cut' && !built.mesh) { setNote(ERRORS.CUT_NO_BODY); record('blocked', 'CUT_NO_BODY'); return }
    const id = uid()
    const f: ExtrudeFeature | RevolveFeature = kind === 'revolve'
      ? { id, type: 'revolve', name: name('회전'), sketchId: base.id, op: 'add', axis: 'V', angle: 360 }
      : { id, type: 'extrude', name: name(kind === 'cut' ? '잘라내기' : '돌출'), sketchId: base.id, op: kind === 'cut' ? 'cut' : 'add', distance: 10, through: kind === 'cut', flip: false }
    commit([...doc, f]); setSelId(id); setPicked(null); record(`feature.${kind}`)
    // 그림이 덩어리로 자라나는 모습을 보여 줍니다
    const axis = { XY: 2, XZ: 1, YZ: 0 }[base.plane] as 0 | 1 | 2, at = FRAMES[base.plane].n[axis] * base.offset
    const show = f.type === 'extrude' ? { ...f, op: 'add' as const, flip: f.op === 'cut', through: false, distance: f.op === 'cut' ? Math.max(20, ...(built.metrics?.size ?? [])) : f.distance } : f
    cad.build([base, show]).then((r) => r.mesh && setGrow({ mesh: r.mesh, axis, at, cut: kind === 'cut', spin: kind === 'revolve' }), () => {})
  }
  const COPY = ['extrude', 'revolve', 'hole', 'pattern', 'mirror']
  const addCopy = (kind: 'rect' | 'circ' | 'mirror') => {
    setChoosing(false); setSheet(null); setGraded(null)
    const src = sel && COPY.includes(sel.type) ? sel : doc.filter((f) => COPY.includes(f.type)).at(-1)
    if (!src || !built.metrics) { setNote('복사할 작업이 없습니다. 구멍이나 원기둥을 하나 만든 뒤 눌러 주세요.'); record('blocked', kind); return }
    // 원래 스케치의 평면 좌표로 몸체 한가운데를 찾아 기본값으로 씁니다
    let root: Feature = src
    while (root.type === 'pattern' || root.type === 'mirror') { const t: string = root.targetId; const up = doc.find((f) => f.id === t); if (!up) break; root = up }
    const base = (root.type === 'extrude' || root.type === 'revolve') ? doc.find((f): f is SketchFeature => f.type === 'sketch' && f.id === (root as ExtrudeFeature).sketchId) : null
    const { min, size } = built.metrics, fr = FRAMES[root.type === 'hole' ? root.plane : base?.plane ?? 'XY']
    const mid = (v: number[]) => Math.round(v.reduce((n, k, i) => n + k * (min[i] + size[i] / 2), 0) * 100) / 100
    const id = uid(), cu = mid(fr.x), cv = mid(fr.y)
    const f: PatternFeature | MirrorFeature = kind === 'mirror' ? { id, type: 'mirror', name: name('미러'), targetId: src.id, axis: 'V', at: cu }
      : { id, type: 'pattern', name: name(kind === 'rect' ? '직사각형패턴' : '원형패턴'), targetId: src.id, kind, nx: 2, dx: 20, ny: 1, dy: 20, n: 4, angle: 360, cu, cv }
    commit([...doc, f]); setSelId(id); setPicked(null); record(`feature.${kind}`)
  }
  const addHole = () => {
    setChoosing(false); setSheet(null); setGraded(null)
    if (!built.mesh) { setNote(ERRORS.NO_BODY); record('blocked', 'hole'); return }
    if (!picked) { setNote('구멍을 뚫을 자리를 3D 화면에서 먼저 클릭하세요. 평평한 면이어야 합니다.'); record('blocked', 'hole'); return }
    const id = uid(), f: Feature = { id, type: 'hole', name: name('구멍'), plane: picked.plane, offset: picked.offset, dir: picked.dir, u: Math.round(picked.u), v: Math.round(picked.v), d: 8, through: true, depth: 10, bore: false, bd: 14, bdepth: 4 }
    commit([...doc, f]); setSelId(id); setPicked(null); record('feature.hole')
  }
  const addShell = () => {
    setChoosing(false); setSheet(null); setGraded(null)
    if (!built.mesh) { setNote(ERRORS.NO_BODY); record('blocked', 'shell'); return }
    if (!picked) { setNote('뚜껑처럼 열어 둘 면을 3D 화면에서 먼저 클릭하세요.'); record('blocked', 'shell'); return }
    const id = uid(), f: Feature = { id, type: 'shell', name: name('쉘'), t: 2, open: [{ plane: picked.plane, offset: picked.offset, dir: picked.dir }] }
    commit([...doc, f]); setSelId(id); setPicked(null); record('feature.shell')
  }
  const saveMine = () => {
    if (!built.mesh || built.errors.length) { setNote(built.mesh ? '빨간색으로 표시된 작업을 먼저 고친 뒤 보관하세요.' : '보관할 몸체가 아직 없습니다.'); return }
    const mine = load<{ name: string; doc: Doc }[]>('dd.parts', []), base = title.replace(/^\d+\. /, '')
    let n = base, i = 2
    while (mine.some((m) => m.name === n)) n = `${base} ${i++}`
    save('dd.parts', [...mine, { name: n, doc }]); setNote(`'${n}'을(를) 내 부품에 보관했습니다. 과제 목록의 [16. 내 부품 조립]에서 꺼내 합칠 수 있습니다.`); record('part.save', n)
  }
  const addEdge = (type: 'fillet' | 'chamfer') => {
    setChoosing(false); setSheet(null); setGraded(null)
    if (!built.mesh) { setNote(ERRORS.NO_BODY); record('blocked', type); return }
    const id = uid()
    const f = { id, type, name: name(type === 'fillet' ? '모깎기' : '모따기'), size: 2, where: edges.length ? 'pick' : 'vertical', edges } as EdgeFeature
    commit([...doc, f]); setSelId(id); setPicked(null); record(`feature.${type}`, { picked: edges.length })
  }
  const removeFeature = (id: string) => {
    // 이 작업을 바탕으로 만든 작업도 함께 지웁니다
    const gone = new Set([id])
    for (const f of doc) if ((f.type === 'extrude' || f.type === 'revolve') ? gone.has(f.sketchId) : (f.type === 'pattern' || f.type === 'mirror') && gone.has(f.targetId)) gone.add(f.id)
    commit(doc.filter((f) => !gone.has(f.id)))
    if (id === sketchId) setSketchId(null)
    setSelId(null); setPicked(null); record('feature.delete')
  }
  const removeEntity = (id: string) => { if (sketch) { patch(sketch.id, { entities: sketch.entities.filter((e) => e.id !== id) }); setEntId(null); record('entity.delete') } }

  const switchTask = (id: string) => {
    setTaskId(id); save('dd.task', id)
    setHist({ past: [], doc: load(`dd.doc.${id}`, []), next: [] })
    setBuilt({ mesh: null, metrics: null, errors: [] })
    setSketchId(null); setSelId(null); setPicked(null); setChoosing(false); setGraded(null); setHints(0); setShowGhost(false); setNote(''); setEdges([]); setGrow(null); setSheet(null)
  }
  const finishGrade = (from: 'app' | 'step', result: GradeResult) => {
    setNote(''); setGraded({ from, result }); shown.current++
    record(from === 'app' ? 'grade' : 'grade.step', { pass: result.pass, hints, guide, checks: result.checks.map((c) => [c.key, c.ok]) })
    if (result.pass && task && from === 'app' && !done.includes(task.id)) { const d = [...done, task.id]; setDone(d); save('dd.done', d) }
  }
  const submit = async () => {
    if (!task) return
    setChoosing(false); setSheet(null)
    try {
      const r = await cad.grade(doc, task.answer)
      if (r) finishGrade('app', r); else setNote('아직 채점할 몸체가 없습니다. 돌출이나 회전으로 입체를 만들어 주세요.')
    } catch { setNote('채점하지 못했습니다. 다시 눌러 주세요.') }
  }
  const compareStep = async (file: File) => {
    if (!task) return
    try { finishGrade('step', (await cad.gradeStep(file, task.answer)).grade) }
    catch { setNote('이 파일을 STEP으로 읽지 못했습니다. Inventor에서 .stp 또는 .step으로 내보냈는지 확인하세요.') }
  }
  const saveStep = async () => {
    const b = await cad.step(doc).catch(() => null)
    if (b) { download(b, `${task?.id ?? '자유연습'}.step`); record('step.export') } else setNote('저장할 몸체가 없습니다.')
  }

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    if (asm || (e.target as HTMLElement).matches('input,select,textarea')) return
    const z = e.key.toLowerCase()
    if ((e.ctrlKey || e.metaKey) && z === 'z') { e.preventDefault(); travel(e.shiftKey ? 'redo' : 'undo') }
    else if ((e.ctrlKey || e.metaKey) && z === 'y') { e.preventDefault(); travel('redo') }
    else if (!e.ctrlKey && !e.metaKey && !e.altKey && (sketch ? ['KeyL', 'KeyC'] : ['KeyS', 'KeyE', 'KeyR', 'KeyF', 'KeyH']).includes(e.code)) {
      e.preventDefault()
      if (e.code === 'KeyL') setTool('line'); else if (e.code === 'KeyC') setTool('circle'); else if (e.code === 'KeyS') clickSketch()
      else if (e.code === 'KeyE') addFeature('extrude'); else if (e.code === 'KeyR') addFeature('revolve'); else if (e.code === 'KeyH') { setMore(true); addHole() } else { if (!showAll) setMore(true); addEdge('fillet') }
    }
    else if (e.key === 'Escape') { setSheet(null); setGraded(null); setNote(''); setChoosing(false); setPicked(null); setEdges([]) }
    else if (e.key === 'Delete') { if (sketch && entId) removeEntity(entId); else if (!sketch && selId) removeFeature(selId) }
  }
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])

  // ---------- 안내 ----------
  const pass = graded?.from === 'app' && graded.result.pass
  const steps = task?.steps ?? []
  let at = 0
  steps.forEach((s, i) => { if (stepDone(s, doc, !!pass)) at = i + 1 })
  const step = guide ? steps[at] : undefined
  const glow = useMemo(() => {
    if (!step) return ''
    const drawing = ['rect', 'line', 'circle', 'poly', 'slot'].includes(step.button)
    if (sketch) return drawing ? step.button : 'finish'
    if (drawing) return doc.some((f) => f.type === 'sketch' && !used.has(f.id)) ? 'edit' : 'sketch'
    return step.button
  }, [step, sketch, doc])
  const tool_ = (id: string, text: string, desc: string, on: () => void, o: Partial<ToolProps> = {}) => <Tool id={id} text={text} desc={desc} on={on} glow={glow === id} {...o} />

  const errs = (id: string) => built.errors.filter((e) => e.featureId === id)
  const looseSketches = useMemo(() => doc.filter((f) => f.type === 'sketch' && (!used.has(f.id) || f.id === selId || (sel && (sel.type === 'extrude' || sel.type === 'revolve') && sel.sketchId === f.id))), [doc, selId])
  const order = [...TASKS, ...ASM], nextTask = order[order.findIndex((t) => t.id === taskId) + 1]
  const loose = doc.filter((f) => f.type === 'sketch').map((f) => [f.name, f.entities.reduce((n, e) => n + freeCount(e), 0)] as const).filter(([, n]) => n > 0)
  const pickedEdges = useMemo(() => (sel && (sel.type === 'fillet' || sel.type === 'chamfer') ? [] : edges), [edges, sel])
  const showAll = more || !task || task.level !== '기본'
  const openSheet = async () => {
    if (sheet) return setSheet(null)
    setGraded(null); setNote('')
    const v = await cad.views(task ? task.answer : doc).catch(() => null)
    if (v) { setSheet(v); record('drawing') } else setNote(task ? '도면을 만들지 못했습니다. 다시 눌러 주세요.' : '도면으로 만들 몸체가 아직 없습니다.')
  }
  const toggleGhost = () => {
    const on = !showGhost
    setSheet(null); setGraded(null); setShowGhost(on); record('ghost', on)
    setNote(on ? (built.mesh ? '정답을 주황색으로 겹쳤습니다. 주황색만 보이는 곳은 모자란 곳, 파란색만 보이는 곳은 남는 곳입니다.' : '정답을 주황색으로 보여 줍니다. 이 모양을 만들면 됩니다.') : '정답을 숨겼습니다.')
  }
  const picker = <select className="task" aria-label="과제" value={task || asm ? taskId : 'free'} onChange={(e) => switchTask(e.target.value)}>
    {(['기본', '중급', '심화'] as const).map((lv) => <optgroup key={lv} label={lv}>{TASKS.filter((t) => t.level === lv).map((t) => <option key={t.id} value={t.id}>{done.includes(t.id) ? '✓ ' : ''}{t.title}</option>)}</optgroup>)}
    <optgroup label="조립">{ASM.map((t) => <option key={t.id} value={t.id}>{done.includes(t.id) ? '✓ ' : ''}{t.title}</option>)}</optgroup><option value="free">자유 연습</option></select>

  const panel = () => {
    if (sketch) {
      const upd = (e: Entity, k: string) => patch(sketch.id, { entities: sketch.entities.map((q) => (q.id === e.id ? e : q)) }, `${e.id}${k}`)
      return <><h2><Icon n="sketch" s={20} />{sketch.name}</h2>
        <p className="sub">{FRAMES[sketch.plane].label}{sketch.offset ? ` · 위치 ${sketch.offset}` : ''}</p>
        {!sketch.entities.length && <p className="empty">화면을 클릭해 시작점을 찍고, 한 번 더 클릭해 끝냅니다. 대충 그린 뒤 여기서 숫자로 고치세요.</p>}
        {sketch.entities.length > 0 && (() => { const n = sketch.entities.reduce((m, e) => m + freeCount(e), 0)
          return <p className={`defined ${n ? 'free' : ''}`} data-testid="defined">{n ? `정해지지 않은 값 ${n}개. 보라색 도형은 끌면 움직입니다. 치수를 넣으면 검은색으로 확정됩니다.` : '모든 치수가 확정되었습니다.'}</p> })()}
        {sketch.entities.map((e) => <section key={e.id} className={`ent-card${e.id === entId ? ' on' : ''}`} onPointerDown={() => setEntId(e.id)}>
          <header><b>{{ rect: '직사각형', circle: '원', poly: '폴리곤', slot: '슬롯', line: e.kind === 'line' && e.closed ? '선 (닫힘)' : '선 (열림)' }[e.kind]}</b><button className="link" onClick={() => removeEntity(e.id)}>지우기</button></header>
          {e.kind === 'rect' && <div className="grid2"><Dim e={e} k="w" label="가로" min={0} focus on={upd} /><Dim e={e} k="h" label="세로" min={0} on={upd} /><Dim e={e} k="x" label="시작 X" on={upd} /><Dim e={e} k="y" label="시작 Y" on={upd} /></div>}
          {e.kind !== 'rect' && e.kind !== 'line' && <div className="grid2">
            {e.kind === 'circle' && <><Dim e={e} k="d" label="지름" min={0} focus on={upd} /><i /></>}
            {e.kind === 'poly' && <><Dim e={e} k="s" label="맞변 거리" min={0} focus on={upd} /><Num label="변의 수" value={e.n} min={2} onChange={(n) => Number.isInteger(n) && n <= 24 && upd({ ...e, n }, 'n')} /></>}
            {e.kind === 'slot' && <><Dim e={e} k="l" label="중심 거리" min={0} focus on={upd} /><Dim e={e} k="d" label="폭" min={0} on={upd} /></>}
            <Dim e={e} k="cx" label="중심 X" on={upd} /><Dim e={e} k="cy" label="중심 Y" on={upd} />
            {e.kind === 'slot' && <label className="check"><input type="checkbox" checked={!!e.v} onChange={(q) => upd({ ...e, v: q.target.checked }, 'v')} />세로 방향</label>}</div>}
          {e.kind === 'line' && <>{!e.closed && <p className="warn">{ERRORS.SKETCH_OPEN}</p>}
            <div className="grid2">{(e.hv ?? hvOf(e.pts, e.closed)).map((t, i) => t && <Dim key={i} e={e} k={`L${i}`} label={`${i + 1}번 ${t === 'H' ? '가로' : '세로'}`} min={0} on={upd} />)}</div>
            <details open={(e.hv ?? hvOf(e.pts, e.closed)).some((t) => !t)}><summary>꼭짓점 좌표</summary>{e.pts.map((_, i) => <div className="pt" key={i}><span>{i + 1}</span><Dim e={e} k={`X${i}`} label="X" on={upd} /><Dim e={e} k={`Y${i}`} label="Y" on={upd} /></div>)}</details></>}
        </section>)}</>
    }
    if (choosing) return <><h2>어디에 그릴까요?</h2><p className="sub">평면 하나를 고르세요. 이미 만든 몸체의 평평한 면을 3D 화면에서 클릭해도 됩니다.</p>
      {(Object.keys(FRAMES) as PlaneName[]).map((p) => <button key={p} data-testid={`plane-${p}`} className={`plane${step && 'sketch' in step.need && step.need.sketch === p ? ' glow' : ''}`} onClick={() => openSketch(p)}>
        <svg viewBox="0 0 40 34" aria-hidden><path d="M20 2 37 11 20 20 3 11Z" className={p === 'XY' ? 'f' : ''} /><path d="M3 11 20 20V33L3 24Z" className={p === 'XZ' ? 'f' : ''} /><path d="M37 11 20 20V33L37 24Z" className={p === 'YZ' ? 'f' : ''} /></svg>
        <span>{FRAMES[p].label}</span></button>)}
      <button className="link" onClick={() => setChoosing(false)}>취소</button></>
    if (sel) return <><h2><Icon n={iconOf(sel)} s={20} />{sel.name}</h2>
      {errs(sel.id).map((e) => <p className="warn" key={e.code}>{ERRORS[e.code]}</p>)}
      {sel.type === 'sketch' && <><p className="sub">{FRAMES[sel.plane].label} · 도형 {sel.entities.length}개</p>
        <button data-testid="edit" className={`wide${glow === 'edit' ? ' glow' : ''}`} onClick={() => { setSketchId(sel.id); setTool('select') }}>스케치 편집</button>
        <Num key={sel.id} label="평면 위치" value={sel.offset} onChange={(offset) => patch(sel.id, { offset }, 'offset')} /></>}
      {(sel.type === 'extrude' || sel.type === 'revolve') && <Section name="입력 형상"><div className="row"><span>프로파일</span><button onClick={() => setSelId(sel.sketchId)}><Icon n="sketch" s={17} />{doc.find((f) => f.id === sel.sketchId)?.name ?? '없음'}</button></div>
        {sel.type === 'revolve' && <div className="row"><span>회전축</span><select aria-label="회전축" value={sel.axis} onChange={(e) => patch(sel.id, { axis: e.target.value as 'V' | 'H' })}><option value="V">세로축 (파랑)</option><option value="H">가로축 (빨강)</option></select></div>}</Section>}
      {sel.type === 'extrude' && <Section name="동작">
        {!(sel.op === 'cut' && sel.through) && <><Choice label="방향" value={sel.mid ? 'both' : sel.flip ? 'flip' : 'dir'} options={[['dir', 'dir', '기본 방향'], ['flip', 'flip', '반대 방향'], ['both', 'both', '양쪽으로 반씩']]} on={(v) => patch(sel.id, { mid: v === 'both', flip: v === 'flip' })} />
          <Num key={sel.id} label="거리" value={sel.distance} min={0} focus onChange={(distance) => patch(sel.id, { distance }, 'dist')} /></>}
        {sel.op === 'cut' && <label className="check"><input type="checkbox" checked={sel.through} onChange={(e) => patch(sel.id, { through: e.target.checked })} />전체 관통</label>}</Section>}
      {sel.type === 'revolve' && <Section name="동작"><Num key={sel.id} label="각도" value={sel.angle} min={0} focus onChange={(angle) => patch(sel.id, { angle }, 'angle')} /></Section>}
      {(sel.type === 'extrude' || sel.type === 'revolve') && <Section name="출력"><Choice label="부울" value={sel.op} options={[['add', 'join', '접합 (더하기)'], ['cut', 'minus', '잘라내기 (빼기)']]} on={(op) => patch(sel.id, { op })} /></Section>}
      {(sel.type === 'pattern' || sel.type === 'mirror') && <p className="sub">{doc.find((f) => f.id === sel.targetId)?.name}을(를) 복사합니다.</p>}
      {sel.type === 'pattern' && (() => { const P = (k: 'nx' | 'dx' | 'ny' | 'dy' | 'n' | 'angle' | 'cu' | 'cv', label: string, min?: number, focus = false) => <Num key={sel.id + k} label={label} value={sel[k]} min={min} focus={focus} onChange={(v) => patch(sel.id, { [k]: v }, k)} />
        return sel.kind === 'rect' ? <div className="grid2">{P('nx', '가로 개수', 0, true)}{P('dx', '가로 간격')}{P('ny', '세로 개수', 0)}{P('dy', '세로 간격')}</div>
          : <div className="grid2">{P('n', '개수', 0, true)}{P('angle', '전체 각도', 0)}{P('cu', '중심 X')}{P('cv', '중심 Y')}</div> })()}
      {sel.type === 'mirror' && <><fieldset><legend>거울의 방향</legend>{([['V', '좌우로 복사 (세로 거울)'], ['H', '위아래로 복사 (가로 거울)']] as const).map(([a, t]) => <label className="check" key={a}><input type="radio" checked={sel.axis === a} onChange={() => patch(sel.id, { axis: a })} />{t}</label>)}</fieldset>
        <Num key={sel.id} label="거울 위치" value={sel.at} onChange={(at) => patch(sel.id, { at }, 'at')} /></>}
      {sel.type === 'hole' && (() => { const P = (k: 'u' | 'v' | 'd' | 'depth' | 'bd' | 'bdepth', label: string, min?: number, focus = false) => <Num key={sel.id + k} label={label} value={sel[k]} min={min} focus={focus} onChange={(v) => patch(sel.id, { [k]: v }, k)} />
        return <><Section name="위치"><div className="grid2">{P('u', '가로 위치')}{P('v', '세로 위치')}</div></Section>
          <Section name="구멍">{P('d', '지름', 0, true)}<label className="check"><input type="checkbox" checked={sel.through} onChange={(e) => patch(sel.id, { through: e.target.checked })} />전체 관통</label>{!sel.through && P('depth', '깊이', 0)}</Section>
          <Section name="자리파기"><label className="check"><input type="checkbox" checked={sel.bore} onChange={(e) => patch(sel.id, { bore: e.target.checked })} />볼트 머리가 들어갈 자리</label>{sel.bore && <div className="grid2">{P('bd', '자리 지름', 0)}{P('bdepth', '자리 깊이', 0)}</div>}</Section></> })()}
      {sel.type === 'shell' && <><Num key={sel.id} label="벽 두께" value={sel.t} min={0} focus onChange={(t) => patch(sel.id, { t }, 't')} /><p className="sub">고른 면이 열린 상자가 됩니다.</p></>}
      {(sel.type === 'fillet' || sel.type === 'chamfer') && <><Num key={sel.id} label={sel.type === 'fillet' ? '반지름' : '크기'} value={sel.size} min={0} focus onChange={(size) => patch(sel.id, { size }, 'size')} />
        <fieldset><legend>어느 모서리</legend>{([...(sel.edges.length ? [['pick', `골라 둔 모서리 ${sel.edges.length}개`]] : []), ['vertical', '세로 모서리 전부'], ['top', '윗면 둘레'], ['all', '모든 모서리']] as [EdgeFeature['where'], string][]).map(([w, t]) => <label className="check" key={w}><input type="radio" checked={sel.where === w} onChange={() => patch(sel.id, { where: w })} />{t}</label>)}</fieldset>
        {!sel.edges.length && <p className="sub">일부만 다듬으려면 이 작업을 지우고, 3D 화면에서 모서리를 먼저 클릭한 뒤 누르세요.</p>}</>}
      <div className="okrow"><button className="primary" onClick={() => setSelId(null)}>확인</button><button className="link" onClick={() => removeFeature(sel.id)}>이 작업 지우기</button></div></>
    return <><h2>부품 정보</h2>{built.metrics ? <dl>
      <dt>크기</dt><dd>{built.metrics.size.map((v) => Math.round(v * 100) / 100).join(' × ')} mm</dd>
      <dt>부피</dt><dd>{(built.metrics.volume / 1000).toFixed(2)} cm³</dd><dt>겉넓이</dt><dd>{(built.metrics.area / 100).toFixed(2)} cm²</dd></dl>
      : <p className="empty">아직 입체가 없습니다. [2D 스케치]부터 시작하세요.</p>}
      {built.metrics && <p className="sub">모형 트리에서 항목을 누르면 치수를 바꿀 수 있습니다. 바꾸면 뒤 작업까지 모두 다시 계산됩니다.</p>}</>
  }

  if (ready !== true) return <div className="boot">{ready === false ? <><b>CAD 엔진을 불러오는 중입니다</b><span>처음 한 번은 몇 초 걸립니다.</span></>
    : <><b>CAD 엔진을 불러오지 못했습니다</b><span>{ready}</span><button onClick={() => location.reload()}>다시 불러오기</button></>}</div>

  if (asm) return <Assembly key={asm.id} task={asm} picker={picker} record={record} saved={load(`dd.asm.${asm.id}`, [])} save={(l) => save(`dd.asm.${asm.id}`, l)} download={download}
    savedParts={load('dd.asmparts', [])} saveParts={(p) => save('dd.asmparts', p)}
    library={asm.free ? [{ group: '내 부품', items: load('dd.parts', []) }, { group: '과제에서 만든 것', items: [...TASKS.map((t) => ({ name: t.title.replace(/^\d+\. /, ''), doc: load<Doc>(`dd.doc.${t.id}`, []) })), { name: '자유 연습', doc: load<Doc>('dd.doc.free', []) }].filter((q) => q.doc.length > 1) }, { group: '기본 부품', items: STANDARD }] : []}
    next={nextTask && <button className="primary" onClick={() => switchTask(nextTask.id)}>다음 과제</button>}
    onPass={() => { if (!done.includes(asm.id)) { const d = [...done, asm.id]; setDone(d); save('dd.done', d) } }} />

  // 쓰인 스케치는 그것을 쓴 작업 아래로 들어갑니다 (CAD 모형 트리의 관례)
  const owner = new Map<string, string>()
  for (const f of doc) if ((f.type === 'extrude' || f.type === 'revolve') && !owner.has(f.sketchId)) owner.set(f.sketchId, f.id)
  const lastFree = doc.filter((q) => q.type === 'sketch' && !used.has(q.id)).at(-1)
  const node = (f: Feature) => <button className={`node ${selId === f.id ? 'on ' : ''}${errs(f.id).length ? 'bad ' : ''}${glow === 'edit' && f === lastFree && selId !== f.id ? 'glow' : ''}`}
    onClick={() => { if (sketch) finishSketch(); setSelId(selId === f.id && !sketch ? null : f.id); setChoosing(false); setPicked(null) }}
    onDoubleClick={() => { if (f.type === 'sketch') { setSelId(f.id); setSketchId(f.id); setTool('select') } }}>
    <Icon n={iconOf(f)} s={18} /><span>{f.name}</span><small>{f.type === 'sketch' ? f.plane : f.type === 'extrude' ? (f.op === 'cut' && f.through ? '관통' : `${f.distance} mm`) : f.type === 'revolve' ? `${f.angle}°` : f.type === 'pattern' ? `${f.kind === 'rect' ? f.nx * f.ny : f.n}개` : f.type === 'mirror' ? '' : f.type === 'hole' ? `Ø${f.d}` : f.type === 'shell' ? `${f.t} mm` : `${f.size} mm`}</small></button>
  const title = task?.title ?? '자유 연습'

  return <div className="app">
    <header className="bar">
      <TitleBar title={title} undo={hist.past.length ? () => travel('undo') : undefined} redo={hist.next.length ? () => travel('redo') : undefined}>
        <button onClick={saveMine}>내 부품에 보관</button><button onClick={saveStep}>STEP 저장</button>{task && <button onClick={() => fileRef.current!.click()}>Inventor STEP 비교</button>}
        <button onClick={() => download(new Blob([JSON.stringify({ task: taskId, doc, metrics: built.metrics, errors: built.errors, log: log.current }, null, 1)], { type: 'application/json' }), '디딤돌_기록.json')}>조작 기록 저장</button>
        <button disabled={!doc.length} onClick={() => { commit([]); setSketchId(null); setSelId(null); setPicked(null); record('reset') }}>처음부터 다시</button>
        <input ref={fileRef} type="file" accept=".stp,.step" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) compareStep(f) }} /></TitleBar>
      <Tabs tabs={[{ text: '3D 모형', active: !sketch, on: finishSketch }, { text: '스케치', active: !!sketch, on: () => { if (sel?.type === 'sketch') { setSketchId(sel.id); setTool('select') } else clickSketch() } }]} />
      {sketch ? <div className="ribbon" role="toolbar" aria-label="스케치 도구">
        <Group name="선택">{tool_('select', '선택', '도형을 고르거나 끌어 움직입니다. 보라색(미정)만 움직입니다.', () => setTool('select'), { active: tool === 'select', hot: 'Esc' })}</Group>
        <Group name="작성">{tool_('line', '선', '꼭짓점을 이어 그립니다. 시작점에서 끝내야 덩어리로 만들 수 있습니다.', () => setTool('line'), { active: tool === 'line', hot: 'L' })}
          {tool_('circle', '원', '중심을 찍고 바깥으로 벌립니다.', () => setTool('circle'), { active: tool === 'circle', hot: 'C' })}
          {tool_('rect', '직사각형', '마주 보는 두 모서리를 찍습니다.', () => setTool('rect'), { active: tool === 'rect' })}
          <Stack>{tool_('slot', '슬롯', '양 끝이 둥근 긴 구멍 모양입니다.', () => setTool('slot'), { active: tool === 'slot', small: true })}
            {tool_('poly', '폴리곤', '육각형 같은 정다각형입니다. 변의 수를 바꿀 수 있습니다.', () => setTool('poly'), { active: tool === 'poly', small: true })}</Stack></Group>
        <Group name="눈금"><label className="snap">눈금 맞춤<select value={snap} onChange={(e) => setSnap(Number(e.target.value))}><option value={5}>5 mm</option><option value={1}>1 mm</option><option value={0.5}>0.5 mm</option></select></label></Group>
        <Group name="종료">{tool_('finish', '스케치 마무리', '그림을 끝내고 3D 모형으로 돌아갑니다.', finishSketch)}</Group>
      </div> : <div className="ribbon" role="toolbar" aria-label="모형 도구">
        <Group name="스케치">{tool_('sketch', '2D 스케치', '평면이나 몸체의 평평한 면에 그림을 그리기 시작합니다. 모든 모양의 출발점입니다.', clickSketch, { active: choosing, hot: 'S' })}</Group>
        <Group name="작성">{tool_('extrude', '돌출', '그림에 두께를 줘서 덩어리로 만듭니다.', () => addFeature('extrude'), { hot: 'E' })}
          {tool_('revolve', '회전', '반쪽 단면을 축 둘레로 돌려 둥근 부품을 만듭니다.', () => addFeature('revolve'), { hot: 'R' })}
          {tool_('cut', '잘라내기', '그림 모양대로 몸체를 파냅니다. Inventor에서는 돌출 안의 [잘라내기] 선택입니다.', () => addFeature('cut'))}</Group>
        {showAll ? <><Group name="수정">{tool_('fillet', '모깎기', '모서리를 둥글게 깎습니다. 3D에서 모서리를 먼저 클릭하면 그것만 깎습니다.', () => addEdge('fillet'), { hot: 'F' })}
          {tool_('chamfer', '모따기', '모서리를 비스듬히 깎습니다.', () => addEdge('chamfer'))}
          {tool_('hole', '구멍', '면을 클릭한 자리에 바로 구멍을 뚫습니다. 볼트 머리가 들어갈 자리파기도 됩니다.', addHole, { hot: 'H' })}
          {tool_('shell', '쉘', '속을 파내 일정한 두께의 껍데기로 만듭니다. 컵이나 상자에 씁니다.', addShell)}</Group>
          <Group name="패턴"><Stack>{tool_('rectPattern', '직사각형 패턴', '작업을 일정한 간격으로 가로세로 복사합니다.', () => addCopy('rect'), { small: true })}
            {tool_('circPattern', '원형 패턴', '작업을 중심 둘레로 같은 각도마다 복사합니다.', () => addCopy('circ'), { small: true })}
            {tool_('mirror', '미러', '거울에 비친 것처럼 반대쪽에 복사합니다.', () => addCopy('mirror'), { small: true })}</Stack></Group></>
          : <Group name="더 보기">{tool_('more', '기능 펼치기', '모깎기, 모따기, 구멍, 쉘, 패턴, 미러를 보여 줍니다.', () => { setMore(true); save('dd.more', true) })}</Group>}
        <Group name="검사">{task && tool_('submit', '채점', '정답과 크기, 부피, 위치를 비교합니다.', submit)}
          <Stack>{tool_('drawing', '도면', '정면, 위, 오른쪽에서 본 그림을 봅니다. 다시 누르면 닫힙니다.', openSheet, { small: true, active: !!sheet })}
            {task && tool_('ghost', '정답 겹치기', '정답을 주황색으로 겹쳐 봅니다.', toggleGhost, { small: true, active: showGhost })}</Stack></Group>
      </div>}
    </header>

    <aside className="left">
      <section className="browser"><h2>모형</h2>
        <div className="node root"><Icon n="part" s={18} />{title.replace(/^\d+\. /, '')}</div>
        <details className="origin"><summary>원점</summary>{(Object.keys(FRAMES) as PlaneName[]).map((p) => <button key={p} className="node" title="이 평면에 스케치 시작" disabled={!!sketch} onClick={() => openSketch(p)}><Icon n="plane" s={17} />{p} 평면</button>)}</details>
        <ol className="tree">{doc.filter((f) => !owner.has(f.id)).map((f) => <li key={f.id}>{node(f)}{(() => { const k = (f.type === 'extrude' || f.type === 'revolve') && owner.get(f.sketchId) === f.id && doc.find((q) => q.id === f.sketchId)
          return k && <ol><li>{node(k)}</li></ol> })()}</li>)}</ol>
        <div className="node endmark"><Icon n="end" s={14} />부품 끝</div></section>
      <section className="props"><div className="ptab">특성</div>{panel()}</section>
    </aside>

    <main>
      <Viewer mesh={built.mesh} ghost={showGhost ? target : null} sketches={looseSketches} picked={picked} fitKey={taskId} grow={grow} edges={pickedEdges}
        onEdge={choosing ? undefined : (m) => { setPicked(null); setSelId(null); const n = edges.some((q) => q.join() === m.join()) ? edges.filter((q) => q.join() !== m.join()) : [...edges, m]; setEdges(n); setNote(n.length ? `모서리 ${n.length}개를 골랐습니다. 더 고르거나 [모깎기], [모따기]를 누르세요.` : ''); if (n.length && !showAll) setMore(true) }}
        onPick={(f, why) => { setPicked(f); setEdges([]); if (f) { if (choosing) openSketch(f.plane, f.offset, f.dir); else { setSelId(null); if (!showAll) setMore(true); setNote('면을 골랐습니다. [2D 스케치]로 이 면에 그리거나, [구멍]으로 이 자리에 뚫거나, [쉘]로 이 면을 열 수 있습니다.') } } else setNote(why === 'curved' ? '둥근 면에는 스케치할 수 없습니다. 평평한 면을 고르세요.' : why === 'slanted' ? '기울어진 면은 아직 지원하지 않습니다.' : '') }} />
      {sketch && <Sketcher sketch={sketch} mesh={built.mesh} tool={tool} snap={snap} selected={entId} onSelect={setEntId}
        onAdd={(e, rep) => { patch(sketch.id, { entities: [...sketch.entities.filter((q) => q.id !== rep), e] }); setEntId(e.id); record('entity.add', { kind: e.kind, closed: e.kind !== 'line' || e.closed }) }}
        onChange={(e) => patch(sketch.id, { entities: sketch.entities.map((q) => (q.id === e.id ? e : q)) }, `move${e.id}`)} onIdleEsc={() => setTool('select')} onStuck={() => setNote('모든 치수가 확정되어 움직이지 않습니다. 왼쪽 특성 창의 치수 옆 [풀기]를 누르면 다시 움직일 수 있습니다.')} />}
      {sketch && <p className="tip">{tool === 'line' ? '클릭으로 꼭짓점을 잇고 시작점에서 닫기 · 숫자+Enter로 길이 지정 · Esc로 끝내기' : tool === 'rect' ? '두 모서리를 클릭 · 60,40+Enter로 크기 지정' : tool === 'circle' ? '중심을 클릭하고 바깥으로 · 16+Enter로 지름 지정' : tool === 'poly' ? '중심을 클릭하고 바깥으로 · 24+Enter로 맞변 거리 지정' : tool === 'slot' ? '중심을 클릭하고 긴 쪽으로 · 30+Enter로 중심 거리 지정' : '보라색 도형이나 점을 끌어 움직이기 · 치수를 클릭해 숫자 넣기 · 휠 누르고 끌면 화면 이동'}</p>}
      {sheet && <DrawingSheet v={sheet} dims={task?.dims ?? []} onClose={() => setSheet(null)} />}
      {busy && <span className="busy">계산 중</span>}
      {note && <div className={graded ? 'note up' : 'note'} role="status">{note}<button className="link" onClick={() => setNote('')}>닫기</button></div>}
      {graded && <div key={shown.current} data-n={shown.current} className={`result ${graded.result.pass ? 'pass' : 'fail'}`} role="status" data-testid="result">
        <b>{graded.from === 'step' ? (graded.result.pass ? '올린 STEP 파일이 정답과 같습니다' : '올린 STEP 파일이 정답과 다릅니다') : graded.result.pass ? '통과했습니다' : '아직 다릅니다'}</b>
        {graded.result.pass ? <p>크기, 부피, 겉넓이, 위치가 모두 맞습니다.{graded.from === 'app' && guide && steps.length > 0 && ' 다음에는 단계 안내를 끄고 해 보세요.'}{graded.from === 'app' && loose.length > 0 && ` 다만 ${loose.map(([n]) => n).join(', ')}에 확정하지 않은 치수가 있습니다. 실무에서는 모두 검은색으로 만들고 끝냅니다.`}</p> : gradeLines(graded.result).map((l) => <p key={l}>{l}</p>)}
        <div>{graded.result.pass && graded.from === 'app' && nextTask && <button className="primary" onClick={() => switchTask(nextTask.id)}>다음 과제</button>}<button className="link" onClick={() => setGraded(null)}>닫기</button></div></div>}
    </main>

    <aside className="right"><h2>과제</h2>
      {picker}
      {task ? <>
        <p className="goal">{task.goal}</p>
        <div className="target">{target && <Viewer mini mesh={target} fitKey={task.id} />}</div>
        <ul className="dims">{task.dims.map((d) => <li key={d}>{d}</li>)}</ul>
        {steps.length > 0 && <label className="check"><input type="checkbox" checked={guide} onChange={(e) => { setGuide(e.target.checked); save('dd.guide', e.target.checked); record('guide', e.target.checked) }} />단계 안내 보기</label>}
        {guide && steps.length > 0 && <ol className="steps">{steps.map((s, i) => <li key={i} className={i < at ? 'done' : i === at ? 'now' : ''}>{i === at ? <>{s.text}<small>Inventor: {s.inventor}</small></> : s.inventor}</li>)}</ol>}
        {hints > 0 && <ul className="hints">{task.hints.slice(0, hints).map((h) => <li key={h}>{h}</li>)}</ul>}
        {hints < task.hints.length && <button className="link" onClick={() => { setHints(hints + 1); record('hint', hints + 1) }}>힌트 보기 ({hints}/{task.hints.length})</button>}
      </> : <p className="goal">과제 없이 마음대로 만들어 보세요. 만든 부품은 STEP으로 저장해 Inventor에서 열 수 있습니다.</p>}
    </aside>

    <footer><span>휠 누르고 끌기: 화면 이동 · 왼쪽 버튼 끌기: 회전 · 휠: 확대 · 작업은 이 브라우저에만 저장됩니다</span></footer>
  </div>
}
