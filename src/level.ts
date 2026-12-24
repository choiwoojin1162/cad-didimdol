// 레벨 1~15의 규칙: 과제 묶음, 손 작업 수, 레벨업, 레벨 테스트. 화면도 AI도 모르는 순수 계산입니다.
import type { Doc, Feature } from './types.ts'
import { active, needs, normalize } from './doc.ts'
import { info } from './sketch/edit.ts'
import { look } from './sketch/geo.ts'

export type Level = { lv: number; name: string; /** 이 레벨에서 익히는, 빨라지는 요령 */ trick: string; /** 시작하기 전에 짧게 보여 주는 기본 설명 */ basics: string[]; ids: string[] }
export const LEVELS: Level[] = [
  { lv: 1, name: '그리고 밀기', trick: '모양이 가장 잘 보이는 방향에서 그리고 한 번에 밀기', basics: ['CAD는 평면에 그림을 그리고, 그 그림을 밀어서 덩어리를 만듭니다.', '블록을 여러 개 쌓기보다, 옆모습을 한 번에 그려 밀면 작업이 줄어듭니다.'], ids: ['block', 'bracket', 'steps'] },
  { lv: 2, name: '구멍까지 한 번에', trick: '관통 구멍은 첫 그림에 같이 그리기', basics: ['그림 안쪽에 또 그린 도형은, 밀었을 때 구멍이 됩니다.', '끝까지 뚫린 구멍이라면 나중에 따로 파지 않아도 됩니다.'], ids: ['plate', 'nut', 'gasket'] },
  { lv: 3, name: '돌려서 만들기', trick: '둥근 부품은 반쪽 단면을 그려 회전하기', basics: ['컵이나 축처럼 둥근 부품은, 반으로 자른 모양을 그려 한 바퀴 돌리면 됩니다.', '지름 40이면 축에서 20 떨어진 곳에 그립니다.'], ids: ['shaft', 'bushing', 'steppin'] },
  { lv: 4, name: '구멍 기능', trick: '볼트 자리는 구멍 기능 한 번으로', basics: ['[구멍]은 면을 클릭한 자리에 바로 뚫습니다. 스케치를 따로 그리지 않아도 됩니다.', '볼트 머리가 들어갈 넓은 자리(자리파기)와 접시 모양도 숫자만 넣으면 됩니다.'], ids: ['cbore', 'csink', 'jig'] },
  { lv: 5, name: '반복은 패턴', trick: '하나만 만들고 간격으로 복사하기', basics: ['같은 구멍이 여러 개면 하나만 만들고 [패턴]으로 복사합니다.', '간격은 중심에서 다음 중심까지입니다.'], ids: ['holes4', 'ring', 'vent'] },
  { lv: 6, name: '반만 만들기', trick: '좌우가 같으면 한쪽만 만들고 미러', basics: ['양쪽이 같은 부품은 한쪽만 만들고 [미러]로 거울처럼 복사합니다.', '원점을 한가운데 두고 그리면 기준선이 0이 되어 쉽습니다.'], ids: ['mirror', 'clamp', 'yoke'] },
  { lv: 7, name: '모서리는 마지막에', trick: '모깎기와 모따기를 끝에서 한꺼번에', basics: ['모서리 다듬기는 모양을 다 만든 뒤에 합니다.', '크기가 같은 모서리는 여러 개를 골라 한 번에 깎습니다.'], ids: ['trim', 'handle', 'cap'] },
  { lv: 8, name: '속 파내기', trick: '속이 빈 부품은 쉘 한 번으로', basics: ['상자나 컵은 꽉 찬 덩어리를 만든 뒤 [쉘]로 속을 파냅니다.', '열어 둘 면을 고르고 벽 두께만 넣으면 됩니다.'], ids: ['tray', 'cup', 'cover'] },
  { lv: 9, name: '이어지는 모양', trick: '굽은 것은 스윕, 변하는 것은 로프트, 매끄러운 이음은 접선', basics: ['[스윕]은 단면이 길을 따라가고, [로프트]는 두 단면을 이어 줍니다.', '원과 선을 매끄럽게 붙일 때는 좌표를 계산하지 않고 [접선]을 겁니다.'], ids: ['link', 'pipe', 'hopper'] },
  { lv: 10, name: '요령 섞기', trick: '큰 덩어리 → 붙이기 → 구멍 순서로', basics: ['큰 덩어리를 먼저, 구멍은 나중에, 반복은 마지막에 만듭니다.', '같은 평면에서 뚫는 구멍은 모아서 한 번에 처리합니다.'], ids: ['flange', 'pillow', 'pulley'] },
  { lv: 11, name: '여러 방향', trick: '원점을 가운데 두고 양쪽으로 밀기', basics: ['정면, 윗면, 옆면을 오가며 그립니다. 어느 방향에서 그리면 쉬운지 먼저 정합니다.', '[양쪽으로 반씩] 밀면 앞뒤가 저절로 대칭이 됩니다.'], ids: ['rib', 'stand', 'hinge'] },
  { lv: 12, name: '도면만 보고', trick: '만들기 전에 순서부터 정하기', basics: ['도면에서 큰 덩어리, 구멍, 반복을 먼저 찾습니다.', '단면도의 빗금은 재료가 있는 곳입니다.'], ids: ['lever', 'coupling', 'bearingcap'] },
  { lv: 13, name: '실제 부품 1', trick: '대칭과 패턴을 함께 써서 절반으로 줄이기', basics: ['작업이 10개가 넘어갑니다. 대칭인 곳과 반복되는 곳을 먼저 표시해 두세요.', '한 번에 다 하려 하지 말고, 덩어리마다 채점하듯 치수를 확인하세요.'], ids: ['motorplate', 'valve', 'pivot'] },
  { lv: 14, name: '실제 부품 2', trick: '회전과 돌출을 섞고, 구멍은 규격으로', basics: ['둥근 몸통은 회전, 붙는 판은 돌출로 나눠 생각합니다.', '같은 볼트 자리는 하나만 만들고 패턴이나 미러로 늘립니다.'], ids: ['pumpbody', 'pipeflange', 'gearbase'] },
  { lv: 15, name: '졸업', trick: '지금까지 익힌 요령을 모두 골라 쓰기', basics: ['실제 기계에 들어가는 부품 하나를 도면만 보고 만듭니다.', '시작하기 전에 1분만 순서를 적어 보세요. 그 1분이 가장 많이 줄여 줍니다.'], ids: ['housing', 'pumpcover', 'gearbox'] },
]
export const levelOf = (id: string) => LEVELS.find((l) => l.ids.includes(id))
export const TOP = 15

// ---------- 손 작업 수 ----------
// 작업 개수만 세면 구멍 4개를 한 스케치에 모두 그리는 쪽이 패턴보다 "빠른" 것이 됩니다.
// 그래서 누르고, 그리고, 숫자를 넣는 손놀림을 셉니다. 원점이나 한가운데(0)에 맞춘 위치는 저절로 붙으므로 세지 않습니다.
/** 영역을 손으로 고르면 고른 만큼 누릅니다 */
const picks = (f: { pick?: string[] }) => f.pick?.length ?? 0
const zero = (v: number) => Math.abs(v) < 1e-6
export function costOf(f: Feature): number {
  switch (f.type) {
    case 'sketch': { let n = 1; const L = look(f.geo)
      for (const it of info(f.geo).items) { const own = f.geo.cur.filter((c) => it.ids.includes(c.id) && !c.aux && !c.proj); if (!own.length) continue
        const xs = own.flatMap((c) => c.kind === 'circle' ? [L.p(c.c)] : [L.p(c.a), L.p(c.b)]), lo = [0, 1].map((k) => Math.min(...xs.map((p) => p[k]))), hi = [0, 1].map((k) => Math.max(...xs.map((p) => p[k])))
        // 가운데나 한쪽 변이 원점에 맞으면 위치를 적을 필요가 없습니다
        const place = [0, 1].filter((k) => !(zero(lo[k] + hi[k]) || (it.kind === 'rect' && (zero(lo[k]) || zero(hi[k]))))).length
        n += it.kind === 'circle' || it.kind === 'poly' ? 2 + place : it.kind === 'rect' || it.kind === 'slot' ? 3 + place : 1 + own.length }
      return n }
    case 'extrude': return 1 + (f.through || f.to ? 0 : 1) + (f.back ? 1 : 0) + (f.taper ? 1 : 0) + picks(f)
    case 'revolve': return 1 + (f.angle === 360 ? 0 : 1) + picks(f)
    case 'pattern': return 1 + (f.kind === 'circ' ? 1 + (f.angle === 360 ? 0 : 1) + (zero(f.cu) ? 0 : 1) + (zero(f.cv) ? 0 : 1) : (f.nx > 1 ? 2 : 0) + (f.ny > 1 ? 2 : 0))
    case 'mirror': return 1 + (zero(f.at) ? 0 : 1)
    case 'hole': return 2 + (zero(f.u) ? 0 : 1) + (zero(f.v) ? 0 : 1) + (f.through ? 0 : 1) + (f.kind === 'cbore' || f.kind === 'csink' ? 2 : 0)
    case 'fillet': case 'chamfer': case 'shell': case 'plane': case 'param': return 2
    case 'loft': case 'sweep': return 1
    default: return 0
  }
}
export type Row = { id: string; name: string; type: Feature['type']; cost: number }
/** 부품에 실제로 쓰인 작업과 손 작업 수. 쓰지 않은 스케치는 뺍니다. */
export function rows(doc: Doc): Row[] {
  const list = active(normalize(doc)), used = new Set(list.flatMap(needs))
  return list.filter((f) => !['end', 'material'].includes(f.type) && (!['sketch', 'plane'].includes(f.type) || used.has(f.id))).map((f) => ({ id: f.id, name: f.name, type: f.type, cost: costOf(f) }))
}
export const cost = (doc: Doc) => rows(doc).reduce((n, r) => n + r.cost, 0)
/** "거의 차이 없음"의 폭 */
export const margin = (best: number) => Math.max(2, Math.round(best * 0.15))
export const isFast = (mine: number, best: number) => mine <= best + margin(best)

// ---------- 레벨업 ----------
export type Outcome = { fast: boolean; asked: boolean }
/** 혼자서 빠르게 만들었을 때만 올라갑니다. 질문했거나 느렸으면 비슷한 과제를 한 번 더 합니다. */
export const verdict = (o: Outcome): 'up' | 'again' => (o.fast && !o.asked ? 'up' : 'again')
/** 이 레벨에서 아직 안 한 과제. 다 했으면 방금 것만 빼고 다시 냅니다. */
export function candidates(lv: number, tried: string[], last?: string): string[] {
  const ids = LEVELS[lv - 1].ids, left = ids.filter((i) => !tried.includes(i))
  return left.length ? left : ids.filter((i) => i !== last)
}

// ---------- 레벨 테스트 ----------
// 3에서 시작해 잘하면 3씩 뛰고, 못 하면 1씩 내려갑니다. 해낸 레벨의 바로 위에서 배우기 시작합니다.
export type Placed = { lv: number; how: 'fast' | 'slow' | 'fail' }
export function place(log: Placed[]): { test: number } | { start: number } {
  let lv = 3, falling = false, top = 0
  for (const r of log) {
    // 느렸거나 물어봤다면 만들 줄은 아는 것이니, 그 레벨에서 요령을 배웁니다
    if (r.how === 'slow') return { start: r.lv }
    if (r.how === 'fast') { top = r.lv; if (falling || r.lv >= 12) return { start: r.lv + 1 }; lv = r.lv + 3 }
    else { falling = true; lv = r.lv - 1; if (lv <= top) return { start: top + 1 } }
  }
  return { test: lv }
}
