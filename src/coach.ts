// AI 코치와 주고받는 자료. AI가 돌려준 것은 여기서 다시 검사하고, 코치가 꺼져 있으면 코드가 만든 말로 대신합니다.
import type { BuildResult, Doc, Feature, SketchFeature } from './types.ts'
import { TASKS, type Task } from './tasks.ts'
import { active, needs, normalize } from './doc.ts'
import { FRAMES } from './frames.ts'
import { ERRORS, gradeLines } from './messages.ts'
import { info } from './sketch/edit.ts'
import { cost, isFast, levelOf, LEVELS, margin, PASS, rows, TOP, type Placed } from './level.ts'
import type { GradeResult } from './types.ts'
import { lines, PARTS, passes, tally, type Journal, type Marks, type Section, type Try } from './journal.ts'

export type Stage = '목표' | '계획' | '실행' | '점검' | '개선'
export type Note = { t: string; stage: Stage; by: 'AI' | '코드' | '학생'; text: string }
export type Run = { task: string; kind: 'test' | 'learn'; asked: number; guide: boolean; fails: number; chat: { q: string; cause: string; next: string }[]; passed?: boolean; /** 통과한 시각. 레벨을 정하고 나면 빈 글자 */ wait?: string; /** 다른 과제를 보러 나가 있으면 false */ on: boolean }
export type State = { seen: boolean; lv: number; test: Placed[]; run: Run | null; tried: string[]; tip: string; goal: string; notes: Note[]; graduated?: boolean }
export const FRESH: State = { seen: false, lv: 0, test: [], run: null, tried: [], tip: '', goal: '', notes: [] }
/** 저장된 값이 깨져 있어도 앱이 열리게 합니다 */
export function revive(v: any): State {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {}, arr = (x: unknown) => (Array.isArray(x) ? x.filter((q) => q != null) : []), s = (x: unknown) => (typeof x === 'string' ? x : '')
  const r = o.run && TASKS.some((t) => t.id === o.run.task) ? { ...o.run, asked: Number(o.run.asked) || 0, fails: Number(o.run.fails) || 0, chat: arr(o.run.chat), on: !!o.run.on, guide: !!o.run.guide, kind: o.run.kind === 'test' ? 'test' : 'learn' } as Run : null
  return { seen: !!o.seen, lv: Number.isInteger(o.lv) && o.lv >= 0 && o.lv <= 15 ? o.lv : 0, test: arr(o.test).filter((q: any) => q.lv >= 1 && ['fast', 'slow', 'fail'].includes(q.how)), run: r, tried: arr(o.tried), tip: s(o.tip), goal: s(o.goal), notes: arr(o.notes).filter((n: any) => typeof n.text === 'string').slice(-200), graduated: !!o.graduated }
}
export const noted = (c: State, ...n: [Stage, Note['by'], string][]): State => ({ ...c, notes: [...c.notes, ...n.map(([stage, by, text]) => ({ t: new Date().toISOString(), stage, by, text }))].slice(-200) })
/** 점수가 나온 과제의 레벨을 한 번만 정합니다. 그사이 다른 과제를 시작했으면 아무것도 바꾸지 않습니다. */
export function settle(c: State, at: string, lv: number, up: boolean): State {
  if (!at || c.run?.wait !== at) return c
  const to = up ? Math.min(TOP, Math.max(c.lv, lv + 1)) : c.lv, run = { ...c.run, wait: '' }
  return noted({ ...c, run, lv: to, tried: to > c.lv ? [] : c.tried, graduated: c.graduated || (up && lv === TOP) }, ['계획', '코드', !up ? `${PASS}점이 안 되어 비슷한 과제를 한 번 더` : lv === TOP ? '졸업' : to > c.lv ? `레벨업: 레벨 ${to} 시작` : `${PASS}점을 넘음. 레벨 ${to} 계속`])
}
/** 점수를 기다리다 창을 닫았거나 예전 규칙으로 못 올라간 과제를, 다시 열 때 남은 점수로 정합니다 */
export function late(c: State, tries: Try[]): State {
  const r = c.run, l = r && levelOf(r.task); if (!r || !l || r.kind !== 'learn' || !r.passed || r.wait === '' || (!r.wait && l.lv !== c.lv)) return c
  const t = tries.findLast((q) => q.task === r.task && (!r.wait || q.t === r.wait)); if (!t) return c
  return settle({ ...c, run: { ...r, wait: t.t } }, t.t, l.lv, passes(Number(t.speed) || 0, t.marks))
}
export const bare = (t: string) => t.replace(/^\d+\. /, '')
/** 레벨표의 자리로 부르는 이름: 5-2. 원형 플랜지 */
export const label = (t: Task) => { const l = LEVELS.find((q) => q.ids.includes(t.id)); return `${l ? `${l.lv}-${l.ids.indexOf(t.id) + 1}. ` : ''}${bare(t.title)}` }
export const taskOf = (id: string) => TASKS.find((t) => t.id === id)!
const CALL: Partial<Record<Feature['type'], string>> = { sketch: '스케치', extrude: '돌출', revolve: '회전', loft: '로프트', sweep: '스윕', pattern: '패턴', mirror: '미러', fillet: '모깎기', chamfer: '모따기', hole: '구멍', shell: '쉘', plane: '작업평면' }
/** 정답 자료의 짧은 이름(e2)을 화면에서 쓰는 이름(잘라내기1)으로 바꿉니다 */
export const bestOf = (t: Task): Doc => { const n = new Map<string, number>(); return normalize(t.fast ?? t.answer).map((f) => { if (f.name !== f.id) return f; const k = f.type === 'extrude' && f.op === 'cut' ? '잘라내기' : CALL[f.type] ?? f.type; n.set(k, (n.get(k) ?? 0) + 1); return { ...f, name: `${k}${n.get(k)}` } }) }

// ---------- 작업을 말로 ----------
const r1 = (v: number) => Math.round(v * 100) / 100
const SHAPE: Record<string, string> = { rect: '직사각형', circle: '원', poly: '다각형', slot: '슬롯', line: '선으로 그린 모양', arc: '호' }
const OP = { add: '', cut: ' 파내기', int: ' 겹친 곳만 남기기' }
export function describe(f: Feature, doc: Doc): string {
  const sk = (id: string) => doc.find((q) => q.id === id)
  switch (f.type) {
    case 'sketch': { const n = new Map<string, number>(); for (const it of info(f.geo).items) if (f.geo.cur.some((c) => it.ids.includes(c.id) && !c.aux && !c.proj)) n.set(it.kind, (n.get(it.kind) ?? 0) + 1)
      const at = Math.abs(f.offset) > 1e-6 ? `서 ${r1(Math.abs(f.offset))} mm 띄운 곳에` : ''
      return `${FRAMES[f.plane].label}에${at} ${[...n].map(([k, c]) => `${SHAPE[k] ?? '도형'} ${c}개`).join(', ') || '빈 스케치'} 그리기` }
    case 'extrude': return f.op === 'cut' ? (f.through ? '끝까지 뚫기' : `${r1(f.distance)} mm 파내기`) : `${f.mid ? '양쪽으로 반씩, 모두 ' : ''}${r1(f.distance)} mm 밀기${OP[f.op]}`
    case 'revolve': return `축 둘레로 ${f.angle}도 돌리기${OP[f.op]}`
    case 'sweep': return `길을 따라가게 하기${OP[f.op]}`
    case 'loft': return `두 단면 잇기${OP[f.op]}`
    case 'pattern': return `[${sk(f.targetId)?.name ?? '작업'}] 작업을 ${f.kind === 'circ' ? `둥글게 ${f.n}개로` : `${f.nx} × ${f.ny}개로`} 복사`
    case 'mirror': return `[${sk(f.targetId)?.name ?? '작업'}] 작업을 반대쪽에 거울처럼 복사`
    case 'hole': return `지름 ${r1(f.d)} ${{ simple: '구멍', cbore: '자리파기 구멍', csink: '접시 구멍', tap: '나사 구멍' }[f.kind]} 뚫기${f.through ? ' (관통)' : ` (깊이 ${r1(f.depth)})`}`
    case 'fillet': return `모서리를 반지름 ${r1(f.size)}로 둥글게`
    case 'chamfer': return `모서리를 ${r1(f.size)} mm 비스듬히`
    case 'shell': return `벽 두께 ${r1(f.t)} mm만 남기고 속 파내기`
    case 'plane': return `${r1(f.d)} mm 떨어진 작업평면 만들기`
    default: return f.name
  }
}
export type Step = { id: string; name: string; say: string; cost: number; /** 이 단계까지의 작업들 */ upto: Doc; sketch?: SketchFeature }
export function story(doc: Doc): Step[] {
  const list = active(normalize(doc)), row = new Map(rows(doc).map((r) => [r.id, r]))
  return list.flatMap((f, i) => { const r = row.get(f.id); return r ? [{ id: f.id, name: f.name, say: describe(f, list), cost: r.cost, upto: list.slice(0, i + 1), ...(f.type === 'sketch' ? { sketch: f } : {}) }] : [] })
}

// ---------- 묻고 답하기 ----------
/** 공개 주소에서는 우리 서버에, start.bat으로 연 화면에서는 이 PC에 묻습니다 */
export const PUBLIC = typeof location !== 'undefined' && location.hostname.endsWith('.github.io')
const AT = PUBLIC ? 'https://cad.destiny-tarot.duckdns.org/coach' : './api/coach'
const post = async (kind: string, data: unknown): Promise<any> => {
  const r = await fetch(AT, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, data }), signal: AbortSignal.timeout(100_000) }).catch(() => { throw new Error('코치가 답하지 못했습니다') })
  const v = await r.json().catch(() => null)
  if (!r.ok || !v) throw new Error(v?.error ?? '코치가 답하지 못했습니다')
  return v
}
/** 코치가 켜져 있는지. 하루 비용을 다 썼거나 서버가 쉬면 꺼짐으로 나옵니다. */
export const ping = async () => { try { const r = await fetch(AT); return r.ok && (await r.json()).on === true } catch { return false } }
const str = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().replace(/\s*—\s*/g, ', ').slice(0, n) : '')

export const BUTTONS: Record<string, string> = { sketch: '2D 스케치', rect: '직사각형', circle: '원', line: '선', poly: '폴리곤', slot: '슬롯', dim: '치수', project: '형상 투영', trim: '자르기', finish: '스케치 마무리', extrude: '돌출', cut: '잘라내기', revolve: '회전', sweep: '스윕', loft: '로프트', hole: '구멍', fillet: '모깎기', chamfer: '모따기', shell: '쉘', plane: '작업평면', rectPattern: '직사각형 패턴', circPattern: '원형 패턴', mirror: '미러', measure: '측정', section: '단면 보기', drawing: '도면', submit: '채점' }
const FOR_SKETCH = ['rect', 'circle', 'line', 'poly', 'slot', 'dim', 'project', 'trim', 'finish']
export type Answer = { cause: string; next: string; button: string }
export async function ask(q: string, c: { task: Task; doc: Doc; built: BuildResult; sketch: SketchFeature | null; graded: GradeResult | null; recent: string[]; chat: Run['chat'] }): Promise<Answer> {
  const s = c.sketch && info(c.sketch.geo), show = Object.entries(BUTTONS).filter(([k]) => !c.sketch || FOR_SKETCH.includes(k))
  const v = await post('ask', { 질문: q.slice(0, 500), 앞서_나눈_말: c.chat.slice(-3), 과제: { 이름: bare(c.task.title), 할_일: c.task.goal, 치수: c.task.dims },
    지금_작업: active(normalize(c.doc)).filter((f) => f.type !== 'param' && f.type !== 'material').map((f, _, l) => `${f.name}: ${describe(f, l)}`), 부품_크기: c.built.metrics?.size.map(r1) ?? '아직 입체가 없음',
    오류: c.built.errors.map((e) => `${c.doc.find((f) => f.id === e.featureId)?.name ?? ''}: ${ERRORS[e.code]}`),
    열린_스케치: s ? { 평면: c.sketch!.plane, 도형: s.items.map((i) => ({ 종류: SHAPE[i.kind], 닫힘: i.closed, 값: i.fields.slice(0, 12).map((f) => `${f.label} ${r1(f.value)}${f.state === 'fixed' ? '' : ' (미정)'}`) })), 아직_정해지지_않은_치수: s.state.dof } : '없음 (3D 화면)',
    최근_채점: c.graded ? (c.graded.pass ? '통과' : gradeLines(c.graded)) : '아직 안 함', 최근_조작: c.recent, 단추_목록: Object.fromEntries(show) })
  const a = { cause: str(v.cause, 260), next: str(v.next, 260), button: show.some(([k]) => k === v.button) ? v.button as string : '' }
  if (!a.cause && !a.next) throw new Error('코치가 답하지 못했습니다')
  return a
}
export type Review = { by: 'AI' | '코드'; summary: string; mine: Record<string, { ok: boolean; say: string }>; marks?: Marks; moments: { no: number; say: string }[]; tip: string; kept: 'yes' | 'no' | 'none'; weak: string; next: string; nextWhy: string }
export type ReviewIn = { task: Task; lv: number; doc: Doc; asked: number; tip: string; pool: string[]; journal: Journal; secs: Section[] }
/** AI 없이도 보여 줄 수 있는 말: 숫자와 레벨의 요령만으로 만듭니다 */
export function plain(c: ReviewIn): Review {
  const mine = cost(c.doc), best = cost(bestOf(c.task)), fast = isFast(mine, best), l = LEVELS[c.lv - 1]
  return { by: '코드', summary: fast ? `손 작업 ${mine}번으로 만들었습니다. 가장 빠른 방법(${best}번)과 거의 같습니다.` : `손 작업 ${mine}번으로 만들었습니다. ${best}번으로도 만들 수 있습니다.`, mine: {}, moments: [], tip: fast ? '' : l.trick, kept: 'none', weak: '', next: c.pool[0] ?? '', nextWhy: '' }
}
export async function review(c: ReviewIn): Promise<Review> {
  const me = story(c.doc), base = plain(c), mine = cost(c.doc), best = cost(bestOf(c.task)), card = (x: Step) => ({ id: x.id, 이름: x.name, 한_일: x.say, 손_작업: x.cost })
  const v = await post('review', { 과제: { 이름: bare(c.task.title), 치수: c.task.dims }, 레벨: c.lv, 이_레벨의_요령: LEVELS[c.lv - 1].trick, 학생이_만든_순서: me.map(card), 빠른_방법: story(bestOf(c.task)).map(card),
    손_작업_합계: { 학생: mine, 빠른_방법: best, 거의_같다고_보는_폭: margin(best) }, 판정: isFast(mine, best) ? '빠름' : '더 빠른 방법이 있음', 도움을_받은_횟수: c.asked, 다음: '점수가 나온 뒤에 앱이 정함',
    구간_비교: !c.secs.length ? '이번에는 계산하지 못함' : c.secs.map((s, i) => ({ 구간: i + 1, 학생: s.mine.map((x) => x.text + (x.n ? ` (나중에 ${x.n}번 고침)` : '')), 빠른_방법: s.best.map((x) => x.text), 손_작업: { 학생: s.a, 빠른_방법: s.b } })),
    과정_기록: lines(c.journal), 과정_요약: tally(c.journal),
    지난번_조언: c.tip || '없음', 다음_과제_후보: c.pool.map((id) => ({ id, 이름: bare(taskOf(id).title), 요령: taskOf(id).concept })) })
  // 있지도 않은 작업이나 후보에 없는 과제를 말하면 버립니다
  const ids = new Set(me.map((x) => x.id)), cards = Object.fromEntries((Array.isArray(v.mine) ? v.mine : []).filter((m: any) => ids.has(m?.id) && typeof m.ok === 'boolean').map((m: any) => [m.id, { ok: m.ok, say: str(m.say, 160) }]))
  const nos = new Set(lines(c.journal).map((l) => l.no)), mark = Object.fromEntries(Object.entries(PARTS).map(([k, p]) => [k, Math.round(Math.max(0, Math.min(p.max, Number(v.marks?.[k]))))])) as Marks
  return { by: 'AI', marks: Object.values(mark).every(Number.isFinite) ? mark : undefined, moments: (Array.isArray(v.moments) ? v.moments : []).filter((m: any) => nos.has(m?.no) && str(m.say, 200)).slice(0, 4).map((m: any) => ({ no: m.no, say: str(m.say, 200) })), summary: str(v.summary, 300) || base.summary, mine: cards, tip: str(v.tip, 180) || base.tip, kept: c.tip && ['yes', 'no'].includes(v.kept) ? v.kept : 'none', weak: str(v.weak, 80), next: c.pool.includes(v.next) ? v.next : base.next, nextWhy: c.pool.includes(v.next) ? str(v.nextWhy, 180) : '' }
}
export type Placing = { by: 'AI' | '코드'; good: string; why: string; goal: string }
const HOW = { fast: '혼자서 빠르게 만듦', slow: '만들었지만 느렸거나 도움을 받음', fail: '못 만듦' }
export function plainPlace(test: Placed[], lv: number): Placing {
  const won = test.filter((t) => t.how !== 'fail').at(-1)
  return { by: '코드', good: won ? `레벨 ${won.lv} 과제를 해냈습니다.` : '처음부터 차근차근 하면 됩니다.', why: `레벨 ${lv}에서 "${LEVELS[lv - 1].name}"부터 익히면 좋습니다.`, goal: LEVELS[lv - 1].trick }
}
export async function placing(test: Placed[], lv: number, made: { task: string; steps: string[]; mine: number; best: number }[]): Promise<Placing> {
  const v = await post('place', { 테스트_결과: test.map((t) => `레벨 ${t.lv}(${LEVELS[t.lv - 1].name}): ${HOW[t.how]}`), 만든_과정: made, 시작_레벨: lv, 이_레벨에서_배우는_것: LEVELS[lv - 1].name, 이_레벨의_요령: LEVELS[lv - 1].trick })
  const p = plainPlace(test, lv)
  return { by: 'AI', good: str(v.good, 260) || p.good, why: str(v.why, 260) || p.why, goal: str(v.goal, 160) || p.goal }
}
