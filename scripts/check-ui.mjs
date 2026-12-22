// 실제 크롬으로 과제를 끝까지 해 보는 시험. 개발 서버가 켜져 있어야 합니다.
import { chromium } from 'playwright-core'
import { mkdirSync, readFileSync } from 'node:fs'
const out = process.argv[2] ?? 'shots'; mkdirSync(out, { recursive: true })
const b = await chromium.launch({ channel: 'chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0
async function run(part) {
const p = await b.newPage({ viewport: { width: 1440, height: 860 }, acceptDownloads: true })
p.setDefaultTimeout(8000); const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()))
const ok = (n, c, x = '') => { if (!c) bad++; console.log(c ? '  ok ' : 'FAIL ', n, x) }
const T = (id) => p.getByTestId(id), shot = (n) => p.screenshot({ path: `${out}/${n}.png` })
const settle = async () => { await p.waitForTimeout(120); await p.locator('.busy').waitFor({ state: 'detached' }) }
const at = async (x, y) => { const s = T('sketcher'), r = await s.boundingBox(), v = JSON.parse(await s.getAttribute('data-view')); return [r.x + r.width / 2 + (x - v.x) * v.k, r.y + r.height / 2 - (y - v.y) * v.k] }
const click = async (x, y) => { const q = await at(x, y); await p.mouse.move(...q); await p.mouse.click(...q) }
const num = async (l, v, i = 0) => { const n = p.locator('.props').getByLabel(l, { exact: true }).nth(i); await n.fill(String(v)) }
const grade = async () => { await settle(); await T('submit').click(); await T('result').waitFor(); return T('result').innerText() }
const task = async (id) => { await p.locator('.task').selectOption(id); await settle() }

const t0 = Date.now(); await p.goto(process.argv[3] ?? 'http://localhost:5180/', { timeout: 40000 }); await T('sketch').waitFor({ timeout: 15000 }); console.log('첫 로딩', Date.now() - t0, 'ms')
let r
if (part === 1) {
await settle(); await p.waitForTimeout(800); await shot('01-start')
await T('extrude').click(); ok('스케치 없이 돌출하면 안내', (await p.locator('.note').innerText()).includes('먼저 스케치'))
// 1. 블록: 틀리게 -> 불합격 -> 치수 수정 -> 합격
await T('sketch').click(); await T('plane-XY').click(); await click(0, 0); await click(40, 30)
const def = () => T('defined').innerText(), cls = () => p.locator('.sketcher .ent').first().getAttribute('class')
ok('막 그리면 보라색(원점에 붙은 위치만 확정)', (await def()).includes('2개') && (await cls()).includes('free'))
const drag = async (a, b2, button = 'left') => { await p.mouse.move(...a); await p.mouse.down({ button }); await p.mouse.move((a[0] + b2[0]) / 2, (a[1] + b2[1]) / 2); await p.mouse.move(...b2); await p.mouse.up({ button }) }
await T('select').click(); await drag(await at(40, 30), await at(50, 20)); ok('보라색 모서리를 끌면 크기가 변함', (await p.locator('.props').getByLabel('가로', { exact: true }).inputValue()) === '50' && (await p.locator('.props').getByLabel('세로', { exact: true }).inputValue()) === '20')
await num('가로', 60); await shot('02-sketch'); await num('세로', 30); ok('치수를 넣으면 검은색으로 확정', (await def()).includes('모든 치수가 확정') && !(await cls()).includes('free'))
await drag(await at(60, 30), await at(70, 45)); ok('확정된 도형은 안 움직이고 이유를 알림', (await p.locator('.props').getByLabel('가로', { exact: true }).inputValue()) === '60' && (await p.locator('.note').innerText()).includes('풀기'))
const v0 = JSON.parse(await T('sketcher').getAttribute('data-view')); await drag([700, 400], [760, 430], 'middle'); const v1 = JSON.parse(await T('sketcher').getAttribute('data-view')); ok('휠 누르고 끌면 스케치 화면 이동', v1.x < v0.x && v1.y > v0.y && v1.k === v0.k)
await T('finish').click(); await T('extrude').click(); await num('거리', 20)
r = await grade(); await p.waitForTimeout(100); ok('치수가 틀리면 불합격과 이유', r.includes('30인데 40'), r.replace(/\n/g, ' | ')); await shot('03-fail')
await p.locator('.tree button', { hasText: '스케치1' }).click(); await T('edit').click(); await num('세로', 40); await T('finish').click()
r = await grade(); ok('스케치 치수만 고치면 돌출까지 다시 계산되어 합격', r.includes('통과')); await shot('04-pass')
await T('undo').click(); await settle(); ok('실행 취소', !(await grade()).includes('통과'))
await T('redo').click(); ok('다시 실행', (await grade()).includes('통과'))
const [d] = await Promise.all([p.waitForEvent('download'), p.getByText('STEP 저장').click()]); const step = await d.path(); ok('STEP 저장', readFileSync(step, 'utf8').startsWith('ISO-10303-21'))
await p.locator('input[type=file]').setInputFiles({ name: 'a.step', mimeType: 'application/step', buffer: readFileSync(step) }); await p.getByText('올린 STEP 파일이 정답과 같습니다').waitFor(); ok('STEP 비교 합격', true)
await p.locator('input[type=file]').setInputFiles({ name: 'x.step', mimeType: 'application/step', buffer: Buffer.from('garbage') }); await p.getByText('STEP으로 읽지 못했습니다').waitFor(); ok('깨진 STEP 안내', true)
}
if (part === 2) {
// 2. 판: 3D에서 윗면을 클릭해 스케치
await task('plate'); await T('sketch').click(); await T('plane-XY').click(); await click(0, 0); await p.mouse.move(...await at(30, 30)); await p.keyboard.type('80,50'); await p.keyboard.press('Enter')
await T('finish').click(); await T('extrude').click(); await settle()
await p.getByLabel('보기 방향').selectOption('위'); const m = await p.locator('main').boundingBox(); await p.mouse.click(m.x + m.width / 2, m.y + m.height / 2); await p.waitForTimeout(200); await shot('05-face')
await T('sketch').click(); ok('고른 면 위에 스케치', (await p.locator('.props').innerText()).includes('위치 10'))
await T('circle').click(); await click(35, 25); await p.keyboard.type('16'); await p.keyboard.press('Enter'); await shot('06-circle')
await T('finish').click(); await T('cut').click(); r = await grade(); ok('구멍이 5mm 어긋나면 불합격', r.includes('위치가 어긋난')); await shot('07-offcenter')
await p.locator('.tree button', { hasText: '스케치2' }).click(); await T('edit').click(); await num('중심 X', 40); await T('finish').click(); ok('위치를 고치면 합격', (await grade()).includes('통과')); await shot('08-plate')
// 3. 브래킷: 선, 열린 채로 두었다가 이어서 닫기
await task('bracket'); await T('sketch').click(); await T('plane-XZ').click(); await T('line').click()
for (const q of [[0, 0], [60, 0], [60, 10], [10, 10]]) await click(...q); await p.keyboard.press('Escape'); ok('Esc로 끝낸 선이 남아 있음', (await p.locator('.sketcher .ent').count()) === 1); ok('열린 선 경고', (await p.locator('.props').innerText()).includes('닫혀 있지')); await shot('09-open')
for (const q of [[10, 10], [10, 40], [0, 40], [0, 0]]) await click(...q); ok('이어 그려 닫기', (await p.locator('.props').innerText()).includes('선 (닫힘)'))
await T('finish').click(); await T('extrude').click(); await num('거리', 30); ok('브래킷 합격', (await grade()).includes('통과')); await shot('10-bracket')
}
if (part === 3) {
// 4. 축: 회전
await task('shaft'); await T('sketch').click(); await T('plane-XZ').click(); await T('line').click()
for (const q of [[-5, 0], [20, 0], [20, 10], [10, 10], [10, 40], [-5, 40], [-5, 0]]) await click(...q)
await T('finish').click(); await T('revolve').click(); await settle(); ok('축을 넘으면 이유 안내', (await p.locator('.props').innerText()).includes('회전축을 넘어'))
await p.locator('.tree button', { hasText: '스케치1' }).click(); await T('edit').click(); await p.getByText('꼭짓점 좌표').click(); await num('X', 0, 0); await T('finish').click(); ok('축 합격', (await grade()).includes('통과')); await shot('11-shaft')
// 5. 플랜지
await task('flange'); await T('sketch').click(); await T('plane-XY').click(); await click(0, 0); await click(50, 40); await num('가로', 80); await num('세로', 60)
await T('finish').click(); await T('extrude').click(); await num('거리', 12); await settle()
await T('sketch').click(); await T('plane-XY').click(); await T('circle').click(); await click(40, 30); await p.keyboard.type('40'); await p.keyboard.press('Enter'); await T('finish').click(); await T('extrude').click(); await num('거리', 32); await settle()
await T('sketch').click(); await T('plane-XY').click(); await T('circle').click()
for (const [x, y, q] of [[40, 30, 20], [10, 10, 8], [70, 10, 8], [10, 50, 8], [70, 50, 8]]) { await click(x, y); await p.keyboard.type(String(q)); await p.keyboard.press('Enter') }
await T('finish').click(); await T('cut').click(); ok('플랜지 합격(정답과 다른 순서로)', (await grade()).includes('통과')); await T('ghost').click(); await shot('12-flange')
await p.reload(); await T('sketch').waitFor({ timeout: 15000 }); await settle(); ok('새로고침해도 작업 유지', (await p.locator('.tree li').count()) === 6)
ok('확정 상태도 유지', (await p.locator('.tree').innerText()).includes('관통'))
await p.locator('.task').selectOption('free'); await settle(); await shot('13-free')
await p.keyboard.press('s'); await T('plane-XY').click(); await p.keyboard.press('c'); ok('단축키 S, C', ((await T('circle').getAttribute('class')) ?? '').includes('active')); await click(0, 0); await p.keyboard.type('30'); await p.keyboard.press('Enter')
await T('finish').click(); await p.keyboard.press('e'); await settle(); ok('단축키 E로 돌출', (await p.locator('.tree').innerText()).includes('돌출1'))
await p.getByRole('radio', { name: '반대 방향' }).click(); await settle(); await p.locator('.cube button', { hasText: '정면' }).click({ force: true }); await T('extrude').hover(); await p.waitForTimeout(700); await shot('14-tooltip'); ok('도움말 표시', await p.locator('.tool:hover .tt').isVisible())
}
if (part === 4) {
await task('holes4'); await T('sketch').click(); await T('plane-XY').click(); await click(0, 0); await click(50, 30); await num('가로', 100); await num('세로', 60); await T('finish').click(); await T('extrude').click(); await num('거리', 8); await settle()
await T('sketch').click(); await T('plane-XY').click(); await T('circle').click(); await click(15, 15); await p.keyboard.type('8'); await p.keyboard.press('Enter'); await T('finish').click(); await T('cut').click(); await settle()
await T('rectPattern').click(); await num('가로 개수', 2); await num('가로 간격', 70); await num('세로 개수', 2); await num('세로 간격', 30); ok('직사각형 패턴 합격', (await grade()).includes('확정하지 않은')); await shot('20-pattern')
await num('가로 간격', 60); ok('간격이 틀리면 불합격', (await grade()).includes('위치가 어긋난'))
await task('ring'); await T('sketch').click(); await T('plane-XY').click(); await T('circle').click()
for (const q of [90, 30]) { await click(0, 0); await p.keyboard.type(String(q)); await p.keyboard.press('Enter') }
await T('finish').click(); await T('extrude').click(); await settle(); await T('sketch').click(); await T('plane-XY').click(); await T('circle').click(); await click(35, 0); await p.keyboard.type('9'); await p.keyboard.press('Enter'); await num('중심 X', 32.5); await T('finish').click(); await T('cut').click(); await settle()
await T('circPattern').click(); await num('개수', 6); ok('원형 패턴 합격', (await grade()).includes('통과')); await shot('21-ring')
await task('mirror'); await T('sketch').click(); await T('plane-XY').click(); await click(0, 0); await click(50, 30); await num('가로', 100); await num('세로', 40); await T('finish').click(); await T('extrude').click(); await settle()
await T('sketch').click(); await T('plane-XY').click(); await T('circle').click(); await click(20, 20); await p.keyboard.type('20'); await p.keyboard.press('Enter'); await T('finish').click(); await T('extrude').click(); await num('거리', 25); await settle()
await T('mirror').click(); ok('대칭 합격(기준선 자동)', (await grade()).includes('통과')); await shot('22-mirror')
await p.locator('.tree button', { hasText: '스케치2' }).click(); await p.keyboard.press('Delete'); await settle(); ok('바탕을 지우면 따라 만든 작업도 정리', (await p.locator('.tree li').count()) === 2)
}
if (part === 5) {
await task('trim'); await T('sketch').click(); await T('plane-XY').click(); await click(0, 0); await click(50, 30); await num('가로', 60); await num('세로', 40); await T('finish').click(); await T('extrude').click(); await num('거리', 20); await settle()
await p.waitForTimeout(1300); await p.getByLabel('보기 방향').selectOption('정면'); const m2 = await p.locator('main').boundingBox(), cx = m2.x + m2.width / 2, cy = m2.y + m2.height / 2
let got = false; for (let dx = 60; dx < 520 && !got; dx += 9) { await p.mouse.click(cx + dx, cy); got = (await p.locator('.note').count()) > 0 && (await p.locator('.note').innerText()).includes('모서리 1개') }
ok('3D에서 모서리 하나 고르기', got); await shot('23-edge'); await T('fillet').click(); ok('고른 모서리에 모깎기', (await p.locator('.props').innerText()).includes('골라 둔 모서리 1개'))
await p.getByText('세로 모서리 전부').click(); await num('반지름', 8); await T('chamfer').click(); await p.getByText('윗면 둘레', { exact: true }).click(); ok('모깎기+모따기 합격', (await grade()).includes('통과')); await p.getByLabel('보기 방향').selectOption('입체'); await shot('24-trim')
await num('크기', 50); await settle(); ok('너무 큰 모따기 안내', (await p.locator('.props').innerText()).includes('값을 줄여'))
await task('nut'); await T('sketch').click(); await T('plane-XY').click(); await T('poly').click(); await click(0, 0); await p.keyboard.type('24'); await p.keyboard.press('Enter'); await T('circle').click(); await click(0, 0); await p.keyboard.type('14'); await p.keyboard.press('Enter'); await shot('25-nut')
ok('원점 + 숫자 입력이면 바로 완전 확정', (await T('defined').innerText()).includes('모든 치수가 확정')); await T('finish').click(); await T('extrude').click(); await num('거리', 12); ok('너트 합격', (await grade()).includes('통과'))
await task('pillow'); await T('drawing').click(); await p.locator('.sheet svg').waitFor(); await shot('26-drawing'); await p.getByText('도면 닫기').click()
await p.locator('.task').selectOption('free'); await T('sketch').click(); await T('plane-XY').click(); await T('slot').click(); await click(0, 0); await click(20, 0); await shot('27-slot'); await T('finish').click(); await T('extrude').click(); await settle(); ok('슬롯 돌출', (await p.locator('.tree .bad').count()) === 0)
}
if (part === 6) {
const pickRim = async (part, side, near) => { // 화면에서 실제로 보이는 지점을 찾아 클릭
  const q = await p.evaluate(([id, z, n]) => { const A = window.__asm, L = A.rim[id].map((r, i) => ({ r, i })).filter((o) => Math.sign(o.r.normal[2]) === z).sort((a, b) => Math.hypot(a.r.center[0] - n[0], a.r.center[1] - n[1], a.r.center[2] - n[2]) - Math.hypot(b.r.center[0] - n[0], b.r.center[1] - n[1], b.r.center[2] - n[2])); const i = L[0].i
    for (let k = 0; k < L[0].r.pts.length; k += 3) { const s = A.spot(id, i, k), f = A.find(...s); if (f && f.part === id && f.rim === i) return s } return null }, [part, side, near])
  if (!q) return false; await p.mouse.click(...q); return true }
const vw = async (n) => p.getByLabel('보기 방향').selectOption(n)
await p.locator('.task').selectOption('asm-pin'); await p.waitForFunction(() => window.__asm); await p.waitForTimeout(400); await shot('30-asm')
await T('submit').click(); ok('안 끼우면 불합격', (await T('result').innerText()).includes('핀'))
ok('핀 머리 밑면 고르기', await pickRim('pin', -1, [0, 0, 20])); await shot('31-asm-first'); ok('블록 구멍 고르기', await pickRim('base', 1, [30, 20, 20])); await p.waitForTimeout(700); await T('submit').click(); ok('핀 꽂기 합격', (await T('result').innerText()).includes('통과')); await shot('32-asm-pin')
await T('undo').click(); await T('submit').click(); ok('조립 실행 취소', (await T('result').innerText()).includes('아직'))
await p.locator('.task').selectOption('asm-cover'); await p.waitForFunction(() => window.__asm?.rim.cover); await p.waitForTimeout(500); await shot('33-cover')
const join = async (a, b2, va, vb) => { await vw(va); const x = await pickRim(...a); await vw(vb); const y = await pickRim(...b2); await p.waitForTimeout(650); return x && y }
ok('덮개 첫 구멍', await join(['cover', -1, [12, 12, 0]], ['base', 1, [12, 12, 15]], '아래에서', '입체'))
await p.waitForTimeout(200); await shot('34-turned'); ok('덮개 둘째 구멍', await join(['cover', 1, [68, 12, 8]], ['base', 1, [68, 12, 15]], '위', '위'))
for (const [i, [x, y]] of [[12, 12], [68, 12], [12, 48], [68, 48]].entries()) ok(`볼트 ${i + 1}`, await join([`b${3 - i}`, -1, [0, 0, 20]], ['cover', 1, [x, y, 8]], '아래에서', '위'))
await vw('입체'); await T('submit').click(); ok('덮개 체결 합격(볼트 순서 바꿔도)', (await T('result').innerText()).includes('통과'), await T('result').innerText()); await shot('35-cover')
await p.reload(); await p.waitForFunction(() => window.__asm); await T('submit').click(); ok('조립도 저장됨', (await T('result').innerText()).includes('통과'))
}
ok(`${part}부 콘솔 오류 없음`, !errs.length, errs.join('\n')); await p.close()
}
// 과제 묶음은 서로 독립이라 3개씩 동시에 돌립니다 (저장 공간도 따로)
const res = []
const todo = (process.argv[4] ?? '1,2,3,4,5,6').split(',').map(Number)
await Promise.all([0, 1, 2].map(async () => { for (let n; (n = todo.shift());) res.push(await run(n).then(() => ({}), (reason) => ({ status: 'rejected', n, reason }))) }))
res.forEach((x) => { if (x.status === 'rejected') { bad++; console.log(`FAIL ${x.n}부 중단:`, String(x.reason).slice(0, 500)) } })
await b.close(); console.log(bad ? `실패 ${bad}` : '모두 통과'); process.exit(bad ? 1 : 0)
