import { generateRequestDetails, generateVAPIDKeys } from 'npm:web-push@4'
import type { Rpc } from './features.ts'

export type Sub = { endpoint: string; keys: { p256dh: string; auth: string } }
export type PushKeys = { publicKey: string; privateKey: string; subject: string }

/** Reads the push keys, making them the first time. Needs the server's own database access. */
export async function pushKeys(admin: Rpc, projectUrl: string): Promise<PushKeys> {
  let { vapid } = await admin<{ vapid?: string }>('get_server_keys')
  if (!vapid) {
    await admin('init_push_keys', { p_value: JSON.stringify(generateVAPIDKeys()) })
    vapid = (await admin<{ vapid: string }>('get_server_keys')).vapid
  }
  return { ...JSON.parse(vapid!), subject: projectUrl }
}

/** Returns 'sent', 'gone' (the device unsubscribed) or 'failed'. */
export async function sendPush(sub: Sub, body: string, vapidDetails: PushKeys): Promise<'sent' | 'gone' | 'failed'> {
  try {
    const d = generateRequestDetails(sub, JSON.stringify({ title: 'Tracker', body }), { vapidDetails, TTL: 3600, urgency: 'high' })
    const res = await fetch(d.endpoint, { method: d.method, headers: d.headers as Record<string, string>, body: new Uint8Array(d.body as Uint8Array), signal: AbortSignal.timeout(10_000) })
    if (res.ok) return 'sent'
    console.error('push', res.status, (await res.text()).slice(0, 200))
    return res.status === 404 || res.status === 410 ? 'gone' : 'failed'
  } catch (e) {
    console.error('push', e)
    return 'failed'
  }
}
