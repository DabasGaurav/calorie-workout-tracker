import { reminderText } from '../_shared/logic.ts'
import { pushKeys, sendPush, type Sub } from '../_shared/push.ts'
import { adminClient, env, rpcOf } from '../_shared/supabase.ts'

type Due = { user_id: string; date: string; entries: number; kcal: number; protein_g: number; phase: { kcal: number } | null; subscriptions: Sub[] }

Deno.serve(async (req) => {
  const given = req.headers.get('x-cron-secret')
  if (!given) return new Response('Forbidden', { status: 403 })
  const rpc = rpcOf(adminClient())
  const { cron_secret } = await rpc<{ cron_secret?: string }>('get_server_keys')
  if (given !== cron_secret) return new Response('Forbidden', { status: 403 })
  const due = await rpc<Due[]>('claim_due_reminders')
  if (!due.length) return Response.json({ due: 0 })
  const keys = await pushKeys(rpc, env('SUPABASE_URL')!)
  for (const d of due) {
    const results = await Promise.all(d.subscriptions.map((s) => sendPush(s, reminderText(d, d.phase), keys)))
    await Promise.all(d.subscriptions.filter((_, i) => results[i] === 'gone').map((s) => rpc('drop_push', { p_endpoint: s.endpoint })))
    // Nothing got through and it may be temporary: let the next run try again.
    if (!results.includes('sent') && results.includes('failed')) await rpc('release_reminder', { p_user: d.user_id, d: d.date })
  }
  return Response.json({ due: due.length })
})
