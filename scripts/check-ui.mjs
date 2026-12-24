// 실제 크롬으로 과제를 끝까지 해 보는 시험. 개발 서버가 켜져 있어야 합니다.
import { chromium } from 'playwright-core'
import { mkdirSync, readFileSync } from 'node:fs'
import { TASKS } from '../src/tasks.ts'
const out = process.argv[2] ?? 'shots'; mkdirSync(out, { recursive: true })
const b = await chromium.launch({ channel: 'chrome', args: process.env.CI ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=d3d11', '--ignore-gpu-blocklist'] })
let bad = 0
const pages = {}
async function run(part) {
const p = pages[part] = await b.newPage({ viewport: { width: 1440, height: 860 }, acceptDownloads: true })
p.setDefaultTimeout(5000); await p.addInitScript(() => { if (!localStorage.getItem('dd.coach')) localStorage.setItem('dd.coach', '{"seen":true}') }); await p.addInitScript(() => { const o = Element.prototype.setAttribute; Element.prototype.setAttribute = function (k, v) { if (k === 'd' && String(v).includes('NaN')) console.error('NaN 경로: ' + this.getAttribute('class') + ' ' + document.querySelector('.sketcher')?.getAttribute('class')); return o.call(this, k, v) } }); const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()))
const ok = (n, c, x = '') => { if (!c) bad++; console.log(c ? '  ok ' : 'FAIL ', n, x) }
const T = (id) => p.getByTestId(id), shot = (n) => p.screenshot({ path: `${out}/${n}.png` })
const settle = async () => { await p.waitForTimeout(120); await p.locator('.busy').waitFor({ state: 'detached' }) }
const at = async (x, y) => { const s = T('sketcher'), r = await s.boundingBox(), v = JSON.parse(await s.getAttribute('data-view')); return [r.x + r.width / 2 + (x - v.x) * v.k, r.y + r.height / 2 - (y - v.y) * v.k] }
const click = async (x, y) => { const q = await at(x, y); await p.mouse.move(...q); await p.mouse.click(...q) }
const num = async (l, v, i = 0) => { const n = p.locator('.props').getByLabel(l, { exact: true }).nth(i); await n.fill(String(v)) }
const grade = async () => { await settle(); await T('submit').click(); await T('result').waitFor(); return T('result').innerText() }
const task = async (id) => { await p.locator('.task').selectOption(id); await settle() }

const t0 = Date.now(); await p.goto(process.argv[3] || 'http://localhost:5180/', { timeout: 40000 }); await T('sketch').waitFor({ timeout: 15000 }); console.log('첫 로딩', Date.now() - t0, 'ms')
let r
if (part === 1) {
await settle(); await p.waitForTimeout(800); await shot('01-start')
await T('extrude').click(); ok('스케치 없이 돌출하면 안내', (await p.locator('.note').innerText()).includes('먼저 스케치'))
// 1. 블록: 틀리게 -> 불합격 -> 치수 수정 -> 합격
await T('sketch').click(); await T('plane-XY').click(); await click(0, 0); await click(40, 30)
const def = () => T('defined').innerText(), cls = () => p.locator('.sketcher .ent').first().getAttribute('class')
ok('막 그리면 보라색(원점에 붙은 위치만 확정)', (await def()).includes('2개') && (await cls()).includes('free'))
const drag = async (a, b2, button = 'left') => { await p.mouse.move(...a); await p.mouse.down({ button }); await p.mouse.move((a[0] + b2[0]) / 2, (a[1] + b2[1]) / 2); await p.mouse.move(...b2); await p.mouse.up({ button }) }
await T('select').click(); await drag(await at(40, 30), await at(50, 20)); await p.waitForTimeout(100); ok('보라색 모서리를 끌면 크기가 변함', (await p.locator('.props').getByLabel('가로', { exact: true }).inputValue()) === '50' && (await p.locator('.props').getByLabel('세로', { exact: true }).inputValue()) === '20')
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
for (const q of [[0, 0], [60, 0], [60, 10], [10, 10]]) await click(...q); await p.keyboard.press('Escape'); await p.waitForTimeout(100); ok('Esc로 끝낸 선이 남아 있음', (await p.locator('.sketcher .ent').count()) === 3); ok('열린 선 경고', (await p.locator('.props').innerText()).includes('선 (열림)')); await shot('09-open')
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
await p.locator('.task').selectOption('free'); await T('sketch').click(); await T('plane-XY').click(); await T('slot').click(); await click(0, 0); await click(20, 0); await click(20, 5); await shot('27-slot'); await T('finish').click(); await T('extrude').click(); await settle(); ok('슬롯 돌출', (await p.locator('.tree .bad').count()) === 0)
}
const pickRim = async (part, side, near) => { // 화면에서 실제로 보이는 지점을 찾아 클릭
  const q = await p.evaluate(([id, z, n]) => { const A = window.__asm, L = A.rim[id].map((r, i) => ({ r, i })).filter((o) => Math.sign(o.r.normal[2]) === z).sort((a, b) => Math.hypot(a.r.center[0] - n[0], a.r.center[1] - n[1], a.r.center[2] - n[2]) - Math.hypot(b.r.center[0] - n[0], b.r.center[1] - n[1], b.r.center[2] - n[2])); const i = L[0].i
    for (let k = 0; k < L[0].r.pts.length; k += 3) { const s = A.spot(id, i, k), f = A.find(...s); if (f && f.part === id && f.rim === i) return s } return null }, [part, side, near])
  if (!q) return false; await p.mouse.click(...q); return true }
const vw = async (n) => p.getByLabel('보기 방향').selectOption(n)
if (part === 6) {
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
const answer = (id) => TASKS.find((t) => t.id === id).answer
const open = async (id, doc) => {
  await p.locator('.task').selectOption(id === 'block' ? 'plate' : 'block'); await p.evaluate(([i, d]) => localStorage.setItem('dd.doc.' + i, JSON.stringify(d)), [id, doc])
  await p.locator('.task').selectOption(id); await settle() }
const top = async () => { await p.getByLabel('보기 방향').selectOption('위'); await p.waitForTimeout(150); const m = await p.locator('main').boundingBox(); await p.mouse.click(m.x + m.width / 2, m.y + m.height / 2) }
// 7~9: 구속조건, 치수 도구, 스케치 고치기, 설계 변경, 매개변수, 측정, 단면, 구멍 종류, 스윕, 로프트
const val = (l, i = 0) => p.locator('.props').getByLabel(l, { exact: true }).nth(i).inputValue()
const note = async () => (await p.locator('.note').allInnerTexts()).join(' ')
const on3 = async (q) => { await p.waitForTimeout(60); return p.evaluate((v) => window.__view.px(v), q) }
const hit3 = async (q) => { const s = await on3(q); await p.mouse.move(...s); await p.waitForTimeout(60); await p.mouse.click(...s); await p.waitForTimeout(80) }
const start = async (plane = 'XY') => { await T('sketch').click(); await T(`plane-${plane}`).click() }
const type = async (t) => { await p.keyboard.type(String(t)); await p.keyboard.press('Enter'); await p.waitForTimeout(60) }
const menu = async (loc, text) => { await loc.click({ button: 'right' }); await p.locator('.ctx button', { hasText: text }).first().click(); await p.waitForTimeout(60) }
const node = (t) => p.locator('.tree button', { hasText: t }).first()
if (part === 7) {
await task('link'); await start(); await T('circle').click(); await click(0, 0); await type(40); await click(60, 0); await type(24)
await T('line').click(); await click(4, 19.6); await click(62, 11.8); await p.keyboard.press('Escape'); await click(4, -19.6); await click(62, -11.8); await p.keyboard.press('Escape')
await T('k:tan').click(); for (const y of [1, -1]) for (const c of [[-20, 0], [72, 0]]) { await click(30, 15.8 * y); await click(...c) }
await p.locator('.ent-card[data-kind=circle] .name').nth(1).click(); await num('중심 X', 60); await shot('50-link'); ok('접선 네 번과 치수로 완전 구속', (await T('defined').innerText()).includes('모든 치수가 확정'), await T('defined').innerText())
await T('circle').click(); await click(0, 0); await type(16); await click(60, 0); await type(10); await T('finish').click(); await T('extrude').click(); await num('거리', 10); r = await grade(); ok('연결 링크 합격', r.includes('통과'), r.replace(/\n/g, ' | ')); await shot('51-link3d')
await p.locator('.task').selectOption('free'); await settle(); await start(); await click(10, 10); await click(60, 40)
// 치수 도구: 선을 고르고 자리를 찍으면 바로 숫자를 넣습니다
await p.keyboard.press('d'); await click(35, 10); await click(35, -10); await p.waitForTimeout(80); await shot('52-dim'); await T('dimedit').fill('80'); await p.keyboard.press('Enter'); await p.waitForTimeout(80); ok('치수 도구로 가로 80, 왼쪽 끝은 그대로', (await val('가로')) === '80' && (await val('시작 X')) === '10', await val('시작 X'))
await click(10, 25); await click(-10, 25); await p.waitForTimeout(80); await T('dimedit').fill('d0/2'); await p.keyboard.press('Enter'); await p.waitForTimeout(80); ok('치수 칸에 다른 치수의 이름으로 식 넣기', (await val('세로')) === 'd0/2', await val('세로')); ok('식 결과가 화면에 40', (await p.locator('.dimg text').allTextContents()).some((t) => t.includes('40')))
await T('select').click(); const dm = p.locator('.dimg text').first(), db = await dm.boundingBox(); await p.mouse.click(db.x + db.width / 2, db.y + db.height / 2); await T('dimedit').fill('100'); await p.keyboard.press('Enter'); await p.waitForTimeout(100); ok('도형이 화면 밖으로 커지면 다시 맞춤', (await at(110, 60))[0] < 1160); ok('치수 숫자를 눌러 100으로 바꾸면 식도 따라 50', (await p.locator('.dimg text').allTextContents()).join().includes('50'), (await p.locator('.dimg text').allTextContents()).join())
await T('k:perp').click(); const n0 = await p.locator('[data-con]').count(); await click(60, 10); await click(60, 60); ok('있으나 마나 한 구속은 이유를 알려 줌', (await note()).length > 5, await note()); void n0; await p.keyboard.press('Escape')
await p.keyboard.press('F8'); await p.waitForTimeout(60); const marks = await p.locator('.mark').count(); await shot('53-marks'); await p.keyboard.press('F9'); await p.waitForTimeout(60); ok('F8, F9로 구속 기호를 켜고 끔', marks >= 4 && (await p.locator('.mark').count()) < marks, `${marks}`)
// 고치기: 자르기, 모깎기, 간격띄우기, 대칭, 보조선, 상자로 고르기
await p.locator('.task').selectOption('block'); await settle(); await open('free', []); await start(); await T('line').click(); await click(0, 0); await click(60, 0); await p.keyboard.press('Escape'); await click(30, -20); await click(30, 20); await p.keyboard.press('Escape')
await p.keyboard.press('t'); await click(30, -10); await p.waitForTimeout(80); ok('자르기: 만나는 곳까지만 지움', (await p.locator('.sketcher .ent').count()) === 2 && (await p.locator('.sketcher .ent').nth(1).getAttribute('d')).includes('30'), await p.locator('.sketcher .ent').nth(1).getAttribute('d')); await shot('54-trim')
await p.keyboard.press('Escape'); const a1 = await at(-10, 30), a2 = await at(70, -10); await p.mouse.move(...a1); await p.mouse.down(); await p.mouse.move(400, 500); await p.mouse.move(...a2); await p.mouse.up(); await p.waitForTimeout(60); ok('상자로 모두 고르기', (await p.locator('.sketcher .ent.on').count()) === 2); await p.keyboard.press('Delete'); await p.waitForTimeout(60); ok('Delete로 지우기', !(await p.locator('.sketcher .ent').count()))
await T('rect').click(); await click(0, 0); await type('60,40'); await T('round').click(); await click(60, 40); await p.waitForTimeout(60); await type(8); await p.waitForTimeout(80); ok('스케치 모깎기: 찍고 바로 반지름 8', (await p.locator('.sketcher .ent').count()) === 5 && (await p.locator('.dimg text').allTextContents()).includes('R8'), `${await p.locator('.sketcher .ent').count()} ${await note()}`); await shot('55-round')
await T('offset').click(); await click(30, 0); await click(30, -10); await p.waitForTimeout(80); ok('간격띄우기: 모양 전체를 띄움', (await p.locator('.sketcher .ent').count()) === 10, `${await p.locator('.sketcher .ent').count()} ${await note()}`); await shot('56-offset')
await p.keyboard.press('Escape'); await menu(T('sketcher'), '스케치 마무리'); ok('오른쪽 버튼 메뉴로 마무리', !(await p.locator('.sketcher').count()))
await open('free', []); await start(); await T('line').click(); await click(0, -20); await click(0, 30); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await click(0, 20); await T('aux').click(); ok('보조선으로 바꾸기', (await p.locator('.sketcher .ent.aux').count()) === 1); await T('circle').click(); await click(20, 10); await type(10); await p.keyboard.press('Escape'); await click(25, 10); await T('mirror2').click(); await click(0, 25); await p.waitForTimeout(100); ok('대칭 복사', (await p.locator('.sketcher .ent').count()) === 3, `${await p.locator('.sketcher .ent').count()} ${await note()}`); await shot('57-mirror')
}
if (part === 8) {
await task('edit'); ok('설계 변경: 부품이 주어짐', (await p.locator('.tree').innerText()).includes('귀퉁이 구멍')); await p.waitForTimeout(300); await shot('60-edit'); r = await grade(); ok('고치기 전에는 불합격', r.includes('아직'))
await node('스케치1').dblclick(); await num('가로', 120); await T('finish').click(); await node('돌출1').click(); await num('거리', 15); await node('직사각형패턴1').click(); await num('가로 간격', 100); r = await grade(); ok('치수 셋만 고쳐 합격', r.includes('통과'), r.replace(/\n/g, ' | ')); await shot('61-edit')
await menu(node('직사각형패턴1'), '억제'); await settle(); ok('억제', (await node('직사각형패턴1').innerText()).includes('억제됨') && (await grade()).includes('아직')); await menu(node('직사각형패턴1'), '억제 풀기'); ok('억제 풀기', (await grade()).includes('통과'))
await menu(node('돌출1'), '여기까지만'); await settle(); await shot('62-rollback'); ok('부품 끝을 위로 옮기면 뒤 작업이 빠짐', (await p.locator('.node.off').count()) > 2 && (await p.locator('.endmark.live').count()) === 1); await p.locator('.endmark.live').click(); ok('다시 끝까지', (await grade()).includes('통과'))
await menu(node('돌출1'), '이름 바꾸기'); await p.locator('input.node').fill('판'); await p.keyboard.press('Enter'); ok('이름 바꾸기', (await p.locator('.tree').innerText()).includes('판')); await menu(node('판'), '아래로'); ok('바탕이 되는 작업은 순서를 못 바꾸고 이유를 알림', (await note()).includes('순서'))
// 매개변수
await open('free', answer('block')); await T('param').click(); await p.getByRole('button', { name: '＋ 새 이름' }).click(); await shot('63-params'); const nm = p.locator('.params tbody input').first(); await nm.fill('두께'); await p.keyboard.press('Enter'); await p.getByLabel('두께 식').fill('12'); await p.keyboard.press('Enter'); await p.locator('.dialog header button').click()
await node('e1').click(); await num('거리', '두께*2'); await p.keyboard.press('Enter'); await settle(); await node('e1').click(); await settle(); ok('돌출 거리에 식', (await p.locator('.props').innerText()).includes('60 × 40 × 24'), (await p.locator('.props').innerText()).slice(0, 80))
await T('param').click(); await p.getByLabel('두께 식').fill('15'); await p.keyboard.press('Enter'); await p.locator('.dialog header button').click(); await settle(); ok('이름 값만 바꾸면 부품이 따라 바뀜', (await p.locator('.props').innerText()).includes('60 × 40 × 30'))
await p.getByLabel('재질').selectOption({ index: 1 }); await p.waitForTimeout(80); ok('재질을 고르면 질량', /\d g/.test(await T('mass').innerText()), await T('mass').innerText())
// 측정, 단면
await T('measure').click(); await hit3([30, 20, 30]); const m1 = await T('measured').innerText(); await hit3([60, 20, 15]); const m2 = await T('measured').innerText(); ok('측정: 면 하나, 그다음 두 면의 각도', m1.includes('2,400'), m1.replace(/\n/g, ' ')); ok('두 면 사이 각도 90', m2.includes('90'), m2.replace(/\n/g, ' ')); await shot('64-measure'); await T('measure').click()
await open('free', answer('pillow')); await T('section').click(); await settle(); await shot('65-section'); ok('단면 보기', await T('cutter').isVisible()); await p.getByLabel('자르는 위치').fill('10').catch(() => {}); await T('section').click()
// 손잡이로 돌출 거리 끌기, 면까지 돌출
await open('free', answer('block')); await node('e1').click(); await p.waitForTimeout(200); const h = await p.evaluate(() => window.__view.grip()); ok('돌출 화살표가 보임', !!h); if (h) { await p.mouse.move(...h); await p.mouse.down(); await p.mouse.move(h[0], h[1] - 40); await p.mouse.move(h[0], h[1] - 80); await shot('66-handle'); await p.mouse.up(); await settle(); ok('화살표를 끌면 거리가 커짐', Number(await val('거리')) > 20, await val('거리')) }
}
if (part === 9) {
await task('pipe'); await start(); await T('circle').click(); await click(0, 0); await type(12); await T('finish').click(); await start('XZ'); await T('line').click(); await click(0, 0); await click(0, 40); await p.keyboard.press('a'); await click(20, 60); await p.keyboard.press('l'); await click(60, 60); await p.keyboard.press('Escape'); await shot('70-path'); await T('finish').click(); await T('sweep').click(); r = await grade(); ok('굽은 손잡이 합격', r.includes('통과'), r.replace(/\n/g, ' | ')); await shot('71-pipe')
// 구멍 종류: 자리파기, 접시, 나사
await open('free', answer('block')); await hit3([20, 20, 20]); await T('hole').click(); await settle(); await p.getByLabel('나사 규격').selectOption('M6'); await p.getByLabel('구멍 종류').selectOption('cbore'); await settle(); await shot('72-cbore'); ok('자리파기 구멍', !(await p.locator('.tree .bad').count()) && Number(await val('자리 지름')) > 6, await val('자리 지름')); await p.getByLabel('구멍 종류').selectOption('csink'); await settle(); ok('접시 구멍', !(await p.locator('.tree .bad').count())); await p.getByLabel('구멍 종류').selectOption('tap'); await settle(); ok('나사 구멍은 M6이면 5', (await val('지름')) === '5', await val('지름'))
// 로프트: 떨어진 두 단면
await open('free', []); await start(); await click(0, 0); await click(40, 40); await T('finish').click(); await T('plane').click(); await T('plane-XY').click(); await num('떨어진 거리', 30); await settle(); await T('sketch').click(); await T('circle').click(); await click(20, 20); await type(20); await T('finish').click(); await T('loft').click(); await settle(); await shot('73-loft'); ok('로프트', !(await p.locator('.tree .bad').count()) && (await p.locator('.tree').innerText()).includes('로프트'), (await p.locator('.tree').innerText()) + (await note()))
// 투영: 바탕이 커지면 구멍이 따라감
await open('free', answer('block')); await hit3([20, 20, 20]); await T('sketch').click(); await T('project').click(); await click(60, 20); await p.waitForTimeout(100); ok('형상 투영', (await p.locator('.sketcher .ent.proj').count()) >= 1, await note()); await T('circle').click(); await click(45, 20); await type(10); await p.keyboard.press('Escape'); await p.keyboard.press('d'); await click(60, 25); await click(45, 20); await click(52, 45); await p.waitForTimeout(80); await T('dimedit').fill('15'); await p.keyboard.press('Enter'); await shot('74-project'); await T('finish').click(); await T('cut').click(); await settle()
await node('s1').dblclick(); await num('가로', 90); await T('finish').click(); await settle(); const c9 = await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('dd.doc.free')), g = d.filter((f) => f.type === 'sketch')[1].geo, c = g.cur.find((q) => q.kind === 'circle'); return g.pts.find((q) => q.id === c.c).x }); ok('판이 90으로 커지면 모서리에서 15인 구멍은 75로', Math.abs(c9 - 75) < 1e-4, `${c9}`); await shot('75-follow')
// 면까지 돌출
await open('free', answer('pulley')); await settle(); ok('답안 열기', !(await p.locator('.tree .bad').count()))
await open('free', [{ id: 'a', type: 'sketch', name: '바닥', plane: 'XY', offset: 0, dir: 1, entities: [{ id: 'r', kind: 'rect', x: 0, y: 0, w: 60, h: 40 }] }, { id: 'b', type: 'extrude', name: '큰 블록', sketchId: 'a', op: 'add', distance: 30, through: false, flip: false }, { id: 'c', type: 'sketch', name: '옆 그림', plane: 'XY', offset: 0, dir: 1, entities: [{ id: 'r', kind: 'rect', x: 60, y: 0, w: 30, h: 40 }] }, { id: 'd', type: 'extrude', name: '옆 돌출', sketchId: 'c', op: 'add', distance: 10, through: false, flip: false }]); ok('예전에 저장한 부품도 열림', !(await p.locator('.tree .bad').count()) && (await p.locator('.props').innerText()).includes('90 × 40 × 30'), (await p.locator('.props').innerText()).slice(0, 60))
await node('옆 돌출').click(); await p.getByRole('radio', { name: /면까지/ }).click(); await hit3([30, 20, 30]); await settle(); ok('면까지 돌출', (await node('옆 돌출').innerText()).includes('면까지') && !(await p.locator('.tree .bad').count()), await note()); await shot('76-toface')
await node('바닥').click({ button: 'right' }); await shot('77-menu'); await p.keyboard.press('Escape'); await p.getByText('단축키').click(); await shot('78-help'); ok('단축키 표', await p.locator('.dialog').isVisible())
}
// 20~30: 여러 상태에서 화면에 보이는 버튼을 하나도 빠짐없이 눌러 봅니다. 눌러도 화면이 그대로면 실패입니다.
const half = part >= 40 ? 1 : 0, STATES = Object.fromEntries(Object.entries({ '빈 화면': () => open('block', []), '평면 고르는 중': async () => { await open('block', []); await T('sketch').click() }, '빈 스케치': async () => { await open('block', []); await T('sketch').click(); await T('plane-XY').click() },
    '도형이 있는 스케치': async () => { await open('block', []); await T('sketch').click(); await T('plane-XY').click(); await click(0, 0); await click(40, 30); await T('select').click(); const q = await at(20, 30); await p.mouse.click(...q) },
    '완성된 몸체': () => open('holes4', answer('holes4')), '면을 고른 상태': async () => { await open('holes4', answer('holes4')); await top() }, '도면이 열린 상태': async () => { await open('holes4', answer('holes4')); await T('drawing').click(); await p.locator('.sheet svg').waitFor() },
    '정답 겹치고 채점까지 한 상태': async () => { await open('holes4', answer('holes4')); await T('ghost').click(); await T('submit').click(); await T('result').waitFor() },
    '자유 연습': () => open('free', answer('block')), '구멍 특성 창': async () => { await open('block', answer('block')); await top(); await T('hole').click(); await settle() }, '쉘 특성 창': async () => { await open('block', answer('block')); await top(); await T('shell').click(); await settle() },
}).map(([k, v], i) => [20 + i + half * 20, { [k]: v }]))
if (STATES[part]) {
  let pressed = 0
  await p.evaluate(() => localStorage.setItem('dd.more', 'true')); await p.reload(); await T('sketch').waitFor({ timeout: 15000 }); let events = 0
  p.on('download', () => events++); p.on('filechooser', () => events++)
  const sig = () => p.evaluate(() => document.getElementById('root').outerHTML.replace(/ (style|title|data-under)="[^"]*"/g, ''))
  // 스케치나 도면에 덮여 사람 눈에 안 보이는 방향 상자는 셈에서 뺍니다
  const cover = () => p.evaluate(() => { const on = !!document.querySelector('.sketcher,.sheet'); document.querySelectorAll('.viewer button').forEach((b) => b.toggleAttribute('data-under', on)) })
  const LIST = 'button:not([data-under]):visible:enabled:not([aria-current="true"]):not([aria-checked="true"]):not(.tool.active:not([data-testid=drawing]):not([data-testid=ghost]):not([data-testid=sketch]):not([data-testid=marks]):not([data-testid=dofs]))'
  for (const [name, make] of Object.entries(STATES[part])) {
    await make(); await p.waitForTimeout(100); await cover()
    const names = await p.locator(LIST).evaluateAll((l) => l.map((x) => x.getAttribute('aria-label') || x.textContent.trim() || x.className)), dead = []
    const base = await sig()
    for (let i = half; i < names.length; i += 2) {
      // 도구 설명과 버튼 초점은 무시하고, 화면이 바뀌었을 때만 처음 상태로 되돌립니다
      if (i > half && (await sig()) !== base) { await make(); await p.waitForTimeout(60); await cover() }
      const el = p.locator(LIST).nth(i)
      if (!(await el.count())) { const has = await p.locator(LIST).evaluateAll((l) => l.map((x) => x.getAttribute('aria-label') || x.textContent.trim() || x.className)); dead.push(`${names[i]}(처음에만 있던 버튼: ${names.filter((n) => !has.includes(n)).join()})`); continue }
      // 방향 상자의 뒤쪽 면은 원래 안 보이므로, 그 면은 [보기 방향] 목록으로 확인합니다
      const back = await el.evaluate((x) => { const r = x.getBoundingClientRect(); return !!x.closest('.cube') && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) !== x })
      const canvas = await el.evaluate((x) => !!x.closest('.viewer')), before = await sig(), pic = canvas && (await p.locator('main').screenshot()), e0 = events
      if (back) { await p.getByLabel('보기 방향').selectOption(names[i]); await p.waitForTimeout(80); if (pic.equals(await p.locator('main').screenshot())) dead.push(names[i]); pressed++; continue }
      const hit = await el.click({ timeout: 2000 }).then(() => true, () => false)
      let changed = false
      for (let k = 0; k < 12 && hit && !changed; k++) { await p.waitForTimeout(k ? 80 : 20); changed = events > e0 || (await sig()) !== before || (pic && k > 0 && !pic.equals(await p.locator('main').screenshot())) }
      if (!changed) dead.push(names[i] + (hit ? '' : '(가려짐)'))
      if (await p.locator('.intro').count()) await p.getByRole('button', { name: '건너뛰기' }).click() // 코치의 첫 화면을 여는 단추였으면 닫고 이어 갑니다
      const calm = await p.locator('.busy').waitFor({ state: 'detached', timeout: 6000 }).then(() => true, () => false)
      if (!calm) dead.push(names[i] + '(계산이 안 끝남)')
      if (!(await p.locator('.app').count())) { dead.push(names[i] + '(화면이 죽음)'); await p.reload(); await T('sketch').waitFor({ timeout: 15000 }) }
      if (await p.locator('.sketcher').count()) await T('finish').click().catch(() => {})
      pressed++ }
    ok(`[${name}] 버튼 ${names.length}개`, !dead.length && names.length > 5, dead.join(', '))
  }
  console.log(`      ${part}부에서 누른 버튼 ${pressed}번`)
}
if (part === 10) {
await open('holes4', answer('holes4')); await T('drawing').click(); await p.locator('.sheet svg').waitFor(); await T('ghost').click(); ok('도면이 열린 채 정답 겹치기를 누르면 도면이 닫히고 겹쳐 보임', !(await p.locator('.sheet').count()) && (await p.locator('.note').innerText()).includes('주황색')); await shot('40-ghost')
await T('drawing').click(); await p.locator('.sheet svg').waitFor(); await T('submit').click(); await T('result').waitFor(); ok('도면이 열린 채 채점하면 결과가 보임', !(await p.locator('.sheet').count()))
await T('drawing').click(); await p.locator('.sheet svg').waitFor(); await T('drawing').click(); ok('도면을 다시 누르면 닫힘', !(await p.locator('.sheet').count()))
await T('drawing').click(); await p.locator('.sheet svg').waitFor(); await p.keyboard.press('Escape'); ok('Esc로 도면 닫힘', !(await p.locator('.sheet').count()))
let lost = 0; p.on('console', (m) => /context/i.test(m.text()) && /lost|too many/i.test(m.text()) && !/loseContext/.test(m.text()) && lost++)
for (let i = 0; i < 30; i++) await p.locator('.task').selectOption(TASKS[i % TASKS.length].id)
await p.waitForTimeout(120); await p.locator('.busy').waitFor({ state: 'detached', timeout: 15000 }) /* 여러 쪽을 함께 돌리면 5초 가까이 걸립니다 */; const alive = await p.locator('main canvas').first().evaluate((c) => !(c.getContext('webgl2')?.isContextLost() ?? true)); ok('과제를 30번 바꿔도 3D 화면이 살아 있음', alive, `경고 ${lost}`)
{ // 엔진을 일부러 멈춰 봅니다
  await open('block', answer('block')); const why = p.evaluate(() => window.__cad.hang().then(() => 'done', (e) => e.message)); ok('엔진이 멈추면 15초 뒤 스스로 다시 켜짐', (await why) === 'timeout')
  ok('다시 켠 뒤 채점까지 됨', (await grade()).includes('통과')) }
}
if (part === 11) {
await open('block', answer('block')); await top(); await p.waitForTimeout(150); await T('hole').click(); await settle(); ok('면을 찍고 구멍', (await p.locator('.tree').innerText()).includes('구멍') && !(await p.locator('.tree .bad').count())); await shot('41-hole')
await p.getByText('내 부품에 보관').click(); ok('내 부품에 보관', (await p.locator('.note').innerText()).includes('내 부품 조립'))
await open('block', answer('block')); await top(); await p.waitForTimeout(150); await T('shell').click(); await settle(); ok('윗면을 연 쉘', !(await p.locator('.tree .bad').count())); await p.getByLabel('보기 방향').selectOption('입체'); await shot('42-shell')
await p.locator('.task').selectOption('asm-free'); await p.waitForFunction(() => window.__asm); await shot('43-free-empty')
for (const id of ['clash', 'asmstep']) { await T(id).click(); ok(`부품 없이 ${id}: 안내`, (await p.locator('.note').innerText()).length > 5) }
const bring = async (label) => { const n = await p.locator('.parts > li').count(); await p.getByLabel('부품 가져오기').selectOption({ label }); await p.waitForFunction((k) => window.__asm?.parts.length === k, n + 1); await p.waitForTimeout(150) }
const own = (await p.getByLabel('부품 가져오기').locator('optgroup[label="내 부품"] option').first().innerText()); await bring(own); await bring('구멍 4개 판'); await bring('볼트 M8 × 20'); await shot('44-parts')
const ids = await p.evaluate(() => window.__asm.parts.map((q) => q.id))
const face = async (k, n) => { const q = await p.evaluate(([id, n]) => { const A = window.__asm, i = A.shape[id].flats.findIndex((f) => f.normal.every((v, a) => Math.abs(v - n[a]) < 0.01)); return A.facePt(id, i).find((s) => { const f = A.find(...s); return f && f.part === id && f.face === i }) ?? null }, [ids[k], n]); if (q) await p.mouse.click(...q); return !!q }
const mated = async (a, na, va, b2, nb, vb) => { await vw(va); const x = await face(a, na); await vw(vb); const y = await face(b2, nb); await p.waitForTimeout(650); return x && y }
await T('mate').click(); ok('메이트: 판 밑면을 내 부품 윗면에', await mated(1, [0, 0, -1], '아래에서', 0, [0, 0, 1], '위') && (await p.locator('.parts .mate').count()) === 1, await p.locator('.note').allInnerTexts().then(String)); await T('flush').click(); ok('플러시로 옆면과 앞면을 나란히', await mated(1, [1, 0, 0], '우측', 0, [1, 0, 0], '우측') && await mated(1, [0, -1, 0], '정면', 0, [0, -1, 0], '정면') && (await p.locator('.parts .mate').count()) === 3, String(await p.locator('.note').allInnerTexts())); await vw('입체'); await shot('45-mate')
await T('insert').click(); const hole = await p.evaluate((id) => window.__asm.rim[id].filter((r) => r.normal[2] > 0.9).sort((a, b) => b.center[0] - a.center[0])[0].center, ids[1]), head = await p.evaluate((id) => window.__asm.rim[id].filter((r) => r.normal[2] < -0.9).sort((a, b) => b.center[2] - a.center[2])[0].center, ids[2])
await vw('아래에서'); const h1 = await pickRim(ids[2], -1, head); await vw('위'); const h2 = await pickRim(ids[1], 1, hole); await p.waitForTimeout(650); ok('삽입: 볼트를 판 구멍에', h1 && h2 && (await p.locator('.parts .mate').count()) === 4); await vw('입체'); await shot('46-free-asm')
await T('clash').click(); await p.waitForFunction(() => /간섭|파고든/.test(document.querySelector('.note')?.textContent ?? '')); ok('간섭 검사: 구멍 없는 곳에 박힌 볼트를 찾아냄', (await p.locator('.note').innerText()).includes('볼트'), await p.locator('.note').innerText())
const [dl] = await Promise.all([p.waitForEvent('download'), T('asmstep').click()]); ok('조립품 STEP 저장', readFileSync(await dl.path(), 'utf8').startsWith('ISO-10303-21'))
{ const n = () => p.locator('.parts .mate').count(), saw = []
  await p.locator('.parts .mate button').last().click(); saw.push((await n()) === 3); await T('undo').click(); saw.push((await n()) === 4); await T('redo').click(); saw.push((await n()) === 3); await T('undo').click()
  await p.getByText('힌트 보기').click(); saw.push(await p.locator('.hints li').count() === 1); await T('clash').click(); await p.locator('.note').waitFor(); await p.locator('.note button').click(); saw.push(!(await p.locator('.note').count()))
  await vw('정면'); const pic = await p.locator('main').screenshot(); await p.getByLabel('처음 각도로 보기').click(); await p.waitForTimeout(100); saw.push(!pic.equals(await p.locator('main').screenshot()))
  ok('조립 화면의 지우기, 취소, 다시, 힌트, 닫기, 처음 각도', saw.every(Boolean), saw.join()) }
await p.reload(); await p.waitForFunction(() => window.__asm?.parts.length === 3); ok('조립도 저장됨(부품과 구속)', (await p.locator('.parts .mate').count()) === 4)
await p.getByRole('button', { name: '볼트 M8 × 20 빼기' }).click(); await p.waitForFunction(() => window.__asm?.parts.length === 2); ok('부품 빼기', (await p.locator('.parts .mate').count()) === 3)
await p.getByRole('button', { name: `${own} 빼기` }).click(); await p.waitForFunction(() => window.__asm?.parts.length === 1); ok('기준 부품을 빼도 다음 부품이 기준이 됨', (await p.locator('.parts').innerText()).includes('고정') && !(await p.locator('.parts .mate').count()))
await p.getByText('처음부터 다시').click(); await p.waitForFunction(() => window.__asm?.parts.length === 0); ok('조립 비우기', !(await p.locator('.parts > li').count()))
}
// 12~14: 도면만 보고 만드는 실전 과제와 도면 화면
const fine = async () => p.locator('.snap select').selectOption('1')
const sheet = async (id, iso, three) => {
  await task(id); const thumb = p.getByLabel('도면 크게 보기'); await thumb.locator('svg').waitFor(); ok(`${id} 오른쪽 창에 도면이 보임`, (await thumb.locator('path').count()) > 5); await thumb.click(); await p.locator('.sheet svg').waitFor()
  const words = async () => (await p.locator('.sheet svg text').allTextContents()).map((t) => t.trim()), mode = () => p.locator('.sheet svg.paper').getAttribute('data-mode')
  const has = async (l) => { const w = await words(); return l.filter((t) => !w.includes(t)) }
  let miss = await has(iso); ok(`${id} 입체 도면으로 열리고 치수가 있음`, (await mode()) === 'iso' && !miss.length, miss.join()); await shot(`80-${id}-iso`)
  await p.getByRole('radio', { name: '세 방향 도면' }).click(); miss = await has(three); ok(`${id} 세 방향 도면과 표제란`, (await mode()) === 'three' && !miss.length && (await p.locator('.sheet svg [data-view]').count()) === 4, miss.join()); await shot(`81-${id}-three`)
  const spill = await p.evaluate(() => { const P = document.querySelector('.sheet svg.paper').getBoundingClientRect(); return [...document.querySelectorAll('.sheet svg.paper [data-dim], .sheet svg.paper [data-hole]')].filter((e) => { const r = e.getBoundingClientRect(); return r.left < P.left || r.right > P.right || r.top < P.top || r.bottom > P.bottom }).length }); ok(`${id} 치수가 종이 안에 있음`, !spill, String(spill))
  await p.keyboard.press('Escape'); ok(`${id} 도면을 닫으면 만들기로 돌아옴`, !(await p.locator('.sheet').count())) }
if (part === 12) {
await sheet('coupling', ['Ø90', 'Ø44', 'Ø22', '6×Ø9', '40', '12'], ['Ø90', '6×Ø9', '68', '50', '22', '4', '40', '12', '단면도 A-A', '축이음 플랜지', '1 : 1', 'A3'])
await start('XZ'); await fine(); await T('line').click(); for (const q of [[11, 4], [25, 4], [25, 0], [45, 0], [45, 12], [22, 12], [22, 40], [11, 40], [11, 4]]) await click(...q); await T('finish').click(); await T('revolve').click(); await settle()
await start(); await T('circle').click(); await click(0, 34); await type(9); await T('finish').click(); await T('cut').click(); await settle(); await T('circPattern').click(); await num('개수', 6); r = await grade(); ok('축이음 플랜지 합격', r.includes('통과'), r.replace(/\n/g, ' | ')); await shot('82-coupling')
for (const t of TASKS.filter((t) => !t.draw)) { await task(t.id); await T('drawing').click(); await p.locator('.sheet svg').waitFor(); for (const m of ['입체 도면', '세 방향 도면']) { await p.getByRole('radio', { name: m }).click(); const out = await p.evaluate(() => { const P = document.querySelector('.sheet svg.paper').getBoundingClientRect(); return [...document.querySelectorAll('.sheet svg.paper [data-dim], .sheet svg.paper [data-hole], .sheet svg.paper [data-view]')].filter((e) => { const r = e.getBoundingClientRect(); return r.left < P.left || r.right > P.right || r.top < P.top || r.bottom > P.bottom }).length }); if (out) ok(`${t.id} ${m} 종이 밖으로 나감`, false, String(out)) } await p.keyboard.press('Escape') }
ok('나머지 과제의 도면도 종이 안에 있음', true)
// 과제 모음과 과정 재생
await p.getByRole('button', { name: '과제 모음 보기' }).click(); ok('과제 모음에 모든 과제와 그림', (await p.locator('.gallery .card').count()) === TASKS.length + 3 && (await p.locator('.gallery .card svg path').count()) >= TASKS.length); ok('합격한 과제에 완료 표시', (await p.locator('.card', { hasText: '축이음 플랜지' }).innerText()).includes('완료')); await shot('87-gallery')
await p.keyboard.press('Escape'); ok('Esc로 과제 모음 닫힘', !(await p.locator('.gallery').count())); await p.getByRole('button', { name: '과제 모음 보기' }).click(); await p.locator('.card', { hasText: '핀 꽂기' }).first().click(); await p.waitForFunction(() => window.__asm); ok('과제 모음에서 조립 과제로', true)
await p.getByRole('button', { name: '과제 모음 보기' }).click(); await p.locator('.card', { hasText: '축이음 플랜지' }).click(); await T('sketch').waitFor(); await settle(); const before = await p.evaluate(() => localStorage.getItem('dd.doc.coupling'))
await p.getByRole('button', { name: '만든 과정 재생' }).click(); const seen = []; for (let i = 1; i <= 3; i++) { await p.locator('.replay b', { hasText: `${i} / 3` }).waitFor(); seen.push(await p.locator('.replay span').innerText()); if (i === 1) await shot('88-replay') } ok('과정 재생: 회전, 잘라내기, 패턴 순서', seen.join() === '회전1,잘라내기1,원형패턴1', seen.join()); await p.locator('.replay').waitFor({ state: 'detached' }); ok('재생이 끝나면 원래 화면이고 작업은 그대로', before === await p.evaluate(() => localStorage.getItem('dd.doc.coupling')) && (await grade()).includes('통과'))
await p.getByRole('button', { name: '만든 과정 재생' }).click(); await p.locator('.replay button').click(); await p.waitForTimeout(1300); ok('재생 도중 그만 보기', !(await p.locator('.replay').count()))
}
if (part === 13) {
await sheet('lever', ['Ø40', 'Ø24', 'Ø22', 'Ø12', '80', '30', '20', '10', '6'], ['Ø40', 'Ø24', 'Ø12', '80', '14', '6', '30', '20', '10', '레버'])
await start(); await fine(); await T('circle').click(); await click(0, 0); await type(40); await click(80, 0); await type(24)
await T('line').click(); await click(2, 19.9); await click(81.2, 11.9); await p.keyboard.press('Escape'); await click(2, -19.9); await click(81.2, -11.9); await p.keyboard.press('Escape')
await T('k:tan').click(); for (const y of [1, -1]) for (const c of [[-20, 0], [92, 0]]) { await click(40, 16 * y); await click(...c) }
await p.locator('.ent-card[data-kind=circle] .name').nth(1).click(); await num('중심 X', 80); await T('finish').click(); await T('extrude').click(); await num('거리', 10); await settle()
for (const [x, d, h] of [[0, 40, 30], [80, 24, 20]]) { await start(); await T('circle').click(); await click(x, 0); await type(d); await T('finish').click(); await T('extrude').click(); await num('거리', h); await settle() }
await start(); await T('circle').click(); await click(0, 0); await type(22); await click(80, 0); await type(12); await T('finish').click(); await T('cut').click(); await settle(); ok('키 홈이 없으면 불합격', !(await grade()).includes('통과'))
await start(); await T('rect').click(); await click(-3, 0); await click(3, 14); await T('finish').click(); await T('cut').click(); r = await grade(); ok('레버 합격', r.includes('통과'), r.replace(/\n/g, ' | ')); await shot('83-lever')
}
if (part === 14) {
await sheet('stand', ['Ø44', 'Ø26', '4×Ø10', '100', '60', '12', '76', '36', '50'], ['Ø44', 'Ø26', '4×Ø10', '100', '60', '12', '70', '55', '76', '36', '50', '축 지지대'])
await start(); await fine(); await T('rect').click(); await click(-50, -30); await click(50, 30); await T('circle').click(); for (const [x, y] of [[-38, -18], [38, -18], [-38, 18], [38, 18]]) { await click(x, y); await type(10) }
await T('finish').click(); await T('extrude').click(); await num('거리', 12); await settle()
const both = async (d) => { await T('extrude').click(); await num('거리', d); await p.locator('.props').getByRole('radio', { name: '양쪽으로 반씩' }).click(); await settle() }
await start('XZ'); await T('circle').click(); await click(0, 55); await type(44); await T('line').click(); for (const q of [[-21.5, 60], [-35, 12], [35, 12], [21.5, 60]]) await click(...q); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape')
await click(0, 33); await num('중심 Y', 55); await p.keyboard.press('Enter'); await p.keyboard.press('Escape'); await T('k:fix').click(); await click(20, 12); await T('k:tan').click(); for (const x of [-1, 1]) { await click(28 * x, 37); await click(0, 33) } await shot('84-wall'); await T('finish').click(); await both(12)
await start('XZ'); await T('circle').click(); await click(0, 55); await type(44); await T('finish').click(); await both(50)
await start('XZ'); await T('circle').click(); await click(0, 55); await type(26); await T('finish').click(); await T('cut').click(); await settle(); await shot('85-cut'); r = await grade(); ok('축 지지대 합격', r.includes('통과'), r.replace(/\n/g, ' | ')); await shot('86-stand')
}
// 15~16: 코드 검사에서 나온 문제들이 다시 생기지 않는지
if (part === 15) {
await task('pillow'); await T('drawing').click(); await p.locator('.task').selectOption('block'); await p.waitForTimeout(2500); ok('도면을 기다리다 과제를 바꾸면 옛 도면이 안 뜸', !(await p.locator('.sheet').count()))
await task('edit'); await T('submit').click(); await p.locator('.task').selectOption('block'); await p.waitForTimeout(2500); ok('채점을 기다리다 과제를 바꾸면 옛 결과가 안 뜸', !(await T('result').count()))
await task('edit'); const items = () => p.locator('.tree li').count(), n0 = await items(); await node('스케치1').click(); await p.getByRole('button', { name: '과제 모음 보기' }).click(); await p.keyboard.press('Delete'); await p.keyboard.press('Escape'); ok('과제 모음 뒤에서 지우기 글쇠가 안 먹음', (await items()) === n0 && !(await p.locator('.gallery').count()))
await node('스케치1').click(); await T('drawing').click(); await p.locator('.sheet svg').waitFor(); await p.keyboard.press('Delete'); await p.keyboard.press('Escape'); ok('도면 뒤에서도 안 먹음', (await items()) === n0 && !(await p.locator('.sheet').count()))
await p.locator('.task').selectOption('asm-pin'); await p.waitForFunction(() => window.__asm); await p.getByRole('button', { name: '과제 모음 보기' }).click(); await p.keyboard.press('Escape'); ok('조립 과제에서도 Esc로 과제 모음 닫힘', !(await p.locator('.gallery').count()))
await task('edit'); await T('section').click(); await T('cutter').waitFor(); await T('measure').click(); ok('측정을 켜면 단면이 꺼짐', !(await T('cutter').count()) && (await T('measured').count()) === 1); await T('measure').click()
await T('section').click(); await T('cutter').waitFor(); await p.getByRole('button', { name: '만든 과정 재생' }).click(); await p.locator('.replay').waitFor(); ok('과정을 재생하면 단면이 꺼짐', !(await T('cutter').count())); await p.locator('.replay button').click()
await T('section').click(); await T('cutter').waitFor(); await node('스케치1').click(); await p.keyboard.press('Delete'); await settle(); await p.waitForTimeout(100); ok('몸체가 사라지면 단면 보기도 꺼짐', !(await p.locator('[data-testid=section].active').count())); await T('undo').click(); await settle()
await start(); const k = async () => JSON.parse(await T('sketcher').getAttribute('data-view')).k, k0 = await k(), c0 = await at(0, 0); await p.mouse.move(...c0); for (let i = 0; i < 8; i++) await p.mouse.wheel(0, -300); await p.waitForTimeout(100)
await click(0, 0); const kk = await k(); ok('확대한 화면이 저절로 풀리지 않음', kk > k0 * 1.5, `${k0} -> ${kk}`)
await T('finish').click(); await p.locator('.task').selectOption('free'); await settle(); await start(); await click(0, 0); await click(60, 40); await p.keyboard.press('Escape'); await T('select').click(); for (let i = 0; i < 10; i++) { await p.mouse.move(...await at(0, 0)); await p.mouse.wheel(0, -300) } await p.waitForTimeout(100); ok('도형이 있어도 계속 확대됨', (await k()) > 12, String(await k()))
await p.keyboard.press('Home'); const a = await at(10, 50), b2 = await at(40, 45); await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(...b2); const boxed = await p.locator('.pickbox').count(); await p.keyboard.press('l'); await p.waitForTimeout(60); ok('끌다가 도구를 바꾸면 고르기 상자가 사라짐', boxed === 1 && !(await p.locator('.pickbox').count()), `${boxed} ${await p.locator('.pickbox').count()} ${await T('sketcher').getAttribute('class')} ${a}`); await p.mouse.up()
await click(10, 50); await p.mouse.move(...await at(40, 47)); const drafts = await p.locator('.sketcher .draft, .sketcher .draft-dim').count(); await p.getByRole('button', { name: '단축키' }).click(); await p.keyboard.press('Escape'); await p.waitForTimeout(60); ok('도움말을 Esc로 닫아도 그리던 선은 남음', !(await p.locator('[role=dialog]').count()) && (await p.locator('.sketcher .draft, .sketcher .draft-dim').count()) === drafts && drafts > 0, String(drafts))
}
if (part === 16) {
{ // 엔진 메모리가 많이 쌓이면 쉬는 틈에 새로 켭니다
  const q = await b.newPage(); await q.addInitScript(() => { if (!localStorage.getItem('dd.coach')) localStorage.setItem('dd.coach', '{"seen":true}') }); await q.addInitScript(() => { const W = Worker; window.__w = 0; window.__heap = 0; window.Worker = class extends W { constructor(...a) { super(...a); window.__w++; this.addEventListener('message', (e) => { if (!e.data.heap) return; window.__heap = e.data.heap; if (window.__big) Object.defineProperty(e, 'data', { value: { ...e.data, heap: 9e9 } }) }) } } })
  await q.goto(process.argv[3] || 'http://localhost:5180/', { timeout: 40000 }); await q.waitForFunction(() => window.__heap > 0, null, { timeout: 15000 }); await q.waitForTimeout(1500); const w0 = await q.evaluate(() => window.__w)
  await q.evaluate(async () => { window.__big = true; await window.__cad.ready(); window.__big = false }); await q.waitForFunction((n) => window.__w > n, w0, { timeout: 8000 }); ok('엔진 메모리가 차면 새로 켜고 계속 동작', w0 === 1 && (await q.evaluate(() => window.__cad.ready())) === true)
  await q.evaluate(() => { localStorage.setItem('dd.doc.plate', JSON.stringify([{ id: 'a', type: 'sketch', name: '바닥', plane: 'XY', offset: 0, dir: 1, entities: [{ id: 'r', kind: 'rect', x: 0, y: 0, w: 80, h: 50 }, { id: 'c', kind: 'circle', cx: 40, cy: 25, d: 16 }] }, { id: 'b', type: 'extrude', name: '돌출1', sketchId: 'a', op: 'add', distance: 10, through: false, flip: false }])) })
  await q.locator('.task').selectOption('plate'); await q.waitForTimeout(300); await q.locator('.busy').waitFor({ state: 'detached' }); const w1 = await q.evaluate(() => window.__w)
  await q.evaluate(async () => { window.__big = true; await window.__cad.ready(); window.__big = false }); await q.waitForFunction((n) => window.__w > n, w1, { timeout: 8000 })
  await q.getByTestId('submit').click(); await q.getByTestId('result').waitFor({ timeout: 15000 }); ok('엔진을 새로 켠 뒤에도 열려 있던 작업을 채점', (await q.getByTestId('result').innerText()).includes('통과'))
  await q.getByTestId('drawing').click(); await q.locator('.sheet svg').first().waitFor({ timeout: 15000 }); ok('엔진을 새로 켠 뒤에도 도면', !(await q.locator('.sheet').innerText()).includes('못했'))
  ok('예전 형식의 원본을 남겨 둠', await q.evaluate(() => JSON.parse(localStorage.getItem('dd.before.plate'))[0].entities.length === 2 && !!JSON.parse(localStorage.getItem('dd.doc.plate'))[0].geo)); await q.close() }
const spoil = async (o, id) => { await p.evaluate((v) => { for (const k in v) localStorage.setItem(k, v[k]) }, o); if (id) await p.evaluate((v) => localStorage.setItem('dd.task', JSON.stringify(v)), id); await p.reload(); await p.locator('.app').waitFor({ timeout: 15000 }); await p.waitForTimeout(1200) }
await spoil({ 'dd.done': '{}', 'dd.log': '{}' }, 'block'); await T('sketch').click(); ok('깨진 완료 기록과 조작 기록', (await p.locator('.plane').count()) > 0)
await spoil({ 'dd.doc.block': JSON.stringify([{ id: 'a', type: 'sketch', name: '스케치1', plane: 'QQ', offset: 0, dir: 1, geo: { pts: [], cur: [], con: [] } }]) }, 'block'); ok('깨진 스케치 평면', await T('sketch').isVisible())
await spoil({ 'dd.asm.asm-pin': JSON.stringify([{ id: 'x', move: { part: 'pin', rim: 999 }, to: { part: 'base', rim: 999 } }]) }, 'asm-pin'); ok('깨진 조립 구속', await p.evaluate(() => !!window.__asm))
await spoil({ 'dd.asmparts': JSON.stringify([{ id: 'q', name: '빈 부품', type: 'mine0', doc: [], start: { p: [0, 0, 0], q: [0, 0, 0, 1] } }]), 'dd.parts': '{"a":1}' }, 'asm-free'); ok('몸체 없는 부품이 저장돼 있어도 조립 화면이 열림', !(await p.locator('body').innerText()).includes('계산하는 중') && (await p.locator('.note').allInnerTexts()).join().includes('뺐습니다'), (await p.locator('.note').allInnerTexts()).join())
}
ok(`${part}부 콘솔 오류 없음`, !errs.length, errs.join('\n')); await p.close()
}
// 과제 묶음은 서로 독립이라 PAGES개씩(기본 4) 동시에 돌립니다 (저장 공간도 따로)
const todo = (process.argv[4] ?? '10,11,12,13,14,15,16,7,8,9,3,4,5,6,20,40,21,41,22,42,23,43,24,44,25,45,26,46,27,47,28,48,29,49,30,50,1,2').split(',').map(Number)
await Promise.all(Array.from({ length: Number(process.env.PAGES ?? 4) }).map(async () => { for (let n; (n = todo.shift());) await run(n).catch(async (e) => { bad++; await pages[n]?.screenshot({ path: `${out}/stop-${n}.png` }).catch(() => {}); console.log(`FAIL ${n}부 중단:`, String(e.stack ?? e).slice(0, 700)) }) }))
await b.close(); console.log(bad ? `실패 ${bad}` : '모두 통과'); process.exit(bad ? 1 : 0)
