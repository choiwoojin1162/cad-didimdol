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
const num = async (l, v, i = 0) => { const n = p.locator('.right').getByLabel(l, { exact: true }).nth(i); await n.fill(String(v)) }
const grade = async () => { await settle(); await T('submit').click(); await T('result').waitFor(); return T('result').innerText() }
const task = async (id) => { await p.locator('.task').selectOption(id); await settle() }

const t0 = Date.now(); await p.goto(process.argv[3] ?? 'http://localhost:5180/', { timeout: 40000 }); await T('sketch').waitFor({ timeout: 60000 }); console.log('첫 로딩', Date.now() - t0, 'ms')
let r
if (part === 1) {
await settle(); await p.waitForTimeout(800); await shot('01-start')
await T('extrude').click(); ok('스케치 없이 돌출하면 안내', (await p.locator('.note').innerText()).includes('먼저 스케치'))
// 1. 블록: 틀리게 -> 불합격 -> 치수 수정 -> 합격
await T('sketch').click(); await T('plane-XY').click(); await click(0, 0); await click(40, 30); await num('가로', 60); await shot('02-sketch')
await T('finish').click(); await T('extrude').click(); await num('거리', 20)
r = await grade(); ok('치수가 틀리면 불합격과 이유', r.includes('30인데 40'), r.replace(/\n/g, ' | ')); await shot('03-fail')
await p.locator('.tree button').first().click(); await T('edit').click(); await num('세로', 40); await T('finish').click()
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
await p.getByRole('button', { name: '위', exact: true }).click(); const m = await p.locator('main').boundingBox(); await p.mouse.click(m.x + m.width / 2, m.y + m.height / 2); await p.waitForTimeout(200); await shot('05-face')
await T('sketch').click(); ok('고른 면 위에 스케치', (await p.locator('.right').innerText()).includes('위치 10'))
await T('circle').click(); await click(35, 25); await p.keyboard.type('16'); await p.keyboard.press('Enter'); await shot('06-circle')
await T('finish').click(); await T('cut').click(); r = await grade(); ok('구멍이 5mm 어긋나면 불합격', r.includes('위치가 어긋난')); await shot('07-offcenter')
await p.locator('.tree button').nth(2).click(); await T('edit').click(); await num('중심 X', 40); await T('finish').click(); ok('위치를 고치면 합격', (await grade()).includes('통과')); await shot('08-plate')
// 3. 브래킷: 선, 열린 채로 두었다가 이어서 닫기
await task('bracket'); await T('sketch').click(); await T('plane-XZ').click(); await T('line').click()
for (const q of [[0, 0], [60, 0], [60, 10], [10, 10]]) await click(...q); await p.keyboard.press('Escape'); ok('열린 선 경고', (await p.locator('.right').innerText()).includes('닫혀 있지')); await shot('09-open')
for (const q of [[10, 10], [10, 40], [0, 40], [0, 0]]) await click(...q); ok('이어 그려 닫기', (await p.locator('.right').innerText()).includes('선 (닫힘)'))
await T('finish').click(); await T('extrude').click(); await num('거리', 30); ok('브래킷 합격', (await grade()).includes('통과')); await shot('10-bracket')
}
if (part === 3) {
// 4. 축: 회전
await task('shaft'); await T('sketch').click(); await T('plane-XZ').click(); await T('line').click()
for (const q of [[-5, 0], [20, 0], [20, 10], [10, 10], [10, 40], [-5, 40], [-5, 0]]) await click(...q)
await T('finish').click(); await T('revolve').click(); await settle(); ok('축을 넘으면 이유 안내', (await p.locator('.right').innerText()).includes('회전축을 넘어'))
await p.locator('.tree button').first().click(); await T('edit').click(); for (const i of [0, 5]) await num('X', 0, i); await T('finish').click(); ok('축 합격', (await grade()).includes('통과')); await shot('11-shaft')
// 5. 플랜지
await task('flange'); await T('sketch').click(); await T('plane-XY').click(); await click(0, 0); await click(50, 40); await num('가로', 80); await num('세로', 60)
await T('finish').click(); await T('extrude').click(); await num('거리', 12); await settle()
await T('sketch').click(); await T('plane-XY').click(); await T('circle').click(); await click(40, 30); await p.keyboard.type('40'); await p.keyboard.press('Enter'); await T('finish').click(); await T('extrude').click(); await num('거리', 32); await settle()
await T('sketch').click(); await T('plane-XY').click(); await T('circle').click()
for (const [x, y, q] of [[40, 30, 20], [10, 10, 8], [70, 10, 8], [10, 50, 8], [70, 50, 8]]) { await click(x, y); await p.keyboard.type(String(q)); await p.keyboard.press('Enter') }
await T('finish').click(); await T('cut').click(); ok('플랜지 합격(정답과 다른 순서로)', (await grade()).includes('통과')); await p.getByText('정답을 겹쳐 보기').click(); await shot('12-flange')
await p.reload(); await T('sketch').waitFor(); await settle(); ok('새로고침해도 작업 유지', (await p.locator('.tree li').count()) === 6)
await p.locator('.task').selectOption('free'); await settle(); await shot('13-free')
}
ok(`${part}부 콘솔 오류 없음`, !errs.length, errs.join('\n')); await p.close()
}
// 과제 묶음 3개는 서로 독립이라 동시에 돌립니다 (저장 공간도 따로)
const res = await Promise.allSettled([1, 2, 3].map(run))
res.forEach((x, i) => { if (x.status === 'rejected') { bad++; console.log(`FAIL ${i + 1}부 중단:`, String(x.reason).slice(0, 400)) } })
await b.close(); console.log(bad ? `실패 ${bad}` : '모두 통과'); process.exit(bad ? 1 : 0)
