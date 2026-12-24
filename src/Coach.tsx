import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { cad } from './cad.ts'
import { bare, bestOf, PUBLIC, story, taskOf, type Note, type Placing, type Review, type Run, type State, type Step } from './coach.ts'
import { cost, isFast, LEVELS } from './level.ts'
import { clock, PARTS, speed, tally, total, type Core, type Item, type Journal, type Section, type Tally, type Try } from './journal.ts'
import { margin } from './level.ts'
import { strokes } from './sketch/regions.ts'
import { Dialog } from './Fields.tsx'
import type { Doc, SketchFeature, Views } from './types.ts'

// ---------- 단계 그림 ----------
const Lines = ({ box, d }: { box: number[]; d: string[] }) => { const m = Math.max(box[2], box[3], 1) * 0.06; return <svg className="stepart" viewBox={[box[0] - m, box[1] - m, box[2] + 2 * m, box[3] + 2 * m].join(' ')} aria-hidden>{d.map((p, i) => <path key={i} d={p} fill="none" vectorEffect="non-scaling-stroke" />)}</svg> }
function flatArt(s: SketchFeature) {
  const l = strokes(s.geo), p = l.flat(); if (!p.length) return null
  const x = p.map((q) => q[0]), y = p.map((q) => -q[1]), lo = [Math.min(...x), Math.min(...y)]
  return <Lines box={[...lo, Math.max(...x) - lo[0], Math.max(...y) - lo[1]]} d={l.map((q) => q.map((v, i) => `${i ? 'L' : 'M'}${v[0]} ${-v[1]}`).join(''))} />
}
/** 단계마다 그때까지 만들어진 모양. 하나씩 차례로 계산합니다. */
function useArt(steps: Step[]) {
  const [art, setArt] = useState<Record<string, Views['iso']>>({})
  useEffect(() => { let on = true; setArt({})
    ;(async () => { for (const s of steps) { if (!on) return; if (s.sketch) continue; const v = await cad.iso(s.upto).catch(() => null); if (on && v) setArt((a) => ({ ...a, [s.id]: v })) } })()
    return () => { on = false } }, [steps])
  return (s: Step) => (s.sketch ? flatArt(s.sketch) : art[s.id] ? <Lines box={art[s.id].box} d={art[s.id].visible} /> : <span className="stepart wait" />)
}
function Strip({ steps, label }: { steps: Step[]; label: string }) {
  const art = useArt(steps)
  return <ol className="strip" aria-label={label} tabIndex={0}>{steps.map((s, i) => <li key={s.id} style={{ animationDelay: `${Math.min(i, 12) * 90}ms` }}><b>{i + 1}단계<small>손 작업 {s.cost}</small></b>{art(s)}<p>{s.say}</p></li>)}</ol>
}

// ---------- 처음 화면: 옆으로 넘기는 설명 ----------
const Pic = ({ children }: { children: ReactNode }) => <svg className="pic" viewBox="0 0 240 130" aria-hidden>{children}</svg>
const PAGES: { h: string; p: string; pic: ReactNode }[] = [
  { h: '그려서 입체를 만드는 연습장이에요', p: 'CAD를 처음 켜도 괜찮습니다. 여기서 레벨 1부터 15까지 연습하면, 실제 기계 부품 하나를 도면만 보고 만들 수 있습니다.',
    pic: <Pic><path d="M20 84 62 63 104 84 62 105Z" /><path className="a" d="M118 78h22m-8-7 8 7-8 7" /><path d="M150 52 185 34 220 52V84L185 102 150 84ZM150 52 185 70 220 52M185 70V102" /><ellipse cx="185" cy="52" rx="13" ry="7" /></Pic> },
  { h: '그리고, 숫자를 넣고, 밀어요', p: '평면에 대충 그린 다음 숫자로 크기를 정합니다. 그 그림을 밀거나 돌리면 덩어리가 됩니다. 거의 모든 부품을 이 순서로 만듭니다.',
    pic: <Pic><path className="v" d="M14 42H64V88H14Z" /><path className="a" d="M74 65h16m-6-5 6 5-6 5" /><path d="M100 42H150V88H100Z" /><path d="M100 100H150M100 96v8M150 96v8" /><text x="125" y="118">60</text><path className="a" d="M160 65h16m-6-5 6 5-6 5" /><path d="M186 54 208 43 230 54V80L208 91 186 80ZM186 54 208 65 230 54M208 65V91" /></Pic> },
  { h: '막히면 AI 코치에게 물어보세요', p: '화면 오른쪽에 질문을 적으면, 지금 만들던 모양을 보고 다음에 할 일을 알려 줍니다. 물어본 과제는 비슷한 것으로 한 번 더 혼자 해 봅니다.',
    pic: <Pic><path d="M24 22H140V58H60L46 72V58H24Z" /><text x="82" y="45">왜 안 파여요?</text><path className="a" d="M100 78H216V112H100Z" /><text x="158" y="100">방향이 반대예요</text></Pic> },
  { h: '다 만들면 더 빠른 방법을 보여 줘요', p: '채점을 통과하면 만든 순서를 카드로 돌아봅니다. 잘한 곳과 줄일 수 있는 곳을 보고, 다음 과제에서 써 봅니다. 혼자서 빠르게 만들면 레벨이 올라갑니다.',
    pic: <Pic>{[0, 1, 2, 3, 4].map((i) => <path key={i} d={`M${14 + i * 24} 20h18v26h-18Z`} />)}<text x="190" y="38">손 작업 22</text><path className="a" d="M70 58v14m-5-5 5 5 5-5" />{[0, 1, 2].map((i) => <path key={i} className="g" d={`M${14 + i * 24} 84h18v26h-18Z`} />)}<text x="190" y="102">손 작업 15</text></Pic> },
]
export function Intro({ onStart, onTest, onPick, onClose }: { onStart: () => void; onTest: () => void; onPick: (lv: number) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null), [at, setAt] = useState(0), [all, setAll] = useState(false), n = PAGES.length + 1
  const go = (i: number) => { const b = box.current!; b.scrollTo({ left: b.clientWidth * Math.max(0, Math.min(n - 1, i)), behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }) }
  const key = useRef<(e: KeyboardEvent) => void>(() => {}); key.current = (e) => { if (e.key === 'ArrowRight') go(at + 1); else if (e.key === 'ArrowLeft') go(at - 1); else if (e.key === 'Escape') onClose() }
  useEffect(() => { const f = (e: KeyboardEvent) => key.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])
  return <div className="veil solid"><div className="intro" role="dialog" aria-label="사용 방법">
    <header><span>{at + 1} / {n}</span><button className="link" onClick={onClose}>건너뛰기</button></header>
    <div className="pages" ref={box} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
      {PAGES.map((q, i) => <section key={i} inert={i !== at}>{q.pic}<h2>{q.h}</h2><p>{q.p}</p></section>)}
      <section inert={at !== n - 1} className="choose"><h2>어디서 시작할까요?</h2>{all ? <><p>레벨을 고르세요. 레벨 15가 졸업 과제입니다.</p><div className="lvgrid">{LEVELS.map((l) => <button key={l.lv} onClick={() => onPick(l.lv)}><b>{l.lv}</b>{l.name}</button>)}</div><button className="link" onClick={() => setAll(false)}>돌아가기</button></>
        : <><button className="big" onClick={onStart}><b>CAD가 처음이에요</b><span>레벨 1부터 차근차근 시작합니다.</span></button>
          <button className="big" onClick={onTest}><b>레벨 테스트 하기</b><span>레벨 3 과제부터 만들어 보고 시작할 곳을 찾습니다.</span></button>
          <button className="big" onClick={() => setAll(true)}><b>직접 고르기</b><span>레벨 1부터 15까지 보고 고릅니다.</span></button></>}</section>
    </div>
    <footer><button onClick={() => go(at - 1)} disabled={!at}>이전</button><div className="dots">{Array.from({ length: n }, (_, i) => <button key={i} aria-label={`${i + 1}쪽`} aria-current={i === at || undefined} onClick={() => go(i)} />)}</div><button className="primary" onClick={() => go(at + 1)} disabled={at === n - 1}>다음</button></footer>
  </div></div>
}

// ---------- 레벨 시작 전 짧은 설명 ----------
export function LevelIntro({ lv, place, goal, busy, task, onGo, onClose }: { lv: number; place?: Placing | null; goal: string; busy?: boolean; task: string; onGo: () => void; onClose: () => void }) {
  const l = LEVELS[lv - 1]
  return <Dialog title={`레벨 ${lv}. ${l.name}`} onClose={onClose}><div className="lvintro">
    {place !== undefined && <section className="said"><h3>레벨 테스트 결과{place?.by === 'AI' && <small>AI 코치</small>}</h3>{busy || !place ? <p className="thinking">만든 과정을 살펴보는 중입니다</p> : <><p>{place.good}</p><p>{place.why}</p></>}</section>}
    <h3>먼저 알아 둘 것</h3><ol>{l.basics.map((b) => <li key={b}>{b}</li>)}</ol>
    <p className="trick"><b>이 레벨의 요령</b>{l.trick}</p>
    {goal && !busy && <p className="trick"><b>목표</b>{goal}</p>}
    <div className="row"><button className="primary" onClick={onGo}>좋아요, 시작하기</button><span>첫 과제: {bare(taskOf(task).title)}</span></div></div></Dialog>
}

// ---------- 만드는 동안의 기록 ----------
const Trail = ({ items, notes }: { items: Item[]; notes?: Review['moments'] }) => <ol className="trail">{items.map((i, n) => { const w = notes?.find((m) => m.no === n); return <li key={n} className={w ? 'mark' : ''}><time>{clock(i.s)}</time><b data-k={i.k}>{i.k}</b><span>{i.text}{(i.n ?? 1) > 1 && ` (${i.n}번)`}{w && <em>{w.say}</em>}</span></li> })}</ol>
const count = (t: Tally) => `약 ${t.minutes}분 · 지움 ${t.지움} · 되돌림 ${t.되돌림} · 오류 ${t.오류} · 채점 실패 ${t.채점_실패}`
/** 정리한 작업 순서. 코치의 한마디를 붙입니다 */
const Order = ({ list, from = 0, word, label }: { list: Core[]; from?: number; word?: Review['mine']; label: string }) => <ol className="order" aria-label={label}>{list.map((x, i) => { const w = word?.[x.id]; return <li key={x.id}><b>{from + i + 1}</b><span>{x.text}{x.n > 0 && <small> 나중에 {x.n}번 고침</small>}{w?.say && <em className={w.ok ? 'good' : ''}>{w.say}</em>}</span></li> })}</ol>
/** 같은 모양에 이르기까지 각각 어떻게 왔는지 */
function Compare({ secs, steps, word }: { secs: Section[]; steps: Step[]; word: Review['mine'] }) {
  const ends = useMemo(() => secs.flatMap((s) => { const e = steps.find((x) => x.id === s.mine.at(-1)?.id); return e ? [{ ...e, sketch: undefined }] : [] }), [secs, steps]), art = useArt(ends); let p = 0, q = 0
  return <ol className="secs" data-testid="orders">{secs.map((s, i) => { const e = ends.find((x) => x.id === s.mine.at(-1)?.id), d = s.a - s.b, at = [p, q]; p += s.mine.length; q += s.best.length
    return <li key={i} className={d > 0 ? 'slow' : ''}><div className="same">{e && art(e)}<b>{i === secs.length - 1 ? '완성' : `${i + 1}구간`}</b><span>{d > 0 ? `손 작업 ${d}번 더 씀` : d < 0 ? `손 작업 ${-d}번 덜 씀` : '손 작업이 같음'}</span></div>
      <div><h4>내 방법<small>손 작업 {s.a}</small></h4><Order list={s.mine} from={at[0]} word={word} label={`${i + 1}구간 내 작업`} /></div><div><h4>빠른 방법<small>손 작업 {s.b}</small></h4><Order list={s.best} from={at[1]} label={`${i + 1}구간 빠른 방법`} /></div></li> })}</ol>
}
// ---------- 다 만든 뒤 돌아보기 ----------
export function ReviewSheet({ lv, task, doc, asked, up, pool, r, busy, off, journal, secs, onNext, onStay }: { lv: number; task: string; doc: Doc; asked: number; up: boolean; pool: string[]; r: Review; busy: boolean; off: boolean; journal: Journal; secs: Section[] | null; onNext: (id: string) => void; onStay: () => void }) {
  const t = taskOf(task), [mine] = useState(() => story(doc)), [best] = useState(() => story(bestOf(t))), a = cost(doc), b = cost(bestOf(t)), fast = isFast(a, b), [own, setOwn] = useState('')
  const next = own || r.next, top = Math.max(a, b), sp = speed(a, b, margin(b)), all = total(sp, r.marks), hot = r.moments.map((m) => ({ ...m, i: journal.items[m.no] })).filter((m) => m.i), done = up && lv === 15
  return <div className="sheet review" role="dialog" aria-label="돌아보기"><header><b>{bare(t.title)} 돌아보기</b><button onClick={onStay}>닫고 더 보기</button></header>
    <div className="shelf">
      <section className="score"><div><div className="bars" role="img" aria-label={`손 작업 수: 내 방법 ${a}, 빠른 방법 ${b}`}><div><span>내 방법</span><i className={fast ? 'g' : 's'} style={{ width: `${(a / top) * 100}%` }} /><b>{a}</b></div><div><span>빠른 방법</span><i className="g" style={{ width: `${(b / top) * 100}%` }} /><b>{b}</b></div></div>
        <dl className="marks" data-testid="marks"><div><dt>점수</dt><dd><b>{all ?? sp}</b> / {all === null ? 60 : 100}</dd></div><div><dt>빠르기</dt><dd>{sp} / 60</dd></div>{r.marks ? Object.entries(PARTS).map(([k, p]) => <div key={k}><dt>{p.name}</dt><dd>{r.marks![k as keyof typeof PARTS]} / {p.max}</dd></div>) : <div><dt>과정</dt><dd>{busy ? '매기는 중' : 'AI 코치가 있을 때 매김'}</dd></div>}</dl></div>
        <div className="said"><h3>{fast ? '이대로 좋아요' : '이렇게 만들었으면 더 빨랐을 거예요'}<small>{busy ? 'AI 코치가 살펴보는 중' : r.by === 'AI' ? 'AI 코치' : off ? 'AI 코치 꺼짐' : 'AI 코치가 답하지 못함'}</small></h3><p>{r.summary}</p>{r.kept === 'yes' && <p>지난번 조언을 잘 지켰습니다.</p>}{r.kept === 'no' && <p>지난번 조언은 이번에 쓰지 않았습니다.</p>}<p className="sub">손 작업 수는 누르고, 그리고, 숫자를 넣은 횟수입니다.</p></div></section>
      {hot.length > 0 && <><h3>만드는 동안 눈여겨볼 순간</h3><ul className="moments">{hot.map((m) => <li key={m.no}><time>{clock(m.i.s)}</time><b data-k={m.i.k}>{m.i.k}</b><span>{m.i.text}<em>{m.say}</em></span></li>)}</ul></>}
      <h3>같은 모양이 될 때까지 비교</h3>{secs && !secs.length ? <p className="sub">이번에는 중간 모형을 계산하지 못했습니다. 아래 그림에서 순서를 견줘 보세요.</p> : secs ? <Compare secs={secs} steps={mine} word={r.mine} /> : <p className="sub">단계마다 만들어진 모형을 견주는 중입니다.</p>}
      <p className="sub">되돌린 작업은 뺐습니다. 단계마다 모형의 부피, 겉넓이, 크기를 재서 두 방법이 같은 모양이 되는 곳마다 나눴습니다.{secs?.length === 1 && ' 이번에는 가는 길이 달라서 중간에 같은 모양이 없었습니다. 순서가 다르다고 잘못은 아닙니다.'}</p>
      <details className="whole"><summary>빼기 전 기록 보기</summary><p className="sub">{count(tally(journal))}</p><Trail items={journal.items} notes={r.moments} /></details>
      <h3>그림으로 보기: 내 순서</h3><Strip steps={mine} label="내가 만든 순서 그림" />
      {!fast && <><h3>그림으로 보기: 더 빠른 순서</h3><Strip steps={best} label="더 빠른 순서 그림" /></>}
      <section className="nextup"><div>{r.tip && <p className="trick"><b>다음에는</b>{r.tip}</p>}
        <p><b>{done ? '모든 레벨을 마쳤습니다. 졸업을 축하합니다.' : up ? `좋습니다. 다음은 레벨 ${lv + 1}입니다.` : asked ? '이번에는 도움을 받았으니, 비슷한 과제를 혼자 해 봅시다.' : '비슷한 과제를 이번에는 빠르게 만들어 봅시다.'}</b></p>
        {!done && !busy && r.nextWhy && !own && <p>{r.nextWhy}</p>}</div>
        {!done && <div className="row"><label>다음 과제<select value={next} onChange={(e) => setOwn(e.target.value)}>{pool.map((i) => <option key={i} value={i}>{bare(taskOf(i).title)}{i === r.next && !busy && r.by === 'AI' ? ' (추천)' : ''}</option>)}</select></label><button className="primary" data-testid="next-quest" onClick={() => onNext(next)}>{up ? '다음 레벨 시작' : '비슷한 과제 시작'}</button></div>}</section>
    </div></div>
}

// ---------- 오른쪽 창 ----------
export const Rail = ({ lv }: { lv: number }) => <div className="rail" role="img" aria-label={`레벨 ${lv} / 15`}>{LEVELS.map((l) => <i key={l.lv} className={l.lv < lv ? 'done' : l.lv === lv ? 'now' : ''} />)}</div>
export function Quest({ st, run, busy, on, err, onAsk, onGiveUp, onNotes, onGo }: { st: State; run: Run; busy: boolean; on: boolean | null; err: string; onAsk: (q: string) => void; onGiveUp: () => void; onNotes: () => void; onGo: () => void }) {
  const [q, setQ] = useState(''), test = run.kind === 'test', lv = LEVELS.find((l) => l.ids.includes(run.task))!, end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [run.chat.length, busy])
  const send = () => { const t = q.trim(); if (t && !busy) { onAsk(t); setQ('') } }
  return <section className="quest" data-testid="quest"><header><b>{test ? '레벨 테스트' : '퀘스트'} · 레벨 {lv.lv}</b><button className="link" onClick={onNotes}>코치 기록</button></header>
    {!test && <Rail lv={lv.lv} />}{!test && st.tip && <p className="trick"><b>지난번 조언</b>{st.tip}</p>}
    <p className="sub">{run.passed ? '이 과제는 통과했습니다.' : run.asked ? `도움 ${run.asked}번. 통과하면 비슷한 과제를 한 번 더 합니다.` : test ? '혼자서 만들 수 있는 만큼 해 보세요.' : '혼자서 빠르게 만들면 다음 레벨로 갑니다.'}</p>
    <div className="chat" aria-live="polite">{run.chat.map((c, i) => <div key={i}><p className="me">{c.q}</p><p className="ai">{c.cause}{c.next && <b>{c.next}</b>}</p></div>)}{busy && <p className="ai thinking">지금 만든 모양을 살펴보는 중입니다</p>}{err && <p className="warn">{err}</p>}<div ref={end} /></div>
    {on === false ? <p className="sub">{PUBLIC ? 'AI 코치가 잠시 쉬고 있습니다. 채점과 단계 비교는 그대로 됩니다.' : 'AI 코치가 꺼져 있습니다. 이 PC에서 start.bat으로 열면 켜집니다.'}</p> : <form onSubmit={(e) => { e.preventDefault(); send() }}><textarea aria-label="AI 코치에게 질문" rows={2} maxLength={500} placeholder="막힌 곳을 적어 보세요" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} /><button className="primary" disabled={busy || !q.trim()}>질문하기</button><small className="sub">질문과 작업 기록을 AI(Claude)에 보내 답을 만듭니다. 이름 같은 개인정보는 적지 마세요.</small></form>}
    {run.passed && <button className="primary wide" onClick={onGo}>{test && !st.lv ? '계속하기' : '다음 과제로'}</button>}
    {test && !run.passed && <button className="wide" onClick={onGiveUp}>못 하겠어요. 쉬운 것으로 바꾸기</button>}
  </section>
}
export const Notes = ({ notes, goal, tries, onClose }: { notes: Note[]; goal: string; tries: Try[]; onClose: () => void }) => <Dialog title="코치 기록" onClose={onClose}>{goal && <p className="trick"><b>목표</b>{goal}</p>}
  {tries.length > 0 && <><h3>끝낸 과제</h3>{tries.toReversed().map((t) => <details key={t.t} className="try"><summary>레벨 {t.lv} · {bare(taskOf(t.task).title)}<b>{total(t.speed, t.marks) ?? t.speed} / {t.marks ? 100 : 60}점</b><small>손 작업 {t.mine} (빠른 방법 {t.best})</small></summary><p className="sub">{count(t.tally)}</p><Order list={t.steps} label="정리한 작업 순서" />{t.moments.length > 0 && <ul className="moments">{t.moments.map((m, i) => <li key={i}><time>{clock(m.s)}</time><b data-k={m.k}>{m.k}</b><span>{m.text}<em>{m.say}</em></span></li>)}</ul>}</details>)}</>}
  <h3>코치가 정한 것</h3>{notes.length ? <ol className="notes">{notes.toReversed().map((n, i) => <li key={i}><time>{new Date(n.t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</time><b>{n.stage}</b><small>{n.by}</small><span>{n.text}</span></li>)}</ol> : <p>아직 기록이 없습니다.</p>}</Dialog>
