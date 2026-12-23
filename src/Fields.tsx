import { useEffect, useRef, useState, type ReactNode } from 'react'

const show = (v: number) => String(Math.round(v * 1000) / 1000)
export type ValProps = { label: string; value: number; expr?: string; onSet: (text: string) => string | null | void; focus?: boolean; id?: string; state?: 'fixed' | 'free' | 'ref'; onRelease?: () => void }
/** 숫자 칸. 숫자는 치는 대로 반영하고, 식(폭/2)은 Enter나 칸을 떠날 때 반영합니다. */
export function Val({ label, value, expr, onSet, focus, id, state, onRelease }: ValProps) {
  const now = expr ?? show(value), [text, setText] = useState(now), [err, setErr] = useState(''), ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (expr !== undefined ? text !== expr : show(Number(text)) !== show(value)) setText(now) }, [value, expr])
  useEffect(() => { if (focus) ref.current?.select() }, [])
  const plain = (t: string) => /^\s*-?\d*\.?\d+\s*$/.test(t), put = (t: string) => { const e = onSet(t); setErr(e || ''); return !e }
  return <label className={`num ${state ?? ''}`}><span>{label}{state === 'fixed' && onRelease && <button type="button" className="link" title="이 치수를 풀어 다시 움직일 수 있게 합니다" onClick={(e) => { e.preventDefault(); onRelease() }}>풀기</button>}</span>
    <input ref={ref} id={id} aria-label={label} value={text} aria-invalid={!!err} disabled={state === 'ref'} className={expr ? 'fx' : undefined} title={expr ? `식: ${expr} = ${show(value)}` : state === 'ref' ? '다른 치수와 구속으로 이미 정해진 값입니다' : state === 'free' ? '아직 정해지지 않았습니다. 숫자를 넣거나 Enter를 누르면 확정됩니다' : '숫자나 식(폭/2)을 넣을 수 있습니다'}
      onChange={(e) => { const t = e.target.value; setText(t); if (plain(t)) put(t); else setErr('') }}
      onKeyDown={(e) => { if (e.key === 'Enter') { if (text.trim() && (state === 'free' || !plain(text)) && !put(text)) return; e.currentTarget.blur() } else if (e.key === 'Escape') { setText(now); setErr(''); e.currentTarget.blur() } }}
      onBlur={() => { if (!plain(text) && text !== now && !(text.trim() && put(text))) { setText(now) } else if (err) setText(now); setErr('') }} />{err && <em>{err}</em>}</label>
}
export type MenuItem = { text: string; hot?: string; on: () => void; off?: boolean } | null
/** 오른쪽 버튼 메뉴. null은 가름선입니다. */
export function Menu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null), [at, setAt] = useState({ left: x, top: y })
  useEffect(() => {
    const b = ref.current!.getBoundingClientRect()
    setAt({ left: Math.min(x, innerWidth - b.width - 6), top: Math.min(y, innerHeight - b.height - 6) }); ref.current!.querySelector('button')?.focus({ preventScroll: true })
    const out = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose() }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const l = [...ref.current!.querySelectorAll<HTMLButtonElement>('button:enabled')], i = l.indexOf(document.activeElement as HTMLButtonElement); l[(i + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length]?.focus() } }
    addEventListener('pointerdown', out, true); addEventListener('keydown', esc, true)
    return () => { removeEventListener('pointerdown', out, true); removeEventListener('keydown', esc, true) }
  }, [x, y])
  return <div ref={ref} className="ctx" role="menu" style={at} onContextMenu={(e) => e.preventDefault()}>{items.map((q, i) => (q ? <button key={i} role="menuitem" disabled={q.off} onClick={() => { onClose(); q.on() }}>{q.text}{q.hot && <kbd>{q.hot}</kbd>}</button> : <hr key={i} />))}</div>
}
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && onClose()}><div className="dialog" role="dialog" aria-label={title}><header><b>{title}</b><button onClick={onClose}>닫기</button></header>{children}</div></div>
}
