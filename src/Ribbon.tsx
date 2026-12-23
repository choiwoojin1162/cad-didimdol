import type { ReactNode } from 'react'
import { Icon } from './icons.tsx'

export type ToolProps = { id: string; icon?: string; text: string; desc: string; hot?: string; small?: boolean; tiny?: boolean; active?: boolean; off?: boolean; glow?: boolean; on: () => void }
export function Tool({ id, icon, text, desc, hot, small, tiny, active, off, glow, on }: ToolProps) {
  return <button data-testid={id} aria-label={text} className={`tool${small ? ' small' : ''}${tiny ? ' tiny' : ''}${active ? ' active' : ''}${glow ? ' glow' : ''}`} disabled={off} onClick={on}>
    <Icon n={icon ?? id} s={tiny ? 19 : small ? 20 : 32} />{!tiny && <span>{text}</span>}
    <span className="tt" aria-hidden><b>{text}{hot && <kbd>{hot}</kbd>}</b>{desc}</span></button>
}
export const Group = ({ name, children }: { name: string; children: ReactNode }) => <div className="group" role="group" aria-label={name}><div className="items">{children}</div><div className="gname">{name}</div></div>
export const Stack = ({ children }: { children: ReactNode }) => <div className="stack">{children}</div>

export function TitleBar({ title, undo, redo, children }: { title: string; undo?: () => void; redo?: () => void; children?: ReactNode }) {
  return <div className="title"><strong><Icon n="part" s={20} />CAD 디딤돌</strong>
    <button data-testid="undo" aria-label="실행 취소" title="실행 취소 (Ctrl+Z)" disabled={!undo} onClick={undo}><Icon n="undo" s={17} /></button>
    <button data-testid="redo" aria-label="다시 실행" title="다시 실행 (Ctrl+Y)" disabled={!redo} onClick={redo}><Icon n="redo" s={17} /></button>
    <span className="fname">{title}</span><div className="menu">{children}</div></div>
}
export const Tabs = ({ tabs }: { tabs: { text: string; on?: () => void; active: boolean }[] }) => <div className="tabs">{tabs.map((t) => <button key={t.text} className={t.active ? 'on' : ''} aria-current={t.active} onClick={t.active ? undefined : t.on}>{t.text}</button>)}</div>
export const Section = ({ name, children }: { name: string; children: ReactNode }) => <details className="sec" open><summary>{name}</summary>{children}</details>
/** 그림 버튼으로 하나 고르기 */
export const Choice = <T extends string>({ label, value, options, on }: { label: string; value: T; options: [T, string, string][]; on: (v: T) => void }) =>
  <div className="choice" role="radiogroup" aria-label={label}><span>{label}</span>{options.map(([v, icon, t]) => <button key={v} role="radio" aria-checked={v === value} aria-label={t} title={t} className={v === value ? 'on' : ''} onClick={() => on(v)}><Icon n={icon} s={22} /></button>)}</div>
