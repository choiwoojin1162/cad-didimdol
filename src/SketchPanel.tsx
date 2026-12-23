import { useMemo } from 'react'
import type { SketchFeature } from './types.ts'
import { ERRORS } from './messages.ts'
import { FRAMES } from './frames.ts'
import { isDim, look, remove, type Geo, type GeoType } from './sketch/geo.ts'
import { regions } from './sketch/regions.ts'
import { CON, freePos, info, putDim, reSide, setPos, type Field, type Item } from './sketch/edit.ts'
import { Icon } from './icons.tsx'
import { Val } from './Fields.tsx'

type Props = { sketch: SketchFeature; sel: string[]; onSel: (ids: string[]) => void; onGeo: (g: Geo, o?: { key?: string; act?: string }) => void; onDim: (id: string, text: string) => string | null; warn: string[] }
const KIND: Record<Item['kind'], string> = { rect: '직사각형', circle: '원', poly: '폴리곤', slot: '슬롯', line: '선', arc: '호' }

export function SketchPanel({ sketch, sel, onSel, onGeo, onDim, warn }: Props) {
  const g = sketch.geo, { state, items } = info(g), geoCons = g.con.filter((k) => !isDim(k)), dims = g.con.filter((k) => isDim(k) && !k.hide), hit = (it: Item) => it.ids.some((i) => sel.includes(i)) || it.pts.some((p) => sel.includes(p))
  // 끊긴 끝점을 가진 선만 (열림)입니다. 다른 선이나 원 위에서 끝나 영역을 이루면 아닙니다
  const gaps = useMemo(() => { try { return regions(g).open } catch { return [] } }, [g])
  const gap = (it: Item) => !it.closed && it.pts.some((id) => { const [x, y] = look(g).p(id); return gaps.some((q) => Math.hypot(q[0] - x, q[1] - y) < 1e-4) })
  const field = (it: Item, f: Field, i: number, first: boolean) => {
    const set = (text: string): string | null => {
      if (f.pos) {
        const v = Number(text)
        if (!Number.isFinite(v)) return f.have && f.have.type.startsWith('d') ? onDim(f.have.id, text) : '위치에는 숫자를 넣어 주세요.'
        const n = setPos(g, f.pos.p, f.pos.x, v)
        if (!n) return '다른 구속 때문에 이 자리에 둘 수 없습니다.'
        onGeo(n, { key: `${it.id}${f.label}${i}` }); return null
      }
      if (f.have) return onDim(f.have.id, text)
      const v = Number(text)
      if (!(v > 0)) return Number.isFinite(v) ? '치수는 0보다 커야 합니다.' : '먼저 숫자로 확정한 뒤 식을 넣어 주세요.'
      const n = putDim(g, f.con!, v)
      if (!n) return '다른 구속 때문에 이 값으로는 그릴 수 없습니다.'
      onGeo(n, { key: f.label + it.id }); return null
    }
    const free = () => onGeo(f.pos ? freePos(g, f.pos.p, f.pos.x) : { ...g, con: g.con.filter((k) => k.id !== f.have!.id) }, { act: 'dim.free' })
    return <Val key={i} label={f.label} value={f.value} expr={f.pos ? undefined : f.have?.expr} state={f.state} focus={first} onSet={set} onRelease={f.state === 'fixed' ? free : undefined} />
  }
  return <><h2><Icon n="sketch" s={20} />{sketch.name}</h2>
    <p className="sub">{FRAMES[sketch.plane].label}{sketch.offset ? ` · 위치 ${Math.round(sketch.offset * 100) / 100}` : ''}{sketch.link ? ' · 면을 따라감' : ''}</p>
    {!items.length ? <p className="empty">화면을 클릭해 시작점을 찍고, 한 번 더 클릭해 끝냅니다. 대충 그린 뒤 여기서 숫자로 고치세요.</p>
      : <p className={`defined ${state.dof ? 'free' : ''}`} data-testid="defined">{state.dof ? `치수나 구속이 ${state.dof}개 더 필요합니다. 보라색은 끌면 움직이고, 치수를 넣으면 검은색으로 확정됩니다.` : '완전 구속: 모든 치수가 확정되었습니다.'}</p>}
    {items.map((it) => {
      const open = items.length < 4 || hit(it), lines = it.kind === 'line' || it.kind === 'arc', dimsOf = lines ? it.fields.filter((f) => !f.pos) : it.fields, spots = lines ? it.fields.filter((f) => f.pos) : []
      return <section key={it.id} data-kind={it.kind} className={`ent-card${hit(it) ? ' on' : ''}`}>
        <header><button className="name" onClick={() => onSel(it.ids)}>{KIND[it.kind]}{lines && it.kind === 'line' ? (it.closed ? ' (닫힘)' : gap(it) ? ' (열림)' : '') : ''}</button><button className="link" onClick={() => { onGeo(remove(g, new Set(it.ids)), { act: 'entity.delete' }); onSel([]) }}>지우기</button></header>
        {open && <>{lines && gap(it) && <p className="warn">{ERRORS.SKETCH_OPEN}</p>}
          <div className="grid2">{dimsOf.flatMap((f, i) => [field(it, f, i, i === 0 && hit(it)), ...(it.kind === 'circle' && !i ? [<i key="gap" />] : [])])}
            {it.kind === 'poly' && <Val label="변의 수" value={it.n!} onSet={(t) => { const n = Number(t); if (!Number.isInteger(n) || n < 3 || n > 24) return '3부터 24까지의 정수'; if (n !== it.n) onGeo(reSide(g, it, n), { key: `n${it.pts[0]}` }); return null }} />}</div>
          {spots.length > 0 && <details open={it.fields.some((f) => f.label.includes('빗선') && f.state === 'free')}><summary>꼭짓점 좌표</summary>{spots.filter((_, i) => i % 2 === 0).map((f, i) => <div className="pt" key={i}><span>{i + 1}</span>{field(it, f, 100 + i * 2, false)}{field(it, spots[i * 2 + 1], 101 + i * 2, false)}</div>)}</details>}</>}
      </section>
    })}
    {dims.length > 0 && <details className="cons"><summary>치수 {dims.length}개</summary>{dims.map((k) => <div key={k.id} className={`con${sel.includes(k.id) ? ' on' : ''}${warn.includes(k.id) ? ' warn' : ''}`}><button className="name" title="화면에서 찾기" onClick={() => onSel([k.id])}><Icon n="dim" s={17} />{k.name}</button><Val label={k.name ?? '치수'} value={k.v ?? 0} expr={k.expr} state={k.ref ? 'ref' : undefined} onSet={(t) => onDim(k.id, t)} /><button className="link" aria-label={`${k.name} 지우기`} onClick={() => onGeo(remove(g, new Set([k.id])), { act: 'dim.delete' })}>×</button></div>)}</details>}
    {geoCons.length > 0 && <details className="cons" open={warn.length > 0 || undefined}><summary>구속조건 {geoCons.length}개</summary>{geoCons.map((k) => <div key={k.id} className={`con${sel.includes(k.id) ? ' on' : ''}${warn.includes(k.id) ? ' warn' : ''}`}><button className="name" title="화면에서 찾기" onClick={() => onSel([k.id, ...k.refs])}><Icon n={`k:${k.type}`} s={17} />{CON[k.type as GeoType].name}</button><button className="link" aria-label={`${CON[k.type as GeoType].name} 지우기`} onClick={() => onGeo(remove(g, new Set([k.id])), { act: 'con.delete' })}>×</button></div>)}</details>}
  </>
}
