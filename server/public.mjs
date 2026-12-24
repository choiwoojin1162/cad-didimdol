// 공개 주소용 AI 코치 서버. 지시문은 coach.mjs와 같은 것을 쓰고, 이 PC 로그인 대신 API 키로 답을 받습니다.
// 누구나 부를 수 있는 주소이므로 보내는 곳, 크기, 횟수, 하루와 한 달 비용을 모두 제한합니다. 질문과 작업 내용은 기록하지 않습니다.
import { createServer } from 'node:http'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import Anthropic from '@anthropic-ai/sdk'
import { KIND } from './coach.mjs'

const E = process.env, num = (k, d) => (E[k] && Number.isFinite(Number(E[k])) ? Number(E[k]) : d)
const PORT = num('PORT', 8790), DAY = num('COACH_DAY_USD', 2), MONTH = num('COACH_MONTH_USD', 20), PER = num('COACH_PER_IP_HOUR', 60), SIDE = num('COACH_PARALLEL', 6), LIMIT = 60_000
const MODEL = E.COACH_MODEL ?? 'claude-sonnet-5-6', FROM = (E.COACH_ORIGINS ?? 'https://choiwoojin1162.github.io').split(','), BOOK = E.COACH_BOOK ?? 'spent.json'
// 100만 토큰당 달러. 표에 없는 모델은 비용을 셀 수 없으므로 켜지 않습니다.
const PRICE = { 'claude-sonnet-5-6': { in: 2, out: 10, read: 0.1, write: 2.5 }, 'claude-haiku-5-5': { in: 0.1, out: 0.5, read: 0.01, write: 0.125 } }[MODEL]
if (!PRICE) { console.error(`가격을 모르는 모델: ${MODEL}`); process.exit(1) }
const ai = E.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: E.ANTHROPIC_API_KEY, timeout: 60_000, maxRetries: 1 }) : null

// ---------- 비용 장부 (한국 시간으로 하루, 한 달) ----------
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)
let book = { day: '', d: 0, month: '', m: 0, n: 0 }
try { book = { ...book, ...JSON.parse(readFileSync(BOOK, 'utf8')) } } catch (e) { if (e.code !== 'ENOENT') { console.error('비용 장부를 읽을 수 없어 멈춥니다'); process.exit(1) } }
const turn = () => {
  const t = today()
  if (book.day !== t) book = { ...book, day: t, d: 0, n: 0 }
  if (book.month !== t.slice(0, 7)) book = { ...book, month: t.slice(0, 7), m: 0 }
}
const HOLD = 0.05 // 답을 기다리는 요청이 쓸 수 있는 돈을 미리 잡아 둡니다
let busy = 0
const room = () => { turn(); return book.d + HOLD * (busy + 1) <= DAY && book.m + HOLD * (busy + 1) <= MONTH }
function spend(u) {
  turn()
  const c = (u.input_tokens * PRICE.in + u.output_tokens * PRICE.out + (u.cache_read_input_tokens ?? 0) * PRICE.read + (u.cache_creation_input_tokens ?? 0) * PRICE.write) / 1e6
  book.d += c; book.m += c; book.n++
  writeFileSync(`${BOOK}.tmp`, JSON.stringify(book)); renameSync(`${BOOK}.tmp`, BOOK)
}

// ---------- 한 곳에서 한 시간에 묻는 횟수 ----------
let hits = {}
const recent = (l) => l.filter((t) => t > Date.now() - 3600e3)
setInterval(() => { hits = Object.fromEntries(Object.entries(hits).map(([k, l]) => [k, recent(l)]).filter(([, l]) => l.length)) }, 300e3).unref()
const often = (ip) => { const l = recent(hits[ip] ?? []); if (l.length >= PER) return true; hits[ip] = [...l, Date.now()]; return false }

/** API가 받지 않는 글자 수, 개수 제한은 설명 글로 옮깁니다. 넘친 글은 화면 쪽에서 자릅니다. */
function plain(s) {
  if (Array.isArray(s)) return s.map(plain)
  if (!s || typeof s !== 'object') return s
  const { maxLength, maxItems, ...r } = s, tip = maxLength ? `${maxLength}자 이내` : maxItems ? `${maxItems}개까지` : ''
  const o = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, plain(v)]))
  if (tip) o.description = [r.description, tip].filter(Boolean).join('. ')
  return o
}
const FORM = Object.fromEntries(Object.entries(KIND).map(([k, v]) => [k, { system: v.system, schema: plain(v.schema) }]))

async function call(kind, data) {
  const r = await ai.messages.create({
    model: MODEL, max_tokens: 6000,
    system: [{ type: 'text', text: FORM[kind].system, cache_control: { type: 'ephemeral' } }],
    output_config: { effort: 'low', format: { type: 'json_schema', schema: FORM[kind].schema } },
    messages: [{ role: 'user', content: JSON.stringify(data) }],
  })
  spend(r.usage)
  if (r.stop_reason !== 'end_turn') throw new Error(`stop_${r.stop_reason}`)
  return JSON.parse(r.content.filter((b) => b.type === 'text').map((b) => b.text).join(''))
}

async function handle(req, res) {
  const from = req.headers.origin, known = FROM.includes(from)
  const send = (code, v) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', vary: 'origin', ...(known ? { 'access-control-allow-origin': from, 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } : {}) })
    res.end(code === 204 ? undefined : JSON.stringify(v))
  }
  let mine = false
  try {
    if (req.url === '/health') return send(200, { ok: true, key: !!ai })
    if (req.url !== '/coach') return send(404, { error: '없는 주소' })
    if (!known) return send(403, { error: 'CAD 디딤돌에서만 쓸 수 있습니다' })
    if (req.method === 'OPTIONS') return send(204)
    if (req.method === 'GET') return send(200, { on: !!ai && room() })
    if (req.method !== 'POST' || !String(req.headers['content-type']).startsWith('application/json')) return send(405, { error: '잘못된 요청' })
    const part = []; let size = 0
    for await (const b of req) { size += b.length; if (size > LIMIT * 3) return send(413, { error: '보낸 내용이 너무 깁니다' }); part.push(b) }
    const text = Buffer.concat(part).toString('utf8')
    if (text.length > LIMIT) return send(413, { error: '보낸 내용이 너무 깁니다' })
    let q; try { q = JSON.parse(text) } catch { return send(400, { error: '읽을 수 없는 요청' }) }
    if (!Object.hasOwn(FORM, q?.kind ?? '') || !q.data || typeof q.data !== 'object') return send(400, { error: '모르는 요청' })
    if (!ai || !room()) return send(503, { error: '오늘 쓸 수 있는 AI 답변을 모두 썼습니다. 내일 다시 물어봐 주세요.' })
    if (busy >= SIDE) return send(429, { error: '지금 묻는 사람이 많습니다. 잠시 뒤에 다시 물어봐 주세요.' })
    // Caddy가 붙인 마지막 주소만 믿습니다
    if (often(String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress).split(',').at(-1).trim())) return send(429, { error: '한 시간에 물을 수 있는 횟수를 넘었습니다. 조금 쉬었다가 다시 물어봐 주세요.' })
    busy++; mine = true
    send(200, await call(q.kind, q.data))
  } catch (e) {
    console.error('[코치]', e.status ?? '', e.name, String(e.message).startsWith('stop_') ? e.message : '')
    if (!res.headersSent) send(502, { error: '코치가 답하지 못했습니다' })
  } finally { if (mine) busy-- }
}
createServer(handle).listen(PORT, '127.0.0.1', () => console.log(`코치 서버 ${PORT}, ${MODEL}, 하루 $${DAY}, 한 달 $${MONTH}, 키 ${ai ? '있음' : '없음'}`))
