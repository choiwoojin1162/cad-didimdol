import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { BuildResult, Doc, EdgeFeature, ExtrudeFeature, FaceRef, Feature, GradeResult, MeshData, MirrorFeature, PatternFeature, PlaneName, RevolveFeature, SketchFeature, Views } from './types.ts'
import { TASKS, type Step } from './tasks.ts'
import { cad } from './cad.ts'
import { ERRORS, gradeLines } from './messages.ts'
import { FRAMES, to3 } from './frames.ts'
import { active, ends, family, insert, linkOf, MATERIALS, move, nameDims, names, needs, normalize, resolve, setDimText } from './doc.ts'
import { Viewer, type Grow, type Handle, type PickedFace, type PlaneView } from './Viewer.tsx'
import { Assembly } from './Assembly.tsx'
import { ASM, STANDARD } from './assembly.ts'
import { Gallery } from './Gallery.tsx'
import { DrawingSheet, Pictorial } from './Drawing.tsx'
import { Group, Stack, Tabs, TitleBar, Tool, type ToolProps } from './Ribbon.tsx'
import { Icon, iconOf } from './icons.tsx'
import { applyCon, Sketcher, TIPS, type GeoNote, type Tool as DrawTool } from './Sketcher.tsx'
import { SketchPanel } from './SketchPanel.tsx'
import { Panel } from './Panel.tsx'
import { Help, Params } from './Params.tsx'
import { Menu, type MenuItem } from './Fields.tsx'
import { measure3, type Pick3 } from './measure.ts'
import { CON, info } from './sketch/edit.ts'
import { empty, look, remove, type Geo, type GeoType } from './sketch/geo.ts'
import { regions } from './sketch/regions.ts'
import { ask, bare, FRESH, label, late, noted, ping, placing, plain, plainPlace, review, revive, settle, story, bestOf, type Note, type Placing, type Review, type Run, type Stage, type State } from './coach.ts'
import { candidates, cost, isFast, LEVELS, levelOf, margin, PASS, place, type Placed } from './level.ts'
import { begin, diff, passes, reviveJournal, sections, speed, tally, tidy, write, type Section, type Item, type Journal, type Try } from './journal.ts'
import { Intro, LevelIntro, Notes, Quest, ReviewSheet } from './Coach.tsx'

const uid = () => Math.random().toString(36).slice(2, 8)
const load = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k)!) ?? d } catch { return d } }
/** 목록으로 저장한 값. 저장 내용이 깨져 있어도 앱이 멈추지 않게, 목록이 아니면 버립니다. */
const list = <T,>(k: string, good: (v: any) => boolean = () => true): T[] => { const v = load<unknown>(k, []); return Array.isArray(v) ? v.filter((q) => q != null && good(q)) : [] }
const isPart = (v: any) => typeof v.name === 'string' && Array.isArray(v.doc)
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* 저장 공간이 막힌 브라우저에서도 동작은 계속 */ } }
const download = (b: Blob, name: string) => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(b); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
const isSketch = (f: Feature | undefined | null): f is SketchFeature => f?.type === 'sketch'
/** 예전에 저장한 것도, 과제가 처음 내주는 부품도 같은 문으로 들어옵니다 */
const openDoc = (id: string, key = id): Doc => { const d = load<Doc | null>(`dd.doc.${key}`, null)
  // 여는 순간 새 형식으로 덮어 저장되므로, 예전 형식의 원본은 한 부 남겨 둡니다
  if (Array.isArray(d) && d.some((f) => isSketch(f) && f.entities)) save(`dd.before.${key}`, d)
  try { const r = resolve(nameDims(normalize(d ?? TASKS.find((t) => t.id === id)?.start ?? []))).doc; return r.every((f) => !('plane' in f) || Object.hasOwn(FRAMES, f.plane)) ? r : [] } catch { return [] } }
/** 코치가 내준 과제는 늘 빈 화면에서 시작합니다. 그냥 연습하던 작업과 섞이지 않게 따로 저장합니다. */
const keyOf = (run: Run | null, id: string) => (run?.on && run.task === id ? `q.${id}` : id)
type Over = null | { k: 'intro' } | { k: 'notes' } | { k: 'level'; lv: number; task: string; busy?: boolean; place?: Placing | null }
  | { k: 'review'; lv: number; /** 다음에 할 레벨 */ to: number; /** 처음 올라가는 레벨인지 */ rise: boolean; task: string; doc: Doc; asked: number; /** 점수를 기다리는 동안은 null */ up: boolean | null; pool: string[]; /** 같은 레벨의 비슷한 과제 */ alike: string; r: Review; busy: boolean; journal: Journal; secs: Section[] | null }
type Log = { t: string; task: string; action: string; detail?: unknown }
type Graded = { from: 'app' | 'step'; result: GradeResult } | null
type Cut = { plane: PlaneName; at: number; flip: boolean }

const stepDone = (s: Step, doc: Doc, pass: boolean) => {
  const n = s.need, sks = doc.filter(isSketch)
  if ('submit' in n) return pass
  if ('when' in n) return n.when(doc)
  if ('sketch' in n) return n.sketch === 'face' ? sks.length > 1 : sks.some((k) => n.sketch === 'any' || k.plane === n.sketch)
  if ('made' in n) return doc.some((f) => f.type === n.made)
  if ('draw' in n) return sks.flatMap((k) => info(k.geo).items.map((it) => [k, it] as const)).filter(([k, it]) => it.kind === n.draw && it.closed
    // 치수까지 확정해야 다음 단계로 넘어갑니다. 이미 덩어리로 만들었다면 붙잡지 않습니다.
    && (![...it.pts, ...it.ids].some((i) => info(k.geo).state.loose.has(i)) || doc.some((f) => needs(f).includes(k.id)))).length >= n.count
  return doc.filter((f) => (f.type === 'extrude' || f.type === 'revolve') && f.type === n.feature && f.op === n.op).length >= n.count
}

export function App() {
  const [ready, setReady] = useState<boolean | string>(false)
  const [taskId, setTaskId] = useState(() => load('dd.task', 'block'))
  const task = TASKS.find((t) => t.id === taskId) ?? null
  const asm = ASM.find((t) => t.id === taskId) ?? null
  const [coach, setCoach] = useState<State>(() => late(revive(load('dd.coach', FRESH)), list<Try>('dd.tries', (q) => typeof q.t === 'string' && typeof q.task === 'string')))
  const [guide, setGuide] = useState(() => load('dd.guide', true))
  const quest = coach.run?.on && coach.run.task === taskId ? coach.run : null, docKey = keyOf(coach.run, taskId)
  const [hist, setHist] = useState<{ past: Doc[]; doc: Doc; next: Doc[] }>(() => ({ past: [], doc: openDoc(taskId, docKey), next: [] }))
  const doc = hist.doc
  const [built, setBuilt] = useState<BuildResult>({ mesh: null, metrics: null, errors: [] })
  const [busy, setBusy] = useState(false)
  const [sketchId, setSketchId] = useState<string | null>(null)
  const [under, setUnder] = useState<{ id: string; mesh: MeshData | null } | null>(null)
  const [choosing, setChoosing] = useState<false | 'sketch' | 'plane'>(false)
  const [asking, setAsking] = useState<string | null>(null)
  const [tool, setTool] = useState<DrawTool>('select')
  const [snap, setSnap] = useState(5)
  const [sides, setSides] = useState(6)
  const [allMarks, setAllMarks] = useState(false)
  const [arrows, setArrows] = useState(false)
  const [warn, setWarn] = useState<string[]>([])
  const [selId, setSelId] = useState<string | null>(null)
  const [ents, setEnts] = useState<string[]>([])
  const [picked, setPicked] = useState<PickedFace | null>(null)
  const guideOn = quest ? quest.guide : guide, testing = quest?.kind === 'test'
  const [showGhost, setShowGhost] = useState(false)
  const [target, setTarget] = useState<MeshData | null>(null)
  const [graded, setGraded] = useState<Graded>(null)
  const shown = useRef(0)
  const [hints, setHints] = useState(0)
  const [note, setNote] = useState('')
  const [edges, setEdges] = useState<number[][]>([])
  const [grow, setGrow] = useState<Grow | null>(null)
  const [sheet, setSheet] = useState<Views | null>(null)
  const [shelf, setShelf] = useState(false)
  // 과정 재생: 지금까지 만든 순서를 처음부터 한 작업씩 다시 보여 줍니다
  const [play, setPlay] = useState<{ i: number; n: number; name: string; mesh: MeshData | null } | null>(null), playing = useRef(0)
  // 계산을 기다리는 사이 과제나 문서가 바뀌면 그 결과는 버립니다
  const asked = useRef(0)
  const stopPlay = () => { playing.current++; setPlay(null) }
  const [more, setMore] = useState(() => load('dd.more', false))
  const [done, setDone] = useState<string[]>(() => list('dd.done'))
  const [meas, setMeas] = useState<Pick3[] | null>(null)
  const [cut, setCut] = useState<Cut | null>(null)
  const [cutMesh, setCutMesh] = useState<MeshData | null>(null)
  const [com, setCom] = useState(false)
  const [dialog, setDialog] = useState<'params' | 'help' | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [over, setOver] = useState<Over>(() => (coach.seen ? null : { k: 'intro' }))
  const [coachOn, setCoachOn] = useState<boolean | null>(null), [asking2, setAsking2] = useState(false), [askErr, setAskErr] = useState(''), [point, setPoint] = useState(''), turn = useRef(0)
  useEffect(() => { ping().then(setCoachOn) }, [])
  useEffect(() => save('dd.coach', coach), [coach])
  const log = useRef<Log[]>(null!)
  log.current ??= list('dd.log')
  const merge = useRef({ key: '', t: 0 })
  const fileRef = useRef<HTMLInputElement>(null)

  // 과정 기록: 코치 과제를 하는 동안의 시행착오를 모두 적습니다
  const journal = useRef<Journal>(null!); journal.current ??= reviveJournal(load('dd.journal', null), taskId)
  const jot = (...l: Omit<Item, 's'>[]) => { if (!quest || quest.passed) return; journal.current = write(journal.current, l); save('dd.journal', journal.current) }
  const jotRef = useRef(jot); jotRef.current = jot
  const seenDoc = useRef<{ key: string; doc: Doc }>({ key: docKey, doc: hist.doc }), undoing = useRef(false)
  const record = useCallback((action: string, detail?: unknown) => {
    if (action === 'blocked') jotRef.current({ k: '막힘', text: `할 수 없는 때에 누름: ${ERRORS[detail as keyof typeof ERRORS] ?? detail}` })
    if (action === 'hint') jotRef.current({ k: '도움', text: '힌트를 봄' }); if (action === 'ghost' && detail) jotRef.current({ k: '도움', text: '정답을 겹쳐 봄' }); if (action === 'guide' && detail) jotRef.current({ k: '도움', text: '단계 안내를 켬' })
    if (action === 'quest.ask') jotRef.current({ k: '도움', text: `질문: ${String(detail).slice(0, 80)}` })
    log.current = [...log.current.slice(-1999), { t: new Date().toISOString(), task: taskId, action, detail }]
    save('dd.log', log.current)
  }, [taskId])

  useEffect(() => { cad.ready().then(() => setReady(true), (e) => setReady(String(e))) }, [])

  // 문서가 바뀌면 바뀐 곳부터 다시 계산합니다 (파라메트릭 CAD의 원리)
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
    const was = seenDoc.current; seenDoc.current = { key: docKey, doc }
    if (was.key === docKey && was.doc !== doc) try { jotRef.current(...diff(was.doc, doc, undoing.current)) } catch { /* 기록하지 못해도 만드는 일은 계속됩니다 */ }
    undoing.current = false
    ++ticket.current; ++asked.current
    pending.current = doc
    setBusy(true)
    pump()
    save(`dd.doc.${docKey}`, doc)
  }, [doc, docKey])
  useEffect(() => {
    let live = true
    setTarget(null)
    setGrow(null)
    if (task) cad.build(task.answer).then((r) => live && setTarget(r.mesh), () => {})
    return () => { live = false }
  }, [taskId])
  const errKey = built.errors.map((e) => e.code).join()
  useEffect(() => { if (errKey) { record('error', built.errors); jotRef.current(...built.errors.map((e) => ({ k: '오류' as const, text: `${doc.find((f) => f.id === e.featureId)?.name ?? '작업'}: ${ERRORS[e.code]}` }))) } }, [errKey])

  // 단면 보기: 미는 동안에는 가장 최근 위치만 계산합니다
  const cutting = useRef(false), wantCut = useRef<[Doc, Cut] | null>(null), cutOff = useRef(0)
  useEffect(() => {
    if (!cut || !built.mesh) { wantCut.current = null; cutOff.current++; setCutMesh(null); if (cut && !busy) setCut(null); return }
    wantCut.current = [doc, cut]
    if (cutting.current) return
    cutting.current = true
    ;(async () => { while (wantCut.current) { const [d, c] = wantCut.current, off = cutOff.current; wantCut.current = null; const m = await cad.section(d, c.plane, c.at, c.flip).catch(() => null); if (!wantCut.current && off === cutOff.current) setCutMesh(m) } cutting.current = false })()
  }, [cut, built, busy && !built.mesh])
  const cap = useMemo(() => (cut ? { plane: cut.plane, at: cut.at } : null), [cut?.plane, cut?.at])

  const commit = (next: Doc, key = '') => {
    const now = Date.now(), same = key !== '' && key === merge.current.key && now - merge.current.t < 1200
    merge.current = { key, t: now }
    const d = resolve(nameDims(next)).doc
    setHist((h) => ({ past: same ? h.past : [...h.past.slice(-99), h.doc], doc: d, next: [] }))
    setGraded(null); setNote(''); setEdges([]); setSheet(null); setWarn([]); setMeas((m) => m && [])
  }
  const patch = (id: string, p: Partial<Feature>, key = '') => commit(doc.map((f) => (f.id === id ? ({ ...f, ...p } as Feature) : f)), key && `${id}.${key}`)
  const travel = (dir: 'undo' | 'redo') => {
    const h = hist
    if (dir === 'undo' ? !h.past.length : !h.next.length) return
    const doc2 = dir === 'undo' ? h.past.at(-1)! : h.next[0]
    setHist(dir === 'undo' ? { past: h.past.slice(0, -1), doc: doc2, next: [h.doc, ...h.next] } : { past: [...h.past, h.doc], doc: doc2, next: h.next.slice(1) })
    merge.current.key = ''; undoing.current = true
    if (sketchId && !doc2.some((f) => f.id === sketchId)) setSketchId(null)
    setGraded(null); setPicked(null); setWarn([]); setAsking(null); record(dir)
  }

  const sketch = doc.find((f): f is SketchFeature => f.id === sketchId && isSketch(f)) ?? null
  const sel = doc.find((f) => f.id === selId) ?? null
  const name = (t: string) => { let i = 1; while (doc.some((f) => f.name === `${t}${i}`)) i++; return `${t}${i}` }
  const calm = () => { asked.current++; stopPlay(); setShelf(false); setChoosing(false); setAsking(null); setSheet(null); setGraded(null); setMeas(null) }

  /** 예전 스케치를 고칠 때는 그 스케치를 그리던 때의 몸체를 뒤에 비춥니다 */
  const editSketch = (id: string) => {
    const i = doc.findIndex((f) => f.id === id)
    calm(); setSketchId(id); setSelId(id); setTool('select'); setEnts([]); setCut(null); setUnder(null)
    if (doc.slice(i + 1).some((f) => f.type !== 'sketch' && f.type !== 'end')) cad.build(doc.slice(0, i)).then((r) => setUnder({ id, mesh: r.mesh }), () => {})
  }
  const at = sketch ? doc.indexOf(sketch) : -1, before = useMemo(() => (at > 0 ? doc.slice(0, at) : []), [sketchId, at])
  const backMesh = !sketch ? null : doc.slice(at + 1).some((f) => f.type !== 'sketch' && f.type !== 'end') ? (under?.id === sketch.id ? under.mesh : null) : built.mesh
  const openSketch = (r: FaceRef) => {
    const f: SketchFeature = { id: uid(), type: 'sketch', name: name('스케치'), ...linkOf(doc, { plane: r.plane, offset: r.offset, dir: r.dir, ...(r.link ? { link: r.link } : {}) }), geo: empty() }
    commit(insert(doc, f)); calm(); setSketchId(f.id); setSelId(f.id); setEnts([]); setTool('rect'); setPicked(null); setCut(null)
    record('sketch.start', { plane: r.plane, offset: r.offset, link: !!f.link })
  }
  const planeRef = (f: Feature): FaceRef | null => (f.type === 'plane' ? { plane: f.plane, offset: f.offset, dir: f.from.dir, link: { f: f.id, side: 'end' } } : null)
  const clickSketch = () => { if (choosing === 'sketch') { setChoosing(false); return } calm(); setEdges([]); const p = sel && planeRef(sel); if (picked) openSketch(picked); else if (p) openSketch(p); else { setChoosing('sketch'); setSelId(null) } }
  const addPlane = (r: FaceRef) => {
    const from = r.link ? r : linkOf(doc, { plane: r.plane, offset: r.offset, dir: r.dir }), d = 20 * from.dir, f: Feature = { id: uid(), type: 'plane', name: name('작업평면'), plane: r.plane, from, d, offset: from.offset + d }
    commit(insert(doc, f)); calm(); setSelId(f.id); setPicked(null); record('feature.plane')
  }
  const clickPlane = () => { if (choosing === 'plane') return setChoosing(false); calm(); const p = sel && planeRef(sel); if (picked) addPlane(picked); else if (p) addPlane(p); else { setChoosing('plane'); setSelId(null) } }
  const choose = (r: FaceRef) => (choosing === 'plane' ? addPlane(r) : openSketch(r))
  const finishSketch = () => { setSketchId(null); setTool('select'); setEnts([]); setWarn([]); if (sketch) record('sketch.finish', { curves: sketch.geo.cur.length, free: info(sketch.geo).state.dof }) }
  const used = new Set(doc.flatMap((f) => (f.type === 'extrude' || f.type === 'revolve' || f.type === 'loft' || f.type === 'sweep' ? needs(f) : [])))
  const freeSketch = () => doc.filter((f): f is SketchFeature => isSketch(f) && !used.has(f.id))
  const addFeature = (kind: 'extrude' | 'cut' | 'revolve') => {
    calm(); if (sketch) finishSketch()
    const base = isSketch(sel) ? sel : freeSketch().at(-1)
    if (!base) { setNote('먼저 스케치가 필요합니다. [2D 스케치]를 눌러 평면에 그림을 그려 주세요.'); record('blocked', kind); return }
    if (kind === 'cut' && !built.mesh) { setNote(ERRORS.CUT_NO_BODY); record('blocked', 'CUT_NO_BODY'); return }
    const id = uid(), axis = base.geo.cur.find((c) => c.kind === 'line' && c.aux && !c.proj)?.id ?? 'V'
    const f: ExtrudeFeature | RevolveFeature = kind === 'revolve'
      ? { id, type: 'revolve', name: name('회전'), sketchId: base.id, op: 'add', axis, angle: 360 }
      : { id, type: 'extrude', name: name(kind === 'cut' ? '잘라내기' : '돌출'), sketchId: base.id, op: kind === 'cut' ? 'cut' : 'add', distance: 10, through: kind === 'cut', flip: false }
    commit(insert(doc, f)); setSelId(id); setPicked(null); record(`feature.${kind}`)
    // 그림이 덩어리로 자라나는 모습을 보여 줍니다
    const ax = { XY: 2, XZ: 1, YZ: 0 }[base.plane] as 0 | 1 | 2, pos = FRAMES[base.plane].n[ax] * base.offset
    const show = f.type === 'extrude' ? { ...f, op: 'add' as const, flip: f.op === 'cut', through: false, distance: f.op === 'cut' ? Math.max(20, ...(built.metrics?.size ?? [])) : f.distance } : f
    cad.build([{ ...base, link: undefined }, show]).then((r) => r.mesh && setGrow({ mesh: r.mesh, axis: ax, at: pos, cut: kind === 'cut', spin: kind === 'revolve' }), () => {})
  }
  const addTwo = (kind: 'loft' | 'sweep') => {
    calm()
    // 고른 스케치를 먼저 쓰고, 경로는 이미 쓴 것도 다시 씁니다 (관의 겉과 속은 같은 길을 따라갑니다)
    const line = (s: SketchFeature) => s.geo.cur.some((c) => !c.aux) && !regions(s.geo).regions.length
    const l = [...freeSketch().filter((s) => s !== sel), ...(isSketch(sel) ? [sel] : [])], shut = l.filter((s) => regions(s.geo).regions.length), open = l.filter(line)
    const [a, b] = kind === 'loft' ? shut.slice(-2) : [shut.at(-1), open.at(-1) ?? doc.filter((f): f is SketchFeature => isSketch(f) && line(f)).at(-1)]
    if (!a || !b) { setNote(kind === 'loft' ? '로프트는 나란히 떨어진 두 평면에 닫힌 모양을 하나씩 그려야 합니다. [작업평면]으로 두 번째 평면을 만들 수 있습니다.' : '스윕은 스케치가 두 개 필요합니다. 닫힌 단면 하나, 그리고 그 단면이 따라갈 열린 선 하나를 다른 평면에 그려 주세요.'); record('blocked', kind); return }
    const id = uid(), f: Feature = kind === 'loft' ? { id, type: 'loft', name: name('로프트'), sketchId: a.id, toId: b.id, op: 'add' } : { id, type: 'sweep', name: name('스윕'), sketchId: a.id, pathId: b.id, op: 'add' }
    commit(insert(doc, f)); setSelId(id); setPicked(null); record(`feature.${kind}`)
  }
  const COPY = ['extrude', 'revolve', 'loft', 'sweep', 'hole', 'pattern', 'mirror']
  const addCopy = (kind: 'rect' | 'circ' | 'mirror') => {
    calm()
    const src = sel && COPY.includes(sel.type) ? sel : active(doc).filter((f) => COPY.includes(f.type)).at(-1)
    if (!src || !built.metrics) { setNote('복사할 작업이 없습니다. 구멍이나 원기둥을 하나 만든 뒤 눌러 주세요.'); record('blocked', kind); return }
    // 원래 스케치의 평면 좌표로 몸체 한가운데를 찾아 기본값으로 씁니다
    let root: Feature = src
    while (root.type === 'pattern' || root.type === 'mirror') { const t: string = root.targetId; const up = doc.find((f) => f.id === t); if (!up) break; root = up }
    const base = 'sketchId' in root ? doc.find((f): f is SketchFeature => isSketch(f) && f.id === (root as ExtrudeFeature).sketchId) : null
    const { min, size } = built.metrics, fr = FRAMES[root.type === 'hole' ? root.plane : base?.plane ?? 'XY']
    const mid = (v: number[]) => Math.round(v.reduce((n, k, i) => n + k * (min[i] + size[i] / 2), 0) * 100) / 100
    const id = uid(), cu = mid(fr.x), cv = mid(fr.y)
    const f: PatternFeature | MirrorFeature = kind === 'mirror' ? { id, type: 'mirror', name: name('미러'), targetId: src.id, axis: 'V', at: cu }
      : { id, type: 'pattern', name: name(kind === 'rect' ? '직사각형패턴' : '원형패턴'), targetId: src.id, kind, nx: 2, dx: 20, ny: 1, dy: 20, n: 4, angle: 360, cu, cv }
    commit(insert(doc, f)); setSelId(id); setPicked(null); record(`feature.${kind}`)
  }
  const face = (p: PickedFace) => linkOf(doc, { plane: p.plane, offset: p.offset, dir: p.dir })
  const addHole = () => {
    calm()
    if (!built.mesh) { setNote(ERRORS.NO_BODY); record('blocked', 'hole'); return }
    if (!picked) { setNote('구멍을 뚫을 자리를 3D 화면에서 먼저 클릭하세요. 평평한 면이어야 합니다.'); record('blocked', 'hole'); return }
    const id = uid(), f: Feature = { id, type: 'hole', name: name('구멍'), ...face(picked), kind: 'simple', u: Math.round(picked.u), v: Math.round(picked.v), d: 8, through: true, depth: 10, bd: 14, bdepth: 4 }
    commit(insert(doc, f)); setSelId(id); setPicked(null); record('feature.hole')
  }
  const addShell = () => {
    calm()
    if (!built.mesh) { setNote(ERRORS.NO_BODY); record('blocked', 'shell'); return }
    if (!picked) { setNote('뚜껑처럼 열어 둘 면을 3D 화면에서 먼저 클릭하세요.'); record('blocked', 'shell'); return }
    const id = uid(), f: Feature = { id, type: 'shell', name: name('쉘'), t: 2, open: [face(picked)] }
    commit(insert(doc, f)); setSelId(id); setPicked(null); record('feature.shell')
  }
  const addEdge = (type: 'fillet' | 'chamfer') => {
    calm()
    if (!built.mesh) { setNote(ERRORS.NO_BODY); record('blocked', type); return }
    const id = uid()
    const f = { id, type, name: name(type === 'fillet' ? '모깎기' : '모따기'), size: 2, where: edges.length ? 'pick' : 'vertical', edges } as EdgeFeature
    commit(insert(doc, f)); setSelId(id); setPicked(null); record(`feature.${type}`, { picked: edges.length })
  }
  const saveMine = () => {
    if (!built.mesh || built.errors.length) { setNote(built.mesh ? '빨간색으로 표시된 작업을 먼저 고친 뒤 보관하세요.' : '보관할 몸체가 아직 없습니다.'); return }
    const mine = list<{ name: string; doc: Doc }>('dd.parts', isPart), base = title.replace(/^\d+\. /, '')
    let n = base, i = 2
    while (mine.some((m) => m.name === n)) n = `${base} ${i++}`
    save('dd.parts', [...mine, { name: n, doc }]); setNote(`'${n}'을(를) 내 부품에 보관했습니다. 과제 목록의 [${bare(ASM.find((t) => t.free)!.title)}]에서 꺼내 합칠 수 있습니다.`); record('part.save', n)
  }
  const removeFeature = (id: string) => {
    const gone = family(doc, id) // 이 작업을 바탕으로 만든 작업도 함께 지웁니다
    commit(doc.filter((f) => !gone.has(f.id)))
    if (sketchId && gone.has(sketchId)) setSketchId(null)
    setSelId(null); setPicked(null); setAsking(null); record('feature.delete')
  }

  // ---------- 스케치 ----------
  const onGeo = (geo: Geo, o: GeoNote = {}) => { if (!sketch) return; patch(sketch.id, { geo }, o.key); if (o.act) record(o.act, o.detail) }
  const onDim = (id: string, text: string): string | null => { const r = setDimText(doc, sketch!.id, id, text); if ('err' in r) return r.err; commit(r.doc, `dim${id}`); return null }
  const say = (t: string, w: string[] = []) => { setNote(t); setWarn(w) }
  const removeEnts = () => { if (!sketch) return; const cur = ents.filter((e) => !['O', 'X', 'Y'].includes(e)); if (cur.length) { onGeo(remove(sketch.geo, new Set(cur)), { act: 'entity.delete' }); setEnts([]) } }
  const constrain = (t: GeoType) => {
    if (!sketch) return
    const r = ents.length ? applyCon(sketch.geo, t, ents) : null
    if (r && 'g' in r) { onGeo(r.g, { act: 'sketch.con', detail: t }); setTool('select'); return }
    if (r) return say(r.why, r.warn)
    setTool(`k:${t}`)
  }
  const toggleAux = () => {
    if (!sketch) return
    const ids = new Set(ents), cur = sketch.geo.cur.filter((c) => ids.has(c.id) && !c.proj)
    if (!cur.length) return say('보조선으로 바꿀 선을 먼저 고르세요. 보조선은 위치를 맞추는 데만 쓰고, 돌출할 때는 빠집니다.')
    const on = cur.some((c) => !c.aux)
    onGeo({ ...sketch.geo, cur: sketch.geo.cur.map((c) => { if (!cur.includes(c)) return c; const { aux, ...r } = c; void aux; return (on ? { ...r, aux: true } : r) as typeof c }) }, { act: 'sketch.aux' })
  }

  const open = (id: string, d: Doc) => {
    setTaskId(id); save('dd.task', id); turn.current++; setAsking2(false); setAskErr(''); setPoint('')
    setHist({ past: [], doc: d, next: [] })
    setBuilt({ mesh: null, metrics: null, errors: [] })
    calm(); setSketchId(null); setSelId(null); setPicked(null); setHints(0); setShowGhost(false); setNote(''); setEdges([]); setGrow(null); setCut(null); setCom(false); setDialog(null); setWarn([])
  }
  /** 과제 모음에서 고르면 코치 과제는 잠시 놓아 둡니다. 나중에 이어서 할 수 있습니다. */
  const switchTask = (id: string) => { setCoach((c) => (c.run ? { ...c, run: { ...c.run, on: false } } : c)); open(id, openDoc(id)) }

  // ---------- 코치와 퀘스트 ----------
  const nameOf = (id: string) => label(TASKS.find((t) => t.id === id)!)
  const startQuest = (id: string, kind: Run['kind'], o: { guide?: boolean } = {}) => {
    const run: Run = { task: id, kind, asked: o.guide ? 1 : 0, guide: !!o.guide, fails: 0, chat: [], on: true }
    setCoach((c) => noted({ ...c, seen: true, run }, ['실행', '학생', `${kind === 'test' ? '레벨 테스트' : '과제'} 시작: ${nameOf(id)}`])); setOver(null)
    journal.current = begin(id); save('dd.journal', journal.current); seenDoc.current = { key: '', doc: [] }
    open(id, resolve(nameDims(normalize(TASKS.find((t) => t.id === id)?.start ?? []))).doc)
    record('quest.start', { id, kind })
  }
  const resume = () => { const run = coach.run; if (!run) return; setCoach({ ...coach, run: { ...run, on: true } }); open(run.task, openDoc(run.task, `q.${run.task}`)) }
  /** 힌트, 단계 안내, 정답 겹치기, 질문은 모두 도움을 받은 것으로 셉니다 */
  const helped = (more: Partial<Run> = {}) => setCoach((c) => (c.run?.on && c.run.task === taskId ? { ...c, run: { ...c.run, ...(c.run.passed ? {} : { asked: c.run.asked + 1 }), ...more } } : c))
  const startTest = () => { setCoach((c) => ({ ...c, seen: true, test: [], lv: 0, tried: [], tip: '', goal: '' })); startQuest(LEVELS[2].ids[0], 'test') }
  const startAt = (lv: number, tried: string[] = [], o: { place?: Placing | null; busy?: boolean } = {}) => {
    setCoach((c) => ({ ...c, seen: true, lv, tried, tip: '' })); setOver({ k: 'level', lv, task: candidates(lv, tried)[0], ...o })
  }
  /** 레벨 테스트의 다음 걸음: 한 문제 더, 또는 시작할 레벨을 알려 줍니다 */
  const advance = (test: Placed[]) => {
    const p = place(test)
    if ('test' in p) return startQuest(LEVELS[p.test - 1].ids[0], 'test')
    const tried = test.filter((t) => t.lv === p.start).map((t) => LEVELS[t.lv - 1].ids[0]), my = ++turn.current, base = plainPlace(test, p.start)
    calm(); startAt(p.start, tried, { place: coachOn ? null : base, busy: !!coachOn })
    const end = (v: Placing) => { setCoach((c) => noted({ ...c, goal: v.goal, run: c.run && { ...c.run, passed: true } }, ['점검', '코드', `레벨 테스트 결과: 레벨 ${p.start}에서 시작`], ['목표', v.by, v.goal])); if (my === turn.current) setOver((o) => (o?.k === 'level' ? { ...o, place: v, busy: false } : o)) }
    if (!coachOn) return end(base)
    const made = test.filter((t) => t.how !== 'fail').map((t) => { const id = LEVELS[t.lv - 1].ids[0], d = openDoc(id, `q.${id}`); return { task: nameOf(id), steps: story(d).map((s) => s.say), mine: cost(d), best: cost(bestOf(TASKS.find((q) => q.id === id)!)) } })
    placing(test, p.start, made).then(end, () => end(base))
  }
  const giveUp = () => { const l = levelOf(taskId); if (!l || !quest) return; const test: Placed[] = [...coach.test, { lv: l.lv, how: 'fail' }]; setCoach((c) => noted({ ...c, test }, ['점검', '학생', `레벨 ${l.lv} 테스트를 넘기지 못함`])); record('quest.giveup'); advance(test) }
  /** 채점을 통과했을 때: 빠른지 재고, 레벨을 정하고, 돌아보기를 엽니다 */
  const passed = (d: Doc) => {
    const t = TASKS.find((q) => q.id === taskId)!, l = levelOf(taskId)
    if (!quest || !l) return
    const mine = cost(d), best = cost(bestOf(t)), fast = isFast(mine, best), asked = quest.asked, sum = `${nameOf(t.id)} 통과. 손 작업 ${mine}번(빠른 방법 ${best}번), 도움 ${asked}번`
    const j = journal.current, sp = speed(mine, best, margin(best)), at = new Date().toISOString(), steps = tidy(j, d), keep = (marks?: Try['marks'], moments: Try['moments'] = []) => { const old = list<Try>('dd.tries', (q) => typeof q.t === 'string' && typeof q.task === 'string').filter((q) => q.t !== at); save('dd.tries', [...old, { t: at, task: t.id, lv: l.lv, kind: quest.kind, mine, best, speed: sp, marks, tally: tally(j), steps, moments }].slice(-40)) }
    keep()
    record('quest.pass', { mine, best, asked, kind: quest.kind })
    if (quest.kind === 'test') { setCoach((c) => noted({ ...c, run: { ...quest, passed: true }, test: [...c.test, { lv: l.lv, how: fast && !asked ? 'fast' : 'slow' }] }, ['점검', '코드', sum])); return }
    const tried = [...new Set([...coach.tried, t.id])], to = Math.min(15, Math.max(coach.lv, l.lv + 1)), rise = l.lv === coach.lv, poolOf = (up: boolean) => (!up ? candidates(l.lv, tried, t.id) : l.lv === 15 ? [] : candidates(to, rise ? [] : tried))
    // 레벨은 점수로 정합니다. AI가 과정 점수를 매겨야 알 수 있으면 기다리고(null), 만점을 받아도 모자라면 바로 정합니다.
    const early = coachOn && sp + 40 >= PASS ? null : passes(sp), pool = poolOf(early ?? sp + 36 >= PASS), decide = (up: boolean) => setCoach((c) => settle(c, at, l.lv, up))
    const input = { task: t, lv: l.lv, doc: d, asked, tip: coach.tip, pool, journal: j, secs: [] as Section[] }, base = plain(input), my = ++turn.current
    setCoach((c) => noted({ ...c, tried, tip: base.tip, run: { ...quest, passed: true, wait: at } }, ['점검', '코드', sum])); if (early !== null) decide(early)
    setOver({ k: 'review', lv: l.lv, to, rise, task: t.id, doc: d, asked, up: early, pool: early === null ? [] : pool, alike: poolOf(false)[0], r: base, busy: !!coachOn, journal: j, secs: null })
    // 두 방법의 중간 모형을 단계마다 만들어 견줍니다. 계산이 안 되면 빈 목록이고, 화면과 AI에게 그렇게 알립니다.
    const right = bestOf(t), cmp = Promise.all([cad.stages(active(normalize(d))), cad.stages(right)]).catch(() => null).then((v) => { const secs = v ? sections(steps, tidy(begin(t.id), right), ...v) : []; if (my === turn.current) setOver((o) => (o?.k === 'review' ? { ...o, secs } : o)); return secs })
    if (!coachOn) return
    cmp.then((secs) => review({ ...input, secs })).catch(() => base).then((got) => {
      const up = early ?? passes(sp, got.marks), pool = poolOf(up), r = pool.includes(got.next) ? got : { ...got, next: pool[0] ?? '', nextWhy: '' }
      if (r.by === 'AI') { keep(r.marks, r.moments.flatMap((m) => (j.items[m.no] ? [{ ...j.items[m.no], say: m.say }] : []))); setCoach((c) => noted({ ...c, tip: r.tip }, ...(r.weak ? [['점검', 'AI', `약한 점: ${r.weak}`] as [Stage, 'AI', string]] : []), ...(r.tip ? [['개선', 'AI', r.tip] as [Stage, 'AI', string]] : []), ...(r.nextWhy ? [['계획', 'AI', `추천: ${nameOf(r.next)}. ${r.nextWhy}`] as [Stage, 'AI', string]] : []))) }
      if (early === null) decide(up)
      if (my === turn.current) setOver((o) => (o?.k === 'review' ? { ...o, r, up, pool, busy: false } : o))
    })
  }
  const nextQuest = (id: string, up: boolean) => { if (up) setOver({ k: 'level', lv: coach.lv, task: id }); else startQuest(id, 'learn') }
  const goOn = () => { if (coach.run?.kind === 'test' && !coach.lv) return advance(coach.test); if (!coach.lv) return setOver({ k: 'intro' }); const id = candidates(coach.lv, coach.tried, coach.run?.task)[0]; nextQuest(id, !coach.tried.length || coach.run?.kind === 'test') }
  const question = async (q: string) => {
    if (!task || !quest) return
    const my = ++turn.current, chat = quest.chat; helped(); setAsking2(true); setAskErr(''); record('quest.ask', q)
    try {
      const recent = log.current.filter((l) => l.task === taskId).slice(-12).map((l) => `${l.action}${l.detail === undefined ? '' : ` ${JSON.stringify(l.detail).slice(0, 80)}`}`)
      const a = await ask(q, { task, doc, built, sketch, graded: graded?.result ?? null, recent, chat })
      if (my !== turn.current) return
      setCoach((c) => noted(c.run ? { ...c, run: { ...c.run, chat: [...c.run.chat, { q, cause: a.cause, next: a.next }].slice(-20) } } : c, ['실행', 'AI', `질문 "${q.slice(0, 60)}"에 답함: ${a.next || a.cause}`]))
      if (['sweep', 'loft', 'hole', 'fillet', 'chamfer', 'shell', 'plane', 'rectPattern', 'circPattern', 'mirror', 'project', 'trim'].includes(a.button)) setMore(true)
      setPoint(a.button)
    } catch (e) { if (my === turn.current) setAskErr(e instanceof Error ? (/[.]$/.test(e.message) ? e.message : `${e.message}. 다시 물어봐 주세요.`) : '코치가 답하지 못했습니다.') } finally { if (my === turn.current) setAsking2(false) }
  }
  useEffect(() => setPoint(''), [doc, sketchId])
  const finishGrade = (from: 'app' | 'step', result: GradeResult) => {
    setNote(''); setGraded({ from, result }); shown.current++
    record(from === 'app' ? 'grade' : 'grade.step', { pass: result.pass, hints, guide: guideOn, checks: result.checks.map((c) => [c.key, c.ok]) })
    if (result.pass && task && from === 'app' && !done.includes(task.id)) { const d = [...done, task.id]; setDone(d); save('dd.done', d) }
    if (from === 'app' && quest && !quest.passed) { if (result.pass) passed(doc); else { jot({ k: '채점', text: `떨어짐: ${gradeLines(result)[0]}` }); setCoach((c) => (c.run ? { ...c, run: { ...c.run, fails: c.run.fails + 1 } } : c)) } }
  }
  const submit = async () => {
    if (!task) return
    calm(); const my = asked.current
    try {
      const r = await cad.grade(doc, task.answer)
      if (my !== asked.current) return
      if (r) finishGrade('app', r); else setNote('아직 채점할 몸체가 없습니다. 돌출이나 회전으로 입체를 만들어 주세요.')
    } catch { if (my === asked.current) setNote('채점하지 못했습니다. 다시 눌러 주세요.') }
  }
  const compareStep = async (file: File) => {
    if (!task) return
    const my = ++asked.current
    try { const r = await cad.gradeStep(file, task.answer); if (my === asked.current) finishGrade('step', r.grade) }
    catch { if (my === asked.current) setNote('이 파일을 STEP으로 읽지 못했습니다. Inventor에서 .stp 또는 .step으로 내보냈는지 확인하세요.') }
  }
  const saveStep = async () => {
    const b = await cad.step(doc).catch(() => null)
    if (b) { download(b, `${task?.id ?? '자유연습'}.step`); record('step.export') } else setNote('저장할 몸체가 없습니다.')
  }
  const toggleMeasure = () => { if (!built.mesh) return setNote('잴 몸체가 아직 없습니다.'); const on = !meas; calm(); setPicked(null); setEdges([]); setCut(null); setMeas(on ? [] : null); setNote(''); if (on) record('measure') }
  const toggleCut = () => {
    if (cut) return setCut(null)
    if (!built.metrics) return setNote('잘라 볼 몸체가 아직 없습니다.')
    stopPlay(); setSheet(null); setGraded(null); setMeas(null); setPicked(null); setEdges([])
    setCut({ plane: 'XZ', at: Math.round(-(built.metrics.min[1] + built.metrics.size[1] / 2) * 100) / 100, flip: false }); record('section')
  }
  const goHome = () => document.querySelector<HTMLButtonElement>('.viewer [aria-label="처음 각도로 보기"]')?.click()

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    // 과제 모음, 대화상자, 도면이 덮고 있을 때는 뒤에 있는 작업을 건드리지 않습니다
    if (over) { if (e.key === 'Escape' && over.k !== 'intro') { e.preventDefault(); setOver(null) } return }
    if (e.key === 'Escape' && (shelf || dialog)) { e.preventDefault(); setShelf(false); return setDialog(null) }
    if (asm || shelf || dialog || (e.target as HTMLElement).matches('input,select,textarea')) return
    if (sheet && e.key !== 'Escape') return
    const z = e.key.toLowerCase(), S = sketch
    if ((e.ctrlKey || e.metaKey) && z === 'z') { e.preventDefault(); return travel(e.shiftKey ? 'redo' : 'undo') }
    if ((e.ctrlKey || e.metaKey) && z === 'y') { e.preventDefault(); return travel('redo') }
    if (e.key === 'Escape') { if (sheet) e.preventDefault(); stopPlay(); setSheet(null); setGraded(null); setNote(''); setChoosing(false); setAsking(null); setPicked(null); setEdges([]); setWarn([]); if (meas) setMeas(null); return }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === 'F6') { e.preventDefault(); return goHome() }
    if (e.key === 'F8' || e.key === 'F9') { e.preventDefault(); return setAllMarks(e.key === 'F8') }
    if (e.key === 'Delete') { if (S) removeEnts(); else if (selId) removeFeature(selId); return }
    const run: Record<string, () => void> = S ? { KeyL: () => setTool('line'), KeyC: () => setTool('circle'), KeyR: () => setTool('rect'), KeyD: () => setTool('dim'), KeyT: () => setTool('trim'), KeyO: () => setTool('offset'), KeyF: () => setTool('round'), KeyX: toggleAux, KeyE: () => addFeature('extrude'), KeyA: () => tool !== 'line' && setTool('arcT') }
      : { KeyS: clickSketch, KeyE: () => addFeature('extrude'), KeyR: () => addFeature('revolve'), KeyM: toggleMeasure, KeyH: () => { setMore(true); addHole() }, KeyF: () => { if (!showAll) setMore(true); addEdge('fillet') } }
    if (run[e.code]) { e.preventDefault(); run[e.code]() }
  }
  useEffect(() => { const f = (e: KeyboardEvent) => keys.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])

  // ---------- 안내 ----------
  const pass = graded?.from === 'app' && graded.result.pass
  const steps = task?.steps ?? []
  let now = 0
  steps.forEach((s, i) => { if (stepDone(s, doc, !!pass)) now = i + 1 })
  const step = guideOn ? steps[now] : undefined
  const glow = useMemo(() => {
    if (point) return point
    if (!step) return ''
    const drawing = ['rect', 'line', 'circle', 'poly', 'slot', 'dim', 'project', 'arcC', 'k:tan'].includes(step.button)
    if (sketch) return drawing ? step.button : 'finish'
    if (drawing) return freeSketch().length ? 'edit' : 'sketch'
    return step.button
  }, [step, sketch, doc, point])
  const tool_ = (id: string, text: string, desc: string, on: () => void, o: Partial<ToolProps> = {}) => <Tool id={id} text={text} desc={desc} on={on} glow={glow === id} {...o} />
  const draw_ = (id: DrawTool, text: string, desc: string, o: Partial<ToolProps> = {}) => tool_(id, text, desc, () => setTool(id), { active: tool === id, ...o })

  const errs = (id: string) => built.errors.filter((e) => e.featureId === id)
  const looseSketches = useMemo(() => active(doc).filter((f) => isSketch(f) && (!used.has(f.id) || f.id === selId || (sel && needs(sel).includes(f.id)))), [doc, selId])
  const order = [...LEVELS.flatMap((l) => l.ids.flatMap((i) => TASKS.filter((t) => t.id === i))), ...TASKS.filter((t) => !levelOf(t.id)), ...ASM], nextTask = order[order.findIndex((t) => t.id === taskId) + 1]
  const loose = doc.filter(isSketch).filter((f) => info(f.geo).state.dof > 0).map((f) => f.name)
  const pickedEdges = useMemo(() => (sel && (sel.type === 'fillet' || sel.type === 'chamfer') ? [] : edges), [edges, sel])
  const showAll = more || !task || task.level !== '기본'
  const size = built.metrics?.size, planes = useMemo((): PlaneView[] => {
    const r = Math.max(28, ...(size ?? [40]).map((v) => v * 0.68)), mid = (p: PlaneName): [number, number] => { if (!built.metrics) return [0, 0]; const { min, size } = built.metrics; return [FRAMES[p].x, FRAMES[p].y].map((v) => v.reduce((n, k, i) => n + k * (min[i] + size[i] / 2), 0)) as [number, number] }
    const work = active(doc).flatMap((f): PlaneView[] => (f.type === 'plane' ? [{ id: f.id, name: f.name, ref: planeRef(f)!, c: mid(f.plane), r, on: f.id === selId }] : []))
    return choosing ? [...(Object.keys(FRAMES) as PlaneName[]).map((p): PlaneView => ({ name: `${p} 평면`, ref: { plane: p, offset: 0, dir: 1 }, c: [0, 0], r })), ...work] : work
  }, [doc, choosing, selId, size?.join()])
  const handle = useMemo((): Handle | null => {
    if (sketch || !sel || sel.type !== 'extrude' || sel.off || sel.to || (sel.op === 'cut' && sel.through) || asking || sel.ex?.distance) return null
    const sk = doc.find((f) => f.id === sel.sketchId)
    if (!isSketch(sk)) return null
    let r; try { const l = regions(sk.geo).regions; r = l.find((q) => sel.pick ? sel.pick.includes(q.key) : q.auto) } catch { return null }
    if (!r) return null
    const e = ends(sel, sk)
    return { id: sel.id, from: to3(sk.plane, e.end, ...r.inside), dir: FRAMES[sk.plane].n.map((v) => v * e.sign) as [number, number, number], value: sel.mid ? sel.distance / 2 : sel.distance }
  }, [doc, selId, sketch, asking])
  // 도면 읽기 과제는 오른쪽 창에도 치수 붙은 입체 도면을 보여 줍니다
  const [plan, setPlan] = useState<{ id: string; v: Views } | null>(null)
  useEffect(() => { if (ready !== true || task?.level !== '실전' || plan?.id === task.id) return; let on = true; cad.views(task.answer).then((v) => { if (on && v) setPlan({ id: task.id, v }) }, () => {}); return () => { on = false } }, [ready, task?.id])
  const openSheet = async () => {
    if (sheet) return setSheet(null)
    stopPlay(); setGraded(null); setNote(''); const my = ++asked.current
    const v = task && plan?.id === task.id ? plan.v : await cad.views(task ? task.answer : doc).catch(() => null)
    if (my !== asked.current) return
    if (v) { setSheet(v); record('drawing') } else setNote(task ? '도면을 만들지 못했습니다. 다시 눌러 주세요.' : '도면으로 만들 몸체가 아직 없습니다.')
  }
  const toggleGhost = () => {
    const on = !showGhost
    asked.current++; stopPlay(); setSheet(null); setGraded(null); setShowGhost(on); record('ghost', on); if (on) helped()
    setNote(on ? (built.mesh ? '정답을 주황색으로 겹쳤습니다. 주황색만 보이는 곳은 모자란 곳, 파란색만 보이는 곳은 남는 곳입니다.' : '정답을 주황색으로 보여 줍니다. 이 모양을 만들면 됩니다.') : '정답을 숨겼습니다.')
  }
  const replay = async () => {
    const list = active(doc), at = list.flatMap((f, i) => (['sketch', 'plane', 'param', 'material'].includes(f.type) ? [] : [i]))
    if (at.length < 2) return setNote('작업이 두 개 이상 있어야 만든 과정을 재생할 수 있습니다.')
    calm(); setCut(null); setNote('')
    await new Promise((q) => setTimeout(q, 30)) // 화면을 정리한 다음 시작합니다
    const my = ++playing.current; record('replay')
    for (const [k, i] of at.entries()) {
      const r = await cad.build(list.slice(0, i + 1)).catch(() => null)
      if (my !== playing.current) return
      setPlay({ i: k + 1, n: at.length, name: list[i].name, mesh: r?.mesh ?? null })
      await new Promise((q) => setTimeout(q, k === at.length - 1 ? 1600 : 1000))
      if (my !== playing.current) return
    }
    setPlay(null)
  }
  useEffect(() => stopPlay, [doc, taskId, selId, sketchId, dialog])
  const gallery = shelf && <Gallery now={task || asm ? taskId : 'free'} done={done} onClose={() => setShelf(false)} onPick={(id) => { setShelf(false); switchTask(id) }} />
  const picker = <><button className="shelf-open" onClick={() => { calm(); setShelf(true) }}>과제 모음 보기</button><select className="task" aria-label="과제" value={task || asm ? taskId : 'free'} onChange={(e) => switchTask(e.target.value)}>
    {[...LEVELS.map((l) => ({ name: `레벨 ${l.lv}. ${l.name}`, l: l.ids.flatMap((i) => TASKS.filter((t) => t.id === i)) })), { name: '설계 변경', l: TASKS.filter((t) => !levelOf(t.id)) }].map((g) => <optgroup key={g.name} label={g.name}>{g.l.map((t) => <option key={t.id} value={t.id}>{done.includes(t.id) ? '✓ ' : ''}{label(t)}</option>)}</optgroup>)}
    <optgroup label="조립">{ASM.map((t) => <option key={t.id} value={t.id}>{done.includes(t.id) ? '✓ ' : ''}{bare(t.title)}</option>)}</optgroup><option value="free">자유 연습</option></select></>

  // ---------- 메뉴 ----------
  const suppress = (f: Feature) => { patch(f.id, { off: f.off ? undefined : true }); record('feature.suppress', !f.off) }
  const endAt = doc.findIndex((f) => f.type === 'end')
  const rollTo = (id: string | null) => { const rest = doc.filter((f) => f.type !== 'end'), i = rest.findIndex((f) => f.id === id); commit(id === null || i >= rest.length - 1 ? rest : [...rest.slice(0, i + 1), { id: uid(), type: 'end', name: '부품 끝' }, ...rest.slice(i + 1)]); setSelId(null); record('rollback', id !== null) }
  const shift = (id: string, by: -1 | 1) => { const n = move(doc, id, by); if (n) { commit(n); record('feature.move') } else setNote('이 작업은 앞의 작업을 바탕으로 만들어져서 순서를 바꿀 수 없습니다.') }
  const nodeMenu = (f: Feature): MenuItem[] => [
    ...(isSketch(f) ? [{ text: '스케치 편집', on: () => editSketch(f.id) }] : [{ text: '특성 고치기', on: () => { setSelId(f.id); setAsking(null) } }]), ...(f.type === 'plane' ? [{ text: '이 평면에 스케치', on: () => openSketch(planeRef(f)!) }] : []),
    { text: '이름 바꾸기', on: () => setRenaming(f.id) }, { text: f.off ? '억제 풀기' : '억제 (잠시 빼기)', on: () => suppress(f) }, null,
    { text: '위로 옮기기', on: () => shift(f.id, -1) }, { text: '아래로 옮기기', on: () => shift(f.id, 1) }, { text: '여기까지만 보기 (부품 끝)', on: () => rollTo(f.id) }, ...(endAt >= 0 ? [{ text: '끝까지 모두 보기', on: () => rollTo(null) }] : []), null,
    { text: '지우기', hot: 'Delete', on: () => removeFeature(f.id) }]
  const sketchMenu = (): MenuItem[] => [
    ...(tool !== 'select' ? [{ text: '도구 끝내기', hot: 'Esc', on: () => setTool('select') }] : []), { text: '선', hot: 'L', on: () => setTool('line') }, { text: '직사각형', hot: 'R', on: () => setTool('rect') }, { text: '원', hot: 'C', on: () => setTool('circle') }, { text: '치수', hot: 'D', on: () => setTool('dim') }, { text: '자르기', hot: 'T', on: () => setTool('trim') }, null,
    { text: '보조선으로 바꾸기', hot: 'X', off: !ents.length, on: toggleAux }, { text: '고른 것 지우기', hot: 'Delete', off: !ents.length, on: removeEnts }, { text: allMarks ? '구속 기호 숨기기' : '구속 기호 모두 보기', hot: allMarks ? 'F9' : 'F8', on: () => setAllMarks(!allMarks) }, null, { text: '스케치 마무리', on: finishSketch }, { text: '마무리하고 돌출', hot: 'E', on: () => addFeature('extrude') }]
  const viewMenu = (): MenuItem[] => [
    { text: picked ? '이 면에 스케치' : '2D 스케치', hot: 'S', on: clickSketch }, { text: '돌출', hot: 'E', on: () => addFeature('extrude') }, { text: '회전', hot: 'R', on: () => addFeature('revolve') }, ...(picked ? [{ text: '여기에 구멍', hot: 'H', on: addHole }, { text: '이 면을 열고 쉘', on: addShell }, { text: '이 면에서 띄운 작업평면', on: clickPlane }] : []), ...(edges.length ? [{ text: `모서리 ${edges.length}개 모깎기`, hot: 'F', on: () => addEdge('fillet') }, { text: `모서리 ${edges.length}개 모따기`, on: () => addEdge('chamfer') }] : []), null,
    { text: '측정', hot: 'M', on: toggleMeasure }, { text: cut ? '단면 보기 끝내기' : '단면 보기', on: toggleCut }, { text: '처음 각도로 보기', hot: 'F6', on: goHome }, { text: '실행 취소', hot: 'Ctrl+Z', off: !hist.past.length, on: () => travel('undo') }]

  const planeCards = (Object.keys(FRAMES) as PlaneName[]).map((p) => <button key={p} data-testid={`plane-${p}`} className={`plane${step && 'sketch' in step.need && step.need.sketch === p ? ' glow' : ''}`} onClick={() => choose({ plane: p, offset: 0, dir: 1 })}>
    <svg viewBox="0 0 40 34" aria-hidden><path d="M20 2 37 11 20 20 3 11Z" className={p === 'XY' ? 'f' : ''} /><path d="M3 11 20 20V33L3 24Z" className={p === 'XZ' ? 'f' : ''} /><path d="M37 11 20 20V33L37 24Z" className={p === 'YZ' ? 'f' : ''} /></svg>
    <span>{FRAMES[p].label}</span></button>)
  const mat = doc.find((f) => f.type === 'material'), density = mat ? MATERIALS[mat.name] : undefined
  const panel = () => {
    if (sketch) return <SketchPanel key={sketch.id} sketch={sketch} sel={ents} onSel={setEnts} onGeo={onGeo} onDim={onDim} warn={warn} />
    if (choosing) return <><h2>{choosing === 'plane' ? '어느 평면에서 띄울까요?' : '어디에 그릴까요?'}</h2><p className="sub">평면 하나를 고르세요. 3D 화면에서 주황색 평면이나 몸체의 평평한 면을 클릭해도 됩니다.</p>
      {planeCards}{doc.filter((f) => f.type === 'plane').map((f) => <button key={f.id} className="plane" onClick={() => choose(planeRef(f)!)}><Icon n="plane" s={34} /><span>{f.name}</span></button>)}
      <button className="link" onClick={() => setChoosing(false)}>취소</button></>
    if (sel) return <Panel key={sel.id} doc={doc} f={sel} errors={errs(sel.id)} glow={glow} asking={asking === sel.id} patch={(p, k) => patch(sel.id, p, k)} onEdit={() => editSketch(sel.id)} onAsk={() => { setAsking(sel.id); setNote('') }} onSelect={(id) => { setSelId(id); setAsking(null) }} onRemove={() => removeFeature(sel.id)} />
    const m = built.metrics, r = (v: number) => Math.round(v * 100) / 100
    return <><h2>부품 정보</h2>{m ? <dl>
      <dt>크기</dt><dd>{m.size.map(r).join(' × ')} mm</dd>
      <dt>부피</dt><dd>{(m.volume / 1000).toFixed(2)} cm³</dd><dt>겉넓이</dt><dd>{(m.area / 100).toFixed(2)} cm²</dd>
      <dt>재질</dt><dd><select aria-label="재질" value={mat?.name ?? ''} onChange={(e) => { const v = e.target.value, rest = doc.filter((f) => f.type !== 'material'); commit(v ? [...rest, { id: 'material', type: 'material', name: v }] : rest); record('material', v) }}><option value="">고르지 않음</option>{Object.keys(MATERIALS).map((k) => <option key={k}>{k}</option>)}</select></dd>
      {density !== undefined && <><dt>질량</dt><dd data-testid="mass">{((m.volume / 1000) * density).toFixed(1)} g</dd></>}
      <dt><button className="link" onClick={() => setCom(!com)}>{com ? '무게중심 숨기기' : '무게중심 보기'}</button></dt><dd>{m.com.map(r).join(', ')}</dd></dl>
      : <p className="empty">아직 입체가 없습니다. [2D 스케치]부터 시작하세요.</p>}
      {m && <p className="sub">모형 트리에서 항목을 누르면 치수를 바꿀 수 있습니다. 오른쪽 버튼을 누르면 억제, 순서 바꾸기, 되돌려 보기가 있습니다.</p>}</>
  }

  const cover = over?.k === 'intro' ? <Intro onStart={() => { setCoach((c) => ({ ...c, seen: true, lv: 1, tried: [], tip: '', goal: LEVELS[0].trick })); setOver({ k: 'level', lv: 1, task: LEVELS[0].ids[0] }) }} onTest={startTest} onPick={(lv) => startAt(lv)} onClose={() => { setCoach((c) => ({ ...c, seen: true })); setOver(null) }} />
    : over?.k === 'level' ? <LevelIntro lv={over.lv} place={over.place} busy={over.busy} goal={over.place ? over.place.goal : ''} task={over.task} onClose={() => setOver(null)} onGo={() => startQuest(over.task, 'learn', { guide: over.lv === 1 && !coach.notes.some((n) => n.stage === '점검') })} />
    : over?.k === 'review' ? <ReviewSheet key={over.task} {...over} off={!coachOn} onStay={() => setOver(null)} onNext={nextQuest} />
    : over?.k === 'notes' ? <Notes notes={coach.notes} goal={coach.goal} tries={list<Try>('dd.tries', (q) => !!q.tally && Array.isArray(q.steps) && Array.isArray(q.moments) && TASKS.some((t) => t.id === q.task))} onClose={() => setOver(null)} /> : null

  if (ready !== true) return <>{cover}<div className="boot">{ready === false ? <><b>CAD 엔진을 불러오는 중입니다</b><span>처음 한 번은 몇 초 걸립니다.</span></>
    : <><b>CAD 엔진을 불러오지 못했습니다</b><span>{ready}</span><button onClick={() => location.reload()}>다시 불러오기</button></>}</div></>

  if (asm) return <>{cover}{gallery}<Assembly key={asm.id} task={asm} picker={picker} record={record} blocked={shelf || !!over} saved={list(`dd.asm.${asm.id}`, (c) => !!c.move && !!c.to)} save={(l) => save(`dd.asm.${asm.id}`, l)} download={download}
    savedParts={list('dd.asmparts', (q) => isPart(q) && !!q.start && typeof q.id === 'string')} saveParts={(p) => save('dd.asmparts', p)}
    library={asm.free ? [{ group: '내 부품', items: list('dd.parts', isPart) }, { group: '과제에서 만든 것', items: [...TASKS.map((t) => ({ name: t.title.replace(/^\d+\. /, ''), doc: load<Doc>(`dd.doc.${t.id}`, []) })), { name: '자유 연습', doc: load<Doc>('dd.doc.free', []) }].filter((q) => Array.isArray(q.doc) && q.doc.length > 1) }, { group: '기본 부품', items: STANDARD }] : []}
    next={nextTask && <button className="primary" onClick={() => switchTask(nextTask.id)}>다음 과제</button>}
    onPass={() => { if (!done.includes(asm.id)) { const d = [...done, asm.id]; setDone(d); save('dd.done', d) } }} /></>

  // 쓰인 스케치는 그것을 쓴 작업 아래로 들어갑니다 (CAD 모형 트리의 관례)
  const owner = new Map<string, string>()
  for (const f of doc) if (['extrude', 'revolve', 'loft', 'sweep'].includes(f.type)) for (const id of needs(f)) if (!owner.has(id)) owner.set(id, f.id)
  const lastFree = freeSketch().at(-1), live = new Set(active(doc).map((f) => f.id))
  const small = (f: Feature) => f.off ? '억제됨' : f.type === 'sketch' ? f.plane : f.type === 'extrude' ? (f.op === 'cut' && f.through ? '관통' : f.to ? '면까지' : `${Math.round(f.distance * 100) / 100} mm`) : f.type === 'revolve' ? `${f.angle}°` : f.type === 'pattern' ? `${f.kind === 'rect' ? f.nx * f.ny : f.n}개` : f.type === 'hole' ? f.size ?? `Ø${f.d}` : f.type === 'shell' ? `${f.t} mm` : f.type === 'plane' ? `${Math.round(f.offset * 100) / 100}` : f.type === 'fillet' || f.type === 'chamfer' ? `${f.size} mm` : ''
  const node = (f: Feature) => renaming === f.id ? <input className="node" autoFocus aria-label="새 이름" defaultValue={f.name} onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = f.name; e.currentTarget.blur() } }} onBlur={(e) => { const t = e.target.value.trim(); setRenaming(null); if (t && t !== f.name) patch(f.id, { name: t }) }} />
    : <button className={`node ${selId === f.id ? 'on ' : ''}${errs(f.id).length ? 'bad ' : ''}${live.has(f.id) ? '' : 'off '}${glow === 'edit' && f === lastFree && selId !== f.id ? 'glow' : ''}`} title={errs(f.id).map((e) => ERRORS[e.code]).join(' ') || undefined}
      onClick={() => { if (sketch) finishSketch(); setSelId(selId === f.id && !sketch ? null : f.id); setChoosing(false); setAsking(null); setPicked(null) }} onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items: nodeMenu(f) }) }}
      onDoubleClick={() => { if (isSketch(f)) editSketch(f.id) }}>
      <Icon n={iconOf(f)} s={18} /><span>{f.name}</span><small>{small(f)}</small></button>
  const title = task?.title ?? '자유 연습', tree = doc.filter((f) => !owner.has(f.id) && f.type !== 'param' && f.type !== 'material')
  const con_ = (t: GeoType) => tool_(`k:${t}`, CON[t].name, `${CON[t].desc} ${CON[t].pick}`, () => constrain(t), { active: tool === `k:${t}`, tiny: true })
  const measured = meas && built.mesh ? measure3(built.mesh, meas) : [], c = cut && built.metrics ? (() => { const N = FRAMES[cut.plane].n, k = N.findIndex((v) => v), a = built.metrics!.min[k] * N[k], b = (built.metrics!.min[k] + built.metrics!.size[k]) * N[k]; return { lo: Math.min(a, b), hi: Math.max(a, b) } })() : null
  const st = sketch && info(sketch.geo).state

  return <>{cover}<div className="app">
    <header className="bar">
      <TitleBar title={task ? label(task) : title} undo={hist.past.length ? () => travel('undo') : undefined} redo={hist.next.length ? () => travel('redo') : undefined}>
        <button onClick={saveMine}>내 부품에 보관</button><button onClick={saveStep}>STEP 저장</button>{task && <button onClick={() => fileRef.current!.click()}>Inventor STEP 비교</button>}
        <button onClick={() => download(new Blob([JSON.stringify({ task: taskId, doc, metrics: built.metrics, errors: built.errors, log: log.current, tries: load('dd.tries', []), journal: journal.current }, null, 1)], { type: 'application/json' }), '디딤돌_기록.json')}>조작 기록 저장</button>
        <button disabled={!doc.length} onClick={() => { commit(normalize(task?.start ?? [])); calm(); setSketchId(null); setSelId(null); setPicked(null); setCut(null); record('reset') }}>처음부터 다시</button><button onClick={() => setDialog('help')}>단축키</button>
        <input ref={fileRef} type="file" accept=".stp,.step" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) compareStep(f) }} /></TitleBar>
      <Tabs tabs={[{ text: '3D 모형', active: !sketch, on: finishSketch }, { text: '스케치', active: !!sketch, on: () => { if (isSketch(sel)) editSketch(sel.id); else clickSketch() } }]} />
      {sketch ? <div className="ribbon" role="toolbar" aria-label="스케치 도구">
        <Group name="선택">{draw_('select', '선택', '도형을 고르거나 끌어 움직입니다. 보라색(미정)만 움직입니다.', { hot: 'Esc' })}</Group>
        <Group name="작성">{draw_('line', '선', '꼭짓점을 이어 그립니다. 시작점에서 끝내야 덩어리로 만들 수 있습니다.', { hot: 'L' })}
          {draw_('circle', '원', '중심을 찍고 바깥으로 벌립니다.', { hot: 'C' })}{draw_('rect', '직사각형', '마주 보는 두 모서리를 찍습니다.', { hot: 'R' })}
          <Stack>{showAll && draw_('rectC', '중심 사각형', '한가운데를 먼저 찍습니다. 원점을 가운데로 두고 싶을 때 씁니다.', { small: true })}{draw_('slot', '슬롯', '양 끝이 둥근 긴 구멍 모양입니다.', { small: true })}
            {draw_('poly', '폴리곤', '육각형 같은 정다각형입니다. 변의 수를 바꿀 수 있습니다.', { small: true })}</Stack>
          {showAll && <Stack>{draw_('arcT', '접선 호', '이미 그린 선의 끝에서 매끄럽게 이어지는 호를 그립니다.', { small: true, hot: 'A' })}{draw_('arc3', '3점 호', '시작점, 끝점, 지나는 점으로 그립니다.', { small: true })}{draw_('arcC', '중심 호', '중심, 시작점, 끝점으로 그립니다.', { small: true })}</Stack>}
          {showAll && draw_('project', '형상 투영', '이미 만든 몸체의 모서리를 스케치 선으로 가져옵니다. 치수의 기준으로 쓰기 좋습니다.')}</Group>
        <Group name="치수">{draw_('dim', '치수', '길이, 거리, 각도, 지름을 숫자로 정합니다. 선이나 원을 고르고 숫자를 놓을 자리를 클릭하세요.', { hot: 'D' })}</Group>
        {showAll ? <><Group name="구속조건"><div className="cons-grid">{(['co', 'col', 'conc', 'fix', 'par', 'perp', 'hor', 'ver', 'tan', 'sym', 'eq', 'mid'] as GeoType[]).map((t) => <span key={t}>{con_(t)}</span>)}</div></Group>
          <Group name="수정"><Stack>{draw_('trim', '자르기', '만나는 선까지 남는 토막을 지웁니다.', { small: true, hot: 'T' })}{draw_('extend', '연장', '선을 다음 선까지 늘립니다.', { small: true })}{draw_('offset', '간격띄우기', '모양 전체를 같은 거리만큼 띄운 사본을 만듭니다.', { small: true, hot: 'O' })}</Stack>
            <Stack>{tool_('round', '모깎기', '두 선이 만나는 꼭짓점을 둥글게 합니다.', () => setTool('round'), { small: true, active: tool === 'round', hot: 'F' })}{tool_('mirror2', '대칭', '고른 선을 기준선 건너편에 복사합니다.', () => setTool('mirror2'), { small: true, active: tool === 'mirror2' })}{tool_('aux', '보조선', '고른 선을 보조선(점선)으로 바꿉니다. 보조선은 돌출에서 빠집니다.', toggleAux, { small: true, hot: 'X' })}</Stack></Group>
          <Group name="보기"><Stack>{tool_('marks', '구속 기호', '걸려 있는 구속을 모두 보여 줍니다.', () => setAllMarks(!allMarks), { small: true, active: allMarks, hot: 'F8' })}{tool_('dofs', '자유도', '아직 움직일 수 있는 방향을 화살표로 보여 줍니다.', () => setArrows(!arrows), { small: true, active: arrows })}</Stack></Group></>
          : <Group name="더 보기">{tool_('more', '기능 펼치기', '구속조건, 자르기, 호, 투영 같은 나머지 도구를 보여 줍니다.', () => { setMore(true); save('dd.more', true) })}</Group>}
        <Group name="눈금"><label className="snap">눈금 맞춤<select value={snap} onChange={(e) => setSnap(Number(e.target.value))}><option value={5}>5 mm</option><option value={1}>1 mm</option><option value={0.5}>0.5 mm</option><option value={0}>끄기</option></select></label></Group>
        <Group name="종료">{tool_('finish', '스케치 마무리', '그림을 끝내고 3D 모형으로 돌아갑니다.', finishSketch)}</Group>
      </div> : <div className="ribbon" role="toolbar" aria-label="모형 도구">
        <Group name="스케치">{tool_('sketch', '2D 스케치', '평면이나 몸체의 평평한 면에 그림을 그리기 시작합니다. 모든 모양의 출발점입니다.', clickSketch, { active: choosing === 'sketch', hot: 'S' })}</Group>
        <Group name="작성">{tool_('extrude', '돌출', '그림에 두께를 줘서 덩어리로 만듭니다.', () => addFeature('extrude'), { hot: 'E' })}
          {tool_('revolve', '회전', '반쪽 단면을 축 둘레로 돌려 둥근 부품을 만듭니다.', () => addFeature('revolve'), { hot: 'R' })}
          {tool_('cut', '잘라내기', '그림 모양대로 몸체를 파냅니다. Inventor에서는 돌출 안의 [잘라내기] 선택입니다.', () => addFeature('cut'))}
          {showAll && <Stack>{tool_('sweep', '스윕', '단면이 경로를 따라가며 만드는 모양입니다. 굽은 손잡이나 파이프에 씁니다.', () => addTwo('sweep'), { small: true })}{tool_('loft', '로프트', '떨어진 두 단면을 이어 모양이 점점 변하는 덩어리를 만듭니다.', () => addTwo('loft'), { small: true })}</Stack>}</Group>
        {showAll ? <><Group name="수정">{tool_('hole', '구멍', '면을 클릭한 자리에 바로 구멍을 뚫습니다. 볼트 규격, 자리파기, 나사 구멍을 고를 수 있습니다.', addHole, { hot: 'H' })}
          {tool_('fillet', '모깎기', '모서리를 둥글게 깎습니다. 3D에서 모서리를 먼저 클릭하면 그것만 깎습니다.', () => addEdge('fillet'), { hot: 'F' })}
          {tool_('chamfer', '모따기', '모서리를 비스듬히 깎습니다.', () => addEdge('chamfer'))}
          {tool_('shell', '쉘', '속을 파내 일정한 두께의 껍데기로 만듭니다. 컵이나 상자에 씁니다.', addShell)}</Group>
          <Group name="작업 피처">{tool_('plane', '작업평면', '면이나 원점 평면에서 떨어진 곳에 새 그림판을 만듭니다.', clickPlane, { active: choosing === 'plane' })}</Group>
          <Group name="패턴"><Stack>{tool_('rectPattern', '직사각형 패턴', '작업을 일정한 간격으로 가로세로 복사합니다.', () => addCopy('rect'), { small: true })}
            {tool_('circPattern', '원형 패턴', '작업을 중심 둘레로 같은 각도마다 복사합니다.', () => addCopy('circ'), { small: true })}
            {tool_('mirror', '미러', '거울에 비친 것처럼 반대쪽에 복사합니다.', () => addCopy('mirror'), { small: true })}</Stack></Group></>
          : <Group name="더 보기">{tool_('more', '기능 펼치기', '모깎기, 모따기, 구멍, 쉘, 스윕, 작업평면, 패턴, 미러를 보여 줍니다.', () => { setMore(true); save('dd.more', true) })}</Group>}
        <Group name="검사">{task && tool_('submit', '채점', '정답과 크기, 부피, 위치를 비교합니다.', submit)}
          <Stack>{tool_('drawing', '도면', '세 방향에서 본 그림, 단면도, 치수가 붙은 입체 도면을 봅니다. 다시 누르면 닫힙니다.', openSheet, { small: true, active: !!sheet })}
            {task && !testing && tool_('ghost', '정답 겹치기', '정답을 주황색으로 겹쳐 봅니다.', toggleGhost, { small: true, active: showGhost })}</Stack>
          <Stack>{tool_('measure', '측정', '면과 모서리를 클릭해 길이, 지름, 거리, 각도를 잽니다.', toggleMeasure, { small: true, active: !!meas, hot: 'M' })}{tool_('section', '단면 보기', '부품을 잘라 속을 들여다봅니다. 부품 자체는 바뀌지 않습니다.', toggleCut, { small: true, active: !!cut })}{showAll && tool_('param', '매개변수', '숫자에 이름을 붙이고 식으로 연결합니다.', () => setDialog('params'), { small: true })}</Stack></Group>
      </div>}
    </header>

    <aside className="left">
      <section className="browser"><h2>모형</h2>
        <div className="node root"><Icon n="part" s={18} />{title.replace(/^\d+\. /, '')}</div>
        <details className="origin"><summary>원점</summary>{(Object.keys(FRAMES) as PlaneName[]).map((p) => <button key={p} className="node" title="이 평면에 스케치 시작" disabled={!!sketch} onClick={() => openSketch({ plane: p, offset: 0, dir: 1 })}><Icon n="plane" s={17} />{p} 평면</button>)}</details>
        <ol className="tree">{tree.map((f) => f.type === 'end' ? <li key={f.id}><button className="node endmark live" title="아래 작업까지 모두 다시 봅니다" onClick={() => rollTo(null)}><Icon n="end" s={14} />부품 끝<small>모두 보기</small></button></li>
          : <li key={f.id}>{node(f)}{(() => { const k = doc.filter((q) => owner.get(q.id) === f.id); return k.length > 0 && <ol>{k.map((q) => <li key={q.id}>{node(q)}</li>)}</ol> })()}</li>)}</ol>
        {doc.length > 2 && !sketch && <button className="link replay-go" onClick={() => (play ? stopPlay() : replay())}>{play ? '재생 멈추기' : '만든 과정 재생'}</button>}
        {endAt < 0 && <div className="node endmark"><Icon n="end" s={14} />부품 끝</div>}</section>
      <section className="props"><div className="ptab">특성</div>{panel()}</section>
    </aside>

    <main>
      <Viewer mesh={play ? play.mesh : cut && cutMesh ? cutMesh : built.mesh} cap={cut && cutMesh ? cap : null} ghost={showGhost ? target : null} base={built.mesh} sketches={looseSketches} picked={picked} fitKey={taskId} grow={grow} edges={pickedEdges} planes={planes} onPlane={choosing ? (p) => choose(p.ref) : undefined}
        picks={meas ?? undefined} onMeasure={meas && !cut ? (p) => setMeas(p ? (meas.length === 1 && !(meas[0].kind === p.kind && meas[0].i === p.i) ? [...meas, p] : [p]) : []) : undefined} com={com && built.metrics ? built.metrics.com : null}
        handle={handle} onHandle={(v) => sel && patch(sel.id, { distance: sel.type === 'extrude' && sel.mid ? v * 2 : v } as Partial<Feature>, 'dist')} onMenu={(x, y) => setMenu({ x, y, items: viewMenu() })}
        onEdge={choosing || asking || cut ? undefined : (m) => { setPicked(null); setSelId(null); const n = edges.some((q) => q.join() === m.join()) ? edges.filter((q) => q.join() !== m.join()) : [...edges, m]; setEdges(n); setNote(n.length ? `모서리 ${n.length}개를 골랐습니다. 더 고르거나 [모깎기], [모따기]를 누르세요.` : ''); if (n.length && !showAll) setMore(true) }}
        onPick={(f, why) => {
          if (cut) return setNote('단면을 보는 동안에는 면을 고를 수 없습니다. [단면 보기]를 다시 눌러 끝내세요.')
          if (asking && f) { const q = doc.find((k) => k.id === asking), s = q && 'sketchId' in q ? doc.find((k) => k.id === q.sketchId) : null
            if (isSketch(s ?? null) && ((s as SketchFeature).plane !== f.plane || Math.abs((s as SketchFeature).offset - f.offset) < 1e-6)) return setNote(ERRORS.TO_BAD)
            const i = doc.findIndex((k) => k.id === asking); patch(asking, { to: linkOf(doc.slice(0, i), { plane: f.plane, offset: f.offset, dir: f.dir }), mid: false, back: undefined } as Partial<Feature>); setAsking(null); record('extrude.to'); return }
          setPicked(f); setEdges([])
          if (f) { if (choosing) choose(f); else { setSelId(null); if (!showAll) setMore(true); setNote('면을 골랐습니다. [2D 스케치]로 이 면에 그리거나, [구멍]으로 이 자리에 뚫거나, [쉘]로 이 면을 열 수 있습니다.') } }
          else setNote(why === 'curved' ? '둥근 면에는 스케치할 수 없습니다. 평평한 면을 고르세요.' : why === 'slanted' ? '기울어진 면은 아직 지원하지 않습니다.' : '')
        }} />
      {sketch && <Sketcher blocked={!!dialog || shelf || !!sheet || !!over} sketch={sketch} mesh={backMesh} before={before} tool={tool} snap={snap} sides={sides} sel={ents} onSel={setEnts} warn={warn} allMarks={allMarks} arrows={arrows} newName={() => { const h = names(doc); let i = 0; while (Object.hasOwn(h, `d${i}`)) i++; return `d${i}` }}
        onGeo={onGeo} onDim={onDim} say={say} onIdleEsc={() => { if (tool === 'select') setEnts([]); setTool('select') }} onMenu={(x, y) => setMenu({ x, y, items: sketchMenu() })} />}
      {sketch && <p className="tip">{tool.startsWith('k:') ? `[${CON[tool.slice(2) as GeoType].name}] ${CON[tool.slice(2) as GeoType].pick}` : TIPS[tool]}{tool === 'poly' && <label> · 변 <input type="number" aria-label="그릴 변의 수" min={3} max={24} value={sides} onChange={(e) => setSides(Math.min(24, Math.max(3, Math.round(Number(e.target.value)) || 3)))} /></label>}</p>}
      {meas && !sketch && <section className="float" data-testid="measured"><header><b>측정</b><button className="link" onClick={() => setMeas(null)}>닫기</button></header>{cut ? <p>단면을 보는 동안에는 잴 수 없습니다.</p> : measured.length ? <dl>{measured.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : <p>면이나 모서리를 클릭하세요. 하나 더 클릭하면 둘 사이의 거리와 각도를 잽니다.</p>}</section>}
      {cut && c && !sketch && <section className="float" data-testid="cutter"><header><b>단면 보기</b><button className="link" onClick={() => setCut(null)}>닫기</button></header>
        <label>자르는 방향<select aria-label="자르는 방향" value={cut.plane} onChange={(e) => { const p = e.target.value as PlaneName, N = FRAMES[p].n, m = built.metrics!; setCut({ plane: p, flip: false, at: N.reduce((n, v, i) => n + v * (m.min[i] + m.size[i] / 2), 0) }) }}><option value="XZ">앞에서</option><option value="YZ">옆에서</option><option value="XY">위에서</option></select></label>
        <input type="range" aria-label="자르는 위치" min={c.lo + 0.01} max={c.hi - 0.01} step={(c.hi - c.lo) / 200} value={cut.at} onChange={(e) => setCut({ ...cut, at: Number(e.target.value) })} /><button onClick={() => setCut({ ...cut, flip: !cut.flip })}>반대쪽 보기</button></section>}
      {play && <div className="replay" role="status" onClick={stopPlay}><div><b>{play.i} / {play.n}</b><span>{play.name}</span><button onClick={stopPlay}>그만 보기</button></div></div>}
      {gallery}
      {sheet && <DrawingSheet v={sheet} dims={task?.draw} notes={task?.dims ?? []} title={(task?.title ?? '자유 연습').replace(/^\d+\. /, '')} start={task?.level === '실전' ? 'iso' : 'three'} onClose={() => setSheet(null)} />}
      {busy && <span className="busy">계산 중</span>}
      {note && <div className={graded ? 'note up' : 'note'} role="status">{note}<button className="link" onClick={() => { setNote(''); setWarn([]) }}>닫기</button></div>}
      {graded && <div key={shown.current} data-n={shown.current} className={`result ${graded.result.pass ? 'pass' : 'fail'}`} role="status" data-testid="result">
        <b>{graded.from === 'step' ? (graded.result.pass ? '올린 STEP 파일이 정답과 같습니다' : '올린 STEP 파일이 정답과 다릅니다') : graded.result.pass ? '통과했습니다' : '아직 다릅니다'}</b>
        {graded.result.pass ? <p>크기, 부피, 겉넓이, 위치가 모두 맞습니다.{graded.from === 'app' && guideOn && steps.length > 0 && ' 다음에는 단계 안내를 끄고 해 보세요.'}{graded.from === 'app' && loose.length > 0 && ` 다만 ${loose.join(', ')}에 확정하지 않은 치수가 있습니다. 실무에서는 모두 검은색으로 만들고 끝냅니다.`}</p> : <>{gradeLines(graded.result).map((l) => <p key={l}>{l}</p>)}{graded.from === 'app' && loose.length > 0 && <p>{loose.join(', ')}에 확정하지 않은 치수(보라색)가 있습니다. 구속을 걸 때 조금 밀렸을 수 있으니 도면 숫자와 맞는지 보세요.</p>}</>}
        <div>{graded.result.pass && graded.from === 'app' && (quest ? <button className="primary" data-testid="go-on" onClick={goOn}>{testing ? '계속하기' : '다음 과제'}</button> : nextTask && <button className="primary" onClick={() => switchTask(nextTask.id)}>다음 과제</button>)}<button className="link" onClick={() => setGraded(null)}>닫기</button></div></div>}
    </main>

    <aside className="right">
      {quest ? <Quest st={coach} run={quest} busy={asking2} on={coachOn} err={askErr} onAsk={question} onGiveUp={giveUp} onGo={goOn} onNotes={() => setOver({ k: 'notes' })} />
        : <div className="quest"><button className="primary quest-off" data-testid="coach-go" onClick={coach.run && !coach.run.passed ? resume : goOn}>{coach.run && !coach.run.passed ? '하던 퀘스트로 돌아가기' : coach.lv ? `레벨 ${coach.lv} 이어서 하기` : '코치와 시작하기'}</button><button className="link" onClick={() => setOver({ k: 'intro' })}>사용 방법과 시작 레벨 고르기</button></div>}
      <h2>과제</h2>
      {picker}
      {task ? <>
        <p className="goal">{testing ? '이 부품을 만들어 보세요. 순서는 마음대로입니다.' : task.goal}</p>
        {task.level === '실전' ? <button className="target plan" aria-label="도면 크게 보기" title="누르면 크게 보입니다" onClick={openSheet}>{plan?.id === task.id && <><Pictorial v={plan.v} /><span>도면 열기</span></>}</button> : <div className="target">{target && <Viewer mini mesh={target} fitKey={task.id} />}</div>}
        <ul className="dims">{task.dims.map((d) => <li key={d}>{d}</li>)}</ul>
        {steps.length > 0 && !testing && <label className="check"><input type="checkbox" checked={guideOn} onChange={(e) => { const on = e.target.checked; record('guide', on); if (quest) { if (on) helped({ guide: true }); else setCoach((c) => (c.run ? { ...c, run: { ...c.run, guide: false } } : c)); return } setGuide(on); save('dd.guide', on) }} />단계 안내 보기{quest && !quest.passed && <small>(도움으로 셉니다)</small>}</label>}
        {guideOn && steps.length > 0 && <ol className="steps">{steps.map((s, i) => <li key={i} className={i < now ? 'done' : i === now ? 'now' : ''}>{i === now ? <>{s.text}<small>Inventor: {s.inventor}</small></> : s.inventor}</li>)}</ol>}
        {hints > 0 && <ul className="hints">{task.hints.slice(0, hints).map((h) => <li key={h}>{h}</li>)}</ul>}
        {hints < task.hints.length && !testing && <button className="link" onClick={() => { setHints(hints + 1); record('hint', hints + 1); helped() }}>힌트 보기 ({hints}/{task.hints.length})</button>}
      </> : <p className="goal">과제 없이 마음대로 만들어 보세요. 만든 부품은 STEP으로 저장해 Inventor에서 열 수 있습니다.</p>}
    </aside>

    <footer><span>{sketch ? `${sketch.name}${ents.length ? ` · ${ents.filter((e) => look(sketch.geo).has(e) || sketch.geo.con.some((k) => k.id === e)).length}개 고름` : ''}` : sel ? sel.name : '왼쪽 버튼 끌기: 회전 · 휠 누르고 끌기: 이동 · 휠: 확대 · 작업은 이 브라우저에만 저장됩니다'}</span><b data-testid="status" className={st?.dof ? 'free' : ''}>{st ? (st.dof ? `치수 ${st.dof}개 필요` : sketch!.geo.cur.length ? '완전 구속' : '빈 스케치') : built.errors.length ? `문제 ${built.errors.length}개` : '준비됨'}</b></footer>
    {menu && <Menu {...menu} onClose={() => setMenu(null)} />}
    {dialog === 'params' && <Params doc={doc} bad={built.errors.filter((e) => e.code === 'EXPR_BAD').map((e) => e.featureId)} onDoc={(d, k) => commit(d, k && `param${k}`)} onClose={() => setDialog(null)} />}
    {dialog === 'help' && <Help onClose={() => setDialog(null)} />}
  </div></>
}
