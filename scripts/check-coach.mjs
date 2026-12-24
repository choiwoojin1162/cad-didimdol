// 코치 흐름 시험: 처음 설명, 레벨 테스트, 돌아보기, 레벨업, 질문. 개발 서버가 켜져 있어야 합니다.
// 기본은 가짜 코치로 빠르게, REAL=1이면 실제 Claude를 부릅니다.
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { TASKS } from '../src/tasks.ts'
const out = process.argv[2] ?? 'shots', real = !!process.env.REAL; mkdirSync(out, { recursive: true })
const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] })
let bad = 0, mode = 'on', hold = null, free; const asked = []
const ok = (n, c, x = '') => { if (!c) bad++; console.log(c ? '  ok ' : 'FAIL ', n, x) }
const p = await b.newPage({ viewport: { width: 1440, height: 860 } }), errs = []
p.setDefaultTimeout(8000); p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && !/50[02]|404/.test(m.text()) && errs.push(m.text()))
const T = (id) => p.getByTestId(id), shot = (n) => p.screenshot({ path: `${out}/${n}.png` }), st = () => p.evaluate(() => JSON.parse(localStorage.getItem('dd.coach'))), btn = (name) => p.getByRole('button', { name })
if (!real) await p.route('**/api/coach', async (r) => {
  if (r.request().method() === 'GET') return r.fulfill({ json: { on: mode !== 'off' } })
  const q = r.request().postDataJSON(); asked.push(q); if (q.kind === 'review' && hold) { await hold; return r.fulfill({ json: answer(q) }).catch(() => {}) } if (mode === 'fail') return r.fulfill({ status: 502, json: { error: '코치가 답하지 못했습니다' } })
  r.fulfill({ json: answer(q) }) })
function answer(q) { const d = q.data
  return q.kind === 'ask' ? { cause: '원인입니다', next: '[돌출]을 누르세요', button: 'extrude' } : q.kind === 'place' ? { good: '잘했습니다', why: '까닭입니다', goal: '목표입니다' }
    : { summary: '총평입니다', mine: [...d.학생이_만든_순서.map((x, i) => ({ id: x.id, ok: i === 0, say: '한마디' })), { id: '없는작업', ok: false, say: '유령' }], marks: { order: 12, fix: 99, care: 8 }, moments: [{ no: 0, say: '첫 순간' }, { no: 9999, say: '유령 순간' }], tip: '하나만 만들고 복사하세요', kept: 'none', weak: '반복', next: d.다음_과제_후보.at(-1)?.id ?? '없는과제', nextWhy: '복사를 연습하기 좋습니다' } }
const boot = async () => { await p.goto('http://localhost:5180'); await T('sketch').waitFor({ timeout: 30000 }) }
/** 지금 퀘스트의 작업을 주어진 모형으로 바꿔 끼웁니다 (손으로 그리는 시험은 check-ui가 합니다) */
const put = async (doc) => { const id = (await st()).run.task; await p.evaluate(([i, d]) => localStorage.setItem('dd.doc.q.' + i, JSON.stringify(d)), [id, doc]); await p.reload(); await T('submit').waitFor({ timeout: 30000 }); await p.waitForTimeout(150); await p.locator('.busy').waitFor({ state: 'detached' }) }
const task = (id) => TASKS.find((t) => t.id === id), fast = (id) => structuredClone(task(id).fast ?? task(id).answer).map((f, i) => ({ ...f, name: `작업${i + 1}` }))
const grade = async () => { await T('submit').click(); await T('result').or(p.locator('.review')).first().waitFor() }
const reset = async (o) => { await p.evaluate((v) => { localStorage.clear(); if (v) localStorage.setItem('dd.coach', JSON.stringify(v)) }, o); await p.reload(); await T('sketch').waitFor({ timeout: 30000 }) }

await boot()
ok('처음 열면 설명이 나옴', await p.locator('.intro').isVisible()); await shot('c01-intro')
for (let i = 2; i <= 5; i++) { await btn('다음').click(); await p.locator('.intro header span', { hasText: `${i} / 5` }).waitFor(); await p.waitForTimeout(350); if (i === 4) await shot('c02-intro4') }
await shot('c03-choose'); await btn('직접 고르기').click(); ok('레벨 15개가 보임', (await p.locator('.lvgrid button').count()) === 15); await btn('돌아가기').click()
// 레벨 테스트: 3 못 함 → 2 해냄 → 3에서 시작
await btn('레벨 테스트 하기').click(); await T('quest').waitFor(); let s = await st(); ok('레벨 3 과제부터', s.run.task === 'shaft' && s.run.kind === 'test')
ok('테스트에서는 힌트와 정답 겹치기가 없음', !(await btn('힌트 보기').count()) && !(await T('ghost').count()) && !(await p.getByText('단계 안내 보기').count())); await shot('c04-test')
await btn('못 하겠어요').click(); await p.waitForTimeout(200); s = await st(); ok('못 하면 레벨 2로', s.run.task === 'plate')
await put(fast('plate')); await grade(); await T('go-on').click(); await p.locator('.lvintro').waitFor(); await p.locator('.lvintro .thinking').waitFor({ state: 'detached', timeout: 90000 }); await shot('c05-placed')
s = await st(); ok('해낸 레벨의 위인 3에서 시작', s.lv === 3, `${s.lv}`); if (real) console.log('    AI:', await p.locator('.lvintro .said').innerText())
await btn('좋아요, 시작하기').click(); s = await st(); ok('테스트에서 못 한 과제는 바로 다시 내지 않음', s.run.task !== 'shaft' && s.run.kind === 'learn', s.run.task)
// 레벨 테스트: 느리면 그 레벨에서
await reset({ seen: true, lv: 0, test: [], tried: [], notes: [], run: { task: 'plate', kind: 'test', asked: 0, chat: [], on: true } }); await p.evaluate(() => localStorage.setItem('dd.task', '"plate"')); await p.reload(); await T('quest').waitFor({ timeout: 30000 })
// 느리게 통과 → 카드 → 비슷한 과제 → 빠르게 → 레벨업
const learn = async (id, lv, tried = [], run = {}) => { await reset({ seen: true, lv, test: [], tried, tip: '', notes: [], run: { task: id, kind: 'learn', asked: 0, chat: [], on: true, ...run } }); await p.evaluate((i) => localStorage.setItem('dd.task', JSON.stringify(i)), id); await p.reload(); await T('quest').waitFor({ timeout: 30000 }) }
const one = task('holes4'), slow = [one.answer[0], one.answer[1], ...[[15, 15], [85, 15], [15, 45], [85, 45]].flatMap(([x, y], i) => [{ id: `k${i}`, type: 'sketch', name: `스케치${i + 2}`, plane: 'XY', offset: 8, dir: 1, entities: [{ id: 'c', kind: 'circle', cx: x, cy: y, d: 8 }] }, { id: `h${i}`, type: 'extrude', name: `잘라내기${i + 1}`, sketchId: `k${i}`, op: 'cut', distance: 8, through: true, flip: false }])]
await learn('holes4', 5); await put(slow); await grade(); await p.locator('.review').waitFor(); if (!real) ok('AI를 기다리는 동안에도 숫자가 보임', (await p.locator('.review .bars').innerText()).includes('내 방법'))
await p.locator('.review small', { hasText: /^AI 코치$/ }).waitFor({ timeout: 90000 }); await p.waitForTimeout(2500); await shot('c06-review')
ok('느리면 더 빠른 순서를 보여 줌', (await p.getByRole('list', { name: '더 빠른 순서' }).locator('li').count()) === 5); await T('orders').waitFor({ timeout: 20000 }); const sec = (await T('orders').locator('> li').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')); ok('같은 모양이 될 때마다 구간으로 나눔', sec.length === 3 && sec[0].includes('손 작업이 같음') && /[0-9]+번 더 씀/.test(sec[2]), sec.join(' || ')); await shot('c06-compare'); ok('내 순서도 카드로', (await p.getByRole('list', { name: '내가 만든 순서' }).locator('li').count()) === 10)
if (real) console.log(await p.locator('.review').innerText()); else ok('없는 작업에 대한 말은 버림', !(await p.locator('.review').innerText()).includes('유령'))
s = await st(); ok('느리면 레벨 그대로, 조언을 기억', s.lv === 5 && !!s.tip, s.tip); await T('next-quest').click(); s = await st(); ok('같은 레벨의 다른 과제', s.run.task !== 'holes4' && ['ring', 'vent'].includes(s.run.task), s.run.task)
if (s.run.task === 'ring' || task(s.run.task)) { await put(fast(s.run.task)); await grade(); await p.locator('.review').waitFor(); await p.locator('.review small', { hasText: /^AI 코치$/ }).waitFor({ timeout: 90000 }); s = await st(); ok('혼자 빠르게 만들면 레벨 6으로', s.lv === 6); await shot('c07-up'); if (real) console.log(await p.locator('.review').innerText())
  await T('next-quest').click(); await p.locator('.lvintro').waitFor(); ok('새 레벨은 기본 설명부터', (await p.locator('.lvintro').innerText()).includes('요령')) }
// 질문하면 빨라도 한 번 더
await learn('ring', 5); await put(fast('ring').slice(0, 2)); await p.getByLabel('AI 코치에게 질문').fill('구멍을 6개 뚫어야 하는데 하나씩 다 그려야 하나요?'); await btn('질문하기').click(); await p.locator('.chat .ai:not(.thinking)').waitFor({ timeout: 90000 }); await p.waitForTimeout(200); await shot('c08-ask')
if (real) console.log('    AI:', await p.locator('.chat').innerText()); else { ok('눌러야 할 단추가 반짝임', (await T('extrude').getAttribute('class')).includes('glow')); const sent = JSON.stringify(asked.at(-1)); ok('질문에 정답을 보내지 않음', !sent.includes('빠른_방법') && !sent.includes('answer')) }
await put(fast('ring')); await grade(); await p.locator('.review').waitFor(); await p.locator('.review small', { hasText: /^AI 코치$/ }).waitFor({ timeout: 90000 }); s = await st(); const won = Number(await p.locator('.marks .ring b').innerText()); ok('질문했어도 85점부터 다음 레벨', s.lv === (won >= 85 ? 6 : 5) && s.run.asked === 1 && s.run.passed && s.run.wait === '', `${won}점`); await shot('c08-asked-up')
if (won >= 85) { await btn('비슷한 과제 한 번 더').click(); const q = await st(); ok('올라간 뒤에도 비슷한 과제를 고를 수 있음', q.lv === 6 && ['holes4', 'vent'].includes(q.run.task) && !q.run.passed, q.run.task); await put(fast(q.run.task)); await grade(); await p.locator('.review small', { hasText: /^AI 코치$/ }).waitFor({ timeout: 90000 }); ok('다시 한 과제로 레벨이 또 오르지 않음', (await st()).lv === 6) }
await btn('닫고 더 보기').click(); await btn('코치 기록').click(); await shot('c09-notes'); ok('코치 기록이 쌓임', (await p.locator('.notes li').count()) > 2); await p.keyboard.press('Escape')
// 다른 과제를 보러 갔다가 돌아오기
await learn('ring', 5); await put(fast('ring').slice(0, 2)); await p.locator('.task').selectOption('block'); ok('과제 모음으로 나가면 퀘스트가 접힘', !(await T('quest').count())); await T('coach-go').click(); await T('quest').waitFor(); ok('돌아오면 하던 작업 그대로', (await p.evaluate(() => JSON.parse(localStorage.getItem('dd.doc.q.ring')).length)) === 2 && (await p.locator('.tree li').count()) > 0)
// 시행착오가 기록에 남고, AI가 그것을 읽고 점수를 매김
await learn('nut', 2); await T('quest').waitFor()
const at = async (x, y) => { const c = T('sketcher'), r = await c.boundingBox(), v = JSON.parse(await c.getAttribute('data-view')); return [r.x + r.width / 2 + (x - v.x) * v.k, r.y + r.height / 2 - (y - v.y) * v.k] }, click = async (x, y) => { const q = await at(x, y); await p.mouse.move(...q); await p.mouse.click(...q) }, calm = async () => { await p.waitForTimeout(150); await p.locator('.busy').waitFor({ state: 'detached' }) }
await T('sketch').click(); await T('plane-XY').click(); await T('circle').click(); await click(0, 0); await click(20, 0); await p.keyboard.press('Escape'); await T('finish').click(); await T('extrude').click(); await calm(); await grade()
await p.keyboard.press('Escape'); await p.keyboard.press('Control+z'); await calm(); await T('revolve').click(); await calm(); await p.locator('.tree .node', { hasText: '회전1' }).first().click({ button: 'right' }); await p.getByRole('menuitem', { name: '지우기' }).click(); await calm()
const jr = await p.evaluate(() => JSON.parse(localStorage.getItem('dd.journal'))), kinds = jr.items.map((i) => i.k); ok('만듦, 채점 실패, 되돌림, 지움이 모두 기록됨', ['만듦', '채점', '되돌림', '지움'].every((k) => kinds.includes(k)), kinds.join())
await put(fast('nut')); ok('새로 고쳐도 기록이 이어짐', (await p.evaluate(() => JSON.parse(localStorage.getItem('dd.journal')).items.length)) >= jr.items.length); await grade(); await p.locator('.review').waitFor(); await p.locator('.review small', { hasText: /^AI 코치$/ }).waitFor({ timeout: 90000 })
if (real) console.log('    점수:', (await T('marks').innerText()).replace(/\n+/g, ' '), '\n    순간:', await p.locator('.moments').innerText().catch(() => '없음')); else { ok('점수 = 빠르기 60 + 과정 12+15+8', (await T('marks').innerText()).replace(/\s/g, '').includes('95/100')); ok('기록에 없는 순간은 버림', (await p.locator('.moments li').count()) === 1); ok('과정 기록이 AI에게 감', asked.at(-1).data.과정_기록.some((l) => l.text.includes('되돌림')) && asked.at(-1).data.과정_요약.채점_실패 === 1) }
ok('되돌린 작업을 뺀 순서만 남음', (await T('orders').innerText()).includes('밀기') && !(await T('orders').innerText()).includes('회전')); await shot('c11-orders'); await p.locator('.whole summary').click(); await p.waitForTimeout(300); await shot('c11-journal'); await btn('닫고 더 보기').click(); await btn('코치 기록').click(); await p.locator('.try summary').first().click(); ok('끝낸 과제가 점수와 함께 남음', (await p.locator('.try').first().innerText()).includes('육각 너트')); await shot('c12-tries'); await p.keyboard.press('Escape')
if (!real) {
  // 점수를 기다리는 동안: 다음 과제를 못 고르고, 창을 닫거나 새로 고쳐도 레벨이 정해짐
  hold = new Promise((q) => { free = q }); await learn('ring', 5); await put(fast('ring')); await grade(); await p.locator('.lvl', { hasText: '점수 매기는 중' }).waitFor(); ok('기다리는 동안은 레벨과 다음 과제를 정하지 않음', (await st()).lv === 5 && !(await T('next-quest').count())); await shot('c13-wait')
  await btn('닫고 더 보기').click(); ok('창을 닫아도 점수를 기다림', await btn('점수 매기는 중').isDisabled()); free(); await btn('다음 과제로').waitFor(); ok('창을 닫은 채로도 레벨이 오름', (await st()).lv === 6)
  hold = new Promise((q) => { free = q }); await learn('ring', 5); await put(fast('ring')); await grade(); await p.locator('.lvl', { hasText: '점수 매기는 중' }).waitFor(); await p.reload(); await T('quest').waitFor({ timeout: 30000 }); s = await st(); ok('기다리다 새로 고치면 빠르기로 정함', s.lv === 6 && s.run.wait === ''); free(); hold = null
  mode = 'fail'; await learn('ring', 5); await put(fast('ring')); await grade(); await p.locator('.review small', { hasText: '답하지 못함' }).waitFor(); ok('AI가 실패하면 빠르기로 레벨을 정함', (await st()).lv === 6)
  await learn('holes4', 5); await put(slow); await grade(); await p.locator('.review small', { hasText: '답하지 못함' }).waitFor(); ok('AI가 실패해도 카드와 다음 과제', await T('next-quest').isEnabled())
  mode = 'off'; await learn('holes4', 5); ok('코치가 꺼졌으면 알려 줌', (await T('quest').innerText()).includes('꺼져')); await put(slow); await grade(); await p.locator('.review small', { hasText: '꺼짐' }).waitFor(); ok('꺼져 있어도 돌아보기가 됨', (await p.getByRole('list', { name: '더 빠른 순서' }).locator('li').count()) === 5); mode = 'on'
  if (task('housing')) { await learn(task('housing').id, 15); await put(fast('housing')); await grade(); await p.locator('.review').waitFor(); await p.locator('.review small', { hasText: /^AI 코치$/ }).waitFor(); await p.waitForTimeout(300); ok('레벨 15를 넘으면 졸업', (await p.locator('.review').innerText()).includes('졸업') && (await st()).graduated); await shot('c10-graduate') }
  await reset({ seen: 1, lv: 99, test: '깨짐', run: { task: '없음' }, notes: { a: 1 } }); ok('깨진 코치 기록으로도 열림', await T('coach-go').isVisible())
}
ok('화면 오류 없음', !errs.length, errs.slice(0, 3).join(' | '))
console.log(bad ? `${bad}개 실패` : '모두 통과'); await b.close(); process.exit(bad ? 1 : 0)
