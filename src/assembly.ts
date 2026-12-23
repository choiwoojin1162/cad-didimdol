// 조립: "삽입"(원형 모서리끼리 축과 면을 맞춤)과 "메이트"(평평한 면끼리 맞댐)로 부품을 합칩니다.
import * as THREE from 'three'
import type { Doc, MeshData } from './types.ts'

export type Rim = { center: [number, number, number]; normal: [number, number, number]; r: number; pts: Float32Array }
export type Pose = { p: [number, number, number]; q: [number, number, number, number] }
export type Part = { id: string; name: string; type: string; doc: Doc; start: Pose; fixed?: boolean; right?: number }
export type Flat = { normal: [number, number, number]; point: [number, number, number]; start: number; count: number }
/** rim은 원형 모서리 번호, face는 평평한 면 번호. 둘 중 하나만 씁니다. */
export type Ref = { part: string; rim: number; face?: number }
/** 삽입: 구멍과 축, 메이트: 면을 마주 댐, 플러시: 면을 같은 쪽으로 나란히 */
export type Kind = 'insert' | 'mate' | 'flush'
export type Insert = { id: string; kind?: Kind; move: Ref; to: Ref }
export type Shapes = Record<string, { rims: Rim[]; flats: Flat[] }>
export type AsmTask = { id: string; title: string; goal: string; dims: string[]; steps: string[]; hints: string[]; free?: boolean; parts: Part[]; answer: Record<string, Pose> }

const V = (a: ArrayLike<number>) => new THREE.Vector3(a[0], a[1], a[2])
const near = (a: THREE.Vector3, b: THREE.Vector3, t = 0.05) => a.distanceTo(b) < t

export function flats(m: MeshData): Flat[] {
  return m.faceGroups.flatMap((g) => {
    const n = V(m.normals.slice(m.indices[g.start] * 3)).normalize(), c = new THREE.Vector3()
    for (let i = g.start; i < g.start + g.count; i++) {
      const k = m.indices[i] * 3
      if (n.dot(V(m.normals.slice(k, k + 3))) < 0.9999) return []
      c.add(V(m.positions.slice(k, k + 3)))
    }
    return [{ normal: n.toArray() as Rim['normal'], point: c.divideScalar(g.count).toArray() as Rim['center'], start: g.start, count: g.count }]
  })
}
/** 메시에서 원형 모서리와 그 바깥 방향(닿아 있는 평평한 면의 법선)을 찾습니다. */
export function rims(m: MeshData): Rim[] {
  const flats = m.faceGroups.flatMap((g) => {
    const n = V(m.normals.slice(m.indices[g.start] * 3)), keys = new Set<string>()
    for (let i = g.start; i < g.start + g.count; i++) {
      const k = m.indices[i] * 3
      if (n.dot(V(m.normals.slice(k, k + 3))) < 0.9999) return []
      keys.add([0, 1, 2].map((q) => m.positions[k + q].toFixed(2)).join())
    }
    return [{ n, keys }]
  })
  const out: Rim[] = []
  for (const g of m.edgeGroups) {
    const at = (i: number) => V(m.edges.slice(i * 3, i * 3 + 3))
    if (g.count < 8) continue
    const a = at(g.start), b = at(g.start + 2 * Math.floor(g.count / 6)), c = at(g.start + 2 * Math.floor(g.count / 3))
    const ab = b.clone().sub(a), ac = c.clone().sub(a), n = ab.clone().cross(ac), L = n.lengthSq()
    if (L < 1e-9) continue
    const center = a.clone().add(n.clone().cross(ab).multiplyScalar(ac.lengthSq()).add(ac.clone().cross(n).multiplyScalar(ab.lengthSq())).divideScalar(2 * L))
    const r = center.distanceTo(a)
    let round = true
    for (let i = g.start; i < g.start + g.count; i++) if (Math.abs(at(i).distanceTo(center) - r) > 0.03) round = false
    if (!round) continue
    const key = [a.x, a.y, a.z].map((v) => v.toFixed(2)).join(), key2 = [b.x, b.y, b.z].map((v) => v.toFixed(2)).join()
    const face = flats.find((f) => f.keys.has(key) && f.keys.has(key2) && Math.abs(f.n.dot(n.clone().normalize())) > 0.99)
    if (!face) continue
    const pts = m.edges.slice(g.start * 3, (g.start + g.count) * 3)
    const same = out.find((q) => near(V(q.center), center) && Math.abs(q.r - r) < 0.03 && V(q.normal).dot(face.n) > 0.99)
    if (same) { const j = new Float32Array(same.pts.length + pts.length); j.set(same.pts); j.set(pts, same.pts.length); same.pts = j; continue }
    out.push({ center: center.toArray(), normal: face.n.toArray() as [number, number, number], r, pts })
  }
  return out
}

const world = (p: Pose, rim: Rim) => {
  const q = new THREE.Quaternion(...p.q)
  return { c: V(rim.center).applyQuaternion(q).add(V(p.p)), n: V(rim.normal).applyQuaternion(q) }
}
const spot = (p: Pose, S: Shapes, r: Ref) => {
  const f = r.face === undefined ? null : S[r.part].flats[r.face]
  return world(p, f ? { center: f.point, normal: f.normal, r: 0, pts: new Float32Array() } : S[r.part].rims[r.rim])
}
/** 구속 하나가 얼마나 어긋났는지. 모두 0이면 맞은 것입니다. */
function gap(c: Insert, full: boolean, me: Pose, other: Pose, S: Shapes): number[] {
  const a = spot(me, S, c.move), b = spot(other, S, c.to), d = a.c.clone().sub(b.c)
  if (c.kind === 'flush') return [...a.n.clone().sub(b.n).multiplyScalar(30).toArray(), d.dot(b.n)]
  if (c.kind === 'mate') return [...a.n.clone().add(b.n).multiplyScalar(30).toArray(), d.dot(b.n)]
  if (full) return [...d.toArray(), ...a.n.clone().add(b.n).multiplyScalar(30).toArray()]
  // 앞의 구속 때문에 면까지 붙일 수 없으면 축만 맞춥니다. 맞닿아 숨은 면 대신 보이는 쪽 구멍을 골라도 되게 합니다.
  return [...d.projectOnPlane(b.n).toArray(), ...a.n.clone().cross(b.n).multiplyScalar(30).toArray()]
}
const turnBy = (p: Pose, at: THREE.Vector3, turn: THREE.Quaternion, shift = new THREE.Vector3()): Pose => ({
  p: V(p.p).sub(at).applyQuaternion(turn).add(at).add(shift).toArray() as Pose['p'],
  q: turn.clone().multiply(new THREE.Quaternion(...p.q)).normalize().toArray() as Pose['q'],
})
const planar = (c: Insert) => c.kind === 'mate' || c.kind === 'flush'
const size = (r: number[]) => Math.sqrt(r.reduce((s, v) => s + v * v, 0))
/** 남은 어긋남이 줄어드는 쪽으로 조금씩 옮기고 돌립니다 (감쇠 최소제곱). */
function relax(p: Pose, f: (p: Pose) => number[]): Pose {
  const step = (q: Pose, x: number[]) => { const w = new THREE.Vector3(x[0], x[1], x[2]).divideScalar(30), a = w.length(); return turnBy(q, V(q.p), a > 1e-12 ? new THREE.Quaternion().setFromAxisAngle(w.divideScalar(a), a) : new THREE.Quaternion(), V(x.slice(3))) }
  let mu = 1e-3, r = f(p)
  for (let it = 0; it < 60 && size(r) > 1e-7; it++) {
    const h = 1e-4, J = Array.from({ length: 6 }, (_, k) => { const x = [0, 0, 0, 0, 0, 0]; x[k] = h; return f(step(p, x)).map((v, i) => (v - r[i]) / h) })
    const A = J.map((a, i) => [...J.map((b, j) => a.reduce((s, v, k) => s + v * b[k], 0) + (i === j ? mu : 0)), -a.reduce((s, v, k) => s + v * r[k], 0)])
    for (let i = 0; i < 6; i++) { // 가우스 소거
      const m = A.slice(i).reduce((b, row, k) => (Math.abs(row[i]) > Math.abs(A[b][i]) ? i + k : b), i); [A[i], A[m]] = [A[m], A[i]]
      for (let j = 0; j < 6; j++) if (j !== i) { const q = A[j][i] / A[i][i]; for (let k = i; k < 7; k++) A[j][k] -= q * A[i][k] }
    }
    const next = step(p, A.map((row, i) => row[6] / row[i])), nr = f(next)
    if (size(nr) < size(r)) { p = next; r = nr; mu = Math.max(mu / 5, 1e-9) } else { mu *= 8; if (mu > 1e9) break }
  }
  return p
}
/** 구속을 넣은 순서대로 풀어 각 부품의 자세를 구합니다. */
export function solve(parts: Part[], S: Shapes, all: Insert[]): { pose: Record<string, Pose>; bad: string[] } {
  const there = (r: Ref) => !!S[r.part] && !!(r.face === undefined ? S[r.part].rims[r.rim] : S[r.part].flats[r.face])
  const list = all.filter((c) => there(c.move) && there(c.to))
  const pose: Record<string, Pose> = Object.fromEntries(parts.map((p) => [p.id, p.start]))
  const full = new Set<string>()
  const moving = [...new Set(list.map((c) => c.move.part))]
  for (let pass = 0; pass < 3; pass++) for (const id of moving) {
    const mine = list.filter((c) => c.move.part === id)
    let me = parts.find((p) => p.id === id)!.start
    const a = spot(me, S, mine[0].move), b = spot(pose[mine[0].to.part], S, mine[0].to)
    const turn = new THREE.Quaternion().setFromUnitVectors(a.n, mine[0].kind === 'flush' ? b.n : b.n.clone().negate()), d = b.c.clone().sub(a.c)
    me = turnBy(me, a.c, turn, planar(mine[0]) ? b.n.clone().multiplyScalar(d.dot(b.n)) : d)
    full.add(mine[0].id)
    for (let k = 2; k <= mine.length; k++) for (const whole of planar(mine[k - 1]) ? [true] : [true, false]) {
      const now = mine[k - 1].id
      if (whole) full.add(now); else full.delete(now)
      const f = (p: Pose) => mine.slice(0, k).flatMap((c) => gap(c, full.has(c.id), p, pose[c.to.part], S))
      // 반대로 뒤집혀 시작하면 못 빠져나오므로 90도씩 돌린 자세에서도 풀어 봅니다
      const at = spot(me, S, mine[0].move).c
      const tries = [0, 1, 2, 3].map((q) => () => relax(turnBy(me, at, new THREE.Quaternion().setFromAxisAngle(b.n, (q * Math.PI) / 2 + (q ? 1e-3 : 0))), f))
      let best: Pose | null = null
      for (const t of tries) { const p = t(); if (!best || size(f(p)) < size(f(best)) - 1e-6) best = p; if (size(f(best)) < 1e-3) break }
      if (size(f(best!)) < 0.01 || !whole || planar(mine[k - 1])) { me = best!; break }
    }
    pose[id] = me
  }
  const bad = list.filter((c) => size(gap(c, full.has(c.id), pose[c.move.part], pose[c.to.part], S)) > 0.06).map((c) => c.id)
  return { pose, bad }
}
/** 원형 모서리의 위치를 지문처럼 비교합니다. 같은 볼트끼리는 어느 구멍에 들어가도 맞습니다. */
export function misplaced(parts: Part[], S: Shapes, pose: Record<string, Pose>, answer: Record<string, Pose>): string[] {
  const print = (id: string, p: Pose) => S[id].rims.map((r) => world(p, r).c)
  const same = (a: THREE.Vector3[], b: THREE.Vector3[]) => a.every((x) => b.some((y) => near(x, y, 0.1)))
  const left = parts.filter((p) => !p.fixed)
  return parts.filter((p) => {
    if (p.fixed) return false
    const i = left.findIndex((q) => q.type === p.type && same(print(p.id, pose[p.id]), print(q.id, answer[q.id])))
    if (i < 0) return true
    left.splice(i, 1)
    return false
  }).map((p) => p.name)
}

// ---------- 조립 과제 ----------
const sk = (id: string, offset: number, entities: any[]) => ({ id, type: 'sketch' as const, name: id, plane: 'XY' as const, offset, dir: 1 as const, geo: undefined!, entities })
const ex = (id: string, sketchId: string, distance: number, op: 'add' | 'cut' = 'add') => ({ id, type: 'extrude' as const, name: id, sketchId, op, distance, through: op === 'cut', flip: false })
const O: Pose = { p: [0, 0, 0], q: [0, 0, 0, 1] }
const s2 = Math.SQRT1_2
const block: Doc = [sk('a', 0, [{ id: 'r', kind: 'rect', x: 0, y: 0, w: 60, h: 40 }, { id: 'c', kind: 'circle', cx: 30, cy: 20, d: 12 }]), ex('b', 'a', 20)]
const pinDoc: Doc = [sk('a', 0, [{ id: 'c', kind: 'circle', cx: 0, cy: 0, d: 12 }]), ex('b', 'a', 20), sk('c', 20, [{ id: 'd', kind: 'circle', cx: 0, cy: 0, d: 20 }]), ex('d', 'c', 6)]
const holes = [[12, 12], [68, 12], [12, 48], [68, 48]]
const plate = (h: number): Doc => [sk('a', 0, [{ id: 'r', kind: 'rect', x: 0, y: 0, w: 80, h: 60 }, ...holes.map(([cx, cy], i) => ({ id: `c${i}`, kind: 'circle', cx, cy, d: 8 }))]), ex('b', 'a', h)]
const bolt: Doc = [sk('a', 0, [{ id: 'c', kind: 'circle', cx: 0, cy: 0, d: 8 }]), ex('b', 'a', 20), sk('c', 20, [{ id: 'd', kind: 'poly', cx: 0, cy: 0, s: 13, n: 6 }]), ex('d', 'c', 6)]

export const ASM: AsmTask[] = [
  {
    id: 'asm-pin', title: '20. 핀 꽂기', goal: '뒤집혀 있는 핀을 블록 구멍에 끝까지 꽂으세요.',
    dims: ['블록: 고정', '핀: 머리 밑면이 블록 윗면에 닿게'],
    steps: ['핀 머리 밑면의 둥근 모서리를 클릭하세요. 움직일 쪽을 먼저 고릅니다.', '블록 구멍 윗면의 둥근 모서리를 클릭하세요. 두 원의 중심이 맞고 면이 붙습니다.', '[채점]을 눌러 확인하세요.'],
    hints: ['화면을 돌려 핀 머리와 축이 만나는 선을 찾으세요.', '핀이 반대로 붙었다면 머리의 바깥쪽 모서리를 고른 것입니다. 지우고 다시 해 보세요.'],
    parts: [{ id: 'base', name: '블록', type: 'base', doc: block, start: O, fixed: true }, { id: 'pin', name: '핀', type: 'pin', doc: pinDoc, start: { p: [100, 20, 26], q: [1, 0, 0, 0] } }],
    answer: { pin: { p: [30, 20, 0], q: [0, 0, 0, 1] } },
  },
  {
    id: 'asm-cover', title: '21. 덮개 볼트 체결', goal: '덮개를 받침판에 맞춰 덮고 볼트 4개를 끼우세요.',
    dims: ['받침판 80 × 60 × 15: 고정', '덮개 80 × 60 × 8: 구멍 4개가 모두 맞게', '볼트 4개: 덮개 위에서 끼움'],
    steps: ['덮개 아랫면 구멍의 둥근 모서리와 받침판 윗면 구멍의 둥근 모서리를 차례로 고르세요.', '덮개가 돌아가 있으니 다른 구멍 하나를 더 맞추세요. 두 번째는 보이는 쪽 구멍을 골라도 축이 맞습니다. 구멍 두 개가 맞으면 방향까지 정해집니다.', '볼트 머리 밑면의 둥근 모서리를 고르고 덮개 윗면 구멍에 끼우세요. 4개 반복합니다. 볼트 머리 밑은 [아래에서]로 보면 잘 보입니다.', '[채점]을 눌러 확인하세요.'],
    hints: ['구멍 하나만 맞추면 덮개는 그 축을 중심으로 돌 수 있습니다. 그래서 두 번째 구멍이 필요합니다.', '볼트는 서로 똑같으므로 어느 구멍에 끼워도 됩니다.'],
    parts: [
      { id: 'base', name: '받침판', type: 'base', doc: plate(15), start: O, fixed: true },
      { id: 'cover', name: '덮개', type: 'cover', doc: plate(8), start: { p: [170, 0, 25], q: [0, 0, s2, s2] } },
      ...[0, 1, 2, 3].map((i): Part => ({ id: `b${i}`, name: `볼트${i + 1}`, type: 'bolt', doc: bolt, start: { p: [-10 + i * 28, -45, 0], q: [0, 0, 0, 1] } })),
    ],
    answer: { cover: { p: [0, 0, 15], q: [0, 0, 0, 1] }, ...Object.fromEntries(holes.map(([x, y], i) => [`b${i}`, { p: [x, y, 3], q: [0, 0, 0, 1] } as Pose])) },
  },
  {
    id: 'asm-free', title: '22. 내 부품 조립', free: true, goal: '부품을 하나씩 따로 만든 다음 여기로 불러와 하나로 합쳐 보세요. 실제 제품도 이렇게 만듭니다.',
    dims: ['볼펜 = 몸통 + 심 + 스프링 + 뚜껑', '각각 따로 만들면 하나만 고치거나 다시 쓰기 쉽습니다'],
    steps: ['모형 과제나 자유 연습에서 부품을 만들고, 맨 위 [내 부품에 보관]을 누르세요.', '여기 왼쪽의 [부품 가져오기]에서 부품을 고르세요. 첫 부품은 움직이지 않는 기준이 됩니다.', '구멍과 볼트는 [삽입], 평평한 면을 맞댈 때는 [메이트], 옆면을 나란히 맞출 때는 [플러시]를 쓰세요.', '[간섭 검사]로 서로 파고든 곳이 없는지 확인하고, 다 되면 [조립품 저장]을 누르세요.'],
    hints: ['메이트 하나는 면의 높이만 맞춥니다. 위에 올리려면 메이트로 맞댄 다음, 플러시로 앞면과 옆면을 나란히 맞추세요. 세 번이면 위치가 완전히 정해집니다.'], parts: [], answer: {},
  },
]
export const STANDARD: { name: string; doc: Doc }[] = [{ name: '볼트 M8 × 20', doc: bolt }, { name: '핀 Ø12 × 20', doc: pinDoc }, { name: '구멍 4개 판', doc: plate(8) }]
