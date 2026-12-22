// 조립: "삽입" 구속 하나로 부품을 맞춥니다. 원형 모서리끼리 중심축을 맞추고 면을 붙입니다.
import * as THREE from 'three'
import type { Doc, MeshData } from './types.ts'

export type Rim = { center: [number, number, number]; normal: [number, number, number]; r: number; pts: Float32Array }
export type Pose = { p: [number, number, number]; q: [number, number, number, number] }
export type Part = { id: string; name: string; type: string; doc: Doc; start: Pose; fixed?: boolean }
export type Ref = { part: string; rim: number }
export type Insert = { id: string; move: Ref; to: Ref }
export type AsmTask = { id: string; title: string; goal: string; dims: string[]; steps: string[]; hints: string[]; parts: Part[]; answer: Record<string, Pose> }

const V = (a: ArrayLike<number>) => new THREE.Vector3(a[0], a[1], a[2])
const near = (a: THREE.Vector3, b: THREE.Vector3, t = 0.05) => a.distanceTo(b) < t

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
/** 구속을 순서대로 풀어 각 부품의 자세를 구합니다. 두 번째 구속은 첫 번째 축을 중심으로 돌려서 맞춥니다. */
export function solve(parts: Part[], R: Record<string, Rim[]>, list: Insert[]): { pose: Record<string, Pose>; bad: string[] } {
  const pose: Record<string, Pose> = Object.fromEntries(parts.map((p) => [p.id, p.start]))
  let bad: string[] = []
  for (let pass = 0; pass < 3; pass++) {
    const first: Record<string, Insert> = {}
    for (const c of list) {
      const rm = R[c.move.part][c.move.rim], t = world(pose[c.to.part], R[c.to.part][c.to.rim]), me = pose[c.move.part]
      const now = world(me, rm), q = new THREE.Quaternion(...me.q)
      const f = first[c.move.part]
      let turn: THREE.Quaternion, pivot: THREE.Vector3, shift = new THREE.Vector3()
      if (!f) {
        first[c.move.part] = c
        turn = new THREE.Quaternion().setFromUnitVectors(now.n, t.n.clone().negate())
        pivot = now.c; shift = t.c.clone().sub(now.c)
      } else {
        const ax = world(me, R[f.move.part][f.move.rim])
        const flat = (v: THREE.Vector3) => v.clone().sub(ax.c).projectOnPlane(ax.n)
        const a = flat(now.c), b = flat(t.c)
        if (a.length() < 0.05 || b.length() < 0.05) continue
        turn = new THREE.Quaternion().setFromAxisAngle(ax.n, Math.atan2(a.clone().cross(b).dot(ax.n), a.dot(b)))
        pivot = ax.c
      }
      const nq = turn.clone().multiply(q)
      const np = V(me.p).sub(pivot).applyQuaternion(turn).add(pivot).add(shift)
      pose[c.move.part] = { p: np.toArray() as Pose['p'], q: nq.toArray() as Pose['q'] }
    }
    bad = list.filter((c) => {
      const a = world(pose[c.move.part], R[c.move.part][c.move.rim]), b = world(pose[c.to.part], R[c.to.part][c.to.rim])
      if (first[c.move.part] === c) return !near(a.c, b.c) || a.n.dot(b.n) > -0.999
      // 두 번째부터는 축만 맞으면 됩니다. 맞닿아 숨은 면 대신 보이는 쪽 구멍을 골라도 되게 합니다.
      return a.c.clone().sub(b.c).projectOnPlane(b.n).length() > 0.05 || Math.abs(a.n.dot(b.n)) < 0.999
    }).map((c) => c.id)
  }
  return { pose, bad }
}
/** 원형 모서리의 위치를 지문처럼 비교합니다. 같은 볼트끼리는 어느 구멍에 들어가도 맞습니다. */
export function misplaced(parts: Part[], R: Record<string, Rim[]>, pose: Record<string, Pose>, answer: Record<string, Pose>): string[] {
  const print = (id: string, p: Pose) => R[id].map((r) => world(p, r).c)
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
const sk = (id: string, offset: number, entities: any[]) => ({ id, type: 'sketch' as const, name: id, plane: 'XY' as const, offset, dir: 1 as const, entities })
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
    id: 'asm-pin', title: '14. 핀 꽂기', goal: '뒤집혀 있는 핀을 블록 구멍에 끝까지 꽂으세요.',
    dims: ['블록: 고정', '핀: 머리 밑면이 블록 윗면에 닿게'],
    steps: ['핀 머리 밑면의 둥근 모서리를 클릭하세요. 움직일 쪽을 먼저 고릅니다.', '블록 구멍 윗면의 둥근 모서리를 클릭하세요. 두 원의 중심이 맞고 면이 붙습니다.', '[채점]을 눌러 확인하세요.'],
    hints: ['화면을 돌려 핀 머리와 축이 만나는 선을 찾으세요.', '핀이 반대로 붙었다면 머리의 바깥쪽 모서리를 고른 것입니다. 지우고 다시 해 보세요.'],
    parts: [{ id: 'base', name: '블록', type: 'base', doc: block, start: O, fixed: true }, { id: 'pin', name: '핀', type: 'pin', doc: pinDoc, start: { p: [100, 20, 26], q: [1, 0, 0, 0] } }],
    answer: { pin: { p: [30, 20, 0], q: [0, 0, 0, 1] } },
  },
  {
    id: 'asm-cover', title: '15. 덮개 볼트 체결', goal: '덮개를 받침판에 맞춰 덮고 볼트 4개를 끼우세요.',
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
]
