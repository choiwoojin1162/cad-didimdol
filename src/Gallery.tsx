import thumbs from './thumbs.json'
import { ASM } from './assembly.ts'
import { TASKS } from './tasks.ts'
import { LEVELS, levelOf } from './level.ts'
import { bare, label } from './coach.ts'
import { Icon } from './icons.tsx'

type Thumb = { box: number[]; d: string }

/** 연습 부품을 한눈에 고르는 화면. 그림은 정답에서 미리 만들어 둔 선 그림이라 바로 뜹니다. */
export function Gallery({ now, done, onPick, onClose }: { now: string; done: string[]; onPick: (id: string) => void; onClose: () => void }) {
  const card = (id: string, title: string, sub: string) => {
    const t = (thumbs as Record<string, Thumb>)[id], ok = done.includes(id)
    return <button key={id} className={`card${id === now ? ' now' : ''}`} aria-current={id === now || undefined} onClick={() => onPick(id)}>
      {t ? <svg viewBox={[t.box[0] - 2, t.box[1] - 2, t.box[2] + 4, t.box[3] + 4].join(' ')} aria-hidden><path d={t.d} fill="none" vectorEffect="non-scaling-stroke" /></svg> : <span className="art"><Icon n="part" s={54} /></span>}
      <b>{title}</b><small>{sub}</small>{ok && <em>완료</em>}</button>
  }
  return <div className="sheet gallery" role="dialog" aria-label="과제 모음"><header><b>과제 모음</b><span>{done.filter((d) => TASKS.some((t) => t.id === d) || ASM.some((t) => t.id === d)).length} / {TASKS.length + ASM.filter((t) => !t.free).length} 완료</span><button onClick={onClose}>과제 모음 닫기</button></header>
    <div className="shelf">{LEVELS.map((l) => <section key={l.lv}><h3>레벨 {l.lv}. {l.name}</h3><div className="cards">{l.ids.flatMap((i) => TASKS.filter((t) => t.id === i)).map((t) => card(t.id, label(t), t.concept))}</div></section>)}
      <section><h3>설계 변경</h3><div className="cards">{TASKS.filter((t) => !levelOf(t.id)).map((t) => card(t.id, label(t), t.concept))}</div></section>
      <section><h3>조립</h3><div className="cards">{ASM.map((t) => card(t.id, bare(t.title), t.free ? '내가 만든 부품으로' : '부품 맞추기'))}</div></section></div></div>
}
