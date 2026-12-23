import { useState } from 'react'
import type { Doc, ParamFeature } from './types.ts'
import { calc, loops, names, rename, setDimText, usesName } from './doc.ts'
import { isDim } from './sketch/geo.ts'
import { Dialog, Val } from './Fields.tsx'

const good = (n: string) => /^[\p{L}_][\p{L}\p{N}_]*$/u.test(n) && !['sqrt', 'abs', 'min', 'max', 'round', 'sin', 'cos', 'tan', 'mm', '도'].includes(n)
/** 매개변수 표: 이름 붙인 숫자와 모든 치수. 하나를 바꾸면 그 이름을 쓰는 곳이 모두 바뀝니다. */
export function Params({ doc, bad, onDoc, onClose }: { doc: Doc; bad: string[]; onDoc: (d: Doc, key?: string) => void; onClose: () => void }) {
  const [err, setErr] = useState(''), list = doc.filter((f): f is ParamFeature => f.type === 'param'), all = names(doc)
  const used = (n: string) => doc.some((f) => (f.type === 'param' && usesName(f.expr, n)) || Object.values(f.ex ?? {}).some((t) => usesName(t, n)) || (f.type === 'sketch' && f.geo.con.some((c) => c.expr && usesName(c.expr, n))))
  const Name = ({ n }: { n: string }) => <input aria-label={`${n} 이름`} defaultValue={n} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} onBlur={(e) => { const to = e.target.value.trim(); if (to === n) return; if (!good(to)) { e.target.value = n; return setErr('이름은 글자로 시작하고 글자, 숫자, 밑줄만 쓸 수 있습니다.') } if (Object.hasOwn(all, to)) { e.target.value = n; return setErr(`'${to}'은(는) 이미 쓰고 있는 이름입니다.`) } setErr(''); onDoc(rename(doc, n, to)) }} />
  const add = () => { let i = 1; while (Object.hasOwn(all, `값${i}`)) i++; onDoc([{ id: Math.random().toString(36).slice(2, 8), type: 'param', name: `값${i}`, expr: '10', v: 10 }, ...doc]) }
  return <Dialog title="매개변수" onClose={onClose}>
    <p className="sub">숫자에 이름을 붙여 두면 치수 칸에 <b>폭/2</b>처럼 식으로 쓸 수 있습니다. 이름의 값을 바꾸면 그 이름을 쓴 치수가 모두 따라 바뀝니다.</p>
    {err && <p className="warn">{err}</p>}
    <table className="params"><thead><tr><th>이름</th><th>식</th><th>값</th><th>쓰는 곳</th><th /></tr></thead><tbody>
      <tr className="sec"><td colSpan={5}>내가 만든 이름 <button onClick={add}>＋ 새 이름</button></td></tr>
      {list.map((f) => <tr key={f.id + f.name} className={bad.includes(f.id) ? 'bad' : ''}><td><Name n={f.name} /></td><td><Val label={`${f.name} 식`} value={f.v} expr={f.expr} onSet={(t) => { const v = calc(t, Object.fromEntries(Object.entries(all).filter(([k]) => k !== f.name))); if (v === null) return '계산할 수 없는 식입니다.'; if (loops(doc, f.name, t)) return '자기 자신을 다시 부르는 식입니다.'; onDoc(doc.map((q) => (q === f ? { ...f, expr: t.trim(), v } : q)), f.id); return null }} /></td><td>{Math.round(f.v * 1000) / 1000}</td><td>사용자</td><td><button className="link" aria-label={`${f.name} 지우기`} onClick={() => (used(f.name) ? setErr(`'${f.name}'을(를) 쓰는 식이 있어 지울 수 없습니다.`) : onDoc(doc.filter((q) => q !== f)))}>지우기</button></td></tr>)}
      <tr className="sec"><td colSpan={5}>스케치 치수</td></tr>
      {doc.flatMap((s) => (s.type === 'sketch' ? s.geo.con.filter((c) => isDim(c) && !c.hide && c.name).map((c) => <tr key={c.id + c.name}><td><Name n={c.name!} /></td><td><Val label={`${c.name} 식`} value={c.v ?? 0} expr={c.expr} state={c.ref ? 'ref' : undefined} onSet={(t) => { const r = setDimText(doc, s.id, c.id, t); if ('err' in r) return r.err; onDoc(r.doc, c.id); return null }} /></td><td>{Math.round((c.v ?? 0) * 1000) / 1000}{c.type === 'ang' ? '°' : ''}</td><td>{s.name}</td><td /></tr>) : []))}
    </tbody></table></Dialog>
}
const KEYS: [string, string, string][] = [['S', '2D 스케치', 'S'], ['E', '돌출 (스케치 중이면 마무리하고 돌출)', 'E'], ['R', '회전 · 스케치에서는 직사각형', 'R'], ['H', '구멍', 'H'], ['F', '모깎기', 'F'], ['L', '선', 'L'], ['C', '원', 'C'], ['D', '치수', 'D'], ['T', '자르기', 'T R'], ['A', '선을 그리다가 매끄러운 호로 바꾸기', '끝점을 눌러 끌기'], ['O', '간격띄우기', 'O F'], ['X', '보조선으로 바꾸기', '리본의 [구성]'], ['F8 / F9', '구속 기호 모두 보기 / 숨기기', 'F8 / F9'], ['F6', '처음 각도로 보기', 'F6'], ['M', '측정', 'M'], ['Ctrl+Z / Ctrl+Y', '실행 취소 / 다시 실행', '같음'], ['Delete', '고른 것 지우기', '같음'], ['Esc', '도구 끝내기', '같음'], ['오른쪽 버튼', '자주 쓰는 명령 메뉴', '표식 메뉴']]
export const Help = ({ onClose }: { onClose: () => void }) => <Dialog title="단축키" onClose={onClose}><table className="params"><thead><tr><th>여기</th><th>하는 일</th><th>Inventor</th></tr></thead><tbody>{KEYS.map(([k, t, i]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{t}</td><td>{i}</td></tr>)}</tbody></table></Dialog>
