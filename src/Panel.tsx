import { useMemo, type ReactNode } from 'react'
import type { Doc, EdgeFeature, Feature, FeatureError, HoleFeature, SketchFeature } from './types.ts'
import { calc, METRIC, names } from './doc.ts'
import { ERRORS } from './messages.ts'
import { FRAMES } from './frames.ts'
import { flat, regions } from './sketch/regions.ts'
import { poly } from './sketch/draw.ts'
import { Icon, iconOf } from './icons.tsx'
import { Choice, Section } from './Ribbon.tsx'
import { Val } from './Fields.tsx'

/** 숫자 칸 하나를 작업에 반영한 결과. 식이면 식도 기억합니다. */
export function putField(doc: Doc, f: Feature, k: string, text: string, min?: number): Partial<Feature> | string {
  const plain = /^\s*-?\d*\.?\d+\s*$/.test(text), v = calc(text, names(doc)), { [k]: _, ...ex } = f.ex ?? {}
  void _
  if (v === null) return '숫자나 식을 넣어 주세요. 예: 20, 폭/2'
  if (min !== undefined && v <= min) return `${min}보다 커야 합니다.`
  return { [k]: v, ex: plain ? (Object.keys(ex).length ? ex : undefined) : { ...ex, [k]: text.trim() } } as Partial<Feature>
}
/** 돌출할 영역 고르기: 스케치를 작게 보여 주고 칸을 누르면 켜고 끕니다 */
function Regions({ sk, pick, on }: { sk: SketchFeature; pick?: string[]; on: (p: string[] | undefined) => void }) {
  const f = useMemo(() => { try { return regions(sk.geo) } catch { return null } }, [sk.geo])
  if (!f || f.regions.length < 2) return null
  const all = f.regions.flatMap((r) => flat(r.outer)), x = all.map((p) => p[0]), y = all.map((p) => -p[1]), [a, b, w, h] = [Math.min(...x), Math.min(...y), Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)], m = Math.max(w, h) * 0.05
  const have = new Set(pick ?? f.regions.filter((r) => r.auto).map((r) => r.key))
  const flip = (k: string) => { const n = f.regions.filter((r) => (r.key === k ? !have.has(k) : have.has(r.key))).map((r) => r.key); if (n.length) on(n) }
  return <div className="regions"><span>프로파일 영역 <small>{have.size}/{f.regions.length}</small></span>
    <svg viewBox={`${a - m} ${b - m} ${w + 2 * m} ${h + 2 * m}`} role="group" aria-label="프로파일 영역">{f.regions.map((r, i) => <path key={r.key} role="checkbox" tabIndex={0} aria-checked={have.has(r.key)} aria-label={`영역 ${i + 1}`} className={have.has(r.key) ? 'on' : ''} fillRule="evenodd" strokeWidth={Math.max(w, h) / 110} d={[r.outer, ...r.holes].map((l) => poly(flat(l)) + 'Z').join('')} onClick={() => flip(r.key)} onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(r.key) } }} />)}</svg>
    {pick && <button className="link" onClick={() => on(undefined)}>저절로 고르기로 되돌리기</button>}</div>
}
type Props = { doc: Doc; f: Feature; errors: FeatureError[]; glow: string; asking: boolean; patch: (p: Partial<Feature>, key?: string) => void; onEdit: () => void; onAsk: () => void; onSelect: (id: string | null) => void; onRemove: () => void }

export function Panel({ doc, f, errors, glow, asking, patch, onEdit, onAsk, onSelect, onRemove }: Props) {
  const N = (k: string, label: string, min?: number, focus = false) => <Val key={f.id + k} label={label} value={(f as any)[k] ?? 0} expr={f.ex?.[k]} focus={focus} onSet={(t) => { const r = putField(doc, f, k, t, min); if (typeof r === 'string') return r; patch(r, k); return null }} />
  const nameOf = (id: string) => doc.find((q) => q.id === id)?.name ?? '없음', sketches = doc.filter((q): q is SketchFeature => q.type === 'sketch')
  const link = (label: string, id: string) => <div className="row"><span>{label}</span><button onClick={() => onSelect(id)}><Icon n="sketch" s={17} />{nameOf(id)}</button></div>
  const choose = (label: string, k: 'sketchId' | 'toId' | 'pathId', v: string) => <div className="row"><span>{label}</span><select aria-label={label} value={v} onChange={(e) => patch({ [k]: e.target.value } as any)}>{sketches.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
  const op = (v: 'add' | 'cut' | 'int') => <Section name="출력"><Choice label="부울" value={v} options={[['add', 'join', '접합 (더하기)'], ['cut', 'minus', '잘라내기 (빼기)'], ['int', 'int', '교차 (겹친 곳만 남기기)']]} on={(o) => patch({ op: o } as any)} /></Section>
  const sk = 'sketchId' in f ? sketches.find((s) => s.id === f.sketchId) : undefined
  const body = (): ReactNode => {
    switch (f.type) {
      case 'sketch': return <><p className="sub">{FRAMES[f.plane].label} · 선 {f.geo.cur.filter((c) => !c.aux).length}개{f.link ? ' · 바탕 면을 따라 움직입니다' : ''}</p>
        <button data-testid="edit" className={`wide${glow === 'edit' ? ' glow' : ''}`} onClick={onEdit}>스케치 편집</button>
        <Val label="평면 위치" value={f.offset} onSet={(t) => { const v = Number(t); if (!Number.isFinite(v)) return '숫자를 넣어 주세요.'; patch({ offset: v, link: undefined } as any, 'offset'); return null }} /></>
      case 'extrude': { const how = f.op === 'cut' && f.through ? 'all' : f.to || asking ? 'to' : 'dist', way = f.mid ? 'both' : f.back !== undefined ? 'two' : f.flip ? 'flip' : 'dir'
        return <><Section name="입력 형상">{link('프로파일', f.sketchId)}{sk && <Regions sk={sk} pick={f.pick} on={(pick) => patch({ pick } as any)} />}</Section>
          <Section name="동작"><Choice label="범위" value={how} options={[['dist', 'extrude', '거리만큼'], ['to', 'toface', '고른 면까지'], ...(f.op === 'cut' ? [['all', 'cut', '전체 관통'] as ['all', string, string]] : [])]} on={(v) => { if (v === 'to') { patch({ through: false } as any); onAsk() } else patch({ through: v === 'all', to: undefined } as any) }} />
            {how === 'to' && <p className={asking ? 'defined free' : 'sub'}>{asking ? '3D 화면에서 어디까지 밀지 평평한 면을 클릭하세요.' : '고른 면까지 밉니다. 그 면이 움직이면 따라갑니다.'}{!asking && <button className="link" onClick={onAsk}>면 다시 고르기</button>}</p>}
            {how === 'dist' && <><Choice label="방향" value={way} options={[['dir', 'dir', '기본 방향'], ['flip', 'flip', '반대 방향'], ['both', 'both', '양쪽으로 반씩'], ['two', 'two', '양쪽을 다르게']]} on={(v) => patch({ mid: v === 'both', flip: v === 'flip', back: v === 'two' ? 5 : undefined } as any)} />
              {N('distance', '거리', 0, true)}{f.back !== undefined && N('back', '반대쪽 거리', 0)}</>}
            {how !== 'all' && <Val key={f.id + 'taper'} label="테이퍼 각도" value={f.taper ?? 0} expr={f.ex?.taper} onSet={(t) => { const r = putField(doc, f, 'taper', t); if (typeof r === 'string') return r; if (Math.abs((r as any).taper) >= 60) return '60도보다 작아야 합니다.'; patch(r, 'taper'); return null }} />}</Section>{op(f.op)}</> }
      case 'revolve': return <><Section name="입력 형상">{link('프로파일', f.sketchId)}{sk && <Regions sk={sk} pick={f.pick} on={(pick) => patch({ pick } as any)} />}
          <div className="row"><span>회전축</span><select aria-label="회전축" value={f.axis} onChange={(e) => patch({ axis: e.target.value } as any)}><option value="V">세로축 (파랑)</option><option value="H">가로축 (빨강)</option>{sk?.geo.cur.filter((c) => c.kind === 'line').map((c, i) => <option key={c.id} value={c.id}>{c.aux ? '보조선' : '선'} {i + 1}</option>)}</select></div></Section>
        <Section name="동작">{N('angle', '각도', 0, true)}</Section>{op(f.op)}</>
      case 'loft': return <><Section name="입력 형상">{choose('첫 단면', 'sketchId', f.sketchId)}{choose('끝 단면', 'toId', f.toId)}</Section>{op(f.op)}</>
      case 'sweep': return <><Section name="입력 형상">{choose('단면', 'sketchId', f.sketchId)}{choose('경로', 'pathId', f.pathId)}</Section>{op(f.op)}</>
      case 'pattern': return <><p className="sub">{nameOf(f.targetId)}을(를) 복사합니다.</p>{f.kind === 'rect' ? <div className="grid2">{N('nx', '가로 개수', 0, true)}{N('dx', '가로 간격')}{N('ny', '세로 개수', 0)}{N('dy', '세로 간격')}</div> : <div className="grid2">{N('n', '개수', 0, true)}{N('angle', '전체 각도', 0)}{N('cu', '중심 X')}{N('cv', '중심 Y')}</div>}</>
      case 'mirror': return <><p className="sub">{nameOf(f.targetId)}을(를) 복사합니다.</p><fieldset><legend>거울의 방향</legend>{([['V', '좌우로 복사 (세로 거울)'], ['H', '위아래로 복사 (가로 거울)']] as const).map(([a, t]) => <label className="check" key={a}><input type="radio" name={f.id} checked={f.axis === a} onChange={() => patch({ axis: a } as any)} />{t}</label>)}</fieldset>{N('at', '거울 위치')}</>
      case 'hole': return <Hole f={f} N={N} patch={patch} />
      case 'shell': return <>{N('t', '벽 두께', 0, true)}<p className="sub">고른 면이 열린 상자가 됩니다.</p></>
      case 'plane': return <><p className="sub">{FRAMES[f.plane].label}과 나란한 평면입니다. 이 평면을 고르고 [2D 스케치]를 누르면 여기에 그립니다.</p>{N('d', '떨어진 거리', undefined, true)}<p className="sub">원점에서 {Math.round(f.offset * 100) / 100}</p></>
      case 'fillet': case 'chamfer': return <>{N('size', f.type === 'fillet' ? '반지름' : '크기', 0, true)}
        <fieldset><legend>어느 모서리</legend>{([...(f.edges.length ? [['pick', `골라 둔 모서리 ${f.edges.length}개`]] : []), ['vertical', '세로 모서리 전부'], ['top', '윗면 둘레'], ['all', '모든 모서리']] as [EdgeFeature['where'], string][]).map(([w, t]) => <label className="check" key={w}><input type="radio" name={f.id} checked={f.where === w} onChange={() => patch({ where: w } as any)} />{t}</label>)}</fieldset>
        {!f.edges.length && <p className="sub">일부만 다듬으려면 이 작업을 지우고, 3D 화면에서 모서리를 먼저 클릭한 뒤 누르세요.</p>}</>
      default: return null
    }
  }
  return <><h2><Icon n={iconOf(f)} s={20} />{f.name}</h2>
    {f.off && <p className="warn">억제된 작업입니다. 지금은 없는 것으로 계산합니다. <button className="link" onClick={() => patch({ off: undefined })}>되살리기</button></p>}
    {errors.map((e) => <p className="warn" key={e.code}>{ERRORS[e.code]}</p>)}
    {body()}
    <div className="okrow"><button className="primary" onClick={() => onSelect(null)}>확인</button><button className="link" onClick={onRemove}>이 작업 지우기</button></div></>
}
function Hole({ f, N, patch }: { f: HoleFeature; N: (k: string, label: string, min?: number, focus?: boolean) => ReactNode; patch: Props['patch'] }) {
  const fit = (size: string, kind = f.kind): Partial<HoleFeature> => { const m = METRIC[size]; return m ? { size, d: kind === 'tap' ? m.tap : m.clear, bd: kind === 'csink' ? m.flat : m.head, bdepth: m.deep, ex: undefined } : { size: undefined } }
  return <><Section name="위치"><div className="grid2">{N('u', '가로 위치')}{N('v', '세로 위치')}</div></Section>
    <Section name="구멍"><div className="row"><span>종류</span><select aria-label="구멍 종류" value={f.kind} onChange={(e) => { const kind = e.target.value as HoleFeature['kind'], size = f.size ?? (kind === 'tap' ? 'M8' : ''); patch({ kind, ...(kind !== 'simple' && f.bd <= f.d ? { bd: f.d * 1.8, bdepth: f.d } : {}), ...(size ? fit(size, kind) : {}) } as any) }}><option value="simple">단순 구멍</option><option value="cbore">볼트 머리 자리 (자리파기)</option><option value="csink">접시 머리 자리</option><option value="tap">나사 구멍 (탭)</option></select></div>
      <div className="row"><span>규격</span><select aria-label="나사 규격" value={f.size ?? ''} onChange={(e) => patch(fit(e.target.value) as any)}><option value="">직접 입력</option>{Object.keys(METRIC).map((m) => <option key={m}>{m}</option>)}</select></div>
      {N('d', '지름', 0, true)}<label className="check"><input type="checkbox" checked={f.through} onChange={(e) => patch({ through: e.target.checked } as any)} />전체 관통</label>
      {!f.through && <>{N('depth', '깊이', 0)}<label className="check"><input type="checkbox" checked={!!f.tip} onChange={(e) => patch({ tip: e.target.checked } as any)} />드릴 끝처럼 뾰족한 바닥 (118°)</label></>}</Section>
    {(f.kind === 'cbore' || f.kind === 'csink') && <Section name="머리 자리"><div className="grid2">{N('bd', '자리 지름', 0)}{f.kind === 'cbore' && N('bdepth', '자리 깊이', 0)}</div></Section>}
    {f.kind === 'tap' && <p className="sub">나사를 내기 전에 뚫는 구멍 크기로 만듭니다. 나사산 모양은 그리지 않습니다. Inventor도 보통 그림 무늬로만 표시합니다.</p>}
    {f.size && f.kind !== 'tap' && <p className="sub">{f.size} 볼트가 지나가도록 조금 넉넉한 구멍입니다.</p>}</>
}
