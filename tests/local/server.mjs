// Runs the whole app on this computer without Supabase or an AI key: `npm run demo`.
// Same database code and server functions as production; sign-in and AI answers are stand-ins,
// and everything is forgotten when it stops.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { openDb, USER } from './db.mjs'

const PORT = 54321, FN = 54322
const { db, rpc } = await openDb()
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const token = `${b64({ alg: 'none' })}.${b64({ sub: USER, role: 'authenticated', exp: 4e9 })}.x`
const user = { id: USER, aud: 'authenticated', role: 'authenticated', email: 'demo@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
const session = { access_token: token, token_type: 'bearer', expires_in: 3e9, expires_at: 4e9, refresh_token: 'demo', user }

const line = (name, qty, unit, kcal, protein_g, carbs_g, fat_g, fibre_g) => ({ name, qty, unit, kcal, protein_g, carbs_g, fat_g, fibre_g })
const ROTI = line('Roti', 2, 'piece', 200, 6, 36, 3.5, 4.5), DAL = line('Dal', 1, 'katori', 130, 7, 18, 3.5, 4), CURD = line('Curd', 1, 'bowl', 120, 7, 9, 6, 0)
export const ai = { mode: 'ok', calls: [] }

function aiReply(body) {
  ai.calls.push(body)
  const last = body.messages.at(-1), said = typeof last.content === 'string' ? last.content : ''
  const reply = (content, stop_reason = 'end_turn') => ({ content, stop_reason, usage: { input_tokens: 500, output_tokens: 100 } })
  const text = (t) => reply([{ type: 'text', text: typeof t === 'string' ? t : JSON.stringify(t) }])
  const props = body.output_config?.format.schema.properties
  if (props?.items) return text({ title: 'Roti, dal and curd', items: [ROTI, DAL, CURD], assumptions: ['1 katori dal = 150 g, home-style tadka'] })
  if (props?.kcal_burned) return text({ kind: /run|ran|cycl/i.test(said) ? 'cardio' : 'sport', title: /ran|run/i.test(said) ? 'Run' : 'Football', duration_min: 60, distance_km: null, kcal_burned: 550 })
  if (props?.text) return text({ text: ai.mode === 'bad-number' ? 'You averaged 9999 kcal. Fix: eat less.' : 'You logged the week and mostly hit protein. Rajma rice is where it slips. Fix: add a scoop of whey on rajma days.' })
  if (Array.isArray(last.content)) return text(last.content.some((c) => /as a card/.test(c.content)) ? 'Here it is. Tap Log to save it.' : 'You have protein left today. Your Tummy Section chicken rice has 40 g.')
  const tool = (name, input) => reply([{ type: 'tool_use', id: 'tool_1', name, input }], 'tool_use')
  const today = body.system.match(/\d{4}-\d{2}-\d{2}/)[0]
  if (/^log|water/i.test(said)) return /water/i.test(said) ? tool('propose_water_log', { ml: 500, logical_date: today }) : tool('propose_food_log', { title: 'Roti, dal and curd', logical_date: today, items: [ROTI, DAL, CURD] })
  return tool('get_active_phase', {})
}

const read = async (req) => { const c = []; for await (const x of req) c.push(x); return Buffer.concat(c) }
const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x')
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
  const send = (status, body) => { res.writeHead(status, { ...cors, 'content-type': 'application/json' }); res.end(body === undefined ? '' : JSON.stringify(body)) }
  if (req.method === 'OPTIONS') return send(200, {})
  const raw = await read(req)
  try {
    const body = raw.length ? JSON.parse(raw) : {}
    if (pathname === '/auth/v1/token') return body.password === 'wrong' ? send(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' }) : send(200, session)
    if (pathname === '/auth/v1/user') return req.headers.authorization?.includes(token) ? send(200, user) : send(401, { msg: 'no user' })
    if (pathname === '/auth/v1/logout') return send(204)
    if (pathname === '/v1/messages') return ai.mode === 'down' ? send(529, { error: 'overloaded' }) : send(200, aiReply(body))
    if (pathname === '/test/sql') return send(200, (await db.query(body.sql)).rows)
    if (pathname === '/test/ai') { ai.mode = body.mode; return send(200, {}) }
    if (pathname === '/test/ai-calls') return send(200, ai.calls)
    if (pathname.startsWith('/rest/v1/rpc/')) {
      const auth = req.headers.authorization ?? ''
      const who = auth.includes(token) ? {} : req.headers.apikey === 'service' ? { role: 'service_role', user: null } : { role: 'anon', user: null }
      return send(200, await rpc(pathname.split('/').pop(), body, who))
    }
    if (pathname.startsWith('/functions/v1/')) {
      const r = await fetch(`http://127.0.0.1:${pathname.endsWith('send-reminder') ? FN + 1 : FN}/`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: req.headers.authorization ?? '', 'x-cron-secret': req.headers['x-cron-secret'] ?? '' }, body: raw })
      res.writeHead(r.status, { ...cors, 'content-type': r.headers.get('content-type') ?? 'text/plain' })
      return res.end(await r.text())
    }
    send(404, { message: 'not found' })
  } catch (e) { send(400, { message: e.message, code: e.code }) }
}).listen(PORT)

const env = {
  ...process.env, SUPABASE_URL: `http://127.0.0.1:${PORT}`, SUPABASE_PUBLISHABLE_KEYS: '{"default":"publishable"}', SUPABASE_SECRET_KEYS: '{"default":"service"}',
  AI_API_KEY: 'demo', AI_BASE_URL: `http://127.0.0.1:${PORT}`, NO_PROXY: '127.0.0.1,localhost',
}
const kids = ['api', 'send-reminder'].map((f, i) => spawn('node_modules/.bin/deno', ['run', '-A', '-q', `supabase/functions/${f}/index.ts`], { stdio: 'inherit', env: { ...env, DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${FN + i}` } }))
if (process.argv.includes('--app')) kids.push(spawn('node_modules/.bin/vite', ['--port', '5173'], { stdio: 'inherit', env: { ...process.env, VITE_SUPABASE_URL: `http://localhost:${PORT}`, VITE_SUPABASE_KEY: 'publishable' } }))
const stop = () => { kids.forEach((k) => k.kill()); server.close(); process.exit() }
process.on('SIGINT', stop); process.on('SIGTERM', stop)
console.log('Local backend ready. Sign in with any email and password.')
