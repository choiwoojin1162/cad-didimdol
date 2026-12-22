import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { BuildResult, Doc, Entity, ExtrudeFeature, Feature, GradeResult, MeshData, PlaneName, RevolveFeature, SketchFeature } from './types.ts'
import { TASKS, type Step } from './tasks.ts'
import { cad } from './cad.ts'
import { ERRORS, gradeLines } from './messages.ts'
import { FRAMES } from './frames.ts'
import { Viewer, type PickedFace } from './Viewer.tsx'
import { Sketcher, type Tool } from './Sketcher.tsx'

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
  if ('draw' in n) return sks.flatMap((k) => k.entities).filter((e) => e.kind === n.draw && (e.kind !== 'line' || e.closed)).length >= n.count
  return doc.filter((f) => f.type === n.feature && f.op === n.op).length >= n.count
}

function Num({ label, value, onChange, min, focus }: { label: string; value: number; onChange: (n: number) => void; min?: number; focus?: boolean }) {
  const [text, setText] = useState(String(value))
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (Number(text) !== value) setText(String(value)) }, [value])
  useEffect(() => { if (focus) ref.current?.select() }, [])
  const n = Number(text), bad = text.trim() === '' || !Number.isFinite(n) || (min !== undefined && n <= min)
  return <label className="num"><span>{label}</span>
    <input ref={ref} inputMode="decimal" value={text} aria-invalid={bad}
      onChange={(e) => { setText(e.target.value); const v = Number(e.target.value); if (e.target.value.trim() !== '' && Number.isFinite(v) && (min === undefined || v > min)) onChange(v) }}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} onBlur={() => bad && setText(String(value))} /></label>
}

export function App() {
  const [ready, setReady] = useState<boolean | string>(false)
  const [taskId, setTaskId] = useState(() => load('dd.task', 'block'))
  const task = TASKS.find((t) => t.id === taskId) ?? null
  const [hist, setHist] = useState<{ past: Doc[]; doc: Doc; next: Doc[] }>(() => ({ past: [], doc: load(`dd.doc.${load('dd.task', 'block')}`, []), next: [] }))
  const doc = hist.doc
  const [built, setBuilt] = useState<BuildResult>({ mesh: null, metrics: null, errors: [] })
  const [busy, setBusy] = useState(false)
  const [sketchId, setSketchId] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [tool, setTool] = useState<Tool>('select')
  const [snap, setSnap] = useState(5)
  const [selId, setSelId] = useState<string | null>(null)
  const [entId, setEntId] = useState<string | null>(null)
  const [picked, setPicked] = useState<PickedFace | null>(null)
  const [guide, setGuide] = useState(() => load('dd.guide', true))
  const [showGhost, setShowGhost] = useState(false)
  const [target, setTarget] = useState<MeshData | null>(null)
  const [graded, setGraded] = useState<Graded>(null)
  const [hints, setHints] = useState(0)
  const [note, setNote] = useState('')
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
  const ticket = useRef(0)
  useEffect(() => {
    const my = ++ticket.current
    setBusy(true)
    cad.build(doc).then((r) => {
      if (my !== ticket.current) return
      setBuilt(r); setBusy(false)
    }, () => { if (my === ticket.current) { setBusy(false); setNote('형상을 계산하지 못했습니다. 실행 취소를 눌러 되돌려 보세요.') } })
    save(`dd.doc.${taskId}`, doc)
  }, [doc, taskId])
  useEffect(() => {
    let live = true
    setTarget(null)
    if (task) cad.build(task.answer).then((r) => live && setTarget(r.mesh), () => {})
    return () => { live = false }
  }, [taskId])
  const errKey = built.errors.map((e) => e.code).join()
  useEffect(() => { if (errKey) record('error', built.errors) }, [errKey])

  const commit = (next: Doc, key = '') => {
    const now = Date.now(), same = key !== '' && key === merge.current.key && now - merge.current.t < 1200
    merge.current = { key, t: now }
    setHist((h) => ({ past: same ? h.past : [...h.past.slice(-99), h.doc], doc: next, next: [] }))
    setGraded(null); setNote('')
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
  const clickSketch = () => { if (picked) openSketch(picked.plane, picked.offset, picked.dir); else { setChoosing(true); setSelId(null) } }
  const finishSketch = () => { setSketchId(null); setTool('select'); setEntId(null); record('sketch.finish', { entities: sketch?.entities.length }) }
  const used = new Set(doc.flatMap((f) => (f.type === 'sketch' ? [] : [f.sketchId])))
  const addFeature = (kind: 'extrude' | 'cut' | 'revolve') => {
    setChoosing(false)
    const base = sel?.type === 'sketch' ? sel : doc.filter((f): f is SketchFeature => f.type === 'sketch' && !used.has(f.id)).at(-1)
    if (!base) { setNote('먼저 스케치가 필요합니다. [스케치]를 눌러 평면에 그림을 그려 주세요.'); record('blocked', kind); return }
    if (kind === 'cut' && !built.mesh) { setNote(ERRORS.CUT_NO_BODY); record('blocked', 'CUT_NO_BODY'); return }
    const id = uid()
    const f: ExtrudeFeature | RevolveFeature = kind === 'revolve'
      ? { id, type: 'revolve', name: name('회전'), sketchId: base.id, op: 'add', axis: 'V', angle: 360 }
      : { id, type: 'extrude', name: name(kind === 'cut' ? '잘라내기' : '돌출'), sketchId: base.id, op: kind === 'cut' ? 'cut' : 'add', distance: 10, through: kind === 'cut', flip: false }
    commit([...doc, f]); setSelId(id); setPicked(null); record(`feature.${kind}`)
  }
  const removeFeature = (id: string) => {
    commit(doc.filter((f) => f.id !== id && !(f.type !== 'sketch' && f.sketchId === id)))
    if (id === sketchId) setSketchId(null)
    setSelId(null); setPicked(null); record('feature.delete')
  }
  const removeEntity = (id: string) => { if (sketch) { patch(sketch.id, { entities: sketch.entities.filter((e) => e.id !== id) }); setEntId(null); record('entity.delete') } }

  const switchTask = (id: string) => {
    setTaskId(id); save('dd.task', id)
    setHist({ past: [], doc: load(`dd.doc.${id}`, []), next: [] })
    setBuilt({ mesh: null, metrics: null, errors: [] })
    setSketchId(null); setSelId(null); setPicked(null); setChoosing(false); setGraded(null); setHints(0); setShowGhost(false); setNote('')
  }
  const finishGrade = (from: 'app' | 'step', result: GradeResult) => {
    setGraded({ from, result })
    record(from === 'app' ? 'grade' : 'grade.step', { pass: result.pass, hints, guide, checks: result.checks.map((c) => [c.key, c.ok]) })
    if (result.pass && task && from === 'app' && !done.includes(task.id)) { const d = [...done, task.id]; setDone(d); save('dd.done', d) }
  }
  const submit = async () => {
    if (!task) return
    setChoosing(false)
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
    if ((e.target as HTMLElement).matches('input,select,textarea')) return
    const z = e.key.toLowerCase()
    if ((e.ctrlKey || e.metaKey) && z === 'z') { e.preventDefault(); travel(e.shiftKey ? 'redo' : 'undo') }
    else if ((e.ctrlKey || e.metaKey) && z === 'y') { e.preventDefault(); travel('redo') }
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
    const drawing = ['rect', 'line', 'circle'].includes(step.button)
    if (sketch) return drawing ? step.button : 'finish'
    if (drawing) return doc.some((f) => f.type === 'sketch' && !used.has(f.id)) ? 'edit' : 'sketch'
    return step.button
  }, [step, sketch, doc])
  const btn = (id: string, text: string, on: () => void, o: { active?: boolean; off?: boolean; title?: string; primary?: boolean } = {}) => (
    <button data-testid={id} className={`${o.active ? 'active ' : ''}${glow === id ? 'glow ' : ''}${o.primary ? 'primary' : ''}`} disabled={o.off} title={o.title} onClick={on}>{text}</button>)

  const errs = (id: string) => built.errors.filter((e) => e.featureId === id)
  const looseSketches = useMemo(() => doc.filter((f) => f.type === 'sketch' && (!used.has(f.id) || f.id === selId || (sel && sel.type !== 'sketch' && sel.sketchId === f.id))), [doc, selId])
  const nextTask = task && TASKS[TASKS.indexOf(task) + 1]

  const panel = () => {
    if (sketch) {
      const upd = (e: Entity, k: string) => patch(sketch.id, { entities: sketch.entities.map((q) => (q.id === e.id ? e : q)) }, `${e.id}${k}`)
      return <><h2>{sketch.name}</h2>
        <p className="sub">{FRAMES[sketch.plane].label}{sketch.offset ? ` · 위치 ${sketch.offset}` : ''}</p>
        {!sketch.entities.length && <p className="empty">화면을 클릭해 시작점을 찍고, 한 번 더 클릭해 끝냅니다. 대충 그린 뒤 여기서 숫자로 고치세요.</p>}
        {sketch.entities.map((e) => <section key={e.id} className={`ent-card${e.id === entId ? ' on' : ''}`} onPointerDown={() => setEntId(e.id)}>
          <header><b>{e.kind === 'rect' ? '사각형' : e.kind === 'circle' ? '원' : e.closed ? '선 (닫힘)' : '선 (열림)'}</b><button className="link" onClick={() => removeEntity(e.id)}>지우기</button></header>
          {e.kind === 'rect' && <div className="grid2">
            <Num label="가로" value={e.w} min={0} focus onChange={(w) => upd({ ...e, w }, 'w')} /><Num label="세로" value={e.h} min={0} onChange={(h) => upd({ ...e, h }, 'h')} />
            <Num label="시작 X" value={e.x} onChange={(x) => upd({ ...e, x }, 'x')} /><Num label="시작 Y" value={e.y} onChange={(y) => upd({ ...e, y }, 'y')} /></div>}
          {e.kind === 'circle' && <div className="grid2"><Num label="지름" value={e.d} min={0} focus onChange={(d) => upd({ ...e, d }, 'd')} /><i />
            <Num label="중심 X" value={e.cx} onChange={(cx) => upd({ ...e, cx }, 'cx')} /><Num label="중심 Y" value={e.cy} onChange={(cy) => upd({ ...e, cy }, 'cy')} /></div>}
          {e.kind === 'line' && <>{!e.closed && <p className="warn">{ERRORS.SKETCH_OPEN}</p>}{e.pts.map((p, i) => <div className="pt" key={i}><span>{i + 1}</span>
            {([0, 1] as const).map((k) => <Num key={k} label={'XY'[k]} value={p[k]} onChange={(v) => upd({ ...e, pts: e.pts.map((q, j) => (j === i ? (k ? [q[0], v] : [v, q[1]]) : q)) }, `${i}${k}`)} />)}</div>)}</>}
        </section>)}</>
    }
    if (choosing) return <><h2>어디에 그릴까요?</h2><p className="sub">평면 하나를 고르세요. 이미 만든 몸체의 평평한 면을 3D 화면에서 클릭해도 됩니다.</p>
      {(Object.keys(FRAMES) as PlaneName[]).map((p) => <button key={p} data-testid={`plane-${p}`} className={`plane${step && 'sketch' in step.need && step.need.sketch === p ? ' glow' : ''}`} onClick={() => openSketch(p)}>
        <svg viewBox="0 0 40 34" aria-hidden><path d="M20 2 37 11 20 20 3 11Z" className={p === 'XY' ? 'f' : ''} /><path d="M3 11 20 20V33L3 24Z" className={p === 'XZ' ? 'f' : ''} /><path d="M37 11 20 20V33L37 24Z" className={p === 'YZ' ? 'f' : ''} /></svg>
        <span>{FRAMES[p].label}</span></button>)}
      <button className="link" onClick={() => setChoosing(false)}>취소</button></>
    if (sel) return <><h2>{sel.name}</h2>
      {errs(sel.id).map((e) => <p className="warn" key={e.code}>{ERRORS[e.code]}</p>)}
      {sel.type === 'sketch' && <><p className="sub">{FRAMES[sel.plane].label} · 도형 {sel.entities.length}개</p>
        <button data-testid="edit" className={`wide${glow === 'edit' ? ' glow' : ''}`} onClick={() => { setSketchId(sel.id); setTool('select') }}>스케치 편집</button>
        <Num key={sel.id} label="평면 위치" value={sel.offset} onChange={(offset) => patch(sel.id, { offset }, 'offset')} /></>}
      {sel.type === 'extrude' && <>
        {!(sel.op === 'cut' && sel.through) && <Num key={sel.id} label="거리" value={sel.distance} min={0} focus onChange={(distance) => patch(sel.id, { distance, ...(sel.op === 'cut' ? { through: false } : {}) }, 'dist')} />}
        {sel.op === 'cut' && <label className="check"><input type="checkbox" checked={sel.through} onChange={(e) => patch(sel.id, { through: e.target.checked })} />관통 (끝까지 뚫기)</label>}
        {!(sel.op === 'cut' && sel.through) && <label className="check"><input type="checkbox" checked={sel.flip} onChange={(e) => patch(sel.id, { flip: e.target.checked })} />반대 방향</label>}</>}
      {sel.type === 'revolve' && <>
        <Num key={sel.id} label="각도" value={sel.angle} min={0} focus onChange={(angle) => patch(sel.id, { angle }, 'angle')} />
        <fieldset><legend>회전축</legend>{([['V', '세로축 (파랑)'], ['H', '가로축 (빨강)']] as const).map(([a, t]) => <label className="check" key={a}><input type="radio" checked={sel.axis === a} onChange={() => patch(sel.id, { axis: a })} />{t}</label>)}</fieldset>
        <label className="check"><input type="checkbox" checked={sel.op === 'cut'} onChange={(e) => patch(sel.id, { op: e.target.checked ? 'cut' : 'add' })} />회전 모양으로 파내기</label></>}
      <button className="link" onClick={() => removeFeature(sel.id)}>이 작업 지우기</button></>
    return <><h2>부품 정보</h2>{built.metrics ? <dl>
      <dt>크기</dt><dd>{built.metrics.size.map((v) => Math.round(v * 100) / 100).join(' × ')} mm</dd>
      <dt>부피</dt><dd>{(built.metrics.volume / 1000).toFixed(2)} cm³</dd><dt>겉넓이</dt><dd>{(built.metrics.area / 100).toFixed(2)} cm²</dd></dl>
      : <p className="empty">아직 입체가 없습니다. [스케치]부터 시작하세요.</p>}
      {built.metrics && <p className="sub">왼쪽 작업 순서에서 항목을 누르면 치수를 바꿀 수 있습니다. 바꾸면 뒤 작업까지 모두 다시 계산됩니다.</p>}</>
  }

  if (ready !== true) return <div className="boot">{ready === false ? <><b>CAD 엔진을 불러오는 중입니다</b><span>처음 한 번은 몇 초 걸립니다.</span></>
    : <><b>CAD 엔진을 불러오지 못했습니다</b><span>{ready}</span><button onClick={() => location.reload()}>다시 불러오기</button></>}</div>

  return <div className="app">
    <header className="bar">
      <strong>CAD 디딤돌</strong>
      {sketch ? <div className="tools" role="toolbar" aria-label="스케치 도구">
        {btn('select', '선택', () => setTool('select'), { active: tool === 'select' })}
        {btn('line', '선', () => setTool('line'), { active: tool === 'line' })}
        {btn('rect', '사각형', () => setTool('rect'), { active: tool === 'rect' })}
        {btn('circle', '원', () => setTool('circle'), { active: tool === 'circle' })}
        <label className="snap">눈금 맞춤<select value={snap} onChange={(e) => setSnap(Number(e.target.value))}><option value={5}>5 mm</option><option value={1}>1 mm</option><option value={0.5}>0.5 mm</option></select></label>
        <span className="sep" />{btn('finish', '스케치 마무리', finishSketch, { primary: true })}
      </div> : <div className="tools" role="toolbar" aria-label="모델 도구">
        {btn('sketch', '스케치', clickSketch, { active: choosing })}{btn('extrude', '돌출', () => addFeature('extrude'))}
        {btn('cut', '잘라내기', () => addFeature('cut'))}{btn('revolve', '회전', () => addFeature('revolve'))}
        <span className="sep" />{task && btn('submit', '채점', submit, { primary: true })}
      </div>}
      <div className="tools end">{btn('undo', '실행 취소', () => travel('undo'), { off: !hist.past.length, title: 'Ctrl+Z' })}{btn('redo', '다시 실행', () => travel('redo'), { off: !hist.next.length, title: 'Ctrl+Y' })}</div>
    </header>

    <aside className="left">
      <select className="task" aria-label="과제" value={task ? taskId : 'free'} onChange={(e) => switchTask(e.target.value)}>
        {TASKS.map((t) => <option key={t.id} value={t.id}>{done.includes(t.id) ? '✓ ' : ''}{t.title}</option>)}<option value="free">자유 연습</option></select>
      {task ? <>
        <p className="goal">{task.goal}</p>
        <div className="target">{target && <Viewer mini mesh={target} fitKey={task.id} />}</div>
        <ul className="dims">{task.dims.map((d) => <li key={d}>{d}</li>)}</ul>
        {steps.length > 0 && <label className="check"><input type="checkbox" checked={guide} onChange={(e) => { setGuide(e.target.checked); save('dd.guide', e.target.checked); record('guide', e.target.checked) }} />단계 안내 보기</label>}
        <label className="check"><input type="checkbox" checked={showGhost} onChange={(e) => { setShowGhost(e.target.checked); record('ghost', e.target.checked) }} />정답을 겹쳐 보기</label>
        {guide && steps.length > 0 && <ol className="steps">{steps.map((s, i) => <li key={i} className={i < at ? 'done' : i === at ? 'now' : ''}>{i === at ? <>{s.text}<small>Inventor: {s.inventor}</small></> : s.inventor}</li>)}</ol>}
        {hints > 0 && <ul className="hints">{task.hints.slice(0, hints).map((h) => <li key={h}>{h}</li>)}</ul>}
        {hints < task.hints.length && <button className="link" onClick={() => { setHints(hints + 1); record('hint', hints + 1) }}>힌트 보기 ({hints}/{task.hints.length})</button>}
      </> : <p className="goal">과제 없이 마음대로 만들어 보세요. 만든 부품은 STEP으로 저장해 Inventor에서 열 수 있습니다.</p>}
      <h2>작업 순서</h2>
      {!doc.length && <p className="empty">여기에 스케치와 돌출이 순서대로 쌓입니다.</p>}
      <ol className="tree">{doc.map((f) => <li key={f.id}><button className={`${selId === f.id ? 'on ' : ''}${errs(f.id).length ? 'bad ' : ''}${glow === 'edit' && f === doc.filter((q) => q.type === 'sketch' && !used.has(q.id)).at(-1) && selId !== f.id ? 'glow' : ''}`}
        onClick={() => { if (sketch) finishSketch(); setSelId(selId === f.id && !sketch ? null : f.id); setChoosing(false); setPicked(null) }}
        onDoubleClick={() => { if (f.type === 'sketch') { setSelId(f.id); setSketchId(f.id); setTool('select') } }}>
        <span>{f.name}</span><small>{f.type === 'sketch' ? f.plane : f.type === 'extrude' ? (f.op === 'cut' && f.through ? '관통' : `${f.distance} mm`) : `${f.angle}°`}</small></button></li>)}</ol>
    </aside>

    <main>
      <Viewer mesh={built.mesh} ghost={showGhost ? target : null} sketches={looseSketches} picked={picked} fitKey={taskId}
        onPick={(f, why) => { setPicked(f); if (f) { if (choosing) openSketch(f.plane, f.offset, f.dir); else { setSelId(null); setNote('면을 골랐습니다. [스케치]를 누르면 이 면 위에 그립니다.') } } else setNote(why === 'curved' ? '둥근 면에는 스케치할 수 없습니다. 평평한 면을 고르세요.' : why === 'slanted' ? '기울어진 면은 아직 지원하지 않습니다.' : '') }} />
      {sketch && <Sketcher sketch={sketch} mesh={built.mesh} tool={tool} snap={snap} selected={entId} onSelect={setEntId}
        onAdd={(e, rep) => { patch(sketch.id, { entities: [...sketch.entities.filter((q) => q.id !== rep), e] }); setEntId(e.id); record('entity.add', { kind: e.kind, closed: e.kind !== 'line' || e.closed }) }}
        onChange={(e) => patch(sketch.id, { entities: sketch.entities.map((q) => (q.id === e.id ? e : q)) }, `move${e.id}`)} />}
      {sketch && <p className="tip">{tool === 'line' ? '클릭으로 꼭짓점을 잇고 시작점에서 닫기 · 숫자+Enter로 길이 지정 · Esc로 끝내기' : tool === 'rect' ? '두 모서리를 클릭 · 60,40+Enter로 크기 지정' : tool === 'circle' ? '중심을 클릭하고 바깥으로 · 16+Enter로 지름 지정' : '도형을 끌어 옮기기 · Delete로 지우기 · 휠로 확대'}</p>}
      {busy && <span className="busy">계산 중</span>}
      {note && <div className="note" role="status">{note}<button className="link" onClick={() => setNote('')}>닫기</button></div>}
      {graded && <div className={`result ${graded.result.pass ? 'pass' : 'fail'}`} role="status" data-testid="result">
        <b>{graded.from === 'step' ? (graded.result.pass ? '올린 STEP 파일이 정답과 같습니다' : '올린 STEP 파일이 정답과 다릅니다') : graded.result.pass ? '통과했습니다' : '아직 다릅니다'}</b>
        {graded.result.pass ? <p>크기, 부피, 겉넓이, 위치가 모두 맞습니다.{graded.from === 'app' && guide && steps.length > 0 && ' 다음에는 단계 안내를 끄고 해 보세요.'}</p> : gradeLines(graded.result).map((l) => <p key={l}>{l}</p>)}
        <div>{graded.result.pass && graded.from === 'app' && nextTask && <button className="primary" onClick={() => switchTask(nextTask.id)}>다음 과제</button>}<button className="link" onClick={() => setGraded(null)}>닫기</button></div></div>}
    </main>

    <aside className="right">{panel()}</aside>

    <footer>
      <button className="link" onClick={saveStep}>STEP 저장</button>
      {task && <button className="link" onClick={() => fileRef.current!.click()}>Inventor STEP 비교</button>}
      <input ref={fileRef} type="file" accept=".stp,.step" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) compareStep(f) }} />
      <button className="link" onClick={() => download(new Blob([JSON.stringify({ task: taskId, doc, metrics: built.metrics, errors: built.errors, log: log.current }, null, 1)], { type: 'application/json' }), '디딤돌_기록.json')}>조작 기록 저장</button>
      <button className="link" disabled={!doc.length} onClick={() => { commit([]); setSketchId(null); setSelId(null); setPicked(null); record('reset') }}>처음부터 다시</button>
      <span>작업은 이 브라우저에만 저장됩니다.</span>
    </footer>
  </div>
}
