import { aiConfig } from '../_shared/ai.ts'
import { chat, parseActivity, parseFood, weeklyReview, type Ctx } from '../_shared/features.ts'
import { addDays, logicalDate, weekStart } from '../_shared/logic.ts'
import { pushKeys, sendPush, type Sub } from '../_shared/push.ts'
import { adminClient, env, rpcOf, userClient } from '../_shared/supabase.ts'

const DAILY_AI_LIMIT = 100
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const str = (v: unknown, max: number) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw new Response('bad input')
  return v.trim()
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const authorization = req.headers.get('Authorization') ?? ''
    const client = userClient(authorization)
    const { data: { user } } = await client.auth.getUser(authorization.replace(/^Bearer /i, ''))
    if (!user) return json({ error: 'Not signed in' }, 401)
    const rpc = rpcOf(client)
    const body = await req.json()

    const keys = () => pushKeys(rpcOf(adminClient()), env('SUPABASE_URL')!)
    if (body.action === 'push_key') return json({ key: (await keys()).publicKey })
    if (body.action === 'test_push') {
      const subs = await rpc<Sub[]>('get_push')
      if (!subs.length) return json({ error: 'No device has reminders turned on' }, 400)
      const k = await keys()
      const results = await Promise.all(subs.map((s) => sendPush(s, 'Test reminder. This is working.', k)))
      await Promise.all(subs.filter((_, i) => results[i] === 'gone').map((s) => rpc('delete_push', { p_endpoint: s.endpoint })))
      const sent = results.filter((r) => r === 'sent').length
      return sent ? json({ sent }) : json({ error: 'The push service rejected the message. Turn reminders off and on again.' }, 502)
    }

    const { settings } = await rpc('get_app')
    if (!settings) return json({ error: 'Not set up yet' }, 400)
    const today = logicalDate(new Date(), settings.timezone, settings.day_cutoff_hour)
    const { calls } = await rpc('ai_usage', { since: new Date(Date.now() - 86_400_000).toISOString() })
    const allowed = calls < DAILY_AI_LIMIT
    const base = {
      rpc, today,
      log: async (feature: string, model: string, u: { input: number; output: number }, ok: boolean) => {
        await rpc('log_ai_call', { p: { feature, provider: env('AI_PROVIDER') || 'anthropic', model, input_tokens: u.input, output_tokens: u.output, ok } }).catch(console.error)
      },
    }

    // The review still works without AI, so it comes before the AI checks.
    if (body.action === 'review') {
      const week = addDays(weekStart(today), -7)
      const existing = await rpc('get_review', { w: week })
      if (existing) return json(existing)
      const first = await rpc<string | null>('first_log_date')
      if (!first || first > addDays(week, 6)) return json(null)
      let ai = null
      try { if (allowed) ai = aiConfig(env) } catch { /* no key: use the template */ }
      return json(await weeklyReview({ ...base, ai }, week))
    }

    if (!allowed) return json({ error: `Daily limit of ${DAILY_AI_LIMIT} AI calls reached` }, 429)
    const ctx: Ctx = { ...base, ai: aiConfig(env) }

    if (body.action === 'food') return json(await parseFood(ctx, str(body.text, 1000)))
    if (body.action === 'activity') {
      const weights = await rpc<{ weight_kg: number }[]>('get_body', { since: '2000-01-01' })
      return json(await parseActivity(ctx, str(body.text, 500), weights.at(-1)?.weight_kg ?? null))
    }
    if (body.action === 'chat') {
      const history = (Array.isArray(body.messages) ? body.messages : []).slice(-20)
        .map((m: any) => ({ role: m.role === 'assistant' ? 'assistant' as const : 'user' as const, text: str(m.text, 4000) }))
      while (history[0]?.role === 'assistant') history.shift()
      if (history.at(-1)?.role !== 'user') return json({ error: 'Nothing to answer' }, 400)
      return json(await chat(ctx, history))
    }
    return json({ error: 'Unknown action' }, 400)
  } catch (e) {
    if (e instanceof Response) return json({ error: 'That text is empty or too long' }, 400)
    console.error(e)
    const setup = /AI_API_KEY|AI_PROVIDER/.test((e as Error).message)
    return json({ error: setup ? 'AI is not set up yet: add AI_API_KEY to the Supabase function secrets' : 'AI could not answer. Try again.' }, 502)
  }
})
